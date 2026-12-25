import { singleSubmit } from '../../../utils/singleSubmit';
import {
  ArrowsLeftRight as ArrowLeftRight,
  DownloadSimple as Download,
  Sliders,
} from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiFetch, formatRupees, getSessionUser } from '../../../api/client';
import { FieldLabel } from '../../../components/FormField';
import { SelectDropdown } from '../../../components/SelectDropdown';
import { localDb } from '../../../services/offline/localDatabase';
import { saveOutletInventoryPolicy } from '../repositories/inventoryRepository';
import { exportRowsToCsv } from '../services/inventoryReportService';
import {
  cancelStockTransfer,
  createStockTransfer,
  dispatchStockTransfer,
  receiveStockTransfer,
} from '../services/stockOperationsService';
import type {
  Ingredient,
  InventoryUnit,
  OutletInventoryPolicy,
  Recipe,
  StockLedgerEntry,
  StockTransfer,
  WastageRecord,
} from '../types/inventory';

interface Props {
  mode: 'transfers' | 'reports';
  outletId?: string;
  ingredients: Ingredient[];
  units?: InventoryUnit[];
  recipes: Recipe[];
  ledger: StockLedgerEntry[];
  wastage: WastageRecord[];
  transfers: StockTransfer[];
  policy: OutletInventoryPolicy;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

export function TransfersAndReportsTab({
  mode,
  outletId,
  ingredients,
  units = [],
  recipes,
  ledger,
  wastage,
  transfers,
  policy,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const [outlets, setOutlets] = useState<Array<{ id: string; name: string; code: string }>>([]);
  const [srcOutlet, setSrcOutlet] = useState(outletId || '');
  const [destOutlet, setDestOutlet] = useState('');
  const [trfIngId, setTrfIngId] = useState(ingredients[0]?.id || '');
  const [trfQty, setTrfQty] = useState('10');
  const [trfNotes, setTrfNotes] = useState('');
  const [reportType, setReportType] = useState<'valuation' | 'food_cost' | 'wastage'>('valuation');
  const [foodCostPctInput, setFoodCostPctInput] = useState(String(policy.defaultFoodCostTargetPct));
  const [nearExpiryDaysInput, setNearExpiryDaysInput] = useState(String(policy.nearExpiryDays));

  useEffect(() => {
    setFoodCostPctInput(String(policy.defaultFoodCostTargetPct));
    setNearExpiryDaysInput(String(policy.nearExpiryDays));
  }, [policy.defaultFoodCostTargetPct, policy.nearExpiryDays]);

  useEffect(() => {
    if (mode !== 'transfers') return;
    let active = true;
    const tenantId = getSessionUser()?.tenantId;
    Promise.all([
      apiFetch<Array<{ id: string; name: string; code?: string; outletCode?: string }>>('/api/v1/outlets').catch(() => []),
      localDb.moOutlets.toArray().catch(() => []),
    ]).then(([remoteList, localList]) => {
      if (!active) return;
      const merged = new Map<string, { id: string; name: string; code: string }>();
      for (const o of localList) {
        if (remoteList.length || !tenantId || o.tenantId !== tenantId) continue;
        merged.set(o.id, { id: o.id, name: o.name, code: o.outletCode || 'OUTLET' });
      }
      for (const o of remoteList) {
        merged.set(o.id, { id: o.id, name: o.name, code: o.code || o.outletCode || 'OUTLET' });
      }
      if (outletId && !merged.has(outletId)) {
        merged.set(outletId, { id: outletId, name: 'Current Outlet', code: 'MAIN-01' });
      }
      const normalized = Array.from(merged.values());
      setOutlets(normalized);
      if (!srcOutlet && normalized.length > 0) {
        setSrcOutlet(outletId || normalized[0].id);
      }
      if (destOutlet === (outletId || normalized[0]?.id) && normalized.length > 1) {
        const alt = normalized.find((o) => o.id !== (outletId || normalized[0]?.id));
        if (alt) setDestOutlet(alt.id);
      }
    });
    return () => {
      active = false;
    };
  }, [outletId, mode]);

  const activeIngredients = useMemo(
    () => ingredients.filter((i) => i.status === 'active'),
    [ingredients],
  );
  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const outletMap = useMemo(() => new Map(outlets.map((o) => [o.id, o])), [outlets]);

  const formatOutletLabel = (id: string) => {
    const o = outletMap.get(id);
    if (o) return `${o.name} (${o.code})`;
    if (id === 'central-kitchen') return 'Central Kitchen (CK-01)';
    return id;
  };

  const activeSrcOutlet = srcOutlet || outletId || outlets[0]?.id || 'default-outlet';
  const activeTrfIngId =
    trfIngId && activeIngredients.some((i) => i.id === trfIngId)
      ? trfIngId
      : activeIngredients[0]?.id || '';
  const selectedTrfIng = activeTrfIngId ? ingMap.get(activeTrfIngId) : undefined;

  const handleCreateTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const ing = activeIngredients.find((i) => i.id === activeTrfIngId);
      if (!ing) throw new Error('Please add an Ingredient in the Ingredients tab first');
      if (!outlets.some(o => o.id === destOutlet)) throw new Error('Select an available destination outlet');
      if (activeSrcOutlet === destOutlet) throw new Error('Source and Destination outlets must be different');
      const qty = Number(trfQty);
      if (!Number.isFinite(qty) || qty <= 0) {
        throw new Error('Transfer quantity must be greater than zero');
      }
      await createStockTransfer({
        sourceOutletId: activeSrcOutlet,
        destinationOutletId: destOutlet,
        notes: trfNotes.trim() || undefined,
        lines: [
          {
            id: crypto.randomUUID(),
            ingredientId: ing.id,
            requestedQty: qty,
            unitId: ing.baseUnitId,
          },
        ],
      });
      setTrfNotes('');
      onNotice('Stock transfer created in Draft');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Transfer creation failed');
    }
  };

