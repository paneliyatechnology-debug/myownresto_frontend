import { singleSubmit } from '../../../utils/singleSubmit';
import { useBusiness } from '../../multiOutlet/services/businessView';
import {
  Archive,
  ArrowCounterClockwise as Restore,
  PencilSimple as Edit3,
  FolderOpen,
  Package,
  Plus,
  Ruler,
  MagnifyingGlass as Search,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { FieldLabel } from '../../../components/FormField';
import { SelectDropdown } from '../../../components/SelectDropdown';
import {
  archiveIngredient,
  createCategory,
  createIngredient,
  restoreIngredient,
  updateIngredient,
} from '../services/ingredientService';
import { recalculateRecipesForIngredient } from '../services/recipeService';
import { createCustomUnit } from '../services/unitConversionService';
import type {
  Ingredient,
  InventoryCategory,
  InventoryUnit,
  Supplier,
  TrackingMode,
  UnitDimension,
} from '../types/inventory';

interface Props {
  outletId?: string;
  ingredients: Ingredient[];
  categories: InventoryCategory[];
  units: InventoryUnit[];
  suppliers?: Supplier[];
  initialAction?: 'add' | null;
  onConsumeInitialAction?: () => void;
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

interface IngredientFormState {
  name: string;
  sku: string;
  categoryId: string;
  baseUnitId: string;
  openingStock: string;
  reorderLevel: string;
  minimumStock: string;
  maximumStock: string;
  costRupees: string;
  taxRatePct: string;
  trackingMode: TrackingMode;
  storageLocation: string;
  shelfLifeDays: string;
  preferredSupplierId: string;
}

export function IngredientsTab({
  outletId,
  ingredients,
  categories,
  units,
  suppliers = [],
  initialAction,
  onConsumeInitialAction,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const biz = useBusiness();
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived'>('active');

  const defaultCatId = biz.retail ? 'cat-general' : categories[0]?.id || 'cat-dry';
  const defaultUnitId = units.find((u) => u.code === (biz.retail ? 'pcs' : 'g'))?.id || units[0]?.id || 'unit-g';

  const makeEmptyForm = (): IngredientFormState => ({
    name: '',
    sku: '',
    categoryId: defaultCatId,
    baseUnitId: defaultUnitId,
    openingStock: '0',
    reorderLevel: biz.retail ? '0' : '100',
    minimumStock: '0',
    maximumStock: '0',
    costRupees: '0',
    taxRatePct: '5',
    trackingMode: biz.type === 'bakery' ? 'batch_expiry' : 'standard',
    storageLocation: 'Main Store',
    shelfLifeDays: '',
    preferredSupplierId: '',
  });

  const [ingModalOpen, setIngModalOpen] = useState(false);
  const [editingIng, setEditingIng] = useState<Ingredient | null>(null);
  const [form, setForm] = useState<IngredientFormState>(makeEmptyForm);
  const [saving, setSaving] = useState(false);

  const [metaModalOpen, setMetaModalOpen] = useState(false);
  const [newCat, setNewCat] = useState('');
  const [unitForm, setUnitForm] = useState({
    code: '',
    name: '',
    dimension: 'count' as UnitDimension,
    toBaseFactor: '1',
  });

  useEffect(() => {
    if (initialAction === 'add') {
      setEditingIng(null);
      setForm(makeEmptyForm());
      setIngModalOpen(true);
      onConsumeInitialAction?.();
    }
  }, [initialAction]);

  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const catMap = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const supMap = useMemo(() => new Map(suppliers.map((s) => [s.id, s])), [suppliers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ingredients.filter((i) => {
      if (i.status !== statusFilter) return false;
      if (catFilter !== 'all' && i.categoryId !== catFilter) return false;
      if (!q) return true;
      return (
        i.name.toLowerCase().includes(q) ||
        i.sku.toLowerCase().includes(q) ||
        i.storageLocation.toLowerCase().includes(q)
      );
    });
  }, [ingredients, search, catFilter, statusFilter]);

  const activeCount = useMemo(
    () => ingredients.filter((i) => i.status === 'active').length,
    [ingredients],
  );
  const archivedCount = useMemo(
    () => ingredients.filter((i) => i.status === 'archived').length,
    [ingredients],
  );

  const openAddModal = () => {
    setEditingIng(null);
    setForm(makeEmptyForm());
    setIngModalOpen(true);
  };

  const openEditModal = (ing: Ingredient) => {
    setEditingIng(ing);
    setForm({
      name: ing.name,
      sku: ing.sku,
      categoryId: ing.categoryId || defaultCatId,
      baseUnitId: ing.baseUnitId || defaultUnitId,
      openingStock: String(ing.currentStock),
      reorderLevel: String(ing.reorderLevel),
      minimumStock: String(ing.minimumStock),
      maximumStock: String(ing.maximumStock),
      costRupees: (ing.costPerBaseUnitPaise / 100).toFixed(2),
      taxRatePct: String(ing.taxRatePct ?? 0),
      trackingMode: ing.trackingMode,
      storageLocation: ing.storageLocation || 'Main Store',
      shelfLifeDays: ing.shelfLifeDays ? String(ing.shelfLifeDays) : '',
      preferredSupplierId: ing.preferredSupplierId || '',
    });
    setIngModalOpen(true);
  };

  const handleSaveIngredient = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const costPaise = Math.max(0, Math.round(Number(form.costRupees || 0) * 100));
      const reorderLevel = Math.max(0, Number(form.reorderLevel || 0));
      const minimumStock = Math.max(0, Number(form.minimumStock || 0));
      const maximumStock = Math.max(0, Number(form.maximumStock || 0));
      const taxRatePct = Math.max(0, Number(form.taxRatePct || 0));
      const shelfLifeDays = form.shelfLifeDays.trim()
        ? Math.max(1, Math.round(Number(form.shelfLifeDays)))
        : undefined;

      if (editingIng) {
        const costChanged = costPaise !== editingIng.costPerBaseUnitPaise;
        await updateIngredient(editingIng.id, {
          name: form.name.trim(),
          sku: form.sku.trim(),
          categoryId: form.categoryId || defaultCatId,
          baseUnitId: form.baseUnitId || defaultUnitId,
          reorderLevel,
          minimumStock,
          maximumStock,
          costPerBaseUnitPaise: costPaise,
          taxRatePct,
          trackingMode: form.trackingMode,
          storageLocation: form.storageLocation.trim() || 'Main Store',
          shelfLifeDays,
          preferredSupplierId: form.preferredSupplierId || undefined,
        });
        let updatedRecipes = 0;
        if (costChanged) {
          updatedRecipes = await recalculateRecipesForIngredient(editingIng.id);
        }
        onNotice(
          updatedRecipes > 0
            ? `Updated ${form.name.trim()} & recalculated ${updatedRecipes} recipe(s)`
            : `Updated ${form.name.trim()}`,
        );
      } else {
        await createIngredient({
          outletId,
          name: form.name,
          sku: form.sku,
          categoryId: form.categoryId || defaultCatId,
          baseUnitId: form.baseUnitId || defaultUnitId,
          openingStock: Math.max(0, Number(form.openingStock || 0)),
          reorderLevel,
          minimumStock,
          maximumStock,
          costPerBaseUnitPaise: costPaise,
          taxRatePct,
          trackingMode: form.trackingMode,
          storageLocation: form.storageLocation.trim() || 'Main Store',
          shelfLifeDays,
          preferredSupplierId: form.preferredSupplierId || undefined,
        });
        onNotice(`Created stock item "${form.name.trim()}"`);
      }
      setIngModalOpen(false);
      setEditingIng(null);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save ingredient');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCat = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCategory({ name: newCat });
      setNewCat('');
      onNotice('Category added');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add category');
    }
  };

  const handleAddUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createCustomUnit({
        code: unitForm.code,
        name: unitForm.name,
        dimension: unitForm.dimension,
        toBaseFactor: Number(unitForm.toBaseFactor || 1),
      });
      setUnitForm({ code: '', name: '', dimension: 'count', toBaseFactor: '1' });
      onNotice('Custom unit added');
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to add unit');
    }
  };

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="app-card flex flex-wrap items-center justify-between gap-3 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SKU, location..."
              className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
            />
          </div>
          <SelectDropdown
            size="sm"
            ariaLabel="Filter category"
            className="min-w-[165px]"
            value={catFilter}
            onChange={setCatFilter}
            options={[
              { value: 'all', label: 'All Categories' },
              ...categories.map((c) => ({ value: c.id, label: c.name })),
            ]}
          />
          <div className="inline-flex rounded-lg bg-[#F3F4F6] p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setStatusFilter('active')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                statusFilter === 'active'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Active ({activeCount})
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter('archived')}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                statusFilter === 'archived'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Archived ({archivedCount})
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMetaModalOpen(true)}
            className="app-secondary text-xs"
          >
            <Ruler className="h-3.5 w-3.5 text-[#1D63ED]" /> Categories &amp; Units
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="app-primary text-xs"
          >
            <Plus className="h-3.5 w-3.5" weight="bold" /> {biz.retail ? 'Add stock item' : 'Add Ingredient'}
          </button>
        </div>
      </div>

      {/* Ingredients Table */}
      <section className="app-card overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
          <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            <Package className="h-3.5 w-3.5 text-[#1D63ED]" />
            {statusFilter === 'active' ? 'Active' : 'Archived'} {biz.retail ? 'stock items' : 'ingredients'} ({filtered.length})
          </h3>
        </div>

        {filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#6B7280]">
            {ingredients.length === 0 ? (
              <div className="space-y-3">
                <p>No stock added for this outlet yet.</p>
                <button type="button" onClick={openAddModal} className="app-primary text-xs">
                  <Plus className="h-3.5 w-3.5" /> {biz.retail ? 'Add your first stock item' : 'Add Your First Ingredient'}
                </button>
              </div>
            ) : (
              'No ingredients match your current filters.'
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">SKU</th>
                  <th className="px-3 py-2.5">{biz.retail ? 'Stock item' : 'Ingredient'}</th>
                  <th className="px-3 py-2.5">Category</th>
                  <th className="px-3 py-2.5 text-right">Stock</th>
                  <th className="px-3 py-2.5 text-right">Reorder</th>
                  <th className="px-3 py-2.5 text-right">Cost / Unit</th>
                  <th className="px-3 py-2.5 text-right">Value</th>
                  <th className="px-3 py-2.5">Tracking</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {filtered.map((ing) => {
                  const u = unitMap.get(ing.baseUnitId);
                  const out = ing.currentStock <= 0;
                  const low = !out && (ing.currentStock <= ing.reorderLevel || ing.currentStock <= ing.minimumStock);
                  const stockValPaise = Math.round(Math.max(0, ing.currentStock) * ing.costPerBaseUnitPaise);
                  return (
                    <tr key={ing.id} className="hover:bg-[#F8F9FA]">
                      <td className="whitespace-nowrap px-4 py-2.5 font-mono text-[11px] text-[#6B7280]">
                        {ing.sku}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#111827]">{ing.name}</div>
                        <div className="text-[11px] text-[#6B7280]">
                          {ing.storageLocation}
                          {ing.preferredSupplierId && supMap.get(ing.preferredSupplierId)
                            ? ` · ${supMap.get(ing.preferredSupplierId)!.name}`
                            : ''}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[#4B5563]">
                        {catMap.get(ing.categoryId)?.name || '—'}
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right">
                        <div className="font-bold text-[#111827]">
                          {ing.counted === false ? "Count pending" : `${ing.currentStock} ${u?.code ?? ""}`}
                        </div>
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            out
                              ? 'bg-[#111827] text-white'
                              : low
                              ? 'bg-[#EEF4FF] text-[#1D63ED]'
                              : 'bg-[#F3F4F6] text-[#4B5563]'
                          }`}
                        >
                          {out ? 'Out of Stock' : low ? 'Low Stock' : 'In Stock'}
                        </span>
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right text-[#6B7280]">
                        {ing.reorderLevel} {u?.code}
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right text-[#111827]">
                        {formatRupees(ing.costPerBaseUnitPaise)}
                        {ing.taxRatePct > 0 && (
                          <span className="ml-1 text-[10px] text-[#6B7280]">+{ing.taxRatePct}%</span>
                        )}
                      </td>
                      <td className="num whitespace-nowrap px-3 py-2.5 text-right font-semibold text-[#111827]">
                        {formatRupees(stockValPaise)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 capitalize text-[#4B5563]">
                        {ing.trackingMode.replace('_', ' + ')}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(ing)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                          >
                            <Edit3 className="h-3 w-3 text-[#1D63ED]" /> Edit
                          </button>
                          {ing.status === 'active' ? (
                            <button
                              type="button"
                              onClick={async () => {
                                await archiveIngredient(ing.id);
                                await onRefresh();
                                onNotice(`Archived ${ing.name}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                            >
                              <Archive className="h-3 w-3" /> Archive
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                await restoreIngredient(ing.id);
                                await onRefresh();
                                onNotice(`Restored ${ing.name}`);
                              }}
                              className="inline-flex items-center gap-1 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-2.5 py-1 text-[11px] font-semibold text-[#1D63ED]"
                            >
                              <Restore className="h-3 w-3" /> Restore
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Modal: Add / Edit Ingredient */}
      {ingModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-xs">
          <form
            onSubmit={singleSubmit(handleSaveIngredient)}
            className="max-h-[90dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 sm:p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#111827]">
                  {editingIng ? `Edit ${biz.retail ? 'stock item' : 'ingredient'} — ${editingIng.name}` : biz.retail ? 'Add stock item' : 'Add Raw Ingredient'}
                </h3>
                <p className="text-xs text-[#6B7280]">
                  {editingIng
                    ? 'Updating cost recalculates linked item costs.'
                    : 'Opening stock creates an immutable ledger entry automatically.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIngModalOpen(false)}
                className="rounded-lg bg-[#F3F4F6] p-1.5 text-[#4B5563] hover:bg-[#E5E7EB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <FieldLabel label={biz.retail ? 'Stock item name' : 'Ingredient Name'} required className="sm:col-span-2">
                <input
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder={biz.retail ? 'e.g. Cotton towel' : 'e.g. Malai Paneer'}
                  required
                  className="app-control w-full"
                />
              </FieldLabel>
              <FieldLabel label="SKU Code" required>
                <input
                  value={form.sku}
                  onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                  placeholder="e.g. DAI-PAN-01"
                  required
                  className="app-control w-full uppercase"
                />
              </FieldLabel>

              <FieldLabel label="Category">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Category"
                  value={form.categoryId}
                  onChange={(val) => setForm({ ...form, categoryId: val })}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                />
              </FieldLabel>

              <FieldLabel label="Base Unit" hint={editingIng ? 'Locked after creation' : biz.retail ? 'Used in stock links' : 'Used in recipes'}>
                <SelectDropdown
                  size="sm"
                  ariaLabel="Base Unit"
                  disabled={Boolean(editingIng)}
                  value={form.baseUnitId}
                  onChange={(val) => setForm({ ...form, baseUnitId: val })}
                  options={units.map((u) => ({ value: u.id, label: u.name, badge: u.code }))}
                />
              </FieldLabel>

              <FieldLabel label="Tracking Mode">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Tracking Mode"
                  value={form.trackingMode}
                  onChange={(val) => setForm({ ...form, trackingMode: val as TrackingMode })}
                  options={[
                    { value: 'standard', label: 'Standard (FIFO)' },
                    { value: 'batch', label: 'Batch Number' },
                    { value: 'expiry', label: 'Expiry (FEFO)' },
                    { value: 'batch_expiry', label: 'Batch + Expiry (FEFO)' },
                  ]}
                />
              </FieldLabel>

              {!editingIng ? (
                <FieldLabel label="Opening Stock" hint="In base unit">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.openingStock}
                    onChange={(e) => setForm({ ...form, openingStock: e.target.value })}
                    className="app-control w-full"
                  />
                </FieldLabel>
              ) : (
                <FieldLabel label="Current Stock" hint="Adjust via Stock Audit">
                  <input
                    disabled
                    value={`${editingIng.currentStock} ${unitMap.get(editingIng.baseUnitId)?.code || ''}`}
                    className="app-control w-full bg-[#F8F9FA] text-[#6B7280]"
                  />
                </FieldLabel>
              )}

              <FieldLabel label="Cost / Base Unit (₹)" required>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.costRupees}
                  onChange={(e) => setForm({ ...form, costRupees: e.target.value })}
                  required
                  className="app-control w-full"
                />
              </FieldLabel>

              <FieldLabel label="Tax / GST (%)">
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="28"
                  value={form.taxRatePct}
                  onChange={(e) => setForm({ ...form, taxRatePct: e.target.value })}
                  className="app-control w-full"
                />
              </FieldLabel>

              <FieldLabel label="Reorder Level" hint="Low-stock alert threshold">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.reorderLevel}
                  onChange={(e) => setForm({ ...form, reorderLevel: e.target.value })}
                  className="app-control w-full"
                />
              </FieldLabel>

              <FieldLabel label="Target Max Stock" hint="Used for PO suggestion">
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={form.maximumStock}
                  onChange={(e) => setForm({ ...form, maximumStock: e.target.value })}
                  className="app-control w-full"
                />
              </FieldLabel>

              <FieldLabel label="Storage Location">
                <input
                  value={form.storageLocation}
                  onChange={(e) => setForm({ ...form, storageLocation: e.target.value })}
                  placeholder="Main Store / Chiller"
                  className="app-control w-full"
                />
              </FieldLabel>

              <FieldLabel label="Preferred Supplier" className="sm:col-span-2">
                <SelectDropdown
                  size="sm"
                  ariaLabel="Preferred Supplier"
                  value={form.preferredSupplierId}
                  onChange={(val) => setForm({ ...form, preferredSupplierId: val })}
                  options={[
                    { value: '', label: 'No preferred supplier' },
                    ...suppliers.map((s) => ({ value: s.id, label: s.name, badge: s.code })),
                  ]}
                />
              </FieldLabel>

              <FieldLabel label="Shelf Life (Days)" hint="Optional">
                <input
                  type="number"
                  min="1"
                  value={form.shelfLifeDays}
                  onChange={(e) => setForm({ ...form, shelfLifeDays: e.target.value })}
                  placeholder="e.g. 7"
                  className="app-control w-full"
                />
              </FieldLabel>
            </div>

            <div className="flex justify-end gap-2 border-t border-[#E5E7EB] pt-4">
              <button
                type="button"
                onClick={() => setIngModalOpen(false)}
                className="app-secondary text-xs"
              >
                Cancel
              </button>
              <button type="submit" disabled={saving} className="app-primary text-xs">
                {saving ? 'Saving...' : editingIng ? 'Save Changes' : biz.retail ? 'Create stock item' : 'Create Ingredient'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Categories & Units Manager */}
      {metaModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#111827]/40 p-4 backdrop-blur-xs">
          <div className="max-h-[90dvh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl border border-[#E5E7EB] bg-white p-5 sm:p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#E5E7EB] pb-3">
              <div>
                <h3 className="text-base font-bold text-[#111827]">Categories &amp; Measurement Units</h3>
                <p className="text-xs text-[#6B7280]">
                  Organize ingredients by category and define custom conversion units.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMetaModalOpen(false)}
                className="rounded-lg bg-[#F3F4F6] p-1.5 text-[#4B5563] hover:bg-[#E5E7EB]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-4">
                <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                  <FolderOpen className="h-3.5 w-3.5 text-[#1D63ED]" /> Categories ({categories.length})
                </h4>
                <form onSubmit={singleSubmit(handleAddCat)} className="flex gap-1.5">
                  <input
                    value={newCat}
                    onChange={(e) => setNewCat(e.target.value)}
                    placeholder="New category name..."
                    required
                    className="app-control flex-1"
                  />
                  <button type="submit" className="app-primary text-xs">
                    Add
                  </button>
                </form>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((c) => (
                    <span
                      key={c.id}
                      className="inline-flex items-center gap-1.5 rounded-full border border-[#E5E7EB] bg-white px-2.5 py-1 text-xs font-medium text-[#111827]"
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: c.color || '#1D63ED' }}
                      />
                      {c.name}
                    </span>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-4">
                <h4 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#6B7280]">
                  <Ruler className="h-3.5 w-3.5 text-[#1D63ED]" /> Units ({units.length})
                </h4>
                <form onSubmit={singleSubmit(handleAddUnit)} className="grid grid-cols-2 gap-2">
                  <input
                    value={unitForm.code}
                    onChange={(e) => setUnitForm({ ...unitForm, code: e.target.value })}
                    placeholder="Code (e.g. tray)"
                    required
                    className="app-control"
                  />
                  <input
                    value={unitForm.name}
                    onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })}
                    placeholder="Name (e.g. Tray)"
                    required
                    className="app-control"
                  />
                  <SelectDropdown
                    size="sm"
                    ariaLabel="Unit Dimension"
                    value={unitForm.dimension}
                    onChange={(val) => setUnitForm({ ...unitForm, dimension: val as UnitDimension })}
                    options={[
                      { value: 'count', label: 'Count (base: pcs)' },
                      { value: 'weight', label: 'Weight (base: g)' },
                      { value: 'volume', label: 'Volume (base: ml)' },
                      { value: 'custom', label: 'Custom' },
                    ]}
                  />
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    value={unitForm.toBaseFactor}
                    onChange={(e) => setUnitForm({ ...unitForm, toBaseFactor: e.target.value })}
                    placeholder="Factor to base"
                    required
                    className="app-control"
                  />
                  <button type="submit" className="app-secondary col-span-2 text-xs">
                    + Add Custom Unit
                  </button>
                </form>
                <div className="max-h-36 space-y-1 overflow-y-auto text-xs">
                  {units.map((u) => (
                    <div
                      key={u.id}
                      className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1.5"
                    >
                      <span>
                        <strong className="font-mono text-[#1D63ED]">{u.code}</strong> · {u.name}
                      </span>
                      <span className="text-[11px] text-[#6B7280]">
                        {u.dimension} (×{u.toBaseFactor})
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
