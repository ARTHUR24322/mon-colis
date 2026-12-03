/**
 * src/lib/adminTelegramAudit.ts
 * ─────────────────────────────────────────────────────────────
 * Notifications Telegram lors de la connexion et déconnexion
 * du Super Admin (avec audit des activités effectuées).
 */
import { supabaseAdmin } from '@/utils/supabase/admin';
import { sendTelegram, escapeHtml } from '@/lib/telegram';

async function getSuperAdminTelegramAddresses(): Promise<string[]> {
  const { data } = await supabaseAdmin
    .from('notification_channels')
    .select('address')
    .eq('channel', 'telegram')
    .eq('enabled', true)
    .eq('user_id', 'superadmin-master-id');

  return (data || []).map((c) => String(c.address || '')).filter(Boolean);
}

export async function notifySuperAdminLogin(params: {
  email: string;
  role: string;
  ip?: string;
}): Promise<void> {
  try {
    const addresses = await getSuperAdminTelegramAddresses();
    if (addresses.length === 0) return;

    const when = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Kinshasa' });
    const html =
      `🟢 <b>Connexion Super Admin</b>\n` +
      `• <b>Compte :</b> ${escapeHtml(params.email)}\n` +
      `• <b>Rôle :</b> ${escapeHtml(params.role)}\n` +
      (params.ip ? `• <b>IP :</b> <code>${escapeHtml(params.ip)}</code>\n` : '') +
      `• <b>Heure :</b> ${escapeHtml(when)}`;

    await Promise.allSettled(addresses.map((addr) => sendTelegram(addr, html)));
  } catch (e) {
    console.warn('[adminTelegramAudit.login]', e);
  }
}

export async function notifySuperAdminLogoutWithAudit(params: {
  email: string;
  role: string;
}): Promise<void> {
  try {
    const addresses = await getSuperAdminTelegramAddresses();
    if (addresses.length === 0) return;

    const since = new Date(Date.now() - 12 * 60 * 60 * 1000).toISOString();
    const { data: logs } = await supabaseAdmin
      .from('financial_audit_logs')
      .select('action_type, target_name, notes, created_at')
      .eq('actor_name', params.email)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(10);

    const when = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Kinshasa' });
    let auditBlock = '• <i>Aucune action enregistrée sur cette session.</i>';
    if (logs && logs.length > 0) {
      auditBlock = logs
        .map((l) => `• <b>${escapeHtml(l.action_type)}</b> — ${escapeHtml(l.notes || l.target_name || '')}`)
        .join('\n');
    }

    const html =
      `🔴 <b>Déconnexion Super Admin</b>\n` +
      `• <b>Compte :</b> ${escapeHtml(params.email)} (${escapeHtml(params.role)})\n` +
      `• <b>Heure :</b> ${escapeHtml(when)}\n\n` +
      `📋 <b>Audit des activités récentes :</b>\n${auditBlock}`;

    await Promise.allSettled(addresses.map((addr) => sendTelegram(addr, html)));
  } catch (e) {
    console.warn('[adminTelegramAudit.logout]', e);
  }
}
