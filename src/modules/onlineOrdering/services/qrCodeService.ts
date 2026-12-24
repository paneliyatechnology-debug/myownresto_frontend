import { localDb, type PosLocalDatabase } from '../../../services/offline/localDatabase';
import type { TableInfo } from '../../../types/pos';
import { recordOutletAudit } from '../../multiOutlet/repositories/multiOutletRepository';
import { ensureOnlineMenuSettings } from '../repositories/onlineOrderingRepository';
import type { QrCodeRecord, QrCodeType } from '../types/onlineOrdering';

function generateOpaqueQrToken(): string {
  return `qr_${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
}

export interface CreateQrCodeInput {
  outletId: string;
  qrType: QrCodeType;
  label: string;
  tableId?: string | null;
  tableCode?: string | null;
  tableName?: string | null;
  campaignCode?: string | null;
  actorUserId?: string;
}

export async function createQrCode(
  input: CreateQrCodeInput,
  db: PosLocalDatabase = localDb,
): Promise<QrCodeRecord> {
  const settings = await ensureOnlineMenuSettings(input.outletId, db);
  if (input.qrType === 'table_ordering' && !input.tableCode && !input.tableId) {
    throw new Error('Table QR code requires a table');
  }

  const qrToken = generateOpaqueQrToken();
  const now = new Date().toISOString();
  const record: QrCodeRecord = {
    id: crypto.randomUUID(),
    qrToken,
    organizationId: settings.organizationId,
    brandId: settings.brandId,
    outletId: settings.outletId,
    outletSlug: settings.outletSlug,
    qrType: input.qrType,
    label: input.label.trim() || `${settings.displayName} QR`,
    tableId: input.tableId ?? null,
    tableCode: input.tableCode ?? null,
    tableName: input.tableName ?? null,
    campaignCode: input.campaignCode ?? null,
    publicRoute: `/qr/${qrToken}`,
    status: 'active',
    scanCount: 0,
    createdAt: now,
    updatedAt: now,
  };
  await db.qrCodes.put(record);

  await recordOutletAudit(
    {
      organizationId: settings.organizationId,
      brandId: settings.brandId,
      outletId: settings.outletId,
      userId: input.actorUserId || 'system',
      entityType: 'qr_code',
      entityId: record.id,
      action: 'qr_code.created',
      newValue: record,
    },
    db,
  );
  return record;
}

export async function bulkGenerateTableQrs(
  outletId: string,
  tables: Array<Pick<TableInfo, 'id' | 'code' | 'name'>>,
  actorUserId = 'system',
  db: PosLocalDatabase = localDb,
): Promise<QrCodeRecord[]> {
  const existing = await db.qrCodes.where('outletId').equals(outletId).toArray();
  const created: QrCodeRecord[] = [];
  for (const t of tables) {
    const already = existing.find(
      (q) => q.qrType === 'table_ordering' && (q.tableId === t.id || q.tableCode === t.code) && q.status === 'active',
    );
    if (already) {
      created.push(already);
      continue;
    }
    const qr = await createQrCode(
      {
        outletId,
        qrType: 'table_ordering',
        label: `Table ${t.code} (${t.name})`,
        tableId: t.id,
        tableCode: t.code,
        tableName: t.name,
        actorUserId,
      },
      db,
    );
    created.push(qr);
  }
  return created;
}

export async function setQrCodeStatus(
  qrId: string,
  status: 'active' | 'inactive',
  actorUserId = 'system',
  db: PosLocalDatabase = localDb,
): Promise<QrCodeRecord> {
  const existing = await db.qrCodes.get(qrId);
  if (!existing) throw new Error('QR code not found');
  const updated: QrCodeRecord = { ...existing, status, updatedAt: new Date().toISOString() };
  await db.qrCodes.put(updated);
  await recordOutletAudit(
    {
      organizationId: existing.organizationId,
      brandId: existing.brandId,
      outletId: existing.outletId,
      userId: actorUserId,
      entityType: 'qr_code',
      entityId: qrId,
      action: `qr_code.${status}`,
      previousValue: existing,
      newValue: updated,
    },
    db,
  );
  return updated;
}

export async function regenerateQrToken(
  qrId: string,
  actorUserId = 'system',
  db: PosLocalDatabase = localDb,
): Promise<QrCodeRecord> {
  const existing = await db.qrCodes.get(qrId);
  if (!existing) throw new Error('QR code not found');
  const newToken = generateOpaqueQrToken();
  const updated: QrCodeRecord = {
    ...existing,
    qrToken: newToken,
    publicRoute: `/qr/${newToken}`,
    updatedAt: new Date().toISOString(),
  };
  await db.qrCodes.put(updated);
  await recordOutletAudit(
    {
      organizationId: existing.organizationId,
      brandId: existing.brandId,
      outletId: existing.outletId,
      userId: actorUserId,
      entityType: 'qr_code',
      entityId: qrId,
      action: 'qr_code.regenerated',
      previousValue: { qrToken: existing.qrToken },
      newValue: { qrToken: newToken },
    },
    db,
  );
  return updated;
}

export async function listQrCodesForOutlet(
  outletId: string,
  db: PosLocalDatabase = localDb,
): Promise<QrCodeRecord[]> {
  await db.isReady();
  return db.qrCodes.where('outletId').equals(outletId).toArray();
}

export interface ResolvedQrContext {
  qr: QrCodeRecord;
  outletId: string;
  outletSlug: string;
  orderType: 'dine_in' | 'takeaway' | 'pickup';
  tableId?: string | null;
  tableCode?: string | null;
  tableName?: string | null;
}

export async function resolveQrToken(
  qrToken: string,
  db: PosLocalDatabase = localDb,
): Promise<ResolvedQrContext> {
  await db.isReady();
  const qr = await db.qrCodes.where('qrToken').equals(qrToken.trim()).first();
  if (!qr) {
    throw new Error('Invalid QR code');
  }
  if (qr.status !== 'active') {
    throw new Error('This QR code is inactive');
  }

  const outlet = await db.moOutlets.get(qr.outletId);
  if (!outlet || outlet.status !== 'active') {
    throw new Error('Outlet is currently unavailable');
  }

  const settings = await ensureOnlineMenuSettings(qr.outletId, db);
  if (!settings.qrOrderingEnabled || !settings.onlineOrderingEnabled) {
    throw new Error('QR ordering is currently disabled for this outlet');
  }

  if (qr.qrType === 'table_ordering') {
    const cachedTables = await db.tableCache.where('outletId').equals(qr.outletId).toArray();
    if (cachedTables.length > 0) {
      const table = cachedTables.find((t) => t.id === qr.tableId || t.code === qr.tableCode);
      if (!table) {
        throw new Error('Table associated with this QR code is invalid');
      }
      if (table.status === 'cleaning') {
        throw new Error(`Table ${table.code} is currently being prepared`);
      }
    }
  }

  await db.qrCodes.put({ ...qr, scanCount: (qr.scanCount || 0) + 1, updatedAt: new Date().toISOString() });

  const orderType =
    qr.qrType === 'takeaway'
      ? 'takeaway'
      : qr.qrType === 'pickup'
        ? 'pickup'
        : 'dine_in';

  return {
    qr,
    outletId: qr.outletId,
    outletSlug: settings.outletSlug,
    orderType,
    tableId: qr.tableId,
    tableCode: qr.tableCode,
    tableName: qr.tableName,
  };
}
