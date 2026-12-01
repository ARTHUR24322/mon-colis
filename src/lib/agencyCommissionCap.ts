/**
 * src/lib/agencyCommissionCap.ts
 * ─────────────────────────────────────────────────────────────
 * Gestion du plafond de dette de commission des agences (50 $ par défaut).
 * Quand commission_debt_usd >= commission_cap_usd, l'agence ne peut plus
 * recevoir de nouvelles commandes tant qu'elle n'a pas réglé via CinetPay.
 */
import { supabaseAdmin } from '@/utils/supabase/admin';
import { logFinancialAudit } from '@/utils/auditLogger';

export const DEFAULT_COMMISSION_CAP_USD = 50;

export function isAgencyCommissionCapReached(agency: {
  commission_debt_usd?: number | string | null;
  commission_cap_usd?: number | string | null;
}): boolean {
  const debt = Number(agency.commission_debt_usd ?? 0);
  const cap = Number(agency.commission_cap_usd ?? DEFAULT_COMMISSION_CAP_USD);
  if (Number.isNaN(debt) || Number.isNaN(cap) || cap <= 0) return false;
  return debt >= cap;
}

/**
 * Incrémente la dette de commission d'une agence après une livraison confirmée.
 */
export async function incrementAgencyCommissionDebt(
  agencyId: string,
  commissionUsd: number
): Promise<void> {
  if (!agencyId || commissionUsd <= 0) return;

  const { data: ag } = await supabaseAdmin
    .from('agencies')
    .select('commission_debt_usd, commission_cap_usd')
    .eq('id', agencyId)
    .maybeSingle();

  if (!ag) return;

  const newDebt = parseFloat((Number(ag.commission_debt_usd ?? 0) + commissionUsd).toFixed(2));
  const cap = Number(ag.commission_cap_usd ?? DEFAULT_COMMISSION_CAP_USD);

  await supabaseAdmin
    .from('agencies')
    .update({ commission_debt_usd: newDebt })
    .eq('id', agencyId);

  if (newDebt >= cap) {
    await supabaseAdmin.from('notifications').insert({
      user_id: agencyId,
      type: 'WARNING',
      title: `Plafond de commission atteint (${cap} $)`,
      message: `Votre dette de commission est de ${newDebt.toFixed(2)} $. Réglez-la via CinetPay pour continuer à recevoir des commandes.`,
    });
  }
}

/**
 * Règlement atomique d'un paiement de commission agence (appelé par webhook ou /verify).
 */
export async function completeAgencyCommissionPayment(params: {
  paymentId: string;
  actorName: string;
}): Promise<{ ok: boolean; alreadyProcessed?: boolean; newDebt?: number; error?: string }> {
  const { paymentId, actorName } = params;

  const { data: locked, error: lockErr } = await supabaseAdmin
    .from('agency_commission_payments')
    .update({
      status: 'COMPLETED',
      confirmed_at: new Date().toISOString(),
    })
    .eq('id', paymentId)
    .eq('status', 'PENDING')
    .select('id, agency_id, amount_usd, reference_code')
    .maybeSingle();

  if (lockErr) return { ok: false, error: lockErr.message };
  if (!locked) return { ok: true, alreadyProcessed: true };

  const { data: ag } = await supabaseAdmin
    .from('agencies')
    .select('commission_debt_usd')
    .eq('id', locked.agency_id)
    .maybeSingle();

  const currentDebt = Number(ag?.commission_debt_usd ?? 0);
  const newDebt = Math.max(0, parseFloat((currentDebt - Number(locked.amount_usd)).toFixed(2)));

  await supabaseAdmin
    .from('agencies')
    .update({ commission_debt_usd: newDebt })
    .eq('id', locked.agency_id);

  try {
    await logFinancialAudit({
      action_type: 'AGENCY_COMMISSION_PAID',
      actor_name: actorName,
      target_name: locked.agency_id,
      amount_usd: Number(locked.amount_usd),
      notes: `Commission agence réglée via CinetPay (${locked.reference_code}) : -${locked.amount_usd} USD. Nouvelle dette : ${newDebt} USD.`,
      status: 'COMPLETED',
    });
  } catch { /* non-bloquant */ }

  return { ok: true, newDebt };
}
