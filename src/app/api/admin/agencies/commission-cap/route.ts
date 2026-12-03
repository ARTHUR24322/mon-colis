/**
 * PATCH /api/admin/agencies/commission-cap
 * Permet au Super Admin de fixer le plafond de dette de commission (en USD)
 * individuellement pour chaque agence (défaut : 50 $).
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminSession } from '@/lib/adminSession';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { logFinancialAudit } from '@/utils/auditLogger';

const schema = z.object({
  agencyId: z.string().uuid('agencyId invalide.'),
  commissionCapUsd: z.number().min(1, 'Le plafond doit être d\'au moins 1 $.').max(100000),
});

export async function PATCH(request: NextRequest) {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    if (!adminSession && mcSession?.role !== 'superadmin') {
      return NextResponse.json({ error: 'Session Super Admin requise.' }, { status: 401 });
    }

    const body = await request.json();
    const parsed = schema.safeParse({
      agencyId: body.agencyId,
      commissionCapUsd: Number(body.commissionCapUsd),
    });

    if (!parsed.success) {
      return NextResponse.json(
        { error: parsed.error.issues[0]?.message || 'Données invalides.' },
        { status: 400 }
      );
    }

    const { agencyId, commissionCapUsd } = parsed.data;
    const { error } = await supabaseAdmin
      .from('agencies')
      .update({ commission_cap_usd: commissionCapUsd })
      .eq('id', agencyId);

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    try {
      await logFinancialAudit({
        action_type: 'AGENCY_COMMISSION_CAP_UPDATE',
        actor_name: adminSession?.email || mcSession?.name || 'Super Admin',
        target_name: agencyId,
        amount_usd: commissionCapUsd,
        notes: `Plafond de commission fixé à ${commissionCapUsd} $ pour l'agence ${agencyId}.`,
        status: 'COMPLETED',
      });
    } catch { /* non-bloquant */ }

    return NextResponse.json({
      success: true,
      commissionCapUsd,
      message: `Plafond de commission mis à jour : ${commissionCapUsd} $.`,
    });
  } catch (err) {
    console.error('[PATCH /api/admin/agencies/commission-cap]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
