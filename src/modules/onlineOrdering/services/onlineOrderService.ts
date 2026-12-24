import { calculateBill, computeLineUnitPaise } from '../../../services/billing';
import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { createLocalKotTicket } from '../../../services/offline/localKotRepository';
import { createLocalOrder } from '../../../services/offline/localOrderRepository';
import { recordLocalPayments } from '../../../services/offline/localPaymentRepository';
import { enqueueSyncOperation } from '../../../services/offline/syncQueueRepository';
import type { CartLine, OrderType, PaymentMethod } from '../../../types/pos';
import { postPosSaleJournal, reversePosSaleJournal } from '../../accounting/services/posAccountingService';
import { createOrUpdateCustomer } from '../../crm/repositories/crmRepository';
import { recordCouponUsage, validateCoupon } from '../../crm/services/couponService';
import { consumeInventoryForOrder, reverseInventoryForOrder } from '../../inventory/services/posInventoryService';
import { ensureOnlineMenuSettings } from '../repositories/onlineOrderingRepository';
import type {
  OnlineOrderEvent,
  OnlineOrderItemSnapshot,
  OnlineOrderRecord,
  OnlineOrderSource,
  OnlineOrderStatus,
  OnlineOrderType,
  OnlinePaymentMethod,
} from '../types/onlineOrdering';
import { dispatchOrderNotification } from './notificationService';
import {
  cancelOnlinePayment,
  confirmOnlinePayment,
  failOnlinePayment,
  initiateOnlinePayment,
  refundOnlinePayment,
} from './paymentGatewayService';
import { loadPublicOutletMenu } from './publicMenuService';
import { resolveQrToken } from './qrCodeService';

export interface PlaceOnlineOrderInput {
  outletSlug: string;
  source: OnlineOrderSource;
  orderType: OnlineOrderType;
  qrToken?: string | null;
  tableCode?: string | null;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customerNotes?: string;
  pickupTime?: string;
  pickupInstructions?: string;
  deliveryAddress?: string;
  couponCode?: string;
  paymentMethod: OnlinePaymentMethod;
  lines: CartLine[];
  idempotencyKey?: string;
  marketingConsent?: boolean;
}

const VALID_TRANSITIONS: Record<OnlineOrderStatus, OnlineOrderStatus[]> = {
  awaiting_payment: ['pending', 'payment_failed', 'cancelled'],
  payment_failed: ['awaiting_payment', 'cancelled'],
  pending: ['accepted', 'rejected', 'cancelled'],
  accepted: ['preparing', 'cancelled'],
  preparing: ['ready', 'cancelled'],
  ready: ['completed', 'cancelled'],
  completed: [],
  rejected: [],
  cancelled: [],
};

function mapOnlineOrderTypeToPos(t: OnlineOrderType): OrderType {
  if (t === 'dine_in') return 'dine_in';
  if (t === 'delivery') return 'delivery';
  return 'takeout';
}

function mapOnlinePaymentToPosMethod(m: OnlinePaymentMethod): PaymentMethod {
  if (m === 'upi') return 'upi';
  if (m === 'online_gateway') return 'card';
  return 'cash';
}

async function appendOrderEvent(
  orderId: string,
  outletId: string,
  eventType: string,
  actorType: OnlineOrderEvent['actorType'],
  actorId: string,
  fromStatus?: OnlineOrderStatus,
  toStatus?: OnlineOrderStatus,
  note?: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.onlineOrderEvents.put({
    id: crypto.randomUUID(),
    orderId,
    outletId,
    eventType,
    fromStatus,
    toStatus,
    actorType,
    actorId,
    note,
    createdAt: new Date().toISOString(),
  });
}

