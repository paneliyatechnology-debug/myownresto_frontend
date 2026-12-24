import { apiFetch, getToken } from '../../../api/client';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import {
  addCashMovement,
  closeCashDrawerSession,
  openCashDrawerSession,
} from '../../accounting/services/cashAndReconService';
import type { CashDrawerSession } from '../../accounting/types/accounting';

export interface UnifiedCashShift {
  id: string;
  outletId: string;
  cashierLabel: string;
  openingPaise: number;
  cashSalesPaise: number;
  cashInPaise: number;
  cashOutPaise: number;
  expectedPaise: number;
  actualPaise: number | null;
  variancePaise: number | null;
  varianceReason?: string;
  status: 'open' | 'closed';
  openedAt: string;
  closedAt: string | null;
  source: 'server' | 'local';
}

function normalizeLocalSession(s: CashDrawerSession): UnifiedCashShift {
  let cashSalesPaise = 0;
  let cashInPaise = 0;
  let cashOutPaise = 0;
  for (const m of s.movements || []) {
    if (m.type === 'sale') cashSalesPaise += Math.abs(m.amountPaise);
    else if (m.amountPaise >= 0) cashInPaise += m.amountPaise;
    else cashOutPaise += Math.abs(m.amountPaise);
  }
  return {
    id: s.id,
    outletId: s.outletId,
    cashierLabel: s.cashierName || 'Cashier',
    openingPaise: s.openingPaise,
    cashSalesPaise,
    cashInPaise,
    cashOutPaise,
    expectedPaise: s.expectedPaise,
    actualPaise: s.actualPaise,
    variancePaise: s.variancePaise,
    varianceReason: s.varianceReason,
    status: s.status === 'open' ? 'open' : 'closed',
    openedAt: s.openedAt,
    closedAt: s.closedAt ?? null,
    source: 'local',
  };
}

function normalizeServerShift(s: any): UnifiedCashShift {
  const openingPaise = Number(s.openingPaise || 0);
  const cashSalesPaise = Number(s.cashSalesPaise || 0);
  const cashInPaise = Number(s.cashInPaise || 0);
  const cashOutPaise = Number(s.cashOutPaise || 0);
  const expectedPaise =
    typeof s.expectedPaise === 'number'
      ? s.expectedPaise
      : openingPaise + cashSalesPaise + cashInPaise - cashOutPaise;

  return {
    id: s.id,
    outletId: s.outletId,
    cashierLabel: s.cashierName || 'Register Cashier',
    openingPaise,
    cashSalesPaise,
    cashInPaise,
    cashOutPaise,
    expectedPaise,
    actualPaise: s.actualPaise ?? null,
    variancePaise: s.variancePaise ?? null,
    status: s.status === 'open' ? 'open' : 'closed',
    openedAt: s.openedAt || new Date().toISOString(),
    closedAt: s.closedAt ?? null,
    source: 'server',
  };
}

export async function listCashShifts(
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<UnifiedCashShift[]> {
  await db.isReady();
  const [remote, local] = await Promise.all([
    getToken()
      ? apiFetch<any[]>(`/api/v1/shifts?outletId=${encodeURIComponent(outletId)}`).catch(() => [])
      : Promise.resolve([]),
    db.accCashSessions.where('outletId').equals(outletId).toArray().catch(() => []),
  ]);

  const byId = new Map<string, UnifiedCashShift>();
  for (const l of local) {
    byId.set(l.id, normalizeLocalSession(l));
  }
  for (const r of remote) {
    byId.set(r.id, normalizeServerShift(r));
  }

  return Array.from(byId.values()).sort((a, b) => b.openedAt.localeCompare(a.openedAt));
}

export async function openCashShift(
  params: { outletId: string; openingPaise: number; cashierName?: string },
  db: PosLocalDatabase = localDb,
): Promise<UnifiedCashShift> {
  if (!Number.isFinite(params.openingPaise) || params.openingPaise < 0) {
    throw new Error('Opening float must be zero or greater');
  }
  const existing = await listCashShifts(params.outletId, db);
  if (existing.some((s) => s.status === 'open')) {
    throw new Error('An open cash shift already exists for this outlet. Close it first.');
  }

  if (getToken()) {
    try {
      const created = await apiFetch<any>('/api/v1/shifts/open', {
        method: 'POST',
        body: JSON.stringify({
          openingPaise: Math.round(params.openingPaise),
          outletId: params.outletId,
        }),
      });
      return normalizeServerShift(created);
    } catch (e) {
      const msg = e instanceof Error ? e.message : '';
      if (msg.toLowerCase().includes('already exists')) throw e;
    }
  }

  const localSession = await openCashDrawerSession(
    {
      outletId: params.outletId,
      cashierName: params.cashierName || 'Cashier',
      openingPaise: Math.round(params.openingPaise),
    },
    db,
  );
  return normalizeLocalSession(localSession);
}

export async function recordShiftCashMovement(
  params: {
    shiftId: string;
    source: 'server' | 'local';
    type: 'cash_in' | 'cash_out';
    amountPaise: number;
    reason?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<UnifiedCashShift> {
  if (!Number.isFinite(params.amountPaise) || params.amountPaise <= 0) {
    throw new Error('Amount must be greater than zero');
  }
  const amountPaise = Math.round(params.amountPaise);
  if (params.source === 'server' && getToken()) {
    const updated = await apiFetch<any>(`/api/v1/shifts/${params.shiftId}/movement`, {
      method: 'POST',
      body: JSON.stringify({ type: params.type, amountPaise }),
    });
    return normalizeServerShift(updated);
  }
  const updatedLocal = await addCashMovement(
    params.shiftId,
    {
      type: params.type === 'cash_in' ? 'deposit' : 'withdrawal',
      amountPaise,
      reason: params.reason?.trim() || (params.type === 'cash_in' ? 'Cash added to drawer' : 'Petty cash / drop'),
    },
    db,
  );
  return normalizeLocalSession(updatedLocal);
}

export async function closeCashShift(
  params: {
    shiftId: string;
    source: 'server' | 'local';
    actualPaise: number;
    varianceReason?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<UnifiedCashShift> {
  if (!Number.isFinite(params.actualPaise) || params.actualPaise < 0) {
    throw new Error('Actual cash counted must be zero or greater');
  }
  const actualPaise = Math.round(params.actualPaise);
  if (params.source === 'server' && getToken()) {
    const closed = await apiFetch<any>(`/api/v1/shifts/${params.shiftId}/close`, {
      method: 'POST',
      body: JSON.stringify({ actualPaise }),
    });
    return normalizeServerShift(closed);
  }
  const closedLocal = await closeCashDrawerSession(
    params.shiftId,
    actualPaise,
    params.varianceReason || 'End of shift count',
    db,
  );
  return normalizeLocalSession(closedLocal);
}
