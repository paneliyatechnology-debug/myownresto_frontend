import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { CartLine, MenuItem } from '../../../types/pos';
import {
  ensureInventoryDefaults,
  saveOutletInventoryPolicy,
} from '../repositories/inventoryRepository';
import { createBatch, consumeFromBatches } from '../services/batchService';
import { calculateRecipeFoodCost } from '../services/foodCostService';
import { createIngredient, updateIngredient } from '../services/ingredientService';
import { getInventoryDashboardSummary } from '../services/inventoryReportService';
import {
  consumeInventoryForOrder,
  reverseInventoryForOrder,
} from '../services/posInventoryService';
import {
  calculatePurchaseOrderTotals,
  createPurchaseInvoice,
  createPurchaseOrder,
  receiveGoods,
  transitionPurchaseOrderStatus,
} from '../services/purchasingService';
import { recalculateRecipesForIngredient, saveRecipe } from '../services/recipeService';
import { listStockLedger, reconcileBalanceFromLedger } from '../services/stockLedgerService';
import {
  createStockAdjustment,
  createStockTransfer,
  dispatchStockTransfer,
  receiveStockTransfer,
  recordWastage,
} from '../services/stockOperationsService';
import {
  convertUnitQuantity,
  createCustomUnit,
  listUnits,
} from '../services/unitConversionService';

function makeMenuItem(id: string, name: string, basePricePaise: number): MenuItem {
  return {
    id,
    categoryId: 'cat-1',
    name,
    dietaryType: 'non_veg',
    basePricePaise,
    gstRate: 5,
    gstMode: 'exclusive',
    kitchenStation: 'HOT',
    isAvailable: true,
  };
}

function makeCartLine(item: MenuItem, quantity: number): CartLine {
  return {
    lineId: crypto.randomUUID(),
    item,
    unitPricePaise: item.basePricePaise,
    addons: [],
    quantity,
    notes: '',
    itemDiscountPaise: 0,
    kotSentQty: quantity,
  };
}

