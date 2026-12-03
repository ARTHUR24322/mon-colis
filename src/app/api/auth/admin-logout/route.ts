/**
 * POST /api/auth/admin-logout
 * Supprime le cookie de session admin (admin_session).
 */
import { NextResponse } from 'next/server';
import { clearAdminSessionCookie, requireAdminSession } from '@/lib/adminSession';
import { notifySuperAdminLogoutWithAudit } from '@/lib/adminTelegramAudit';

export async function POST() {
  const session = await requireAdminSession();
  await clearAdminSessionCookie();
  if (session) {
    await notifySuperAdminLogoutWithAudit({
      email: session.email,
      role: session.role,
    });
  }
  return NextResponse.json({ success: true });
}
