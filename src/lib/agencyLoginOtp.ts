/**
 * src/lib/agencyLoginOtp.ts
 * ─────────────────────────────────────────────────────────────
 * Gestion sécurisée du challenge OTP par email lors de la connexion agence.
 * Stocke le hash du code OTP dans un cookie httpOnly signé HMAC-SHA256.
 */
import crypto from 'crypto';

export const AGENCY_OTP_COOKIE = 'mc_agency_otp';

export interface AgencyOtpChallenge {
  userId: string;
  email: string;
  name: string;
  agencyId: string;
  agencyRole: string;
  staffIdPresent?: boolean;
  otpHash: string;
  expiresAt: number;
  attempts: number;
}

function getSecret(): string {
  return process.env.SESSION_SECRET || 'moncolis_fallback_otp_secret_dev_only';
}

export function hashOtpCode(code: string): string {
  return crypto.createHmac('sha256', getSecret()).update(code.trim()).digest('hex');
}

export function verifyOtpHash(expectedHash: string, inputCode: string): boolean {
  const actualHash = hashOtpCode(inputCode);
  const a = Buffer.from(expectedHash, 'hex');
  const b = Buffer.from(actualHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function signOtpChallenge(payload: AgencyOtpChallenge): string {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyOtpChallengeToken(token: string | undefined): AgencyOtpChallenge | null {
  if (!token || !token.includes('.')) return null;
  const [data, sig] = token.split('.');
  if (!data || !sig) return null;

  const expectedSig = crypto.createHmac('sha256', getSecret()).update(data).digest('base64url');
  const a = Buffer.from(sig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as AgencyOtpChallenge;
    if (!parsed.expiresAt || Date.now() > parsed.expiresAt) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}
