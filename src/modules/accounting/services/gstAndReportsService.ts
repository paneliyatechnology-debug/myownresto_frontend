import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { computeAccountBalances } from './journalService';

export async function getGstSummaryReport(
  filter?: { fromDate?: string; toDate?: string; outletId?: string },
  db: PosLocalDatabase = localDb,
) {
  const orders = await db.orders.toArray();
  const filtered = orders.filter((o) => {
    if (filter?.outletId && o.outletId !== filter.outletId) return false;
    const d = o.createdAt.slice(0, 10);
    if (filter?.fromDate && d < filter.fromDate) return false;
    if (filter?.toDate && d > filter.toDate) return false;
    return true;
  });

  const settled = filtered.filter((o) => o.orderStatus === 'settled');
  const voided = filtered.filter((o) => o.orderStatus === 'void');

  const taxableSalesPaise = settled.reduce((s, o) => s + Math.max(0, o.subtotalPaise - o.discountPaise), 0);
  const totalGstCollectedPaise = settled.reduce((s, o) => s + o.taxPaise, 0);
  const cgstPaise = Math.floor(totalGstCollectedPaise / 2);
  const sgstPaise = totalGstCollectedPaise - cgstPaise;
  const voidedTaxReversalPaise = voided.reduce((s, o) => s + o.taxPaise, 0);

  return {
    orderCount: settled.length,
    voidCount: voided.length,
    taxableSalesPaise,
    totalGstCollectedPaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0,
    voidedTaxReversalPaise,
  };
}

export function exportGstReportCsv(summary: Awaited<ReturnType<typeof getGstSummaryReport>>): string {
  const rows = [
    ['Metric', 'Amount (Paise)', 'Amount (INR)'],
    ['Settled Orders', String(summary.orderCount), '-'],
    ['Taxable Sales', String(summary.taxableSalesPaise), (summary.taxableSalesPaise / 100).toFixed(2)],
    ['CGST Collected', String(summary.cgstPaise), (summary.cgstPaise / 100).toFixed(2)],
    ['SGST Collected', String(summary.sgstPaise), (summary.sgstPaise / 100).toFixed(2)],
    ['IGST Collected', String(summary.igstPaise), (summary.igstPaise / 100).toFixed(2)],
    ['Total GST Collected', String(summary.totalGstCollectedPaise), (summary.totalGstCollectedPaise / 100).toFixed(2)],
  ];
  return rows.map((r) => r.join(',')).join('\n');
}

type Balances = Awaited<ReturnType<typeof computeAccountBalances>>;

export async function getTrialBalance(db: PosLocalDatabase = localDb, snapshot?: Balances) {
  const balances = snapshot ?? await computeAccountBalances(db);
  const totalDebitsPaise = balances.reduce((s, a) => s + a.debitTotalPaise, 0);
  const totalCreditsPaise = balances.reduce((s, a) => s + a.creditTotalPaise, 0);
  return {
    accounts: balances.filter((a) => a.debitTotalPaise > 0 || a.creditTotalPaise > 0 || a.openingBalancePaise !== 0),
    totalDebitsPaise,
    totalCreditsPaise,
    isBalanced: totalDebitsPaise === totalCreditsPaise,
  };
}

export async function getProfitAndLoss(db: PosLocalDatabase = localDb, snapshot?: Balances) {
  const balances = snapshot ?? await computeAccountBalances(db);
  const byCode = new Map(balances.map((b) => [b.code, b.balancePaise]));

  const grossSalesPaise =
    (byCode.get('4001') ?? 0) +
    (byCode.get('4003') ?? 0) +
    (byCode.get('4004') ?? 0);
  // Contra-revenue discount account (4090) has debit balance
  const discountsPaise = Math.max(0, -(byCode.get('4090') ?? 0));
  const netSalesPaise = grossSalesPaise - discountsPaise;

  const cogsPaise = byCode.get('5001') ?? 0;
  const grossProfitPaise = netSalesPaise - cogsPaise;

  const operatingExpensesPaise = balances
    .filter((b) => b.category === 'expense' && b.code !== '5001')
    .reduce((s, b) => s + b.balancePaise, 0);

  const netProfitPaise = grossProfitPaise - operatingExpensesPaise;

  return {
    grossSalesPaise,
    discountsPaise,
    netSalesPaise,
    cogsPaise,
    grossProfitPaise,
    operatingExpensesPaise,
    netProfitPaise,
  };
}

export async function getBalanceSheet(db: PosLocalDatabase = localDb, snapshot?: Balances) {
  const [balances, pnl] = await Promise.all([
    snapshot ?? computeAccountBalances(db),
    getProfitAndLoss(db, snapshot),
  ]);

  const assetsPaise = balances
    .filter((b) => b.category === 'asset')
    .reduce((s, b) => s + b.balancePaise, 0);
  const liabilitiesPaise = balances
    .filter((b) => b.category === 'liability')
    .reduce((s, b) => s + b.balancePaise, 0);
  const equityBasePaise = balances
    .filter((b) => b.category === 'equity')
    .reduce((s, b) => s + b.balancePaise, 0);

  const totalEquityPaise = equityBasePaise + pnl.netProfitPaise;
  const totalLiabilitiesAndEquityPaise = liabilitiesPaise + totalEquityPaise;

  return {
    assetsPaise,
    liabilitiesPaise,
    equityBasePaise,
    currentEarningsPaise: pnl.netProfitPaise,
    totalEquityPaise,
    totalLiabilitiesAndEquityPaise,
    isBalanced: assetsPaise === totalLiabilitiesAndEquityPaise,
  };
}

export async function reconcileAccountsReceivable(db: PosLocalDatabase = localDb) {
  const [balances, receivables] = await Promise.all([
    computeAccountBalances(db),
    db.accReceivables.toArray(),
  ]);
  const arAcc = balances.find((b) => b.id === 'acc-1100');
  const glBalancePaise = arAcc?.balancePaise ?? 0;
  const openReceivables = receivables.filter((r) => r.status !== 'void');
  const subledgerDuePaise = openReceivables.reduce(
    (s, r) => s + Math.max(0, r.totalPaise - r.paidPaise),
    0,
  );
  return {
    glBalancePaise,
    subledgerDuePaise,
    variancePaise: glBalancePaise - subledgerDuePaise,
    reconciled: glBalancePaise === subledgerDuePaise,
    openCount: openReceivables.filter((r) => r.totalPaise > r.paidPaise).length,
  };
}
