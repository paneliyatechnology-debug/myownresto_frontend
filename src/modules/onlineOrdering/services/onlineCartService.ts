import { calculateBill, type BillingBreakdown } from '../../../services/billing';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { CartLine } from '../../../types/pos';
import type { OnlineCartRecord, OnlineOrderType } from '../types/onlineOrdering';

const CART_TTL_MS = 12 * 60 * 60 * 1000;

function cartKey(outletId: string): string {
  return `online_cart:${outletId}`;
}

export async function getActiveOnlineCart(
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlineCartRecord | null> {
  await db.isReady();
  const cart = await db.onlineCarts.get(cartKey(outletId));
  if (!cart) return null;
  if (new Date(cart.expiresAt).getTime() < Date.now()) {
    await db.onlineCarts.delete(cart.id);
    return null;
  }
  return cart;
}

export async function getAnyOtherActiveCart(
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlineCartRecord | null> {
  await db.isReady();
  const all = await db.onlineCarts.toArray();
  return all.find((c) => c.outletId !== outletId && c.lines.length > 0) ?? null;
}

export async function clearAllOtherOutletCarts(
  keepOutletId: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  const all = await db.onlineCarts.toArray();
  for (const c of all) {
    if (c.outletId !== keepOutletId) {
      await db.onlineCarts.delete(c.id);
    }
  }
}

export async function addItemToOnlineCart(
  params: {
    organizationId: string;
    brandId: string;
    outletId: string;
    outletSlug: string;
    orderType: OnlineOrderType;
    tableId?: string | null;
    tableCode?: string | null;
    qrToken?: string | null;
    line: CartLine;
    replaceOtherOutletCart?: boolean;
  },
  db: PosLocalDatabase = localDb,
): Promise<OnlineCartRecord> {
  const other = await getAnyOtherActiveCart(params.outletId, db);
  if (other && !params.replaceOtherOutletCart) {
    throw new Error('OUTLET_CART_CONFLICT');
  }
  if (other && params.replaceOtherOutletCart) {
    await clearAllOtherOutletCarts(params.outletId, db);
  }

  const existing = await getActiveOnlineCart(params.outletId, db);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CART_TTL_MS).toISOString();

  const lines = existing ? [...existing.lines] : [];
  const signature = (l: CartLine) =>
    `${l.item.id}|${l.variantName || ''}|${l.addons.map((a) => a.id).sort().join(',')}|${l.notes}`;
  const incomingSig = signature(params.line);
  const matchIdx = lines.findIndex((l) => signature(l) === incomingSig);

  if (matchIdx >= 0) {
    lines[matchIdx] = {
      ...lines[matchIdx],
      quantity: Math.min(99, lines[matchIdx].quantity + params.line.quantity),
    };
  } else {
    lines.push(params.line);
  }

  const next: OnlineCartRecord = {
    id: cartKey(params.outletId),
    organizationId: params.organizationId,
    brandId: params.brandId,
    outletId: params.outletId,
    outletSlug: params.outletSlug,
    orderType: params.orderType,
    tableId: params.tableId ?? existing?.tableId ?? null,
    tableCode: params.tableCode ?? existing?.tableCode ?? null,
    qrToken: params.qrToken ?? existing?.qrToken ?? null,
    couponCode: existing?.couponCode,
    lines,
    expiresAt,
    updatedAt: now.toISOString(),
  };

  await db.onlineCarts.put(next);
  return next;
}

export async function updateOnlineCartLineQty(
  outletId: string,
  lineId: string,
  delta: number,
  db: PosLocalDatabase = localDb,
): Promise<OnlineCartRecord | null> {
  const cart = await getActiveOnlineCart(outletId, db);
  if (!cart) return null;

  const nextLines = cart.lines
    .map((l) => (l.lineId === lineId ? { ...l, quantity: l.quantity + delta } : l))
    .filter((l) => l.quantity > 0);

  if (nextLines.length === 0) {
    await db.onlineCarts.delete(cart.id);
    return null;
  }

  const updated: OnlineCartRecord = {
    ...cart,
    lines: nextLines,
    updatedAt: new Date().toISOString(),
  };
  await db.onlineCarts.put(updated);
  return updated;
}

export async function setOnlineCartOrderContext(
  outletId: string,
  patch: Partial<Pick<OnlineCartRecord, 'orderType' | 'tableId' | 'tableCode' | 'couponCode'>>,
  db: PosLocalDatabase = localDb,
): Promise<OnlineCartRecord | null> {
  const cart = await getActiveOnlineCart(outletId, db);
  if (!cart) return null;
  const updated: OnlineCartRecord = {
    ...cart,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await db.onlineCarts.put(updated);
  return updated;
}

export async function clearOnlineCart(
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  await db.onlineCarts.delete(cartKey(outletId));
}

export function calculateOnlineCartTotals(
  lines: CartLine[],
  discountPaise = 0,
  deliveryChargePaise = 0,
): BillingBreakdown {
  return calculateBill(lines, {
    discountType: 'flat',
    discountValue: discountPaise,
    deliveryChargePaise,
  });
}
