/**
 * walletService.ts
 * ─────────────────────────────────────────────────────────────
 * Service central de gestion des wallets et transactions.
 * Appelé automatiquement à chaque livraison confirmée (OTP validé).
 * Prêt à brancher un agrégateur de paiement ultérieurement.
 */
import { supabaseAdmin } from '@/utils/supabase/admin';
import { incrementAgencyCommissionDebt } from '@/lib/agencyCommissionCap';

// ─── Types ───────────────────────────────────────────────────

export type TransactionType =
  | 'CREDIT_VENDOR'
  | 'CREDIT_AGENCY'
  | 'COMMISSION'
  | 'PREPAYMENT'
  | 'PAYOUT_VENDOR'
  | 'PAYOUT_AGENCY'
  | 'REFUND'
  | 'ADJUSTMENT';

export interface DeliverySettlementParams {
  packageId: string;
  packageCode: string;
  vendorId: string;
  agencyId: string;
  packagePrice: number;    // Prix de la marchandise (USD)
  deliveryPrice: number;   // Frais de livraison bruts (USD)
  isPrepaid: boolean;      // true = vendeur paie la livraison
  exchangeRate?: number;   // Taux FC/USD (défaut: 2400)
}

export interface WalletBalance {
  balanceUsd: number;
  balanceFc: number;
  pendingUsd: number;
  totalEarnedUsd: number;
  totalPaidOutUsd: number;
}

// ─── Utilitaires internes ─────────────────────────────────────

