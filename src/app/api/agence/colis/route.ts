/**
 * GET /api/agence/colis
 * Retourne les colis de l'agence connectée avec pagination côté serveur.
 * Query params: limit, offset, status, search
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence' || !session.agencyId) {
      return NextResponse.json({ error: 'Non autorisé.' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const page = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const limit = Math.min(Math.max(1, parseInt(searchParams.get('limit') || '50')), 200);
    const offset = searchParams.has('offset')
      ? parseInt(searchParams.get('offset') || '0')
      : (page - 1) * limit;

    const status = searchParams.get('status');
    const search = searchParams.get('search');
    const period = searchParams.get('period') || '30d'; // '30d' | '7d' | '90d' | 'all'

    let query = supabaseAdmin
      .from('packages')
      .select(`
        id,
        tracking_code,
        client_name,
        client_commune,
        client_address,
        client_phone,
        status,
        package_price,
        delivery_price,
        weight,
        distance_km,
        paid_by_client,
        is_prepaid,
        vendor_paid,
        created_at,
        driver_id,
        origin_drop_point_id,
        vendeur:profiles!vendeur_id(name, phone),
        driver:drivers!driver_id(id, phone, profile:profiles(name)),
        origin_drop_point:drop_points!origin_drop_point_id(id, name, commune, address, phone, opening_hours)
      `, { count: 'exact' })
      .eq('agency_id', session.agencyId);

    // Filtre par période (par défaut les 30 derniers jours pour préserver la mémoire et la rapidité)
    // Si une recherche textuelle précise est effectuée, on recherche sur tout l'historique
    if (!search && period !== 'all') {
      const days = period === '7d' ? 7 : period === '90d' ? 90 : 30;
      const dateLimit = new Date();
      dateLimit.setDate(dateLimit.getDate() - days);
      query = query.gte('created_at', dateLimit.toISOString());
    }

    query = query
      .order('created_at', { ascending: false })
      .range(offset, offset + limit - 1);

    if (status && status !== 'all') {
      if (status === 'TO_PICKUP_AT_RELAY') {
        // Filtre spécifique : colis déposés en point relais à récupérer par l'agence
        query = query.in('status', ['WAITING_FOR_AGENCY_PICKUP', 'ACCEPTED_BY_AGENCY']).not('origin_drop_point_id', 'is', null);
      } else {
        query = query.eq('status', status);
      }
    }

    if (search) {
      const sanitized = search.replace(/[,()"\\]/g, '').trim();
      if (sanitized) {
        query = query.or(`tracking_code.ilike.%${sanitized}%,client_name.ilike.%${sanitized}%,client_commune.ilike.%${sanitized}%`);
      }
    }

    const { data, error, count } = await query;

    if (error) {
      console.error('[GET /api/agence/colis]', error);
      return NextResponse.json({ error: 'Erreur base de données.' }, { status: 500 });
    }

    const colis = (data || []).map((p: any) => {
      const vendeur = Array.isArray(p.vendeur) ? p.vendeur[0] : p.vendeur;
      const driver = Array.isArray(p.driver) ? p.driver[0] : p.driver;
      const driverProfile = Array.isArray(driver?.profile) ? driver?.profile[0] : driver?.profile;
      const relay = Array.isArray(p.origin_drop_point) ? p.origin_drop_point[0] : p.origin_drop_point;

      return {
        id: p.id,
        trackingCode: p.tracking_code || ('MC-' + p.id.slice(0, 8).toUpperCase()),
        clientName: p.client_name,
        clientCommune: p.client_commune || '—',
        clientAddress: p.client_address || '',
        clientPhone: p.client_phone || '',
        vendeurName: vendeur?.name || '—',
        vendeurPhone: vendeur?.phone || '',
        status: p.status,
        prixColis: p.package_price || 0,
        prixLivraison: p.delivery_price ? (p.delivery_price > 50 ? parseFloat((p.delivery_price / 2400).toFixed(2)) : p.delivery_price) : null,
        weight: p.weight || 1,
        distanceKm: p.distance_km || 0,
        driverId: p.driver_id || driver?.id || null,
        driverName: driverProfile?.name || null,
        driverPhone: driver?.phone || null,
        originDropPoint: relay ? {
          id: relay.id,
          name: relay.name,
          commune: relay.commune || '—',
          address: relay.address || '—',
          phone: relay.phone || '—',
          openingHours: relay.opening_hours || '8h - 18h',
        } : null,
        isToPickupAtRelay: !!p.origin_drop_point_id && (p.status === 'WAITING_FOR_AGENCY_PICKUP' || p.status === 'ACCEPTED_BY_AGENCY'),
        date: p.created_at ? new Date(p.created_at).toLocaleDateString('fr-FR') : '—',
        paidByClient: p.paid_by_client !== false,
        isPrepaid: p.is_prepaid || false,
        vendorPaid: p.vendor_paid || false,
      };
    });

    const total = count || 0;
    const totalPages = Math.ceil(total / limit) || 1;

    return NextResponse.json({
      colis,
      total,
      page,
      limit,
      totalPages,
      period,
    });
  } catch (err) {
    console.error('[GET /api/agence/colis]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
