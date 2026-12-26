import type { HeldOrder, TableInfo } from '../../types/pos';

interface CurrentBill {
  selectedTableId: string;
  activeOrderId: string | null;
  collabOrderId: string | null;
  hasItems: boolean;
}

export function planTableSwitch(current: CurrentBill, table: TableInfo | undefined, heldOrders: HeldOrder[]) {
  // A previous party's shortcut must never take priority over the current bill.
  const held = table && heldOrders.find(h =>
    h.orderType === 'dine_in' && h.tableId === table.id &&
    (!table.activeOrderId || table.activeOrderId === h.liveOrderId || table.activeOrderId === h.activeOrderId)
  );
  const saved = Boolean(current.activeOrderId || current.collabOrderId);
  const assignCart = current.hasItems && !saved && !current.selectedTableId && table?.status === 'free' &&
    !table.activeOrderId && !held;
  return { held, assignCart, park: saved || (current.hasItems && !assignCart) };
}

// Only server-backed shortcuts can be retired from authoritative floor data.
// An offline draft may legitimately exist on a table the server sees as free.
export function obsoleteHolds(held: HeldOrder[], tables: TableInfo[], outletId: string) {
  return held.filter(h => {
    if (!h.liveOrderId || h.outletId !== outletId || h.orderType !== 'dine_in') return false;
    const table = tables.find(t => t.id === h.tableId);
    return table?.status === 'free' && table.activeOrderId === null;
  });
}

// Older records do not distinguish a table switch from an explicit Hold.
// Keep them recoverable without attributing them to the signed-in operator.
export function registerBills(
  saved: HeldOrder[], outletId: string, userId: string | undefined,
  local: ReadonlyMap<string, {outletId: string; orderStatus: string}>,
  recoverLegacy = false,
) {
  return saved.filter(h => {
    if (!h.heldBy && !recoverLegacy) return false;
    const order = h.activeOrderId ? local.get(h.activeOrderId) : undefined;
    if ((h.outletId ?? order?.outletId) !== outletId || (h.heldBy && h.heldBy !== userId)) return false;
    if (order && (order.outletId !== outletId || ['settled', 'void'].includes(order.orderStatus))) return false;
    if (h.activeOrderId && !order && !h.liveOrderId) return false;
    return h.cart?.some(line => line.quantity > 0);
  });
}

export function manualHold(h: HeldOrder) {
  return h.holdSource === 'manual' && Boolean(h.heldBy);
}
