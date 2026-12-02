/**
 * src/lib/paymentErrorLogger.ts
 * ─────────────────────────────────────────────────────────────
 * Centralise les erreurs de paiement (CinetPay, Mobile Money, etc.) :
 *  - Le client ne voit JAMAIS les détails techniques (message générique propre)
 *  - Le Super Admin voit l'erreur exacte dans son Dashboard + reçoit une alerte Telegram
 */
import { supabaseAdmin } from '@/utils/supabase/admin';
import { sendTelegram, escapeHtml } from '@/lib/telegram';

export const USER_FRIENDLY_PAYMENT_ERROR =
  "Désolé, une erreur s'est produite de notre côté. Veuillez réessayer plus tard.";

export async function reportPaymentErrorToAdmin(params: {
  context: string; // ex: 'Recharge Point Relais' | 'Commission Agence' | 'Entrepôt Vendeur'
  errorMessage: string;
  actorName?: string;
  amount?: number;
  currency?: string;
  referenceCode?: string;
}): Promise<void> {
  const { context, errorMessage, actorName, amount, currency, referenceCode } = params;
  const summary = `[${context}] ${errorMessage}${actorName ? ` | Acteur: ${actorName}` : ''}${
    amount ? ` | Montant: ${amount} ${currency || ''}` : ''
  }${referenceCode ? ` | Réf: ${referenceCode}` : ''}`;

  try {
    // 1. Enregistrer pour le Dashboard Super Admin
    await supabaseAdmin.from('notifications').insert({
      user_id: 'superadmin-master-id',
      type: 'ERROR',
      title: `Erreur Paiement — ${context}`,
      message: summary,
    });
  } catch (e) {
    console.error('[paymentErrorLogger] Insert notification failed:', e);
  }

  try {
    // 2. Envoyer une alerte Telegram aux canaux Super Admin liés
    const { data: channels } = await supabaseAdmin
      .from('notification_channels')
      .select('address')
      .eq('channel', 'telegram')
      .eq('enabled', true)
      .eq('user_id', 'superadmin-master-id');

    if (channels && channels.length > 0) {
      const html =
        `🚨 <b>Erreur Paiement — ${escapeHtml(context)}</b>\n` +
        `• <b>Détail :</b> ${escapeHtml(errorMessage)}\n` +
        (actorName ? `• <b>Acteur :</b> ${escapeHtml(actorName)}\n` : '') +
        (amount ? `• <b>Montant :</b> ${escapeHtml(amount)} ${escapeHtml(currency || '')}\n` : '') +
        (referenceCode ? `• <b>Réf :</b> <code>${escapeHtml(referenceCode)}</code>` : '');

      await Promise.allSettled(
        channels
          .filter((c) => c.address)
          .map((c) => sendTelegram(String(c.address), html))
      );
    }
  } catch (e) {
    console.warn('[paymentErrorLogger] Telegram alert failed:', e);
  }
}
