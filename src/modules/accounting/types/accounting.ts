import type { PaymentMethod } from '../../../types/pos';

export type AccountCategory = 'asset' | 'liability' | 'equity' | 'income' | 'expense';

export interface Account {
  id: string;
  code: string;
  name: string;
  category: AccountCategory;
  subType: string;
  parentId?: string | null;
  openingBalancePaise: number;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
}

export type PeriodStatus = 'open' | 'closed' | 'locked';

export interface FinancialPeriod {
  id: string;
  name: string;
  fiscalYear: string;
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
  status: PeriodStatus;
  closedAt?: string;
  closedBy?: string;
}

export type JournalSourceType =
  | 'pos_sale'
  | 'sale_refund'
  | 'purchase'
  | 'purchase_return'
  | 'expense'
  | 'payment'
  | 'supplier_payment'
  | 'customer_receipt'
  | 'wallet_deposit'
  | 'wallet_redemption'
  | 'wallet_refund'
  | 'inventory_adjustment'
  | 'stock_wastage'
  | 'opening_balance'
  | 'cash_transfer'
  | 'manual_journal';

export interface JournalLine {
  accountId: string;
  accountCode: string;
  accountName: string;
  debitPaise: number;
  creditPaise: number;
  memo?: string;
}

export interface JournalEntry {
  outletId?: string;
  remoteOnly?: boolean;
  id: string;
  entryNumber: string;
  idempotencyKey: string;
  postingDate: string; // YYYY-MM-DD
  periodId: string;
  sourceType: JournalSourceType;
  sourceId: string;
  description: string;
  status: 'draft' | 'posted' | 'reversed';
  lines: JournalLine[];
  totalDebitPaise: number;
  totalCreditPaise: number;
  reversedEntryId?: string;
  createdBy: string;
  createdAt: string;
  postedAt?: string;
}

export interface GstConfiguration {
  id: string;
  businessState: string;
  outletState: string;
  gstin: string;
  defaultInterState: boolean;
  rates: Array<{ id: string; name: string; ratePercent: number; isExempt: boolean; isActive: boolean }>;
  updatedAt: string;
}

export type ExpenseStatus = 'draft' | 'submitted' | 'approved' | 'paid' | 'cancelled';

export interface ExpenseRecord {
  id: string;
  expenseNumber: string;
  category: string;
  expenseAccountId: string;
  expenseDate: string;
  amountPaise: number;
  gstPaise: number;
  supplierId?: string;
  paymentMethod: PaymentMethod | 'bank';
  outletId: string;
  description: string;
  notes?: string;
  receiptRef?: string;
  status: ExpenseStatus;
  journalEntryId?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
}

export interface CashMovement {
  id: string;
  type: 'sale' | 'refund' | 'expense' | 'deposit' | 'withdrawal' | 'transfer';
  amountPaise: number; // positive inflow, negative outflow
  referenceId?: string;
  reason: string;
  createdAt: string;
}

export interface CashDrawerSession {
  id: string;
  outletId: string;
  cashierName: string;
  openingPaise: number;
  movements: CashMovement[];
  expectedPaise: number;
  actualPaise: number | null;
  variancePaise: number | null;
  varianceReason?: string;
  status: 'open' | 'closing' | 'closed' | 'reconciled';
  openedAt: string;
  closedAt?: string;
}

export interface BankStatementLine {
  id: string;
  date: string;
  reference: string;
  description: string;
  amountPaise: number;
  method: PaymentMethod | 'bank';
  matchedBatchId?: string;
  status: 'unmatched' | 'matched';
}

export interface SettlementBatch {
  id: string;
  method: PaymentMethod;
  settlementDate: string;
  reference: string;
  grossPaise: number;
  feePaise: number;
  netPaise: number;
  status: 'pending' | 'reconciled';
}

export interface ReceivableInvoice {
  id: string;
  invoiceNumber: string;
  orderId?: string;
  outletId?: string;
  customerId: string;
  customerName: string;
  totalPaise: number;
  paidPaise: number;
  dueDate: string;
  status: 'open' | 'partial' | 'paid' | 'void';
  notes?: string;
  createdAt: string;
}

export interface PayableBill {
  id: string;
  billNumber: string;
  supplierId: string;
  supplierName: string;
  totalPaise: number;
  paidPaise: number;
  dueDate: string;
  status: 'open' | 'partial' | 'paid';
  createdAt: string;
}
