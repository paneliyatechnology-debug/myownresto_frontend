import { UserPlus } from '@phosphor-icons/react';
import { useEffect, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { localDb } from '../../../services/offline/localDatabase';
import { createOrUpdateCustomer, ensureCrmDefaults } from '../repositories/crmRepository';
import { recordLoyaltyEntry } from '../services/loyaltyService';
import { recordWalletTransaction } from '../services/walletService';
import type { CrmCustomer, LoyaltyLedgerEntry, LoyaltyProgram, LoyaltyTier, WalletLedgerEntry } from '../types/crm';

interface LoyaltyAndWalletTabProps {
  onOpenCustomers?: () => void;
}

export function LoyaltyAndWalletTab({ onOpenCustomers }: LoyaltyAndWalletTabProps = {}) {
  const [program, setProgram] = useState<LoyaltyProgram | null>(null);
  const [tiers, setTiers] = useState<LoyaltyTier[]>([]);
  const [customers, setCustomers] = useState<CrmCustomer[]>([]);
  const [loyaltyLedger, setLoyaltyLedger] = useState<LoyaltyLedgerEntry[]>([]);
  const [walletLedger, setWalletLedger] = useState<WalletLedgerEntry[]>([]);
  const [selectedCustId, setSelectedCustId] = useState('');
  const [walletTopupRupees, setWalletTopupRupees] = useState('500');
  const [ptsAdjust, setPtsAdjust] = useState('100');
  const [quickOpen, setQuickOpen] = useState(false);
  const [quickName, setQuickName] = useState('');
  const [quickPhone, setQuickPhone] = useState('+91');
  const [msg, setMsg] = useState<string | null>(null);

  const load = async (preferCustId?: string) => {
    await ensureCrmDefaults();
    const [prog, trs, allCusts, ll, wl] = await Promise.all([
      localDb.crmLoyaltyPrograms.toCollection().first(),
      localDb.crmLoyaltyTiers.orderBy('rank').toArray(),
      localDb.crmCustomers.toArray(),
      localDb.crmLoyaltyLedger.orderBy('createdAt').reverse().limit(25).toArray(),
      localDb.crmWalletLedger.orderBy('createdAt').reverse().limit(25).toArray(),
    ]);
    const custs = allCusts.filter((c) => c.status !== 'archived');
    setProgram(prog ?? null);
    setTiers(trs);
    setCustomers(custs);
    setLoyaltyLedger(ll);
    setWalletLedger(wl);
    if (preferCustId && custs.some((c) => c.id === preferCustId)) {
      setSelectedCustId(preferCustId);
    } else if (custs.length > 0 && !custs.some((c) => c.id === selectedCustId)) {
      setSelectedCustId(custs[0].id);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleQuickAddCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickName.trim() || !quickPhone.trim()) return;
    const created = await createOrUpdateCustomer({
      name: quickName.trim(),
      phone: quickPhone.trim(),
    });
    setQuickName('');
    setQuickPhone('+91');
    setQuickOpen(false);
    setMsg(`Added customer ${created.name}`);
    await load(created.id);
  };

  const saveProgram = async () => {
    if (!program) return;
    await localDb.crmLoyaltyPrograms.put({ ...program, updatedAt: new Date().toISOString() });
    setMsg('Loyalty program rules updated');
  };

  const creditWallet = async () => {
    if (!selectedCustId) return;
    const paise = Math.round(Number(walletTopupRupees) * 100);
    await recordWalletTransaction({
      idempotencyKey: `topup-${selectedCustId}-${Date.now()}`,
      customerId: selectedCustId,
      type: 'credit',
      amountPaise: paise,
      reason: 'Manual counter top-up',
    });
    setMsg(`Credited ${formatRupees(paise)} to wallet`);
    await load();
  };

  const adjustPoints = async () => {
    if (!selectedCustId) return;
    const pts = Math.floor(Number(ptsAdjust));
    await recordLoyaltyEntry({
      idempotencyKey: `adj-${selectedCustId}-${Date.now()}`,
      customerId: selectedCustId,
      type: 'adjustment',
      points: pts,
      reason: 'Manual admin adjustment',
    });
    setMsg(`Adjusted ${pts} loyalty points`);
    await load();
  };

  return (
    <div className="space-y-4">
      {msg && <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">{msg}</div>}

      {program && (
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">Configurable Loyalty Program</h3>
            <button onClick={saveProgram} className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white">
              Save Rules
            </button>
          </div>
          <div className="grid gap-3 sm:grid-cols-4 text-xs">
            <label className="space-y-1">
              <span className="font-semibold text-slate-600">Points per ₹100</span>
              <input
                type="number"
                value={program.pointsPerRupees}
                onChange={(e) => setProgram({ ...program, pointsPerRupees: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-600">Point Value (paise)</span>
              <input
                type="number"
                value={program.pointValuePaise}
                onChange={(e) => setProgram({ ...program, pointValuePaise: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-600">Min Redeem Points</span>
              <input
                type="number"
                value={program.minRedeemPoints}
                onChange={(e) => setProgram({ ...program, minRedeemPoints: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
              />
            </label>
            <label className="space-y-1">
              <span className="font-semibold text-slate-600">Max Redeem % of Bill</span>
              <input
                type="number"
                value={program.maxRedeemPercentOfBill}
                onChange={(e) => setProgram({ ...program, maxRedeemPercentOfBill: Number(e.target.value) })}
                className="w-full rounded-lg border border-slate-200 px-2.5 py-1.5"
              />
            </label>
          </div>

          <div className="mt-4 grid gap-2 sm:grid-cols-4">
            {tiers.map((t) => (
              <div key={t.id} className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs">
                <div className="font-bold text-slate-900">{t.name} ({t.pointsMultiplier}x)</div>
                <div className="text-slate-500">Min Spend: {formatRupees(t.minSpendPaise)}</div>
                <div className="text-slate-500">Discount: {t.discountPercent}%</div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900">Wallet Top-Up &amp; Loyalty Adjustment</h3>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuickOpen((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
            >
              <UserPlus size={13} weight="bold" />
              {quickOpen ? 'Cancel Add' : 'Quick Add Customer'}
            </button>
            {onOpenCustomers && (
              <button
                type="button"
                onClick={onOpenCustomers}
                className="text-xs font-semibold text-[#1D63ED] hover:underline"
              >
                Manage Customers →
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <SelectDropdown
            ariaLabel="Select customer"
            className="min-w-[230px]"
            value={selectedCustId}
            onChange={setSelectedCustId}
            placeholder={customers.length === 0 ? 'No customers added yet' : 'Choose customer…'}
            disabled={customers.length === 0}
            searchPlaceholder="Search name or phone..."
            options={customers.map((c) => ({
              value: c.id,
              label: c.name,
              badge: c.phone,
              description: c.customerCode,
            }))}
          />
          <input
            type="number"
            value={walletTopupRupees}
            onChange={(e) => setWalletTopupRupees(e.target.value)}
            className="w-24 rounded-xl border border-slate-200 px-2.5 py-2"
          />
          <button
            type="button"
            disabled={!selectedCustId}
            onClick={creditWallet}
            className="rounded-xl bg-emerald-600 px-3.5 py-2 font-bold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-45"
          >
            Credit Wallet ₹
          </button>
          <input
            type="number"
            value={ptsAdjust}
            onChange={(e) => setPtsAdjust(e.target.value)}
            className="w-24 rounded-xl border border-slate-200 px-2.5 py-2"
          />
          <button
            type="button"
            disabled={!selectedCustId}
            onClick={adjustPoints}
            className="rounded-xl bg-[#1D63ED] px-3.5 py-2 font-bold text-white hover:bg-[#1550C8] disabled:cursor-not-allowed disabled:opacity-45"
          >
            Adjust Points
          </button>
        </div>

        {customers.length === 0 && !quickOpen && (
          <p className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-xs text-amber-900">
            No active customers in CRM yet — click <strong>Quick Add Customer</strong> above or register customers under <strong>Customers &amp; Details</strong> (or attach a guest in Billing POS).
          </p>
        )}

        {quickOpen && (
          <form onSubmit={handleQuickAddCustomer} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs">
            <input
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              placeholder="Customer name"
              required
              className="min-w-[160px] flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
            />
            <input
              value={quickPhone}
              onChange={(e) => setQuickPhone(e.target.value)}
              placeholder="Phone (+91...)"
              required
              className="w-40 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5"
            />
            <button
              type="submit"
              className="rounded-lg bg-slate-900 px-3 py-1.5 font-bold text-white hover:bg-slate-800"
            >
              Save Customer
            </button>
          </form>
        )}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="mb-2 text-sm font-bold text-slate-900">Immutable Loyalty Ledger ({loyaltyLedger.length})</h3>
          <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
            {loyaltyLedger.map((e) => (
              <div key={e.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5">
                <span><strong>{e.type}</strong> · {e.reason}</span>
                <span className="num font-bold">{e.points > 0 ? `+${e.points}` : e.points} (Bal: {e.balanceAfter})</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="mb-2 text-sm font-bold text-slate-900">Immutable Wallet Ledger ({walletLedger.length})</h3>
          <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
            {walletLedger.map((e) => (
              <div key={e.id} className="flex justify-between rounded bg-slate-50 px-2.5 py-1.5">
                <span><strong>{e.type}</strong> · {e.reason}</span>
                <span className="num font-bold">{formatRupees(e.amountPaise)} (Bal: {formatRupees(e.balanceAfterPaise)})</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
