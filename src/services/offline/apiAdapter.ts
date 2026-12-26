import { billCustomer } from './billCustomer';
import { fetchCatalog } from '../../api/menu';
import { apiAction, apiFetch, recentlyReachedApi, backendUrl, getSessionUser } from '../../api/client';
import type { AreaInfo, Category, MenuItem, TableInfo } from '../../types/pos';
import type {
  DeviceInfo,
  SyncActionType,
  SyncAdapter,
  SyncAdapterResponse,
} from './syncTypes';

/**
 * Local orders intentionally retain rich POS state (customer data, calculated
 * totals, device details, modifiers, etc.). The server order API is the source
 * of truth for those totals and only accepts its small, validated create DTO.
 * Keep this conversion at the HTTP boundary so offline persistence remains
 * rich while sync requests never leak local-only fields into strict validation.
 */
function syncHeaders(payload: Record<string, unknown>, key: string) {
  const user = getSessionUser();
  if (user && payload.tenantId && user.tenantId !== payload.tenantId) {
    throw new Error('Sign in to the original business to sync this order');
  }
  const outlet = payload.outletId;
  return { 'Idempotency-Key': key, ...(typeof outlet === 'string' && /^[a-f0-9-]{36}$/i.test(outlet) ? { 'X-Outlet-Id': outlet } : {}) };
}

function toCreateOrderPayload(payload: Record<string, unknown>) {
  const rawItems = Array.isArray(payload.items) ? payload.items : [];
  const items = rawItems.flatMap((raw) => {
    if (!raw || typeof raw !== 'object') return [];
    const line = raw as {
      item?: { id?: unknown };
      itemId?: unknown;
      variantName?: unknown;
      unitPricePaise?: number;
      itemDiscountPaise?: number;
      customName?: string;
      customGstRate?: number;
      quantity?: unknown;
      notes?: unknown;
    };
    const itemId = typeof line.itemId === 'string' ? line.itemId : line.item?.id;
    const quantity = typeof line.quantity === 'number' ? line.quantity : Number(line.quantity);
    if (typeof itemId !== 'string' || !Number.isInteger(quantity) || quantity < 1) return [];
    return [{
      itemId,
      quantity,
      ...(line.unitPricePaise !== undefined ? { unitPricePaise: line.unitPricePaise } : {}),
      ...(line.itemDiscountPaise ? { itemDiscountPaise: line.itemDiscountPaise } : {}),
      ...(line.customName ? { customName: line.customName, customGstRate: line.customGstRate } : {}),
      ...(typeof line.variantName === 'string' && line.variantName ? { variantName: line.variantName } : {}),
      ...(typeof line.notes === 'string' && line.notes.trim() ? { notes: line.notes.trim() } : {}),
    }];
  });
  const orderType = payload.orderType;
  const dineIn = orderType === 'dine_in';
  return {
    ...(typeof payload.localOrderId === 'string' ? { clientOrderId: payload.localOrderId } : {}),
    orderType,
    ...billCustomer(payload),
    ...(dineIn && typeof payload.tableId === 'string' ? { tableId: payload.tableId } : {}),
    items,
    ...(payload.discountValue !== undefined ? { discountValue: payload.discountValue, discountType: payload.discountType } : {}),
    ...(payload.serviceChargeRate !== undefined ? { serviceChargeRate: payload.serviceChargeRate } : {}),
    ...(payload.deliveryChargePaise !== undefined ? { deliveryChargePaise: payload.deliveryChargePaise } : {}),
  };
}

/**
 * Production HTTP Sync Adapter.
 * Sends `Idempotency-Key` header on every mutating sync request.
 * Note: Backend endpoints must enforce idempotency and return conflict details on 409.
 */
export class HttpSyncAdapter implements SyncAdapter {
  readonly mode = 'http' as const;

