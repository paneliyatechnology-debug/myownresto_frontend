import { fetchCatalog } from '../../api/menu';
import { readOutletLedger } from '../accounting/services/outletLedger';
import { serviceProfile } from '../multiOutlet/services/serviceProfiles';
import type { OutletType } from '../multiOutlet/types/multiOutlet';
import { activeOutletId, apiFetch, formatRupees } from '../../api/client';
import { localDb } from '../../services/offline/localDatabase';
import { getAllLocalOrders } from '../../services/offline/localOrderRepository';
import { getAllLocalPayments } from '../../services/offline/localPaymentRepository';
import { getTrialBalance } from '../accounting/services/gstAndReportsService';
import { isBatchExpired } from '../inventory/services/batchService';
import { listIngredients, listCategories } from '../inventory/services/ingredientService';
import { listPurchaseInvoices, listSuppliers } from '../inventory/services/purchasingService';
import { listActiveRecipes } from '../inventory/services/recipeService';
import { listStockLedger } from '../inventory/services/stockLedgerService';
import { listStockAdjustments, listWastageRecords } from '../inventory/services/stockOperationsService';
import { listUnits } from '../inventory/services/unitConversionService';

export interface ReportKpi {
  label: string;
  value: string;
  tone?: 'default' | 'accent' | 'muted';
}

export interface ReportColumn {
  key: string;
  label: string;
  align?: 'left' | 'right';
}

export interface ReportOutput {
  kpis: ReportKpi[];
  columns: ReportColumn[];
  rows: Array<Record<string, string | number>>;
  emptyHint: string;
}

interface NormalizedOrder {
  id: string;
  orderNumber: string;
  orderType: string;
  status: string;
  paymentMode?: string;
  customerId?: string | null;
  customerName?: string;
  subtotalPaise: number;
  discountPaise: number;
  gstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  totalPaise: number;
  paidPaise: number;
  createdAt: string;
  items: Array<{
    itemId?: string;
    name: string;
    quantity: number;
    unitPricePaise: number;
    totalPaise: number;
    gstRate?: number;
    hsnCode?: string;
  }>;
}

