import type { Icon } from '@phosphor-icons/react';
import {
  Bank,
  Buildings,
  ChartBar,
  ChefHat,
  ClipboardText,
  CloudCheck,
  Compass,
  FileText,
  ForkKnife,
  Gear,
  Package,
  QrCode,
  Receipt,
  ShieldCheck,
  SquaresFour,
  Storefront,
  TrendUp,
  Users,
  Wallet,
} from '@phosphor-icons/react';
import { canAccessRoute, type AppRouteId } from '../../routes/appRouter';
import type { SessionUser } from '../../api/client';

export interface TourStep {
  id: string;
  routeId?: AppRouteId;
  routePath?: string;
  section: string;
  title: string;
  summary: string;
  howItWorks: string[];
  targetSelector?: string;
  icon: Icon;
}

const ALL_TOUR_STEPS: TourStep[] = [
  {
    id: 'welcome',
    section: 'Getting Started',
    title: 'Welcome to MyOwnRestro',
    summary:
      'Your all-in-one restaurant workspace for POS billing, kitchen display, QR ordering, inventory, and GST accounting. Let us walk you through how everything works.',
    howItWorks: [
      'Use the left sidebar to switch between Operations, Setup, Business, and Administration.',
      'Your data works offline-first and syncs automatically to the cloud whenever connected.',
      'Click "Open Page" on any step below to jump directly into that screen while touring.',
    ],
    icon: Compass,
  },
  {
    id: 'sync-status',
    section: 'Workspace Controls',
    title: 'Offline Sync & Backup Drawer',
    summary:
      'Monitor your connection state, queued offline orders, and sync logs at a glance.',
    howItWorks: [
      'Click the Sync pill in the top header to inspect pending offline mutations or resolve conflicts.',
      'Use "Sync Now" to force an immediate upload/download sync with the server.',
      'Export or restore local JSON backups anytime without losing unsynced tickets.',
    ],
    targetSelector: '[data-tour="sync-status"]',
    icon: CloudCheck,
  },
  {
    id: 'outlet-switcher',
    section: 'Workspace Controls',
    title: 'Active Outlet Switcher',
    summary:
      'Switch between branches or outlets smoothly from the header.',
    howItWorks: [
      'Select your active outlet to scope menus, floor tables, orders, and reports.',
      'Each outlet keeps its own local cart and pricing overrides isolated.',
      'Multi-outlet owners can switch outlets in one click without logging out.',
    ],
    targetSelector: '[data-tour="outlet-switcher"]',
    icon: Storefront,
  },
  {
    id: 'home',
    routeId: 'home',
    routePath: '/home',
    section: 'Operations',
    title: 'Outlet Overview Dashboard',
    summary:
      'Your daily command center showing live sales, order counts, pending collections, and top-selling dishes.',
    howItWorks: [
      'Review Today’s Sales, Today’s Orders, Active / To Collect balance, and Average Order Value.',
      'Switch between 7, 14, or 30 days on the chart and toggle Sales, Orders, or Avg Ticket.',
      'Monitor active Running Orders and jump straight into Billing POS with one click.',
    ],
    targetSelector: '[data-tour="nav-home"]',
    icon: ChartBar,
  },
  {
    id: 'pos',
    routeId: 'pos',
    routePath: '/pos',
    section: 'Operations',
    title: 'Billing POS Workspace',
    summary:
      'Create fast dine-in, takeaway, and delivery bills with offline resilience and instant KOT printing.',
    howItWorks: [
      'Use Dine-In, Takeaway, or Delivery modes at the top of POS.',
      'Tap menu dishes to customize variants, add-ons, or cooking notes.',
      'Send KOT to the kitchen or settle the bill from the right-hand register.',
    ],
    targetSelector: '[data-tour="nav-pos"]',
    icon: Receipt,
  },
  {
    id: 'pos-order-setup',
    routeId: 'pos',
    routePath: '/pos',
    section: 'Billing POS Controls',
    title: 'Order Mode & Table Selector',
    summary:
      'Pick Dine-In, Takeaway, or Delivery and assign an available or running table.',
    howItWorks: [
      'Switch order type between Dine-In, Takeaway, and Delivery.',
      'Choose a free table from the dropdown or open the visual Floor Grid.',
      'Click any running table on the floor to reopen it and add more items.',
    ],
    targetSelector: '[data-tour="pos-order-setup"]',
    icon: SquaresFour,
  },
  {
    id: 'pos-menu-grid',
    routeId: 'pos',
    routePath: '/pos',
    section: 'Billing POS Controls',
    title: 'Menu Search, Categories & Dishes',
    summary:
      'Search dishes by name or barcode, filter by category, or add custom items.',
    howItWorks: [
      'Press F2 (or /) anytime to jump straight to dish search.',
      'Tap a dish to add 1 unit or select portion variants and add-ons.',
      'Use "+ Custom Item" to bill an off-menu item on the spot.',
    ],
    targetSelector: '[data-tour="pos-menu-grid"]',
    icon: ForkKnife,
  },
  {
    id: 'pos-ticket-register',
    routeId: 'pos',
    routePath: '/pos',
    section: 'Billing POS Controls',
    title: 'Live Bill, Send KOT & Settle',
    summary:
      'Review items, attach loyalty customers or coupons, fire KOTs, and collect payments.',
    howItWorks: [
      'Click "Send KOT" (F8) to route only new/unsent items to Kitchen Display.',
      'Click "Hold" to park an order and switch to another guest without losing items.',
      'Click "Settle" (F9) to accept Cash, UPI QR, Card, Credit, or Split payments.',
    ],
    targetSelector: '[data-tour="pos-ticket-register"]',
    icon: Receipt,
  },
  {
    id: 'orders',
    routeId: 'orders',
    routePath: '/orders',
    section: 'Operations',
    title: 'Orders & End-of-Day (EOD)',
    summary:
      'Track every active and settled bill, collect pending cash, reprint receipts, and handle refunds.',
    howItWorks: [
      'Filter by All, Payment Due, or Settled orders and search by order number.',
      'Use "Collect Cash" on unpaid bills, view "Cash History" for change tracking, or "Split Preview" for group bills.',
      'Print duplicate bills, transfer dine-in items across tables, or void/refund orders with audit reasons.',
    ],
    targetSelector: '[data-tour="nav-orders"]',
    icon: ClipboardText,
  },
  {
    id: 'kds',
    routeId: 'kds',
    routePath: '/kds',
    section: 'Operations',
    title: 'Kitchen Display System (KDS)',
    summary:
      'Real-time digital kitchen tickets organized by station so chefs never miss a modifier or order.',
    howItWorks: [
      'View incoming KOTs from POS, dine-in tables, and QR menus with live elapsed timers.',
      'Filter by kitchen station (Main, Tandoor, Bar) and move tickets from Preparing to Ready & Served.',
      'Print physical kitchen tickets whenever needed for backup.',
    ],
    targetSelector: '[data-tour="nav-kds"]',
    icon: ChefHat,
  },
  {
    id: 'online_orders',
    routeId: 'online_orders',
    routePath: '/online-orders',
    section: 'Operations',
    title: 'Online Ordering & Table QR Menus',
    summary:
      'Publish your contactless QR menu, generate per-table QR codes, and manage incoming guest orders.',
    howItWorks: [
      'Configure Dine-In, Takeaway, Pickup, and Delivery rules under "Menu & Online Settings".',
      'Generate individual or bulk QR codes per table and print ready-to-place QR tent sheets.',
      'Accept, prepare, and complete incoming customer orders with live status tracking.',
    ],
    targetSelector: '[data-tour="nav-online_orders"]',
    icon: QrCode,
  },
  {
    id: 'menu',
    routeId: 'menu',
    routePath: '/menu',
    section: 'Restaurant Setup',
    title: 'Menu & Items Catalog',
    summary:
      'Build and organize your restaurant menu with categories, dietary tags, variants, add-ons, and GST rules.',
    howItWorks: [
      'Create categories and add dishes with Veg/Non-Veg/Egg indicators, GST %, and kitchen stations.',
      'Configure portion variants (Half/Full), modifier add-on groups, and Happy Hour promo pricing.',
      'Use Bulk Import or the Menu Card Scanner drawer to digitize printed menus quickly.',
    ],
    targetSelector: '[data-tour="nav-menu"]',
    icon: ForkKnife,
  },
  {
    id: 'tables',
    routeId: 'tables',
    routePath: '/tables',
    section: 'Restaurant Setup',
    title: 'Tables & Floor Layout',
    summary:
      'Design floor sections and dining tables that sync straight into your Billing POS.',
    howItWorks: [
      'Create floor areas such as Main Dining, Patio, Rooftop, or VIP Lounge.',
      'Add tables with codes, names, and seating capacities under each area.',
      'Added tables appear immediately in Billing POS and Online Table QR setup.',
    ],
    targetSelector: '[data-tour="nav-tables"]',
    icon: SquaresFour,
  },
  {
    id: 'inventory',
    routeId: 'inventory',
    routePath: '/inventory',
    section: 'Restaurant Setup',
    title: 'Inventory, Recipes & Shifts',
    summary:
      'Track raw ingredients, link dish recipes for automatic stock deduction, and run physical audits.',
    howItWorks: [
      'Add raw ingredients with units and low-stock thresholds.',
      'Map dish recipes (BOM) so every billed dish automatically deducts ingredient stock.',
      'Record purchase orders from suppliers, log wastage, and complete stock audits.',
    ],
    targetSelector: '[data-tour="nav-inventory"]',
    icon: Package,
  },
  {
    id: 'crm',
    routeId: 'crm',
    routePath: '/crm',
    section: 'Restaurant Setup',
    title: 'CRM, Loyalty & Coupons',
    summary:
      'Reward repeat guests with loyalty points, wallet credits, targeted campaigns, and promo codes.',
    howItWorks: [
      'Manage customer profiles, visit history, and lifetime spend segments.',
      'Configure MyOwnRestro Rewards point earn/redeem rules and customer tiers.',
      'Create percentage or flat discount coupons usable at POS and QR checkout.',
    ],
    targetSelector: '[data-tour="nav-crm"]',
    icon: Users,
  },
  {
    id: 'accounting',
    routeId: 'accounting',
    routePath: '/accounting',
    section: 'Business',
    title: 'Accounting & GST Ledger',
    summary:
      'Automated double-entry bookkeeping, cash drawer sessions, receivables, and GST export reports.',
    howItWorks: [
      'POS sales and refunds post balanced revenue and GST entries automatically.',
      'Open and close daily cash drawer shifts with variance tracking.',
      'Export GST-ready CSV statements and manage accounts receivable/payable.',
    ],
    targetSelector: '[data-tour="nav-accounting"]',
    icon: Bank,
  },
  {
    id: 'reports',
    routeId: 'reports',
    routePath: '/reports',
    section: 'Business',
    title: 'Business Reports & Analytics',
    summary:
      'Deep-dive into daily sales, item margins, payment splits, tax totals, and staff performance.',
    howItWorks: [
      'Select date ranges and channels to compare revenue and tax breakdowns.',
      'Pin frequently used reports for quick daily EOD reviews.',
      'Export formatted reports or print summaries directly.',
    ],
    targetSelector: '[data-tour="nav-reports"]',
    icon: FileText,
  },
  {
    id: 'expenses',
    routeId: 'expenses',
    routePath: '/expenses',
    section: 'Business',
    title: 'Expenses & Petty Cash',
    summary:
      'Record daily outlet expenses and cash payouts to keep net profit and cash drawer totals accurate.',
    howItWorks: [
      'Log utility bills, vendor cash purchases, and daily operational expenses.',
      'Categorize payouts and attach notes for monthly accounting reconciliation.',
      'Track total cash outflow alongside sales collections.',
    ],
    targetSelector: '[data-tour="nav-expenses"]',
    icon: Wallet,
  },
  {
    id: 'multi_outlet',
    routeId: 'multi_outlet',
    routePath: '/multi-outlet',
    section: 'Business',
    title: 'Multi-Outlet HQ',
    summary:
      'Manage brands, outlet overrides, central menus, terminals, and inter-branch stock transfers.',
    howItWorks: [
      'Control central menu inheritance and per-outlet price or availability overrides.',
      'Approve and track stock transfers across branches.',
      'View consolidated performance across every outlet in one place.',
    ],
    targetSelector: '[data-tour="nav-multi_outlet"]',
    icon: Buildings,
  },
  {
    id: 'growth',
    routeId: 'growth',
    routePath: '/growth',
    section: 'Growth',
    title: 'Channels & Subscription Plan',
    summary:
      'Manage your MyOwnRestro subscription plan and connect ordering growth channels.',
    howItWorks: [
      'Review your active plan tier (Free, Pro, Enterprise) and billing cycle.',
      'Upgrade or manage plan subscriptions from one place.',
      'Configure external ordering integrations and growth settings.',
    ],
    targetSelector: '[data-tour="nav-growth"]',
    icon: TrendUp,
  },
  {
    id: 'settings',
    routeId: 'settings',
    routePath: '/settings',
    section: 'Administration',
    title: 'Outlets & Settings',
    summary:
      'Configure outlet profile, GSTIN, Razorpay payment keys, receipt header, and offline data.',
    howItWorks: [
      'Update outlet name, address, phone, and GST details printed on customer bills.',
      'Configure payment gateway settings and thermal receipt preferences.',
      'Access offline database diagnostics and backup tools.',
    ],
    targetSelector: '[data-tour="nav-settings"]',
    icon: Gear,
  },
  {
    id: 'staff',
    routeId: 'staff',
    routePath: '/staff',
    section: 'Administration',
    title: 'Staff Management',
    summary:
      'Add captains, cashiers, kitchen staff, and managers with dedicated PIN logins.',
    howItWorks: [
      'Create team members with their phone number, role, and 4–6 digit POS PIN.',
      'Assign staff to specific outlets and activate or deactivate access instantly.',
      'Keep accountability on every KOT, discount, void, and cash handover.',
    ],
    targetSelector: '[data-tour="nav-staff"]',
    icon: Users,
  },
  {
    id: 'roles',
    routeId: 'roles',
    routePath: '/roles',
    section: 'Administration',
    title: 'Roles & Permissions',
    summary:
      'Control exactly which modules and actions each staff role can view or modify.',
    howItWorks: [
      'Review built-in roles (Owner, Manager, Cashier, Waiter, Kitchen) or customize access.',
      'Toggle route visibility and action permissions per role.',
      'Permission changes sync immediately across connected staff devices.',
    ],
    targetSelector: '[data-tour="nav-roles"]',
    icon: ShieldCheck,
  },
];

