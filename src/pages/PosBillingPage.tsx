import { registerKey } from '../components/CustomerDisplay';
import type { PosQr } from '../components/PaymentModal';
import { fetchCatalog } from '../api/menu';
import { submitSharedSettlement } from '../services/sharedSettlement';
import { RegisterFeed } from '../services/realtime/registerFeed';
import { manualHold, registerBills, obsoleteHolds, planTableSwitch } from '../modules/pos/tableSwitch';
import {pollVisible} from '../api/poll';
import {usePlanFeature} from '../PlanFeatures';
import { offeredFor, serviceProfile } from '../modules/multiOutlet/services/serviceProfiles';
import type { OutletType } from '../modules/multiOutlet/types/multiOutlet';
import {
  Columns, ForkKnife, Moped, SidebarSimple,
  SquaresFour as LayoutGrid,
  ShoppingBag,
  PlayCircle,
  ArrowsClockwise as RefreshCw,
  MagnifyingGlass as Search,
  X,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { toast as sonnerToast } from 'sonner';
import { activeOutletId, apiAction, apiFetch, backendUrl, formatRupees, getSessionUser, socketAuth, getToken } from '../api/client';
import {
  addItemsToCollaborativeOrder,
  editCollaborativeOrderItem,
  fetchCollaborativeOrder,
  fetchLiveTables,
  mapServerItemsToCartLines,
  markCollaborativeOrderBilled,
  openOrJoinTableOrder,
  removeCollaborativeOrderItem,
  requestCollaborativeOrderVoid,
  sendCollaborativeKot,
  type PaymentUpdate,
  type CollaborativeOrderSnapshot,
  type ServerOrderActivity,
} from '../services/realtime/collaborativeOrdersService';
import { connectOrdersSocket } from '../services/realtime/ordersSocket';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { ItemCustomizeModal } from '../components/ItemCustomizeModal';
import { PaymentModal, type PaymentSettleOptions } from '../components/PaymentModal';
import { resolveOutletBrand } from '../components/ReceiptSlip';
import { ToastContainer, ToastItem } from '../components/ToastContainer';
import { calculateBill } from '../services/billing';
import { serverPrinters, submitBill } from '../services/directPrint';
import { loadProfile, thermal } from '../utils/printerProfiles';
import { buildEscPosReceiptPayload, isWebSerialSupported, printViaAuthorizedWebSerial } from '../utils/thermalPrint';
import { PosFloorGrid } from '../modules/pos/components/PosFloorGrid';
import { PosMenuGrid } from '../modules/pos/components/PosMenuGrid';
import { PosTicketRegister } from '../modules/pos/components/PosTicketRegister';
import { createLocalKotTicket } from '../services/offline/localKotRepository';
import {
  cacheCustomer,
  loadMenuCache,
  loadTableCache,
  saveMenuCache,
  saveTableCache,
  updateLocalTableStatus,
} from '../services/offline/localMenuRepository';
import {
  createLocalOrder,
  deleteHeldOrderLocal,
  getHeldOrdersLocal,
  saveHeldOrderLocal,
  updateLocalOrder,
} from '../services/offline/localOrderRepository';
import { billCustomer } from '../services/offline/billCustomer';
import { recordLocalPayments } from '../services/offline/localPaymentRepository';
import { localDb } from '../services/offline/localDatabase';
import { syncEngine } from '../services/offline/offlineRuntime';
import { getOutletInventoryPolicy } from '../modules/inventory/repositories/inventoryRepository';
import { consumeInventoryForOrder } from '../modules/inventory/services/posInventoryService';
import { resolveEffectiveMenuForOutlet } from '../modules/multiOutlet/services/menuInheritanceService';
import {
  getActiveBrand,
  getActiveOrganization,
  getActiveOutlet,
  resolveEffectiveSettings,
} from '../modules/multiOutlet/services/scopeService';
import type { InheritableSettings } from '../modules/multiOutlet/types/multiOutlet';
import type { PosSelectedCustomerState } from '../modules/crm/components/PosCustomerBar';
import { recordCouponUsage, validateCoupon } from '../modules/crm/services/couponService';
import { qualifyAndRewardReferral } from '../modules/crm/services/crmAnalyticsService';
import {
  earnPointsForOrder,
  evaluateCustomerTier,
  redeemPointsForOrder,
} from '../modules/crm/services/loyaltyService';
import { createOrUpdateCustomer, searchCustomers } from '../modules/crm/repositories/crmRepository';
import { debitWalletForOrder, recordWalletTransaction } from '../modules/crm/services/walletService';
import { postPosSaleJournal } from '../modules/accounting/services/posAccountingService';
import { createCreditReceivableForOrder } from '../modules/accounting/services/cashAndReconService';
import {
  AreaInfo,
  CartLine,
  Category,
  HeldOrder,
  MenuItem,
  OrderType,
  PaymentSplitEntry,
  TableInfo,
} from '../types/pos';

const ACTIVE_CART_KEY = 'rasoios_active_cart_v2';
const ACTIVE_ORDER_CTX_KEY = 'rasoios_active_order_ctx_v1';
const OPEN_POS_ORDER_KEY = 'rasoios_open_pos_order_id';

function readInitialOrderCtx(): {
  activeOrderId: string | null;
  activeOrderNumber: string;
  orderType: OrderType;
  selectedTableId: string;
} {
  try {
    const raw = localStorage.getItem(ACTIVE_ORDER_CTX_KEY);
    if (!raw) return { activeOrderId: null, activeOrderNumber: 'NEW-BILL', orderType: 'dine_in', selectedTableId: '' };
    const parsed = JSON.parse(raw);
    return {
      activeOrderId: typeof parsed.activeOrderId === 'string' ? parsed.activeOrderId : null,
      activeOrderNumber: typeof parsed.activeOrderNumber === 'string' ? parsed.activeOrderNumber : 'NEW-BILL',
      orderType: ['dine_in', 'takeout', 'delivery'].includes(parsed.orderType) ? parsed.orderType : 'dine_in',
      selectedTableId: typeof parsed.selectedTableId === 'string' ? parsed.selectedTableId : '',
    };
  } catch {
    return { activeOrderId: null, activeOrderNumber: 'NEW-BILL', orderType: 'dine_in', selectedTableId: '' };
  }
}

export function PosBillingPage({ isOnline, businessType }: { isOnline: boolean; businessType: OutletType }) {
  const initialCtx = useMemo(() => readInitialOrderCtx(), []);
  const [centerView, setCenterView] = useState<'menu' | 'floor'>('menu');
  const [ticketOpen, setTicketOpen] = useState(false);
  const closeTicket = useRef<HTMLButtonElement>(null);
  const orderShortcut = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!ticketOpen) return;
    closeTicket.current?.focus({ preventScroll: true });
    return () => orderShortcut.current?.focus({ preventScroll: true });
  }, [ticketOpen]);
  const [showMenu, setShowMenu] = useState(true);
  const [showOrder, setShowOrder] = useState(true);

  // The same order stays mounted when a tablet switches between sheet and split view.
  useEffect(() => {
    const split = window.matchMedia('(min-width: 960px)');
    const resetLayout = () => {
      setTicketOpen(false);
      setShowOrder(true);
      setShowMenu(true);
    };
    split.addEventListener('change', resetLayout);
    return () => split.removeEventListener('change', resetLayout);
  }, []);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<MenuItem[]>([]);
  const [areas, setAreas] = useState<AreaInfo[]>([]);
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [selectedCat, setSelectedCat] = useState<string>('all');
  const [selectedArea, setSelectedArea] = useState<string>('all');
  const [search, setSearch] = useState('');

  const [orderType, setOrderType] = useState<OrderType>(initialCtx.activeOrderId ? initialCtx.orderType : serviceProfile(businessType).first);
  const [selectedTableId, setSelectedTableId] = useState<string>(initialCtx.selectedTableId);
  const [guestCount, setGuestCount] = useState<number>(2);
  const [customerName, setCustomerName] = useState<string>('');
  const [customerPhone, setCustomerPhone] = useState<string>('');
  const [deliveryAddress, setDeliveryAddress] = useState<string>('');
  const [deliveryChargeRupees, setDeliveryChargeRupees] = useState<string>('');

  const [cart, setCart] = useState<CartLine[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(ACTIVE_CART_KEY) || '[]');
    } catch {
      return [];
    }
  });
  const [heldOrders, setHeldOrders] = useState<HeldOrder[]>([]);
  const manualCount = heldOrders.filter(manualHold).length;
  const heldRef = useRef(heldOrders);
  heldRef.current = heldOrders;

  const retireHolds = (closed: HeldOrder[]) => {
    if (!closed.length) return;
    const ids = closed.map(h => h.id);
    setHeldOrders(prev => prev.filter(h => !ids.includes(h.id)));
    void localDb.heldOrders.bulkDelete(ids).catch(() => toast('error', 'Could not clear closed table shortcuts.'));
  };

  const [discountType, setDiscountType] = useState<'percent' | 'flat'>('percent');
  const [discountInput, setDiscountInput] = useState<number>(0);
  const [serviceChargeRate, setServiceChargeRate] = useState<number>(0);
  const [useIgst, setUseIgst] = useState<boolean>(false);
  const [customItemOpen, setCustomItemOpen] = useState(false);
  const [customItemForm, setCustomItemForm] = useState({
    name: '',
    priceRupees: '',
    qty: '1',
    gstRate: '5',
    dietaryType: 'veg' as 'veg' | 'non_veg' | 'egg',
  });

  const [selectedCustomer, setSelectedCustomer] = useState<PosSelectedCustomerState | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [appliedCouponId, setAppliedCouponId] = useState<string | null>(null);
  const [appliedCouponDiscountPaise, setAppliedCouponDiscountPaise] = useState(0);
  const [couponError, setCouponError] = useState<string | null>(null);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);

  const [activeOrderId, setActiveOrderId] = useState<string | null>(initialCtx.activeOrderId);
  const [activeOrderNumber, setActiveOrderNumber] = useState<string>(initialCtx.activeOrderNumber);
  const [collabOrderId, setCollabOrderId] = useState<string | null>(null);
  const [collabVersion, setCollabVersion] = useState<number>(1);
  const [collabConnected, setCollabConnected] = useState<boolean>(false);
  const [activityCount, setActivityCount] = useState(0);
  const [collabActivities, setCollabActivities] = useState<ServerOrderActivity[]>([]);
  const [collabCancelStatus, setCollabCancelStatus] = useState<'none' | 'pending_approval' | 'approved' | 'rejected'>('none');
  const [voidModalOpen, setVoidModalOpen] = useState<boolean>(false);
  const [voidReasonText, setVoidReasonText] = useState<string>('');
  const [upiQrPayload, setUpiQrPayload] = useState<PosQr | null>(null);

  const loyaltyAllowed=usePlanFeature('loyalty');
  const couponsAllowed=usePlanFeature('adstudio');
  useEffect(()=>{
    if(!loyaltyAllowed){setSelectedCustomer(null);setPointsToRedeem(0)}
    if(!couponsAllowed){setCouponCode('');setAppliedCouponId(null);setAppliedCouponDiscountPaise(0)}
  },[loyaltyAllowed,couponsAllowed,selectedCustomer,pointsToRedeem,couponCode,appliedCouponId,appliedCouponDiscountPaise]);
  const sessionUser = getSessionUser();
  const userPermissions = sessionUser?.permissions || [];
  const canSettle = userPermissions.includes('settle_bill');
  const canGiveDiscount = userPermissions.includes('give_discount');
  const canVoidBill = userPermissions.includes('void_bill');
  const isCollabMode = isOnline && Boolean(getToken()) && orderType === 'dine_in';

  const collabOrderIdRef = useRef<string | null>(null);
  const collabVersionRef = useRef<number>(1);
  const [registerFeed] = useState(() => new RegisterFeed());
  const itemsRef = useRef<MenuItem[]>(items);
  const noteSyncTimersRef = useRef<Record<string, number>>({});
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const [customizingItem, setCustomizingItem] = useState<MenuItem | null>(null);
  const [paymentOpen, setPaymentOpen] = useState(false);
  const settlement = useRef<AbortController | null>(null);
  const wasDisconnected = useRef(false);
  const adjustmentsEdited = useRef(false);
  const currentGuest = (name = customerName, phone = customerPhone) => {
    const guest = billCustomer({customerName: selectedCustomer?.customer.name || name, customerPhone: selectedCustomer?.customer.phone || phone});
    if (!selectedCustomer && phone.trim() && !guest.customerPhone) throw new Error('Enter a 10-digit mobile number or leave it empty.');
    return guest;
  };
  const resetBillDetails = () => {
    adjustmentsEdited.current = false;
    setDeliveryAddress('');
    setDeliveryChargeRupees('');
    setCustomerName('');
    setCustomerPhone('');
    setDiscountType('percent');
    setDiscountInput(0);
    setServiceChargeRate(0);
    setUseIgst(false);
    setCouponCode('');
    setAppliedCouponId(null);
    setAppliedCouponDiscountPaise(0);
    setPointsToRedeem(0);
    setSelectedCustomer(null);
  };
  const reviewedVersion = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (paymentOpen && reviewedVersion.current !== undefined && reviewedVersion.current !== collabVersion) {
      setPaymentOpen(false);
      setUpiQrPayload(null);
      sonnerToast.info('Bill changed. Review the items and total, then reopen payment.');
    }
  }, [paymentOpen, collabVersion]);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [heldDrawerOpen, setHeldDrawerOpen] = useState(false);
  const switchingBill = useRef(false);
  const [switchingTable, setSwitchingTable] = useState(false);
  const pendingWrites = useRef(0);
  const billEpoch = useRef(0);
  const sendingKotRef = useRef(false);

  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [menuStale, setMenuStale] = useState(false);
  const [loadingMenu, setLoadingMenu] = useState(true);
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [outletSettings, setOutletSettings] = useState<InheritableSettings | null>(null);
  const [outOfStockItemIds, setOutOfStockItemIds] = useState<Set<string>>(new Set());
  const [strictStockPolicy, setStrictStockPolicy] = useState(false);

  const searchRef = useRef<HTMLInputElement>(null);

  const toast = (type: ToastItem['type'], message: string) => {
    if (type === 'success') sonnerToast.success(message);
    else if (type === 'error') sonnerToast.error(message);
    else sonnerToast.info(message);
  };

  useEffect(() => {
    localStorage.setItem(ACTIVE_CART_KEY, JSON.stringify(cart));
  }, [cart]);

  useEffect(() => {
    try {
      if (activeOrderId) {
        localStorage.setItem(
          ACTIVE_ORDER_CTX_KEY,
          JSON.stringify({ activeOrderId, activeOrderNumber, orderType, selectedTableId }),
        );
      } else {
        localStorage.removeItem(ACTIVE_ORDER_CTX_KEY);
      }
    } catch {
      /* ignore storage errors */
    }
  }, [activeOrderId, activeOrderNumber, orderType, selectedTableId]);

  const restoreCharges = (discountValue: unknown, discountType: unknown, rate: unknown, delivery: number = 0) => {
    setDiscountType(discountType === 'percent' ? 'percent' : 'flat');
    setDiscountInput((Number(discountValue) || 0) / (discountType === 'percent' ? 1 : 100));
    setServiceChargeRate(Number(rate) || 0);
    setDeliveryChargeRupees(delivery > 0 ? String(delivery / 100) : '');
  };

  const applyCollaborativeSnapshot = async (
    snap: CollaborativeOrderSnapshot,
    menuLookup: MenuItem[] = itemsRef.current,
  ) => {
    const epoch = billEpoch.current;
    return registerFeed.enqueue(async () => {
      if (epoch !== billEpoch.current) return;
      if (snap.order.id === collabOrderIdRef.current && snap.order.version < collabVersionRef.current) return;
      await mirrorSnapshot(snap, menuLookup, epoch);
    });
  };

  const mirrorSnapshot = async (snap: CollaborativeOrderSnapshot, menuLookup: MenuItem[], epoch: number) => {
    if (snap.order.id !== collabOrderIdRef.current) {
      adjustmentsEdited.current = false;
      if (collabOrderIdRef.current) {
        setSelectedCustomer(null);
        setCustomerName('');
        setCustomerPhone('');
      }
      restoreCharges(snap.order.discountValue, snap.order.discountType, snap.order.serviceChargeRate, snap.order.deliveryChargePaise);
    }
    const lines = mapServerItemsToCartLines(snap.items || [], menuLookup);
    const tblId = snap.order.tableId || '';
    const existingLocal = (await localDb.orders.get(snap.order.id)) ??
      await localDb.orders.where('serverOrderId').equals(snap.order.id).first();
    const mappedStatus = (
      snap.order.status === 'settled' || snap.order.status === 'void'
        ? snap.order.status
        : snap.order.status === 'billed'
        ? 'billed'
        : snap.order.status === 'kot_sent'
        ? 'kot_sent'
        : 'open'
    ) as 'open' | 'kot_sent' | 'billed' | 'settled' | 'void';

    if (existingLocal) {
      await localDb.orders
        .update(existingLocal.id, {
          items: lines,
          tableId: tblId || null,
          guestCount: snap.order.guestCount || 2,
          subtotalPaise: snap.order.subtotalPaise,
          discountPaise: snap.order.discountPaise,
          taxPaise: snap.order.gstPaise,
          serviceChargePaise: snap.order.serviceChargePaise,
          roundOffPaise: snap.order.roundOffPaise,
          totalPaise: snap.order.totalPaise,
          orderStatus: mappedStatus,
          serverOrderId: snap.order.id,
          serverOrderNumber: snap.order.orderNumber,
          syncStatus: 'synced',
        })
        .catch(() => undefined);
    } else if (lines.length && mappedStatus !== 'settled' && mappedStatus !== 'void') {
      // A newly opened table has no lines yet. Mirror it when the first item arrives.
      const mirrored = await createLocalOrder({
        localOrderId: snap.order.id,
        orderType: snap.order.orderType,
        tableId: tblId || null,
        guestCount: snap.order.guestCount || 2,
        items: lines,
        discountType: 'flat',
        discountValue: 0,
        orderStatus: mappedStatus as 'open' | 'kot_sent' | 'billed',
        enqueueSync: false,
      });
      await localDb.orders
        .update(mirrored.id, {
          serverOrderId: snap.order.id,
          serverOrderNumber: snap.order.orderNumber,
          syncStatus: 'synced',
        })
        .catch(() => undefined);
    }

    if (epoch !== billEpoch.current) return;
    setCart(lines);
    setCollabOrderId(snap.order.id);
    collabOrderIdRef.current = snap.order.id;
    setCollabVersion(snap.order.version);
    collabVersionRef.current = snap.order.version;
    setActivityCount(snap.activityCount ?? snap.activities?.length ?? 0);
    setCollabActivities(snap.activities || []);
    setCollabCancelStatus(snap.order.cancellationStatus || 'none');
    setActiveOrderId(existingLocal?.id ?? snap.order.id);
    setActiveOrderNumber(snap.order.orderNumber);
    setOrderType(snap.order.orderType || 'dine_in');
    if (tblId) {
      setSelectedTableId(tblId);
    }
    setGuestCount(snap.order.guestCount || 2);
    if (snap.table) {
      setTables((prev) =>
        prev.map((t) => (t.id === snap.table!.id ? { ...t, ...snap.table! } : t)),
      );
    }
  };

  const openCollaborativeTable = async (
    tblId: string,
    guests: number,
  ) => {
    pendingWrites.current++;
    try {
      const snap = await registerFeed.open({tableId:tblId},
        () => openOrJoinTableOrder(tblId, { guestCount: guests, outletId }), applyCollaborativeSnapshot);
      setCenterView('menu');
      const tblName = snap.table?.name || tables.find((t) => t.id === tblId)?.name || 'Table';
      toast('success', `Opened live order ${snap.order.orderNumber} · ${tblName}`);
      return true;
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Could not open table order');
      return false;
    } finally {
      pendingWrites.current--;
    }
  };

  const fetchAndJoinOrder = (orderId: string, menuLookup = itemsRef.current) =>
    registerFeed.open({orderId}, () => fetchCollaborativeOrder(orderId), async snap => {
      if (!['settled', 'void'].includes(snap.order.status)) {
        await applyCollaborativeSnapshot(snap, menuLookup);
      }
    });

  const readRunningOrder = async (orderOrServerId: string, menuLookup: MenuItem[]) => {
    try {
      if (isOnline && getToken()) {
        try {
          const snap = await fetchAndJoinOrder(orderOrServerId, menuLookup);
          if (snap && ['settled', 'void'].includes(snap.order.status)) {
            toast('info', 'This order is already closed.');
            return false;
          }
          if (snap) {
            setCenterView('menu');
            toast('success', `Opened live order ${snap.order.orderNumber}`);
            return true;
          }
        } catch {
          // Fall back to local/standard fetch when order is local-only or endpoint unavailable
        }
      }

      let localOrder = await localDb.orders.get(orderOrServerId);
      if (!localOrder) {
        localOrder = await localDb.orders
          .where('serverOrderId').equals(orderOrServerId)
          .first();
      }
      if (localOrder && !['settled', 'void'].includes(localOrder.orderStatus)) {
        const localItems = await localDb.orderItems.where('orderId').equals(localOrder.id).toArray();
        const menuMap = new Map(menuLookup.map((m) => [m.id, m]));
        let loadedCart: CartLine[] = localOrder.items?.length
          ? localOrder.items.map((line) => {
              const matchedRec = localItems.find(
                (it) => it.itemId === line.item.id && (it.variantId ?? null) === (line.variantName ?? null),
              );
              const sentQty =
                localOrder!.orderStatus === 'kot_sent' || localOrder!.orderStatus === 'billed'
                  ? Math.max(line.kotSentQty || 0, matchedRec?.status === 'kot_sent' ? line.quantity : 0)
                  : line.kotSentQty || 0;
              return { ...line, kotSentQty: sentQty };
            })
          : localItems.map((it) => ({
              lineId: it.id,
              item: menuMap.get(it.itemId) ?? {
                id: it.itemId,
                categoryId: '',
                name: it.itemNameSnapshot,
                basePricePaise: it.pricePaise,
                dietaryType: 'veg',
                gstRate: 5,
                gstMode: 'exclusive',
                kitchenStation: it.kitchenStation || 'main',
                isAvailable: true,
                variants: [],
                addons: [],
              },
              variantName: it.variantId || undefined,
              unitPricePaise: it.pricePaise,
              addons: it.modifiers || [],
              quantity: it.quantity,
              notes: it.notes || '',
              itemDiscountPaise: it.discountPaise || 0,
              kotSentQty:
                localOrder!.orderStatus === 'kot_sent' || localOrder!.orderStatus === 'billed'
                  ? it.quantity
                  : it.status === 'kot_sent'
                  ? it.quantity
                  : 0,
            }));
        setCart(loadedCart);
        setActiveOrderId(localOrder.id);
        setActiveOrderNumber(localOrder.serverOrderNumber || localOrder.orderNumber);
        setOrderType(localOrder.orderType);
        setSelectedTableId(localOrder.tableId || '');
        setGuestCount(localOrder.guestCount || 2);
        setCustomerName(localOrder.customerName || '');
        setCustomerPhone(localOrder.customerPhone || '');
        restoreCharges(localOrder.metadata?.discountValue, localOrder.metadata?.discountType, localOrder.metadata?.serviceChargeRate, localOrder.deliveryChargePaise);
        setDeliveryAddress(localOrder.deliveryAddress || '');
        setCenterView('menu');
        toast('success', `Opened running order ${localOrder.serverOrderNumber || localOrder.orderNumber}`);
        return true;
      }

      if (isOnline) {
        const serverOrders = await apiFetch<
          Array<{
            id: string;
            orderNumber: string;
            orderType: OrderType;
            tableId?: string | null;
            status: string;
            totalPaise: number;
            paidPaise: number;
            discountValue?: number;
            discountType?: string;
            deliveryChargePaise?: number;
            serviceChargeRate?: number;
            items?: Array<{
              itemDiscountPaise?: number;
              id: string;
              itemId: string;
              itemName: string;
              variantName?: string | null;
              kitchenStation: string;
              unitPricePaise: number;
              quantity: number;
              kotSentQty: number;
              gstRate: 0 | 5 | 12 | 18 | 28;
              gstMode: 'inclusive' | 'exclusive';
              notes?: string | null;
            }>;
          }>
        >(`/api/v1/orders?orderId=${encodeURIComponent(orderOrServerId)}&includeItems=true`);
        const srv = serverOrders.find((o) => o.id === orderOrServerId && !['settled', 'void'].includes(o.status));
        if (srv) {
          const menuMap = new Map(menuLookup.map((m) => [m.id, m]));
          const lines: CartLine[] = (srv.items || []).map((it) => ({
            lineId: it.id,
            item: menuMap.get(it.itemId) ?? {
              id: it.itemId,
              categoryId: '',
              name: it.itemName,
              basePricePaise: it.unitPricePaise,
              dietaryType: 'veg',
              gstRate: it.gstRate,
              gstMode: it.gstMode,
              kitchenStation: it.kitchenStation || 'main',
              isAvailable: true,
              variants: [],
              addons: [],
            },
            variantName: it.variantName || undefined,
            unitPricePaise: it.unitPricePaise,
            addons: [],
            quantity: it.quantity,
            notes: it.notes || '',
            itemDiscountPaise: it.itemDiscountPaise ?? 0,
            kotSentQty: it.kotSentQty ?? it.quantity,
          }));
          const mirrored = await createLocalOrder({
            localOrderId: srv.id,
            orderType: srv.orderType,
            tableId: srv.tableId ?? null,
            items: lines,
            discountType: srv.discountType === 'percent' ? 'percent' : 'flat',
            discountValue: srv.discountValue || 0,
            deliveryChargePaise: srv.deliveryChargePaise,
            serviceChargeRate: srv.serviceChargeRate,
            orderStatus: srv.status as 'open' | 'kot_sent' | 'billed',
            enqueueSync: false,
          });
          await localDb.orders.update(mirrored.id, {
            serverOrderId: srv.id,
            serverOrderNumber: srv.orderNumber,
            syncStatus: 'synced',
          });
          setCart(lines);
          setActiveOrderId(mirrored.id);
          restoreCharges(srv.discountValue, srv.discountType, srv.serviceChargeRate, srv.deliveryChargePaise);
          setActiveOrderNumber(srv.orderNumber);
          setOrderType(srv.orderType);
          setSelectedTableId(srv.tableId || '');
          setCenterView('menu');
          toast('success', `Opened running order ${srv.orderNumber}`);
          return true;
        }
      }
    } catch {
      /* fall through */
    }
    toast('info', 'Could not open this running order');
    return false;
  };

  const loadRunningOrder = async (orderOrServerId: string, menuLookup: MenuItem[] = items) => {
    pendingWrites.current++;
    try {
      return await readRunningOrder(orderOrServerId, menuLookup);
    } finally {
      pendingWrites.current--;
    }
  };

  useEffect(() => {
    const unsub = syncEngine.subscribe((sum) => {
      setPendingSyncCount(sum.queuedOps + sum.failedOps);
    });
    return unsub;
  }, []);

  const outletId = activeOutletId() || 'default-outlet';
  useEffect(() => () => settlement.current?.abort(), [outletId]);

  const profile = useMemo(() => serviceProfile(businessType, outletSettings), [businessType, outletSettings]);
  // Preserve open bills, including dining orders started before a profile change.
  const kitchenEnabled = profile.kitchen || orderType === 'dine_in' || cart.some(line => line.kotSentQty > 0);
  const hasTables = profile.tables || (orderType === 'dine_in' && Boolean(activeOrderId || collabOrderId || cart.length));
  // Start fresh table-service bills at the floor. Never interrupt a restored ticket or a search.
  const openedFloor = useRef(false);
  useEffect(() => {
    if (loadingMenu || openedFloor.current || !profile.tables || !tables.length) return;
    openedFloor.current = true;
    if (!selectedTableId && !activeOrderId && !collabOrderId && !cart.length && !search && orderType === 'dine_in') {
      setCenterView('floor');
    }
  }, [loadingMenu, profile.tables, tables.length, selectedTableId, activeOrderId, collabOrderId, cart.length, search, orderType]);
  const previousType = useRef(businessType);
  useEffect(() => {
    const changed = previousType.current !== businessType;
    previousType.current = businessType;
    if (activeOrderId || collabOrderId || cart.length) return;
    if (!profile.modes.includes(orderType) || changed) {
      setOrderType(profile.first);
      setSelectedTableId('');
      setCenterView(profile.first === 'dine_in' && tables.length ? 'floor' : 'menu');
    }
  }, [profile, businessType, activeOrderId, collabOrderId, orderType, cart.length, tables.length]);

  const favoritesKey = `myownresto.favorites.${sessionUser?.id}.${outletId}`;
  const [favorites, setFavorites] = useState<Set<string>>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(favoritesKey) ?? '[]');
      return new Set(Array.isArray(saved) ? saved.filter((id) => typeof id === 'string') : []);
    } catch {
      return new Set();
    }
  });

  const toggleFavorite = (id: string) => {
    const next = new Set(favorites);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setFavorites(next);
    if (selectedCat === 'favorites' && !items.some((dish) => next.has(dish.id))) {
      setSelectedCat('all');
    }
    try {
      localStorage.setItem(favoritesKey, JSON.stringify([...next]));
    } catch {
      toast('info', 'Favorites will be available until you leave this screen.');
    }
  };

  const loadData = async () => {
    setLoadingMenu(true);
    try {
      const [activeOrg, activeBrand, activeOutlet, invPolicy, recipes, ingredients] = await Promise.all([
        getActiveOrganization().catch(() => null),
        getActiveBrand().catch(() => null),
        getActiveOutlet().catch(() => null),
        getOutletInventoryPolicy(outletId).catch(() => null),
        localDb.invRecipes.toArray(),
        localDb.invIngredients.where('outletId').equals(outletId).toArray(),
      ]);
      if (activeOrg && activeBrand && activeOutlet) {
        setOutletSettings(resolveEffectiveSettings(activeOrg, activeBrand, activeOutlet));
      }
      if (invPolicy) setStrictStockPolicy(invPolicy.negativeStockPolicy === 'strict');

      const ingMap = new Map(ingredients.map((i) => [i.id, i]));
      const oos = new Set<string>();
      for (const r of recipes) {
        if (!r.isActive) continue;
        const missing = r.lines.some((rl) => {
          if (rl.isOptional) return false;
          const ing = ingMap.get(rl.ingredientId);
          return ing ? ing.currentStock <= 0 : false;
        });
        if (missing) oos.add(r.menuItemId);
      }
      setOutOfStockItemIds(oos);

      // 1. Always load cached menu, tables, and held orders from IndexedDB first
      const [cachedMenu, cachedTables, localHeld] = await Promise.all([
        loadMenuCache(outletId),
        loadTableCache(outletId),
        getHeldOrdersLocal(),
      ]);
      if (cachedMenu.items.length > 0) {
        const effCached = await resolveEffectiveMenuForOutlet(outletId, cachedMenu.items).catch(() => ({
          items: cachedMenu.items,
        }));
        const availableCached = effCached.items.filter((i) => i.isAvailable);
        setCategories(cachedMenu.categories);
        setItems(availableCached);
        setMenuStale(cachedMenu.isStale);
      }
      if (cachedTables.tables.length > 0) {
        setAreas(cachedTables.areas);
        setTables(cachedTables.tables);
      }
      const ids = [...new Set(localHeld.flatMap(h => h.activeOrderId ? [h.activeOrderId] : []))];
      const localOrders = ids.length ? await localDb.orders.bulkGet(ids) : [];
      const bills = registerBills(localHeld, outletId, sessionUser?.id,
        new Map(localOrders.flatMap(order => order ? [[order.id, order] as const] : [])),
        sessionUser?.role === 'owner');
      setHeldOrders(bills);

      // 2. Refresh from API if online; never wipe cached menu if API is unreachable
      try {
        const [{ categories: cats, items: menuItems, imageRevision }, tblData] = await Promise.all([
          fetchCatalog("register", undefined, cachedMenu),
          !hasTables ? null : (getToken()
            ? fetchLiveTables(outletId, 'pos').catch(() =>
                apiFetch<{ areas: AreaInfo[]; tables: TableInfo[] }>('/api/v1/tables'),
              )
            : apiFetch<{ areas: AreaInfo[]; tables: TableInfo[] }>('/api/v1/tables')),
        ]);
        const effLive = await resolveEffectiveMenuForOutlet(outletId, menuItems).catch(() => ({
          items: menuItems,
        }));
        const availableLive = effLive.items.filter((i) => i.isAvailable);
        setCategories(cats);
        setItems(availableLive);
        if (tblData) {
          setAreas(tblData.areas || []);
          setTables(tblData.tables || []);
          retireHolds(obsoleteHolds(bills, tblData.tables || [], outletId));
        }
        setMenuStale(false);
        await Promise.all([
          saveMenuCache(outletId, cats, menuItems, 1, localDb, imageRevision),
          tblData && saveTableCache(outletId, tblData.areas || [], tblData.tables || []),
        ]);
        const pendingOpenId = sessionStorage.getItem(OPEN_POS_ORDER_KEY);
        if (pendingOpenId) {
          sessionStorage.removeItem(OPEN_POS_ORDER_KEY);
          void loadRunningOrder(pendingOpenId, availableLive);
        } else if (activeOrderId) {
          const localOrd = await localDb.orders.get(activeOrderId).catch(() => undefined);
          const serverId = localOrd ? localOrd.serverOrderId : activeOrderId;
          const epoch = billEpoch.current;
          const snapshot = serverId && getToken() && /^[a-f0-9-]{36}$/i.test(serverId)
            ? await fetchCollaborativeOrder(serverId).catch(() => null)
            : null;
          if (epoch !== billEpoch.current) return;
          const srvMatch = snapshot?.order;
          const resolvedStatus = srvMatch?.status || localOrd?.orderStatus;
          if (resolvedStatus === 'settled' || resolvedStatus === 'void') {
            if (localOrd && srvMatch && localOrd.orderStatus !== srvMatch.status) {
              await localDb.orders
                .update(localOrd.id, { orderStatus: srvMatch.status as typeof localOrd.orderStatus, syncStatus: 'synced' })
                .catch(() => undefined);
            }
            setCart([]);
            resetBillDetails();
            setActiveOrderId(null);
            setCollabOrderId(null);
            collabOrderIdRef.current = null;
            setActiveOrderNumber('NEW-BILL');
            setSelectedTableId('');
            localStorage.removeItem(ACTIVE_ORDER_CTX_KEY);
            localStorage.removeItem(ACTIVE_CART_KEY);
            toast('info', `Order ${activeOrderNumber} is already ${resolvedStatus}. Started a fresh bill.`);
          } else if (snapshot) {
            await applyCollaborativeSnapshot(snapshot, availableLive);
          }
        }
      } catch (e) {
        if (cachedMenu.items.length === 0) {
          toast('error', e instanceof Error ? e.message : 'Failed to load POS data');
        } else {
          setMenuStale(true);
        }
      }
    } finally {
      setLoadingMenu(false);
    }
  };

  useEffect(() => {
    // StrictMode remounts the effect before the first asynchronous cache read completes.
    let active = true;
    queueMicrotask(() => { if (active) void loadData(); });
    return () => { active = false; };
  }, [outletId]);

  useEffect(() => {
    if (!isOnline || !hasTables) {
      wasDisconnected.current = true;
      setCollabConnected(false);
      return;
    }
    let refreshTimer: number | undefined;
    let disposed = false;
    const refreshLiveTables = () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(fetchLatestTables, 80);
    };
    const fetchLatestTables = () => {
      const heldAtRequest = heldRef.current;
      return (getToken()
        ? fetchLiveTables(outletId, 'pos').catch(() =>
            apiFetch<{ areas: AreaInfo[]; tables: TableInfo[] }>('/api/v1/tables'),
          )
        : apiFetch<{ areas: AreaInfo[]; tables: TableInfo[] }>('/api/v1/tables')
      )
        .then((tblData) => {
          if (disposed) return;
          setAreas(tblData.areas || []);
          setTables(tblData.tables || []);
          retireHolds(obsoleteHolds(heldAtRequest, tblData.tables || [], outletId));
        })
        .catch(() => false);
    };

    const kdsSocket = io(backendUrl('/ws/kds'), {
      transports: ['websocket', 'polling'],
      auth: socketAuth(outletId),
    });
    kdsSocket.on('kot.recalled', refreshLiveTables);
    kdsSocket.on('kot.created', refreshLiveTables);
    kdsSocket.on('kot.updated', refreshLiveTables);

    const receiveOrder = (snap: CollaborativeOrderSnapshot | PaymentUpdate) => {
      if (disposed) return;
      if (!snap.paymentOnly) registerFeed.observe(snap);
      if (snap.order.status === 'settled' || snap.order.status === 'void') {
        retireHolds(heldRef.current.filter(h => h.liveOrderId === snap.order.id && h.outletId === outletId));
      }
      if (snap?.table) {
        setTables((prev) =>
          prev.map((t) => (t.id === snap.table!.id ? { ...t, ...snap.table! } : t)),
        );
      } else {
        refreshLiveTables();
      }
      if (snap?.order?.id && snap.order.id === collabOrderIdRef.current) {
        if (snap.order.status === 'settled' || snap.order.status === 'void') {
          setPaymentOpen(false);
          const closed = snap.order;
          void localDb.orders.where('serverOrderId').equals(closed.id).modify({
            orderStatus: closed.status === 'settled' ? 'settled' : 'void',
            paidPaise: closed.paidPaise,
            ...(closed.status === 'settled' ? { paymentStatus: 'Confirmed' as const } : {}),
          }).catch(() => toast('info', 'Refresh order history to update the local bill.'));
          billEpoch.current++;
          setCart([]);
          resetBillDetails();
          setCollabOrderId(null);
          collabOrderIdRef.current = null;
          setCollabVersion(1);
          setCollabActivities([]);
          setCollabCancelStatus('none');
          setActiveOrderId(null);
          setActiveOrderNumber('NEW-BILL');
          setSelectedTableId('');
          localStorage.removeItem(ACTIVE_ORDER_CTX_KEY);
          localStorage.removeItem(ACTIVE_CART_KEY);
          const actorName = snap.paymentOnly ? snap.settledByName : closed.status === 'void' ? closed.lastEditedByName : undefined;
          toast(
            'info',
            `Table order ${snap.order.orderNumber} was ${snap.order.status}${
              actorName ? ` by ${actorName}` : ''
            }.`,
          );
        } else if (!snap.paymentOnly) {
          void applyCollaborativeSnapshot(snap);
        }
      }
    };

    const disconnectOrders = connectOrdersSocket({
      outletId,
      onConnectionChange: (connected) => {
        setCollabConnected(connected);
        if (!connected) {
          wasDisconnected.current = true;
          return;
        }
        if (!wasDisconnected.current) return;
        wasDisconnected.current = false;
        refreshLiveTables();
        const id = collabOrderIdRef.current;
        if (id) {
          void fetchCollaborativeOrder(id).then(snap => {
            if (!disposed && id === collabOrderIdRef.current) receiveOrder(snap);
          }).catch(() => undefined);
        }
      },
      onOrderSnapshot: receiveOrder,
      onTableUpdated: (payload: { table?: TableInfo }) => {
        if (payload?.table?.id) {
          setTables((prev) =>
            prev.map((t) => (t.id === payload.table!.id ? { ...t, ...payload.table! } : t)),
          );
        } else {
          refreshLiveTables();
        }
      },
      onKotUpdated: (event?: { orderId?: string }) => {
        refreshLiveTables();
        if (collabOrderIdRef.current && (!event?.orderId || event.orderId === collabOrderIdRef.current)) {
          void fetchCollaborativeOrder(collabOrderIdRef.current)
            .then((snap) => { if (snap.order.id === collabOrderIdRef.current) return applyCollaborativeSnapshot(snap); })
            .catch(() => undefined);
        }
      },
    });

    // Host check-ins can change the floor before any order socket event.
    const stopFloor = pollVisible(fetchLatestTables,30000,10000);
    return () => {
      stopFloor();
      disposed = true;
      window.clearTimeout(refreshTimer);
      kdsSocket.disconnect();
      disconnectOrders();
    };
  }, [isOnline, outletId, hasTables]);

  const breakdown = useMemo(() => {
    const manualFlatPaise = discountType === 'flat'
      ? Math.round(discountInput * 100)
      : calculateBill(cart, { discountType: 'percent', discountValue: discountInput }).orderDiscountPaise;
    const loyaltyRedeemPaise = pointsToRedeem * 100;
    const combinedFlatPaise = manualFlatPaise + appliedCouponDiscountPaise + loyaltyRedeemPaise;

    return calculateBill(cart, {
      discountType: 'flat',
      discountValue: combinedFlatPaise,
      serviceChargeRate,
      deliveryChargePaise:
        orderType === 'delivery' ? Math.round(Number(deliveryChargeRupees || 0) * 100) : 0,
      useIgst,
    });
  }, [
    cart,
    discountType,
    discountInput,
    appliedCouponDiscountPaise,
    pointsToRedeem,
    serviceChargeRate,
    orderType,
    deliveryChargeRupees,
    useIgst,
  ]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (switchingBill.current) return;
      const target = e.target as HTMLElement | null;
      const inInput = target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (e.key === 'Escape') {
        setTicketOpen(false);
        setCustomizingItem(null);
        setPaymentOpen(false);
        setConfirmClearOpen(false);
        setHeldDrawerOpen(false);
        return;
      }
      if (e.key === 'F2' || (!inInput && e.key === '/') || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        e.preventDefault();
        setShowMenu(true);
        setTicketOpen(false);
        requestAnimationFrame(() => searchRef.current?.focus());
        return;
      }
      if (inInput) return;

      if (e.key === 'F8') {
        e.preventDefault();
        void handleSendKot();
      } else if (e.key === 'F9') {
        e.preventDefault();
        void openPaymentScreen();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        handleHoldOrder();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  // Preserve the complete catalog for reopening historical bills.
  const offered = useMemo(() => items.filter(i => offeredFor(i, orderType)), [items, orderType]);
  useEffect(() => {
    setSelectedCat('all');
    setSearch('');
  }, [businessType, orderType]);

  const categorySearchNames = useMemo(
    () => new Map(categories.map(c => [c.id, c.name.toLowerCase()])), [categories],
  );
  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    const matches = offered.filter((i) => {
      const catMatch = selectedCat === 'all' || (selectedCat === 'favorites'
        ? favorites.has(i.id)
        : i.categoryId === selectedCat);
      if (!catMatch) return false;
      return !q || i.name.toLowerCase().includes(q) || (i.barcode || '').toLowerCase().includes(q) || (categorySearchNames.get(i.categoryId) ?? '').includes(q);
    });
    if (!q && selectedCat === 'all' && (businessType === 'qsr' || businessType === 'food_truck')) {
      matches.sort((a, b) => Number(favorites.has(b.id)) - Number(favorites.has(a.id)));
    }
    return matches;
  }, [offered, selectedCat, search, categorySearchNames, favorites, businessType]);

  const selectedTableObj = useMemo(
    () => tables.find((t) => t.id === selectedTableId) ?? null,
    [tables, selectedTableId],
  );

  const allItemsCountByCat = useMemo(() => {
    const map = new Map<string, number>();
    for (const i of offered) {
      map.set(i.categoryId, (map.get(i.categoryId) ?? 0) + 1);
      if (favorites.has(i.id)) map.set('favorites', (map.get('favorites') ?? 0) + 1);
    }
    return map;
  }, [offered, favorites]);

  const cartQtyByItemId = useMemo(() => {
    const map = new Map<string, number>();
    for (const line of cart) {
      map.set(line.item.id, (map.get(line.item.id) ?? 0) + line.quantity);
    }
    return map;
  }, [cart]);

  const refreshActiveCollabOrder = async (targetOrderId: string) => {
    try {
      const snap = await fetchCollaborativeOrder(targetOrderId);
      if (targetOrderId === collabOrderIdRef.current) await applyCollaborativeSnapshot(snap);
    } catch {
      /* ignore */
    }
  };

  const handleCollabConflict = async (err: unknown, targetOrderId: string) => {
    const msg = err instanceof Error ? err.message : String(err);
    const isConflict =
      msg.toLowerCase().includes('modified') ||
      msg.toLowerCase().includes('version') ||
      msg.toLowerCase().includes('conflict') ||
      msg.includes('409');
    if (isConflict) {
      await refreshActiveCollabOrder(targetOrderId);
      toast('info', 'Another waiter updated this table — refreshed live order.');
      return true;
    }
    return false;
  };

  const handleUpdateCartQty = async (lineId: string, delta: number) => {
    const target = cart.find((l) => l.lineId === lineId);
    if (!target) return;
    // A plus tap is an addition, not a replacement of another waiter's quantity.
    if (isCollabMode && collabOrderId && delta > 0 && target.item.categoryId) {
      return handleAddLineDirect({ ...target, quantity: delta });
    }
    const nextQty = target.quantity + delta;

    if (isCollabMode && collabOrderId) {
      pendingWrites.current++;
      try {
        if (nextQty <= 0) {
          const snap = await removeCollaborativeOrderItem(
            collabOrderId,
            lineId,
            collabVersionRef.current,
          );
          await applyCollaborativeSnapshot(snap);
        } else {
          const snap = await editCollaborativeOrderItem(collabOrderId, lineId, {
            expectedVersion: collabVersionRef.current,
            quantity: nextQty,
          });
          await applyCollaborativeSnapshot(snap);
        }
      } catch (e) {
        if (!(await handleCollabConflict(e, collabOrderId))) {
          toast('error', e instanceof Error ? e.message : 'Unable to update item quantity');
        }
      } finally {
        pendingWrites.current--;
      }
      return;
    }

    setCart((p) =>
      p
        .map((l) => (l.lineId === lineId ? { ...l, quantity: l.quantity + delta } : l))
        .filter((l) => l.quantity > 0),
    );
  };

  const handleUpdateCartNote = (lineId: string, note: string) => {
    setCart((p) => p.map((l) => (l.lineId === lineId ? { ...l, notes: note } : l)));
    if (isCollabMode && collabOrderId) {
      const targetOrderId = collabOrderId;
      const existingTimer = noteSyncTimersRef.current[lineId];
      if (!existingTimer) pendingWrites.current++;
      if (existingTimer) window.clearTimeout(existingTimer);
      noteSyncTimersRef.current[lineId] = window.setTimeout(() => {
        delete noteSyncTimersRef.current[lineId];
        void editCollaborativeOrderItem(targetOrderId, lineId, {
          expectedVersion: collabVersionRef.current,
          notes: note,
        })
          .then((snap) => { if (snap.order.id === collabOrderIdRef.current) return applyCollaborativeSnapshot(snap); })
          .catch(async (e) => {
            if (!(await handleCollabConflict(e, targetOrderId))) {
              toast('error', e instanceof Error ? e.message : 'Unable to sync item note');
            }
          }).finally(() => { pendingWrites.current--; });
      }, 450);
    }
  };

  const handleDecrementItem = (itemId: string) => {
    const idx = [...cart].reverse().findIndex((l) => l.item.id === itemId);
    if (idx === -1) return;
    const realIdx = cart.length - 1 - idx;
    const target = cart[realIdx];
    void handleUpdateCartQty(target.lineId, -1);
  };

  const itemCount = cart.reduce((sum, line) => sum + line.quantity, 0);
  const itemCountLabel = `${itemCount} ${itemCount === 1 ? 'item' : 'items'}`;

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const modeLabel =
      orderType === 'dine_in'
        ? selectedTableObj
          ? `${selectedTableObj.name} · ${guestCount} Guests`
          : `Dine-In · ${guestCount} Guests`
        : orderType === 'takeout'
        ? profile.pickupLabel
        : 'Delivery';
    window.dispatchEvent(
      new CustomEvent('rasoios:pos-pill', {
        detail: {
          label: `${modeLabel} · ${itemCountLabel}`,
          totalPaise: breakdown.grandTotalPaise,
          hasItems: cart.length > 0,
        },
      }),
    );
  }, [orderType, profile.pickupLabel, selectedTableObj, guestCount, cart.length, itemCountLabel, breakdown.grandTotalPaise]);

  const handleAddLineDirect = async (line: CartLine) => {
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      line.item.id,
    );
    if (isCollabMode && selectedTableId && isUuid) {
      const addonSum = line.addons.reduce((s, a) => s + a.pricePaise, 0);
      const itemInput = {
        itemId: line.item.id,
        ...(line.item.categoryId === 'custom' ? { customName: line.item.name, customGstRate: line.item.gstRate } : {}),
        variantName: line.variantName,
        quantity: line.quantity,
        unitPricePaise: line.unitPricePaise + addonSum,
        notes: line.notes || undefined,
      };
      pendingWrites.current++;
      try {
        if (collabOrderId) {
          await registerFeed.add(addItemsToCollaborativeOrder(collabOrderId, {
            guestCount, items: [itemInput],
          }).then(snap => applyCollaborativeSnapshot(snap)));
        } else {
          await registerFeed.add(registerFeed.open({tableId:selectedTableId}, () => openOrJoinTableOrder(selectedTableId, {
            guestCount, outletId, items: [itemInput],
          }), applyCollaborativeSnapshot));
        }
      } catch (e) {
        if (e instanceof Error && e.message.includes('settled or voided')) {
          toast('error', `${line.quantity} × ${line.item.name} not added. Bill closed. Start a new order if needed.`);
        } else {
          toast('error', e instanceof Error ? e.message : 'Unable to add item to table order');
        }
      } finally {
        pendingWrites.current--;
      }
      return;
    }

    setCart((prev) => {
      const existing = prev.find(
        (l) =>
          l.item.id === line.item.id &&
          (l.variantName ?? null) === (line.variantName ?? null) &&
          l.addons.length === 0 &&
          line.addons.length === 0,
      );
      if (existing) {
        return prev.map((l) =>
          l.lineId === existing.lineId ? { ...l, quantity: l.quantity + line.quantity } : l,
        );
      }
      return [...prev, line];
    });
  };

  const handleItemClick = (item: MenuItem) => {
    if (outOfStockItemIds.has(item.id) && strictStockPolicy) {
      toast('error', `${item.name} is out of stock (strict inventory policy)`);
      return;
    }
    if ((item.variants && item.variants.length > 0) || (item.addons && item.addons.length > 0)) {
      setCustomizingItem(item);
      return;
    }
    void handleAddLineDirect({
      lineId: crypto.randomUUID(),
      item,
      unitPricePaise: item.basePricePaise,
      addons: [],
      quantity: 1,
      notes: '',
      itemDiscountPaise: 0,
      kotSentQty: 0,
    });
  };

  // All bill changes share a lock, including the interval between saving and opening.
  const switchBill = async (action: () => Promise<void>) => {
    if (switchingBill.current || pendingWrites.current || sendingKotRef.current || paymentOpen) {
      toast('info', 'Saving the current order. Try again in a moment.');
      return;
    }
    switchingBill.current = true;
    setSwitchingTable(true);
    try {
      await action();
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not switch bills.');
    } finally {
      switchingBill.current = false;
      setSwitchingTable(false);
    }
  };

  const hasBill = Boolean(cart.length || activeOrderId || collabOrderId);
  const handleHoldOrder = (savedOrder?: { id: string; orderNumber: string }, nextType = profile.first) =>
    switchBill(async () => {
      if (hasBill) await parkBill(savedOrder, nextType);
    });

  const parkBill = async (savedOrder?: { id: string; orderNumber: string }, nextType = profile.first, automatic = false) => {
    const tbl = tables.find((t) => t.id === selectedTableId);
    const held: HeldOrder = {
      heldBy: sessionUser?.id,
      holdSource: automatic ? 'switch' : 'manual',
      id: crypto.randomUUID(),
      outletId,
      liveOrderId: orderType === 'dine_in' ? collabOrderId : null,
      serviceChargeRate, useIgst, selectedCustomer, couponCode, appliedCouponId,
      appliedCouponDiscountPaise, pointsToRedeem,
      activeOrderId: savedOrder?.id || activeOrderId,
      activeOrderNumber: savedOrder?.orderNumber || activeOrderNumber,
      label: tbl ? `Table ${tbl.code}` : `${orderType === 'takeout' ? profile.pickupLabel : orderType.toUpperCase()} (${cart.length} items)`,
      savedAt: new Date().toLocaleTimeString(),
      orderType,
      tableId: selectedTableId,
      guestCount,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryChargePaise: Math.round(Number(deliveryChargeRupees || 0) * 100),
      discountType,
      discountValue: discountInput,
      cart: savedOrder ? cart.map((line) => ({ ...line, kotSentQty: line.quantity })) : cart,
    };
    const saveShortcut = cart.some(line => line.quantity > 0);
    try {
      if (saveShortcut) await saveHeldOrderLocal({ ...held, updatedAt: new Date().toISOString() });
    } catch {
      toast('error', 'Could not save this bill. Your current order is still open.');
      return false;
    }
    billEpoch.current++;
    collabOrderIdRef.current = null;
    collabVersionRef.current = 1;
    setCollabOrderId(null);
    setCollabVersion(1);
    setCollabActivities([]);
    setActivityCount(0);
    setCollabCancelStatus('none');
    setSelectedCustomer(null);
    setCouponCode('');
    setCouponError(null);
    setAppliedCouponId(null);
    setAppliedCouponDiscountPaise(0);
    setPointsToRedeem(0);
    setGuestCount(2);
    setUseIgst(false);
    setDiscountType('percent');
    setTicketOpen(false);
    setShowMenu(true);
    if (saveShortcut) setHeldOrders(p => [held, ...p]);
    setCart([]);
    resetBillDetails();
    setActiveOrderId(null);
    setActiveOrderNumber('NEW-BILL');
    setSelectedTableId('');
    setOrderType(nextType);
    setCenterView(nextType === 'dine_in' && tables.length ? 'floor' : 'menu');
    setCustomerName('');
    setCustomerPhone('');
    setDeliveryAddress('');
    setDeliveryChargeRupees('');
    setDiscountInput(0);
    setServiceChargeRate(0);
    if (!automatic && saveShortcut) toast('info', `Order placed on hold (${held.label})`);
    return true;
  };

  const restoreHeldDetails = (held: HeldOrder) => {
    setDeliveryAddress(held.deliveryAddress);
    setCustomerName(held.customerName);
    setCustomerPhone(held.customerPhone);
    setDiscountType(held.discountType);
    setDiscountInput(held.discountValue);
    setServiceChargeRate(held.serviceChargeRate ?? 0);
    setUseIgst(held.useIgst ?? false);
    setSelectedCustomer(held.selectedCustomer ?? null);
    setCouponCode(held.couponCode ?? '');
    setAppliedCouponId(held.appliedCouponId ?? null);
    setAppliedCouponDiscountPaise(held.appliedCouponDiscountPaise ?? 0);
    setPointsToRedeem(held.pointsToRedeem ?? 0);
  };

  const selectedShortcut = useRef<string | null>(null);
  // Opening the same table from the floor also consumes its held shortcut.
  useEffect(() => {
    if (!collabOrderId) return;
    const held = heldOrders.find(h => h.liveOrderId === collabOrderId &&
      (h.heldBy === sessionUser?.id || h.id === selectedShortcut.current));
    selectedShortcut.current = null;
    if (!held) return;
    restoreHeldDetails(held);
    setHeldOrders(prev => prev.filter(h => h.id !== held.id));
    void deleteHeldOrderLocal(held.id).catch(() => toast('error', 'Could not remove held shortcut'));
  }, [collabOrderId, heldOrders]);

  const resumeHeldOrder = async (held: HeldOrder) => {
    await switchBill(async () => {
      if (hasBill && !(await parkBill(undefined, profile.first, true))) return;
      await openHeldBill(held);
    });
  };

  const openHeldBill = async (held: HeldOrder) => {
    if (held.liveOrderId) {
      pendingWrites.current++;
      try {
        selectedShortcut.current = held.id;
        const snap = await fetchAndJoinOrder(held.liveOrderId);
        if (['settled', 'void'].includes(snap.order.status)) {
          await deleteHeldOrderLocal(held.id);
          setHeldOrders(prev => prev.filter(h => h.id !== held.id));
          toast('info', 'This order is already closed.');
        } else {
          setCenterView('menu');
        }
        setHeldDrawerOpen(false);
      } catch {
        selectedShortcut.current = null;
        toast('error', 'Reconnect to open the latest table order.');
      } finally {
        pendingWrites.current--;
      }
      return;
    }
    if (held.activeOrderId) {
      const order = await localDb.orders.get(held.activeOrderId);
      if (!order || order.outletId !== outletId || ['settled', 'void'].includes(order.orderStatus)) {
        setHeldOrders(prev => prev.filter(h => h.id !== held.id));
        toast('info', 'This saved bill is no longer open.');
        return;
      }
    }
    setOrderType(held.orderType);
    setSelectedTableId(held.tableId);
    setGuestCount(held.guestCount);
    restoreHeldDetails(held);
    setCenterView('menu');
    setDeliveryChargeRupees(held.deliveryChargePaise > 0 ? String(held.deliveryChargePaise / 100) : '');

    setCart(held.cart);
    setActiveOrderId(held.activeOrderId || null);
    setActiveOrderNumber(held.activeOrderNumber || 'NEW-BILL');
    await deleteHeldOrderLocal(held.id);
    setHeldOrders((p) => p.filter((h) => h.id !== held.id));
    setHeldDrawerOpen(false);
    toast('success', `Resumed ${held.label}`);
  };

  const selectDiningTable = (id: string, fromFloor = false) => switchBill(async () => {
    if (id === selectedTableId) {
      setCenterView('menu');
      return;
    }
    const table = tables.find(t => t.id === id);
    if (id && !table) return;
    if (table?.mergedIntoTableId || (table?.status === 'reserved' && !table.activeOrderId)) {
      toast('info', 'This table is reserved or merged.');
      return;
    }
    const { held, assignCart, park } = planTableSwitch(
      { selectedTableId, activeOrderId, collabOrderId, hasItems: cart.length > 0 }, table, heldOrders.filter(h => Boolean(h.heldBy)),
    );
    if (table && table.status !== 'free' && !table.activeOrderId && !held && !isCollabMode) {
      toast('info', 'Reconnect to open this table.');
      return;
    }

    if (park && !(await parkBill(undefined, 'dine_in', true))) return;
    setHeldDrawerOpen(false);
    if (!table) {
      setSelectedTableId('');
      setCenterView('floor');
      return;
    }
    if (held) {
      await openHeldBill(held);
      return;
    }
    if (table.activeOrderId) {
      await loadRunningOrder(table.activeOrderId);
      return;
    }
    if (isCollabMode && (table.status !== 'free' || (fromFloor && !assignCart))) {
      await openCollaborativeTable(id, park ? 2 : guestCount);
      return;
    }
    setSelectedTableId(id);
    setCenterView('menu');
  });

  const ensureLocalOrder = async (): Promise<{ id: string; orderNumber: string }> => {
    currentGuest();
    if (orderType === 'dine_in') {
      const table = tables.find((t) => t.id === selectedTableId);
      if (!table) throw new Error('Select an available table first');
      const localOrder = activeOrderId ? await localDb.orders.get(activeOrderId) : null;
      const ownsTable = Boolean(activeOrderId && (table.activeOrderId === activeOrderId || (localOrder?.serverOrderId && table.activeOrderId === localOrder.serverOrderId)));
      if (table.mergedIntoTableId || (table.status !== 'free' && !ownsTable)) throw new Error('This table is occupied. Open its existing order or choose an available table.');
    }
    const deliveryPaise =
      orderType === 'delivery' ? Math.round(Number(deliveryChargeRupees || 0) * 100) : 0;
    const discVal = breakdown.orderDiscountPaise;

    if (activeOrderId) {
      const updated = await updateLocalOrder(activeOrderId, {
        items: cart,
        orderType,
        tableId: orderType === 'dine_in' ? selectedTableId : null,
        customerName,
        customerPhone,
        deliveryAddress,
        guestCount,
        metadata: { discountType: 'flat', discountValue: discVal, serviceChargeRate },
        subtotalPaise: breakdown.subtotalPaise,
        discountPaise: breakdown.totalDiscountPaise,
        taxPaise: breakdown.gstPaise,
        serviceChargePaise: breakdown.serviceChargePaise,
        deliveryChargePaise: breakdown.deliveryChargePaise,
        roundOffPaise: breakdown.roundOffPaise,
        totalPaise: breakdown.grandTotalPaise,
      });
      if (updated) {
        return { id: updated.id, orderNumber: updated.orderNumber };
      }
    }

    const created = await createLocalOrder({
      orderType,
      tableId: orderType === 'dine_in' ? selectedTableId : null,
      customerId: selectedCustomer?.customer.id ?? null,
      customerName: selectedCustomer?.customer.name || customerName,
      customerPhone: selectedCustomer?.customer.phone || customerPhone,
      deliveryAddress,
      guestCount,
      items: cart,
      discountType: 'flat',
      discountValue: discVal,
      serviceChargeRate,
      deliveryChargePaise: deliveryPaise,
    });
    setActiveOrderId(created.id);
    setActiveOrderNumber(created.orderNumber);
    if (orderType === 'dine_in' && selectedTableId) {
      await updateLocalTableStatus(selectedTableId, 'running', created.id, false);
      setTables((prev) => prev.map((t) => t.id === selectedTableId ? { ...t, status: 'running', activeOrderId: created.id } : t));
    }
    return { id: created.id, orderNumber: created.orderNumber };
  };

  const handleSendKot = async () => {
    if (!kitchenEnabled || cart.length === 0 || sendingKotRef.current) return;
    if (orderType === 'dine_in' && !selectedTableId) {
      toast('error', 'Select a table for Dine-In order');
      return;
    }
    const hasUnsent = cart.some((c) => c.quantity > c.kotSentQty);
    if (!hasUnsent && activeOrderId && !registerFeed.adding) {
      toast('info', 'All current items have already been sent to kitchen (duplicate KOT prevented)');
      return;
    }

    sendingKotRef.current = true;
    try {
      if (isCollabMode && collabOrderId) {
        try {
          const epoch = billEpoch.current;
          await registerFeed.beforeTicket();
          if (billEpoch.current !== epoch || collabOrderIdRef.current !== collabOrderId) return;
          const res = await sendCollaborativeKot(collabOrderId, { print: true, customer: currentGuest() });
          await refreshActiveCollabOrder(collabOrderId);
          const failedStations = res.unprintedStations ?? [];
          if (failedStations.length > 0) {
            toast(
              'error',
              `KOT dispatched, but check printer connection for ${failedStations.join(', ')}. Reprint from KDS.`,
            );
          } else if (res.kots.length > 0) {
            toast(
              'success',
              `KOT (${res.kots?.length ?? 1}) sent to kitchen and print queue for ${activeOrderNumber}`,
            );
          } else {
            toast(
              'success',
              'No new items to print.',
            );
          }
          return { id: collabOrderId, orderNumber: activeOrderNumber };
        } catch (e) {
          toast('error', e instanceof Error ? e.message : 'Failed to dispatch KOT');
          return undefined;
        }
      }

      try {
        const ord = await ensureLocalOrder();
        const tickets = await createLocalKotTicket({
          orderId: ord.id,
          items: cart,
          printRequested: isOnline,
        });
        setCart((prev) => prev.map((l) => ({ ...l, kotSentQty: l.quantity })));
        if (!isOnline) {
          toast(
            'success',
            `KOT (${tickets.length}) saved locally for ${ord.orderNumber} (queued for sync)`,
          );
          return ord;
        }

        const syncRes = await syncEngine.syncNow({ waitIfRunning: true });
        const savedTickets = await Promise.all(
          tickets.map((t) => localDb.kotTickets.get(t.id).catch(() => undefined)),
        );
        const allSynced = savedTickets.every((t) => t?.syncStatus === 'synced');
        const failedStations = syncRes.unprintedStations ?? [];

        if (!allSynced || syncRes.failed > 0) {
          toast(
            'info',
            `KOT (${tickets.length}) saved locally for ${ord.orderNumber} (queued for sync)`,
          );
        } else if (failedStations.length > 0) {
          toast(
            'error',
            `KOT (${tickets.length}) sent for ${ord.orderNumber}, but check printer connection for ${failedStations.join(', ')}. Reprint from KDS.`,
          );
        } else if (tickets.length > 0 && tickets.every(t => t.items.length)) {
          toast('success', `KOT (${tickets.length}) sent to kitchen and print queue for ${ord.orderNumber}`);
        } else {
          toast('success', `KOT (${tickets.length}) sent to Kitchen for ${ord.orderNumber}`);
        }
        return ord;
      } catch (e) {
        toast('error', e instanceof Error ? e.message : 'Local KOT creation failed');
        return undefined;
      }
    } finally {
      sendingKotRef.current = false;
    }
  };

  const handleKotAndHold = async () => {
    if (cart.length === 0) return;
    if (registerFeed.adding || cart.some((c) => c.quantity > c.kotSentQty)) {
      const saved = await handleSendKot();
      if (!saved) return;
      await handleHoldOrder(saved);
      return;
    }
    await handleHoldOrder();
  };

  const handleAddCustomItem = (e: React.FormEvent) => {
    e.preventDefault();
    const name = customItemForm.name.trim();
    const pricePaise = Math.round(Number(customItemForm.priceRupees || 0) * 100);
    const qty = Math.max(1, Math.round(Number(customItemForm.qty || 1)));
    const gstRate = Number(customItemForm.gstRate || 5) as 0 | 5 | 12 | 18 | 28;
    if (!name || pricePaise <= 0) {
      toast('error', 'Enter a valid item name and price');
      return;
    }
    const customItem: MenuItem = {
      id: crypto.randomUUID(),
      categoryId: 'custom',
      name,
      dietaryType: customItemForm.dietaryType,
      basePricePaise: pricePaise,
      gstRate,
      gstMode: 'exclusive',
      kitchenStation: 'main',
      isAvailable: true,
      variants: [],
      addons: [],
    };
    void handleAddLineDirect({
        lineId: crypto.randomUUID(),
        item: customItem,
        unitPricePaise: pricePaise,
        addons: [],
        quantity: qty,
        itemDiscountPaise: 0,
        notes: '',
        kotSentQty: 0,
    });
    setCustomItemForm({ name: '', priceRupees: '', qty: '1', gstRate: '5', dietaryType: 'veg' });
    setCustomItemOpen(false);
    toast('success', `Added "${name}" to bill`);
  };

  const openPaymentScreen = async () => {
    if (sendingKotRef.current || switchingBill.current) return;
    if (!canSettle) {
      toast('error', 'Only Cashiers or Managers can finalize billing & payments.');
      return;
    }
    if (cart.length === 0) return;
    if (orderType === 'dine_in' && !selectedTableId) {
      setTicketOpen(false);
      setCenterView('floor');
      toast('info', 'Choose an available table to continue');
      return;
    }
    pendingWrites.current++;
    try {
      if (isCollabMode && collabOrderId) {
        if (cart.some((c) => c.quantity > c.kotSentQty)) {
          await sendCollaborativeKot(collabOrderId, { customer: currentGuest() });
        }
        const editedVersion = collabVersionRef.current;
        const latest = await fetchCollaborativeOrder(collabOrderId);
        if (collabOrderIdRef.current !== collabOrderId) return;
        await applyCollaborativeSnapshot(latest);
        if (collabOrderIdRef.current !== collabOrderId || ['settled', 'void'].includes(latest.order.status)) return;
        if (latest.order.version !== collabVersionRef.current || (latest.order.totalPaise !== breakdown.grandTotalPaise && !(canGiveDiscount && adjustmentsEdited.current && editedVersion === latest.order.version))) {
          toast('info', 'Bill changed. Review the items and total, then reopen payment.');
          return;
        }
        reviewedVersion.current = latest.order.version;
        setUpiQrPayload(null);
        setPaymentOpen(true);
        return;
      }
      reviewedVersion.current = undefined;
      const ord = await ensureLocalOrder();
      if (kitchenEnabled && cart.some((c) => c.quantity > c.kotSentQty)) {
        await createLocalKotTicket({ orderId: ord.id, items: cart });
        setCart((prev) => prev.map((l) => ({ ...l, kotSentQty: l.quantity })));
        if (isOnline) {
          void syncEngine.syncNow();
        }
      }
      setUpiQrPayload(null);
      setPaymentOpen(true);
    } catch (e) {
      toast('error', e instanceof Error ? e.message : 'Unable to open payment screen');
    } finally {
      pendingWrites.current--;
    }
  };

  const handleRequestUpiQr = async () => {
    if (!activeOrderId || !isOnline) throw new Error('Connect to the server to request a UPI QR.');
    const epoch = billEpoch.current;
    let serverId = collabOrderId || (await localDb.orders.get(activeOrderId))?.serverOrderId;
    if (!serverId) {
      await syncEngine.syncNow({waitIfRunning:true});
      serverId = (await localDb.orders.get(activeOrderId))?.serverOrderId;
    }
    if (!serverId || epoch !== billEpoch.current) throw new Error('Check Sync and review the bill before requesting payment.');
    const qr = await apiFetch<PosQr>('/api/v1/payments/upi-qr', {
      method:'POST', body:JSON.stringify({originKey:registerKey(),orderId:serverId,amountPaise:breakdown.grandTotalPaise,expectedVersion:reviewedVersion.current,...currentGuest()}),
    });
    if (epoch === billEpoch.current) setUpiQrPayload(qr);
  };

  const handleSettleSplits = async (
    splits: PaymentSplitEntry[],
    options?: PaymentSettleOptions,
  ) => {
    const expectedVersion = reviewedVersion.current;
    if (collabOrderId && (collabOrderIdRef.current !== collabOrderId || expectedVersion !== collabVersionRef.current)) {
      throw new Error('Bill changed. Reopen payment to review the latest total.');
    }
    const mode = options?.mode ?? 'full';
    const waivedPaise = mode === 'waive' ? Math.max(0, options?.waivedPaise ?? 0) : 0;
    const effectivePhone = (options?.customerPhone || customerPhone || '').trim();
    const effectiveName = (options?.customerName || customerName || '').trim();

    const customer = currentGuest(effectiveName, effectivePhone);
    const details = {
      ...customer,
      ...(canGiveDiscount && adjustmentsEdited.current && expectedVersion !== undefined && {
        adjustments: { discountPaise: breakdown.orderDiscountPaise, serviceChargeRate },
      }),
    };
    const existingLocalOrder = activeOrderId
      ? await localDb.orders.get(activeOrderId).catch(() => undefined)
      : undefined;
    const ord = activeOrderId
      ? { id: activeOrderId, orderNumber: existingLocalOrder?.serverOrderNumber || activeOrderNumber }
      : await ensureLocalOrder();

    const totalCashChangePaise = splits.reduce(
      (sum, s) =>
        s.method === 'cash' && (s.tenderedPaise ?? 0) > s.amountPaise
          ? sum + ((s.tenderedPaise ?? 0) - s.amountPaise)
          : sum,
      0,
    );
    const changeAction = options?.changeAction ?? 'returned';
    const changeReturnedPaise =
      totalCashChangePaise > 0
        ? changeAction === 'pending'
          ? 0
          : totalCashChangePaise
        : undefined;

    const collectedSplits = splits.filter((s) => s.method !== 'credit');
    // A shared bill must be won on the server before printing or applying local side effects.
    const sharedBill = collabOrderId || (orderType === 'dine_in' && existingLocalOrder?.serverOrderId);
    let serverPaymentIds: string[] | undefined;
    if (options?.capturedQrId && options.capturedQrId === upiQrPayload?.id) {
      serverPaymentIds = [options.capturedQrId];
    } else if (sharedBill && collectedSplits.length && mode !== 'partial' && collectedSplits.length === splits.length) {
      if (settlement.current) throw new Error('Payment confirmation is pending.');
      const controller = new AbortController();
      settlement.current = controller;
      const submit = <T,>(path: string, payload: object) =>
        submitSharedSettlement<T>(path, JSON.stringify(payload), controller.signal, () =>
          sonnerToast.info('Waiting for payment confirmation. Keep this tab open and do not collect again.', { id: 'payment-recovery', duration: Infinity }));
      const entries = collectedSplits.map(({ id, method, amountPaise, tenderedPaise }) => ({
        method, amountPaise, tenderedPaise,
        idempotencyKey: `payment:capture:${ord.id}:${id}`,
        ...(method === 'cash' && changeReturnedPaise !== undefined
          ? { changeAction, changeReturnedPaise: changeAction === 'pending' ? 0 : Math.max(0, (tenderedPaise ?? amountPaise) - amountPaise) }
          : {}),
      }));
      try {
        if (mode === 'waive') {
          if (entries.length !== 1 || entries[0].method !== 'cash') throw new Error('Use one cash payment to waive a shortfall.');
          const cash = entries[0];
          const result = await submit<{ payment: { id: string } }>('/api/v1/payments/collect-cash-due?view=sync', { orderId: sharedBill, expectedVersion, ...details, expectedDuePaise: breakdown.grandTotalPaise, ...cash, tenderedPaise: cash.tenderedPaise ?? cash.amountPaise, waiveShortfall: true });
          serverPaymentIds = [result.payment.id];
        } else {
          const result = await submit<{ payments: { id: string }[] }>('/api/v1/payments/settle?view=sync', { orderId: sharedBill, expectedVersion, ...details, splits: entries });
          serverPaymentIds = result.payments.map(p => p.id);
        }
      } catch (error) {
        if (error instanceof Error && error.message.includes('Bill changed')) {
          setPaymentOpen(false);
          await refreshActiveCollabOrder(sharedBill);
        }
        toast('error', error instanceof Error ? error.message : 'Check order history before collecting payment again.');
        throw error;
      } finally {
        settlement.current = null;
        sonnerToast.dismiss('payment-recovery');
      }
    }

    let resolvedCustomer = selectedCustomer?.customer ?? null;
    if (loyaltyAllowed && !resolvedCustomer && effectivePhone) {
      const cleanDigits = effectivePhone.replace(/\D/g, '');
      const existingMatches = await searchCustomers(effectivePhone).catch(() => []);
      resolvedCustomer =
        existingMatches.find((c) => c.phone.replace(/\D/g, '').endsWith(cleanDigits.slice(-10))) ??
        (await createOrUpdateCustomer({
          name: effectiveName || `Guest ${cleanDigits.slice(-4)}`,
          phone: effectivePhone,
        }));
    }

    const receiptBreakdownSnapshot =
      waivedPaise > 0
        ? {
            ...breakdown,
            roundOffPaise: breakdown.roundOffPaise - waivedPaise,
            grandTotalPaise: Math.max(0, breakdown.grandTotalPaise - waivedPaise),
          }
        : breakdown;

    if (waivedPaise > 0 || resolvedCustomer || effectivePhone) {
      await localDb.orders.update(ord.id, {
        ...(waivedPaise > 0
          ? {
              roundOffPaise: receiptBreakdownSnapshot.roundOffPaise,
              totalPaise: receiptBreakdownSnapshot.grandTotalPaise,
            }
          : {}),
        ...(resolvedCustomer
          ? {
              customerId: resolvedCustomer.id,
              customerName: resolvedCustomer.name,
              customerPhone: resolvedCustomer.phone,
            }
          : effectivePhone
          ? {
              customerName: effectiveName || 'Guest',
              customerPhone: effectivePhone,
            }
          : {}),
        updatedAt: new Date().toISOString(),
      });
    }

    const savedPayments =
      collectedSplits.length > 0
        ? await recordLocalPayments({
            customer,
            orderId: ord.id,
            splits: collectedSplits,
            serverPaymentIds,
            isOnline,
            waiveShortfall: mode === 'waive',
            changeAction: totalCashChangePaise > 0 ? changeAction : undefined,
            changeReturnedPaise,
          })
        : [];

    // Deduct recipe ingredients from local inventory (idempotent per order)
    try {
      const invRes = await consumeInventoryForOrder({
        orderId: ord.id,
        outletId,
        items: cart,
      });
      if (invRes.warnings.length > 0) {
        toast('info', invRes.warnings[0]);
      }
    } catch (invErr) {
      toast('info', invErr instanceof Error ? invErr.message : 'Inventory deduction skipped');
    }

    const splitTotalPaise = splits.reduce((sum, s) => sum + s.amountPaise, 0);
    const isFullySettled =
      mode !== 'partial' &&
      splitTotalPaise >= receiptBreakdownSnapshot.grandTotalPaise &&
      savedPayments.every((payment) => payment.status === 'Confirmed') &&
      !splits.some((split) => split.method === 'credit');

    if (orderType === 'dine_in' && selectedTableId && isFullySettled) {
      await updateLocalTableStatus(selectedTableId, 'free', null, !serverPaymentIds);
      setTables((prev) =>
        prev.map((t) =>
          t.id === selectedTableId ? { ...t, status: 'free', activeOrderId: null } : t,
        ),
      );
    }

    if (loyaltyAllowed && (effectiveName || effectivePhone)) {
      await cacheCustomer({ name: effectiveName || resolvedCustomer?.name || 'Guest', phone: effectivePhone });
    }

    // Phase 5 CRM: Wallet debit, change-to-wallet, partial due Khata, Coupon, Loyalty
    try {
      if (totalCashChangePaise > 0 && changeAction === 'wallet' && resolvedCustomer) {
        await recordWalletTransaction({
          idempotencyKey: `change-wallet-${ord.id}`,
          customerId: resolvedCustomer.id,
          type: 'credit',
          amountPaise: totalCashChangePaise,
          reason: `Cash change credited from bill ${ord.orderNumber}`,
          orderId: ord.id,
        });
      }
      const remainingDuePaise = Math.max(0, receiptBreakdownSnapshot.grandTotalPaise - splitTotalPaise);
      if (mode === 'partial' && remainingDuePaise > 0 && resolvedCustomer) {
        const partialRec = await createCreditReceivableForOrder({
          orderId: ord.id,
          orderNumber: ord.orderNumber,
          customerId: resolvedCustomer.id,
          customerName: resolvedCustomer.name,
          amountPaise: remainingDuePaise,
          outletId,
        });
        if (isOnline) {
          await apiAction('/api/v1/accounting/receivables', {
            method: 'POST',
            body: JSON.stringify({
              orderId: (await localDb.orders.get(ord.id))?.serverOrderId || undefined,
              orderNumber: ord.orderNumber,
              invoiceNumber: partialRec.invoiceNumber,
              customerId: resolvedCustomer.id,
              customerName: resolvedCustomer.name,
              amountPaise: remainingDuePaise,
              dueDate: partialRec.dueDate,
              idempotencyKey: `partial-due:${partialRec.invoiceNumber}`,
            }),
          }).catch(() => undefined);
        }
      }
      for (const s of splits) {
        if (s.method === 'wallet' && resolvedCustomer) {
          await debitWalletForOrder(ord.id, resolvedCustomer.id, s.amountPaise);
        }
        if (s.method === 'credit' && resolvedCustomer) {
          const rec = await createCreditReceivableForOrder({
            orderId: ord.id,
            orderNumber: ord.orderNumber,
            customerId: resolvedCustomer.id,
            customerName: resolvedCustomer.name,
            amountPaise: s.amountPaise,
            outletId,
          });
          if (isOnline) {
            await apiAction('/api/v1/accounting/receivables', {
              method: 'POST',
              body: JSON.stringify({
                orderId: (await localDb.orders.get(ord.id))?.serverOrderId || undefined,
                orderNumber: ord.orderNumber,
                invoiceNumber: rec.invoiceNumber,
                customerId: resolvedCustomer.id,
                customerName: resolvedCustomer.name,
                amountPaise: s.amountPaise,
                dueDate: rec.dueDate,
                idempotencyKey: `khata-create:${rec.invoiceNumber}`,
              }),
            }).catch(() => undefined);
          }
        }
      }
      if (appliedCouponId) {
        await recordCouponUsage({
          couponId: appliedCouponId,
          couponCode,
          customerId: selectedCustomer?.customer.id,
          orderId: ord.id,
          discountPaise: appliedCouponDiscountPaise,
        });
      }
      if (selectedCustomer) {
        if (pointsToRedeem > 0) {
          await redeemPointsForOrder({
            orderId: ord.id,
            customerId: selectedCustomer.customer.id,
            pointsToRedeem,
            billPaise: receiptBreakdownSnapshot.grandTotalPaise,
          });
        }
        await earnPointsForOrder({
          orderId: ord.id,
          customerId: selectedCustomer.customer.id,
          billPaise: receiptBreakdownSnapshot.grandTotalPaise,
          orderType,
          outletId,
        });
        await evaluateCustomerTier(selectedCustomer.customer.id, {
          lifetimeSpendPaise: receiptBreakdownSnapshot.grandTotalPaise,
          visits: 1,
          points: selectedCustomer.loyaltyPoints,
        });
        await qualifyAndRewardReferral(selectedCustomer.customer.id, ord.id);
      }
    } catch (crmErr) {
      toast('info', crmErr instanceof Error ? crmErr.message : 'CRM post-settlement update skipped');
    }

    // Phase 6 Accounting: Auto-post double-entry journal for settled POS sale
    try {
      await postPosSaleJournal({
        orderId: ord.id,
        orderNumber: ord.orderNumber,
        breakdown: receiptBreakdownSnapshot,
        splits,
      });
    } catch {
      // Never block POS settlement if accounting period is locked or unconfigured
    }

    const remainingAfterPartial = Math.max(0, receiptBreakdownSnapshot.grandTotalPaise - splitTotalPaise);
    const baseSummary = [
      ...savedPayments.map(
        (p) => `${p.method.toUpperCase()} ${formatRupees(p.amountPaise)} (${p.status})`,
      ),
      ...splits
        .filter((s) => s.method === 'credit')
        .map((s) => `CREDIT ${formatRupees(s.amountPaise)} (Khata)`),
    ].join(' + ');

    const tbl = tables.find((t) => t.id === selectedTableId);
    const paymentSummary =
      mode === 'partial' && remainingAfterPartial > 0
        ? `${baseSummary} · Due ${formatRupees(remainingAfterPartial)}${resolvedCustomer ? ` (${resolvedCustomer.phone})` : ''}`
        : totalCashChangePaise > 0
        ? `${baseSummary} · Change ${formatRupees(totalCashChangePaise)} (${
            changeAction === 'wallet'
              ? 'Added to Wallet'
              : changeAction === 'pending'
              ? 'Return Later'
              : 'Returned'
          })`
        : baseSummary;
    const billInput = {
      orderNumber: ord.orderNumber,
      tableName: tbl ? tbl.name : orderType === 'takeout' ? profile.pickupLabel.toUpperCase() : orderType.toUpperCase(),
      lines: cart,
      breakdown: receiptBreakdownSnapshot,
      paymentSummary,
    };
    setPaymentOpen(false);
    setTicketOpen(false);
    billEpoch.current++;
    setCart([]);
    resetBillDetails();
    setCollabOrderId(null);
    collabOrderIdRef.current = null;
    setCollabVersion(1);
    setCollabActivities([]);
    setCollabCancelStatus('none');
    setActiveOrderId(null);
    setActiveOrderNumber('NEW-BILL');
    setSelectedTableId('');
    setOrderType(profile.first);
    setCenterView(profile.first === 'dine_in' && tables.length ? 'floor' : 'menu');
    // A counter sale may still have a temporary number when payment finishes.
    // Sync alongside printer discovery, with a bounded wait for slow connections.
    const pendingNumber = isOnline && !existingLocalOrder?.serverOrderNumber;
    const sync = isOnline ? syncEngine.syncNow({ waitIfRunning: pendingNumber }).catch(() => undefined) : undefined;

    const activePrinters =
      isOnline && getToken()
        ? await serverPrinters().catch(() => [])
        : [];
    if (pendingNumber) {
      await Promise.race([sync, new Promise(resolve => setTimeout(resolve, 1800))]);
      const synced = await localDb.orders.get(ord.id).catch(() => undefined);
      billInput.orderNumber = synced?.serverOrderNumber || billInput.orderNumber;
    }
    const activeBillPrinter = canSettle ? activePrinters.find((p) => p.bills) : undefined;
    let printNote = '';
    let printErr = '';

    if (activeBillPrinter) {
      try {
        await submitBill(activeBillPrinter, billInput);
        printNote = ` Sent to ${activeBillPrinter.queue}.`;
      } catch (e) {
        printErr = e instanceof Error ? e.message : 'Check the print queue before retrying.';
      }
    } else {
      const billProfile = loadProfile('bill');
      let printedViaSerial = false;
      if (billProfile.method === 'serial' && thermal(billProfile.paper) && isWebSerialSupported()) {
        try {
          const outletBrand = await resolveOutletBrand();
          const payload = buildEscPosReceiptPayload({
            ...billInput,
            outletName: outletBrand.name,
            outletAddress: outletBrand.address,
            outletGstin: outletBrand.gstin,
            paperWidth: billProfile.paper,
          });
          printedViaSerial = await printViaAuthorizedWebSerial(payload, billProfile.baud);
          if (printedViaSerial) {
            printNote = ' Sent to serial printer.';
          }
        } catch (e) {
          printErr = e instanceof Error ? e.message : 'Serial print failed.';
        }
      }
      if (!printedViaSerial && !printErr) {
        printErr = 'No direct printer available. Check the connection and printer settings.';
      }
    }

    toast(
      'success',
      (mode === 'partial'
        ? `Partial payment ${formatRupees(splitTotalPaise)} saved for ${ord.orderNumber}. Due: ${formatRupees(remainingAfterPartial)}.`
        : mode === 'waive'
        ? `Bill ${ord.orderNumber} settled at ${formatRupees(receiptBreakdownSnapshot.grandTotalPaise)} (${formatRupees(waivedPaise)} round-off waived).`
        : isOnline
        ? `Bill ${ord.orderNumber} settled & syncing!`
        : `Bill ${ord.orderNumber} saved offline & queued for sync!`) + printNote,
    );
    if (printErr) {
      toast('error', `Bill ${ord.orderNumber} settled, but direct print failed: ${printErr} Reprint from Orders & EOD.`);
    }
  };

  const syncOfflineOrders = async () => {
    const res = await syncEngine.syncNow({ forceRetryFailed: true });
    if (res.skippedReason) {
      toast('info', `Sync skipped: ${res.skippedReason}`);
    } else {
      toast('success', `Synced ${res.synced} operation(s)${res.failed > 0 ? `, ${res.failed} failed` : ''}`);
    }
    await loadData();
  };

  return (
    <div {...(switchingTable ? { inert: '' } : {})} aria-busy={switchingTable} className={`register ${showMenu ? '' : 'ticket-only'} ${showOrder ? '' : 'menu-only'}`}>
      <div data-tour="pos-order-setup" className="register-bar">
        <div className="register-tools">
          <div className="order-modes switch-set">
            {([
              { id: 'dine_in', label: 'Dine-in', Icon: ForkKnife },
              { id: 'takeout', label: profile.pickupLabel, Icon: ShoppingBag },
              { id: 'delivery', label: 'Delivery', Icon: Moped },
            ] as const).filter(({id}) => profile.modes.includes(id) || id === orderType)
              .sort((a, b) => Number(b.id === profile.first) - Number(a.id === profile.first))
              .map(({ id, label, Icon }) => (
              <button key={id} type="button" aria-pressed={orderType === id} onClick={() => {
                if (switchingBill.current || sendingKotRef.current || pendingWrites.current) {
                  toast('info', 'Saving the current order. Try again in a moment.');
                  return;
                }
                if (id !== orderType && (activeOrderId || collabOrderId)) {
                  void switchBill(async () => { await parkBill(undefined, id, true); });
                  return;
                }
                const blocked = cart.find(line => !offeredFor(line.item, id));
                if (id !== orderType && blocked) {
                  toast('error', blocked.item.name + ' is unavailable for ' + label + '. Remove it before switching.');
                  return;
                }
                if (id !== 'dine_in') setSelectedTableId('');
                setOrderType(id);
                if (id === 'dine_in' && !selectedTableId) {
                  setShowMenu(true);
                  setCenterView('floor');
                } else if (id !== 'dine_in') setCenterView('menu');
              }}>
                <Icon weight="duotone" />{label}
              </button>
            ))}
          </div>
          {orderType === 'dine_in' && (
            <div className="register-table">
              <select aria-label="Select table" value={selectedTableId} onChange={e => void selectDiningTable(e.target.value)}>
                <option value="">Select table</option>
                {tables.map((table) => (
                  <option key={table.id} value={table.id} disabled={(table.status === 'reserved' && !table.activeOrderId) || Boolean(table.mergedIntoTableId) || (table.status !== 'free' && !table.activeOrderId && !isCollabMode && table.id !== selectedTableId)}>
                    {table.code} · {table.status === 'free' ? 'Available' : table.status === 'reserved' ? 'Reserved' : table.status === 'seated' ? 'Checked in' : 'Occupied'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => { setShowMenu(true); setCenterView((v) => (v === 'menu' ? 'floor' : 'menu')); }}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-[12px] font-medium transition-colors ${
                  centerView === 'floor'
                    ? 'bg-[#1D63ED] text-white'
                    : 'border border-[#E5E7EB] bg-white text-[#111827] hover:bg-[#F9FAFB]'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
                {centerView === 'floor' ? 'Back to Menu' : `Floor (${tables.length})`}
              </button>
            </div>
          )}
          <div className="register-queue flex flex-wrap items-center gap-2">
            {heldOrders.length > 0 && (
              <button
                type="button"
                aria-expanded={heldDrawerOpen} onClick={() => setHeldDrawerOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#FEF1E6] px-3 py-1.5 text-xs font-medium text-[#8C3B00]"
              >
                <PlayCircle className="h-3.5 w-3.5" /> {manualCount ? `Held (${manualCount})` : 'Saved drafts'}
              </button>
            )}
            {pendingSyncCount > 0 && (
              <button
                type="button"
                onClick={syncOfflineOrders}
                className="inline-flex items-center gap-1 rounded-full bg-[#0066CC] px-3 py-1.5 text-xs font-medium text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Sync ({pendingSyncCount})
              </button>
            )}

          </div>
          <div className="register-layout hidden poswide:flex">
            <button type="button" aria-label={showMenu ? 'Hide menu' : 'Show menu'} title={showMenu ? 'Hide menu' : 'Show menu'}
              aria-pressed={!showMenu} onClick={() => { setShowOrder(true); setShowMenu(!showMenu); }}>
              <SidebarSimple size={19} />
            </button>
            <button type="button" aria-label={showOrder ? 'Hide order' : 'Show order'} title={showOrder ? 'Hide order' : 'Show order'}
              aria-pressed={!showOrder} onClick={() => { setShowMenu(true); setShowOrder(!showOrder); setTicketOpen(false); }}>
              <Columns size={19} />
            </button>
          </div>
        </div>
        {heldDrawerOpen && heldOrders.length > 0 && (
          <div className="rounded-2xl border border-amber-200 bg-amber-50/80 p-3">
            <div className="mb-2 text-xs font-semibold text-amber-900">Saved bills · Select to resume</div>
            <div className="flex flex-wrap gap-2">
              {heldOrders.map((h) => (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => resumeHeldOrder(h)}
                  className="rounded-xl border border-amber-300 bg-white px-3 py-1.5 text-xs font-medium text-[#1B172B] hover:bg-amber-100"
                >
                  {manualHold(h) ? 'Held' : h.holdSource === 'switch' ? 'Auto-saved' : 'Previous draft'} · {h.label} · {h.savedAt}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
      <section data-tour="pos-menu-grid" className="catalog">
        <div className="catalog-search">
          <Search size={20} />
          <input ref={searchRef} value={search} onChange={(e) => {
            setSearch(e.target.value);
            if (centerView === 'floor' && e.target.value.trim()) setCenterView('menu');
          }} onKeyDown={(e) => {
            if (e.key !== 'Enter' || !search.trim()) return;
            const match = offered.find((item) => item.barcode?.toLowerCase() === search.trim().toLowerCase());
            if (match) {
              e.preventDefault();
              handleItemClick(match);
              setSearch('');
            }
          }} aria-label={profile.kitchen ? 'Search menu' : 'Search products'} placeholder={profile.kitchen ? 'Search menu or barcode' : 'Search products or scan barcode'} />
          {search
            ? <button type="button" aria-label="Clear search" onClick={() => setSearch('')}><X size={18} /></button>
            : <kbd>F2</kbd>}
        </div>
          {centerView === 'floor' && orderType === 'dine_in' ? (
            <div className="catalog-floor">
              <PosFloorGrid
                areas={areas}
                tables={tables}
                selectedArea={selectedArea}
                selectedTableId={selectedTableId}
                guestCount={guestCount}
                onSelectArea={setSelectedArea}
                onSelectTable={id => void selectDiningTable(id, true)}
                onChangeGuestCount={setGuestCount}
                onMergeTables={async (sourceTableId, targetTableId) => {
                  try {
                    await apiAction('/api/v1/tables/merge', {
                      method: 'POST',
                      body: JSON.stringify({ sourceTableId, targetTableId }),
                    });
                    setTables((prev) =>
                      prev.map((t) =>
                        t.id === sourceTableId
                          ? { ...t, mergedIntoTableId: targetTableId, status: 'running', activeOrderId: null }
                          : t,
                      ),
                    );
                    toast('success', 'Tables merged');
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : 'Unable to merge tables');
                  }
                }}
              />
            </div>
          ) : (
            <PosMenuGrid
              items={filteredItems}
              favorites={favorites}
              onToggleFavorite={toggleFavorite}
              allItemsCountByCat={allItemsCountByCat}
              categories={categories.filter(c => allItemsCountByCat.has(c.id))}
              selectedCat={selectedCat}
              onSelectCategory={setSelectedCat}
              totalItemsCount={offered.length}
              channelEmpty={items.length > 0 && offered.length === 0}
              loading={loadingMenu}
              outOfStockItemIds={outOfStockItemIds}
              strictStockPolicy={strictStockPolicy}
              cartQtyByItemId={cartQtyByItemId}
              onItemClick={handleItemClick}
              onDecrementItem={handleDecrementItem}
              onAddCustomItem={() => setCustomItemOpen(true)}
              onResetFilters={() => { setSearch(''); setSelectedCat('all'); }}
            />
          )}
        </section>

      {ticketOpen && <button type="button" aria-label="Dismiss order" tabIndex={-1} className="fixed inset-0 z-40 bg-slate-950/50 poswide:hidden" onClick={() => setTicketOpen(false)} />}
      <div data-tour="pos-ticket-register" role={ticketOpen ? 'dialog' : undefined} aria-modal={ticketOpen || undefined} aria-label={ticketOpen ? 'Current order' : undefined}
        className={`bill-dock ${ticketOpen ? 'is-open' : ''}`}>
        <div className="sticky top-0 z-10 flex items-center justify-between border-b border-slate-100 bg-white px-5 py-3 poswide:hidden"><span className="text-sm font-semibold text-slate-500">Order details</span><button type="button" onClick={() => setTicketOpen(false)} ref={closeTicket} aria-label="Close order" className="rounded-lg p-2 text-slate-600"><X className="h-5 w-5" /></button></div>
        <PosTicketRegister
          activeOrderNumber={activeOrderNumber}
          orderType={orderType}
          selectedTable={selectedTableObj}
          onOpenFloor={() => { setShowMenu(true); setTicketOpen(false); setCenterView('floor'); }}
          customerName={customerName}
          customerPhone={customerPhone}
          deliveryAddress={deliveryAddress}
          deliveryChargeRupees={deliveryChargeRupees}
          onChangeCustomerName={setCustomerName}
          onChangeCustomerPhone={setCustomerPhone}
          onChangeDeliveryAddress={setDeliveryAddress}
          onChangeDeliveryCharge={setDeliveryChargeRupees}
          selectedCustomer={selectedCustomer}
          onSelectCustomer={setSelectedCustomer}
          couponCode={couponCode}
          appliedCouponDiscountPaise={appliedCouponDiscountPaise}
          couponError={couponError}
          onApplyCoupon={async (code) => {
            setCouponError(null);
            if (isOnline) {
              try {
                const serverRes = await apiFetch<{
                  valid: boolean;
                  coupon?: { id: string; code: string };
                  discountPaise: number;
                  reason?: string;
                }>('/api/v1/adstudio/coupons/validate', {
                  method: 'POST',
                  body: JSON.stringify({ code, billPaise: breakdown.subtotalPaise, outletId }),
                });
                if (serverRes.valid && serverRes.coupon) {
                  setCouponCode(serverRes.coupon.code);
                  setAppliedCouponId(serverRes.coupon.id);
                  setAppliedCouponDiscountPaise(serverRes.discountPaise);
                  toast('success', `Coupon ${serverRes.coupon.code} applied`);
                  return;
                }
                if (serverRes.reason && !serverRes.reason.includes('not found')) {
                  setCouponError(serverRes.reason);
                  return;
                }
              } catch {
                // Fallback to local cached coupon engine
              }
            }
            const res = await validateCoupon({
              code,
              billPaise: breakdown.subtotalPaise,
              orderType,
              outletId,
              customerId: selectedCustomer?.customer.id,
              customerTierId: selectedCustomer?.customer.tierId,
              lines: cart,
            });
            if (!res.valid || !res.coupon) {
              setCouponError(res.reason || 'Invalid coupon');
              return;
            }
            setCouponCode(res.coupon.code);
            setAppliedCouponId(res.coupon.id);
            setAppliedCouponDiscountPaise(res.discountPaise);
            toast('success', `Coupon ${res.coupon.code} applied`);
          }}
          onClearCoupon={() => {
            setCouponCode('');
            setAppliedCouponId(null);
            setAppliedCouponDiscountPaise(0);
            setCouponError(null);
          }}
          pointsToRedeem={pointsToRedeem}
          onChangePointsToRedeem={setPointsToRedeem}
          cart={cart}
          onUpdateQty={(lineId, delta) => {
            void handleUpdateCartQty(lineId, delta);
          }}
          onUpdateNote={handleUpdateCartNote}
          onUpdateItemDiscount={(lineId, discountPaise) =>
            setCart((p) =>
              p.map((l) => (l.lineId === lineId ? { ...l, itemDiscountPaise: discountPaise } : l)),
            )
          }
          discountType={discountType}
          discountInput={discountInput}
          serviceChargeRate={serviceChargeRate}
          useIgst={useIgst}
          onChangeDiscountType={setDiscountType}
          onChangeDiscountInput={(v) => { adjustmentsEdited.current = true; setDiscountInput(v); }}
          onChangeServiceChargeRate={(v) => { adjustmentsEdited.current = true; setServiceChargeRate(v); }}
          onToggleIgst={setUseIgst}
          breakdown={breakdown}
          onHoldOrder={() => { void handleHoldOrder(); }}
          onKotAndHold={kitchenEnabled ? handleKotAndHold : undefined}
          onRequestClear={() => setConfirmClearOpen(true)}
          pickupLabel={profile.pickupLabel}
          onSendKot={kitchenEnabled ? handleSendKot : undefined}
          onSettle={openPaymentScreen}
          isCollaborative={Boolean(isCollabMode && collabOrderId)}
          orderVersion={collabVersion}
          collabConnected={collabConnected}
          cancellationStatus={collabCancelStatus}
          activities={collabActivities}
          activityCount={activityCount}
          canSettle={canSettle}
          canGiveDiscount={canGiveDiscount}
          canVoidBill={canVoidBill}
          onRequestVoid={
            isCollabMode && collabOrderId
              ? () => {
                  setVoidReasonText('');
                  setVoidModalOpen(true);
                }
              : undefined
          }
          onMarkBilled={
            isCollabMode && collabOrderId && canSettle
              ? async () => {
                  try {
                    await markCollaborativeOrderBilled(collabOrderId);
                    await refreshActiveCollabOrder(collabOrderId);
                    toast('success', `Order ${activeOrderNumber} marked billed for reception checkout`);
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : 'Unable to mark order billed');
                  }
                }
              : undefined
          }
        />
      </div>
      <button type="button" onClick={() => setTicketOpen(true)} ref={orderShortcut} aria-expanded={ticketOpen} className="order-shortcut flex items-center justify-between rounded-2xl bg-[#163c34] px-5 py-3.5 text-left text-white shadow-xl poswide:hidden" aria-label="Open current order">
        <span className="flex items-center gap-3"><span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10"><ShoppingBag className="h-5 w-5" /></span><span><span className="block text-sm font-bold">Current order</span><span className="block text-xs text-slate-300">{itemCountLabel} · Review bill</span></span></span><span className="text-base font-bold">{formatRupees(breakdown.grandTotalPaise)}</span>
      </button>

      {customizingItem && (
        <ItemCustomizeModal
          item={customizingItem}
          onClose={() => setCustomizingItem(null)}
          onAdd={(line) => {
            void handleAddLineDirect(line);
          }}
        />
      )}

      <PaymentModal
        open={paymentOpen}
        orderNumber={activeOrderNumber}
        breakdown={breakdown}
        upiQrPayload={upiQrPayload}
        customerWalletPaise={selectedCustomer?.walletBalancePaise ?? 0}
        hasCustomer={Boolean(selectedCustomer)}
        initialCustomerName={selectedCustomer?.customer.name || customerName}
        initialCustomerPhone={selectedCustomer?.customer.phone || customerPhone}
        onRequestUpiQr={handleRequestUpiQr}
        onClose={() => setPaymentOpen(false)}
        onSettle={handleSettleSplits}
      />

      <ConfirmDialog
        open={confirmClearOpen}
        title="Clear running cart?"
        description="This will remove all items from the current unsaved cart."
        confirmLabel="Clear Cart"
        danger
        onCancel={() => setConfirmClearOpen(false)}
        onConfirm={() => {
          setCart([]);
          resetBillDetails();
          setActiveOrderId(null);
          setActiveOrderNumber('NEW-BILL');
          setConfirmClearOpen(false);
          toast('info', 'Cart cleared');
        }}
      />

      {customItemOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1C1C1E]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={handleAddCustomItem}
            className="w-full max-w-md space-y-4 rounded-[24px] border border-[#E5E5EA] bg-white p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E5EA] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#1C1C1E]">{profile.kitchen ? 'Add Custom Item (Bill Without Menu)' : 'Add custom product'}</h3>
                <p className="text-xs text-[#636366]">Instantly add an open item to the current bill.</p>
              </div>
              <button
                type="button"
                onClick={() => setCustomItemOpen(false)}
                className="rounded-full bg-[#F2F2F7] px-2.5 py-1 text-xs font-semibold text-[#48484A] hover:bg-[#E5E5EA]"
              >
                Close
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block sm:col-span-2">
                <span className="mb-1 block text-xs font-semibold text-[#636366]">Item Name *</span>
                <input
                  value={customItemForm.name}
                  onChange={(e) => setCustomItemForm({ ...customItemForm, name: e.target.value })}
                  placeholder="e.g. Special Thali / Extra Packaging"
                  required
                  autoFocus
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#636366]">Price (₹) *</span>
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  value={customItemForm.priceRupees}
                  onChange={(e) => setCustomItemForm({ ...customItemForm, priceRupees: e.target.value })}
                  placeholder="150"
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#636366]">Quantity *</span>
                <input
                  type="number"
                  min="1"
                  value={customItemForm.qty}
                  onChange={(e) => setCustomItemForm({ ...customItemForm, qty: e.target.value })}
                  required
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#636366]">GST Tax Rate</span>
                <select
                  value={customItemForm.gstRate}
                  onChange={(e) => setCustomItemForm({ ...customItemForm, gstRate: e.target.value })}
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                >
                  <option value="0">GST 0%</option>
                  <option value="5">GST 5%</option>
                  <option value="12">GST 12%</option>
                  <option value="18">GST 18%</option>
                  <option value="28">GST 28%</option>
                </select>
              </label>
              {profile.kitchen && <label className="block">
                <span className="mb-1 block text-xs font-semibold text-[#636366]">Dietary Type</span>
                <select
                  value={customItemForm.dietaryType}
                  onChange={(e) =>
                    setCustomItemForm({
                      ...customItemForm,
                      dietaryType: e.target.value as 'veg' | 'non_veg' | 'egg',
                    })
                  }
                  className="w-full rounded-xl border border-[#E5E5EA] bg-[#F2F2F7] px-3 py-2 text-sm text-[#1C1C1E] outline-none focus:border-[#0066CC] focus:bg-white"
                >
                  <option value="veg">Veg</option>
                  <option value="non_veg">Non-Veg</option>
                  <option value="egg">Egg</option>
                </select>
              </label>}
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E5E5EA] pt-4">
              <button
                type="button"
                onClick={() => setCustomItemOpen(false)}
                className="rounded-full border border-[#E5E5EA] bg-[#F2F2F7] px-4 py-2 text-xs font-semibold text-[#1C1C1E] hover:bg-[#E5E5EA]"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-full bg-[#0066CC] px-5 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#0052A3]"
              >
                Add to Bill
              </button>
            </div>
          </form>
        </div>
      )}

      {voidModalOpen && collabOrderId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <div className="w-full max-w-md space-y-4 rounded-2xl border border-[#E5E7EB] bg-white p-6 shadow-2xl">
            <h3 className="text-base font-bold text-[#111827]">
              {canVoidBill ? `Void Table Order ${activeOrderNumber}` : `Request Order Cancellation`}
            </h3>
            <p className="text-xs text-[#4B5563]">
              {canVoidBill
                ? 'This will void the active order across all waiter devices and free the table.'
                : 'Waiter cancellations require Reception / Manager approval. Enter a reason below.'}
            </p>
            <textarea
              rows={3}
              value={voidReasonText}
              onChange={(e) => setVoidReasonText(e.target.value)}
              placeholder="Reason (e.g. Guest changed table or cancelled)"
              className="w-full rounded-xl border border-[#D1D5DB] bg-[#F9FAFB] px-3 py-2 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setVoidModalOpen(false)}
                className="rounded-lg border border-[#D1D5DB] px-4 py-2 text-xs font-semibold text-[#111827]"
              >
                Keep Order
              </button>
              <button
                type="button"
                disabled={!voidReasonText.trim()}
                onClick={async () => {
                  const reason = voidReasonText.trim();
                  if (!reason) return;
                  try {
                    if (canVoidBill) {
                      await apiAction(`/api/v1/orders/${encodeURIComponent(collabOrderId)}/void`, {
                        method: 'POST',
                        body: JSON.stringify({ reason }),
                      });
                      billEpoch.current++;
                      setCart([]);
                      resetBillDetails();
                      setCollabOrderId(null);
                      collabOrderIdRef.current = null;
                      setCollabActivities([]);
                      setCollabCancelStatus('none');
                      setActiveOrderId(null);
                      setActiveOrderNumber('NEW-BILL');
                      setSelectedTableId('');
                      toast('success', `Order ${activeOrderNumber} voided`);
                    } else {
                      await requestCollaborativeOrderVoid(collabOrderId, reason);
                      await refreshActiveCollabOrder(collabOrderId);
                      toast('info', 'Cancellation request sent to Reception / Manager');
                    }
                    setVoidModalOpen(false);
                  } catch (e) {
                    toast('error', e instanceof Error ? e.message : 'Unable to process request');
                  }
                }}
                className="rounded-lg bg-[#1D63ED] px-4 py-2 text-xs font-semibold text-white disabled:opacity-45"
              >
                {canVoidBill ? 'Confirm Void' : 'Send Approval Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastContainer toasts={toasts} onDismiss={(id) => setToasts((p) => p.filter((t) => t.id !== id))} />
    </div>
  );
}
