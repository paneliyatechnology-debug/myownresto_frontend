import { registerKey } from './CustomerDisplay';
import { QRCodeSVG } from 'qrcode.react';
import {
  Money as Banknote,
  CheckCircle as CheckCircle2,
  CreditCard,
  Plus,
  QrCode,
  Trash as Trash2,
  Wallet,
  X,
} from '@phosphor-icons/react';
import { apiFetch } from '../api/client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatRupees } from '../api/client';
import { searchCustomers } from '../modules/crm/repositories/crmRepository';
import { BillingBreakdown, validateSplitPayments } from '../services/billing';
import { PaymentMethod, PaymentSplitEntry } from '../types/pos';

export interface PaymentSettleOptions {
  mode: 'full' | 'partial' | 'waive';
  waivedPaise: number;
  capturedQrId?: string;
  changeAction?: 'returned' | 'pending' | 'wallet';
  customerPhone?: string;
  customerName?: string;
}

export type PosQr = {id:string;onDisplay?:boolean;canFinish?:boolean;imageUrl?:string;expiresAt?:number;upiUri?:string;payee?:string;vpa?:string};

interface PaymentModalProps {
  open: boolean;
  orderNumber: string;
  breakdown: BillingBreakdown;
  upiQrPayload: PosQr | null;
  customerWalletPaise?: number;
  hasCustomer?: boolean;
  initialCustomerName?: string;
  initialCustomerPhone?: string;
  onRequestUpiQr: () => Promise<void>;
  onClose: () => void;
  onSettle: (splits: PaymentSplitEntry[], options?: PaymentSettleOptions) => Promise<void>;
}

