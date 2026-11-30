/**
 * POST /api/wallet/payout
 * L'agence ou le vendeur demande un virement de son solde vers son Mobile Money.
 * Corps : { amountUsd, payoutMethod, payoutNumber, payoutName }
 *
 * NOTE : Pour l'instant le payout est traité manuellement par l'équipe Mon Colis.
 * Quand l'agrégateur sera choisi, on ajoutera ici l'appel à son API de payout.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { getSession } from '@/lib/session-server';
import { requestPayout } from '@/lib/walletService';
import { rateLimit } from '@/lib/rateLimit';

const payoutSchema = z.object({
  amountUsd: z
    .number()
    .positive('Le montant doit être supérieur à 0.')
    .max(50000, 'Montant maximum par demande : 50 000 USD.'),
  payoutMethod: z.enum(['mtn_momo', 'airtel_money', 'bank_transfer'], {
    message: 'Méthode de paiement invalide.',
  }),
  payoutNumber: z
    .string()
    .trim()
    .min(8, 'Numéro Mobile Money invalide.')
    .max(25),
  payoutName: z.string().trim().min(2, 'Nom du titulaire requis.').max(80),
});

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Non authentifié.' }, { status: 401 });
    }

    // Rate limit : max 3 demandes de payout par 24h
    const rl = rateLimit(request, {
      max: 3,
      windowMs: 24 * 60 * 60 * 1000,
      blockDurationMs: 24 * 60 * 60 * 1000,
      identifier: `payout:${session.userId}`,
    });
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Limite de demandes de versement atteinte. Réessayez demain.' },
        { status: 429 }
      );
    }

    let ownerType: 'vendor' | 'agency' | null = null;
    let ownerId = session.userId;

    if (session.role === 'vendeur') {
      ownerType = 'vendor';
    } else if (session.role === 'agence') {
      ownerType = 'agency';
      ownerId = session.agencyId || session.userId;
    } else {
      return NextResponse.json({ error: 'Accès réservé aux vendeurs et agences.' }, { status: 403 });
    }

    const body = await request.json();
    const parsed = payoutSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Données invalides.' },
        { status: 400 }
      );
    }

    const { amountUsd, payoutMethod, payoutNumber, payoutName } = parsed.data;

    const result = await requestPayout({
      ownerType,
      ownerId,
      amountUsd,
      payoutMethod,
      payoutNumber,
      payoutName,
    });

    if (!result.success) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }

    return NextResponse.json({
      success: true,
      requestId: result.requestId,
      message:
        'Votre demande de versement a été enregistrée. ' +
        'L\'équipe Mon Colis traitera votre virement dans les 24-48h ouvrables.',
    });
  } catch (err) {
    console.error('[POST /api/wallet/payout]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