/** Récupère le taux de commission applicable à une agence */
async function getCommissionRate(agencyId: string): Promise<number> {
  // 1. Cherche un taux spécifique à cette agence
  const { data: specific } = await supabaseAdmin
    .from('commission_config')
    .select('commission_rate')
    .eq('agency_id', agencyId)
    .order('effective_from', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (specific?.commission_rate !== undefined) {
    return Number(specific.commission_rate);
  }

  // 2. Fallback : taux global
  const { data: global } = await supabaseAdmin
    .from('commission_config')
    .select('commission_rate')
    .is('agency_id', null)
    .order('effective_from', { ascending: false })
    .limit(1)
    .maybeSingle();

  return Number(global?.commission_rate ?? 0.15);
}

/** Crédite ou débite un wallet (upsert atomique) */
async function adjustWallet(
  ownerType: 'vendor' | 'agency' | 'moncolis',
  ownerId: string,
  deltaUsd: number,
  deltaFc: number,
  deltaEarnedUsd = 0
): Promise<void> {
  // Upsert : crée le wallet s'il n'existe pas encore
  const { data: existing } = await supabaseAdmin
    .from('wallets')
    .select('id, balance_usd, balance_fc, total_earned_usd')
    .eq('owner_type', ownerType)
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (existing) {
    await supabaseAdmin
      .from('wallets')
      .update({
        balance_usd: parseFloat((Number(existing.balance_usd) + deltaUsd).toFixed(2)),
        balance_fc: Math.round(Number(existing.balance_fc) + deltaFc),
        total_earned_usd: parseFloat(
          (Number(existing.total_earned_usd) + deltaEarnedUsd).toFixed(2)
        ),
      })
      .eq('id', existing.id);
  } else {
    await supabaseAdmin.from('wallets').insert({
      owner_type: ownerType,
      owner_id: ownerId,
      balance_usd: Math.max(0, deltaUsd),
      balance_fc: Math.max(0, deltaFc),
      total_earned_usd: Math.max(0, deltaEarnedUsd),
    });
  }
}

// ─── API Principale ───────────────────────────────────────────

/**
 * settleDelivery()
 * ─────────────────
 * Appelé automatiquement quand un colis passe à DELIVERED (OTP validé).
 * Crée 3 transactions et met à jour les wallets.
 *
 * CAS A — is_prepaid = false (destinataire paie tout)
 *   → Versement vendeur  = package_price (complet, sans déduction)
 *   → Commission Moncolis = delivery_price × taux
 *   → Net agence          = delivery_price - commission
 *
 * CAS B — is_prepaid = true (vendeur paie la livraison)
 *   → Versement vendeur  = package_price - delivery_price (déduit)
 *   → Commission Moncolis = delivery_price × taux
 *   → Net agence          = delivery_price - commission
 */
export async function settleDelivery(params: DeliverySettlementParams): Promise<{
  success: boolean;
  vendorAmount: number;
  agencyAmount: number;
  commissionAmount: number;
  error?: string;
}> {
  const {
    packageId, packageCode,
    vendorId, agencyId,
    packagePrice, deliveryPrice,
    isPrepaid,
    exchangeRate = 2400,
  } = params;

  try {
    // ── Calculs ──────────────────────────────────────────────
    const commissionRate = await getCommissionRate(agencyId);
    const commissionAmount = parseFloat((deliveryPrice * commissionRate).toFixed(2));
    const netAgency = parseFloat((deliveryPrice - commissionAmount).toFixed(2));

    // Versement vendeur : plein si destinataire paie, déduit si vendeur prépaid
    const vendorAmount = isPrepaid
      ? parseFloat((packagePrice - deliveryPrice).toFixed(2))
      : parseFloat(packagePrice.toFixed(2));

    const vendorAmountFc = Math.round(vendorAmount * exchangeRate);
    const agencyAmountFc = Math.round(netAgency * exchangeRate);
    const commissionFc   = Math.round(commissionAmount * exchangeRate);

    // ── Insertion des 3 transactions ─────────────────────────
    const txRows = [
      {
        type: 'CREDIT_VENDOR' as TransactionType,
        status: 'SUCCESS',
        amount_usd: vendorAmount,
        amount_fc: vendorAmountFc,
        exchange_rate: exchangeRate,
        from_type: 'agency',
        from_id: agencyId,
        to_type: 'vendor',
        to_id: vendorId,
        package_id: packageId,
        package_code: packageCode,
        notes: isPrepaid
          ? `Versement marchandise (livraison prépayée déduite : -${deliveryPrice} USD)`
          : `Versement marchandise complet (livraison payée par destinataire)`,
      },
      {
        type: 'COMMISSION' as TransactionType,
        status: 'SUCCESS',
        amount_usd: commissionAmount,
        amount_fc: commissionFc,
        exchange_rate: exchangeRate,
        from_type: 'agency',
        from_id: agencyId,
        to_type: 'moncolis',
        to_id: '00000000-0000-0000-0000-000000000000', // Wallet maître Mon Colis
        package_id: packageId,
        package_code: packageCode,
        notes: `Commission Mon Colis ${Math.round(commissionRate * 100)}% sur frais livraison`,
      },
      {
        type: 'CREDIT_AGENCY' as TransactionType,
        status: 'SUCCESS',
        amount_usd: netAgency,
        amount_fc: agencyAmountFc,
        exchange_rate: exchangeRate,
        from_type: 'client',
        from_id: null,
        to_type: 'agency',
        to_id: agencyId,
        package_id: packageId,
        package_code: packageCode,
        notes: `Frais livraison nets (brut ${deliveryPrice} USD - commission ${commissionAmount} USD)`,
      },
    ];

    const { error: txErr } = await supabaseAdmin
      .from('transactions')
      .insert(txRows);

    if (txErr) {
      console.error('[walletService.settleDelivery] Insert transactions:', txErr);
      return { success: false, vendorAmount: 0, agencyAmount: 0, commissionAmount: 0, error: txErr.message };
    }

    // ── Mise à jour des wallets ───────────────────────────────
    await Promise.all([
      adjustWallet('vendor',   vendorId,                               vendorAmount,     vendorAmountFc,  vendorAmount),
      adjustWallet('agency',   agencyId,                               netAgency,        agencyAmountFc,  netAgency),
      adjustWallet('moncolis', '00000000-0000-0000-0000-000000000000', commissionAmount, commissionFc,    commissionAmount),
      incrementAgencyCommissionDebt(agencyId, commissionAmount),
    ]);

    // ── Marquer le colis vendor_paid = true ──────────────────
    await supabaseAdmin
      .from('packages')
      .update({ vendor_paid: true })
      .eq('id', packageId);

    return { success: true, vendorAmount, agencyAmount: netAgency, commissionAmount };

  } catch (err) {
    console.error('[walletService.settleDelivery]', err);
    return {
      success: false,
      vendorAmount: 0,
      agencyAmount: 0,
      commissionAmount: 0,
      error: 'Erreur interne du service de paiement.',
    };
  }
}

/**
 * getWalletBalance()
 * Retourne le solde du wallet d'un propriétaire.
 */
export async function getWalletBalance(
  ownerType: 'vendor' | 'agency' | 'moncolis',
  ownerId: string
): Promise<WalletBalance | null> {
  const { data, error } = await supabaseAdmin
    .from('wallets')
    .select('balance_usd, balance_fc, pending_usd, total_earned_usd, total_paid_out_usd')
    .eq('owner_type', ownerType)
    .eq('owner_id', ownerId)
    .maybeSingle();

  if (error || !data) return null;

  return {
    balanceUsd: Number(data.balance_usd),
    balanceFc: Number(data.balance_fc),
    pendingUsd: Number(data.pending_usd),
    totalEarnedUsd: Number(data.total_earned_usd),
    totalPaidOutUsd: Number(data.total_paid_out_usd),
  };
}

/**
 * requestPayout()
 * L'agence ou le vendeur demande un virement vers son Mobile Money.
 * → Crée une payout_request (statut PENDING, traitée manuellement ou via agrégateur).
 */
export async function requestPayout(params: {
  ownerType: 'vendor' | 'agency';
  ownerId: string;
  amountUsd: number;
  payoutMethod: 'mtn_momo' | 'airtel_money' | 'bank_transfer';
  payoutNumber: string;
  payoutName: string;
}): Promise<{ success: boolean; requestId?: string; error?: string }> {
  const { ownerType, ownerId, amountUsd, payoutMethod, payoutNumber, payoutName } = params;

  // Vérifier que le solde est suffisant
  const wallet = await getWalletBalance(ownerType, ownerId);
  if (!wallet) {
    return { success: false, error: 'Wallet introuvable.' };
  }
  if (wallet.balanceUsd < amountUsd) {
    return {
      success: false,
      error: `Solde insuffisant. Disponible : ${wallet.balanceUsd.toFixed(2)} USD.`,
    };
  }
  if (amountUsd < 1) {
    return { success: false, error: 'Montant minimum de versement : 1 USD.' };
  }

  // Bloquer le solde (déduire du disponible)
  await supabaseAdmin
    .from('wallets')
    .update({
      balance_usd: parseFloat((wallet.balanceUsd - amountUsd).toFixed(2)),
      pending_usd: parseFloat((wallet.pendingUsd + amountUsd).toFixed(2)),
    })
    .eq('owner_type', ownerType)
    .eq('owner_id', ownerId);

  // Créer la demande de payout
  const { data, error } = await supabaseAdmin
    .from('payout_requests')
    .insert({
      owner_type: ownerType,
      owner_id: ownerId,
      amount_usd: amountUsd,
      amount_fc: Math.round(amountUsd * 2400),
      payout_method: payoutMethod,
      payout_number: payoutNumber.slice(-4).padStart(payoutNumber.length, '*'), // masquer
      payout_name: payoutName,
      status: 'PENDING',
    })
    .select('id')
    .single();

  if (error || !data) {
    // Rétablir le solde si l'insert échoue
    await supabaseAdmin
      .from('wallets')
      .update({
        balance_usd: parseFloat((wallet.balanceUsd).toFixed(2)),
        pending_usd: parseFloat((wallet.pendingUsd).toFixed(2)),
      })
      .eq('owner_type', ownerType)
      .eq('owner_id', ownerId);
    return { success: false, error: 'Erreur lors de la création de la demande.' };
  }

  // Notification Super Admin
  await supabaseAdmin.from('notifications').insert({
    user_id: 'superadmin-master-id',
    type: 'INFO',
    title: 'Nouvelle demande de versement',
    message: `${ownerType === 'vendor' ? 'Vendeur' : 'Agence'} (${ownerId}) demande un versement de ${amountUsd} USD via ${payoutMethod}.`,
  });

  return { success: true, requestId: data.id };
}
