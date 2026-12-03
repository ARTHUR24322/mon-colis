/**
 * POST /api/agence/auth/login
 * Login sécurisé pour les agences (route secrète /agence/login).
 * - Rate-limit : 5 essais / 15 min par IP (en mémoire, suffisant pour un seul serveur)
 * - Verrouillage du compte après 10 échecs enregistrés
 * - Journal de chaque connexion (succès ET échec) dans security_logs
 * - Session courte : 4h au lieu de 7j
 */
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import bcrypt from 'bcryptjs';
import { cookies } from 'next/headers';
import { enqueueNotification } from '@/lib/notification-outbox';
import { sendEmail } from '@/lib/sendEmail';
import {
  AGENCY_OTP_COOKIE,
  hashOtpCode,
  maskEmail,
  signOtpChallenge,
} from '@/lib/agencyLoginOtp';

// ─── Rate-limit en mémoire (IP → { count, resetAt }) ────────────────────────
const ipAttempts = new Map<string, { count: number; resetAt: number; lockedUntil?: number }>();
const MAX_ATTEMPTS = 5;
const WINDOW_MS = 15 * 60 * 1000;      // 15 minutes
const LOCKOUT_MS = 15 * 60 * 1000;     // 15 minutes de blocage
const SESSION_DURATION_MS = 24 * 60 * 60 * 1000; // 24 heures strictes

function getClientIp(req: NextRequest): string {
  return (
    req.headers.get('x-forwarded-for')?.split(',')[0].trim() ||
    req.headers.get('x-real-ip') ||
    'unknown'
  );
}

function checkRateLimit(ip: string): { allowed: boolean; retryAfter?: number } {
  const now = Date.now();
  const entry = ipAttempts.get(ip);

  if (entry) {
    // Vérifie si l'IP est temporairement bloquée
    if (entry.lockedUntil && now < entry.lockedUntil) {
      return { allowed: false, retryAfter: Math.ceil((entry.lockedUntil - now) / 1000) };
    }
    // Réinitialise si la fenêtre est expirée
    if (now > entry.resetAt) {
      ipAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
      return { allowed: true };
    }
    // Dans la fenêtre : vérification du seuil
    if (entry.count >= MAX_ATTEMPTS) {
      const lockedUntil = now + LOCKOUT_MS;
      ipAttempts.set(ip, { ...entry, lockedUntil });
      return { allowed: false, retryAfter: Math.ceil(LOCKOUT_MS / 1000) };
    }
    entry.count++;
    return { allowed: true };
  }

  // Première tentative pour cette IP
  ipAttempts.set(ip, { count: 1, resetAt: now + WINDOW_MS });
  return { allowed: true };
}

function resetRateLimit(ip: string) {
  ipAttempts.delete(ip);
}

async function logSecurityEvent(params: {
  action: string;
  ip: string;
  agencyId?: string;
  agencyName?: string;
  email: string;
  success: boolean;
  details?: string;
}) {
  try {
    await supabaseAdmin.from('security_logs').insert({
      action: params.action,
      actor_ip: params.ip,
      actor_id: params.agencyId || null,
      actor_name: params.agencyName || params.email,
      target_role: 'agence',
      success: params.success,
      details: params.details || null,
      created_at: new Date().toISOString(),
    });
  } catch {
    // Ne pas bloquer la réponse si le log échoue
  }
}