  async checkHealth(): Promise<{ ok: boolean; latencyMs: number; message?: string }> {
    if (recentlyReachedApi()) return { ok: true, latencyMs: 0 };
    const start = Date.now();
    try {
      const res = await fetch(backendUrl('/api/v1/health'), { method: 'GET', cache: 'no-store' });
      const latencyMs = Date.now() - start;
      if (!res.ok) {
        return { ok: false, latencyMs, message: `Health check HTTP ${res.status}` };
      }
      return { ok: true, latencyMs };
    } catch (e) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: e instanceof Error ? e.message : 'Backend unreachable',
      };
    }
  }

  async registerDevice(device: DeviceInfo): Promise<SyncAdapterResponse> {
    try {
      const res = await apiFetch<{ id?: string; deviceId?: string }>('/api/v1/devices/register', {
        method: 'POST',
        body: JSON.stringify({ outletId: device.outletId, name: device.deviceName, deviceFingerprint: device.deviceId, platform: device.deviceType }),
      });
      return { ok: true, serverId: res.id || res.deviceId || device.deviceId };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'Device registration failed',
        retryable: true,
      };
    }
  }

  async syncOrder(
    action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      const isVoid =
        action === 'void' && typeof payload.serverOrderId === 'string';
      const isUpdate =
        action === 'update' && typeof payload.serverOrderId === 'string' && payload.serverOrderId.length > 0;
      const path = isVoid
        ? `/api/v1/orders/${payload.serverOrderId}/void`
        : isUpdate
        ? `/api/v1/orders/${payload.serverOrderId}/items?view=sync`
        : '/api/v1/orders/sync?view=sync';
      const method = isUpdate ? 'PATCH' : 'POST';
      const create = toCreateOrderPayload(payload);
      const { orderType, clientOrderId, tableId, ...changes } = create;
      if (action === 'void' && !isVoid) return { ok: false, retryable: true, error: 'Waiting for the order to sync before voiding' };
      const body = isVoid
        ? { reason: String(payload.voidReason || payload.reason || 'Voided from offline POS') }
        : isUpdate ? changes : create;
      const res = await apiFetch<{
        order?: { id: string; orderNumber?: string };
        id?: string;
        orderNumber?: string;
      }>(path, {
        method,
        headers: syncHeaders(payload, idempotencyKey),
        body: JSON.stringify(body),
      });
      const serverId = res.order?.id || res.id;
      const serverOrderNumber = res.order?.orderNumber || res.orderNumber;
      return { ok: true, serverId, serverOrderNumber };
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Order sync failed';
      if (msg.includes('409') || msg.toLowerCase().includes('conflict')) {
        return { ok: false, conflictType: 'order_changed', error: msg, retryable: false };
      }
      return { ok: false, error: msg, retryable: true };
    }
  }

  async syncPayment(
    _action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      if (payload.waiveShortfall && payload.method === 'cash') {
        const cashKey = idempotencyKey.replace(/[^a-zA-Z0-9:_-]/g, '-').slice(0, 96);
        const res = await apiFetch<{ payment?: { id?: string }; id?: string }>(
          '/api/v1/payments/collect-cash-due?view=sync',
          {
            method: 'POST',
            headers: syncHeaders(payload, cashKey),
            body: JSON.stringify({
              orderId: payload.serverOrderId || payload.localOrderId,
              amountPaise: payload.amountPaise,
              tenderedPaise: payload.tenderedPaise ?? payload.amountPaise,
              ...billCustomer(payload),
              waiveShortfall: true,
              idempotencyKey: cashKey,
            }),
          },
        );
        return { ok: true, serverId: res.payment?.id || res.id };
      }

      const res = await apiFetch<{ payment?: { id: string }; id?: string; paymentId?: string }>('/api/v1/payments/capture?view=sync', {
        method: 'POST',
        headers: syncHeaders(payload, idempotencyKey),
        body: JSON.stringify({
          orderId: payload.serverOrderId || payload.localOrderId,
          ...billCustomer(payload),
          method: payload.method,
          amountPaise: payload.amountPaise,
          tenderedPaise: payload.tenderedPaise,
          ...(typeof payload.changeReturnedPaise === 'number'
            ? { changeReturnedPaise: payload.changeReturnedPaise }
            : {}),
          ...(typeof payload.changeAction === 'string' ? { changeAction: payload.changeAction } : {}),
          idempotencyKey,
        }),
      });
      return { ok: true, serverId: res.payment?.id || res.id || res.paymentId };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'Payment sync failed',
        retryable: true,
      };
    }
  }

  async syncKot(
    _action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      const targetOrderId = (payload.serverOrderId || payload.localOrderId) as string;
      const printParam = payload.printRequested ? '&print=1' : '';
      const res = await apiFetch<{
        id?: string;
        kotId?: string;
        kots?: Array<{ id: string; kitchenStation: string }>;
        unprintedStations?: string[];
      }>(
        `/api/v1/orders/${targetOrderId}/kot?view=sync${printParam}`,
        {
          method: 'POST',
          headers: syncHeaders(payload, idempotencyKey),
        },
      );
      const byStation = Object.fromEntries((res.kots || []).map((ticket) => [ticket.kitchenStation, ticket.id]));
      return {
        ok: true,
        serverId: byStation[String(payload.station)] || res.id || res.kotId,
        serverData: byStation,
        unprintedStations: res.unprintedStations,
      };
    } catch (e) {
      return {
        ok: false,
        error: e instanceof Error ? e.message : 'KOT sync failed',
        retryable: true,
      };
    }
  }

  async syncTable(
    _action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      await apiAction(`/api/v1/tables/${payload.tableId}/status`, {
        method: 'PATCH',
        headers: syncHeaders(payload, idempotencyKey),
        body: JSON.stringify({ status: payload.status }),
      });
      return { ok: true, serverId: payload.tableId as string };
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Table sync failed';
      if (msg.includes('409') || msg.toLowerCase().includes('occupied')) {
        return { ok: false, conflictType: 'table_occupied', error: msg, retryable: false };
      }
      return { ok: false, error: msg, retryable: true };
    }
  }

  async fetchMenu(): Promise<{ categories: Category[]; items: MenuItem[]; version: number }> {
    const {categories, items} = await fetchCatalog();
    return { categories, items, version: Date.now() };
  }

  async fetchTables(): Promise<{ areas: AreaInfo[]; tables: TableInfo[]; version: number }> {
    const res = await apiFetch<{ areas: AreaInfo[]; tables: TableInfo[] }>('/api/v1/tables');
    return { areas: res.areas || [], tables: res.tables || [], version: Date.now() };
  }

  async syncAccounting(
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      if (payload.sourceType === 'pos_sale' && idempotencyKey.startsWith('pos-sale-')) {
        const res = await apiFetch<{ journal: { id: string } }>('/api/v1/payments/sale-journal', {
          method: 'POST', headers: syncHeaders(payload, idempotencyKey),
          body: JSON.stringify({ sourceId: payload.sourceId }),
        });
        return { ok: true, serverId: res.journal.id };
      }
      // Both writes use the original identifiers so retries cannot duplicate the payout.
      const { expense, ...journal } = payload;
      if (expense && payload.sourceType === 'expense') {
        await apiAction('/api/v1/expenses', {
          method: 'POST', headers: syncHeaders(payload, 'expense-record-' + payload.sourceId),
          body: JSON.stringify(expense),
        });
      }
      const res = await apiFetch<{ journal?: { id: string } }>('/api/v1/accounting/journals', {
        method: 'POST',
        headers: syncHeaders(payload, idempotencyKey),
        body: JSON.stringify({ ...journal, idempotencyKey }),
      });
      return { ok: true, serverId: res.journal?.id };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Accounting sync failed', retryable: true };
    }
  }

  async syncTransfer(
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      const res = await apiFetch<{ id?: string }>('/api/v1/multi-outlet/transfers', {
        method: 'POST',
        headers: syncHeaders(payload, idempotencyKey),
        body: JSON.stringify(payload),
      });
      return { ok: true, serverId: res.id };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Transfer sync failed', retryable: true };
    }
  }

  async syncOnlineOrder(
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    try {
      const res = await apiFetch<{ orderId?: string }>('/api/v1/public/orders', {
        method: 'POST',
        headers: syncHeaders(payload, idempotencyKey),
        body: JSON.stringify({ ...payload, idempotencyKey }),
      });
      return { ok: true, serverId: res.orderId };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : 'Online order sync failed', retryable: true };
    }
  }
}

