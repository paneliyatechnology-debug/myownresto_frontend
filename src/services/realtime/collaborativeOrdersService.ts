import { apiFetch } from '../../api/client';
import type { AreaInfo, CartLine, GstMode, GstRate, MenuItem, TableInfo } from '../../types/pos';

export interface ServerOrderItem {
  id: string;
  orderId?: string;
  createdAt?: string;
  itemId: string;
  itemName: string;
  variantName?: string | null;
  kitchenStation: string;
  unitPricePaise: number;
  quantity: number;
  itemDiscountPaise?: number;
  gstRate: GstRate;
  gstMode: GstMode;
  gstPaise: number;
  totalPaise: number;
  notes?: string | null;
  kotSentQty: number;
  isVoided: boolean;
  addedByUserId?: string | null;
  addedByName?: string | null;
  updatedByUserId?: string | null;
  updatedByName?: string | null;
}

export interface ServerOrder {
  id: string;
  orderNumber: string;
  orderType: 'dine_in' | 'takeout' | 'delivery';
  tableId?: string | null;
  status: 'open' | 'kot_sent' | 'billed' | 'settled' | 'void';
  version: number;
  guestCount: number;
  subtotalPaise: number;
  discountPaise: number;
  discountType?: 'flat' | 'percent' | 'none' | 'coupon';
  discountValue?: number;
  deliveryChargePaise?: number;
  serviceChargeRate?: number;
  serviceChargePaise: number;
  gstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  paidPaise: number;
  cancellationStatus: 'none' | 'pending_approval' | 'approved' | 'rejected';
  cancellationReason?: string | null;
  cancellationRequestedByName?: string | null;
  approvedByName?: string | null;
  lastEditedByName?: string | null;
  lastEditedAt?: string | null;
  createdAt: string;
}

export interface ServerOrderActivity {
  id: string;
  actorName: string;
  actorRole: string;
  action: string;
  summary: string;
  createdAt: string;
}

export interface ServerKotTicket {
  id: string;
  orderId: string;
  kotNumber: string;
  kitchenStation: string;
  status: 'new' | 'preparing' | 'ready' | 'served';
  isVoidKot: boolean;
  items: Array<{
    orderItemId: string;
    itemName: string;
    variantName?: string | null;
    quantity: number;
    notes?: string | null;
    isVoid: boolean;
    struckOff?: boolean;
  }>;
  createdAt: string;
}

export interface PaymentUpdate {
  paymentOnly: true;
  settledByName?: string;
  order: ServerOrder;
  table?: never;
  activities?: never;
}

export interface CollaborativeOrderSnapshot {
  paymentOnly?: false;
  order: ServerOrder;
  table: TableInfo | null;
  items: ServerOrderItem[];
  activityCount?: number;
  activities: ServerOrderActivity[];
  created?: boolean;
}

export interface InspectedOrderSnapshot extends CollaborativeOrderSnapshot {
  kots: Array<Pick<ServerKotTicket, 'id' | 'kotNumber' | 'kitchenStation' | 'status'> & {
    items: Array<{ itemName: string; quantity: number }>;
  }>;
}

export interface LiveTablesResponse {
  areas: AreaInfo[];
  tables: TableInfo[];
  recentActivities: ServerOrderActivity[];
}

export async function fetchLiveTables(outletId: string, view: 'pos' | 'reception' = 'reception'): Promise<LiveTablesResponse> {
  return apiFetch<LiveTablesResponse>(`/api/v1/tables/live?outletId=${encodeURIComponent(outletId)}${view === 'pos' ? '&view=pos' : ''}`);
}

export async function fetchCollaborativeOrder(orderId: string): Promise<CollaborativeOrderSnapshot> {
  return apiFetch<CollaborativeOrderSnapshot>(`/api/v1/orders/${encodeURIComponent(orderId)}/collaborative`);
}

export async function inspectCollaborativeOrder(orderId: string): Promise<InspectedOrderSnapshot> {
  return apiFetch<InspectedOrderSnapshot>(`/api/v1/orders/${encodeURIComponent(orderId)}/collaborative?view=inspector`);
}

