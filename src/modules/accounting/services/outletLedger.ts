import { apiFetch } from '../../../api/client';
import { localDb } from '../../../services/offline/localDatabase';
import type { JournalEntry } from '../types/accounting';
import { computeAccountBalances } from './journalService';

export function mergeLedger(local: JournalEntry[], cloud: JournalEntry[], outletId: string) {
  const byKey = new Map<string, JournalEntry>();
  const key = (row: JournalEntry) => row.idempotencyKey.replace(/^pos-sale:/, 'pos-sale-');
  for (const row of cloud) byKey.set(key(row), { ...row, outletId, remoteOnly: true });
  for (const row of local) {
    if (row.outletId && row.outletId !== outletId) continue;
    const remote = byKey.get(key(row));
    byKey.set(key(row), remote?.status === 'reversed' ? { ...row, status: 'reversed' } : row);
  }
  return [...byKey.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function readOutletLedger(outletId: string) {
  const [local, cloud] = await Promise.all([
    localDb.accJournals.toArray(),
    apiFetch<JournalEntry[]>('/api/v1/accounting/outlet-ledger').catch(() => null),
  ]);
  const entries = mergeLedger(local, cloud ?? [], outletId);
  const balances = await computeAccountBalances(localDb, entries);
  return { entries, balances, localOnly: !cloud };
}
