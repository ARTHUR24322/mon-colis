import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { requireDeveloperApiKey } from '@/lib/developerApiAuth';
import { agencyCoversCommune, estimateDeliveryPrice } from '@/lib/deliveryPricing';

export async function GET(request: NextRequest) {
  const auth = await requireDeveloperApiKey(request);
  if (!auth.ok) return auth.response;

  try {
    const { searchParams } = new URL(request.url);
    const commune = searchParams.get('commune')?.trim() || '';
    const weightParam = parseFloat(searchParams.get('weight') || '1');
    const weightKg = Number.isFinite(weightParam) && weightParam > 0 ? weightParam : 1;

    let { data: agencies, error } = await supabaseAdmin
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

    if (error && error.message?.includes('onboarding_completed')) {
      const fb = await supabaseAdmin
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
      agencies = fb.data as typeof agencies;
      error = fb.error;
    }

    if (error) {
      console.error('[GET /api/v1/agencies]', error);
      return NextResponse.json({ error: 'Erreur lors de la récupération des agences.' }, { status: 500 });
    }

    const filtered = (agencies || [])
      .filter((ag) => {
        const statusUpper = String(ag.status || 'APPROVED').toUpperCase().trim();
        if (['SUSPENDED', 'REJECTED', 'PENDING'].includes(statusUpper)) return false;
        if ((ag as { onboarding_completed?: boolean }).onboarding_completed === false) return false;
        const maxWeight = ag.max_weight_kg ? Number(ag.max_weight_kg) : 50;
        if (weightKg > maxWeight) return false;
        if (commune && !agencyCoversCommune(ag, commune)) return false;
        return true;
      })
      .map((ag) => {
        const profile = Array.isArray(ag.profile) ? ag.profile[0] : ag.profile;
        const estimated = commune
          ? estimateDeliveryPrice({ agency: ag, commune, weightKg })
          : null;

        return {
          id: ag.id,
          name: profile?.name || 'Agence Moncolis',
          coverageZones: Array.isArray(ag.coverage_zones) ? ag.coverage_zones : [],
          maxWeightKg: ag.max_weight_kg ? Number(ag.max_weight_kg) : 50,
          estimatedQuote: estimated
            ? {
                commune,
                weightKg,
                priceUsd: estimated.totalUsd,
                priceFc: estimated.totalFc,
              }
            : null,
        };
      });

    return NextResponse.json({
      success: true,
      environment: auth.apiKey.environment,
      count: filtered.length,
      agencies: filtered,
    });
  } catch (err) {
    console.error('[GET /api/v1/agencies]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
