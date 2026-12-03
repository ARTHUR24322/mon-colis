/**
 * PATCH /api/admin/agencies/commission-cap
 * Réservé au Super Admin en chef : fixe le plafond de dette de commission (USD)
 * d'une agence et envoie une alerte Telegram à chaque modification.
 */
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminSession } from '@/lib/adminSession';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { logFinancialAudit } from '@/utils/auditLogger';
import { sendTelegram, escapeHtml } from '@/lib/telegram';

const schema = z.object({
  agencyId: z.string().uuid('agencyId invalide.'),
  commissionCapUsd: z.number().min(1, "Le plafond doit être d'au moins 1 $.").max(100000),
});

export async function PATCH(request: NextRequest) {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    const isChiefSuperAdmin = adminSession?.role === 'superadmin' || mcSession?.role === 'superadmin';
    if (!isChiefSuperAdmin) {
      return NextResponse.json({ error: 'Réservé au Super Admin en chef.' }, { status: 403 });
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

    const actor = adminSession?.email || mcSession?.name || 'Super Admin';

    try {
      await logFinancialAudit({
        action_type: 'AGENCY_COMMISSION_CAP_UPDATE',
        actor_name: actor,
        target_name: agencyId,
        amount_usd: commissionCapUsd,
        notes: `Plafond de commission fixé à ${commissionCapUsd} $ pour l'agence ${agencyId}.`,
        status: 'COMPLETED',
      });
    } catch { /* non-bloquant */ }

    // Alerte Telegram au Super Admin en chef
    try {
      const [{ data: channels }, { data: prof }] = await Promise.all([
        supabaseAdmin
          .from('notification_channels')
          .select('address')
          .eq('channel', 'telegram')
          .eq('enabled', true)
          .eq('user_id', 'superadmin-master-id'),
        supabaseAdmin.from('profiles').select('name').eq('id', agencyId).maybeSingle(),
      ]);

      if (channels && channels.length > 0) {
        const agName = prof?.name || agencyId;
        const html =
          `🔔 <b>Modification Plafond Commission Agence</b>\n` +
          `• <b>Agence :</b> ${escapeHtml(agName)}\n` +
          `• <b>Nouveau plafond :</b> ${escapeHtml(commissionCapUsd)} $\n` +
          `• <b>Modifié par :</b> ${escapeHtml(actor)}`;

        await Promise.allSettled(
          channels.filter((c) => c.address).map((c) => sendTelegram(String(c.address), html))
        );
      }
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
