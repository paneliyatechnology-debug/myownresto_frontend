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
