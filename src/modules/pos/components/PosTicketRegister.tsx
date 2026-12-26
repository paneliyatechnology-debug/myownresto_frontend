import { useBusiness } from '../../multiOutlet/services/businessView';
import {
  ArrowRight,
  CaretDown as ChevronDown,
  CaretUp as ChevronUp,
  ClockCounterClockwise,
  Minus,
  PauseCircle,
  Percent,
  Plus,
  Printer,
  Receipt,
  Notebook,
  Trash as Trash2,
  Users,
  WarningCircle,
} from '@phosphor-icons/react';
import { useAutoAnimate } from '@formkit/auto-animate/react';
import { motion } from 'motion/react';
import { useEffect, useRef, useState } from 'react';
import { formatRupees } from '../../../api/client';
import {
  PosCustomerBar,
  type PosSelectedCustomerState,
} from '../../crm/components/PosCustomerBar';
import { computeLineUnitPaise, type BillingBreakdown } from '../../../services/billing';
import type { ServerOrderActivity } from '../../../services/realtime/collaborativeOrdersService';
import type { CartLine, OrderType, TableInfo } from '../../../types/pos';

interface PosTicketRegisterProps {
  activeOrderNumber: string;
  orderType: OrderType;
  selectedTable?: TableInfo | null;
  onOpenFloor: () => void;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryChargeRupees: string;
  onChangeCustomerName: (v: string) => void;
  onChangeCustomerPhone: (v: string) => void;
  onChangeDeliveryAddress: (v: string) => void;
  onChangeDeliveryCharge: (v: string) => void;
  selectedCustomer: PosSelectedCustomerState | null;
  onSelectCustomer: (c: PosSelectedCustomerState | null) => void;
  couponCode: string;
  appliedCouponDiscountPaise: number;
  couponError: string | null;
  onApplyCoupon: (code: string) => Promise<void>;
  onClearCoupon: () => void;
  pointsToRedeem: number;
  onChangePointsToRedeem: (pts: number) => void;
  cart: CartLine[];
  onUpdateQty: (lineId: string, delta: number) => void;
  onUpdateNote: (lineId: string, note: string) => void;
  onUpdateItemDiscount?: (lineId: string, discountPaise: number) => void;
  discountType: 'percent' | 'flat';
  discountInput: number;
  serviceChargeRate: number;
  useIgst?: boolean;
  onChangeDiscountType: (t: 'percent' | 'flat') => void;
  onChangeDiscountInput: (v: number) => void;
  onChangeServiceChargeRate: (v: number) => void;
  onToggleIgst?: (v: boolean) => void;
  breakdown: BillingBreakdown;
  onHoldOrder: () => void;
  onKotAndHold?: () => void;
  onRequestClear: () => void;
  pickupLabel?: string;
  onSendKot?: () => void;
  onSettle: () => void;
  isCollaborative?: boolean;
  orderVersion?: number;
  collabConnected?: boolean;
  cancellationStatus?: 'none' | 'pending_approval' | 'approved' | 'rejected';
  activities?: ServerOrderActivity[];
  activityCount?: number;
  canSettle?: boolean;
  canGiveDiscount?: boolean;
  canVoidBill?: boolean;
  onRequestVoid?: () => void;
  onMarkBilled?: () => void;
}

