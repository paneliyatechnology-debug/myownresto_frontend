import { singleSubmit } from '../../../utils/singleSubmit';
import {
  ArrowDownRight,
  ArrowUpRight,
  BookOpen,
  MagnifyingGlass as Search,
  Sliders,
  Trash as Trash2,
} from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { activeOutletId, apiFetch, formatRupees } from '../../../api/client';
import { FieldLabel } from '../../../components/FormField';
import { Pagination, usePagination } from '../../../components/Pagination';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { isBatchExpired } from '../services/batchService';
import { createStockAdjustment, recordWastage } from '../services/stockOperationsService';
import { convertUnitQuantity } from '../services/unitConversionService';
import type {
  AdjustmentReason,
  Ingredient,
  InventoryBatch,
  InventoryUnit,
  StockAdjustment,
  StockLedgerEntry,
  WastageRecord,
  WastageType,
} from '../types/inventory';

interface Props {
  mode: 'ledger' | 'operations';
  ingredients: Ingredient[];
  units: InventoryUnit[];
  ledger: StockLedgerEntry[];
  batches: InventoryBatch[];
  adjustments?: StockAdjustment[];
  wastage?: WastageRecord[];
  focusAction?: 'adjust' | 'wastage' | null;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

export function LedgerAndBatchesTab({
  mode,
  ingredients,
  units,
  ledger,
  batches,
  adjustments = [],
  wastage = [],
  focusAction = null,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const activeIngredients = useMemo(
    () => ingredients.filter((i) => i.status === 'active'),
    [ingredients],
  );
  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  // Ledger filters
  const [typeFilter, setTypeFilter] = useState('all');
  const [ledgerSearch, setLedgerSearch] = useState('');

  // Adjustment state
  const [adjIngId, setAdjIngId] = useState(activeIngredients[0]?.id || '');
  const [countedQty, setCountedQty] = useState('');
  const [adjReason, setAdjReason] = useState<AdjustmentReason>('physical_count');
  const [adjNotes, setAdjNotes] = useState('');

  // Wastage state
  const [wstIngId, setWstIngId] = useState(activeIngredients[0]?.id || '');
  const [wstUnitId, setWstUnitId] = useState('');
  const [wstBatchId, setWstBatchId] = useState('');
  const [wstQty, setWstQty] = useState('1');
  const [wstType, setWstType] = useState<WastageType>('spoiled');
  const [wstReason, setWstReason] = useState('');

  useEffect(() => {
    if (activeIngredients.length > 0 && (!adjIngId || !ingMap.has(adjIngId))) {
      const first = activeIngredients[0];
      setAdjIngId(first.id);
      setCountedQty(String(first.currentStock));
    }
    if (activeIngredients.length > 0 && (!wstIngId || !ingMap.has(wstIngId))) {
      const first = activeIngredients[0];
      setWstIngId(first.id);
      setWstUnitId(first.baseUnitId);
    }
  }, [activeIngredients, adjIngId, wstIngId, ingMap]);

  const selectedAdjIng = adjIngId ? ingMap.get(adjIngId) : activeIngredients[0];
  const selectedAdjUnit = selectedAdjIng ? unitMap.get(selectedAdjIng.baseUnitId) : undefined;

  const selectedWstIng = wstIngId ? ingMap.get(wstIngId) : activeIngredients[0];
  const selectedWstBaseUnit = selectedWstIng ? unitMap.get(selectedWstIng.baseUnitId) : undefined;
  const compatibleWstUnits = useMemo(() => {
    if (!selectedWstBaseUnit) return units;
    return units.filter((u) => u.dimension === selectedWstBaseUnit.dimension);
  }, [units, selectedWstBaseUnit]);

  const effectiveWstUnitId =
    wstUnitId && compatibleWstUnits.some((u) => u.id === wstUnitId)
      ? wstUnitId
      : selectedWstIng?.baseUnitId || '';

  const wstBatches = useMemo(() => {
    if (!selectedWstIng) return [];
    return batches.filter((b) => b.ingredientId === selectedWstIng.id && b.remainingQuantity > 0);
  }, [batches, selectedWstIng]);

  const adjPreview = useMemo(() => {
    if (!selectedAdjIng) return null;
    const counted = Number(countedQty);
    if (countedQty.trim() === '' || !Number.isFinite(counted) || counted < 0) return null;
    const diff = Number((counted - selectedAdjIng.currentStock).toFixed(3));
    return {
      diff,
      valueImpactPaise: Math.round(diff * selectedAdjIng.costPerBaseUnitPaise),
    };
  }, [selectedAdjIng, countedQty]);

  const wstPreviewPaise = useMemo(() => {
    if (!selectedWstIng || !selectedWstBaseUnit) return 0;
    const fromUnit = unitMap.get(effectiveWstUnitId) || selectedWstBaseUnit;
    const qty = Number(wstQty);
    if (!Number.isFinite(qty) || qty <= 0) return 0;
    try {
      const baseQty = convertUnitQuantity(qty, fromUnit, selectedWstBaseUnit);
      return Math.round(baseQty * selectedWstIng.costPerBaseUnitPaise);
    } catch {
      return 0;
    }
  }, [selectedWstIng, selectedWstBaseUnit, effectiveWstUnitId, wstQty, unitMap]);

  type Movement = Pick<StockLedgerEntry, 'id' | 'ingredientId' | 'outletId' | 'createdAt' | 'movementType'> & {
    deltaQty: number;
    reason: string | null;
  };
  const outlet = activeOutletId();
  const [remote, setRemote] = useState<Movement[]>([]);
  const [localOnly, setLocalOnly] = useState(false);
  useEffect(() => {
    if (mode !== 'ledger' || !outlet) return;
    let active = true;
    setLocalOnly(!navigator.onLine);
    if (navigator.onLine) {
      apiFetch<Movement[]>('/api/v1/inventory/movements?outletId=' + encodeURIComponent(outlet))
        .then(rows => { if (active) setRemote(rows.filter(row => row.outletId === outlet)); })
        .catch(() => { if (active) setLocalOnly(true); });
    }
    return () => { active = false; };
  }, [mode, outlet, ledger]);
  const combined = useMemo(() => {
    const ids = new Set(ledger.map(row => row.id));
    const extra = remote.filter(row => row.outletId === outlet && !ids.has(row.id)).map(row => ({
      ...row, quantityDelta: row.deltaQty, reason: row.reason ?? '',
      unitId: ingMap.get(row.ingredientId)?.baseUnitId ?? '',
      balanceAfter: null, totalValuePaise: null,
    }));
    return [...ledger, ...extra].sort((a,b) => b.createdAt.localeCompare(a.createdAt));
  }, [ledger, remote, outlet, ingMap]);

  const filteredLedger = useMemo(() => {
    const q = ledgerSearch.trim().toLowerCase();
    return combined.filter((l) => {
      if (typeFilter !== 'all' && l.movementType !== typeFilter) return false;
      if (!q) return true;
      const ingName = (ingMap.get(l.ingredientId)?.name || '').toLowerCase();
      return (
        ingName.includes(q) ||
        l.reason.toLowerCase().includes(q) ||
        l.movementType.toLowerCase().includes(q)
      );
    });
  }, [combined, typeFilter, ledgerSearch, ingMap]);
  const ledgerPages = usePagination(filteredLedger, `${typeFilter}|${ledgerSearch}`);

  const handleSelectAdjIng = (nextId: string) => {
    setAdjIngId(nextId);
    const ing = ingMap.get(nextId);
    setCountedQty(ing ? String(ing.currentStock) : '0');
  };

  const handleSelectWstIng = (nextId: string) => {
    setWstIngId(nextId);
    const ing = ingMap.get(nextId);
    if (ing) setWstUnitId(ing.baseUnitId);
    setWstBatchId('');
  };

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetId = selectedAdjIng?.id;
      if (!targetId) throw new Error('Add an active ingredient first');
      const counted = Number(countedQty);
      if (!countedQty.trim() || !Number.isFinite(counted) || counted < 0) {
        throw new Error('Counted quantity must be zero or greater');
      }
      await createStockAdjustment({
        ingredientId: targetId,
        countedQty: counted,
        expectedStock: selectedAdjIng?.currentStock,
        reason: adjReason,
        notes: adjNotes.trim() || undefined,
      });
      setAdjNotes('');
      setCountedQty("");
      onNotice('Stock adjustment recorded in immutable ledger');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Adjustment failed');
    }
  };

