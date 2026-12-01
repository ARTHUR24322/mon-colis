'use client';

import React, { useEffect, useState } from 'react';
import { Coins, Save, CheckCircle2, XCircle, Clock, RefreshCw } from 'lucide-react';

interface PendingRecharge {
  id: string;
  drop_point_id: string;
  agent_name: string | null;
  currency: 'USD' | 'FC';
  amount_paid: number;
  credits_granted: number;
  payment_method: string;
  phone_number: string;
  reference_code: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  created_at: string;
  drop_point?: { id: string; name: string; code: string; commune: string; credits: number } | null;
}

interface Props {
  onCreditsUpdated?: (dropPointId: string, newCredits: number) => void;
  onToast?: (msg: string) => void;
}

export default function AdminCreditPricingPanel({ onCreditsUpdated, onToast }: Props) {
  const [creditPriceUsd, setCreditPriceUsd] = useState('0.5');
  const [creditPriceFc, setCreditPriceFc] = useState('1200');
  const [minRechargeUsd, setMinRechargeUsd] = useState('10');
  const [minRechargeFc, setMinRechargeFc] = useState('20000');
  const [creditsPerPackage, setCreditsPerPackage] = useState('1');
  const [exchangeRate, setExchangeRate] = useState(2400);
  const [saving, setSaving] = useState(false);

  const [recharges, setRecharges] = useState<PendingRecharge[]>([]);
  const [loadingRecharges, setLoadingRecharges] = useState(false);
  const [processingId, setProcessingId] = useState<string | null>(null);

  const loadAll = async () => {
    setLoadingRecharges(true);
    try {
      const [pRes, rRes] = await Promise.all([
        fetch('/api/admin/credit-pricing'),
        fetch('/api/admin/drop-points/recharges'),
      ]);
      if (pRes.ok) {
        const p = await pRes.json();
        setCreditPriceUsd(String(p.creditPriceUsd ?? 0.5));
        setCreditPriceFc(String(p.creditPriceFc ?? 1200));
        setMinRechargeUsd(String(p.minRechargeUsd ?? 10));
        setMinRechargeFc(String(p.minRechargeFc ?? 20000));
        setCreditsPerPackage(String(p.creditsPerPackage ?? 1));
        setExchangeRate(Number(p.exchangeRate ?? 2400));
      }
      if (rRes.ok) {
        const r = await rRes.json();
        setRecharges(r.recharges || []);
      }
    } catch { /* ignore */ } finally {
      setLoadingRecharges(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleSavePricing = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/credit-pricing', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          creditPriceUsd: parseFloat(creditPriceUsd),
          creditPriceFc: parseFloat(creditPriceFc),
          minRechargeUsd: parseFloat(minRechargeUsd),
          minRechargeFc: parseFloat(minRechargeFc),
          creditsPerPackage: parseInt(creditsPerPackage, 10),
        }),
      });
      const json = await res.json();
      if (res.ok) {
        onToast?.('Tarification des crédits enregistrée.');
      } else {
        onToast?.(json.error || 'Erreur sauvegarde tarification.');
      }
    } catch {
      onToast?.('Erreur réseau.');
    } finally {
      setSaving(false);
    }
  };

  const handleAction = async (rechargeId: string, action: 'confirm' | 'reject') => {
    setProcessingId(rechargeId);
    try {
      const res = await fetch('/api/admin/drop-points/recharges', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ rechargeId, action }),
      });
      const json = await res.json();
      if (res.ok) {
        setRecharges((prev) =>
          prev.map((r) =>
            r.id === rechargeId
              ? { ...r, status: action === 'confirm' ? 'COMPLETED' : 'FAILED' }
              : r
          )
        );
        if (action === 'confirm' && typeof json.newCredits === 'number') {
          const item = recharges.find((r) => r.id === rechargeId);
          if (item) onCreditsUpdated?.(item.drop_point_id, json.newCredits);
        }
        onToast?.(json.message);
      } else {
        onToast?.(json.error || 'Erreur lors du traitement.');
      }
    } catch {
      onToast?.('Erreur réseau.');
    } finally {
      setProcessingId(null);
    }
  };

  const pendingCount = recharges.filter((r) => r.status === 'PENDING').length;

  const usdVal = parseFloat(creditPriceUsd) || 0;
  const fcVal = parseFloat(creditPriceFc) || 0;
  const minUsdVal = parseFloat(minRechargeUsd) || 10;
  const minFcVal = parseFloat(minRechargeFc) || 20000;
  const perPkg = parseInt(creditsPerPackage, 10) || 1;
  const creditsForMinUsd = usdVal > 0 ? Math.floor(minUsdVal / usdVal) : 0;
  const creditsForMinFc = fcVal > 0 ? Math.floor(minFcVal / fcVal) : 0;

  const handleUsdPriceChange = (val: string) => {
    setCreditPriceUsd(val);
    const num = parseFloat(val);
    if (!Number.isNaN(num) && num > 0) {
      setCreditPriceFc(String(Math.round(num * exchangeRate)));
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
      {/* Bloc 1 : Tarification des crédits */}
      <form
        onSubmit={handleSavePricing}
        style={{
          background: 'linear-gradient(135deg, rgba(249,115,22,0.06), rgba(15,23,42,0.7))',
          border: '1px solid rgba(249,115,22,0.22)',
          borderRadius: '16px',
          padding: '1.35rem',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem', flexWrap: 'wrap', gap: '0.5rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem' }}>
            <div style={{
              width: '34px', height: '34px', borderRadius: '10px',
              background: 'rgba(249,115,22,0.16)', display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Coins size={18} color="#f97316" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1rem', fontWeight: 800, color: '#fff' }}>
                Tarification des Crédits Points Relais
              </h3>
              <p style={{ margin: 0, fontSize: '0.73rem', color: '#94a3b8' }}>
                Taux de change actif : 1 $ = {exchangeRate.toLocaleString('fr-FR')} FC
              </p>
            </div>
          </div>

          {/* Presets rapides */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 700 }}>Tarifs rapides :</span>
            {[0.25, 0.5, 1].map((preset) => (
              <button
                type="button"
                key={preset}
                onClick={() => handleUsdPriceChange(String(preset))}
                style={{
                  padding: '4px 10px', borderRadius: '999px', cursor: 'pointer', fontSize: '0.72rem', fontWeight: 800,
                  background: usdVal === preset ? '#f97316' : 'rgba(255,255,255,0.06)',
                  border: '1px solid rgba(255,255,255,0.1)',
                  color: '#fff',
                }}
              >
                {preset} $ / crédit
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: '0.75rem' }}>
          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', color: '#cbd5e1', fontWeight: 700, marginBottom: '4px' }}>
              Valeur 1 crédit (USD)
            </label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              value={creditPriceUsd}
              onChange={(e) => handleUsdPriceChange(e.target.value)}
              style={{
                width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px',
                background: 'rgba(15,23,42,0.8)', border: '1px solid rgba(255,255,255,0.12)',
                color: '#fff', fontSize: '0.9rem', fontWeight: 800, boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', color: '#94a3b8', marginBottom: '4px' }}>
              Valeur 1 crédit (FC)
            </label>
            <input
              type="number"
              step="50"
              min="10"
              value={creditPriceFc}
              onChange={(e) => setCreditPriceFc(e.target.value)}
              style={{
                width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px',
                background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                color: '#fff', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', color: '#94a3b8', marginBottom: '4px' }}>
              Minimum recharge (USD)
            </label>
            <input
              type="number"
              step="1"
              min="10"
              value={minRechargeUsd}
              onChange={(e) => setMinRechargeUsd(e.target.value)}
              style={{
                width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px',
                background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                color: '#fff', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', color: '#94a3b8', marginBottom: '4px' }}>
              Minimum recharge (FC)
            </label>
            <input
              type="number"
              step="1000"
              min="20000"
              value={minRechargeFc}
              onChange={(e) => setMinRechargeFc(e.target.value)}
              style={{
                width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px',
                background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                color: '#fff', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box',
              }}
            />
          </div>

          <div>
            <label style={{ display: 'block', fontSize: '0.72rem', color: '#94a3b8', marginBottom: '4px' }}>
              Crédits par colis reçu
            </label>
            <input
              type="number"
              step="1"
              min="1"
              value={creditsPerPackage}
              onChange={(e) => setCreditsPerPackage(e.target.value)}
              style={{
                width: '100%', padding: '0.55rem 0.75rem', borderRadius: '8px',
                background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)',
                color: '#fff', fontSize: '0.88rem', fontWeight: 700, boxSizing: 'border-box',
              }}
            />
          </div>
        </div>

        {/* Aperçu en direct */}
        <div style={{
          marginTop: '0.9rem', padding: '0.7rem 0.9rem', borderRadius: '10px',
          background: 'rgba(34,197,94,0.08)', border: '1px solid rgba(34,197,94,0.2)',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem',
          fontSize: '0.76rem', color: '#cbd5e1',
        }}>
          <div>
            Aperçu : Pour <strong style={{ color: '#fff' }}>{minUsdVal} $</strong> → <strong style={{ color: '#4ade80' }}>{creditsForMinUsd} crédits</strong>
            {' '}• Pour <strong style={{ color: '#fff' }}>{minFcVal.toLocaleString('fr-FR')} FC</strong> → <strong style={{ color: '#4ade80' }}>{creditsForMinFc} crédits</strong>
            {' '}• Coût/colis : <strong style={{ color: '#fb923c' }}>{(usdVal * perPkg).toFixed(2)} $</strong>
          </div>
          <button
            type="submit"
            disabled={saving}
            style={{
              padding: '0.55rem 1.15rem', borderRadius: '8px', border: 'none',
              background: '#f97316', color: '#fff', fontSize: '0.8rem', fontWeight: 800,
              cursor: saving ? 'not-allowed' : 'pointer',
              display: 'flex', alignItems: 'center', gap: '6px',
            }}
          >
            <Save size={15} /> {saving ? 'Enregistrement...' : 'Enregistrer la tarification'}
          </button>
        </div>
      </form>

      {/* Bloc 2 : Recharges Mobile Money des Points Relais */}
      {recharges.length > 0 && (
        <div
          style={{
            background: 'rgba(255,255,255,0.03)',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: '14px',
            padding: '1.15rem',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '0.75rem' }}>
            <div style={{ fontSize: '0.88rem', fontWeight: 800 }}>
              Recharges Mobile Money Points Relais{' '}
              {pendingCount > 0 && (
                <span style={{
                  marginLeft: '6px', padding: '2px 8px', borderRadius: '999px',
                  background: 'rgba(249,115,22,0.2)', color: '#fb923c', fontSize: '0.72rem',
                }}>
                  {pendingCount} en attente
                </span>
              )}
            </div>
            <button
              onClick={loadAll}
              disabled={loadingRecharges}
              style={{
                background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: '8px',
                padding: '6px 10px', color: '#cbd5e1', fontSize: '0.74rem', cursor: 'pointer',
                display: 'flex', alignItems: 'center', gap: '4px',
              }}
            >
              <RefreshCw size={13} /> Actualiser
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {recharges.slice(0, 10).map((r) => (
              <div
                key={r.id}
                style={{
                  padding: '0.75rem 0.9rem', borderRadius: '10px',
                  background: 'rgba(255,255,255,0.025)', border: '1px solid rgba(255,255,255,0.06)',
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem',
                }}
              >
                <div>
                  <div style={{ fontSize: '0.84rem', fontWeight: 800, color: '#fff' }}>
                    {r.drop_point?.name || r.drop_point_id} — +{r.credits_granted} crédits ({r.amount_paid} {r.currency})
                  </div>
                  <div style={{ fontSize: '0.72rem', color: '#94a3b8' }}>
                    Réf: <strong>{r.reference_code}</strong> • {r.payment_method.toUpperCase()} ({r.phone_number}) • Agent: {r.agent_name || '—'}
                  </div>
                </div>

                {r.status === 'PENDING' ? (
                  <div style={{ display: 'flex', gap: '6px' }}>
                    <button
                      onClick={() => handleAction(r.id, 'confirm')}
                      disabled={processingId === r.id}
                      style={{
                        padding: '6px 12px', borderRadius: '8px', border: 'none',
                        background: 'rgba(34,197,94,0.18)', color: '#4ade80',
                        fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', gap: '4px',
                      }}
                    >
                      <CheckCircle2 size={14} /> Confirmer paiement
                    </button>
                    <button
                      onClick={() => handleAction(r.id, 'reject')}
                      disabled={processingId === r.id}
                      style={{
                        padding: '6px 12px', borderRadius: '8px', border: 'none',
                        background: 'rgba(239,68,68,0.15)', color: '#f87171',
                        fontSize: '0.76rem', fontWeight: 700, cursor: 'pointer',
                        display: 'flex', alignItems: 'center', gap: '4px',
                      }}
                    >
                      <XCircle size={14} /> Refuser
                    </button>
                  </div>
                ) : (
                  <span style={{
                    display: 'flex', alignItems: 'center', gap: '4px', fontSize: '0.74rem', fontWeight: 700,
                    color: r.status === 'COMPLETED' ? '#4ade80' : '#f87171',
                  }}>
                    {r.status === 'COMPLETED' ? <><CheckCircle2 size={14} /> Crédité</> : <><XCircle size={14} /> {r.status}</>}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
