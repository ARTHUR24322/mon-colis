import fs from 'fs';
import path from 'path';

export interface SendEmailOptions {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName?: string;
}

export interface SendEmailResult {
  sent: boolean;
  provider?: 'gmail' | 'resend';
  error?: string;
}

function readEnvFallback(key: string): string {
  const direct = process.env[key];
  if (direct) return direct;
  try {
    const envPath = path.join(process.cwd(), '.env.local');
    if (fs.existsSync(envPath)) {
      const content = fs.readFileSync(envPath, 'utf8');
      const regex = new RegExp(`^${key}=["']?(.*?)["']?$`, 'm');
      const match = content.match(regex);
      if (match?.[1]) return match[1].trim();
    }
  } catch {
    // ignore
  }
  return '';
}

/**
 * Envoie un e-mail via Gmail (Nodemailer) avec fallback automatique sur Resend.
 */
export async function sendEmail({
  to,
  subject,
  html,
  text,
  fromName = 'Moncolis',
}: SendEmailOptions): Promise<SendEmailResult> {
  const gmailUser = readEnvFallback('GMAIL_USER') || readEnvFallback('EMAIL_USER');
  const gmailPass = readEnvFallback('GMAIL_APP_PASSWORD') || readEnvFallback('EMAIL_PASSWORD');

  if (gmailUser && gmailPass) {
    try {
      const nodemailer = await import('nodemailer');
      const transporter = nodemailer.createTransport({
        service: 'gmail',
        auth: { user: gmailUser, pass: gmailPass },
      });

      await transporter.sendMail({
        from: `"${fromName}" <${gmailUser}>`,
        to,
        subject,
        text,
        html,
      });

      return { sent: true, provider: 'gmail' };
    } catch (err) {
      console.warn('[sendEmail] Échec Nodemailer/Gmail, tentative Resend :', (err as Error)?.message);
    }
  }

  const resendKey = readEnvFallback('RESEND_API_KEY');
  if (resendKey) {
    try {
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: `${fromName} <onboarding@resend.dev>`,
          to,
          subject,
          html,
          text,
        }),
      });

      if (res.ok) {
        return { sent: true, provider: 'resend' };
      }
      const errBody = await res.text().catch(() => '');
      console.warn('[sendEmail] Erreur Resend :', res.status, errBody);
      return { sent: false, error: `Resend error ${res.status}` };
    } catch (err) {
      console.warn('[sendEmail] Échec Resend :', (err as Error)?.message);
      return { sent: false, error: (err as Error)?.message };
    }
  }

  console.warn('[sendEmail] Aucun service email configuré (GMAIL_USER/PASS ou RESEND_API_KEY manquant).');
  return { sent: false, error: 'Aucun fournisseur email configuré' };
}
