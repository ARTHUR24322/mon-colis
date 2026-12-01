import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { requireDeveloperApiKey } from '@/lib/developerApiAuth';
import { agencyCoversCommune, estimateDeliveryPrice } from '@/lib/deliveryPricing';
import { isAgencyCommissionCapReached } from '@/lib/agencyCommissionCap';

const shipmentSchema = z.object({
  clientName: z.string().trim().min(2, 'Nom du destinataire requis.').max(100),
  clientPhone: z.string().trim().min(8, 'Numéro de téléphone du destinataire invalide.').max(25),
  clientAddress: z.string().trim().min(4, 'Adresse de livraison requise.').max(250),
  clientCommune: z.string().trim().min(2, 'Commune de destination requise.').max(80),
  weight: z.number().positive('Le poids doit être supérieur à 0.').max(500).default(1),
  packagePrice: z.number().min(0, 'Le prix de la marchandise ne peut pas être négatif.').default(0),
  agencyId: z.string().uuid('agencyId invalide.').optional(),
  externalOrderId: z.string().trim().max(100).optional(),
  isPrepaid: z.boolean().optional().default(false),
});

export async function POST(request: NextRequest) {
  const auth = await requireDeveloperApiKey(request);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = shipmentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Données d’expédition invalides.' },
        { status: 400 }
      );
    }

    const input = parsed.data;
    const idempotencyKey = request.headers.get('idempotency-key')?.trim() || input.externalOrderId;

    // 1. Trouver l'agence (demandée ou première agence active couvrant la commune)
    const { data: agencies, error: agErr } = await supabaseAdmin
      .from('agencies')
      .select(`
        id, status, coverage_zones, commune_prices,
        price_per_km, price_per_kg, taux_fc, max_weight_kg, devise_grille,
        commission_debt_usd, commission_cap_usd,
        profile:profiles!id(name)
      `);

    if (agErr || !agencies || agencies.length === 0) {
      return NextResponse.json({ error: 'Aucune agence disponible actuellement.' }, { status: 503 });
    }

    const candidateAgencies = agencies.filter((ag) => {
      const statusUpper = String(ag.status || 'APPROVED').toUpperCase().trim();
      if (['SUSPENDED', 'REJECTED', 'PENDING'].includes(statusUpper)) return false;
      if (isAgencyCommissionCapReached(ag)) return false;
      const maxWeight = ag.max_weight_kg ? Number(ag.max_weight_kg) : 50;
      if (input.weight > maxWeight) return false;
      return agencyCoversCommune(ag, input.clientCommune);
    });

    const selectedAgency = input.agencyId
      ? candidateAgencies.find((ag) => ag.id === input.agencyId)
      : candidateAgencies[0];

    if (!selectedAgency) {
      return NextResponse.json(
        {
          error: input.agencyId
            ? "L'agence spécifiée est indisponible ou ne couvre pas cette commune/poids."
            : `Aucune agence active ne couvre la commune "${input.clientCommune}" pour ${input.weight} kg.`,
        },
        { status: 422 }
      );
    }

    const pricing = estimateDeliveryPrice({
      agency: selectedAgency,
      commune: input.clientCommune,
      weightKg: input.weight,
    });
    const agencyProfile = Array.isArray(selectedAgency.profile)
      ? selectedAgency.profile[0]
      : selectedAgency.profile;

    // 2. Mode Sandbox (Test) : simulation complète sans écriture dans la table production packages
    if (auth.apiKey.environment === 'test') {
      const testCode = `MC-TEST-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      return NextResponse.json(
        {
          success: true,
          sandbox: true,
          environment: 'test',
          shipment: {
            id: crypto.randomUUID(),
            trackingCode: testCode,
            externalOrderId: input.externalOrderId || null,
            status: 'PENDING',
            agencyId: selectedAgency.id,
            agencyName: agencyProfile?.name || 'Agence Test',
            deliveryPriceUsd: pricing.totalUsd,
            deliveryPriceFc: pricing.totalFc,
            packagePriceUsd: input.packagePrice,
            isPrepaid: input.isPrepaid,
            trackingUrl: `${request.nextUrl.origin}/suivi?code=${testCode}`,
            createdAt: new Date().toISOString(),
          },
        },
        { status: 201 }
      );
    }

    // 3. Mode Production (Live) : nécessite un vendeur associé à la clé API
    if (!auth.apiKey.vendor_id) {
      return NextResponse.json(
        {
          error:
            "Votre clé Production n'est pas encore rattachée à un compte Vendeur Moncolis. Contactez le support.",
          code: 'VENDOR_NOT_LINKED',
        },
        { status: 403 }
      );
    }

    // Idempotence sur external_order_id + api_key_id
    if (idempotencyKey) {
      const { data: existingPkg } = await supabaseAdmin
        .from('packages')
        .select('id, tracking_code, status, delivery_price, package_price, agency_id, created_at')
        .eq('api_key_id', auth.apiKey.id)
        .eq('external_order_id', idempotencyKey)
        .maybeSingle();

      if (existingPkg) {
        return NextResponse.json(
          {
            success: true,
            idempotent: true,
            environment: 'live',
            shipment: {
              id: existingPkg.id,
              trackingCode: existingPkg.tracking_code,
              externalOrderId: idempotencyKey,
              status: existingPkg.status,
              agencyId: existingPkg.agency_id,
              deliveryPriceUsd: existingPkg.delivery_price,
              packagePriceUsd: existingPkg.package_price,
              trackingUrl: `${request.nextUrl.origin}/suivi?code=${existingPkg.tracking_code}`,
              createdAt: existingPkg.created_at,
            },
          },
          { status: 200 }
        );
      }
    }

    const trackingCode = `MC-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const otpCode = String(crypto.randomInt(100000, 999999));

    const { data: createdPkg, error: pkgErr } = await supabaseAdmin
      .from('packages')
      .insert({
        tracking_code: trackingCode,
        vendeur_id: auth.apiKey.vendor_id,
        agency_id: selectedAgency.id,
        client_name: input.clientName,
        client_phone: input.clientPhone,
        client_address: input.clientAddress,
        client_commune: input.clientCommune,
        weight: input.weight,
        package_price: input.packagePrice,
        delivery_price: pricing.totalUsd,
        is_prepaid: input.isPrepaid,
        status: 'PENDING',
        validation_code: otpCode,
        external_order_id: idempotencyKey || null,
        api_key_id: auth.apiKey.id,
      })
      .select('id, tracking_code, status, delivery_price, package_price, agency_id, created_at')
      .single();

    if (pkgErr || !createdPkg) {
      console.error('[POST /api/v1/shipments]', pkgErr);
      return NextResponse.json({ error: 'Erreur lors de la création de l’expédition.' }, { status: 500 });
    }

    return NextResponse.json(
      {
        success: true,
        sandbox: false,
        environment: 'live',
        shipment: {
          id: createdPkg.id,
          trackingCode: createdPkg.tracking_code,
          externalOrderId: idempotencyKey || null,
          status: createdPkg.status,
          agencyId: createdPkg.agency_id,
          agencyName: agencyProfile?.name || 'Agence Moncolis',
          deliveryPriceUsd: createdPkg.delivery_price,
          deliveryPriceFc: pricing.totalFc,
          packagePriceUsd: createdPkg.package_price,
          trackingUrl: `${request.nextUrl.origin}/suivi?code=${createdPkg.tracking_code}`,
          createdAt: createdPkg.created_at,
        },
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[POST /api/v1/shipments]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
