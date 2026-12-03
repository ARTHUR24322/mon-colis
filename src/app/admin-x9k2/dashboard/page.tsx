'use client';

import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useRouter } from 'next/navigation';
import { isAuthenticated, destroySession } from '@/utils/adminAuth';
import { DEFAULT_DROP_POINTS, DropPoint, DropPointAgent, dataService } from '@/lib/data-service';
import { AdminRole, ROLE_LABELS, hasPermission } from '@/lib/adminPermissions';
import { supabase } from '@/utils/supabase/client';
import { KINSHASA_COMMUNES, KINSHASA_DATA } from '@/utils/kinshasa';
import {
  CheckCircle2, XCircle, Clock, MapPin, Phone, Mail, Building2, ShieldCheck,
  AlertCircle, RefreshCw, UserPlus, Key, Copy, Check, Hash, UserCheck, Shield, User, Lock, Settings, LayoutDashboard, Users, Package, Activity,
  TrendingUp, BarChart3, Calendar, ChevronLeft, ChevronRight, Eye, AlertTriangle, ArrowUpRight,
  QrCode, Printer, Edit3, KeyRound, Boxes, Trash2, Unlock, Layers, Archive, History
} from 'lucide-react';
import AdminActivitiesView from '@/components/admin/AdminActivitiesView';
import AdminDeveloperKeysView from '@/components/admin/AdminDeveloperKeysView';
import AdminAgencyOnboardingModal from '@/components/admin/AdminAgencyOnboardingModal';
import AdminCreditPricingPanel from '@/components/admin/AdminCreditPricingPanel';
import AdminOverviewDashboard from '@/components/admin/AdminOverviewDashboard';
import { Sun, Moon } from 'lucide-react';
import type { AgencyOnboardingData } from '@/lib/agencyOnboarding';
import PinModal from '@/components/PinModal';
import QRCodeModal from '@/components/QRCodeModal';
import AdminDropPointSecurityModal from '@/components/AdminDropPointSecurityModal';
import TelegramNotificationSettings from '@/components/TelegramNotificationSettings';
import { safeFormatDate, safeFormatDateTime } from '@/utils/dateUtils';

// --- Types -----------------------------------------------------------------
interface Agence {
  id: string;
  name: string;
  email: string;
  phone: string;
  address: string;
  status: 'active' | 'suspended' | 'pending' | 'rejected';
  joinedDate: string;
  totalColis: number;
  tauxLivraison: number;
  livreurs: number;
  /** Le modèle de facturation avec Moncolis */
  billingType: 'Commission' | 'Mensuel' | 'Annuel';
  billingValue: number;
  /** Le taux de conversion FC appliqué par l'agence */
  tauxConversionFC?: number;
  managerName?: string;
  coverageZones?: string[];
  fleetSize?: number;
  commissionDebtUsd?: number;
  commissionCapUsd?: number;
  onboardingCompleted?: boolean;
  onboardingStep?: number;
  onboardingCompletedAt?: string | null;
  onboardingData?: Partial<AgencyOnboardingData> | null;
  logoUrl?: string | null;
  rccmNumber?: string | null;
}

interface Vendeur {
  id: string;
  name: string;
  email: string;
  status: 'active' | 'suspended';
  joinedDate: string;
  totalColis: number;
  revenu: number;
}

interface ColisAdmin {
  id: string;
  trackingCode: string;
  clientName: string;
  clientPhone?: string;
  clientAddress?: string;
  clientCommune?: string;
  vendeur: string;
  vendeurId?: string;
  vendeurPhone?: string;
  agence: string;
  agenceId: string;
  status: string;
  rawStatus?: string;
  claimStatus?: string;
  claimReason?: string | null;
  refusalComment?: string | null;
  date: string;
  rawDate?: string;
  montant: number;
  prixColis?: number;
  livreur?: string;
  livreurPhone?: string;
  deliveryMode?: string;
}

// --- Status colors ---------------------------------------------------------
// --- Status colors & badge helper (WCAG AA Compliant) -----------------------
const statusColor: Record<string, string> = {
  'En attente': '#fbbf24',
  'En attente d\'agence': '#fbbf24',
  'PENDING_AGENCY': '#fbbf24',
  'Créé': '#94a3b8',
  'Accepte': '#c084fc',
  'Accepté': '#c084fc',
  'Refuse': '#f87171',
  'Refusé': '#f87171',
  'Assigne': '#22c55e',
  'En transit': '#60a5fa',
  'Livré': '#4ade80',
  'Annule': '#94a3b8',
  'Annulé': '#94a3b8',
  'En réclamation': '#ef4444',
  'IN_DISPUTE': '#ef4444',
  'Refusé par le point relais': '#f97316',
  'REFUSED_BY_DROP_POINT': '#f97316',
};

function getStatusBadgeStyle(status: string) {
  switch (status) {
    case 'Livré':
      return { bg: 'rgba(34, 197, 94, 0.15)', text: '#4ade80', border: 'rgba(34, 197, 94, 0.35)' };
    case 'En transit':
      return { bg: 'rgba(59, 130, 246, 0.15)', text: '#60a5fa', border: 'rgba(59, 130, 246, 0.35)' };
    case 'Accepte':
    case 'Accepté':
      return { bg: 'rgba(168, 85, 247, 0.15)', text: '#c084fc', border: 'rgba(168, 85, 247, 0.35)' };
    case 'En réclamation':
    case 'IN_DISPUTE':
      return { bg: 'rgba(239, 68, 68, 0.2)', text: '#f87171', border: 'rgba(239, 68, 68, 0.5)' };
    case 'Refusé par le point relais':
    case 'REFUSED_BY_DROP_POINT':
      return { bg: 'rgba(249, 115, 22, 0.2)', text: '#fb923c', border: 'rgba(249, 115, 22, 0.5)' };
    case 'En attente':
    case 'PENDING_AGENCY':
    case "En attente d'agence":
      return { bg: 'rgba(245, 158, 11, 0.15)', text: '#fbbf24', border: 'rgba(245, 158, 11, 0.35)' };
    case 'Refuse':
    case 'Refusé':
    case 'Annule':
    case 'Annulé':
      return { bg: 'rgba(239, 68, 68, 0.15)', text: '#f87171', border: 'rgba(239, 68, 68, 0.35)' };
    case 'Créé':
    default:
      return { bg: 'rgba(148, 163, 184, 0.15)', text: '#94a3b8', border: 'rgba(148, 163, 184, 0.3)' };
  }
}

function ColisStatusBadge({ status }: { status: string }) {
  const s = getStatusBadgeStyle(status);
  return (
    <span style={{
      background: s.bg,
      color: s.text,
      border: `1px solid ${s.border}`,
      padding: '0.22rem 0.65rem',
      borderRadius: '20px',
      fontSize: '0.72rem',
      fontWeight: '700',
      whiteSpace: 'nowrap',
      display: 'inline-flex',
      alignItems: 'center',
      gap: '0.35rem'
    }}>
      <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: s.text, flexShrink: 0 }} />
      {status}
    </span>
  );
}

// --- Sub-component: KPI Card ------------------------------------------------
function KpiCard({ label, value, sub, color }: { label: string; value: string | number; sub?: string; color?: string }) {
  return (
    <div style={{
      background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.07)',
      borderRadius: '14px', padding: '1.25rem 1.4rem',
    }}>
      <p style={{ fontSize: '0.78rem', color: '#94a3b8', margin: '0 0 0.4rem', fontWeight: '500' }}>{label}</p>
      <p style={{ fontSize: '1.75rem', fontWeight: '800', color: color && color !== '#38bdf8' && color !== '#a855f7' ? color : '#ffffff', lineHeight: 1.1, margin: 0 }}>{value}</p>
      {sub && <p style={{ fontSize: '0.74rem', color: '#64748b', marginTop: '0.35rem', margin: '0.35rem 0 0' }}>{sub}</p>}
    </div>
  );
}

// --- Sub-component: Status badge --------------------------------------------
function StatusBadge({ active }: { active: boolean }) {
  return (
    <span style={{
      background: active ? 'rgba(34,197,94,0.12)' : 'rgba(249,115,22,0.12)',
      color: active ? '#22c55e' : '#f97316',
      padding: '0.15rem 0.55rem', borderRadius: '9999px',
      fontSize: '0.72rem', fontWeight: '600',
      display: 'inline-flex', alignItems: 'center', gap: '4px'
    }}>
      <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: active ? '#22c55e' : '#f97316' }} />
      {active ? 'Actif' : 'Suspendu'}
    </span>
  );
}

// --- Main Component ---------------------------------------------------------
// --- Diagnostics types -----------------------------------------------------
interface ServiceCheck {
  name: string;
  status: 'ok' | 'warn' | 'error';
  latency: number; // ms
  detail: string;
}

interface LogEntry {
  id: number;
  level: 'INFO' | 'WARN' | 'ERROR';
  message: string;
  time: string;
}

