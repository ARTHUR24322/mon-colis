import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';

const ALLOWED_MIME = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

const MAX_BYTES = 2 * 1024 * 1024; // 2 Mo max pour rester rapide et fiable

export async function POST(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Session agence requise.' }, { status: 401 });
    }

    const formData = await request.formData();
    const file = formData.get('file');
    const field = String(formData.get('field') || 'doc').replace(/[^a-zA-Z0-9_-]/g, '');

    if (!(file instanceof File)) {
      return NextResponse.json({ error: 'Aucun fichier reçu.' }, { status: 400 });
    }

    if (!ALLOWED_MIME.has(file.type)) {
      return NextResponse.json(
        { error: 'Format non supporté. Utilisez JPG, PNG, WebP ou PDF.' },
        { status: 400 }
      );
    }

    if (file.size > MAX_BYTES) {
      return NextResponse.json(
        { error: 'Fichier trop volumineux (maximum 2 Mo).' },
        { status: 400 }
      );
    }

    const agencyId = session.agencyId || session.userId;
    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);

    // 1. Tenter l'upload vers Supabase Storage (bucket 'agency-documents') si disponible
    const ext = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'bin';
    const objectPath = `${agencyId}/${field}-${Date.now()}.${ext}`;

    try {
      const { error: uploadErr } = await supabaseAdmin.storage
        .from('agency-documents')
        .upload(objectPath, buffer, {
          contentType: file.type,
          upsert: true,
        });

      if (!uploadErr) {
        const { data: signed } = await supabaseAdmin.storage
          .from('agency-documents')
          .createSignedUrl(objectPath, 60 * 60 * 24 * 365 * 5); // 5 ans

        if (signed?.signedUrl) {
          return NextResponse.json({
            success: true,
            url: signed.signedUrl,
            storage: 'supabase',
          });
        }
      }
    } catch {
      // Fallback Data URL si le bucket n'existe pas encore
    }

    // 2. Fallback fiable : Data URL encodée en base64
    const base64 = buffer.toString('base64');
    const dataUrl = `data:${file.type};base64,${base64}`;

    return NextResponse.json({
      success: true,
      url: dataUrl,
      storage: 'inline',
    });
  } catch (err) {
    console.error('[POST /api/agence/onboarding/upload]', err);
    return NextResponse.json({ error: 'Erreur lors du téléversement du fichier.' }, { status: 500 });
  }
}
