import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { requireDeveloperApiKey } from '@/lib/developerApiAuth';
import { agencyCoversCommune, estimateDeliveryPrice } from '@/lib/deliveryPricing';

const quoteRequestSchema = z.object({
  commune: z.string().trim().min(2, 'La commune de livraison est requise.'),
  weight: z.number().positive('Le poids doit être supérieur à 0.').max(500).default(1),
  distanceKm: z.number().min(0).max(500).optional().default(0),
  agencyId: z.string().uuid().optional(),
});

export async function POST(request: NextRequest) {
  const auth = await requireDeveloperApiKey(request);
  if (!auth.ok) return auth.response;

  try {
    const body = await request.json();
    const parsed = quoteRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Paramètres invalides.' },
        { status: 400 }
      );
    }

    const { commune, weight, distanceKm, agencyId } = parsed.data;

    let query = supabaseAdmin
      .from('agencies')
      .select(`
        id,
        status,
        onboarding_completed,
        coverage_zones,
        commune_prices,
        price_per_km,
        price_per_kg,
        taux_fc,
        max_weight_kg,
        devise_grille,
        profile:profiles!id(name)
      `);

    if (agencyId) {
      query = query.eq('id', agencyId);
    }

    let { data: agencies, error } = await query;
    if (error && error.message?.includes('onboarding_completed')) {
      let fbQuery = supabaseAdmin
        .from('agencies')
        .select(`
          id,
          status,
          coverage_zones,
          commune_prices,
          price_per_km,
          price_per_kg,
          taux_fc,
          max_weight_kg,
          devise_grille,
          profile:profiles!id(name)
        `);
      if (agencyId) fbQuery = fbQuery.eq('id', agencyId);
      const fb = await fbQuery;
      agencies = fb.data as typeof agencies;
      error = fb.error;
    }

    if (error) {
      console.error('[POST /api/v1/quotes]', error);
      return NextResponse.json({ error: 'Erreur base de données.' }, { status: 500 });
    }

    const quotes = (agencies || [])
      .filter((ag) => {
        const statusUpper = String(ag.status || 'APPROVED').toUpperCase().trim();
        if (['SUSPENDED', 'REJECTED', 'PENDING'].includes(statusUpper)) return false;
        if ((ag as { onboarding_completed?: boolean }).onboarding_completed === false) return false;
        const maxWeight = ag.max_weight_kg ? Number(ag.max_weight_kg) : 50;
        if (weight > maxWeight) return false;
        return agencyCoversCommune(ag, commune);
      })
      .map((ag) => {
        const profile = Array.isArray(ag.profile) ? ag.profile[0] : ag.profile;
        const price = estimateDeliveryPrice({
          agency: ag,
          commune,
          weightKg: weight,
          distanceKm,
        });
        return {
          agencyId: ag.id,
          agencyName: profile?.name || 'Agence Moncolis',
          commune,
          weightKg: weight,
          deliveryPriceUsd: price.totalUsd,
          deliveryPriceFc: price.totalFc,
          exchangeRate: price.exchangeRate,
          currency: 'USD',
        };
      })
      .sort((a, b) => a.deliveryPriceUsd - b.deliveryPriceUsd);

    return NextResponse.json({
      success: true,
      environment: auth.apiKey.environment,
      quotes,
    });
  } catch (err) {
    console.error('[POST /api/v1/quotes]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
