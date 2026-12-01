/**
 * POST /api/agence/commissions/verify
 * Vérifie le statut d'un paiement de commission CinetPay et débloque l'agence.
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getCinetPayPaymentStatus, isCinetPayConfigured } from '@/lib/cinetpay';
import { completeAgencyCommissionPayment } from '@/lib/agencyCommissionCap';

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Accès réservé aux agences.' }, { status: 403 });
    }
    const agencyId = session.agencyId || session.userId;

    const { referenceCode } = await request.json().catch(() => ({}));
    if (!referenceCode) {
      return NextResponse.json({ error: 'referenceCode requis.' }, { status: 400 });
    }

    const { data: pay } = await supabaseAdmin
      .from('agency_commission_payments')
      .select('id, status, aggregator_ref, payment_token, amount_usd')
      .eq('reference_code', referenceCode)
      .eq('agency_id', agencyId)
      .maybeSingle();

    if (!pay) {
      return NextResponse.json({ error: 'Paiement introuvable.' }, { status: 404 });
    }

    if (pay.status === 'COMPLETED') {
      return NextResponse.json({ success: true, status: 'COMPLETED', message: 'Commission déjà réglée.' });
    }

    if (!isCinetPayConfigured()) {
      return NextResponse.json({ success: false, status: pay.status, message: 'CinetPay non configuré.' });
    }

    const lookupId = pay.aggregator_ref || pay.payment_token;
    if (!lookupId) {
      return NextResponse.json({ success: false, status: pay.status, message: 'Transaction CinetPay absente.' });
    }

    const statusRes = await getCinetPayPaymentStatus(lookupId);
    if (statusRes.ok && statusRes.status === 'SUCCESS') {
      const settled = await completeAgencyCommissionPayment({
        paymentId: pay.id,
        actorName: `CinetPay Verify (${session.name || 'Agence'})`,
      });
      return NextResponse.json({
        success: true,
        status: 'COMPLETED',
        newDebt: settled.newDebt,
        message: `Commission de ${pay.amount_usd} $ réglée ! Votre agence est débloquée.`,
      });
    }

    return NextResponse.json({
      success: false,
      status: statusRes.status,
      message: statusRes.status === 'FAILED' ? 'Paiement échoué sur CinetPay.' : 'Paiement en attente.',
    });
  } catch (err) {
    console.error('[POST /api/agence/commissions/verify]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
