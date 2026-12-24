import 'fake-indexeddb/auto';
import { expect, it, vi } from 'vitest';
import { apiFetch } from '../../../api/client';
import { HttpSyncAdapter } from '../apiAdapter';
import { PosLocalDatabase } from '../localDatabase';
import { enqueueSyncOperation, recoverSaleJournals } from '../syncQueueRepository';

vi.mock('../../../api/client', () => ({
  apiFetch: vi.fn(), getSessionUser: () => ({ tenantId: 'tenant', permissions: ['settle_bill','view_reports'] }),
}));

it('sends only an order reference even for owners with reports', async () => {
  vi.mocked(apiFetch).mockResolvedValue({journal:{id:'posted'}});
  const result = await new HttpSyncAdapter().syncAccounting(
    { sourceType:'pos_sale', sourceId:'sale', lines:[{}] }, 'pos-sale-sale');
  expect(result).toEqual({ok:true, serverId:'posted'});
  expect(apiFetch).toHaveBeenCalledTimes(1);
  expect(apiFetch).toHaveBeenCalledWith('/api/v1/payments/sale-journal',
    expect.objectContaining({body:JSON.stringify({sourceId:'sale'})}));
});

it('requeues only the affected sale once, leaving payments and other outlets alone', async () => {
  const db = new PosLocalDatabase('sale-repair-test');
  try {
    const blocked = {status:'blocked' as const, error:'This feature is unavailable on your plan.', attempts:10};
    for (const id of ['sale','other','payment','manual']) {
      const op = await enqueueSyncOperation({
        entityId:id, entityType:id === 'payment' ? 'payment' : 'accounting', action:'create',
        payload:{outletId:id === 'other' ? 'other' : 'local', sourceType:id === 'manual' ? 'manual' : 'pos_sale',sourceId:id},
        idempotencyKey:'pos-sale-'+id,
      },db);
      await db.syncQueue.update(op.id,blocked);
    }
    expect(await recoverSaleJournals('tenant','local',db)).toBe(1);
    const pending = await db.syncQueue.where('status').equals('pending').toArray();
    expect(pending.map(op=>op.entityId)).toEqual(['sale']);
    await db.syncQueue.update(pending[0].id,blocked);
    expect(await recoverSaleJournals('tenant','local',db)).toBe(0);
  } finally { await db.delete(); }
});
