import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { Account, FinancialPeriod, GstConfiguration } from '../types/accounting';

export const DEFAULT_ACCOUNTS: Omit<Account, 'createdAt'>[] = [
  // Assets
  { id: 'acc-1001', code: '1001', name: 'Cash in Hand', category: 'asset', subType: 'current_asset', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1002', code: '1002', name: 'Cash Drawer', category: 'asset', subType: 'current_asset', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1010', code: '1010', name: 'Bank Account', category: 'asset', subType: 'current_asset', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1020', code: '1020', name: 'UPI Clearing', category: 'asset', subType: 'clearing', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1021', code: '1021', name: 'Card Clearing', category: 'asset', subType: 'clearing', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1100', code: '1100', name: 'Accounts Receivable', category: 'asset', subType: 'receivable', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1200', code: '1200', name: 'Inventory Asset', category: 'asset', subType: 'inventory', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-1300', code: '1300', name: 'Input GST Credit', category: 'asset', subType: 'tax_credit', openingBalancePaise: 0, isSystem: true, isActive: true },

  // Liabilities
  { id: 'acc-2001', code: '2001', name: 'Accounts Payable', category: 'liability', subType: 'payable', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-2100', code: '2100', name: 'Customer Wallet Liability', category: 'liability', subType: 'current_liability', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-2201', code: '2201', name: 'Output CGST Payable', category: 'liability', subType: 'tax_payable', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-2202', code: '2202', name: 'Output SGST Payable', category: 'liability', subType: 'tax_payable', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-2203', code: '2203', name: 'Output IGST Payable', category: 'liability', subType: 'tax_payable', openingBalancePaise: 0, isSystem: true, isActive: true },

  // Equity
  { id: 'acc-3001', code: '3001', name: 'Owner Capital', category: 'equity', subType: 'equity', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-3002', code: '3002', name: 'Retained Earnings', category: 'equity', subType: 'equity', openingBalancePaise: 0, isSystem: true, isActive: true },

  // Income
  { id: 'acc-4001', code: '4001', name: 'Food & Beverage Sales', category: 'income', subType: 'revenue', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-4003', code: '4003', name: 'Delivery Revenue', category: 'income', subType: 'revenue', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-4004', code: '4004', name: 'Service Charge Income', category: 'income', subType: 'revenue', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-4090', code: '4090', name: 'Sales Discounts (Contra)', category: 'income', subType: 'contra_revenue', openingBalancePaise: 0, isSystem: true, isActive: true },

  // Expenses
  { id: 'acc-5001', code: '5001', name: 'Cost of Goods Sold (COGS)', category: 'expense', subType: 'cogs', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-5100', code: '5100', name: 'Rent Expense', category: 'expense', subType: 'operating', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-5101', code: '5101', name: 'Utilities & Gas', category: 'expense', subType: 'operating', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-5102', code: '5102', name: 'Packaging Expense', category: 'expense', subType: 'operating', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-5103', code: '5103', name: 'Payment Gateway Charges', category: 'expense', subType: 'operating', openingBalancePaise: 0, isSystem: true, isActive: true },
  { id: 'acc-5999', code: '5999', name: 'Miscellaneous Expenses', category: 'expense', subType: 'operating', openingBalancePaise: 0, isSystem: true, isActive: true },
];

export async function ensureAccountingDefaults(db: PosLocalDatabase = localDb): Promise<void> {
  await db.isReady();
  const now = new Date().toISOString();

  const existingAccounts = await db.accAccounts.toArray();
  const byCode = new Map(existingAccounts.map((a) => [a.code, a]));
  const toInsert: Account[] = [];

  for (const def of DEFAULT_ACCOUNTS) {
    const existing = byCode.get(def.code);
    if (!existing) {
      toInsert.push({ ...def, createdAt: now });
    } else if (existing.id !== def.id) {
      // Repair accounts hydrated with backend UUIDs back to canonical acc-XXXX IDs without violating &code
      await db.accAccounts.delete(existing.id);
      toInsert.push({
        ...existing,
        id: def.id,
        category: def.category,
        subType: def.subType,
      });
    }
  }

  if (toInsert.length > 0) {
    await db.accAccounts.bulkPut(toInsert);
  }

  if ((await db.accPeriods.count()) === 0) {
    const year = new Date().getFullYear();
    const period: FinancialPeriod = {
      id: `fy-${year}`,
      name: `FY ${year}-${year + 1}`,
      fiscalYear: `${year}-${year + 1}`,
      startDate: `${year}-01-01`,
      endDate: `${year + 1}-12-31`,
      status: 'open',
    };
    await db.accPeriods.put(period);
  }

  if ((await db.accGstConfigs.count()) === 0) {
    const gst: GstConfiguration = {
      id: 'gst-default',
      businessState: 'Karnataka',
      outletState: 'Karnataka',
      gstin: '27AABCS1429B1ZB',
      defaultInterState: false,
      rates: [
        { id: 'tax-0', name: 'Exempt (0%)', ratePercent: 0, isExempt: true, isActive: true },
        { id: 'tax-5', name: 'Restaurant GST 5%', ratePercent: 5, isExempt: false, isActive: true },
        { id: 'tax-12', name: 'GST 12%', ratePercent: 12, isExempt: false, isActive: true },
        { id: 'tax-18', name: 'GST 18%', ratePercent: 18, isExempt: false, isActive: true },
        { id: 'tax-28', name: 'GST 28%', ratePercent: 28, isExempt: false, isActive: true },
      ],
      updatedAt: now,
    };
    await db.accGstConfigs.put(gst);
  }
}

export async function deleteAccountSafe(
  accountId: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  const acc = await db.accAccounts.get(accountId);
  if (!acc) throw new Error('Account not found');
  if (acc.isSystem) throw new Error('System accounts cannot be deleted');

  const journals = await db.accJournals.toArray();
  const used = journals.some((j) => j.lines.some((l) => l.accountId === accountId));
  if (used) {
    throw new Error('Cannot delete account that has posted journal transactions');
  }
  await db.accAccounts.delete(accountId);
}
