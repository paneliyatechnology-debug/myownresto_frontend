import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import { getOutletInventoryPolicy } from '../repositories/inventoryRepository';
import type { Recipe, RecipeIngredientLine } from '../types/inventory';
import { calculateRecipeFoodCost } from './foodCostService';

export interface SaveRecipeInput {
  menuItemId: string;
  menuItemName: string;
  sellingPricePaise: number;
  yieldServings: number;
  lines: RecipeIngredientLine[];
  outletId?: string;
}

export async function saveRecipe(
  input: SaveRecipeInput,
  db: PosLocalDatabase = localDb,
): Promise<Recipe> {
  await db.isReady();
  const [ingredients, units, policy] = await Promise.all([
    db.invIngredients.toArray(),
    db.invUnits.toArray(),
    getOutletInventoryPolicy(input.outletId || 'default-outlet', db),
  ]);

  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const unitMap = new Map(units.map((u) => [u.id, u]));

  const summary = calculateRecipeFoodCost(
    {
      lines: input.lines,
      yieldServings: input.yieldServings,
      sellingPricePaise: input.sellingPricePaise,
      targetFoodCostPct: policy.defaultFoodCostTargetPct,
    },
    ingMap,
    unitMap,
  );

  const allForMenu = await db.invRecipes.where('menuItemId').equals(input.menuItemId).toArray();
  const existing = input.outletId
    ? allForMenu.filter((r) => !r.outletId || r.outletId === input.outletId)
    : allForMenu;
  const maxVersion = existing.reduce((m, r) => Math.max(m, r.version), 0);

  for (const old of existing) {
    if (old.isActive) {
      await db.invRecipes.update(old.id, { isActive: false });
    }
  }

  const recipe: Recipe = {
    id: `rcp-${crypto.randomUUID().slice(0, 8)}`,
    outletId: input.outletId,
    menuItemId: input.menuItemId,
    menuItemName: input.menuItemName,
    sellingPricePaise: input.sellingPricePaise,
    version: maxVersion + 1,
    yieldServings: Math.max(1, input.yieldServings || 1),
    lines: input.lines,
    totalRecipeCostPaise: summary.totalRecipeCostPaise,
    costPerServingPaise: summary.costPerServingPaise,
    foodCostPct: summary.foodCostPct,
    grossProfitPaise: summary.grossProfitPaise,
    marginPct: summary.marginPct,
    isActive: true,
    updatedAt: new Date().toISOString(),
  };

  await db.invRecipes.put(recipe);
  return recipe;
}

export async function getActiveRecipeForMenuItem(
  menuItemId: string,
  db: PosLocalDatabase = localDb,
  outletId?: string,
): Promise<Recipe | undefined> {
  await db.isReady();
  const all = await db.invRecipes.where('menuItemId').equals(menuItemId).toArray();
  const list = outletId
    ? all.filter((r) => !r.outletId || r.outletId === outletId)
    : all;
  return list.find((r) => r.isActive) ?? list[list.length - 1];
}

export async function listActiveRecipes(
  db: PosLocalDatabase = localDb,
  outletId?: string,
): Promise<Recipe[]> {
  await db.isReady();
  const all = await db.invRecipes.toArray();
  return all.filter((r) => r.isActive && (!outletId || !r.outletId || r.outletId === outletId));
}

export async function deactivateRecipe(
  recipeId: string,
  db: PosLocalDatabase = localDb,
): Promise<void> {
  await db.isReady();
  await db.invRecipes.update(recipeId, {
    isActive: false,
    updatedAt: new Date().toISOString(),
  });
}

/**
 * Recalculates active recipe costs when an ingredient price changes.
 */
export async function recalculateRecipesForIngredient(
  ingredientId: string,
  db: PosLocalDatabase = localDb,
): Promise<number> {
  await db.isReady();
  const [recipes, ingredients, units] = await Promise.all([
    listActiveRecipes(db),
    db.invIngredients.toArray(),
    db.invUnits.toArray(),
  ]);
  const ingMap = new Map(ingredients.map((i) => [i.id, i]));
  const unitMap = new Map(units.map((u) => [u.id, u]));

  let updatedCount = 0;
  for (const rcp of recipes) {
    if (!rcp.lines.some((l) => l.ingredientId === ingredientId)) continue;
    const summary = calculateRecipeFoodCost(
      {
        lines: rcp.lines,
        yieldServings: rcp.yieldServings,
        sellingPricePaise: rcp.sellingPricePaise,
      },
      ingMap,
      unitMap,
    );
    await db.invRecipes.update(rcp.id, {
      totalRecipeCostPaise: summary.totalRecipeCostPaise,
      costPerServingPaise: summary.costPerServingPaise,
      foodCostPct: summary.foodCostPct,
      grossProfitPaise: summary.grossProfitPaise,
      marginPct: summary.marginPct,
      updatedAt: new Date().toISOString(),
    });
    updatedCount += 1;
  }
  return updatedCount;
}
