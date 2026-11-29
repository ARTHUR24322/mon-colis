import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { rateLimit } from '@/lib/rateLimit';

export interface DeveloperApiKeyRecord {
  id: string;
  app_name: string;
  environment: 'test' | 'live';
  key_prefix: string;
  vendor_id: string | null;
  status: 'PENDING' | 'ACTIVE' | 'REVOKED' | 'SUSPENDED';
  webhook_url: string | null;
  requests_count: number;
}

export function hashApiKey(rawKey: string): string {
  return crypto.createHash('sha256').update(rawKey.trim()).digest('hex');
}

export function generateRawApiKey(environment: 'test' | 'live'): {
  rawKey: string;
  keyPrefix: string;
  keyHash: string;
} {
  const randomHex = crypto.randomBytes(24).toString('hex');
  const prefix = environment === 'live' ? 'mk_live_' : 'mk_test_';
  const rawKey = `${prefix}${randomHex}`;
  return {
    rawKey,
    keyPrefix: rawKey.slice(0, 16),
    keyHash: hashApiKey(rawKey),
  };
}

export function extractApiKeyFromRequest(request: NextRequest): string | null {
  const headerKey = request.headers.get('x-api-key')?.trim();
  if (headerKey) return headerKey;

  const authHeader = request.headers.get('authorization')?.trim();
  if (authHeader && authHeader.toLowerCase().startsWith('bearer ')) {
    return authHeader.slice(7).trim();
  }
  return null;
}

export async function requireDeveloperApiKey(
  request: NextRequest
): Promise<{ ok: true; apiKey: DeveloperApiKeyRecord } | { ok: false; response: NextResponse }> {
  const rawKey = extractApiKeyFromRequest(request);
  if (!rawKey || (!rawKey.startsWith('mk_test_') && !rawKey.startsWith('mk_live_'))) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Clé API manquante ou invalide.',
          code: 'UNAUTHORIZED',
          hint: 'Fournissez votre clé via le header "x-api-key" ou "Authorization: Bearer mk_test_...".',
        },
        { status: 401 }
      ),
    };
  }

  const keyHash = hashApiKey(rawKey);
  const { data: keyRecord, error } = await supabaseAdmin
    .from('developer_api_keys')
    .select('id, app_name, environment, key_prefix, vendor_id, status, webhook_url, requests_count')
    .eq('key_hash', keyHash)
    .maybeSingle();

  if (error || !keyRecord) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: 'Clé API non reconnue.', code: 'INVALID_API_KEY' },
        { status: 401 }
      ),
    };
  }

  if (keyRecord.status === 'PENDING') {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Cette clé API Production est en attente de validation par Moncolis.',
          code: 'API_KEY_PENDING',
        },
        { status: 403 }
      ),
    };
  }

  if (keyRecord.status !== 'ACTIVE') {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: `Clé API désactivée (statut : ${keyRecord.status}).`,
          code: 'API_KEY_INACTIVE',
        },
        { status: 403 }
      ),
    };
  }

  const rl = rateLimit(request, {
    max: 60,
    windowMs: 60_000,
    blockDurationMs: 5 * 60_000,
    identifier: `devapi:${keyRecord.id}`,
  });

  if (!rl.success) {
    return {
      ok: false,
      response: NextResponse.json(
        {
          error: 'Limite de requêtes dépassée (max 60 req/min).',
          code: 'RATE_LIMIT_EXCEEDED',
        },
        { status: 429 }
      ),
    };
  }

  // Mise à jour asynchrone des statistiques d'utilisation
  void supabaseAdmin
    .from('developer_api_keys')
    .update({
      last_used_at: new Date().toISOString(),
      requests_count: Number(keyRecord.requests_count || 0) + 1,
    })
    .eq('id', keyRecord.id);

  return {
    ok: true,
    apiKey: keyRecord as DeveloperApiKeyRecord,
  };
}
