/**
 * GET / POST /api/drop-points/recharge
 * Permet à l'agent d'un Point Relais :
 *  - GET  : consulter la tarification des crédits fixée par Mon Colis + son historique de recharges
 *  - POST : initier une recharge autonome par Mobile Money (à partir de 10 $ ou 20 000 FC)
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { rateLimit } from '@/lib/rateLimit';
import { createCinetPayPayment, isCinetPayConfigured } from '@/lib/cinetpay';
import { createSasPayCheckoutSession, createSasPaySoftpay, isSasPayConfigured } from '@/lib/saspay';
import { reportPaymentErrorToAdmin, USER_FRIENDLY_PAYMENT_ERROR } from '@/lib/paymentErrorLogger';

const rechargeSchema = z.object({
  currency: z.enum(['USD', 'FC']),
  amount: z.number().positive('Le montant doit être positif.'),
  paymentMethod: z.enum(['mpesa', 'airtel_money', 'orange_money'], {
    message: 'Opérateur Mobile Money invalide.',
  }),
  phoneNumber: z
    .string()
    .trim()
    .min(8, 'Numéro Mobile Money invalide (min 8 chiffres).')
    .max(20, 'Numéro Mobile Money trop long.'),
});

async function getPricingConfig() {
  const { data } = await supabaseAdmin
    .from('system_settings')
    .select('credit_price_usd, credit_price_fc, min_recharge_usd, min_recharge_fc, credits_per_package, exchange_rate')
    .eq('id', 'global')
    .maybeSingle();

  return {
    creditPriceUsd: Number(data?.credit_price_usd ?? 0.5),
    creditPriceFc: Number(data?.credit_price_fc ?? 1200),
    minRechargeUsd: Math.max(10, Number(data?.min_recharge_usd ?? 10)),
    minRechargeFc: Math.max(20000, Number(data?.min_recharge_fc ?? 20000)),
    creditsPerPackage: Number(data?.credits_per_package ?? 1),
    exchangeRate: Number(data?.exchange_rate ?? 2400),
  };
}

export async function GET() {
  try {
    const session = await getSession();
    if (!session || session.role !== 'point_relais' || !session.dropPointId) {
      return NextResponse.json({ error: 'Accès réservé aux agents Point Relais.' }, { status: 403 });
    }

    const [pricing, rechargesRes, dpRes] = await Promise.all([
      getPricingConfig(),
      supabaseAdmin
        .from('drop_point_recharges')
        .select('id, currency, amount_paid, unit_price, credits_granted, payment_method, phone_number, reference_code, status, created_at, confirmed_at')
        .eq('drop_point_id', session.dropPointId)
        .order('created_at', { ascending: false })
        .limit(15),
      supabaseAdmin
        .from('drop_points')
        .select('credits')
        .eq('id', session.dropPointId)
        .maybeSingle(),
    ]);

    return NextResponse.json({
      pricing,
      credits: Number(dpRes.data?.credits ?? 0),
      recharges: rechargesRes.data || [],
    });
  } catch (err) {
    console.error('[GET /api/drop-points/recharge]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'point_relais' || !session.dropPointId) {
      return NextResponse.json({ error: 'Accès réservé aux agents Point Relais.' }, { status: 403 });
    }

    const rl = rateLimit(request, {
      max: 10,
      windowMs: 60 * 60 * 1000,
      blockDurationMs: 60 * 60 * 1000,
      identifier: `dp-recharge:${session.dropPointId}`,
    });
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Trop de tentatives de recharge. Veuillez patienter.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = rechargeSchema.safeParse({
      ...body,
      amount: Number(body.amount),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Données de recharge invalides.' },
        { status: 400 }
      );
    }

    const { currency, amount, paymentMethod, phoneNumber } = parsed.data;
    const pricing = await getPricingConfig();

    const minAllowed = currency === 'USD' ? pricing.minRechargeUsd : pricing.minRechargeFc;
    if (amount < minAllowed) {
      return NextResponse.json(
        {
          error:
            currency === 'USD'
              ? `Le montant minimum de recharge est de ${minAllowed} $.`
              : `Le montant minimum de recharge est de ${minAllowed.toLocaleString('fr-FR')} FC.`,
        },
        { status: 400 }
      );
    }

    const unitPrice = currency === 'USD' ? pricing.creditPriceUsd : pricing.creditPriceFc;
    const creditsGranted = Math.floor(amount / unitPrice);
    if (creditsGranted <= 0) {
      return NextResponse.json(
        { error: 'Le montant saisi ne permet pas d\'obtenir au moins 1 crédit.' },
        { status: 400 }
      );
    }

    const referenceCode = `RCH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
    const maskedPhone = phoneNumber.length > 4
      ? phoneNumber.slice(-4).padStart(phoneNumber.length, '*')
      : phoneNumber;

    const { data: inserted, error: insertErr } = await supabaseAdmin
      .from('drop_point_recharges')
      .insert({
        drop_point_id: session.dropPointId,
        agent_id: session.userId,
        agent_name: session.name || 'Agent Relais',
        currency,
        amount_paid: amount,
        unit_price: unitPrice,
        credits_granted: creditsGranted,
        payment_method: paymentMethod,
        phone_number: maskedPhone,
        reference_code: referenceCode,
        status: 'PENDING',
      })
      .select('id, reference_code, currency, amount_paid, credits_granted, payment_method, status, created_at')
      .single();

    if (insertErr) {
      console.error('[POST /api/drop-points/recharge]', insertErr);
      if (insertErr.code === '42P01') {
        return NextResponse.json(
          { error: 'Migration SQL manquante (migration_drop_point_self_recharge.sql).' },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: 'Erreur lors de la création de la demande.' }, { status: 500 });
    }

    // Initier le paiement (SasPay en priorité, sinon CinetPay)
    let paymentUrl: string | null = null;
    const appOrigin = process.env.APP_URL || request.nextUrl.origin;

    if (isSasPayConfigured()) {
      try {
        // 1. Essayer d'abord Softpay (push direct sur le téléphone sans redirection)
        const softRes = await createSasPaySoftpay({
          referenceCode,
          amount,
          currency: currency === 'FC' ? 'CDF' : 'USD',
          network: paymentMethod,
          description: `Recharge ${creditsGranted} credits Point Relais (${referenceCode})`,
          customerEmail: session.email || 'relais@moncolis.cd',
          customerName: session.name || 'Agent Relais',
          customerPhone: phoneNumber,
        });

        if (softRes.ok && softRes.paymentId) {
          await supabaseAdmin
            .from('drop_point_recharges')
            .update({
              aggregator_name: 'saspay',
              aggregator_ref: softRes.paymentId,
            })
            .eq('id', inserted.id);

          return NextResponse.json({
            success: true,
            recharge: inserted,
            paymentUrl: null,
            directPush: true,
            message: `Demande envoyée sur votre téléphone (${phoneNumber}). Confirmez avec votre code PIN Mobile Money puis cliquez sur « Vérifier ».`,
          }, { status: 201 });
        }

        // 2. Fallback vers Hosted Checkout si Softpay n'est pas actif sur ce réseau
        const spRes = await createSasPayCheckoutSession({
          referenceCode,
          amount,
          currency: currency === 'FC' ? 'CDF' : 'USD',
          description: `Recharge ${creditsGranted} credits Point Relais (${referenceCode})`,
          customerEmail: session.email || 'relais@moncolis.cd',
          customerName: session.name || 'Agent Relais',
          customerPhone: phoneNumber,
          successUrl: `${appOrigin}/point-relais?rechargeRef=${referenceCode}`,
          cancelUrl: `${appOrigin}/point-relais?rechargeRef=${referenceCode}&status=failed`,
          metadata: { drop_point_id: session.dropPointId, credits: creditsGranted },
        });

        if (spRes.ok && spRes.checkoutUrl) {
          paymentUrl = spRes.checkoutUrl;
          await supabaseAdmin
            .from('drop_point_recharges')
            .update({
              aggregator_name: 'saspay',
              aggregator_ref: spRes.sessionId || null,
              payment_token: spRes.slug || null,
              payment_url: spRes.checkoutUrl,
            })
            .eq('id', inserted.id);
        } else {
          await supabaseAdmin.from('drop_point_recharges').delete().eq('id', inserted.id);
          await reportPaymentErrorToAdmin({
            context: 'Recharge Point Relais (SasPay)',
            errorMessage: spRes.message || 'Impossible de créer la session SasPay.',
            actorName: session.name || session.dropPointId,
            amount,
            currency,
            referenceCode,
          });
          return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
        }
      } catch (spErr: unknown) {
        await supabaseAdmin.from('drop_point_recharges').delete().eq('id', inserted.id);
        const msg = spErr instanceof Error ? spErr.message : 'Erreur de connexion à SasPay.';
        await reportPaymentErrorToAdmin({
          context: 'Recharge Point Relais (SasPay)',
          errorMessage: msg,
          actorName: session.name || session.dropPointId,
          amount,
          currency,
          referenceCode,
        });
        return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
      }
    } else if (isCinetPayConfigured()) {
      const allowUsd = process.env.CINETPAY_ALLOW_USD === 'true';
      const cinetCurrency: 'CDF' | 'USD' = currency === 'USD' && allowUsd ? 'USD' : 'CDF';
      const cinetAmount =
        currency === 'USD' && cinetCurrency === 'CDF'
          ? Math.round(amount * pricing.exchangeRate)
          : amount;

      const appOrigin = process.env.APP_URL || request.nextUrl.origin;
      try {
        const cpRes = await createCinetPayPayment({
          merchantTransactionId: referenceCode,
          amount: cinetAmount,
          currency: cinetCurrency,
          designation: `Recharge ${creditsGranted} credits Point Relais (${referenceCode})`,
          successUrl: `${appOrigin}/point-relais?rechargeRef=${referenceCode}`,
          failedUrl: `${appOrigin}/point-relais?rechargeRef=${referenceCode}&status=failed`,
          notifyUrl: `${appOrigin}/api/payments/cinetpay/webhook`,
          clientPhoneNumber: phoneNumber,
          clientFirstName: session.name || 'Agent',
        });

        if (cpRes.ok && cpRes.paymentUrl) {
          paymentUrl = cpRes.paymentUrl;
          await supabaseAdmin
            .from('drop_point_recharges')
            .update({
              aggregator_name: 'cinetpay',
              aggregator_ref: cpRes.transactionId || null,
              notify_token: cpRes.notifyToken || null,
              payment_token: cpRes.paymentToken || null,
              payment_url: cpRes.paymentUrl,
            })
            .eq('id', inserted.id);
        } else {
          await supabaseAdmin.from('drop_point_recharges').delete().eq('id', inserted.id);
          await reportPaymentErrorToAdmin({
            context: 'Recharge Point Relais',
            errorMessage: cpRes.message || 'Impossible de créer la transaction CinetPay.',
            actorName: session.name || session.dropPointId,
            amount,
            currency,
            referenceCode,
          });
          return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
        }
      } catch (cpErr: unknown) {
        await supabaseAdmin.from('drop_point_recharges').delete().eq('id', inserted.id);
        const msg = cpErr instanceof Error ? cpErr.message : 'Erreur de connexion à CinetPay.';
        await reportPaymentErrorToAdmin({
          context: 'Recharge Point Relais',
          errorMessage: msg,
          actorName: session.name || session.dropPointId,
          amount,
          currency,
          referenceCode,
        });
        return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
      }
    }

    // Notifier l'équipe Mon Colis
    await supabaseAdmin.from('notifications').insert({
      user_id: 'superadmin-master-id',
      type: 'INFO',
      title: 'Recharge Point Relais Mobile Money',
      message: `Point Relais (${session.name || session.dropPointId}) : demande de recharge ${amount} ${currency} (${creditsGranted} crédits) via ${paymentMethod.toUpperCase()} — Réf ${referenceCode}.`,
    });

    return NextResponse.json({
      success: true,
      recharge: inserted,
      paymentUrl,
      message: paymentUrl
        ? `Paiement ${referenceCode} prêt. Finalisez votre paiement pour activer vos +${creditsGranted} crédits.`
        : `Demande ${referenceCode} enregistrée (${creditsGranted} crédits pour ${amount} ${currency}). Le crédit sera activé dès confirmation.`,
    }, { status: 201 });
  } catch (err) {
    console.error('[POST /api/drop-points/recharge]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
