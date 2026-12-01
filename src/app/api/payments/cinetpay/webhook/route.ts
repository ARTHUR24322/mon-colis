/**
 * POST /api/payments/cinetpay/webhook
 * Webhook officiel CinetPay Direct API v1.
 *
 * Sécurité :
 *  1. Vérifie le notify_token en temps constant (crypto.timingSafeEqual)
 *  2. Anti-replay (si déjà COMPLETED → 200 OK immédiat)
 *  3. Double vérification serveur-à-serveur auprès de CinetPay (/v1/payment/{id})
 */
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getCinetPayPaymentStatus, verifyCinetPayNotifyToken } from '@/lib/cinetpay';
import { completeDropPointRecharge } from '@/lib/dropPointRechargeSettlement';
import { completeAgencyCommissionPayment } from '@/lib/agencyCommissionCap';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ error: 'Payload invalide.' }, { status: 400 });
    }

    const notifyToken = String(body.notify_token || '');
    const transactionId = String(body.transaction_id || '');
    const merchantTransactionId = String(body.merchant_transaction_id || '');
    const paymentToken = String(body.payment_token || '');

    if (!merchantTransactionId && !transactionId) {
      return NextResponse.json({ error: 'Identifiant transaction manquant.' }, { status: 400 });
    }

    // 1. Rechercher la recharge correspondante
    let query = supabaseAdmin
      .from('drop_point_recharges')
      .select('id, status, notify_token, aggregator_ref, payment_token, reference_code');

    if (merchantTransactionId) {
      query = query.eq('reference_code', merchantTransactionId);
    } else {
      query = query.eq('aggregator_ref', transactionId);
    }

    const { data: rch } = await query.maybeSingle();
    if (!rch) {
      // Vérifier si c'est un paiement d'abonnement entrepôt (WH-...)
      if (merchantTransactionId.startsWith('WH-')) {
        const { data: tx } = await supabaseAdmin
          .from('transactions')
          .select('id, status, notify_token, aggregator_ref, payment_token, notes')
          .ilike('notes', `%REF:${merchantTransactionId}%`)
          .maybeSingle();

        if (!tx) return NextResponse.json({ received: true, ignored: true }, { status: 200 });
        if (tx.status === 'SUCCESS') return NextResponse.json({ received: true, alreadyProcessed: true }, { status: 200 });
        if (!verifyCinetPayNotifyToken(tx.notify_token, notifyToken)) {
          return NextResponse.json({ error: 'Token invalide.' }, { status: 401 });
        }

        const lookupId = transactionId || tx.aggregator_ref || paymentToken || tx.payment_token;
        if (!lookupId) return NextResponse.json({ error: 'Référence manquante.' }, { status: 400 });

        const statusRes = await getCinetPayPaymentStatus(lookupId);
        if (statusRes.ok && statusRes.status === 'SUCCESS') {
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
        return NextResponse.json({ received: true, status: statusRes.status }, { status: 200 });
      }

      // Vérifier si c'est un règlement de commission agence (COMM-...)
      if (merchantTransactionId.startsWith('COMM-')) {
        const { data: commPay } = await supabaseAdmin
          .from('agency_commission_payments')
          .select('id, status, notify_token, aggregator_ref, payment_token')
          .eq('reference_code', merchantTransactionId)
          .maybeSingle();

        if (!commPay) return NextResponse.json({ received: true, ignored: true }, { status: 200 });
        if (commPay.status === 'COMPLETED') return NextResponse.json({ received: true, alreadyProcessed: true }, { status: 200 });
        if (!verifyCinetPayNotifyToken(commPay.notify_token, notifyToken)) {
          return NextResponse.json({ error: 'Token invalide.' }, { status: 401 });
        }

        const lookupId = transactionId || commPay.aggregator_ref || paymentToken || commPay.payment_token;
        if (!lookupId) return NextResponse.json({ error: 'Référence manquante.' }, { status: 400 });

        const statusRes = await getCinetPayPaymentStatus(lookupId);
        if (statusRes.ok && statusRes.status === 'SUCCESS') {
          await completeAgencyCommissionPayment({
            paymentId: commPay.id,
            actorName: 'CinetPay Webhook',
          });
        }
        return NextResponse.json({ received: true, status: statusRes.status }, { status: 200 });
      }

      return NextResponse.json({ received: true, ignored: true }, { status: 200 });
    }

    // 2. Anti-replay
    if (rch.status === 'COMPLETED') {
      return NextResponse.json({ received: true, alreadyProcessed: true }, { status: 200 });
    }

    // 3. Vérifier notify_token
    if (!verifyCinetPayNotifyToken(rch.notify_token, notifyToken)) {
      console.warn('[CinetPay Webhook] notify_token invalide pour', rch.reference_code);
      return NextResponse.json({ error: 'Token invalide.' }, { status: 401 });
    }

    // 4. Double vérification serveur-à-serveur auprès de CinetPay
    const lookupId = transactionId || rch.aggregator_ref || paymentToken || rch.payment_token;
    if (!lookupId) {
      return NextResponse.json({ error: 'Référence CinetPay manquante.' }, { status: 400 });
    }

    const statusRes = await getCinetPayPaymentStatus(lookupId);
    if (!statusRes.ok) {
      return NextResponse.json({ error: 'Impossible de vérifier le statut CinetPay.' }, { status: 502 });
    }

    if (statusRes.status === 'SUCCESS') {
      await completeDropPointRecharge({
        rechargeId: rch.id,
        actorName: 'CinetPay Webhook',
      });
    } else if (statusRes.status === 'FAILED') {
      await supabaseAdmin
        .from('drop_point_recharges')
        .update({ status: 'FAILED', rejection_reason: `CinetPay: ${statusRes.rawStatus || 'FAILED'}` })
        .eq('id', rch.id)
        .eq('status', 'PENDING');
    }

    return NextResponse.json({ received: true, status: statusRes.status }, { status: 200 });
  } catch (err) {
    console.error('[POST /api/payments/cinetpay/webhook]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
