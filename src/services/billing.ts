import { CartLine, GstMode, GstRate, PaymentSplitEntry } from '../types/pos';

export interface BillingOptions {
  discountType: 'percent' | 'flat';
  discountValue: number; // percent (0-100) or flat paise
  serviceChargeRate?: number; // percent (e.g. 5)
  deliveryChargePaise?: number;
  useIgst?: boolean;
}

export interface BillingBreakdown {
  subtotalPaise: number;
  itemDiscountPaise: number;
  orderDiscountPaise: number;
  totalDiscountPaise: number;
  taxablePaise: number;
  gstPaise: number;
  cgstPaise: number;
  sgstPaise: number;
  igstPaise: number;
  serviceChargePaise: number;
  deliveryChargePaise: number;
  roundOffPaise: number;
  grandTotalPaise: number;
}

export function computeLineUnitPaise(line: Pick<CartLine, 'unitPricePaise' | 'addons'>): number {
  const addonsSum = line.addons.reduce((s, a) => s + a.pricePaise, 0);
  return line.unitPricePaise + addonsSum;
}

export function calculateItemGstPaise(
  netPaise: number,
  gstRate: GstRate,
  gstMode: GstMode,
): { basePaise: number; gstPaise: number; totalPaise: number } {
  if (netPaise <= 0 || gstRate === 0) {
    return { basePaise: netPaise, gstPaise: 0, totalPaise: netPaise };
  }
  if (gstMode === 'exclusive') {
    const gstPaise = Math.round((netPaise * gstRate) / 100);
    return { basePaise: netPaise, gstPaise, totalPaise: netPaise + gstPaise };
  }
  const basePaise = Math.round((netPaise * 100) / (100 + gstRate));
  const gstPaise = netPaise - basePaise;
  return { basePaise, gstPaise, totalPaise: netPaise };
}

/**
 * Centralized integer-paise billing calculation engine.
 * Never duplicate financial math inside React components.
 */
export function calculateBill(
  lines: CartLine[],
  options: BillingOptions,
): BillingBreakdown {
  let subtotalPaise = 0;
  let itemDiscountPaise = 0;

  const lineNets = lines.map((line) => {
    const unit = computeLineUnitPaise(line);
    const gross = unit * line.quantity;
    const itemDisc = Math.min(Math.max(0, line.itemDiscountPaise || 0), gross);
    subtotalPaise += gross;
    itemDiscountPaise += itemDisc;
    return {
      line,
      netAfterItemDisc: gross - itemDisc,
    };
  });

  const netSubtotal = Math.max(0, subtotalPaise - itemDiscountPaise);

  let orderDiscountPaise = 0;
  if (options.discountType === 'percent') {
    const pct = Math.min(100, Math.max(0, options.discountValue));
    orderDiscountPaise = Math.round((netSubtotal * pct) / 100);
  } else {
    orderDiscountPaise = Math.min(Math.max(0, Math.round(options.discountValue)), netSubtotal);
  }

  let gstPaise = 0;
  let taxablePaise = 0;
  let postTaxSum = 0;
  let remainingOrderDisc = orderDiscountPaise;

  lineNets.forEach(({ line, netAfterItemDisc }, idx) => {
    let lineOrderDisc = 0;
    if (netSubtotal > 0 && orderDiscountPaise > 0) {
      lineOrderDisc =
        idx === lineNets.length - 1
          ? remainingOrderDisc
          : Math.round((orderDiscountPaise * netAfterItemDisc) / netSubtotal);
      lineOrderDisc = Math.min(lineOrderDisc, netAfterItemDisc, remainingOrderDisc);
      remainingOrderDisc -= lineOrderDisc;
    }

    const netForTax = netAfterItemDisc - lineOrderDisc;
    const taxRes = calculateItemGstPaise(
      netForTax,
      line.item.gstRate,
      line.item.gstMode,
    );
    taxablePaise += taxRes.basePaise;
    gstPaise += taxRes.gstPaise;
    postTaxSum += taxRes.totalPaise;
  });

  const netAfterAllDiscounts = Math.max(0, netSubtotal - orderDiscountPaise);
  const serviceChargePaise =
    options.serviceChargeRate && options.serviceChargeRate > 0
      ? Math.round((netAfterAllDiscounts * options.serviceChargeRate) / 100)
      : 0;
  const deliveryChargePaise = Math.max(0, Math.round(options.deliveryChargePaise || 0));

  const rawTotal = postTaxSum + serviceChargePaise + deliveryChargePaise;
  const grandTotalPaise = Math.round(rawTotal / 100) * 100;
  const roundOffPaise = grandTotalPaise - rawTotal;

  const igstPaise = options.useIgst ? gstPaise : 0;
  const cgstPaise = options.useIgst ? 0 : Math.floor(gstPaise / 2);
  const sgstPaise = options.useIgst ? 0 : gstPaise - cgstPaise;

  return {
    subtotalPaise,
    itemDiscountPaise,
    orderDiscountPaise,
    totalDiscountPaise: itemDiscountPaise + orderDiscountPaise,
    taxablePaise,
    gstPaise,
    cgstPaise,
    sgstPaise,
    igstPaise,
    serviceChargePaise,
    deliveryChargePaise,
    roundOffPaise,
    grandTotalPaise,
  };
}

export function splitEvenlyPaise(totalPaise: number, peopleCount: number): number[] {
  if (peopleCount <= 0) throw new Error('peopleCount must be > 0');
  const base = Math.floor(totalPaise / peopleCount);
  const rem = totalPaise - base * peopleCount;
  return Array.from({ length: peopleCount }, (_, i) => (i < rem ? base + 1 : base));
}

export function validateSplitPayments(
  grandTotalPaise: number,
  splits: PaymentSplitEntry[],
  options?: { hasCustomer?: boolean; allowPartial?: boolean },
): { valid: boolean; paidPaise: number; balancePaise: number; error?: string } {
  const paidPaise = splits.reduce((s, p) => s + p.amountPaise, 0);
  if (splits.some((s) => !Number.isSafeInteger(s.amountPaise) || s.amountPaise <= 0)) {
    return { valid: false, paidPaise, balancePaise: grandTotalPaise - paidPaise, error: 'Payment amount must be > ₹0' };
  }
  if (paidPaise > grandTotalPaise) {
    return { valid: false, paidPaise, balancePaise: grandTotalPaise - paidPaise, error: 'Total payments exceed grand total' };
  }
  if (!options?.allowPartial && paidPaise < grandTotalPaise) {
    return { valid: false, paidPaise, balancePaise: grandTotalPaise - paidPaise, error: 'Remaining balance must be settled' };
  }
  if (splits.some((s) => s.method === 'cash' && (!Number.isSafeInteger(s.tenderedPaise) || (s.tenderedPaise ?? 0) < s.amountPaise))) {
    return { valid: false, paidPaise, balancePaise: grandTotalPaise - paidPaise, error: 'Cash received must cover the cash payment amount' };
  }
  if (splits.some((s) => s.method === 'upi' && !s.verified)) {
    return { valid: false, paidPaise, balancePaise: grandTotalPaise - paidPaise, error: 'UPI payment must be confirmed before settling' };
  }
  if (options?.hasCustomer === false && splits.some((s) => s.method === 'credit')) {
    return {
      valid: false,
      paidPaise,
      balancePaise: grandTotalPaise - paidPaise,
      error: 'Attach a customer before settling on Credit / Khata',
    };
  }
  return { valid: true, paidPaise, balancePaise: Math.max(0, grandTotalPaise - paidPaise) };
}
