/**
 * src/lib/saspay.ts
 * ─────────────────────────────────────────────────────────────
 * Client serveur sécurisé pour SasPay (https://api.saspay.me/api/v1).
 * Supporte nativement USD et CDF sans blocage IP pour les paiements entrants.
 */
import https from 'https';
import crypto from 'crypto';

export function isSasPayConfigured(): boolean {
  return Boolean(process.env.SASPAY_API_KEY);
}

function getSasPayHostname(): string {
  const key = process.env.SASPAY_API_KEY || '';
  return key.startsWith('sk_test_') ? 'sandbox-api.saspay.me' : 'api.saspay.me';
}

function saspayRequest<T = Record<string, unknown>>(
  method: 'GET' | 'POST',
  path: string,
  bodyObj?: Record<string, unknown>,
  idempotencyKey?: string
): Promise<{ httpStatus: number; data: T }> {
  const apiKey = process.env.SASPAY_API_KEY;
  if (!apiKey) {
    return Promise.reject(new Error('SASPAY_API_KEY manquant.'));
  }

  const body = bodyObj ? JSON.stringify(bodyObj) : null;

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname: getSasPayHostname(),
        port: 443,
        path: `/api/v1${path}`,
        method,
        family: 4,
        timeout: 25000,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`,
          ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
          ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}),
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (c) => {
          raw += c;
        });
        res.on('end', () => {
          try {
            resolve({ httpStatus: res.statusCode || 500, data: JSON.parse(raw) as T });
          } catch {
            reject(new Error(`Réponse SasPay non-JSON (${res.statusCode}): ${raw.slice(0, 200)}`));
          }
        });
      }
    );

    req.on('timeout', () => req.destroy(new Error('SasPay timeout (25s)')));
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

export interface CreateSasPayCheckoutInput {
  referenceCode: string;
  amount: number;
  currency: 'USD' | 'CDF';
  description: string;
  customerEmail: string;
  customerName: string;
  customerPhone?: string;
  successUrl: string;
  cancelUrl?: string;
  metadata?: Record<string, unknown>;
}

export interface CreateSasPayCheckoutResult {
  ok: boolean;
  sessionId?: string;
  slug?: string;
  checkoutUrl?: string;
  message?: string;
}

export async function createSasPayCheckoutSession(
  input: CreateSasPayCheckoutInput
): Promise<CreateSasPayCheckoutResult> {
  const { httpStatus, data } = await saspayRequest<{
    success?: boolean;
    data?: {
      id?: string;
      slug?: string;
      checkout_url?: string;
    };
    error?: unknown;
    message?: string;
  }>(
    'POST',
    '/checkout-sessions/',
    {
      amount: input.currency === 'CDF' ? String(Math.round(input.amount)) : input.amount.toFixed(2),
      currency: input.currency,
      description: input.description.slice(0, 120),
      customer_email: input.customerEmail || 'client@moncolis.cd',
      customer_name: input.customerName || 'Client Moncolis',
      ...(input.customerPhone ? { customer_phone: input.customerPhone } : {}),
      success_url: input.successUrl,
      cancel_url: input.cancelUrl || input.successUrl,
      metadata: {
        reference_code: input.referenceCode,
        ...(input.metadata || {}),
      },
    },
    `${input.referenceCode}-${crypto.randomUUID()}`
  );

  if (!data?.success || !data.data?.checkout_url || httpStatus >= 400) {
    return {
      ok: false,
      message: data?.message || (data?.error ? JSON.stringify(data.error) : `Erreur SasPay (${httpStatus})`),
    };
  }

  return {
    ok: true,
    sessionId: data.data.id,
    slug: data.data.slug,
    checkoutUrl: data.data.checkout_url,
  };
}

export async function getSasPayCheckoutStatus(sessionId: string): Promise<{
  ok: boolean;
  status: 'SUCCESS' | 'PENDING' | 'FAILED';
  rawStatus?: string;
}> {
  const { httpStatus, data } = await saspayRequest<{
    success?: boolean;
    data?: { status?: string; transaction?: { status?: string } | null };
  }>('GET', `/checkout-sessions/${encodeURIComponent(sessionId)}/`);

  if (httpStatus >= 400 || !data?.success) {
    return { ok: false, status: 'PENDING' };
  }

  const raw = String(data.data?.transaction?.status || data.data?.status || 'PENDING').toUpperCase();
  if (['SUCCESS', 'SUCCEEDED', 'COMPLETED', 'PAID'].includes(raw)) {
    return { ok: true, status: 'SUCCESS', rawStatus: raw };
  }
  if (['FAILED', 'CANCELLED', 'EXPIRED'].includes(raw)) {
    return { ok: true, status: 'FAILED', rawStatus: raw };
  }
  return { ok: true, status: 'PENDING', rawStatus: raw };
}
