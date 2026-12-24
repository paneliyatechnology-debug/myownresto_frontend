import type { OnlineOrderType, OnlinePaymentMethod } from '../types/onlineOrdering';

export function paymentMethodsForOrder(methods: OnlinePaymentMethod[], orderType: OnlineOrderType): OnlinePaymentMethod[] {
  return methods.filter((method) => method !== 'pay_at_pickup' || orderType === 'pickup' || orderType === 'takeaway');
}

export const paymentDescriptions: Record<OnlinePaymentMethod, string> = {
  cash_at_outlet: 'Pay the restaurant when you receive your order.',
  pay_at_pickup: 'Pay at the counter when you collect your order.',
  upi: 'UPI payment requires a connected payment service.',
  online_gateway: 'Online payment requires a connected Razorpay checkout.',
};
