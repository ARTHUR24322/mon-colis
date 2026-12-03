/**
 * POST /api/payments/saspay/webhook
 * Webhook SasPay : vérifie le statut réel serveur-à-serveur auprès de SasPay
 * avant de créditer un Point Relais, activer un entrepôt ou régler une commission agence.
 */
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getSasPayCheckoutStatus } from '@/lib/saspay';
import { completeDropPointRecharge } from '@/lib/dropPointRechargeSettlement';
import { completeAgencyCommissionPayment } from '@/lib/agencyCommissionCap';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Payload invalide.' }, { status: 400 });
    }

    const data = (body.data && typeof body.data === 'object' ? body.data : body) as Record<string, unknown>;
    const sessionId = String(data.checkout_session_id || data.session_id || data.id || '');
    const metadata = (data.metadata && typeof data.metadata === 'object' ? data.metadata : {}) as Record<string, unknown>;
    const referenceCode = String(metadata.reference_code || data.reference_code || '');

    if (!sessionId && !referenceCode) {
      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }

    // 1. Recharge Point Relais (RCH-...)
    if (referenceCode.startsWith('RCH-') || !referenceCode) {
      const q = supabaseAdmin
        .from('drop_point_recharges')
        .select('id, status, aggregator_ref');
      const { data: rch } = referenceCode
        ? await q.eq('reference_code', referenceCode).maybeSingle()
        : await q.eq('aggregator_ref', sessionId).maybeSingle();

      if (rch) {
        if (rch.status === 'COMPLETED') return NextResponse.json({ received: true, alreadyProcessed: true });
        const checkId = sessionId || rch.aggregator_ref;
        if (!checkId) return NextResponse.json({ received: true }, { status: 200 });

        const st = await getSasPayCheckoutStatus(checkId);
        if (st.ok && st.status === 'SUCCESS') {
          await completeDropPointRecharge({ rechargeId: rch.id, actorName: 'SasPay Webhook' });
        } else if (st.status === 'FAILED') {
          await supabaseAdmin
            .from('drop_point_recharges')
            .update({ status: 'FAILED', rejection_reason: `SasPay: ${st.rawStatus || 'FAILED'}` })
            .eq('id', rch.id)
            .eq('status', 'PENDING');
        }
        return NextResponse.json({ received: true, status: st.status });
      }
    }

    // 2. Commission Agence (COMM-...)
    if (referenceCode.startsWith('COMM-')) {
      const { data: commPay } = await supabaseAdmin
        .from('agency_commission_payments')
        .select('id, status, aggregator_ref')
        .eq('reference_code', referenceCode)
        .maybeSingle();

      if (commPay) {
        if (commPay.status === 'COMPLETED') return NextResponse.json({ received: true, alreadyProcessed: true });
        const checkId = sessionId || commPay.aggregator_ref;
        if (!checkId) return NextResponse.json({ received: true }, { status: 200 });

        const st = await getSasPayCheckoutStatus(checkId);
        if (st.ok && st.status === 'SUCCESS') {
          await completeAgencyCommissionPayment({ paymentId: commPay.id, actorName: 'SasPay Webhook' });
        }
        return NextResponse.json({ received: true, status: st.status });
      }
    }

    // 3. Location Entrepôt Vendeur (WH-...)
    if (referenceCode.startsWith('WH-')) {
      const { data: tx } = await supabaseAdmin
        .from('transactions')
        .select('id, status, aggregator_ref, notes')
        .ilike('notes', `%REF:${referenceCode}%`)
        .maybeSingle();

      if (tx) {
        if (tx.status === 'SUCCESS') return NextResponse.json({ received: true, alreadyProcessed: true });
        const checkId = sessionId || tx.aggregator_ref;
        if (!checkId) return NextResponse.json({ received: true }, { status: 200 });

        const st = await getSasPayCheckoutStatus(checkId);
        if (st.ok && st.status === 'SUCCESS') {
          await supabaseAdmin
            .from('transactions')
            .update({ status: 'SUCCESS', webhook_verified: true })
            .eq('id', tx.id)
            .eq('status', 'PENDING');

          const subMatch = String(tx.notes || '').match(/WH_SUB:([^|]+)/);
          if (subMatch?.[1]) {
            await supabaseAdmin
              .from('vendor_storage_subscriptions')
              .update({ status: 'ACTIVE' })
              .eq('id', subMatch[1]);
          }
        }
        return NextResponse.json({ received: true, status: st.status });
      }
    }

    return NextResponse.json({ received: true, ignored: true }, { status: 200 });
  } catch (err) {
    console.error('[POST /api/payments/saspay/webhook]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