export function PaymentModal({
  open,
  orderNumber,
  breakdown,
  upiQrPayload,
  customerWalletPaise = 0,
  hasCustomer = false,
  initialCustomerName = '',
  initialCustomerPhone = '',
  onRequestUpiQr,
  onClose,
  onSettle,
}: PaymentModalProps) {
  const [splits, setSplits] = useState<PaymentSplitEntry[]>([
    { id: crypto.randomUUID(), method: 'cash', amountPaise: breakdown.grandTotalPaise, tenderedPaise: breakdown.grandTotalPaise, verified: true },
  ]);
  const [submitting, setSubmitting] = useState(false);
  const [shortfallMode, setShortfallMode] = useState<'partial' | 'waive'>('partial');
  const [changeAction, setChangeAction] = useState<'returned' | 'pending' | 'wallet'>('returned');
  const [duePhone, setDuePhone] = useState(initialCustomerPhone);
  const [dueName, setDueName] = useState(initialCustomerName);
  const [matchedCrmName, setMatchedCrmName] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const [settlementError, setSettlementError] = useState<string | null>(null);

  // Reset split rows whenever modal opens or bill total changes
  useEffect(() => {
    if (open) {
      setSplits([
        {
          id: crypto.randomUUID(),
          method: 'cash',
          amountPaise: breakdown.grandTotalPaise,
          tenderedPaise: breakdown.grandTotalPaise,
          verified: true,
        },
      ]);
      setShortfallMode('partial');
      setChangeAction('returned');
      setDuePhone(initialCustomerPhone || '');
      setDueName(initialCustomerName || '');
      setMatchedCrmName(null);
      setSubmitting(false);
      setSettlementError(null);
    }
  }, [open, breakdown.grandTotalPaise, initialCustomerName, initialCustomerPhone]);

  useEffect(() => {
    if (!open) return;
    const digits = duePhone.replace(/\D/g, '');
    if (digits.length < 6) {
      setMatchedCrmName(null);
      return;
    }
    let active = true;
    void searchCustomers(duePhone.trim())
      .then((matches) => {
        if (!active) return;
        const exact = matches.find((c) => c.phone.replace(/\D/g, '').endsWith(digits.slice(-10))) || matches[0];
        if (exact) {
          setMatchedCrmName(exact.name);
          if (!dueName.trim()) setDueName(exact.name);
        } else {
          setMatchedCrmName(null);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [open, duePhone, dueName]);

  const effectiveSplits = useMemo(
    () =>
      splits.map((s) =>
        s.method === 'cash' &&
        Number.isSafeInteger(s.tenderedPaise) &&
        (s.tenderedPaise ?? 0) > 0 &&
        (s.tenderedPaise ?? 0) < s.amountPaise
          ? { ...s, amountPaise: s.tenderedPaise! }
          : s,
      ),
    [splits],
  );

  const hasCashShortfall = splits.some(
    (s) =>
      s.method === 'cash' &&
      Number.isSafeInteger(s.tenderedPaise) &&
      (s.tenderedPaise ?? 0) > 0 &&
      (s.tenderedPaise ?? 0) < s.amountPaise,
  );

  const totalEffectiveAllocated = effectiveSplits.reduce((sum, s) => sum + s.amountPaise, 0);
  const shortfallPaise = Math.max(0, breakdown.grandTotalPaise - totalEffectiveAllocated);
  const isShortfall = shortfallPaise > 0 && totalEffectiveAllocated > 0 && (hasCashShortfall || totalEffectiveAllocated < breakdown.grandTotalPaise);
  const totalCashChangePaise = effectiveSplits.reduce(
    (sum, s) =>
      s.method === 'cash' && (s.tenderedPaise ?? 0) > s.amountPaise
        ? sum + ((s.tenderedPaise ?? 0) - s.amountPaise)
        : sum,
    0,
  );
  const needsCustomerPhone =
    (isShortfall && shortfallMode === 'partial') ||
    (totalCashChangePaise > 0 && changeAction === 'wallet');
  const phoneDigits = duePhone.replace(/\D/g, '');
  const hasValidDuePhone = phoneDigits.length >= 10 || hasCustomer;

  const walletAllocated = effectiveSplits
    .filter((s) => s.method === 'wallet')
    .reduce((sum, s) => sum + s.amountPaise, 0);
  const walletExceeded = walletAllocated > customerWalletPaise;

  const validation = useMemo(() => {
    const base = validateSplitPayments(breakdown.grandTotalPaise, effectiveSplits, {
      hasCustomer: hasCustomer || phoneDigits.length >= 10,
      allowPartial: isShortfall,
    });
    if (base.valid && walletExceeded) {
      return {
        ...base,
        valid: false,
        error: `Wallet payment (${formatRupees(walletAllocated)}) exceeds available balance (${formatRupees(customerWalletPaise)})`,
      };
    }
    if (base.valid && needsCustomerPhone && !hasValidDuePhone) {
      return {
        ...base,
        valid: false,
        error:
          isShortfall && shortfallMode === 'partial'
            ? 'Enter customer 10-digit mobile number to track remaining balance due'
            : 'Enter customer 10-digit mobile number to credit change to wallet',
      };
    }
    return base;
  }, [
    breakdown.grandTotalPaise,
    effectiveSplits,
    isShortfall,
    shortfallMode,
    walletExceeded,
    walletAllocated,
    customerWalletPaise,
    hasCustomer,
    phoneDigits.length,
    needsCustomerPhone,
    hasValidDuePhone,
  ]);

  const [qrBusy,setQrBusy] = useState(false);
  const [qrStatus,setQrStatus] = useState('');
  const settleRef = useRef(onSettle);
  settleRef.current = onSettle;
  useEffect(() => {
    setQrStatus('');
    if (!open || !upiQrPayload) return;
    let cancelled = false;
    let timer: number;
    const check = async () => {
      try {
        const {status} = await apiFetch<{status:string}>('/api/v1/payments/upi-qr/'+upiQrPayload.id);
        if (cancelled) return;
        if (status === 'captured') {
          setQrStatus('Payment received. Updating bill…');
          await settleRef.current([{id:upiQrPayload.id,method:'upi',amountPaise:breakdown.grandTotalPaise,verified:true}],
            {mode:'full',waivedPaise:0,capturedQrId:upiQrPayload.id}).catch(() => setQrStatus('Paid. Check order history. Do not collect again.'));
          return;
        }
        if (status === 'failed') {setQrStatus(upiQrPayload.upiUri?'Request rejected. Check bank credit before retrying.':'QR expired without payment. Close and reopen the bill.');return;}
        if (status === 'review') {setQrStatus(upiQrPayload.upiUri ? 'Bill changed. Ask the owner to review Settings → Payments. Do not collect again.' : 'Check Razorpay and the bill with a manager. Do not collect again.');return;}
        setQrStatus(upiQrPayload.expiresAt && Date.now() >= upiQrPayload.expiresAt ? 'QR expired. Checking final payment status…' : '');
      } catch {
        if (cancelled) return;
        setQrStatus('Reconnecting. Do not collect again.');
      }
      timer=window.setTimeout(check,5000);
    };
    timer=window.setTimeout(check,4500);
    return ()=>{cancelled=true;window.clearTimeout(timer);};
  },[open,upiQrPayload,breakdown.grandTotalPaise]);

  if (!open) return null;

  const updateSplit = (id: string, patch: Partial<PaymentSplitEntry>) => {
    setSplits((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
  };

  const addSplitRow = () => {
    const remaining = Math.max(0, breakdown.grandTotalPaise - validation.paidPaise);
    setSplits((prev) => [
      ...prev,
      {
        id: crypto.randomUUID(),
        method: 'upi',
        amountPaise: remaining,
        verified: false,
      },
    ]);
  };

  const handleConfirm = async () => {
    if (!validation.valid || submittingRef.current) return;
    submittingRef.current = true;
    setSubmitting(true);
    try {
      await onSettle(effectiveSplits, {
        mode: isShortfall ? shortfallMode : 'full',
        waivedPaise: isShortfall && shortfallMode === 'waive' ? shortfallPaise : 0,
        changeAction: totalCashChangePaise > 0 ? changeAction : undefined,
        customerPhone: duePhone.trim() || undefined,
        customerName: dueName.trim() || matchedCrmName || undefined,
      });
    } catch (error) {
      setSettlementError(error instanceof Error ? error.message : 'Settlement failed. Please try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const splitShortfallWithUpi = () => {
    if (!isShortfall) return;
    setSplits((prev) => {
      const updated = prev.map((row) =>
        row.method === 'cash' && (row.tenderedPaise ?? 0) > 0 && (row.tenderedPaise ?? 0) < row.amountPaise
          ? { ...row, amountPaise: row.tenderedPaise! }
          : row,
      );
      return [
        ...updated,
        {
          id: crypto.randomUUID(),
          method: 'upi',
          amountPaise: shortfallPaise,
          verified: false,
        },
      ];
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/35 p-3 backdrop-blur-[2px] sm:p-4" role="dialog" aria-modal="true" aria-label="Settle bill">
      <div className="max-h-[calc(100dvh-1.5rem)] payment-sheet w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#E7E8EE] bg-white p-4 shadow-[0_20px_52px_-18px_rgba(32,33,36,0.3)] sm:p-6">
        <div className="flex items-center justify-between border-b border-[#F0F0F5] pb-3">
          <div>
            <h3 className="text-[17px] font-semibold text-[#202124]">Settle Bill · {orderNumber}</h3>
            <p className="text-[13px] text-[#686B78]">Single or split payment across Cash, UPI, Card &amp; Wallet</p>
          </div>
          <button aria-label="Close payment" disabled={submitting || qrBusy} onClick={onClose} className="rounded-lg p-1 text-[#9295A1] hover:bg-[#F1F2F6]">
            <X className="h-4 w-4" />
          </button>
        </div>

        {splits.length===1 && splits[0].method==='upi' && !upiQrPayload &&
          <p className="my-3 rounded-lg bg-emerald-50 p-3 text-sm">QRs appear automatically on screens signed in as QR Display at this outlet.</p>}
        {upiQrPayload?.canFinish && !qrStatus && <div className="my-3 rounded-xl bg-emerald-50 p-3">
          <p className="mb-2 text-sm">Check the credit in your bank before marking this bill paid.</p>
          <button type="button" disabled={qrBusy} className="app-primary w-full" onClick={async()=>{
            if (!window.confirm('Bank credit received for '+orderNumber+' · '+formatRupees(breakdown.grandTotalPaise)+'? This will settle the bill.')) return;
            setQrBusy(true);
            setSettlementError(null);
            try {
              await apiFetch('/api/v1/payments/upi-qr/'+upiQrPayload.id+'/done',{method:'POST',body:JSON.stringify({key:registerKey()})});
              setQrStatus('Credit confirmed. Updating bill…');
            } catch(e) {
              setSettlementError(e instanceof Error?e.message:'Check payment status before retrying.');
            } finally {setQrBusy(false);}
          }}>Done · {formatRupees(breakdown.grandTotalPaise)}</button>
        </div>}
        <fieldset disabled={submitting || qrBusy || !!upiQrPayload} className="payment-layout min-w-0">
          {/* Left: Bill Summary */}
          <div className="payment-summary space-y-2">
            <div className="font-bold uppercase tracking-wider text-slate-500">Bill Summary</div>
            <div className="flex justify-between text-slate-600">
              <span>Subtotal</span>
              <span className="num">{formatRupees(breakdown.subtotalPaise)}</span>
            </div>
            {breakdown.totalDiscountPaise > 0 && (
              <div className="flex justify-between text-emerald-700">
                <span>Discount</span>
                <span className="num">-{formatRupees(breakdown.totalDiscountPaise)}</span>
              </div>
            )}
            <div className="flex justify-between text-slate-600">
              <span>Tax (GST)</span>
              <span className="num">{formatRupees(breakdown.gstPaise)}</span>
            </div>
            {breakdown.serviceChargePaise > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Service Charge</span>
                <span className="num">{formatRupees(breakdown.serviceChargePaise)}</span>
              </div>
            )}
            {breakdown.deliveryChargePaise > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Delivery</span>
                <span className="num">{formatRupees(breakdown.deliveryChargePaise)}</span>
              </div>
            )}
            <div className="flex justify-between border-t border-slate-200 pt-2 text-sm font-extrabold text-slate-900">
              <span>Grand Total</span>
              <span className="num text-[#6D5DF6]">{formatRupees(breakdown.grandTotalPaise)}</span>
            </div>
            <div className="flex justify-between text-slate-600">
              <span>Allocated</span>
              <span className="num font-semibold">{formatRupees(validation.paidPaise)}</span>
            </div>
            <div className="flex justify-between font-bold text-slate-800">
              <span>Balance</span>
              <span className={`num ${validation.balancePaise === 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
                {formatRupees(validation.balancePaise)}
              </span>
            </div>
          </div>

          {/* Right: Payment Splits */}
          <div className="min-w-0 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Payment Modes
              </span>
              <button
                type="button"
                onClick={addSplitRow}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Plus className="h-3 w-3" /> Split Payment
              </button>
            </div>

            <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
              {splits.map((s) => {
                const change =
                  s.method === 'cash' && s.tenderedPaise
                    ? Math.max(0, s.tenderedPaise - s.amountPaise)
                    : 0;
                return (
                  <div key={s.id} className="space-y-2 rounded-xl border border-slate-200 p-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={s.method}
                        onChange={(e) => {
                          const method = e.target.value as PaymentMethod;
                          updateSplit(s.id, {
                            method,
                            verified: method !== 'upi',
                            reference: '',
                            tenderedPaise: method === 'cash' ? s.amountPaise : undefined,
                          });
                        }}
                        className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-semibold"
                      >
                        <option value="cash">Cash</option>
                        <option value="upi">UPI QR</option>
                        <option value="card">Card (EDC)</option>
                        <option value="wallet">Wallet</option>
                        <option value="credit">Credit / Khata</option>
                      </select>

                      <input
                        type="number"
                        aria-label="Payment amount in rupees"
                        min="0"
                        step="0.01"
                        value={(s.amountPaise / 100).toFixed(2)}
                        onChange={(e) =>
                          updateSplit(s.id, {
                            amountPaise: Math.max(0, Math.round(Number(e.target.value) * 100)),
                            ...(s.method === 'upi' ? { verified: false } : {}),
                          })
                        }
                        className="num w-28 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-bold"
                      />

                      {splits.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setSplits((p) => p.filter((x) => x.id !== s.id))}
                          className="ml-auto text-rose-500 hover:text-rose-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {s.method === 'cash' && (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <Banknote className="h-3.5 w-3.5 text-slate-400" />
                          <input
                            type="number"
                            aria-label="Cash received in rupees"
                            min="0"
                            step="0.01"
                            placeholder="Received ₹"
                            value={s.tenderedPaise ? s.tenderedPaise / 100 : ''}
                            onChange={(e) =>
                              updateSplit(s.id, {
                                tenderedPaise: Math.round(Number(e.target.value) * 100),
                              })
                            }
                            className="num w-28 rounded-lg border border-slate-200 px-2 py-1 text-xs"
                          />
                          <span className="num text-xs font-bold text-emerald-700">
                            Change: {formatRupees(change)}
                          </span>
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[100, 200, 500, 2000].map((amt) => (
                            <button
                              key={amt}
                              type="button"
                              onClick={() => updateSplit(s.id, { tenderedPaise: amt * 100 })}
                              className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                            >
                              ₹{amt}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => updateSplit(s.id, { tenderedPaise: s.amountPaise })}
                            className="rounded bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-200"
                          >
                            Exact
                          </button>
                        </div>
                        {change > 0 && (
                          <div className="mt-2 space-y-2 rounded-lg border border-blue-200 bg-blue-50/70 p-2.5 text-[11px]">
                            <div className="font-semibold text-blue-900">
                              Manage Change ({formatRupees(change)}):
                            </div>
                            <div className="grid gap-1 sm:grid-cols-3">
                              {(
                                [
                                  ['returned', `Returned ${formatRupees(change)}`],
                                  ['pending', 'Return later'],
                                  ['wallet', 'Add to Wallet'],
                                ] as const
                              ).map(([actionKey, label]) => (
                                <button
                                  key={actionKey}
                                  type="button"
                                  onClick={() => setChangeAction(actionKey)}
                                  className={`rounded-md border px-2 py-1 text-center font-semibold transition ${
                                    changeAction === actionKey
                                      ? 'border-blue-600 bg-blue-600 text-white'
                                      : 'border-blue-200 bg-white text-blue-900 hover:bg-blue-50'
                                  }`}
                                >
                                  {label}
                                </button>
                              ))}
                            </div>
                            {changeAction === 'pending' && (
                              <p className="text-[10px] text-blue-800">
                                Tracked in <strong>Orders &amp; EOD → Cash history</strong> until returned.
                              </p>
                            )}
                            {changeAction === 'wallet' && (
                              <div className="space-y-1.5 pt-0.5">
                                <p className="text-[10px] text-blue-800">
                                  Credits {formatRupees(change)} to customer wallet by mobile number.
                                </p>
                                <div className="grid gap-1.5 sm:grid-cols-2">
                                  <input
                                    type="tel"
                                    value={duePhone}
                                    onChange={(e) => setDuePhone(e.target.value)}
                                    placeholder="Customer mobile *"
                                    className="rounded-md border border-blue-200 bg-white px-2 py-1 text-[11px]"
                                  />
                                  <input
                                    type="text"
                                    value={dueName}
                                    onChange={(e) => setDueName(e.target.value)}
                                    placeholder="Customer name"
                                    className="rounded-md border border-blue-200 bg-white px-2 py-1 text-[11px]"
                                  />
                                </div>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {s.method === 'upi' && (
                      <div className="space-y-2 rounded-lg bg-slate-50 p-2.5">
                        {upiQrPayload ? (
                          <div className="text-center text-xs font-semibold">
                            {!qrStatus && !upiQrPayload.onDisplay && upiQrPayload.upiUri && <div className="mb-2 break-all">
                              <QRCodeSVG className="mx-auto mb-2 max-w-full" value={upiQrPayload.upiUri} size={208} marginSize={4}/>
                              {upiQrPayload.payee} · {upiQrPayload.vpa}
                            </div>}
                            {!qrStatus && !upiQrPayload.onDisplay && upiQrPayload.imageUrl && <img alt="Scan to pay with UPI" className="mx-auto mb-2 w-52 max-w-full" referrerPolicy="no-referrer" src={upiQrPayload.imageUrl} />}
                            {!qrStatus && upiQrPayload.onDisplay && <p className="mb-2">Sent to customer display · {orderNumber}</p>}
                            <p role="status">{qrStatus || (upiQrPayload.canFinish?'Awaiting bank credit':upiQrPayload.upiUri?'Awaiting owner approval in Settings → Payments':'Waiting for Razorpay confirmation')}</p>
                            <p className="mt-1 text-slate-600">Closing this window does not cancel the QR.</p>
                          </div>
                        ) : splits.length !== 1 || s.amountPaise !== breakdown.grandTotalPaise ? (
                          <p className="text-xs">UPI QR requires one payment for the full bill.</p>
                        ) : (
                          <button type="button" className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-900 p-3 text-sm font-semibold text-white"
                            onClick={async()=>{setQrBusy(true);setSettlementError(null);try{await onRequestUpiQr();}catch(e){setSettlementError(e instanceof Error?e.message:'QR unavailable');}finally{setQrBusy(false);}}}>
                            <QrCode size={18}/>{qrBusy?'Creating QR…':'Generate QR · '+formatRupees(s.amountPaise)}
                          </button>
                        )}
                      </div>
                    )}

                    {s.method === 'card' && (
                      <div className="flex items-center gap-2">
                        <CreditCard className="h-3.5 w-3.5 text-slate-400" />
                        <input
                          placeholder="EDC Approval / Ref #"
                          value={s.reference || ''}
                          onChange={(e) => updateSplit(s.id, { reference: e.target.value })}
                          className="flex-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs"
                        />
                      </div>
                    )}

                    {s.method === 'wallet' && (
                      <div className="flex items-center justify-between text-xs text-slate-600">
                        <span className="inline-flex items-center gap-1.5">
                          <Wallet className="h-3.5 w-3.5 text-emerald-600" /> Available Balance:
                        </span>
                        <strong className="num text-emerald-700">{formatRupees(customerWalletPaise)}</strong>
                      </div>
                    )}

                    {s.method === 'credit' && (
                      <div className="rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-medium text-amber-800">
                        {hasCustomer
                          ? 'Amount will be recorded to customer Khata / Accounts Receivable.'
                          : 'Attach a customer on the POS register before settling on Credit.'}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {isShortfall && (
              <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50/75 p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-[11px] font-semibold text-amber-900">
                    {formatRupees(shortfallPaise)} short of {formatRupees(breakdown.grandTotalPaise)} — choose how to save:
                  </p>
                  {splits.length === 1 && (
                    <button
                      type="button"
                      onClick={splitShortfallWithUpi}
                      className="rounded-md border border-blue-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-blue-700 hover:bg-blue-50"
                    >
                      + Split {formatRupees(shortfallPaise)} UPI
                    </button>
                  )}
                </div>
                <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-[11px] transition ${shortfallMode === 'partial' ? 'border-blue-500 bg-white ring-1 ring-blue-500' : 'border-amber-200/80 bg-white/70 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="posShortfallMode"
                    checked={shortfallMode === 'partial'}
                    onChange={() => setShortfallMode('partial')}
                    className="mt-0.5 accent-blue-600"
                  />
                  <span>
                    <strong className="block text-slate-900">Partial payment (keep {formatRupees(shortfallPaise)} due)</strong>
                    <span className="text-slate-600">Records {formatRupees(totalEffectiveAllocated)} now and leaves {formatRupees(shortfallPaise)} balance due.</span>
                  </span>
                </label>
                {shortfallMode === 'partial' && (
                  <div className="space-y-1.5 rounded-lg border border-amber-200 bg-white p-2.5">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-semibold text-slate-800">
                        Customer Mobile for Due ({formatRupees(shortfallPaise)}) *
                      </span>
                      {matchedCrmName && (
                        <span className="rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                          Matched: {matchedCrmName}
                        </span>
                      )}
                    </div>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      <input
                        type="tel"
                        aria-label="Customer mobile number for due"
                        value={duePhone}
                        onChange={(e) => setDuePhone(e.target.value)}
                        placeholder="10-digit mobile *"
                        className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium outline-none focus:border-blue-500"
                      />
                      <input
                        type="text"
                        aria-label="Customer name for due"
                        value={dueName}
                        onChange={(e) => setDueName(e.target.value)}
                        placeholder="Customer name (optional)"
                        className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs outline-none focus:border-blue-500"
                      />
                    </div>
                    <p className="text-[10px] text-slate-500">
                      Saves due on <strong>Orders &amp; EOD</strong> &amp; <strong>CRM Khata</strong> under this mobile number so you can search and collect {formatRupees(shortfallPaise)} later.
                    </p>
                  </div>
                )}
                <label className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-[11px] transition ${shortfallMode === 'waive' ? 'border-blue-500 bg-white ring-1 ring-blue-500' : 'border-amber-200/80 bg-white/70 hover:bg-white'}`}>
                  <input
                    type="radio"
                    name="posShortfallMode"
                    checked={shortfallMode === 'waive'}
                    onChange={() => setShortfallMode('waive')}
                    className="mt-0.5 accent-blue-600"
                  />
                  <span>
                    <strong className="block text-slate-900">Round-off / waive {formatRupees(shortfallPaise)} &amp; settle</strong>
                    <span className="text-slate-600">Accepts {formatRupees(totalEffectiveAllocated)} as full payment and closes the bill.</span>
                  </span>
                </label>
              </div>
            )}

            {validation.error && !splits.some(s=>s.method==='upi' && !s.verified) && (
              <div className="rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
                {validation.error}
              </div>
            )}
            {settlementError && <div role="alert" className="rounded-lg bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">{settlementError}</div>}

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!validation.valid || submitting}
                onClick={handleConfirm}
                className="app-primary min-h-11 flex-1"
              >
                {submitting
                  ? 'Settling...'
                  : isShortfall
                    ? shortfallMode === 'partial'
                      ? `Save Partial · ${formatRupees(totalEffectiveAllocated)}`
                      : `Accept ${formatRupees(totalEffectiveAllocated)} & Settle`
                    : `Complete Settlement · ${formatRupees(breakdown.grandTotalPaise)}`}
              </button>
            </div>
          </div>
        </fieldset>
      </div>
    </div>
  );
}
