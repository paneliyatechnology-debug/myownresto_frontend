import {usePlanFeature} from '../../../PlanFeatures';
import {
  Medal as Award,
  Gift,
  MagnifyingGlass as Search,
  Tag,
  UserPlus,
  Wallet,
  X,
} from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { createOrUpdateCustomer, searchCustomers } from '../repositories/crmRepository';
import { getLoyaltyBalance } from '../services/loyaltyService';
import { getWalletBalance } from '../services/walletService';
import type { CrmCustomer } from '../types/crm';

export interface PosSelectedCustomerState {
  customer: CrmCustomer;
  loyaltyPoints: number;
  walletBalancePaise: number;
}

interface PosCustomerBarProps {
  selected: PosSelectedCustomerState | null;
  onSelect: (state: PosSelectedCustomerState | null) => void;
  couponCode: string;
  appliedCouponDiscountPaise: number;
  couponError: string | null;
  onApplyCoupon: (code: string) => void;
  onClearCoupon: () => void;
  pointsToRedeem: number;
  onChangePointsToRedeem: (pts: number) => void;
}

export function PosCustomerBar({
  selected,
  onSelect,
  couponCode,
  appliedCouponDiscountPaise,
  couponError,
  onApplyCoupon,
  onClearCoupon,
  pointsToRedeem,
  onChangePointsToRedeem,
}: PosCustomerBarProps) {
  const loyalty=usePlanFeature('loyalty');
  const coupons=usePlanFeature('adstudio');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<CrmCustomer[]>([]);
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('+91');
  const [couponInput, setCouponInput] = useState(couponCode);

  useEffect(() => {
    if (!query.trim()) {
      setResults([]);
      return;
    }
    void searchCustomers(query).then((list) => setResults(list.slice(0, 5)));
  }, [query]);

  const pickCustomer = async (c: CrmCustomer) => {
    const [pts, wal] = await Promise.all([getLoyaltyBalance(c.id), getWalletBalance(c.id)]);
    onSelect({ customer: c, loyaltyPoints: pts, walletBalancePaise: wal.totalPaise });
    setQuery('');
    setResults([]);
  };

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim() || !quickPhone.trim()) return;
    const cust = await createOrUpdateCustomer({ name: quickName, phone: quickPhone });
    await pickCustomer(cust);
    setQuickAddOpen(false);
    setQuickName('');
    setQuickPhone('+91');
  };

  if(!loyalty&&!coupons)return null;
  return (
    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50/80 p-2.5">
      {loyalty && (!selected ? (
        <div className="space-y-2">
          <div className="flex gap-1.5">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search customer (phone / name / code)..."
                className="w-full rounded-lg border border-slate-200 bg-white py-1.5 pl-8 pr-2 text-xs outline-none focus:border-orange-500"
              />
            </div>
            <button
              type="button"
              onClick={() => setQuickAddOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-100"
            >
              <UserPlus className="h-3.5 w-3.5 text-orange-600" /> New
            </button>
          </div>

          {results.length > 0 && (
            <div className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white shadow-sm">
              {results.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => pickCustomer(c)}
                  className="flex w-full items-center justify-between px-3 py-1.5 text-left text-xs hover:bg-orange-50"
                >
                  <span className="font-bold text-slate-800">{c.name}</span>
                  <span className="text-slate-500">{c.phone}</span>
                </button>
              ))}
            </div>
          )}

          {quickAddOpen && (
            <form onSubmit={handleQuickAdd} className="flex gap-1.5">
              <input
                value={quickName}
                onChange={(e) => setQuickName(e.target.value)}
                placeholder="Name"
                required
                className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
              />
              <input
                value={quickPhone}
                onChange={(e) => setQuickPhone(e.target.value)}
                placeholder="+91..."
                required
                className="w-28 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs"
              />
              <button type="submit" className="rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white">
                Save
              </button>
            </form>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <div>
              <div className="text-xs font-bold text-slate-900">
                {selected.customer.name}{' '}
                <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-bold uppercase text-orange-800">
                  {selected.customer.tierId?.replace('tier-', '') || 'member'}
                </span>
              </div>
              <div className="mt-0.5 flex items-center gap-3 text-[11px] text-slate-600">
                <span className="inline-flex items-center gap-1">
                  <Award className="h-3 w-3 text-amber-600" /> {selected.loyaltyPoints} pts
                </span>
                <span className="inline-flex items-center gap-1 num">
                  <Wallet className="h-3 w-3 text-emerald-600" /> {formatRupees(selected.walletBalancePaise)}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onSelect(null);
                onChangePointsToRedeem(0);
              }}
              className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>

          {selected.loyaltyPoints > 0 && (
            <div className="flex items-center gap-2">
              <Gift className="h-3.5 w-3.5 text-amber-600" />
              <span className="text-[11px] font-semibold text-slate-600">Redeem pts:</span>
              <input
                type="number"
                min={0}
                max={selected.loyaltyPoints}
                value={pointsToRedeem}
                onChange={(e) =>
                  onChangePointsToRedeem(
                    Math.min(selected.loyaltyPoints, Math.max(0, Math.floor(Number(e.target.value)))),
                  )
                }
                className="num w-20 rounded border border-slate-200 bg-white px-2 py-0.5 text-xs font-bold"
              />
            </div>
          )}
        </div>
      ))}

      {coupons && <>
      <div className="flex items-center gap-1.5 border-t border-[#EFEAF8] pt-2">
        <Tag className="h-3.5 w-3.5 shrink-0 text-[#8C85A3]" />
        <input
          value={couponInput}
          onChange={(e) => setCouponInput(e.target.value.toUpperCase())}
          placeholder="Coupon Code"
          className="flex-1 rounded-xl border border-[#E9E4F5] bg-white px-2.5 py-1.5 text-xs uppercase text-[#1B172B] placeholder:normal-case placeholder:text-[#8C85A3] outline-none focus:border-violet-400"
        />
        {appliedCouponDiscountPaise > 0 ? (
          <button
            type="button"
            onClick={() => {
              setCouponInput('');
              onClearCoupon();
            }}
            className="rounded-xl bg-rose-50 px-2.5 py-1.5 text-[11px] font-semibold text-rose-700"
          >
            Remove (-{formatRupees(appliedCouponDiscountPaise)})
          </button>
        ) : (
          <button
            type="button"
            onClick={() => onApplyCoupon(couponInput)}
            className="violet-gradient-btn rounded-xl px-3.5 py-1.5 text-[11px] font-semibold text-white transition-all"
          >
            Apply
          </button>
        )}
      </div>
      {couponError && <div className="text-[11px] font-semibold text-rose-600">{couponError}</div>}</>}
    </div>
  );
}
