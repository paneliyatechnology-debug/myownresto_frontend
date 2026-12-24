import type { PublicOrderTrackingView } from './onlineOrderService';

/** Normalize API payloads independently of the offline order representation. */
export function normalizePublicTrackingResponse(value: unknown): PublicOrderTrackingView {
  if (!value || typeof value !== 'object') throw new Error('Invalid order tracking response');
  const data = value as Record<string, any>;
  const requiredStrings = ['orderId', 'orderNumber', 'orderType', 'onlineStatus', 'paymentStatus', 'paymentMethod'];
  if (requiredStrings.some((key) => typeof data[key] !== 'string' || !data[key]) || !Array.isArray(data.items)) {
    throw new Error('Invalid order tracking response');
  }
  const amount = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : 0;
  return {
    ...data,
    outletName: typeof data.outletName === 'string' ? data.outletName : '',
    estimatedPrepMinutes: amount(data.estimatedPrepMinutes),
    items: data.items.map((item: any) => {
      if (!item || typeof item.itemName !== 'string' || !Number.isFinite(item.quantity)) throw new Error('Invalid order item in tracking response');
      return { ...item, addons: Array.isArray(item.addons) ? item.addons : [], notes: typeof item.notes === 'string' ? item.notes : '', lineTotalPaise: amount(item.lineTotalPaise) };
    }),
    subtotalPaise: amount(data.subtotalPaise), discountPaise: amount(data.discountPaise),
    taxPaise: amount(data.taxPaise), roundOffPaise: amount(data.roundOffPaise), totalPaise: amount(data.totalPaise),
  } as PublicOrderTrackingView;
}