  if (mode === 'transfers') {
    return (
      <div className="space-y-4">
        <form onSubmit={singleSubmit(handleCreateTransfer)} className="app-card space-y-3 p-4 sm:p-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
              <ArrowLeftRight className="h-3.5 w-3.5 text-[#1D63ED]" /> Create Stock Transfer
            </h3>
            {selectedTrfIng && (
              <span className="num rounded-full bg-[#F3F4F6] px-2.5 py-0.5 text-[11px] font-semibold text-[#111827]">
                Available: {selectedTrfIng.currentStock}{' '}
                {unitMap.get(selectedTrfIng.baseUnitId)?.code || ''}
              </span>
            )}
          </div>
          {outlets.length === 1 && <p role="status">A second outlet is needed to transfer stock. Check outlet access or connect another outlet.</p>}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <FieldLabel label="Source Outlet" required>
              <SelectDropdown
                ariaLabel="Source Outlet" disabled={!!outletId}
                value={activeSrcOutlet}
                onChange={setSrcOutlet}
                options={outlets.map((o) => ({ value: o.id, label: o.name, badge: o.code }))}
              />
            </FieldLabel>

            <FieldLabel label="Destination Outlet" required>
              <SelectDropdown
                ariaLabel="Destination Outlet"
                value={destOutlet}
                onChange={setDestOutlet}
                placeholder="Select another outlet"
                options={outlets.filter(o => o.id !== activeSrcOutlet).map((o) => ({ value: o.id, label: o.name, badge: o.code }))}
              />
            </FieldLabel>

            <FieldLabel label="Ingredient" required>
              <SelectDropdown
                ariaLabel="Transfer Ingredient"
                value={activeTrfIngId}
                onChange={setTrfIngId}
                placeholder="No active ingredients"
                disabled={activeIngredients.length === 0}
                searchPlaceholder="Search ingredients..."
                options={activeIngredients.map((i) => ({
                  value: i.id,
                  label: i.name,
                  badge: `${i.currentStock} ${unitMap.get(i.baseUnitId)?.code || ''}`.trim(),
                }))}
              />
            </FieldLabel>

            <FieldLabel
              label={`Transfer Qty${selectedTrfIng ? ` (${unitMap.get(selectedTrfIng.baseUnitId)?.code || ''})` : ''}`}
              required
            >
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={trfQty}
                onChange={(e) => setTrfQty(e.target.value)}
                placeholder="Qty"
                required
                className="app-control w-full"
              />
            </FieldLabel>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <input
              value={trfNotes}
              onChange={(e) => setTrfNotes(e.target.value)}
              placeholder="Transfer remarks (optional)..."
              className="app-control min-w-[220px] flex-1"
            />
            <button
              type="submit"
              disabled={!destOutlet || activeIngredients.length === 0}
              className="app-primary text-xs"
            >
              Create Draft Transfer
            </button>
          </div>
        </form>

        <section className="app-card overflow-hidden">
          <div className="border-b border-[#E5E7EB] px-4 py-3">
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
              Stock Transfers ({transfers.length})
            </h3>
          </div>
          {transfers.length === 0 ? (
            <div className="p-10 text-center text-xs text-[#6B7280]">
              No stock transfers yet. Create a transfer above to move stock between outlets or central kitchen.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                    <th className="px-4 py-2.5">Transfer #</th>
                    <th className="px-3 py-2.5">Route</th>
                    <th className="px-3 py-2.5">Items</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F3F4F6]">
                  {transfers.map((t) => (
                    <tr key={t.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-mono font-bold text-[#111827]">
                        {t.transferNumber}
                      </td>
                      <td className="px-3 py-2.5 text-[#4B5563]">
                        {formatOutletLabel(t.sourceOutletId)} → {formatOutletLabel(t.destinationOutletId)}
                      </td>
                      <td className="px-3 py-2.5 text-[#4B5563]">
                        {t.lines
                          .map((l) => {
                            const ing = ingMap.get(l.ingredientId);
                            const u = unitMap.get(l.unitId)?.code || '';
                            return `${ing?.name || l.ingredientId} (${l.requestedQty} ${u})`;
                          })
                          .join(', ')}
                      </td>
                      <td className="px-3 py-2.5 capitalize">
                        <span
                          className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                            t.status === 'received'
                              ? 'bg-[#EEF4FF] text-[#1D63ED]'
                              : t.status === 'in_transit'
                              ? 'bg-[#111827] text-white'
                              : 'bg-[#F3F4F6] text-[#4B5563]'
                          }`}
                        >
                          {t.status.replace(/_/g, ' ')}
                        </span>
                      </td>
                      <td className="space-x-1.5 whitespace-nowrap px-4 py-2.5 text-right">
                        {t.status === 'draft' && (
                          <>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await dispatchStockTransfer(t.id);
                                  onNotice(`Dispatched ${t.transferNumber}`);
                                  await onRefresh();
                                } catch (err) {
                                  onError(err instanceof Error ? err.message : 'Dispatch failed');
                                }
                              }}
                              className="rounded-lg bg-[#1D63ED] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1550C8]"
                            >
                              Dispatch
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await cancelStockTransfer(t.id);
                                  onNotice(`Cancelled ${t.transferNumber}`);
                                  await onRefresh();
                                } catch (err) {
                                  onError(err instanceof Error ? err.message : 'Cancel failed');
                                }
                              }}
                              className="rounded-lg border border-[#E5E7EB] px-2.5 py-1 text-[11px] font-semibold text-[#6B7280] hover:bg-[#F3F4F6]"
                            >
                              Cancel
                            </button>
                          </>
                        )}
                        {(t.status === 'in_transit' || t.status === 'partially_received') && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await receiveStockTransfer(t.id);
                                onNotice(`Received ${t.transferNumber} at destination`);
                                await onRefresh();
                              } catch (err) {
                                onError(err instanceof Error ? err.message : 'Receive failed');
                              }
                            }}
                            className="rounded-lg bg-[#1D63ED] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#1550C8]"
                          >
                            Receive Stock
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>
    );
  }

  const handleExport = () => {
    if (reportType === 'valuation') {
      exportRowsToCsv(
        'inventory-valuation.csv',
        ['SKU', 'Ingredient', 'Stock', 'Unit', 'Cost/Unit (INR)', 'Valuation (INR)'],
        ingredients.map((i) => [
          i.sku,
          i.name,
          i.currentStock,
          unitMap.get(i.baseUnitId)?.code || '',
          (i.costPerBaseUnitPaise / 100).toFixed(2),
          ((i.currentStock * i.costPerBaseUnitPaise) / 100).toFixed(2),
        ]),
      );
    } else if (reportType === 'food_cost') {
      exportRowsToCsv(
        'recipe-food-cost.csv',
        ['Menu Item', 'Version', 'Cost/Serving', 'Selling Price', 'Food Cost %', 'Margin %'],
        recipes.map((r) => [
          r.menuItemName,
          r.version,
          (r.costPerServingPaise / 100).toFixed(2),
          (r.sellingPricePaise / 100).toFixed(2),
          r.foodCostPct,
          r.marginPct,
        ]),
      );
    } else {
      exportRowsToCsv(
        'wastage-report.csv',
        ['Date', 'Ingredient', 'Type', 'Qty', 'Unit', 'Cost (INR)', 'Reason'],
        wastage.map((w) => [
          w.createdAt.slice(0, 10),
          ingMap.get(w.ingredientId)?.name || w.ingredientId,
          w.wastageType,
          w.quantity,
          unitMap.get(w.unitId)?.code || '',
          (w.costPaise / 100).toFixed(2),
          w.reason,
        ]),
      );
    }
  };

  const handleSaveNumericPolicy = async () => {
    const targetPct = Math.min(99, Math.max(1, Number(foodCostPctInput) || 32));
    const expiryDays = Math.min(365, Math.max(1, Math.round(Number(nearExpiryDaysInput) || 7)));
    await saveOutletInventoryPolicy({
      ...policy,
      defaultFoodCostTargetPct: targetPct,
      nearExpiryDays: expiryDays,
    });
    onNotice('Updated target food cost & expiry window');
    await onRefresh();
  };

  return (
    <div className="space-y-4">
      <section className="app-card space-y-3 p-4 sm:p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            <Sliders className="h-3.5 w-3.5 text-[#1D63ED]" /> Outlet Inventory Policy
          </h3>
          <span className="num text-xs font-semibold text-[#6B7280]">
            {ledger.length} ledger movements on this device
          </span>
        </div>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FieldLabel label="Negative Stock Policy">
            <SelectDropdown
              size="sm"
              ariaLabel="Negative Stock Policy"
              value={policy.negativeStockPolicy}
              onChange={async (val) => {
                await saveOutletInventoryPolicy({
                  ...policy,
                  negativeStockPolicy: val as OutletInventoryPolicy['negativeStockPolicy'],
                });
                onNotice('Updated negative stock policy');
                await onRefresh();
              }}
              options={[
                { value: 'strict', label: 'Strict (Block)' },
                { value: 'warning', label: 'Warning' },
                { value: 'allow', label: 'Allow Negative' },
              ]}
            />
          </FieldLabel>

          <FieldLabel label="Refund Inventory Policy">
            <SelectDropdown
              size="sm"
              ariaLabel="Refund Inventory Policy"
              value={policy.refundInventoryPolicy}
              onChange={async (val) => {
                await saveOutletInventoryPolicy({
                  ...policy,
                  refundInventoryPolicy: val as OutletInventoryPolicy['refundInventoryPolicy'],
                });
                onNotice('Updated refund inventory policy');
                await onRefresh();
              }}
              options={[
                { value: 'discard', label: 'Discard (Food Safety)' },
                { value: 'return_to_stock', label: 'Return to Stock' },
              ]}
            />
          </FieldLabel>

          <FieldLabel label="Food Cost Target (%)">
            <div className="flex gap-1.5">
              <input
                type="number"
                min="1"
                max="99"
                value={foodCostPctInput}
                onChange={(e) => setFoodCostPctInput(e.target.value)}
                onBlur={() => void handleSaveNumericPolicy()}
                className="app-control w-full"
              />
            </div>
          </FieldLabel>

          <FieldLabel label="Near Expiry Alert (Days)">
            <div className="flex gap-1.5">
              <input
                type="number"
                min="1"
                max="365"
                value={nearExpiryDaysInput}
                onChange={(e) => setNearExpiryDaysInput(e.target.value)}
                onBlur={() => void handleSaveNumericPolicy()}
                className="app-control w-full"
              />
              <button
                type="button"
                onClick={() => void handleSaveNumericPolicy()}
                className="app-secondary shrink-0 text-xs"
              >
                Save
              </button>
            </div>
          </FieldLabel>
        </div>
      </section>

      <section className="app-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
          <div className="flex flex-wrap gap-1.5">
            {(['valuation', 'food_cost', 'wastage'] as const).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setReportType(r)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                  reportType === r
                    ? 'bg-[#1D63ED] text-white'
                    : 'bg-[#F3F4F6] text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                {r === 'valuation' ? 'Stock Valuation' : r === 'food_cost' ? 'Food Cost' : 'Wastage'}
              </button>
            ))}
          </div>
          <button type="button" onClick={handleExport} className="app-secondary text-xs">
            <Download className="h-3.5 w-3.5 text-[#1D63ED]" /> Export CSV
          </button>
        </div>

        <div className="overflow-x-auto">
          {reportType === 'valuation' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">Ingredient</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-3 py-2.5 text-right">Cost / Unit</th>
                  <th className="px-4 py-2.5 text-right">Valuation</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {ingredients.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#6B7280]">
                      No ingredients recorded yet.
                    </td>
                  </tr>
                ) : (
                  ingredients.map((i) => (
                    <tr key={i.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-mono text-[11px] text-[#6B7280]">{i.sku}</td>
                      <td className="px-3 py-2.5 font-semibold text-[#111827]">{i.name}</td>
                      <td className="num px-3 py-2.5 text-right">
                        {i.currentStock} {unitMap.get(i.baseUnitId)?.code || ''}
                      </td>
                      <td className="num px-3 py-2.5 text-right text-[#4B5563]">
                        {formatRupees(i.costPerBaseUnitPaise)}
                      </td>
                      <td className="num px-4 py-2.5 text-right font-semibold text-[#111827]">
                        {formatRupees(Math.round(Math.max(0, i.currentStock) * i.costPerBaseUnitPaise))}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportType === 'food_cost' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">Dish</th>
                  <th className="px-3 py-2.5 text-right">Cost / Serving</th>
                  <th className="px-3 py-2.5 text-right">Selling Price</th>
                  <th className="px-3 py-2.5 text-right">Food Cost %</th>
                  <th className="px-4 py-2.5 text-right">Margin %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {recipes.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#6B7280]">
                      No active recipes recorded yet.
                    </td>
                  </tr>
                ) : (
                  recipes.map((r) => (
                    <tr key={r.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-semibold text-[#111827]">{r.menuItemName}</td>
                      <td className="num px-3 py-2.5 text-right">{formatRupees(r.costPerServingPaise)}</td>
                      <td className="num px-3 py-2.5 text-right text-[#4B5563]">
                        {formatRupees(r.sellingPricePaise)}
                      </td>
                      <td className="num px-3 py-2.5 text-right font-semibold">{r.foodCostPct}%</td>
                      <td className="num px-4 py-2.5 text-right font-semibold text-[#1D63ED]">
                        {r.marginPct}%
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {reportType === 'wastage' && (
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Ingredient</th>
                  <th className="px-3 py-2.5">Type</th>
                  <th className="px-3 py-2.5 text-right">Qty</th>
                  <th className="px-3 py-2.5 text-right">Cost</th>
                  <th className="px-4 py-2.5">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {wastage.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#6B7280]">
                      No wastage recorded yet.
                    </td>
                  </tr>
                ) : (
                  wastage.map((w) => (
                    <tr key={w.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 text-[#6B7280]">{w.createdAt.slice(0, 10)}</td>
                      <td className="px-3 py-2.5 font-semibold text-[#111827]">
                        {ingMap.get(w.ingredientId)?.name || w.ingredientId}
                      </td>
                      <td className="px-3 py-2.5 capitalize text-[#4B5563]">
                        {w.wastageType.replace('_', ' ')}
                      </td>
                      <td className="num px-3 py-2.5 text-right">
                        {w.quantity} {unitMap.get(w.unitId)?.code || ''}
                      </td>
                      <td className="num px-3 py-2.5 text-right font-semibold text-[#111827]">
                        {formatRupees(w.costPaise)}
                      </td>
                      <td className="px-4 py-2.5 text-[#6B7280]">{w.reason}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