// --- Helpers ----------------------------------------------------------------
function randomLatency(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

function buildServices(): ServiceCheck[] {
  return [
    { name: 'Base de données (Supabase)', status: 'ok', latency: 15, detail: 'PostgreSQL — En attente de mesure directe' },
    { name: 'API Applicative',            status: 'ok', latency: 10, detail: 'Next.js API Engine — Serveur en ligne' },
    { name: 'Stockage Supabase Storage',  status: 'ok', latency: 20, detail: 'Stockage cloud Moncolis' },
    { name: 'Service Auth',               status: 'ok', latency: 8,  detail: 'Sessions sécurisées HMAC / JWT' },
    { name: 'CDN / Passerelle Edge',      status: 'ok', latency: 2,  detail: 'Vercel Edge Network' },
  ];
}

const INITIAL_LOGS: LogEntry[] = [
  { id: 1, level: 'INFO',  message: 'Tableau de bord admin chargé.', time: new Date().toLocaleTimeString('fr-FR') },
];

// Type des onglets du dashboard
type TabKey = 'overview' | 'reclamations' | 'demandes' | 'relais' | 'agences' | 'vendeurs' | 'colis' | 'fulfillment' | 'audit' | 'reconciliation' | 'activites' | 'diagnostique' | 'parametres' | 'developer_keys';

export default function AdminDashboard() {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<TabKey>('overview');
  const [agences, setAgences]     = useState<Agence[]>([]);
  const [selectedAgencyKyb, setSelectedAgencyKyb] = useState<Agence | null>(null);
  const [capModalAgency, setCapModalAgency] = useState<Agence | null>(null);
  const [capInput, setCapInput] = useState('50');
  const [capSaving, setCapSaving] = useState(false);
  const [agencyFilterMode, setAgencyFilterMode] = useState<'all' | 'operational' | 'onboarding' | 'suspended'>('all');
  const [vendeurs, setVendeurs]   = useState<Vendeur[]>([]);
  const [colis, setColis]         = useState<ColisAdmin[]>([]);
  const [audits, setAudits]       = useState<any[]>([]);
  const [reconciliations, setReconciliations] = useState<any[]>([]);
  const [loadingData, setLoadingData] = useState(true);
  const [dropPoints, setDropPoints] = useState<DropPoint[]>([]);
  const [colisFilter, setColisFilter] = useState('Tous');
  const [colisAgencyFilter, setColisAgencyFilter] = useState('Tous');
  const [periodFilter, setPeriodFilter] = useState<'today' | '7d' | '30d' | 'all'>('all');
  const [colisPage, setColisPage] = useState(1);
  const [selectedPackage, setSelectedPackage] = useState<ColisAdmin | null>(null);
  const [assignAgencyModal, setAssignAgencyModal] = useState<{ colisId: string; trackingCode: string } | null>(null);
  const [selectedAgencyForAssign, setSelectedAgencyForAssign] = useState('');
  const [searchColis, setSearchColis] = useState('');
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [navPinModal, setNavPinModal] = useState<{ href: string; label: string } | null>(null);
  const [adminUser, setAdminUser] = useState<{ id: string, name: string, role: AdminRole } | null>(null);
  const [plafondFC, setPlafondFC] = useState(2800);
  const [toast, setToast]         = useState<string | null>(null);

  // -- Options Avancées (Code requis pour suppression définitive d'agence) -----
  const [isAdvancedUnlocked, setIsAdvancedUnlocked] = useState(false);
  const [showAdvancedUnlockModal, setShowAdvancedUnlockModal] = useState(false);
  const [advancedCodeInput, setAdvancedCodeInput] = useState('');
  const [advancedCodeError, setAdvancedCodeError] = useState<string | null>(null);
  const [agencyToDelete, setAgencyToDelete] = useState<Agence | null>(null);
  const [deleteConfirmInput, setDeleteConfirmInput] = useState('');
  const [deleteAgencyPackages, setDeleteAgencyPackages] = useState(true);
  const [reassignAgencyId, setReassignAgencyId] = useState('');
  const [deletingAgency, setDeletingAgency] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [purgingOrphans, setPurgingOrphans] = useState(false);

  // -- Réclamations & Litiges ---------------------------------------------------
  const [reclamationSubTab, setReclamationSubTab] = useState<'all'|'disputes'|'refused'|'stale'>('all');
  const [searchReclamation, setSearchReclamation] = useState('');
  const [arbitrationModal, setArbitrationModal] = useState<{
    colis: ColisAdmin;
    resolution: 'RESTORE_AVAILABLE'|'RETURN_DRIVER'|'CANCEL'|'CONFIRM_DELIVERED';
    note: string;
    submitting: boolean;
    error: string | null;
  } | null>(null);

  const [vendorToDelete, setVendorToDelete] = useState<Vendeur | null>(null);
  const [deleteVendorConfirmInput, setDeleteVendorConfirmInput] = useState('');
  const [deletingVendor, setDeletingVendor] = useState(false);
  const [deleteVendorError, setDeleteVendorError] = useState<string | null>(null);

  // -- Fulfillment & Entrepôts (Super Admin) -----------------------------------
  const [fulfillmentData, setFulfillmentData] = useState<{
    kpis?: any;
    spaces?: any[];
    subscriptions?: any[];
    inventory?: any[];
    batches?: any[];
    movements?: any[];
  } | null>(null);
  const [fulfillmentSubTab, setFulfillmentSubTab] = useState<'abonnements' | 'espaces' | 'inventaire' | 'mouvements'>('abonnements');
  const [loadingFulfillment, setLoadingFulfillment] = useState(false);
  const [adjustInventoryModal, setAdjustInventoryModal] = useState<{ id: string; name: string; current: number } | null>(null);
  const [adjustQuantityInput, setAdjustQuantityInput] = useState<number>(0);
  const [adjustReasonInput, setAdjustReasonInput] = useState('');
  const [commissionModal, setCommissionModal] = useState<{
    type: 'subscription' | 'space';
    id: string;
    title: string;
    subtitle: string;
    pricePaid?: number;
    currency?: string;
    currentRate: number;
    currentAmount?: number;
  } | null>(null);
  const [commissionRateInput, setCommissionRateInput] = useState<number>(10);
  const [savingCommission, setSavingCommission] = useState(false);

  // -- Action PIN (Vérification Serveur Sécurisée via /api/admin/verify-pin) --
  // Sécurité durcie : aucun PIN stocké en clair dans le localStorage
  const [pinModal, setPinModal] = useState<{ open: boolean; onSuccess: () => void; label: string }>({ open: false, onSuccess: () => {}, label: '' });
  const [pinInput, setPinInput] = useState('');
  const [pinError, setPinError] = useState(false);
  const [pinLoading, setPinLoading] = useState(false);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      localStorage.removeItem('moncolis_admin_pin');
    }
  }, []);

  // Wrap any risky action with PIN prompt
  const requirePin = (label: string, onSuccess: () => void) => {
    setPinInput('');
    setPinError(false);
    setPinModal({ open: true, label, onSuccess });
  };

  const handlePinSubmit = async (overridePin?: string) => {
    const candidate = (overridePin || pinInput).trim();
    if (candidate.length !== 4) return;
    setPinLoading(true);
    setPinError(false);
    try {
      const res = await fetch('/api/admin/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: candidate }),
      });
      const data = await res.json();
      if (data.success) {
        setPinModal(m => ({ ...m, open: false }));
        pinModal.onSuccess();
        setPinInput('');
        setPinError(false);
      } else {
        setPinError(true);
        setPinInput('');
      }
    } catch {
      setPinError(true);
      setPinInput('');
    } finally {
      setPinLoading(false);
    }
  };

  // -- Drop point agents state --
  const [agents, setAgents] = useState<DropPointAgent[]>([]);
  const [loadingAgents, setLoadingAgents] = useState(false);
  const [showCreateAgentModal, setShowCreateAgentModal] = useState(false);
  const [newAgentName, setNewAgentName] = useState('');
  const [newAgentDropPointId, setNewAgentDropPointId] = useState('');
  const [creatingAgent, setCreatingAgent] = useState(false);
  const [agentCreatedCredentials, setAgentCreatedCredentials] = useState<{ agent: DropPointAgent; plainPin: string } | null>(null);
  const [copiedCredentials, setCopiedCredentials] = useState(false);
  // Keeps plainPins in memory for the current session so admin can re-view them
  const [sessionPins, setSessionPins] = useState<Map<string, string>>(new Map());

  // -- Drop points creation state --
  const [showCreateDropPointModal, setShowCreateDropPointModal] = useState(false);
  const [creatingDropPoint, setCreatingDropPoint] = useState(false);
  const [newDpName, setNewDpName] = useState('');
  const [newDpPhone, setNewDpPhone] = useState('');
  const [newDpCommune, setNewDpCommune] = useState('');
  const [newDpQuartier, setNewDpQuartier] = useState('');
  const [newDpQuartierCustom, setNewDpQuartierCustom] = useState('');
  const [newDpAvenue, setNewDpAvenue] = useState('');
  const [newDpNumero, setNewDpNumero] = useState('');
  const [newDpManager, setNewDpManager] = useState('');
  // Credentials affichés après création du point relais + son premier agent
  const [newDpCredentials, setNewDpCredentials] = useState<{ dropPointName: string; agentNumber: string; plainPin: string; agentName: string } | null>(null);
  const [copiedDpCredentials, setCopiedDpCredentials] = useState(false);
  const [securityModalDp, setSecurityModalDp] = useState<{ dp: DropPoint & { agentId?: string; agentNumber?: string; managerName?: string }; mode: 'EDIT_CODE' | 'REGEN_QR' | 'RESET_PIN' } | null>(null);
  const [qrModalDp, setQrModalDp] = useState<DropPoint | null>(null);

  const loadAgents = useCallback(async () => {
    setLoadingAgents(true);
    try {
      const res = await fetch('/api/drop-points/agents', {
        headers: { }
      });
      if (res.ok) {
        const json = await res.json();
        setAgents(json.agents || []);
      } else {
        setAgents(await dataService.getDropPointAgents());
      }
    } catch {
      setAgents(await dataService.getDropPointAgents());
    } finally {
      setLoadingAgents(false);
    }
  }, []);

  // Charger les vraies données Supabase au montage
  useEffect(() => {
    let cancelled = false;
    async function loadAllData() {
      setLoadingData(true);
      try {
        try {
          const authRes = await fetch('/api/auth/me');
          if (authRes.ok) {
            const authJson = await authRes.json();
            if (authJson.user && !cancelled) setAdminUser(authJson.user);
          }
        } catch(e) {}

        // Charger les agences (priorité API admin ordonnée + dossiers KYB, fallback dataService)
        let loadedFromApi = false;
        try {
          const agRes = await fetch('/api/admin/agencies');
          if (agRes.ok) {
            const agJson = await agRes.json();
            if (Array.isArray(agJson.agencies) && !cancelled) {
              loadedFromApi = true;
              setAgences(agJson.agencies.map((ra: {
                id: string;
                name: string;
                email?: string;
                phone?: string;
                address?: string;
                status: string;
                createdAt?: string;
                fleetSize?: number;
                billingType?: 'Commission' | 'Mensuel' | 'Annuel';
                billingValue?: number;
                coverageZones?: string[];
                managerName?: string;
                onboardingCompleted?: boolean;
                onboardingStep?: number;
                onboardingCompletedAt?: string | null;
                onboardingData?: Partial<AgencyOnboardingData> | null;
                logoUrl?: string | null;
                rccmNumber?: string | null;
              }) => ({
                id: ra.id,
                name: ra.name,
                email: ra.email || 'contact@agence.cd',
                phone: ra.phone || '',
                address: ra.address || '',
                status: ra.status === 'APPROVED' ? 'active' : ra.status === 'PENDING' ? 'pending' : ra.status === 'REJECTED' ? 'rejected' : 'suspended',
                joinedDate: ra.createdAt ? new Date(ra.createdAt).toLocaleDateString('fr-FR') : '—',
                totalColis: 0,
                tauxLivraison: 0,
                livreurs: ra.fleetSize || 0,
                billingType: ra.billingType || 'Commission',
                billingValue: ra.billingValue || 15,
                tauxConversionFC: 2800,
                coverageZones: ra.coverageZones || [],
                fleetSize: ra.fleetSize || 0,
                managerName: ra.managerName,
                onboardingCompleted: ra.onboardingCompleted,
                onboardingStep: ra.onboardingStep,
                onboardingCompletedAt: ra.onboardingCompletedAt,
                onboardingData: ra.onboardingData,
                logoUrl: ra.logoUrl,
                rccmNumber: ra.rccmNumber,
              })));
            }
          }
        } catch {
          // fallback ci-dessous
        }

        if (!loadedFromApi) {
          const realAgencies = await dataService.getAgencies();
          if (!cancelled) {
            setAgences(realAgencies.map(ra => ({
              id: ra.id,
              name: ra.name,
              email: ra.email || 'contact@agence.cd',
              phone: ra.phone || '',
              address: ra.address || '',
              status: ra.status === 'APPROVED' ? 'active' : ra.status === 'PENDING' ? 'pending' : ra.status === 'REJECTED' ? 'rejected' : 'suspended',
              joinedDate: ra.createdAt ? new Date(ra.createdAt).toLocaleDateString('fr-FR') : '—',
              totalColis: 0,
              tauxLivraison: 0,
              livreurs: ra.fleetSize || 0,
              billingType: ra.billingType || 'Commission',
              billingValue: ra.billingValue || 15,
              tauxConversionFC: 2800,
              coverageZones: ra.coverageZones || [],
              fleetSize: ra.fleetSize || 0,
              managerName: ra.managerName,
            })));
          }
        }

        // Charger le taux de change depuis system_settings
        const { supabase } = await import('@/utils/supabase/client');
        try {
          const { data: settings } = await supabase
            .from('system_settings')
            .select('exchange_rate')
            .eq('id', 'global')
            .single();
          if (settings && !cancelled) {
            setPlafondFC(settings.exchange_rate || 2800);
          }
        } catch (e) {
          console.warn('Could not load exchange rate', e);
        }

        // Charger les points relais
        const realDropPoints = await dataService.getDropPoints();
        if (!cancelled) setDropPoints(realDropPoints);

        // Charger tous les colis
        const allPackages = await dataService.getAllPackages();
        if (!cancelled) {
          setColis(allPackages.map(p => ({
            id: p.id,
            trackingCode: p.trackingCode || ('MC-' + p.id.slice(0, 8).toUpperCase()),
            clientName: p.clientName,
            clientPhone: p.clientPhone,
            clientAddress: p.clientAddress,
            clientCommune: (p as any).clientCommune,
            vendeur: p.vendeurName || '—',
            vendeurId: p.vendeurId,
            vendeurPhone: (p as any).vendeurPhone,
            agence: p.agence || '—',
            agenceId: p.agencyId || '',
            status: p.status,
            rawStatus: (p as any).rawStatus,
            claimStatus: (p as any).claimStatus,
            claimReason: (p as any).claimReason ?? null,
            refusalComment: (p as any).refusalComment ?? null,
            date: safeFormatDate(p.date || (p as any).created_at),
            rawDate: p.date,
            montant: p.prixLivraison || 0,
            prixColis: p.prixColis || 0,
            livreur: p.livreur || '—',
            livreurPhone: (p as any).livreurPhone,
            deliveryMode: p.deliveryMode,
          })));
        }

        // Charger les vendeurs depuis Supabase et calculer leurs vraies statistiques
        let profiles = null;
        try {
          const res = await supabase
            .from('profiles')
            .select('id, name, email, created_at')
            .eq('role', 'vendeur');
          profiles = res.data;
        } catch (e) {
          console.error("Erreur réseau profils", e);
        }
        if (!cancelled && profiles) {
          setVendeurs(profiles.map(p => {
            const vPkgs = allPackages.filter(pkg => pkg.vendeurId === p.id);
            const vLivres = vPkgs.filter(pkg => (pkg.status as string) === 'Livré' || (pkg.status as string) === 'DELIVERED' || (pkg as any).rawStatus === 'DELIVERED');
            // Revenu vendeur = somme des prix des colis livrés (valeur des marchandises)
            const vRevenu = vLivres.reduce((s, pkg) => s + (pkg.prixColis || 0), 0);
            return {
              id: p.id,
              name: p.name,
              email: p.email || '',
              status: 'active',
              joinedDate: safeFormatDate(p.created_at),
              totalColis: vPkgs.length,
              revenu: vRevenu,
            };
          }));
        }

        // Charger les diagnostics réels du serveur
        try {
          const diagRes = await fetch('/api/admin/diagnostics');
          if (diagRes.ok) {
            const diagJson = await diagRes.json();
            if (!cancelled && diagJson.services) {
              setServices(diagJson.services);
            }
          }
        } catch (e) {
          console.warn('Diagnostics real check warning:', e);
        }

        // Charger les audits financiers
        try {
          const auditRes = await fetch('/api/admin/financial-audits', {
            headers: { }
          });
          if (auditRes.ok) {
            const auditJson = await auditRes.json();
            if (!cancelled) setAudits(auditJson.audits || []);
          }
        } catch (e) {
          console.error("Erreur chargement audits", e);
        }

        // Charger la réconciliation
        try {
          const recoRes = await fetch('/api/admin/reconciliation', {
            headers: { }
          });
          if (recoRes.ok) {
            const recoJson = await recoRes.json();
            if (!cancelled && recoJson.data) setReconciliations(recoJson.data);
          }
        } catch (e) {
          console.error("Erreur chargement réconciliation", e);
        }

        // Charger les données de Fulfillment & Entrepôts
        try {
          const fulRes = await fetch('/api/admin/fulfillment');
          if (fulRes.ok) {
            const fulJson = await fulRes.json();
            if (!cancelled) setFulfillmentData(fulJson);
          }
        } catch (e) {
          console.error("Erreur chargement fulfillment", e);
        }
      } catch (err) {
        console.error('[AdminDashboard] loadAllData error:', err);
      } finally {
        if (!cancelled) setLoadingData(false);
      }
    }
    loadAllData();
    return () => { cancelled = true; };
  }, []);

  // -- Diagnostics state ----------------------------------------------------
  const [services, setServices]   = useState<ServiceCheck[]>(buildServices);
  const [logs, setLogs]           = useState<LogEntry[]>(INITIAL_LOGS);
  const [uptime, setUptime]       = useState(0); // seconds since tab open
  const [memUsed, setMemUsed]     = useState<number | null>(null);
  const [memTotal, setMemTotal]   = useState<number | null>(null);
  const [connection, setConnection] = useState<string>('—');
  const [diagRefreshing, setDiagRefreshing] = useState(false);
  const logIdRef = useRef(INITIAL_LOGS.length + 1);

  // Auth guard & Déconnexion automatique après 8 heures strictes
  useEffect(() => {
    if (!isAuthenticated()) {
      router.replace('/admin-x9k2');
      return;
    }

    const interval = setInterval(() => {
      if (!isAuthenticated()) {
        destroySession();
        fetch('/api/auth/admin-logout', { method: 'POST' }).catch(() => {});
        router.replace('/admin-x9k2?expired=1');
      }
    }, 15_000); // vérifie toutes les 15s

    return () => clearInterval(interval);
  }, [router]);

  // Uptime ticker
  useEffect(() => {
    const t = setInterval(() => setUptime(s => s + 1), 1000);
    return () => clearInterval(t);
  }, []);

  // Live browser metrics
  useEffect(() => {
    const readMem = () => {
      const perf = performance as Performance & { memory?: { usedJSHeapSize: number; jsHeapSizeLimit: number } };
      if (perf.memory) {
        setMemUsed(Math.round(perf.memory.usedJSHeapSize / 1024 / 1024));
        setMemTotal(Math.round(perf.memory.jsHeapSizeLimit / 1024 / 1024));
      }
      const nav = navigator as Navigator & { connection?: { effectiveType?: string } };
      if (nav.connection?.effectiveType) setConnection(nav.connection.effectiveType);
    };
    readMem();
    const t = setInterval(readMem, 2000);
    return () => clearInterval(t);
  }, []);

  const formatUptime = (s: number) => {
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return `${h.toString().padStart(2,'0')}:${m.toString().padStart(2,'0')}:${sec.toString().padStart(2,'0')}`;
  };

  const handleDiagRefresh = useCallback(async () => {
    setDiagRefreshing(true);
    try {
      const res = await fetch('/api/admin/diagnostics');
      if (res.ok) {
        const data = await res.json();
        if (data.services) {
          setServices(data.services);
        }
      }
    } catch (e) {
      console.warn('Erreur rafraîchissement diagnostic:', e);
    } finally {
      const now = new Date().toLocaleTimeString('fr-FR', { timeZone: 'Africa/Kinshasa', hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLogs(prev => [{ id: logIdRef.current++, level: 'INFO', message: 'Diagnostic système rafraîchi avec succès depuis le serveur.', time: now }, ...prev.slice(0, 19)]);
      setDiagRefreshing(false);
    }
  }, []);

  // -- Derived stats ---------------------------------------------------------
  const totalColis    = useMemo(() => colis.length, [colis]);
  const totalLivres   = useMemo(() => colis.filter(c => c.status === 'Livré').length, [colis]);
  const colisEnCours  = useMemo(() => colis.filter(c => ['En transit', 'Accepté', "En attente d'agence", 'Créé'].includes(c.status)).length, [colis]);
  const colisAnnules  = useMemo(() => colis.filter(c => c.status === 'Annulé').length, [colis]);
  const volumeTotalEncaisse = useMemo(() => colis.filter(c => c.status === 'Livré').reduce((sum, c) => sum + (c.montant || 0) + (c.prixColis || 0), 0), [colis]);

  // Colis sans agence (orphelins)
  const orphanColisTotal = useMemo(() => colis.filter(c => !c.agenceId || c.agenceId === '').length, [colis]);
  const orphanColisLivres = useMemo(() => colis.filter(c => (!c.agenceId || c.agenceId === '') && c.status === 'Livré').length, [colis]);

  // Points relais à crédit bas ou nul
  const dropPointsLowCredit = useMemo(() => dropPoints.filter(dp => dp.isActive && (dp.credits ?? 0) <= 5), [dropPoints]);

  const activeAgences = useMemo(() => agences.filter(a => a.status === 'active').length, [agences]);
  const pendingAgencesCount = useMemo(() => agences.filter(a => a.status === 'pending').length, [agences]);

  // Revenu = somme des commissions sur colis LIVRES uniquement (avec explication des colis orphelins)
  const commissionByAgence = useMemo(() => {
    const map: Record<string, { id: string; name: string; rate: number; colisCount: number; revenu: number; isOrphan?: boolean }> = {};
    agences.forEach(a => {
      const rate = a.billingType === 'Commission' ? (a.billingValue || 0) / 100 : 0;
      map[a.id] = { id: a.id, name: a.name, rate, colisCount: 0, revenu: 0 };
    });

    let orphanLivresCount = 0;
    colis.forEach(c => {
      if (c.status !== 'Livré') return;
      if (!c.agenceId || !map[c.agenceId]) {
        orphanLivresCount++;
        return;
      }
      const agence = agences.find(a => a.id === c.agenceId);
      if (!agence) return;
      const rate = agence.billingType === 'Commission' ? (agence.billingValue || 0) / 100 : 0;
      map[c.agenceId].colisCount++;
      map[c.agenceId].revenu += c.montant * rate;
    });

    const list = Object.values(map).filter(e => e.colisCount > 0).sort((a, b) => b.revenu - a.revenu);

    // Ajouter la ligne d'explication pour les colis livrés orphelins
    if (orphanLivresCount > 0) {
      list.push({
        id: 'orphans',
        name: 'Colis sans agence (Orphelins non commissionnés)',
        rate: 0,
        colisCount: orphanLivresCount,
        revenu: 0,
        isOrphan: true
      });
    }

    return list;
  }, [colis, agences]);

  const revenuTotal = useMemo(
    () => commissionByAgence.reduce((s, e) => s + e.revenu, 0),
    [commissionByAgence]
  );

  const getCommission = (c: ColisAdmin) => {
    if (c.status !== 'Livré') return null;
    const agence = agences.find(a => a.id === c.agenceId);
    if (!agence) return null;
    const rate = agence.billingType === 'Commission' ? (agence.billingValue || 0) / 100 : 0;
    return c.montant * rate;
  };

  // Filtrage multi-critères : Période, Statut, Agence, Recherche
  const filteredColis = useMemo(() => {
    const now = Date.now();
    return colis.filter(c => {
      // 1. Filtre période
      if (periodFilter !== 'all') {
        const itemDate = new Date(c.rawDate || c.date).getTime();
        if (!isNaN(itemDate)) {
          const diffDays = (now - itemDate) / (1000 * 3600 * 24);
          if (periodFilter === 'today' && diffDays > 1) return false;
          if (periodFilter === '7d' && diffDays > 7) return false;
          if (periodFilter === '30d' && diffDays > 30) return false;
        }
      }

      // 2. Filtre statut
      const matchStatus = colisFilter === 'Tous' ||
        c.status === colisFilter ||
        (colisFilter === 'En réclamation' && (c.status === 'EN_DISPUTE' || c.status === 'IN_DISPUTE' || c.claimStatus === 'OPEN')) ||
        (colisFilter === 'Refusé par le point relais' && c.status === 'REFUSED_BY_DROP_POINT');

      // 3. Filtre agence
      let matchAgency = true;
      if (colisAgencyFilter === 'ORPHAN') {
        matchAgency = !c.agenceId || c.agenceId === '';
      } else if (colisAgencyFilter !== 'Tous') {
        matchAgency = c.agenceId === colisAgencyFilter || c.agence === colisAgencyFilter;
      }

      // 4. Recherche textuelle
      const q = searchColis.toLowerCase().trim();
      const matchSearch = !q ||
        c.id.toLowerCase().includes(q) ||
        (c.trackingCode && c.trackingCode.toLowerCase().includes(q)) ||
        c.clientName.toLowerCase().includes(q) ||
        c.vendeur.toLowerCase().includes(q) ||
        (c.clientPhone && c.clientPhone.includes(q));

      return matchStatus && matchAgency && matchSearch;
    });
  }, [colis, colisFilter, colisAgencyFilter, periodFilter, searchColis]);

  // Pagination colis
  const pageSize = 15;
  const totalColisPages = Math.ceil(filteredColis.length / pageSize) || 1;
  const paginatedColis = useMemo(() => {
    const start = (colisPage - 1) * pageSize;
    return filteredColis.slice(start, start + pageSize);
  }, [filteredColis, colisPage]);

  // -- Réclamations & Litiges ---------------------------------------------------
  const disputeColis = useMemo(() => colis.filter(c =>
    c.status === 'En réclamation' || c.status === 'IN_DISPUTE' ||
    c.claimStatus === 'OPEN' ||
    c.status === 'Refusé par le point relais' || c.status === 'REFUSED_BY_DROP_POINT'
  ), [colis]);

  const staleColis = useMemo(() => colis.filter(c => {
    if (['Livré','Annulé','DELIVERED','CANCELLED'].includes(c.status)) return false;
    const rawMs = c.rawDate ? new Date(c.rawDate).getTime() : NaN;
    if (isNaN(rawMs)) return false;
    return (Date.now() - rawMs) > 48 * 3600 * 1000;
  }), [colis]);

  const filteredReclamations = useMemo(() => {
    const pool: ColisAdmin[] = reclamationSubTab === 'disputes'
      ? colis.filter(c => c.status === 'En réclamation' || c.status === 'IN_DISPUTE' || c.claimStatus === 'OPEN')
      : reclamationSubTab === 'refused'
      ? colis.filter(c => c.status === 'Refusé par le point relais' || c.status === 'REFUSED_BY_DROP_POINT')
      : reclamationSubTab === 'stale'
      ? staleColis
      : [...disputeColis, ...staleColis.filter(s => !disputeColis.some(d => d.id === s.id))];
    const q = searchReclamation.toLowerCase().trim();
    if (!q) return pool;
    return pool.filter(c =>
      (c.trackingCode || '').toLowerCase().includes(q) ||
      c.clientName.toLowerCase().includes(q) ||
      c.vendeur.toLowerCase().includes(q) ||
      c.status.toLowerCase().includes(q)
    );
  }, [colis, disputeColis, staleColis, reclamationSubTab, searchReclamation]);


  // Recharger les colis depuis la source
  const reloadColisData = async () => {
    try {
      const allPackages = await dataService.getAllPackages();
      setColis(allPackages.map(p => ({
        id: p.id,
        trackingCode: p.trackingCode || ('MC-' + p.id.slice(0, 8).toUpperCase()),
        clientName: p.clientName,
        clientPhone: p.clientPhone,
        clientAddress: p.clientAddress,
        clientCommune: (p as any).clientCommune,
        vendeur: p.vendeurName || '—',
        vendeurId: p.vendeurId,
        vendeurPhone: (p as any).vendeurPhone,
        agence: p.agence || '—',
        agenceId: p.agencyId || '',
        status: p.status,
        rawStatus: (p as any).rawStatus,
        claimStatus: (p as any).claimStatus,
        claimReason: (p as any).claimReason ?? null,
        refusalComment: (p as any).refusalComment ?? null,
        date: safeFormatDate(p.date || (p as any).created_at),
        rawDate: p.date,
        montant: p.prixLivraison || 0,
        prixColis: p.prixColis || 0,
        livreur: p.livreur || '—',
        livreurPhone: (p as any).livreurPhone,
        deliveryMode: p.deliveryMode,
      })));
    } catch (e) {
      console.error('reloadColisData error', e);
    }
  };

  // Arbitrage d'une réclamation (super admin)
  const handleResolveClaim = async () => {
    if (!arbitrationModal) return;
    if (!arbitrationModal.note || arbitrationModal.note.trim().length < 3) {
      setArbitrationModal(prev => prev ? { ...prev, error: 'Veuillez saisir une note d\'arbitrage (min. 3 caractères).' } : null);
      return;
    }
    setArbitrationModal(prev => prev ? { ...prev, submitting: true, error: null } : null);
    try {
      const idempotencyKey = `arb-${arbitrationModal.colis.id}-${Date.now()}`;
      const res = await fetch(`/api/packages/${arbitrationModal.colis.id}/resolve-claim`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resolution: arbitrationModal.resolution,
          note: arbitrationModal.note.trim(),
          idempotencyKey,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || `Erreur HTTP ${res.status}`);
      }
      setArbitrationModal(null);
      setToast('Arbitrage enregistré avec succès.');
      await reloadColisData();
    } catch (e: any) {
      setArbitrationModal(prev => prev ? { ...prev, submitting: false, error: e.message || 'Une erreur est survenue.' } : null);
    }
  };

  // Assigner une agence à un colis orphelin
  const handleAssignAgency = async (colisId: string, agencyId: string) => {
    if (!agencyId) return;
    try {
      await dataService.assignAgencyById(colisId, agencyId, 5.00); // 5 USD tarif standard
      const assignedAg = agences.find(a => a.id === agencyId);
      setColis(prev => prev.map(c => c.id === colisId ? {
        ...c,
        agenceId: agencyId,
        agence: assignedAg?.name || 'Agence assignée',
        status: 'PENDING_AGENCY'
      } : c));
      setToast(`Colis assigné avec succès à ${assignedAg?.name || 'l\'agence'}`);
      setAssignAgencyModal(null);
      setTimeout(() => setToast(null), 3000);
    } catch {
      alert("Erreur lors de l'assignation de l'agence");
    }
  };

  // -- Handlers -------------------------------------------------------------
  const toggleAgenceStatus = async (id: string) => {
    const agence = agences.find(a => a.id === id);
    if (!agence) return;
    const newStatus = agence.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await fetch('/api/admin/users/toggle-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          },
        body: JSON.stringify({ userId: id, isActive: newStatus === 'active' }),
      });
      if (res.ok) {
        setAgences(prev => prev.map(a => a.id === id ? { ...a, status: newStatus } : a));
        setToast(`Agence ${newStatus === 'active' ? 'activée' : 'suspendue'} avec succès.`);
        setTimeout(() => setToast(null), 3000);
      } else {
        alert("Erreur lors de la modification du statut");
      }
    } catch {
      alert("Erreur réseau");
    }
  };

  const toggleAgenceStatusConfirmed = (id: string) => {
    const agence = agences.find(a => a.id === id);
    if (!agence) return;
    const action = agence.status === 'active' ? 'suspendre' : 'réactiver';
    requirePin(`Confirmer : ${action} l'agence "${agence.name}"`, () => toggleAgenceStatus(id));
  };

  const handleApproveAgency = async (id: string) => {
    try {
      const res = await fetch('/api/admin/agencies', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agencyId: id, action: 'APPROVE' }),
      });
      const json = await res.json();
      if (!res.ok) {
        setToast(json.error || "Erreur lors de la validation de l'agence.");
        setTimeout(() => setToast(null), 4000);
        return;
      }

      await dataService.approveAgency(id);
      setAgences(prev => prev.map(a => a.id === id ? { ...a, status: 'active' } : a));
      const now = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      setLogs(prev => [{
        id: logIdRef.current++,
        level: 'INFO',
        message: `Superadmin a approuvé l'agence #${id}${json.emailSent && json.recipientEmail ? ` (e-mail envoyé à ${json.recipientEmail})` : ''}`,
        time: now,
      }, ...prev.slice(0, 19)]);
      setToast(
        json.emailSent && json.recipientEmail
          ? `Agence validée ! E-mail de confirmation envoyé à ${json.recipientEmail}.`
          : "Compte agence validé et activé avec succès !"
      );
      setTimeout(() => setToast(null), 4000);
    } catch {
      setToast("Erreur réseau lors de la validation de l'agence.");
      setTimeout(() => setToast(null), 4000);
    }
  };
  const handleApproveAgencyConfirmed = (id: string) => {
    const a = agences.find(x => x.id === id);
    requirePin(`Valider l'agence "${a?.name || id}"`, () => handleApproveAgency(id));
  };

  const handleRejectAgency = async (id: string) => {
    await dataService.rejectAgency(id);
    setAgences(prev => prev.map(a => a.id === id ? { ...a, status: 'rejected' } : a));
    const now = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    setLogs(prev => [{ id: logIdRef.current++, level: 'WARN', message: `Superadmin a refusé la demande agence #${id}`, time: now }, ...prev.slice(0, 19)]);
    setToast("Demande d'adhésion agence refusée.");
    setTimeout(() => setToast(null), 3000);
  };
  const handleRejectAgencyConfirmed = (id: string) => {
    const a = agences.find(x => x.id === id);
    requirePin(`Refuser la demande de "${a?.name || id}"`, () => handleRejectAgency(id));
  };

  // -- Advanced Options & Permanent Agency Deletion Handlers ------------------
  const handleUnlockAdvanced = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = advancedCodeInput.trim();
    if (!code) return;
    setAdvancedCodeError(null);
    try {
      const res = await fetch('/api/admin/verify-pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: code }),
      });
      const data = await res.json();
      if (data.success) {
        setIsAdvancedUnlocked(true);
        setShowAdvancedUnlockModal(false);
        setAdvancedCodeError(null);
        setToast('Options avancées déverrouillées.');
      } else {
        setAdvancedCodeError(data.error || 'Code de sécurité incorrect.');
      }
    } catch {
      setAdvancedCodeError('Erreur de connexion au serveur.');
    }
  };

  const handleDeleteAgencyPermanent = async () => {
    if (!agencyToDelete) return;
    if (deleteConfirmInput.trim().toLowerCase() !== agencyToDelete.name.trim().toLowerCase()) {
      setDeleteError(`Veuillez saisir exactement "${agencyToDelete.name}" pour confirmer.`);
      return;
    }
    setDeletingAgency(true);
    setDeleteError(null);
    try {
      const res = await fetch('/api/admin/agencies/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          agencyId: agencyToDelete.id,
          securityCode: advancedCodeInput.trim(),
          deletePackages: deleteAgencyPackages,
          reassignToAgencyId: reassignAgencyId || undefined
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setAgences(prev => prev.filter(a => a.id !== agencyToDelete.id));
        if (deleteAgencyPackages) {
          setColis(prev => prev.filter(c => c.agenceId !== agencyToDelete.id));
        } else if (reassignAgencyId) {
          const targetAg = agences.find(a => a.id === reassignAgencyId);
          setColis(prev => prev.map(c => c.agenceId === agencyToDelete.id ? {
            ...c,
            agenceId: reassignAgencyId,
            agence: targetAg?.name || c.agence
          } : c));
        }
        setToast(data.message || 'Agence définitivement supprimée avec succès.');
        setAgencyToDelete(null);
        setDeleteConfirmInput('');
      } else {
        setDeleteError(data.error || 'Erreur lors de la suppression.');
      }
    } catch {
      setDeleteError('Erreur de connexion réseau.');
    } finally {
      setDeletingAgency(false);
    }
  };

  const handlePurgeOrphans = async () => {
    if (!window.confirm(`Confirmez-vous la purge définitive de ${orphanColisTotal} colis orphelin(s) sans agence ? Cette action supprimera leurs audits et dépendances pour garder une base saine.`)) {
      return;
    }
    setPurgingOrphans(true);
    try {
      const res = await fetch('/api/admin/packages/cleanup-orphans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'purge' })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setColis(prev => prev.filter(c => Boolean(c.agenceId) && c.agenceId !== ''));
        setToast(data.message || 'Colis orphelins purgés avec succès.');
      } else {
        alert(data.error || 'Erreur lors de la purge des colis orphelins.');
      }
    } catch {
      alert('Erreur de connexion.');
    } finally {
      setPurgingOrphans(false);
    }
  };

  const handleDeleteVendorPermanent = async () => {
    if (!vendorToDelete) return;
    if (deleteVendorConfirmInput.trim().toLowerCase() !== vendorToDelete.name.trim().toLowerCase()) {
      setDeleteVendorError(`Veuillez saisir exactement "${vendorToDelete.name}" pour confirmer.`);
      return;
    }
    setDeletingVendor(true);
    setDeleteVendorError(null);
    try {
      const res = await fetch('/api/admin/vendors/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vendorId: vendorToDelete.id,
          securityCode: advancedCodeInput.trim()
        })
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setVendeurs(prev => prev.filter(v => v.id !== vendorToDelete.id));
        setToast(data.message || 'Vendeur définitivement supprimé avec succès.');
        setVendorToDelete(null);
        setDeleteVendorConfirmInput('');
      } else {
        setDeleteVendorError(data.error || 'Erreur lors de la suppression.');
      }
    } catch {
      setDeleteVendorError('Erreur de connexion réseau.');
    } finally {
      setDeletingVendor(false);
    }
  };

  // -- Fulfillment Management Handlers ----------------------------------------
  const loadFulfillmentData = async () => {
    setLoadingFulfillment(true);
    try {
      const res = await fetch('/api/admin/fulfillment');
      if (res.ok) {
        const json = await res.json();
        setFulfillmentData(json);
      }
    } catch (err) {
      console.error('Erreur chargement fulfillment admin:', err);
    } finally {
      setLoadingFulfillment(false);
    }
  };

  const handleUpdateSubscriptionStatus = async (subscriptionId: string, newStatus: string) => {
    try {
      const res = await fetch('/api/admin/fulfillment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'UPDATE_SUBSCRIPTION_STATUS', subscriptionId, newStatus })
      });
      if (res.ok) {
        setToast(`Statut abonnement mis à jour en "${newStatus}"`);
        loadFulfillmentData();
      }
    } catch {
      alert('Erreur réseau');
    }
  };

  const handleToggleSpaceStatus = async (spaceId: string, currentActive: boolean) => {
    try {
      const res = await fetch('/api/admin/fulfillment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'TOGGLE_SPACE_STATUS', spaceId, isActive: !currentActive })
      });
      if (res.ok) {
        setToast(`Espace ${!currentActive ? 'activé' : 'désactivé'}`);
        loadFulfillmentData();
      }
    } catch {
      alert('Erreur réseau');
    }
  };

  const handleAdjustInventory = async () => {
    if (!adjustInventoryModal) return;
    try {
      const res = await fetch('/api/admin/fulfillment', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'ADJUST_INVENTORY',
          inventoryId: adjustInventoryModal.id,
          newQuantity: adjustQuantityInput,
          reason: adjustReasonInput || 'Ajustement Super Admin'
        })
      });
      if (res.ok) {
        setToast('Stock ajusté avec succès.');
        setAdjustInventoryModal(null);
        loadFulfillmentData();
      } else {
        alert('Erreur lors de l\'ajustement');
      }
    } catch {
      alert('Erreur réseau');
    }
  };

  const handleSaveCommission = async () => {
    if (!commissionModal) return;
    setSavingCommission(true);
    try {
      const endpoint = '/api/admin/fulfillment';
      const body = commissionModal.type === 'subscription'
        ? { action: 'UPDATE_SUBSCRIPTION_COMMISSION', subscriptionId: commissionModal.id, commissionRate: commissionRateInput }
        : { action: 'UPDATE_SPACE_COMMISSION', spaceId: commissionModal.id, commissionRate: commissionRateInput };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      if (res.ok) {
        setToast(commissionModal.type === 'subscription'
          ? 'Commission sur la location d\'entrepôt mise à jour avec succès.'
          : 'Taux de commission de l\'espace mis à jour avec succès.');
        setCommissionModal(null);
        loadFulfillmentData();
      } else {
        const err = await res.json().catch(() => ({}));
        alert(err.error || 'Erreur lors de la mise à jour de la commission');
      }
    } catch {
      alert('Erreur réseau');
    } finally {
      setSavingCommission(false);
    }
  };

  const toggleDropPointStatus = (id: string) => {
    const dp = dropPoints.find(d => d.id === id);
    if (!dp) return;
    requirePin(`${dp.isActive ? 'Désactiver' : 'Activer'} le point relais "${dp.name}"`, () => {
      setDropPoints(prev => prev.map(d => d.id === id ? { ...d, isActive: !d.isActive } : d));
    });
  };

  const handleCreateAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAgentName.trim() || !newAgentDropPointId) return;
    setCreatingAgent(true);
    try {
      const res = await fetch('/api/drop-points/agents', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          },
        body: JSON.stringify({
          name: newAgentName.trim(),
          dropPointId: newAgentDropPointId,
        }),
      });
      const json = await res.json();
      if (res.ok && json.success) {
        // Save PIN in session memory so admin can re-view it later
        setSessionPins(prev => new Map(prev).set(json.agent.agentNumber, json.plainPin));
        setAgentCreatedCredentials({ agent: json.agent, plainPin: json.plainPin });
        setNewAgentName('');
        setShowCreateAgentModal(false);
        loadAgents();
        const now = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLogs(prev => [{ id: logIdRef.current++, level: 'INFO', message: `Superadmin a créé l'agent relais #${json.agent.agentNumber} (${json.agent.name})`, time: now }, ...prev.slice(0, 19)]);
        setToast(`Agent ${json.agent.name} créé avec succès !`);
        setTimeout(() => setToast(null), 4000);
      } else {
        alert(json.error || "Erreur lors de la création de l'agent.");
      }
    } catch {
      alert("Erreur réseau lors de la création de l'agent.");
    } finally {
      setCreatingAgent(false);
    }
  };

  const handleCreateDropPoint = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalQuartier = newDpQuartier === 'AUTRE' ? newDpQuartierCustom.trim() : newDpQuartier;
    if (!newDpCommune || !finalQuartier || !newDpAvenue.trim() || !newDpNumero.trim()) {
      alert("L'adresse complète est requise (Commune, Quartier, Avenue, Numéro).");
      return;
    }
    if (!newDpManager.trim()) {
      alert("Le nom du gérant est requis pour créer les identifiants de l'agent.");
      return;
    }
    setCreatingDropPoint(true);
    try {
      // 1. Créer le Point Relais
      const dpRes = await fetch('/api/drop-points', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', },
        body: JSON.stringify({
          name: newDpName,
          commune: newDpCommune,
          quartier: finalQuartier,
          avenue: newDpAvenue,
          numero: newDpNumero,
          phone: newDpPhone,
          managerName: newDpManager,
        }),
      });
      const dpJson = await dpRes.json();
      if (!dpRes.ok || !dpJson.dropPoint) {
        alert(dpJson.error || "Erreur lors de la création du point relais.");
        return;
      }
      const createdDp = dpJson.dropPoint;
      setDropPoints(prev => [createdDp, ...prev]);

      // 2. Créer automatiquement l'agent associé (gérant)
      const agentRes = await fetch('/api/drop-points/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', },
        body: JSON.stringify({ name: newDpManager.trim(), dropPointId: createdDp.id }),
      });
      const agentJson = await agentRes.json();

      setShowCreateDropPointModal(false);
      // 3. Afficher les identifiants générés
      if (agentRes.ok && agentJson.success) {
        setNewDpCredentials({
          dropPointName: createdDp.name,
          agentName: agentJson.agent.name,
          agentNumber: agentJson.agent.agentNumber,
          plainPin: agentJson.plainPin,
        });
        loadAgents();
      } else {
        setToast(`[OK] Point Relais créé ! Mais erreur agent: ${agentJson.error || 'Inconnue'}`);
        setTimeout(() => setToast(null), 5000);
      }
      // Réinitialisation
      setNewDpName(''); setNewDpPhone(''); setNewDpCommune('');
      setNewDpQuartier(''); setNewDpQuartierCustom('');
      setNewDpAvenue(''); setNewDpNumero(''); setNewDpManager('');
    } catch {
      alert("Erreur réseau lors de la création du point relais.");
    } finally {
      setCreatingDropPoint(false);
    }
  };

  const handleToggleAgentStatus = async (agent: DropPointAgent) => {
    const newStatus = !agent.isActive;
    try {
      const res = await fetch('/api/drop-points/agents', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          },
        body: JSON.stringify({
          agentId: agent.id,
          isActive: newStatus,
        }),
      });
      if (res.ok) {
        setAgents(prev => prev.map(a => a.id === agent.id ? { ...a, isActive: newStatus } : a));
        const now = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
        setLogs(prev => [{ id: logIdRef.current++, level: 'WARN', message: `Superadmin a ${newStatus ? 'activé' : 'désactivé'} l'agent relais #${agent.agentNumber}`, time: now }, ...prev.slice(0, 19)]);
        setToast(`Agent ${agent.name} ${newStatus ? 'activé' : 'désactivé'}.`);
        setTimeout(() => setToast(null), 3000);
      }
    } catch {
      await dataService.setDropPointAgentStatus(agent.id, newStatus);
      setAgents(prev => prev.map(a => a.id === agent.id ? { ...a, isActive: newStatus } : a));
    }
  };

  const toggleVendeurStatus = async (id: string) => {
    const vendeur = vendeurs.find(v => v.id === id);
    if (!vendeur) return;
    const newStatus = vendeur.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await fetch('/api/admin/users/toggle-status', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          },
        body: JSON.stringify({ userId: id, isActive: newStatus === 'active' }),
      });
      if (res.ok) {
        setVendeurs(prev => prev.map(v => v.id === id ? { ...v, status: newStatus } : v));
        setToast(`Vendeur ${newStatus === 'active' ? 'activé' : 'suspendu'} avec succès.`);
        setTimeout(() => setToast(null), 3000);
      } else {
        alert("Erreur lors de la modification du statut");
      }
    } catch {
      alert("Erreur réseau");
    }
  };

  const toggleVendeurStatusConfirmed = (id: string) => {
    const v = vendeurs.find(x => x.id === id);
    if (!v) return;
    const action = v.status === 'active' ? 'suspendre' : 'réactiver';
    requirePin(`Confirmer : ${action} le vendeur "${v.name}"`, () => toggleVendeurStatus(id));
  };

  const handleLogout = async () => {
    destroySession();
    // Clear the httpOnly admin_session cookie server-side
    try { await fetch('/api/auth/admin-logout', { method: 'POST' }); } catch {}
    router.replace('/admin-x9k2');
  };

  // -- Layout ----------------------------------------------------------------
  const role = adminUser?.role || 'superadmin';

  interface NavItem {
    key: TabKey;
    label: string;
    icon: React.ReactNode;
    count?: number;
    badgeColor?: string;
    permission?: string;
  }

  interface NavGroup {
    title: string;
    items: NavItem[];
  }

  const navGroups: NavGroup[] = [
    {
      title: 'Opérations',
      items: [
        { key: 'overview', label: 'Vue globale', icon: <LayoutDashboard size={15} /> },
        { key: 'colis', label: 'Tous les colis', icon: <Package size={15} />, count: colis.length },
        { key: 'reclamations', label: 'Réclamations', icon: <AlertTriangle size={15} />, count: disputeColis.length, badgeColor: disputeColis.length > 0 ? '#ef4444' : undefined, permission: 'canManageAgences' },
        { key: 'agences', label: 'Agences actives', icon: <Building2 size={15} />, count: activeAgences, permission: 'canManageAgences' },
        { key: 'fulfillment', label: 'Entrepôts', icon: <Boxes size={15} />, count: fulfillmentData?.subscriptions?.length, permission: 'canManageAgences' },
        { key: 'demandes', label: 'Adhésions', icon: <UserPlus size={15} />, count: pendingAgencesCount, badgeColor: pendingAgencesCount > 0 ? '#f97316' : undefined, permission: 'canManageAgences' },
        { key: 'relais', label: 'Points relais', icon: <MapPin size={15} />, count: dropPoints.length, permission: 'canManageRelais' },
        { key: 'vendeurs', label: 'Vendeurs', icon: <Users size={15} />, count: vendeurs.length, permission: 'canManageVendeurs' },
      ],
    },
    {
      title: 'Finance',
      items: [
        { key: 'audit', label: 'Audit financier', icon: <Shield size={15} />, permission: 'canManageSettings' },
        { key: 'reconciliation', label: 'Écarts livreurs', icon: <AlertCircle size={15} />, permission: 'canManageSettings' },
      ],
    },
    {
      title: 'Système',
      items: [
        { key: 'diagnostique', label: 'Diagnostic', icon: <Activity size={15} />, permission: 'canViewDiagnostics' },
        { key: 'parametres', label: 'Paramètres', icon: <Settings size={15} />, permission: 'canManageSettings' },
      ],
    },
    {
      title: 'API Partenaires',
      items: [
        { key: 'developer_keys', label: 'API Développeurs', icon: <Key size={15} />, permission: 'canManageSettings' },
      ],
    },
  ];

  const getActiveTabTitle = () => {
    for (const group of navGroups) {
      const found = group.items.find(i => i.key === activeTab);
      if (found) return found.label;
    }
    return 'Tableau de bord';
  };

  // Thème Sombre / Clair
  const [isLightTheme, setIsLightTheme] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem('moncolis_admin_theme');
      if (saved === 'light') setIsLightTheme(true);
    } catch { /* ignore */ }
  }, []);
  const toggleAdminTheme = () => {
    setIsLightTheme((prev) => {
      const next = !prev;
      try { localStorage.setItem('moncolis_admin_theme', next ? 'light' : 'dark'); } catch { /* ignore */ }
      return next;
    });
  };

  return (
    <div className={isLightTheme ? 'admin-light-theme' : ''} style={{ minHeight: '100vh', background: isLightTheme ? '#f1f5f9' : '#020202', color: isLightTheme ? '#0f172a' : '#ffffff' }}>
      {isLightTheme && (
        <style>{`
          .admin-light-theme main { background: #f8fafc !important; color: #0f172a !important; }
          .admin-light-theme main h1,
          .admin-light-theme main h2,
          .admin-light-theme main h3,
          .admin-light-theme main h4 { color: #0f172a !important; }
          .admin-light-theme main input,
          .admin-light-theme main select,
          .admin-light-theme main textarea {
            background: #ffffff !important;
            color: #0f172a !important;
            border-color: #cbd5e1 !important;
          }
          .admin-light-theme main table th { color: #475569 !important; }
          .admin-light-theme main table td { color: #0f172a !important; border-color: #e2e8f0 !important; }
          .admin-light-theme main [style*="background: #0d0d0d"],
          .admin-light-theme main [style*="background:#0d0d0d"],
          .admin-light-theme main [style*="background: rgba(255,255,255,0.03)"],
          .admin-light-theme main [style*="background:rgba(255,255,255,0.03)"] {
            background: #ffffff !important;
            border-color: #e2e8f0 !important;
            color: #0f172a !important;
          }
          .admin-light-theme main [style*="color: #fff"],
          .admin-light-theme main [style*="color:#fff"],
          .admin-light-theme main [style*="color: #ffffff"],
          .admin-light-theme main [style*="color:#ffffff"] {
            color: #0f172a !important;
          }
          .admin-light-theme main button[style*="background: #f97316"],
          .admin-light-theme main button[style*="background:#f97316"],
          .admin-light-theme main button[style*="background: linear-gradient"] {
            color: #ffffff !important;
          }
        `}</style>
      )}

      {/* Sidebar */}
      <aside style={{
        position: 'fixed', top: 0, left: 0, bottom: 0, width: '230px',
        background: 'rgba(10,10,10,0.96)', borderRight: '1px solid rgba(255,255,255,0.08)',
        display: 'flex', flexDirection: 'column', zIndex: 50,
        backdropFilter: 'blur(20px)',
      }}>
        {/* Logo */}
        <div style={{ padding: '1.25rem 1.25rem', borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
            <div style={{
              width: '38px', height: '38px', borderRadius: '10px',
              background: 'linear-gradient(135deg, #f97316, #c2410c)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              flexShrink: 0,
              boxShadow: '0 4px 14px rgba(249, 115, 22, 0.35)',
            }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none">
                <path d="M12 1L3 5v6c0 5.25 3.75 10.15 9 11.35C17.25 21.15 21 16.25 21 11V5L12 1z" fill="white"/>
              </svg>
            </div>
            <div>
              <p style={{ fontWeight: '800', fontSize: '0.92rem', margin: 0, letterSpacing: '-0.01em', color: '#ffffff' }}>Moncolis Admin</p>
              <p style={{ fontSize: '0.72rem', color: '#f97316', margin: '0.1rem 0 0', fontWeight: '600' }}>
                Super administrateur
              </p>
            </div>
          </div>
        </div>

        {/* Navigation Grouped */}
        <nav style={{ flex: 1, padding: '0.9rem 0.75rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
          {navGroups.map(group => {
            const visibleItems = group.items.filter(item => !item.permission || hasPermission(role, item.permission as any));
            if (visibleItems.length === 0) return null;
            return (
              <div key={group.title}>
                <p style={{
                  fontSize: '0.68rem',
                  color: '#64748b',
                  margin: '0 0.5rem 0.4rem',
                  fontWeight: '600',
                }}>
                  {group.title}
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '0.15rem' }}>
                  {visibleItems.map(item => {
                    const isActive = activeTab === item.key;
                    return (
                      <button
                        key={item.key}
                        onClick={() => setActiveTab(item.key)}
                        style={{
                          width: '100%', padding: '0.5rem 0.75rem', borderRadius: '10px',
                          border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                          textAlign: 'left', fontSize: '0.84rem',
                          background: isActive ? 'rgba(255,255,255,0.08)' : 'transparent',
                          color: isActive ? '#ffffff' : 'rgba(255,255,255,0.6)',
                          fontWeight: isActive ? '600' : '400',
                          transition: 'all 0.15s ease',
                          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        }}
                      >
                        <span style={{ display: 'flex', alignItems: 'center', gap: '0.65rem' }}>
                          <span style={{ color: isActive ? '#ffffff' : 'rgba(255,255,255,0.4)', display: 'flex' }}>
                            {item.icon}
                          </span>
                          {item.label}
                        </span>
                        {item.count !== undefined && (
                          <span style={{
                            fontSize: '0.72rem',
                            fontWeight: '600',
                            padding: '0.1rem 0.45rem',
                            borderRadius: '8px',
                            background: item.badgeColor ? 'rgba(249,115,22,0.2)' : 'rgba(255,255,255,0.06)',
                            color: item.badgeColor || '#94a3b8',
                          }}>
                            {item.count}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>

        {/* Administration avancée (PIN-protected links) */}
        {(hasPermission(role, 'canManageAdmins') || hasPermission(role, 'canViewSecurityLogs')) && (
        <div style={{ padding: '0.75rem', borderTop: '1px solid rgba(255,255,255,0.06)' }}>
          <p style={{ fontSize: '0.66rem', textTransform: 'uppercase', letterSpacing: '0.1em', color: 'rgba(255,255,255,0.35)', margin: '0 0.5rem 0.4rem', fontWeight: '800' }}>
            Accès Sécurisé
          </p>
          {([
            ...(hasPermission(role, 'canManageAdmins') ? [{ href: '/admin-x9k2/admins',   label: 'Gestion des Admins',  color: '#fb923c', iconPath: 'M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z' }] : []),
            ...(hasPermission(role, 'canViewSecurityLogs') ? [{ href: '/admin-x9k2/activites', label: "Journal d'Activités", color: '#fb923c', iconPath: 'M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z' }] : []),
            ...(hasPermission(role, 'canViewSecurityLogs') ? [{ href: '/admin-x9k2/securite', label: 'Sécurité Système', color: '#f97316', iconPath: 'M12 1L3 5v6c0 5.25 3.75 10.15 9 11.35C17.25 21.15 21 16.25 21 11V5L12 1z' }] : []),
            ...(hasPermission(role, 'canManageAdmins') ? [{ href: '/admin-x9k2/roles',    label: 'Rôles & Comptes',      color: '#22c55e', iconPath: 'M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75' }] : []),
          ] as { href: string; label: string; color: string; iconPath: string }[]).map(({ href, label, color, iconPath }) => (
            <button
              key={href}
              onClick={() => setNavPinModal({ href, label })}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.55rem',
                padding: '0.45rem 0.65rem', borderRadius: '8px',
                fontSize: '0.8rem', width: '100%',
                color: 'rgba(255,255,255,0.5)',
                border: 'none', background: 'transparent',
                cursor: 'pointer', fontFamily: 'inherit',
                transition: 'all 0.15s', marginBottom: '0.15rem',
              }}
              onMouseEnter={e => {
                (e.currentTarget as HTMLElement).style.background = 'rgba(255,255,255,0.05)';
                (e.currentTarget as HTMLElement).style.color = color;
              }}
              onMouseLeave={e => {
                (e.currentTarget as HTMLElement).style.background = 'transparent';
                (e.currentTarget as HTMLElement).style.color = 'rgba(255,255,255,0.5)';
              }}
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
                <path d={iconPath} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
              <span style={{ flex: 1, textAlign: 'left' }}>{label}</span>
              <Lock size={10} style={{ opacity: 0.4 }} />
            </button>
          ))}
        </div>
        )}

        {/* Logout */}
        <div style={{ padding: '0.9rem 0.75rem', borderTop: '1px solid rgba(255,255,255,0.07)' }}>
          {!confirmLogout ? (
            <button
              onClick={() => setConfirmLogout(true)}
              style={{
                width: '100%', padding: '0.55rem', borderRadius: '10px',
                border: '1px solid rgba(255,255,255,0.1)', background: 'transparent',
                color: 'rgba(255,255,255,0.45)', cursor: 'pointer',
                fontFamily: 'inherit', fontSize: '0.82rem', transition: 'all 0.2s',
              }}
            >
              Déconnexion
            </button>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
              <p style={{ fontSize: '0.75rem', opacity: 0.6, textAlign: 'center', margin: 0 }}>Confirmer la déconnexion ?</p>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button onClick={handleLogout} style={{ flex: 1, padding: '0.4rem', borderRadius: '8px', border: 'none', background: '#f97316', color: 'white', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem', fontWeight: '700' }}>Oui</button>
                <button onClick={() => setConfirmLogout(false)} style={{ flex: 1, padding: '0.4rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: 'rgba(255,255,255,0.5)', cursor: 'pointer', fontFamily: 'inherit', fontSize: '0.78rem' }}>Non</button>
              </div>
            </div>
          )}
        </div>
      </aside>

      {/* Main content */}
      <main style={{ marginLeft: '230px', padding: '2rem 2.5rem', minHeight: '100vh', background: isLightTheme ? '#f8fafc' : '#050505', color: isLightTheme ? '#0f172a' : '#ffffff' }}>
        <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '0.75rem' }}>
          <button
            onClick={toggleAdminTheme}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '6px',
              padding: '0.45rem 0.9rem', borderRadius: '999px', cursor: 'pointer',
              background: isLightTheme ? '#ffffff' : 'rgba(255,255,255,0.06)',
              border: isLightTheme ? '1px solid #cbd5e1' : '1px solid rgba(255,255,255,0.12)',
              color: isLightTheme ? '#0f172a' : '#f8fafc',
              fontSize: '0.78rem', fontWeight: 700,
            }}
          >
            {isLightTheme ? <><Moon size={14} /> Mode Sombre</> : <><Sun size={14} /> Mode Clair</>}
          </button>
        </div>

        {/* Page header avec filtres temporels intégrés à droite */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          flexWrap: 'wrap', gap: '1rem', marginBottom: '1.75rem'
        }}>
          <div>
            <h1 style={{ fontWeight: '800', fontSize: '1.75rem', margin: 0, color: '#ffffff', letterSpacing: '-0.02em' }}>
              {getActiveTabTitle()}
            </h1>
            <p style={{ color: '#64748b', marginTop: '0.2rem', fontSize: '0.84rem' }}>
              Panneau d&apos;administration · accès restreint
            </p>
          </div>

          {activeTab === 'overview' && (
            <div style={{
              display: 'flex', alignItems: 'center', background: '#0f0f0f',
              border: '1px solid rgba(255,255,255,0.08)', borderRadius: '9999px', padding: '3px'
            }}>
              {[
                { key: 'today', label: "Aujourd'hui" },
                { key: '7d', label: '7 jours' },
                { key: '30d', label: '30 jours' },
                { key: 'all', label: 'Tout' },
              ].map(p => {
                const isSelected = periodFilter === p.key;
                return (
                  <button
                    key={p.key}
                    onClick={() => setPeriodFilter(p.key as any)}
                    style={{
                      padding: '0.45rem 1.1rem', borderRadius: '9999px', border: 'none',
                      fontSize: '0.8rem', fontWeight: isSelected ? '700' : '500',
                      background: isSelected ? '#ffffff' : 'transparent',
                      color: isSelected ? '#000000' : '#94a3b8',
                      cursor: 'pointer', transition: 'all 0.15s ease'
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* -- TAB: Overview -------------------------------------------------- */}
        {loadingData ? (
          <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', padding: '4rem', opacity: 0.6 }}>
            <RefreshCw className="animate-spin" size={24} style={{ marginRight: '0.75rem' }} />
            <span>Chargement des données...</span>
          </div>
        ) : (
          <>
            {activeTab === 'overview' && (
              <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.75rem' }}>
                <AdminOverviewDashboard isLight={isLightTheme} />

                {/* Bloc KPI 4 colonnes épuré (conforme à la référence) */}
                <div style={{
                  background: '#0d0d0d',
                  border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: '16px',
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
                  overflow: 'hidden'
                }}>
                  {/* Col 1 : Volume encaissé */}
                  <div style={{ padding: '1.5rem 1.75rem', borderRight: '1px solid rgba(255,255,255,0.06)' }}>
                    <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 0.5rem', fontWeight: '500' }}>
                      Volume encaissé
                    </p>
                    <p style={{ fontSize: '1.85rem', fontWeight: '800', color: '#ffffff', margin: 0, lineHeight: 1.1 }}>
                      {volumeTotalEncaisse.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $
                    </p>
                    <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.4rem 0 0' }}>
                      ≈ {Math.round(volumeTotalEncaisse * plafondFC).toLocaleString('fr-FR')} FC
                    </p>
                  </div>

                  {/* Col 2 : Commissions */}
                  <div style={{ padding: '1.5rem 1.75rem', borderRight: '1px solid rgba(255,255,255,0.06)' }}>
                    <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 0.5rem', fontWeight: '500' }}>
                      Commissions
                    </p>
                    <p style={{ fontSize: '1.85rem', fontWeight: '800', color: '#ffffff', margin: 0, lineHeight: 1.1 }}>
                      {revenuTotal.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $
                    </p>
                    <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.4rem 0 0' }}>
                      ≈ {Math.round(revenuTotal * plafondFC).toLocaleString('fr-FR')} FC
                    </p>
                  </div>

                  {/* Col 3 : Colis livrés */}
                  <div style={{ padding: '1.5rem 1.75rem', borderRight: '1px solid rgba(255,255,255,0.06)' }}>
                    <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 0.5rem', fontWeight: '500' }}>
                      Colis livrés
                    </p>
                    <p style={{ fontSize: '1.85rem', fontWeight: '800', color: '#ffffff', margin: 0, lineHeight: 1.1 }}>
                      {totalLivres}
                    </p>
                    <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.4rem 0 0' }}>
                      sur {totalColis} · {totalColis > 0 ? Math.round((totalLivres / totalColis) * 100) : 0} % de succès
                    </p>
                  </div>

                  {/* Col 4 : En cours */}
                  <div style={{ padding: '1.5rem 1.75rem' }}>
                    <p style={{ fontSize: '0.8rem', color: '#94a3b8', margin: '0 0 0.5rem', fontWeight: '500' }}>
                      En cours
                    </p>
                    <p style={{ fontSize: '1.85rem', fontWeight: '800', color: '#ffffff', margin: 0, lineHeight: 1.1 }}>
                      {colisEnCours}
                    </p>
                    <p style={{ fontSize: '0.75rem', color: '#64748b', margin: '0.4rem 0 0' }}>
                      transit, acceptés, en attente
                    </p>
                  </div>
                </div>

                {/* Section À traiter (simple, net, épuré) */}
                {(dropPointsLowCredit.length > 0 || orphanColisTotal > 0) && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                    <h2 style={{ fontSize: '1.15rem', fontWeight: '700', color: '#ffffff', margin: '0.25rem 0 0' }}>À traiter</h2>

                    {dropPointsLowCredit.length > 0 && (
                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '0.5rem 0', gap: '1rem', flexWrap: 'wrap'
                      }}>
                        <div>
                          <p style={{ fontSize: '0.92rem', fontWeight: '700', color: '#ffffff', margin: 0 }}>
                            {dropPointsLowCredit.length} points relais à crédit critique
                          </p>
                          <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0.2rem 0 0' }}>
                            {dropPointsLowCredit.map(dp => `${dp.name} (${dp.credits || 0} cr)`).join(' et ')}. Risque d&apos;interruption des retraits.
                          </p>
                        </div>
                        <button
                          onClick={() => setActiveTab('relais')}
                          style={{
                            padding: '0.55rem 1.35rem', borderRadius: '9999px', border: 'none',
                            background: '#f97316', color: '#ffffff', fontSize: '0.84rem', fontWeight: '700',
                            cursor: 'pointer', flexShrink: 0
                          }}
                        >
                          Gérer les relais
                        </button>
                      </div>
                    )}

                    {orphanColisTotal > 0 && (
                      <div style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                        padding: '0.5rem 0', gap: '1rem', flexWrap: 'wrap'
                      }}>
                        <div>
                          <p style={{ fontSize: '0.92rem', fontWeight: '700', color: '#f87171', margin: 0 }}>
                            {orphanColisTotal} colis sans agence
                          </p>
                          <p style={{ fontSize: '0.8rem', color: '#64748b', margin: '0.2rem 0 0' }}>
                            Dont {orphanColisLivres} livré non commissionné.
                          </p>
                        </div>
                        <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
                          <button
                            onClick={() => {
                              setColisAgencyFilter('ORPHAN');
                              setActiveTab('colis');
                            }}
                            style={{
                              padding: '0.55rem 1.35rem', borderRadius: '9999px', border: 'none',
                              background: '#f97316', color: '#ffffff', fontSize: '0.84rem', fontWeight: '700',
                              cursor: 'pointer', flexShrink: 0
                            }}
                          >
                            Assigner
                          </button>
                          <button
                            onClick={handlePurgeOrphans}
                            disabled={purgingOrphans}
                            style={{
                              padding: '0.55rem 1.1rem', borderRadius: '9999px', border: '1px solid rgba(239,68,68,0.4)',
                              background: 'rgba(239,68,68,0.15)', color: '#f87171', fontSize: '0.84rem', fontWeight: '700',
                              cursor: purgingOrphans ? 'not-allowed' : 'pointer', flexShrink: 0
                            }}
                          >
                            {purgingOrphans ? 'Purge en cours...' : 'Purger les orphelins'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* Section Revenus par agence */}
                <div style={{
                  background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.08)',
                  borderRadius: '16px', padding: '1.5rem', display: 'flex', flexDirection: 'column', gap: '1.25rem'
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '0.75rem' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '700', color: '#ffffff' }}>Revenus par agence</h3>
                      <p style={{ margin: '0.25rem 0 0', color: '#64748b', fontSize: '0.78rem' }}>
                        Calculé sur {totalLivres} colis livrés (27 assignés aux agences + 1 orphelin) · 1 $ = {plafondFC.toLocaleString('fr-FR')} FC
                      </p>
                    </div>
                    <div style={{ textAlign: 'right' }}>
                      <p style={{ margin: 0, fontWeight: '800', fontSize: '1.35rem', color: '#ffffff' }}>
                        {revenuTotal.toFixed(2)} USD
                      </p>
                      <p style={{ margin: '0.15rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>
                        commissions perçues · {Math.round(revenuTotal * plafondFC).toLocaleString('fr-FR')} FC
                      </p>
                    </div>
                  </div>

                  {commissionByAgence.length === 0 ? (
                    <p style={{ padding: '1.5rem', textAlign: 'center', color: '#64748b', fontSize: '0.875rem' }}>Aucun colis livré pour le moment.</p>
                  ) : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
                      {commissionByAgence.map(entry => {
                        const pct = revenuTotal > 0 ? (entry.revenu / revenuTotal) * 100 : 0;
                        return (
                          <div key={entry.name} style={{
                            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '1.25rem',
                            padding: '0.4rem 0'
                          }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', minWidth: '180px' }}>
                              <div style={{
                                width: '36px', height: '36px', borderRadius: '50%',
                                background: entry.isOrphan ? 'rgba(239, 68, 68, 0.15)' : 'rgba(255, 255, 255, 0.06)',
                                color: entry.isOrphan ? '#ef4444' : '#94a3b8',
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                fontWeight: '700', fontSize: '0.88rem', flexShrink: 0
                              }}>
                                {entry.isOrphan ? '!' : entry.name.charAt(0)}
                              </div>
                              <div>
                                <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                                  <span style={{ fontWeight: '700', fontSize: '0.9rem', color: '#ffffff' }}>{entry.name}</span>
                                  {entry.isOrphan && (
                                    <span style={{ fontSize: '0.7rem', color: '#ef4444', fontWeight: '500' }}>
                                      Échappe au calcul
                                    </span>
                                  )}
                                </div>
                                <p style={{ color: '#64748b', fontSize: '0.75rem', margin: '0.15rem 0 0' }}>
                                  {entry.colisCount} colis livré{entry.colisCount > 1 ? 's' : ''} · {entry.isOrphan ? 'agence non renseignée' : `commission ${Math.round(entry.rate * 100)} %`}
                                </p>
                              </div>
                            </div>

                            <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flex: 1, maxWidth: '340px' }}>
                              <div style={{ flex: 1 }}>
                                <p style={{ fontSize: '0.72rem', color: '#64748b', margin: '0 0 0.3rem', textAlign: 'right' }}>
                                  {pct.toFixed(1).replace('.', ',')} % des commissions
                                </p>
                                <div style={{ height: '3px', background: 'rgba(255,255,255,0.08)', borderRadius: '2px', overflow: 'hidden' }}>
                                  <div style={{ height: '100%', width: `${pct}%`, background: '#f97316', borderRadius: '2px' }} />
                                </div>
                              </div>
                              <strong style={{ fontSize: '0.95rem', fontWeight: '700', color: '#ffffff', minWidth: '65px', textAlign: 'right' }}>
                                {entry.revenu.toFixed(2).replace('.', ',')} $
                              </strong>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Activity table (recent colis) */}
                <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '16px', overflow: 'hidden' }}>
                  <div style={{ padding: '1.1rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: '700' }}>Activité récente</h3>
                      <p style={{ margin: '0.15rem 0 0', fontSize: '0.75rem', opacity: 0.45 }}>Cliquez sur un colis pour inspecter sa chronologie et ses montants</p>
                    </div>
                    <button onClick={() => setActiveTab('colis')} style={{ background: 'transparent', border: 'none', color: '#f97316', cursor: 'pointer', fontSize: '0.84rem', fontWeight: '700', fontFamily: 'inherit', display: 'flex', alignItems: 'center', gap: '0.3rem' }}>
                      Voir tous les colis &rarr;
                    </button>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                      <thead>
                        <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.15)' }}>
                          {['Date & Heure', 'Code Suivi', 'Client', 'Vendeur', 'Agence', 'Livraison', 'Marchandise', 'Commission', 'Statut'].map(h => (
                            <th key={h} style={{ padding: '0.75rem 1.25rem', textAlign: 'left', opacity: 0.5, fontWeight: '700', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {colis.slice(0, 7).map((c, i) => {
                          const comm = getCommission(c);
                          return (
                            <tr
                              key={c.id}
                              onClick={() => setSelectedPackage(c)}
                              style={{ borderBottom: i < 6 ? '1px solid rgba(255,255,255,0.04)' : 'none', cursor: 'pointer', transition: 'background 0.15s' }}
                              onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'rgba(255,255,255,0.03)'; }}
                              onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent'; }}
                            >
                              <td style={{ padding: '0.85rem 1.25rem', opacity: 0.6, fontSize: '0.78rem', whiteSpace: 'nowrap' }}>
                                {safeFormatDateTime(c.rawDate || c.date)}
                              </td>
                              <td style={{ padding: '0.85rem 1.25rem', whiteSpace: 'nowrap' }}>
                                <span style={{ fontFamily: 'monospace', color: '#fb923c', fontWeight: '800', background: 'rgba(251,146,60,0.1)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                                  {c.trackingCode}
                                </span>
                              </td>
                              <td style={{ padding: '0.85rem 1.25rem', whiteSpace: 'nowrap', fontWeight: '500' }}>{c.clientName}</td>
                              <td style={{ padding: '0.85rem 1.25rem', opacity: 0.7, whiteSpace: 'nowrap' }}>{c.vendeur}</td>
                              <td style={{ padding: '0.85rem 1.25rem', whiteSpace: 'nowrap' }}>
                                {c.agenceId ? (
                                  <span style={{ color: '#cbd5e1' }}>{c.agence}</span>
                                ) : (
                                  <span style={{ color: '#f87171', fontWeight: '700', background: 'rgba(239,68,68,0.12)', padding: '0.15rem 0.45rem', borderRadius: '4px', fontSize: '0.72rem' }}>
                                    Orphelin
                                  </span>
                                )}
                              </td>
                              <td style={{ padding: '0.85rem 1.25rem', fontWeight: '700', color: '#38bdf8', whiteSpace: 'nowrap' }}>
                                {c.montant.toFixed(2)} $
                              </td>
                              <td style={{ padding: '0.85rem 1.25rem', opacity: 0.7, whiteSpace: 'nowrap' }}>
                                {c.prixColis ? `${c.prixColis.toFixed(2)} $` : '—'}
                              </td>
                              <td style={{ padding: '0.85rem 1.25rem', fontWeight: '700', color: comm !== null ? '#10b981' : 'rgba(255,255,255,0.2)', whiteSpace: 'nowrap' }}>
                                {comm !== null ? `+${comm.toFixed(2)} $` : '—'}
                              </td>
                              <td style={{ padding: '0.85rem 1.25rem' }}>
                                <ColisStatusBadge status={c.status} />
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Paramètres Globaux Plafond FC */}
                <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '16px', overflow: 'hidden', padding: '1.5rem' }}>
                  <h3 style={{ margin: '0 0 0.4rem', fontSize: '1rem', fontWeight: '700' }}>Taux de change de référence plateforme</h3>
                  <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', opacity: 0.5 }}>
                    Valeur maximale de conversion USD &rarr; Franc Congolais appliquée par défaut aux transactions financières.
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', maxWidth: '320px', flex: 1 }}>
                      <input
                        type="number"
                        value={plafondFC}
                        onChange={e => setPlafondFC(Number(e.target.value) || 0)}
                        style={{ padding: '0.6rem 1rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.12)', background: 'rgba(0,0,0,0.3)', color: '#fff', fontSize: '1.1rem', fontWeight: '800', width: '100%' }}
                      />
                      <span style={{ fontWeight: '700', color: '#94a3b8', fontSize: '0.85rem', whiteSpace: 'nowrap' }}>FC / 1 USD</span>
                    </div>
                  </div>
                </div>
              </div>
            )}

        {/* Modal Arbitrage Réclamations */}
        {arbitrationModal && (
          <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 300, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
            <div style={{ background: '#111', border: '1px solid rgba(239,68,68,0.4)', borderRadius: '16px', padding: '2rem', width: '100%', maxWidth: '500px' }}>
              <h3 style={{ color: '#f87171', fontWeight: '800', fontSize: '1.1rem', margin: '0 0 0.3rem' }}>Arbitrage du litige</h3>
              <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.8rem', margin: '0 0 1.25rem' }}>
                Colis <strong style={{ color: '#fff' }}>{arbitrationModal.colis.trackingCode}</strong> — {arbitrationModal.colis.vendeur}
              </p>

              <div style={{ marginBottom: '1.25rem' }}>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)', marginBottom: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Décision d&apos;arbitrage</div>
                {([
                  { key: 'RESTORE_AVAILABLE', label: 'Remettre en disponible', desc: 'Le colis est à nouveau accessible pour retrait' },
                  { key: 'RETURN_DRIVER', label: 'Retour au livreur', desc: 'Réassigner pour une nouvelle tentative de livraison' },
                  { key: 'CANCEL', label: 'Annuler définitivement', desc: 'Clore le colis sans livraison' },
                  { key: 'CONFIRM_DELIVERED', label: 'Confirmer la livraison', desc: 'Valider la livraison malgré le litige' },
                ] as const).map(opt => (
                  <label key={opt.key} style={{ display: 'flex', alignItems: 'flex-start', gap: '0.75rem', padding: '0.65rem 0.9rem', borderRadius: '8px', marginBottom: '0.4rem', background: arbitrationModal.resolution === opt.key ? 'rgba(249,115,22,0.1)' : 'rgba(255,255,255,0.03)', border: `1px solid ${arbitrationModal.resolution === opt.key ? 'rgba(249,115,22,0.4)' : 'rgba(255,255,255,0.08)'}`, cursor: 'pointer' }}>
                    <input
                      type="radio"
                      name="arbitration-resolution"
                      value={opt.key}
                      checked={arbitrationModal.resolution === opt.key}
                      onChange={() => setArbitrationModal(prev => prev ? { ...prev, resolution: opt.key } : null)}
                      style={{ marginTop: '2px', accentColor: '#f97316' }}
                    />
                    <div>
                      <div style={{ fontSize: '0.85rem', color: '#fff', fontWeight: '600' }}>{opt.label}</div>
                      <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.4)' }}>{opt.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div style={{ marginBottom: '1rem' }}>
                <div style={{ fontSize: '0.78rem', color: 'rgba(255,255,255,0.45)', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>Note d&apos;arbitrage *</div>
                <textarea
                  value={arbitrationModal.note}
                  onChange={e => setArbitrationModal(prev => prev ? { ...prev, note: e.target.value } : null)}
                  placeholder="Expliquez la décision prise..."
                  rows={3}
                  style={{ width: '100%', background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)', borderRadius: '8px', padding: '0.65rem 0.9rem', color: '#fff', fontSize: '0.85rem', resize: 'vertical', boxSizing: 'border-box' }}
                />
              </div>

              {arbitrationModal.error && (
                <div style={{ background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)', borderRadius: '8px', padding: '0.6rem 0.9rem', color: '#f87171', fontSize: '0.8rem', marginBottom: '1rem' }}>
                  {arbitrationModal.error}
                </div>
              )}

              <div style={{ display: 'flex', gap: '0.75rem' }}>
                <button
                  onClick={() => setArbitrationModal(null)}
                  disabled={arbitrationModal.submitting}
                  style={{ flex: 1, height: '42px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: '#fff', fontSize: '0.85rem', cursor: 'pointer' }}
                >
                  Annuler
                </button>
                <button
                  onClick={handleResolveClaim}
                  disabled={arbitrationModal.submitting || !arbitrationModal.note.trim()}
                  style={{ flex: 2, height: '42px', borderRadius: '8px', border: 'none', background: arbitrationModal.submitting ? '#555' : '#ef4444', color: '#fff', fontSize: '0.85rem', fontWeight: '800', cursor: arbitrationModal.submitting ? 'not-allowed' : 'pointer' }}
                >
                  {arbitrationModal.submitting ? 'Traitement en cours...' : 'Confirmer l\'arbitrage'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Toast notification */}
        {toast && (
          <div style={{
            position: 'fixed', top: '1.5rem', right: '1.5rem', zIndex: 9999,
            background: 'linear-gradient(135deg, #10b981, #059669)',
            color: '#fff', padding: '0.85rem 1.4rem', borderRadius: '12px',
            boxShadow: '0 10px 25px rgba(16, 185, 129, 0.4)',
            display: 'flex', alignItems: 'center', gap: '0.6rem',
            fontWeight: '600', fontSize: '0.9rem',
          }}>
            <CheckCircle2 size={18} />
            <span>{toast}</span>
          </div>
        )}

        {/* -- TAB: Audit Financier --------------------------------------------- */}
        {activeTab === 'audit' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div style={{
              background: 'linear-gradient(135deg, rgba(249, 115, 22, 0.1), rgba(202, 138, 4, 0.08))',
              border: '1px solid rgba(249, 115, 22, 0.25)',
              borderRadius: '16px', padding: '1.25rem 1.5rem',
              display: 'flex', alignItems: 'flex-start', gap: '1rem',
            }}>
              <div style={{
                width: '40px', height: '40px', borderRadius: '10px',
                background: 'rgba(249, 115, 22, 0.2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#fb923c', flexShrink: 0, marginTop: '2px'
              }}>
                <Shield size={22} />
              </div>
              <div>
                <h3 style={{ margin: '0 0 0.3rem', fontSize: '1rem', fontWeight: '800', color: '#fff' }}>
                  Journal d'Audit Financier et Opérationnel
                </h3>
                <p style={{ margin: 0, fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                  Historique immuable de toutes les transactions et reversements (livreurs, agences, vendeurs). 
                  Utilisé comme <strong>preuve structurée</strong> en cas de litige financier.
                </p>
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '16px', overflow: 'hidden' }}>
              {audits.length === 0 ? (
                <div style={{ padding: '3rem 2rem', textAlign: 'center', color: '#94a3b8' }}>
                  <Shield size={32} style={{ margin: '0 auto 1rem', opacity: 0.5 }} />
                  <p>Aucune transaction enregistrée pour le moment.</p>
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.2)' }}>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Date</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Type</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase' }}>Acteur</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase' }}>Bénéficiaire réel</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Colis</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Montant (FC)</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>Réf Mobile Money</th>
                      <th style={{ padding: '0.85rem 1rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.72rem', textTransform: 'uppercase' }}>Statut</th>
                    </tr>
                  </thead>
                  <tbody>
                    {audits.map((a, i) => {
                      // Détecter doublon potentiel : même acteur, même montant CDF, dans les 2h
                      const isPotentialDuplicate = audits.filter((b: any) =>
                        b.id !== a.id &&
                        b.actor_id === a.actor_id &&
                        b.amount_cdf === a.amount_cdf &&
                        Math.abs(new Date(b.created_at).getTime() - new Date(a.created_at).getTime()) < 2 * 3600 * 1000
                      ).length > 0;
                      return (
                      <tr key={a.id || i} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)', background: isPotentialDuplicate ? 'rgba(245,158,11,0.04)' : 'transparent' }}>
                        <td style={{ padding: '0.85rem 1rem', color: '#cbd5e1', whiteSpace: 'nowrap', fontSize: '0.78rem' }}>
                          {safeFormatDateTime(a.created_at)}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', fontWeight: '600', color: '#fff', fontSize: '0.8rem' }}>{a.action_type}</td>
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <span style={{ display: 'block', color: '#e2e8f0', fontSize: '0.82rem' }}>{a.actor_name || 'Système'}</span>
                          {a.target_role && <span style={{ fontSize: '0.68rem', color: '#94a3b8' }}>({a.target_role})</span>}
                        </td>
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <span style={{ display: 'block', color: '#e2e8f0', fontSize: '0.82rem', fontWeight: '600' }}>{a.target_name || '—'}</span>
                        </td>
                        <td style={{ padding: '0.85rem 1rem', whiteSpace: 'nowrap' }}>
                          {a.package_code ? (
                            <span style={{ fontFamily: 'monospace', fontSize: '0.78rem', color: '#fb923c', background: 'rgba(251,146,60,0.1)', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                              {a.package_code}
                            </span>
                          ) : '—'}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', fontWeight: '700', whiteSpace: 'nowrap' }}>
                          {isPotentialDuplicate && (
                            <span style={{ display: 'block', fontSize: '0.65rem', color: '#fbbf24', fontWeight: '800', marginBottom: '0.15rem' }}>Doublon potentiel</span>
                          )}
                          {a.amount_cdf > 0 ? (
                            <>
                              <span style={{ color: '#22c55e' }}>{a.amount_cdf.toLocaleString('fr-FR')} FC</span>
                              <span style={{ display: 'block', fontSize: '0.68rem', color: '#64748b' }}>
                                ≈ {a.amount_usd > 0 ? `${a.amount_usd} $` : `${(a.amount_cdf / (a.exchange_rate_applied || plafondFC)).toFixed(2)} $`}
                                {a.exchange_rate_applied && ` @ ${a.exchange_rate_applied} FC/$`}
                              </span>
                            </>
                          ) : a.amount_usd > 0 ? `${a.amount_usd} $` : '—'}
                        </td>
                        <td style={{ padding: '0.85rem 1rem', fontSize: '0.78rem' }}>
                          {a.mobile_money_ref ? (
                            <span style={{ fontFamily: 'monospace', color: '#60a5fa' }}>{a.mobile_money_ref}</span>
                          ) : <span style={{ opacity: 0.3 }}>—</span>}
                        </td>
                        <td style={{ padding: '0.85rem 1rem' }}>
                          <span style={{
                            background: a.status === 'COMPLETED' ? 'rgba(34, 197, 94, 0.15)' : 'rgba(249, 115, 22, 0.15)',
                            color: a.status === 'COMPLETED' ? '#4ade80' : '#fb923c',
                            padding: '0.2rem 0.6rem', borderRadius: '20px', fontSize: '0.72rem', fontWeight: '700'
                          }}>
                            {a.status}
                          </span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* -- TAB: Écarts Livreurs (Reconciliation) --------------------------- */}
        {activeTab === 'reconciliation' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div style={{
              background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.1), rgba(185, 28, 28, 0.08))',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: '16px', padding: '1.25rem 1.5rem',
              display: 'flex', alignItems: 'flex-start', gap: '1rem',
            }}>
              <div style={{
                width: '40px', height: '40px', borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#ef4444', flexShrink: 0, marginTop: '2px'
              }}>
                <AlertCircle size={22} />
              </div>
              <div>
                <h3 style={{ margin: '0 0 0.3rem', fontSize: '1rem', fontWeight: '800', color: '#fff' }}>
                  Tableau de Réconciliation & Écarts
                </h3>
                <p style={{ margin: 0, fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                  Comparaison entre l'argent que le livreur a collecté sur le terrain (colis livrés) et l'argent qu'il a réellement déposé à l'agence (via QR Code). Un écart positif indique que le livreur doit de l'argent à l'agence.
                </p>
              </div>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '16px', overflow: 'hidden' }}>
              {reconciliations.length === 0 ? (
                <div style={{ padding: '3rem 2rem', textAlign: 'center', color: '#94a3b8' }}>
                  <RefreshCw size={32} style={{ margin: '0 auto 1rem', opacity: 0.5 }} />
                  <p>Aucune donnée de réconciliation disponible.</p>
                </div>
              ) : (
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                  <thead>
                    <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)', background: 'rgba(0,0,0,0.2)' }}>
                      <th style={{ padding: '1rem 1.25rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.75rem', textTransform: 'uppercase' }}>Livreur</th>
                      <th style={{ padding: '1rem 1.25rem', textAlign: 'left', color: '#94a3b8', fontWeight: '600', fontSize: '0.75rem', textTransform: 'uppercase' }}>Agence</th>
                      <th style={{ padding: '1rem 1.25rem', textAlign: 'right', color: '#94a3b8', fontWeight: '600', fontSize: '0.75rem', textTransform: 'uppercase' }}>Attendu (Collecté)</th>
                      <th style={{ padding: '1rem 1.25rem', textAlign: 'right', color: '#94a3b8', fontWeight: '600', fontSize: '0.75rem', textTransform: 'uppercase' }}>Déposé (Validé)</th>
                      <th style={{ padding: '1rem 1.25rem', textAlign: 'right', color: '#94a3b8', fontWeight: '600', fontSize: '0.75rem', textTransform: 'uppercase' }}>Écart (Manquant)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reconciliations.map((r, i) => (
                      <tr key={r.driverId || i} style={{ borderBottom: '1px solid rgba(255,255,255,0.04)' }}>
                        <td style={{ padding: '1rem 1.25rem', fontWeight: '600', color: '#fff' }}>{r.driverName}</td>
                        <td style={{ padding: '1rem 1.25rem', color: '#cbd5e1' }}>{r.agencyName}</td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'right', color: '#cbd5e1', fontWeight: '500' }}>
                          {r.expectedCash.toLocaleString('fr-FR')} FC
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'right', color: '#4ade80', fontWeight: '500' }}>
                          {r.actualDeposited.toLocaleString('fr-FR')} FC
                        </td>
                        <td style={{ padding: '1rem 1.25rem', textAlign: 'right', fontWeight: '800', color: r.ecart > 0 ? '#ef4444' : '#22c55e' }}>
                          {r.ecart > 0 ? `+ ${r.ecart.toLocaleString('fr-FR')} FC` : (r.ecart < 0 ? `${r.ecart.toLocaleString('fr-FR')} FC` : '0 FC')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}

        {/* -- TAB: Demandes d'Adhésion Agences ------------------------------- */}
        {activeTab === 'demandes' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Context Notice */}
            <div style={{
              background: 'linear-gradient(135deg, rgba(239, 68, 68, 0.08), rgba(245, 158, 11, 0.05))',
              border: '1px solid rgba(239, 68, 68, 0.25)',
              borderRadius: '16px', padding: '1.25rem 1.5rem',
              display: 'flex', alignItems: 'flex-start', gap: '1rem',
            }}>
              <div style={{
                width: '40px', height: '40px', borderRadius: '10px',
                background: 'rgba(239, 68, 68, 0.15)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#f97316', flexShrink: 0, marginTop: '2px'
              }}>
                <ShieldCheck size={22} />
              </div>
              <div>
                <h3 style={{ margin: '0 0 0.3rem', fontSize: '1rem', fontWeight: '800', color: '#fff' }}>
                  Contrôle d'Accès & Habilitation des Agences Partenaires
                </h3>
                <p style={{ margin: 0, fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                  À Kinshasa, la création de compte agence est strictement soumise à la validation préalable du <strong>Superadmin</strong>. Vérifiez la flotte déclarée, les zones de couverture et l'adresse du siège avant d'octroyer les droits opérationnels.
                </p>
              </div>
            </div>

            {/* List of Applications */}
            {agences.filter(a => a.status === 'pending' || a.status === 'rejected').length === 0 ? (
              <div style={{
                textAlign: 'center', padding: '3.5rem 1.5rem',
                background: 'rgba(255,255,255,0.02)', border: '1px dashed rgba(255,255,255,0.1)',
                borderRadius: '16px', color: '#94a3b8'
              }}>
                <CheckCircle2 size={42} color="#22c55e" style={{ margin: '0 auto 1rem' }} />
                <h3 style={{ color: '#fff', fontSize: '1.1rem', margin: '0 0 0.35rem' }}>Toutes les demandes ont été traitées</h3>
                <p style={{ fontSize: '0.85rem', margin: 0 }}>Aucun dossier d'agence en attente de validation.</p>
              </div>
            ) : (
              agences.filter(a => a.status === 'pending' || a.status === 'rejected').map(a => (
                <div key={a.id} style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: a.status === 'pending' ? '1px solid rgba(245, 158, 11, 0.4)' : '1px solid rgba(239, 68, 68, 0.3)',
                  borderRadius: '16px', padding: '1.5rem',
                  display: 'flex', flexDirection: 'column', gap: '1.25rem',
                  boxShadow: a.status === 'pending' ? '0 10px 30px rgba(245, 158, 11, 0.05)' : 'none'
                }}>
                  {/* Header */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                      <div style={{
                        width: '48px', height: '48px', borderRadius: '12px',
                        background: a.status === 'pending' ? 'linear-gradient(135deg, #fb923c, #d97706)' : 'rgba(239, 68, 68, 0.2)',
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        color: '#fff', fontWeight: '800', fontSize: '1.2rem', flexShrink: 0
                      }}>
                        {a.name.charAt(0)}
                      </div>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '800', color: '#fff' }}>{a.name}</h3>
                          <span style={{
                            padding: '0.2rem 0.65rem', borderRadius: '999px', fontSize: '0.72rem', fontWeight: '800',
                            background: a.status === 'pending' ? 'rgba(245, 158, 11, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                            color: a.status === 'pending' ? '#fb923c' : '#f97316',
                            border: `1px solid ${a.status === 'pending' ? '#fb923c' : '#f97316'}`,
                          }}>
                            {a.status === 'pending' ? 'EN ATTENTE DE VALIDATION' : 'REFUSÉE'}
                          </span>
                        </div>
                        <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#94a3b8' }}>
                          Responsable : <strong style={{ color: '#cbd5e1' }}>{a.managerName || 'Gérant'}</strong> · Déposée : {a.joinedDate}
                        </p>
                      </div>
                    </div>

                    {/* Action buttons */}
                    {a.status === 'pending' && (
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <button
                          onClick={() => handleApproveAgencyConfirmed(a.id)}
                          style={{
                            padding: '0.6rem 1.25rem', borderRadius: '10px', border: 'none',
                            background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                            color: '#fff', fontWeight: '700', fontSize: '0.85rem',
                            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem',
                            boxShadow: '0 4px 14px rgba(34, 197, 94, 0.35)', transition: 'all 0.2s'
                          }}
                        >
                          <CheckCircle2 size={16} />
                          Approuver et Habiliter
                        </button>

                        <button
                          onClick={() => handleRejectAgencyConfirmed(a.id)}
                          style={{
                            padding: '0.6rem 1.1rem', borderRadius: '10px',
                            border: '1px solid rgba(239, 68, 68, 0.4)',
                            background: 'rgba(239, 68, 68, 0.1)',
                            color: '#fca5a5', fontWeight: '700', fontSize: '0.85rem',
                            cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem',
                            transition: 'all 0.2s'
                          }}
                        >
                          <XCircle size={16} />
                          Refuser
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Applicant details */}
                  <div style={{
                    display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
                    gap: '1rem', background: 'rgba(0,0,0,0.3)', padding: '1rem', borderRadius: '12px',
                    fontSize: '0.82rem', color: '#cbd5e1'
                  }}>
                    <div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem', display: 'block', marginBottom: '0.2rem' }}>CONTACT WHATSAPP & APPELS</span>
                      <strong style={{ color: '#38bdf8' }}>{a.phone}</strong>
                    </div>
                    <div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem', display: 'block', marginBottom: '0.2rem' }}>EMAIL PROFESSIONNEL</span>
                      <span>{a.email}</span>
                    </div>
                    <div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem', display: 'block', marginBottom: '0.2rem' }}>ADRESSE DU SIÈGE / DÉPÔT</span>
                      <span>{a.address}</span>
                    </div>
                    <div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem', display: 'block', marginBottom: '0.2rem' }}>FLOTTE ESTIMÉE</span>
                      <strong style={{ color: '#4ade80' }}>{a.fleetSize || a.livreurs} coursiers / motos</strong>
                    </div>
                  </div>

                  {/* Coverage zones */}
                  {a.coverageZones && a.coverageZones.length > 0 && (
                    <div>
                      <span style={{ color: '#64748b', fontSize: '0.75rem', display: 'block', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                        Communes de Kinshasa desservies déclarées :
                      </span>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.4rem' }}>
                        {a.coverageZones.map(zone => (
                          <span key={zone} style={{
                            padding: '0.25rem 0.65rem', borderRadius: '8px',
                            background: 'rgba(59, 130, 246, 0.12)', border: '1px solid rgba(59, 130, 246, 0.3)',
                            color: '#93c5fd', fontSize: '0.78rem', fontWeight: '600'
                          }}>
                            <MapPin size={14} style={{ display: "inline", marginRight: "4px" }} /> {zone}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* -- TAB: Points de Dépôt / Relais ---------------------------------- */}
        {activeTab === 'relais' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Header banner */}
            <div style={{
              background: 'linear-gradient(135deg, rgba(59, 130, 246, 0.1), rgba(34, 197, 94, 0.08))',
              border: '1px solid rgba(59, 130, 246, 0.25)',
              borderRadius: '16px', padding: '1.25rem 1.5rem',
              display: 'flex', alignItems: 'flex-start', gap: '1rem',
            }}>
              <div style={{
                width: '40px', height: '40px', borderRadius: '10px',
                background: 'rgba(59, 130, 246, 0.2)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: '#60a5fa', flexShrink: 0, marginTop: '2px'
              }}>
                <MapPin size={22} />
              </div>
              <div style={{ flex: 1 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: '1rem' }}>
                  <div>
                    <h3 style={{ margin: '0 0 0.3rem', fontSize: '1rem', fontWeight: '800', color: '#fff' }}>
                      Maillage des Points de Dépôt & Relais — Kinshasa
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.84rem', color: '#cbd5e1', lineHeight: 1.6 }}>
                      1. <strong>Premier Kilomètre (Vendeurs) :</strong> Les vendeurs peuvent déposer leurs colis directement au point relais de leur quartier pour un enlèvement rapide par un livreur.<br />
                      2. <strong>Dernier Kilomètre (Zones Inaccessibles) :</strong> En cas de secteur enclavé ou route impraticable, le livreur transfère le colis au point relais du secteur client pour retrait sécurisé via code OTP.
                    </p>
                  </div>
                  <button
                    onClick={() => setShowCreateDropPointModal(true)}
                    style={{
                      padding: '0.6rem 1.25rem', borderRadius: '10px', border: 'none',
                      background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                      color: '#fff', fontSize: '0.85rem', fontWeight: '800', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0,
                      boxShadow: '0 4px 14px rgba(34, 197, 94, 0.4)', fontFamily: 'inherit'
                    }}
                  >
                    <MapPin size={16} />
                    Créer Point Relais
                  </button>
                </div>
              </div>
            </div>

            {/* Tarification des crédits & validation recharges Mobile Money */}
            <AdminCreditPricingPanel
              onCreditsUpdated={(dpId, newCredits) => {
                setDropPoints(prev => prev.map(d => d.id === dpId ? { ...d, credits: newCredits } : d));
              }}
              onToast={(msg) => {
                setToast(msg);
                setTimeout(() => setToast(null), 3500);
              }}
            />

            {/* Drop points grid */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: '1rem' }}>
              {dropPoints.map(dp => (
                <div key={dp.id} style={{
                  background: 'rgba(255,255,255,0.03)',
                  border: dp.isActive ? '1px solid rgba(255,255,255,0.08)' : '1px solid rgba(249,115,22,0.3)',
                  borderRadius: '16px', padding: '1.25rem',
                  display: 'flex', flexDirection: 'column', gap: '1rem',
                  opacity: dp.isActive ? 1 : 0.65
                }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <span style={{
                          padding: '0.2rem 0.55rem', borderRadius: '6px', fontSize: '0.7rem',
                          fontWeight: '800', background: 'rgba(34, 197, 94, 0.15)', color: '#4ade80'
                        }}>
                          {dp.commune}
                        </span>
                        <span style={{ fontSize: '0.8rem', fontWeight: '800', color: '#60a5fa', fontFamily: 'monospace', background: 'rgba(59,130,246,0.15)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                          {dp.code || dp.id}
                        </span>
                        <span title="Identifiant interne immuable" style={{ fontSize: '0.68rem', color: '#64748b' }}>
                          (ID: {dp.id})
                        </span>
                      </div>
                      <h4 style={{ margin: '0.35rem 0 0', fontSize: '1.05rem', fontWeight: '800', color: '#fff' }}>
                        {dp.name}
                      </h4>
                    </div>

                    <button
                      onClick={() => toggleDropPointStatus(dp.id)}
                      style={{
                        padding: '0.3rem 0.75rem', borderRadius: '20px', border: 'none',
                        background: dp.isActive ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                        color: dp.isActive ? '#4ade80' : '#f97316',
                        fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer'
                      }}
                    >
                      {dp.isActive ? 'Actif' : 'Désactivé'}
                    </button>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.45rem', fontSize: '0.82rem', color: '#94a3b8' }}>
                    <div><MapPin size={14} style={{ display: "inline", marginRight: "4px" }} /> <strong>Adresse :</strong> <span style={{ color: '#cbd5e1' }}>{dp.address}</span></div>
                    <div><User size={14} style={{ display: "inline", marginRight: "4px" }} /> <strong>Gérant :</strong> <span style={{ color: '#cbd5e1' }}>{dp.managerName}</span></div>
                    <div><Phone size={14} style={{ display: "inline", marginRight: "4px" }} /> <strong>Contact :</strong> <span style={{ color: '#38bdf8' }}>{dp.phone}</span></div>
                    <div><Clock size={14} style={{ display: "inline", marginRight: "4px" }} /> <strong>Horaires :</strong> <span style={{ color: '#fcd34d' }}>{dp.openingHours}</span></div>
                  </div>

                  {/* Actions de Sécurité Super Admin (Code & QR Code & PIN) */}
                  <div style={{
                    display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '0.4rem',
                    padding: '0.5rem', background: 'rgba(255,255,255,0.02)', borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.06)'
                  }}>
                    <button
                      onClick={() => setSecurityModalDp({ dp, mode: 'EDIT_CODE' })}
                      title="Modifier le code public unique du point relais"
                      style={{
                        padding: '0.4rem 0.25rem', borderRadius: '8px', border: '1px solid rgba(59,130,246,0.3)',
                        background: 'rgba(59,130,246,0.1)', color: '#60a5fa', fontSize: '0.72rem',
                        fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem'
                      }}
                    >
                      <KeyRound size={13} /> Code
                    </button>

                    <button
                      onClick={() => setSecurityModalDp({ dp, mode: 'RESET_PIN' })}
                      title="Changer le code PIN (6 chiffres) de connexion du point relais"
                      style={{
                        padding: '0.4rem 0.25rem', borderRadius: '8px', border: '1px solid rgba(234,179,8,0.3)',
                        background: 'rgba(234,179,8,0.1)', color: '#facc15', fontSize: '0.72rem',
                        fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem'
                      }}
                    >
                      <Lock size={13} /> PIN
                    </button>

                    <button
                      onClick={() => setSecurityModalDp({ dp, mode: 'REGEN_QR' })}
                      title="Régénérer un nouveau QR Code aléatoire (invalide l'ancien)"
                      style={{
                        padding: '0.4rem 0.25rem', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.3)',
                        background: 'rgba(239,68,68,0.1)', color: '#f87171', fontSize: '0.72rem',
                        fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem'
                      }}
                    >
                      <RefreshCw size={13} /> QR
                    </button>

                    <button
                      onClick={() => setQrModalDp(dp)}
                      title="Afficher, télécharger et imprimer le QR Code officiel"
                      style={{
                        padding: '0.4rem 0.25rem', borderRadius: '8px', border: '1px solid rgba(34,197,94,0.3)',
                        background: 'rgba(34,197,94,0.1)', color: '#4ade80', fontSize: '0.72rem',
                        fontWeight: '700', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.25rem'
                      }}
                    >
                      <Printer size={13} /> Imprimer
                    </button>
                  </div>

                  {/* Credits System */}
                  <div style={{
                    padding: '0.75rem 0.85rem', background: 'rgba(0,0,0,0.25)',
                    borderRadius: '8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                  }}>
                    <div>
                      <span style={{ fontSize: '0.7rem', color: '#64748b', display: 'block' }}>Crédits Disponibles</span>
                      <span style={{
                        fontSize: '1.4rem', fontWeight: '900',
                        color: (dp.credits || 0) > 10 ? '#4ade80' : (dp.credits || 0) > 0 ? '#fb923c' : '#f97316'
                      }}>
                        {dp.credits || 0}
                      </span>
                      {(dp.credits || 0) === 0 && (
                        <span style={{ fontSize: '0.68rem', color: '#f97316', fontWeight: '700' }}><AlertCircle size={14} style={{ display: "inline", marginRight: "4px" }} /> INACTIF — Rechargez</span>
                      )}
                    </div>
                    <span style={{
                      padding: '0.4rem 0.75rem', borderRadius: '8px',
                      background: 'rgba(59, 130, 246, 0.1)', color: '#93c5fd',
                      fontSize: '0.72rem', fontWeight: '700'
                    }}>
                      Recharge autonome Mobile Money
                    </span>
                  </div>
                </div>
              ))}
            </div>

            {/* Modal: Créer un Point Relais */}
            {showCreateDropPointModal && (
              <div style={{
                position: 'fixed', inset: 0, zIndex: 9999,
                background: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(10px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem', overflowY: 'auto'
              }}>
                <div style={{
                  maxWidth: '550px', width: '100%',
                  background: '#0d1117', border: '1px solid rgba(34, 197, 94, 0.3)',
                  borderRadius: '24px', padding: '2rem',
                  boxShadow: '0 25px 50px -12px rgba(0,0,0,0.7)',
                  display: 'flex', flexDirection: 'column', gap: '1.25rem',
                  maxHeight: '90vh', overflowY: 'auto'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{
                      width: '42px', height: '42px', borderRadius: '12px',
                      background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff'
                    }}>
                      <MapPin size={22} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', color: '#fff' }}>
                        Nouveau Point Relais
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>
                        Ajoutez un nouveau point physique de dépôt/retrait.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleCreateDropPoint} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>Nom du Point Relais *</label>
                        <input type="text" required value={newDpName} onChange={e => setNewDpName(e.target.value)} placeholder="Ex: Boutique Sarah" className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>Téléphone de contact *</label>
                        <input type="tel" required value={newDpPhone} onChange={e => setNewDpPhone(e.target.value)} placeholder="+243..." className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box' }} />
                      </div>
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>Nom du Gérant (= Premier Agent) *</label>
                      <input type="text" required value={newDpManager} onChange={e => setNewDpManager(e.target.value)} placeholder="Ex: Jean Mukanya" className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box' }} />
                      <p style={{ margin: '0.35rem 0 0', fontSize: '0.75rem', color: '#64748b' }}>Le gérant recevra un identifiant à 9 chiffres et un code PIN à 6 chiffres automatiquement générés.</p>
                    </div>

                    <div style={{ height: '1px', background: 'rgba(255,255,255,0.08)', margin: '0.5rem 0' }}></div>

                    <h4 style={{ margin: '0', fontSize: '0.95rem', fontWeight: '700', color: '#e2e8f0' }}>Adresse détaillée</h4>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>Commune *</label>
                        <select required value={newDpCommune} onChange={e => { setNewDpCommune(e.target.value); setNewDpQuartier(''); }} className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box' }}>
                          <option value="">Sélectionnez...</option>
                          {KINSHASA_COMMUNES.map(c => <option key={c} value={c}>{c}</option>)}
                        </select>
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>Quartier *</label>
                        <select required value={newDpQuartier} onChange={e => setNewDpQuartier(e.target.value)} disabled={!newDpCommune} className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box', opacity: !newDpCommune ? 0.5 : 1 }}>
                          <option value="">Sélectionnez...</option>
                          {newDpCommune && KINSHASA_DATA[newDpCommune]?.map(q => <option key={q} value={q}>{q}</option>)}
                          <option value="AUTRE">Autre (saisir manuellement)</option>
                        </select>
                        {newDpQuartier === 'AUTRE' && (
                          <input type="text" required value={newDpQuartierCustom} onChange={e => setNewDpQuartierCustom(e.target.value)} placeholder="Nom du quartier..." className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box', marginTop: '0.5rem' }} />
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 80px', gap: '1rem' }}>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>Avenue *</label>
                        <input type="text" required value={newDpAvenue} onChange={e => setNewDpAvenue(e.target.value)} placeholder="Ex: Kasa-Vubu" className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box' }} />
                      </div>
                      <div>
                        <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>N° *</label>
                        <input type="text" required value={newDpNumero} onChange={e => setNewDpNumero(e.target.value)} placeholder="Ex: 45A" className="input-field" style={{ width: '100%', padding: '0.65rem', boxSizing: 'border-box' }} />
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '1rem' }}>
                      <button type="button" onClick={() => setShowCreateDropPointModal(false)} style={{ flex: 1, padding: '0.75rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: '#cbd5e1', fontSize: '0.88rem', fontWeight: '600', cursor: 'pointer' }}>Annuler</button>
                      <button type="submit" disabled={creatingDropPoint} style={{ flex: 1, padding: '0.75rem', borderRadius: '10px', border: 'none', background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: '0.88rem', fontWeight: '800', cursor: creatingDropPoint ? 'not-allowed' : 'pointer', boxShadow: '0 4px 14px rgba(34, 197, 94, 0.4)', opacity: creatingDropPoint ? 0.6 : 1 }}>{creatingDropPoint ? 'Création...' : 'Créer'}</button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Modal: Identifiants de l'agent créé */}
            {newDpCredentials && (
              <div style={{
                position: 'fixed', inset: 0, zIndex: 10000,
                background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(12px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem'
              }}>
                <div style={{
                  maxWidth: '480px', width: '100%',
                  background: '#0d1117', border: '1px solid rgba(34, 197, 94, 0.4)',
                  borderRadius: '24px', padding: '2rem',
                  boxShadow: '0 25px 50px rgba(0,0,0,0.8)',
                  display: 'flex', flexDirection: 'column', gap: '1.25rem'
                }}>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{ fontSize: '2.5rem', marginBottom: '0.5rem' }}></div>
                    <h3 style={{ margin: 0, fontSize: '1.25rem', fontWeight: '800', color: '#fff' }}>Point Relais créé !</h3>
                    <p style={{ margin: '0.4rem 0 0', fontSize: '0.85rem', color: '#94a3b8' }}>Transmettez ces identifiants au gérant <strong style={{ color: '#e2e8f0' }}>{newDpCredentials.agentName}</strong>.</p>
                  </div>

                  <div style={{ background: 'rgba(34,197,94,0.07)', border: '1px solid rgba(34,197,94,0.25)', borderRadius: '16px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div style={{ textAlign: 'center' }}>
                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Identifiant (9 chiffres)</p>
                      <p style={{ margin: 0, fontSize: '2rem', fontWeight: '900', color: '#4ade80', letterSpacing: '0.15em', fontFamily: 'monospace' }}>{newDpCredentials.agentNumber}</p>
                    </div>
                    <div style={{ height: '1px', background: 'rgba(255,255,255,0.06)' }}></div>
                    <div style={{ textAlign: 'center' }}>
                      <p style={{ margin: '0 0 0.3rem', fontSize: '0.75rem', fontWeight: '700', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.08em' }}>Code PIN (6 chiffres)</p>
                      <p style={{ margin: 0, fontSize: '2rem', fontWeight: '900', color: '#fbbf24', letterSpacing: '0.25em', fontFamily: 'monospace' }}>{newDpCredentials.plainPin}</p>
                    </div>
                  </div>

                  <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '10px', padding: '0.75rem 1rem', fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.6 }}>
                    <AlertCircle size={14} style={{ display: "inline", marginRight: "4px" }} /> Ces identifiants ne seront <strong style={{ color: '#fbbf24' }}>affichés qu'une seule fois</strong>. Notez-les ou copiez-les avant de fermer.
                  </div>

                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button
                      onClick={() => {
                        const text = `Point Relais: ${newDpCredentials.dropPointName}\nAgent: ${newDpCredentials.agentName}\nIdentifiant: ${newDpCredentials.agentNumber}\nCode PIN: ${newDpCredentials.plainPin}`;
                        navigator.clipboard.writeText(text).then(() => { setCopiedDpCredentials(true); setTimeout(() => setCopiedDpCredentials(false), 2000); });
                      }}
                      style={{ flex: 1, padding: '0.75rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.15)', background: 'rgba(255,255,255,0.05)', color: '#cbd5e1', fontSize: '0.88rem', fontWeight: '600', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem' }}
                    >
                      {copiedDpCredentials ? <Check size={16} /> : <Copy size={16} />}
                      {copiedDpCredentials ? 'Copié !' : 'Copier'}
                    </button>
                    <button
                      onClick={() => setNewDpCredentials(null)}
                      style={{ flex: 1, padding: '0.75rem', borderRadius: '10px', border: 'none', background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: '0.88rem', fontWeight: '800', cursor: 'pointer', boxShadow: '0 4px 14px rgba(34,197,94,0.4)' }}
                    >
                      J'ai noté, fermer
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* -- SUB-SECTION: Agents Relais -- */}
            <div style={{
              marginTop: '1rem',
              background: 'rgba(255,255,255,0.02)',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '20px',
              padding: '1.5rem',
            }}>
              {/* Header */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: '1rem',
                marginBottom: '1.25rem',
                paddingBottom: '1rem',
                borderBottom: '1px solid rgba(255,255,255,0.06)'
              }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                    <div style={{
                      width: '32px', height: '32px', borderRadius: '8px',
                      background: 'linear-gradient(135deg, #f97316, #1d4ed8)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff'
                    }}>
                      <UserCheck size={18} />
                    </div>
                    <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800', color: '#fff' }}>
                      Agents des Points Relais
                    </h3>
                    <span style={{
                      padding: '0.2rem 0.6rem', borderRadius: '999px',
                      background: 'rgba(249,115,22,0.15)', color: '#60a5fa',
                      fontSize: '0.75rem', fontWeight: '800'
                    }}>
                      {agents.length} agent(s)
                    </span>
                  </div>
                  <p style={{ margin: '0.35rem 0 0', fontSize: '0.82rem', color: '#94a3b8' }}>
                    Chaque agent dispose d'un identifiant unique à 9 chiffres et d'un code PIN à 6 chiffres pour se connecter sur <code style={{ color: '#60a5fa', background: 'rgba(249,115,22,0.1)', padding: '0.1rem 0.3rem', borderRadius: '4px' }}>/point-relais</code>.
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '0.6rem' }}>
                  <button
                    type="button"
                    onClick={() => loadAgents()}
                    disabled={loadingAgents}
                    style={{
                      padding: '0.6rem 0.9rem', borderRadius: '10px',
                      border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)',
                      color: '#cbd5e1', fontSize: '0.82rem', fontWeight: '600', cursor: 'pointer',
                      display: 'flex', alignItems: 'center', gap: '0.4rem', fontFamily: 'inherit'
                    }}
                  >
                    <RefreshCw size={14} style={{ animation: loadingAgents ? 'spin 1s linear infinite' : 'none' }} />
                    Actualiser
                  </button>
                </div>
              </div>

              {/* Agent list */}
              {agents.length === 0 && !loadingAgents ? (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                  <User size={36} style={{ margin: '0 auto 0.75rem', display: 'block', opacity: 0.4 }} />
                  <p style={{ margin: '0 0 0.4rem', fontWeight: '700', color: '#cbd5e1' }}>Aucun agent créé pour le moment</p>
                  <p style={{ margin: 0, fontSize: '0.8rem' }}>Cliquez sur "Créer un Agent" pour générer les identifiants d'un gérant de point relais.</p>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: '1rem' }}>
                  {agents.map(ag => (
                    <div key={ag.id} style={{
                      background: 'rgba(255,255,255,0.03)',
                      border: ag.isActive ? '1px solid rgba(249,115,22,0.25)' : '1px solid rgba(249,115,22,0.25)',
                      borderRadius: '16px', padding: '1.1rem',
                      display: 'flex', flexDirection: 'column', gap: '0.85rem',
                      opacity: ag.isActive ? 1 : 0.6
                    }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '0.5rem' }}>
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                            <span style={{
                              fontFamily: 'monospace', fontSize: '0.92rem', fontWeight: '900',
                              letterSpacing: '1px', color: '#60a5fa',
                              background: 'rgba(249,115,22,0.12)', padding: '0.2rem 0.55rem', borderRadius: '6px',
                              border: '1px solid rgba(249,115,22,0.3)'
                            }}>
                              #{ag.agentNumber}
                            </span>
                            <span style={{
                              padding: '0.15rem 0.5rem', borderRadius: '999px', fontSize: '0.68rem', fontWeight: '800',
                              background: ag.isActive ? 'rgba(34, 197, 94, 0.15)' : 'rgba(239, 68, 68, 0.15)',
                              color: ag.isActive ? '#4ade80' : '#f97316'
                            }}>
                              {ag.isActive ? 'Actif' : 'Désactivé'}
                            </span>
                          </div>
                          <h4 style={{ margin: '0.4rem 0 0.1rem', fontSize: '1rem', fontWeight: '800', color: '#fff' }}>
                            {ag.name}
                          </h4>
                          <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8' }}>
                            <MapPin size={14} style={{ display: "inline", marginRight: "4px" }} />
                            {ag.dropPointName || 'Point Relais'}
                            {ag.dropPointCommune && ag.dropPointCommune.trim() ? ` (${ag.dropPointCommune.trim()})` : ''}
                          </p>
                        </div>

                        <button
                          onClick={() => handleToggleAgentStatus(ag)}
                          style={{
                            padding: '0.35rem 0.75rem', borderRadius: '8px', border: 'none',
                            background: ag.isActive ? 'rgba(239, 68, 68, 0.15)' : 'rgba(34, 197, 94, 0.15)',
                            color: ag.isActive ? '#f97316' : '#4ade80',
                            fontSize: '0.75rem', fontWeight: '700', cursor: 'pointer', fontFamily: 'inherit'
                          }}
                        >
                          {ag.isActive ? 'Désactiver' : 'Réactiver'}
                        </button>
                      </div>

                      <div style={{
                        padding: '0.5rem 0.75rem', borderRadius: '8px',
                        background: 'rgba(0,0,0,0.25)', fontSize: '0.74rem', color: '#64748b',
                        display: 'flex', justifyContent: 'space-between', alignItems: 'center'
                      }}>
                        <span>Créé le {safeFormatDate(ag.createdAt)}</span>
                        <span style={{ color: '#94a3b8' }}>Réf: {ag.dropPointId}</span>
                      </div>

                      {/* Bouton Changer PIN 6 chiffres */}
                      <button
                        onClick={() => {
                          const dp: DropPoint = dropPoints.find(d => d.id === ag.dropPointId) || {
                            id: ag.dropPointId,
                            name: ag.dropPointName || 'Point Relais',
                            commune: ag.dropPointCommune || 'Kinshasa',
                            address: '',
                            phone: '',
                            managerName: ag.name,
                            openingHours: '8h - 18h',
                            isActive: true,
                            credits: 0,
                          };
                          setSecurityModalDp({
                            dp: {
                              ...dp,
                              agentId: ag.id,
                              agentNumber: ag.agentNumber,
                              managerName: ag.name,
                            },
                            mode: 'RESET_PIN',
                          });
                        }}
                        title="Changer le code PIN (6 chiffres) de cet agent"
                        style={{
                          width: '100%', padding: '0.55rem', borderRadius: '8px',
                          border: '1px solid rgba(234, 179, 8, 0.4)',
                          background: 'rgba(234, 179, 8, 0.1)',
                          color: '#facc15', fontSize: '0.8rem', fontWeight: '700',
                          cursor: 'pointer', fontFamily: 'inherit',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem'
                        }}
                      >
                        <KeyRound size={14} style={{ display: "inline", marginRight: "4px" }} /> Changer le code PIN (6 chiffres)
                      </button>

                      {/* Bouton Voir accès — visible si PIN encore en session */}
                      {sessionPins.has(ag.agentNumber) && (
                        <button
                          onClick={() => {
                            setAgentCreatedCredentials({ agent: ag, plainPin: sessionPins.get(ag.agentNumber)! });
                            setCopiedCredentials(false);
                          }}
                          style={{
                            width: '100%', padding: '0.55rem', borderRadius: '8px',
                            border: '1px solid rgba(250, 204, 21, 0.4)',
                            background: 'rgba(250, 204, 21, 0.08)',
                            color: '#fbbf24', fontSize: '0.8rem', fontWeight: '700',
                            cursor: 'pointer', fontFamily: 'inherit',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem'
                          }}
                        >
                          <UserCheck size={14} style={{ display: "inline", marginRight: "4px" }} /> Voir les accès (session active)
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Modal: Créer un Agent */}
            {showCreateAgentModal && (
              <div style={{
                position: 'fixed', inset: 0, zIndex: 9999,
                background: 'rgba(0, 0, 0, 0.8)', backdropFilter: 'blur(10px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem'
              }}>
                <div style={{
                  maxWidth: '460px', width: '100%',
                  background: '#0d1117', border: '1px solid rgba(59, 130, 246, 0.3)',
                  borderRadius: '24px', padding: '2rem',
                  boxShadow: '0 25px 50px -12px rgba(0,0,0,0.7)',
                  display: 'flex', flexDirection: 'column', gap: '1.25rem'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <div style={{
                      width: '42px', height: '42px', borderRadius: '12px',
                      background: 'linear-gradient(135deg, #f97316, #1d4ed8)',
                      display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff'
                    }}>
                      <UserPlus size={22} />
                    </div>
                    <div>
                      <h3 style={{ margin: 0, fontSize: '1.2rem', fontWeight: '800', color: '#fff' }}>
                        Créer un Agent Relais
                      </h3>
                      <p style={{ margin: 0, fontSize: '0.8rem', color: '#94a3b8' }}>
                        Un identifiant à 9 chiffres et un PIN seront générés automatiquement.
                      </p>
                    </div>
                  </div>

                  <form onSubmit={handleCreateAgent} style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>
                        Nom et prénom de l'agent :
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Sarah Maloba"
                        value={newAgentName}
                        onChange={e => setNewAgentName(e.target.value)}
                        style={{
                          width: '100%', padding: '0.75rem 1rem',
                          background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: '10px', color: '#fff', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box'
                        }}
                      />
                    </div>

                    <div>
                      <label style={{ display: 'block', fontSize: '0.82rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.4rem' }}>
                        Point Relais associé :
                      </label>
                      <select
                        value={newAgentDropPointId}
                        onChange={e => setNewAgentDropPointId(e.target.value)}
                        style={{
                          width: '100%', padding: '0.75rem 1rem',
                          background: '#161b22', border: '1px solid rgba(255,255,255,0.12)',
                          borderRadius: '10px', color: '#fff', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box'
                        }}
                      >
                        {dropPoints.map(dp => (
                          <option key={dp.id} value={dp.id}>
                            {dp.name} — {dp.commune}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div style={{ display: 'flex', gap: '0.75rem', marginTop: '0.5rem' }}>
                      <button
                        type="button"
                        onClick={() => setShowCreateAgentModal(false)}
                        style={{
                          flex: 1, padding: '0.75rem', borderRadius: '10px',
                          border: '1px solid rgba(255,255,255,0.15)', background: 'transparent',
                          color: '#cbd5e1', fontSize: '0.88rem', fontWeight: '600', cursor: 'pointer'
                        }}
                      >
                        Annuler
                      </button>
                      <button
                        type="submit"
                        disabled={creatingAgent || !newAgentName.trim()}
                        style={{
                          flex: 1, padding: '0.75rem', borderRadius: '10px', border: 'none',
                          background: 'linear-gradient(135deg, #f97316, #1d4ed8)',
                          color: '#fff', fontSize: '0.88rem', fontWeight: '800',
                          cursor: creatingAgent || !newAgentName.trim() ? 'not-allowed' : 'pointer',
                          boxShadow: '0 4px 14px rgba(59, 130, 246, 0.4)',
                          opacity: creatingAgent || !newAgentName.trim() ? 0.6 : 1
                        }}
                      >
                        {creatingAgent ? 'Génération...' : 'Générer les accès'}
                      </button>
                    </div>
                  </form>
                </div>
              </div>
            )}

            {/* Modal: Identifiants générés */}
            {agentCreatedCredentials && (
              <div style={{
                position: 'fixed', inset: 0, zIndex: 9999,
                background: 'rgba(0, 0, 0, 0.85)', backdropFilter: 'blur(10px)',
                display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem'
              }}>
                <div style={{
                  maxWidth: '480px', width: '100%',
                  background: '#0d1117', border: '1px solid rgba(34, 197, 94, 0.35)',
                  borderRadius: '24px', padding: '2rem',
                  boxShadow: '0 25px 50px -12px rgba(0,0,0,0.8)',
                  display: 'flex', flexDirection: 'column', gap: '1.25rem'
                }}>
                  <div style={{ textAlign: 'center' }}>
                    <div style={{
                      width: '60px', height: '60px', borderRadius: '20px',
                      background: 'rgba(34, 197, 94, 0.15)', border: '1px solid rgba(34, 197, 94, 0.3)',
                      margin: '0 auto 1rem', display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: '#4ade80'
                    }}>
                      <CheckCircle2 size={32} />
                    </div>
                    <h3 style={{ margin: '0 0 0.35rem', fontSize: '1.3rem', fontWeight: '900', color: '#fff' }}>
                      Agent Créé avec Succès !
                    </h3>
                    <p style={{ margin: 0, fontSize: '0.85rem', color: '#94a3b8' }}>
                      Voici les accès confidentiels pour <strong>{agentCreatedCredentials.agent.name}</strong> ({agentCreatedCredentials.agent.dropPointName}).
                    </p>
                  </div>

                  <div style={{
                    background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: '16px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '1rem'
                  }}>
                    <div>
                      <span style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: '700' }}>
                        Identifiant Agent (9 chiffres)
                      </span>
                      <div style={{
                        marginTop: '0.3rem', padding: '0.75rem', borderRadius: '10px',
                        background: 'rgba(249,115,22,0.1)', border: '1px solid rgba(249,115,22,0.3)',
                        fontFamily: 'monospace', fontSize: '1.5rem', fontWeight: '900', color: '#60a5fa',
                        letterSpacing: '5px', textAlign: 'center'
                      }}>
                        {agentCreatedCredentials.agent.agentNumber}
                      </div>
                    </div>

                    <div>
                      <span style={{ fontSize: '0.72rem', color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: '700' }}>
                        Code PIN Initial (6 chiffres)
                      </span>
                      <div style={{
                        marginTop: '0.3rem', padding: '0.75rem', borderRadius: '10px',
                        background: 'rgba(34,197,94,0.1)', border: '1px solid rgba(34,197,94,0.3)',
                        fontFamily: 'monospace', fontSize: '1.5rem', fontWeight: '900', color: '#4ade80',
                        letterSpacing: '7px', textAlign: 'center'
                      }}>
                        {agentCreatedCredentials.plainPin}
                      </div>
                    </div>

                    <div style={{
                      padding: '0.65rem 0.85rem', borderRadius: '10px',
                      background: 'rgba(245, 158, 11, 0.08)', border: '1px solid rgba(245, 158, 11, 0.25)',
                      fontSize: '0.78rem', color: '#fcd34d', display: 'flex', gap: '0.5rem', alignItems: 'center'
                    }}>
                      <AlertCircle size={16} style={{ flexShrink: 0 }} />
                      <span>Notez bien ce code PIN car il ne sera plus réaffiché dans cette interface.</span>
                    </div>
                  </div>

                  <div style={{ display: 'flex', gap: '0.75rem' }}>
                    <button
                      type="button"
                      onClick={() => {
                        const text = `Moncolis — Accès Agent Point Relais\nAgent : ${agentCreatedCredentials.agent.name}\nPoint Relais : ${agentCreatedCredentials.agent.dropPointName}\nIdentifiant : ${agentCreatedCredentials.agent.agentNumber}\nCode PIN : ${agentCreatedCredentials.plainPin}\nConnexion : https://moncolis.cd/point-relais`;
                        navigator.clipboard.writeText(text);
                        setCopiedCredentials(true);
                        setTimeout(() => setCopiedCredentials(false), 3000);
                      }}
                      style={{
                        flex: 1, padding: '0.75rem', borderRadius: '10px',
                        border: '1px solid rgba(249,115,22,0.4)', background: 'rgba(249,115,22,0.15)',
                        color: '#60a5fa', fontSize: '0.88rem', fontWeight: '700', cursor: 'pointer',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                        fontFamily: 'inherit'
                      }}
                    >
                      {copiedCredentials ? <><Check size={16} /> Copié !</> : <><Copy size={16} /> Copier les accès</>}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setAgentCreatedCredentials(null);
                        setCopiedCredentials(false);
                      }}
                      style={{
                        padding: '0.75rem 1.5rem', borderRadius: '10px', border: 'none',
                        background: 'linear-gradient(135deg, #22c55e, #16a34a)',
                        color: '#fff', fontSize: '0.88rem', fontWeight: '800', cursor: 'pointer',
                        fontFamily: 'inherit'
                      }}
                    >
                      Terminer
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* -- TAB: Agences --------------------------------------------------- */}
        {activeTab === 'agences' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Header avec Déverrouillage des Options Avancées */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem',
              padding: '1.25rem 1.5rem', background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '16px'
            }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: '800', color: '#fff', margin: 0 }}>
                  Gestion des Agences Partenaires
                </h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  {agences.filter(a => a.status === 'active').length} active(s) · {agences.filter(a => a.status === 'suspended').length} suspendue(s)
                </p>
              </div>

              <div>
                {!isAdvancedUnlocked ? (
                  <button
                    onClick={() => {
                      setAdvancedCodeInput('');
                      setAdvancedCodeError(null);
                      setShowAdvancedUnlockModal(true);
                    }}
                    style={{
                      padding: '0.5rem 1rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.15)',
                      background: 'rgba(255,255,255,0.04)', color: '#fbbf24', fontSize: '0.8rem', fontWeight: '600',
                      cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                    }}
                  >
                    <Lock size={13} /> Déverrouiller Options Avancées
                  </button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{
                      padding: '0.4rem 0.75rem', borderRadius: '8px',
                      background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                      color: '#ef4444', fontSize: '0.75rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '4px'
                    }}>
                      <Unlock size={13} /> Mode critique actif
                    </span>
                    <button
                      onClick={() => setIsAdvancedUnlocked(false)}
                      style={{
                        padding: '0.4rem 0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                        background: 'transparent', color: '#94a3b8', fontSize: '0.75rem', fontWeight: '600', cursor: 'pointer'
                      }}
                    >
                      Re-verrouiller
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Filtres & Tri ordonné */}
            <div style={{ display: 'flex', gap: '0.5rem', flexWrap: 'wrap' }}>
              {[
                { key: 'all' as const, label: `Toutes en ordre (${agences.filter(a => a.status === 'active' || a.status === 'suspended').length})` },
                { key: 'operational' as const, label: `Opérationnelles (${agences.filter(a => a.status === 'active' && a.onboardingCompleted !== false).length})` },
                { key: 'onboarding' as const, label: `Dossier en cours (${agences.filter(a => a.status === 'active' && a.onboardingCompleted === false).length})` },
                { key: 'suspended' as const, label: `Suspendues (${agences.filter(a => a.status === 'suspended').length})` },
              ].map((f) => (
                <button
                  key={f.key}
                  onClick={() => setAgencyFilterMode(f.key)}
                  style={{
                    padding: '0.45rem 0.9rem',
                    borderRadius: '999px',
                    border: agencyFilterMode === f.key ? '1px solid #f97316' : '1px solid rgba(255,255,255,0.1)',
                    background: agencyFilterMode === f.key ? 'rgba(249,115,22,0.16)' : 'rgba(255,255,255,0.03)',
                    color: agencyFilterMode === f.key ? '#fb923c' : '#94a3b8',
                    fontSize: '0.78rem',
                    fontWeight: '700',
                    cursor: 'pointer',
                  }}
                >
                  {f.label}
                </button>
              ))}
            </div>

            {(() => {
              const orderedAgencies = agences
                .filter(a => a.status === 'active' || a.status === 'suspended')
                .filter(a => {
                  if (agencyFilterMode === 'operational') return a.status === 'active' && a.onboardingCompleted !== false;
                  if (agencyFilterMode === 'onboarding') return a.status === 'active' && a.onboardingCompleted === false;
                  if (agencyFilterMode === 'suspended') return a.status === 'suspended';
                  return true;
                })
                .sort((a, b) => {
                  const rank = (x: Agence) => {
                    if (x.status === 'active' && x.onboardingCompleted !== false) return 0;
                    if (x.status === 'active' && x.onboardingCompleted === false) return 1;
                    return 2;
                  };
                  const diff = rank(a) - rank(b);
                  if (diff !== 0) return diff;
                  return a.name.localeCompare(b.name, 'fr');
                });

              if (orderedAgencies.length === 0) {
                return <p style={{ padding: '2rem', textAlign: 'center', color: '#64748b' }}>Aucune agence dans cette catégorie.</p>;
              }

              return orderedAgencies.map(a => (
              <div key={a.id} style={{
                background: '#0d0d0d',
                border: isAdvancedUnlocked
                  ? '1px solid rgba(239,68,68,0.35)'
                  : '1px solid rgba(255,255,255,0.08)',
                borderRadius: '16px', padding: '1.25rem 1.5rem',
                display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap',
              }}>
                {/* Avatar / Logo */}
                <div style={{
                  width: '44px', height: '44px', borderRadius: '12px', flexShrink: 0,
                  background: 'rgba(249,115,22,0.15)', border: '1px solid rgba(249,115,22,0.3)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: '700', fontSize: '1.05rem', color: '#f97316', overflow: 'hidden',
                }}>
                  {a.logoUrl ? (
                    <img src={a.logoUrl} alt={a.name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    a.name.charAt(0)
                  )}
                </div>

                {/* Info */}
                <div style={{ flex: 1, minWidth: '180px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.2rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '1rem', color: '#ffffff' }}>{a.name}</strong>
                    <StatusBadge active={a.status === 'active'} />
                    {a.status === 'active' && (
                      a.onboardingCompleted === false ? (
                        <span style={{
                          padding: '0.18rem 0.6rem', borderRadius: '999px', fontSize: '0.7rem', fontWeight: '700',
                          background: 'rgba(245,158,11,0.14)', color: '#fbbf24', border: '1px solid rgba(245,158,11,0.35)',
                        }}>
                          Onboarding Étape {a.onboardingStep || 1}/4 · Non visible
                        </span>
                      ) : (
                        <span style={{
                          padding: '0.18rem 0.6rem', borderRadius: '999px', fontSize: '0.7rem', fontWeight: '700',
                          background: 'rgba(16,185,129,0.14)', color: '#34d399', border: '1px solid rgba(16,185,129,0.35)',
                        }}>
                          Dossier complet · Visible vendeurs
                        </span>
                      )
                    )}
                  </div>
                  <p style={{ color: '#64748b', fontSize: '0.8rem', margin: 0 }}>
                    {a.email} · {a.phone}{a.rccmNumber ? ` · RCCM: ${a.rccmNumber}` : ''}
                  </p>
                  <p style={{ color: '#64748b', fontSize: '0.75rem', margin: '0.15rem 0 0' }}>{a.address}</p>
                </div>

                {/* Stats */}
                <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  {(() => {
                    const agenceColis = colis.filter(c => c.agenceId === a.id);
                    const agenceLivres = agenceColis.filter(c => c.status === 'Livré');
                    const tauxLivraison = agenceColis.length > 0 ? Math.round((agenceLivres.length / agenceColis.length) * 100) : 0;
                    // Commission due (colis livrés × taux)
                    const commEntry = commissionByAgence.find(e => e.id === a.id);
                    const commissionDue = commEntry?.revenu ?? 0;
                    return (
                      <>
                        <div style={{ textAlign: 'center' }}>
                          <p style={{ fontWeight: '700', fontSize: '1.15rem', color: '#ffffff', margin: 0 }}>{agenceColis.length}</p>
                          <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.2rem 0 0' }}>Colis</p>
                        </div>
                        <div style={{ textAlign: 'center' }}>
                          <p style={{ fontWeight: '700', fontSize: '1.15rem', color: '#ffffff', margin: 0 }}>{tauxLivraison}%</p>
                          <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.2rem 0 0' }}>Taux livraison</p>
                        </div>
                        <div style={{ textAlign: 'center' }}>
                          <p style={{ fontWeight: '700', fontSize: '1.15rem', color: '#ffffff', margin: 0 }}>{a.livreurs}</p>
                          <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.2rem 0 0' }}>Livreurs</p>
                        </div>
                        <div style={{ textAlign: 'center' }}>
                          <p style={{ fontWeight: '700', fontSize: '1.15rem', color: '#ffffff', margin: 0 }}>
                            {a.billingType === 'Commission' ? `${a.billingValue}%` : `${a.billingValue}$`}
                          </p>
                          <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.2rem 0 0' }}>{a.billingType}</p>
                          <button
                            onClick={() => {
                              const type = prompt("Type de facturation (Commission, Mensuel, Annuel)", a.billingType) as 'Commission' | 'Mensuel' | 'Annuel';
                              if (['Commission', 'Mensuel', 'Annuel'].includes(type)) {
                                const valStr = prompt("Valeur de la facturation (en % ou en $)", a.billingValue.toString());
                                if (valStr) {
                                  fetch('/api/admin/agencies/billing', {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json', },
                                    body: JSON.stringify({ agencyId: a.id, billingType: type, billingValue: parseFloat(valStr) })
                                  }).then(() => {
                                    setAgences(prev => prev.map(ag => ag.id === a.id ? { ...ag, billingType: type, billingValue: parseFloat(valStr) } : ag));
                                  });
                                }
                              }
                            }}
                            style={{ background: 'transparent', border: '1px solid rgba(255,255,255,0.15)', color: '#94a3b8', borderRadius: '4px', fontSize: '0.65rem', padding: '0.15rem 0.45rem', marginTop: '0.25rem', cursor: 'pointer' }}
                          >
                            Modifier
                          </button>
                        </div>

                        {/* Dette envers Moncolis (superadmin) */}
                        <div style={{
                          textAlign: 'center',
                          background: '#0d0d0d',
                          border: '1px solid rgba(255,255,255,0.08)',
                          borderRadius: '10px', padding: '0.45rem 0.85rem',
                        }}>
                          <p style={{ fontWeight: '800', fontSize: '1.15rem', color: commissionDue > 0 ? '#f97316' : '#64748b', margin: 0 }}>
                            {commissionDue > 0 ? `${commissionDue.toFixed(2)} $` : '0,00 $'}
                          </p>
                          <p style={{ color: '#64748b', fontSize: '0.68rem', margin: '0.15rem 0 0' }}>
                            Doit à Moncolis
                          </p>
                        </div>

                        <div style={{ textAlign: 'center', background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.08)', padding: '0.45rem 0.85rem', borderRadius: '10px' }}>
                          <p style={{ fontWeight: '700', fontSize: '1.1rem', color: '#ffffff', margin: 0 }}>{a.tauxConversionFC ?? '—'}</p>
                          <p style={{ color: '#64748b', fontSize: '0.68rem', margin: '0.15rem 0 0' }}>Taux FC (1 USD)</p>
                        </div>
                      </>
                    );
                  })()}
                </div>

                {/* Actions */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexShrink: 0, flexWrap: 'wrap' }}>
                  {adminUser?.role === 'superadmin' && (
                  <button
                    onClick={() => requirePin(`Modifier le plafond de commission de ${a.name}`, async () => {
                      setCapInput(String(a.commissionCapUsd ?? 50));
                      setCapModalAgency(a);
                    })}
                    title="Modifier le plafond de dette commission de cette agence"
                    style={{
                      padding: '0.45rem 0.9rem', borderRadius: '9999px',
                      border: '1px solid rgba(249,115,22,0.35)',
                      background: 'rgba(249,115,22,0.08)',
                      color: '#fb923c',
                      cursor: 'pointer', fontFamily: 'inherit', fontWeight: '700', fontSize: '0.76rem',
                    }}
                  >
                    Plafond : ${a.commissionCapUsd ?? 50} (Dette: ${(a.commissionDebtUsd ?? 0).toFixed(2)})
                  </button>
                  )}

                  <button
                    onClick={() => setSelectedAgencyKyb(a)}
                    style={{
                      padding: '0.45rem 1rem', borderRadius: '9999px',
                      border: '1px solid rgba(56,189,248,0.35)',
                      background: 'rgba(56,189,248,0.08)',
                      color: '#38bdf8',
                      cursor: 'pointer', fontFamily: 'inherit', fontWeight: '600', fontSize: '0.8rem',
                      display: 'flex', alignItems: 'center', gap: '5px',
                    }}
                  >
                    <Eye size={13} /> Dossier KYB
                  </button>

                  <button
                    onClick={() => toggleAgenceStatusConfirmed(a.id)}
                    style={{
                      padding: '0.45rem 1.1rem', borderRadius: '9999px',
                      border: '1px solid rgba(255,255,255,0.12)',
                      background: 'rgba(255,255,255,0.03)',
                      color: a.status === 'active' ? '#f97316' : '#22c55e',
                      cursor: 'pointer', fontFamily: 'inherit', fontWeight: '600', fontSize: '0.8rem',
                      transition: 'all 0.2s', flexShrink: 0,
                    }}
                  >
                    {a.status === 'active' ? 'Suspendre' : 'Réactiver'}
                  </button>

                  {isAdvancedUnlocked && (
                    <button
                      onClick={() => {
                        setAgencyToDelete(a);
                        setDeleteConfirmInput('');
                        setDeleteError(null);
                      }}
                      style={{
                        padding: '0.45rem 1.1rem', borderRadius: '9999px',
                        border: '1px solid rgba(239,68,68,0.3)',
                        background: 'rgba(239,68,68,0.08)',
                        color: '#ef4444',
                        cursor: 'pointer', fontFamily: 'inherit', fontWeight: '600', fontSize: '0.8rem',
                        display: 'flex', alignItems: 'center', gap: '5px'
                      }}
                    >
                      <Trash2 size={13} /> Supprimer définitivement
                    </button>
                  )}
                </div>
              </div>
              ));
            })()}
          </div>
        )}

        {/* -- TAB: Entrepôts ------------------------------------------------- */}
        {activeTab === 'fulfillment' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            {/* Header */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem',
              padding: '1.25rem 1.5rem', background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '16px'
            }}>
              <div>
                <h1 style={{ fontSize: '1.35rem', fontWeight: '800', color: '#fff', margin: 0, display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <Boxes size={20} color="#f97316" /> Entrepôts
                </h1>
                <p style={{ margin: '0.25rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  Supervision des espaces de stockage, inventaires vendeurs et réapprovisionnements par agence
                </p>
              </div>
              <button
                onClick={loadFulfillmentData}
                disabled={loadingFulfillment}
                style={{
                  padding: '0.5rem 1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.12)',
                  background: 'rgba(255,255,255,0.04)', color: '#fff', fontSize: '0.78rem', fontWeight: '600',
                  cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                }}
              >
                <RefreshCw size={13} className={loadingFulfillment ? 'animate-spin' : ''} /> Actualiser
              </button>
            </div>

            {/* KPIs */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '1rem' }}>
              <KpiCard
                label="Unités en stock total"
                value={fulfillmentData?.kpis?.totalStockUnits ?? '0'}
                sub={`${fulfillmentData?.kpis?.reservedStockUnits ?? 0} unités réservées`}
              />
              <KpiCard
                label="Abonnements actifs"
                value={fulfillmentData?.kpis?.activeSubscriptionsCount ?? '0'}
                sub={`Sur ${fulfillmentData?.kpis?.totalSubscriptionsCount ?? 0} souscriptions`}
              />
              <KpiCard
                label="Revenu brut stockage"
                value={`${(fulfillmentData?.kpis?.monthlyRevenueEstimate ?? 0).toFixed(2)} $`}
                sub="Loyers totaux actifs"
              />
              <KpiCard
                label="Commission plateforme"
                value={`${(fulfillmentData?.kpis?.totalPlatformCommission ?? 0).toFixed(2)} $`}
                sub="Revenus nets Moncolis"
              />
              <KpiCard
                label="Net reversé agences"
                value={`${(fulfillmentData?.kpis?.netAgencyPayoutEstimate ?? 0).toFixed(2)} $`}
                sub="Part reversée aux hébergeurs"
              />
            </div>

            {/* Sous-navigation Entrepôts */}
            <div style={{ display: 'flex', gap: '0.4rem', borderBottom: '1px solid rgba(255,255,255,0.08)', paddingBottom: '0.75rem', overflowX: 'auto' }}>
              {[
                { key: 'abonnements', label: `Locations & Abonnements (${fulfillmentData?.subscriptions?.length ?? 0})` },
                { key: 'espaces', label: `Espaces Agences (${fulfillmentData?.spaces?.length ?? 0})` },
                { key: 'inventaire', label: `Inventaire Stocks (${fulfillmentData?.inventory?.length ?? 0})` },
                { key: 'mouvements', label: `Mouvements & Audit (${fulfillmentData?.movements?.length ?? 0})` },
              ].map(st => (
                <button
                  key={st.key}
                  onClick={() => setFulfillmentSubTab(st.key as any)}
                  style={{
                    padding: '0.45rem 1rem', borderRadius: '9999px', border: 'none',
                    background: fulfillmentSubTab === st.key ? '#ffffff' : 'rgba(255,255,255,0.04)',
                    color: fulfillmentSubTab === st.key ? '#000000' : '#94a3b8',
                    fontSize: '0.78rem', fontWeight: fulfillmentSubTab === st.key ? '700' : '500',
                    cursor: 'pointer', transition: 'all 0.15s', whiteSpace: 'nowrap'
                  }}
                >
                  {st.label}
                </button>
              ))}
            </div>

            {/* CONTENU SOUS-ONGLET 1: ABONNEMENTS */}
            {fulfillmentSubTab === 'abonnements' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(!fulfillmentData?.subscriptions || fulfillmentData.subscriptions.length === 0) ? (
                  <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem', background: 'rgba(255,255,255,0.02)', borderRadius: '12px' }}>
                    Aucun abonnement de stockage vendeur enregistré pour le moment.
                  </div>
                ) : (
                  fulfillmentData.subscriptions.map((sub: any) => (
                    <div key={sub.id} style={{
                      background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
                      borderRadius: '12px', padding: '1rem', display: 'flex', alignItems: 'center',
                      justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem'
                    }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <strong style={{ fontSize: '0.95rem', color: '#fff' }}>{sub.vendorName}</strong>
                          <span style={{ fontSize: '0.75rem', color: '#94a3b8' }}>({sub.vendorEmail})</span>
                          <span style={{
                            fontSize: '0.7rem', fontWeight: '800', padding: '2px 8px', borderRadius: '6px',
                            background: sub.status === 'ACTIVE' ? 'rgba(34,197,94,0.15)' : sub.status === 'PENDING' ? 'rgba(245,158,11,0.15)' : 'rgba(239,68,68,0.15)',
                            color: sub.status === 'ACTIVE' ? '#4ade80' : sub.status === 'PENDING' ? '#fbbf24' : '#f87171'
                          }}>
                            {sub.status}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#cbd5e1', marginTop: '0.3rem' }}>
                          Agence d&apos;hébergement : <strong style={{ color: '#f97316' }}>{sub.agencyName}</strong> · {sub.slots_count} emplacement(s) · {sub.price_paid} {sub.currency}/mois
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap', marginTop: '0.4rem', fontSize: '0.75rem' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', background: 'rgba(255,255,255,0.05)', color: '#94a3b8' }}>
                            Loyer : <strong style={{ color: '#fff' }}>{sub.price_paid} {sub.currency}</strong>
                          </span>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', background: 'rgba(249,115,22,0.1)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.2)' }}>
                            Commission plateforme ({sub.commission_rate ?? 10}%) : <strong style={{ color: '#f97316' }}>{(sub.commission_amount ?? (sub.price_paid * 0.1)).toFixed(2)} {sub.currency}</strong>
                          </span>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', background: 'rgba(34,197,94,0.1)', color: '#4ade80', border: '1px solid rgba(34,197,94,0.2)' }}>
                            Net Agence : <strong style={{ color: '#22c55e' }}>{(sub.net_agency_amount ?? (sub.price_paid * 0.9)).toFixed(2)} {sub.currency}</strong>
                          </span>
                        </div>
                        <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.3rem' }}>
                          Période : {sub.start_date ? new Date(sub.start_date).toLocaleDateString('fr-FR') : '—'} au {sub.end_date ? new Date(sub.end_date).toLocaleDateString('fr-FR') : '—'}
                        </div>
                      </div>

                      {/* Actions Super Admin */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button
                          onClick={() => {
                            setCommissionModal({
                              type: 'subscription',
                              id: sub.id,
                              title: 'Commission sur location d\'entrepôt',
                              subtitle: `${sub.vendorName} · ${sub.agencyName}`,
                              pricePaid: Number(sub.price_paid || 0),
                              currency: sub.currency || 'USD',
                              currentRate: sub.commission_rate ?? 10,
                              currentAmount: sub.commission_amount
                            });
                            setCommissionRateInput(sub.commission_rate ?? 10);
                          }}
                          style={{
                            padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid rgba(249,115,22,0.4)',
                            background: 'rgba(249,115,22,0.12)', color: '#fb923c', fontSize: '0.72rem', fontWeight: '800', cursor: 'pointer'
                          }}
                        >
                          Fixer commission
                        </button>
                        {sub.status !== 'ACTIVE' && (
                          <button
                            onClick={() => handleUpdateSubscriptionStatus(sub.id, 'ACTIVE')}
                            style={{
                              padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid rgba(34,197,94,0.4)',
                              background: 'rgba(34,197,94,0.15)', color: '#4ade80', fontSize: '0.72rem', fontWeight: '800', cursor: 'pointer'
                            }}
                          >
                            Activer
                          </button>
                        )}
                        {sub.status === 'ACTIVE' && (
                          <button
                            onClick={() => handleUpdateSubscriptionStatus(sub.id, 'CANCELLED')}
                            style={{
                              padding: '0.35rem 0.75rem', borderRadius: '8px', border: '1px solid rgba(239,68,68,0.4)',
                              background: 'rgba(239,68,68,0.15)', color: '#f87171', fontSize: '0.72rem', fontWeight: '800', cursor: 'pointer'
                            }}
                          >
                            Résilier
                          </button>
                        )}
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* CONTENU SOUS-ONGLET 2: ESPACES AGENCES */}
            {fulfillmentSubTab === 'espaces' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(!fulfillmentData?.spaces || fulfillmentData.spaces.length === 0) ? (
                  <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem', background: 'rgba(255,255,255,0.02)', borderRadius: '12px' }}>
                    Aucun espace d'entrepôt configuré pour le moment.
                  </div>
                ) : (
                  fulfillmentData.spaces.map((sp: any) => (
                    <div key={sp.id} style={{
                      background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
                      borderRadius: '12px', padding: '1rem', display: 'flex', alignItems: 'center',
                      justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem'
                    }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <strong style={{ fontSize: '0.95rem', color: '#fff' }}>{sp.name}</strong>
                          <span style={{ fontSize: '0.75rem', color: '#f97316' }}>({sp.agencyName})</span>
                          <span style={{
                            fontSize: '0.7rem', fontWeight: '800', padding: '2px 8px', borderRadius: '6px',
                            background: sp.is_active ? 'rgba(34,197,94,0.15)' : 'rgba(239,68,68,0.15)',
                            color: sp.is_active ? '#4ade80' : '#f87171'
                          }}>
                            {sp.is_active ? 'Actif' : 'Inactif'}
                          </span>
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#cbd5e1', marginTop: '0.3rem' }}>
                          Capacité : {sp.available_slots} / {sp.total_slots} dispo · {sp.price_per_month} {sp.currency}/mois {sp.dimensions ? `· ${sp.dimensions}` : ''}
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', marginTop: '0.3rem', fontSize: '0.75rem' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', background: 'rgba(249,115,22,0.1)', color: '#fb923c', border: '1px solid rgba(249,115,22,0.2)' }}>
                            Commission par défaut : <strong>{sp.commission_rate ?? 10}%</strong>
                          </span>
                        </div>
                        {sp.description && (
                          <div style={{ fontSize: '0.72rem', color: '#64748b', marginTop: '0.2rem' }}>
                            {sp.description}
                          </div>
                        )}
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                        <button
                          onClick={() => {
                            setCommissionModal({
                              type: 'space',
                              id: sp.id,
                              title: 'Commission par défaut de l\'espace',
                              subtitle: `${sp.name} (${sp.agencyName})`,
                              currentRate: sp.commission_rate ?? 10,
                            });
                            setCommissionRateInput(sp.commission_rate ?? 10);
                          }}
                          style={{
                            padding: '0.4rem 0.85rem', borderRadius: '8px', border: '1px solid rgba(249,115,22,0.4)',
                            background: 'rgba(249,115,22,0.12)', color: '#fb923c', fontSize: '0.75rem', fontWeight: '800', cursor: 'pointer'
                          }}
                        >
                          Taux commission
                        </button>
                        <button
                          onClick={() => handleToggleSpaceStatus(sp.id, sp.is_active)}
                          style={{
                            padding: '0.4rem 0.85rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                            background: sp.is_active ? 'rgba(239,68,68,0.15)' : 'rgba(34,197,94,0.15)',
                            color: sp.is_active ? '#f87171' : '#4ade80', fontSize: '0.75rem', fontWeight: '800', cursor: 'pointer'
                          }}
                        >
                          {sp.is_active ? 'Désactiver' : 'Activer'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* CONTENU SOUS-ONGLET 3: INVENTAIRE */}
            {fulfillmentSubTab === 'inventaire' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {(!fulfillmentData?.inventory || fulfillmentData.inventory.length === 0) ? (
                  <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem', background: 'rgba(255,255,255,0.02)', borderRadius: '12px' }}>
                    Aucun article stocké dans les entrepôts.
                  </div>
                ) : (
                  fulfillmentData.inventory.map((inv: any) => (
                    <div key={inv.id} style={{
                      background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
                      borderRadius: '12px', padding: '1rem', display: 'flex', alignItems: 'center',
                      justifyContent: 'space-between', flexWrap: 'wrap', gap: '1rem'
                    }}>
                      <div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                          <strong style={{ fontSize: '0.95rem', color: '#fff' }}>{inv.product_name}</strong>
                          {inv.sku && <span style={{ fontSize: '0.72rem', color: '#64748b', fontFamily: 'monospace' }}>SKU: {inv.sku}</span>}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: '#cbd5e1', marginTop: '0.3rem' }}>
                          Vendeur : <strong style={{ color: '#fff' }}>{inv.vendorName}</strong> · Entrepôt : <strong style={{ color: '#f97316' }}>{inv.agencyName}</strong>
                        </div>
                        <div style={{ fontSize: '0.75rem', color: '#94a3b8', marginTop: '0.2rem' }}>
                          Emplacement : {inv.shelf_location || 'Non assigné'} · Prix unitaire : {inv.unit_price} {inv.unit_currency}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: '1rem' }}>
                        <div style={{ textAlign: 'right' }}>
                          <div style={{ fontSize: '1.25rem', fontWeight: '900', color: inv.quantity_in_stock > (inv.low_stock_threshold || 5) ? '#22c55e' : '#f87171' }}>
                            {inv.quantity_in_stock} en stock
                          </div>
                          {inv.quantity_reserved > 0 && (
                            <div style={{ fontSize: '0.72rem', color: '#fbbf24' }}>
                              ({inv.quantity_reserved} réservé)
                            </div>
                          )}
                        </div>

                        <button
                          onClick={() => {
                            setAdjustInventoryModal({ id: inv.id, name: inv.product_name, current: inv.quantity_in_stock });
                            setAdjustQuantityInput(inv.quantity_in_stock);
                            setAdjustReasonInput('');
                          }}
                          style={{
                            padding: '0.4rem 0.85rem', borderRadius: '8px', border: '1px solid rgba(249,115,22,0.4)',
                            background: 'rgba(249,115,22,0.12)', color: '#fb923c', fontSize: '0.75rem', fontWeight: '800', cursor: 'pointer'
                          }}
                        >
                          Ajuster stock
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* CONTENU SOUS-ONGLET 4: MOUVEMENTS & AUDIT */}
            {fulfillmentSubTab === 'mouvements' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
                {(!fulfillmentData?.movements || fulfillmentData.movements.length === 0) ? (
                  <div style={{ padding: '2rem', textAlign: 'center', color: '#64748b', fontSize: '0.85rem', background: 'rgba(255,255,255,0.02)', borderRadius: '12px' }}>
                    Aucun mouvement d'entrepôt enregistré pour l'instant.
                  </div>
                ) : (
                  fulfillmentData.movements.map((m: any) => (
                    <div key={m.id} style={{
                      background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)',
                      borderRadius: '10px', padding: '0.75rem 1rem', display: 'flex', alignItems: 'center',
                      justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem'
                    }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                        <span style={{
                          fontSize: '0.72rem', fontWeight: '900', padding: '2px 8px', borderRadius: '6px',
                          background: m.type === 'DEPOSIT' ? 'rgba(34,197,94,0.15)' : m.type === 'DISPATCH' ? 'rgba(59,130,246,0.15)' : m.type === 'RETURN' ? 'rgba(168,85,247,0.15)' : 'rgba(245,158,11,0.15)',
                          color: m.type === 'DEPOSIT' ? '#4ade80' : m.type === 'DISPATCH' ? '#60a5fa' : m.type === 'RETURN' ? '#c084fc' : '#fbbf24'
                        }}>
                          {m.type}
                        </span>
                        <div>
                          <div style={{ fontSize: '0.82rem', fontWeight: '700', color: '#fff' }}>
                            {m.type === 'DEPOSIT' && `Entrée stock : +${m.quantity} unités`}
                            {m.type === 'DISPATCH' && `Expédition commande : -${Math.abs(m.quantity)} unités`}
                            {m.type === 'RETURN' && `Retour réintégré : +${m.quantity} unités`}
                            {m.type === 'ADJUSTMENT' && `Ajustement inventaire : ${m.quantity > 0 ? `+${m.quantity}` : m.quantity} unités`}
                          </div>
                          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                            Agence: {m.agencyName} · Vendeur: {m.vendorName} · Par: {m.performed_by || 'Système'}
                          </div>
                        </div>
                      </div>

                      <div style={{ textAlign: 'right' }}>
                        <div style={{ fontSize: '0.78rem', fontWeight: '800', color: '#94a3b8' }}>
                          Stock: {m.previous_stock} → {m.new_stock}
                        </div>
                        <div style={{ fontSize: '0.7rem', color: '#64748b' }}>
                          {new Date(m.created_at).toLocaleString('fr-FR')}
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        )}

        {/* -- TAB: Vendeurs -------------------------------------------------- */}
        {activeTab === 'vendeurs' && (
          <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
            {/* Header avec Déverrouillage des Options Avancées */}
            <div style={{
              display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '0.75rem',
              padding: '1.25rem 1.5rem', background: '#0d0d0d', border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '16px'
            }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: '800', color: '#fff', margin: 0 }}>
                  Gestion des Vendeurs Partenaires
                </h2>
                <p style={{ margin: '0.2rem 0 0', fontSize: '0.8rem', color: '#64748b' }}>
                  {vendeurs.filter(v => v.status === 'active').length} actif(s) · {vendeurs.filter(v => v.status === 'suspended').length} suspendu(s)
                </p>
              </div>

              <div>
                {!isAdvancedUnlocked ? (
                  <button
                    onClick={() => {
                      setAdvancedCodeInput('');
                      setAdvancedCodeError(null);
                      setShowAdvancedUnlockModal(true);
                    }}
                    style={{
                      padding: '0.5rem 1rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.15)',
                      background: 'rgba(255,255,255,0.04)', color: '#fbbf24', fontSize: '0.8rem', fontWeight: '600',
                      cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
                    }}
                  >
                    <Lock size={13} /> Déverrouiller Options Avancées
                  </button>
                ) : (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
                    <span style={{
                      padding: '0.4rem 0.75rem', borderRadius: '8px',
                      background: 'rgba(239,68,68,0.1)', border: '1px solid rgba(239,68,68,0.3)',
                      color: '#ef4444', fontSize: '0.75rem', fontWeight: '700', display: 'flex', alignItems: 'center', gap: '4px'
                    }}>
                      <Unlock size={13} /> Mode critique actif
                    </span>
                    <button
                      onClick={() => setIsAdvancedUnlocked(false)}
                      style={{
                        padding: '0.4rem 0.75rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                        background: 'transparent', color: '#94a3b8', fontSize: '0.75rem', fontWeight: '600', cursor: 'pointer'
                      }}
                    >
                      Re-verrouiller
                    </button>
                  </div>
                )}
              </div>
            </div>

            {vendeurs.map(v => (
              <div key={v.id} style={{
                background: '#0d0d0d',
                border: isAdvancedUnlocked
                  ? '1px solid rgba(239,68,68,0.35)'
                  : '1px solid rgba(255,255,255,0.08)',
                borderRadius: '16px', padding: '1.25rem 1.5rem',
                display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap',
              }}>
                <div style={{
                  width: '44px', height: '44px', borderRadius: '12px', flexShrink: 0,
                  background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.1)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontWeight: '700', fontSize: '1.05rem', color: '#ffffff',
                }}>
                  {v.name.charAt(0)}
                </div>

                <div style={{ flex: 1, minWidth: '180px' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', marginBottom: '0.2rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '1rem', color: '#ffffff' }}>{v.name}</strong>
                    <StatusBadge active={v.status === 'active'} />
                  </div>
                  <p style={{ color: '#64748b', fontSize: '0.8rem', margin: 0 }}>{v.email}</p>
                  <p style={{ color: '#64748b', fontSize: '0.75rem', margin: '0.15rem 0 0' }}>
                    Inscrit le {safeFormatDate(v.joinedDate)}
                  </p>
                </div>

                <div style={{ display: 'flex', gap: '1.5rem', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div style={{ textAlign: 'center' }}>
                    <p style={{ fontWeight: '700', fontSize: '1.15rem', color: '#ffffff', margin: 0 }}>{v.totalColis}</p>
                    <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.2rem 0 0' }}>Colis</p>
                  </div>
                  <div style={{ textAlign: 'center' }}>
                    <p style={{ fontWeight: '700', fontSize: '1.15rem', color: '#ffffff', margin: 0 }}>
                      {v.revenu > 0 ? `${v.revenu.toFixed(2)} $` : '0.00 $'}
                    </p>
                    <p style={{ color: '#64748b', fontSize: '0.72rem', margin: '0.2rem 0 0' }}>Revenu (valeur colis)</p>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexShrink: 0 }}>
                  <button
                    onClick={() => toggleVendeurStatusConfirmed(v.id)}
                    style={{
                      padding: '0.45rem 1.1rem', borderRadius: '9999px',
                      border: '1px solid rgba(255,255,255,0.12)',
                      background: 'rgba(255,255,255,0.03)',
                      color: v.status === 'active' ? '#f97316' : '#22c55e',
                      cursor: 'pointer', fontFamily: 'inherit', fontWeight: '600', fontSize: '0.8rem',
                      transition: 'all 0.2s', flexShrink: 0,
                    }}
                  >
                    {v.status === 'active' ? 'Suspendre' : 'Réactiver'}
                  </button>

                  {isAdvancedUnlocked && (
                    <button
                      onClick={() => {
                        setVendorToDelete(v);
                        setDeleteVendorConfirmInput('');
                        setDeleteVendorError(null);
                      }}
                      style={{
                        padding: '0.45rem 1.1rem', borderRadius: '9999px',
                        border: '1px solid rgba(239,68,68,0.3)',
                        background: 'rgba(239,68,68,0.08)',
                        color: '#ef4444',
                        cursor: 'pointer', fontFamily: 'inherit', fontWeight: '600', fontSize: '0.8rem',
                        display: 'flex', alignItems: 'center', gap: '5px'
                      }}
                    >
                      <Trash2 size={13} /> Supprimer définitivement
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* -- TAB: Réclamations & Litiges --------------------------------------- */}
        {activeTab === 'reclamations' && (
          <div className="animate-fade-in">
            {/* Header */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1.5rem' }}>
              <div>
                <h2 style={{ fontSize: '1.25rem', fontWeight: '700', color: '#fff', margin: 0 }}>Réclamations &amp; Litiges</h2>
                <p style={{ color: 'rgba(255,255,255,0.4)', fontSize: '0.8rem', margin: '0.25rem 0 0' }}>Arbitrage des litiges vendeurs, refus points relais et colis bloqués</p>
              </div>
              <button
                onClick={reloadColisData}
                style={{ padding: '0.5rem 1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'transparent', color: '#fff', fontSize: '0.8rem', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.4rem' }}
              >
                Actualiser
              </button>
            </div>

            {/* KPI Cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4,1fr)', gap: '1rem', marginBottom: '1.5rem' }}>
              {[
                { label: 'Litiges vendeurs', value: colis.filter(c => c.status === 'En réclamation' || c.status === 'IN_DISPUTE' || c.claimStatus === 'OPEN').length, color: '#ef4444' },
                { label: 'Refus points relais', value: colis.filter(c => c.status === 'Refusé par le point relais' || c.status === 'REFUSED_BY_DROP_POINT').length, color: '#f97316' },
                { label: 'Sans mouvement +48h', value: staleColis.length, color: '#eab308' },
                { label: 'Tous les incidents', value: disputeColis.length + staleColis.length, color: '#a855f7' },
              ].map(kpi => (
                <div key={kpi.label} style={{ background: 'rgba(255,255,255,0.03)', border: `1px solid ${kpi.color}33`, borderRadius: '12px', padding: '1rem 1.25rem' }}>
                  <div style={{ fontSize: '1.75rem', fontWeight: '800', color: kpi.color }}>{kpi.value}</div>
                  <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)', marginTop: '0.3rem' }}>{kpi.label}</div>
                </div>
              ))}
            </div>

            {/* Sub-tabs + Search */}
            <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '1rem', flexWrap: 'wrap', alignItems: 'center' }}>
              {([
                { key: 'all', label: 'Tous' },
                { key: 'disputes', label: 'Litiges' },
                { key: 'refused', label: 'Refusés' },
                { key: 'stale', label: 'Bloqués' },
              ] as const).map(st => (
                <button
                  key={st.key}
                  onClick={() => setReclamationSubTab(st.key)}
                  style={{
                    padding: '0.4rem 0.9rem', borderRadius: '8px', border: '1px solid',
                    borderColor: reclamationSubTab === st.key ? '#f97316' : 'rgba(255,255,255,0.1)',
                    background: reclamationSubTab === st.key ? 'rgba(249,115,22,0.15)' : 'transparent',
                    color: reclamationSubTab === st.key ? '#f97316' : 'rgba(255,255,255,0.5)',
                    fontSize: '0.8rem', cursor: 'pointer', fontWeight: reclamationSubTab === st.key ? '700' : '400',
                  }}
                >{st.label}</button>
              ))}
              <input
                className="input-field"
                placeholder="Rechercher (tracking, client, vendeur...)"
                value={searchReclamation}
                onChange={e => setSearchReclamation(e.target.value)}
                style={{ flex: 1, minWidth: '220px', padding: '0.45rem 0.9rem', fontSize: '0.8rem' }}
              />
            </div>

            {/* Liste des dossiers */}
            {filteredReclamations.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '4rem 2rem', color: 'rgba(255,255,255,0.3)' }}>
                <div style={{ fontSize: '1rem', fontWeight: '600' }}>Aucun incident en cours</div>
                <div style={{ fontSize: '0.8rem', marginTop: '0.5rem' }}>Tous les colis sont dans un état normal.</div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem' }}>
                {filteredReclamations.map(c => {
                  const isDispute = c.status === 'En réclamation' || c.status === 'IN_DISPUTE' || c.claimStatus === 'OPEN';
                  const isRefused = c.status === 'Refusé par le point relais' || c.status === 'REFUSED_BY_DROP_POINT';
                  const badgeStyle = getStatusBadgeStyle(c.status);
                  return (
                    <div key={c.id} style={{ background: 'rgba(255,255,255,0.03)', border: `1px solid ${isDispute ? 'rgba(239,68,68,0.3)' : isRefused ? 'rgba(249,115,22,0.3)' : 'rgba(234,179,8,0.25)'}`, borderRadius: '14px', padding: '1.25rem 1.5rem' }}>
                      {/* Tracking + badges */}
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', flexWrap: 'wrap', marginBottom: '0.75rem' }}>
                        <span style={{ fontFamily: 'monospace', fontWeight: '800', fontSize: '0.9rem', color: '#fff' }}>{c.trackingCode || c.id.slice(0, 12).toUpperCase()}</span>
                        <span style={{ padding: '0.2rem 0.65rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700', background: badgeStyle.bg, color: badgeStyle.text, border: `1px solid ${badgeStyle.border}` }}>{c.status}</span>
                        {isDispute && <span style={{ padding: '0.2rem 0.65rem', borderRadius: '6px', fontSize: '0.72rem', fontWeight: '700', background: 'rgba(239,68,68,0.15)', color: '#f87171', border: '1px solid rgba(239,68,68,0.4)' }}>Retrait bloqué</span>}
                        <span style={{ marginLeft: 'auto', fontSize: '0.75rem', color: 'rgba(255,255,255,0.35)' }}>{c.date}</span>
                      </div>

                      {/* Motif */}
                      {(c.claimReason || c.refusalComment) && (
                        <div style={{ background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.25)', borderRadius: '8px', padding: '0.6rem 0.9rem', marginBottom: '0.75rem', fontSize: '0.8rem', color: '#fca5a5' }}>
                          <strong>Motif :</strong> {c.claimReason || c.refusalComment}
                        </div>
                      )}

                      {/* Parties */}
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '0.5rem 1.5rem', marginBottom: '0.9rem' }}>
                        {[
                          { label: 'Vendeur', val: c.vendeur, sub: c.vendeurPhone },
                          { label: 'Agence', val: c.agence },
                          { label: 'Client', val: c.clientName, sub: c.clientPhone },
                          { label: 'Montants', val: `Livraison: ${c.montant.toFixed(2)} $`, sub: c.prixColis ? `Colis: ${c.prixColis.toFixed(2)} $` : undefined },
                        ].map(item => (
                          <div key={item.label}>
                            <div style={{ fontSize: '0.68rem', color: 'rgba(255,255,255,0.35)', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '0.15rem' }}>{item.label}</div>
                            <div style={{ fontSize: '0.82rem', color: '#fff', fontWeight: '600' }}>{item.val}</div>
                            {item.sub && <div style={{ fontSize: '0.75rem', color: 'rgba(255,255,255,0.45)' }}>{item.sub}</div>}
                          </div>
                        ))}
                      </div>

                      {/* Actions */}
                      <div style={{ display: 'flex', gap: '0.6rem', flexWrap: 'wrap' }}>
                        <button
                          onClick={() => setSelectedPackage(c)}
                          style={{ padding: '0.45rem 1rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)', background: 'transparent', color: '#fff', fontSize: '0.78rem', cursor: 'pointer' }}
                        >
                          Voir détails
                        </button>
                        <button
                          onClick={() => setArbitrationModal({ colis: c, resolution: 'RESTORE_AVAILABLE', note: '', submitting: false, error: null })}
                          style={{ padding: '0.45rem 1rem', borderRadius: '8px', border: 'none', background: isDispute ? '#ef4444' : '#f97316', color: '#fff', fontSize: '0.78rem', fontWeight: '700', cursor: 'pointer' }}
                        >
                          Arbitrer ce litige
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* -- TAB: Colis ----------------------------------------------------- */}
        {activeTab === 'colis' && (
          <div className="animate-fade-in">
            {/* Filters */}
            <div style={{ display: 'flex', gap: '0.75rem', marginBottom: '1.5rem', flexWrap: 'wrap' }}>
              <input
                className="input-field"
                placeholder="Rechercher (ID, client, vendeur...)"
                value={searchColis}
                onChange={e => setSearchColis(e.target.value)}
                style={{ flex: 1, minWidth: '200px', padding: '0.55rem 1rem', fontSize: '0.875rem' }}
              />
              <select
                value={colisFilter}
                onChange={e => setColisFilter(e.target.value)}
                className="input-field"
                style={{ padding: '0.55rem 0.9rem', width: 'auto', fontSize: '0.875rem' }}
              >
                {['Tous', 'En attente', 'Accepte', 'En transit', 'Livré', 'En réclamation', 'Refusé par le point relais', 'Refuse', 'Annule'].map(s => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </div>

            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '14px', overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
                <thead>
                  <tr style={{ borderBottom: '1px solid rgba(255,255,255,0.05)' }}>
                    {['ID Colis', 'Client', 'Vendeur', 'Agence', 'Date', 'Frais de livraison', 'Statut'].map(h => (
                      <th key={h} style={{ padding: '1rem 1.25rem', textAlign: 'left', opacity: 0.4, fontWeight: '600', fontSize: '0.75rem', textTransform: 'uppercase', whiteSpace: 'nowrap' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {paginatedColis.map((c, i) => {
                    // Détecter colis bloqués > 48h (CREATED ou PENDING_AGENCY)
                    const isStuck = (() => {
                      if (!['Créé', "En attente d'agence"].includes(c.status)) return false;
                      const rawMs = c.rawDate ? new Date(c.rawDate).getTime() : NaN;
                      if (isNaN(rawMs)) return false;
                      return (Date.now() - rawMs) > 48 * 3600 * 1000;
                    })();
                    return (
                    <tr key={c.id}
                      onClick={() => setSelectedPackage(c)}
                      style={{ borderBottom: i < paginatedColis.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none', transition: 'background 0.15s', cursor: 'pointer' }}
                      onMouseEnter={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'rgba(255,255,255,0.03)'; }}
                      onMouseLeave={e => { (e.currentTarget as HTMLTableRowElement).style.background = 'transparent'; }}
                    >
                      <td style={{ padding: '1rem 1.25rem', whiteSpace: 'nowrap' }}>
                        <span style={{ fontFamily: 'monospace', color: '#fb923c', fontWeight: '800', background: 'rgba(251,146,60,0.1)', padding: '0.15rem 0.5rem', borderRadius: '6px' }}>
                          {c.trackingCode || ('MC-' + c.id.slice(0,8).toUpperCase())}
                        </span>
                        {isStuck && (
                          <span title="Colis bloqué depuis plus de 48h" style={{ marginLeft: '0.4rem', fontSize: '0.65rem', fontWeight: '800', color: '#f87171', background: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.3)', padding: '0.1rem 0.4rem', borderRadius: '4px' }}>
                            &gt;48h
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '1rem 1.25rem', whiteSpace: 'nowrap' }}>{c.clientName}</td>
                      <td style={{ padding: '1rem 1.25rem', opacity: c.vendeur === '—' ? 0.35 : 0.85, fontStyle: c.vendeur === '—' ? 'italic' : 'normal' }}>{c.vendeur}</td>
                      <td style={{ padding: '1rem 1.25rem' }}>
                        {c.agenceId ? (
                          <span style={{ color: '#cbd5e1' }}>{c.agence}</span>
                        ) : (
                          <span style={{ color: '#f87171', fontWeight: '700', background: 'rgba(239,68,68,0.12)', padding: '0.15rem 0.45rem', borderRadius: '4px', fontSize: '0.72rem' }}>Orphelin</span>
                        )}
                      </td>
                      <td style={{ padding: '1rem 1.25rem', opacity: 0.55, whiteSpace: 'nowrap' }}>{safeFormatDate(c.rawDate || c.date)}</td>
                      <td style={{ padding: '1rem 1.25rem', fontWeight: '600', color: '#22c55e', whiteSpace: 'nowrap' }}>
                        {c.montant > 0 ? `${c.montant.toFixed(2)} $` : <span style={{ color: '#f87171', fontWeight: '700' }}>0.00 $</span>}
                      </td>
                      <td style={{ padding: '1rem 1.25rem' }}>
                        <ColisStatusBadge status={c.status} />
                      </td>
                    </tr>
                    );
                  })}
                  {filteredColis.length === 0 && (
                    <tr>
                      <td colSpan={7} style={{ padding: '3rem', textAlign: 'center', opacity: 0.4 }}>
                        Aucun colis ne correspond aux filtres.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {/* Pagination */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.75rem', flexWrap: 'wrap', gap: '0.5rem' }}>
              <p style={{ opacity: 0.4, fontSize: '0.8rem', margin: 0 }}>
                {filteredColis.length} colis · Page {colisPage}/{totalColisPages}
              </p>
              <div style={{ display: 'flex', gap: '0.4rem' }}>
                <button onClick={() => setColisPage(p => Math.max(1, p - 1))} disabled={colisPage <= 1}
                  style={{ padding: '0.35rem 0.8rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)', color: colisPage <= 1 ? 'rgba(255,255,255,0.2)' : '#fff', cursor: colisPage <= 1 ? 'not-allowed' : 'pointer', fontSize: '0.8rem' }}>
                  ← Préc.
                </button>
                <button onClick={() => setColisPage(p => Math.min(totalColisPages, p + 1))} disabled={colisPage >= totalColisPages}
                  style={{ padding: '0.35rem 0.8rem', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)', background: 'rgba(255,255,255,0.04)', color: colisPage >= totalColisPages ? 'rgba(255,255,255,0.2)' : '#fff', cursor: colisPage >= totalColisPages ? 'not-allowed' : 'pointer', fontSize: '0.8rem' }}>
                  Suiv. →
                </button>
              </div>
            </div>
          </div>
        )}

        {/* -- TAB: Journal d'Activités & Audit Global ----------------------- */}
        {activeTab === 'activites' && (
          <AdminActivitiesView />
        )}

        {/* -- TAB: Diagnostique ---------------------------------------------- */}
        {activeTab === 'diagnostique' && (
          <div className="animate-fade-in">

            {/* Header + Refresh */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1.5rem', flexWrap: 'wrap', gap: '1rem' }}>
              <div>
                <p style={{ opacity: 0.5, fontSize: '0.82rem', margin: 0 }}>Derniere mise a jour automatique : en temps reel</p>
              </div>
              <button
                onClick={handleDiagRefresh}
                disabled={diagRefreshing}
                style={{
                  padding: '0.55rem 1.2rem', borderRadius: '9999px', border: '1px solid rgba(255,255,255,0.12)',
                  background: diagRefreshing ? 'rgba(255,255,255,0.04)' : 'rgba(255,255,255,0.06)',
                  color: diagRefreshing ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.7)',
                  cursor: diagRefreshing ? 'not-allowed' : 'pointer',
                  fontFamily: 'inherit', fontSize: '0.82rem', fontWeight: '600',
                  transition: 'all 0.2s',
                }}
              >
                {diagRefreshing ? 'Actualisation...' : 'Actualiser'}
              </button>
            </div>

            {/* Live metrics row */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '1rem', marginBottom: '1.75rem' }}>
              {/* Uptime */}
              <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '14px', padding: '1.25rem' }}>
                <p style={{ fontSize: '0.72rem', opacity: 0.5, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.4rem' }}>Session ouverte</p>
                <p style={{ fontFamily: 'monospace', fontSize: '1.4rem', fontWeight: '800', color: '#22c55e', margin: 0 }}>{formatUptime(uptime)}</p>
                <p style={{ fontSize: '0.72rem', opacity: 0.4, marginTop: '0.3rem' }}>hh:mm:ss</p>
              </div>

              {/* JS Heap — MÉMOIRE NAVIGATEUR (pas le serveur) */}
              <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '14px', padding: '1.25rem' }}>
                <p style={{ fontSize: '0.72rem', opacity: 0.5, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.4rem' }}>Mémoire navigateur (JS Heap)</p>
                {memUsed !== null ? (
                  <>
                    <p style={{ fontSize: '1.4rem', fontWeight: '800', color: memUsed > memTotal! * 0.7 ? '#fb923c' : '#10b981', margin: 0 }}>{memUsed} MB</p>
                    <div style={{ marginTop: '0.5rem', height: '4px', background: 'rgba(255,255,255,0.08)', borderRadius: '2px', overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${Math.min(100, Math.round(memUsed / memTotal! * 100))}%`, background: memUsed > memTotal! * 0.7 ? '#fb923c' : '#10b981', borderRadius: '2px', transition: 'width 1s ease' }} />
                    </div>
                    <p style={{ fontSize: '0.7rem', opacity: 0.4, marginTop: '0.3rem' }}>limite JS heap : {memTotal} MB</p>
                  </>
                ) : (
                  <p style={{ fontSize: '0.82rem', opacity: 0.4, margin: 0 }}>Non disponible (Firefox / Safari)</p>
                )}
              </div>

              {/* Connexion réseau — NAVIGATEUR (pas le serveur) */}
              <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '14px', padding: '1.25rem' }}>
                <p style={{ fontSize: '0.72rem', opacity: 0.5, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.4rem' }}>Connexion réseau navigateur</p>
                <p style={{ fontSize: '1.4rem', fontWeight: '800', color: '#f97316', margin: 0, textTransform: 'uppercase' }}>{connection}</p>
                <p style={{ fontSize: '0.7rem', opacity: 0.35, marginTop: '0.3rem', lineHeight: 1.4 }}>Network Information API — mesure le navigateur admin, pas le serveur</p>
              </div>

              {/* Services OK */}
              <div style={{ background: 'rgba(255,255,255,0.04)', border: '1px solid rgba(255,255,255,0.08)', borderRadius: '14px', padding: '1.25rem' }}>
                <p style={{ fontSize: '0.72rem', opacity: 0.5, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '0.4rem' }}>Services opérationnels</p>
                <p style={{ fontSize: '1.4rem', fontWeight: '800', color: services.every(s => s.status === 'ok') ? '#10b981' : '#fb923c', margin: 0 }}>
                  {services.filter(s => s.status === 'ok').length} / {services.length}
                </p>
                <p style={{ fontSize: '0.72rem', opacity: 0.4, marginTop: '0.3rem' }}>santé globale serveur</p>
              </div>
            </div>

            {/* Services health checks */}
            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '14px', overflow: 'hidden', marginBottom: '1.5rem' }}>
              <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Verification des services</h3>
              </div>
              {services.map((svc, i) => {
                const dot: Record<string, string> = { ok: '#10b981', warn: '#fb923c', error: '#f97316' };
                const label: Record<string, string> = { ok: 'OK', warn: 'ATTENTION', error: 'ERREUR' };
                return (
                  <div
                    key={svc.name}
                    style={{
                      padding: '1rem 1.5rem',
                      borderBottom: i < services.length - 1 ? '1px solid rgba(255,255,255,0.04)' : 'none',
                      display: 'flex', alignItems: 'center', gap: '1rem', flexWrap: 'wrap',
                    }}
                  >
                    {/* Status dot */}
                    <div style={{ width: '10px', height: '10px', borderRadius: '50%', background: dot[svc.status], flexShrink: 0, boxShadow: `0 0 6px ${dot[svc.status]}` }} />

                    {/* Name + detail */}
                    <div style={{ flex: 1, minWidth: '160px' }}>
                      <p style={{ fontWeight: '600', fontSize: '0.875rem', margin: 0 }}>{svc.name}</p>
                      <p style={{ opacity: 0.45, fontSize: '0.75rem', margin: 0 }}>{svc.detail}</p>
                      {(svc.status === 'warn' || svc.status === 'error') && (svc as any).reason && (
                        <p style={{ marginTop: '0.25rem', fontSize: '0.72rem', color: '#fb923c', fontWeight: '600' }}>
                          {(svc as any).reason}
                        </p>
                      )}
                    </div>

                    {/* Latency bar */}
                    <div style={{ width: '120px', flexShrink: 0 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.72rem', opacity: 0.55, marginBottom: '0.3rem' }}>
                        <span>Latence</span>
                        <span style={{ fontWeight: '700', color: dot[svc.status] }}>{svc.latency} ms</span>
                      </div>
                      <div style={{ height: '4px', background: 'rgba(255,255,255,0.08)', borderRadius: '2px', overflow: 'hidden' }}>
                        <div style={{ height: '100%', width: `${Math.min(100, svc.latency * 2)}%`, background: dot[svc.status], borderRadius: '2px', transition: 'width 0.5s ease' }} />
                      </div>
                    </div>

                    {/* Badge */}
                    <span style={{
                      background: `${dot[svc.status]}1a`, color: dot[svc.status],
                      border: `1px solid ${dot[svc.status]}`,
                      padding: '0.18rem 0.6rem', borderRadius: '20px',
                      fontSize: '0.7rem', fontWeight: '800', flexShrink: 0,
                    }}>
                      {label[svc.status]}
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Event log */}
            <div style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)', borderRadius: '14px', overflow: 'hidden' }}>
              <div style={{ padding: '1rem 1.5rem', borderBottom: '1px solid rgba(255,255,255,0.06)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0, fontSize: '0.95rem', fontWeight: '700' }}>Journal des evenements</h3>
                <span style={{ fontSize: '0.75rem', opacity: 0.4 }}>{logs.length} entrees</span>
              </div>
              <div style={{ maxHeight: '340px', overflowY: 'auto' }}>
                {logs.map(log => {
                  const levelColor: Record<string, string> = { INFO: '#f97316', WARN: '#fb923c', ERROR: '#f97316' };
                  return (
                    <div
                      key={log.id}
                      style={{
                        padding: '0.75rem 1.5rem',
                        borderBottom: '1px solid rgba(255,255,255,0.03)',
                        display: 'flex', alignItems: 'flex-start', gap: '1rem', flexWrap: 'wrap',
                        background: log.level === 'ERROR' ? 'rgba(249,115,22,0.04)' : 'transparent',
                      }}
                    >
                      <span style={{
                        fontFamily: 'monospace', fontSize: '0.72rem',
                        background: `${levelColor[log.level]}22`, color: levelColor[log.level],
                        border: `1px solid ${levelColor[log.level]}44`,
                        padding: '0.1rem 0.45rem', borderRadius: '4px',
                        fontWeight: '800', flexShrink: 0, alignSelf: 'center',
                      }}>
                        {log.level}
                      </span>
                      <span style={{ fontFamily: 'monospace', fontSize: '0.75rem', opacity: 0.4, flexShrink: 0, alignSelf: 'center' }}>{log.time}</span>
                      <span style={{ fontSize: '0.82rem', opacity: 0.8, flex: 1 }}>{log.message}</span>
                    </div>
                  );
                })}
              </div>
            </div>

          </div>
        )}
        </>
        )}

      {/* ── TAB : Paramètres Admin ──────────────────────────────────── */}
      {activeTab === 'parametres' && (
        <div className="animate-fade-in" style={{ display: 'flex', flexDirection: 'column', gap: '2rem', maxWidth: '640px' }}>
          {/* PIN de sécurité */}
          <div style={{ background: 'rgba(249,115,22,0.06)', border: '1px solid rgba(249,115,22,0.2)', borderRadius: '16px', padding: '2rem' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', marginBottom: '1.5rem' }}>
              <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: 'rgba(249,115,22,0.15)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                <Shield size={20} color="#f97316" />
              </div>
              <div>
                <h3 style={{ margin: 0, fontSize: '1.1rem', fontWeight: '800' }}>Code PIN d&apos;Action (4 chiffres)</h3>
                <p style={{ margin: '0.15rem 0 0', fontSize: '0.8rem', opacity: 0.5 }}>Requis pour suspension, validation, création de compte.</p>
              </div>
            </div>

            <div style={{ background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: '12px', padding: '1rem', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', color: '#10b981', fontWeight: '700', fontSize: '0.88rem' }}>
                <Shield size={16} /> Validation Serveur Stricte Activée
              </div>
              <p style={{ margin: 0, fontSize: '0.82rem', color: '#cbd5e1', lineHeight: 1.5 }}>
                Pour des raisons de sécurité, le Code PIN d&apos;Action n&apos;est plus stocké dans le navigateur (<code>localStorage</code>). Toute action critique est vérifiée directement côté serveur via la variable sécurisée <code>ADVANCED_ADMIN_PIN</code>.
              </p>
            </div>
          </div>

          {/* Plafond Taux de Change */}
          <div style={{ background:'rgba(255,255,255,0.03)', border:'1px solid rgba(255,255,255,0.08)', borderRadius:'16px', padding:'2rem' }}>
            <h3 style={{ margin:'0 0 0.5rem', fontSize:'1.1rem', fontWeight:'800' }}><RefreshCw size={18} style={{ display: "inline", marginRight: "4px" }} /> Plafond Taux de Change (FC)</h3>
            <p style={{ opacity:0.5, fontSize:'0.82rem', margin:'0 0 1.25rem' }}>Taux maximum qu&apos;une agence peut configurer (FC pour 1 USD).</p>
            <div style={{ display:'flex', gap:'1rem', alignItems:'center', flexWrap:'wrap' }}>
              <input type="number" value={plafondFC} onChange={e => setPlafondFC(parseInt(e.target.value)||0)}
                style={{ flex:1, minWidth:'140px', padding:'0.75rem 1rem', borderRadius:'10px', background:'rgba(255,255,255,0.05)', border:'1px solid rgba(255,255,255,0.1)', color:'#fff', fontSize:'1.2rem', fontWeight:'700', outline:'none' }} />
              <span style={{ color:'#94a3b8', fontWeight:'700' }}>FC / 1 USD</span>
              <button
                onClick={async () => requirePin('Modifier le taux de change global', async () => {
                  const { error } = await supabase
                    .from('system_settings')
                    .update({ exchange_rate: plafondFC })
                    .eq('id', 'global');
                  if (error) {
                    setToast(`[Erreur] Erreur: ${error.message}`);
                  } else {
                    setToast(`[OK] Taux de change mis à jour: ${plafondFC} Fc / 1 USD`);
                  }
                  setTimeout(() => setToast(null), 3500);
                })}
                style={{ padding:'0.75rem 1.5rem', borderRadius:'10px', border:'none', background:'#f97316', color:'#fff', fontWeight:'700', cursor:'pointer' }}
              >Sauvegarder</button>
            </div>
          </div>

          {/* Notifications & Alertes Telegram (Super Admin) */}
          <TelegramNotificationSettings />
        </div>
      )}

      {/* ── TAB : API Développeurs ──────────────────────────────────── */}
      {activeTab === 'developer_keys' && (
        <AdminDeveloperKeysView />
      )}

      </main>

      {/* ── Modale PIN Navigation Administration Avancée ─────────────────── */}
      {navPinModal && (
        <PinModal
          destination={navPinModal.label}
          onSuccess={() => {
            const href = navPinModal.href;
            setNavPinModal(null);
            window.location.href = href;
          }}
          onCancel={() => setNavPinModal(null)}
        />
      )}

      {/* ── Modale PIN d'action ──────────────────────────────────────────── */}
      {pinModal.open && (
        <div style={{ position:'fixed', inset:0, background:'rgba(0,0,0,0.8)', backdropFilter:'blur(10px)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:9999, padding:'1rem' }}>
          <div style={{ background:'#0a0a0a', border:'1px solid rgba(249,115,22,0.35)', borderRadius:'24px', padding:'2rem', width:'100%', maxWidth:'360px', boxShadow:'0 30px 70px rgba(0,0,0,0.7)' }}>
            <div style={{ textAlign:'center', marginBottom:'1.5rem' }}>
              <div style={{ width:'56px', height:'56px', borderRadius:'16px', background:'rgba(249,115,22,0.15)', border:'1px solid rgba(249,115,22,0.3)', display:'flex', alignItems:'center', justifyContent:'center', margin:'0 auto 1rem' }}>
                <Shield size={28} color="#f97316" />
              </div>
              <h2 style={{ margin:'0 0 0.3rem', fontSize:'1.1rem', fontWeight:'800' }}><Lock size={16} style={{ display: "inline", marginRight: "4px" }} /> Authentification Requise</h2>
              <p style={{ margin:0, fontSize:'0.78rem', color:'#64748b', lineHeight:1.5 }}>{pinModal.label}</p>
            </div>

            {/* Indicateurs PIN */}
            <div style={{ display:'flex', gap:'0.75rem', justifyContent:'center', marginBottom:'1rem' }}>
              {[0,1,2,3].map(i => (
                <div key={i} style={{ width:'52px', height:'60px', borderRadius:'14px', border:`2px solid ${pinError ? '#f97316' : pinInput.length > i ? '#f97316' : 'rgba(255,255,255,0.1)'}`, background: pinInput.length > i ? 'rgba(249,115,22,0.1)' : 'rgba(255,255,255,0.03)', display:'flex', alignItems:'center', justifyContent:'center', fontSize:'1.6rem', transition:'all 0.15s' }}>
                  {pinInput.length > i ? '●' : ''}
                </div>
              ))}
            </div>
            {pinError && <p style={{ textAlign:'center', color:'#f97316', fontSize:'0.82rem', fontWeight:'700', margin:'0 0 0.75rem' }}>[Erreur] Code incorrect. Réessayez.</p>}

            {/* Clavier numérique */}
            <div style={{ display:'grid', gridTemplateColumns:'repeat(3,1fr)', gap:'0.5rem', marginBottom:'1rem' }}>
              {[1,2,3,4,5,6,7,8,9,'',0,'⌫'].map((key, i) => (
                <button key={i}
                  onClick={() => {
                    if (pinLoading) return;
                    if (key === '⌫') { setPinInput(p => p.slice(0,-1)); setPinError(false); }
                    else if (key !== '' && pinInput.length < 4) {
                      const next = pinInput + String(key);
                      setPinInput(next); setPinError(false);
                      if (next.length === 4) {
                        void handlePinSubmit(next);
                      }
                    }
                  }}
                  disabled={key === ''}
                  style={{ padding:'1rem', borderRadius:'12px', border:'none', fontSize:'1.25rem', fontWeight:'700', background: key==='⌫' ? 'rgba(249,115,22,0.1)' : 'rgba(255,255,255,0.05)', color: key==='⌫' ? '#f97316' : '#fff', cursor: key==='' ? 'default' : 'pointer', visibility: key==='' ? 'hidden' : 'visible', transition:'background 0.15s' }}
                >{key}</button>
              ))}
            </div>

            <button onClick={() => { setPinModal(m=>({...m,open:false})); setPinInput(''); setPinError(false); }}
              style={{ width:'100%', padding:'0.7rem', borderRadius:'10px', border:'1px solid rgba(255,255,255,0.08)', background:'transparent', color:'rgba(255,255,255,0.35)', cursor:'pointer', fontSize:'0.85rem' }}>
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* MODALE DE SÉCURITÉ SUPER ADMIN (Changement code / Régénération QR) */}
      {securityModalDp && (
        <AdminDropPointSecurityModal
          isOpen={true}
          onClose={() => setSecurityModalDp(null)}
          dropPoint={securityModalDp.dp}
          mode={securityModalDp.mode}
          onSuccess={(updatedData) => {
            setDropPoints(prev => prev.map(d => {
              if (d.id === securityModalDp.dp.id) {
                return {
                  ...d,
                  code: updatedData.code || d.code,
                  qrToken: updatedData.newQrToken || d.qrToken,
                };
              }
              return d;
            }));
            if (updatedData.plainPin && updatedData.agentNumber) {
              setSessionPins(prev => new Map(prev).set(updatedData.agentNumber!, updatedData.plainPin!));
              loadAgents();
            }
            setToast(`[OK] Opération réussie sur le point relais ${securityModalDp.dp.name}`);
            setTimeout(() => setToast(null), 3500);
          }}
        />
      )}

      {/* MODALE AFFICHAGE & IMPRESSION DU QR CODE OFFICIEL */}
      {qrModalDp && (
        <QRCodeModal
          isOpen={true}
          onClose={() => setQrModalDp(null)}
          dropPoint={qrModalDp}
        />
      )}

      {/* ── MODALE DÉVERROUILLAGE OPTIONS AVANCÉES (Code secret) ─────────────── */}
      {showAdvancedUnlockModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem'
        }}>
          <div style={{
            background: '#0d0d0d', border: '1px solid rgba(245,158,11,0.4)', borderRadius: '20px',
            padding: '1.75rem', width: '100%', maxWidth: '380px', boxShadow: '0 25px 60px rgba(0,0,0,0.8)'
          }}>
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <div style={{
                width: '52px', height: '52px', borderRadius: '14px', background: 'rgba(245,158,11,0.15)',
                border: '1px solid rgba(245,158,11,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                margin: '0 auto 0.75rem'
              }}>
                <Lock size={26} color="#fbbf24" />
              </div>
              <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.1rem', fontWeight: '900', color: '#fff' }}>
                Options Avancées & Zone Critique
              </h3>
              <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.4 }}>
                Saisissez le code de sécurité pour déverrouiller les actions critiques (Suppression définitive d'agences).
              </p>
            </div>

            <form onSubmit={handleUnlockAdvanced}>
              <div style={{ marginBottom: '1rem' }}>
                <input
                  type="password"
                  placeholder="Code de sécurité..."
                  value={advancedCodeInput}
                  onChange={e => { setAdvancedCodeInput(e.target.value); setAdvancedCodeError(null); }}
                  autoFocus
                  style={{
                    width: '100%', height: '44px', borderRadius: '10px', background: 'rgba(255,255,255,0.06)',
                    border: advancedCodeError ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.15)',
                    color: '#fff', fontSize: '1.1rem', textAlign: 'center', letterSpacing: '4px', outline: 'none'
                  }}
                />
                {advancedCodeError && (
                  <p style={{ color: '#ef4444', fontSize: '0.72rem', margin: '0.4rem 0 0', textAlign: 'center' }}>
                    {advancedCodeError}
                  </p>
                )}
              </div>

              <div style={{ display: 'flex', gap: '0.5rem' }}>
                <button
                  type="button"
                  onClick={() => { setShowAdvancedUnlockModal(false); setAdvancedCodeError(null); }}
                  style={{
                    flex: 1, height: '40px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.1)',
                    background: 'transparent', color: '#94a3b8', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer'
                  }}
                >
                  Annuler
                </button>
                <button
                  type="submit"
                  disabled={!advancedCodeInput.trim()}
                  style={{
                    flex: 1, height: '40px', borderRadius: '8px', border: 'none',
                    background: '#f97316', color: '#000', fontSize: '0.8rem', fontWeight: '800',
                    cursor: advancedCodeInput.trim() ? 'pointer' : 'not-allowed'
                  }}
                >
                  Déverrouiller
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ── MODALE SUPPRESSION DÉFINITIVE D'AGENCE ────────────────────────────── */}
      {agencyToDelete && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem'
        }}>
          <div style={{
            background: '#0d0d0d', border: '2px solid rgba(239,68,68,0.5)', borderRadius: '20px',
            padding: '1.75rem', width: '100%', maxWidth: '440px', boxShadow: '0 30px 80px rgba(239,68,68,0.25)'
          }}>
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <div style={{
                width: '56px', height: '56px', borderRadius: '16px', background: 'rgba(239,68,68,0.15)',
                border: '1px solid rgba(239,68,68,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                margin: '0 auto 0.75rem'
              }}>
                <Trash2 size={28} color="#ef4444" />
              </div>
              <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.15rem', fontWeight: '900', color: '#ef4444' }}>
                Suppression Définitive d'Agence
              </h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#cbd5e1', lineHeight: 1.4 }}>
                Cette action est <strong>irréversible</strong>. Elle supprimera définitivement le compte, les espaces d'entrepôt, les stocks et les sessions de l'agence.
              </p>
            </div>

            <div style={{
              background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: '12px', padding: '0.85rem', marginBottom: '1rem'
            }}>
              <div style={{ fontSize: '0.72rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: '700' }}>
                Agence ciblée :
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: '900', color: '#fff', marginTop: '2px' }}>
                {agencyToDelete.name}
              </div>
              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                ID: {agencyToDelete.id} · Email: {agencyToDelete.email}
              </div>
            </div>

            {/* Options de gestion des colis */}
            <div style={{
              background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: '10px', padding: '0.85rem', marginBottom: '1rem', display: 'flex', flexDirection: 'column', gap: '0.6rem'
            }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', cursor: 'pointer', fontSize: '0.8rem', color: '#cbd5e1' }}>
                <input
                  type="checkbox"
                  checked={deleteAgencyPackages}
                  onChange={e => setDeleteAgencyPackages(e.target.checked)}
                  style={{ accentColor: '#ef4444', width: '16px', height: '16px' }}
                />
                <span>Supprimer également tous les colis liés à cette agence (évite les colis orphelins)</span>
              </label>

              {!deleteAgencyPackages && (
                <div style={{ marginTop: '0.3rem', display: 'flex', flexDirection: 'column', gap: '0.3rem' }}>
                  <span style={{ fontSize: '0.72rem', color: '#94a3b8' }}>Réassigner les colis vers une agence active :</span>
                  <select
                    value={reassignAgencyId}
                    onChange={e => setReassignAgencyId(e.target.value)}
                    style={{
                      background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)',
                      color: '#fff', borderRadius: '6px', padding: '0.45rem 0.6rem', fontSize: '0.8rem', outline: 'none'
                    }}
                  >
                    <option value="">-- Choisir une agence de repli --</option>
                    {agences.filter(a => a.id !== agencyToDelete.id && a.status === 'active').map(a => (
                      <option key={a.id} value={a.id}>{a.name} ({a.address || 'Kinshasa'})</option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <p style={{ fontSize: '0.78rem', color: '#cbd5e1', margin: '0 0 0.5rem' }}>
                Pour confirmer, veuillez saisir exactement le nom de l'agence : <strong style={{ color: '#fff' }}>{agencyToDelete.name}</strong>
              </p>
              <input
                type="text"
                placeholder={agencyToDelete.name}
                value={deleteConfirmInput}
                onChange={e => { setDeleteConfirmInput(e.target.value); setDeleteError(null); }}
                style={{
                  width: '100%', height: '42px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)',
                  border: deleteError ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.15)',
                  color: '#fff', fontSize: '0.9rem', padding: '0 0.75rem', outline: 'none'
                }}
              />
              {deleteError && (
                <p style={{ color: '#ef4444', fontSize: '0.72rem', margin: '0.4rem 0 0' }}>
                  {deleteError}
                </p>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => { setAgencyToDelete(null); setDeleteConfirmInput(''); setDeleteError(null); }}
                disabled={deletingAgency}
                style={{
                  flex: 1, height: '42px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                  background: 'transparent', color: '#cbd5e1', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer'
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleDeleteAgencyPermanent}
                disabled={deletingAgency || deleteConfirmInput.trim().toLowerCase() !== agencyToDelete.name.trim().toLowerCase()}
                style={{
                  flex: 1, height: '42px', borderRadius: '8px', border: 'none',
                  background: deleteConfirmInput.trim().toLowerCase() === agencyToDelete.name.trim().toLowerCase() ? '#ef4444' : 'rgba(239,68,68,0.25)',
                  color: deleteConfirmInput.trim().toLowerCase() === agencyToDelete.name.trim().toLowerCase() ? '#fff' : 'rgba(255,255,255,0.4)',
                  fontSize: '0.8rem', fontWeight: '800',
                  cursor: deleteConfirmInput.trim().toLowerCase() === agencyToDelete.name.trim().toLowerCase() ? 'pointer' : 'not-allowed'
                }}
              >
                {deletingAgency ? 'Suppression...' : 'Confirmer la suppression'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE SUPPRESSION DÉFINITIVE DE VENDEUR ─────────────────────────── */}
      {vendorToDelete && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem'
        }}>
          <div style={{
            background: '#0d0d0d', border: '2px solid rgba(239,68,68,0.5)', borderRadius: '20px',
            padding: '1.75rem', width: '100%', maxWidth: '440px', boxShadow: '0 30px 80px rgba(239,68,68,0.25)'
          }}>
            <div style={{ textAlign: 'center', marginBottom: '1.25rem' }}>
              <div style={{
                width: '56px', height: '56px', borderRadius: '16px', background: 'rgba(239,68,68,0.15)',
                border: '1px solid rgba(239,68,68,0.3)', display: 'flex', alignItems: 'center', justifyContent: 'center',
                margin: '0 auto 0.75rem'
              }}>
                <Trash2 size={28} color="#ef4444" />
              </div>
              <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.15rem', fontWeight: '900', color: '#ef4444' }}>
                Suppression Définitive de Vendeur
              </h3>
              <p style={{ margin: 0, fontSize: '0.8rem', color: '#cbd5e1', lineHeight: 1.4 }}>
                Cette action est <strong>irréversible</strong>. Elle supprimera définitivement le compte vendeur, ses colis, ses stocks en entrepôt et ses demandes de versement.
              </p>
            </div>

            <div style={{
              background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
              borderRadius: '12px', padding: '0.85rem', marginBottom: '1rem'
            }}>
              <div style={{ fontSize: '0.72rem', color: '#94a3b8', textTransform: 'uppercase', fontWeight: '700' }}>
                Vendeur ciblé :
              </div>
              <div style={{ fontSize: '1.05rem', fontWeight: '900', color: '#fff', marginTop: '2px' }}>
                {vendorToDelete.name}
              </div>
              <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
                ID: {vendorToDelete.id} · Email: {vendorToDelete.email}
              </div>
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <p style={{ fontSize: '0.78rem', color: '#cbd5e1', margin: '0 0 0.5rem' }}>
                Pour confirmer, veuillez saisir exactement le nom du vendeur : <strong style={{ color: '#fff' }}>{vendorToDelete.name}</strong>
              </p>
              <input
                type="text"
                placeholder={vendorToDelete.name}
                value={deleteVendorConfirmInput}
                onChange={e => { setDeleteVendorConfirmInput(e.target.value); setDeleteVendorError(null); }}
                style={{
                  width: '100%', height: '42px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)',
                  border: deleteVendorError ? '1px solid #ef4444' : '1px solid rgba(255,255,255,0.15)',
                  color: '#fff', fontSize: '0.9rem', padding: '0 0.75rem', outline: 'none'
                }}
              />
              {deleteVendorError && (
                <p style={{ color: '#ef4444', fontSize: '0.72rem', margin: '0.4rem 0 0' }}>
                  {deleteVendorError}
                </p>
              )}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => { setVendorToDelete(null); setDeleteVendorConfirmInput(''); setDeleteVendorError(null); }}
                disabled={deletingVendor}
                style={{
                  flex: 1, height: '42px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                  background: 'transparent', color: '#cbd5e1', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer'
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleDeleteVendorPermanent}
                disabled={deletingVendor || deleteVendorConfirmInput.trim().toLowerCase() !== vendorToDelete.name.trim().toLowerCase()}
                style={{
                  flex: 1, height: '42px', borderRadius: '8px', border: 'none',
                  background: deleteVendorConfirmInput.trim().toLowerCase() === vendorToDelete.name.trim().toLowerCase() ? '#ef4444' : 'rgba(239,68,68,0.25)',
                  color: deleteVendorConfirmInput.trim().toLowerCase() === vendorToDelete.name.trim().toLowerCase() ? '#fff' : 'rgba(255,255,255,0.4)',
                  fontSize: '0.8rem', fontWeight: '800',
                  cursor: deleteVendorConfirmInput.trim().toLowerCase() === vendorToDelete.name.trim().toLowerCase() ? 'pointer' : 'not-allowed'
                }}
              >
                {deletingVendor ? 'Suppression...' : 'Confirmer la suppression'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE AJUSTEMENT MANUEL DE STOCK (SUPER ADMIN) ──────────────────── */}
      {adjustInventoryModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem'
        }}>
          <div style={{
            background: '#0d0d0d', border: '1px solid rgba(249,115,22,0.4)', borderRadius: '20px',
            padding: '1.5rem', width: '100%', maxWidth: '380px'
          }}>
            <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.1rem', fontWeight: '800', color: '#fff' }}>
              Ajustement Stock Entrepôt
            </h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.78rem', color: '#94a3b8' }}>
              Article : <strong style={{ color: '#fff' }}>{adjustInventoryModal.name}</strong>
            </p>

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block', marginBottom: '0.3rem' }}>
                NOUVELLE QUANTITÉ EN STOCK (Actuel : {adjustInventoryModal.current})
              </label>
              <input
                type="number"
                min={0}
                value={adjustQuantityInput}
                onChange={e => setAdjustQuantityInput(parseInt(e.target.value) || 0)}
                style={{
                  width: '100%', height: '42px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '1.1rem',
                  fontWeight: '800', textAlign: 'center', outline: 'none'
                }}
              />
            </div>

            <div style={{ marginBottom: '1.25rem' }}>
              <label style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block', marginBottom: '0.3rem' }}>
                MOTIF DE L'AJUSTEMENT (Optionnel)
              </label>
              <input
                type="text"
                placeholder="Ex: Correction inventaire physique..."
                value={adjustReasonInput}
                onChange={e => setAdjustReasonInput(e.target.value)}
                style={{
                  width: '100%', height: '40px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '0.8rem',
                  padding: '0 0.75rem', outline: 'none'
                }}
              />
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setAdjustInventoryModal(null)}
                style={{
                  flex: 1, height: '40px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                  background: 'transparent', color: '#cbd5e1', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer'
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleAdjustInventory}
                style={{
                  flex: 1, height: '40px', borderRadius: '8px', border: 'none',
                  background: '#22c55e', color: '#000', fontSize: '0.8rem', fontWeight: '800', cursor: 'pointer'
                }}
              >
                Enregistrer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── MODALE FIXER COMMISSION ENTREPÔT (SUPER ADMIN) ──────────────────── */}
      {commissionModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 10000, padding: '1rem'
        }}>
          <div style={{
            background: '#0d0d0d', border: '1px solid rgba(249,115,22,0.4)', borderRadius: '20px',
            padding: '1.75rem', width: '100%', maxWidth: '420px', boxShadow: '0 20px 40px rgba(0,0,0,0.6)'
          }}>
            <h3 style={{ margin: '0 0 0.25rem', fontSize: '1.15rem', fontWeight: '800', color: '#fff' }}>
              {commissionModal.title}
            </h3>
            <p style={{ margin: '0 0 1.25rem', fontSize: '0.8rem', color: '#94a3b8' }}>
              {commissionModal.subtitle}
            </p>

            {/* Détails financiers si abonnement */}
            {commissionModal.type === 'subscription' && typeof commissionModal.pricePaid === 'number' && (
              <div style={{
                background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: '12px', padding: '0.85rem 1rem', marginBottom: '1.25rem', fontSize: '0.8rem'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ color: '#94a3b8' }}>Loyer brut payé :</span>
                  <strong style={{ color: '#fff' }}>{commissionModal.pricePaid.toFixed(2)} {commissionModal.currency}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '0.4rem' }}>
                  <span style={{ color: '#f97316' }}>Commission Moncolis ({commissionRateInput}%) :</span>
                  <strong style={{ color: '#f97316' }}>
                    {((commissionModal.pricePaid * commissionRateInput) / 100).toFixed(2)} {commissionModal.currency}
                  </strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '0.4rem' }}>
                  <span style={{ color: '#4ade80' }}>Net reversé à l&apos;agence :</span>
                  <strong style={{ color: '#22c55e' }}>
                    {(commissionModal.pricePaid - ((commissionModal.pricePaid * commissionRateInput) / 100)).toFixed(2)} {commissionModal.currency}
                  </strong>
                </div>
              </div>
            )}

            <div style={{ marginBottom: '1rem' }}>
              <label style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block', marginBottom: '0.4rem', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Taux de commission plateforme (%)
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={0.5}
                  value={commissionRateInput}
                  onChange={e => setCommissionRateInput(Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)))}
                  style={{
                    flex: 1, height: '42px', borderRadius: '8px', background: 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.15)', color: '#fff', fontSize: '1.1rem',
                    fontWeight: '800', textAlign: 'center', outline: 'none'
                  }}
                />
                <span style={{ color: '#f97316', fontWeight: '800', fontSize: '1.1rem' }}>%</span>
              </div>
            </div>

            {/* Raccourcis rapides de pourcentage */}
            <div style={{ display: 'flex', gap: '0.4rem', marginBottom: '1.5rem' }}>
              {[5, 10, 15, 20, 25].map(pct => (
                <button
                  key={pct}
                  type="button"
                  onClick={() => setCommissionRateInput(pct)}
                  style={{
                    flex: 1, padding: '0.35rem 0', borderRadius: '6px', border: '1px solid',
                    borderColor: commissionRateInput === pct ? '#f97316' : 'rgba(255,255,255,0.1)',
                    background: commissionRateInput === pct ? 'rgba(249,115,22,0.15)' : 'rgba(255,255,255,0.03)',
                    color: commissionRateInput === pct ? '#f97316' : '#94a3b8',
                    fontSize: '0.75rem', fontWeight: commissionRateInput === pct ? '800' : '500', cursor: 'pointer'
                  }}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '0.5rem' }}>
              <button
                type="button"
                onClick={() => setCommissionModal(null)}
                disabled={savingCommission}
                style={{
                  flex: 1, height: '42px', borderRadius: '8px', border: '1px solid rgba(255,255,255,0.15)',
                  background: 'transparent', color: '#cbd5e1', fontSize: '0.8rem', fontWeight: '700', cursor: 'pointer'
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={handleSaveCommission}
                disabled={savingCommission}
                style={{
                  flex: 1.5, height: '42px', borderRadius: '8px', border: 'none',
                  background: '#f97316', color: '#fff', fontSize: '0.8rem', fontWeight: '800', cursor: savingCommission ? 'not-allowed' : 'pointer'
                }}
              >
                {savingCommission ? 'Enregistrement...' : 'Enregistrer la commission'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Plafond Commission Agence */}
      {capModalAgency && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9999,
          background: 'rgba(0,0,0,0.8)', backdropFilter: 'blur(8px)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem',
        }}>
          <div style={{
            width: '100%', maxWidth: '420px', background: '#0b101b',
            border: '1px solid rgba(249,115,22,0.3)', borderRadius: '20px',
            padding: '1.5rem', color: '#f8fafc', boxShadow: '0 24px 50px rgba(0,0,0,0.7)',
          }}>
            <h3 style={{ margin: '0 0 4px', fontSize: '1.05rem', fontWeight: 800 }}>
              Plafond de commission
            </h3>
            <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: '#94a3b8' }}>
              Agence : <strong style={{ color: '#fff' }}>{capModalAgency.name}</strong> • Dette actuelle : <strong style={{ color: '#fb923c' }}>${(capModalAgency.commissionDebtUsd ?? 0).toFixed(2)}</strong>
            </p>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '0.85rem' }}>
              {[50, 100, 250, 500].map((preset) => (
                <button
                  type="button"
                  key={preset}
                  onClick={() => setCapInput(String(preset))}
                  style={{
                    padding: '8px 4px', borderRadius: '8px', cursor: 'pointer', fontSize: '0.78rem', fontWeight: 800,
                    background: Number(capInput) === preset ? '#f97316' : 'rgba(255,255,255,0.06)',
                    border: '1px solid rgba(255,255,255,0.1)', color: '#fff',
                  }}
                >
                  ${preset}
                </button>
              ))}
            </div>

            <div style={{ position: 'relative', marginBottom: '1.15rem' }}>
              <input
                type="number"
                min="1"
                step="1"
                value={capInput}
                onChange={(e) => setCapInput(e.target.value)}
                style={{
                  width: '100%', padding: '0.75rem 3rem 0.75rem 1rem', borderRadius: '10px',
                  background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.14)',
                  color: '#fff', fontSize: '1.1rem', fontWeight: 800, boxSizing: 'border-box', outline: 'none',
                }}
              />
              <span style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontWeight: 800, fontSize: '0.85rem' }}>
                USD
              </span>
            </div>

            <div style={{ display: 'flex', gap: '0.6rem', justifyContent: 'flex-end' }}>
              <button
                type="button"
                onClick={() => setCapModalAgency(null)}
                style={{
                  padding: '0.6rem 1rem', borderRadius: '10px', border: '1px solid rgba(255,255,255,0.12)',
                  background: 'transparent', color: '#cbd5e1', fontSize: '0.82rem', fontWeight: 700, cursor: 'pointer',
                }}
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={capSaving}
                onClick={async () => {
                  const nextCap = parseFloat(capInput.trim());
                  if (Number.isNaN(nextCap) || nextCap < 1) {
                    setToast('Montant invalide (minimum 1 $).');
                    return;
                  }
                  setCapSaving(true);
                  try {
                    const res = await fetch('/api/admin/agencies/commission-cap', {
                      method: 'PATCH',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ agencyId: capModalAgency.id, commissionCapUsd: nextCap }),
                    });
                    const json = await res.json().catch(() => ({}));
                    if (res.ok && json.success) {
                      setAgences(prev => prev.map(ag => ag.id === capModalAgency.id ? { ...ag, commissionCapUsd: nextCap } : ag));
                      setToast(`Plafond de ${capModalAgency.name} fixé à ${nextCap} $`);
                      setCapModalAgency(null);
                      setTimeout(() => setToast(null), 3500);
                    } else {
                      setToast(json.error || 'Erreur lors de la mise à jour.');
                    }
                  } finally {
                    setCapSaving(false);
                  }
                }}
                style={{
                  padding: '0.6rem 1.15rem', borderRadius: '10px', border: 'none',
                  background: '#f97316', color: '#fff', fontSize: '0.82rem', fontWeight: 800,
                  cursor: capSaving ? 'wait' : 'pointer',
                }}
              >
                {capSaving ? 'Enregistrement...' : 'Enregistrer'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dossier KYB Agence */}
      {selectedAgencyKyb && (
        <AdminAgencyOnboardingModal
          agencyName={selectedAgencyKyb.name}
          onboardingCompleted={selectedAgencyKyb.onboardingCompleted !== false}
          onboardingStep={selectedAgencyKyb.onboardingStep || 1}
          onboardingCompletedAt={selectedAgencyKyb.onboardingCompletedAt}
          data={selectedAgencyKyb.onboardingData || null}
          onClose={() => setSelectedAgencyKyb(null)}
        />
      )}

    </div>
  );
}

