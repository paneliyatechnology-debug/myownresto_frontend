import { singleSubmit } from '../utils/singleSubmit';
import { rupeesInput } from '../utils/rupeesInput';
import {usePlanFeature} from '../PlanFeatures';
import { DatePicker } from '../components/DatePicker';
import { localDay } from '../utils/calendar';
import { FilePdf, FileXls } from '@phosphor-icons/react';
import { PageMark } from '../components/ui/PageMark';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import {
  Money as Banknote,
  CreditCard,
  Printer,
  QrCode,
  ArrowsClockwise as RefreshCw,
  MagnifyingGlass as Search,
  ShieldWarning as ShieldAlert,
  Wallet,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { activeOutletId, getSessionUser, apiAction, apiFetch, formatRupees } from '../api/client';
import { navigateTo } from '../routes/appRouter';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { billPrinter, submitBill } from '../services/directPrint';
import type { ServerPrinter } from '../utils/printerProfiles';
import { ReceiptModal } from '../components/ReceiptModal';
import { Pagination, usePagination } from '../components/Pagination';
import {
  getAllLocalOrders,
  getLocalOrderWithItems,
  incrementLocalOrderReprint,
  voidLocalOrder,
} from '../services/offline/localOrderRepository';
import { getAllLocalPayments } from '../services/offline/localPaymentRepository';
import { syncEngine } from '../services/offline/offlineRuntime';
import { reverseInventoryForOrder } from '../modules/inventory/services/posInventoryService';
import { reversePosSaleJournal } from '../modules/accounting/services/posAccountingService';
import {
  adjustReceivableForRefund,
  recordReceivablePayment,
  voidReceivableForOrder,
} from '../modules/accounting/services/cashAndReconService';
import { reverseLoyaltyForRefund } from '../modules/crm/services/loyaltyService';
import { refundWalletForOrder } from '../modules/crm/services/walletService';
import { splitEvenlyPaise, type BillingBreakdown } from '../services/billing';
import { localDb } from '../services/offline/localDatabase';
import { updateLocalTableStatus } from '../services/offline/localMenuRepository';
import { LiveTablesReceptionPanel } from '../modules/orders/components/LiveTablesReceptionPanel';
import type { CartLine, TableInfo } from '../types/pos';

import { mergeOrderHistory, outstandingOrders, reconcileConfirmedPayments, type OrderRow } from '../services/offline/orderHistory';

interface SettlementReport {
  count: number;
  byMethod: { cash: number; upi: number; card: number; wallet: number };
  totalNetPaise: number;
}
interface CashChangeEntry { id: string; amountPaise: number; tenderedPaise: number | null; changePaise: number; returnedPaise: number; createdAt: string; returns: Array<{ amountPaise: number; userId: string; at: string }> }

const orderDate = new Intl.DateTimeFormat('en-IN', {day:'2-digit',month:'short',year:'numeric',hour:'numeric',minute:'2-digit'});

async function fetchHistory(current: () => boolean) {
  const rows: OrderRow[] = [];
  const limit = 500;
  while (current()) {
    const batch = await apiFetch<OrderRow[]>('/api/v1/orders?view=history&limit='+limit+'&offset='+rows.length);
    if (rows.length && batch.length && batch[0].id === rows[0].id) throw new Error('History pagination unavailable');
    rows.push(...batch);
    if (batch.length < limit) break;
  }
  return rows;
}

const hasBalance = (o: OrderRow) => !['settled', 'void'].includes(o.status) && o.totalPaise > o.paidPaise;

export function OrdersPage({ params, pickupLabel = 'Takeaway' }: { params?: URLSearchParams; pickupLabel?: string }) {
  const biz = useBusiness();
  const typeLabel = (type: string) => type === 'takeout' ? pickupLabel : type.replace(/_/g, ' ');
  const [orderView, setOrderView] = useState<'history' | 'tables'>('history');
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const permissions = getSessionUser()?.permissions ?? [];
  const canAdd=usePlanFeature('pos') && permissions.includes('create_order');
  const canReport = permissions.includes('view_reports');
  const [settlement, setSettlement] = useState<SettlementReport | null>(null);
  const [search, setSearch] = useState(params?.get('order') ?? '');
  const [statusFilter, setStatusFilter] = useState(params?.get('view') === 'running' ? 'running' : 'all');
  const [fromDay, setFromDay] = useState('');
  const [toDay, setToDay] = useState('');
  const [deviceOnly, setDeviceOnly] = useState(false);
  const [refreshing, setRefreshing] = useState(true);
  const [exporting, setExporting] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [emptyTarget, setEmptyTarget] = useState<OrderRow | null>(null);
  const [closingEmpty, setClosingEmpty] = useState(false);
  const [voidTargetId, setVoidTargetId] = useState<string | null>(null);
  const [refunding, setRefunding] = useState(false);
  const [refundTarget, setRefundTarget] = useState<OrderRow | null>(null);
  const [refundRupees, setRefundRupees] = useState<string>('');
  const [refundReason, setRefundReason] = useState<string>('Customer return / refund');
  const [splitTarget, setSplitTarget] = useState<OrderRow | null>(null);
  const [splitPeople, setSplitPeople] = useState('2');
  const [payTarget, setPayTarget] = useState<OrderRow | null>(null);
  const [cashReceived, setCashReceived] = useState('');
  const [shortfallMode, setShortfallMode] = useState<'partial' | 'waive'>('partial');
  const [payBusy, setPayBusy] = useState(false);
  const [paymentError, setPaymentError] = useState('');
  const [changeReturnedNow, setChangeReturnedNow] = useState(false);
  const [changeOrder, setChangeOrder] = useState<OrderRow | null>(null);
  const [changeHistory, setChangeHistory] = useState<CashChangeEntry[]>([]);
  const [changeAmount, setChangeAmount] = useState<Record<string, string>>({});
  const [changeBusy, setChangeBusy] = useState(false);
  const [changeError, setChangeError] = useState('');
  const [transferTarget, setTransferTarget] = useState<OrderRow | null>(null);
  const [transferTables, setTransferTables] = useState<TableInfo[]>([]);
  const [transferDestTableId, setTransferDestTableId] = useState<string>('');
  const [transferItemsList, setTransferItemsList] = useState<Array<{ id: string; name: string; quantity: number }>>([]);
  const [selectedTransferItemIds, setSelectedTransferItemIds] = useState<string[]>([]);
  const [printer, setPrinter] = useState<ServerPrinter | null>(null);
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    void billPrinter().then(p => setPrinter(p ?? null)).catch(() => setPrinter(null));
  }, []);
  const [reprintData, setReprintData] = useState<{
    sample?: boolean; billStatus?: string; billDate?: string;
    onPrinted: () => Promise<unknown>;
    orderNumber: string;
    tableName?: string;
    lines: CartLine[];
    breakdown: BillingBreakdown;
    paymentSummary: string;
  } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const loadVersion = useRef(0);
  const load = async () => {
    const version = ++loadVersion.current;
    setRefreshing(true);
    try {
      setErr(null);
      const [ordersFromDevice, pending] = await Promise.all([
        getAllLocalOrders(),
        outstandingOrders(localDb),
      ]);

      const outlet = activeOutletId();
      const localOrders = ordersFromDevice.filter((o) => !outlet || o.outletId === outlet);
      const localRows: OrderRow[] = localOrders.map((o) => ({
        id: o.id,
        orderNumber: o.serverOrderNumber || o.orderNumber,
        orderType: o.orderType,
        status: o.orderStatus,
        totalPaise: o.totalPaise,
        paidPaise: o.paidPaise,
        customerName: o.customerName ?? null,
        customerPhone: o.customerPhone ?? null,
        reprintCount: o.reprintCount,
        createdAt: o.createdAt,
        syncStatus: o.syncStatus,
        isLocalOnly: !o.serverOrderId,
        isLocalRecord: true,
        serverOrderId: o.serverOrderId,
      }));

      let merged = mergeOrderHistory(localRows, [], pending);
      let localOnly = false;
      let rep: SettlementReport | null = null;
      try {
        const [serverList, serverRep] = await Promise.all([
          fetchHistory(() => version === loadVersion.current),
          canReport ? apiFetch<SettlementReport>('/api/v1/payments/settlement').catch(() => null) : null,
        ]);
        merged = mergeOrderHistory(localRows, serverList, pending);
        rep = serverRep;
        await reconcileConfirmedPayments(localDb, localRows, serverList).catch(() => undefined);
      } catch {
        localOnly = true;
        const localPayments = canReport && localOrders.length
          ? await localDb.payments.where('orderId').anyOf(localOrders.map(o => o.id)).toArray()
          : [];
        const byMethod = { cash: 0, upi: 0, card: 0, wallet: 0 };
        let totalNetPaise = 0;
        for (const p of localPayments) {
          if (p.status !== 'Failed' && p.status !== 'Cancelled' && p.method !== 'credit') {
            byMethod[p.method] = (byMethod[p.method] || 0) + p.amountPaise;
            totalNetPaise += p.amountPaise;
          }
        }
        rep = { count: localPayments.length, byMethod, totalNetPaise };
      }

      if (version !== loadVersion.current) return;
      setDeviceOnly(localOnly);
      setOrders(merged);
      setSettlement(canReport ? rep : null);
    } catch (e) {
      if (version === loadVersion.current) setErr(e instanceof Error ? e.message : 'Failed to load orders');
    } finally {
      if (version === loadVersion.current) setRefreshing(false);
    }
  };

  useEffect(() => {
    void load();
    let queued = 0;
    return syncEngine.subscribe(({ queuedOps }) => {
      if (queued > 0 && queuedOps === 0) void load();
      queued = queuedOps;
    });
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const mQ =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        (o.customerPhone && o.customerPhone.toLowerCase().includes(q)) ||
        (o.customerName && o.customerName.toLowerCase().includes(q));
      const mS = statusFilter === 'all' || (statusFilter === 'running' ? !['settled', 'void'].includes(o.status) :
        statusFilter === 'pending' ? hasBalance(o) : o.status === statusFilter);
      const day = localDay(new Date(o.createdAt));
      if ((fromDay && day < fromDay) || (toDay && day > toDay)) return false;
      const mT = typeFilter === 'all' || (o.isPickup ? 'pickup' : o.orderType) === typeFilter;
      return mQ && mS && mT;
    });
  }, [orders, search, statusFilter, typeFilter, fromDay, toDay]);
  const download = async (format:'pdf'|'xlsx') => {
    if (!canReport || !filtered.length || exporting || refreshing) return;
    setExporting(format);
    setErr(null);
    try {
      const { exportOrders } = await import('../utils/orderExport');
      await exportOrders(filtered, pickupLabel, format, deviceOnly);
    } catch {
      setErr('Unable to download orders. Please try again.');
    } finally {
      setExporting('');
    }
  };
  const orderPages = usePagination(filtered, JSON.stringify([search, statusFilter, typeFilter, fromDay, toDay]));
  const splitCount = /^\d+$/.test(splitPeople) ? Number(splitPeople) : 0;
  const validSplitCount = Number.isSafeInteger(splitCount) && splitCount >= 2;
  const payDue = payTarget ? Math.max(0, payTarget.totalPaise - payTarget.paidPaise) : 0;
  const cashValid = /^(?:\d+)(?:\.\d{1,2})?$/.test(cashReceived);
  const cashPaise = cashValid ? Math.round(Number(cashReceived) * 100) : 0;
  const isShortfall = cashValid && cashPaise > 0 && cashPaise < payDue;
  const shortfallPaise = isShortfall ? payDue - cashPaise : 0;
  const openCash = (order: OrderRow) => {
    setPaymentError('');
    setChangeReturnedNow(false);
    setShortfallMode('partial');
    setCashReceived((Math.max(0, order.totalPaise - order.paidPaise) / 100).toFixed(2));
    setPayTarget(order);
  };
  const openChangeHistory = async (order: OrderRow) => { if (!order.serverOrderId) return; setChangeOrder(order); setChangeError(''); setChangeHistory([]); setChangeBusy(true); try { setChangeHistory(await apiFetch<CashChangeEntry[]>(`/api/v1/payments/order/${order.serverOrderId}/cash-change`)); } catch (error) { setChangeError(error instanceof Error ? error.message : 'Unable to load change history'); } finally { setChangeBusy(false); } };
  const recordChange = async (entry: CashChangeEntry) => { const raw = changeAmount[entry.id] || ''; if (!/^\d+(?:\.\d{1,2})?$/.test(raw)) { setChangeError('Enter a valid amount returned.'); return; } const amount = Math.round(Number(raw) * 100); if (!Number.isSafeInteger(amount) || amount <= 0 || amount > entry.changePaise - entry.returnedPaise) { setChangeError('Amount must be greater than zero and no more than the remaining change.'); return; } const storageKey = `rasoios:change-return:${entry.id}:${amount}`; let key = sessionStorage.getItem(storageKey); if (!key) { key = `change:${crypto.randomUUID()}`; sessionStorage.setItem(storageKey, key); } setChangeBusy(true); setChangeError(''); try { await apiAction(`/api/v1/payments/${entry.id}/cash-change`, { method: 'POST', body: JSON.stringify({ amountPaise: amount, idempotencyKey: key }) }); if (changeOrder?.serverOrderId) setChangeHistory(await apiFetch<CashChangeEntry[]>(`/api/v1/payments/order/${changeOrder.serverOrderId}/cash-change`)); sessionStorage.removeItem(storageKey); setChangeAmount((previous) => ({ ...previous, [entry.id]: '' })); } catch (error) { setChangeError(error instanceof Error ? error.message : 'Unable to record change'); } finally { setChangeBusy(false); } };
  const collectCash = async () => {
    if (!payTarget || payBusy || !cashValid || !Number.isSafeInteger(cashPaise) || cashPaise <= 0 || !payTarget.serverOrderId || !payTarget.serverVerified) return;
    setPayBusy(true);
    setPaymentError('');
    const isPartial = cashPaise < payDue && shortfallMode === 'partial';
    const isWaive = cashPaise < payDue && shortfallMode === 'waive';
    const appliedPaise = cashPaise < payDue ? cashPaise : payDue;
    const returnedPaise = cashPaise > payDue && changeReturnedNow ? cashPaise - payDue : 0;
    const modeTag = isPartial ? 'partial' : isWaive ? 'waive' : 'full';
    const storageKey = `rasoios:cash-due:${payTarget.serverOrderId}:${appliedPaise}:${cashPaise}:${returnedPaise}:${modeTag}`;
    let key = sessionStorage.getItem(storageKey);
    if (!key) {
      key = `cashdue:${crypto.randomUUID()}`;
      sessionStorage.setItem(storageKey, key);
    }
    try {
      const result = await apiFetch<{ order: { id: string; paidPaise: number; totalPaise?: number; roundOffPaise?: number; status: string } }>(
        '/api/v1/payments/collect-cash-due?view=balance',
        {
          method: 'POST',
          body: JSON.stringify({
            orderId: payTarget.serverOrderId,
            expectedDuePaise: payDue,
            amountPaise: appliedPaise,
            tenderedPaise: cashPaise,
            changeReturnedPaise: returnedPaise,
            ...(isPartial ? { allowPartial: true } : {}),
            ...(isWaive ? { waiveShortfall: true } : {}),
            idempotencyKey: key,
          }),
        },
      );
      const localOrder =
        (await localDb.orders.get(payTarget.id)) ||
        (payTarget.serverOrderId
          ? await localDb.orders.where('serverOrderId').equals(payTarget.serverOrderId).first()
          : undefined);
      if (localOrder) {
        await localDb.orders.update(localOrder.id, {
          paidPaise: result.order.paidPaise,
          totalPaise: result.order.totalPaise ?? localOrder.totalPaise,
          roundOffPaise: result.order.roundOffPaise ?? localOrder.roundOffPaise,
          orderStatus: (result.order.status || (isPartial ? localOrder.orderStatus : 'settled')) as typeof localOrder.orderStatus,
          paymentStatus: result.order.status === 'settled' ? 'Confirmed' : localOrder.paymentStatus,
          syncStatus: 'synced',
          updatedAt: new Date().toISOString(),
        });
        if (result.order.status === 'settled' && localOrder.tableId) {
          const table = await localDb.tableCache.get(localOrder.tableId);
          if (table && (table.activeOrderId === localOrder.id || table.activeOrderId === localOrder.serverOrderId)) {
            await updateLocalTableStatus(localOrder.tableId, 'free', null, false);
          }
        }
      }
      if (result.order.status === 'settled') {
        const orderKeys = [payTarget.id, payTarget.serverOrderId, localOrder?.id].filter(Boolean) as string[];
        for (const keyId of orderKeys) {
          const openRecs = await localDb.accReceivables
            .where('orderId')
            .equals(keyId)
            .filter((r) => r.status !== 'paid' && r.status !== 'void')
            .toArray()
            .catch(() => []);
          for (const rec of openRecs) {
            const rem = Math.max(0, rec.totalPaise - rec.paidPaise);
            if (rem > 0) {
              await recordReceivablePayment(rec.id, Math.min(rem, appliedPaise), localDb, {
                method: 'cash',
                reference: payTarget.orderNumber,
                idempotencyKey: `settle-due-${rec.id}-${key}`,
              }).catch(() => undefined);
            }
          }
        }
        try {
          const rawCtx = localStorage.getItem('rasoios_active_order_ctx_v1');
          const parsedCtx = rawCtx ? JSON.parse(rawCtx) : null;
          if (
            parsedCtx &&
            (parsedCtx.activeOrderId === payTarget.id ||
              parsedCtx.activeOrderId === payTarget.serverOrderId ||
              (localOrder && parsedCtx.activeOrderId === localOrder.id))
          ) {
            localStorage.removeItem('rasoios_active_order_ctx_v1');
            localStorage.removeItem('rasoios_active_cart_v2');
          }
        } catch {
          /* ignore storage parse error */
        }
      }
      sessionStorage.removeItem(storageKey);
      setPayTarget(null);
      if (isPartial) {
        setMsg(`Partial cash of ${formatRupees(appliedPaise)} recorded. Remaining due: ${formatRupees(payDue - appliedPaise)}.`);
      } else if (isWaive) {
        setMsg(`Cash ${formatRupees(appliedPaise)} recorded with ${formatRupees(payDue - appliedPaise)} round-off waive. Order settled.`);
      } else {
        setMsg(cashPaise > payDue ? `Cash payment recorded. Use Cash history to record ${formatRupees(cashPaise - payDue)} change when returned.` : 'Cash payment recorded.');
      }
      await load();
    } catch (error) {
      setPaymentError(error instanceof Error ? error.message : 'Unable to record payment');
    } finally {
      setPayBusy(false);
    }
  };

  const reprint = async (id: string, preview = false) => {
    if (printing) return;
    setPrinting(true);
    setErr(null);
    setMsg(null);
    try {
      await loadBillForPrint(id, preview);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Check the print queue before retrying.');
    } finally {
      setPrinting(false);
    }
  };

  const loadBillForPrint = async (id: string, preview: boolean) => {
    const output = async (bill: NonNullable<typeof reprintData>) => {
      if (preview || !printer) {
        setReprintData({...bill, sample:row?.paymentMode==='test', billStatus:row?.status,
          billDate:row && orderDate.format(new Date(row.createdAt))});
        return;
      }
      await submitBill(printer, bill);
      setMsg(bill.orderNumber + ' submitted to ' + printer.queue);
      await bill.onPrinted().catch(() => setErr('Sent to printer. Reprint count unavailable. Do not resend.'));
    };
    const row = orders.find((o) => o.id === id);
    const localWithItems = row?.isLocalRecord ? await getLocalOrderWithItems(id).catch(() => null) : null;

    if (localWithItems && localWithItems.items.length > 0) {
      const o = localWithItems.order;
      const lines: CartLine[] = localWithItems.items.map((it) => ({
        lineId: it.id,
        item: {
          id: it.itemId,
          categoryId: '',
          name: it.itemNameSnapshot,
          basePricePaise: it.pricePaise,
          dietaryType: 'veg',
          gstRate: 5,
          gstMode: 'exclusive',
          isAvailable: true,
          kitchenStation: it.kitchenStation || 'main',
          variants: [],
          addons: [],
        },
        unitPricePaise: it.pricePaise,
        addons: [],
        quantity: it.quantity,
        itemDiscountPaise: it.discountPaise || 0,
        notes: it.notes,
        kotSentQty: it.status === 'kot_sent' ? it.quantity : 0,
      }));
      const gst = row?.gstPaise ?? o.taxPaise;
      await output({
        onPrinted: () => incrementLocalOrderReprint(id),
        orderNumber: row?.orderNumber || o.orderNumber,
        tableName: (row?.isPickup ? 'Pickup' : typeLabel(o.orderType)).toUpperCase(),
        lines,
        breakdown: {
          subtotalPaise: row?.subtotalPaise ?? o.subtotalPaise,
          itemDiscountPaise: 0,
          orderDiscountPaise: row?.discountPaise ?? o.discountPaise,
          totalDiscountPaise: row?.discountPaise ?? o.discountPaise,
          taxablePaise: Math.max(0, (row?.subtotalPaise ?? o.subtotalPaise) - (row?.discountPaise ?? o.discountPaise)),
          gstPaise: gst,
          cgstPaise: row?.cgstPaise ?? Math.floor(gst / 2),
          sgstPaise: row?.sgstPaise ?? (gst - Math.floor(gst / 2)),
          igstPaise: 0,
          serviceChargePaise: row?.serviceChargePaise ?? o.serviceChargePaise,
          deliveryChargePaise: o.deliveryChargePaise || 0,
          roundOffPaise: row?.roundOffPaise ?? o.roundOffPaise,
          grandTotalPaise: row?.totalPaise ?? o.totalPaise,
        },
        paymentSummary: `Paid ${formatRupees(row?.paidPaise ?? o.paidPaise)}`,
      });
      return;
    }

    const serverId = row?.serverOrderId || row?.id || id;
    try {
      const serverItems = await apiFetch<
          Array<{
            id: string;
            itemId: string;
            itemName: string;
            variantName?: string | null;
            kitchenStation?: string;
            unitPricePaise: number;
            quantity: number;
            gstRate?: number;
            gstMode?: 'inclusive' | 'exclusive';
            notes?: string | null;
            kotSentQty?: number;
            isVoided?: boolean;
          }>
        >(`/api/v1/orders/${serverId}/items`);

      const activeItems = serverItems.filter((it) => !it.isVoided && it.quantity > 0);
      if (activeItems.length === 0) {
        setErr('No billable items found for this order.');
        return;
      }

      const lines: CartLine[] = activeItems.map((it) => ({
        lineId: it.id,
        item: {
          id: it.itemId,
          categoryId: '',
          name: it.itemName,
          basePricePaise: it.unitPricePaise,
          dietaryType: 'veg',
          gstRate: (it.gstRate as 0 | 5 | 12 | 18 | 28) ?? 5,
          gstMode: it.gstMode ?? 'exclusive',
          isAvailable: true,
          kitchenStation: it.kitchenStation || 'main',
          variants: [],
          addons: [],
        },
        variantName: it.variantName ?? undefined,
        unitPricePaise: it.unitPricePaise,
        addons: [],
        quantity: it.quantity,
        itemDiscountPaise: 0,
        notes: it.notes ?? '',
        kotSentQty: it.kotSentQty ?? it.quantity,
      }));

      const subtotal = row?.subtotalPaise ?? activeItems.reduce((s, it) => s + it.unitPricePaise * it.quantity, 0);
      const discount = row?.discountPaise ?? 0;
      const gst = row?.gstPaise ?? 0;
      const cgst = row?.cgstPaise ?? Math.floor(gst / 2);
      const sgst = row?.sgstPaise ?? Math.max(0, gst - cgst);

      await output({
        onPrinted: () => apiAction(`/api/v1/orders/${serverId}/reprint`, { method: 'POST' }),
        orderNumber: row?.orderNumber || serverId,
        tableName: (row?.isPickup ? 'Pickup' : typeLabel(row?.orderType || 'dine_in')).toUpperCase(),
        lines,
        breakdown: {
          subtotalPaise: subtotal,
          itemDiscountPaise: 0,
          orderDiscountPaise: discount,
          totalDiscountPaise: discount,
          taxablePaise: Math.max(0, subtotal - discount),
          gstPaise: gst,
          cgstPaise: cgst,
          sgstPaise: sgst,
          igstPaise: 0,
          serviceChargePaise: row?.serviceChargePaise ?? 0,
          deliveryChargePaise: 0,
          roundOffPaise: row?.roundOffPaise ?? 0,
          grandTotalPaise: row?.totalPaise ?? subtotal - discount + gst,
        },
        paymentSummary: row && row.paidPaise > 0 ? `Paid ${formatRupees(row.paidPaise)}` : 'Unpaid / Pending',
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to load receipt items from server.');
    }
  };

  const confirmVoid = async (reason?: string) => {
    if (!voidTargetId || !reason) return;
    try {
      const localMatch = (await getAllLocalOrders()).find((o) => o.id === voidTargetId);
      if (localMatch) {
        await voidLocalOrder(voidTargetId, reason);
        await reverseInventoryForOrder({ orderId: voidTargetId, reason }).catch(() => undefined);
        await reversePosSaleJournal(voidTargetId, reason).catch(() => undefined);
        await voidReceivableForOrder(voidTargetId, reason).catch(() => undefined);
        if (localMatch.customerPhone) {
          const cust = await (await import('../services/offline/localDatabase')).localDb.crmCustomers
            .where('phone')
            .equals(localMatch.customerPhone)
            .first()
            .catch(() => undefined);
          if (cust) {
            await refundWalletForOrder(voidTargetId, cust.id).catch(() => undefined);
            await reverseLoyaltyForRefund(voidTargetId, cust.id).catch(() => undefined);
          }
        }
        void syncEngine.syncNow();
      } else {
        await apiAction(`/api/v1/orders/${voidTargetId}/void`, {
          method: 'POST',
          body: JSON.stringify({ reason }),
        });
        await apiAction(`/api/v1/accounting/receivables/order/${voidTargetId}/adjust`, {
          method: 'POST',
          body: JSON.stringify({ action: 'void', reason, idempotencyKey: `void:${voidTargetId}` }),
        }).catch(() => undefined);
        await reversePosSaleJournal(voidTargetId, reason).catch(() => undefined);
        await voidReceivableForOrder(voidTargetId, reason).catch(() => undefined);
      }
      setVoidTargetId(null);
      setMsg('Order voided & reversals processed');
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Void failed');
    }
  };

  const confirmRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!refundTarget) return;
    const amountPaise = rupeesInput(refundRupees || '0');
    if (!Number.isInteger(amountPaise) || amountPaise <= 0 || amountPaise > refundTarget.paidPaise) {
      setErr('Enter a valid refund amount up to the paid total');
      return;
    }
    try {
      setRefunding(true);
      setErr(null);
      const payments = (await getAllLocalPayments()).filter((p) => p.orderId === refundTarget.id);
      let targetPaymentId = payments[0]?.paymentId;
      if (!targetPaymentId && !refundTarget.isLocalOnly) {
        const serverPayments = await apiFetch<Array<{ id: string; status: string }>>(
          `/api/v1/payments/order/${refundTarget.id}`,
        ).catch(() => []);
        targetPaymentId = serverPayments.find((p) => p.status === 'captured')?.id || serverPayments[0]?.id;
      }
      if (!targetPaymentId) throw new Error('No confirmed payment found. Sync this order before requesting a refund.');
      await apiAction(`/api/v1/payments/${targetPaymentId}/refund`, {
        method: 'POST',
        body: JSON.stringify({ amountPaise, reason: refundReason }),
      });
      await reverseInventoryForOrder({
        orderId: refundTarget.id,
        isRefund: true,
        reason: refundReason,
      }).catch(() => undefined);
      if (!refundTarget.isLocalOnly) {
        await apiAction(`/api/v1/accounting/receivables/order/${refundTarget.id}/adjust`, {
          method: 'POST',
          body: JSON.stringify({
            action: 'refund',
            refundPaise: amountPaise,
            reason: refundReason,
            idempotencyKey: `refund:${refundTarget.id}:${amountPaise}`,
          }),
        }).catch(() => undefined);
      }
      await adjustReceivableForRefund(refundTarget.id, amountPaise, refundReason);
      if (amountPaise >= refundTarget.paidPaise) {
        await reversePosSaleJournal(refundTarget.id, refundReason).catch(() => undefined);
      }
      setMsg(`Refund of ${formatRupees(amountPaise)} processed for ${refundTarget.orderNumber}`);
      setRefundTarget(null);
      await load();
    } catch (ex) {
      setErr(ex instanceof Error ? ex.message : 'Refund failed');
    } finally {
      setRefunding(false);
    }
  };

  const openCashByOrderId = async (orderId: string) => {
    const existing = orders.find((o) => o.id === orderId || o.serverOrderId === orderId);
    if (existing) {
      openCash(existing);
      return;
    }
    try {
      const [srv] = await apiFetch<OrderRow[]>(`/api/v1/orders?orderId=${encodeURIComponent(orderId)}`);
      if (!srv) throw new Error('Order not found');
      openCash({
        id: srv.id,
        orderNumber: srv.orderNumber,
        orderType: srv.orderType,
        status: srv.status,
        totalPaise: srv.totalPaise,
        paidPaise: srv.paidPaise,
        subtotalPaise: srv.subtotalPaise,
        discountPaise: srv.discountPaise,
        serviceChargePaise: srv.serviceChargePaise,
        gstPaise: srv.gstPaise,
        cgstPaise: srv.cgstPaise,
        sgstPaise: srv.sgstPaise,
        roundOffPaise: srv.roundOffPaise,
        reprintCount: 0,
        createdAt: srv.createdAt,
        serverOrderId: srv.id,
        serverVerified: srv.paymentMode !== 'test',
        paymentMode: srv.paymentMode,
      });
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Unable to open payment modal for table order');
    }
  };

  const syncBadge = (o: OrderRow) => o.syncStatus && o.syncStatus !== 'synced' && (
      <span
        title={
          o.syncStatus === 'failed'
            ? 'Sync rejected by server (open top-right Failed pill to review or clear)'
            : 'Queued for background sync'
        }
        className={`mt-0.5 inline-block rounded-full px-2 py-0.5 font-sans text-[10px] font-semibold uppercase ${
          o.syncStatus === 'failed'
            ? 'bg-[#FEE4E2] text-[#D92D20]'
            : 'bg-[#FEF1E6] text-[#8C3B00]'
        }`}
      >
        {o.syncStatus}
      </span>
    );

  const closeEmpty = async () => {
    const id = emptyTarget?.serverOrderId;
    if (!id || closingEmpty) return;
    setClosingEmpty(true);
    setMsg(null);
    try {
      const result = await apiFetch<{tableId: string | null}>(`/api/v1/orders/${id}/close-empty`, {method: 'POST', body: '{}'});
      const cached = (await getAllLocalOrders()).filter(row => row.id === id || row.serverOrderId === id);
      for (const row of cached) {
        if (row.syncStatus === 'synced') await localDb.orders.update(row.id, { orderStatus: 'void', updatedAt: new Date().toISOString() });
      }
      if (result.tableId) {
        const table = await localDb.tableCache.get(result.tableId);
        if (table && (table.activeOrderId === id || cached.some(row => row.id === table.activeOrderId))) {
          await updateLocalTableStatus(result.tableId, 'free', null, false);
        }
      }
      setMsg('Empty order closed. No payment was taken.');
      await load();
    } catch (error) {
      await load();
      setErr(error instanceof Error ? error.message : 'Could not close order. Refresh and try again.');
    } finally {
      setClosingEmpty(false);
      setEmptyTarget(null);
    }
  };

  const orderActions = (o: OrderRow) => o.emptyOrder ? (
    <>
      {canAdd && <button type="button" className="btn-secondary" onClick={() => {
        sessionStorage.setItem('rasoios_open_pos_order_id', o.serverOrderId || o.id);
        navigateTo('/pos');
      }}>Add Items</button>}
      {permissions.includes('void_bill') && o.serverOrderId && <button type="button" className="rounded-lg bg-orange-50 px-3 py-2 text-xs font-semibold text-orange-900"
        disabled={closingEmpty || !navigator.onLine} onClick={() => setEmptyTarget(o)}>Close empty order</button>}
    </>
  ) : (
    <>
      {o.serverOrderId && <button type="button" onClick={() => void openChangeHistory(o)} className="min-h-9 rounded-lg border border-slate-200 px-3 text-xs font-semibold text-slate-700">Cash history</button>}
      {permissions.includes('settle_bill') && o.status !== 'void' && o.status !== 'settled' && o.totalPaise > o.paidPaise && <button type="button" disabled={!o.serverVerified} title={o.serverVerified ? 'Collect the remaining balance in cash' : 'Sync and reconcile this order before taking payment'} onClick={() => openCash(o)} className="min-h-9 rounded-lg bg-blue-700 px-3 text-xs font-bold text-white disabled:opacity-40">Collect cash</button>}
      {printer && <button type="button" disabled={printing} className="min-h-9 px-2 text-xs font-semibold underline" onClick={() => void reprint(o.id, true)}>Preview / PDF</button>}
      <button
        title={printer ? 'Print directly to ' + printer.queue : 'Preview bill'}
        disabled={printing}
        onClick={() => reprint(o.id)}
        className="inline-flex min-h-9 items-center gap-1.5 whitespace-nowrap rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700"
      >
        <Printer className="h-3.5 w-3.5 text-blue-600" /> {printer ? 'Print bill' : 'Bill / PDF'}
      </button>
      {permissions.includes('refund') && o.status === 'settled' && o.paidPaise > 0 && !o.isLocalRecord && (
        <button
          onClick={() => {
            setRefundTarget(o);
            setRefundRupees((o.paidPaise / 100).toFixed(2));
            setRefundReason('Customer return / refund');
          }}
          className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-[#FEF1E6] px-2.5 py-1 font-semibold text-[#8C3B00] transition hover:bg-[#FDE2CC]"
        >
          Refund
        </button>
      )}
      {o.status !== 'settled' && o.status !== 'void' && (
        <>
          {canAdd && <button
            type="button"
            onClick={() => {
              sessionStorage.setItem('rasoios_open_pos_order_id', o.serverOrderId || o.id);
              navigateTo('/pos');
            }}
            className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3 text-xs font-semibold text-[#1D63ED] transition hover:bg-[#DCE8FF]"
          >
            Add Items
          </button>}
          <button
            onClick={() => {
              setSplitTarget(o);
              setSplitPeople('2');
            }}
            className="inline-flex min-h-9 items-center gap-1 whitespace-nowrap rounded-lg bg-blue-50 px-3 font-semibold text-blue-700 transition hover:bg-blue-100"
          >
            Split preview
          </button>
          {permissions.includes('create_order') && o.orderType === 'dine_in' && !o.isLocalRecord && (
            <button
              onClick={async () => {
                setTransferTarget(o);
                const [tbls, localWithItems] = await Promise.all([
                  apiFetch<{ tables?: TableInfo[] }>('/api/v1/tables').catch(() => ({ tables: [] })),
                  getLocalOrderWithItems(o.id).catch(() => null),
                ]);
                setTransferTables(tbls.tables || []);
                setTransferDestTableId('');
                let mapped = (localWithItems?.items || []).map((it) => ({
                  id: it.id,
                  name: it.itemNameSnapshot,
                  quantity: it.quantity,
                }));
                if (mapped.length === 0) {
                  const serverItems = await apiFetch<Array<{ id: string; itemName: string; quantity: number }>>(
                    `/api/v1/orders/${o.id}/items`,
                  ).catch(() => []);
                  mapped = serverItems.map((it) => ({
                    id: it.id,
                    name: it.itemName,
                    quantity: it.quantity,
                  }));
                }
                setTransferItemsList(mapped);
                setSelectedTransferItemIds(mapped.map((m) => m.id));
              }}
              className="inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#E5E5EA] bg-white px-2.5 py-1 font-semibold text-[#1C1C1E] transition hover:bg-[#F2F2F7]"
            >
              Transfer
            </button>
          )}
        </>
      )}
    </>
  );

  return (
    <div className="space-y-5">
      <header className="page-heading">
        <div><PageMark /><h2>{biz.label('orders', 'Orders & settlement')}</h2><p>{biz.tables ? 'Review payments or open a table for billing.' : 'Review sales, payments and outstanding balances.'}</p></div>
        {biz.tables && <div className="switch-set">
          <button aria-pressed={orderView === 'history'} onClick={() => setOrderView('history')}>Order history</button>
          <button aria-pressed={orderView === 'tables'} onClick={() => setOrderView('tables')}>Live tables</button>
        </div>}
      </header>
      {err && (
        <div className="rounded-[16px] border border-[#FEE4E2] bg-[#FEE4E2]/70 px-4 py-2.5 text-xs font-semibold text-[#D92D20]">
          {err}
        </div>
      )}
      {msg && (
        <div className="rounded-[16px] border border-[#E6F4EA] bg-[#E6F4EA]/80 px-4 py-2.5 text-xs font-semibold text-[#137333]">
          {msg}
        </div>
      )}

      {biz.tables && orderView === 'tables' && (
      <LiveTablesReceptionPanel
        onEditInPos={(orderId) => {
          sessionStorage.setItem('rasoios_open_pos_order_id', orderId);
          navigateTo('/pos');
        }}
        onCollectCashOrder={(orderId) => {
          void openCashByOrderId(orderId);
        }}
        onPrintOrder={(orderId) => {
          void reprint(orderId);
        }}
        onStatusMessage={(text) => {
          setMsg(text);
          void load();
        }}
        onErrorMessage={setErr}
      />
      )}
      <div hidden={biz.tables && orderView !== 'history'} className="space-y-4">
      {settlement && (() => {
        const settledCount = orders.filter((o) => o.status === 'settled').length;
        const voidCount = orders.filter((o) => o.status === 'void').length;
        const openCount = orders.filter((o) => o.status !== 'settled' && o.status !== 'void').length;
        const financialSettledCount = orders.filter((o) => o.status === 'settled' && o.paymentMode !== 'test').length;
        const avgTicketPaise = financialSettledCount > 0 ? Math.round(settlement.totalNetPaise / financialSettledCount) : 0;
        const voidRate = orders.length > 0 ? ((voidCount / orders.length) * 100).toFixed(1) : '0.0';
        const mixTotal = Math.max(1, settlement.totalNetPaise);
        const mixItems = [
          { label: 'Cash', val: settlement.byMethod.cash, icon: Banknote, bar: 'bg-[#1E8E3E]', pill: 'bg-[#E6F4EA] text-[#137333]' },
          { label: 'UPI', val: settlement.byMethod.upi, icon: QrCode, bar: 'bg-[#0066CC]', pill: 'bg-[#EBF4FF] text-[#004C99]' },
          { label: 'Card', val: settlement.byMethod.card, icon: CreditCard, bar: 'bg-[#5856D6]', pill: 'bg-[#EFEFF4] text-[#48484A]' },
          { label: 'Wallet', val: settlement.byMethod.wallet, icon: Wallet, bar: 'bg-[#C25900]', pill: 'bg-[#FEF1E6] text-[#8C3B00]' },
        ];

        return (
          <div className="space-y-3">
            <div className="metric-strip">
              <div className="ios-card rounded-[20px] border border-[#E5E5EA] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#636366]">Net Collected</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#E6F4EA] text-[#1E8E3E]">
                    <Banknote className="h-4 w-4" />
                  </span>
                </div>
                <div className="num mt-2 text-xl font-bold tracking-tight text-[#1C1C1E]">
                  {formatRupees(settlement.totalNetPaise)}
                </div>
                <div className="mt-1 text-[11px] text-[#8E8E93]">{settlement.count} payment entries</div>
              </div>

              <div className="ios-card rounded-[20px] border border-[#E5E5EA] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#636366]">Settled Orders</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EBF4FF] text-[#0066CC]">
                    <CreditCard className="h-4 w-4" />
                  </span>
                </div>
                <div className="num mt-2 text-xl font-bold tracking-tight text-[#1C1C1E]">{settledCount}</div>
                <div className="mt-1 text-[11px] text-[#8E8E93]">Avg ticket {formatRupees(avgTicketPaise)}</div>
              </div>

              <div className="ios-card rounded-[20px] border border-[#E5E5EA] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[#636366]">Open / Active</span>
                  <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#FEF1E6] text-[#C25900]">
                    <Wallet className="h-4 w-4" />
                  </span>
                </div>
                <div className="num mt-2 text-xl font-bold tracking-tight text-[#C25900]">{openCount}</div>
                <div className="mt-1 text-[11px] text-[#8E8E93]">{orders.filter(hasBalance).length} payment due · {orders.filter(o => o.emptyOrder).length} empty</div>
              </div>

            </div>

            <div className="payment-mix">
              <div className="flex shrink-0 items-center gap-3">
                <span className="text-[13px] font-semibold text-[#1C1C1E]">All-time payment mix</span>
              </div>
              <div className="flex h-2.5 min-w-[160px] flex-1 overflow-hidden rounded-full bg-[#EFEFF4]">
                {mixItems.map((m) => (
                  <div
                    key={m.label}
                    className={`${m.bar} transition-all duration-300`}
                    style={{ width: `${Math.max(0, (m.val / mixTotal) * 100)}%` }}
                    title={`${m.label}: ${formatRupees(m.val)}`}
                  />
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-3 text-[12px] font-medium text-[#1C1C1E] tabular-nums">
                {mixItems.map((m) => {
                  const pct = settlement.totalNetPaise > 0 ? Math.round((m.val / mixTotal) * 100) : 0;
                  return (
                    <span key={m.label} className="inline-flex items-center gap-1.5 whitespace-nowrap">
                      <span className={`h-2.5 w-2.5 rounded-full ${m.bar}`} />
                      <span>{m.label}</span>
                      <span className="font-semibold">{pct}%</span>
                    </span>
                  );
                })}
              </div>
            </div>
          </div>
        );
      })()}

      <div className="ios-card overflow-hidden rounded-[22px] border border-[#E5E5EA] bg-white">
        <div className="order-toolbar flex flex-col gap-3 border-b border-[#E5E5EA] p-4 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <div className="switch-set flex-wrap">
              {[
                { key: 'all', label: 'All' },
                { key: 'running', label: 'Running' },
                { key: 'pending', label: 'Payment due' },
                { key: 'settled', label: 'Settled' },
                { key: 'void', label: 'Void' },
              ].map((s) => (
                <button
                  key={s.key} aria-pressed={statusFilter === s.key}
                  onClick={() => setStatusFilter(s.key)}
                  className={`shrink-0 whitespace-nowrap rounded-[10px] px-3 py-1.5 text-xs font-semibold transition ${
                    statusFilter === s.key ? 'bg-white text-[#1C1C1E] shadow-sm' : 'text-[#48484A] hover:text-[#1C1C1E]'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-auto sm:min-w-[160px]">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-[#8E8E93]" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search order # or phone..."
                className="w-full rounded-full border border-[#E5E5EA] bg-[#F2F2F7] py-1.5 pl-8 pr-4 text-xs text-[#1C1C1E] outline-none transition focus:border-[#0066CC] focus:bg-white sm:w-52"
              />
            </div>

            <select
              aria-label="Order type" value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value)}
              className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-3.5 py-1.5 text-xs font-semibold text-[#1C1C1E] outline-none focus:border-[#0066CC]"
            >
              <option value="all">All Types</option>
              {(biz.tables || orders.some(o => o.orderType === 'dine_in')) && <option value="dine_in">Dine-In</option>}
              <option value="takeout">{pickupLabel}</option>
              {orders.some(o => o.isPickup) && <option value="pickup">Pickup</option>}
              <option value="delivery">Delivery</option>
            </select>
          </div>

          <button
            disabled={refreshing} onClick={load}
            className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-1.5 text-xs font-semibold text-[#1C1C1E] transition hover:bg-[#E5E5EA]"
          >
            <RefreshCw className="h-3.5 w-3.5 text-[#0066CC]" /> Refresh
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 text-xs">
          <DatePicker compact label="From date" value={fromDay} onChange={setFromDay} max={toDay || localDay()} />
          <DatePicker compact label="To date" value={toDay} onChange={setToDay} max={localDay()} />
          {(fromDay || toDay || typeFilter !== 'all' || search || statusFilter !== 'all') &&
            <button className="app-secondary" onClick={() => {
              setSearch(''); setFromDay(''); setToDay(''); setTypeFilter('all'); setStatusFilter('all');
            }}>Clear filters</button>}
          <span role="status" className="mr-auto font-semibold">{refreshing ? 'Loading orders…' : filtered.length+' matching orders'}</span>
          {canReport && <div className="flex gap-2">
            <button className="app-secondary inline-flex items-center gap-1 disabled:opacity-50" disabled={!filtered.length || !!exporting || refreshing} onClick={() => download('pdf')}>
              <FilePdf size={18} weight="duotone" />{exporting === 'pdf' ? 'Preparing…' : 'PDF'}
            </button>
            <button className="app-primary inline-flex items-center gap-1 disabled:opacity-50" disabled={!filtered.length || !!exporting || refreshing} onClick={() => download('xlsx')}>
              <FileXls size={18} weight="duotone" />{exporting === 'xlsx' ? 'Preparing…' : 'Excel'}
            </button>
          </div>}
        </div>
        {deviceOnly && <p className="bg-amber-50 px-4 py-2 text-xs">Server history unavailable. Only orders on this device are shown and exported.</p>}
        {!refreshing && !filtered.length && <p className="p-5 text-center text-sm">{fromDay && toDay && fromDay > toDay ? 'End date must be on or after the start date.' : 'No matching orders.'}</p>}
        <div className="order-cards divide-y divide-[#F2F2F7] poswide:hidden">
          {orderPages.items.map((o) => (
            <div key={o.id} className="space-y-2.5 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="font-mono text-sm font-bold text-[#1C1C1E]">{o.orderNumber} {o.paymentMode === 'test' && <span className="rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[10px] font-bold text-amber-900">TEST</span>}</div>
                  <div className="mt-1 font-sans text-[11px] font-normal text-slate-500">{orderDate.format(new Date(o.createdAt))}</div>
                  {(o.customerName || o.customerPhone) && (
                    <div className="mt-0.5 text-[11px] font-medium text-[#1D63ED]">
                      {o.customerName || 'Guest'}
                      {o.customerPhone ? ` · ${o.customerPhone}` : ''}
                    </div>
                  )}
                  {syncBadge(o)}
                  <div className="mt-0.5 text-xs capitalize text-[#636366]">{(o.isPickup ? 'Pickup' : typeLabel(o.orderType))}</div>
                </div>
                <span
                  className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                    o.status === 'settled'
                      ? 'bg-[#E6F4EA] text-[#137333]'
                      : o.status === 'void'
                      ? 'bg-[#FEE4E2] text-[#912018]'
                      : 'bg-[#FEF1E6] text-[#8C3B00]'
                  }`}
                >
                  {o.emptyOrder ? 'Empty · ' + (o.tableCode || 'No items') : o.status.replace('_', ' ')}
                </span>
              </div>
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#636366]">
                  Total: <strong className="num text-[#1C1C1E]">{formatRupees(o.totalPaise)}</strong>
                </span>
                <span className="text-[#636366]">
                  Paid: <strong className="num text-[#1C1C1E]">{formatRupees(o.paidPaise)}</strong>
                </span>
              </div>
              {o.status !== 'void' && <div className="rounded-lg bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-800">Balance due: {formatRupees(Math.max(0, o.totalPaise - o.paidPaise))}</div>}
              <div className="order-card-actions border-t border-slate-100 pt-2">
                {orderActions(o)}
              </div>
            </div>
          ))}
        </div>

        <div className="order-table hidden overflow-x-auto poswide:block">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E5EA] bg-[#EFEFF4]/60 text-[11px] font-semibold uppercase tracking-wider text-[#8E8E93]">
                <th className="px-4 py-3 xl:px-5">Order #</th>
                <th className="px-3 py-3 xl:px-5">Type</th>
                <th className="px-3 py-3 xl:px-5">Status</th>
                <th className="px-3 py-3 text-right xl:px-5">Total</th>
                <th className="px-3 py-3 text-right xl:px-5">Paid</th>
                <th className="px-3 py-3 text-right xl:px-5">Due</th>
                <th className="px-4 py-3 text-right xl:px-5">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F2F2F7]">
              {orderPages.items.map((o) => (
                <tr key={o.id} className="transition hover:bg-[#F9F9FB]">
                  <td className="whitespace-nowrap px-4 py-3 font-mono font-bold text-[#1C1C1E] xl:px-5">
                    <div>{o.orderNumber}</div>
                    <div className="mt-1 font-sans text-[11px] font-normal text-slate-500">{orderDate.format(new Date(o.createdAt))}</div>
                  {(o.customerName || o.customerPhone) && (
                      <div className="mt-0.5 font-sans text-[11px] font-medium text-[#1D63ED]">
                        {o.customerName || 'Guest'}
                        {o.customerPhone ? ` · ${o.customerPhone}` : ''}
                      </div>
                    )}
                    {o.paymentMode === 'test' && <span className="mt-0.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 font-sans text-[10px] font-bold text-amber-900">TEST</span>}
                    {syncBadge(o)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-3 capitalize text-[#48484A] xl:px-5">{(o.isPickup ? 'Pickup' : typeLabel(o.orderType))}</td>
                  <td className="whitespace-nowrap px-3 py-3 xl:px-5">
                    <span
                      className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold capitalize ${
                        o.status === 'settled'
                          ? 'bg-[#E6F4EA] text-[#137333]'
                          : o.status === 'void'
                          ? 'bg-[#FEE4E2] text-[#912018]'
                          : 'bg-[#FEF1E6] text-[#8C3B00]'
                      }`}
                    >
                      {o.emptyOrder ? 'Empty · ' + (o.tableCode || 'No items') : o.status.replace('_', ' ')}
                    </span>
                  </td>
                  <td className="num whitespace-nowrap px-3 py-3 text-right font-semibold text-[#1C1C1E] xl:px-5">{formatRupees(o.totalPaise)}</td>
                  <td className="num whitespace-nowrap px-3 py-3 text-right text-[#636366] xl:px-5">{formatRupees(o.paidPaise)}</td>
                  <td className="num whitespace-nowrap px-3 py-3 text-right font-semibold text-blue-700 xl:px-5">{o.status === 'void' ? '—' : formatRupees(Math.max(0, o.totalPaise - o.paidPaise))}</td>
                  <td className="px-4 py-3 text-right xl:px-5">
                    <div className="inline-flex flex-wrap items-center justify-end gap-2">
                      {orderActions(o)}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="px-4"><Pagination state={orderPages} label="orders" /></div>
      </div>

      </div>
      <ConfirmDialog
        open={Boolean(emptyTarget)}
        title="Close empty order?"
        description={`Void ${emptyTarget?.orderNumber} and release its table if assigned? No payment will be taken. The order stays in history.`}
        confirmLabel={closingEmpty ? 'Closing…' : 'Close order'}
        danger
        onCancel={() => !closingEmpty && setEmptyTarget(null)}
        onConfirm={closeEmpty}
      />
      <ConfirmDialog
        open={Boolean(voidTargetId)}
        title="Void Order"
        description="Cancel this unpaid order. A reason is required."
        confirmLabel="Void Order"
        danger
        inputLabel="Reason for voiding"
        inputPlaceholder="e.g. Guest cancelled before prep"
        onCancel={() => setVoidTargetId(null)}
        onConfirm={confirmVoid}
      />

      {refundTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={singleSubmit(confirmRefund)} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Refund Order · {refundTarget.orderNumber}</h3>
            <p className="text-xs text-slate-500">Paid: {formatRupees(refundTarget.paidPaise)}</p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Refund Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="1"
                max={(refundTarget.paidPaise / 100).toFixed(2)}
                value={refundRupees}
                onChange={(e) => setRefundRupees(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Reason</label>
              <input
                value={refundReason}
                onChange={(e) => setRefundReason(e.target.value)}
                required
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={refunding}
                onClick={() => setRefundTarget(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={refunding}
                className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-700"
              >
                {refunding ? 'Processing…' : 'Confirm Refund'}
              </button>
            </div>
          </form>
        </div>
      )}

      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-labelledby="collect-cash-title">
          <div className="w-full max-w-md space-y-4 rounded-2xl bg-white p-6 shadow-xl">
            <div>
              <h3 id="collect-cash-title" className="text-lg font-bold">Collect cash · {payTarget.orderNumber}</h3>
              <p className="mt-1 text-sm text-slate-600">Record cash only after receiving it from the customer.</p>
            </div>
            <div className="flex justify-between rounded-xl bg-blue-50 p-4 font-bold text-blue-900">
              <span>Balance due</span>
              <span>{formatRupees(payDue)}</span>
            </div>
            <label className="block text-sm font-semibold text-slate-700">
              Cash received (₹)
              <input
                type="text"
                inputMode="decimal"
                value={cashReceived}
                onChange={(e) => {
                  if (/^\d*(?:\.\d{0,2})?$/.test(e.target.value)) setCashReceived(e.target.value);
                }}
                className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-base"
              />
            </label>
            <div className="flex items-center justify-between text-sm">
              <button type="button" onClick={() => setCashReceived((payDue / 100).toFixed(2))} className="font-semibold text-blue-700">
                Exact amount
              </button>
              <span>
                {isShortfall ? (
                  <>
                    Remaining: <strong className="text-amber-700">{formatRupees(shortfallPaise)}</strong>
                  </>
                ) : (
                  <>
                    Change: <strong>{formatRupees(Math.max(0, cashPaise - payDue))}</strong>
                  </>
                )}
              </span>
            </div>
            {isShortfall && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/70 p-3">
                <p className="text-xs font-semibold text-amber-900">
                  Cash is {formatRupees(shortfallPaise)} short of {formatRupees(payDue)}. How would you like to save it?
                </p>
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${shortfallMode === 'partial' ? 'border-blue-500 bg-white ring-1 ring-blue-500' : 'border-amber-200/80 bg-white/70 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="shortfallMode"
                    checked={shortfallMode === 'partial'}
                    onChange={() => setShortfallMode('partial')}
                    className="mt-0.5 accent-blue-600"
                  />
                  <span>
                    <strong className="block text-slate-900">Partial payment (keep {formatRupees(shortfallPaise)} due)</strong>
                    <span className="text-slate-600">Saves {formatRupees(cashPaise)} now and keeps the remaining {formatRupees(shortfallPaise)} open for later/UPI/card.</span>
                  </span>
                </label>
                <label className={`flex cursor-pointer items-start gap-2.5 rounded-lg border p-2.5 text-xs transition ${shortfallMode === 'waive' ? 'border-blue-500 bg-white ring-1 ring-blue-500' : 'border-amber-200/80 bg-white/70 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="shortfallMode"
                    checked={shortfallMode === 'waive'}
                    onChange={() => setShortfallMode('waive')}
                    className="mt-0.5 accent-blue-600"
                  />
                  <span>
                    <strong className="block text-slate-900">Round-off / waive {formatRupees(shortfallPaise)} &amp; settle</strong>
                    <span className="text-slate-600">Accepts {formatRupees(cashPaise)} as full payment, waives {formatRupees(shortfallPaise)}, and closes the order.</span>
                  </span>
                </label>
              </div>
            )}
            {(!cashValid || cashPaise <= 0) && <p className="text-sm text-rose-700">Enter a cash amount greater than ₹0.00.</p>}
            {paymentError && (
              <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">
                {paymentError}
              </p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                disabled={payBusy}
                onClick={() => setPayTarget(null)}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm font-semibold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={payBusy || !cashValid || !Number.isSafeInteger(cashPaise) || cashPaise <= 0}
                onClick={() => void collectCash()}
                className="flex-1 rounded-lg bg-blue-700 px-4 py-3 text-sm font-bold text-white disabled:opacity-40"
              >
                {payBusy
                  ? 'Recording…'
                  : isShortfall
                    ? shortfallMode === 'partial'
                      ? `Save ${formatRupees(cashPaise)} partial`
                      : `Accept ${formatRupees(cashPaise)} & settle`
                    : 'Confirm cash received'}
              </button>
            </div>
          </div>
        </div>
      )}
      {changeOrder && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4" role="dialog" aria-modal="true" aria-label="Cash and change history"><div className="max-h-[85dvh] w-full max-w-lg space-y-4 overflow-y-auto rounded-2xl bg-white p-6 shadow-xl"><div className="flex justify-between gap-3"><div><h3 className="text-lg font-bold">Cash &amp; change · {changeOrder.orderNumber}</h3><p className="mt-1 text-sm text-slate-600">Record only cash actually returned to the customer.</p></div><button type="button" onClick={() => setChangeOrder(null)} disabled={changeBusy} className="self-start rounded-lg border px-3 py-2 text-sm">Close</button></div>{changeError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-700">{changeError}</p>}{changeBusy && <p className="text-sm text-slate-500">Loading or saving…</p>}{!changeBusy && changeHistory.length === 0 && <p className="text-sm text-slate-500">No cash collections recorded through this screen.</p>}{changeHistory.map((entry) => { const remaining = Math.max(0, entry.changePaise - entry.returnedPaise); return <section key={entry.id} className="space-y-3 rounded-xl border border-slate-200 p-4 text-sm"><p className="font-semibold">{new Date(entry.createdAt).toLocaleString()}</p><div className="grid grid-cols-2 gap-2"><span>Bill payment</span><strong>{formatRupees(entry.amountPaise)}</strong><span>Cash received</span><strong>{formatRupees(entry.tenderedPaise ?? 0)}</strong><span>Change due</span><strong>{formatRupees(entry.changePaise)}</strong><span>Change returned</span><strong>{formatRupees(entry.returnedPaise)}</strong><span>Change remaining</span><strong className={remaining ? 'text-amber-700' : 'text-emerald-700'}>{formatRupees(remaining)}</strong></div>{entry.returns.length > 0 && <div className="space-y-1 border-t pt-2 text-xs text-slate-500">{entry.returns.map((event, i) => <div key={i}>{new Date(event.at).toLocaleString()} · {formatRupees(event.amountPaise)} returned</div>)}</div>}{remaining > 0 && <div className="flex gap-2"><input type="text" inputMode="decimal" aria-label="Amount of change returned" placeholder={`Up to ₹${(remaining / 100).toFixed(2)}`} value={changeAmount[entry.id] || ''} onChange={(e) => { if (/^\d*(?:\.\d{0,2})?$/.test(e.target.value)) setChangeAmount((old) => ({ ...old, [entry.id]: e.target.value })); }} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2"/><button type="button" disabled={changeBusy} onClick={() => void recordChange(entry)} className="rounded-lg bg-blue-700 px-3 py-2 font-semibold text-white disabled:opacity-50">Record returned</button></div>}</section>; })}</div></div>}
      {splitTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Split preview · {splitTarget.orderNumber}</h3>
            <p className="text-xs text-slate-600">This only calculates each share. It does not create separate bills or record payments.</p>
            <p className="text-xs text-slate-500">Total: {formatRupees(splitTarget.totalPaise)}</p>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Number of Guests / Shares</label>
              <input
                type="text"
                inputMode="numeric"
                value={splitPeople}
                onChange={(e) => { if (/^\d*$/.test(e.target.value)) setSplitPeople(e.target.value); }}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="rounded-xl bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-semibold text-slate-700">Exact Paise-Reconciled Shares</div>
              <div className="flex flex-wrap gap-1.5">
                {validSplitCount ? (() => { const base = Math.floor(splitTarget.totalPaise / splitCount); const extra = splitTarget.totalPaise % splitCount; return <><span className="rounded-lg bg-white px-2 py-1 font-semibold ring-1 ring-slate-200">{splitCount - extra} guests: {formatRupees(base)} each</span>{extra > 0 && <span className="rounded-lg bg-white px-2 py-1 font-semibold ring-1 ring-slate-200">{extra} guests: {formatRupees(base + 1)} each</span>}</>; })() : <span>Enter at least 2 guests.</span>}
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setSplitTarget(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {transferTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5 shadow-xl space-y-3">
            <h3 className="text-sm font-bold text-slate-900">Transfer Table · {transferTarget.orderNumber}</h3>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Destination Table</label>
              <select
                value={transferDestTableId}
                onChange={(e) => setTransferDestTableId(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
              >
                <option value="">Select destination table...</option>
                {transferTables.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.code} ({t.name}) · {t.status}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Items to Transfer</label>
              {transferItemsList.length === 0 ? (
                <p className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs text-amber-800">
                  No transferable items loaded locally for this order.
                </p>
              ) : (
                <div className="max-h-32 space-y-1 overflow-y-auto rounded-xl border border-slate-200 p-2 text-xs">
                  {transferItemsList.map((it) => (
                    <label key={it.id} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedTransferItemIds.includes(it.id)}
                        onChange={(e) =>
                          setSelectedTransferItemIds((prev) =>
                            e.target.checked ? [...prev, it.id] : prev.filter((id) => id !== it.id),
                          )
                        }
                      />
                      <span>
                        {it.quantity}x {it.name}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setTransferTarget(null)}
                className="rounded-xl border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!transferDestTableId || selectedTransferItemIds.length === 0}
                onClick={async () => {
                  try {
                    await apiAction(`/api/v1/orders/${transferTarget.id}/transfer-items`, {
                      method: 'POST',
                      body: JSON.stringify({
                        targetTableId: transferDestTableId,
                        orderItemIds: selectedTransferItemIds,
                      }),
                    });
                    setMsg(`Transferred ${selectedTransferItemIds.length} item(s) from ${transferTarget.orderNumber}`);
                    setTransferTarget(null);
                    await load();
                  } catch (e) {
                    setErr(e instanceof Error ? e.message : 'Transfer failed');
                  }
                }}
                className="rounded-xl bg-slate-900 px-4 py-2 text-xs font-bold text-white disabled:opacity-45"
              >
                Transfer
              </button>
            </div>
          </div>
        </div>
      )}

      {reprintData && (
        <ReceiptModal
          open
          printer={printer}
          sample={reprintData.sample}
          billStatus={reprintData.billStatus}
          billDate={reprintData.billDate}
          onPrinted={reprintData.onPrinted}
          orderNumber={reprintData.orderNumber}
          tableName={reprintData.tableName}
          lines={reprintData.lines}
          breakdown={reprintData.breakdown}
          paymentSummary={reprintData.paymentSummary}
          onClose={() => setReprintData(null)}
        />
      )}
    </div>
  );
}