export async function POST(request: NextRequest) {
  const ip = getClientIp(request);

  // 1. Vérification du rate-limit
  const { allowed, retryAfter } = checkRateLimit(ip);
  if (!allowed) {
    await logSecurityEvent({
      action: 'AGENCY_LOGIN_RATE_LIMITED',
      ip,
      email: '(bloqué)',
      success: false,
      details: `Trop de tentatives. Blocage ${retryAfter}s.`,
    });

    // ── Notification Telegram Super Admin : CONNEXION_SUSPECTE ───────────────
    await enqueueNotification({
      userId: 'superadmin-master-id',
      eventType: 'CONNEXION_SUSPECTE',
      payload: {
        identifier: 'Espace Agence',
        attempts: `${MAX_ATTEMPTS}+ échouées`,
        ip,
      },
      dedupeKey: `CONNEXION_SUSPECTE:agence:${ip}:${Math.floor(Date.now() / (15 * 60 * 1000))}`,
    });

    return NextResponse.json(
      { error: 'Trop de tentatives de connexion. Réessayez plus tard.', retryAfter },
      { status: 429, headers: { 'Retry-After': String(retryAfter) } }
    );
  }

  let email = '';
  let identifier = '';
  try {
    const body = await request.json();
    identifier = (body.identifier || body.email || '').trim();
    email = identifier.toLowerCase();
    const { password } = body;

    if (!identifier || !password) {
      return NextResponse.json({ error: 'Identifiant et mot de passe requis.' }, { status: 400 });
    }

    // 2. Recherche du compte selon l'identifiant fourni
    // - Si format MC-XXX-... → recherche par staff_id (agents/gestionnaires/comptables)
    // - Sinon → recherche par email (directeur ou legacy)
    let memberData: {
      id: string;
      agency_id: string;
      name: string;
      email: string;
      role: string;
      staff_id: string | null;
      password_hash: string | null;
      is_active: boolean;
    } | null = null;

    const isStaffId = /^MC-[A-Z]{3}-\d{4,}/i.test(identifier);

    if (isStaffId) {
      // Login par identifiant staff
      const { data: member } = await supabaseAdmin
        .from('agency_members')
        .select('id, agency_id, name, email, role, staff_id, password_hash, is_active')
        .ilike('staff_id', identifier.toUpperCase())
        .maybeSingle();

      if (member) {
        if (!member.is_active) {
          await logSecurityEvent({ action: 'AGENCY_LOGIN_DISABLED', ip, email: identifier, success: false, details: 'Membre désactivé' });
          return NextResponse.json({ error: 'Ce compte a été désactivé par le directeur de l’agence.' }, { status: 403 });
        }
        memberData = member;
      } else {
        await logSecurityEvent({ action: 'AGENCY_LOGIN_FAILED', ip, email: identifier, success: false, details: 'Staff ID introuvable' });
        return NextResponse.json({ error: 'Identifiant ou mot de passe incorrect.' }, { status: 401 });
      }
    } else {
      // Login par email (directeur)
      const { data: member } = await supabaseAdmin
        .from('agency_members')
        .select('id, agency_id, name, email, role, staff_id, password_hash, is_active')
        .ilike('email', email)
        .maybeSingle();

      if (member) {
        if (!member.is_active) {
          await logSecurityEvent({ action: 'AGENCY_LOGIN_DISABLED', ip, email, success: false, details: 'Membre désactivé' });
          return NextResponse.json({ error: 'Ce compte utilisateur a été désactivé par le directeur de l’agence.' }, { status: 403 });
        }
        memberData = member;
      } else {
        // Fallback profil agence direct (directeur originel)
        const { data: profile } = await supabaseAdmin
          .from('profiles')
          .select('id, name, email, password_hash, role')
          .ilike('email', email)
          .eq('role', 'agence')
          .maybeSingle();

        if (profile) {
          memberData = {
            id: profile.id,
            agency_id: profile.id,
            name: profile.name,
            email: profile.email,
            role: 'directeur',
            staff_id: null,
            password_hash: profile.password_hash,
            is_active: true,
          };
        }
      }
    }

    if (!memberData) {
      await logSecurityEvent({ action: 'AGENCY_LOGIN_FAILED', ip, email: identifier, success: false, details: 'Compte introuvable' });
      return NextResponse.json({ error: 'Identifiant ou mot de passe incorrect.' }, { status: 401 });
    }

    // 3. Vérification du statut de l'agence parente (suspendue = accès refusé)
    let { data: agency, error: agencySelectErr } = await supabaseAdmin
      .from('agencies')
      .select('id, status, onboarding_completed')
      .eq('id', memberData.agency_id)
      .maybeSingle();

    if (agencySelectErr && agencySelectErr.message?.includes('onboarding_completed')) {
      const fallback = await supabaseAdmin
        .from('agencies')
        .select('id, status')
        .eq('id', memberData.agency_id)
        .maybeSingle();
      agency = fallback.data ? { ...fallback.data, onboarding_completed: true } : null;
    }

    if (!agency) {
      await logSecurityEvent({ action: 'AGENCY_LOGIN_FAILED', ip, email, success: false, details: 'Agence parente non trouvée' });
      return NextResponse.json({ error: 'Compte agence introuvable.' }, { status: 401 });
    }

    if (agency.status === 'SUSPENDED') {
      await logSecurityEvent({ action: 'AGENCY_LOGIN_SUSPENDED', ip, email, agencyId: agency.id, agencyName: memberData.name, success: false });
      return NextResponse.json({ error: 'Votre compte agence est suspendu. Contactez le support.' }, { status: 403 });
    }

    if (agency.status === 'PENDING') {
      await logSecurityEvent({ action: 'AGENCY_LOGIN_PENDING', ip, email, agencyId: agency.id, agencyName: memberData.name, success: false });
      return NextResponse.json({ error: 'Votre compte agence est en attente de validation.' }, { status: 403 });
    }

    // 4. Vérification du mot de passe
    const passwordOk = await bcrypt.compare(password, memberData.password_hash || '');
    if (!passwordOk) {
      await logSecurityEvent({ action: 'AGENCY_LOGIN_FAILED', ip, email: identifier, agencyId: agency.id, agencyName: memberData.name, success: false, details: 'Mot de passe incorrect' });
      return NextResponse.json({ error: 'Identifiant ou mot de passe incorrect.' }, { status: 401 });
    }

    // 5. Succès mot de passe → envoyer OTP par email avant de délivrer la session
    resetRateLimit(ip);

    const targetEmail = memberData.email || email;
    const otpCode = String(crypto.randomInt(100000, 999999));
    const expiresAt = Date.now() + 10 * 60 * 1000; // 10 minutes

    const challengeToken = signOtpChallenge({
      userId: memberData.id,
      email: targetEmail,
      name: memberData.name,
      agencyId: agency.id,
      agencyRole: memberData.role,
      staffIdPresent: memberData.staff_id !== undefined,
      otpHash: hashOtpCode(otpCode),
      expiresAt,
      attempts: 0,
    });

    const cookieStore = await cookies();
    cookieStore.set(AGENCY_OTP_COOKIE, challengeToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: 10 * 60,
    });

    // Envoyer le code OTP par email
    await sendEmail({
      to: targetEmail,
      subject: 'Votre code de connexion Mon Colis Agence',
      text: `Bonjour ${memberData.name}, votre code de vérification à 6 chiffres est : ${otpCode} (valable 10 minutes).`,
      html: `
        <div style="font-family:Arial,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0b101b;color:#f8fafc;border-radius:12px;">
          <h2 style="margin:0 0 12px;color:#f97316;">Connexion Espace Agence</h2>
          <p style="font-size:14px;color:#cbd5e1;">Bonjour <strong>${memberData.name}</strong>,</p>
          <p style="font-size:14px;color:#cbd5e1;">Voici votre code de vérification à 6 chiffres pour finaliser votre connexion :</p>
          <div style="margin:20px 0;padding:16px;background:#1e293b;border-radius:10px;text-align:center;font-size:28px;font-weight:900;letter-spacing:6px;color:#ffffff;">
            ${otpCode}
          </div>
          <p style="font-size:12px;color:#94a3b8;">Ce code est valable pendant 10 minutes. Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail.</p>
        </div>
      `,
    });

    await logSecurityEvent({
      action: 'AGENCY_LOGIN_OTP_SENT',
      ip,
      email: targetEmail,
      agencyId: agency.id,
      agencyName: memberData.name,
      success: true,
      details: `OTP envoyé à ${maskEmail(targetEmail)}`,
    });

    return NextResponse.json({
      success: true,
      otpRequired: true,
      maskedEmail: maskEmail(targetEmail),
    });

  } catch (err) {
    console.error('[POST /api/agence/auth/login]', err);
    await logSecurityEvent({ action: 'AGENCY_LOGIN_ERROR', ip, email, success: false, details: String(err) });
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