/**
 * Clearly-marked local/simulated adapter for offline testing or environments without
 * an active backend server. Never claims simulated sync is real backend confirmation.
 */
export class SimulatedSyncAdapter implements SyncAdapter {
  readonly mode = 'simulated' as const;
  private seenKeys = new Map<string, SyncAdapterResponse>();
  public simulateFailure = false;
  public simulateConflictType: SyncAdapterResponse['conflictType'] | null = null;

  async checkHealth(): Promise<{ ok: boolean; latencyMs: number; message?: string }> {
    return {
      ok: !this.simulateFailure,
      latencyMs: 5,
      message: this.simulateFailure ? 'Simulated backend unavailable' : 'Simulated adapter ready',
    };
  }

  async registerDevice(device: DeviceInfo): Promise<SyncAdapterResponse> {
    if (this.simulateFailure) {
      return { ok: false, simulated: true, error: 'Simulated network failure', retryable: true };
    }
    return { ok: true, simulated: true, serverId: `SIM-DEV-${device.deviceId.slice(0, 8)}` };
  }

  private handleIdempotent(
    prefix: string,
    idempotencyKey: string,
    serverNum?: string,
  ): SyncAdapterResponse {
    if (this.simulateFailure) {
      return { ok: false, simulated: true, error: 'Simulated sync failure', retryable: true };
    }
    if (this.simulateConflictType) {
      return {
        ok: false,
        simulated: true,
        conflictType: this.simulateConflictType,
        error: `Simulated conflict: ${this.simulateConflictType}`,
        retryable: false,
      };
    }
    const existing = this.seenKeys.get(idempotencyKey);
    if (existing) {
      return existing;
    }
    const res: SyncAdapterResponse = {
      ok: true,
      simulated: true,
      serverId: `${prefix}-${crypto.randomUUID().slice(0, 8)}`,
      serverOrderNumber: serverNum,
    };
    this.seenKeys.set(idempotencyKey, res);
    return res;
  }

  async syncOrder(
    _action: SyncActionType,
    _payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    return this.handleIdempotent(
      'SIM-ORD',
      idempotencyKey,
      `SIM-${Math.floor(1000 + Math.random() * 9000)}`,
    );
  }

  async syncPayment(
    _action: SyncActionType,
    _payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    return this.handleIdempotent('SIM-PAY', idempotencyKey);
  }

  async syncKot(
    _action: SyncActionType,
    _payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    return this.handleIdempotent('SIM-KOT', idempotencyKey);
  }

  async syncTable(
    _action: SyncActionType,
    payload: Record<string, unknown>,
    idempotencyKey: string,
  ): Promise<SyncAdapterResponse> {
    return this.handleIdempotent(`SIM-TBL-${String(payload.tableId || '')}`, idempotencyKey);
  }

  async fetchMenu(): Promise<{ categories: Category[]; items: MenuItem[]; version: number }> {
    return { categories: [], items: [], version: 0 };
  }

  async fetchTables(): Promise<{ areas: AreaInfo[]; tables: TableInfo[]; version: number }> {
    return { areas: [], tables: [], version: 0 };
  }
}
