/**
 * src/lib/cinetpay.ts
 * ─────────────────────────────────────────────────────────────
 * Client serveur sécurisé pour CinetPay Direct API v1.
 * Détecte automatiquement Sandbox (sk_test_ → api.cinetpay.net)
 * vs Production (sk_live_ → api.cinetpay.co).
 *
 * Utilise le module https natif avec IPv4 forcé et 1 retry sur ECONNRESET
 * pour fiabiliser les connexions TLS depuis Node.js.
 */
import https from 'https';
import crypto from 'crypto';

interface CinetPayTokenCache {
  token: string;
  expiresAt: number;
  apiKey: string;
}

let cachedAuth: CinetPayTokenCache | null = null;

export function isCinetPayConfigured(): boolean {
  return Boolean(process.env.CINETPAY_API_KEY && process.env.CINETPAY_API_PASSWORD);
}

export function getCinetPayHostname(): string {
  const apiKey = process.env.CINETPAY_API_KEY || '';
  return apiKey.startsWith('sk_live_') ? 'api.cinetpay.co' : 'api.cinetpay.net';
}

export function isCinetPaySandbox(): boolean {
  return !(process.env.CINETPAY_API_KEY || '').startsWith('sk_live_');
}

function httpsJsonRequest<T = Record<string, unknown>>(
  method: 'GET' | 'POST',
  path: string,
  headers: Record<string, string>,
  bodyObj?: Record<string, unknown>,
  attempt = 1
): Promise<{ httpStatus: number; data: T }> {
  const hostname = getCinetPayHostname();
  const body = bodyObj ? JSON.stringify(bodyObj) : null;

  return new Promise((resolve, reject) => {
    const req = https.request(
      {
        hostname,
        port: 443,
        path,
        method,
        family: 4,
        timeout: 25000,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(body ? { 'Content-Length': String(Buffer.byteLength(body)) } : {}),
          ...headers,
        },
      },
      (res) => {
        let raw = '';
        res.on('data', (chunk) => {
          raw += chunk;
        });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw) as T;
            resolve({ httpStatus: res.statusCode || 500, data: parsed });
          } catch {
            reject(new Error(`Réponse CinetPay non-JSON (${res.statusCode}): ${raw.slice(0, 200)}`));
          }
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('CinetPay timeout (25s)'));
    });

    req.on('error', async (err: NodeJS.ErrnoException) => {
      if (attempt < 2 && ['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN'].includes(err.code || '')) {
        try {
          const retried = await httpsJsonRequest<T>(method, path, headers, bodyObj, attempt + 1);
          resolve(retried);
        } catch (retryErr) {
          reject(retryErr);
        }
        return;
      }
      reject(err);
    });

    if (body) req.write(body);
    req.end();
  });
}

/**
 * Obtient un Bearer access_token via POST /v1/oauth/login (avec mise en cache).
 */
export async function getCinetPayAccessToken(): Promise<string> {
  const apiKey = process.env.CINETPAY_API_KEY;
  const apiPassword = process.env.CINETPAY_API_PASSWORD;

  if (!apiKey || !apiPassword) {
    throw new Error('CINETPAY_API_KEY ou CINETPAY_API_PASSWORD manquant.');
  }

  if (cachedAuth && cachedAuth.apiKey === apiKey && Date.now() < cachedAuth.expiresAt) {
    return cachedAuth.token;
  }

  const { httpStatus, data } = await httpsJsonRequest<{
    code?: number;
    status?: string;
    description?: string;
    access_token?: string;
    expires_in?: number;
    data?: { access_token?: string; expires_in?: number };
  }>('POST', '/v1/oauth/login', {}, {
    api_key: apiKey,
    api_password: apiPassword,
  });

  const token = data.access_token || data.data?.access_token;
  if (httpStatus !== 200 || !token) {
    throw new Error(
      `Échec authentification CinetPay (${data.code ?? httpStatus}): ${data.description || data.status || 'Erreur inconnue'}`
    );
  }

  const expiresInSec = Number(data.expires_in ?? data.data?.expires_in ?? 3600);
  cachedAuth = {
    token,
    apiKey,
    expiresAt: Date.now() + Math.max(60, expiresInSec - 60) * 1000,
  };

  return token;
}

export interface CreateCinetPayPaymentInput {
  merchantTransactionId: string;
  amount: number;
  currency: 'CDF' | 'USD';
  designation: string;
  successUrl: string;
  failedUrl?: string;
  notifyUrl: string;
  clientEmail?: string;
  clientPhoneNumber?: string;
  clientFirstName?: string;
  clientLastName?: string;
}