export async function openOrJoinTableOrder(
  tableId: string,
  payload: {
    guestCount?: number;
    outletId?: string;
    items?: Array<{
      itemId: string;
      variantName?: string;
      quantity: number;
      unitPricePaise?: number;
      notes?: string;
    }>;
  } = {},
): Promise<CollaborativeOrderSnapshot> {
  return apiFetch<CollaborativeOrderSnapshot>(`/api/v1/orders/table/${encodeURIComponent(tableId)}/open`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function addItemsToCollaborativeOrder(
  orderId: string,
  payload: {
    expectedVersion?: number;
    guestCount?: number;
    items: Array<{
      itemId: string;
      variantName?: string;
      quantity: number;
      unitPricePaise?: number;
      notes?: string;
    }>;
  },
): Promise<CollaborativeOrderSnapshot> {
  return apiFetch<CollaborativeOrderSnapshot>(`/api/v1/orders/${encodeURIComponent(orderId)}/items/add`, {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function editCollaborativeOrderItem(
  orderId: string,
  orderItemId: string,
  payload: { expectedVersion?: number; quantity?: number; notes?: string },
): Promise<CollaborativeOrderSnapshot> {
  return apiFetch<CollaborativeOrderSnapshot>(
    `/api/v1/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(orderItemId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(payload),
    },
  );
}

export async function removeCollaborativeOrderItem(
  orderId: string,
  orderItemId: string,
  expectedVersion?: number,
  reason?: string,
): Promise<CollaborativeOrderSnapshot> {
  const qs = new URLSearchParams();
  if (expectedVersion !== undefined) qs.set('expectedVersion', String(expectedVersion));
  if (reason) qs.set('reason', reason);
  const query = qs.toString() ? `?${qs.toString()}` : '';
  return apiFetch<CollaborativeOrderSnapshot>(
    `/api/v1/orders/${encodeURIComponent(orderId)}/items/${encodeURIComponent(orderItemId)}${query}`,
    { method: 'DELETE' },
  );
}

export async function sendCollaborativeKot(
  orderId: string,
  options?: { print?: boolean; customer?: { customerName?: string; customerPhone?: string } },
): Promise<{
  kots: Array<Pick<ServerKotTicket, 'id' | 'kitchenStation'>>;
  unprintedStations?: string[];
}> {
  const printParam = options?.print ? '&print=1' : '';
  return apiFetch(`/api/v1/orders/${encodeURIComponent(orderId)}/kot?view=sync${printParam}`, {
    method: 'POST',
    body: options?.customer ? JSON.stringify(options.customer) : undefined,
  });
}

export async function markCollaborativeOrderBilled(orderId: string): Promise<ServerOrder> {
  return apiFetch(`/api/v1/orders/${encodeURIComponent(orderId)}/bill`, { method: 'POST' });
}

export async function requestCollaborativeOrderVoid(orderId: string, reason: string): Promise<ServerOrder> {
  return apiFetch(`/api/v1/orders/${encodeURIComponent(orderId)}/void-request`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export async function approveCollaborativeOrderVoid(orderId: string): Promise<ServerOrder> {
  return apiFetch(`/api/v1/orders/${encodeURIComponent(orderId)}/void-approve`, {
    method: 'POST',
  });
}

export async function rejectCollaborativeOrderVoid(orderId: string, reason?: string): Promise<ServerOrder> {
  return apiFetch(`/api/v1/orders/${encodeURIComponent(orderId)}/void-reject`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
}

export function mapServerItemsToCartLines(
  serverItems: ServerOrderItem[],
  menuLookup: MenuItem[],
): CartLine[] {
  const menuMap = new Map(menuLookup.map((m) => [m.id, m]));
  return serverItems
    .filter((it) => !it.isVoided && it.quantity > 0)
    .map((it) => ({
      lineId: it.id,
      item: menuMap.get(it.itemId) ?? {
        id: it.itemId,
        categoryId: '',
        name: it.itemName,
        basePricePaise: it.unitPricePaise,
        dietaryType: 'veg',
        gstRate: it.gstRate ?? 5,
        gstMode: it.gstMode ?? 'exclusive',
        kitchenStation: it.kitchenStation || 'main',
        isAvailable: true,
        variants: [],
        addons: [],
      },
      variantName: it.variantName ?? undefined,
      unitPricePaise: it.unitPricePaise,
      addons: [],
      quantity: it.quantity,
      notes: it.notes ?? '',
      itemDiscountPaise: it.itemDiscountPaise ?? 0,
      kotSentQty: it.kotSentQty ?? 0,
      addedByName: it.addedByName ?? null,
      updatedByName: it.updatedByName ?? null,
    }));
}
