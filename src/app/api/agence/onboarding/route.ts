import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import {
  AgencyOnboardingData,
  EMPTY_ONBOARDING_DATA,
  completeOnboardingSchema,
} from '@/lib/agencyOnboarding';

export async function GET() {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Session agence requise.' }, { status: 401 });
    }

    const agencyId = session.agencyId || session.userId;

    const [{ data: agency, error: agencyError }, { data: profile }] = await Promise.all([
      supabaseAdmin
        .from('agencies')
        .select('id, status, phone, address, onboarding_completed, onboarding_step, onboarding_data, onboarding_completed_at')
        .eq('id', agencyId)
        .maybeSingle(),
      supabaseAdmin
        .from('profiles')
        .select('id, name, email, phone')
        .eq('id', agencyId)
        .maybeSingle(),
    ]);

    if (agencyError) {
      // Fallback si la migration SQL n'a pas encore été exécutée
      if (agencyError.message?.includes('onboarding_')) {
        return NextResponse.json({
          success: true,
          migrationMissing: true,
          onboardingCompleted: false,
          onboardingStep: 1,
          data: {
            ...EMPTY_ONBOARDING_DATA,
            commercialName: profile?.name || session.name || '',
            legalRepEmail: profile?.email || session.email || '',
            legalRepPhone: profile?.phone || '',
          },
        });
      }
      console.error('[GET /api/agence/onboarding]', agencyError);
      return NextResponse.json({ error: 'Erreur lors du chargement du dossier.' }, { status: 500 });
    }

    if (!agency) {
      return NextResponse.json({ error: 'Agence introuvable.' }, { status: 404 });
    }

    const saved = (agency.onboarding_data as Partial<AgencyOnboardingData>) || {};
    const merged: AgencyOnboardingData = {
      ...EMPTY_ONBOARDING_DATA,
      commercialName: saved.commercialName || profile?.name || session.name || '',
      legalRepEmail: saved.legalRepEmail || profile?.email || session.email || '',
      legalRepPhone: saved.legalRepPhone || agency.phone || profile?.phone || '',
      ...saved,
    };

    return NextResponse.json({
      success: true,
      agencyStatus: agency.status,
      onboardingCompleted: Boolean(agency.onboarding_completed),
      onboardingStep: Number(agency.onboarding_step) || 1,
      onboardingCompletedAt: agency.onboarding_completed_at || null,
      data: merged,
    });
  } catch (err) {
    console.error('[GET /api/agence/onboarding]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session || session.role !== 'agence') {
      return NextResponse.json({ error: 'Session agence requise.' }, { status: 401 });
    }

    const agencyId = session.agencyId || session.userId;
    const body = await request.json();
    const mode = body?.mode === 'complete' ? 'complete' : 'save_step';
    const step = Math.min(4, Math.max(1, Number(body?.step) || 1));
    const incomingData = (body?.data || {}) as Partial<AgencyOnboardingData>;

    const { data: existing, error: fetchError } = await supabaseAdmin
      .from('agencies')
      .select('id, status, onboarding_data, onboarding_completed')
      .eq('id', agencyId)
      .maybeSingle();

    if (fetchError) {
      if (fetchError.message?.includes('onboarding_')) {
        return NextResponse.json(
          { error: 'Migration SQL requise : exécutez migrations/migration_agency_onboarding.sql dans Supabase.' },
          { status: 503 }
        );
      }
      return NextResponse.json({ error: 'Erreur base de données.' }, { status: 500 });
    }

    if (!existing) {
      return NextResponse.json({ error: 'Agence introuvable.' }, { status: 404 });
    }

    const mergedData: AgencyOnboardingData = {
      ...EMPTY_ONBOARDING_DATA,
      ...((existing.onboarding_data as Partial<AgencyOnboardingData>) || {}),
      ...incomingData,
    };

    if (mode === 'complete') {
      const parsed = completeOnboardingSchema.safeParse(mergedData);
      if (!parsed.success) {
        const firstIssue = parsed.error.issues[0];
        return NextResponse.json(
          {
            error: firstIssue?.message || 'Veuillez compléter tous les champs obligatoires.',
            field: firstIssue?.path?.[0] || null,
          },
          { status: 400 }
        );
      }

      const valid = parsed.data;
      const nowIso = new Date().toISOString();

      const { error: updateErr } = await supabaseAdmin
        .from('agencies')
        .update({
          onboarding_completed: true,
          onboarding_step: 4,
          onboarding_data: valid,
          onboarding_completed_at: nowIso,
          commercial_name: valid.commercialName,
          legal_name: valid.legalName,
          legal_form: valid.legalForm,
          rccm_number: valid.rccmNumber,
          id_nat_number: valid.idNatNumber,
          nif_number: valid.nifNumber,
          logo_url: valid.logoUrl,
          has_insurance: valid.hasInsurance,
          insurance_ceiling_amount: Number(valid.refundCeilingAmount) || 0,
          insurance_ceiling_currency: valid.refundCeilingCurrency,
          qr_otp_committed: valid.qrOtpCommitment,
        })
        .eq('id', agencyId);

      if (updateErr) {
        console.error('[PATCH /api/agence/onboarding complete]', updateErr);
        return NextResponse.json({ error: 'Erreur lors de la finalisation du dossier.' }, { status: 500 });
      }

      // Synchroniser le nom commercial sur le profil si besoin
      await supabaseAdmin
        .from('profiles')
        .update({ name: valid.commercialName })
        .eq('id', agencyId);

      return NextResponse.json({
        success: true,
        onboardingCompleted: true,
        onboardingStep: 4,
        message: 'Dossier complété ! Votre agence est maintenant opérationnelle et visible sur la plateforme.',
      });
    }

    // Sauvegarde d'étape (partielle, immédiate)
    const { error: stepErr } = await supabaseAdmin
      .from('agencies')
      .update({
        onboarding_step: step,
        onboarding_data: mergedData,
        commercial_name: mergedData.commercialName || null,
        legal_name: mergedData.legalName || null,
        legal_form: mergedData.legalForm || null,
        rccm_number: mergedData.rccmNumber || null,
        id_nat_number: mergedData.idNatNumber || null,
        nif_number: mergedData.nifNumber || null,
        logo_url: mergedData.logoUrl || null,
        has_insurance: Boolean(mergedData.hasInsurance),
        insurance_ceiling_amount: mergedData.refundCeilingAmount ? Number(mergedData.refundCeilingAmount) || null : null,
        insurance_ceiling_currency: mergedData.refundCeilingCurrency || 'USD',
        qr_otp_committed: Boolean(mergedData.qrOtpCommitment),
      })
      .eq('id', agencyId);

    if (stepErr) {
      console.error('[PATCH /api/agence/onboarding save_step]', stepErr);
      return NextResponse.json({ error: 'Erreur lors de la sauvegarde.' }, { status: 500 });
    }

    return NextResponse.json({
      success: true,
      onboardingCompleted: Boolean(existing.onboarding_completed),
      onboardingStep: step,
      savedAt: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[PATCH /api/agence/onboarding]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
