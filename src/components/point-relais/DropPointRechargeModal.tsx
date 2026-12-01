'use client';

import React, { useEffect, useState } from 'react';
import { X, Smartphone, Coins, CheckCircle2, Clock, XCircle, Loader2, ArrowRight } from 'lucide-react';

interface PricingConfig {
  creditPriceUsd: number;
  creditPriceFc: number;
  minRechargeUsd: number;
  minRechargeFc: number;
  creditsPerPackage: number;
}

interface RechargeHistoryItem {
  id: string;
  currency: 'USD' | 'FC';
  amount_paid: number;
  unit_price: number;
  credits_granted: number;
  payment_method: string;
  phone_number: string;
  reference_code: string;
  status: 'PENDING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  created_at: string;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  currentCredits: number | null;
  onSuccess?: (message: string) => void;
}

const OPERATORS = [
  { id: 'mpesa', label: 'M-Pesa', sub: 'Vodacom RDC', color: '#ef4444' },
  { id: 'airtel_money', label: 'Airtel Money', sub: 'Airtel RDC', color: '#dc2626' },
  { id: 'orange_money', label: 'Orange Money', sub: 'Orange RDC', color: '#f97316' },
  { id: 'mtn_momo', label: 'MTN MoMo', sub: 'Mobile Money', color: '#eab308' },
] as const;

const USD_PRESETS = [10, 25, 50, 100];
const FC_PRESETS = [20000, 50000, 100000, 200000];

