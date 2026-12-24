import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureMultiOutletDefaults } from '../repositories/multiOutletRepository';

export interface OutletPerformanceRow {
  outletId: string;
  outletCode: string;
  outletName: string;
  orderCount: number;
  grossSalesPaise: number;
  netSalesPaise: number;
  gstPaise: number;
  expensesPaise: number;
  netProfitPaise: number;
  avgOrderValuePaise: number;
}

export async function getConsolidatedDashboardReport(
  filter?: { tenantId?: string; brandId?: string; outletId?: string; fromDate?: string; toDate?: string },
  db: PosLocalDatabase = localDb,
) {
  await ensureMultiOutletDefaults(db);
  const [outlets, orders, expenses, transfers] = await Promise.all([
    db.moOutlets.toArray(),
    db.orders.toArray(),
    db.accExpenses.toArray(),
    db.moTransfers.toArray(),
  ]);

  const targetOutlets = outlets.filter((o) => {
    if (filter?.tenantId && o.tenantId !== filter.tenantId) return false;
    if (filter?.brandId && o.brandId !== filter.brandId) return false;
    if (filter?.outletId && o.id !== filter.outletId) return false;
    return true;
  });

  const rows: OutletPerformanceRow[] = targetOutlets.map((outlet) => {
    const oOrders = orders.filter((o) => {
      if (o.outletId !== outlet.id || o.orderStatus !== 'settled') return false;
      const d = o.createdAt.slice(0, 10);
      if (filter?.fromDate && d < filter.fromDate) return false;
      if (filter?.toDate && d > filter.toDate) return false;
      return true;
    });

    const oExpenses = expenses.filter((e) => {
      if (e.outletId !== outlet.id || e.status === 'cancelled') return false;
      if (filter?.fromDate && e.expenseDate < filter.fromDate) return false;
      if (filter?.toDate && e.expenseDate > filter.toDate) return false;
      return true;
    });

    const grossSalesPaise = oOrders.reduce((s, o) => s + o.subtotalPaise, 0);
    const discountsPaise = oOrders.reduce((s, o) => s + o.discountPaise, 0);
    const gstPaise = oOrders.reduce((s, o) => s + o.taxPaise, 0);
    const netSalesPaise = Math.max(0, grossSalesPaise - discountsPaise);
    const expensesPaise = oExpenses.reduce((s, e) => s + e.amountPaise, 0);

    return {
      outletId: outlet.id,
      outletCode: outlet.outletCode,
      outletName: outlet.name,
      orderCount: oOrders.length,
      grossSalesPaise,
      netSalesPaise,
      gstPaise,
      expensesPaise,
      netProfitPaise: netSalesPaise - expensesPaise,
      avgOrderValuePaise: oOrders.length > 0 ? Math.round(netSalesPaise / oOrders.length) : 0,
    };
  });

  const consolidated = {
    totalOutlets: rows.length,
    totalOrders: rows.reduce((s, r) => s + r.orderCount, 0),
    grossSalesPaise: rows.reduce((s, r) => s + r.grossSalesPaise, 0),
    netSalesPaise: rows.reduce((s, r) => s + r.netSalesPaise, 0),
    gstPaise: rows.reduce((s, r) => s + r.gstPaise, 0),
    expensesPaise: rows.reduce((s, r) => s + r.expensesPaise, 0),
    netProfitPaise: rows.reduce((s, r) => s + r.netProfitPaise, 0),
    pendingTransfers: transfers.filter((t) =>
      targetOutlets.some((o) => t.sourceOutletId === o.id) && ['draft', 'submitted', 'approved', 'dispatched', 'in_transit'].includes(t.status),
    ).length,
  };

  return { consolidated, outletRows: rows };
}
