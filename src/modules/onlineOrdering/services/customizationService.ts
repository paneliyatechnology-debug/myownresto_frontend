import type { CartLine, ItemAddon, MenuItem } from '../../../types/pos';
import type { ModifierGroupRule } from '../types/onlineOrdering';

export interface CustomizationSelectionInput {
  selectedVariantId?: string;
  selectedAddonIds: string[];
  quantity: number;
  notes?: string;
  groupRules?: ModifierGroupRule[];
}

export interface CustomizationValidationResult {
  valid: boolean;
  errors: string[];
  cartLine?: CartLine;
}

export function validateItemCustomization(
  item: MenuItem,
  selection: CustomizationSelectionInput,
): CustomizationValidationResult {
  const errors: string[] = [];

  if (!item.isAvailable) {
    errors.push(`${item.name} is currently unavailable`);
  }

  if (!Number.isInteger(selection.quantity) || selection.quantity < 1 || selection.quantity > 99) {
    errors.push('Quantity must be between 1 and 99');
  }

  const variants = item.variants ?? [];
  let chosenVariant = variants.find((v) => v.id === selection.selectedVariantId);
  if (variants.length > 0 && !chosenVariant) {
    errors.push('Please select a portion/variant');
  }

  const addons = item.addons ?? [];
  const grouped = new Map<string, ItemAddon[]>();
  for (const a of addons) {
    const list = grouped.get(a.groupName) ?? [];
    list.push(a);
    grouped.set(a.groupName, list);
  }

  const ruleMap = new Map((selection.groupRules ?? []).map((r) => [r.groupName, r]));
  for (const [groupName, groupItems] of grouped.entries()) {
    const rule = ruleMap.get(groupName);
    const isRequired = rule?.isRequired ?? groupItems.some((g) => g.isRequired);
    const minSelect = rule?.minSelect ?? (isRequired ? 1 : 0);
    const maxSelect = rule?.maxSelect ?? groupItems.length;
    const chosenCount = groupItems.filter((g) => selection.selectedAddonIds.includes(g.id)).length;

    if (chosenCount < minSelect) {
      errors.push(`Select at least ${minSelect} option(s) for ${groupName}`);
    }
    if (chosenCount > maxSelect) {
      errors.push(`Select at most ${maxSelect} option(s) for ${groupName}`);
    }
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  const chosenAddons = addons
    .filter((a) => selection.selectedAddonIds.includes(a.id))
    .map((a) => ({ id: a.id, name: a.name, pricePaise: a.pricePaise }));

  const cartLine: CartLine = {
    lineId: crypto.randomUUID(),
    item,
    variantName: chosenVariant?.name,
    unitPricePaise: chosenVariant ? chosenVariant.pricePaise : item.basePricePaise,
    addons: chosenAddons,
    quantity: selection.quantity,
    notes: (selection.notes || '').trim().slice(0, 250),
    itemDiscountPaise: 0,
    kotSentQty: 0,
  };

  return { valid: true, errors: [], cartLine };
}
