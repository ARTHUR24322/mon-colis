'use client';

import { useState, useEffect, useCallback } from 'react';
import AgencyShell from '@/components/agency/AgencyShell';
import { useAuth } from '@/lib/use-auth';
import {
  Building2, Clock, Lock, Save, CheckCircle2, Bell,
  Plus, Trash2, DollarSign, Truck, MapPin, RefreshCw, ChevronDown
} from 'lucide-react';
import { hasAgencyPermission, normalizeAgencyRole } from '@/lib/agencyPermissions';
import { KINSHASA_COMMUNES } from '@/utils/kinshasa';
import TelegramNotificationSettings from '@/components/TelegramNotificationSettings';

interface CommunePrice {
  commune: string;
  price: number;
}

const inputStyle: React.CSSProperties = {
  width: '100%',
  height: '40px',
  borderRadius: '8px',
  border: '1px solid var(--ag-border)',
  backgroundColor: 'var(--ag-surface-hover)',
  color: 'var(--ag-text-primary)',
  padding: '0 12px',
  boxSizing: 'border-box',
  fontSize: '0.88rem',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: '0.78rem',
  fontWeight: '700',
  marginBottom: '4px',
  color: 'var(--ag-text-secondary)',
};

export default function AgencyParametresPage() {
  const { user } = useAuth('agence');
  const userRole = normalizeAgencyRole(user?.agencyRole);
  const canManageSettings = hasAgencyPermission(userRole, 'canManageSettings');

  // ── Paramètres généraux ────────────────────────────────────────────────
  const [agencyName, setAgencyName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');

  // ── Horaires d'exploitation ────────────────────────────────────────────
  const [openingTime, setOpeningTime] = useState('08:00');
  const [closingTime, setClosingTime] = useState('18:30');
  const [enforceHours, setEnforceHours] = useState(false);
  const [requireApproval, setRequireApproval] = useState(true);

  // ── Tarification par commune & Capacité ─────────────────────────────────
  const [communePrices, setCommunePrices] = useState<CommunePrice[]>([]);
  const [newCommune, setNewCommune] = useState('');
  const [newCommunePrice, setNewCommunePrice] = useState('');
  const [pricePerKm, setPricePerKm] = useState('500');
  const [pricePerKg, setPricePerKg] = useState('200');
  const [tauxFC, setTauxFC] = useState('2800');
  const [maxWeightKg, setMaxWeightKg] = useState('30');
  const [deviseGrille, setDeviseGrille] = useState<'FC' | 'USD'>('FC');
  const [pricingLoading, setPricingLoading] = useState(false);
  const [loadingPricing, setLoadingPricing] = useState(true);

  // ── Sécurité / Mot de passe ────────────────────────────────────────────
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwdLoading, setPwdLoading] = useState(false);

  // ── Toast ──────────────────────────────────────────────────────────────
  const [toast, setToast] = useState<{ message: string; type: 'success' | 'error' } | null>(null);

  const showToast = (message: string, type: 'success' | 'error') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // ── Chargement initial des tarifs ──────────────────────────────────────
  const loadPricingSettings = useCallback(async () => {
    setLoadingPricing(true);
    try {
      const res = await fetch('/api/agency/settings');
      if (res.ok) {
        const data = await res.json();
        setCommunePrices(Array.isArray(data.communePrices) ? data.communePrices : []);
        setPricePerKm(String(data.pricePerKm ?? 500));
        setPricePerKg(String(data.pricePerKg ?? 200));
        if (data.tauxConversionFC) setTauxFC(String(data.tauxConversionFC));
        if (data.maxWeightKg) setMaxWeightKg(String(data.maxWeightKg));
        if (data.deviseGrille) setDeviseGrille(data.deviseGrille);
      }
    } catch {
      // silencieux
    } finally {
      setLoadingPricing(false);
    }
  }, []);

  useEffect(() => {
    loadPricingSettings();
  }, [loadPricingSettings]);

  // ── Ajout d'une commune ────────────────────────────────────────────────
  const handleSelectCommune = (selected: string) => {
    setNewCommune(selected);
    const existing = communePrices.find(cp => cp.commune.toLowerCase() === selected.toLowerCase());
    if (existing) {
      setNewCommunePrice(String(existing.price));
    }
  };

  const handleAddCommune = () => {
    const trimmed = newCommune.trim();
    const price = parseFloat(newCommunePrice);
    if (!trimmed) {
      showToast('Veuillez sélectionner une commune dans la liste.', 'error');
      return;
    }
    if (isNaN(price) || price < 0) {
      showToast('Saisissez un prix valide pour cette commune.', 'error');
      return;
    }
    const already = communePrices.findIndex(cp => cp.commune.toLowerCase() === trimmed.toLowerCase());
    if (already >= 0) {
      // Mise à jour
      const updated = [...communePrices];
      updated[already] = { commune: trimmed, price };
      setCommunePrices(updated);
      showToast(`Tarif de la commune ${trimmed} mis à jour.`, 'success');
    } else {
      setCommunePrices(prev => [...prev, { commune: trimmed, price }]);
    }
    setNewCommune('');
    setNewCommunePrice('');
  };

  const handleRemoveCommune = (idx: number) => {
    setCommunePrices(prev => prev.filter((_, i) => i !== idx));
  };

  const handleUpdateCommunePrice = (idx: number, price: number) => {
    const updated = [...communePrices];
    updated[idx] = { ...updated[idx], price };
    setCommunePrices(updated);
  };

  // ── Sauvegarde des tarifs ──────────────────────────────────────────────
  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) return;
    setPricingLoading(true);

    try {
      const body: Record<string, unknown> = {
        communePrices,
        pricePerKm: parseFloat(pricePerKm) || 0,
        pricePerKg: parseFloat(pricePerKg) || 0,
        maxWeightKg: parseFloat(maxWeightKg) || 30,
        deviseGrille,
      };
      if (tauxFC && parseFloat(tauxFC) > 0) {
        body.tauxConversionFC = parseFloat(tauxFC);
      }

      const res = await fetch('/api/agency/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });

      if (res.ok) {
        showToast('Grille tarifaire enregistrée avec succès.', 'success');
      } else {
        const data = await res.json();
        showToast(data.error || 'Erreur lors de la sauvegarde.', 'error');
      }
    } catch {
      showToast('Erreur réseau.', 'error');
    } finally {
      setPricingLoading(false);
    }
  };

  // ── Sauvegarde des règles d'exploitation ──────────────────────────────
  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManageSettings) return;

    try {
      const res = await fetch('/api/agency/pro-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          require_manager_approval: requireApproval,
          enforce_hours: enforceHours,
          allowed_start_time: openingTime,
          allowed_end_time: closingTime,
        }),
      });
      if (res.ok) {
        showToast('Paramètres agence enregistrés avec succès.', 'success');
      } else {
        showToast('Erreur lors de la sauvegarde.', 'error');
      }
    } catch {
      showToast('Erreur réseau.', 'error');
    }
  };

  // ── Changement de mot de passe ─────────────────────────────────────────
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) {
      showToast('Le mot de passe doit faire au moins 6 caractères.', 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Les deux mots de passe ne correspondent pas.', 'error');
      return;
    }

    setPwdLoading(true);
    try {
      const res = await fetch('/api/agency/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ oldPassword, newPassword }),
      });
      const data = await res.json();
      if (res.ok) {
        showToast('Mot de passe mis à jour avec succès.', 'success');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
      } else {
        showToast(data.error || 'Erreur lors du changement de mot de passe.', 'error');
      }
    } catch {
      showToast('Erreur réseau.', 'error');
    } finally {
      setPwdLoading(false);
    }
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: 'var(--ag-surface)',
    border: '1px solid var(--ag-border)',
    borderRadius: '16px',
    padding: '24px',
    boxShadow: 'var(--ag-card-shadow)',
    display: 'flex',
    flexDirection: 'column',
    gap: '18px',
  };

  const [activeSection, setActiveSection] = useState<'tarifs' | 'profil' | 'horaires' | 'securite' | 'telegram' | null>(null);

  const settingsMenu = [
    { id: 'tarifs' as const, icon: <DollarSign size={20} color="#f97316" />, title: 'Grille Tarifaire de Livraison', desc: 'Tarifs par commune, prix/km, prix/kg et taux de change FC.' },
    { id: 'profil' as const, icon: <Building2 size={20} color="#38bdf8" />, title: 'Profil & Coordonnées Agence', desc: 'Nom commercial, adresse, téléphone et informations publiques.' },
    { id: 'horaires' as const, icon: <Clock size={20} color="#22c55e" />, title: "Horaires d'Ouverture & Exploitation", desc: "Jours d'ouverture, heures de service et règles de prise en charge." },
    { id: 'securite' as const, icon: <Lock size={20} color="#a855f7" />, title: 'Sécurité du Compte & Mot de Passe', desc: 'Modifier votre mot de passe et sécuriser votre accès.' },
    { id: 'telegram' as const, icon: <Bell size={20} color="#eab308" />, title: 'Notifications Telegram', desc: 'Recevoir les alertes colis et versements sur Telegram.' },
  ];

  const sectionTitle = (icon: React.ReactNode, text: string) => (
    <h3 style={{ fontSize: '1.05rem', fontWeight: '800', margin: 0, color: 'var(--ag-text-primary)', display: 'flex', alignItems: 'center', gap: '8px' }}>
      {icon}
      {text}
    </h3>
  );

  return (
    <AgencyShell>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '24px', maxWidth: '900px' }}>

        {/* Titre */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
          <div>
            <h1 style={{ fontSize: '1.6rem', fontWeight: '800', margin: '0 0 4px', color: 'var(--ag-text-primary)' }}>
              Paramètres &amp; Configuration de l&apos;Agence
            </h1>
            <p style={{ margin: 0, fontSize: '0.85rem', color: 'var(--ag-text-secondary)' }}>
              {activeSection ? 'Modifiez les réglages ci-dessous puis enregistrez.' : 'Choisissez une catégorie pour afficher ses fonctionnalités.'}
            </p>
          </div>
          {activeSection && (
            <button
              type="button"
              onClick={() => setActiveSection(null)}
              style={{
                padding: '8px 14px',
                borderRadius: '10px',
                border: '1px solid var(--ag-border)',
                background: 'var(--ag-surface)',
                color: 'var(--ag-text-primary)',
                fontSize: '0.82rem',
                fontWeight: '700',
                cursor: 'pointer',
              }}
            >
              ← Retour aux paramètres
            </button>
          )}
        </div>

        {/* Liste des options (vue d'entrée) */}
        {!activeSection && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {settingsMenu.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                style={{
                  ...cardStyle,
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '18px 20px',
                  cursor: 'pointer',
                  textAlign: 'left',
                  width: '100%',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                  <div style={{
                    width: '42px', height: '42px', borderRadius: '12px',
                    background: 'var(--ag-surface-hover)', border: '1px solid var(--ag-border)',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                  }}>
                    {item.icon}
                  </div>
                  <div>
                    <div style={{ fontSize: '0.98rem', fontWeight: '800', color: 'var(--ag-text-primary)' }}>
                      {item.title}
                    </div>
                    <div style={{ fontSize: '0.8rem', color: 'var(--ag-text-secondary)', marginTop: '2px' }}>
                      {item.desc}
                    </div>
                  </div>
                </div>
                <span style={{ fontSize: '1.1rem', color: 'var(--ag-text-muted)', fontWeight: '800' }}>→</span>
              </button>
            ))}
          </div>
        )}

        {/* ── Section 1 : Tarification par commune ── */}
        {activeSection === 'tarifs' && (
        <form onSubmit={handleSavePricing} style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '10px' }}>
            {sectionTitle(<DollarSign size={18} color="var(--ag-brand)" />, 'Grille Tarifaire de Livraison')}
            {/* Choix de la devise pour la grille */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', background: 'var(--ag-surface-hover)', padding: '4px', borderRadius: '10px', border: '1px solid var(--ag-border)' }}>
              <span style={{ fontSize: '0.74rem', color: 'var(--ag-text-muted)', paddingLeft: '6px', fontWeight: '600' }}>Devise des tarifs :</span>
              <button
                type="button"
                onClick={() => setDeviseGrille('FC')}
                style={{
                  padding: '4px 10px', borderRadius: '6px', border: 'none',
                  backgroundColor: deviseGrille === 'FC' ? 'var(--ag-brand)' : 'transparent',
                  color: deviseGrille === 'FC' ? '#fff' : 'var(--ag-text-muted)',
                  fontSize: '0.75rem', fontWeight: '800', cursor: 'pointer'
                }}
              >
                FC (Franc Congolais)
              </button>
              <button
                type="button"
                onClick={() => setDeviseGrille('USD')}
                style={{
                  padding: '4px 10px', borderRadius: '6px', border: 'none',
                  backgroundColor: deviseGrille === 'USD' ? 'var(--ag-brand)' : 'transparent',
                  color: deviseGrille === 'USD' ? '#fff' : 'var(--ag-text-muted)',
                  fontSize: '0.75rem', fontWeight: '800', cursor: 'pointer'
                }}
              >
                USD ($)
              </button>
            </div>
          </div>

          <p style={{ margin: 0, fontSize: '0.8rem', color: 'var(--ag-text-muted)', lineHeight: 1.5 }}>
            Ces tarifs sont utilisés pour calculer automatiquement le devis présenté aux vendeurs lors de la création d&apos;un colis.
            Le prix final = <strong>tarif commune</strong> + (poids × tarif/kg) + (distance × tarif/km).
            {deviseGrille === 'FC' && <span style={{ color: '#4ade80', display: 'block', marginTop: '4px', fontWeight: '600' }}> Vos tarifs sont saisis en Francs Congolais (FC) et automatiquement convertis en dollars sans gonflement de prix.</span>}
          </p>

          {/* Tarifs globaux et capacité */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: '14px' }}>
            <div>
              <label style={labelStyle}>Prix par km ({deviseGrille})</label>
              <input
                type="number"
                step="any"
                min="0"
                value={pricePerKm}
                onChange={e => setPricePerKm(e.target.value)}
                disabled={!canManageSettings}
                style={inputStyle}
                placeholder={deviseGrille === 'FC' ? 'Ex : 500 FC' : 'Ex : 0.20 $'}
              />
            </div>
            <div>
              <label style={labelStyle}>Prix par kg ({deviseGrille})</label>
              <input
                type="number"
                step="any"
                min="0"
                value={pricePerKg}
                onChange={e => setPricePerKg(e.target.value)}
                disabled={!canManageSettings}
                style={inputStyle}
                placeholder={deviseGrille === 'FC' ? 'Ex : 200 FC' : 'Ex : 0.10 $'}
              />
            </div>
            <div>
              <label style={labelStyle}>Poids max accepté par colis (kg)</label>
              <input
                type="number"
                step="0.5"
                min="0.5"
                value={maxWeightKg}
                onChange={e => setMaxWeightKg(e.target.value)}
                disabled={!canManageSettings}
                style={inputStyle}
                placeholder="Ex : 30 kg"
              />
              <span style={{ fontSize: '0.68rem', color: 'var(--ag-text-muted)', display: 'block', marginTop: '2px' }}>
                Au-delà, votre agence n&apos;apparaît pas au vendeur.
              </span>
            </div>
            <div>
              <label style={labelStyle}>Taux de conversion FC (optionnel)</label>
              <input
                type="number"
                step="1"
                min="1"
                value={tauxFC}
                onChange={e => setTauxFC(e.target.value)}
                disabled={!canManageSettings}
                style={inputStyle}
                placeholder="Ex : 2850 (plafonné par l'admin)"
              />
            </div>
          </div>

          {/* Tableau des communes */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>
                <MapPin size={13} style={{ verticalAlign: 'middle', marginRight: '4px' }} />
                Tarifs par commune de destination ({communePrices.length} configuré{communePrices.length > 1 ? 's' : ''})
              </label>
              <button
                type="button"
                onClick={loadPricingSettings}
                title="Recharger depuis la base"
                style={{ background: 'none', border: 'none', color: 'var(--ag-text-muted)', cursor: 'pointer', padding: '2px' }}
              >
                <RefreshCw size={14} />
              </button>
            </div>

            {loadingPricing ? (
              <div style={{ fontSize: '0.8rem', color: 'var(--ag-text-muted)', padding: '8px 0' }}>
                Chargement des tarifs...
              </div>
            ) : communePrices.length === 0 ? (
              <div style={{
                padding: '20px', textAlign: 'center',
                border: '1px dashed var(--ag-border)', borderRadius: '10px',
                color: 'var(--ag-text-muted)', fontSize: '0.8rem'
              }}>
                Aucune commune configurée. Ajoutez une commune ci-dessous pour que les devis vendeurs affichent automatiquement les tarifs.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '280px', overflowY: 'auto' }}>
                {communePrices.map((cp, idx) => {
                  const rate = parseFloat(tauxFC) || 2800;
                  const usdEquiv = deviseGrille === 'FC' ? (cp.price / rate).toFixed(2) : null;
                  return (
                    <div key={idx} style={{
                      display: 'grid', gridTemplateColumns: '1fr 140px 36px',
                      gap: '8px', alignItems: 'center',
                      padding: '8px 10px', borderRadius: '8px',
                      backgroundColor: 'var(--ag-surface-hover)',
                      border: '1px solid var(--ag-border)',
                    }}>
                      <div>
                        <span style={{ fontWeight: '700', fontSize: '0.85rem', color: 'var(--ag-text-primary)' }}>
                           {cp.commune}
                        </span>
                        {usdEquiv && (
                          <span style={{ display: 'block', fontSize: '0.68rem', color: 'var(--ag-text-muted)' }}>
                            ≈ ${usdEquiv} USD
                          </span>
                        )}
                      </div>
                      <div style={{ position: 'relative' }}>
                        <input
                          type="number"
                          step="any"
                          min="0"
                          value={cp.price}
                          onChange={e => handleUpdateCommunePrice(idx, parseFloat(e.target.value) || 0)}
                          disabled={!canManageSettings}
                          style={{
                            ...inputStyle,
                            height: '32px',
                            paddingRight: '36px',
                            fontWeight: '700',
                            fontSize: '0.85rem',
                            color: 'var(--ag-brand)',
                          }}
                        />
                        <span style={{
                          position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                          fontSize: '0.7rem', color: 'var(--ag-text-muted)', pointerEvents: 'none', fontWeight: '700'
                        }}>{deviseGrille}</span>
                      </div>
                      {canManageSettings && (
                        <button
                          type="button"
                          onClick={() => handleRemoveCommune(idx)}
                          style={{
                            height: '32px', width: '32px', borderRadius: '8px', border: 'none',
                            backgroundColor: 'rgba(239,68,68,0.1)', color: '#ef4444', cursor: 'pointer',
                            display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}

            {/* Ajouter une commune */}
            {canManageSettings && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 130px auto', gap: '8px', marginTop: '10px' }}>
                <div style={{ position: 'relative' }}>
                  <select
                    value={newCommune}
                    onChange={e => handleSelectCommune(e.target.value)}
                    style={{
                      ...inputStyle,
                      height: '38px',
                      cursor: 'pointer',
                      paddingRight: '32px',
                      appearance: 'none',
                      WebkitAppearance: 'none',
                    }}
                  >
                    <option value="" style={{ background: '#161b26', color: '#9ca3af' }}>
                      Sélectionner une commune...
                    </option>
                    {KINSHASA_COMMUNES.map(c => {
                      const isConfigured = communePrices.some(cp => cp.commune.toLowerCase() === c.toLowerCase());
                      return (
                        <option
                          key={c}
                          value={c}
                          style={{ background: '#161b26', color: isConfigured ? '#f59e0b' : '#fff' }}
                        >
                          {c} {isConfigured ? '✓ (déjà configurée)' : ''}
                        </option>
                      );
                    })}
                  </select>
                  <ChevronDown
                    size={15}
                    style={{
                      position: 'absolute',
                      right: '10px',
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: 'var(--ag-text-muted)',
                      pointerEvents: 'none',
                    }}
                  />
                </div>
                <div style={{ position: 'relative' }}>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    placeholder={`Prix ${deviseGrille}`}
                    value={newCommunePrice}
                    onChange={e => setNewCommunePrice(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && (e.preventDefault(), handleAddCommune())}
                    style={{ ...inputStyle, height: '38px', paddingRight: '36px' }}
                  />
                  <span style={{
                    position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)',
                    fontSize: '0.7rem', color: 'var(--ag-text-muted)', pointerEvents: 'none', fontWeight: '700'
                  }}>{deviseGrille}</span>
                </div>
                <button
                  type="button"
                  onClick={handleAddCommune}
                  style={{
                    height: '38px', padding: '0 14px', borderRadius: '8px', border: 'none',
                    backgroundColor: 'var(--ag-brand)', color: '#fff',
                    fontWeight: '800', fontSize: '0.82rem', cursor: 'pointer',
                    display: 'flex', alignItems: 'center', gap: '4px', whiteSpace: 'nowrap'
                  }}
                >
                  <Plus size={14} /> Ajouter
                </button>
              </div>
            )}
          </div>

          {canManageSettings && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="submit"
                disabled={pricingLoading}
                style={{
                  padding: '9px 22px', borderRadius: '8px', border: 'none',
                  backgroundColor: pricingLoading ? 'var(--ag-text-muted)' : 'var(--ag-brand)',
                  color: '#fff', fontWeight: '800', fontSize: '0.82rem',
                  cursor: pricingLoading ? 'not-allowed' : 'pointer',
                  display: 'flex', alignItems: 'center', gap: '6px'
                }}
              >
                <Save size={15} />
                {pricingLoading ? 'Enregistrement...' : 'Enregistrer la grille tarifaire'}
              </button>
            </div>
          )}
        </form>
        )}

        {/* ── Section 2 : Profil Agence ── */}
        {activeSection === 'profil' && (
        <div style={{ ...cardStyle, gap: '14px' }}>
          {sectionTitle(<Building2 size={18} color="var(--ag-brand)" />, 'Profil & Coordonnées Agence')}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: '16px' }}>
            <div>
              <label style={labelStyle}>Nom de l&apos;agence</label>
              <input
                type="text"
                disabled={!canManageSettings}
                value={agencyName}
                onChange={e => setAgencyName(e.target.value)}
                style={{ ...inputStyle, fontWeight: '600' }}
              />
            </div>
            <div>
              <label style={labelStyle}>Numéro de téléphone d&apos;accueil</label>
              <input
                type="tel"
                disabled={!canManageSettings}
                value={phone}
                onChange={e => setPhone(e.target.value)}
                style={inputStyle}
              />
            </div>
          </div>
        </div>
        )}

        {/* ── Section 3 : Horaires & Exploitation ── */}
        {activeSection === 'horaires' && (
        <form onSubmit={handleSaveSettings} style={cardStyle}>
          {sectionTitle(<Clock size={18} color="var(--ag-brand)" />, "Horaires d'Ouverture & Règles d'Exploitation")}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px' }}>
            <div>
              <label style={labelStyle}>Heure d&apos;ouverture (Kinshasa)</label>
              <input
                type="time"
                disabled={!canManageSettings}
                value={openingTime}
                onChange={e => setOpeningTime(e.target.value)}
                style={{ ...inputStyle, fontWeight: '700' }}
              />
            </div>
            <div>
              <label style={labelStyle}>Heure de fermeture (Kinshasa)</label>
              <input
                type="time"
                disabled={!canManageSettings}
                value={closingTime}
                onChange={e => setClosingTime(e.target.value)}
                style={{ ...inputStyle, fontWeight: '700' }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                disabled={!canManageSettings}
                checked={enforceHours}
                onChange={e => setEnforceHours(e.target.checked)}
                style={{ marginTop: '3px' }}
              />
              <div>
                <span style={{ fontWeight: '700', fontSize: '0.85rem', color: 'var(--ag-text-primary)' }}>
                  Bloquer les opérations hors des horaires d&apos;ouverture
                </span>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--ag-text-muted)' }}>
                  Empêche les validations de versement ou clôtures de colis en dehors des heures de service.
                </p>
              </div>
            </label>

            <label style={{ display: 'flex', alignItems: 'flex-start', gap: '10px', cursor: 'pointer' }}>
              <input
                type="checkbox"
                disabled={!canManageSettings}
                checked={requireApproval}
                onChange={e => setRequireApproval(e.target.checked)}
                style={{ marginTop: '3px' }}
              />
              <div>
                <span style={{ fontWeight: '700', fontSize: '0.85rem', color: 'var(--ag-text-primary)' }}>
                  Exiger l&apos;approbation du responsable (Maker / Checker)
                </span>
                <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--ag-text-muted)' }}>
                  Pour tout versement supérieur à 50$ ou régularisation d&apos;écart de caisse.
                </p>
              </div>
            </label>
          </div>

          {canManageSettings && (
            <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
              <button
                type="submit"
                style={{
                  padding: '8px 20px', borderRadius: '8px', border: 'none',
                  backgroundColor: 'var(--ag-brand)', color: '#fff',
                  fontWeight: '800', fontSize: '0.82rem', cursor: 'pointer',
                  display: 'flex', alignItems: 'center', gap: '6px'
                }}
              >
                <Save size={15} /> Enregistrer les règles
              </button>
            </div>
          )}
        </form>
        )}

        {/* ── Section 4 : Sécurité du compte ── */}
        {activeSection === 'securite' && (
        <form onSubmit={handleChangePassword} style={cardStyle}>
          {sectionTitle(<Lock size={18} color="var(--ag-brand)" />, 'Sécurité du Compte & Mot de Passe')}

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '14px' }}>
            <div>
              <label style={labelStyle}>Mot de passe actuel</label>
              <input
                type="password"
                required
                value={oldPassword}
                onChange={e => setOldPassword(e.target.value)}
                placeholder="••••••••"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Nouveau mot de passe</label>
              <input
                type="password"
                required
                value={newPassword}
                onChange={e => setNewPassword(e.target.value)}
                placeholder="••••••••"
                style={inputStyle}
              />
            </div>
            <div>
              <label style={labelStyle}>Confirmer le mot de passe</label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={e => setConfirmPassword(e.target.value)}
                placeholder="••••••••"
                style={inputStyle}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button
              type="submit"
              disabled={pwdLoading}
              style={{
                padding: '8px 20px', borderRadius: '8px', border: 'none',
                backgroundColor: 'var(--ag-brand)', color: '#fff',
                fontWeight: '800', fontSize: '0.82rem', cursor: 'pointer'
              }}
            >
              {pwdLoading ? 'Mise à jour...' : 'Modifier le mot de passe'}
            </button>
          </div>
        </form>
        )}

        {/* ── Section 5 : Notifications Telegram (Par Utilisateur Agence) ── */}
        {activeSection === 'telegram' && (
        <div style={{ marginTop: '0.5rem' }}>
          <TelegramNotificationSettings />
        </div>
        )}
      </div>

      {/* Toast */}
      {toast && (
        <div style={{
          position: 'fixed', bottom: '24px', right: '24px', zIndex: 120,
          backgroundColor: toast.type === 'success' ? 'var(--ag-success)' : 'var(--ag-danger)',
          color: toast.type === 'success' ? '#000' : '#fff',
          padding: '10px 18px', borderRadius: '10px', fontWeight: '800',
          fontSize: '0.85rem', boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
          display: 'flex', alignItems: 'center', gap: '8px', animation: 'agFadeIn 0.15s ease'
        }}>
          <CheckCircle2 size={16} />
          {toast.message}
        </div>
      )}
    </AgencyShell>
  );
}
