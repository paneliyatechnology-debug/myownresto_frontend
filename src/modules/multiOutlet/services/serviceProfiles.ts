import type { InheritableSettings, OutletType } from '../types/multiOutlet';
import type { OrderType } from '../../../types/pos';

export const businessTypes: Record<OutletType, string> = {
  dine_in: 'Hotel / Restaurant',
  qsr: 'Quick service / Counter',
  food_truck: 'Food truck / Tempo',
  shop: 'Retail shop',
  cloud_kitchen: 'Cloud kitchen',
  cafe: 'Café with seating',
  bakery: 'Bakery',
  other: 'Other / Full service',
};

// Prioritize frequent tasks without removing secondary tools or saved preferences.
export const workflows = {
  dine_in: {
    shortcuts: ['tables', 'kds'], stock: 'recipes',
    reports: ['sales-register', 'item-sales-report', 'recipe-costing-report', 'daybook'],
  },
  cafe: {
    shortcuts: ['tables', 'crm', 'kds'], stock: 'recipes',
    reports: ['hourly-sales-report', 'item-sales-report', 'customer-sales-report', 'recipe-costing-report'],
  },
  qsr: {
    shortcuts: ['orders', 'kds'], stock: 'operations:adjust',
    reports: ['hourly-sales-report', 'item-sales-report', 'payment-mode-report', 'sales-summary'],
  },
  food_truck: {
    shortcuts: ['inventory', 'orders', 'kds'], stock: 'audit',
    reports: ['daybook', 'payment-mode-report', 'low-stock-alert', 'expense-category-report'],
  },
  shop: {
    shortcuts: ['menu', 'inventory'], stock: 'audit',
    reports: ['stock-summary', 'low-stock-alert', 'item-sales-report', 'bill-wise-profit'],
  },
  cloud_kitchen: {
    shortcuts: ['online_orders', 'kds'], stock: 'recipes',
    reports: ['sales-summary', 'recipe-costing-report', 'bill-wise-profit', 'hourly-sales-report'],
  },
  bakery: {
    shortcuts: ['kds', 'inventory'], stock: 'operations:wastage',
    reports: ['batch-expiry-report', 'wastage-report', 'item-sales-report', 'recipe-costing-report'],
  },
  other: {
    shortcuts: ['tables', 'orders', 'kds'], stock: 'ledger',
    reports: ['sales-register', 'sales-summary', 'payment-mode-report', 'daybook'],
  },
} as const;

export function offeredFor(item: { dineInAvailable?: boolean; takeawayAvailable?: boolean }, mode: OrderType) {
  if (mode === 'dine_in') return item.dineInAvailable !== false;
  if (mode === 'takeout') return item.takeawayAvailable !== false;
  return true;
}

export function serviceProfile(type: OutletType = 'dine_in', settings?: Partial<InheritableSettings> | null) {
  const tables = ['dine_in', 'cafe', 'other'].includes(type) && settings?.enableDineIn !== false;
  const kitchen = type !== 'shop';
  const pickupLabel = type === 'shop' ? 'Counter sale' : type === 'cloud_kitchen' ? 'Pickup' : 'Takeaway';
  const modes: OrderType[] = [];
  if (tables) modes.push('dine_in');
  if (settings?.enableTakeaway !== false) modes.push('takeout');
  if (settings?.enableDelivery !== false) modes.push('delivery');
  if (!modes.length) modes.push('takeout');
  const first = type === 'cloud_kitchen' && modes.includes('delivery') ? 'delivery' : modes[0];
  return { type, tables, kitchen, pickupLabel, modes, first, workflow: workflows[type] };
}
export type ServiceProfile = ReturnType<typeof serviceProfile>;
