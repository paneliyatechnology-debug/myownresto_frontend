import { exportRowsToCsv } from '../services/inventoryReportService';
import { singleSubmit } from '../../../utils/singleSubmit';
import { useBusiness } from '../../multiOutlet/services/businessView';
import {
  ChefHat,
  DownloadSimple,
  PencilSimple as Edit3,
  Plus,
  MagnifyingGlass as Search,
  Sparkle,
  Trash as Trash2,
  X,
} from '@phosphor-icons/react';
import React, { useEffect, useMemo, useState } from 'react';
import { apiAction, apiFetch, formatRupees } from '../../../api/client';
import { FieldLabel, PageGuide } from '../../../components/FormField';
import { SelectDropdown } from '../../../components/SelectDropdown';
import type { MenuItem } from '../../../types/pos';
import { calculateRecipeFoodCost, computeEffectiveIngredientBaseQty } from '../services/foodCostService';
import { deactivateRecipe, saveRecipe } from '../services/recipeService';
import type {
  Ingredient,
  InventoryUnit,
  OutletInventoryPolicy,
  Recipe,
  RecipeIngredientLine,
} from '../types/inventory';

interface Props {
  outletId?: string;
  policy?: OutletInventoryPolicy;
  menuItems: MenuItem[];
  ingredients: Ingredient[];
  units: InventoryUnit[];
  recipes: Recipe[];
  onRefresh: () => Promise<void>;
  onNotice: (msg: string) => void;
  onError: (err: string) => void;
}

