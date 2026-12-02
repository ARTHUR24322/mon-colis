'use client';

import { useState, useEffect, useCallback } from 'react';

// ─── Types ───────────────────────────────────────────────────────────────────

type KeyStatus = 'PENDING' | 'ACTIVE' | 'SUSPENDED' | 'REVOKED';
type Environment = 'sandbox' | 'production';

interface DeveloperKey {
  id: string;
  app_name: string;
  website_url: string | null;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  platform_type: string;
  monthly_volume: string | null;
  environment: Environment;
  key_prefix: string;
  webhook_url: string | null;
  vendor_id: string | null;
  status: KeyStatus;
  requests_count: number;
  last_used_at: string | null;
  created_at: string;
  updated_at: string;
}

interface Vendor {
  id: string;
  business_name: string;
  contact_name: string;
}

interface ApiResponse {
  keys: DeveloperKey[];
  vendors: Vendor[];
  tableMissing?: boolean;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

const statusColor: Record<KeyStatus, { bg: string; text: string }> = {
  PENDING:   { bg: 'rgba(245,158,11,0.15)',  text: '#f59e0b' },
  ACTIVE:    { bg: 'rgba(34,197,94,0.15)',   text: '#22c55e' },
  SUSPENDED: { bg: 'rgba(249,115,22,0.15)',  text: '#f97316' },
  REVOKED:   { bg: 'rgba(239,68,68,0.15)',   text: '#ef4444' },
};

const statusLabel: Record<KeyStatus, string> = {
  PENDING:   'En attente',
  ACTIVE:    'Actif',
  SUSPENDED: 'Suspendu',
  REVOKED:   'Révoqué',
};

const envColor: Record<Environment, { bg: string; text: string }> = {
  sandbox:    { bg: 'rgba(99,102,241,0.15)', text: '#818cf8' },
  production: { bg: 'rgba(249,115,22,0.15)', text: '#f97316' },
};

function formatDate(iso: string | null) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString('fr-FR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function Badge({ color, text }: { color: { bg: string; text: string }; text: string }) {
  return (
    <span style={{
      background: color.bg, color: color.text,
      padding: '2px 10px', borderRadius: '999px',
      fontSize: '0.72rem', fontWeight: 700, letterSpacing: '0.03em',
      display: 'inline-block', whiteSpace: 'nowrap',
    }}>
      {text}
    </span>
  );
}

function StatCard({ label, value, accent }: { label: string; value: number; accent?: string }) {
  return (
    <div style={{
      background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.07)',
      borderRadius: '12px', padding: '16px 20px', flex: '1 1 140px', minWidth: 0,
    }}>
      <div style={{ color: '#64748b', fontSize: '0.73rem', marginBottom: 4 }}>{label}</div>
      <div style={{ color: accent ?? '#f8fafc', fontSize: '1.5rem', fontWeight: 700 }}>{value}</div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export default function AdminDeveloperKeysView() {
  const [data, setData] = useState<ApiResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modal pour afficher la clé brute (affichée une seule fois)
  const [rawKeyModal, setRawKeyModal] = useState<{ rawKey: string; appName: string } | null>(null);
  const [copied, setCopied] = useState(false);

  // Modal de confirmation de suppression
  const [deleteConfirm, setDeleteConfirm] = useState<DeveloperKey | null>(null);

  // Modal de liaison vendeur
  const [linkVendorModal, setLinkVendorModal] = useState<DeveloperKey | null>(null);
  const [selectedVendorId, setSelectedVendorId] = useState('');

  // Filtre status
  const [filterStatus, setFilterStatus] = useState<KeyStatus | 'ALL'>('ALL');
  const [filterEnv, setFilterEnv] = useState<Environment | 'ALL'>('ALL');

  // Chargement action en cours par clé id
  const [actionLoading, setActionLoading] = useState<Record<string, boolean>>({});

  // ─── Fetch ────────────────────────────────────────────────────────────────

  const fetchKeys = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/admin/developer-keys');
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Erreur inconnue');
      setData(json);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Erreur de chargement');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchKeys(); }, [fetchKeys]);

  // ─── Actions ──────────────────────────────────────────────────────────────

  async function runAction(id: string, action: string, extra?: Record<string, unknown>) {
    setActionLoading(prev => ({ ...prev, [id]: true }));
    try {
      const res = await fetch('/api/admin/developer-keys', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, action, ...extra }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Erreur');

      // Si la réponse contient une clé brute (APPROVE ou REGENERATE)
      if (json.rawKey) {
        const appName = data?.keys.find(k => k.id === id)?.app_name ?? 'Application';
        setRawKeyModal({ rawKey: json.rawKey, appName });
      }
      await fetchKeys();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setActionLoading(prev => ({ ...prev, [id]: false }));
    }
  }

  async function handleDelete(key: DeveloperKey) {
    setActionLoading(prev => ({ ...prev, [key.id]: true }));
    try {
      const res = await fetch(`/api/admin/developer-keys?id=${key.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? 'Erreur suppression');
      setDeleteConfirm(null);
      await fetchKeys();
    } catch (e: unknown) {
      alert(e instanceof Error ? e.message : 'Erreur inconnue');
    } finally {
      setActionLoading(prev => ({ ...prev, [key.id]: false }));
    }
  }

  async function handleLinkVendor() {
    if (!linkVendorModal) return;
    await runAction(linkVendorModal.id, 'LINK_VENDOR', { vendorId: selectedVendorId || null });
    setLinkVendorModal(null);
    setSelectedVendorId('');
  }

  // ─── Derived ──────────────────────────────────────────────────────────────

  const keys = data?.keys ?? [];
  const vendors = data?.vendors ?? [];

  const filtered = keys.filter(k => {
    if (filterStatus !== 'ALL' && k.status !== filterStatus) return false;
    if (filterEnv !== 'ALL' && k.environment !== filterEnv) return false;
    return true;
  });

  const stats = {
    total:      keys.length,
    pending:    keys.filter(k => k.status === 'PENDING').length,
    active:     keys.filter(k => k.status === 'ACTIVE').length,
    sandbox:    keys.filter(k => k.environment === 'sandbox').length,
    production: keys.filter(k => k.environment === 'production').length,
  };

  // ─── Render ───────────────────────────────────────────────────────────────

  const cardStyle: React.CSSProperties = {
    background: 'rgba(255,255,255,0.03)',
    border: '1px solid rgba(255,255,255,0.07)',
    borderRadius: '16px',
    padding: '24px',
  };

  const btnStyle = (color: string, hover?: boolean): React.CSSProperties => ({
    background: `${color}20`,
    color,
    border: `1px solid ${color}40`,
    borderRadius: '8px',
    padding: '5px 12px',
    fontSize: '0.72rem',
    fontWeight: 600,
    cursor: 'pointer',
    whiteSpace: 'nowrap',
    transition: 'all 0.15s',
  });

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '300px' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
          <div style={{
            width: 40, height: 40, border: '3px solid rgba(249,115,22,0.3)',
            borderTopColor: '#f97316', borderRadius: '50%',
            animation: 'spin 0.8s linear infinite',
          }} />
          <style>{`@keyframes spin{to{transform:rotate(360deg)}}`}</style>
          <span style={{ color: '#64748b', fontSize: '0.85rem' }}>Chargement des clés API…</span>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ ...cardStyle, borderColor: 'rgba(239,68,68,0.3)', background: 'rgba(239,68,68,0.05)', margin: '16px' }}>
        <div style={{ color: '#ef4444', fontWeight: 700, marginBottom: 8 }}>⚠ Erreur de chargement</div>
        <div style={{ color: '#94a3b8', fontSize: '0.85rem', marginBottom: 16 }}>{error}</div>
        <button onClick={fetchKeys} style={btnStyle('#f97316')}>Réessayer</button>
      </div>
    );
  }

  if (data?.tableMissing) {
    return (
      <div style={{ padding: '24px' }}>
        <div style={{ ...cardStyle, borderColor: 'rgba(245,158,11,0.3)', background: 'rgba(245,158,11,0.05)', marginBottom: 24 }}>
          <div style={{ color: '#f59e0b', fontWeight: 700, fontSize: '1rem', marginBottom: 8 }}>
            📋 Migration SQL requise
          </div>
          <p style={{ color: '#94a3b8', fontSize: '0.85rem', marginBottom: 16 }}>
            La table <code style={{ background: 'rgba(255,255,255,0.08)', padding: '2px 6px', borderRadius: 4 }}>developer_api_keys</code> n'existe pas encore dans Supabase.
          </p>
          <p style={{ color: '#64748b', fontSize: '0.82rem' }}>
            Allez dans <strong style={{ color: '#f8fafc' }}>Supabase → SQL Editor</strong> et exécutez le fichier :{' '}
            <code style={{ background: 'rgba(255,255,255,0.08)', padding: '2px 6px', borderRadius: 4 }}>migrations/migration_developer_api.sql</code>
          </p>
        </div>
      </div>
    );
  }

  return (
    <div style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 20 }}>

      {/* En-tête */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ color: '#f8fafc', fontWeight: 700, fontSize: '1.25rem', margin: 0 }}>
            🔑 Clés API Développeurs
          </h2>
          <p style={{ color: '#64748b', fontSize: '0.82rem', marginTop: 4 }}>
            Gérez les accès à l'API Moncolis pour les partenaires e-commerce
          </p>
        </div>
        <button
          onClick={fetchKeys}
          style={{ ...btnStyle('#818cf8'), display: 'flex', alignItems: 'center', gap: 6 }}
        >
          ↻ Actualiser
        </button>
      </div>

      {/* Stats */}
      <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <StatCard label="Total clés" value={stats.total} />
        <StatCard label="En attente" value={stats.pending} accent="#f59e0b" />
        <StatCard label="Actives" value={stats.active} accent="#22c55e" />
        <StatCard label="Sandbox" value={stats.sandbox} accent="#818cf8" />
        <StatCard label="Production" value={stats.production} accent="#f97316" />
      </div>

      {/* Filtres */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <span style={{ color: '#64748b', fontSize: '0.78rem', fontWeight: 600 }}>Filtrer :</span>
        {(['ALL', 'PENDING', 'ACTIVE', 'SUSPENDED', 'REVOKED'] as const).map(s => (
          <button
            key={s}
            onClick={() => setFilterStatus(s)}
            style={{
              ...btnStyle(filterStatus === s ? '#f97316' : '#64748b'),
              background: filterStatus === s ? 'rgba(249,115,22,0.15)' : 'rgba(255,255,255,0.03)',
            }}
          >
            {s === 'ALL' ? 'Tous statuts' : statusLabel[s]}
          </button>
        ))}
        <div style={{ width: 1, height: 20, background: 'rgba(255,255,255,0.1)' }} />
        {(['ALL', 'sandbox', 'production'] as const).map(e => (
          <button
            key={e}
            onClick={() => setFilterEnv(e)}
            style={{
              ...btnStyle(filterEnv === e ? '#818cf8' : '#64748b'),
              background: filterEnv === e ? 'rgba(99,102,241,0.15)' : 'rgba(255,255,255,0.03)',
            }}
          >
            {e === 'ALL' ? 'Tous env.' : e === 'sandbox' ? 'Sandbox' : 'Production'}
          </button>
        ))}
      </div>

      {/* Tableau */}
      {filtered.length === 0 ? (
        <div style={{ ...cardStyle, textAlign: 'center', color: '#64748b', padding: '48px' }}>
          {keys.length === 0
            ? 'Aucune demande de clé API reçue pour l\'instant.'
            : 'Aucune clé ne correspond aux filtres sélectionnés.'}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {filtered.map(key => {
            const isLoading = !!actionLoading[key.id];
            const linkedVendor = vendors.find(v => v.id === key.vendor_id);
            return (
              <div key={key.id} style={{
                ...cardStyle,
                borderLeft: `3px solid ${statusColor[key.status].text}`,
                opacity: isLoading ? 0.7 : 1,
                transition: 'all 0.2s',
              }}>
                {/* Row 1: Header */}
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <span style={{ color: '#f8fafc', fontWeight: 700, fontSize: '1rem' }}>{key.app_name}</span>
                      <Badge color={envColor[key.environment]} text={key.environment === 'sandbox' ? 'Sandbox' : 'Production'} />
                      <Badge color={statusColor[key.status]} text={statusLabel[key.status]} />
                    </div>
                    <div style={{ color: '#64748b', fontSize: '0.75rem', marginTop: 4 }}>
                      {key.platform_type} · {key.contact_name} · {key.contact_email}
                      {key.contact_phone && ` · ${key.contact_phone}`}
                    </div>
                  </div>
                  <div style={{ textAlign: 'right', fontSize: '0.72rem', color: '#475569' }}>
                    <div>Créé le {formatDate(key.created_at)}</div>
                    {key.last_used_at && <div>Dernière utilisation : {formatDate(key.last_used_at)}</div>}
                    <div style={{ marginTop: 4 }}>
                      <span style={{ background: 'rgba(255,255,255,0.06)', padding: '2px 8px', borderRadius: 6, fontFamily: 'monospace', fontSize: '0.78rem', color: '#94a3b8' }}>
                        {key.key_prefix}…
                      </span>
                    </div>
                  </div>
                </div>

                {/* Row 2: Details (grille ordonnée) */}
                <div style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: '10px 16px',
                  marginBottom: 14,
                  padding: '10px 12px',
                  borderRadius: '10px',
                  background: 'rgba(255,255,255,0.02)',
                  border: '1px solid rgba(255,255,255,0.05)',
                  fontSize: '0.78rem',
                  color: '#94a3b8',
                }}>
                  <div>🌐 Site : {key.website_url ? <a href={key.website_url} target="_blank" rel="noopener noreferrer" style={{ color: '#818cf8', textDecoration: 'none' }}>{key.website_url}</a> : '—'}</div>
                  <div>📦 Volume : <strong>{key.monthly_volume || '—'}</strong> colis/mois</div>
                  <div>📊 Requêtes : <strong>{key.requests_count}</strong></div>
                  <div>🏪 Vendeur : {linkedVendor ? <strong style={{ color: '#22c55e' }}>{linkedVendor.business_name}</strong> : 'Non lié'}</div>
                  <div>🔔 Webhook : {key.webhook_url ? <strong style={{ color: '#38bdf8' }}>Configuré</strong> : 'Aucun'}</div>
                </div>

                {/* Row 3: Actions */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                  {isLoading && (
                    <span style={{ color: '#f97316', fontSize: '0.78rem' }}>⏳ En cours…</span>
                  )}

                  {/* APPROVE (clé production en attente) */}
                  {key.status === 'PENDING' && key.environment === 'production' && (
                    <button
                      onClick={() => runAction(key.id, 'APPROVE')}
                      disabled={isLoading}
                      style={btnStyle('#22c55e')}
                    >
                      ✅ Approuver & Activer
                    </button>
                  )}

                  {/* SUSPEND */}
                  {key.status === 'ACTIVE' && (
                    <button
                      onClick={() => runAction(key.id, 'SUSPEND')}
                      disabled={isLoading}
                      style={btnStyle('#f97316')}
                    >
                      ⏸ Suspendre
                    </button>
                  )}

                  {/* ACTIVATE */}
                  {key.status === 'SUSPENDED' && (
                    <button
                      onClick={() => runAction(key.id, 'ACTIVATE')}
                      disabled={isLoading}
                      style={btnStyle('#22c55e')}
                    >
                      ▶ Réactiver
                    </button>
                  )}

                  {/* REVOKE */}
                  {(key.status === 'ACTIVE' || key.status === 'SUSPENDED') && (
                    <button
                      onClick={() => { if (confirm(`Révoquer la clé de "${key.app_name}" ? Cette action est définitive.`)) runAction(key.id, 'REVOKE'); }}
                      disabled={isLoading}
                      style={btnStyle('#ef4444')}
                    >
                      🚫 Révoquer
                    </button>
                  )}

                  {/* REGENERATE */}
                  {key.status !== 'REVOKED' && (
                    <button
                      onClick={() => { if (confirm(`Régénérer la clé de "${key.app_name}" ? L'ancienne clé sera immédiatement invalide.`)) runAction(key.id, 'REGENERATE'); }}
                      disabled={isLoading}
                      style={btnStyle('#818cf8')}
                    >
                      🔄 Régénérer clé
                    </button>
                  )}

                  {/* LINK VENDOR */}
                  <button
                    onClick={() => { setLinkVendorModal(key); setSelectedVendorId(key.vendor_id ?? ''); }}
                    disabled={isLoading}
                    style={btnStyle('#06b6d4')}
                  >
                    🏪 {key.vendor_id ? 'Changer vendeur' : 'Lier vendeur'}
                  </button>

                  {/* DELETE */}
                  <button
                    onClick={() => setDeleteConfirm(key)}
                    disabled={isLoading}
                    style={btnStyle('#ef4444')}
                  >
                    🗑 Supprimer
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* ── Modal : clé brute (affichée une seule fois) ── */}
      {rawKeyModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999,
          backdropFilter: 'blur(8px)',
        }}>
          <div style={{
            background: '#0f172a', border: '1px solid rgba(249,115,22,0.4)',
            borderRadius: '16px', padding: '32px', maxWidth: '540px', width: '90%',
          }}>
            <div style={{ color: '#f97316', fontWeight: 700, fontSize: '1.1rem', marginBottom: 8 }}>
              🔑 Clé API générée — À copier maintenant !
            </div>
            <p style={{ color: '#94a3b8', fontSize: '0.82rem', marginBottom: 20 }}>
              La clé brute de <strong style={{ color: '#f8fafc' }}>{rawKeyModal.appName}</strong> ne sera affichée qu'une seule fois.
              Copiez-la et transmettez-la au développeur.
            </p>
            <div style={{
              background: '#020202', border: '1px solid rgba(255,255,255,0.1)',
              borderRadius: '8px', padding: '14px 16px', fontFamily: 'monospace',
              fontSize: '0.85rem', color: '#22c55e', wordBreak: 'break-all',
              marginBottom: 20, userSelect: 'all',
            }}>
              {rawKeyModal.rawKey}
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={async () => {
                  await navigator.clipboard.writeText(rawKeyModal.rawKey);
                  setCopied(true);
                  setTimeout(() => setCopied(false), 2500);
                }}
                style={{ ...btnStyle('#22c55e'), padding: '10px 20px', fontSize: '0.85rem' }}
              >
                {copied ? '✅ Copié !' : '📋 Copier la clé'}
              </button>
              <button
                onClick={() => setRawKeyModal(null)}
                style={{ ...btnStyle('#64748b'), padding: '10px 20px', fontSize: '0.85rem' }}
              >
                Fermer
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal : confirmation suppression ── */}
      {deleteConfirm && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999,
          backdropFilter: 'blur(8px)',
        }}>
          <div style={{
            background: '#0f172a', border: '1px solid rgba(239,68,68,0.4)',
            borderRadius: '16px', padding: '32px', maxWidth: '480px', width: '90%',
          }}>
            <div style={{ color: '#ef4444', fontWeight: 700, fontSize: '1.1rem', marginBottom: 8 }}>
              🗑 Supprimer la clé API ?
            </div>
            <p style={{ color: '#94a3b8', fontSize: '0.85rem', marginBottom: 24 }}>
              Vous êtes sur le point de supprimer définitivement la clé de{' '}
              <strong style={{ color: '#f8fafc' }}>{deleteConfirm.app_name}</strong>.
              Cette action est irréversible et toutes les intégrations utilisant cette clé cesseront de fonctionner.
            </p>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => handleDelete(deleteConfirm)}
                disabled={!!actionLoading[deleteConfirm.id]}
                style={{ ...btnStyle('#ef4444'), padding: '10px 20px', fontSize: '0.85rem' }}
              >
                {actionLoading[deleteConfirm.id] ? '⏳ Suppression…' : '🗑 Supprimer définitivement'}
              </button>
              <button
                onClick={() => setDeleteConfirm(null)}
                style={{ ...btnStyle('#64748b'), padding: '10px 20px', fontSize: '0.85rem' }}
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Modal : lier un vendeur ── */}
      {linkVendorModal && (
        <div style={{
          position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.85)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999,
          backdropFilter: 'blur(8px)',
        }}>
          <div style={{
            background: '#0f172a', border: '1px solid rgba(6,182,212,0.4)',
            borderRadius: '16px', padding: '32px', maxWidth: '480px', width: '90%',
          }}>
            <div style={{ color: '#06b6d4', fontWeight: 700, fontSize: '1.1rem', marginBottom: 8 }}>
              🏪 Lier un vendeur
            </div>
            <p style={{ color: '#94a3b8', fontSize: '0.85rem', marginBottom: 16 }}>
              Associez un compte vendeur Moncolis à l'application{' '}
              <strong style={{ color: '#f8fafc' }}>{linkVendorModal.app_name}</strong>.
            </p>
            <select
              value={selectedVendorId}
              onChange={e => setSelectedVendorId(e.target.value)}
              style={{
                width: '100%', background: '#020202', color: '#f8fafc',
                border: '1px solid rgba(255,255,255,0.15)', borderRadius: '8px',
                padding: '10px 14px', fontSize: '0.85rem', marginBottom: 20,
              }}
            >
              <option value="">— Aucun vendeur (délier) —</option>
              {vendors.map(v => (
                <option key={v.id} value={v.id}>
                  {v.business_name} ({v.contact_name})
                </option>
              ))}
            </select>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={handleLinkVendor}
                style={{ ...btnStyle('#06b6d4'), padding: '10px 20px', fontSize: '0.85rem' }}
              >
                💾 Enregistrer
              </button>
              <button
                onClick={() => { setLinkVendorModal(null); setSelectedVendorId(''); }}
                style={{ ...btnStyle('#64748b'), padding: '10px 20px', fontSize: '0.85rem' }}
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
