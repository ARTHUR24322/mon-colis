/**
 * GET / PATCH /api/admin/credit-pricing
 * Permet au Super Admin de consulter et fixer la valeur d'un crédit Point Relais
 * et la tarification (prix USD, prix FC, montant minimum de recharge, coût par colis).
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminSession } from '@/lib/adminSession';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { logFinancialAudit } from '@/utils/auditLogger';

const pricingSchema = z.object({
  creditPriceUsd: z.number().positive('Le prix en USD doit être > 0.').max(100),
  creditPriceFc: z.number().positive('Le prix en FC doit être > 0.').max(500000),
  minRechargeUsd: z.number().min(10, 'Le minimum de recharge en USD doit être d\'au moins 10 $.').max(10000),
  minRechargeFc: z.number().min(20000, 'Le minimum de recharge en FC doit être d\'au moins 20 000 FC.').max(50000000),
  creditsPerPackage: z.number().int().min(1).max(100).default(1),
});

export async function GET() {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    if (!adminSession && mcSession?.role !== 'superadmin') {
      return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
    }

    const { data } = await supabaseAdmin
      .from('system_settings')
      .select('credit_price_usd, credit_price_fc, min_recharge_usd, min_recharge_fc, credits_per_package, exchange_rate')
      .eq('id', 'global')
      .maybeSingle();

    return NextResponse.json({
      creditPriceUsd: Number(data?.credit_price_usd ?? 0.5),
      creditPriceFc: Number(data?.credit_price_fc ?? 1200),
      minRechargeUsd: Number(data?.min_recharge_usd ?? 10),
      minRechargeFc: Number(data?.min_recharge_fc ?? 20000),
      creditsPerPackage: Number(data?.credits_per_package ?? 1),
      exchangeRate: Number(data?.exchange_rate ?? 2400),
    });
  } catch (err) {
    console.error('[GET /api/admin/credit-pricing]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    const isSuperAdmin = adminSession?.role === 'superadmin' || mcSession?.role === 'superadmin';
    if (!isSuperAdmin) {
      return NextResponse.json({ error: 'Session Super Admin requise.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = pricingSchema.safeParse({
      creditPriceUsd: Number(body.creditPriceUsd),
      creditPriceFc: Number(body.creditPriceFc),
      minRechargeUsd: Number(body.minRechargeUsd ?? 10),
      minRechargeFc: Number(body.minRechargeFc ?? 20000),
      creditsPerPackage: Number(body.creditsPerPackage ?? 1),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Tarification invalide.' },
        { status: 400 }
      );
    }

    const p = parsed.data;
    const { error } = await supabaseAdmin
      .from('system_settings')
      .upsert({
        id: 'global',
        credit_price_usd: p.creditPriceUsd,
        credit_price_fc: p.creditPriceFc,
        min_recharge_usd: p.minRechargeUsd,
        min_recharge_fc: p.minRechargeFc,
        credits_per_package: p.creditsPerPackage,
      }, { onConflict: 'id' });

    if (error) {
      console.error('[PATCH /api/admin/credit-pricing]', error);
      return NextResponse.json({ error: `Erreur mise à jour tarification : ${error.message}` }, { status: 500 });
    }

    try {
      await logFinancialAudit({
        action_type: 'CREDIT_PRICING_UPDATE',
        actor_name: adminSession?.email || mcSession?.name || 'Super Admin',
        target_name: 'Tarification Crédits Relais',
        amount_usd: p.creditPriceUsd,
        notes: `1 crédit = ${p.creditPriceUsd} $ / ${p.creditPriceFc} FC. Min recharge : ${p.minRechargeUsd} $ / ${p.minRechargeFc} FC. Coût par colis : ${p.creditsPerPackage} crédit(s).`,
        status: 'COMPLETED',
      });
    } catch { /* non-bloquant */ }

    return NextResponse.json({
      success: true,
      pricing: p,
      message: 'Tarification des crédits mise à jour.',
    });
  } catch (err) {
    console.error('[PATCH /api/admin/credit-pricing]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
