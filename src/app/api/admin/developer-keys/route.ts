import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { requireAdminSession } from '@/lib/adminSession';
import { generateRawApiKey } from '@/lib/developerApiAuth';
import { logFinancialAudit } from '@/utils/auditLogger';

const updateKeySchema = z.object({
  id: z.string().uuid('ID de clé invalide.'),
  action: z.enum(['APPROVE', 'SUSPEND', 'ACTIVATE', 'REVOKE', 'REGENERATE', 'LINK_VENDOR']),
  vendorId: z.string().uuid().nullable().optional(),
});

export async function GET() {
  const admin = await requireAdminSession();
  if (!admin) {
    return NextResponse.json({ error: 'Session administrateur requise.' }, { status: 401 });
  }
  if (admin.role !== 'superadmin') {
    return NextResponse.json({ error: 'Accès réservé au Super Admin.' }, { status: 403 });
  }

  try {
    const [keysRes, vendorsRes] = await Promise.all([
      supabaseAdmin
        .from('developer_api_keys')
        .select(`
          id, app_name, website_url, contact_name, contact_email, contact_phone,
          platform_type, monthly_volume, environment, key_prefix, webhook_url,
          vendor_id, status, requests_count, last_used_at, created_at, updated_at
        `)
        .order('created_at', { ascending: false }),
      supabaseAdmin
        .from('profiles')
        .select('id, name, email, phone')
        .eq('role', 'vendeur')
        .order('name', { ascending: true }),
    ]);

    if (keysRes.error) {
      if (keysRes.error.code === '42P01') {
        return NextResponse.json({ keys: [], vendors: vendorsRes.data || [], tableMissing: true });
      }
      console.error('[GET /api/admin/developer-keys]', keysRes.error);
      return NextResponse.json({ error: 'Erreur base de données.' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      keys: keysRes.data || [],
      vendors: vendorsRes.data || [],
    });
  } catch (err) {
    console.error('[GET /api/admin/developer-keys]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const admin = await requireAdminSession();
  if (!admin) {
    return NextResponse.json({ error: 'Session administrateur requise.' }, { status: 401 });
  }
  if (admin.role !== 'superadmin') {
    return NextResponse.json({ error: 'Accès réservé au Super Admin.' }, { status: 403 });
  }

  try {
    const body = await request.json();
    const parsed = updateKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Données invalides.' },
        { status: 400 }
      );
    }

    const { id, action, vendorId } = parsed.data;

    const { data: existing, error: fetchErr } = await supabaseAdmin
      .from('developer_api_keys')
      .select('id, app_name, environment, status, vendor_id')
      .eq('id', id)
      .maybeSingle();

    if (fetchErr || !existing) {
      return NextResponse.json({ error: 'Clé API introuvable.' }, { status: 404 });
    }

    const updatePayload: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    let generatedRawKey: string | null = null;

    if (action === 'APPROVE' || action === 'REGENERATE') {
      const env = existing.environment === 'live' ? 'live' : 'test';
      const { rawKey, keyPrefix, keyHash } = generateRawApiKey(env);
      generatedRawKey = rawKey;
      updatePayload.key_prefix = keyPrefix;
      updatePayload.key_hash = keyHash;
      updatePayload.status = 'ACTIVE';
      if (vendorId !== undefined) {
        updatePayload.vendor_id = vendorId;
      }
    } else if (action === 'ACTIVATE') {
      updatePayload.status = 'ACTIVE';
    } else if (action === 'SUSPEND') {
      updatePayload.status = 'SUSPENDED';
    } else if (action === 'REVOKE') {
      updatePayload.status = 'REVOKED';
    } else if (action === 'LINK_VENDOR') {
      updatePayload.vendor_id = vendorId ?? null;
    }

    const { data: updated, error: updateErr } = await supabaseAdmin
      .from('developer_api_keys')
      .update(updatePayload)
      .eq('id', id)
      .select(`
        id, app_name, website_url, contact_name, contact_email, contact_phone,
        platform_type, monthly_volume, environment, key_prefix, webhook_url,
        vendor_id, status, requests_count, last_used_at, created_at, updated_at
      `)
      .single();

    if (updateErr) {
      console.error('[PATCH /api/admin/developer-keys]', updateErr);
      return NextResponse.json({ error: 'Erreur lors de la mise à jour.' }, { status: 500 });
    }

    try {
      await logFinancialAudit({
        action_type: `DEV_API_KEY_${action}`,
        actor_name: admin.email || 'Super Admin',
        target_name: existing.app_name,
        notes: `Action ${action} sur clé API ${existing.app_name} (${existing.environment})`,
        status: 'COMPLETED',
      });
    } catch {
      // ignore audit errors
    }

    return NextResponse.json({
      success: true,
      key: updated,
      generatedRawKey,
    });
  } catch (err) {
    console.error('[PATCH /api/admin/developer-keys]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  const admin = await requireAdminSession();
  if (!admin) {
    return NextResponse.json({ error: 'Session administrateur requise.' }, { status: 401 });
  }
  if (admin.role !== 'superadmin') {
    return NextResponse.json({ error: 'Accès réservé au Super Admin.' }, { status: 403 });
  }

  try {
    const { searchParams } = new URL(request.url);
    const id = searchParams.get('id')?.trim();
    if (!id) {
      return NextResponse.json({ error: 'ID requis.' }, { status: 400 });
    }

    const { error } = await supabaseAdmin.from('developer_api_keys').delete().eq('id', id);
    if (error) {
      console.error('[DELETE /api/admin/developer-keys]', error);
      return NextResponse.json({ error: 'Erreur lors de la suppression.' }, { status: 500 });
    }

    return NextResponse.json({ success: true });
  } catch (err) {
    console.error('[DELETE /api/admin/developer-keys]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