function dateKey(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function inDateRange(iso: string | undefined | null, startDate: string, endDate: string): boolean {
  const k = dateKey(iso);
  if (!k) return false;
  return k >= startDate && k <= endDate;
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function channelLabel(t: string | undefined, pickup: string): string {
  switch (t) {
    case 'dine_in':
      return 'Dine-In';
    case 'takeout':
    case 'takeaway':
      return pickup;
    case 'delivery':
      return 'Delivery';
    case 'online':
      return 'Online / QR';
    default:
      return (t || 'POS').replace(/_/g, ' ');
  }
}

async function reportOrders(range: { startDate: string; endDate: string }, lines: boolean, customers: boolean) {
  const from = new Date(range.startDate + 'T00:00:00').toISOString();
  const to = new Date(range.endDate + 'T23:59:59.999').toISOString();
  const path = '/api/v1/orders?view=report' + (lines ? '&includeItems=true' : '') +
    (customers ? '&customers=1' : '') + '&from=' + from + '&to=' + to + '&limit=500';
  const orders: any[] = [];
  for (;;) {
    const page = await apiFetch<any[]>(path + '&offset=' + orders.length);
    orders.push(...page);
    if (page.length < 500) return orders;
  }
}

export async function generateReport(
  reportId: string,
  range: { startDate: string; endDate: string },
  type: OutletType = 'dine_in',
): Promise<ReportOutput> {
  const retail = type === 'shop';
  const { pickupLabel } = serviceProfile(type);
  const labelOrderType = (channel?: string) => channelLabel(channel, pickupLabel);
  const outletId = activeOutletId() || 'default-outlet';

  await localDb.isReady();

  // Don't fetch the entire workspace for every report. Keep independent reads concurrent.
  const is = (...ids: string[]) => ids.includes(reportId);
  const categories = is('item-sales-report', 'category-sales-report');
  const taxLines = is('gstr-1', 'hsn-sales-summary');
  const lines = categories || taxLines || is('bill-wise-profit');
  const statements = is('daybook', 'profit-and-loss', 'gstr-3b');
  const orders = lines || statements || is('sales-register', 'sales-summary', 'hourly-sales-report', 'customer-sales-report', 'audit-trail');
  const customers = is('customer-sales-report');
  const expenses = statements || is('expense-category-report');
  const shifts = is('cash-flow');
  const suppliersNeeded = is('purchase-register', 'supplier-purchase-report', 'daybook');
  const ingredientsNeeded = is('item-purchase-report', 'stock-summary', 'stock-movement', 'low-stock-alert',
    'batch-expiry-report', 'wastage-report', 'audit-trail');
  const [
    remoteOrders, localOrders, localPayments, {items: menuItems, categories: menuCats}, remoteExpenses, localExpenses,
    remoteShifts, localCashSessions, remoteCustomers, localCustomers, ingredients, invCats, units,
    recipes, ledger, batches, suppliers, purchaseInvoices, goodsReceipts, wastage, adjustments,
  ] = await Promise.all([
    orders ? reportOrders(range, lines, is('sales-register', 'customer-sales-report')).catch(error => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return [];
      throw error;
    }) : [],
    orders ? getAllLocalOrders().catch(() => []) : [],
    is('payment-mode-report') ? getAllLocalPayments().catch(() => []) : [],
    categories ? fetchCatalog<any>('report').catch(() => ({items: [], categories: []})) : taxLines || is('recipe-costing-report')
      ? apiFetch<any[]>('/api/v1/menu/items?view=report').catch(() => []).then(items => ({items, categories: []}))
      : { items: [], categories: [] },
    expenses ? apiFetch<any[]>('/api/v1/expenses').catch(() => []) : [],
    expenses ? localDb.accExpenses.toArray().catch(() => []) : [],
    shifts ? apiFetch<any[]>('/api/v1/shifts').catch(() => []) : [],
    shifts ? localDb.accCashSessions.toArray().catch(() => []) : [],
    customers ? apiFetch<any[]>('/api/v1/customers?view=report').catch(() => []) : [],
    customers ? localDb.crmCustomers.toArray().catch(() => []) : [],
    ingredientsNeeded ? listIngredients(outletId).catch(() => []) : [],
    is('stock-summary') ? listCategories().catch(() => []) : [],
    is('stock-summary', 'low-stock-alert') ? listUnits().catch(() => []) : [],
    is('bill-wise-profit', 'recipe-costing-report') ? listActiveRecipes(localDb, outletId).catch(() => []) : [],
    is('stock-movement') ? listStockLedger({ outletId }).catch(() => []) : [],
    is('batch-expiry-report') ? localDb.invBatches.toArray().catch(() => []) : [],
    suppliersNeeded ? listSuppliers().catch(() => []) : [],
    statements || suppliersNeeded ? listPurchaseInvoices().catch(() => []) : [],
    is('item-purchase-report') ? localDb.invGoodsReceipts.toArray().catch(() => []) : [],
    is('wastage-report') ? listWastageRecords().catch(() => []) : [],
    is('audit-trail') ? listStockAdjustments().catch(() => []) : [],
  ]);

  const menuMap = new Map<string, any>(menuItems.map((m: any) => [m.id, m]));
  const catMap = new Map<string, string>(menuCats.map((c: any) => [c.id, c.name]));

  // Merge remote + local orders without duplicates
  const orderMap = new Map<string, NormalizedOrder>();
  for (const o of remoteOrders) {
    if (o.paymentMode === 'test') continue;
    const rawItems = Array.isArray(o.items) ? o.items : [];
    const totalPaise = Number(o.totalPaise || 0);
    const gstPaise = Number(o.gstPaise || 0);
    orderMap.set(o.id, {
      id: o.id,
      orderNumber: o.orderNumber || o.id.slice(0, 8),
      orderType: o.orderType || 'dine_in',
      status: o.status || 'settled',
      paymentMode: o.paymentMode,
      customerId: o.customerId || null,
      customerName: o.customerName || 'Walk-in',
      subtotalPaise: Number(o.subtotalPaise ?? Math.max(0, totalPaise - gstPaise)),
      discountPaise: Number(o.discountPaise || 0),
      gstPaise,
      cgstPaise: Number(o.cgstPaise ?? Math.round(gstPaise / 2)),
      sgstPaise: Number(o.sgstPaise ?? Math.floor(gstPaise / 2)),
      totalPaise,
      paidPaise: Number(o.paidPaise || 0),
      createdAt: o.createdAt || new Date().toISOString(),
      items: rawItems.map((it: any) => ({
        itemId: it.menuItemId || it.itemId,
        name: it.itemNameSnapshot || it.itemName || it.name || 'Dish',
        quantity: Number(it.quantity || 1),
        unitPricePaise: Number(it.unitPricePaise || it.pricePaise || 0),
        totalPaise: Number(it.totalPaise || it.lineTotalPaise || 0),
        gstRate: Number(it.gstRate ?? menuMap.get(it.menuItemId || it.itemId)?.gstRate ?? 5),
        hsnCode: it.hsnCode || menuMap.get(it.menuItemId || it.itemId)?.hsnCode || '996331',
      })),
    });
  }

  for (const lo of localOrders) {
    const key = lo.serverOrderId || lo.id;
    if (lo.outletId !== outletId) continue;
    const existing = orderMap.get(key);
    if (existing) {
      // The compact server summary omits customer fields. Keep local attribution
      // without replacing the server's amounts or settlement status.
      existing.customerId ??= lo.customerId;
      if (lo.customerName && existing.customerName === 'Walk-in') existing.customerName = lo.customerName;
      continue;
    }
    const gstPaise = Number(lo.taxPaise || 0);
    orderMap.set(key, {
      id: key,
      orderNumber: lo.serverOrderNumber || lo.orderNumber,
      orderType: lo.orderType,
      status: lo.orderStatus,
      customerId: lo.customerId,
      customerName: lo.customerName || 'Walk-in',
      subtotalPaise: Number(lo.subtotalPaise || 0),
      discountPaise: Number(lo.discountPaise || 0),
      gstPaise,
      cgstPaise: Math.round(gstPaise / 2),
      sgstPaise: Math.floor(gstPaise / 2),
      totalPaise: Number(lo.totalPaise || 0),
      paidPaise: Number(lo.paidPaise || 0),
      createdAt: lo.createdAt,
      items: (lo.items || []).map((line) => ({
        itemId: line.item?.id,
        name: line.item?.name || 'Dish',
        quantity: Number(line.quantity || 1),
        unitPricePaise: Number(line.unitPricePaise || 0),
        totalPaise: Number(line.unitPricePaise || 0) * Number(line.quantity || 1),
        gstRate: Number(line.item?.gstRate ?? menuMap.get(line.item?.id || '')?.gstRate ?? 5),
        hsnCode: line.item?.hsnCode || menuMap.get(line.item?.id || '')?.hsnCode || '996331',
      })),
    });
  }

  const allOrders = Array.from(orderMap.values()).filter((o) =>
    inDateRange(o.createdAt, range.startDate, range.endDate),
  );
  const settledOrders = allOrders.filter(
    (o) => o.status !== 'void' && o.status !== 'cancelled' && (o.status === 'settled' || o.paidPaise > 0),
  );

  // Merge expenses
  const expMap = new Map<
    string,
    { id: string; category: string; amountPaise: number; gstPaise: number; date: string; notes: string; method: string }
  >();
  for (const e of remoteExpenses) {
    expMap.set(e.id, {
      id: e.id,
      category: e.category || 'Misc',
      amountPaise: Number(e.amountPaise) - Number(e.gstPaise ?? 0),
      gstPaise: Number(e.gstPaise ?? 0),
      date: e.expenseDate || dateKey(e.createdAt),
      notes: e.notes || e.category || 'Expense',
      method: e.paymentMethod || 'cash',
    });
  }
  for (const e of localExpenses) {
    if (e.outletId && e.outletId !== outletId) continue;
    expMap.set(e.id, {
      id: e.id,
      category: e.category || 'Misc',
      amountPaise: Number(e.amountPaise || 0),
      gstPaise: Number(e.gstPaise || 0),
      date: e.expenseDate || dateKey(e.createdAt),
      notes: e.description || e.category || 'Expense',
      method: e.paymentMethod || 'cash',
    });
  }
  const rangedExpenses = Array.from(expMap.values()).filter(
    (e) => e.date >= range.startDate && e.date <= range.endDate,
  );

  const unitMap = new Map(units.map((u) => [u.id, u]));
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const invCatMap = new Map(invCats.map((c) => [c.id, c]));
  const supMap = new Map(suppliers.map((s) => [s.id, s]));
  const recipeByMenuId = new Map(recipes.map((r) => [r.menuItemId, r]));

  switch (reportId) {
    case 'sales-register': {
      const gross = settledOrders.reduce((s, o) => s + o.totalPaise, 0);
      const gst = settledOrders.reduce((s, o) => s + o.gstPaise, 0);
      const disc = settledOrders.reduce((s, o) => s + o.discountPaise, 0);
      return {
        kpis: [
          { label: 'Bills', value: String(settledOrders.length), tone: 'accent' },
          { label: 'Gross Sales', value: formatRupees(gross) },
          { label: 'Total GST', value: formatRupees(gst) },
          { label: 'Discounts', value: formatRupees(disc), tone: 'muted' },
        ],
        columns: [
          { key: 'orderNumber', label: 'Bill #' },
          { key: 'date', label: 'Date & Time' },
          { key: 'channel', label: 'Channel' },
          { key: 'customer', label: 'Customer' },
          { key: 'subtotal', label: 'Subtotal', align: 'right' },
          { key: 'gst', label: 'GST', align: 'right' },
          { key: 'total', label: 'Total', align: 'right' },
          { key: 'status', label: 'Status' },
        ],
        rows: settledOrders.map((o) => ({
          orderNumber: o.orderNumber,
          date: formatDateTime(o.createdAt),
          channel: labelOrderType(o.orderType),
          customer: o.customerName || 'Walk-in',
          subtotal: formatRupees(o.subtotalPaise),
          gst: formatRupees(o.gstPaise),
          total: formatRupees(o.totalPaise),
          status: o.status,
        })),
        emptyHint: 'No settled sales orders in this date range.',
      };
    }

    case 'sales-summary': {
      const byChannel = new Map<string, { orders: number; totalPaise: number; gstPaise: number }>();
      for (const o of settledOrders) {
        const ch = labelOrderType(o.orderType);
        const cur = byChannel.get(ch) || { orders: 0, totalPaise: 0, gstPaise: 0 };
        cur.orders += 1;
        cur.totalPaise += o.totalPaise;
        cur.gstPaise += o.gstPaise;
        byChannel.set(ch, cur);
      }
      const total = settledOrders.reduce((s, o) => s + o.totalPaise, 0);
      const voidCount = allOrders.filter((o) => o.status === 'void' || o.status === 'cancelled').length;
      return {
        kpis: [
          { label: 'Total Sales', value: formatRupees(total), tone: 'accent' },
          { label: 'Settled Orders', value: String(settledOrders.length) },
          {
            label: 'Avg Order Value',
            value: formatRupees(settledOrders.length ? Math.round(total / settledOrders.length) : 0),
          },
          { label: 'Void / Cancelled', value: String(voidCount), tone: 'muted' },
        ],
        columns: [
          { key: 'channel', label: 'Order Channel' },
          { key: 'orders', label: 'Orders', align: 'right' },
          { key: 'gst', label: 'GST', align: 'right' },
          { key: 'revenue', label: 'Revenue', align: 'right' },
          { key: 'aov', label: 'Avg Bill', align: 'right' },
          { key: 'share', label: 'Share %', align: 'right' },
        ],
        rows: Array.from(byChannel.entries()).map(([channel, v]) => ({
          channel,
          orders: v.orders,
          gst: formatRupees(v.gstPaise),
          revenue: formatRupees(v.totalPaise),
          aov: formatRupees(v.orders ? Math.round(v.totalPaise / v.orders) : 0),
          share: total ? `${((v.totalPaise / total) * 100).toFixed(1)}%` : '0%',
        })),
        emptyHint: 'No orders recorded in this period.',
      };
    }

    case 'item-sales-report': {
      const byItem = new Map<string, { name: string; category: string; qty: number; revPaise: number }>();
      for (const o of settledOrders) {
        for (const it of o.items) {
          const menu = it.itemId ? menuMap.get(it.itemId) : undefined;
          const catName = menu?.categoryId ? catMap.get(menu.categoryId) || 'Uncategorized' : 'Menu';
          const key = (it.itemId || it.name).toLowerCase();
          const cur = byItem.get(key) || { name: it.name, category: catName, qty: 0, revPaise: 0 };
          cur.qty += it.quantity;
          cur.revPaise += it.totalPaise || it.unitPricePaise * it.quantity;
          byItem.set(key, cur);
        }
      }
      const list = Array.from(byItem.values()).sort((a, b) => b.revPaise - a.revPaise);
      const totalRev = list.reduce((s, r) => s + r.revPaise, 0);
      const totalQty = list.reduce((s, r) => s + r.qty, 0);
      return {
        kpis: [
          { label: retail ? 'Products sold' : 'Dishes Sold', value: String(list.length), tone: 'accent' },
          { label: 'Total Qty', value: String(totalQty) },
          { label: 'Item Revenue', value: formatRupees(totalRev) },
          { label: retail ? 'Top product' : 'Top Dish', value: list[0]?.name || '—' },
        ],
        columns: [
          { key: 'name', label: retail ? 'Product name' : 'Dish Name' },
          { key: 'category', label: 'Category' },
          { key: 'qty', label: 'Qty Sold', align: 'right' },
          { key: 'avgRate', label: 'Avg Rate', align: 'right' },
          { key: 'revenue', label: 'Revenue', align: 'right' },
          { key: 'share', label: 'Share %', align: 'right' },
        ],
        rows: list.map((r) => ({
          name: r.name,
          category: r.category,
          qty: r.qty,
          avgRate: formatRupees(r.qty ? Math.round(r.revPaise / r.qty) : 0),
          revenue: formatRupees(r.revPaise),
          share: totalRev ? `${((r.revPaise / totalRev) * 100).toFixed(1)}%` : '0%',
        })),
        emptyHint: 'No itemized dish sales found for this range.',
      };
    }

    case 'category-sales-report': {
      const byCat = new Map<string, { qty: number; revPaise: number }>();
      for (const o of settledOrders) {
        for (const it of o.items) {
          const menu = it.itemId ? menuMap.get(it.itemId) : undefined;
          const catName = menu?.categoryId ? catMap.get(menu.categoryId) || 'Uncategorized' : 'General';
          const cur = byCat.get(catName) || { qty: 0, revPaise: 0 };
          cur.qty += it.quantity;
          cur.revPaise += it.totalPaise || it.unitPricePaise * it.quantity;
          byCat.set(catName, cur);
        }
      }
      const list = Array.from(byCat.entries())
        .map(([category, v]) => ({ category, ...v }))
        .sort((a, b) => b.revPaise - a.revPaise);
      const totalRev = list.reduce((s, r) => s + r.revPaise, 0);
      return {
        kpis: [
          { label: 'Categories', value: String(list.length), tone: 'accent' },
          { label: 'Total Revenue', value: formatRupees(totalRev) },
          { label: 'Top Category', value: list[0]?.category || '—' },
        ],
        columns: [
          { key: 'category', label: 'Category' },
          { key: 'qty', label: 'Units Sold', align: 'right' },
          { key: 'revenue', label: 'Revenue', align: 'right' },
          { key: 'share', label: 'Share %', align: 'right' },
        ],
        rows: list.map((r) => ({
          category: r.category,
          qty: r.qty,
          revenue: formatRupees(r.revPaise),
          share: totalRev ? `${((r.revPaise / totalRev) * 100).toFixed(1)}%` : '0%',
        })),
        emptyHint: 'No category sales data in this period.',
      };
    }

    case 'hourly-sales-report': {
      const buckets = new Map<number, { orders: number; totalPaise: number }>();
      for (const o of settledOrders) {
        const h = new Date(o.createdAt).getHours();
        const cur = buckets.get(h) || { orders: 0, totalPaise: 0 };
        cur.orders += 1;
        cur.totalPaise += o.totalPaise;
        buckets.set(h, cur);
      }
      const rows = Array.from(buckets.entries())
        .sort((a, b) => a[0] - b[0])
        .map(([h, v]) => {
          const fmtHour = `${String(h).padStart(2, '0')}:00 – ${String((h + 1) % 24).padStart(2, '0')}:00`;
          return {
            hour: fmtHour,
            orders: v.orders,
            revenue: formatRupees(v.totalPaise),
            aov: formatRupees(v.orders ? Math.round(v.totalPaise / v.orders) : 0),
          };
        });
      const peak = Array.from(buckets.entries()).sort((a, b) => b[1].totalPaise - a[1].totalPaise)[0];
      return {
        kpis: [
          { label: 'Active Hours', value: String(rows.length), tone: 'accent' },
          { label: 'Peak Hour', value: peak ? `${String(peak[0]).padStart(2, '0')}:00` : '—' },
          { label: 'Peak Sales', value: peak ? formatRupees(peak[1].totalPaise) : '₹0.00' },
        ],
        columns: [
          { key: 'hour', label: 'Time Window' },
          { key: 'orders', label: 'Orders', align: 'right' },
          { key: 'revenue', label: 'Revenue', align: 'right' },
          { key: 'aov', label: 'Avg Bill', align: 'right' },
        ],
        rows,
        emptyHint: 'No hourly order traffic recorded for this range.',
      };
    }

    case 'bill-wise-profit': {
      let totalRev = 0;
      let totalCogs = 0;
      const rows = settledOrders.map((o) => {
        const netRev = Math.max(0, o.totalPaise - o.gstPaise);
        let cogs = 0;
        for (const it of o.items) {
          const rcp = it.itemId ? recipeByMenuId.get(it.itemId) : undefined;
          if (rcp && rcp.costPerServingPaise > 0) {
            cogs += rcp.costPerServingPaise * it.quantity;
          } else {
            cogs += Math.round((it.totalPaise || it.unitPricePaise * it.quantity) * 0.32);
          }
        }
        if (o.items.length === 0) cogs = Math.round(netRev * 0.32);
        const profit = netRev - cogs;
        totalRev += netRev;
        totalCogs += cogs;
        return {
          orderNumber: o.orderNumber,
          date: formatDateTime(o.createdAt),
          netRev: formatRupees(netRev),
          cogs: formatRupees(cogs),
          profit: formatRupees(profit),
          margin: netRev ? `${((profit / netRev) * 100).toFixed(1)}%` : '0%',
        };
      });
      const totalProfit = totalRev - totalCogs;
      return {
        kpis: [
          { label: 'Net Revenue', value: formatRupees(totalRev) },
          { label: retail ? 'Est. product cost' : 'Est. Food Cost', value: formatRupees(totalCogs), tone: 'muted' },
          { label: 'Gross Profit', value: formatRupees(totalProfit), tone: 'accent' },
          {
            label: 'Avg Margin',
            value: totalRev ? `${((totalProfit / totalRev) * 100).toFixed(1)}%` : '0%',
          },
        ],
        columns: [
          { key: 'orderNumber', label: 'Bill #' },
          { key: 'date', label: 'Date' },
          { key: 'netRev', label: 'Net Sales', align: 'right' },
          { key: 'cogs', label: 'Est. Cost', align: 'right' },
          { key: 'profit', label: 'Gross Profit', align: 'right' },
          { key: 'margin', label: 'Margin %', align: 'right' },
        ],
        rows,
        emptyHint: 'No settled bills in this period.',
      };
    }

    case 'payment-mode-report': {
      const byMethod = new Map<string, { count: number; amountPaise: number }>();
      const candidates = localPayments.filter(p => p.status === 'Confirmed' &&
        inDateRange(p.createdAt, range.startDate, range.endDate));
      const bills = await localDb.orders.bulkGet(candidates.map(p => p.orderId));
      const rangedPayments = candidates.filter((_, idx) => bills[idx]?.outletId === outletId);
      if (rangedPayments.length > 0) {
        for (const p of rangedPayments) {
          const m = p.method.toUpperCase();
          const cur = byMethod.get(m) || { count: 0, amountPaise: 0 };
          cur.count += 1;
          cur.amountPaise += p.amountPaise;
          byMethod.set(m, cur);
        }
      } else {
        const from = new Date(range.startDate + 'T00:00:00');
        const to = new Date(range.endDate + 'T00:00:00');
        to.setDate(to.getDate() + 1);
        const params = new URLSearchParams({ from: from.toISOString(), to: to.toISOString() });
        const paymentsRes = await apiFetch<{
          byMethod: Record<string, number>; countByMethod: Record<string, number>;
        }>(`/api/v1/payments/settlement?${params}`).catch(() => null);
        for (const [method, val] of Object.entries(paymentsRes?.byMethod ?? {})) {
          if (val > 0) {
            byMethod.set(method.toUpperCase(), { count: paymentsRes?.countByMethod?.[method] ?? 0, amountPaise: val });
          }
        }
      }
      const rows = Array.from(byMethod.entries()).map(([method, v]) => ({
        method,
        txns: v.count,
        collected: formatRupees(v.amountPaise),
      }));
      const total = Array.from(byMethod.values()).reduce((s, v) => s + v.amountPaise, 0);
      return {
        kpis: [
          { label: 'Total Collected', value: formatRupees(total), tone: 'accent' },
          { label: 'Payment Modes', value: String(rows.length) },
        ],
        columns: [
          { key: 'method', label: 'Payment Method' },
          { key: 'txns', label: 'Transactions', align: 'right' },
          { key: 'collected', label: 'Net Collected', align: 'right' },
        ],
        rows,
        emptyHint: 'No captured payments found in this period.',
      };
    }

    case 'customer-sales-report': {
      const custById = new Map<string, any>();
      for (const c of [...remoteCustomers, ...localCustomers]) {
        custById.set(c.id, c);
      }
      const stats = new Map<string, { name: string; phone: string; orders: number; spentPaise: number; points: number }>();
      for (const o of settledOrders) {
        const c = o.customerId ? custById.get(o.customerId) : null;
        const key = o.customerId || o.customerName || 'Walk-in';
        const cur = stats.get(key) || {
          name: c?.name || o.customerName || 'Walk-in Guest',
          phone: c?.phone || '—',
          orders: 0,
          spentPaise: 0,
          points: Number(c?.loyaltyPoints || 0),
        };
        cur.orders += 1;
        cur.spentPaise += o.totalPaise;
        stats.set(key, cur);
      }
      const list = Array.from(stats.values()).sort((a, b) => b.spentPaise - a.spentPaise);
      return {
        kpis: [
          { label: 'Active Customers', value: String(list.length), tone: 'accent' },
          {
            label: 'Total Spend',
            value: formatRupees(list.reduce((s, r) => s + r.spentPaise, 0)),
          },
        ],
        columns: [
          { key: 'name', label: 'Customer' },
          { key: 'phone', label: 'Phone' },
          { key: 'orders', label: 'Visits', align: 'right' },
          { key: 'spent', label: 'Total Spent', align: 'right' },
          { key: 'points', label: 'Loyalty Pts', align: 'right' },
        ],
        rows: list.map((r) => ({
          name: r.name,
          phone: r.phone,
          orders: r.orders,
          spent: formatRupees(r.spentPaise),
          points: r.points,
        })),
        emptyHint: 'No customer sales data in this period.',
      };
    }

    case 'purchase-register': {
      const invs = purchaseInvoices.filter((p) =>
        inDateRange(p.invoiceDate, range.startDate, range.endDate),
      );
      const total = invs.reduce((s, i) => s + i.totalPaise, 0);
      const tax = invs.reduce((s, i) => s + i.taxPaise, 0);
      return {
        kpis: [
          { label: 'Invoices', value: String(invs.length), tone: 'accent' },
          { label: 'Total Purchases', value: formatRupees(total) },
          { label: 'Input Tax (ITC)', value: formatRupees(tax) },
        ],
        columns: [
          { key: 'invoiceNumber', label: 'Invoice #' },
          { key: 'date', label: 'Date' },
          { key: 'supplier', label: 'Supplier' },
          { key: 'subtotal', label: 'Taxable', align: 'right' },
          { key: 'tax', label: 'GST / ITC', align: 'right' },
          { key: 'total', label: 'Total', align: 'right' },
          { key: 'status', label: 'Status' },
        ],
        rows: invs.map((i) => ({
          invoiceNumber: i.invoiceNumber,
          date: dateKey(i.invoiceDate),
          supplier: supMap.get(i.supplierId)?.name || 'Supplier',
          subtotal: formatRupees(i.subtotalPaise),
          tax: formatRupees(i.taxPaise),
          total: formatRupees(i.totalPaise),
          status: i.status,
        })),
        emptyHint: 'No purchase invoices recorded in this range.',
      };
    }

    case 'item-purchase-report': {
      const receipts = goodsReceipts.filter((g) =>
        inDateRange(g.createdAt, range.startDate, range.endDate),
      );
      const byIng = new Map<string, { name: string; qty: number; totalPaise: number }>();
      for (const grn of receipts) {
        for (const l of grn.lines || []) {
          const ing = ingMap.get(l.ingredientId);
          const cur = byIng.get(l.ingredientId) || {
            name: ing?.name || l.ingredientId,
            qty: 0,
            totalPaise: 0,
          };
          cur.qty += l.receivedQty;
          cur.totalPaise += Math.round(l.receivedQty * l.unitCostPaise);
          byIng.set(l.ingredientId, cur);
        }
      }
      const rows = Array.from(byIng.values()).map((r) => ({
        name: r.name,
        qty: r.qty,
        avgCost: formatRupees(r.qty ? Math.round(r.totalPaise / r.qty) : 0),
        total: formatRupees(r.totalPaise),
      }));
      return {
        kpis: [
          { label: retail ? 'Stock items purchased' : 'Ingredients Purchased', value: String(rows.length), tone: 'accent' },
          {
            label: 'Total Spend',
            value: formatRupees(Array.from(byIng.values()).reduce((s, r) => s + r.totalPaise, 0)),
          },
        ],
        columns: [
          { key: 'name', label: retail ? 'Stock item' : 'Ingredient' },
          { key: 'qty', label: 'Qty Purchased', align: 'right' },
          { key: 'avgCost', label: 'Avg Unit Cost', align: 'right' },
          { key: 'total', label: 'Total Cost', align: 'right' },
        ],
        rows,
        emptyHint: 'No ingredient purchases in this period.',
      };
    }

    case 'supplier-purchase-report': {
      const invs = purchaseInvoices.filter((p) =>
        inDateRange(p.invoiceDate, range.startDate, range.endDate),
      );
      const bySup = new Map<string, { name: string; bills: number; totalPaise: number; balancePaise: number }>();
      for (const inv of invs) {
        const cur = bySup.get(inv.supplierId) || {
          name: supMap.get(inv.supplierId)?.name || 'Supplier',
          bills: 0,
          totalPaise: 0,
          balancePaise: 0,
        };
        cur.bills += 1;
        cur.totalPaise += inv.totalPaise;
        cur.balancePaise += Math.max(0, inv.totalPaise - inv.paidPaise);
        bySup.set(inv.supplierId, cur);
      }
      const list = Array.from(bySup.values());
      return {
        kpis: [
          { label: 'Active Suppliers', value: String(list.length), tone: 'accent' },
          {
            label: 'Total Purchased',
            value: formatRupees(list.reduce((s, r) => s + r.totalPaise, 0)),
          },
          {
            label: 'Pending Payable',
            value: formatRupees(list.reduce((s, r) => s + r.balancePaise, 0)),
            tone: 'muted',
          },
        ],
        columns: [
          { key: 'name', label: 'Supplier' },
          { key: 'bills', label: 'Invoices', align: 'right' },
          { key: 'total', label: 'Total Purchased', align: 'right' },
          { key: 'payable', label: 'Payable Balance', align: 'right' },
        ],
        rows: list.map((r) => ({
          name: r.name,
          bills: r.bills,
          total: formatRupees(r.totalPaise),
          payable: formatRupees(r.balancePaise),
        })),
        emptyHint: 'No supplier purchases recorded in this period.',
      };
    }

    case 'stock-summary': {
      const active = ingredients.filter((i) => i.status === 'active');
      const totalValue = active.reduce(
        (s, i) => s + Math.round(Math.max(0, i.currentStock) * i.costPerBaseUnitPaise),
        0,
      );
      const lowCount = active.filter((i) => i.currentStock <= i.reorderLevel).length;
      return {
        kpis: [
          { label: 'Active Items', value: String(active.length), tone: 'accent' },
          { label: 'Total Valuation', value: formatRupees(totalValue) },
          { label: 'Low / Out of Stock', value: String(lowCount), tone: 'muted' },
        ],
        columns: [
          { key: 'name', label: retail ? 'Stock item' : 'Ingredient' },
          { key: 'category', label: 'Category' },
          { key: 'stock', label: 'Current Stock', align: 'right' },
          { key: 'reorder', label: 'Reorder Level', align: 'right' },
          { key: 'unitCost', label: 'Unit Cost', align: 'right' },
          { key: 'value', label: 'Stock Value', align: 'right' },
          { key: 'status', label: 'Status' },
        ],
        rows: active.map((i) => {
          const u = unitMap.get(i.baseUnitId)?.code || '';
          const val = Math.round(Math.max(0, i.currentStock) * i.costPerBaseUnitPaise);
          return {
            name: i.name,
            category: invCatMap.get(i.categoryId)?.name || 'General',
            stock: `${i.currentStock} ${u}`.trim(),
            reorder: `${i.reorderLevel} ${u}`.trim(),
            unitCost: formatRupees(i.costPerBaseUnitPaise),
            value: formatRupees(val),
            status: i.currentStock <= 0 ? 'Out of Stock' : i.currentStock <= i.reorderLevel ? 'Low Stock' : 'Healthy',
          };
        }),
        emptyHint: 'No ingredients added in Inventory yet.',
      };
    }

    case 'stock-movement': {
      const ranged = ledger.filter((l) => inDateRange(l.createdAt, range.startDate, range.endDate));
      return {
        kpis: [
          { label: 'Movements', value: String(ranged.length), tone: 'accent' },
          {
            label: 'Total Cost Flow',
            value: formatRupees(ranged.reduce((s, l) => s + Math.abs(l.totalValuePaise), 0)),
          },
        ],
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'ingredient', label: retail ? 'Stock item' : 'Ingredient' },
          { key: 'type', label: 'Movement Type' },
          { key: 'delta', label: 'Qty Change', align: 'right' },
          { key: 'balance', label: 'Balance After', align: 'right' },
          { key: 'reason', label: 'Notes' },
        ],
        rows: ranged.map((l) => ({
          date: formatDateTime(l.createdAt),
          ingredient: ingMap.get(l.ingredientId)?.name || l.ingredientId,
          type: l.movementType.replace(/_/g, ' '),
          delta: l.quantityDelta > 0 ? `+${l.quantityDelta}` : String(l.quantityDelta),
          balance: String(l.balanceAfter),
          reason: l.reason || '—',
        })),
        emptyHint: 'No stock movements recorded in this date range.',
      };
    }

    case 'low-stock-alert': {
      const low = ingredients.filter((i) => i.status === 'active' && i.currentStock <= i.reorderLevel);
      const totalEst = low.reduce((s, i) => {
        const target = i.maximumStock > i.reorderLevel ? i.maximumStock : Math.max(1, i.reorderLevel * 2);
        return s + Math.round(Math.max(0, target - i.currentStock) * i.costPerBaseUnitPaise);
      }, 0);
      return {
        kpis: [
          { label: 'Items Below Reorder', value: String(low.length), tone: 'accent' },
          { label: 'Est. Restock Budget', value: formatRupees(totalEst) },
        ],
        columns: [
          { key: 'name', label: retail ? 'Stock item' : 'Ingredient' },
          { key: 'current', label: 'Current Stock', align: 'right' },
          { key: 'reorder', label: 'Reorder Level', align: 'right' },
          { key: 'suggested', label: 'Suggested Order', align: 'right' },
          { key: 'estCost', label: 'Est. Cost', align: 'right' },
          { key: 'status', label: 'Severity' },
        ],
        rows: low.map((i) => {
          const u = unitMap.get(i.baseUnitId)?.code || '';
          const target = i.maximumStock > i.reorderLevel ? i.maximumStock : Math.max(1, i.reorderLevel * 2);
          const sug = Math.max(0, Number((target - i.currentStock).toFixed(2)));
          return {
            name: i.name,
            current: `${i.currentStock} ${u}`.trim(),
            reorder: `${i.reorderLevel} ${u}`.trim(),
            suggested: `${sug} ${u}`.trim(),
            estCost: formatRupees(Math.round(sug * i.costPerBaseUnitPaise)),
            status: i.currentStock <= 0 ? 'Out of Stock' : 'Low Stock',
          };
        }),
        emptyHint: 'All ingredients are above their reorder threshold.',
      };
    }

    case 'batch-expiry-report': {
      const activeBatches = batches.filter((b) => (!b.outletId || b.outletId === outletId) && b.remainingQuantity > 0);
      const expired = activeBatches.filter((b) => isBatchExpired(b)).length;
      return {
        kpis: [
          { label: 'Active Batches', value: String(activeBatches.length), tone: 'accent' },
          { label: 'Expired Batches', value: String(expired), tone: 'muted' },
        ],
        columns: [
          { key: 'batch', label: 'Batch #' },
          { key: 'ingredient', label: retail ? 'Stock item' : 'Ingredient' },
          { key: 'qty', label: 'Remaining Qty', align: 'right' },
          { key: 'expiry', label: 'Expiry Date' },
          { key: 'status', label: 'Status' },
        ],
        rows: activeBatches.map((b) => {
          const exp = isBatchExpired(b);
          return {
            batch: b.batchNumber,
            ingredient: ingMap.get(b.ingredientId)?.name || b.ingredientId,
            qty: String(b.remainingQuantity),
            expiry: b.expiryDate ? b.expiryDate.slice(0, 10) : 'No expiry',
            status: exp ? 'Expired' : 'Active',
          };
        }),
        emptyHint: 'No active batch records found.',
      };
    }

    case 'wastage-report': {
      const ranged = wastage.filter((w) => inDateRange(w.createdAt, range.startDate, range.endDate));
      const totalLoss = ranged.reduce((s, w) => s + w.costPaise, 0);
      return {
        kpis: [
          { label: 'Wastage Entries', value: String(ranged.length), tone: 'accent' },
          { label: 'Total Loss Value', value: formatRupees(totalLoss), tone: 'muted' },
        ],
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'ingredient', label: retail ? 'Stock item' : 'Ingredient' },
          { key: 'type', label: 'Type' },
          { key: 'qty', label: 'Qty Wasted', align: 'right' },
          { key: 'loss', label: 'Loss Value', align: 'right' },
          { key: 'reason', label: 'Reason' },
        ],
        rows: ranged.map((w) => ({
          date: formatDateTime(w.createdAt),
          ingredient: ingMap.get(w.ingredientId)?.name || w.ingredientId,
          type: w.wastageType.replace(/_/g, ' '),
          qty: String(w.quantity),
          loss: formatRupees(w.costPaise),
          reason: w.reason || '—',
        })),
        emptyHint: 'No wastage entries recorded in this range.',
      };
    }

    case 'recipe-costing-report': {
      const rows = recipes.map((r) => {
        const menu = menuMap.get(r.menuItemId);
        const sellPaise = Number(menu?.basePricePaise || 0);
        const margin = Math.max(0, sellPaise - r.costPerServingPaise);
        const pct = sellPaise > 0 ? ((r.costPerServingPaise / sellPaise) * 100).toFixed(1) : '—';
        return {
          dish: menu?.name || r.menuItemName,
          price: formatRupees(sellPaise),
          cost: formatRupees(r.costPerServingPaise),
          margin: formatRupees(margin),
          foodCostPct: pct === '—' ? '—' : `${pct}%`,
        };
      });
      return {
        kpis: [
          { label: 'Costed Recipes', value: String(rows.length), tone: 'accent' },
        ],
        columns: [
          { key: 'dish', label: 'Menu Dish' },
          { key: 'price', label: 'Selling Price', align: 'right' },
          { key: 'cost', label: 'Recipe Cost', align: 'right' },
          { key: 'margin', label: 'Gross Margin', align: 'right' },
          { key: 'foodCostPct', label: 'Food Cost %', align: 'right' },
        ],
        rows,
        emptyHint: 'No recipes linked to menu items yet.',
      };
    }

    case 'daybook': {
      const entries: Array<{ ts: string; date: string; type: string; ref: string; details: string; inflow: number; outflow: number }> = [];
      for (const o of settledOrders) {
        entries.push({
          ts: o.createdAt,
          date: formatDateTime(o.createdAt),
          type: 'Sale',
          ref: o.orderNumber,
          details: `${labelOrderType(o.orderType)} (${o.customerName || 'Walk-in'})`,
          inflow: o.totalPaise,
          outflow: 0,
        });
      }
      for (const e of rangedExpenses) {
        entries.push({
          ts: e.date,
          date: e.date,
          type: 'Expense',
          ref: e.category,
          details: e.notes,
          inflow: 0,
          outflow: e.amountPaise + e.gstPaise,
        });
      }
      for (const p of purchaseInvoices.filter((inv) =>
        inDateRange(inv.invoiceDate, range.startDate, range.endDate),
      )) {
        entries.push({
          ts: p.invoiceDate,
          date: dateKey(p.invoiceDate),
          type: 'Purchase',
          ref: p.invoiceNumber,
          details: supMap.get(p.supplierId)?.name || 'Supplier Bill',
          inflow: 0,
          outflow: p.paidPaise || p.totalPaise,
        });
      }
      entries.sort((a, b) => b.ts.localeCompare(a.ts));
      const totalIn = entries.reduce((s, r) => s + r.inflow, 0);
      const totalOut = entries.reduce((s, r) => s + r.outflow, 0);
      return {
        kpis: [
          { label: 'Total Inflow', value: formatRupees(totalIn), tone: 'accent' },
          { label: 'Total Outflow', value: formatRupees(totalOut), tone: 'muted' },
          { label: 'Net Cash Position', value: formatRupees(totalIn - totalOut) },
        ],
        columns: [
          { key: 'date', label: 'Date' },
          { key: 'type', label: 'Type' },
          { key: 'ref', label: 'Reference' },
          { key: 'details', label: 'Particulars' },
          { key: 'inflow', label: 'Inflow (Cr)', align: 'right' },
          { key: 'outflow', label: 'Outflow (Dr)', align: 'right' },
        ],
        rows: entries.map((e) => ({
          date: e.date,
          type: e.type,
          ref: e.ref,
          details: e.details,
          inflow: e.inflow ? formatRupees(e.inflow) : '—',
          outflow: e.outflow ? formatRupees(e.outflow) : '—',
        })),
        emptyHint: 'No transactions recorded in Day Book for this range.',
      };
    }

    case 'profit-and-loss': {
      const grossSales = settledOrders.reduce((s, o) => s + o.totalPaise, 0);
      const gstCollected = settledOrders.reduce((s, o) => s + o.gstPaise, 0);
      const netRevenue = Math.max(0, grossSales - gstCollected);
      const purchases = purchaseInvoices
        .filter((p) => inDateRange(p.invoiceDate, range.startDate, range.endDate))
        .reduce((s, p) => s + p.subtotalPaise, 0);
      const expenses = rangedExpenses.reduce((s, e) => s + e.amountPaise, 0);
      const netProfit = netRevenue - purchases - expenses;
      return {
        kpis: [
          { label: 'Net Revenue', value: formatRupees(netRevenue) },
          { label: 'Purchases', value: formatRupees(purchases), tone: 'muted' },
          { label: 'Expenses', value: formatRupees(expenses), tone: 'muted' },
          { label: 'Net Profit', value: formatRupees(netProfit), tone: 'accent' },
        ],
        columns: [
          { key: 'particular', label: 'Particulars' },
          { key: 'group', label: 'Group' },
          { key: 'amount', label: 'Amount', align: 'right' },
        ],
        rows: [
          { particular: 'Gross Sales (incl. GST)', group: 'Income', amount: formatRupees(grossSales) },
          { particular: 'Less: Output GST Liability', group: 'Tax', amount: formatRupees(gstCollected) },
          { particular: 'Net Operating Revenue', group: 'Income', amount: formatRupees(netRevenue) },
          { particular: 'Ingredient Purchases (Excl. Tax)', group: 'Direct Cost', amount: formatRupees(purchases) },
          { particular: 'Operating Expenses', group: 'Indirect Expense', amount: formatRupees(expenses) },
          { particular: 'Net Profit / (Loss)', group: 'Summary', amount: formatRupees(netProfit) },
        ],
        emptyHint: 'No revenue or expense activity in this period.',
      };
    }

    case 'cash-flow': {
      const shifts = remoteShifts.length > 0 ? remoteShifts : localCashSessions;
      const rows = shifts.map((s: any) => ({
        opened: formatDateTime(s.openedAt || s.createdAt),
        closed: s.closedAt ? formatDateTime(s.closedAt) : 'Open',
        opening: formatRupees(Number(s.openingPaise || s.openingBalancePaise || 0)),
        closing:
          s.actualPaise !== undefined && s.actualPaise !== null
            ? formatRupees(Number(s.actualPaise))
            : s.closingCountedPaise !== undefined && s.closingCountedPaise !== null
            ? formatRupees(Number(s.closingCountedPaise))
            : '—',
        variance:
          s.variancePaise !== undefined && s.variancePaise !== null
            ? formatRupees(Number(s.variancePaise))
            : '—',
        status: s.status || 'open',
      }));
      return {
        kpis: [
          { label: 'Cash Sessions', value: String(rows.length), tone: 'accent' },
        ],
        columns: [
          { key: 'opened', label: 'Opened At' },
          { key: 'closed', label: 'Closed At' },
          { key: 'opening', label: 'Opening Cash', align: 'right' },
          { key: 'closing', label: 'Counted Cash', align: 'right' },
          { key: 'variance', label: 'Variance', align: 'right' },
          { key: 'status', label: 'Status' },
        ],
        rows,
        emptyHint: 'No cash drawer shifts opened yet.',
      };
    }

    case 'trial-balance': {
      const ledger = await readOutletLedger(outletId);
      const tb = await getTrialBalance(localDb, ledger.balances);
      const rows = (tb?.accounts || []).map((r) => ({
        code: r.code,
        name: r.name,
        category: r.category,
        debit: formatRupees(r.debitTotalPaise),
        credit: formatRupees(r.creditTotalPaise),
      }));
      return {
        kpis: [
          { label: 'Total Debits', value: formatRupees(tb?.totalDebitsPaise || 0), tone: 'accent' },
          { label: 'Total Credits', value: formatRupees(tb?.totalCreditsPaise || 0) },
          { label: 'Balanced', value: tb?.isBalanced ? 'Yes' : 'Check Entries' },
        ],
        columns: [
          { key: 'code', label: 'Code' },
          { key: 'name', label: 'Account' },
          { key: 'category', label: 'Type' },
          { key: 'debit', label: 'Debit', align: 'right' },
          { key: 'credit', label: 'Credit', align: 'right' },
        ],
        rows,
        emptyHint: 'No ledger entries posted yet.',
      };
    }

    case 'gstr-1': {
      const buckets = new Map<number, { taxable: number; cgst: number; sgst: number; totalTax: number }>();
      for (const o of settledOrders) {
        const rate = o.items[0]?.gstRate ?? 5;
        const taxable = Math.max(0, o.totalPaise - o.gstPaise);
        const cur = buckets.get(rate) || { taxable: 0, cgst: 0, sgst: 0, totalTax: 0 };
        cur.taxable += taxable;
        cur.cgst += o.cgstPaise;
        cur.sgst += o.sgstPaise;
        cur.totalTax += o.gstPaise;
        buckets.set(rate, cur);
      }
      const totalTax = Array.from(buckets.values()).reduce((s, b) => s + b.totalTax, 0);
      const totalTaxable = Array.from(buckets.values()).reduce((s, b) => s + b.taxable, 0);
      return {
        kpis: [
          { label: 'Taxable Sales', value: formatRupees(totalTaxable) },
          { label: 'Total Output GST', value: formatRupees(totalTax), tone: 'accent' },
        ],
        columns: [
          { key: 'rate', label: 'GST Slab' },
          { key: 'taxable', label: 'Taxable Value', align: 'right' },
          { key: 'cgst', label: 'CGST', align: 'right' },
          { key: 'sgst', label: 'SGST', align: 'right' },
          { key: 'totalTax', label: 'Total Tax', align: 'right' },
        ],
        rows: Array.from(buckets.entries())
          .sort((a, b) => a[0] - b[0])
          .map(([rate, b]) => ({
            rate: `${rate}% GST`,
            taxable: formatRupees(b.taxable),
            cgst: formatRupees(b.cgst),
            sgst: formatRupees(b.sgst),
            totalTax: formatRupees(b.totalTax),
          })),
        emptyHint: 'No taxable outward supplies in this range.',
      };
    }

    case 'gstr-3b': {
      const outputGst = settledOrders.reduce((s, o) => s + o.gstPaise, 0);
      const purchaseItc = purchaseInvoices
        .filter((p) => inDateRange(p.invoiceDate, range.startDate, range.endDate))
        .reduce((s, p) => s + p.taxPaise, 0);
      const expenseItc = rangedExpenses.reduce((s, e) => s + e.gstPaise, 0);
      const totalItc = purchaseItc + expenseItc;
      const netPayable = Math.max(0, outputGst - totalItc);
      return {
        kpis: [
          { label: 'Output GST', value: formatRupees(outputGst) },
          { label: 'Eligible ITC', value: formatRupees(totalItc) },
          { label: 'Net GST Payable', value: formatRupees(netPayable), tone: 'accent' },
        ],
        columns: [
          { key: 'section', label: 'GSTR-3B Component' },
          { key: 'amount', label: 'Amount', align: 'right' },
        ],
        rows: [
          { section: '3.1 Outward Taxable Supplies (Output GST)', amount: formatRupees(outputGst) },
          { section: '4. Eligible ITC — Purchase Bills', amount: formatRupees(purchaseItc) },
          { section: '4. Eligible ITC — Operating Expenses', amount: formatRupees(expenseItc) },
          { section: 'Net Tax Payable in Cash', amount: formatRupees(netPayable) },
        ],
        emptyHint: 'No GST liability or credit entries in this period.',
      };
    }

    case 'hsn-sales-summary': {
      const byHsn = new Map<string, { hsn: string; qty: number; taxable: number; gst: number }>();
      for (const o of settledOrders) {
        const orderGross = o.items.reduce((s, i) => s + (i.totalPaise || i.unitPricePaise * i.quantity), 0) || o.totalPaise;
        for (const it of o.items) {
          const hsn = it.hsnCode || '996331';
          const lineGross = it.totalPaise || it.unitPricePaise * it.quantity;
          const taxShare = orderGross > 0 ? Math.round((lineGross / orderGross) * o.gstPaise) : 0;
          const cur = byHsn.get(hsn) || { hsn, qty: 0, taxable: 0, gst: 0 };
          cur.qty += it.quantity;
          cur.taxable += Math.max(0, lineGross - taxShare);
          cur.gst += taxShare;
          byHsn.set(hsn, cur);
        }
      }
      const rows = Array.from(byHsn.values()).map((r) => ({
        hsn: r.hsn,
        qty: r.qty,
        taxable: formatRupees(r.taxable),
        cgst: formatRupees(Math.round(r.gst / 2)),
        sgst: formatRupees(Math.floor(r.gst / 2)),
        totalTax: formatRupees(r.gst),
      }));
      return {
        kpis: [
          { label: 'HSN Codes', value: String(rows.length), tone: 'accent' },
        ],
        columns: [
          { key: 'hsn', label: 'HSN / SAC' },
          { key: 'qty', label: 'Total Qty', align: 'right' },
          { key: 'taxable', label: 'Taxable Value', align: 'right' },
          { key: 'cgst', label: 'CGST', align: 'right' },
          { key: 'sgst', label: 'SGST', align: 'right' },
          { key: 'totalTax', label: 'Total GST', align: 'right' },
        ],
        rows,
        emptyHint: 'No HSN sales data in this period.',
      };
    }

    case 'expense-category-report': {
      const byCat = new Map<string, { count: number; amountPaise: number; gstPaise: number }>();
      for (const e of rangedExpenses) {
        const cur = byCat.get(e.category) || { count: 0, amountPaise: 0, gstPaise: 0 };
        cur.count += 1;
        cur.amountPaise += e.amountPaise;
        cur.gstPaise += e.gstPaise;
        byCat.set(e.category, cur);
      }
      const total = rangedExpenses.reduce((s, e) => s + e.amountPaise + e.gstPaise, 0);
      return {
        kpis: [
          { label: 'Expense Entries', value: String(rangedExpenses.length) },
          { label: 'Total Expenses', value: formatRupees(total), tone: 'accent' },
        ],
        columns: [
          { key: 'category', label: 'Category' },
          { key: 'count', label: 'Entries', align: 'right' },
          { key: 'amount', label: 'Base Amount', align: 'right' },
          { key: 'gst', label: 'Input GST', align: 'right' },
          { key: 'total', label: 'Total', align: 'right' },
          { key: 'share', label: 'Share %', align: 'right' },
        ],
        rows: Array.from(byCat.entries()).map(([category, v]) => {
          const lineTotal = v.amountPaise + v.gstPaise;
          return {
            category,
            count: v.count,
            amount: formatRupees(v.amountPaise),
            gst: formatRupees(v.gstPaise),
            total: formatRupees(lineTotal),
            share: total ? `${((lineTotal / total) * 100).toFixed(1)}%` : '0%',
          };
        }),
        emptyHint: 'No expenses logged in this period.',
      };
    }

    case 'audit-trail': {
      const logs: Array<{ ts: string; date: string; event: string; ref: string; detail: string }> = [];
      for (const o of allOrders.filter((x) => x.status === 'void' || x.status === 'cancelled')) {
        logs.push({
          ts: o.createdAt,
          date: formatDateTime(o.createdAt),
          event: 'Order Voided',
          ref: o.orderNumber,
          detail: `${labelOrderType(o.orderType)} · ${formatRupees(o.totalPaise)}`,
        });
      }
      for (const a of adjustments.filter((x) => inDateRange(x.createdAt, range.startDate, range.endDate))) {
        logs.push({
          ts: a.createdAt,
          date: formatDateTime(a.createdAt),
          event: 'Stock Audit',
          ref: ingMap.get(a.ingredientId)?.name || a.ingredientId,
          detail: `${a.reason} (Δ ${a.differenceQty > 0 ? `+${a.differenceQty}` : a.differenceQty})`,
        });
      }
      logs.sort((a, b) => b.ts.localeCompare(a.ts));
      return {
        kpis: [{ label: 'Audit Events', value: String(logs.length), tone: 'accent' }],
        columns: [
          { key: 'date', label: 'Timestamp' },
          { key: 'event', label: 'Event' },
          { key: 'ref', label: 'Reference' },
          { key: 'detail', label: 'Details' },
        ],
        rows: logs.map((l) => ({
          date: l.date,
          event: l.event,
          ref: l.ref,
          detail: l.detail,
        })),
        emptyHint: 'No voids or manual audit events in this period.',
      };
    }

    default:
      return { kpis: [], columns: [], rows: [], emptyHint: 'Report not found.' };
  }
}

export function exportReportCsv(title: string, output: ReportOutput): void {
  const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const header = output.columns.map((c) => esc(c.label)).join(',');
  const lines = output.rows.map((r) => output.columns.map((c) => esc(r[c.key] ?? '')).join(','));
  const csv = [header, ...lines].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function shareReportWhatsApp(
  title: string,
  range: { startDate: string; endDate: string },
  output: ReportOutput,
): void {
  const lines = [
    `*${title}* (${range.startDate} to ${range.endDate})`,
    ...output.kpis.map((k) => `• ${k.label}: ${k.value}`),
    '',
    ...output.rows.slice(0, 8).map((r) =>
      output.columns
        .slice(0, 3)
        .map((c) => `${r[c.key] ?? ''}`)
        .join(' | '),
    ),
  ];
  const url = `https://wa.me/?text=${encodeURIComponent(lines.join('\n'))}`;
  window.open(url, '_blank', 'noopener,noreferrer');
}
