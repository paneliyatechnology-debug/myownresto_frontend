import type { Ingredient, InventoryUnit, RecipeIngredientLine } from '../types/inventory';
import { convertUnitQuantity, roundQty } from './unitConversionService';

export interface RecipeLineCostBreakdown {
  lineId: string;
  ingredientId: string;
  ingredientName: string;
  baseQtyRequired: number;
  effectiveQtyWithLoss: number;
  lineCostPaise: number;
}

export interface RecipeCostSummary {
  totalRecipeCostPaise: number;
  costPerServingPaise: number;
  sellingPricePaise: number;
  foodCostPct: number;
  grossProfitPaise: number;
  marginPct: number;
  status: 'healthy' | 'warning' | 'critical';
  lineBreakdowns: RecipeLineCostBreakdown[];
}

export function computeEffectiveIngredientBaseQty(
  line: Pick<RecipeIngredientLine, 'quantity' | 'unitId' | 'prepLossPct' | 'wastagePct'>,
  ingredient: Pick<Ingredient, 'baseUnitId'>,
  unitsById: Map<string, InventoryUnit>,
): { baseQtyRequired: number; effectiveQtyWithLoss: number } {
  const fromUnit = unitsById.get(line.unitId);
  const toUnit = unitsById.get(ingredient.baseUnitId);
  if (!fromUnit || !toUnit) {
    throw new Error('Missing unit configuration for recipe line');
  }

  const baseQtyRequired = convertUnitQuantity(line.quantity, fromUnit, toUnit);
  const totalLossPct = Math.min(95, Math.max(0, (line.prepLossPct || 0) + (line.wastagePct || 0)));
  // Effective consumption accounts for prep loss & wastage: qty / (1 - loss%)
  const effectiveQtyWithLoss = roundQty(baseQtyRequired / (1 - totalLossPct / 100));

  return { baseQtyRequired, effectiveQtyWithLoss };
}

/**
 * Centralized Food Cost & Margin engine.
 * Food Cost % = Recipe Cost / Selling Price * 100
 * Gross Profit = Selling Price - Recipe Cost
 * Margin % = Gross Profit / Selling Price * 100
 */
export function calculateRecipeFoodCost(
  params: {
    lines: RecipeIngredientLine[];
    yieldServings: number;
    sellingPricePaise: number;
    targetFoodCostPct?: number;
  },
  ingredientsById: Map<string, Ingredient>,
  unitsById: Map<string, InventoryUnit>,
): RecipeCostSummary {
  const yieldServings = Math.max(1, params.yieldServings || 1);
  const targetPct = params.targetFoodCostPct ?? 32;

  let totalRecipeCostPaise = 0;
  const lineBreakdowns: RecipeLineCostBreakdown[] = [];

  for (const line of params.lines) {
    const ing = ingredientsById.get(line.ingredientId);
    if (!ing) continue;

    const { baseQtyRequired, effectiveQtyWithLoss } = computeEffectiveIngredientBaseQty(
      line,
      ing,
      unitsById,
    );
    const lineCostPaise = Math.round(effectiveQtyWithLoss * ing.costPerBaseUnitPaise);
    totalRecipeCostPaise += lineCostPaise;

    lineBreakdowns.push({
      lineId: line.id,
      ingredientId: ing.id,
      ingredientName: ing.name,
      baseQtyRequired,
      effectiveQtyWithLoss,
      lineCostPaise,
    });
  }

  const costPerServingPaise = Math.round(totalRecipeCostPaise / yieldServings);
  const sellingPricePaise = Math.max(0, params.sellingPricePaise || 0);
  const grossProfitPaise = sellingPricePaise - costPerServingPaise;

  const foodCostPct =
    sellingPricePaise > 0
      ? Math.round((costPerServingPaise / sellingPricePaise) * 10000) / 100
      : 0;
  const marginPct =
    sellingPricePaise > 0
      ? Math.round((grossProfitPaise / sellingPricePaise) * 10000) / 100
      : 0;

  const status: RecipeCostSummary['status'] =
    foodCostPct <= targetPct
      ? 'healthy'
      : foodCostPct <= targetPct + 8
      ? 'warning'
      : 'critical';

  return {
    totalRecipeCostPaise,
    costPerServingPaise,
    sellingPricePaise,
    foodCostPct,
    grossProfitPaise,
    marginPct,
    status,
    lineBreakdowns,
  };
}