describe('Phase 4 Restaurant Inventory, Recipe, Stock Ledger & Purchasing', () => {
  let db: PosLocalDatabase;

  beforeEach(async () => {
    db = new PosLocalDatabase(`test_inv_${crypto.randomUUID()}`);
    await db.isReady();
    await ensureInventoryDefaults(db);
  });

  afterEach(async () => {
    db.close();
    await db.delete();
  });

  it('performs deterministic unit conversions and blocks incompatible dimensions', async () => {
    const units = await listUnits(db);
    const kg = units.find((u) => u.code === 'kg')!;
    const g = units.find((u) => u.code === 'g')!;
    const l = units.find((u) => u.code === 'l')!;
    const ml = units.find((u) => u.code === 'ml')!;
    const doz = units.find((u) => u.code === 'doz')!;
    const pcs = units.find((u) => u.code === 'pcs')!;

    expect(convertUnitQuantity(1.5, kg, g)).toBe(1500);
    expect(convertUnitQuantity(2, l, ml)).toBe(2000);
    expect(convertUnitQuantity(3, doz, pcs)).toBe(36);

    const custom = await createCustomUnit(
      { code: 'tray', name: 'Egg Tray', dimension: 'count', toBaseFactor: 30 },
      db,
    );
    expect(convertUnitQuantity(2, custom, pcs)).toBe(60);

    expect(() => convertUnitQuantity(1, kg, ml)).toThrow(/Incompatible unit dimensions/);
  });

  it('computes recipe costing, food cost %, gross profit, margin %, and updates on price change', async () => {
    const chicken = await createIngredient(
      {
        name: 'Chicken Boneless',
        sku: 'MEA-CHK-01',
        categoryId: 'cat-meat',
        baseUnitId: 'unit-g',
        openingStock: 5000,
        costPerBaseUnitPaise: 40, // ₹0.40/g => ₹400/kg
      },
      db,
    );
    const butter = await createIngredient(
      {
        name: 'Butter',
        sku: 'DAI-BUT-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        openingStock: 2000,
        costPerBaseUnitPaise: 60, // ₹0.60/g
      },
      db,
    );

    const recipe = await saveRecipe(
      {
        menuItemId: 'menu-bc',
        menuItemName: 'Butter Chicken',
        sellingPricePaise: 40000, // ₹400
        yieldServings: 1,
        lines: [
          {
            id: 'l1',
            ingredientId: chicken.id,
            quantity: 200,
            unitId: 'unit-g',
            prepLossPct: 0,
            wastagePct: 0,
            isOptional: false,
          },
          {
            id: 'l2',
            ingredientId: butter.id,
            quantity: 50,
            unitId: 'unit-g',
            prepLossPct: 0,
            wastagePct: 0,
            isOptional: false,
          },
        ],
      },
      db,
    );

    // 200*40 + 50*60 = 8000 + 3000 = 11000 paise (₹110)
    expect(recipe.costPerServingPaise).toBe(11000);
    expect(recipe.foodCostPct).toBe(27.5);
    expect(recipe.grossProfitPaise).toBe(29000);
    expect(recipe.marginPct).toBe(72.5);

    // Ingredient price increases -> recipe cost updates
    await updateIngredient(chicken.id, { costPerBaseUnitPaise: 50 }, db);
    const updatedCount = await recalculateRecipesForIngredient(chicken.id, db);
    expect(updatedCount).toBe(1);

    const updatedRcp = await db.invRecipes.get(recipe.id);
    expect(updatedRcp?.costPerServingPaise).toBe(13000);
  });

  it('enforces FIFO, FEFO, and never consumes expired batches', async () => {
    const milk = await createIngredient(
      {
        name: 'Fresh Milk',
        sku: 'DAI-MLK-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-ml',
        trackingMode: 'batch_expiry',
        costPerBaseUnitPaise: 6,
      },
      db,
    );

    const yesterday = new Date(Date.now() - 86400000).toISOString();
    const in2Days = new Date(Date.now() + 2 * 86400000).toISOString();
    const in10Days = new Date(Date.now() + 10 * 86400000).toISOString();

    const expiredBatch = await createBatch(
      {
        ingredientId: milk.id,
        outletId: 'default-outlet',
        batchNumber: 'B-EXP',
        quantity: 1000,
        unitCostPaise: 6,
        expiryDate: yesterday,
        storageLocation: 'Chiller',
      },
      db,
    );
    const nearBatch = await createBatch(
      {
        ingredientId: milk.id,
        outletId: 'default-outlet',
        batchNumber: 'B-FEFO-1',
        quantity: 500,
        unitCostPaise: 6,
        expiryDate: in2Days,
        storageLocation: 'Chiller',
      },
      db,
    );
    await createBatch(
      {
        ingredientId: milk.id,
        outletId: 'default-outlet',
        batchNumber: 'B-FEFO-2',
        quantity: 500,
        unitCostPaise: 6,
        expiryDate: in10Days,
        storageLocation: 'Chiller',
      },
      db,
    );

    const allocs = await consumeFromBatches(
      {
        ingredientId: milk.id,
        outletId: 'default-outlet',
        quantityBase: 600,
        trackingMode: 'batch_expiry',
      },
      db,
    );

    expect(allocs.some((a) => a.batchId === expiredBatch.id)).toBe(false);
    expect(allocs[0].batchId).toBe(nearBatch.id);
    expect(allocs[0].quantityConsumed).toBe(500);
    expect(allocs[1].quantityConsumed).toBe(100);
  });

  it('prevents duplicate SKU, duplicate GRN, partial receipt over-marking, and invoice stock duplication', async () => {
    const paneer = await createIngredient(
      {
        name: 'Paneer',
        sku: 'DAI-PAN-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        openingStock: 0,
        costPerBaseUnitPaise: 40,
      },
      db,
    );
    await expect(
      createIngredient(
        {
          name: 'Paneer Dup',
          sku: 'DAI-PAN-01',
          categoryId: 'cat-dairy',
          baseUnitId: 'unit-g',
          costPerBaseUnitPaise: 40,
        },
        db,
      ),
    ).rejects.toThrow(/Duplicate SKU/);

    const po = await createPurchaseOrder(
      {
        supplierId: 'sup-1',
        lines: [
          {
            id: 'pol-1',
            ingredientId: paneer.id,
            quantity: 1000,
            unitId: 'unit-g',
            unitCostPaise: 40,
            taxRatePct: 5,
            discountPaise: 0,
          },
        ],
      },
      db,
    );
    const totals = calculatePurchaseOrderTotals(po.lines);
    expect(totals.totalPaise).toBe(42000);

    // Partial receipt (600g of 1000g)
    await receiveGoods(
      {
        purchaseOrderId: po.id,
        operationId: 'grn-op-1',
        lines: [
          {
            poLineId: 'pol-1',
            ingredientId: paneer.id,
            orderedQty: 1000,
            receivedQty: 600,
            damagedQty: 0,
            rejectedQty: 0,
            unitId: 'unit-g',
            unitCostPaise: 40,
          },
        ],
      },
      db,
    );

    // Retry same operationId -> idempotent, no duplicate stock
    await receiveGoods(
      {
        purchaseOrderId: po.id,
        operationId: 'grn-op-1',
        lines: [
          {
            poLineId: 'pol-1',
            ingredientId: paneer.id,
            orderedQty: 1000,
            receivedQty: 600,
            damagedQty: 0,
            rejectedQty: 0,
            unitId: 'unit-g',
            unitCostPaise: 40,
          },
        ],
      },
      db,
    );

    const poAfterPartial = await db.invPurchaseOrders.get(po.id);
    expect(poAfterPartial?.status).toBe('partially_received');
    const ingAfterPartial = await db.invIngredients.get(paneer.id);
    expect(ingAfterPartial?.currentStock).toBe(600);

    // Purchase Invoice must not duplicate stock
    await createPurchaseInvoice(
      {
        invoiceNumber: 'SUP-INV-100',
        supplierId: 'sup-1',
        purchaseOrderId: po.id,
        invoiceDate: '2026-11-30',
        subtotalPaise: po.subtotalPaise,
        taxPaise: po.taxPaise,
      },
      db,
    );
    expect((await db.invIngredients.get(paneer.id))?.currentStock).toBe(600);
  });

  it('prevents duplicate POS consumption, supports cancellation reversal & refund policy, and blocks negative stock in strict mode', async () => {
    const cheese = await createIngredient(
      {
        name: 'Mozzarella',
        sku: 'DAI-MOZ-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        openingStock: 300,
        costPerBaseUnitPaise: 50,
      },
      db,
    );
    const pizza = makeMenuItem('menu-pizza', 'Margherita', 30000);
    await saveRecipe(
      {
        menuItemId: pizza.id,
        menuItemName: pizza.name,
        sellingPricePaise: pizza.basePricePaise,
        yieldServings: 1,
        lines: [
          {
            id: 'l1',
            ingredientId: cheese.id,
            quantity: 100,
            unitId: 'unit-g',
            prepLossPct: 0,
            wastagePct: 0,
            isOptional: false,
          },
        ],
      },
      db,
    );

    // Consume 2 pizzas (200g)
    await consumeInventoryForOrder({ orderId: 'ord-1', items: [makeCartLine(pizza, 2)] }, db);
    // Duplicate call must be skipped
    const dupRes = await consumeInventoryForOrder(
      { orderId: 'ord-1', items: [makeCartLine(pizza, 2)] },
      db,
    );
    expect(dupRes.skipped).toBe(true);
    expect((await db.invIngredients.get(cheese.id))?.currentStock).toBe(100);

    // Strict mode blocks selling 2 more pizzas (needs 200g, only 100g left)
    await expect(
      consumeInventoryForOrder({ orderId: 'ord-2', items: [makeCartLine(pizza, 2)] }, db),
    ).rejects.toThrow(/Insufficient stock/);

    // Refund defaults to discard (no stock returned)
    const refundDiscard = await reverseInventoryForOrder(
      { orderId: 'ord-1', isRefund: true },
      db,
    );
    expect(refundDiscard.reversed).toBe(false);
    expect((await db.invIngredients.get(cheese.id))?.currentStock).toBe(100);

    // Cancellation reverses consumption back to 300g
    const cancelRes = await reverseInventoryForOrder({ orderId: 'ord-1' }, db);
    expect(cancelRes.reversed).toBe(true);
    expect((await db.invIngredients.get(cheese.id))?.currentStock).toBe(300);

    // Allow warning mode when configured
    await saveOutletInventoryPolicy(
      {
        outletId: 'default-outlet',
        negativeStockPolicy: 'warning',
        refundInventoryPolicy: 'discard',
        defaultFoodCostTargetPct: 32,
        nearExpiryDays: 7,
      },
      db,
    );
    const warnRes = await consumeInventoryForOrder(
      { orderId: 'ord-3', items: [makeCartLine(pizza, 4)] },
      db,
    );
    expect(warnRes.warnings.length).toBe(1);
    expect((await db.invIngredients.get(cheese.id))?.currentStock).toBe(-100);
  });

  it('completes the full Section 26 End-to-End Inventory, Recipe, POS, Wastage, Adjustment, Transfer & Reporting workflow', async () => {
    // 1-4. Ingredient + Unit + Conversion + Opening Stock
    const units = await listUnits(db);
    const kgUnit = units.find((u) => u.code === 'kg')!;
    const gUnit = units.find((u) => u.code === 'g')!;

    const rice = await createIngredient(
      {
        name: 'Basmati Rice',
        sku: 'DRY-RICE-01',
        categoryId: 'cat-dry',
        baseUnitId: gUnit.id,
        purchaseUnitId: kgUnit.id,
        conversionFactor: 1000,
        openingStock: 1000, // 1kg
        reorderLevel: 1500,
        costPerBaseUnitPaise: 12, // ₹0.12/g => ₹120/kg
        trackingMode: 'batch',
      },
      db,
    );

    // 5-8. Supplier + PO + Approve + Receive Goods (2kg = 2000g)
    const sup = await db.invSuppliers.put({
      id: 'sup-grain',
      name: 'Grain Co',
      code: 'SUP-GRN',
      contactPerson: 'Raj',
      phone: '9999999999',
      paymentTerms: 'Net 15',
      status: 'active',
      createdAt: new Date().toISOString(),
    });
    expect(sup).toBe('sup-grain');

    const po = await createPurchaseOrder(
      {
        supplierId: 'sup-grain',
        lines: [
          {
            id: 'pol-rice',
            ingredientId: rice.id,
            quantity: 2,
            unitId: kgUnit.id,
            unitCostPaise: 12000, // ₹120/kg
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      },
      db,
    );
    await transitionPurchaseOrderStatus(po.id, 'approved', db);
    await receiveGoods(
      {
        purchaseOrderId: po.id,
        lines: [
          {
            poLineId: 'pol-rice',
            ingredientId: rice.id,
            orderedQty: 2,
            receivedQty: 2,
            damagedQty: 0,
            rejectedQty: 0,
            unitId: kgUnit.id,
            unitCostPaise: 12000,
            batchNumber: 'RICE-B1',
          },
        ],
      },
      db,
    );

    // 9-10. Verify stock & valuation (1000 + 2000 = 3000g)
    expect((await db.invIngredients.get(rice.id))?.currentStock).toBe(3000);
    expect(await reconcileBalanceFromLedger(rice.id, db)).toBe(3000);

    // 11-13. Create recipe & configure menu item
    const biryani = makeMenuItem('menu-biryani', 'Veg Biryani', 25000);
    const recipe = await saveRecipe(
      {
        menuItemId: biryani.id,
        menuItemName: biryani.name,
        sellingPricePaise: biryani.basePricePaise,
        yieldServings: 1,
        lines: [
          {
            id: 'rl-1',
            ingredientId: rice.id,
            quantity: 250,
            unitId: gUnit.id,
            prepLossPct: 0,
            wastagePct: 0,
            isOptional: false,
          },
        ],
      },
      db,
    );
    expect(recipe.costPerServingPaise).toBe(3000); // 250g * ₹0.12 = ₹30

    // 14-17. Sell 2 Biryani in POS -> 500g consumed (2500g left)
    await consumeInventoryForOrder(
      { orderId: 'pos-ord-100', items: [makeCartLine(biryani, 2)] },
      db,
    );
    expect((await db.invIngredients.get(rice.id))?.currentStock).toBe(2500);

    // 18-19. Cancel order -> reversed back to 3000g
    await reverseInventoryForOrder({ orderId: 'pos-ord-100' }, db);
    expect((await db.invIngredients.get(rice.id))?.currentStock).toBe(3000);

    // 20-21. Record wastage (200g -> 2800g left)
    await recordWastage(
      {
        ingredientId: rice.id,
        quantity: 200,
        unitId: gUnit.id,
        wastageType: 'spoiled',
        reason: 'Moisture damage',
      },
      db,
    );
    expect((await db.invIngredients.get(rice.id))?.currentStock).toBe(2800);

    // 22-23. Stock adjustment (counted 2750g -> -50g adjustment)
    const adj = await createStockAdjustment(
      { ingredientId: rice.id, countedQty: 2750, reason: 'physical_count' },
      db,
    );
    expect(adj.differenceQty).toBe(-50);
    expect((await db.invIngredients.get(rice.id))?.currentStock).toBe(2750);

    // 24-27. Stock transfer (1500g from default-outlet to central-kitchen)
    const destRice = await createIngredient(
      {
        outletId: 'central-kitchen',
        name: 'Basmati Rice',
        sku: 'DRY-RICE-01',
        categoryId: 'cat-dry',
        baseUnitId: gUnit.id,
        openingStock: 0,
        costPerBaseUnitPaise: 12,
      },
      db,
    );
    const trf = await createStockTransfer(
      {
        sourceOutletId: 'default-outlet',
        destinationOutletId: 'central-kitchen',
        lines: [
          {
            id: 'tl-1',
            ingredientId: rice.id,
            requestedQty: 1500,
            unitId: gUnit.id,
          },
        ],
      },
      db,
    );
    await expect(receiveStockTransfer(trf.id, undefined, db)).rejects.toThrow('Dispatch');
    await dispatchStockTransfer(trf.id, db);
    expect((await db.invIngredients.get(rice.id))?.currentStock).toBe(1250);
    const partial = await receiveStockTransfer(trf.id, { 'tl-1': 400 }, db);
    expect(partial.status).toBe('partially_received');
    expect((await db.invIngredients.get(destRice.id))?.currentStock).toBe(400);
    await expect(receiveStockTransfer(trf.id, { 'tl-1': 1101 }, db)).rejects.toThrow('remaining');
    await dispatchStockTransfer(trf.id, db);
    await receiveStockTransfer(trf.id, undefined, db);
    await receiveStockTransfer(trf.id, undefined, db);
    expect((await db.invIngredients.get(destRice.id))?.currentStock).toBe(1500);

    // 30-31. Low stock alert triggered (1250 <= reorderLevel 1500) & Dashboard Report
    const summary = await getInventoryDashboardSummary('default-outlet', db);
    expect(summary.lowStockCount).toBe(1);
    expect(summary.alerts.some((a) => a.type === 'low_stock')).toBe(true);
    expect((await listStockLedger({}, db)).length).toBeGreaterThanOrEqual(6);
  });
});
