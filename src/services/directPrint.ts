import { activeOutletId, apiFetch, getSessionUser } from '../api/client';
import { getActiveOutlet } from '../modules/multiOutlet/services/scopeService';
import type { ServerPrinter } from '../utils/printerProfiles';
import { receiptLines, type EscPosReceiptInput } from '../utils/thermalPrint';
import { localDb } from './offline/localDatabase';

export async function serverPrinters(): Promise<ServerPrinter[]> {
  return apiFetch<ServerPrinter[]>('/api/v1/kds/printers');
}

export async function billPrinter() {
  if (!getSessionUser()?.permissions.includes('settle_bill')) return undefined;
  const printers = await serverPrinters();
  return printers.find(p => p.bills);
}

export function printerLabel(p: ServerPrinter) {
  return p.queue + ' · ' + p.widthMm + (p.heightMm ? ' × ' + p.heightMm : '') + ' mm';
}

export async function submitBill(p: ServerPrinter, bill: Omit<EscPosReceiptInput, 'paperWidth'>) {
  if (p.offline) throw new Error(p.queue + ' is offline or paused. Check the USB connection and print queue.');
  // Resolve at print time. POS can mount before the first outlet sync completes.
  const selected = activeOutletId();
  const outlet = await getActiveOutlet().catch(() => null);
  if (!bill.sample && selected && outlet?.id !== selected) {
    throw new Error('Outlet details are still syncing. Check the outlet before reprinting.');
  }
  const settings = outlet ? await localDb.onlineMenuSettings.where('outletId').equals(outlet.id).first().catch(() => null) : null;
  const lines = receiptLines({
    ...bill,
    outletName: bill.sample ? 'TEST ONLY' : bill.outletName || settings?.displayName || outlet?.legalName || outlet?.name,
    outletAddress: bill.outletAddress || settings?.locationText || (outlet && [outlet.address, outlet.city, outlet.state, outlet.postalCode].filter(Boolean).join(', ')) || undefined,
    outletGstin: bill.outletGstin || outlet?.gstin || undefined,
  }, p.cols ?? 32);
  const result = await apiFetch<{ queued: boolean }>('/api/v1/kds/printers/bill', {
    method: 'POST', body: JSON.stringify({ reference: bill.orderNumber, lines }),
  });
  if (!result.queued) throw new Error('Check the printer queue before retrying.');
}

export async function submitKot(id: string) {
  const result = await apiFetch<{ queued: boolean }>('/api/v1/kds/kots/' + encodeURIComponent(id) + '/reprint', {
    method: 'POST', body: JSON.stringify({ mode: 'queue' }),
  });
  if (!result.queued) throw new Error('Check the printer queue before retrying.');
}
