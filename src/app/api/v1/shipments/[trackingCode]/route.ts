import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { requireDeveloperApiKey } from '@/lib/developerApiAuth';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ trackingCode: string }> }
) {
  const auth = await requireDeveloperApiKey(request);
  if (!auth.ok) return auth.response;

  try {
    const { trackingCode } = await params;
    const cleanCode = trackingCode.trim().toUpperCase();

    if (!cleanCode) {
      return NextResponse.json({ error: 'Code de suivi requis.' }, { status: 400 });
    }

    // Mode Sandbox : réponse de démonstration pour les codes MC-TEST-*
    if (auth.apiKey.environment === 'test' && cleanCode.startsWith('MC-TEST-')) {
      return NextResponse.json({
        success: true,
        sandbox: true,
        shipment: {
          trackingCode: cleanCode,
          status: 'IN_TRANSIT',
          clientCommune: 'Gombe',
          deliveryPriceUsd: 3.5,
          packagePriceUsd: 25,
          updatedAt: new Date().toISOString(),
        },
      });
    }

    const { data: pkg, error } = await supabaseAdmin
      .from('packages')
      .select(`
        id, tracking_code, status, client_name, client_commune,
        delivery_price, package_price, is_prepaid, paid_by_client,
        external_order_id, api_key_id, vendeur_id, created_at, updated_at,
        agency:agencies!agency_id(id, profile:profiles!id(name))
      `)
      .eq('tracking_code', cleanCode)
      .maybeSingle();

    if (error || !pkg) {
      return NextResponse.json({ error: 'Expédition introuvable.' }, { status: 404 });
    }

    // Isolation stricte : la clé API ne peut lire que ses propres colis ou ceux de son vendeur
    const ownsByApiKey = pkg.api_key_id === auth.apiKey.id;
    const ownsByVendor = Boolean(auth.apiKey.vendor_id && pkg.vendeur_id === auth.apiKey.vendor_id);

    if (!ownsByApiKey && !ownsByVendor) {
      return NextResponse.json({ error: 'Accès non autorisé à ce colis.' }, { status: 403 });
    }

    const agency = Array.isArray(pkg.agency) ? pkg.agency[0] : pkg.agency;
    const agencyProfile = Array.isArray(agency?.profile) ? agency?.profile[0] : agency?.profile;

    return NextResponse.json({
      success: true,
      sandbox: false,
      shipment: {
        id: pkg.id,
        trackingCode: pkg.tracking_code,
        externalOrderId: pkg.external_order_id || null,
        status: pkg.status,
        clientName: pkg.client_name,
        clientCommune: pkg.client_commune,
        agencyName: agencyProfile?.name || null,
        deliveryPriceUsd: pkg.delivery_price,
        packagePriceUsd: pkg.package_price,
        isPrepaid: pkg.is_prepaid,
        paidByClient: pkg.paid_by_client,
        createdAt: pkg.created_at,
        updatedAt: pkg.updated_at,
      },
    });
  } catch (err) {
    console.error('[GET /api/v1/shipments/[trackingCode]]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
