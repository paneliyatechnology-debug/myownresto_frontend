import { useBusiness } from '../../multiOutlet/services/businessView';
import {
  ArrowsDownUp, ArrowsLeftRight, ArrowRight, CaretRight, CheckCircle, ClipboardText,
  CookingPot, Package, Plus, ShoppingCart, Sliders, Trash, Warning,
} from '@phosphor-icons/react';
import { PantryCrate } from './PantryCrate';
import { useEffect, useMemo, useState } from 'react';
import { formatRupees } from '../../../api/client';
import { SelectDropdown } from '../../../components/SelectDropdown';
import type { InventoryDashboardSummary } from '../services/inventoryReportService';
import type { Ingredient, InventoryUnit, StockLedgerEntry, Supplier } from '../types/inventory';

interface Props {
  summary: InventoryDashboardSummary;
  recentMovements: StockLedgerEntry[];
  ingredients?: Ingredient[];
  units?: InventoryUnit[];
  suppliers?: Supplier[];
  onNavigate: (tab: string) => void;
  onAutoReorderPo?: (supplierId: string) => Promise<void>;
}

export function InventoryDashboardTab({
  summary,
  recentMovements,
  ingredients = [],
  units = [],
  suppliers = [],
  onNavigate,
  onAutoReorderPo,
}: Props) {
  const biz = useBusiness();
  const [selectedSupplierId, setSelectedSupplierId] = useState(suppliers[0]?.id || '');
  const [creatingPo, setCreatingPo] = useState(false);

  useEffect(() => {
    if (suppliers.length > 0 && !suppliers.some((s) => s.id === selectedSupplierId)) {
      setSelectedSupplierId(suppliers[0].id);
    }
  }, [suppliers, selectedSupplierId]);

  const ingMap = useMemo(() => new Map(ingredients.map((i) => [i.id, i])), [ingredients]);
  const unitMap = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const metrics = [
    { label: 'Stock value', value: formatRupees(summary.totalValuePaise), icon: Package,
      note: `${summary.totalIngredients} active ${biz.retail ? 'stock item' : 'ingredient'}${summary.totalIngredients === 1 ? '' : 's'}`, target: 'ingredients' },
    { label: 'Low / out of stock', value: `${summary.lowStockCount} / ${summary.outOfStockCount}`, icon: Warning,
      note: `${summary.expiringSoonCount} expiring soon · ${summary.expiredCount} expired`, target: 'ingredients' },
    { label: 'Purchases today', value: formatRupees(summary.todayPurchasesPaise), icon: ShoppingCart,
      note: `${summary.todayMovementsCount} stock movement${summary.todayMovementsCount === 1 ? '' : 's'} today`, target: 'purchasing' },
    { label: 'Used today', value: formatRupees(summary.todayConsumptionPaise), icon: CookingPot,
      note: `${formatRupees(summary.todayWastagePaise)} wastage today`, target: 'ledger' },
  ];
  const empty = !summary.totalIngredients;
  const showAlerts = !empty || summary.alerts.length > 0;

  return (
    <div className="stock-overview">
      <div className="stock-metrics">
        {metrics.map(({ label, value, note, target, icon: Icon }) => (
          <button key={label} onClick={() => onNavigate(target)}>
            <span>{label}<i><Icon weight="duotone" size={20} /></i></span>
            <strong>{value}</strong>
            <small>{note}</small>
          </button>
        ))}
      </div>

      <div className="stock-overview-row">
        {empty ? (
          <section className="stock-start">
            <div>
              <h3>{biz.retail ? 'Set up store stock' : 'Set up your kitchen'}</h3>
              <p>{biz.retail ? 'Link products to stock items to track units sold and reorder levels.' : 'Start with ingredients to track stock and food costs.'}</p>
              <div className="stock-guide">
                {[
                  { label: biz.retail ? 'Add stock items' : 'Add raw ingredients', target: 'ingredients:add' },
                  { label: biz.retail ? 'Link products to stock' : 'Link dishes to recipes', target: 'recipes' },
                  { label: 'Add a supplier', target: 'purchasing:new_supplier' },
                ].map(({ label, target }, i) => (
                  <button key={target} onClick={() => onNavigate(target)}>
                    <span>{i + 1}</span>{label}<ArrowRight size={16} />
                  </button>
                ))}
              </div>
            </div>
            {biz.retail ? <Package className="pantry-crate text-[#27654f]" size={125} weight="duotone" /> : <PantryCrate />}
          </section>
        ) : (
          <section className="stock-panel">
            <header>
              <h3>Stock value by category</h3>
              <button onClick={() => onNavigate('reports')}>View reports <ArrowRight /></button>
            </header>
            <div className="stock-categories">
              {summary.valueByCategory.map((c, i) => {
                const share = summary.totalValuePaise ? c.valuePaise / summary.totalValuePaise * 100 : 0;
                return (
                  <div key={i}>
                    <span>{c.categoryName} <small>{Math.round(share)}%</small></span>
                    <strong>{formatRupees(c.valuePaise)}</strong>
                    <div><div style={{ width: share + '%', backgroundColor: c.color }} /></div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
        <section className="stock-panel stock-actions">
          <h3>Stock actions</h3>
          {[
            { label: 'Stock audit', icon: ClipboardText, target: 'audit' },
            { label: 'Adjust stock', icon: Sliders, target: 'operations:adjust' },
            { label: 'Record wastage', icon: Trash, target: 'operations:wastage' },
            { label: 'Transfer stock', icon: ArrowsLeftRight, target: 'transfers' },
          ].map(({ label, icon: Icon, target }) => (
            <button key={target} onClick={() => onNavigate(target)}>
              <i><Icon size={18} weight="duotone" /></i>{label}<CaretRight size={15} />
            </button>
          ))}
        </section>
      </div>

      {showAlerts && (
        <section className="stock-panel">
          <header>
            <h3>Stock alerts <small>{summary.alerts.length}</small></h3>
            <button onClick={() => onNavigate('ingredients')}>Manage stock <ArrowRight /></button>
          </header>
          {summary.alerts.length ? (
            <div className="stock-alerts">
              {summary.alerts.map(a => {
                const target = a.type === 'purchase_pending' ? 'purchasing'
                  : ['expired', 'expiring_soon'].includes(a.type) ? 'ledger' : 'ingredients';
                return (
                  <button key={a.id} data-level={a.severity} onClick={() => onNavigate(target)}>
                    <Warning size={19} />
                    <span>{a.title}<small>{a.detail}</small></span>
                    <em>{a.severity}</em>
                  </button>
                );
              })}
            </div>
          ) : <p className="stock-clear"><CheckCircle size={19} />No stock or expiry alerts.</p>}
        </section>
      )}

      {summary.reorderSuggestions.length > 0 && (
        <section className="stock-panel">
          <header>
            <h3>Reorder suggestions <small>{summary.reorderSuggestions.length}</small></h3>
            <button onClick={() => onNavigate('purchasing')}>View purchasing <ArrowRight /></button>
          </header>
          <div className="stock-scroll">
            <table>
              <thead><tr><th>Ingredient</th><th>SKU</th><th>On hand</th><th>Reorder level</th><th>Suggested</th><th>Est. cost</th></tr></thead>
              <tbody>
                {summary.reorderSuggestions.map(r => {
                  const ing = ingMap.get(r.ingredientId);
                  const unit = ing ? unitMap.get(ing.baseUnitId)?.code : '';
                  return (
                    <tr key={r.ingredientId}>
                      <td>{r.name}</td><td>{r.sku}</td><td>{r.currentStock} {unit}</td><td>{r.reorderLevel} {unit}</td>
                      <td><strong>+{r.suggestedQty} {unit}</strong></td><td>{formatRupees(r.estimatedCostPaise)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {onAutoReorderPo && (
            <footer className="page-actions">
              {suppliers.length ? <>
                <SelectDropdown size="sm" ariaLabel="Reorder supplier" value={selectedSupplierId}
                  onChange={setSelectedSupplierId} options={suppliers.map(s => ({ value: s.id, label: s.name, badge: s.code }))} />
                <button className="emphasis" disabled={creatingPo || !selectedSupplierId} onClick={async () => {
                  setCreatingPo(true);
                  try {
                    await onAutoReorderPo(selectedSupplierId);
                  } finally {
                    setCreatingPo(false);
                  }
                }}><ShoppingCart />{creatingPo ? 'Creating…' : 'Create draft PO'}</button>
              </> : <button onClick={() => onNavigate('purchasing:new_supplier')}><Plus />Add supplier to order</button>}
            </footer>
          )}
        </section>
      )}

      <section className="stock-panel">
        <header>
          <h3>Recent movements on this device</h3>
          <button onClick={() => onNavigate('ledger')}>View ledger <ArrowRight /></button>
        </header>
        {!recentMovements.length ? (
          <div className="stock-empty">
            <i><ArrowsDownUp weight="duotone" size={24} /></i>
            <div><strong>No movements saved on this device</strong>
              <p>Open the ledger to check recent cloud movements.</p>
            </div>
          </div>
        ) : (
          <div className="stock-scroll">
            <table>
              <thead><tr><th>Time</th><th>Ingredient</th><th>Type</th><th>Change</th><th>Balance</th><th>Reason</th></tr></thead>
              <tbody>
                {recentMovements.slice(0, 8).map(m => {
                  const unit = unitMap.get(m.unitId)?.code;
                  return (
                    <tr key={m.id}>
                      <td>{new Date(m.createdAt).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</td>
                      <td>{ingMap.get(m.ingredientId)?.name || m.ingredientId}</td>
                      <td className="capitalize">{m.movementType.replace(/_/g, ' ')}</td>
                      <td><strong data-negative={m.quantityDelta < 0}>{m.quantityDelta > 0 ? '+' : ''}{m.quantityDelta} {unit}</strong></td>
                      <td>{m.balanceAfter} {unit}</td>
                      <td>{m.reason.replace(/\s*\([0-9a-f]{8}-[0-9a-f-]+\)/gi, '')}</td>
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