export function RecipesTab({
  outletId,
  policy,
  menuItems,
  ingredients,
  units,
  recipes,
  onRefresh,
  onNotice,
  onError,
}: Props) {
  const biz = useBusiness();
  const [menuItemId, setMenuItemId] = useState(menuItems[0]?.id || '');
  const [customDishName, setCustomDishName] = useState('');
  const [sellingPriceRupees, setSellingPriceRupees] = useState('250');
  const [yieldServings, setYieldServings] = useState('1');
  const [lines, setLines] = useState<RecipeIngredientLine[]>([]);
  const [editingRecipeId, setEditingRecipeId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [suggesting, setSuggesting] = useState(false);

  const activeIngredients = useMemo(
    () => ingredients.filter((i) => i.status === 'active'),
    [ingredients],
  );

  useEffect(() => {
    if (menuItems.length > 0 && (!menuItemId || !menuItems.some((m) => m.id === menuItemId))) {
      if (!editingRecipeId) {
        setMenuItemId(menuItems[0].id);
      }
    }
  }, [menuItems, menuItemId, editingRecipeId]);

  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  const selectedMenuItem = menuItems.find((m) => m.id === menuItemId);
  const effectivePricePaise = selectedMenuItem
    ? selectedMenuItem.basePricePaise
    : Math.round(Number(sellingPriceRupees || 0) * 100);

  const targetFoodCostPct = policy?.defaultFoodCostTargetPct ?? 32;

  const previewCost = useMemo(() => {
    try {
      return calculateRecipeFoodCost(
        {
          lines,
          yieldServings: Number(yieldServings || 1),
          sellingPricePaise: effectivePricePaise,
          targetFoodCostPct,
        },
        ingMap,
        unitMap,
      );
    } catch {
      return null;
    }
  }, [lines, yieldServings, effectivePricePaise, targetFoodCostPct, ingMap, unitMap]);

  const filteredRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return recipes;
    return recipes.filter(
      (r) =>
        r.menuItemName.toLowerCase().includes(q) ||
        r.lines.some((l) => (ingMap.get(l.ingredientId)?.name || '').toLowerCase().includes(q)),
    );
  }, [recipes, search, ingMap]);

  function downloadRecipes() {
    const rows = filteredRecipes.flatMap(recipe => recipe.lines.map(line => [
      recipe.menuItemName,
      ingMap.get(line.ingredientId)?.name ?? line.ingredientId,
      line.quantity,
      unitMap.get(line.unitId)?.code ?? line.unitId,
      recipe.yieldServings,
      line.prepLossPct,
      line.wastagePct,
      line.isOptional ? 'Yes' : 'No',
    ]));
    const filename = ['recipes', outletId, new Date().toISOString().slice(0, 10)].filter(Boolean).join('-');
    exportRowsToCsv(filename + '.csv', [
      biz.retail ? 'Product' : 'Menu item', biz.retail ? 'Stock item' : 'Ingredient',
      'Recipe quantity', 'Unit', 'Yield', 'Prep loss (%)', 'Wastage (%)', 'Optional',
    ], rows);
  }

  const addLine = () => {
    const first = activeIngredients[0];
    if (!first) {
      onError('Add an active stock item first');
      return;
    }
    setLines((p) => [
      ...p,
      {
        id: crypto.randomUUID(),
        ingredientId: first.id,
        quantity: biz.retail ? 1 : 100,
        unitId: first.baseUnitId,
        prepLossPct: 0,
        wastagePct: 0,
        isOptional: false,
      },
    ]);
  };

  const resetEditor = () => {
    setEditingRecipeId(null);
    setLines([]);
    setCustomDishName('');
    setYieldServings('1');
    if (menuItems[0]?.id) setMenuItemId(menuItems[0].id);
  };

  const handleLoadRecipeForEdit = (r: Recipe) => {
    setEditingRecipeId(r.id);
    const matchingMenu = menuItems.find((m) => m.id === r.menuItemId);
    if (matchingMenu) {
      setMenuItemId(matchingMenu.id);
    } else {
      setMenuItemId('');
      setCustomDishName(r.menuItemName);
      setSellingPriceRupees((r.sellingPricePaise / 100).toFixed(2));
    }
    setYieldServings(String(r.yieldServings || 1));
    setLines(r.lines.map((l) => ({ ...l, id: l.id || crypto.randomUUID() })));
  };

  const handleAiSuggest = async () => {
    const dishName = selectedMenuItem?.name || customDishName.trim();
    if (!dishName) {
      onError('Select a dish or enter a dish name first');
      return;
    }
    if (activeIngredients.length === 0) {
      onError('Add raw ingredients first so suggested items can match your stock');
      return;
    }
    setSuggesting(true);
    try {
      const res = await apiFetch<{
        suggestedIngredients: Array<{ ingredientId: string; quantity: number | null }>;
      }>('/api/v1/recipes/ai-suggest', {
        method: 'POST', body: JSON.stringify({ dishName }),
      });
      const newLines: RecipeIngredientLine[] = [];
      for (const suggestion of res.suggestedIngredients) {
        const match = ingMap.get(suggestion.ingredientId);
        if (!match) continue;
        newLines.push({
          id: crypto.randomUUID(), ingredientId: match.id,
          quantity: (suggestion.quantity ?? 0) * Math.max(1, Number(yieldServings || 1)),
          unitId: match.baseUnitId, prepLossPct: 0, wastagePct: 0, isOptional: false,
        });
      }
      if (!newLines.length) onNotice('No matching stock found. Add ingredients manually.');
      if (newLines.length > 0) {
        setLines(newLines);
        onNotice(`Loaded ${newLines.length} suggested ingredient line(s) — review quantities before saving`);
      }
    } catch (e) {
      onError(e instanceof Error ? e.message : 'Suggestion unavailable');
    } finally {
      setSuggesting(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const targetId =
        selectedMenuItem?.id || `dish-${customDishName.trim().toLowerCase().replace(/\s+/g, '-')}`;
      const targetName = selectedMenuItem?.name || customDishName.trim();
      if (!targetName || lines.length === 0) {
        onError('Select an item and add at least one stock line');
        return;
      }
      if (lines.some((l) => !Number.isFinite(l.quantity) || l.quantity <= 0)) {
        onError('All ingredient quantities must be greater than zero');
        return;
      }
      const editing = recipes.find(r => r.id === editingRecipeId);
      if (editing?.shared && editing.menuItemId !== targetId) throw Error('Keep the original dish when editing a shared recipe');
      if (selectedMenuItem && !recipes.some(r => !r.shared && r.menuItemId === targetId)) {
        const items = lines.map(line => {
          const ingredient = ingMap.get(line.ingredientId);
          if (!ingredient || line.isOptional || line.substituteIngredientId) {
            throw Error('Shared recipes require fixed stock ingredients');
          }
          const usage = computeEffectiveIngredientBaseQty(line, ingredient, unitMap);
          return { ingredientId: ingredient.id, quantity: usage.effectiveQtyWithLoss / Math.max(1, Number(yieldServings || 1)) };
        });
        await apiAction('/api/v1/recipes', { method: 'POST',
          body: JSON.stringify({ outletId, itemId: targetId, portionSize: '1 serving', items }) });
      } else await saveRecipe({
        outletId,
        menuItemId: targetId,
        menuItemName: targetName,
        sellingPricePaise: effectivePricePaise,
        yieldServings: Math.max(1, Number(yieldServings || 1)),
        lines,
      });
      resetEditor();
      onNotice(`Saved stock usage for ${targetName}`);
      await onRefresh();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Failed to save recipe');
    }
  };

  return (
    <div className="space-y-4">
      {recipes.some(r => r.shared) && <p className="app-card p-3 text-sm">Shared recipes deduct counted stock when a bill is settled. Enter physical counts in Adjustments and set ingredient costs before reviewing margins. Shared edits save final quantities per serving including loss.</p>}
      {biz.retail && !menuItems.length ? (
        <div className="app-card p-5 text-sm">
          <h3>Start with a product</h3>
          <p className="mt-1 text-slate-600">Add a product in Products &amp; pricing, then link it to stock here. If you already have products, check the connection and refresh.</p>
        </div>
      ) : <form onSubmit={singleSubmit(handleSave)} className="app-card space-y-4 p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ChefHat className="h-4 w-4 text-[#1D63ED]" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
              {biz.retail ? 'Product stock link' : editingRecipeId ? 'Edit Recipe (Creates New Version)' : 'Recipe & Food Cost Editor'}
            </h3>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {editingRecipeId && (
              <button type="button" onClick={resetEditor} className="app-secondary text-xs">
                <X className="h-3.5 w-3.5" /> Cancel Edit
              </button>
            )}
            {!biz.retail && <button
              type="button"
              disabled={suggesting}
              onClick={() => void handleAiSuggest()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#C7D9FD] bg-[#EEF4FF] px-3 py-1.5 text-xs font-semibold text-[#1D63ED] hover:bg-[#DCE8FF] disabled:opacity-50"
            >
              <Sparkle className="h-3.5 w-3.5" />
              {suggesting ? 'Suggesting...' : 'Suggest ingredients'}
            </button>}
            <button
              type="button"
              onClick={addLine}
              className="app-secondary text-xs"
            >
              <Plus className="h-3.5 w-3.5 text-[#1D63ED]" /> {biz.retail ? 'Add stock line' : 'Add Ingredient Line'}
            </button>
          </div>
        </div>

        <PageGuide
          title={biz.retail ? 'Stock per sale' : 'Recipes & Food Costing'}
          description={biz.retail ? 'Choose a product and the stock to deduct when it sells. For a single unit use 1 unit per sale. For a pack of six use 6 units per sale.' : "Link each menu dish to the raw ingredients used per serving. When you settle an order in Billing POS, these ingredient quantities are automatically deducted from stock."}
        />

        <div className="grid gap-3 sm:grid-cols-4">
          {menuItems.length > 0 ? (
            <FieldLabel label={biz.retail ? 'Product' : 'Menu Dish'} required className="sm:col-span-2">
              <SelectDropdown
                ariaLabel={biz.retail ? 'Product' : 'Menu Dish'}
                value={menuItemId}
                onChange={setMenuItemId}
                searchable
                searchPlaceholder="Search items..."
                options={menuItems.map((m) => ({
                  value: m.id,
                  label: m.name,
                  badge: formatRupees(m.basePricePaise),
                }))}
              />
            </FieldLabel>
          ) : (
            <FieldLabel label={biz.retail ? 'Product name' : 'Dish Name'} required className="sm:col-span-2">
              <input
                value={customDishName}
                onChange={(e) => setCustomDishName(e.target.value)}
                placeholder="e.g. Butter Chicken"
                className="app-control w-full"
              />
            </FieldLabel>
          )}
          {menuItems.length === 0 && (
            <FieldLabel label="Selling Price (₹)" required>
              <input
                type="number"
                step="0.01"
                min="0"
                value={sellingPriceRupees}
                onChange={(e) => setSellingPriceRupees(e.target.value)}
                placeholder="250"
                className="app-control w-full"
              />
            </FieldLabel>
          )}
          <FieldLabel label={biz.retail ? 'Sale units per batch' : 'Batch Yield (Servings)'} hint="Usually 1">
            <input
              type="number"
              min={1}
              value={yieldServings}
              onChange={(e) => setYieldServings(e.target.value)}
              placeholder="1"
              className="app-control w-full"
            />
          </FieldLabel>
        </div>

        {lines.length > 0 && (
          <div className="space-y-2">
            {lines.map((line) => {
              const selectedIng = ingMap.get(line.ingredientId);
              const baseUnit = selectedIng ? unitMap.get(selectedIng.baseUnitId) : undefined;
              const compatibleUnits = baseUnit
                ? units.filter((u) => u.dimension === baseUnit.dimension)
                : units;
              const lineBreakdown = previewCost?.lineBreakdowns.find((b) => b.lineId === line.id);

              return (
                <div
                  key={line.id}
                  className="recipe-line grid items-end gap-2.5 rounded-xl border border-[#E5E7EB] bg-[#F8F9FA] p-3 sm:grid-cols-12"
                >
                  <FieldLabel label={biz.retail ? 'Stock item' : 'Raw Ingredient'} className="sm:col-span-4">
                    <SelectDropdown
                      size="sm"
                      ariaLabel="Raw Ingredient"
                      value={line.ingredientId}
                      searchPlaceholder="Search ingredients..."
                      onChange={(val) => {
                        const ing = ingMap.get(val);
                        setLines((p) =>
                          p.map((l) =>
                            l.id === line.id
                              ? { ...l, ingredientId: val, unitId: ing?.baseUnitId || l.unitId }
                              : l,
                          ),
                        );
                      }}
                      options={activeIngredients.map((i) => ({
                        value: i.id,
                        label: i.name,
                        badge: unitMap.get(i.baseUnitId)?.code,
                      }))}
                    />
                  </FieldLabel>
                  <FieldLabel label="Qty Used" className="sm:col-span-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={line.quantity}
                      onChange={(e) =>
                        setLines((p) =>
                          p.map((l) =>
                            l.id === line.id ? { ...l, quantity: Number(e.target.value) } : l,
                          ),
                        )
                      }
                      className="app-control w-full"
                    />
                  </FieldLabel>
                  <FieldLabel label="Unit" className="sm:col-span-2">
                    <SelectDropdown
                      size="sm"
                      ariaLabel="Unit"
                      value={line.unitId}
                      onChange={(val) =>
                        setLines((p) =>
                          p.map((l) => (l.id === line.id ? { ...l, unitId: val } : l)),
                        )
                      }
                      options={compatibleUnits.map((u) => ({
                        value: u.id,
                        label: u.code,
                        description: u.name,
                      }))}
                    />
                  </FieldLabel>
                  <FieldLabel label="Prep Loss %" className="sm:col-span-2">
                    <input
                      type="number"
                      min={0}
                      max={95}
                      value={line.prepLossPct}
                      onChange={(e) =>
                        setLines((p) =>
                          p.map((l) =>
                            l.id === line.id
                              ? { ...l, prepLossPct: Math.min(95, Math.max(0, Number(e.target.value))) }
                              : l,
                          ),
                        )
                      }
                      className="app-control w-full"
                    />
                  </FieldLabel>
                  <div className="flex items-center justify-between gap-2 pb-1 sm:col-span-2 sm:justify-end">
                    <span className="num text-xs font-semibold text-[#111827]">
                      {lineBreakdown ? formatRupees(lineBreakdown.lineCostPaise) : '—'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLines((p) => p.filter((l) => l.id !== line.id))}
                      title="Remove ingredient line"
                      className="rounded-lg p-1.5 text-[#6B7280] hover:bg-[#E5E7EB] hover:text-[#111827]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {previewCost && lines.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#C7D9FD] bg-[#EEF4FF]/60 px-4 py-3 text-xs">
            <div className="flex flex-wrap items-center gap-4">
              <span>
                Cost / Serving:{' '}
                <strong className="num text-[#111827]">
                  {formatRupees(previewCost.costPerServingPaise)}
                </strong>
              </span>
              <span>
                {biz.retail ? 'Unit cost' : 'Food cost'} %:{' '}
                <strong
                  className={`num ${
                    previewCost.status === 'healthy' ? 'text-[#1D63ED]' : 'text-[#111827]'
                  }`}
                >
                  {previewCost.foodCostPct}%
                </strong>{' '}
                <span className="text-[11px] text-[#6B7280]">(target ≤ {targetFoodCostPct}%)</span>
              </span>
              <span>
                Gross Profit:{' '}
                <strong className="num text-[#1D63ED]">
                  {formatRupees(previewCost.grossProfitPaise)}
                </strong>{' '}
                ({previewCost.marginPct}%)
              </span>
            </div>
            <button type="submit" className="app-primary text-xs">
              {editingRecipeId ? 'Save New Version' : biz.retail ? 'Save stock link' : 'Save Recipe'}
            </button>
          </div>
        )}
      </form>}

      {/* Active Recipes List */}
      <section className="app-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-[#6B7280]">
            {biz.retail ? 'Linked products' : 'Active recipes & food costing'} ({filteredRecipes.length})
          </h3>
          <button type="button" onClick={downloadRecipes} disabled={!filteredRecipes.some(r => r.lines.length)}
            className="inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-xs font-semibold disabled:opacity-50">
            <DownloadSimple className="h-4 w-4" /> Export CSV
          </button>
          <div className="relative min-w-[200px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search items or stock..."
              className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-1.5 pl-8 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
            />
          </div>
        </div>

        {filteredRecipes.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#6B7280]">
            {biz.retail ? 'No products linked yet. Add stock lines to track sales.' : 'No active recipes yet. Select a dish and add ingredients to track food cost.'}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                  <th className="px-4 py-2.5">{biz.retail ? 'Product' : 'Menu Item'}</th>
                  <th className="px-3 py-2.5">{biz.retail ? 'Stock items' : 'Ingredients'}</th>
                  <th className="px-3 py-2.5">Ver</th>
                  <th className="px-3 py-2.5 text-right">{biz.retail ? 'Cost / unit' : 'Cost / Serving'}</th>
                  <th className="px-3 py-2.5 text-right">Selling Price</th>
                  <th className="px-3 py-2.5 text-right">{biz.retail ? 'Unit cost %' : 'Food Cost %'}</th>
                  <th className="px-3 py-2.5 text-right">Gross Profit</th>
                  <th className="px-4 py-2.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {filteredRecipes.map((r) => {
                  const pending = r.shared && r.lines.some(l => !ingMap.get(l.ingredientId)?.costPerBaseUnitPaise);
                  const overTarget = r.foodCostPct > targetFoodCostPct;
                  return (
                    <tr key={r.id} className="hover:bg-[#F8F9FA]">
                      <td className="px-4 py-2.5 font-semibold text-[#111827]">{r.menuItemName}</td>
                      <td className="px-3 py-2.5 text-[11px] text-[#6B7280]">
                        {r.lines
                          .map((l) => {
                            const ing = ingMap.get(l.ingredientId);
                            const u = unitMap.get(l.unitId);
                            return `${ing?.name || 'Item'} (${l.quantity}${u?.code || ''})`;
                          })
                          .join(', ')}
                      </td>
                      <td className="px-3 py-2.5 text-[#6B7280]">{r.shared ? 'Shared' : 'v' + r.version}</td>
                      <td className="num px-3 py-2.5 text-right font-medium text-[#111827]">
                        {pending ? 'Cost pending' : formatRupees(r.costPerServingPaise)}
                      </td>
                      <td className="num px-3 py-2.5 text-right text-[#4B5563]">
                        {formatRupees(r.sellingPricePaise)}
                      </td>
                      <td className="num px-3 py-2.5 text-right">
                        <span
                          className={`inline-block rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                            overTarget
                              ? 'bg-[#111827] text-white'
                              : 'bg-[#EEF4FF] text-[#1D63ED]'
                          }`}
                        >
                          {pending ? '—' : r.foodCostPct + '%'}
                        </span>
                      </td>
                      <td className="num px-3 py-2.5 text-right font-semibold text-[#1D63ED]">
                        {pending ? '—' : formatRupees(r.grossProfitPaise)}{' '}
                        <span className="text-[11px] font-normal text-[#6B7280]">{!pending && '(' + r.marginPct + '%)'}</span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleLoadRecipeForEdit(r)}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#111827] hover:bg-[#F8F9FA]"
                          >
                            <Edit3 className="h-3 w-3 text-[#1D63ED]" /> Edit
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              if (r.shared) {
                                if (!window.confirm('Stop automatic stock deductions for ' + r.menuItemName + ' on all devices?')) return;
                                try {
                                  await apiAction('/api/v1/recipes/' + r.id + '?outletId=' + encodeURIComponent(r.outletId || outletId || ''), { method: 'DELETE' });
                                } catch (error) {
                                  onError(error instanceof Error ? error.message : 'Could not remove recipe');
                                  return;
                                }
                              } else await deactivateRecipe(r.id);
                              await onRefresh();
                              onNotice(`Removed stock usage for ${r.menuItemName}`);
                            }}
                            className="inline-flex items-center gap-1 rounded-lg border border-[#E5E7EB] bg-white px-2 py-1 text-[11px] font-semibold text-[#6B7280] hover:bg-[#F3F4F6] hover:text-[#111827]"
                            title="Deactivate recipe"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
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
    </div>
  );
}
