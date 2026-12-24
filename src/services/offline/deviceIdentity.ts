import { localDb, type PosLocalDatabase } from './localDatabase';
import type { DeviceInfo } from './syncTypes';

const DEVICE_STORAGE_FALLBACK_KEY = 'rasoios_device_id_v1';

export interface DeviceInitOptions {
  outletId?: string;
  tenantId?: string;
  deviceName?: string;
  deviceCode?: string;
  deviceType?: DeviceInfo['deviceType'];
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function deriveDeviceCode(deviceId: string): string {
  return `DEV-${deviceId.slice(0, 6).toUpperCase()}`;
}

/**
 * Ensures a persistent device identity exists in IndexedDB and never regenerates on refresh.
 */
export async function ensureDeviceIdentity(
  options: DeviceInitOptions = {},
  db: PosLocalDatabase = localDb,
): Promise<DeviceInfo> {
  await db.isReady();
  const existing = await db.deviceInfo.toCollection().first();
  if (existing) {
    const needsUpdate =
      (options.outletId && existing.outletId !== options.outletId) ||
      (options.tenantId && existing.tenantId !== options.tenantId) ||
      (options.deviceName && existing.deviceName !== options.deviceName);

    if (needsUpdate) {
      const updated: DeviceInfo = {
        ...existing,
        outletId: options.outletId || existing.outletId,
        tenantId: options.tenantId || existing.tenantId,
        deviceName: options.deviceName || existing.deviceName,
        deviceCode: options.deviceCode || existing.deviceCode,
        status: existing.outletId || options.outletId ? 'registered' : existing.status,
      };
      await db.deviceInfo.put(updated);
      return updated;
    }
    return existing;
  }

  let persistedId: string | null = null;
  try {
    if (typeof localStorage !== 'undefined') {
      persistedId = localStorage.getItem(DEVICE_STORAGE_FALLBACK_KEY);
    }
  } catch {
    // ignore storage errors
  }

  const deviceId = persistedId || generateUuid();
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(DEVICE_STORAGE_FALLBACK_KEY, deviceId);
    }
  } catch {
    // ignore storage errors
  }

  const outletId = options.outletId || 'default-outlet';
  const tenantId = options.tenantId || 'default-tenant';
  const hasRealOutlet = Boolean(options.outletId && options.outletId !== 'default-outlet');

  const device: DeviceInfo = {
    id: deviceId,
    deviceId,
    outletId,
    tenantId,
    deviceName: options.deviceName || `POS Terminal (${deviceId.slice(0, 4).toUpperCase()})`,
    deviceType: options.deviceType || 'web_pos',
    deviceCode: options.deviceCode || deriveDeviceCode(deviceId),
    registeredAt: new Date().toISOString(),
    lastSyncAt: null,
    syncVersion: 1,
    status: hasRealOutlet ? 'registered' : 'unconfigured',
  };

  await db.deviceInfo.put(device);
  return device;
}

export async function getDeviceIdentity(
  db: PosLocalDatabase = localDb,
): Promise<DeviceInfo | null> {
  await db.isReady();
  return (await db.deviceInfo.toCollection().first()) ?? null;
}

export async function updateDeviceIdentity(
  patch: Partial<Pick<DeviceInfo, 'deviceName' | 'deviceCode' | 'outletId' | 'tenantId' | 'status' | 'lastSyncAt' | 'syncVersion' | 'maxRetryAttempts'>>,
  db: PosLocalDatabase = localDb,
): Promise<DeviceInfo> {
  const current = await ensureDeviceIdentity({}, db);
  const next: DeviceInfo = {
    ...current,
    ...patch,
  };
  await db.deviceInfo.put(next);
  return next;
}

/**
 * Atomically increments a named sequence in IndexedDB so local reference numbers
 * (e.g. L-DEV-AB12CD-000001) are collision-safe per device.
 */
export async function nextSequenceValue(
  key: string,
  db: PosLocalDatabase = localDb,
): Promise<number> {
  await db.isReady();
  return db.transaction('rw', db.localSequences, async () => {
    const existing = await db.localSequences.where('key').equals(key).first();
    const nextVal = (existing?.currentValue ?? 0) + 1;
    const now = new Date().toISOString();
    if (existing) {
      await db.localSequences.update(existing.id, { currentValue: nextVal, updatedAt: now });
    } else {
      await db.localSequences.put({
        id: generateUuid(),
        key,
        currentValue: nextVal,
        updatedAt: now,
      });
    }
    return nextVal;
  });
}

export async function nextLocalOrderNumber(
  deviceCode: string,
  db: PosLocalDatabase = localDb,
): Promise<string> {
  const seq = await nextSequenceValue(`order_seq:${deviceCode}`, db);
  return `L-${deviceCode}-${String(seq).padStart(6, '0')}`;
}

export async function nextLocalKotNumber(
  deviceCode: string,
  db: PosLocalDatabase = localDb,
): Promise<string> {
  const seq = await nextSequenceValue(`kot_seq:${deviceCode}`, db);
  return `KOT-${deviceCode}-${String(seq).padStart(5, '0')}`;
}