export function PosTicketRegister({
  activeOrderNumber,
  orderType,
  selectedTable,
  onOpenFloor,
  customerName,
  customerPhone,
  deliveryAddress,
  deliveryChargeRupees,
  onChangeCustomerName,
  onChangeCustomerPhone,
  onChangeDeliveryAddress,
  onChangeDeliveryCharge,
  selectedCustomer,
  onSelectCustomer,
  couponCode,
  appliedCouponDiscountPaise,
  couponError,
  onApplyCoupon,
  onClearCoupon,
  pointsToRedeem,
  onChangePointsToRedeem,
  cart,
  onUpdateQty,
  onUpdateNote,
  onUpdateItemDiscount,
  discountType,
  discountInput,
  serviceChargeRate,
  useIgst = false,
  onChangeDiscountType,
  onChangeDiscountInput,
  onChangeServiceChargeRate,
  onToggleIgst,
  breakdown,
  onHoldOrder,
  onKotAndHold,
  onRequestClear,
  pickupLabel = 'Takeaway',
  onSendKot,
  onSettle,
  isCollaborative = false,
  orderVersion,
  collabConnected = false,
  cancellationStatus = 'none',
  activities = [],
  activityCount,
  canSettle = true,
  canGiveDiscount = true,
  canVoidBill = true,
  onRequestVoid,
  onMarkBilled,
}: PosTicketRegisterProps) {
  const [showAdjustments, setShowAdjustments] = useState(false);
  const [showActivity, setShowActivity] = useState(false);
  const [discountText, setDiscountText] = useState(discountInput ? String(discountInput) : '');
  const [serviceText, setServiceText] = useState(serviceChargeRate ? String(serviceChargeRate) : '');
  useEffect(() => { setDiscountText((current) => Number(current) === discountInput ? current : discountInput ? String(discountInput) : ''); }, [discountInput]);
  useEffect(() => { setServiceText((current) => Number(current) === serviceChargeRate ? current : serviceChargeRate ? String(serviceChargeRate) : ''); }, [serviceChargeRate]);
  const biz = useBusiness();
  const [showCustomer, setShowCustomer] = useState(biz.type === 'cafe');
  useEffect(() => setShowCustomer(biz.type === 'cafe'), [biz.type]);
  const billBody = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if ((showCustomer || orderType === 'delivery') && billBody.current) {
      billBody.current.scrollTop = 0;
    }
  }, [showCustomer, orderType]);
  useEffect(() => {
    if (showAdjustments && billBody.current) {
      billBody.current.scrollTop = billBody.current.scrollHeight;
    }
  }, [showAdjustments]);
  const [cartListRef] = useAutoAnimate<HTMLDivElement>({ duration: 160 });

  const orderTypeLabel =
    orderType === 'dine_in' ? 'Dine In' : orderType === 'takeout' ? pickupLabel : 'Delivery';

  return (
    <aside className="receipt-panel">
      <div className="bill-heading">
        <div>
          <h2>Current order <span>{cart.reduce((count, line) => count + line.quantity, 0)}</span></h2>
          <div className="bill-meta">
            {orderType === 'dine_in' ? (
              <button
                type="button"
                onClick={onOpenFloor}
                className="font-medium text-[#0066CC] hover:underline"
              >
                {selectedTable ? selectedTable.name : 'Select Table'}
              </button>
            ) : (
              <span>{orderTypeLabel}</span>
            )}
            <span>·</span>
            <span className="num font-mono">
              {activeOrderNumber === 'NEW-BILL' ? 'New Bill' : activeOrderNumber}
            </span>
            {isCollaborative && orderVersion && (
              <span
                title={collabConnected ? 'Real-time sync active' : 'Reconnecting live sync'}
                className="inline-flex items-center gap-1 rounded-full bg-[#EEF4FF] px-2 py-0.5 text-[10px] font-semibold text-[#1D63ED]"
              >
                <span className={`h-1.5 w-1.5 rounded-full ${collabConnected ? 'bg-[#1D63ED]' : 'bg-[#6B7280]'}`} />
                Live · v{orderVersion}
              </span>
            )}
          </div>
          {cancellationStatus === 'pending_approval' && (
            <div className="mt-1.5 inline-flex items-center gap-1 rounded-lg bg-[#F3F4F6] px-2 py-1 text-[10px] font-semibold text-[#111827]">
              <WarningCircle className="h-3.5 w-3.5 text-[#1D63ED]" />
              Cancellation requested — awaiting Manager approval
            </div>
          )}
        </div>

        <div className="bill-tools">
          {orderType !== 'delivery' && (
            <button type="button" onClick={() => setShowCustomer((value) => !value)}
              aria-expanded={showCustomer} title="Customer">
              <Users size={17} /> {selectedCustomer || customerName || customerPhone ? 'Customer ✓' : 'Customer'}
            </button>
          )}
          {cart.length > 0 && !isCollaborative && (
            <>
              <button
                type="button"
                title="Clear Cart"
                onClick={onRequestClear}
                className="rounded-full bg-[#FEE4E2] px-3 py-1 text-[11px] font-semibold text-[#912018] transition-colors hover:bg-rose-200"
              >
                Clear
              </button>
            </>
          )}
          {cart.length > 0 && isCollaborative && onRequestVoid && cancellationStatus !== 'pending_approval' && (
            <button
              type="button"
              title="Request Cancellation"
              onClick={onRequestVoid}
              className="inline-flex items-center gap-1 rounded-full border border-[#D1D5DB] bg-[#F3F4F6] px-3 py-1 text-[11px] font-semibold text-[#111827] transition-colors hover:bg-[#E5E7EB]"
            >
              <Trash2 className="h-3 w-3" />
              {canVoidBill ? 'Void Order' : 'Req Cancel'}
            </button>
          )}
        </div>
      </div>

      <div className="bill-body" ref={billBody}>
      {/* Customer, Wallet, Loyalty & Coupon Section */}
      <div className={`${showCustomer || orderType === 'delivery' ? '' : 'hidden'} border-b border-[#EFEAF8] px-4 py-2.5`}>
        <PosCustomerBar
          selected={selectedCustomer}
          onSelect={onSelectCustomer}
          couponCode={couponCode}
          appliedCouponDiscountPaise={appliedCouponDiscountPaise}
          couponError={couponError}
          onApplyCoupon={onApplyCoupon}
          onClearCoupon={onClearCoupon}
          pointsToRedeem={pointsToRedeem}
          onChangePointsToRedeem={onChangePointsToRedeem}
        />

        {!selectedCustomer && (
          <div className="mt-2 grid grid-cols-2 gap-2">
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-semibold text-[#6F6A82]">{onSendKot ? 'Guest Name' : 'Customer name'}</span>
              <input
                autoComplete="name" maxLength={100} value={customerName}
                onChange={(e) => onChangeCustomerName(e.target.value)}
                placeholder={onSendKot ? 'Walk-in guest' : 'Walk-in customer'}
                className="w-full rounded-xl border border-[#E9E4F5] bg-[#FAF8FF] px-2.5 py-1.5 text-xs text-[#1B172B] placeholder:text-[#8C85A3] focus:border-violet-400 focus:bg-white"
              />
            </label>
            <label className="block">
              <span className="mb-0.5 block text-[10px] font-semibold text-[#6F6A82]">{onSendKot ? 'Guest Phone' : 'Customer phone'}</span>
              <input
                type="tel" autoComplete="tel" inputMode="tel" value={customerPhone}
                aria-invalid={!!customerPhone && !/^(?:\+91)?\d{10}$/.test(customerPhone)}
                onChange={(e) => onChangeCustomerPhone(e.target.value.replace(/[\s()-]/g, '').slice(0, e.target.value.startsWith('+91') ? 13 : 10))}
                placeholder="10-digit mobile" pattern="([+]91)?[0-9]{10}"
                className="num w-full rounded-xl border border-[#E9E4F5] bg-[#FAF8FF] px-2.5 py-1.5 text-xs text-[#1B172B] placeholder:text-[#8C85A3] focus:border-violet-400 focus:bg-white"
              />
            </label>
          </div>
        )}

        {orderType === 'delivery' && (
          <div className="mt-2 grid grid-cols-[minmax(0,1fr)_80px] gap-2">
            <input
              value={deliveryAddress}
              onChange={(e) => onChangeDeliveryAddress(e.target.value)}
              placeholder="Delivery address"
              className="rounded-xl border border-[#E9E4F5] bg-[#FAF8FF] px-2.5 py-1.5 text-xs text-[#1B172B] placeholder:text-[#8C85A3] focus:border-violet-400 focus:bg-white"
            />
            <input
              value={deliveryChargeRupees}
              onChange={(e) => onChangeDeliveryCharge(e.target.value)}
              placeholder="Fee ₹"
              aria-label="Delivery fee in rupees"
              inputMode="decimal"
              step="0.01"
              type="number"
              min={0}
              className="num rounded-xl border border-[#E9E4F5] bg-[#FAF8FF] px-2.5 py-1.5 text-xs text-[#1B172B] focus:border-violet-400 focus:bg-white"
            />
          </div>
        )}
      </div>

      {/* Scrollable Ticket Lines */}
      <div className="bill-lines">
        {cart.length === 0 ? (
          <div className="empty-bill">
            <img src={biz.type === "shop" ? "/service-pos.webp" : "/login-art-sm.webp"} alt="" />
            <strong>No items yet</strong>
            <span>Select an item to start the order.</span>
          </div>
        ) : (
          <div ref={cartListRef} className="ticket-lines">
              {cart.map((line) => (
                <div
                  key={line.lineId}
                  className="ticket-line"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="break-words text-sm font-semibold">
                        {line.item.name}
                        {line.variantName ? ` · ${line.variantName}` : ''}
                      </div>
                      {line.addons.length > 0 && (
                        <div className="mt-0.5 text-[10px] text-[#6F6A82]">
                          + {line.addons.map((a) => a.name).join(', ')}
                        </div>
                      )}
                      {isCollaborative && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px]">
                          {(line.kotSentQty ?? 0) > 0 && (
                            <span className="rounded bg-[#F3F4F6] px-1.5 py-0.5 font-semibold text-[#111827]">
                              KOT {Math.min(line.kotSentQty ?? 0, line.quantity)}/{line.quantity}
                            </span>
                          )}
                          {(line.kotSentQty ?? 0) < line.quantity && (
                            <span className="rounded bg-[#EEF4FF] px-1.5 py-0.5 font-semibold text-[#1D63ED]">
                              +{line.quantity - (line.kotSentQty ?? 0)} New
                            </span>
                          )}
                          {line.addedByName && (
                            <span className="text-[#6B7280]">
                              Added by <strong className="font-semibold text-[#111827]">{line.addedByName}</strong>
                            </span>
                          )}
                          {line.updatedByName && line.updatedByName !== line.addedByName && (
                            <span className="text-[#6B7280]">
                              · Edited by <strong className="font-semibold text-[#111827]">{line.updatedByName}</strong>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="num text-sm font-bold">
                      {formatRupees(computeLineUnitPaise(line) * line.quantity)}
                    </div>
                  </div>

                  <div className="mt-2 flex items-end justify-between gap-2">
                    <label className="min-w-0 flex-1">
                      <span className="mb-0.5 block text-[10px] font-medium text-[#8C85A3]">{onSendKot ? 'Kitchen Note' : 'Item note'}</span>
                      <input
                        value={line.notes || ''}
                        onChange={(e) => onUpdateNote(line.lineId, e.target.value)}
                        placeholder={onSendKot ? 'e.g. Less spicy' : 'Optional note'}
                        className="w-full rounded-lg border border-[#E9E4F5] bg-white px-2 py-1 text-[11px] text-[#1B172B] placeholder:text-[#8C85A3] focus:border-violet-400"
                      />
                    </label>
                    {onUpdateItemDiscount && (
                      <label className="w-16 shrink-0">
                        <span className="mb-0.5 block text-[10px] font-medium text-[#8C85A3]">Disc (₹)</span>
                        <input
                          type="number"
                          min={0}
                          aria-label="Item discount rupees"
                          title="Item discount (₹)"
                          value={line.itemDiscountPaise ? Math.round(line.itemDiscountPaise / 100) : ''}
                          onChange={(e) =>
                            onUpdateItemDiscount(
                              line.lineId,
                              Math.max(0, Math.round((Number(e.target.value) || 0) * 100)),
                            )
                          }
                          placeholder="0"
                          className="num w-full rounded-lg border border-[#E9E4F5] bg-white px-1.5 py-1 text-[11px] text-[#1B172B] placeholder:text-[#8C85A3] focus:border-violet-400"
                        />
                      </label>
                    )}
                    <div className="bill-stepper">
                      <button
                        type="button"
                        aria-label="Decrease quantity"
                        disabled={
                          isCollaborative &&
                          !canVoidBill &&
                          line.quantity <= (line.kotSentQty ?? 0)
                        }
                        title={
                          isCollaborative &&
                          !canVoidBill &&
                          line.quantity <= (line.kotSentQty ?? 0)
                            ? 'Already sent to kitchen — ask Manager to void'
                            : 'Decrease quantity'
                        }
                        onClick={() => onUpdateQty(line.lineId, -1)}
                        className="flex h-6 w-6 items-center justify-center rounded-full text-[#524D66] transition-colors hover:bg-[#EFEAFF] hover:text-[#6D28D9] disabled:cursor-not-allowed disabled:opacity-35"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <span className="num w-5 text-center text-xs font-semibold text-[#1B172B]">
                        {line.quantity}
                      </span>
                      <button
                        type="button"
                        aria-label="Increase quantity"
                        onClick={() => onUpdateQty(line.lineId, 1)}
                        className="flex h-6 w-6 items-center justify-center rounded-full text-[#524D66] transition-colors hover:bg-[#EFEAFF] hover:text-[#6D28D9]"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                </div>
              ))}
          </div>
        )}
      </div>

      {/* Waiter Activity Feed for Shared Table Orders */}
      {isCollaborative && activities.length > 0 && (
        <div className="border-t border-[#E5E7EB] bg-[#FAFAFB] px-4 py-2">
          <button
            type="button"
            onClick={() => setShowActivity((v) => !v)}
            className="flex w-full items-center justify-between text-[11px] font-semibold text-[#111827]"
          >
            <span className="flex items-center gap-1.5">
              <ClockCounterClockwise className="h-3.5 w-3.5 text-[#1D63ED]" />
              Waiter &amp; Kitchen Activity ({activityCount ?? activities.length})
            </span>
            {showActivity ? (
              <ChevronUp className="h-3.5 w-3.5 text-[#6B7280]" />
            ) : (
              <ChevronDown className="h-3.5 w-3.5 text-[#6B7280]" />
            )}
          </button>
          {showActivity && (
            <ul className="mt-2 max-h-36 space-y-1.5 overflow-y-auto pr-1 text-[11px]">
              {activities.slice(0, 12).map((act) => (
                <li
                  key={act.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5"
                >
                  <div className="min-w-0">
                    <span className="font-semibold text-[#111827]">{act.actorName}</span>{' '}
                    <span className="text-[#4B5563]">
                      {act.actorName && act.summary?.startsWith(act.actorName + ' ') ? act.summary.slice(act.actorName.length + 1) : act.summary || act.action.replace(/_/g, ' ')}
                    </span>
                  </div>
                  <span className="shrink-0 font-mono text-[10px] text-[#6B7280]">
                    {new Date(act.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="bill-adjustments">
        {canGiveDiscount && (
        <button
          type="button"
          aria-expanded={showAdjustments}
          onClick={() => setShowAdjustments((v) => !v)}
          className="mb-2.5 flex w-full items-center justify-between rounded-xl border border-[#EDE9F7] bg-white px-3 py-2 text-xs font-medium text-[#524D66] transition-colors hover:border-violet-200 hover:text-[#6D28D9]"
        >
          <span className="flex items-center gap-1.5">
            <Percent className="h-3.5 w-3.5 stroke-[1.75] text-[#6D28D9]" />
            Discounts & Service Charge
          </span>
          {showAdjustments ? (
            <ChevronUp className="h-3.5 w-3.5 text-[#8C85A3]" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-[#8C85A3]" />
          )}
        </button>
        )}

        {canGiveDiscount && showAdjustments && (
          <div className="mb-3 space-y-3 rounded-xl border border-blue-100 bg-white p-3">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="pos-discount-type" className="mb-1 block text-xs font-semibold text-slate-600">Discount type</label>
                <select
                  id="pos-discount-type"
                  value={discountType}
                  onChange={(e) => { onChangeDiscountType(e.target.value as 'percent' | 'flat'); onChangeDiscountInput(0); setDiscountText(''); }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900"
                >
                  <option value="percent">Disc %</option>
                  <option value="flat">Disc ₹</option>
                </select>
              </div>
              <div>
                <label htmlFor="pos-discount-value" className="mb-1 block text-xs font-semibold text-slate-600">Discount {discountType === 'percent' ? '(%)' : '(₹)'}</label>
                <input
                  id="pos-discount-value" type="text" inputMode="decimal" placeholder="0"
                  value={discountText}
                  onChange={(e) => { const raw = e.target.value; if (!/^\d*(?:\.\d{0,2})?$/.test(raw)) return; const max = discountType === 'percent' ? 100 : Math.max(0, (breakdown.subtotalPaise - breakdown.itemDiscountPaise) / 100); const value = Math.min(Number(raw) || 0, max); setDiscountText(Number(raw) > max ? String(max) : raw); onChangeDiscountInput(value); }}
                  className="num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
              <div className="col-span-2">
                <label htmlFor="pos-service-value" className="mb-1 block text-xs font-semibold text-slate-600">Service charge (%)</label>
                <input
                  id="pos-service-value" type="text" inputMode="numeric" placeholder="0"
                  value={serviceText}
                  onChange={(e) => { const raw = e.target.value; if (!/^\d{0,2}$/.test(raw)) return; const value = Math.min(Number(raw) || 0, 20); setServiceText(Number(raw) > 20 ? '20' : raw); onChangeServiceChargeRate(value); }}
                  className="num w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-100"
                />
              </div>
            </div>
            <p className="text-xs leading-relaxed text-slate-500">Discount is applied before GST. Service charge is calculated after discounts. Enter a whole percentage up to 20%.</p>
            <div className="flex justify-between rounded-lg bg-blue-50 px-3 py-2 text-xs font-semibold text-blue-800"><span>Discount applied</span><span>−{formatRupees(breakdown.totalDiscountPaise)}</span></div>
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-900">
              <span>Service +{formatRupees(breakdown.serviceChargePaise)}</span>
              <button type="button" className="p-2 underline" onClick={() => { onChangeDiscountInput(0); onChangeServiceChargeRate(0); setDiscountText(''); setServiceText(''); }}>Reset manual charges</button>
            </div>
            {onToggleIgst && (
              <label className="flex items-center gap-2 text-[11px] font-medium text-[#524D66]">
                <input
                  type="checkbox"
                  checked={useIgst}
                  onChange={(e) => onToggleIgst(e.target.checked)}
                  className="rounded border-[#E9E4F5]"
                />
                Inter-State Billing (IGST instead of CGST + SGST)
              </label>
            )}
          </div>
        )}

        </div>
      </div>
      <div className="bill-foot">
        <div className="bill-totals">
          <div className="flex justify-between text-[#6F6A82]">
            <span>Subtotal</span>
            <span className="num font-medium text-[#1B172B]">
              {formatRupees(breakdown.subtotalPaise)}
            </span>
          </div>
          {breakdown.totalDiscountPaise > 0 && (
            <div className="flex justify-between text-emerald-700">
              <span>Discounts</span>
              <span className="num font-medium">
                -{formatRupees(breakdown.totalDiscountPaise)}
              </span>
            </div>
          )}
          {breakdown.igstPaise > 0 ? (
            <div className="flex justify-between text-[#6F6A82]">
              <span>IGST</span>
              <span className="num">{formatRupees(breakdown.igstPaise)}</span>
            </div>
          ) : (
            <>
              <div className="flex justify-between text-[#6F6A82]">
                <span>CGST</span>
                <span className="num">{formatRupees(breakdown.cgstPaise)}</span>
              </div>
              <div className="flex justify-between text-[#6F6A82]">
                <span>SGST</span>
                <span className="num">{formatRupees(breakdown.sgstPaise)}</span>
              </div>
            </>
          )}
          {breakdown.serviceChargePaise > 0 && (
            <div className="flex justify-between text-[#6F6A82]">
              <span>Service Charge</span>
              <span className="num">{formatRupees(breakdown.serviceChargePaise)}</span>
            </div>
          )}
          {breakdown.deliveryChargePaise > 0 && (
            <div className="flex justify-between text-[#6F6A82]">
              <span>Delivery Fee</span>
              <span className="num">{formatRupees(breakdown.deliveryChargePaise)}</span>
            </div>
          )}
          {breakdown.roundOffPaise !== 0 && (
            <div className="flex justify-between text-[#6F6A82]">
              <span>Round Off</span>
              <span className="num">
                {breakdown.roundOffPaise > 0 ? '+' : ''}
                {formatRupees(breakdown.roundOffPaise)}
              </span>
            </div>
          )}
        </div>

        <div className="bill-total">
          <span className="text-xl font-bold text-slate-950">Total</span>
          <span className="num font-headline text-2xl font-bold tracking-tight text-blue-700">
            {formatRupees(breakdown.grandTotalPaise)}
          </span>
        </div>

        <div className="bill-actions">
          {onSendKot && <motion.button
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={onSendKot}
            disabled={cart.length === 0}
            className="send-kot"
            title="Send to kitchen (F8)"
          >
            <Printer />Send KOT
          </motion.button>}
          {canSettle && (
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              onClick={onSettle}
              disabled={cart.length === 0}
              className="bill-pay"
              title="Settle and print (F9)"
            >
              Settle &amp; print <ArrowRight weight="bold" /><kbd>F9</kbd>
            </motion.button>
          )}
          {isCollaborative && onMarkBilled && (
            <button
              type="button"
              onClick={onMarkBilled}
              disabled={cart.length === 0}
            >
              <Receipt /> Mark billed
            </button>
          )}
          {!isCollaborative && (
            <button type="button" onClick={onHoldOrder} disabled={cart.length === 0} title="Hold order (Ctrl+S)">
              <PauseCircle /> Hold
            </button>
          )}
          {!isCollaborative && onKotAndHold && (
            <motion.button
              whileTap={{ scale: 0.98 }}
              type="button"
              className={biz.type === 'qsr' || biz.type === 'food_truck' ? 'quick-ticket' : undefined}
              onClick={onKotAndHold}
              disabled={cart.length === 0}
              title="Send to kitchen and start the next bill"
            >
              <Notebook />KOT &amp; hold
            </motion.button>
          )}
        </div>
      </div>
    </aside>
  );
}
