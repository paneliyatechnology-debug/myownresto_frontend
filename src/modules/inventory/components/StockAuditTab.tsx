import { localDb } from '../../../services/offline/localDatabase';
import { Check, ClipboardText as ClipboardCheck, ArrowCounterClockwise as RotateCcw, MagnifyingGlass as Search } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { createStockAdjustment } from '../services/stockOperationsService';
import type {
  AdjustmentReason,
  Ingredient,
  InventoryCategory,
  InventoryUnit,
  StockAdjustment,
} from '../types/inventory';

interface Props {
  ingredients: Ingredient[];
  categories: InventoryCategory[];
  units: InventoryUnit[];
  adjustments?: StockAdjustment[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

export function StockAuditTab({
  ingredients,
  categories,
  units,
  adjustments = [],
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [reason, setReason] = useState<AdjustmentReason>('physical_count');
  const [notes, setNotes] = useState('');
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [posting, setPosting] = useState(false);

  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c.name])), [categories]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u.code])), [units]);

  const activeIngredients = useMemo(
    () =>
      ingredients.filter((i) => {
        if (i.status !== 'active') return false;
        if (catFilter !== 'all' && i.categoryId !== catFilter) return false;
        const q = search.trim().toLowerCase();
        if (!q) return true;
        return i.name.toLowerCase().includes(q) || i.sku.toLowerCase().includes(q);
      }),
    [ingredients, catFilter, search],
  );

  const changedItems = useMemo(() => {
    return ingredients
      .filter((i) => i.status === 'active' && counts[i.id] !== undefined && counts[i.id].trim() !== '')
      .map((i) => {
        const counted = Number(counts[i.id]);
        const diff = Number((counted - i.currentStock).toFixed(3));
        return {
          ingredient: i,
          counted,
          diff,
          valueDeltaPaise: Math.round(diff * i.costPerBaseUnitPaise),
        };
      })
      .filter((x) => Number.isFinite(x.counted) && x.diff !== 0);
  }, [ingredients, counts]);

  const netVariancePaise = changedItems.reduce((s, c) => s + c.valueDeltaPaise, 0);

  const handlePostAudit = async () => {
    if (changedItems.length === 0) return;
    setPosting(true);
    try {
      await localDb.transaction('rw', [localDb.invIngredients, localDb.invAdjustments, localDb.invStockLedger, localDb.settings], async () => {
        for (const entry of changedItems) {
          const latest = await localDb.invIngredients.get(entry.ingredient.id);
          if (latest?.currentStock !== entry.ingredient.currentStock) throw new Error('Stock changed. Refresh before posting the count.');
          await createStockAdjustment({
            ingredientId: entry.ingredient.id, countedQty: entry.counted, reason,
            notes: notes.trim() || 'Physical stock audit reconciliation',
          });
        }
      });
      setCounts({});
      setNotes('');
      onNotice(`Posted ${changedItems.length} stock audit adjustment(s)`);
      await onRefresh();
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Failed to post stock audit');
    } finally {
      setPosting(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Header & Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E5E7EB] bg-white px-5 py-4">
        <div>
          <h2 className="flex items-center gap-2 text-sm font-semibold text-[#111827]">
            <ClipboardCheck className="h-4 w-4 text-[#1D63ED]" /> Physical Stock Audit &amp; Reconciliation
          </h2>
          <p className="mt-0.5 text-xs text-[#6B7280]">
            Enter physical shelf counts to auto-calculate variance and post ledger adjustments in one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {changedItems.length > 0 && (
            <span className="num rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3 py-1.5 text-xs font-semibold text-[#1D63ED]">
              {changedItems.length} changed · Net Variance: {netVariancePaise >= 0 ? '+' : ''}
              {formatRupees(netVariancePaise)}
            </span>
          )}
          <button
            type="button"
            disabled={Object.keys(counts).length === 0 || posting}
            onClick={() => setCounts({})}
            className="app-secondary text-xs disabled:opacity-45"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
          <button
            type="button"
            disabled={changedItems.length === 0 || posting}
            onClick={() => void handlePostAudit()}
            className="app-primary text-xs"
          >
            <Check className="h-3.5 w-3.5" />
            {posting ? 'Posting...' : `Post ${changedItems.length} Adjustment(s)`}
          </button>
        </div>
      </div>

      {/* Filters & Reason Bar */}
      <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[#E5E7EB] bg-white p-3.5">
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ingredient or SKU..."
            className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
          />
        </div>
        <SelectDropdown
          ariaLabel="Filter category"
          className="min-w-[160px]"
          value={catFilter}
          onChange={setCatFilter}
          options={[
            { value: 'all', label: 'All Categories' },
            ...categories.map((c) => ({ value: c.id, label: c.name })),
          ]}
        />
        <SelectDropdown
          ariaLabel="Adjustment reason"
          className="min-w-[205px]"
          value={reason}
          onChange={(v) => setReason(v as AdjustmentReason)}
          options={[
            { value: 'physical_count', label: 'Reason: Physical Count' },
            { value: 'damage', label: 'Reason: Damage / Spoilage' },
            { value: 'theft', label: 'Reason: Theft / Shrinkage' },
            { value: 'correction', label: 'Reason: Count Correction' },
            { value: 'opening_correction', label: 'Reason: Opening Correction' },
            { value: 'other', label: 'Reason: Other' },
          ]}
        />
        <input
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Audit notes (optional)"
          className="min-w-[180px] rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-xs text-[#111827]"
        />
      </div>

      {/* Audit Table */}
      <div className="overflow-x-auto rounded-xl border border-[#E5E7EB] bg-white">
        {activeIngredients.length === 0 ? (
          <div className="py-12 text-center text-xs text-[#6B7280]">
            No active ingredients match your filter.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
              <tr>
                <th className="px-4 py-2.5">Ingredient</th>
                <th className="px-3 py-2.5">Category</th>
                <th className="px-3 py-2.5 text-right">System Stock</th>
                <th className="w-40 px-3 py-2.5">Physical Count</th>
                <th className="px-3 py-2.5 text-right">Variance</th>
                <th className="px-4 py-2.5 text-right">Value Impact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {activeIngredients.map((ing) => {
                const unit = unitMap.get(ing.baseUnitId) || '';
                const rawVal = counts[ing.id] ?? '';
                const hasEntry = rawVal.trim() !== '' && Number.isFinite(Number(rawVal));
                const counted = hasEntry ? Math.max(0, Number(rawVal)) : ing.currentStock;
                const diff = hasEntry ? Number((counted - ing.currentStock).toFixed(3)) : 0;
                const valImpact = Math.round(diff * ing.costPerBaseUnitPaise);
                return (
                  <tr
                    key={ing.id}
                    className={diff !== 0 ? 'bg-[#EEF4FF]/40' : 'hover:bg-[#F8F9FA]'}
                  >
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-[#111827]">{ing.name}</div>
                      <div className="text-[11px] text-[#6B7280]">SKU {ing.sku}</div>
                    </td>
                    <td className="px-3 py-2.5 text-[#4B5563]">
                      {catMap.get(ing.categoryId) || 'General'}
                    </td>
                    <td className="num px-3 py-2.5 text-right font-medium text-[#111827]">
                      {ing.currentStock} {unit}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          step="0.01"
                          min={0}
                          value={rawVal}
                          placeholder={String(ing.currentStock)}
                          onChange={(e) =>
                            setCounts((prev) => ({ ...prev, [ing.id]: e.target.value }))
                          }
                          className="num w-24 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5 text-xs font-semibold text-[#111827] focus:border-[#1D63ED] focus:outline-none"
                        />
                        <span className="text-[11px] text-[#6B7280]">{unit}</span>
                      </div>
                    </td>
                    <td className="num px-3 py-2.5 text-right font-semibold">
                      {diff === 0 ? (
                        <span className="text-[#9CA3AF]">0</span>
                      ) : (
                        <span className={diff > 0 ? 'text-[#1D63ED]' : 'text-[#111827]'}>
                          {diff > 0 ? `+${diff}` : diff} {unit}
                        </span>
                      )}
                    </td>
                    <td className="num px-4 py-2.5 text-right font-semibold">
                      {valImpact === 0 ? (
                        <span className="text-[#9CA3AF]">—</span>
                      ) : (
                        <span className={valImpact > 0 ? 'text-[#1D63ED]' : 'text-[#111827]'}>
                          {valImpact > 0 ? '+' : ''}
                          {formatRupees(valImpact)}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Recent Audit Adjustments */}
      {adjustments.length > 0 && (
        <section className="app-card overflow-hidden">
          <div className="border-b border-[#E5E7EB] px-4 py-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
              Recent Audit &amp; Reconciliation Log ({adjustments.length})
            </h3>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2">Time</th>
                  <th className="px-3 py-2">Ingredient</th>
                  <th className="px-3 py-2 text-right">System</th>
                  <th className="px-3 py-2 text-right">Counted</th>
                  <th className="px-3 py-2 text-right">Variance</th>
                  <th className="px-3 py-2">Reason</th>
                  <th className="px-4 py-2">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {adjustments.slice(0, 15).map((a) => {
                  const ing = ingMap.get(a.ingredientId);
                  const unit = ing ? unitMap.get(ing.baseUnitId) || '' : '';
                  return (
                    <tr key={a.id} className="hover:bg-[#F8F9FA]">
                      <td className="whitespace-nowrap px-4 py-2 text-[#6B7280]">
                        {new Date(a.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2 font-semibold text-[#111827]">
                        {ing?.name || a.ingredientId}
                      </td>
                      <td className="num px-3 py-2 text-right text-[#6B7280]">
                        {a.systemQty} {unit}
                      </td>
                      <td className="num px-3 py-2 text-right font-semibold text-[#111827]">
                        {a.countedQty} {unit}
                      </td>
                      <td
                        className={`num px-3 py-2 text-right font-bold ${
                          a.differenceQty >= 0 ? 'text-[#1D63ED]' : 'text-[#111827]'
                        }`}
                      >
                        {a.differenceQty > 0 ? `+${a.differenceQty}` : a.differenceQty} {unit}
                      </td>
                      <td className="px-3 py-2 capitalize text-[#4B5563]">
                        {a.reason.replace(/_/g, ' ')}
                      </td>
                      <td className="px-4 py-2 text-[#6B7280]">{a.notes || '—'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
