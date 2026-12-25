import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { getOutletInventoryPolicy } from '../repositories/inventoryRepository';
import type { InventoryAlert } from '../types/inventory';
import { isBatchExpired } from './batchService';

export interface ReorderSuggestion {
  ingredientId: string;
  name: string;
  sku: string;
  currentStock: number;
  reorderLevel: number;
  suggestedQty: number;
  estimatedCostPaise: number;
}

export interface InventoryDashboardSummary {
  totalValuePaise: number;
  totalIngredients: number;
  lowStockCount: number;
  outOfStockCount: number;
  expiringSoonCount: number;
  expiredCount: number;
  todayMovementsCount: number;
  todayPurchasesPaise: number;
  todayWastagePaise: number;
  todayConsumptionPaise: number;
  valueByCategory: Array<{ categoryName: string; color: string; valuePaise: number }>;
  alerts: InventoryAlert[];
  reorderSuggestions: ReorderSuggestion[];
}

export async function getInventoryDashboardSummary(
  outletId = 'default-outlet',
  db: PosLocalDatabase = localDb,
): Promise<InventoryDashboardSummary> {
  await db.isReady();
  const [allIngredients, categories, allLedger, allBatches, allPos, policy] = await Promise.all([
    db.invIngredients.toArray(),
    db.invCategories.toArray(),
    db.invStockLedger.toArray(),
    db.invBatches.toArray(),
    db.invPurchaseOrders.toArray(),
    getOutletInventoryPolicy(outletId, db),
  ]);

  const ingredients = allIngredients.filter((i) => !i.outletId || i.outletId === outletId);
  const ledger = allLedger.filter((l) => !l.outletId || l.outletId === outletId);
  const batches = allBatches.filter((b) => !b.outletId || b.outletId === outletId);
  const pos = allPos.filter((p) => !p.outletId || p.outletId === outletId);

  const activeIngs = ingredients.filter((i) => i.status === 'active');
  const catMap = new Map(categories.map((c) => [c.id, c]));

  let totalValuePaise = 0;
  let lowStockCount = 0;
  let outOfStockCount = 0;
  const catTotals = new Map<string, number>();
  const alerts: InventoryAlert[] = [];
  const reorderSuggestions: ReorderSuggestion[] = [];

  for (const ing of activeIngs) {
    const val = Math.round(Math.max(0, ing.currentStock) * ing.costPerBaseUnitPaise);
    totalValuePaise += val;
    catTotals.set(ing.categoryId, (catTotals.get(ing.categoryId) || 0) + val);

    if (ing.currentStock <= 0) {
      outOfStockCount += 1;
      alerts.push({
        id: `alert-oos-${ing.id}`,
        severity: 'critical',
        type: 'out_of_stock',
        title: `Out of stock: ${ing.name}`,
        detail: `SKU ${ing.sku} has 0 balance`,
        entityId: ing.id,
      });
    } else if (ing.currentStock <= ing.reorderLevel || ing.currentStock <= ing.minimumStock) {
      lowStockCount += 1;
      alerts.push({
        id: `alert-low-${ing.id}`,
        severity: 'warning',
        type: 'low_stock',
        title: `Low stock: ${ing.name}`,
        detail: `Balance ${ing.currentStock} <= reorder ${ing.reorderLevel}`,
        entityId: ing.id,
      });
    }

    if (ing.reorderLevel > 0 && ing.currentStock <= ing.reorderLevel) {
      const targetMax = ing.maximumStock > ing.reorderLevel ? ing.maximumStock : ing.reorderLevel * 2;
      const suggestedQty = Math.max(0, Number((targetMax - ing.currentStock).toFixed(3)));
      if (suggestedQty > 0) {
        reorderSuggestions.push({
          ingredientId: ing.id,
          name: ing.name,
          sku: ing.sku,
          currentStock: ing.currentStock,
          reorderLevel: ing.reorderLevel,
          suggestedQty,
          estimatedCostPaise: Math.round(suggestedQty * ing.costPerBaseUnitPaise),
        });
      }
    }
  }

  const now = new Date();
  const nearCutoff = new Date(now.getTime() + policy.nearExpiryDays * 86400000);
  let expiringSoonCount = 0;
  let expiredCount = 0;

  for (const b of batches) {
    if (b.remainingQuantity <= 0 || !b.expiryDate) continue;
    const ing = activeIngs.find((i) => i.id === b.ingredientId);
    if (isBatchExpired(b, new Date(now))) {
      expiredCount += 1;
      alerts.push({
        id: `alert-exp-${b.id}`,
        severity: 'critical',
        type: 'expired',
        title: `Expired batch: ${ing?.name || b.ingredientId}`,
        detail: `Batch ${b.batchNumber} expired ${b.expiryDate.slice(0, 10)} (${b.remainingQuantity} left)`,
        entityId: b.id,
      });
    } else if (new Date(b.expiryDate).getTime() <= nearCutoff.getTime()) {
      expiringSoonCount += 1;
      alerts.push({
        id: `alert-near-${b.id}`,
        severity: 'warning',
        type: 'expiring_soon',
        title: `Expiring soon: ${ing?.name || b.ingredientId}`,
        detail: `Batch ${b.batchNumber} expires ${b.expiryDate.slice(0, 10)}`,
        entityId: b.id,
      });
    }
  }

  for (const po of pos) {
    if (po.status === 'pending_approval' || po.status === 'sent' || po.status === 'partially_received') {
      alerts.push({
        id: `alert-po-${po.id}`,
        severity: 'info',
        type: 'purchase_pending',
        title: `PO ${po.poNumber} (${po.status.replace('_', ' ')})`,
        detail: `Expected delivery ${po.expectedDate || 'TBD'}`,
        entityId: po.id,
      });
    }
  }

  const startOfTodayMs = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const endOfTodayMs = startOfTodayMs + 86400000;
  let todayMovementsCount = 0;
  let todayPurchasesPaise = 0;
  let todayWastagePaise = 0;
  let todayConsumptionPaise = 0;

  for (const m of ledger) {
    const ts = Date.parse(m.createdAt);
    if (!Number.isFinite(ts) || ts < startOfTodayMs || ts >= endOfTodayMs) continue;
    todayMovementsCount += 1;
    if (m.movementType === 'purchase_receipt') todayPurchasesPaise += m.totalValuePaise;
    if (m.movementType === 'wastage') todayWastagePaise += m.totalValuePaise;
    if (m.movementType === 'sale_consumption') todayConsumptionPaise += m.totalValuePaise;
  }

  const valueByCategory = Array.from(catTotals.entries()).map(([catId, valuePaise]) => {
    const cat = catMap.get(catId);
    return {
      categoryName: cat?.name || 'Other',
      color: cat?.color || '#64748b',
      valuePaise,
    };
  });

  return {
    totalValuePaise,
    totalIngredients: activeIngs.length,
    lowStockCount,
    outOfStockCount,
    expiringSoonCount,
    expiredCount,
    todayMovementsCount,
    todayPurchasesPaise,
    todayWastagePaise,
    todayConsumptionPaise,
    valueByCategory,
    alerts,
    reorderSuggestions,
  };
}

export function exportRowsToCsv(filename: string, headers: string[], rows: Array<Array<string | number>>): void {
  const escape = (value: string | number) => {
    const text = typeof value === 'string' && /^\s*[=+@-]/.test(value) ? "'" + value : String(value);
    return `"${text.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\r\n');
  const blob = new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