export default function DropPointRechargeModal({ isOpen, onClose, currentCredits, onSuccess }: Props) {
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [pricing, setPricing] = useState<PricingConfig>({
    creditPriceUsd: 0.5,
    creditPriceFc: 1200,
    minRechargeUsd: 10,
    minRechargeFc: 20000,
    creditsPerPackage: 1,
  });
  const [recharges, setRecharges] = useState<RechargeHistoryItem[]>([]);
  const [currency, setCurrency] = useState<'USD' | 'FC'>('USD');
  const [amount, setAmount] = useState<string>('10');
  const [paymentMethod, setPaymentMethod] = useState<'mpesa' | 'airtel_money' | 'orange_money' | 'mtn_momo'>('mpesa');
  const [phoneNumber, setPhoneNumber] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [paymentUrl, setPaymentUrl] = useState<string | null>(null);
  const [verifyingRef, setVerifyingRef] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    fetch('/api/drop-points/recharge')
      .then((r) => r.json())
      .then((data) => {
        if (data.pricing) {
          setPricing(data.pricing);
          setAmount(String(currency === 'USD' ? data.pricing.minRechargeUsd : data.pricing.minRechargeFc));
        }
        if (Array.isArray(data.recharges)) {
          setRecharges(data.recharges);
        }
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [isOpen]);

  if (!isOpen) return null;

  const numericAmount = parseFloat(amount) || 0;
  const minAllowed = currency === 'USD' ? pricing.minRechargeUsd : pricing.minRechargeFc;
  const unitPrice = currency === 'USD' ? pricing.creditPriceUsd : pricing.creditPriceFc;
  const estimatedCredits = unitPrice > 0 ? Math.floor(numericAmount / unitPrice) : 0;
  const isAmountValid = numericAmount >= minAllowed && estimatedCredits > 0;

  const handleCurrencyChange = (next: 'USD' | 'FC') => {
    setCurrency(next);
    setError(null);
    setAmount(String(next === 'USD' ? pricing.minRechargeUsd : pricing.minRechargeFc));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessMsg(null);

    if (!isAmountValid) {
      setError(
        currency === 'USD'
          ? `Le montant minimum est de ${pricing.minRechargeUsd} $.`
          : `Le montant minimum est de ${pricing.minRechargeFc.toLocaleString('fr-FR')} FC.`
      );
      return;
    }

    if (phoneNumber.trim().length < 8) {
      setError('Veuillez saisir un numéro Mobile Money valide.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/drop-points/recharge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currency,
          amount: numericAmount,
          paymentMethod,
          phoneNumber: phoneNumber.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || 'Erreur lors de la demande de recharge.');
      } else {
        setSuccessMsg(json.message);
        setPaymentUrl(json.paymentUrl || null);
        if (json.recharge) {
          setRecharges((prev) => [json.recharge, ...prev]);
        }
        onSuccess?.(json.message);
      }
    } catch {
      setError('Erreur réseau. Veuillez réessayer.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerify = async (referenceCode: string) => {
    setVerifyingRef(referenceCode);
    setError(null);
    try {
      const res = await fetch('/api/drop-points/recharge/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceCode }),
      });
      const json = await res.json();
      if (json.status === 'COMPLETED') {
        setRecharges((prev) =>
          prev.map((r) => (r.reference_code === referenceCode ? { ...r, status: 'COMPLETED' } : r))
        );
        setSuccessMsg(json.message);
        onSuccess?.(json.message);
      } else if (json.status === 'FAILED') {
        setRecharges((prev) =>
          prev.map((r) => (r.reference_code === referenceCode ? { ...r, status: 'FAILED' } : r))
        );
        setError(json.message);
      } else {
        setError(json.message || 'Paiement encore en attente.');
      }
    } catch {
      setError('Erreur lors de la vérification.');
    } finally {
      setVerifyingRef(null);
    }
  };

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1200,
        background: 'rgba(0, 0, 0, 0.85)', backdropFilter: 'blur(8px)',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      }}
    >
      <div
        style={{
          width: '100%', maxWidth: '480px', maxHeight: '92vh', overflowY: 'auto',
          background: '#0b101b', borderTopLeftRadius: '20px', borderTopRightRadius: '20px',
          border: '1px solid rgba(255,255,255,0.1)', padding: '20px 18px 28px',
          color: '#f8fafc',
        }}
      >
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '16px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
            <div style={{
              width: '38px', height: '38px', borderRadius: '10px',
              background: 'rgba(249,115,22,0.15)', border: '1px solid rgba(249,115,22,0.3)',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Coins size={20} color="#f97316" />
            </div>
            <div>
              <h3 style={{ margin: 0, fontSize: '1.05rem', fontWeight: 800 }}>Recharger mes crédits</h3>
              <p style={{ margin: 0, fontSize: '0.75rem', color: '#94a3b8' }}>
                Solde actuel : <strong style={{ color: '#60a5fa' }}>{currentCredits ?? 0} crédits</strong>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              background: 'rgba(255,255,255,0.06)', border: 'none', borderRadius: '8px',
              padding: '8px', color: '#cbd5e1', cursor: 'pointer',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Tarification info */}
        <div style={{
          padding: '10px 12px', borderRadius: '12px', marginBottom: '14px',
          background: 'rgba(59,130,246,0.08)', border: '1px solid rgba(59,130,246,0.2)',
          fontSize: '0.76rem', color: '#cbd5e1', display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px',
        }}>
          <span>1 crédit = <strong>{pricing.creditPriceUsd} $</strong> / <strong>{pricing.creditPriceFc.toLocaleString('fr-FR')} FC</strong></span>
          <span>1 colis = <strong>{pricing.creditsPerPackage} crédit</strong></span>
        </div>

        {loading ? (
          <div style={{ padding: '2rem', textAlign: 'center', color: '#94a3b8', fontSize: '0.85rem' }}>
            Chargement de la tarification...
          </div>
        ) : (
          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {/* Devise */}
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, marginBottom: '6px' }}>
                1. Devise de paiement
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {(['USD', 'FC'] as const).map((cur) => {
                  const active = currency === cur;
                  const handleVerify = async (referenceCode: string) => {
    setVerifyingRef(referenceCode);
    setError(null);
    try {
      const res = await fetch('/api/drop-points/recharge/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceCode }),
      });
      const json = await res.json();
      if (json.status === 'COMPLETED') {
        setRecharges((prev) =>
          prev.map((r) => (r.reference_code === referenceCode ? { ...r, status: 'COMPLETED' } : r))
        );
        setSuccessMsg(json.message);
        onSuccess?.(json.message);
      } else if (json.status === 'FAILED') {
        setRecharges((prev) =>
          prev.map((r) => (r.reference_code === referenceCode ? { ...r, status: 'FAILED' } : r))
        );
        setError(json.message);
      } else {
        setError(json.message || 'Paiement encore en attente.');
      }
    } catch {
      setError('Erreur lors de la vérification.');
    } finally {
      setVerifyingRef(null);
    }
  };

  return (
                    <button
                      type="button"
                      key={cur}
                      onClick={() => handleCurrencyChange(cur)}
                      style={{
                        padding: '10px', borderRadius: '10px', cursor: 'pointer', fontWeight: 800, fontSize: '0.84rem',
                        background: active ? 'rgba(249,115,22,0.16)' : 'rgba(255,255,255,0.04)',
                        border: `1px solid ${active ? '#f97316' : 'rgba(255,255,255,0.1)'}`,
                        color: active ? '#fb923c' : '#cbd5e1',
                      }}
                    >
                      {cur === 'USD' ? `USD (min ${pricing.minRechargeUsd} $)` : `FC (min ${pricing.minRechargeFc.toLocaleString('fr-FR')} FC)`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Montant */}
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, marginBottom: '6px' }}>
                2. Montant à recharger
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px', marginBottom: '8px' }}>
                {(currency === 'USD' ? USD_PRESETS : FC_PRESETS).map((preset) => (
                  <button
                    type="button"
                    key={preset}
                    onClick={() => setAmount(String(preset))}
                    style={{
                      padding: '8px 4px', borderRadius: '8px', cursor: 'pointer', fontWeight: 700, fontSize: '0.76rem',
                      background: Number(amount) === preset ? 'rgba(59,130,246,0.2)' : 'rgba(255,255,255,0.04)',
                      border: `1px solid ${Number(amount) === preset ? '#3b82f6' : 'rgba(255,255,255,0.08)'}`,
                      color: Number(amount) === preset ? '#93c5fd' : '#cbd5e1',
                    }}
                  >
                    {currency === 'USD' ? `${preset} $` : `${(preset / 1000)}k FC`}
                  </button>
                ))}
              </div>
              <div style={{ position: 'relative' }}>
                <input
                  type="number"
                  step={currency === 'USD' ? '0.5' : '500'}
                  min={minAllowed}
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  style={{
                    width: '100%', padding: '12px 54px 12px 14px', borderRadius: '10px',
                    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)',
                    color: '#fff', fontSize: '1rem', fontWeight: 800, outline: 'none', boxSizing: 'border-box',
                  }}
                />
                <span style={{
                  position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)',
                  fontSize: '0.8rem', fontWeight: 800, color: '#94a3b8',
                }}>
                  {currency}
                </span>
              </div>
              <div style={{
                marginTop: '6px', display: 'flex', justifyContent: 'space-between',
                fontSize: '0.78rem', color: isAmountValid ? '#4ade80' : '#f87171', fontWeight: 700,
              }}>
                <span>Crédits obtenus :</span>
                <span>+{estimatedCredits} crédits</span>
              </div>
            </div>

            {/* Opérateur Mobile Money */}
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, marginBottom: '6px' }}>
                3. Moyen de paiement Mobile Money
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                {OPERATORS.map((op) => {
                  const active = paymentMethod === op.id;
                  const handleVerify = async (referenceCode: string) => {
    setVerifyingRef(referenceCode);
    setError(null);
    try {
      const res = await fetch('/api/drop-points/recharge/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ referenceCode }),
      });
      const json = await res.json();
      if (json.status === 'COMPLETED') {
        setRecharges((prev) =>
          prev.map((r) => (r.reference_code === referenceCode ? { ...r, status: 'COMPLETED' } : r))
        );
        setSuccessMsg(json.message);
        onSuccess?.(json.message);
      } else if (json.status === 'FAILED') {
        setRecharges((prev) =>
          prev.map((r) => (r.reference_code === referenceCode ? { ...r, status: 'FAILED' } : r))
        );
        setError(json.message);
      } else {
        setError(json.message || 'Paiement encore en attente.');
      }
    } catch {
      setError('Erreur lors de la vérification.');
    } finally {
      setVerifyingRef(null);
    }
  };

  return (
                    <button
                      type="button"
                      key={op.id}
                      onClick={() => setPaymentMethod(op.id)}
                      style={{
                        padding: '10px', borderRadius: '10px', cursor: 'pointer', textAlign: 'left',
                        background: active ? 'rgba(249,115,22,0.14)' : 'rgba(255,255,255,0.03)',
                        border: `1px solid ${active ? '#f97316' : 'rgba(255,255,255,0.08)'}`,
                        color: '#f8fafc',
                      }}
                    >
                      <div style={{ fontSize: '0.82rem', fontWeight: 800, color: active ? '#fb923c' : '#fff' }}>
                        {op.label}
                      </div>
                      <div style={{ fontSize: '0.68rem', color: '#94a3b8' }}>{op.sub}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Numéro Mobile Money */}
            <div>
              <label style={{ display: 'block', fontSize: '0.76rem', color: '#94a3b8', fontWeight: 700, marginBottom: '6px' }}>
                4. Numéro Mobile Money qui paie
              </label>
              <div style={{ position: 'relative' }}>
                <Smartphone size={16} color="#94a3b8" style={{ position: 'absolute', left: '12px', top: '50%', transform: 'translateY(-50%)' }} />
                <input
                  type="tel"
                  placeholder="Ex: +243 81 234 56 78"
                  value={phoneNumber}
                  onChange={(e) => setPhoneNumber(e.target.value)}
                  required
                  style={{
                    width: '100%', padding: '12px 12px 12px 38px', borderRadius: '10px',
                    background: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.12)',
                    color: '#fff', fontSize: '0.9rem', outline: 'none', boxSizing: 'border-box',
                  }}
                />
              </div>
            </div>

            {error && (
              <div style={{
                padding: '10px 12px', borderRadius: '10px', background: 'rgba(239,68,68,0.12)',
                border: '1px solid rgba(239,68,68,0.35)', color: '#fca5a5', fontSize: '0.78rem',
              }}>
                {error}
              </div>
            )}

            {successMsg && (
              <div style={{
                padding: '10px 12px', borderRadius: '10px', background: 'rgba(34,197,94,0.12)',
                border: '1px solid rgba(34,197,94,0.35)', color: '#86efac', fontSize: '0.78rem',
              }}>
                <div>{successMsg}</div>
                {paymentUrl && (
                  <a
                    href={paymentUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      marginTop: '8px', display: 'inline-flex', alignItems: 'center', gap: '6px',
                      padding: '8px 12px', borderRadius: '8px', background: '#22c55e', color: '#fff',
                      fontWeight: 800, fontSize: '0.8rem', textDecoration: 'none',
                    }}
                  >
                    Payer maintenant sur CinetPay <ArrowRight size={14} />
                  </a>
                )}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || !isAmountValid}
              style={{
                width: '100%', padding: '13px', borderRadius: '12px', border: 'none',
                background: submitting || !isAmountValid ? 'rgba(249,115,22,0.35)' : '#f97316',
                color: '#fff', fontSize: '0.9rem', fontWeight: 800,
                cursor: submitting || !isAmountValid ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '8px',
              }}
            >
              {submitting ? (
                <><Loader2 size={18} className="animate-spin" /> Envoi en cours...</>
              ) : (
                <>Payer {numericAmount.toLocaleString('fr-FR')} {currency} (+{estimatedCredits} crédits) <ArrowRight size={16} /></>
              )}
            </button>
          </form>
        )}

        {/* Historique récent */}
        {recharges.length > 0 && (
          <div style={{ marginTop: '20px', borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: '14px' }}>
            <div style={{ fontSize: '0.76rem', fontWeight: 800, color: '#94a3b8', marginBottom: '8px' }}>
              Dernières demandes de recharge
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {recharges.slice(0, 5).map((r) => (
                <div
                  key={r.id}
                  style={{
                    padding: '8px 10px', borderRadius: '10px', background: 'rgba(255,255,255,0.03)',
                    border: '1px solid rgba(255,255,255,0.06)',
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between', fontSize: '0.75rem',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, color: '#fff' }}>
                      +{r.credits_granted} crédits ({r.amount_paid} {r.currency})
                    </div>
                    <div style={{ fontSize: '0.68rem', color: '#64748b' }}>
                      {r.reference_code} • {r.payment_method.toUpperCase()}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                    {r.status === 'PENDING' && (
                      <button
                        type="button"
                        onClick={() => handleVerify(r.reference_code)}
                        disabled={verifyingRef === r.reference_code}
                        style={{
                          padding: '4px 8px', borderRadius: '6px', border: '1px solid rgba(249,115,22,0.4)',
                          background: 'rgba(249,115,22,0.14)', color: '#fb923c',
                          fontSize: '0.68rem', fontWeight: 700, cursor: 'pointer',
                        }}
                      >
                        {verifyingRef === r.reference_code ? '...' : 'Vérifier'}
                      </button>
                    )}
                    <span style={{
                      display: 'flex', alignItems: 'center', gap: '4px', fontWeight: 700, fontSize: '0.7rem',
                      color: r.status === 'COMPLETED' ? '#4ade80' : r.status === 'PENDING' ? '#fb923c' : '#f87171',
                    }}>
                      {r.status === 'COMPLETED' && <><CheckCircle2 size={13} /> Confirmé</>}
                      {r.status === 'PENDING' && <><Clock size={13} /> En attente</>}
                      {(r.status === 'FAILED' || r.status === 'CANCELLED') && <><XCircle size={13} /> Échoué</>}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