const TOUR_STORAGE_PREFIX = 'myownrestro_tour_done_v1';
const DEVICE_FALLBACK_KEY = 'rasoios_device_id_v1';

export function getTourStepsForUser(user: SessionUser): TourStep[] {
  return ALL_TOUR_STEPS.filter((step) => !step.routeId || canAccessRoute(step.routeId, user));
}

function resolveTourKey(userId: string, deviceId?: string): string {
  let resolvedDevice = deviceId;
  if (!resolvedDevice && typeof localStorage !== 'undefined') {
    resolvedDevice = localStorage.getItem(DEVICE_FALLBACK_KEY) || 'browser';
  }
  return `${TOUR_STORAGE_PREFIX}:${userId}:${resolvedDevice || 'browser'}`;
}

export function shouldAutoStartTour(userId: string, deviceId?: string): boolean {
  if (typeof localStorage === 'undefined' || !userId) return false;
  try {
    return localStorage.getItem(resolveTourKey(userId, deviceId)) !== '1';
  } catch {
    return false;
  }
}

export function markTourCompleted(userId: string, deviceId?: string): void {
  if (typeof localStorage === 'undefined' || !userId) return;
  try {
    localStorage.setItem(resolveTourKey(userId, deviceId), '1');
  } catch {
    /* Ignore unavailable storage */
  }
}

export function resetTourCompletion(userId: string, deviceId?: string): void {
  if (typeof localStorage === 'undefined' || !userId) return;
  try {
    localStorage.removeItem(resolveTourKey(userId, deviceId));
  } catch {
    /* Ignore unavailable storage */
  }
}
