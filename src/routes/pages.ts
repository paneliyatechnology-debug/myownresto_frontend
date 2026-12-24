import { lazy, type ComponentType } from 'react';
import { PageUnavailable } from '../components/PageLoading';
import type { AppRouteId } from './appRouter';

// Use the same import promise for the initial route and the component that renders it.
function lazyPage<P extends object>(load: () => Promise<ComponentType<P>>) {
  let pending: Promise<ComponentType<P>> | undefined;
  const preload = () => pending ??= load();
  const page = lazy<ComponentType<P>>(async () => {
    try {
      return { default: await preload() };
    } catch {
      return { default: PageUnavailable };
    }
  });
  return Object.assign(page, { preload });
}

const CustomerOrderTrackingPage = lazyPage(() => import('../modules/onlineOrdering/pages/CustomerOrderTrackingPage').then(m => m.CustomerOrderTrackingPage));
const PublicMenuPage = lazyPage(() => import('../modules/onlineOrdering/pages/PublicMenuPage').then(m => m.PublicMenuPage));
const AccountingPage = lazyPage(() => import('../pages/AccountingPage').then(m => m.AccountingPage));
const BookingsPage=lazyPage<{embedded?:boolean}>(()=>import('../pages/BookingsPage').then(m=>m.BookingsPage));
const KioskPage=lazyPage(()=>import('../pages/DeviceTools').then(m=>m.KioskPage));
const CloudPage=lazyPage(()=>import('../pages/DeviceTools').then(m=>m.CloudPage));
const ChannelsGrowthPage = lazyPage<{features?:string[]}> (() => import('../pages/ChannelsGrowthPage').then(m => m.ChannelsGrowthPage));
const SubscriptionPage = lazyPage(() => import('../pages/SubscriptionPanel').then(m => m.SubscriptionPage));
const CrmReportsPage = lazyPage(() => import('../pages/CrmReportsPage').then(m => m.CrmReportsPage));
const ExpensesPage = lazyPage(() => import('../pages/ExpensesPage').then(m => m.ExpensesPage));
const InventoryPage = lazyPage(() => import('../pages/InventoryPage').then(m => m.InventoryPage));
const KdsPage = lazyPage(() => import('../pages/KdsPage').then(m => m.KdsPage));
const HomePage = lazyPage(() => import('../pages/HomePage').then(m => m.HomePage));
const SignupPage = lazyPage(() => import('../pages/SignupPage').then(m => m.SignupPage));
const LoginPage = lazyPage(() => import('../pages/LoginPage').then(m => m.LoginPage));
const PublicHomePage = lazyPage(() => import('../pages/PublicHomePage').then(m => m.PublicHomePage));
const MenuAdminPage = lazyPage(() => import('../pages/MenuAdminPage').then(m => m.MenuAdminPage));
const MultiOutletPage = lazyPage(() => import('../pages/MultiOutletPage').then(m => m.MultiOutletPage));
const OnlineOrdersAdminPage = lazyPage(() => import('../pages/OnlineOrdersAdminPage').then(m => m.OnlineOrdersAdminPage));
const OrdersPage = lazyPage(() => import('../pages/OrdersPage').then(m => m.OrdersPage));
const PosBillingPage = lazyPage(() => import('../pages/PosBillingPage').then(m => m.PosBillingPage));
const ReportsPage = lazyPage(() => import('../pages/ReportsPage').then(m => m.ReportsPage));
const SettingsPage = lazyPage(() => import('../pages/SettingsPage').then(m => m.SettingsPage));
const RolesPermissionsPage = lazyPage(() => import('../pages/RolesPermissionsPage').then(m => m.RolesPermissionsPage));
const TablesAdminPage = lazyPage(() => import('../pages/TablesAdminPage').then(m => m.TablesAdminPage));

export const pages = {
  CustomerOrderTrackingPage,
  PublicMenuPage,
  AccountingPage,
  BookingsPage,KioskPage,CloudPage,
  ChannelsGrowthPage,
  SubscriptionPage,
  CrmReportsPage,
  ExpensesPage,
  InventoryPage,
  KdsPage,
  HomePage,
  LoginPage,
  SignupPage,
  PublicHomePage,
  MenuAdminPage,
  MultiOutletPage,
  OnlineOrdersAdminPage,
  OrdersPage,
  PosBillingPage,
  ReportsPage,
  SettingsPage,
  RolesPermissionsPage,
  TablesAdminPage,
};

const staffPages = {
  home: HomePage,
  pos: PosBillingPage,
  orders: OrdersPage,
  online_orders: OnlineOrdersAdminPage,
  kds: KdsPage,
  menu: MenuAdminPage,
  tables: TablesAdminPage,
  inventory: InventoryPage,
  crm: CrmReportsPage,
  accounting: AccountingPage,
  reports: ReportsPage,
  expenses: ExpensesPage,
  multi_outlet: MultiOutletPage,
  bookings:BookingsPage,kiosk:KioskPage,cloud_backup:CloudPage,
  growth: ChannelsGrowthPage,
  subscription: SubscriptionPage,
  settings: SettingsPage,
  staff: SettingsPage,
  roles: RolesPermissionsPage,
} satisfies Record<AppRouteId, { preload: () => Promise<unknown> }>;

export function preloadPage(id: AppRouteId) {
  void staffPages[id].preload().catch(() => {
    // The page renders the recovery action if loading fails.
  });
}
