import { sharedRecipes } from '../modules/inventory/services/sharedRecipes';
import { initialPanel } from '../routes/panel';
import { PageMark } from '../components/ui/PageMark';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import { refreshOutletStock } from '../modules/inventory/services/cloudStockService';
import {
  ArrowsLeftRight as ArrowLeftRight,
  ChartBar as BarChart3,
  BookOpen,
  ChefHat,
  ClipboardText as ClipboardCheck,
  SquaresFour as LayoutDashboard,
  Package,
  ShoppingCart,
  Sliders,
  CashRegister, CaretDown, Plus, Receipt, Wrench,
} from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { activeOutletId, apiFetch, getToken } from '../api/client';
import { CashShiftsTab } from '../modules/inventory/components/CashShiftsTab';
import { IngredientsTab } from '../modules/inventory/components/IngredientsTab';
import { InventoryDashboardTab } from '../modules/inventory/components/InventoryDashboardTab';
import { LedgerAndBatchesTab } from '../modules/inventory/components/LedgerAndBatchesTab';
import { PurchasingTab } from '../modules/inventory/components/PurchasingTab';
import { RecipesTab } from '../modules/inventory/components/RecipesTab';
import { StockAuditTab } from '../modules/inventory/components/StockAuditTab';
import { TransfersAndReportsTab } from '../modules/inventory/components/TransfersAndReportsTab';
import { getOutletInventoryPolicy } from '../modules/inventory/repositories/inventoryRepository';
import { listBatches } from '../modules/inventory/services/batchService';
import { listCategories, listIngredients } from '../modules/inventory/services/ingredientService';
import {
  getInventoryDashboardSummary,
  type InventoryDashboardSummary,
} from '../modules/inventory/services/inventoryReportService';
import {
  createPurchaseOrder,
  listGoodsReceipts,
  listPurchaseInvoices,
  listPurchaseOrders,
  listSuppliers,
} from '../modules/inventory/services/purchasingService';
import { listActiveRecipes } from '../modules/inventory/services/recipeService';
import { listCashShifts, type UnifiedCashShift } from '../modules/inventory/services/shiftService';
import { listStockLedger } from '../modules/inventory/services/stockLedgerService';
import {
  listStockAdjustments,
  listStockTransfers,
  listWastageRecords,
} from '../modules/inventory/services/stockOperationsService';
import { listUnits } from '../modules/inventory/services/unitConversionService';
import type {
  GoodsReceipt,
  Ingredient,
  InventoryBatch,
  InventoryCategory,
  InventoryUnit,
  OutletInventoryPolicy,
  PurchaseInvoice,
  PurchaseOrder,
  Recipe,
  StockAdjustment,
  StockLedgerEntry,
  StockTransfer,
  Supplier,
  WastageRecord,
} from '../modules/inventory/types/inventory';
import { localDb } from '../services/offline/localDatabase';
import { loadMenuCache, saveMenuCache } from '../services/offline/localMenuRepository';
import type { Category, MenuItem } from '../types/pos';

type InvTab =
  | 'dashboard'
  | 'ingredients'
  | 'recipes'
  | 'audit'
  | 'ledger'
  | 'operations'
  | 'purchasing'
  | 'transfers'
  | 'reports'
  | 'shifts';

const TABS: Array<{ id: InvTab; label: string; icon: typeof Package }> = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'ingredients', label: 'Ingredients', icon: Package },
  { id: 'recipes', label: 'Recipes', icon: ChefHat },
  { id: 'purchasing', label: 'Purchasing', icon: ShoppingCart },
  { id: 'ledger', label: 'Stock ledger', icon: BookOpen },
  { id: 'reports', label: 'Reports', icon: BarChart3 },
  { id: 'audit', label: 'Stock audit', icon: ClipboardCheck },
  { id: 'operations', label: 'Adjust & wastage', icon: Sliders },
  { id: 'transfers', label: 'Transfers', icon: ArrowLeftRight },
  { id: 'shifts', label: 'Cash shifts', icon: CashRegister },
];

const tools = TABS.filter(t => ['audit', 'operations', 'transfers'].includes(t.id));
const sections = TABS.filter(t => !tools.includes(t) && t.id !== 'shifts');

