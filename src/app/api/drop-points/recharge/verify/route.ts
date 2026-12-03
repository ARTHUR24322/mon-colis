/**
 * POST /api/drop-points/recharge/verify
 * Permet à l'agent Point Relais de vérifier le statut d'une recharge CinetPay
 * (utile au retour de la page de paiement et en développement local).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getCinetPayPaymentStatus, isCinetPayConfigured } from '@/lib/cinetpay';
import { getSasPayCheckoutStatus, isSasPayConfigured } from '@/lib/saspay';
import { completeDropPointRecharge } from '@/lib/dropPointRechargeSettlement';

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'point_relais' || !session.dropPointId) {
      return NextResponse.json({ error: 'Accès réservé aux agents Point Relais.' }, { status: 403 });
    }

    const { referenceCode } = await request.json().catch(() => ({}));
    if (!referenceCode) {
      return NextResponse.json({ error: 'referenceCode requis.' }, { status: 400 });
    }

    const { data: rch } = await supabaseAdmin
      .from('drop_point_recharges')
      .select('id, drop_point_id, status, aggregator_name, aggregator_ref, payment_token, credits_granted')
      .eq('reference_code', referenceCode)
      .eq('drop_point_id', session.dropPointId)
      .maybeSingle();

    if (!rch) {
      return NextResponse.json({ error: 'Recharge introuvable.' }, { status: 404 });
    }

    if (rch.status === 'COMPLETED') {
      return NextResponse.json({
        success: true,
        status: 'COMPLETED',
        message: 'Recharge déjà confirmée et créditée.',
      });
    }

    const isSasPay = rch.aggregator_name === 'saspay';
    if (isSasPay && isSasPayConfigured() && rch.aggregator_ref) {
      const spStatus = await getSasPayCheckoutStatus(rch.aggregator_ref);
      if (spStatus.ok && spStatus.status === 'SUCCESS') {
        const settled = await completeDropPointRecharge({
          rechargeId: rch.id,
          actorName: `SasPay Verify (${session.name || 'Agent'})`,
        });
        return NextResponse.json({
          success: true,
          status: 'COMPLETED',
          newCredits: settled.newCredits,
          message: `Paiement confirmé ! +${rch.credits_granted} crédits ajoutés.`,
        });
      }
      if (spStatus.status === 'FAILED') {
        await supabaseAdmin
          .from('drop_point_recharges')
          .update({ status: 'FAILED', rejection_reason: `SasPay: ${spStatus.rawStatus || 'FAILED'}` })
          .eq('id', rch.id)
          .eq('status', 'PENDING');
        return NextResponse.json({ success: false, status: 'FAILED', message: 'Le paiement a échoué ou été annulé.' });
      }
      return NextResponse.json({ success: false, status: 'PENDING', message: 'Paiement encore en attente de confirmation.' });
    }

    if (!isCinetPayConfigured()) {
      return NextResponse.json({
        success: false,
        status: rch.status,
        message: 'En attente de validation manuelle.',
      });
    }

    const lookupId = rch.aggregator_ref || rch.payment_token;
    if (!lookupId) {
      return NextResponse.json({
        success: false,
        status: rch.status,
        message: 'Aucune transaction CinetPay associée.',
      });
    }

    const statusRes = await getCinetPayPaymentStatus(lookupId);
    if (!statusRes.ok) {
      return NextResponse.json({
        success: false,
        status: rch.status,
        message: 'Impossible de joindre CinetPay pour le moment.',
      });
    }

    if (statusRes.status === 'SUCCESS') {
      const settled = await completeDropPointRecharge({
        rechargeId: rch.id,
        actorName: `CinetPay Verify (${session.name || 'Agent'})`,
      });
      return NextResponse.json({
        success: true,
        status: 'COMPLETED',
        newCredits: settled.newCredits,
        message: `Paiement confirmé ! +${rch.credits_granted} crédits ajoutés.`,
      });
    }

    if (statusRes.status === 'FAILED') {
      await supabaseAdmin
        .from('drop_point_recharges')
        .update({ status: 'FAILED', rejection_reason: `CinetPay: ${statusRes.rawStatus || 'FAILED'}` })
        .eq('id', rch.id)
        .eq('status', 'PENDING');

      return NextResponse.json({
        success: false,
        status: 'FAILED',
        message: 'Le paiement a échoué ou été annulé sur CinetPay.',
      });
    }

    return NextResponse.json({
      success: false,
      status: 'PENDING',
      message: 'Paiement encore en attente de confirmation sur CinetPay.',
    });
  } catch (err) {
    console.error('[POST /api/drop-points/recharge/verify]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
