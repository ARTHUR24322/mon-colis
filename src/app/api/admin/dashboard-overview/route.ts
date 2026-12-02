/**
 * GET /api/admin/dashboard-overview?period=24h|7d|30d|12m
 * Retourne les vraies statistiques Mon Colis pour le Dashboard Super Admin :
 *  - KPIs (Revenus/Commissions, Valeur moyenne colis, Commandes)
 *  - Série graphique barres
 *  - Nombre de vendeurs par commune
 *  - Répartition des utilisateurs (Donut)
 *  - Dernières erreurs de paiement
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminSession';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';

export async function GET(request: NextRequest) {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    if (!adminSession && mcSession?.role !== 'superadmin') {
      return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
    }

    const period = request.nextUrl.searchParams.get('period') || '7d';
    const now = new Date();
    const since = new Date(now);
    if (period === '24h') since.setHours(since.getHours() - 24);
    else if (period === '30d') since.setDate(since.getDate() - 30);
    else if (period === '12m') since.setFullYear(since.getFullYear() - 1);
    else since.setDate(since.getDate() - 7);

    const [pkgsRes, profilesRes, dpRes, errorsRes] = await Promise.all([
      supabaseAdmin
        .from('packages')
        .select('id, package_price, delivery_price, status, created_at')
        .gte('created_at', since.toISOString())
        .order('created_at', { ascending: true }),
      supabaseAdmin
        .from('profiles')
        .select('id, role, address'),
      supabaseAdmin
        .from('drop_points')
        .select('id', { count: 'exact', head: true }),
      supabaseAdmin
        .from('notifications')
        .select('id, title, message, created_at')
        .eq('user_id', 'superadmin-master-id')
        .eq('type', 'ERROR')
        .order('created_at', { ascending: false })
        .limit(8),
    ]);

    const pkgs = pkgsRes.data || [];
    const totalOrders = pkgs.length;
    const totalPackageValue = pkgs.reduce((acc, p) => acc + Number(p.package_price || 0), 0);
    const totalDeliveryFees = pkgs.reduce((acc, p) => {
      const dp = Number(p.delivery_price || 0);
      return acc + (dp > 50 ? dp / 2400 : dp);
    }, 0);
    const netIncomeUsd = parseFloat((totalDeliveryFees * 0.15).toFixed(2));
    const avgOrderValueUsd = totalOrders > 0 ? parseFloat((totalPackageValue / totalOrders).toFixed(2)) : 0;

    // Série graphique barres (7 derniers points)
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

    const chartSeries = Array.from(buckets.entries()).map(([label, count]) => ({ label, count }));

    // Vendeurs par commune
    const profiles = profilesRes.data || [];
    const vendors = profiles.filter((p) => p.role === 'vendeur');
    const communeCounts = new Map<string, number>();
    vendors.forEach((v) => {
      const raw = (v.address || 'Non renseignée').trim();
      const parts = raw.split(',').map((s: string) => s.trim()).filter(Boolean);
      const picked = parts.length > 1 ? parts[parts.length - 2] : (parts[0] || 'Non renseignée');
      const name = picked ? picked.charAt(0).toUpperCase() + picked.slice(1) : 'Non renseignée';
      communeCounts.set(name, (communeCounts.get(name) || 0) + 1);
    });

    const totalVendors = vendors.length;
    const vendorsByCommune = Array.from(communeCounts.entries())
      .map(([commune, count]) => ({
        commune,
        count,
        percent: totalVendors > 0 ? Math.round((count / totalVendors) * 100) : 0,
      }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    const agencesCount = profiles.filter((p) => p.role === 'agence').length;
    const livreursCount = profiles.filter((p) => p.role === 'livreur').length;
    const pointsRelaisCount = dpRes.count || 0;

    return NextResponse.json({
      period,
      kpis: {
        netIncomeUsd,
        avgOrderValueUsd,
        totalOrders,
      },
      chartSeries,
      vendorsByCommune,
      userBreakdown: {
        vendeurs: totalVendors,
        agences: agencesCount,
        livreurs: livreursCount,
        pointsRelais: pointsRelaisCount,
        total: totalVendors + agencesCount + livreursCount + pointsRelaisCount,
      },
      paymentErrors: errorsRes.data || [],
    });
  } catch (err) {
    console.error('[GET /api/admin/dashboard-overview]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