function InventoryNav({ tab, onSelect, pending }: { tab: InvTab; onSelect: (id: InvTab) => void; pending: number }) {
  const biz = useBusiness();
  const tabLabel = ({ id, label }: Pick<typeof TABS[number], 'id' | 'label'>) =>
    biz.retail && id === 'ingredients' ? 'Stock items' : biz.retail && id === 'recipes' ? 'Product links' : label;
  const more = useRef<HTMLDetailsElement>(null);
  const selectedTool = tools.find(t => t.id === tab);
  useEffect(() => {
    const close = (e: PointerEvent) => {
      if (more.current && !more.current.contains(e.target as Node)) more.current.open = false;
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, []);
  const item = ({ id, label, icon: Icon }: typeof TABS[number]) => (
    <button key={id} aria-pressed={id === tab} onClick={() => {
      if (more.current?.open) {
        more.current.open = false;
        more.current.querySelector('summary')?.focus();
      }
      onSelect(id);
    }}>
      <Icon size={18} weight={tab === id ? 'fill' : 'regular'} />{tabLabel({ id, label })}
      {id === 'purchasing' && pending > 0 && <small>{pending}</small>}
    </button>
  );
  return (
    <nav className="stock-nav" aria-label="Inventory sections">
      {sections.map(item)}
      <details ref={more} data-active={!!selectedTool}
        onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) e.currentTarget.open = false; }}
        onKeyDown={e => {
          if (e.key === 'Escape') {
            e.currentTarget.open = false;
            e.currentTarget.querySelector('summary')?.focus();
          }
        }}>
        <summary><Wrench size={17} />{selectedTool?.label || 'Stock tools'}<CaretDown size={14} /></summary>
        <div>{tools.map(item)}</div>
      </details>
      <select aria-label="Inventory section" value={tab} onChange={e => onSelect(e.target.value as InvTab)}>
        {TABS.map(t => <option value={t.id} key={t.id}>{t.label}</option>)}
      </select>
    </nav>
  );
}

