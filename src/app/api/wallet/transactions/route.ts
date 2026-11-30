/**
 * GET /api/wallet/transactions
 * Retourne l'historique des transactions du wallet de l'utilisateur connecté.
 * Query params: limit, page, type
 */
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/session-server';
import { supabaseAdmin } from '@/utils/supabase/admin';

export async function GET(request: NextRequest) {
  try {
    const session = await getSession();
    if (!session) {
      return NextResponse.json({ error: 'Non authentifié.' }, { status: 401 });
    }

    let ownerType: string | null = null;
    let ownerId: string = session.userId;

    if (session.role === 'vendeur') {
      ownerType = 'vendor';
    } else if (session.role === 'agence') {
      ownerType = 'agency';
      ownerId = session.agencyId || session.userId;
    } else {
      return NextResponse.json({ error: 'Accès réservé aux vendeurs et agences.' }, { status: 403 });
    }

    const { searchParams } = new URL(request.url);
    const page  = Math.max(1, parseInt(searchParams.get('page') || '1'));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '30')));
    const type  = searchParams.get('type'); // filtre optionnel par type

    let query = supabaseAdmin
      .from('transactions')
      .select('id, type, status, amount_usd, amount_fc, exchange_rate, from_type, to_type, package_id, package_code, aggregator_name, payout_method, notes, created_at', { count: 'exact' })
      .or(`to_id.eq.${ownerId},from_id.eq.${ownerId}`)
      .order('created_at', { ascending: false })
      .range((page - 1) * limit, page * limit - 1);

    if (type) {
      query = query.eq('type', type);
    }

    const { data, error, count } = await query;

    if (error) {
      console.error('[GET /api/wallet/transactions]', error);
      // Si la table n'existe pas encore
      if (error.code === '42P01') {
        return NextResponse.json({ transactions: [], total: 0, page, totalPages: 0 });
      }
      return NextResponse.json({ error: 'Erreur base de données.' }, { status: 500 });
    }

    const transactions = (data || []).map((tx) => ({
      id: tx.id,
      type: tx.type,
      status: tx.status,
      amountUsd: Number(tx.amount_usd),
      amountFc: Number(tx.amount_fc),
      direction: tx.to_type === ownerType ? 'credit' : 'debit',
      packageCode: tx.package_code || null,
      packageId: tx.package_id || null,
      notes: tx.notes || null,
      date: tx.created_at,
    }));

    return NextResponse.json({
      transactions,
      total: count || 0,
      page,
      totalPages: Math.ceil((count || 0) / limit),
    });
  } catch (err) {
    console.error('[GET /api/wallet/transactions]', err);
    return NextResponse.json({ error: 'Erreur interne.' }, { status: 500 });
  }
}