export async function placeOnlineOrder(
  input: PlaceOnlineOrderInput,
  db: PosLocalDatabase = localDb,
): Promise<OnlineOrderRecord> {
  await db.isReady();
  const idempotencyKey = input.idempotencyKey || crypto.randomUUID();
  const existing = await db.onlineOrders.where('idempotencyKey').equals(idempotencyKey).first();
  if (existing) {
    return existing;
  }

  if (!input.lines || input.lines.length === 0) {
    throw new Error('Cart cannot be empty');
  }
  const customerName = input.customerName.trim();
  const customerPhone = input.customerPhone.trim();
  if (!customerName || customerPhone.length < 6) {
    throw new Error('Valid customer name and phone number are required');
  }

  // Validate QR binding if order came through QR
  let resolvedTableId: string | null = null;
  let resolvedTableCode: string | null = input.tableCode ?? null;
  let resolvedOrderType: OnlineOrderType = input.orderType;

  if (input.qrToken) {
    const qrCtx = await resolveQrToken(input.qrToken, db);
    if (qrCtx.outletSlug !== input.outletSlug) {
      throw new Error('QR code does not belong to this outlet');
    }
    if (qrCtx.qr.qrType === 'table_ordering') {
      if (input.tableCode && qrCtx.tableCode && input.tableCode !== qrCtx.tableCode) {
        throw new Error('Table parameter cannot override QR-bound table');
      }
      resolvedTableId = qrCtx.tableId ?? null;
      resolvedTableCode = qrCtx.tableCode ?? null;
      resolvedOrderType = 'dine_in';
    }
  }

  const publicMenu = await loadPublicOutletMenu(input.outletSlug, resolvedTableCode || undefined, db);
  const settings = await ensureOnlineMenuSettings(publicMenu.outlet.outletId, db);

  if (resolvedOrderType === 'dine_in' && !settings.dineInEnabled) {
    throw new Error('Dine-in online ordering is disabled for this outlet');
  }
  if (resolvedOrderType === 'takeaway' && !settings.takeawayEnabled) {
    throw new Error('Takeaway ordering is disabled for this outlet');
  }
  if (resolvedOrderType === 'pickup' && !settings.pickupEnabled) {
    throw new Error('Pickup ordering is disabled for this outlet');
  }
  if (resolvedOrderType === 'delivery' && !settings.deliveryEnabled) {
    throw new Error('Delivery ordering is disabled for this outlet');
  }
  if (!settings.enabledPaymentMethods.includes(input.paymentMethod)) {
    throw new Error(`Payment method ${input.paymentMethod} is not enabled for this outlet`);
  }
  if (resolvedOrderType === 'dine_in') {
    if (!resolvedTableCode && !resolvedTableId) {
      throw new Error('Please select a table for dine-in order');
    }
    if (!resolvedTableId && publicMenu.table) {
      resolvedTableId = publicMenu.table.id;
      resolvedTableCode = publicMenu.table.code;
    }
    if (!resolvedTableId) {
      resolvedTableId = resolvedTableCode || 'TABLE-ONLINE';
    }
  }

  // Re-price lines from authoritative outlet effective menu (never trust client price)
  const menuById = new Map(publicMenu.items.map((m) => [m.id, m]));
  const authoritativeLines: CartLine[] = input.lines.map((line) => {
    const authoritative = menuById.get(line.item.id);
    if (!authoritative) {
      throw new Error(`Item "${line.item.name}" is not available at this outlet`);
    }
    if (!authoritative.isAvailable) {
      throw new Error(`"${authoritative.name}" is currently out of stock`);
    }
    const matchedVariant = line.variantName
      ? authoritative.variants?.find((v) => v.name === line.variantName)
      : undefined;
    const unitPricePaise = matchedVariant ? matchedVariant.pricePaise : authoritative.basePricePaise;
    const validAddons = (line.addons || []).map((a) => {
      const authAddon = authoritative.addons?.find((m) => m.id === a.id);
      return authAddon
        ? { id: authAddon.id, name: authAddon.name, pricePaise: authAddon.pricePaise }
        : a;
    });
    return {
      ...line,
      item: authoritative,
      unitPricePaise,
      addons: validAddons,
      itemDiscountPaise: 0,
      kotSentQty: 0,
    };
  });

  const preDiscountBill = calculateBill(authoritativeLines, {
    discountType: 'flat',
    discountValue: 0,
  });

  if (preDiscountBill.grandTotalPaise < settings.minOrderPaise) {
    throw new Error(
      `Minimum order amount is ₹${(settings.minOrderPaise / 100).toFixed(2)}`,
    );
  }
  if (settings.maxOrderPaise > 0 && preDiscountBill.grandTotalPaise > settings.maxOrderPaise) {
    throw new Error(
      `Maximum online order amount is ₹${(settings.maxOrderPaise / 100).toFixed(2)}`,
    );
  }

  // CRM customer lookup / creation
  const crmCustomer = await createOrUpdateCustomer(
    {
      name: customerName,
      phone: customerPhone,
      email: input.customerEmail,
      preferredOutletId: settings.outletId,
      preferredOrderType: mapOnlineOrderTypeToPos(resolvedOrderType),
      consent: input.marketingConsent
        ? { whatsappOptIn: true, smsOptIn: true, emailOptIn: Boolean(input.customerEmail) }
        : undefined,
    },
    db,
  );

  // Validate coupon via Phase 5 engine
  let couponDiscountPaise = 0;
  let validatedCouponId: string | null = null;
  let validatedCouponCode: string | undefined;
  if (input.couponCode && input.couponCode.trim()) {
    const couponRes = await validateCoupon(
      {
        code: input.couponCode,
        billPaise: preDiscountBill.subtotalPaise,
        orderType: mapOnlineOrderTypeToPos(resolvedOrderType),
        outletId: settings.outletId,
        customerId: crmCustomer.id,
        customerTierId: crmCustomer.tierId,
        lines: authoritativeLines,
      },
      db,
    );
    if (!couponRes.valid || !couponRes.coupon) {
      throw new Error(couponRes.reason || 'Invalid coupon code');
    }
    couponDiscountPaise = couponRes.discountPaise;
    validatedCouponId = couponRes.coupon.id;
    validatedCouponCode = couponRes.coupon.code;
  }

  const finalBill = calculateBill(authoritativeLines, {
    discountType: 'flat',
    discountValue: couponDiscountPaise,
  });

  const localOrderId = crypto.randomUUID();
  const trackingToken = `trk_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;

  const localOrder = await createLocalOrder(
    {
      localOrderId,
      orderType: mapOnlineOrderTypeToPos(resolvedOrderType),
      tableId: resolvedTableId,
      customerId: crmCustomer.id,
      customerName,
      customerPhone,
      deliveryAddress: input.deliveryAddress,
      items: authoritativeLines,
      discountType: 'flat',
      discountValue: couponDiscountPaise,
      orderStatus: 'open',
      enqueueSync: false,
    },
    db,
  );

  // Stamp outletId, source & trackingToken onto unified LocalOrder
  await db.orders.update(localOrder.id, {
    outletId: settings.outletId,
    source: input.source,
    trackingToken,
    metadata: {
      onlineOrderType: resolvedOrderType,
      tableCode: resolvedTableCode,
      qrToken: input.qrToken ?? null,
    },
  });

  if (validatedCouponId && validatedCouponCode && couponDiscountPaise > 0) {
    await recordCouponUsage(
      {
        couponId: validatedCouponId,
        couponCode: validatedCouponCode,
        customerId: crmCustomer.id,
        orderId: localOrder.id,
        discountPaise: couponDiscountPaise,
      },
      db,
    );
  }

  const payment = await initiateOnlinePayment(
    {
      orderId: localOrder.id,
      outletId: settings.outletId,
      method: input.paymentMethod,
      amountPaise: finalBill.grandTotalPaise,
      idempotencyKey: `pay:${idempotencyKey}`,
    },
    db,
  );

  const initialStatus: OnlineOrderStatus =
    input.paymentMethod === 'cash_at_outlet' || input.paymentMethod === 'pay_at_pickup'
      ? 'pending'
      : 'awaiting_payment';

  const itemsSnapshot: OnlineOrderItemSnapshot[] = authoritativeLines.map((l) => {
    const unit = computeLineUnitPaise(l);
    return {
      lineId: l.lineId,
      itemId: l.item.id,
      itemName: l.item.name,
      variantName: l.variantName,
      unitPricePaise: unit,
      addons: l.addons,
      quantity: l.quantity,
      notes: l.notes,
      gstRate: l.item.gstRate,
      gstMode: l.item.gstMode,
      lineTotalPaise: unit * l.quantity,
    };
  });

  const now = new Date().toISOString();
  const isNavigatorOnline = typeof navigator === 'undefined' ? true : navigator.onLine;
  const onlineOrder: OnlineOrderRecord = {
    id: localOrder.id,
    orderId: localOrder.id,
    orderNumber: localOrder.orderNumber,
    trackingToken,
    organizationId: settings.organizationId,
    brandId: settings.brandId,
    outletId: settings.outletId,
    outletName: settings.displayName,
    source: input.source,
    orderType: resolvedOrderType,
    tableId: resolvedTableId,
    tableCode: resolvedTableCode,
    qrToken: input.qrToken ?? null,
    customerId: crmCustomer.id,
    customerName,
    customerPhone,
    customerEmail: input.customerEmail,
    customerNotes: input.customerNotes,
    pickupTime: input.pickupTime,
    pickupInstructions: input.pickupInstructions,
    deliveryAddress: input.deliveryAddress,
    couponCode: validatedCouponCode,
    couponDiscountPaise,
    subtotalPaise: finalBill.subtotalPaise,
    discountPaise: finalBill.totalDiscountPaise,
    taxPaise: finalBill.gstPaise,
    serviceChargePaise: finalBill.serviceChargePaise,
    deliveryChargePaise: finalBill.deliveryChargePaise,
    roundOffPaise: finalBill.roundOffPaise,
    totalPaise: finalBill.grandTotalPaise,
    paymentMethod: input.paymentMethod,
    paymentStatus: payment.status,
    onlineStatus: initialStatus,
    estimatedPrepMinutes: settings.estimatedPrepMinutes,
    itemsSnapshot,
    idempotencyKey,
    inventoryConsumed: false,
    accountingPosted: false,
    kotCreated: false,
    submissionState: isNavigatorOnline ? 'local_pending' : 'local_pending',
    createdAt: now,
    updatedAt: now,
  };

  await db.onlineOrders.put(onlineOrder);
  await appendOrderEvent(
    onlineOrder.orderId,
    onlineOrder.outletId,
    'order.placed',
    'customer',
    crmCustomer.id,
    undefined,
    initialStatus,
    `Placed via ${input.source}`,
    db,
  );

  await enqueueSyncOperation(
    {
      entityType: 'online_order',
      entityId: onlineOrder.orderId,
      action: 'create',
      payload: {
        orderId: onlineOrder.orderId,
        outletId: onlineOrder.outletId,
        source: onlineOrder.source,
        totalPaise: onlineOrder.totalPaise,
      },
      idempotencyKey: `sync:online_order:${idempotencyKey}`,
    },
    db,
  );

  await dispatchOrderNotification(
    {
      orderId: onlineOrder.orderId,
      outletId: onlineOrder.outletId,
      event: 'order.placed',
      recipient: customerPhone,
      message: `Order ${onlineOrder.orderNumber} received at ${onlineOrder.outletName}.`,
    },
    db,
  );

  return onlineOrder;
}

export async function confirmOnlineOrderPayment(
  orderId: string,
  providerReference: string,
  options: { isSimulated?: boolean; actorId?: string } = {},
  db: PosLocalDatabase = localDb,
): Promise<OnlineOrderRecord> {
  const rec = await db.onlineOrders.get(orderId);
  if (!rec) throw new Error('Online order not found');

  const payment = await db.onlinePayments.where('orderId').equals(orderId).first();
  if (!payment) throw new Error('Online payment record not found');

  const confirmedPay = await confirmOnlinePayment(
    payment.id,
    providerReference,
    { isSimulated: options.isSimulated },
    db,
  );

  const localOrder = await db.orders.get(orderId);
  if (localOrder) {
    await recordLocalPayments(
      {
        orderId,
        isOnline: true,
        splits: [
          {
            id: confirmedPay.id,
            method: mapOnlinePaymentToPosMethod(rec.paymentMethod),
            amountPaise: rec.totalPaise,
            reference: confirmedPay.providerReference || undefined,
            verified: true,
          },
        ],
      },
      db,
    );

    if (!rec.accountingPosted) {
      const breakdown = calculateBill(localOrder.items, {
        discountType: 'flat',
        discountValue: rec.discountPaise,
      });
      await postPosSaleJournal(
        {
          orderId,
          orderNumber: rec.orderNumber,
          breakdown,
          splits: [
            {
              id: confirmedPay.id,
              method: mapOnlinePaymentToPosMethod(rec.paymentMethod),
              amountPaise: rec.totalPaise,
              reference: confirmedPay.providerReference || undefined,
              verified: !confirmedPay.isSimulated,
            },
          ],
          createdBy: options.actorId || 'online-checkout',
        },
        db,
      );
    }
  }

  const nextStatus: OnlineOrderStatus =
    rec.onlineStatus === 'awaiting_payment' || rec.onlineStatus === 'payment_failed'
      ? 'pending'
      : rec.onlineStatus;

  const updated: OnlineOrderRecord = {
    ...rec,
    paymentStatus: 'confirmed',
    onlineStatus: nextStatus,
    accountingPosted: true,
    updatedAt: new Date().toISOString(),
  };
  await db.onlineOrders.put(updated);
  await appendOrderEvent(
    orderId,
    rec.outletId,
    'payment.confirmed',
    'system',
    options.actorId || 'payment-gateway',
    rec.onlineStatus,
    nextStatus,
    `Payment confirmed (${confirmedPay.isSimulated ? 'SIMULATED' : 'VERIFIED'})`,
    db,
  );
  return updated;
}

export async function failOnlineOrderPayment(
  orderId: string,
  reason: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlineOrderRecord> {
  const rec = await db.onlineOrders.get(orderId);
  if (!rec) throw new Error('Online order not found');
  const payment = await db.onlinePayments.where('orderId').equals(orderId).first();
  if (payment) {
    await failOnlinePayment(payment.id, reason, db);
  }
  const updated: OnlineOrderRecord = {
    ...rec,
    paymentStatus: 'failed',
    onlineStatus: 'payment_failed',
    updatedAt: new Date().toISOString(),
  };
  await db.onlineOrders.put(updated);
  await appendOrderEvent(
    orderId,
    rec.outletId,
    'payment.failed',
    'system',
    'payment-gateway',
    rec.onlineStatus,
    'payment_failed',
    reason,
    db,
  );
  return updated;
}

export async function transitionOnlineOrderStatus(
  input: {
    orderId: string;
    nextStatus: OnlineOrderStatus;
    actorType: 'staff' | 'customer' | 'system';
    actorId: string;
    reason?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<OnlineOrderRecord> {
  const rec = await db.onlineOrders.get(input.orderId);
  if (!rec) throw new Error('Online order not found');

  const allowed = VALID_TRANSITIONS[rec.onlineStatus] ?? [];
  if (!allowed.includes(input.nextStatus)) {
    throw new Error(`Invalid status transition from ${rec.onlineStatus} to ${input.nextStatus}`);
  }

  if (input.actorType === 'customer' && input.nextStatus === 'cancelled') {
    const settings = await ensureOnlineMenuSettings(rec.outletId, db);
    if (!settings.allowCancelBeforePreparing && rec.onlineStatus !== 'pending') {
      throw new Error('Customer cancellation is not allowed once accepted');
    }
    if (rec.onlineStatus === 'preparing' || rec.onlineStatus === 'ready') {
      throw new Error('Order cannot be cancelled by customer once kitchen preparation has started');
    }
  }

  const localOrder = await db.orders.get(rec.orderId);
  let inventoryConsumed = rec.inventoryConsumed;
  let kotCreated = rec.kotCreated;
  let accountingPosted = rec.accountingPosted;
  let paymentStatus = rec.paymentStatus;

  // Generate KOT & deduct inventory on accept or preparing (idempotent)
  if ((input.nextStatus === 'accepted' || input.nextStatus === 'preparing') && localOrder) {
    if (!kotCreated && (await db.moOutlets.get(rec.outletId))?.outletType !== 'shop') {
      await createLocalKotTicket(
        {
          orderId: localOrder.id,
          items: localOrder.items,
          kotType: 'new',
          operationId: `online_kot:${localOrder.id}`,
        },
        db,
      );
      kotCreated = true;
    }
    if (!inventoryConsumed) {
      await consumeInventoryForOrder(
        {
          orderId: localOrder.id,
          outletId: rec.outletId,
          items: localOrder.items,
          userId: input.actorId,
        },
        db,
      );
      inventoryConsumed = true;
    }
    if (kotCreated) await db.orders.update(localOrder.id, {
      orderStatus: 'kot_sent',
      updatedAt: new Date().toISOString(),
    });
  }

  if (input.nextStatus === 'completed' && localOrder) {
    await db.orders.update(localOrder.id, {
      orderStatus: 'settled',
      updatedAt: new Date().toISOString(),
    });
  }

  // Handle cancel / reject reversals
  if (input.nextStatus === 'cancelled' || input.nextStatus === 'rejected') {
    if (inventoryConsumed) {
      await reverseInventoryForOrder(
        {
          orderId: rec.orderId,
          outletId: rec.outletId,
          reason: input.reason || `Online order ${input.nextStatus}`,
          userId: input.actorId,
        },
        db,
      );
      inventoryConsumed = false;
    }
    if (accountingPosted) {
      await reversePosSaleJournal(
        rec.orderId,
        input.reason || `Online order ${input.nextStatus}`,
        input.actorId,
        db,
      );
      accountingPosted = false;
    }
    const payment = await db.onlinePayments.where('orderId').equals(rec.orderId).first();
    if (payment) {
      if (payment.status === 'confirmed') {
        await refundOnlinePayment(payment.id, input.reason || 'Order cancelled', db);
        paymentStatus = 'refunded';
      } else if (payment.status === 'pending' || payment.status === 'initiated') {
        await cancelOnlinePayment(payment.id, db);
        paymentStatus = 'cancelled';
      }
    }
    if (localOrder) {
      await db.orders.update(localOrder.id, {
        orderStatus: 'void',
        voidReason: input.reason || `Online order ${input.nextStatus}`,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  const updated: OnlineOrderRecord = {
    ...rec,
    onlineStatus: input.nextStatus,
    inventoryConsumed,
    kotCreated,
    accountingPosted,
    paymentStatus,
    rejectionReason: input.nextStatus === 'rejected' ? input.reason : rec.rejectionReason,
    cancellationReason: input.nextStatus === 'cancelled' ? input.reason : rec.cancellationReason,
    updatedAt: new Date().toISOString(),
  };
  await db.onlineOrders.put(updated);
  await appendOrderEvent(
    rec.orderId,
    rec.outletId,
    `order.${input.nextStatus}`,
    input.actorType,
    input.actorId,
    rec.onlineStatus,
    input.nextStatus,
    input.reason,
    db,
  );

  await dispatchOrderNotification(
    {
      orderId: rec.orderId,
      outletId: rec.outletId,
      event: `order.${input.nextStatus}`,
      recipient: rec.customerPhone,
      message: `Order ${rec.orderNumber} is now ${input.nextStatus.toUpperCase()}.`,
    },
    db,
  );

  return updated;
}

export interface PublicOrderTrackingView {
  slotMinutes?:number;
  paymentDeadline?:string|null;
  scheduledAt?: string | null;
  partySize?: number | null;
  served?: boolean;
  canCancel?: boolean;
  orderId: string;
  orderNumber: string;
  outletName: string;
  orderType: OnlineOrderType;
  tableCode?: string | null;
  onlineStatus: OnlineOrderStatus;
  paymentMethod: OnlinePaymentMethod;
  paymentStatus: OnlineOrderRecord['paymentStatus'];
  paymentMode?: 'test' | 'live';
  estimatedPrepMinutes: number;
  items: Array<{
    itemName: string;
    variantName?: string;
    quantity: number;
    addons: Array<{ name: string; pricePaise: number }>;
    lineTotalPaise: number;
    notes: string;
  }>;
  subtotalPaise: number;
  discountPaise: number;
  taxPaise: number;
  roundOffPaise: number;
  totalPaise: number;
  createdAt: string;
  updatedAt: string;
}

export async function getPublicOrderTracking(
  orderId: string,
  trackingToken: string,
  db: PosLocalDatabase = localDb,
): Promise<PublicOrderTrackingView> {
  await db.isReady();
  const cleanToken = trackingToken.trim();
  if (!cleanToken) {
    throw new Error('Tracking token is required');
  }

  const rec = await db.onlineOrders.get(orderId);
  if (!rec || rec.trackingToken !== cleanToken) {
    throw new Error('Invalid order tracking link or token');
  }

  return {
    orderId: rec.orderId,
    orderNumber: rec.orderNumber,
    outletName: rec.outletName,
    orderType: rec.orderType,
    tableCode: rec.tableCode,
    onlineStatus: rec.onlineStatus,
    paymentMethod: rec.paymentMethod,
    paymentStatus: rec.paymentStatus,
    estimatedPrepMinutes: rec.estimatedPrepMinutes,
    items: rec.itemsSnapshot.map((i) => ({
      itemName: i.itemName,
      variantName: i.variantName,
      quantity: i.quantity,
      addons: (Array.isArray(i.addons) ? i.addons : []).map((a) => ({ name: a.name, pricePaise: a.pricePaise })),
      lineTotalPaise: i.lineTotalPaise,
      notes: i.notes || '',
    })),
    subtotalPaise: rec.subtotalPaise,
    discountPaise: rec.discountPaise,
    taxPaise: rec.taxPaise,
    roundOffPaise: rec.roundOffPaise,
    totalPaise: rec.totalPaise,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

export async function listOnlineOrdersForOutlet(
  outletId?: string,
  db: PosLocalDatabase = localDb,
): Promise<OnlineOrderRecord[]> {
  await db.isReady();
  const rows = outletId
    ? await db.onlineOrders.where('outletId').equals(outletId).toArray()
    : await db.onlineOrders.toArray();
  return rows.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