export function InventoryPage() {
  const biz = useBusiness();
  const outletId = activeOutletId() || 'default-outlet';

  const [tab, setTab] = useState<InvTab>(() => initialPanel('dashboard', ['suppliers']) === 'suppliers' ? 'purchasing' : initialPanel<InvTab>('dashboard', TABS.map(t=>t.id)));
  const [ingAction, setIngAction] = useState<'add' | null>(null);
  const [poAction, setPoAction] = useState<'new_po' | 'new_supplier' | null>(null);
  const [opsFocus, setOpsFocus] = useState<'adjust' | 'wastage' | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [summary, setSummary] = useState<InventoryDashboardSummary | null>(null);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [units, setUnits] = useState<InventoryUnit[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [ledger, setLedger] = useState<StockLedgerEntry[]>([]);
  const [batches, setBatches] = useState<InventoryBatch[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);
  const [purchaseInvoices, setPurchaseInvoices] = useState<PurchaseInvoice[]>([]);
  const [goodsReceipts, setGoodsReceipts] = useState<GoodsReceipt[]>([]);
  const [adjustments, setAdjustments] = useState<StockAdjustment[]>([]);
  const [wastage, setWastage] = useState<WastageRecord[]>([]);
  const [transfers, setTransfers] = useState<StockTransfer[]>([]);
  const [menuItems, setMenuItems] = useState<MenuItem[]>([]);
  const [policy, setPolicy] = useState<OutletInventoryPolicy>({
    outletId,
    negativeStockPolicy: 'strict',
    refundInventoryPolicy: 'discard',
    defaultFoodCostTargetPct: 32,
    nearExpiryDays: 7,
  });
  const [shifts, setShifts] = useState<UnifiedCashShift[]>([]);

  const handleNotice = (text: string) => {
    setErr(null);
    setMsg(text);
    toast.success(text);
  };

  const handleError = (text: string) => {
    setMsg(null);
    setErr(text);
    toast.error(text);
  };

  const loadAll = async () => {
    try {
      await refreshOutletStock(outletId).catch((e) => {
        setErr('Showing local stock. ' + (e instanceof Error ? e.message : 'Sync unavailable'));
      });
      const [
        sum,
        ings,
        cats,
        uList,
        rcps,
        ldg,
        btc,
        sups,
        pos,
        pinvs,
        grns,
        adjs,
        wst,
        trfs,
        pol,
        cachedMenu,
        shiftList,
      ] = await Promise.all([
        getInventoryDashboardSummary(outletId),
        listIngredients(outletId),
        listCategories(),
        listUnits(),
        listActiveRecipes(localDb, outletId),
        listStockLedger({ outletId }),
        listBatches(),
        listSuppliers(),
        listPurchaseOrders(),
        listPurchaseInvoices(),
        listGoodsReceipts(),
        listStockAdjustments(),
        listWastageRecords(),
        listStockTransfers(),
        getOutletInventoryPolicy(outletId),
        loadMenuCache(outletId),
        listCashShifts(outletId).catch(() => []),
      ]);

      setSummary(sum);
      setIngredients(ings);
      setCategories(cats);
      setUnits(uList);
      setRecipes(rcps);
      setLedger(ldg);
      setBatches(btc.filter((b) => !b.outletId || b.outletId === outletId));
      setSuppliers(sups);
      setPurchaseOrders(pos.filter((p) => !p.outletId || p.outletId === outletId));
      setPurchaseInvoices(pinvs.filter((p) => !p.outletId || p.outletId === outletId));
      setGoodsReceipts(grns.filter((g) => !g.outletId || g.outletId === outletId));
      setAdjustments(adjs.filter((a) => !a.outletId || a.outletId === outletId));
      setWastage(wst.filter((w) => !w.outletId || w.outletId === outletId));
      setTransfers(
        trfs.filter(
          (t) =>
            !t.sourceOutletId ||
            t.sourceOutletId === outletId ||
            t.destinationOutletId === outletId,
        ),
      );
      setPolicy(pol);
      setShifts(shiftList);

      let dishes = cachedMenu.items;
      if (cachedMenu.items.length > 0) {
        setMenuItems(cachedMenu.items);
      } else if (getToken()) {
        const [remoteCats, remoteItems] = await Promise.all([
          apiFetch<Category[]>(`/api/v1/menu/categories?outletId=${encodeURIComponent(outletId)}`).catch(() => []),
          apiFetch<MenuItem[]>(`/api/v1/menu/items?view=register&outletId=${encodeURIComponent(outletId)}`).catch(() => []),
        ]);
        if (remoteItems.length > 0) {
          await saveMenuCache(outletId, remoteCats, remoteItems).catch(() => undefined);
          dishes = remoteItems;
          setMenuItems(remoteItems);
        }
      }
      const shared = await sharedRecipes(outletId, dishes, ings, uList, pol.defaultFoodCostTargetPct);
      const sharedIds = new Set(shared.map(r => r.menuItemId));
      setRecipes([...shared, ...rcps.filter(r => !sharedIds.has(r.menuItemId))]);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load inventory data');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadAll();
    const resume = () => void loadAll();
    window.addEventListener('online', resume);
    return () => window.removeEventListener('online', resume);
  }, [outletId]);

  const handleNavigate = (target: string) => {
    const [base, sub] = target.split(':');
    const nextTab = base as InvTab;
    setTab(nextTab);
    if (base === 'ingredients' && sub === 'add') {
      setIngAction('add');
    } else if (base === 'purchasing' && (sub === 'new_po' || sub === 'new_supplier')) {
      setPoAction(sub);
    } else if (base === 'operations' && (sub === 'adjust' || sub === 'wastage')) {
      setOpsFocus(sub);
    } else {
      setOpsFocus(null);
    }
  };

  const handleAutoReorderPo = async (supplierId: string) => {
    if (!summary || summary.reorderSuggestions.length === 0) return;
    try {
      const ingMap = new Map(ingredients.map((i) => [i.id, i]));
      const lines = summary.reorderSuggestions
        .map((r) => {
          const ing = ingMap.get(r.ingredientId);
          if (!ing) return null;
          return {
            id: crypto.randomUUID(),
            ingredientId: ing.id,
            quantity: r.suggestedQty,
            unitId: ing.baseUnitId,
            unitCostPaise: ing.costPerBaseUnitPaise,
            discountPaise: 0,
            taxRatePct: ing.taxRatePct ?? 5,
          };
        })
        .filter((x): x is NonNullable<typeof x> => Boolean(x));
      if (lines.length === 0) return;
      const po = await createPurchaseOrder({
        supplierId,
        outletId,
        lines,
        notes: 'Auto-generated from Low Stock Reorder Suggestions',
      });
      handleNotice(`Created Draft PO ${po.poNumber} for ${lines.length} low-stock item(s)`);
      await loadAll();
      setTab('purchasing');
    } catch (e) {
      handleError(e instanceof Error ? e.message : 'Failed to create reorder PO');
    }
  };

  const activeIngCount = ingredients.filter((i) => i.status === 'active').length;
  const pendingPoCount = purchaseOrders.filter(
    (p) => p.status === 'draft' || p.status === 'approved' || p.status === 'sent' || p.status === 'partially_received',
  ).length;
  const hasOpenShift = shifts.some((s) => s.status === 'open');

  return (
    <div className="stock-page">
      <header className="page-heading">
        <div><PageMark /><h2>{biz.label('inventory', 'Inventory & shifts')}</h2>
          <p>{loading ? 'Loading inventory…' :
            `${activeIngCount} active ${biz.retail ? 'stock item' : 'ingredient'}${activeIngCount === 1 ? '' : 's'} · ${recipes.length} ${biz.retail ? 'product link' : 'recipe'}${recipes.length === 1 ? '' : 's'} · ${suppliers.length} supplier${suppliers.length === 1 ? '' : 's'}`}</p>
        </div>
        <div className="page-actions">
          <button className="stock-shift" aria-pressed={tab === 'shifts'} onClick={() => handleNavigate('shifts')}>
            <CashRegister />Cash shifts
            {!loading && <span data-open={hasOpenShift}>{hasOpenShift ? 'Open' : 'Closed'}</span>}
          </button>
          {tab === 'dashboard' && <>
            <button onClick={() => handleNavigate(biz.workflow.stock)}>
              <Package />{{
                audit: 'Count stock', recipes: 'Recipe costing', ledger: 'Stock ledger',
                'operations:wastage': 'Record wastage', 'operations:adjust': 'Adjust stock',
              }[biz.workflow.stock]}
            </button>
            <button onClick={() => handleNavigate('purchasing:new_po')}><Receipt />New PO</button>
            <button className="emphasis" onClick={() => handleNavigate('ingredients:add')}><Plus />{biz.retail ? 'Add stock item' : 'Add ingredient'}</button>
          </>}
        </div>
      </header>
      {err && (
        <div className="flex items-center justify-between rounded-xl border border-[#D1D5DB] bg-[#F3F4F6] px-4 py-2.5 text-xs font-semibold text-[#111827]">
          <span>{err}</span>
          <button type="button" onClick={() => setErr(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}
      {msg && (
        <div className="flex items-center justify-between rounded-xl border border-[#C7D9FD] bg-[#EEF4FF] px-4 py-2.5 text-xs font-semibold text-[#1D63ED]">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-[11px] underline">
            Dismiss
          </button>
        </div>
      )}

      <InventoryNav tab={tab} onSelect={handleNavigate} pending={pendingPoCount} />
      <div className="stock-content" data-view={tab}>
      {loading && !summary ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4 animate-pulse">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="app-card h-24 p-4">
              <div className="h-3 w-24 rounded bg-[#F3F4F6]" />
              <div className="mt-4 h-6 w-28 rounded bg-[#E5E7EB]" />
            </div>
          ))}
        </div>
      ) : (
        <>
          {tab === 'dashboard' && summary && (
            <InventoryDashboardTab
              summary={summary}
              recentMovements={ledger}
              ingredients={ingredients}
              units={units}
              suppliers={suppliers}
              onNavigate={handleNavigate}
              onAutoReorderPo={handleAutoReorderPo}
            />
          )}

          {tab === 'audit' && (
            <StockAuditTab
              ingredients={ingredients}
              categories={categories}
              units={units}
              adjustments={adjustments}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}

          {tab === 'ingredients' && (
            <IngredientsTab
              outletId={outletId}
              ingredients={ingredients}
              categories={categories}
              units={units}
              suppliers={suppliers}
              initialAction={ingAction}
              onConsumeInitialAction={() => setIngAction(null)}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}

          {tab === 'recipes' && (
            <RecipesTab
              outletId={outletId}
              policy={policy}
              menuItems={menuItems}
              ingredients={ingredients}
              units={units}
              recipes={recipes}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}

          {(tab === 'ledger' || tab === 'operations') && (
            <LedgerAndBatchesTab
              mode={tab}
              ingredients={ingredients}
              units={units}
              ledger={ledger}
              batches={batches}
              adjustments={adjustments}
              wastage={wastage}
              focusAction={opsFocus}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}

          {tab === 'purchasing' && (
            <PurchasingTab
              outletId={outletId}
              ingredients={ingredients}
              units={units}
              suppliers={suppliers}
              purchaseOrders={purchaseOrders}
              purchaseInvoices={purchaseInvoices}
              goodsReceipts={goodsReceipts}
              initialAction={poAction}
              onConsumeInitialAction={() => setPoAction(null)}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}

          {(tab === 'transfers' || tab === 'reports') && (
            <TransfersAndReportsTab
              mode={tab}
              outletId={outletId}
              ingredients={ingredients}
              units={units}
              recipes={recipes}
              ledger={ledger}
              wastage={wastage}
              transfers={transfers}
              policy={policy}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}

          {tab === 'shifts' && (
            <CashShiftsTab
              outletId={outletId}
              shifts={shifts}
              onRefresh={loadAll}
              onNotice={handleNotice}
              onError={handleError}
            />
          )}
        </>
      )}
      </div>
    </div>
  );
}
