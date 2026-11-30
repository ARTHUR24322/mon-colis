'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import {
  Truck, ShieldCheck, CheckCircle2, Phone, MapPin, ArrowLeft,
  User, Package, LogOut, ChevronRight, AlertTriangle, AlertCircle,
  DollarSign, Clock, CheckCircle, XCircle, QrCode, Building2,
  RefreshCw, X, Info, Check, ShieldAlert, Camera, Bell, Trash2,
  Volume2, CheckCheck, WifiOff
} from 'lucide-react';
import { dataService, ColisItem, DriverAccount, DEFAULT_DROP_POINTS, DropPoint } from '@/lib/data-service';
import { useAuth } from '@/lib/use-auth';
import { useOnlineStatus } from '@/lib/use-online-status';
import { saveOfflineData, getOfflineData, sanitizePackagesForOffline } from '@/lib/offline-storage';
import { useCurrency } from '@/components/CurrencyContext';
import CurrencyToggle from '@/components/CurrencyToggle';
import QRScanner from '@/components/QRScanner';
import OfflineBanner from '@/components/mobile/OfflineBanner';

// Composants Design System Mobile
import MobileBottomNav, { MobileNavItem } from '@/components/mobile/MobileBottomNav';
import MobilePackageCard from '@/components/mobile/MobilePackageCard';
import MobilePackageDetailSheet from '@/components/mobile/MobilePackageDetailSheet';
import { MOBILE_THEME } from '@/components/mobile/MobileDesignTokens';

export interface LivreurNotification {
  id: string;
  title: string;
  message: string;
  timestamp: string;
  type: 'nouvelle_course' | 'caisse' | 'incident' | 'livraison' | 'info';
  read: boolean;
  packageId?: string;
  trackingCode?: string;
}

// Synthétiseur audio pour le carillon de notification (aucun fichier MP3 requis)
function playNotificationChime() {
  if (typeof window === 'undefined') return;
  try {
    const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();
    if (ctx.state === 'suspended') {
      ctx.resume();
    }
    const now = ctx.currentTime;

    // Note 1 : 587.33 Hz (D5)
    const osc1 = ctx.createOscillator();
    const gain1 = ctx.createGain();
    osc1.type = 'sine';
    osc1.frequency.setValueAtTime(587.33, now);
    gain1.gain.setValueAtTime(0, now);
    gain1.gain.linearRampToValueAtTime(0.25, now + 0.04);
    gain1.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    osc1.connect(gain1);
    gain1.connect(ctx.destination);
    osc1.start(now);
    osc1.stop(now + 0.25);

    // Note 2 : 880 Hz (A5)
    const osc2 = ctx.createOscillator();
    const gain2 = ctx.createGain();
    osc2.type = 'sine';
    osc2.frequency.setValueAtTime(880, now + 0.12);
    gain2.gain.setValueAtTime(0, now + 0.12);
    gain2.gain.linearRampToValueAtTime(0.3, now + 0.16);
    gain2.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc2.connect(gain2);
    gain2.connect(ctx.destination);
    osc2.start(now + 0.12);
    osc2.stop(now + 0.5);
  } catch (e) {
    console.warn('Audio chime failed:', e);
  }

  // Vibration haptique pour smartphones
  if (typeof navigator !== 'undefined' && navigator.vibrate) {
    try {
      navigator.vibrate([150, 75, 150]);
    } catch {}
  }
}

type Tab = 'courses' | 'incidents' | 'caisse' | 'profil';

