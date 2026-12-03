import { NextRequest, NextResponse } from 'next/server';
import { dataService, AgencyStatus } from '@/lib/data-service';
import { requireAdminSession } from '@/lib/adminSession';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { sendEmail } from '@/lib/sendEmail';

export async function GET(request: NextRequest) {
  try {
    const admin = await requireAdminSession();
    if (!admin) {
      return NextResponse.json({ error: 'Accès non autorisé' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    const statusParam = searchParams.get('status') as AgencyStatus | null;

    // Charger depuis Supabase avec les détails d'onboarding, ordonnés proprement
    let { data: dbAgencies, error: dbErr } = await supabaseAdmin
      .from('agencies')
      .select(`
        id, status, phone, address, coverage_zones, fleet_size, manager_name,
        billing_type, billing_value, created_at,
        onboarding_completed, onboarding_step, onboarding_data, onboarding_completed_at,
        commercial_name, legal_name, rccm_number, logo_url,
        commission_debt_usd, commission_cap_usd,
        profile:profiles!id(name, email, phone)
      `);

    if (dbErr && dbErr.message?.includes('onboarding_')) {
      // Fallback si migration SQL pas encore appliquée
      const agencies = await dataService.getAgencies(statusParam || undefined);
      return NextResponse.json({ success: true, agencies, migrationMissing: true });
    }

    if (!dbErr && Array.isArray(dbAgencies)) {
      const rankStatus = (ag: { status?: string; onboarding_completed?: boolean }) => {
        const st = String(ag.status || '').toUpperCase();
        if (st === 'PENDING') return 0;
        if (st === 'APPROVED' && ag.onboarding_completed) return 1;
        if (st === 'APPROVED' && !ag.onboarding_completed) return 2;
        if (st === 'SUSPENDED') return 3;
        return 4;
      };

      const formatted = dbAgencies
        .filter((ag) => !statusParam || String(ag.status).toUpperCase() === statusParam.toUpperCase())
        .sort((a, b) => {
          const rDiff = rankStatus(a) - rankStatus(b);
          if (rDiff !== 0) return rDiff;
          const pA = Array.isArray(a.profile) ? a.profile[0] : a.profile;
          const pB = Array.isArray(b.profile) ? b.profile[0] : b.profile;
          return String(pA?.name || '').localeCompare(String(pB?.name || ''), 'fr');
        })
        .map((ag) => {
          const profile = Array.isArray(ag.profile) ? ag.profile[0] : ag.profile;
          return {
            id: ag.id,
            name: ag.commercial_name || profile?.name || 'Agence',
            email: profile?.email || '',
            phone: ag.phone || profile?.phone || '',
            address: ag.address || '',
            status: ag.status,
            coverageZones: ag.coverage_zones || [],
            fleetSize: ag.fleet_size || 0,
            managerName: ag.manager_name || profile?.name || '',
            billingType: ag.billing_type || 'Commission',
            billingValue: ag.billing_value ?? 15,
            createdAt: ag.created_at,
            onboardingCompleted: Boolean(ag.onboarding_completed),
            onboardingStep: Number(ag.onboarding_step) || 1,
            onboardingCompletedAt: ag.onboarding_completed_at || null,
            onboardingData: ag.onboarding_data || null,
            logoUrl: ag.logo_url || null,
            rccmNumber: ag.rccm_number || null,
            commissionDebtUsd: Number(ag.commission_debt_usd ?? 0),
            commissionCapUsd: Number(ag.commission_cap_usd ?? 50),
          };
        });

      return NextResponse.json({ success: true, agencies: formatted });
    }

    const agencies = await dataService.getAgencies(statusParam || undefined);
    return NextResponse.json({ success: true, agencies });
  } catch (error) {
    console.error('Error fetching admin agencies:', error);
    return NextResponse.json({ error: 'Erreur lors de la récupération des agences.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const admin = await requireAdminSession();
    if (!admin) {
      return NextResponse.json({ error: 'Accès non autorisé' }, { status: 401 });
    }

    const body = await request.json();
    const { agencyId, action, reason } = body as {
      agencyId: string;
      action: 'APPROVE' | 'REJECT' | 'SUSPEND';
      reason?: string;
    };

    if (!agencyId || !action) {
      return NextResponse.json({ error: 'Identifiant agence et action requis.' }, { status: 400 });
    }

    if (action === 'APPROVE') {
      await supabaseAdmin
        .from('agencies')
        .update({ status: 'APPROVED' })
        .eq('id', agencyId);

      await dataService.approveAgency(agencyId);

      // Récupérer l'email et le nom de l'agence dans profiles
      const { data: profile } = await supabaseAdmin
        .from('profiles')
        .select('email, name')
        .eq('id', agencyId)
        .maybeSingle();

      const baseUrl = (
        process.env.NEXT_PUBLIC_SITE_URL ||
        process.env.NEXT_PUBLIC_APP_URL ||
        request.nextUrl.origin
      ).replace(/\/$/, '');
      const loginUrl = `${baseUrl}/agence/login`;

      let emailSent = false;
      const recipientEmail = profile?.email || null;
      const agencyName = profile?.name || 'Partenaire';

      if (recipientEmail) {
        const result = await sendEmail({
          to: recipientEmail,
          fromName: 'Moncolis',
          subject: `Votre agence "${agencyName}" a été approuvée - Moncolis`,
          text:
            `Bonjour ${agencyName},\n\n` +
            `Bonne nouvelle ! Votre demande d'adhésion en tant qu'agence partenaire Moncolis a été approuvée par notre équipe.\n\n` +
            `Vous pouvez dès maintenant vous connecter à votre espace agence via ce lien :\n${loginUrl}\n\n` +
            `À très bientôt sur Moncolis.`,
          html: `
            <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; background: #0f172a; color: #f8fafc; border-radius: 16px; border: 1px solid #1e293b;">
              <h2 style="color: #f59e0b; margin-top: 0;">Bienvenue sur Moncolis, ${agencyName} !</h2>
              <p style="color: #cbd5e1; line-height: 1.6;">
                Bonne nouvelle ! Votre demande d&apos;adhésion en tant qu&apos;<strong>agence partenaire Moncolis</strong> a été validée par notre équipe d&apos;administration.
              </p>
              <p style="color: #cbd5e1; line-height: 1.6;">
                Votre compte est désormais actif. Cliquez sur le bouton ci-dessous pour accéder à votre espace de connexion agence :
              </p>
              <div style="text-align: center; margin: 28px 0;">
                <a href="${loginUrl}" style="display: inline-block; background: linear-gradient(135deg, #d97706, #f59e0b); color: #ffffff; text-decoration: none; font-weight: bold; padding: 14px 28px; border-radius: 10px; font-size: 15px;">
                  Se connecter à mon espace Agence
                </a>
              </div>
              <p style="font-size: 13px; color: #94a3b8; word-break: break-all;">
                Si le bouton ne fonctionne pas, copiez ce lien dans votre navigateur :<br />
                <a href="${loginUrl}" style="color: #f59e0b;">${loginUrl}</a>
              </p>
              <hr style="border: none; border-top: 1px solid #1e293b; margin: 24px 0;" />
              <p style="font-size: 12px; color: #64748b; text-align: center; margin: 0;">
                Moncolis • Kinshasa, RDC
              </p>
            </div>
          `,
        });
        emailSent = result.sent;
      }

      return NextResponse.json({
        success: true,
        emailSent,
        recipientEmail,
        message: emailSent
          ? `L'agence a été approuvée et un e-mail de confirmation a été envoyé à ${recipientEmail}.`
          : "L'agence a été approuvée avec succès. Elle peut désormais se connecter et opérer.",
      });
    }

    if (action === 'REJECT') {
      await dataService.rejectAgency(agencyId, reason);
      return NextResponse.json({
        success: true,
        message: "La demande d'adhésion de l'agence a été rejetée.",
      });
    }

    return NextResponse.json({ error: 'Action non reconnue.' }, { status: 400 });
  } catch (error) {
    console.error('Error processing agency action:', error);
    return NextResponse.json({ error: 'Erreur lors du traitement de la demande.' }, { status: 500 });
  }
}
