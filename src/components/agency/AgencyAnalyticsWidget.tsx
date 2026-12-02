'use client';

import React, { useEffect, useState } from 'react';
import { Package, CheckCircle2, MapPin, TrendingUp, RefreshCw } from 'lucide-react';

interface AnalyticsData {
  kpis: {
    totalPackages: number;
    deliveredPackages: number;
    revenueUsd: number;
    topCommune: string;
    topCommuneCount: number;
    commissionDebtUsd: number;
    commissionCapUsd: number;
  };
  dailyActivity: { label: string; count: number }[];
  clientsByCommune: { commune: string; count: number; percent: number }[];
}

const PERIODS = [
  { id: '24h', label: '24h' },
  { id: '7d', label: '7 jours' },
  { id: '30d', label: '30 jours' },
  { id: '12m', label: '12 mois' },
];

export default function AgencyAnalyticsWidget() {
  const [period, setPeriod] = useState('7d');
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [loading, setLoading] = useState(true);

  const load = async (p: string) => {
    setLoading(true);
    try {
      const res = await fetch(`/api/agence/analytics?period=${p}`);
      if (res.ok) {
        setData(await res.json());
      }
    } catch { /* ignore */ } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load(period);
  }, [period]);

  const maxBar = Math.max(1, ...(data?.dailyActivity.map((b) => b.count) || [1]));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '1rem', marginBottom: '1.5rem' }}>
      {/* Filtres période */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '0.5rem' }}>
        <div style={{ display: 'flex', gap: '0.4rem', flexWrap: 'wrap' }}>
          {PERIODS.map((p) => {
            const active = period === p.id;
            return (
              <button
                key={p.id}
                onClick={() => setPeriod(p.id)}
                style={{
                  padding: '0.4rem 0.85rem',
                  borderRadius: '10px',
                  border: active ? 'none' : '1px solid rgba(148,163,184,0.25)',
                  background: active ? '#f97316' : 'transparent',
                  color: active ? '#fff' : '#64748b',
                  fontSize: '0.78rem',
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
            padding: '0.4rem 0.8rem',
            borderRadius: '10px',
            border: '1px solid rgba(148,163,184,0.25)',
            background: 'transparent',
            color: '#64748b',
            fontSize: '0.75rem',
            fontWeight: 700,
            cursor: 'pointer',
            display: 'flex',
            alignItems: 'center',
            gap: '5px',
          }}
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Actualiser
        </button>
      </div>

      {/* 3 KPIs rapides */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: '0.85rem' }}>
        <div style={{ padding: '1rem', borderRadius: '14px', border: '1px solid rgba(148,163,184,0.2)', background: 'rgba(255,255,255,0.03)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>
            <Package size={15} color="#f97316" /> Colis reçus
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, marginTop: '0.35rem' }}>
            {data?.kpis.totalPackages ?? 0}
          </div>
        </div>

        <div style={{ padding: '1rem', borderRadius: '14px', border: '1px solid rgba(148,163,184,0.2)', background: 'rgba(255,255,255,0.03)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#64748b', fontWeight: 700 }}>
            <CheckCircle2 size={15} color="#22c55e" /> Colis livrés
          </div>
          <div style={{ fontSize: '1.5rem', fontWeight: 900, marginTop: '0.35rem' }}>
            {data?.kpis.deliveredPackages ?? 0}
          </div>
        </div>

        <div style={{ padding: '1rem', borderRadius: '14px', border: '1px solid rgba(249,115,22,0.3)', background: 'rgba(249,115,22,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.75rem', color: '#f97316', fontWeight: 700 }}>
            <MapPin size={15} color="#f97316" /> Top commune clients
          </div>
          <div style={{ fontSize: '1.25rem', fontWeight: 900, marginTop: '0.35rem' }}>
            {data?.kpis.topCommune || '—'}
          </div>
          <div style={{ fontSize: '0.72rem', color: '#64748b' }}>
            {data?.kpis.topCommuneCount ?? 0} client(s) sur la période
          </div>
        </div>
      </div>

      {/* Activité par jour + Clients par commune */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: '1rem' }}>
        {/* Activité par jour */}
        <div style={{ padding: '1.15rem', borderRadius: '14px', border: '1px solid rgba(148,163,184,0.2)', background: 'rgba(255,255,255,0.03)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', fontWeight: 800, marginBottom: '0.9rem' }}>
            <TrendingUp size={16} color="#38bdf8" /> Activité par jour
          </div>
          <div style={{ display: 'flex', alignItems: 'flex-end', gap: '0.5rem', height: '150px', paddingTop: '0.75rem' }}>
            {(data?.dailyActivity || []).map((bar, idx) => {
              const hPct = Math.max(8, Math.round((bar.count / maxBar) * 100));
              const isPeak = bar.count === maxBar && bar.count > 0;
              return (
                <div key={idx} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', height: '100%', justifyContent: 'flex-end', gap: '4px' }}>
                  <span style={{ fontSize: '0.68rem', fontWeight: 800, color: isPeak ? '#f97316' : '#64748b' }}>{bar.count}</span>
                  <div style={{
                    width: '100%', maxWidth: '30px', height: `${hPct}%`,
                    borderRadius: '8px', background: isPeak ? '#f97316' : '#38bdf8',
                  }} />
                  <span style={{ fontSize: '0.66rem', color: '#64748b', whiteSpace: 'nowrap' }}>{bar.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Clients par commune */}
        <div style={{ padding: '1.15rem', borderRadius: '14px', border: '1px solid rgba(148,163,184,0.2)', background: 'rgba(255,255,255,0.03)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.88rem', fontWeight: 800, marginBottom: '0.9rem' }}>
            <MapPin size={16} color="#f97316" /> Clients par commune
          </div>
          {(data?.clientsByCommune || []).length === 0 ? (
            <div style={{ fontSize: '0.8rem', color: '#64748b' }}>Aucune commande sur cette période.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              {(data?.clientsByCommune || []).map((item, idx) => (
                <div key={item.commune}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.78rem', fontWeight: 700, marginBottom: '3px' }}>
                    <span>{idx === 0 ? `🏆 ${item.commune}` : item.commune}</span>
                    <span style={{ color: '#f97316' }}>{item.count} ({item.percent}%)</span>
                  </div>
                  <div style={{ height: '6px', borderRadius: '999px', background: 'rgba(148,163,184,0.2)', overflow: 'hidden' }}>
                    <div style={{ width: `${Math.max(4, item.percent)}%`, height: '100%', background: idx === 0 ? '#f97316' : '#38bdf8', borderRadius: '999px' }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
