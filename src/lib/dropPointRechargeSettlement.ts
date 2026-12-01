/**
 * src/lib/dropPointRechargeSettlement.ts
 * ─────────────────────────────────────────────────────────────
 * Règlement atomique et idempotent d'une recharge Point Relais
 * (appelé par le webhook CinetPay ou l'endpoint /verify).
 */
import { supabaseAdmin } from '@/utils/supabase/admin';
import { dataService } from '@/lib/data-service';
import { logFinancialAudit } from '@/utils/auditLogger';

export async function completeDropPointRecharge(params: {
  rechargeId: string;
  actorName: string;
}): Promise<{ ok: boolean; alreadyProcessed?: boolean; newCredits?: number; error?: string }> {
  const { rechargeId, actorName } = params;

  // Verrou atomique : ne passe à COMPLETED que si status = 'PENDING'
  const { data: locked, error: lockErr } = await supabaseAdmin
    .from('drop_point_recharges')
    .update({
      status: 'COMPLETED',
      confirmed_at: new Date().toISOString(),
    })
    .eq('id', rechargeId)
    .eq('status', 'PENDING')
    .select('id, drop_point_id, currency, amount_paid, credits_granted, reference_code')
    .maybeSingle();

  if (lockErr) {
    return { ok: false, error: lockErr.message };
  }

  if (!locked) {
    return { ok: true, alreadyProcessed: true };
  }

  // Créditer le point relais
  const { data: dp } = await supabaseAdmin
    .from('drop_points')
    .select('id, name, credits')
    .eq('id', locked.drop_point_id)
    .maybeSingle();

  const newCredits = Number(dp?.credits ?? 0) + Number(locked.credits_granted);

  const { error: updErr } = await supabaseAdmin
    .from('drop_points')
    .update({ credits: newCredits })
    .eq('id', locked.drop_point_id);

  if (updErr) {
    console.error('[completeDropPointRecharge] Erreur crédit drop_points:', updErr);
    return { ok: false, error: updErr.message };
  }

  await dataService.addDropPointCredits(locked.drop_point_id, Number(locked.credits_granted));

  try {
    await logFinancialAudit({
      action_type: 'CREDIT_RECHARGE_CINETPAY',
      actor_name: actorName,
      target_name: dp?.name || locked.drop_point_id,
      amount_usd: locked.currency === 'USD' ? Number(locked.amount_paid) : 0,
      notes: `Recharge CinetPay ${locked.reference_code} confirmée : +${locked.credits_granted} crédits (${locked.amount_paid} ${locked.currency}).`,
      status: 'COMPLETED',
    });
  } catch { /* non-bloquant */ }

  return { ok: true, newCredits };
}
