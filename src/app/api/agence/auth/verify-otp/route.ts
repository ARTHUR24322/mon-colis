/**
 * POST /api/agence/auth/verify-otp
 * Vérifie le code OTP à 6 chiffres envoyé par email lors de la connexion agence
 * et délivre la session mc_session (24h).
 */
import { NextRequest, NextResponse } from 'next/server';
import { cookies } from 'next/headers';
import { createToken } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
  AGENCY_OTP_COOKIE,
  signOtpChallenge,
  verifyOtpChallengeToken,
  verifyOtpHash,
} from '@/lib/agencyLoginOtp';

const SESSION_DURATION_MS = 24 * 60 * 60 * 1000;

export async function POST(request: NextRequest) {
  try {
    const { otp } = await request.json().catch(() => ({}));
    const code = String(otp || '').trim();

    if (!/^\d{6}$/.test(code)) {
      return NextResponse.json({ error: 'Veuillez saisir un code OTP à 6 chiffres.' }, { status: 400 });
    }

    const cookieStore = await cookies();
    const rawCookie = cookieStore.get(AGENCY_OTP_COOKIE)?.value;
    const challenge = verifyOtpChallengeToken(rawCookie);

    if (!challenge) {
      return NextResponse.json(
        { error: 'Code expiré ou session de vérification invalide. Reconnectez-vous.' },
        { status: 401 }
      );
    }

    if (!verifyOtpHash(challenge.otpHash, code)) {
      const nextAttempts = (challenge.attempts || 0) + 1;
      if (nextAttempts >= 5) {
        cookieStore.delete(AGENCY_OTP_COOKIE);
        return NextResponse.json(
          { error: 'Trop de tentatives incorrectes. Veuillez vous reconnecter.' },
          { status: 429 }
        );
      }

      // Mettre à jour le compteur d'essais dans le cookie signé
      const updatedToken = signOtpChallenge({ ...challenge, attempts: nextAttempts });
      cookieStore.set(AGENCY_OTP_COOKIE, updatedToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: Math.max(60, Math.floor((challenge.expiresAt - Date.now()) / 1000)),
      });

      return NextResponse.json(
        { error: `Code OTP incorrect (${5 - nextAttempts} essai(s) restant(s)).` },
        { status: 401 }
      );
    }

    // Succès : supprimer le cookie OTP et créer la session agence
    cookieStore.delete(AGENCY_OTP_COOKIE);

    if (challenge.staffIdPresent) {
      supabaseAdmin
        .from('agency_members')
        .update({ last_login_at: new Date().toISOString() })
        .eq('id', challenge.userId)
        .then();
    }

    const token = await createToken({
      userId: challenge.userId,
      role: 'agence',
      name: challenge.name,
      email: challenge.email,
      agencyId: challenge.agencyId,
      agencyRole: challenge.agencyRole,
    });

    cookieStore.set('mc_session', token, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: SESSION_DURATION_MS / 1000,
    });

    return NextResponse.json({
      success: true,
      name: challenge.name,
      agencyId: challenge.agencyId,
      agencyRole: challenge.agencyRole,
    });
  } catch (err) {
    console.error('[POST /api/agence/auth/verify-otp]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
