import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { getSession } from '@/lib/session-server';
import { generateRawApiKey } from '@/lib/developerApiAuth';
import { rateLimit } from '@/lib/rateLimit';

const createKeySchema = z.object({
  appName: z.string().trim().min(2, "Le nom de l'application ou boutique est requis (min 2 caractères).").max(80),
  websiteUrl: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null)
    .refine((v) => !v || /^https?:\/\/.+/i.test(v), "L'URL du site doit commencer par http:// ou https://"),
  contactName: z.string().trim().min(2, 'Le nom du responsable est requis.').max(80),
  contactEmail: z.string().trim().email('Adresse e-mail technique invalide.'),
  contactPhone: z.string().trim().min(8, 'Numéro de téléphone invalide.').max(25),
  platformType: z.enum(['custom', 'woocommerce', 'shopify', 'prestashop', 'mobile_app', 'other']).default('custom'),
  monthlyVolume: z.enum(['< 100', '100 - 500', '500 - 2000', '2000+']).default('< 100'),
  environment: z.enum(['test', 'live']).default('test'),
  webhookUrl: z
    .string()
    .trim()
    .optional()
    .transform((v) => v || null)
    .refine((v) => !v || /^https:\/\/.+/i.test(v), "L'URL de Webhook doit utiliser HTTPS."),
});

export async function POST(request: NextRequest) {
  try {
    const rl = rateLimit(request, {
      max: 5,
      windowMs: 15 * 60 * 1000,
      blockDurationMs: 30 * 60 * 1000,
    });
    if (!rl.success) {
      return NextResponse.json(
        { error: 'Trop de demandes de clés API. Veuillez patienter quelques minutes.' },
        { status: 429 }
      );
    }

    const body = await request.json();
    const parsed = createKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Données du formulaire invalides.' },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const session = await getSession();
    let linkedVendorId: string | null = session?.role === 'vendeur' ? session.userId : null;

    // Si non connecté en tant que vendeur, tenter de retrouver un vendeur existant par email
    if (!linkedVendorId) {
      const { data: existingVendor } = await supabaseAdmin
        .from('profiles')
        .select('id, role')
        .ilike('email', data.contactEmail)
        .eq('role', 'vendeur')
        .maybeSingle();
      if (existingVendor) {
        linkedVendorId = existingVendor.id;
      }
    }

    const { rawKey, keyPrefix, keyHash } = generateRawApiKey(data.environment);
    const webhookSecret = data.webhookUrl ? `whsec_${crypto.randomBytes(20).toString('hex')}` : null;

    // Les clés Sandbox (test) sont actives immédiatement pour permettre l'intégration.
    // Les clés Production (live) restent en attente de validation Moncolis (sauf Super Admin).
    const isLive = data.environment === 'live';
    const initialStatus = isLive && session?.role !== 'superadmin' ? 'PENDING' : 'ACTIVE';

    const { data: inserted, error: insertError } = await supabaseAdmin
      .from('developer_api_keys')
      .insert({
        app_name: data.appName,
        website_url: data.websiteUrl,
        contact_name: data.contactName,
        contact_email: data.contactEmail,
        contact_phone: data.contactPhone,
        platform_type: data.platformType,
        monthly_volume: data.monthlyVolume,
        environment: data.environment,
        key_prefix: keyPrefix,
        key_hash: keyHash,
        webhook_url: data.webhookUrl,
        webhook_secret: webhookSecret,
        vendor_id: linkedVendorId,
        status: initialStatus,
      })
      .select('id, app_name, environment, key_prefix, status, created_at')
      .single();

    if (insertError) {
      console.error('[POST /api/moncolidev/keys]', insertError);
      if (insertError.code === '42P01') {
        return NextResponse.json(
          {
            error:
              'Table developer_api_keys non encore créée. Exécutez migrations/migration_developer_api.sql dans Supabase.',
          },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: 'Erreur lors de la génération de la clé API.' }, { status: 500 });
    }

    // Notifier le Super Admin lors d'une demande de clé Production (live)
    if (isLive && initialStatus === 'PENDING') {
      await supabaseAdmin.from('notifications').insert({
        user_id: 'superadmin-master-id',
        type: 'INFO',
        message: `Nouvelle demande de clé API Production (/moncolidev) pour "${data.appName}" (${data.contactEmail}).`,
      });
    }

    return NextResponse.json(
      {
        success: true,
        id: inserted.id,
        appName: inserted.app_name,
        environment: inserted.environment,
        status: inserted.status,
        keyPrefix: inserted.key_prefix,
        // La clé brute n'est retournée qu'une seule fois à la création si active (ou pour stockage sécurisé)
        apiKey: initialStatus === 'ACTIVE' ? rawKey : null,
        webhookSecret,
        message:
          initialStatus === 'ACTIVE'
            ? 'Votre clé API Sandbox est active ! Copiez-la maintenant, elle ne sera plus affichée.'
            : 'Votre demande de clé API Production a été enregistrée. Elle est en attente de validation par Moncolis.',
      },
      { status: 201 }
    );
  } catch (err) {
    console.error('[POST /api/moncolidev/keys]', err);
    return NextResponse.json({ error: 'Erreur interne du serveur.' }, { status: 500 });
  }
}
