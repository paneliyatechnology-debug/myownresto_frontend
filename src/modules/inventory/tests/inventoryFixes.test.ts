import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureInventoryDefaults } from '../repositories/inventoryRepository';
import { createBatch } from '../services/batchService';
import {
  archiveIngredient,
  createIngredient,
  restoreIngredient,
  updateIngredient,
} from '../services/ingredientService';
import {
  cancelPurchaseOrder,
  createPurchaseOrder,
  createSupplier,
  receiveGoods,
  transitionPurchaseOrderStatus,
} from '../services/purchasingService';
import { deactivateRecipe, listActiveRecipes, saveRecipe } from '../services/recipeService';
import {
  closeCashShift,
  listCashShifts,
  openCashShift,
  recordShiftCashMovement,
} from '../services/shiftService';
import {
  cancelStockTransfer,
  createStockTransfer,
  recordWastage,
} from '../services/stockOperationsService';

describe('Inventory & Shifts Redesign Logic Fixes', () => {
  let db: PosLocalDatabase;

  beforeEach(async () => {
    db = new PosLocalDatabase(`test_inv_fix_${crypto.randomUUID()}`);
    await db.isReady();
    await ensureInventoryDefaults(db);
  });

  afterEach(async () => {
    db.close();
    await db.delete();
  });

  it('scopes SKU uniqueness per outlet on update and supports archive/restore', async () => {
    const a1 = await createIngredient(
      {
        outletId: 'outlet-a',
        name: 'Paneer',
        sku: 'PAN-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        costPerBaseUnitPaise: 40,
      },
      db,
    );
    const a2 = await createIngredient(
      {
        outletId: 'outlet-a',
        name: 'Butter',
        sku: 'BUT-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        costPerBaseUnitPaise: 50,
      },
      db,
    );
    await createIngredient(
      {
        outletId: 'outlet-b',
        name: 'Butter B',
        sku: 'BUT-99',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-g',
        costPerBaseUnitPaise: 50,
      },
      db,
    );

    // Same outlet duplicate must throw
    await expect(updateIngredient(a2.id, { sku: 'PAN-01' }, db)).rejects.toThrow(
      /Duplicate SKU/,
    );

    // Different outlet same SKU must succeed
    const updated = await updateIngredient(a1.id, { sku: 'BUT-99' }, db);
    expect(updated.sku).toBe('BUT-99');

    const archived = await archiveIngredient(a1.id, db);
    expect(archived.status).toBe('archived');
    const restored = await restoreIngredient(a1.id, db);
    expect(restored.status).toBe('active');
  });

  it('scopes recipes by outlet and supports deactivating a recipe', async () => {
    const ing = await createIngredient(
      {
        outletId: 'outlet-1',
        name: 'Flour',
        sku: 'FLR-01',
        categoryId: 'cat-dry',
        baseUnitId: 'unit-g',
        costPerBaseUnitPaise: 5,
      },
      db,
    );

    const r1 = await saveRecipe(
      {
        outletId: 'outlet-1',
        menuItemId: 'dish-1',
        menuItemName: 'Naan',
        sellingPricePaise: 5000,
        yieldServings: 1,
        lines: [
          {
            id: 'l1',
            ingredientId: ing.id,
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

    await saveRecipe(
      {
        outletId: 'outlet-2',
        menuItemId: 'dish-2',
        menuItemName: 'Roti',
        sellingPricePaise: 3000,
        yieldServings: 1,
        lines: [
          {
            id: 'l2',
            ingredientId: ing.id,
            quantity: 80,
            unitId: 'unit-g',
            prepLossPct: 0,
            wastagePct: 0,
            isOptional: false,
          },
        ],
      },
      db,
    );

    const outlet1Recipes = await listActiveRecipes(db, 'outlet-1');
    expect(outlet1Recipes.map((r) => r.menuItemName)).toEqual(['Naan']);

    await deactivateRecipe(r1.id, db);
    expect(await listActiveRecipes(db, 'outlet-1')).toHaveLength(0);
  });

  it('writes off an explicit expired batch via recordWastage', async () => {
    const milk = await createIngredient(
      {
        outletId: 'outlet-1',
        name: 'Milk',
        sku: 'MLK-01',
        categoryId: 'cat-dairy',
        baseUnitId: 'unit-ml',
        openingStock: 1000,
        trackingMode: 'batch_expiry',
        costPerBaseUnitPaise: 6,
      },
      db,
    );
    const expired = await createBatch(
      {
        ingredientId: milk.id,
        outletId: 'outlet-1',
        batchNumber: 'B-OLD',
        quantity: 400,
        unitCostPaise: 6,
        expiryDate: new Date(Date.now() - 86400000).toISOString(),
        storageLocation: 'Chiller',
      },
      db,
    );

    await recordWastage(
      {
        ingredientId: milk.id,
        batchId: expired.id,
        quantity: 400,
        unitId: 'unit-ml',
        wastageType: 'expired',
        reason: 'Expired batch write-off',
      },
      db,
    );

    expect((await db.invBatches.get(expired.id))?.remainingQuantity).toBe(0);
    expect((await db.invIngredients.get(milk.id))?.currentStock).toBe(600);
  });

  it('allows cancelling unreceived POs and draft transfers, blocks cancelling received POs', async () => {
    const sup = await createSupplier(
      { name: 'Fresh Farm', code: 'FF-1', contactPerson: 'Raj', phone: '9999999999', paymentTerms: 'Net 15' },
      db,
    );
    const ing = await createIngredient(
      {
        outletId: 'outlet-1',
        name: 'Tomato',
        sku: 'TOM-01',
        categoryId: 'cat-veg',
        baseUnitId: 'unit-g',
        openingStock: 500,
        costPerBaseUnitPaise: 4,
      },
      db,
    );

    const draftPo = await createPurchaseOrder(
      {
        supplierId: sup.id,
        outletId: 'outlet-1',
        lines: [
          {
            id: 'pl-1',
            ingredientId: ing.id,
            quantity: 1000,
            unitId: 'unit-g',
            unitCostPaise: 4,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      },
      db,
    );
    const cancelled = await cancelPurchaseOrder(draftPo.id, db);
    expect(cancelled.status).toBe('cancelled');

    const po2 = await createPurchaseOrder(
      {
        supplierId: sup.id,
        outletId: 'outlet-1',
        lines: [
          {
            id: 'pl-2',
            ingredientId: ing.id,
            quantity: 500,
            unitId: 'unit-g',
            unitCostPaise: 4,
            taxRatePct: 0,
            discountPaise: 0,
          },
        ],
      },
      db,
    );
    await transitionPurchaseOrderStatus(po2.id, 'approved', db);
    await receiveGoods(
      {
        purchaseOrderId: po2.id,
        lines: [
          {
            poLineId: 'pl-2',
            ingredientId: ing.id,
            orderedQty: 500,
            receivedQty: 500,
            damagedQty: 0,
            rejectedQty: 0,
            unitId: 'unit-g',
            unitCostPaise: 4,
          },
        ],
      },
      db,
    );
    await expect(cancelPurchaseOrder(po2.id, db)).rejects.toThrow(/Cannot cancel/);

    const trf = await createStockTransfer(
      {
        sourceOutletId: 'outlet-1',
        destinationOutletId: 'central-kitchen',
        lines: [{ id: 'tl-1', ingredientId: ing.id, requestedQty: 100, unitId: 'unit-g' }],
      },
      db,
    );
    const cancelledTrf = await cancelStockTransfer(trf.id, db);
    expect(cancelledTrf.status).toBe('cancelled');
  });

  it('manages cash shifts offline with open, cash-in/out, duplicate guard, and close variance', async () => {
    const opened = await openCashShift(
      { outletId: 'outlet-1', openingPaise: 200000, cashierName: 'Jaydeep' },
      db,
    );
    expect(opened.expectedPaise).toBe(200000);
    expect(opened.status).toBe('open');

    await expect(
      openCashShift({ outletId: 'outlet-1', openingPaise: 100000 }, db),
    ).rejects.toThrow(/already exists/);

    const afterIn = await recordShiftCashMovement(
      { shiftId: opened.id, source: 'local', type: 'cash_in', amountPaise: 50000 },
      db,
    );
    expect(afterIn.expectedPaise).toBe(250000);

    const afterOut = await recordShiftCashMovement(
      { shiftId: opened.id, source: 'local', type: 'cash_out', amountPaise: 20000 },
      db,
    );
    expect(afterOut.expectedPaise).toBe(230000);

    const closed = await closeCashShift(
      {
        shiftId: opened.id,
        source: 'local',
        actualPaise: 225000,
        varianceReason: 'Petty receipt missing',
      },
      db,
    );
    expect(closed.status).toBe('closed');
    expect(closed.variancePaise).toBe(-5000);

    const history = await listCashShifts('outlet-1', db);
    expect(history).toHaveLength(1);
    expect(history[0].variancePaise).toBe(-5000);
  });
});
