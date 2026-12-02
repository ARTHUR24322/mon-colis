/**
 * GET /api/agence/analytics?period=24h|7d|30d|12m
 * Statistiques de l'agence connectée :
 *  - KPIs (colis reçus, livrés, revenus livraison, dette commission)
 *  - Activité par jour (série graphique barres)
 *  - Clients par commune (classés de la commune la plus active à la moins active)
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Accès réservé aux agences.' }, { status: 403 });
    }
    const agencyId = session.agencyId || session.userId;

    const period = request.nextUrl.searchParams.get('period') || '7d';
    const now = new Date();
    const since = new Date(now);
    if (period === '24h') since.setHours(since.getHours() - 24);
    else if (period === '30d') since.setDate(since.getDate() - 30);
    else if (period === '12m') since.setFullYear(since.getFullYear() - 1);
    else since.setDate(since.getDate() - 7);

    const [pkgsRes, agRes] = await Promise.all([
      supabaseAdmin
        .from('packages')
        .select('id, client_commune, delivery_price, status, created_at')
        .eq('agency_id', agencyId)
        .gte('created_at', since.toISOString())
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('agencies')
        .select('commission_debt_usd, commission_cap_usd')
        .eq('id', agencyId)
        .maybeSingle(),
    ]);

    const pkgs = pkgsRes.data || [];
    const totalPackages = pkgs.length;
    const deliveredPackages = pkgs.filter((p) => p.status === 'DELIVERED').length;
    const revenueUsd = parseFloat(
      pkgs
        .filter((p) => p.status === 'DELIVERED')
        .reduce((acc, p) => {
          const dp = Number(p.delivery_price || 0);
          return acc + (dp > 50 ? dp / 2400 : dp);
        }, 0)
        .toFixed(2)
    );

    // Activité par jour
    const buckets = new Map<string, number>();
    const numBuckets = period === '24h' ? 6 : period === '12m' ? 6 : 7;
    for (let i = numBuckets - 1; i >= 0; i--) {
      const d = new Date(now);
      if (period === '24h') d.setHours(d.getHours() - i * 4);
      else if (period === '12m') d.setMonth(d.getMonth() - i);
      else d.setDate(d.getDate() - i);

      const label =
        period === '24h'
          ? `${d.getHours()}h`
          : period === '12m'
          ? d.toLocaleDateString('fr-FR', { month: 'short' })
          : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
      if (!buckets.has(label)) buckets.set(label, 0);
    }

    pkgs.forEach((p) => {
      const d = new Date(p.created_at);
      const label =
        period === '24h'
          ? `${Math.floor(d.getHours() / 4) * 4}h`
          : period === '12m'
          ? d.toLocaleDateString('fr-FR', { month: 'short' })
          : d.toLocaleDateString('fr-FR', { day: '2-digit', month: 'short' });
      if (buckets.has(label)) {
        buckets.set(label, (buckets.get(label) || 0) + 1);
      }
    });

    const dailyActivity = Array.from(buckets.entries()).map(([label, count]) => ({ label, count }));

    // Clients par commune
    const communeCounts = new Map<string, number>();
    pkgs.forEach((p) => {
      const raw = (p.client_commune || 'Non précisée').trim();
      const name = raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : 'Non précisée';
      communeCounts.set(name, (communeCounts.get(name) || 0) + 1);
    });

    const clientsByCommune = Array.from(communeCounts.entries())
      .map(([commune, count]) => ({
        commune,
        count,
        percent: totalPackages > 0 ? Math.round((count / totalPackages) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    return NextResponse.json({
      period,
      kpis: {
        totalPackages,
        deliveredPackages,
        revenueUsd,
        topCommune: clientsByCommune[0]?.commune || '—',
        topCommuneCount: clientsByCommune[0]?.count || 0,
        commissionDebtUsd: Number(agRes.data?.commission_debt_usd ?? 0),
        commissionCapUsd: Number(agRes.data?.commission_cap_usd ?? 50),
      },
      dailyActivity,
      clientsByCommune,
    });
  } catch (err) {
    console.error('[GET /api/agence/analytics]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
