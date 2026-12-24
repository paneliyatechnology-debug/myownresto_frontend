export type ReportCategory =
  | 'Sales'
  | 'Purchases'
  | 'Inventory'
  | 'Accounting'
  | 'GST'
  | 'Expenses & Audit';

export type DatePresetKey =
  | 'TODAY'
  | 'YESTERDAY'
  | 'THIS_WEEK'
  | 'THIS_MONTH'
  | 'LAST_MONTH'
  | 'THIS_QUARTER'
  | 'THIS_FY'
  | 'CUSTOM';

export interface ReportDefinition {
  id: string;
  title: string;
  description: string;
  category: ReportCategory;
  supportsDateRange: boolean;
}

export const REPORT_CATEGORIES: ReportCategory[] = [
  'Sales',
  'Purchases',
  'Inventory',
  'Accounting',
  'GST',
  'Expenses & Audit',
];

export const DATE_PRESETS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'TODAY', label: 'Today' },
  { key: 'YESTERDAY', label: 'Yesterday' },
  { key: 'THIS_WEEK', label: 'This Week' },
  { key: 'THIS_MONTH', label: 'This Month' },
  { key: 'LAST_MONTH', label: 'Last Month' },
  { key: 'THIS_QUARTER', label: 'This Quarter' },
  { key: 'THIS_FY', label: 'This FY' },
  { key: 'CUSTOM', label: 'Custom' },
];

export const REPORT_CATALOG: ReportDefinition[] = [
  // Sales
  {
    id: 'sales-register',
    title: 'Sales Register',
    description: 'Complete bill-by-bill tax invoice register with GST, discounts, and totals',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'sales-summary',
    title: 'Sales Summary by Channel',
    description: 'Order count, gross sales, average bill value across Dine-In, Takeaway & Delivery',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'item-sales-report',
    title: 'Item-Wise Sales',
    description: 'Quantity sold, average rate, and revenue share for each dish',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'category-sales-report',
    title: 'Category-Wise Sales',
    description: 'Menu category performance, quantity sold, and revenue contribution',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'hourly-sales-report',
    title: 'Peak Hours / Hourly Sales',
    description: 'Hour-by-hour order volume and revenue to optimize kitchen & floor staffing',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'bill-wise-profit',
    title: 'Bill-Wise Profit & Margin',
    description: 'Order revenue vs recipe COGS estimate and gross profit margin',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'payment-mode-report',
    title: 'Payment Mode Collection',
    description: 'Collection breakdown across Cash, UPI, Card, Wallet, and refunds',
    category: 'Sales',
    supportsDateRange: true,
  },
  {
    id: 'customer-sales-report',
    title: 'Customer-Wise Sales',
    description: 'Top guests by visit count, total spend, and loyalty balance',
    category: 'Sales',
    supportsDateRange: true,
  },

  // Purchases
  {
    id: 'purchase-register',
    title: 'Purchase Register',
    description: 'All supplier invoices, input tax credit, and payment status',
    category: 'Purchases',
    supportsDateRange: true,
  },
  {
    id: 'item-purchase-report',
    title: 'Item-Wise Purchase',
    description: 'Ingredients purchased, total quantities, and average unit cost',
    category: 'Purchases',
    supportsDateRange: true,
  },
  {
    id: 'supplier-purchase-report',
    title: 'Supplier-Wise Purchase',
    description: 'Purchase volume and pending payables grouped by vendor',
    category: 'Purchases',
    supportsDateRange: true,
  },

  // Inventory
  {
    id: 'stock-summary',
    title: 'Stock Summary & Valuation',
    description: 'Current on-hand stock, reorder levels, and inventory valuation',
    category: 'Inventory',
    supportsDateRange: false,
  },
  {
    id: 'stock-movement',
    title: 'Stock Movement Ledger',
    description: 'Inward, consumption, wastage, transfer, and audit ledger movements',
    category: 'Inventory',
    supportsDateRange: true,
  },
  {
    id: 'low-stock-alert',
    title: 'Low Stock Alert',
    description: 'Ingredients at or below reorder level with suggested restock cost',
    category: 'Inventory',
    supportsDateRange: false,
  },
  {
    id: 'batch-expiry-report',
    title: 'Batch & Expiry Report',
    description: 'Active ingredient batches and upcoming or past expiry dates',
    category: 'Inventory',
    supportsDateRange: false,
  },
  {
    id: 'wastage-report',
    title: 'Wastage & Spoilage Report',
    description: 'Recorded spoilage, spill, and kitchen wastage quantities and cost loss',
    category: 'Inventory',
    supportsDateRange: true,
  },
  {
    id: 'recipe-costing-report',
    title: 'Recipe Food Costing',
    description: 'Dish selling price vs ingredient recipe cost and food cost percentage',
    category: 'Inventory',
    supportsDateRange: false,
  },

  // Accounting
  {
    id: 'daybook',
    title: 'Day Book (Rojmel)',
    description: 'Daily chronological inflow & outflow register across sales, purchases, and expenses',
    category: 'Accounting',
    supportsDateRange: true,
  },
  {
    id: 'profit-and-loss',
    title: 'Profit & Loss Statement',
    description: 'Net revenue, food cost / purchases, operating expenses, and net profit',
    category: 'Accounting',
    supportsDateRange: true,
  },
  {
    id: 'cash-flow',
    title: 'Cash Drawer & Shift Summary',
    description: 'Cash shift sessions, opening cash, expected closing, and cash variance',
    category: 'Accounting',
    supportsDateRange: true,
  },
  {
    id: 'trial-balance',
    title: 'Trial Balance',
    description: 'Debit and credit balances across all active ledger accounts',
    category: 'Accounting',
    supportsDateRange: false,
  },

  // GST
  {
    id: 'gstr-1',
    title: 'GSTR-1 Outward Summary',
    description: 'Outward taxable sales, CGST, SGST, and total tax by GST rate',
    category: 'GST',
    supportsDateRange: true,
  },
  {
    id: 'gstr-3b',
    title: 'GSTR-3B Tax Liability & ITC',
    description: 'Output GST liability vs eligible input tax credit from purchases & expenses',
    category: 'GST',
    supportsDateRange: true,
  },
  {
    id: 'hsn-sales-summary',
    title: 'HSN-Wise Sales Summary',
    description: 'Taxable value and GST totals grouped by menu HSN code',
    category: 'GST',
    supportsDateRange: true,
  },

  // Expenses & Audit
  {
    id: 'expense-category-report',
    title: 'Expense Category Report',
    description: 'Operating expenses grouped by category with GST and percentage share',
    category: 'Expenses & Audit',
    supportsDateRange: true,
  },
  {
    id: 'audit-trail',
    title: 'Audit & Void Log',
    description: 'Voided orders, manual stock adjustments, and journal reversals',
    category: 'Expenses & Audit',
    supportsDateRange: true,
  },
];

function fmtDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function resolveReportDateRange(
  preset: DatePresetKey,
  customStart?: string,
  customEnd?: string,
  now = new Date(),
): { startDate: string; endDate: string } {
  const today = fmtDate(now);
  if (preset === 'TODAY') return { startDate: today, endDate: today };

  if (preset === 'YESTERDAY') {
    const y = new Date(now);
    y.setDate(y.getDate() - 1);
    const s = fmtDate(y);
    return { startDate: s, endDate: s };
  }

  if (preset === 'THIS_WEEK') {
    const start = new Date(now);
    const day = start.getDay();
    const diff = day === 0 ? 6 : day - 1;
    start.setDate(start.getDate() - diff);
    return { startDate: fmtDate(start), endDate: today };
  }

  if (preset === 'THIS_MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth(), 1);
    return { startDate: fmtDate(start), endDate: today };
  }

  if (preset === 'LAST_MONTH') {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 0);
    return { startDate: fmtDate(start), endDate: fmtDate(end) };
  }

  if (preset === 'THIS_QUARTER') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const start = new Date(now.getFullYear(), qStartMonth, 1);
    return { startDate: fmtDate(start), endDate: today };
  }

  if (preset === 'THIS_FY') {
    const fyStartYear = now.getMonth() >= 3 ? now.getFullYear() : now.getFullYear() - 1;
    return { startDate: `${fyStartYear}-04-01`, endDate: today };
  }

  return {
    startDate: customStart || today,
    endDate: customEnd || today,
  };
}
