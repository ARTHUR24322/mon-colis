import { isSameCommune } from '@/utils/kinshasa';

export interface CommunePriceEntry {
  commune: string;
  price: number;
}

export interface AgencyPricingInput {
  commune_prices?: CommunePriceEntry[] | null;
  coverage_zones?: string[] | null;
  price_per_kg?: number | null;
  price_per_km?: number | null;
  taux_fc?: number | null;
  devise_grille?: string | null;
  max_weight_kg?: number | null;
}

export function agencyCoversCommune(agency: AgencyPricingInput, commune: string): boolean {
  if (!commune.trim()) return true;
  const zones = Array.isArray(agency.coverage_zones) ? agency.coverage_zones : [];
  if (zones.length === 0) return true;
  return zones.some((z) => isSameCommune(z, commune));
}

export function estimateDeliveryPrice(params: {
  agency: AgencyPricingInput;
  commune: string;
  weightKg: number;
  distanceKm?: number;
}): { totalUsd: number; totalFc: number; exchangeRate: number } {
  const { agency, commune, weightKg, distanceKm = 0 } = params;
  const communePrices = Array.isArray(agency.commune_prices) ? agency.commune_prices : [];
  const pricePerKg = Number(agency.price_per_kg || 0);
  const pricePerKm = Number(agency.price_per_km || 0);
  const exchangeRate = Number(agency.taux_fc || 0) > 0 ? Number(agency.taux_fc) : 2800;

  const entry = communePrices.find((cp) => isSameCommune(cp.commune || '', commune));
  let rawCommune = Number(entry?.price || 0);

  if (rawCommune <= 0) {
    const validPrices = communePrices
      .map((cp) => Number(cp.price || 0))
      .filter((p) => p > 0);
    rawCommune =
      validPrices.length > 0
        ? Math.round(validPrices.reduce((a, b) => a + b, 0) / validPrices.length)
        : 3;
  }

  const rawWeight = Math.round(weightKg * pricePerKg * 100) / 100;
  const rawDistance = Math.round(distanceKm * pricePerKm * 100) / 100;
  const rawTotal = Math.round((rawCommune + rawWeight + rawDistance) * 100) / 100;

  const isFC = agency.devise_grille === 'FC' || rawTotal > 50 || rawCommune > 50;

  if (isFC) {
    const totalFc = Math.round(rawTotal);
    const totalUsd = parseFloat((totalFc / exchangeRate).toFixed(2));
    return { totalUsd, totalFc, exchangeRate };
  }

  const totalUsd = parseFloat(rawTotal.toFixed(2));
  const totalFc = Math.round(totalUsd * exchangeRate);
  return { totalUsd, totalFc, exchangeRate };
}