export interface CreateCinetPayPaymentResult {
  ok: boolean;
  transactionId?: string;
  merchantTransactionId?: string;
  paymentToken?: string;
  notifyToken?: string;
  paymentUrl?: string;
  status?: string;
  message?: string;
}

/**
 * Initialise un paiement CinetPay Direct API v1 (POST /v1/payment).
 */
export async function createCinetPayPayment(
  input: CreateCinetPayPaymentInput
): Promise<CreateCinetPayPaymentResult> {
  const token = await getCinetPayAccessToken();

  const payload: Record<string, unknown> = {
    merchant_transaction_id: input.merchantTransactionId,
    amount: input.currency === 'CDF' ? Math.round(input.amount) : Number(input.amount.toFixed(2)),
    currency: input.currency,
    designation: input.designation.slice(0, 120),
    success_url: input.successUrl,
    failed_url: input.failedUrl || input.successUrl,
    notify_url: input.notifyUrl,
  };

  if (input.clientEmail) payload.client_email = input.clientEmail;
  if (input.clientPhoneNumber) payload.client_phone_number = input.clientPhoneNumber;
  if (input.clientFirstName) payload.client_first_name = input.clientFirstName;
  if (input.clientLastName) payload.client_last_name = input.clientLastName;

  const { httpStatus, data } = await httpsJsonRequest<{
    code?: number;
    status?: string;
    description?: string;
    transaction_id?: string;
    merchant_transaction_id?: string;
    payment_token?: string;
    notify_token?: string;
    payment_url?: string;
    details?: {
      code?: number;
      status?: string;
      message?: string;
    };
  }>('POST', '/v1/payment', { Authorization: `Bearer ${token}` }, payload);

  const detailStatus = data.details?.status || data.status;

  if (httpStatus !== 200 || data.code !== 200 || detailStatus === 'FAILED') {
    return {
      ok: false,
      transactionId: data.transaction_id,
      merchantTransactionId: data.merchant_transaction_id,
      status: detailStatus,
      message: data.details?.message || data.description || 'Paiement refusé par CinetPay.',
    };
  }

  return {
    ok: true,
    transactionId: data.transaction_id,
    merchantTransactionId: data.merchant_transaction_id,
    paymentToken: data.payment_token,
    notifyToken: data.notify_token,
    paymentUrl: data.payment_url,
    status: detailStatus || 'INITIATED',
    message: data.details?.message,
  };
}

export interface CinetPayStatusResult {
  ok: boolean;
  status: 'SUCCESS' | 'PENDING' | 'FAILED' | 'INITIATED' | 'UNKNOWN';
  rawStatus?: string;
  amount?: number;
  currency?: string;
  transactionId?: string;
  merchantTransactionId?: string;
}

/**
 * Interroge CinetPay serveur-à-serveur pour connaître le statut réel d'une transaction.
 */
export async function getCinetPayPaymentStatus(
  transactionIdOrPaymentToken: string
): Promise<CinetPayStatusResult> {
  const token = await getCinetPayAccessToken();
  const { httpStatus, data } = await httpsJsonRequest<{
    code?: number;
    status?: string;
    transaction_id?: string;
    merchant_transaction_id?: string;
    amount?: number | string;
    currency?: string;
    details?: {
      status?: string;
      amount?: number | string;
      currency?: string;
    };
  }>(
    'GET',
    `/v1/payment/${encodeURIComponent(transactionIdOrPaymentToken)}`,
    { Authorization: `Bearer ${token}` }
  );

  if (httpStatus !== 200) {
    return { ok: false, status: 'UNKNOWN' };
  }

  const raw = String(data.details?.status || data.status || 'UNKNOWN').toUpperCase();
  let normalized: CinetPayStatusResult['status'] = 'UNKNOWN';
  if (['SUCCESS', 'ACCEPTED', 'COMPLETED', 'PAID'].includes(raw)) {
    normalized = 'SUCCESS';
  } else if (['FAILED', 'REFUSED', 'CANCELLED', 'EXPIRED'].includes(raw)) {
    normalized = 'FAILED';
  } else if (['INITIATED', 'PENDING', 'PROCESSING'].includes(raw)) {
    normalized = raw === 'INITIATED' ? 'INITIATED' : 'PENDING';
  }

  return {
    ok: true,
    status: normalized,
    rawStatus: raw,
    amount: Number(data.details?.amount ?? data.amount ?? 0) || undefined,
    currency: data.details?.currency || data.currency,
    transactionId: data.transaction_id,
    merchantTransactionId: data.merchant_transaction_id,
  };
}

/**
 * Vérification en temps constant du notify_token envoyé par le webhook CinetPay.
 */
export function verifyCinetPayNotifyToken(expected: string | null | undefined, received: string | null | undefined): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(received, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}
