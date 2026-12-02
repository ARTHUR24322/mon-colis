'use client';

import React, { useEffect, useState } from 'react';
import { DollarSign, Activity, Package, MapPin, AlertTriangle, Users, RefreshCw } from 'lucide-react';

interface OverviewData {
  period: string;
  kpis: {
    netIncomeUsd: number;
    avgOrderValueUsd: number;
    totalOrders: number;
  };
  chartSeries: { label: string; count: number }[];
  vendorsByCommune: { commune: string; count: number; percent: number }[];
  userBreakdown: {
    vendeurs: number;
    agences: number;
    livreurs: number;
    pointsRelais: number;
    total: number;
  };
  paymentErrors: { id: string; title: string; message: string; created_at: string }[];
}

interface Props {
  isLight: boolean;
}

const PERIODS = [
  { id: '24h', label: '24 heures' },
  { id: '7d', label: '7 jours' },
  { id: '30d', label: '30 jours' },
  { id: '12m', label: '12 mois' },
];

export default function AdminOverviewDashboard({ isLight }: Props) {
  const [period, setPeriod] = useState('7d');
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (p: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/admin/dashboard-overview?period=${p}`);
      if (res.ok) {
        const json = await res.json();
        setData(json);
      }
    } catch { /* ignore */ } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(period);
  }, [period]);

  const cardBg = isLight ? '#ffffff' : 'rgba(255,255,255,0.03)';
  const cardBorder = isLight ? '1px solid #e2e8f0' : '1px solid rgba(255,255,255,0.08)';
  const textPrimary = isLight ? '#0f172a' : '#f8fafc';
  const textMuted = isLight ? '#64748b' : '#94a3b8';

  const maxBar = Math.max(1, ...(data?.chartSeries.map((c) => c.count) || [1]));
  const totalUsers = Math.max(1, data?.userBreakdown.total || 1);
  const vPct = Math.round(((data?.userBreakdown.vendeurs || 0) / totalUsers) * 100);
  const aPct = Math.round(((data?.userBreakdown.agences || 0) / totalUsers) * 100);
  const lPct = Math.round(((data?.userBreakdown.livreurs || 0) / totalUsers) * 100);
  const dpPct = Math.max(0, 100 - vPct - aPct - lPct);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1.25rem' }}>
      {/* Barre de période */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.75rem' }}>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {PERIODS.map((p) => {
            const active = period === p.id;
            return (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                style={{
                  padding: '0.45rem 0.9rem',
                  borderRadius: '10px',
                  border: active ? 'none' : cardBorder,
                  background: active ? '#f97316' : cardBg,
                  color: active ? '#fff' : textMuted,
                  fontSize: '0.8rem',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <button
          onClick={() => load(period)}
          style={{
            padding: '0.45rem 0.85rem',
            borderRadius: '10px',
            border: cardBorder,
            background: cardBg,
            color: textMuted,
            fontSize: '0.78rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
          }}
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {/* 3 KPIs principaux */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: '1rem' }}>
        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: textMuted, fontSize: '0.8rem', fontWeight: 700 }}>
            <DollarSign size={16} color="#22c55e" /> Commissions Mon Colis (15%)
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 900, color: textPrimary, marginTop: '0.5rem' }}>
            ${(data?.kpis.netIncomeUsd ?? 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: textMuted, fontSize: '0.8rem', fontWeight: 700 }}>
            <Activity size={16} color="#3b82f6" /> Valeur moyenne / colis
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 900, color: textPrimary, marginTop: '0.5rem' }}>
            ${(data?.kpis.avgOrderValueUsd ?? 0).toLocaleString('fr-FR', { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', color: textMuted, fontSize: '0.8rem', fontWeight: 700 }}>
            <Package size={16} color="#f97316" /> Commandes (Colis)
          </div>
          <div style={{ fontSize: '1.75rem', fontWeight: 900, color: textPrimary, marginTop: '0.5rem' }}>
            {(data?.kpis.totalOrders ?? 0).toLocaleString('fr-FR')}
          </div>
        </div>
      </div>

      {/* Grille principale : Graphique barres + Vendeurs par commune */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
        {/* Graphique en barres */}
        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ fontSize: '0.92rem', fontWeight: 800, color: textPrimary, marginBottom: '1rem' }}>
            Activité des colis
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.6rem', height: '170px', paddingTop: '1rem' }}>
            {(data?.chartSeries || []).map((bar, idx) => {
              const hPct = Math.max(8, Math.round((bar.count / maxBar) * 100));
              const isPeak = bar.count === maxBar && bar.count > 0;
              return (
                <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '6px' }}>
                  <span style={{ fontSize: '0.7rem', fontWeight: 800, color: isPeak ? '#6366f1' : textMuted }}>
                    {bar.count}
                  </span>
                  <div
                    style={{
                      width: '100%',
                      maxWidth: '34px',
                      height: `${hPct}%`,
                      borderRadius: '10px',
                      background: isPeak ? '#6366f1' : '#38bdf8',
                      transition: 'height 0.3s ease',
                    }}
                  />
                  <span style={{ fontSize: '0.68rem', color: textMuted, whiteSpace: 'nowrap' }}>{bar.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Vendeurs par commune */}
        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.92rem', fontWeight: 800, color: textPrimary, marginBottom: '1rem' }}>
            <MapPin size={16} color="#f97316" /> Vendeurs par commune
          </div>
          {(data?.vendorsByCommune || []).length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: textMuted }}>Aucun vendeur enregistré.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.65rem' }}>
              {(data?.vendorsByCommune || []).map((item) => (
                <div key={item.commune}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.8rem', fontWeight: 700, color: textPrimary, marginBottom: '4px' }}>
                    <span>{item.commune}</span>
                    <span style={{ color: '#f97316' }}>{item.count} ({item.percent}%)</span>
                  </div>
                  <div style={{ height: '7px', borderRadius: '999px', background: isLight ? '#e2e8f0' : 'rgba(255,255,255,0.08)', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.max(4, item.percent)}%`, height: '100%', background: '#f97316', borderRadius: '999px' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Grille inférieure : Répartition Utilisateurs (Donut) + Erreurs Paiement Super Admin */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: '1rem' }}>
        {/* Donut utilisateurs */}
        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.92rem', fontWeight: 800, color: textPrimary, marginBottom: '1rem' }}>
            <Users size={16} color="#38bdf8" /> Utilisateurs : {data?.userBreakdown.total ?? 0}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '1.5rem', flexWrap: 'wrap' }}>
            <div
              style={{
                width: '120px',
                height: '120px',
                borderRadius: '50%',
                background: `conic-gradient(#f97316 0% ${vPct}%, #38bdf8 ${vPct}% ${vPct + aPct}%, #22c55e ${vPct + aPct}% ${vPct + aPct + lPct}%, #a855f7 ${vPct + aPct + lPct}% 100%)`,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <div
                style={{
                  width: '74px',
                  height: '74px',
                  borderRadius: '50%',
                  background: isLight ? '#ffffff' : '#0b0f17',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 900,
                  fontSize: '0.95rem',
                  color: textPrimary,
                }}
              >
                {data?.userBreakdown.total ?? 0}
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.8rem', color: textPrimary }}>
              <div><span style={{ color: '#f97316', fontWeight: 900 }}>●</span> Vendeurs : <strong>{data?.userBreakdown.vendeurs ?? 0}</strong> ({vPct}%)</div>
              <div><span style={{ color: '#38bdf8', fontWeight: 900 }}>●</span> Agences : <strong>{data?.userBreakdown.agences ?? 0}</strong> ({aPct}%)</div>
              <div><span style={{ color: '#22c55e', fontWeight: 900 }}>●</span> Livreurs : <strong>{data?.userBreakdown.livreurs ?? 0}</strong> ({lPct}%)</div>
              <div><span style={{ color: '#a855f7', fontWeight: 900 }}>●</span> Points Relais : <strong>{data?.userBreakdown.pointsRelais ?? 0}</strong> ({dpPct}%)</div>
            </div>
          </div>
        </div>

        {/* Journal des erreurs de paiement (Super Admin uniquement) */}
        <div style={{ background: cardBg, border: cardBorder, borderRadius: '16px', padding: '1.25rem' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '0.92rem', fontWeight: 800, color: textPrimary, marginBottom: '0.85rem' }}>
            <AlertTriangle size={16} color="#ef4444" /> Erreurs de paiement récentes
          </div>
          {(data?.paymentErrors || []).length === 0 ? (
            <div style={{ fontSize: '0.82rem', color: textMuted }}>Aucune erreur de paiement signalée.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '180px', overflowY: 'auto' }}>
              {(data?.paymentErrors || []).map((err) => (
                <div
                  key={err.id}
                  style={{
                    padding: '0.6rem 0.75rem',
                    borderRadius: '10px',
                    background: 'rgba(239,68,68,0.08)',
                    border: '1px solid rgba(239,68,68,0.25)',
                    fontSize: '0.75rem',
                  }}
                >
                  <div style={{ fontWeight: 800, color: '#ef4444' }}>{err.title}</div>
                  <div style={{ color: textPrimary, marginTop: '2px' }}>{err.message}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
