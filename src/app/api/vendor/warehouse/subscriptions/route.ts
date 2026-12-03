/**
 * API /api/vendor/warehouse/subscriptions
 * Gestion des abonnements de stockage côté vendeur.
 * Réservation atomique (Bug 2.1) et parcours demande -> réservé -> acceptation agence.
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin as supabase } from '@/utils/supabase/admin';
import { fulfillmentService } from '@/lib/fulfillment-service';
import { createCinetPayPayment, isCinetPayConfigured } from '@/lib/cinetpay';
import { createSasPayCheckoutSession, createSasPaySoftpay, isSasPayConfigured } from '@/lib/saspay';
import { reportPaymentErrorToAdmin, USER_FRIENDLY_PAYMENT_ERROR } from '@/lib/paymentErrorLogger';

export async function GET(req: NextRequest) {
  try {
    const session = await getSession();
    const vendorId = session?.role === 'vendeur' ? session.userId : req.nextUrl.searchParams.get('vendorId');

    if (!vendorId) {
      return NextResponse.json({ error: 'Identifiant vendeur requis.' }, { status: 400 });
    }

    // Expirer automatiquement les demandes PENDING dépassées (48h)
    await fulfillmentService.expireOldReservations();

    const { data: subs, error: subsErr } = await supabase
      .from('vendor_storage_subscriptions')
      .select('*, agency_storage_spaces(*)')
      .eq('vendor_id', vendorId)
      .order('created_at', { ascending: false });

    if (subsErr) {
      console.warn('Subscriptions fetch warning:', subsErr.message);
      return NextResponse.json({ subscriptions: [] });
    }

    const rawSubs = subs || [];
    const agencyIds = [...new Set(rawSubs.map(s => s.agency_id).filter(Boolean))];
    const agencyMap = new Map<string, { name: string; phone: string; address: string }>();

    if (agencyIds.length > 0) {
      const [{ data: profs }, { data: agencies }] = await Promise.all([
        supabase.from('profiles').select('id, name, phone, address').in('id', agencyIds),
        supabase.from('agencies').select('id, phone, address').in('id', agencyIds),
      ]);
      const profMap = new Map((profs || []).map(p => [p.id, p]));
      const agMap = new Map((agencies || []).map(a => [a.id, a]));

      agencyIds.forEach(id => {
        const p = profMap.get(id);
        const a = agMap.get(id);
        agencyMap.set(id, {
          name: p?.name || 'Agence',
          phone: p?.phone || a?.phone || '',
          address: a?.address || p?.address || ''
        });
      });
    }

    const formatted = rawSubs.map(s => {
      const ag = agencyMap.get(s.agency_id);
      const space = s.agency_storage_spaces;
      return {
        id: s.id,
        vendorId: s.vendor_id,
        agencyId: s.agency_id,
        agencyName: ag?.name || 'Agence',
        agencyPhone: ag?.phone || '',
        agencyAddress: ag?.address || '',
        storageSpaceId: s.storage_space_id,
        spaceName: space?.name || 'Emplacement',
        slotsCount: s.slots_count || 1,
        pricePaid: Number(s.price_paid || 0),
        currency: s.currency || 'USD',
        status: s.status,
        rejectionReason: s.rejection_reason || null,
        expiresAt: s.expires_at || null,
        startDate: s.start_date,
        endDate: s.end_date,
        autoRenew: s.auto_renew,
        notes: s.notes,
        createdAt: s.created_at
      };
    });

    return NextResponse.json({ subscriptions: formatted });
  } catch (err: any) {
    console.error('[GET /api/vendor/warehouse/subscriptions]', err);
    return NextResponse.json({ error: 'Erreur interne du serveur.' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getSession();
    if (!session || (session.role !== 'vendeur' && session.role !== 'superadmin')) {
      return NextResponse.json({ error: 'Accès réservé aux vendeurs.' }, { status: 403 });
    }

    // Lecture unique et sécurisée du body
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      return NextResponse.json({ error: 'Corps de requête JSON invalide.' }, { status: 400 });
    }

    const vendorId = session.role === 'vendeur' ? session.userId : (body.vendorId || session.userId);
    const { storageSpaceId, slotsCount = 1, months = 1, notes, phoneNumber, paymentMethod } = body;

    if (!storageSpaceId) {
      return NextResponse.json({ error: 'Identifiant de l’espace requis.' }, { status: 400 });
    }

    // Appel au service de réservation atomique
    const result = await fulfillmentService.reserveStorageSpace({
      vendorId,
      storageSpaceId,
      slotsCount: parseInt(slotsCount, 10) || 1,
      months: parseInt(months, 10) || 1,
      notes,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    // Initier le paiement (SasPay en priorité, sinon CinetPay)
    let paymentUrl: string | null = null;
    if (isSasPayConfigured()) {
      try {
        const subId = (result as { subscription?: { id?: string }; subscription_id?: string }).subscription?.id
          || (result as { subscription_id?: string }).subscription_id;
        const { data: space } = await supabase
          .from('agency_storage_spaces')
          .select('agency_id, monthly_price_usd, title')
          .eq('id', storageSpaceId)
          .maybeSingle();

        const { data: sys } = await supabase
          .from('system_settings')
          .select('exchange_rate')
          .eq('id', 'global')
          .maybeSingle();

        const rate = Number(sys?.exchange_rate ?? 2400);
        const totalUsd = Number(space?.monthly_price_usd ?? 10) * (parseInt(slotsCount, 10) || 1) * (parseInt(months, 10) || 1);
        const refCode = `WH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const appOrigin = process.env.APP_URL || req.nextUrl.origin;

        const phoneStr = typeof phoneNumber === 'string' ? phoneNumber.trim() : '';
        const net = (['mpesa', 'airtel_money', 'orange_money'].includes(paymentMethod) ? paymentMethod : 'mpesa') as 'mpesa' | 'airtel_money' | 'orange_money';

        // 1. Essayer Softpay (push direct sur téléphone sans redirection)
        if (phoneStr.length >= 8) {
          const soft = await createSasPaySoftpay({
            referenceCode: refCode,
            amount: totalUsd,
            currency: 'USD',
            network: net,
            description: `Location entrepot ${space?.title || ''} (${refCode})`,
            customerEmail: session.email || 'vendeur@moncolis.cd',
            customerName: session.name || 'Vendeur',
            customerPhone: phoneStr,
          });
          if (soft.ok && soft.paymentId) {
            await supabase.from('transactions').insert({
              type: 'PREPAYMENT',
              status: 'PENDING',
              amount_usd: totalUsd,
              amount_fc: Math.round(totalUsd * rate),
              exchange_rate: rate,
              from_type: 'vendor',
              from_id: vendorId,
              to_type: 'agency',
              to_id: space?.agency_id || null,
              aggregator_name: 'saspay',
              aggregator_ref: soft.paymentId,
              notes: `WH_SUB:${subId || ''}|REF:${refCode}`,
            });
            return NextResponse.json({
              ...result,
              paymentUrl: null,
              directPush: true,
              message: `Demande envoyée sur votre téléphone (${phoneStr}). Confirmez avec votre code PIN Mobile Money.`,
            });
          }
        }

        // 2. Fallback Hosted Checkout
        const sp = await createSasPayCheckoutSession({
          referenceCode: refCode,
          amount: totalUsd,
          currency: 'USD',
          description: `Location entrepot ${space?.title || ''} (${refCode})`,
          customerEmail: session.email || 'vendeur@moncolis.cd',
          customerName: session.name || 'Vendeur',
          customerPhone: typeof phoneNumber === 'string' ? phoneNumber.trim() : undefined,
          successUrl: `${appOrigin}/dashboard/vendeur?warehouseRef=${refCode}`,
          cancelUrl: `${appOrigin}/dashboard/vendeur?warehouseRef=${refCode}&status=failed`,
          metadata: { subscription_id: subId || '' },
        });

        if (sp.ok && sp.checkoutUrl) {
          paymentUrl = sp.checkoutUrl;
          await supabase.from('transactions').insert({
            type: 'PREPAYMENT',
            status: 'PENDING',
            amount_usd: totalUsd,
            amount_fc: Math.round(totalUsd * rate),
            exchange_rate: rate,
            from_type: 'vendor',
            from_id: vendorId,
            to_type: 'agency',
            to_id: space?.agency_id || null,
            aggregator_name: 'saspay',
            aggregator_ref: sp.sessionId || refCode,
            payment_token: sp.slug || null,
            payment_url: sp.checkoutUrl,
            notes: `WH_SUB:${subId || ''}|REF:${refCode}`,
          });
        } else {
          await reportPaymentErrorToAdmin({
            context: 'Entrepôt Vendeur (SasPay)',
            errorMessage: sp.message || 'Impossible de générer le lien SasPay.',
            actorName: session.name || vendorId,
            amount: totalUsd,
            currency: 'USD',
            referenceCode: refCode,
          });
          return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
        }
      } catch (spErr) {
        const msg = spErr instanceof Error ? spErr.message : 'Erreur SasPay entrepôt';
        await reportPaymentErrorToAdmin({
          context: 'Entrepôt Vendeur (SasPay)',
          errorMessage: msg,
          actorName: session.name || vendorId,
        });
        return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
      }
    } else if (isCinetPayConfigured()) {
      try {
        const subId = (result as { subscription?: { id?: string }; subscription_id?: string }).subscription?.id
          || (result as { subscription_id?: string }).subscription_id;
        const { data: space } = await supabase
          .from('agency_storage_spaces')
          .select('agency_id, monthly_price_usd, title')
          .eq('id', storageSpaceId)
          .maybeSingle();

        const { data: sys } = await supabase
          .from('system_settings')
          .select('exchange_rate')
          .eq('id', 'global')
          .maybeSingle();

        const rate = Number(sys?.exchange_rate ?? 2400);
        const totalUsd = Number(space?.monthly_price_usd ?? 10) * (parseInt(slotsCount, 10) || 1) * (parseInt(months, 10) || 1);
        const allowUsd = process.env.CINETPAY_ALLOW_USD === 'true';
        const cinetCurrency: 'CDF' | 'USD' = allowUsd ? 'USD' : 'CDF';
        const cinetAmount = cinetCurrency === 'CDF' ? Math.round(totalUsd * rate) : totalUsd;
        const refCode = `WH-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
        const appOrigin = process.env.APP_URL || req.nextUrl.origin;

        const cp = await createCinetPayPayment({
          merchantTransactionId: refCode,
          amount: cinetAmount,
          currency: cinetCurrency,
          designation: `Location entrepot ${space?.title || ''} (${refCode})`,
          successUrl: `${appOrigin}/dashboard/vendeur?warehouseRef=${refCode}`,
          failedUrl: `${appOrigin}/dashboard/vendeur?warehouseRef=${refCode}&status=failed`,
          notifyUrl: `${appOrigin}/api/payments/cinetpay/webhook`,
          clientPhoneNumber: typeof phoneNumber === 'string' ? phoneNumber.trim() : undefined,
          clientFirstName: session.name || 'Vendeur',
        });

        if (cp.ok && cp.paymentUrl) {
          paymentUrl = cp.paymentUrl;
          await supabase.from('transactions').insert({
            type: 'PREPAYMENT',
            status: 'PENDING',
            amount_usd: totalUsd,
            amount_fc: Math.round(totalUsd * rate),
            exchange_rate: rate,
            from_type: 'vendor',
            from_id: vendorId,
            to_type: 'agency',
            to_id: space?.agency_id || null,
            aggregator_name: 'cinetpay',
            aggregator_ref: cp.transactionId || refCode,
            notify_token: cp.notifyToken || null,
            payment_token: cp.paymentToken || null,
            payment_url: cp.paymentUrl,
            notes: `WH_SUB:${subId || ''}|REF:${refCode}`,
          });
        } else {
          await reportPaymentErrorToAdmin({
            context: 'Entrepôt Vendeur',
            errorMessage: cp.message || 'Impossible de générer le lien de paiement.',
            actorName: session.name || vendorId,
            amount: totalUsd,
            currency: 'USD',
            referenceCode: refCode,
          });
          return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
        }
      } catch (cpErr) {
        const msg = cpErr instanceof Error ? cpErr.message : 'Erreur CinetPay entrepôt';
        await reportPaymentErrorToAdmin({
          context: 'Entrepôt Vendeur',
          errorMessage: msg,
          actorName: session.name || vendorId,
        });
        return NextResponse.json({ error: USER_FRIENDLY_PAYMENT_ERROR }, { status: 502 });
      }
    }

    return NextResponse.json({ ...result, paymentUrl });
  } catch (err: any) {
    console.error('[POST /api/vendor/warehouse/subscriptions]', err);
    return NextResponse.json({ error: 'Erreur interne du serveur.' }, { status: 500 });
  }
}
