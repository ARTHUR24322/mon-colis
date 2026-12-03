/**
 * GET / POST /api/agence/commissions/pay
 * Permet à l'agence de consulter sa dette de commission (plafond 50 $)
 * et d'initier un virement CinetPay pour débloquer son compte.
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { createCinetPayPayment, isCinetPayConfigured } from '@/lib/cinetpay';
import { createSasPayCheckoutSession, isSasPayConfigured } from '@/lib/saspay';
import { DEFAULT_COMMISSION_CAP_USD, isAgencyCommissionCapReached } from '@/lib/agencyCommissionCap';
import { reportPaymentErrorToAdmin, USER_FRIENDLY_PAYMENT_ERROR } from '@/lib/paymentErrorLogger';

export async function GET() {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Accès réservé aux agences.' }, { status: 403 });
    }
    const agencyId = session.agencyId || session.userId;

    const [agRes, payRes] = await Promise.all([
      supabaseAdmin
        .from('agencies')
        .select('commission_debt_usd, commission_cap_usd')
        .eq('id', agencyId)
        .maybeSingle(),
      supabaseAdmin
        .from('agency_commission_payments')
        .select('id, amount_usd, currency, amount_paid, reference_code, payment_url, status, created_at, confirmed_at')
        .eq('agency_id', agencyId)
        .order('created_at', { ascending: false })
        .limit(10),
    ]);

    const debt = Number(agRes.data?.commission_debt_usd ?? 0);
    const cap = Number(agRes.data?.commission_cap_usd ?? DEFAULT_COMMISSION_CAP_USD);

    return NextResponse.json({
      commissionDebtUsd: debt,
      commissionCapUsd: cap,
      isBlocked: isAgencyCommissionCapReached({ commission_debt_usd: debt, commission_cap_usd: cap }),
      payments: payRes.data || [],
    });
  } catch (err) {
    console.error('[GET /api/agence/commissions/pay]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Accès réservé aux agences.' }, { status: 403 });
    }
    const agencyId = session.agencyId || session.userId;

    const body = await request.json().catch(() => ({}));
    const { data: ag } = await supabaseAdmin
      .from('agencies')
      .select('commission_debt_usd, commission_cap_usd')
      .eq('id', agencyId)
      .maybeSingle();

    const debt = Number(ag?.commission_debt_usd ?? 0);
    if (debt <= 0) {
      return NextResponse.json({ error: 'Aucune commission due actuellement.' }, { status: 400 });
    }

    const requestedAmount = body.amountUsd ? Math.min(debt, Math.max(1, Number(body.amountUsd))) : debt;
    const referenceCode = `COMM-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

    const { data: sys } = await supabaseAdmin
      .from('system_settings')
      .select('exchange_rate')
      .eq('id', 'global')
      .maybeSingle();

    const rate = Number(sys?.exchange_rate ?? 2400);
    const allowUsd = process.env.CINETPAY_ALLOW_USD === 'true';
    const cinetCurrency: 'CDF' | 'USD' = allowUsd ? 'USD' : 'CDF';
    const amountPaid = cinetCurrency === 'CDF' ? Math.round(requestedAmount * rate) : requestedAmount;

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('agency_commission_payments')
      .insert({
        agency_id: agencyId,
        amount_usd: requestedAmount,
        currency: cinetCurrency,
        amount_paid: amountPaid,
        reference_code: referenceCode,
        status: 'PENDING',
      })
      .select('id, reference_code, amount_usd, currency, amount_paid, status')
      .single();

    if (insertErr || !inserted) {
      if (insertErr?.code === '42P01') {
        return NextResponse.json(
          { error: 'Migration SQL manquante (migration_agency_commission_cap.sql).' },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: 'Erreur création paiement commission.' }, { status: 500 });
    }

    let paymentUrl: string | null = null;
    if (isSasPayConfigured()) {
      const appOrigin = process.env.APP_URL || request.nextUrl.origin;
      const sp = await createSasPayCheckoutSession({
        referenceCode,
        amount: requestedAmount,
        currency: 'USD',
        description: `Reglement commission Mon Colis (${referenceCode})`,
        customerEmail: session.email || 'agence@moncolis.cd',
        customerName: session.name || 'Agence',
        successUrl: `${appOrigin}/agence/versements?commRef=${referenceCode}`,
        cancelUrl: `${appOrigin}/agence/versements?commRef=${referenceCode}&status=failed`,
      });

      if (sp.ok && sp.checkoutUrl) {
        paymentUrl = sp.checkoutUrl;
        await supabaseAdmin
          .from('agency_commission_payments')
          .update({
            aggregator_name: 'saspay',
            aggregator_ref: sp.sessionId || null,
            payment_token: sp.slug || null,
            payment_url: sp.checkoutUrl,
          })
          .eq('id', inserted.id);
      } else {
        await reportPaymentErrorToAdmin({
          context: 'Commission Agence (SasPay)',
          errorMessage: sp.message || 'Impossible de générer le lien SasPay.',
          actorName: session.name || agencyId,
          amount: requestedAmount,
          currency: 'USD',
          referenceCode,
        });
        return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
      }
    } else if (isCinetPayConfigured()) {
      const appOrigin = process.env.APP_URL || request.nextUrl.origin;
      const cp = await createCinetPayPayment({
        merchantTransactionId: referenceCode,
        amount: amountPaid,
        currency: cinetCurrency,
        designation: `Reglement commission Mon Colis (${referenceCode})`,
        successUrl: `${appOrigin}/agence/versements?commRef=${referenceCode}`,
        failedUrl: `${appOrigin}/agence/versements?commRef=${referenceCode}&status=failed`,
        notifyUrl: `${appOrigin}/api/payments/cinetpay/webhook`,
        clientFirstName: session.name || 'Agence',
      });

      if (cp.ok && cp.paymentUrl) {
        paymentUrl = cp.paymentUrl;
        await supabaseAdmin
          .from('agency_commission_payments')
          .update({
            aggregator_ref: cp.transactionId || null,
            notify_token: cp.notifyToken || null,
            payment_token: cp.paymentToken || null,
            payment_url: cp.paymentUrl,
          })
          .eq('id', inserted.id);
      } else {
        await reportPaymentErrorToAdmin({
          context: 'Commission Agence',
          errorMessage: cp.message || 'Impossible de générer le lien CinetPay.',
          actorName: session.name || agencyId,
          amount: requestedAmount,
          currency: 'USD',
          referenceCode,
        });
        return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
      }
    }

    return NextResponse.json({
      success: true,
      payment: inserted,
      paymentUrl,
      message: paymentUrl
        ? `Paiement ${referenceCode} prêt. Finalisez sur CinetPay pour débloquer votre compte.`
        : `Demande ${referenceCode} enregistrée.`,
    });
  } catch (err) {
    console.error('[POST /api/agence/commissions/pay]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
