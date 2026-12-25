import type { PosLocalDatabase } from '../../../services/offline/localDatabase';

// Call inside the transfer transaction so a rejected line also rolls back new SKUs.
export async function transferDestination(
  db: PosLocalDatabase, ingredientId: string, source: string, destination: string,
) {
  const item = await db.invIngredients.get(ingredientId);
  if (!item || (item.outletId && item.outletId !== source)) throw new Error('Invalid source ingredient');
  if (!destination || source === destination) throw new Error('Select another outlet');
  const match = await db.invIngredients.where('sku').equals(item.sku)
    .filter(row => row.outletId === destination).first();
  if (match) return match;
  const now = new Date().toISOString();
  const created = {
    ...item, id: crypto.randomUUID(), outletId: destination, cloudPending: true,
    currentStock: 0, reservedStock: 0, createdAt: now, updatedAt: now,
  };
  await db.invIngredients.add(created);
  return created;
}