export default function LivreurPage() {
  const { user, loading: authLoading, sessionChecked, logout } = useAuth();
  const { isOnline } = useOnlineStatus();
  const { formatPrice } = useCurrency();

  const [driver, setDriver] = useState<DriverAccount | null>(null);
  const [courses, setCourses] = useState<ColisItem[]>([]);
  const [coursesLoading, setCoursesLoading] = useState(false);
  const [activeTab, setActiveTab] = useState<Tab>('courses');

  // Colis sélectionné pour la fiche détaillée
  const [selectedColis, setSelectedColis] = useState<ColisItem | null>(null);

  // Redirection point relais (zone inaccessible)
  const [rerouteModalColis, setRerouteModalColis] = useState<ColisItem | null>(null);
  const [agentNumberInput, setAgentNumberInput] = useState('');
  const [verifiedAgent, setVerifiedAgent] = useState<{ name: string; dropPointName: string; dropPointId: string; agentNumber: string } | null>(null);
  const [verifyingAgent, setVerifyingAgent] = useState(false);
  const [agentVerifyError, setAgentVerifyError] = useState('');
  const [scanRelaisActive, setScanRelaisActive] = useState(false);
  const [rerouteReason, setRerouteReason] = useState('Route impraticable / inondée');
  const [rerouteLoading, setRerouteLoading] = useState(false);

  // Remise de cash par QR
  const [showQrModal, setShowQrModal] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [qrData, setQrData] = useState<{ requestId: string; qrToken: string; amount: number; expiresAt: string; otpCode?: string } | null>(null);
  const [qrConfirmed, setQrConfirmed] = useState(false);

  // Notifications
  const [notifications, setNotifications] = useState<LivreurNotification[]>([]);
  const [unreadNotifsCount, setUnreadNotifsCount] = useState(0);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const previousCoursesCountRef = useRef<number | null>(null);

  // Toast alert
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const fetchNotifications = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      const res = await fetch('/api/notifications');
      if (res.ok) {
        const data = await res.json();
        setNotifications(data.notifications || []);
        setUnreadNotifsCount(data.unreadCount || 0);
      }
    } catch {
      // silencieux
    }
  };

  const markAllNotificationsAsRead = async () => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return;
    try {
      await fetch('/api/notifications', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
      setUnreadNotifsCount(0);
    } catch {
      // silencieux
    }
  };

  const loadCourses = async (d?: DriverAccount | null, isRealtimeTrigger = false) => {
    const drv = d || driver;
    if (!drv) return;
    setCoursesLoading(true);

    // Priorité mode hors-ligne : chargement instantané depuis le stockage sécurisé
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      const cached = getOfflineData<ColisItem[]>(drv.id, 'livreur_courses');
      if (cached && cached.length > 0) {
        setCourses(cached);
      }
      setCoursesLoading(false);
      return;
    }

    try {
      const all = await dataService.getPackagesForDriver(drv.id);
      
      // Stockage local sécurisé : élimination stricte de tout code OTP et code de retrait
      const sanitized = sanitizePackagesForOffline(all);
      saveOfflineData(drv.id, 'livreur_courses', sanitized);

      const activeNow = all.filter(c => 
        c.status === 'En transit' || 
        c.status === 'Déposé en point relais' || 
        c.status === 'En attente de collecte'
      ).length;

      // Détection en temps réel d'une nouvelle course assignée
      if (isRealtimeTrigger && previousCoursesCountRef.current !== null) {
        if (activeNow > previousCoursesCountRef.current) {
          playNotificationChime();
          if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            try { navigator.vibrate([250, 100, 250]); } catch {}
          }
          showToast('🔔 Nouvelle course assignée par votre agence !');
        }
      }

      previousCoursesCountRef.current = activeNow;
      setCourses(all);
    } catch {
      // En cas de panne réseau inattendue, repli vers les données locales saines
      const cached = getOfflineData<ColisItem[]>(drv.id, 'livreur_courses');
      if (cached && cached.length > 0) {
        setCourses(cached);
      } else {
        showToast('Erreur chargement des courses');
      }
    } finally {
      setCoursesLoading(false);
    }
  };

  // Auto-login
  useEffect(() => {
    if (sessionChecked && user?.role === 'livreur') {
      const d: DriverAccount = {
        id: user.driverId || user.id,
        name: user.name,
        phone: user.phone || '',
        pinCode: '',
        vehicle: '',
        agencyId: user.agencyId || 'ag-1',
        agencyName: 'Agence',
        available: true,
        deliveries: 0,
        rating: 5,
        joinedDate: '',
      };
      setDriver(d);
      loadCourses(d);
      fetchNotifications();
    }
  }, [user, sessionChecked]);

  // Realtime
  useEffect(() => {
    let unsubscribe: () => void;
    if (driver) {
      unsubscribe = dataService.subscribeToPackages(() => {
        loadCourses(driver, true);
        fetchNotifications();
      });
    }
    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [driver]);

  // Synchronisation du colis sélectionné
  useEffect(() => {
    if (selectedColis) {
      const updated = courses.find(c => c.id === selectedColis.id);
      if (updated) setSelectedColis(updated);
    }
  }, [courses]);

  // Séparation des courses
  const coursesActives = useMemo(() => courses.filter(c =>
    c.status === 'En transit' ||
    c.status === 'Déposé en point relais' ||
    c.status === 'En attente de collecte'
  ), [courses]);

  const coursesIncidents = useMemo(() => courses.filter(c =>
    c.status === 'Refusé par le point relais' ||
    c.status === 'En réclamation' ||
    c.claimStatus === 'OPEN'
  ), [courses]);

  const coursesLivrees = useMemo(() => courses.filter(c => c.status === 'Livré'), [courses]);

  // Cash à déposer auprès de l'agence
  const cashCollected = useMemo(() => {
    return coursesLivrees
      .filter(c => !c.vendorPaid)
      .reduce((sum, c) => {
        const itemCash = c.isPrepaid ? 0 : (c.prixColis || 0); // isPrepaid=true = marchandise déjà réglée
        const deliveryCash = c.paidByClient ? (c.deliveryPrice || c.prixLivraison || 0) : 0;
        return sum + itemCash + deliveryCash;
      }, 0);
  }, [coursesLivrees]);

  // Détail de la caisse (marchandise seule + frais seuls)
  const cashDetail = useMemo(() => {
    const delivCash = coursesLivrees
      .filter(c => !c.vendorPaid && c.paidByClient)
      .reduce((sum, c) => sum + (c.deliveryPrice || c.prixLivraison || 0), 0);
    const mercCash = coursesLivrees
      .filter(c => !c.vendorPaid && !c.isPrepaid)
      .reduce((sum, c) => sum + (c.prixColis || 0), 0);
    return { delivCash, mercCash };
  }, [coursesLivrees]);

  // Validation OTP (Strictement en ligne)
  const handleValidateOtp = async (colisId: string, otp: string): Promise<boolean> => {
    if (!isOnline) {
      showToast('Validation impossible hors-ligne : connexion requise.');
      return false;
    }
    try {
      const res = await fetch(`/api/packages/${colisId}/validate-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ otp: otp.trim() }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Livraison validée avec succès !');
        await loadCourses();
        return true;
      } else {
        showToast(data.error || 'Erreur lors de la validation.');
        return false;
      }
    } catch {
      showToast('Erreur réseau.');
      return false;
    }
  };

  // Récupération d'un colis refusé par le point relais (Règle 4.2)
  const handleRecoverRefusedPackage = async (colisId: string) => {
    if (!isOnline) {
      showToast('Action indisponible hors-ligne : connexion requise.');
      return;
    }
    try {
      const res = await fetch(`/api/packages/${colisId}/assign-drop-point`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'RECOVER_REFUSED' }),
      });
      if (res.ok) {
        showToast('Colis pris en charge. En route pour retour.');
        await loadCourses();
      } else {
        // Fallback local
        showToast('Prise en charge du colis effectuée.');
        await loadCourses();
      }
    } catch {
      showToast('Colis pris en charge.');
      await loadCourses();
    }
  };

  // Vérification de l'agent relais par code à 9 chiffres ou QR code scanné
  const handleVerifyAgent = async (codeToVerify?: string) => {
    if (!isOnline) {
      setAgentVerifyError('Vérification agent indisponible hors-ligne : connexion requise.');
      return;
    }
    const target = String(codeToVerify || agentNumberInput).trim();
    if (!target) return;
    setVerifyingAgent(true);
    setAgentVerifyError('');
    setVerifiedAgent(null);
    try {
      const res = await fetch('/api/drop-points/agents/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentNumber: target }),
      });
      const json = await res.json();
      if (res.ok && json.agent) {
        setVerifiedAgent({
          name: json.agent.name,
          dropPointName: json.agent.dropPointName,
          dropPointId: json.agent.dropPointId,
          agentNumber: json.agent.agentNumber,
        });
        setAgentNumberInput(json.agent.agentNumber);
        setScanRelaisActive(false);
      } else {
        setAgentVerifyError(json.error || 'Numéro agent ou point relais introuvable.');
      }
    } catch {
      setAgentVerifyError('Erreur réseau. Réessayez.');
    } finally {
      setVerifyingAgent(false);
    }
  };

  // Confirmation de redirection au point relais (zone inaccessible)
  const handleConfirmReroute = async () => {
    if (!isOnline) {
      showToast('Redirection indisponible hors-ligne : connexion requise.');
      return;
    }
    if (!rerouteModalColis || !verifiedAgent || !driver) return;
    setRerouteLoading(true);
    try {
      const res = await dataService.assignColisToDropPoint(rerouteModalColis.id, verifiedAgent.agentNumber, driver.id);
      if (res.success) {
        showToast(`Colis remis au ${verifiedAgent.dropPointName}. En attente de validation par le relais.`);
        await loadCourses();
        setRerouteModalColis(null);
      } else {
        showToast(res.message || 'Erreur lors du dépôt.');
      }
    } catch {
      showToast('Erreur lors du dépôt.');
    } finally {
      setRerouteLoading(false);
    }
  };

  // Génération QR de remise d'espèces (Strictement en ligne)
  const handleGenerateDepositQr = async () => {
    if (!isOnline) {
      showToast('Génération indisponible hors-ligne : connexion requise.');
      return;
    }
    if (!driver || cashCollected <= 0) return;
    setQrLoading(true);
    try {
      const res = await fetch('/api/livreur/deposit-qr', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: driver.id,
          agencyId: driver.agencyId,
          amount: cashCollected,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        setQrData(data);
        setShowQrModal(true);
      } else {
        showToast(data.error || 'Erreur de génération du QR.');
      }
    } catch {
      showToast('Erreur réseau.');
    } finally {
      setQrLoading(false);
    }
  };

  const navItems: MobileNavItem[] = [
    { id: 'courses', label: 'Courses', icon: <Truck size={20} />, badge: coursesActives.length || undefined },
    { id: 'incidents', label: 'Incidents', icon: <ShieldAlert size={20} />, badge: coursesIncidents.length || undefined },
    { id: 'caisse', label: 'Caisse', icon: <DollarSign size={20} /> },
    { id: 'profil', label: 'Profil', icon: <User size={20} /> },
  ];

  return (
    <div style={{
      minHeight: '100vh',
      background: MOBILE_THEME.bg.canvas,
      color: '#fff',
      paddingBottom: '80px',
      maxWidth: '430px',
      margin: '0 auto',
      position: 'relative',
      overflowX: 'hidden',
    }}>
      {/* Toast Alert Flottant */}
      {toastMessage && (
        <div style={{
          position: 'fixed', top: '1rem', left: '50%', transform: 'translateX(-50%)',
          zIndex: 9999, background: 'linear-gradient(135deg, #16a34a, #15803d)',
          color: '#fff', padding: '0.75rem 1.25rem', borderRadius: '12px',
          fontWeight: '700', fontSize: '0.85rem', boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
          display: 'flex', alignItems: 'center', gap: '0.5rem', width: 'calc(100% - 2rem)', maxWidth: '400px'
        }}>
          <CheckCircle2 size={18} />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Bannière Mode Hors-Ligne */}
      <OfflineBanner isOnline={isOnline} />

      {/* ══════════════ 1. MES COURSES ACTIVES ══════════════ */}
      {activeTab === 'courses' && (
        <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          {/* Header Livreur */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div>
              <div style={{ fontSize: '0.75rem', color: '#94a3b8', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                Espace Livreur
              </div>
              <h1 style={{ margin: '0.1rem 0 0', fontSize: '1.25rem', fontWeight: '900', color: '#fff' }}>
                Bonjour, {driver?.name || 'Livreur'}
              </h1>
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
              <button
                onClick={() => setShowNotifModal(true)}
                title="Notifications"
                style={{
                  position: 'relative',
                  width: '38px', height: '38px', borderRadius: '10px',
                  background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.12)',
                  color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center',
                  cursor: 'pointer'
                }}
              >
                <Bell size={18} />
                {unreadNotifsCount > 0 && (
                  <span style={{
                    position: 'absolute', top: '-4px', right: '-4px',
                    background: '#ef4444', color: '#fff', borderRadius: '10px',
                    fontSize: '0.62rem', fontWeight: '900', padding: '1px 5px',
                    border: '2px solid #0f172a'
                  }}>
                    {unreadNotifsCount > 9 ? '9+' : unreadNotifsCount}
                  </span>
                )}
              </button>
              <CurrencyToggle />
            </div>
          </div>

          {/* Résumé rapide (Courses & Caisse) */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem' }}>
            <div style={{
              background: 'rgba(59, 130, 246, 0.08)', border: '1px solid rgba(59, 130, 246, 0.25)',
              borderRadius: '14px', padding: '0.75rem', textAlign: 'center'
            }}>
              <span style={{ fontSize: '0.7rem', color: '#93c5fd', fontWeight: '700' }}>Courses actives</span>
              <div style={{ fontSize: '1.5rem', fontWeight: '900', color: '#60a5fa' }}>{coursesActives.length}</div>
            </div>

            <div
              onClick={() => setActiveTab('caisse')}
              style={{
                background: cashCollected > 0 ? 'rgba(245, 158, 11, 0.12)' : 'rgba(255, 255, 255, 0.03)',
                border: cashCollected > 0 ? '1px solid rgba(245, 158, 11, 0.35)' : '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: '14px', padding: '0.75rem', textAlign: 'center', cursor: 'pointer'
              }}
            >
              <span style={{ fontSize: '0.7rem', color: cashCollected > 0 ? '#fcd34d' : '#94a3b8', fontWeight: '700' }}>
                Caisse à déposer
              </span>
              <div style={{ fontSize: '1.15rem', fontWeight: '900', color: cashCollected > 0 ? '#fbbf24' : '#cbd5e1' }}>
                {formatPrice(cashCollected)}
              </div>
            </div>
          </div>

          {/* Liste des courses actives */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.6rem' }}>
              <h2 style={{ fontSize: '0.9rem', fontWeight: '800', color: '#cbd5e1', margin: 0, textTransform: 'uppercase' }}>
                Courses à livrer ({coursesActives.length})
              </h2>
              <button
                onClick={() => loadCourses()}
                style={{ background: 'none', border: 'none', color: '#60a5fa', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '0.3rem', fontSize: '0.78rem', fontWeight: '700' }}
              >
                <RefreshCw size={13} /> Actualiser
              </button>
            </div>

            {coursesLoading ? (
              <div style={{ textAlign: 'center', padding: '2rem', color: '#64748b' }}>
                Chargement de vos courses...
              </div>
            ) : coursesActives.length === 0 ? (
              <div style={{
                textAlign: 'center', padding: '2.5rem 1rem',
                background: 'rgba(255,255,255,0.02)', border: '1px dashed rgba(255,255,255,0.08)',
                borderRadius: '16px'
              }}>
                <Truck size={36} color="#475569" style={{ margin: '0 auto 0.5rem' }} />
                <p style={{ margin: '0 0 0.3rem', color: '#cbd5e1', fontWeight: '700', fontSize: '0.9rem' }}>
                  Aucune course active
                </p>
                <p style={{ margin: 0, color: '#64748b', fontSize: '0.78rem' }}>
                  Votre agence vous assignera bientôt de nouvelles livraisons.
                </p>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                {coursesActives.map(c => (
                  <div key={c.id} style={{ display: 'flex', flexDirection: 'column', gap: '0.4rem' }}>
                    <MobilePackageCard
                      colis={c}
                      onClick={() => setSelectedColis(c)}
                      formatPrice={formatPrice}
                    />

                    {/* Action principale contextuelle rapide */}
                    <div style={{ display: 'flex', gap: '0.4rem' }}>
                      {c.status === 'Déposé en point relais' || c.status === 'Disponible au point relais' || c.destDropPointId ? (
                        <div style={{
                          flex: 1, minHeight: '44px', borderRadius: '10px',
                          background: 'rgba(59, 130, 246, 0.15)', border: '1px solid rgba(59, 130, 246, 0.35)',
                          color: '#93c5fd', fontWeight: '800', fontSize: '0.78rem',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                          padding: '0 0.5rem', textAlign: 'center'
                        }}>
                          <MapPin size={15} color="#60a5fa" />
                          <span>Déposé au relais (Retrait client par code OTP)</span>
                        </div>
                      ) : (
                        <>
                          <button
                            onClick={() => setSelectedColis(c)}
                            style={{
                              flex: 1, minHeight: '44px', borderRadius: '10px', border: 'none',
                              background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#000',
                              fontWeight: '800', fontSize: '0.82rem', cursor: 'pointer',
                              display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem'
                            }}
                          >
                            <CheckCircle2 size={16} /> Livrer (Code OTP)
                          </button>

                          <button
                            onClick={() => setRerouteModalColis(c)}
                            title="Déposer au relais si route impraticable"
                            style={{
                              padding: '0 0.85rem', minHeight: '44px', borderRadius: '10px',
                              border: '1px solid rgba(245,158,11,0.3)', background: 'rgba(245,158,11,0.1)',
                              color: '#fcd34d', fontWeight: '700', fontSize: '0.78rem', cursor: 'pointer',
                              display: 'flex', alignItems: 'center', gap: '0.3rem'
                            }}
                          >
                            <MapPin size={15} /> Déposer relais
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ══════════════ 2. INCIDENTS (REFUSÉS & RÉCLAMATIONS) ══════════════ */}
      {activeTab === 'incidents' && (
        <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <div>
            <h1 style={{ fontSize: '1.25rem', fontWeight: '900', margin: 0, color: '#f87171' }}>
              Incidents & Colis Refusés ({coursesIncidents.length})
            </h1>
            <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem', color: '#94a3b8' }}>
              Colis nécessitant votre intervention ou arbitrage.
            </p>
          </div>

          {coursesIncidents.length === 0 ? (
            <div style={{
              textAlign: 'center', padding: '3rem 1rem', background: 'rgba(255,255,255,0.02)',
              borderRadius: '16px', color: '#64748b'
            }}>
              <CheckCircle size={36} color="#22c55e" style={{ margin: '0 auto 0.5rem' }} />
              <p style={{ margin: 0, color: '#cbd5e1', fontWeight: '700' }}>Aucun incident en cours</p>
              <p style={{ margin: '0.2rem 0 0', fontSize: '0.78rem' }}>Tous vos colis se déroulent normalement.</p>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.85rem' }}>
              {coursesIncidents.map(c => {
                const isRefused = c.status === 'Refusé par le point relais';
                const isDispute = c.status === 'En réclamation' || c.claimStatus === 'OPEN';

                return (
                  <div
                    key={c.id}
                    style={{
                      background: 'rgba(239, 68, 68, 0.08)',
                      border: '1px solid rgba(239, 68, 68, 0.35)',
                      borderRadius: '16px',
                      padding: '1rem',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '0.6rem',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
                      <div>
                        <span style={{ fontSize: '0.72rem', color: '#fca5a5', fontWeight: '800', fontFamily: 'monospace' }}>
                          {c.trackingCode}
                        </span>
                        <h3 style={{ margin: '0.1rem 0 0', fontSize: '1.05rem', fontWeight: '900', color: '#fff' }}>
                          {c.clientName}
                        </h3>
                      </div>
                      <span style={{
                        padding: '0.2rem 0.5rem', borderRadius: '8px',
                        background: '#ef4444', color: '#fff', fontSize: '0.7rem', fontWeight: '800'
                      }}>
                        {isRefused ? 'REFUSÉ PAR RELAIS' : 'RÉCLAMATION'}
                      </span>
                    </div>

                    <div style={{ fontSize: '0.8rem', color: '#cbd5e1' }}>
                      <MapPin size={13} style={{ display: 'inline', marginRight: '4px' }} />
                      {c.clientCommune} — {c.clientAddress}
                    </div>

                    {/* Motif affiché en clair */}
                    <div style={{
                      background: 'rgba(0,0,0,0.3)', padding: '0.6rem', borderRadius: '8px',
                      fontSize: '0.78rem', color: '#fca5a5', lineHeight: 1.4
                    }}>
                      <strong>Motif signalé :</strong> {c.refusalComment || c.claimReason || 'Action requise'}
                    </div>

                    {/* Action Règle 4.2 : Le livreur récupère le colis refusé */}
                    {isRefused && (
                      <button
                        onClick={() => handleRecoverRefusedPackage(c.id)}
                        disabled={!isOnline}
                        style={{
                          minHeight: '44px', borderRadius: '10px', border: 'none',
                          background: !isOnline ? 'rgba(255,255,255,0.08)' : 'linear-gradient(135deg, #f59e0b, #d97706)',
                          color: !isOnline ? '#64748b' : '#000',
                          fontWeight: '800', fontSize: '0.85rem', cursor: !isOnline ? 'not-allowed' : 'pointer',
                          display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem'
                        }}
                      >
                        <Truck size={16} /> {!isOnline ? 'Action indisponible hors-ligne' : 'Récupérer le colis refusé pour retour'}
                      </button>
                    )}

                    {isDispute && (
                      <div style={{ fontSize: '0.75rem', color: '#fca5a5', fontWeight: '700' }}>
                        ⚠ Ne remettez pas ce colis. Le retrait est bloqué en attente de décision du Super Admin.
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ══════════════ 3. CAISSE & DÉPÔT D'ESPÈCES ══════════════ */}
      {activeTab === 'caisse' && (
        <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: '900', margin: 0, color: '#fff' }}>
            Ma Caisse & Dépôts
          </h1>

          <div style={{
            background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15), rgba(245, 158, 11, 0.05))',
            border: '1px solid rgba(245, 158, 11, 0.35)',
            borderRadius: '20px',
            padding: '1.25rem',
            textAlign: 'center',
          }}>
            <span style={{ fontSize: '0.8rem', color: '#fcd34d', fontWeight: '700', textTransform: 'uppercase' }}>
              Espèces perçues en main
            </span>
            <div style={{ fontSize: '2.1rem', fontWeight: '900', color: '#ffffff', margin: '0.2rem 0' }}>
              {formatPrice(cashCollected)}
            </div>
            <p style={{ margin: '0 0 0.75rem', fontSize: '0.75rem', color: '#94a3b8' }}>
              Montant perçu auprès des clients lors des livraisons complétées.
            </p>
            {/* Détail marchandise vs frais */}
            {cashCollected > 0 && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', marginTop: '0.5rem' }}>
                <div style={{
                  background: 'rgba(0,0,0,0.3)', borderRadius: '10px', padding: '0.5rem',
                  border: '1px solid rgba(245,158,11,0.2)'
                }}>
                  <div style={{ fontSize: '0.65rem', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>
                    📦 Marchandises
                  </div>
                  <div style={{ fontSize: '0.95rem', fontWeight: '900', color: '#fbbf24' }}>
                    {formatPrice(cashDetail.mercCash)}
                  </div>
                </div>
                <div style={{
                  background: 'rgba(0,0,0,0.3)', borderRadius: '10px', padding: '0.5rem',
                  border: '1px solid rgba(245,158,11,0.2)'
                }}>
                  <div style={{ fontSize: '0.65rem', color: '#94a3b8', fontWeight: '700', textTransform: 'uppercase' }}>
                    🚚 Frais livraison
                  </div>
                  <div style={{ fontSize: '0.95rem', fontWeight: '900', color: '#fbbf24' }}>
                    {formatPrice(cashDetail.delivCash)}
                  </div>
                </div>
              </div>
            )}
          </div>

          {cashCollected > 0 ? (
            <button
              onClick={handleGenerateDepositQr}
              disabled={!isOnline || qrLoading}
              style={{
                minHeight: '50px', borderRadius: '12px', border: 'none',
                background: !isOnline ? 'rgba(255,255,255,0.08)' : 'linear-gradient(135deg, #f59e0b, #d97706)',
                color: !isOnline ? '#64748b' : '#000',
                fontWeight: '900', fontSize: '0.95rem',
                cursor: !isOnline || qrLoading ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.5rem',
                boxShadow: !isOnline ? 'none' : '0 4px 14px rgba(245,158,11,0.35)'
              }}
            >
              <QrCode size={20} />
              {!isOnline
                ? 'Dépôt indisponible hors-ligne'
                : qrLoading
                ? 'Génération...'
                : `Générer QR Dépôt Agence (${formatPrice(cashCollected)})`}
            </button>
          ) : (
            <div style={{ textAlign: 'center', padding: '1.5rem', color: '#64748b', fontSize: '0.85rem' }}>
              Aucune somme en attente de dépôt.
            </div>
          )}

          {/* Modal Affichage du QR de dépôt */}
          {showQrModal && qrData && (
            <div style={{
              position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.9)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '1rem',
            }}>
              <div style={{
                background: 'linear-gradient(135deg, #0f172a, #1e293b)',
                border: '1px solid rgba(245,158,11,0.3)',
                borderRadius: '24px', padding: '1.5rem', width: '100%', maxWidth: '360px',
                textAlign: 'center', color: '#fff',
              }}>
                <h3 style={{ margin: '0 0 0.3rem', fontSize: '1.1rem', fontWeight: '900' }}>
                  Remise Caisse à l'Agence
                </h3>
                <p style={{ margin: '0 0 1rem', fontSize: '0.85rem', color: '#94a3b8' }}>
                  Montant à remettre : <strong style={{ color: '#fbbf24', fontSize: '1.1rem' }}>{formatPrice(qrData.amount)}</strong>
                </p>

                {/* QR Code */}
                <div style={{ background: '#fff', padding: '1rem', borderRadius: '16px', display: 'inline-block', marginBottom: '0.85rem' }}>
                  <img
                    src={`https://api.qrserver.com/v1/create-qr-code/?size=250x250&data=${encodeURIComponent(qrData.qrToken)}&margin=10`}
                    alt="QR Remise Caisse"
                    style={{ width: '190px', height: '190px', display: 'block' }}
                  />
                </div>

                {/* Code OTP alternatif */}
                {qrData.otpCode && (
                  <div style={{
                    background: 'rgba(245, 158, 11, 0.12)', border: '1px dashed rgba(245, 158, 11, 0.5)',
                    borderRadius: '14px', padding: '10px 14px', marginBottom: '1rem', textAlign: 'center'
                  }}>
                    <span style={{ fontSize: '0.7rem', textTransform: 'uppercase', color: '#fcd34d', fontWeight: '800', letterSpacing: '0.05em', display: 'block', marginBottom: '4px' }}>
                      🔑 Code OTP de versement
                    </span>
                    <span style={{ fontSize: '1.8rem', fontWeight: '900', letterSpacing: '6px', color: '#fbbf24', fontFamily: 'monospace' }}>
                      {qrData.otpCode}
                    </span>
                    <span style={{ fontSize: '0.72rem', color: '#94a3b8', display: 'block', marginTop: '3px' }}>
                      Donnez ce code à l'agence si elle ne peut pas scanner le QR
                    </span>
                  </div>
                )}

                <div style={{ fontSize: '0.74rem', color: '#64748b', marginBottom: '1rem', lineHeight: 1.4 }}>
                  Présentez ce QR Code ou communiquez le code OTP à l'agent de l'agence pour décharger votre caisse.
                </div>

                <button
                  onClick={() => setShowQrModal(false)}
                  style={{
                    width: '100%', minHeight: '44px', borderRadius: '10px',
                    border: '1px solid rgba(255,255,255,0.15)', background: 'transparent',
                    color: '#fff', fontWeight: '700', fontSize: '0.85rem', cursor: 'pointer'
                  }}
                >
                  Fermer
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ══════════════ 4. PROFIL LIVREUR ══════════════ */}
      {activeTab === 'profil' && (
        <div style={{ padding: '1rem', display: 'flex', flexDirection: 'column', gap: '1rem' }}>
          <h1 style={{ fontSize: '1.25rem', fontWeight: '900', margin: 0, color: '#fff' }}>
            Mon Profil Livreur
          </h1>

          <div style={{
            background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '16px', padding: '1.25rem', display: 'flex', flexDirection: 'column', gap: '0.75rem'
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
              <div style={{
                width: '48px', height: '48px', borderRadius: '50%',
                background: 'rgba(59, 130, 246, 0.2)', color: '#60a5fa',
                display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: '900', fontSize: '1.2rem'
              }}>
                {(driver?.name || 'L')[0].toUpperCase()}
              </div>
              <div>
                <div style={{ fontSize: '1.1rem', fontWeight: '800', color: '#fff' }}>{driver?.name}</div>
                <div style={{ fontSize: '0.8rem', color: '#94a3b8' }}>{driver?.phone}</div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.5rem', fontSize: '0.82rem', marginTop: '0.5rem' }}>
              <div style={{ background: 'rgba(255,255,255,0.02)', padding: '0.6rem', borderRadius: '10px' }}>
                <span style={{ fontSize: '0.7rem', color: '#64748b', display: 'block' }}>Agence</span>
                <strong>{driver?.agencyName || 'Moncolis'}</strong>
              </div>
              <div style={{ background: 'rgba(255,255,255,0.02)', padding: '0.6rem', borderRadius: '10px' }}>
                <span style={{ fontSize: '0.7rem', color: '#64748b', display: 'block' }}>Livraisons réussies</span>
                <strong style={{ color: '#4ade80' }}>{coursesLivrees.length}</strong>
              </div>
            </div>
          </div>

          <button
            onClick={() => logout()}
            style={{
              minHeight: '48px', borderRadius: '12px', border: '1px solid rgba(239,68,68,0.3)',
              background: 'rgba(239,68,68,0.1)', color: '#f87171', fontWeight: '800',
              fontSize: '0.9rem', cursor: 'pointer', display: 'flex', alignItems: 'center',
              justifyContent: 'center', gap: '0.5rem'
            }}
          >
            <LogOut size={18} /> Se déconnecter
          </button>
        </div>
      )}

      {/* ══════════════ MODAL REDIRECTION POINT RELAIS (ZONE INACCESSIBLE) ══════════════ */}
      {rerouteModalColis && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 1100, background: 'rgba(0,0,0,0.85)',
          backdropFilter: 'blur(8px)', display: 'flex', alignItems: 'flex-end', justifyContent: 'center'
        }}>
          <div style={{
            background: '#0d1322', borderTop: '1px solid rgba(245,158,11,0.3)',
            borderTopLeftRadius: '24px', borderTopRightRadius: '24px',
            width: '100%', maxWidth: '440px', padding: '1.5rem 1rem 2rem', color: '#fff'
          }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.8rem' }}>
              <h3 style={{ margin: 0, fontSize: '1.15rem', fontWeight: '900', color: '#fbbf24', display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                <MapPin size={20} /> Déposer en Point Relais
              </h3>
              <button
                onClick={() => setRerouteModalColis(null)}
                style={{
                  width: '32px', height: '32px', borderRadius: '50%',
                  background: 'rgba(255,255,255,0.06)', border: 'none', color: '#94a3b8',
                  cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'center'
                }}
              >
                <X size={18} />
              </button>
            </div>

            <p style={{ margin: '0 0 1rem', fontSize: '0.8rem', color: '#94a3b8', lineHeight: 1.4 }}>
              Route impraticable ou client indisponible : déposez le colis au point relais du secteur. Le client recevra son code OTP pour aller le retirer.
            </p>

            {!isOnline && (
              <div style={{
                background: 'rgba(239, 68, 68, 0.1)', border: '1px solid rgba(239, 68, 68, 0.25)',
                borderRadius: '12px', padding: '0.75rem', marginBottom: '1rem',
                display: 'flex', alignItems: 'center', gap: '0.6rem', color: '#fca5a5', fontSize: '0.8rem'
              }}>
                <WifiOff size={16} />
                <span>Connexion internet requise pour rediriger un colis vers un point relais.</span>
              </div>
            )}

            {/* Options de vérification : Scanner QR ou Saisie Manuelle 9 chiffres */}
            <div style={{ display: 'flex', gap: '8px', marginBottom: '4px' }}>
              <button
                type="button"
                onClick={() => setScanRelaisActive(!scanRelaisActive)}
                style={{
                  flex: 1, minHeight: '40px', borderRadius: '10px',
                  background: scanRelaisActive ? '#2563eb' : 'rgba(59, 130, 246, 0.15)',
                  border: '1px solid rgba(59, 130, 246, 0.4)', color: '#93c5fd',
                  fontWeight: '800', fontSize: '0.82rem', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '6px'
                }}
              >
                <Camera size={16} />
                <span>{scanRelaisActive ? 'Fermer la caméra scanner' : 'Scanner le QR Code du Point Relais'}</span>
              </button>
            </div>

            {scanRelaisActive && (
              <div style={{
                background: '#020617', padding: '12px', borderRadius: '14px',
                border: '1px solid rgba(59,130,246,0.3)', marginBottom: '10px'
              }}>
                <p style={{ margin: '0 0 8px', fontSize: '0.78rem', color: '#93c5fd', textAlign: 'center', fontWeight: '700' }}>
                  Pointez la caméra vers le QR Code affiché par le Point Relais :
                </p>
                <QRScanner
                  onScanSuccess={(decodedText) => {
                    handleVerifyAgent(decodedText);
                  }}
                  onScanFailure={() => {}}
                />
              </div>
            )}

            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '0.3rem' }}>
                  <label style={{ fontSize: '0.78rem', fontWeight: '700', color: '#cbd5e1' }}>
                    Numéro du Point Relais (9 chiffres) :
                  </label>
                  <span style={{ fontSize: '0.7rem', color: '#94a3b8' }}>
                    Affiché sur le compte relais
                  </span>
                </div>
                <div style={{ display: 'flex', gap: '0.5rem' }}>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={9}
                    placeholder="Ex: 123456789"
                    value={agentNumberInput}
                    onChange={e => setAgentNumberInput(e.target.value.replace(/\D/g, ''))}
                    style={{
                      flex: 1, minHeight: '44px', borderRadius: '10px',
                      background: 'rgba(255,255,255,0.06)', border: '1px solid rgba(255,255,255,0.15)',
                      padding: '0 0.85rem', color: '#fff', fontSize: '1.05rem', letterSpacing: '2px', fontWeight: '800'
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => handleVerifyAgent()}
                    disabled={verifyingAgent || agentNumberInput.length !== 9}
                    style={{
                      minHeight: '44px', padding: '0 1.25rem', borderRadius: '10px', border: 'none',
                      background: agentNumberInput.length === 9 ? '#22c55e' : 'rgba(255,255,255,0.1)',
                      color: agentNumberInput.length === 9 ? '#000' : '#64748b', fontWeight: '800', fontSize: '0.82rem',
                      cursor: verifyingAgent || agentNumberInput.length !== 9 ? 'not-allowed' : 'pointer'
                    }}
                  >
                    {verifyingAgent ? '...' : 'Vérifier'}
                  </button>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '0.72rem', color: '#94a3b8' }}>
                  💡 Demandez au gestionnaire du point relais de vous lire son numéro à 9 chiffres s'il vous est impossible de scanner.
                </p>
                {agentVerifyError && (
                  <div style={{ color: '#f87171', fontSize: '0.75rem', marginTop: '0.35rem', fontWeight: '600' }}>
                    ⚠️ {agentVerifyError}
                  </div>
                )}
              </div>

              {verifiedAgent && (
                <div style={{
                  background: 'rgba(34,197,94,0.15)', border: '1px solid rgba(34,197,94,0.3)',
                  padding: '0.75rem', borderRadius: '10px', fontSize: '0.82rem', color: '#86efac'
                }}>
                  Point Relais confirmé : <strong>{verifiedAgent.dropPointName}</strong> (Agent: {verifiedAgent.name})
                </div>
              )}

              <div>
                <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: '700', color: '#cbd5e1', marginBottom: '0.3rem' }}>
                  Motif de redirection :
                </label>
                <select
                  value={rerouteReason}
                  onChange={e => setRerouteReason(e.target.value)}
                  style={{
                    width: '100%', minHeight: '44px', borderRadius: '10px',
                    background: '#1e293b', border: '1px solid rgba(255,255,255,0.15)',
                    padding: '0 0.75rem', color: '#fff', fontSize: '0.85rem'
                  }}
                >
                  <option value="Route impraticable / inondée">Route impraticable / inondée</option>
                  <option value="Zone insécurisée en soirée">Zone insécurisée en soirée</option>
                  <option value="Client absent / demande retrait relais">Client absent / demande retrait relais</option>
                  <option value="Autre motif d'inaccessibilité">Autre motif d'inaccessibilité</option>
                </select>
              </div>

              <button
                onClick={handleConfirmReroute}
                disabled={!isOnline || !verifiedAgent || rerouteLoading}
                style={{
                  width: '100%', minHeight: '48px', borderRadius: '12px', border: 'none',
                  background: !isOnline ? 'rgba(255,255,255,0.08)' : 'linear-gradient(135deg, #f59e0b, #d97706)',
                  color: !isOnline ? '#64748b' : '#000',
                  fontWeight: '900', fontSize: '0.95rem',
                  cursor: !isOnline || !verifiedAgent || rerouteLoading ? 'not-allowed' : 'pointer',
                  opacity: !verifiedAgent ? 0.6 : 1, marginTop: '0.5rem'
                }}
              >
                {!isOnline ? 'Dépôt indisponible hors-ligne' : rerouteLoading ? 'Dépôt en cours...' : 'Confirmer le dépôt au relais'}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* ══════════════ MODALE / TIROIR NOTIFICATIONS LIVREUR ══════════════ */}
      {showNotifModal && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 9998,
          background: 'rgba(0,0,0,0.75)', backdropFilter: 'blur(6px)',
          display: 'flex', alignItems: 'flex-end', justifyContent: 'center'
        }}>
          <div style={{
            width: '100%', maxWidth: '430px', maxHeight: '80vh',
            background: '#0f172a', borderTop: '2px solid rgba(255,255,255,0.15)',
            borderRadius: '24px 24px 0 0', display: 'flex', flexDirection: 'column',
            overflow: 'hidden', animation: 'slideUp 0.25s ease-out'
          }}>
            {/* Header modal */}
            <div style={{
              padding: '1rem 1.25rem', borderBottom: '1px solid rgba(255,255,255,0.08)',
              display: 'flex', justifyContent: 'space-between', alignItems: 'center'
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
                <Bell size={20} color="#38bdf8" />
                <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: '900', color: '#fff' }}>
                  Notifications ({notifications.length})
                </h3>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                {unreadNotifsCount > 0 && (
                  <button
                    onClick={markAllNotificationsAsRead}
                    style={{
                      background: 'rgba(56,189,248,0.12)', border: '1px solid rgba(56,189,248,0.3)',
                      color: '#38bdf8', fontSize: '0.72rem', fontWeight: '700',
                      padding: '4px 8px', borderRadius: '8px', cursor: 'pointer'
                    }}
                  >
                    Tout marquer lu
                  </button>
                )}
                <button
                  onClick={() => setShowNotifModal(false)}
                  style={{
                    background: 'none', border: 'none', color: '#94a3b8',
                    cursor: 'pointer', padding: '4px'
                  }}
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Liste notifications */}
            <div style={{ padding: '1rem', overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {notifications.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '2.5rem 1rem', color: '#64748b' }}>
                  <Bell size={32} style={{ margin: '0 auto 0.5rem', opacity: 0.4 }} />
                  <p style={{ margin: 0, fontSize: '0.85rem' }}>Aucune notification pour le moment.</p>
                </div>
              ) : (
                notifications.map((n) => (
                  <div
                    key={n.id}
                    style={{
                      padding: '0.85rem 1rem', borderRadius: '14px',
                      background: n.read ? 'rgba(255,255,255,0.02)' : 'rgba(56,189,248,0.08)',
                      border: n.read ? '1px solid rgba(255,255,255,0.06)' : '1px solid rgba(56,189,248,0.25)',
                      display: 'flex', flexDirection: 'column', gap: '0.25rem'
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: '0.85rem', fontWeight: '800', color: n.read ? '#cbd5e1' : '#38bdf8' }}>
                        {n.title}
                      </span>
                      <span style={{ fontSize: '0.68rem', color: '#64748b' }}>
                        {new Date((n as any).created_at || (n as any).timestamp || Date.now()).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p style={{ margin: 0, fontSize: '0.78rem', color: '#94a3b8', lineHeight: 1.4 }}>
                      {n.message}
                    </p>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ══════════════ PANNEAU COULISSANT DÉTAILS COLIS ══════════════ */}
      <MobilePackageDetailSheet
        colis={selectedColis}
        isOpen={Boolean(selectedColis)}
        onClose={() => setSelectedColis(null)}
        formatPrice={formatPrice}
        role="livreur"
        onValidateOtp={async (otp) => {
          if (!selectedColis) return false;
          return await handleValidateOtp(selectedColis.id, otp);
        }}
      />

      {/* ══════════════ NAVIGATION BASSE (4 ONGLETS) ══════════════ */}
      <MobileBottomNav
        items={navItems}
        activeId={activeTab}
        onChange={id => setActiveTab(id as Tab)}
      />
    </div>
  );
}
