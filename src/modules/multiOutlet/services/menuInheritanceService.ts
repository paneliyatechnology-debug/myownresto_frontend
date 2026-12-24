import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { MenuItem } from '../../../types/pos';
import { recordOutletAudit } from '../repositories/multiOutletRepository';
import type { EffectiveMenuResolution, OutletMenuOverride } from '../types/multiOutlet';

export async function setOutletMenuOverride(
  input: {
    organizationId: string;
    brandId: string;
    outletId: string;
    itemId: string;
    pricePaiseOverride?: number;
    isAvailableOverride?: boolean;
    prepTimeMinutes?: number;
    userId?: string;
  },
  db: PosLocalDatabase = localDb,
): Promise<OutletMenuOverride> {
  const id = `${input.outletId}:${input.itemId}`;
  const existing = await db.moMenuOverrides.get(id);
  const override: OutletMenuOverride = {
    id,
    organizationId: input.organizationId,
    brandId: input.brandId,
    outletId: input.outletId,
    itemId: input.itemId,
    pricePaiseOverride: input.pricePaiseOverride,
    isAvailableOverride: input.isAvailableOverride,
    prepTimeMinutes: input.prepTimeMinutes,
    updatedAt: new Date().toISOString(),
  };
  await db.moMenuOverrides.put(override);

  await recordOutletAudit(
    {
      organizationId: input.organizationId,
      brandId: input.brandId,
      outletId: input.outletId,
      userId: input.userId || 'system',
      entityType: 'menu_override',
      entityId: id,
      action: 'menu_override.saved',
      previousValue: existing ?? null,
      newValue: override,
    },
    db,
  );
  return override;
}

export async function resetOutletMenuOverride(
  outletId: string,
  itemId: string,
  userId = 'system',
  db: PosLocalDatabase = localDb,
): Promise<void> {
  const id = `${outletId}:${itemId}`;
  const existing = await db.moMenuOverrides.get(id);
  if (!existing) return;
  await db.moMenuOverrides.delete(id);

  await recordOutletAudit(
    {
      organizationId: existing.organizationId,
      brandId: existing.brandId,
      outletId,
      userId,
      entityType: 'menu_override',
      entityId: id,
      action: 'menu_override.reset',
      previousValue: existing,
    },
    db,
  );
}

export async function resolveEffectiveMenuForOutlet(
  outletId: string,
  baseItems: MenuItem[],
  db: PosLocalDatabase = localDb,
): Promise<{ items: MenuItem[]; resolutions: EffectiveMenuResolution[] }> {
  const overrides = await db.moMenuOverrides.where('outletId').equals(outletId).toArray();
  const byItem = new Map(overrides.map((o) => [o.itemId, o]));

  const resolutions: EffectiveMenuResolution[] = [];
  const items = baseItems.map((item) => {
    const ov = byItem.get(item.id);
    if (!ov) {
      resolutions.push({
        itemId: item.id,
        effectivePricePaise: item.basePricePaise,
        effectiveAvailable: item.isAvailable,
        isOverridden: false,
      });
      return item;
    }

    const effectivePricePaise = ov.pricePaiseOverride ?? item.basePricePaise;
    const effectiveAvailable = ov.isAvailableOverride ?? item.isAvailable;
    resolutions.push({
      itemId: item.id,
      effectivePricePaise,
      effectiveAvailable,
      isOverridden: true,
    });
    return {
      ...item,
      basePricePaise: effectivePricePaise,
      isAvailable: effectiveAvailable,
    };
  });

  return { items, resolutions };
}
