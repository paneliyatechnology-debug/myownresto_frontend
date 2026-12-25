import { apiFetch, getSessionUser } from '../../../api/client';
import type { MenuItem } from '../../../types/pos';
import type { Ingredient, InventoryUnit, Recipe } from '../types/inventory';
import { calculateRecipeFoodCost } from './foodCostService';

interface SharedRecipe {
  id: string;
  itemId: string;
  updatedAt: string;
  items: { ingredientId: string; quantity: number; stockOnSettlement?: boolean }[];
}

// Display only. Writing these into invRecipes would also deduct stock on the till.
export async function sharedRecipes(outletId: string, menu: MenuItem[], stock: Ingredient[],
  units: InventoryUnit[], targetFoodCostPct: number): Promise<Recipe[]> {
  if (!navigator.onLine || !getSessionUser()?.permissions.includes('manage_stock')) return [];
  const rows = await apiFetch<SharedRecipe[]>('/api/v1/recipes?outletId=' + encodeURIComponent(outletId));
  const ingredients = new Map(stock.map(i => [i.id, i]));
  const unitMap = new Map(units.map(u => [u.id, u]));
  const dishes = new Map(menu.map(m => [m.id, m]));
  return rows.filter(r => r.items[0]?.stockOnSettlement && dishes.has(r.itemId)).map(r => {
    const dish = dishes.get(r.itemId)!;
    const lines = r.items.map(({ingredientId, quantity}, index) => ({
      id: r.id + '-' + index, ingredientId, quantity,
      unitId: ingredients.get(ingredientId)?.baseUnitId ?? '',
      prepLossPct: 0, wastagePct: 0, isOptional: false,
    }));
    const cost = calculateRecipeFoodCost({
      lines, yieldServings: 1, sellingPricePaise: dish.basePricePaise, targetFoodCostPct,
    }, ingredients, unitMap);
    return { ...cost, id: r.id, outletId, shared: true, menuItemId: dish.id, menuItemName: dish.name,
      version: 1, yieldServings: 1, lines, isActive: true, updatedAt: r.updatedAt };
  });
}
