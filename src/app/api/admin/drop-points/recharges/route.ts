/**
 * GET / POST /api/admin/drop-points/recharges
 * Permet au Super Admin de consulter et valider/rejeter les recharges Mobile Money
 * initiées par les agents des Points Relais (en attendant le webhook agrégateur).
 */
import { NextRequest, NextResponse } from 'next/server';
import { requireAdminSession } from '@/lib/adminSession';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';
import { dataService } from '@/lib/data-service';
import { logFinancialAudit } from '@/utils/auditLogger';

export async function GET() {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    if (!adminSession && mcSession?.role !== 'superadmin') {
      return NextResponse.json({ error: 'Non autorisé.' }, { status: 401 });
    }

    const { data, error } = await supabaseAdmin
      .from('drop_point_recharges')
      .select(`
        id, drop_point_id, agent_name, currency, amount_paid, unit_price,
        credits_granted, payment_method, phone_number, reference_code,
        status, rejection_reason, created_at, confirmed_at,
        drop_point:drop_points!drop_point_id(id, name, code, commune, credits)
      `)
      .order('created_at', { ascending: false })
      .limit(40);

    if (error) {
      if (error.code === '42P01') {
        return NextResponse.json({ recharges: [] });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({ recharges: data || [] });
  } catch (err) {
    console.error('[GET /api/admin/drop-points/recharges]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const adminSession = await requireAdminSession();
    const mcSession = await getSession();
    const isSuperAdmin = adminSession?.role === 'superadmin' || mcSession?.role === 'superadmin';
    if (!isSuperAdmin) {
      return NextResponse.json({ error: 'Session Super Admin requise.' }, { status: 401 });
    }

    const { rechargeId, action, reason } = await request.json();
    if (!rechargeId || !['confirm', 'reject'].includes(action)) {
      return NextResponse.json({ error: 'rechargeId et action (confirm/reject) requis.' }, { status: 400 });
    }

    const { data: rch, error: fetchErr } = await supabaseAdmin
      .from('drop_point_recharges')
      .select('id, drop_point_id, currency, amount_paid, credits_granted, reference_code, status')
      .eq('id', rechargeId)
      .maybeSingle();

    if (fetchErr || !rch) {
      return NextResponse.json({ error: 'Recharge introuvable.' }, { status: 404 });
    }
    if (rch.status !== 'PENDING') {
      return NextResponse.json({ error: `Cette recharge est déjà traitée (${rch.status}).` }, { status: 400 });
    }

    const rawAdminId = mcSession?.userId || null;
    const adminId = rawAdminId && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawAdminId)
      ? rawAdminId
      : null;
    const adminName = adminSession?.email || mcSession?.name || 'Super Admin';

    if (action === 'reject') {
      await supabaseAdmin
        .from('drop_point_recharges')
        .update({
          status: 'FAILED',
          rejection_reason: reason || 'Paiement non reçu',
          confirmed_at: new Date().toISOString(),
          confirmed_by: adminId,
        })
        .eq('id', rechargeId);

      return NextResponse.json({ success: true, message: `Recharge ${rch.reference_code} refusée.` });
    }

    // Confirm : créditer le point relais
    const { data: dp } = await supabaseAdmin
      .from('drop_points')
      .select('id, name, credits')
      .eq('id', rch.drop_point_id)
      .maybeSingle();

    const newCredits = Number(dp?.credits ?? 0) + Number(rch.credits_granted);

    const { error: updDpErr } = await supabaseAdmin
      .from('drop_points')
      .update({ credits: newCredits })
      .eq('id', rch.drop_point_id);

    if (updDpErr) {
      return NextResponse.json({ error: `Erreur crédit point relais : ${updDpErr.message}` }, { status: 500 });
    }

    await dataService.addDropPointCredits(rch.drop_point_id, Number(rch.credits_granted));

    await supabaseAdmin
      .from('drop_point_recharges')
      .update({
        status: 'COMPLETED',
        confirmed_at: new Date().toISOString(),
        confirmed_by: adminId,
      })
      .eq('id', rechargeId);

    try {
      await logFinancialAudit({
        action_type: 'CREDIT_RECHARGE_CONFIRMED',
        actor_name: adminName,
        target_name: dp?.name || rch.drop_point_id,
        amount_usd: rch.currency === 'USD' ? Number(rch.amount_paid) : 0,
        notes: `Recharge Mobile Money ${rch.reference_code} confirmée : +${rch.credits_granted} crédits (${rch.amount_paid} ${rch.currency}).`,
        status: 'COMPLETED',
      });
    } catch { /* non-bloquant */ }

    return NextResponse.json({
      success: true,
      newCredits,
      message: `Recharge ${rch.reference_code} confirmée : +${rch.credits_granted} crédits ajoutés.`,
    });
  } catch (err) {
    console.error('[POST /api/admin/drop-points/recharges]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