  const handleWastage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const ing = selectedWstIng;
      if (!ing) throw new Error('Add an active ingredient first');
      await recordWastage({
        ingredientId: ing.id,
        batchId: wstBatchId || undefined,
        quantity: Number(wstQty),
        unitId: effectiveWstUnitId || ing.baseUnitId,
        wastageType: wstType,
        reason: wstReason.trim() || wstType,
      });
      setWstReason('');
      setWstQty('');
      setWstBatchId('');
      onNotice('Wastage recorded in stock ledger');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Wastage failed');
    }
  };

  const handleWriteOffExpiredBatch = async (batch: InventoryBatch) => {
    try {
      const ing = ingMap.get(batch.ingredientId);
      if (!ing) throw new Error('Ingredient not found');
      await recordWastage({
        ingredientId: ing.id,
        batchId: batch.id,
        quantity: batch.remainingQuantity,
        unitId: ing.baseUnitId,
        wastageType: 'expired',
        reason: `Expired batch write-off (${batch.batchNumber})`,
      });
      onNotice(`Wrote off expired batch ${batch.batchNumber} (${batch.remainingQuantity})`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Write-off failed');
    }
  };

  if (mode === 'operations') {
    return (
      <div className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Stock Adjustment Form */}
          <form
            onSubmit={singleSubmit(handleAdjust)}
            className={`app-card space-y-3 p-4 sm:p-5 ${
              focusAction === 'adjust' ? 'ring-2 ring-[#1D63ED]/30 border-[#1D63ED]' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                <Sliders className="h-3.5 w-3.5 text-[#1D63ED]" /> Physical Stock Adjustment
              </h3>
              {selectedAdjIng && (
                <span className="num rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] font-semibold text-[#111827]">
                  System: {selectedAdjIng.currentStock} {selectedAdjUnit?.code || ''}
                </span>
              )}
            </div>

            <FieldLabel label="Select Ingredient" required>
              <SelectDropdown
                size="sm"
                ariaLabel="Select Ingredient for adjustment"
                value={selectedAdjIng?.id || ''}
                onChange={handleSelectAdjIng}
                disabled={activeIngredients.length === 0}
                placeholder="No active ingredients"
                searchPlaceholder="Search ingredients..."
                options={activeIngredients.map((i) => ({
                  value: i.id,
                  label: i.name,
                  badge: `${i.currentStock} ${unitMap.get(i.baseUnitId)?.code || ''}`.trim(),
                }))}
              />
            </FieldLabel>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <FieldLabel
                label={`Actual Counted Qty${selectedAdjUnit ? ` (${selectedAdjUnit.code})` : ''}`}
                required
              >
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={countedQty}
                  onChange={(e) => setCountedQty(e.target.value)}
                  placeholder="e.g. 500"
                  required
                  className="app-control w-full"
                />
              </FieldLabel>
              <FieldLabel label="Reason">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Adjustment Reason"
                  value={adjReason}
                  onChange={(val) => setAdjReason(val as AdjustmentReason)}
                  options={[
                    { value: 'physical_count', label: 'Physical Count' },
                    { value: 'damage', label: 'Damage' },
                    { value: 'theft', label: 'Theft' },
                    { value: 'opening_correction', label: 'Opening Correction' },
                    { value: 'correction', label: 'Correction' },
                    { value: 'other', label: 'Other' },
                  ]}
                />
              </FieldLabel>
            </div>

            <input
              value={adjNotes}
              onChange={(e) => setAdjNotes(e.target.value)}
              placeholder="Audit / reconciliation notes (optional)..."
              className="app-control w-full"
            />

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              {adjPreview ? (
                <span className="num text-xs font-semibold text-[#4B5563]">
                  Variance:{' '}
                  <strong className={adjPreview.diff >= 0 ? 'text-[#1D63ED]' : 'text-[#111827]'}>
                    {adjPreview.diff > 0 ? `+${adjPreview.diff}` : adjPreview.diff}{' '}
                    {selectedAdjUnit?.code || ''}
                  </strong>{' '}
                  ({adjPreview.valueImpactPaise >= 0 ? '+' : ''}
                  {formatRupees(adjPreview.valueImpactPaise)})
                </span>
              ) : (
                <span className="text-xs text-[#6B7280]">Enter actual shelf count</span>
              )}
              <button
                type="submit"
                disabled={activeIngredients.length === 0}
                className="app-primary text-xs"
              >
                Post Adjustment
              </button>
            </div>
          </form>

          {/* Wastage Form */}
          <form
            onSubmit={singleSubmit(handleWastage)}
            className={`app-card space-y-3 p-4 sm:p-5 ${
              focusAction === 'wastage' ? 'order-first ring-2 ring-[#27654f]/20 border-[#27654f]' : ''
            }`}
          >
            <div className="flex items-center justify-between">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                <Trash2 className="h-3.5 w-3.5 text-[#111827]" /> Record Wastage
              </h3>
              {wstPreviewPaise > 0 && (
                <span className="num rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] font-semibold text-[#111827]">
                  Est. Loss: {formatRupees(wstPreviewPaise)}
                </span>
              )}
            </div>

            <FieldLabel label="Select Ingredient" required>
              <SelectDropdown
                size="sm"
                ariaLabel="Select Ingredient for wastage"
                value={selectedWstIng?.id || ''}
                onChange={handleSelectWstIng}
                disabled={activeIngredients.length === 0}
                placeholder="No active ingredients"
                searchPlaceholder="Search ingredients..."
                options={activeIngredients.map((i) => ({
                  value: i.id,
                  label: i.name,
                  badge: `${i.currentStock} ${unitMap.get(i.baseUnitId)?.code || ''}`.trim(),
                }))}
              />
            </FieldLabel>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldLabel label="Wastage Qty" required>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={wstQty}
                  onChange={(e) => setWstQty(e.target.value)}
                  placeholder="e.g. 50"
                  required
                  className="app-control w-full"
                />
              </FieldLabel>
              <FieldLabel label="Unit">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Wastage Unit"
                  value={effectiveWstUnitId}
                  onChange={setWstUnitId}
                  options={compatibleWstUnits.map((u) => ({
                    value: u.id,
                    label: u.code,
                    description: u.name,
                  }))}
                />
              </FieldLabel>
              <FieldLabel label="Wastage Type">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Wastage Type"
                  value={wstType}
                  onChange={(val) => setWstType(val as WastageType)}
                  options={[
                    { value: 'spoiled', label: 'Spoiled' },
                    { value: 'expired', label: 'Expired' },
                    { value: 'burnt', label: 'Burnt' },
                    { value: 'prep_loss', label: 'Preparation Loss' },
                    { value: 'staff_consumption', label: 'Staff Consumption' },
                    { value: 'damaged', label: 'Damaged' },
                    { value: 'other', label: 'Other' },
                  ]}
                />
              </FieldLabel>
            </div>

            {wstBatches.length > 0 && (
              <FieldLabel label="Batch (Optional)">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Batch"
                  value={wstBatchId}
                  onChange={setWstBatchId}
                  options={[
                    { value: '', label: 'Auto-allocate FIFO/FEFO' },
                    ...wstBatches.map((b) => ({
                      value: b.id,
                      label: `${b.batchNumber} (${b.remainingQuantity} left)`,
                      badge: b.expiryDate ? b.expiryDate.slice(0, 10) : undefined,
                    })),
                  ]}
                />
              </FieldLabel>
            )}

            <input
              value={wstReason}
              onChange={(e) => setWstReason(e.target.value)}
              placeholder="Reason / remarks..."
              className="app-control w-full"
            />

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={activeIngredients.length === 0}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#111827] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#1F2937] disabled:opacity-45"
              >
                <Trash2 className="h-3.5 w-3.5" /> Record Wastage
              </button>
            </div>
          </form>
        </div>

        {/* Recent Wastage & Adjustments History */}
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="app-card overflow-hidden">
            <div className="border-b border-[#E5E7EB] px-4 py-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                Recent Adjustments ({adjustments.length})
              </h3>
            </div>
            {adjustments.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#6B7280]">No stock adjustments recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase text-[#6B7280]">
                      <th className="px-4 py-2">Ingredient</th>
                      <th className="px-3 py-2 text-right">Diff</th>
                      <th className="px-3 py-2">Reason</th>
                      <th className="px-4 py-2 text-right">Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {adjustments.slice(0, 8).map((a) => {
                      const ing = ingMap.get(a.ingredientId);
                      const unit = ing ? unitMap.get(ing.baseUnitId)?.code || '' : '';
                      return (
                        <tr key={a.id} className="hover:bg-[#F8F9FA]">
                          <td className="px-4 py-2 font-semibold text-[#111827]">{ing?.name || a.ingredientId}</td>
                          <td className={`num px-3 py-2 text-right font-bold ${a.differenceQty >= 0 ? 'text-[#1D63ED]' : 'text-[#111827]'}`}>
                            {a.differenceQty > 0 ? `+${a.differenceQty}` : a.differenceQty} {unit}
                          </td>
                          <td className="px-3 py-2 capitalize text-[#4B5563]">{a.reason.replace(/_/g, ' ')}</td>
                          <td className="px-4 py-2 text-right text-[#6B7280]">
                            {new Date(a.createdAt).toLocaleDateString()}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="app-card overflow-hidden">
            <div className="border-b border-[#E5E7EB] px-4 py-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                Recent Wastage ({wastage.length})
              </h3>
            </div>
            {wastage.length === 0 ? (
              <div className="py-8 text-center text-xs text-[#6B7280]">No wastage recorded yet.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase text-[#6B7280]">
                      <th className="px-4 py-2">Ingredient</th>
                      <th className="px-3 py-2 text-right">Qty</th>
                      <th className="px-3 py-2 text-right">Cost</th>
                      <th className="px-4 py-2">Type</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {wastage.slice(0, 8).map((w) => {
                      const ing = ingMap.get(w.ingredientId);
                      const unit = unitMap.get(w.unitId)?.code || '';
                      return (
                        <tr key={w.id} className="hover:bg-[#F8F9FA]">
                          <td className="px-4 py-2 font-semibold text-[#111827]">{ing?.name || w.ingredientId}</td>
                          <td className="num px-3 py-2 text-right font-medium text-[#111827]">
                            {w.quantity} {unit}
                          </td>
                          <td className="num px-3 py-2 text-right font-semibold text-[#111827]">
                            {formatRupees(w.costPaise)}
                          </td>
                          <td className="px-4 py-2 capitalize text-[#6B7280]">{w.wastageType.replace(/_/g, ' ')}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <section className="app-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            <BookOpen className="h-3.5 w-3.5 text-[#1D63ED]" />
            Immutable Stock Ledger ({filteredLedger.length})
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-[180px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
              <input
                value={ledgerSearch}
                onChange={(e) => setLedgerSearch(e.target.value)}
                placeholder="Search ingredient or reason..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-1.5 pl-8 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
              />
            </div>
            <SelectDropdown
              size="sm"
              ariaLabel="Filter ledger movement types"
              className="min-w-[185px]"
              value={typeFilter}
              onChange={setTypeFilter}
              options={[
                { value: 'all', label: 'All Movement Types' },
                { value: 'opening_stock', label: 'Opening Stock' },
                { value: 'purchase_receipt', label: 'Purchase Receipt' },
                { value: 'sale_consumption', label: 'Sale Consumption' },
                { value: 'stock_adjustment', label: 'Stock Adjustment' },
                { value: 'wastage', label: 'Wastage' },
                { value: 'transfer_in', label: 'Transfer In' },
                { value: 'transfer_out', label: 'Transfer Out' },
                { value: 'return', label: 'Return' },
                { value: 'reversal', label: 'Reversal' },
              ]}
            />
          </div>
        </div>

        <p className="px-4 py-2 text-xs text-slate-600">
          {localOnly ? 'Cloud history unavailable. Showing saved movements.' : 'Saved movements plus up to 200 recent cloud entries. A dash means historical details are unavailable.'}
        </p>
        {filteredLedger.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#6B7280]">
            No ledger movements match your filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">Time</th>
                  <th className="px-3 py-2.5">Ingredient</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5 text-right">Delta</th>
                  <th className="px-3 py-2.5 text-right">Balance</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                  <th className="px-4 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {ledgerPages.items.map((m) => {
                  const unitCode = unitMap.get(m.unitId)?.code || '';
                  return (
                    <tr key={m.id} className="hover:bg-[#F8F9FA]">
                      <td className="whitespace-nowrap px-4 py-2.5 text-[#6B7280]">
                        {new Date(m.createdAt).toLocaleString()}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#111827]">
                        {ingMap.get(m.ingredientId)?.name || m.ingredientId}
                      </td>
                      <td className="px-3 py-2.5">
                        <span className="rounded-full bg-[#F3F4F6] px-2 py-0.5 text-[11px] font-medium capitalize text-[#4B5563]">
                          {m.movementType.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right font-bold">
                        <span
                          className={`inline-flex items-center gap-0.5 ${
                            m.quantityDelta >= 0 ? 'text-[#1D63ED]' : 'text-[#111827]'
                          }`}
                        >
                          {m.quantityDelta >= 0 ? (
                            <ArrowUpRight className="h-3 w-3" />
                          ) : (
                            <ArrowDownRight className="h-3 w-3" />
                          )}
                          {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta} {unitCode}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right text-[#4B5563]">
                        {m.balanceAfter == null ? '—' : `${m.balanceAfter} ${unitCode}`}
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right font-medium text-[#111827]">
                        {m.totalValuePaise == null ? '—' : formatRupees(m.totalValuePaise)}
                      </td>
                      <td className="px-4 py-2.5 text-[#6B7280]">{m.reason}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="px-4 py-2">
          <Pagination state={ledgerPages} label="movements" />
        </div>
      </section>

      <section className="app-card overflow-hidden">
        <div className="border-b border-[#E5E7EB] px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            Batches &amp; Expiry Tracking ({batches.length})
          </h3>
        </div>
        {batches.length === 0 ? (
          <div className="p-8 text-center text-xs text-[#6B7280]">
            No batches recorded yet. Receive goods in Purchasing with batch/expiry details to track batches here.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">Batch #</th>
                  <th className="px-3 py-2.5">Ingredient</th>
                  <th className="px-3 py-2.5 text-right">Remaining / Initial</th>
                  <th className="px-3 py-2.5 text-right">Unit Cost</th>
                  <th className="px-3 py-2.5">Location</th>
                  <th className="px-3 py-2.5">Expiry</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-4 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {batches.map((b) => {
                  const exp = isBatchExpired(b);
                  const ing = ingMap.get(b.ingredientId);
                  const unitCode = ing ? unitMap.get(ing.baseUnitId)?.code || '' : '';
                  const depleted = b.remainingQuantity <= 0;
                  return (
                    <tr key={b.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-mono text-[11px] font-semibold text-[#111827]">
                        {b.batchNumber}
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-[#111827]">
                        {ing?.name || b.ingredientId}
                      </td>
                      <td className="num px-3 py-2.5 text-right">
                        {b.remainingQuantity} / {b.quantity} {unitCode}
                      </td>
                      <td className="num px-3 py-2.5 text-right text-[#4B5563]">
                        {formatRupees(b.unitCostPaise)}
                      </td>
                      <td className="px-3 py-2.5 text-[#6B7280]">{b.storageLocation}</td>
                      <td className="px-3 py-2.5 text-[#4B5563]">
                        {b.expiryDate ? b.expiryDate.slice(0, 10) : '—'}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold ${
                            depleted
                              ? 'bg-[#F3F4F6] text-[#6B7280]'
                              : exp
                              ? 'bg-[#111827] text-white'
                              : 'bg-[#EEF4FF] text-[#1D63ED]'
                          }`}
                        >
                          {depleted ? 'Depleted' : exp ? 'Expired' : 'Valid'}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        {exp && !depleted && (
                          <button
                            type="button"
                            onClick={() => void handleWriteOffExpiredBatch(b)}
                            className="inline-flex items-center gap-1 rounded-lg bg-[#111827] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1F2937]"
                          >
                            <Trash2 className="h-3 w-3" /> Write Off
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
