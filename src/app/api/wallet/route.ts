/**
 * GET /api/wallet
 * Retourne le solde du wallet de l'utilisateur connecté (vendeur ou agence).
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { getWalletBalance } from '@/lib/walletService';

export async function GET(_request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Non authentifié.' }, { status: 401 });
    }

    let ownerType: 'vendor' | 'agency' | null = null;
    let ownerId: string = session.userId;

    if (session.role === 'vendeur') {
      ownerType = 'vendor';
    } else if (session.role === 'agence') {
      ownerType = 'agency';
      ownerId = session.agencyId || session.userId;
    } else {
      return NextResponse.json({ error: 'Accès réservé aux vendeurs et agences.' }, { status: 403 });
    }

    const balance = await getWalletBalance(ownerType, ownerId);

    // Si le wallet n'existe pas encore → solde à zéro
    return NextResponse.json({
      ownerType,
      ownerId,
      balanceUsd: balance?.balanceUsd ?? 0,
      balanceFc: balance?.balanceFc ?? 0,
      pendingUsd: balance?.pendingUsd ?? 0,
      totalEarnedUsd: balance?.totalEarnedUsd ?? 0,
      totalPaidOutUsd: balance?.totalPaidOutUsd ?? 0,
    });
  } catch (err) {
    console.error('[GET /api/wallet]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
