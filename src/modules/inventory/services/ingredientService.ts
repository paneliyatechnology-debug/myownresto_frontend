import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { ensureInventoryDefaults } from '../repositories/inventoryRepository';
import type { Ingredient, InventoryCategory, TrackingMode } from '../types/inventory';
import { recordStockMovement } from './stockLedgerService';

export interface CreateIngredientInput {
  outletId?: string;
  name: string;
  sku: string;
  barcode?: string;
  categoryId: string;
  description?: string;
  baseUnitId: string;
  purchaseUnitId?: string;
  conversionFactor?: number;
  openingStock?: number;
  minimumStock?: number;
  maximumStock?: number;
  reorderLevel?: number;
  preferredSupplierId?: string;
  costPerBaseUnitPaise: number;
  taxRatePct?: number;
  storageLocation?: string;
  shelfLifeDays?: number;
  trackingMode?: TrackingMode;
}

export async function listCategories(
  db: PosLocalDatabase = localDb,
): Promise<InventoryCategory[]> {
  await ensureInventoryDefaults(db);
  return db.invCategories.toArray();
}

export async function createCategory(
  input: { name: string; description?: string; color?: string },
  db: PosLocalDatabase = localDb,
): Promise<InventoryCategory> {
  await ensureInventoryDefaults(db);
  const name = input.name.trim();
  if (!name) throw new Error('Category name is required');
  const existing = await db.invCategories.where('name').equalsIgnoreCase(name).first();
  if (existing) throw new Error(`Category "${name}" already exists`);

  const cat: InventoryCategory = {
    id: `cat-${crypto.randomUUID().slice(0, 8)}`,
    name,
    description: input.description?.trim(),
    color: input.color || '#64748b',
    status: 'active',
    createdAt: new Date().toISOString(),
  };
  await db.invCategories.put(cat);
  return cat;
}

export async function listIngredients(
  outletId?: string,
  db: PosLocalDatabase = localDb,
): Promise<Ingredient[]> {
  await ensureInventoryDefaults(db);
  const all = await db.invIngredients.toArray();
  return outletId ? all.filter((i) => i.outletId === outletId) : all;
}

export async function createIngredient(
  input: CreateIngredientInput,
  db: PosLocalDatabase = localDb,
): Promise<Ingredient> {
  await ensureInventoryDefaults(db);
  return db.transaction('rw', [db.invIngredients, db.invStockLedger, db.settings], async () => {
    const sku = input.sku.trim().toUpperCase();
    if (!input.name.trim() || !sku) {
      throw new Error('Ingredient name and SKU are required');
    }
    const outletId = input.outletId || 'default-outlet';
    const all = await db.invIngredients.where('sku').equals(sku).toArray();
    if (all.some((i) => i.outletId === outletId)) {
      throw new Error(`Duplicate SKU "${sku}" already exists in outlet`);
    }

    const now = new Date().toISOString();
    const id = crypto.randomUUID();
    const ingredient: Ingredient = {
      cloudPending: true,
      id,
      outletId,
      name: input.name.trim(),
      sku,
      barcode: input.barcode?.trim() || undefined,
      categoryId: input.categoryId,
      description: input.description?.trim(),
      baseUnitId: input.baseUnitId,
      purchaseUnitId: input.purchaseUnitId || input.baseUnitId,
      conversionFactor: Math.max(0.0001, input.conversionFactor ?? 1),
      currentStock: 0,
      reservedStock: 0,
      minimumStock: Math.max(0, input.minimumStock ?? 0),
      maximumStock: Math.max(0, input.maximumStock ?? 0),
      reorderLevel: Math.max(0, input.reorderLevel ?? 0),
      preferredSupplierId: input.preferredSupplierId,
      costPerBaseUnitPaise: Math.max(0, Math.round(input.costPerBaseUnitPaise)),
      taxRatePct: Math.max(0, input.taxRatePct ?? 0),
      storageLocation: input.storageLocation?.trim() || 'Main Store',
      shelfLifeDays: input.shelfLifeDays,
      trackingMode: input.trackingMode || 'standard',
      status: 'active',
      createdAt: now,
      updatedAt: now,
    };

    await db.invIngredients.put(ingredient);

    if (input.openingStock && input.openingStock > 0) {
      await recordStockMovement(
        {
          operationId: `opening:${id}`,
          ingredientId: id,
          outletId,
          movementType: 'opening_stock',
          quantityDelta: input.openingStock,
          costPerUnitPaise: ingredient.costPerBaseUnitPaise,
          referenceType: 'ingredient',
          referenceId: id,
          reason: 'Opening stock',
        },
        db,
      );
    }

    return (await db.invIngredients.get(id))!;
  });
}

export async function updateIngredient(
  id: string,
  patch: Partial<Omit<Ingredient, 'id' | 'createdAt'>>,
  db: PosLocalDatabase = localDb,
): Promise<Ingredient> {
  await db.isReady();
  return db.transaction('rw', db.invIngredients, async () => {
    const existing = await db.invIngredients.get(id);
    if (!existing) throw new Error('Ingredient not found');

    if (patch.sku && patch.sku.trim().toUpperCase() !== existing.sku) {
      const normalizedSku = patch.sku.trim().toUpperCase();
      const sameSku = await db.invIngredients.where('sku').equals(normalizedSku).toArray();
      if (sameSku.some((i) => i.id !== id && i.outletId === existing.outletId)) {
        throw new Error(`Duplicate SKU "${normalizedSku}" already exists in outlet`);
      }
    }

    if (patch.name?.trim() === '' || patch.sku?.trim() === '') throw new Error('Name and SKU are required');
    const updated: Ingredient = {
      ...existing,
      ...patch,
      currentStock: existing.currentStock,
      outletId: existing.outletId,
      cloudPending: true,
      sku: patch.sku ? patch.sku.trim().toUpperCase() : existing.sku,
      updatedAt: new Date().toISOString(),
    };
    await db.invIngredients.put(updated);
    return updated;
  });
}

export async function archiveIngredient(
  id: string,
  db: PosLocalDatabase = localDb,
): Promise<Ingredient> {
  return updateIngredient(id, { status: 'archived' }, db);
}

export async function restoreIngredient(
  id: string,
  db: PosLocalDatabase = localDb,
): Promise<Ingredient> {
  return updateIngredient(id, { status: 'active' }, db);
}
