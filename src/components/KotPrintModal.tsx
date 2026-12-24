import { CookingPot, X } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { printerLabel, submitKot } from '../services/directPrint';
import { apiAction } from '../api/client';
import { getActiveOutlet } from '../modules/multiOutlet/services/scopeService';
import { localDb } from '../services/offline/localDatabase';
import { buildKotEscPosPayload } from '../utils/thermalPrint';
import { stationPrinter, type ServerPrinter } from '../utils/printerProfiles';
import { PrintActions, usePaper } from './PrintControls';

export interface PrintableKotItem {
  orderItemId: string;
  itemName: string;
  variantName?: string | null;
  quantity: number;
  notes?: string | null;
  isVoid: boolean;
  struckOff?: boolean;
}

export interface PrintableKotTicket {
  id: string;
  kotNumber: string;
  kitchenStation: string;
  orderNumber?: string | null;
  orderType?: string | null;
  tableName?: string | null;
  tableCode?: string | null;
  guestCount?: number | null;
  isVoidKot: boolean;
  status: string;
  createdAt: string;
  items: PrintableKotItem[];
}

interface KotPrintModalProps {
  ticket: PrintableKotTicket | null;
  onClose: () => void;
  printers?: ServerPrinter[];
  sample?: boolean;
}

export function KotPrintModal({ ticket, onClose, printers = [], sample = false }: KotPrintModalProps) {
  const { profile, sizeSpec, slip, picker } = usePaper('kot');
  const [outletName, setOutletName] = useState<string>('Restaurant');
  useEffect(() => {
    if (!ticket) return;
    let active = true;
    void (async () => {
      try {
        const outlet = await getActiveOutlet().catch(() => null);
        const menuSettings = outlet
          ? await localDb.onlineMenuSettings.where('outletId').equals(outlet.id).first().catch(() => undefined)
          : undefined;
        if (!active) return;
        setOutletName(
          menuSettings?.displayName?.trim() ||
            outlet?.legalName?.trim() ||
            outlet?.name?.trim() ||
            'Restaurant',
        );
      } catch {
        if (active) setOutletName('Restaurant');
      }
    })();
    return () => {
      active = false;
    };
  }, [ticket]);

  if (!ticket) return null;

  const isCompact = sizeSpec.rollMm <= 58;
  const totalQty = ticket.items.reduce((sum, it) => sum + it.quantity, 0);
  const orderTypeLabel =
    ticket.orderType === 'takeout' ? 'Takeaway' : ticket.orderType === 'delivery' ? 'Delivery' : 'Table';
  const tableDisplay =
    ticket.tableName && ticket.tableCode && ticket.tableName !== ticket.tableCode
      ? `${ticket.tableName} (${ticket.tableCode})`
      : ticket.tableName ||
        ticket.tableCode ||
        (ticket.orderType === 'takeout'
          ? 'Takeaway Counter'
          : ticket.orderType === 'delivery'
            ? 'Delivery Dispatch'
            : 'Table');

  const route = stationPrinter(printers, ticket.kitchenStation);
  const endpoint = '/api/v1/kds/kots/' + encodeURIComponent(ticket.id) + '/reprint';
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.18 }}
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header & Paper Roll Selector */}
        <div className="space-y-2.5 border-b border-slate-200 px-4 py-3.5 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#EEF4FF] text-[#1D63ED]">
                <CookingPot size={18} weight="duotone" />
              </span>
              <div>
                <h3 className="text-sm font-bold text-slate-900">KOT Print Preview</h3>
                <p className="text-[11px] text-slate-500">
                  {ticket.kotNumber} · {route ? printerLabel(route) : sizeSpec.label}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close KOT preview"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {route ? <details className="text-xs"><summary className="cursor-pointer py-1">System print options</summary>{picker}</details> : picker}
        </div>

        {/* Thermal KOT Slip Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-100/90 px-3 py-4 sm:px-5">
          <div
            ref={slip}
            className="receipt-print mx-auto bg-white font-mono text-black shadow-[0_6px_24px_-6px_rgba(15,23,42,0.22)] ring-1 ring-slate-200/80"
            style={{
              width: `${sizeSpec.previewWidthPx}px`,
              maxWidth: '100%',
              padding: isCompact ? '10px 10px 16px' : '14px 12px 18px',
              fontSize: `${sizeSpec.fontSizePx}px`,
              lineHeight: sizeSpec.lineHeight,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            <div className="text-center">
              <div className="text-[0.95em] font-bold uppercase tracking-wide">{outletName}</div>
              <div className="my-1.5 flex items-center justify-center">
                <span className="receipt-badge inline-block border border-black bg-black px-2.5 py-0.5 text-[0.9em] font-bold uppercase tracking-widest text-white">
                  {ticket.isVoidKot ? '*** VOID KOT ***' : 'Kitchen Order Ticket'}
                </span>
              </div>
            </div>

            <div className="my-1.5 border-t border-black" />

            <div className="space-y-0.5 text-[0.95em]">
              <div className="flex justify-between gap-2 font-bold">
                <span>{ticket.kotNumber}</span>
                <span>STN: {ticket.kitchenStation.toUpperCase()}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="font-bold">
                  {orderTypeLabel}: {tableDisplay}
                </span>
                {ticket.orderNumber && <span>{ticket.orderNumber}</span>}
              </div>
              <div className="flex justify-between gap-2 text-[0.9em]">
                <span>{new Date(ticket.createdAt).toLocaleString()}</span>
                {ticket.guestCount ? <span>Guests: {ticket.guestCount}</span> : null}
              </div>
            </div>

            <div className="my-1.5 border-t border-dashed border-black" />

            <div className="flex items-center gap-2 pb-1 text-[0.88em] font-bold uppercase">
              <span className="w-10 shrink-0">Qty</span>
              <span className="min-w-0 flex-1">Dish / Preparation Note</span>
            </div>
            <div className="mb-1.5 border-t border-black" />

            <div className="space-y-2">
              {ticket.items.map((it) => (
                <div key={it.orderItemId} className="print-item">
                  <div className="flex items-start gap-2 font-bold">
                    <span className="w-10 shrink-0">{it.quantity}x</span>
                    <span className="min-w-0 flex-1 break-words">
                      {it.isVoid ? '[VOID] ' : ''}
                      {it.itemName}
                      {it.variantName ? ` (${it.variantName})` : ''}
                    </span>
                  </div>
                  {it.notes && (
                    <div className="ml-10 mt-0.5 border-l-2 border-black pl-2 text-[0.9em] font-medium">
                      Note: {it.notes}
                    </div>
                  )}
                </div>
              ))}
            </div>

            <div className="my-2 border-t border-dashed border-black" />
            <div className="flex justify-between text-[0.92em] font-bold">
              <span>Items: {ticket.items.length}</span>
              <span>Total Qty: {totalQty}</span>
            </div>
            <div className="my-2 border-t border-black" />
            <div className="text-center text-[0.82em] font-semibold tracking-wide">Powered by MyOwnResto</div>
          </div>
        </div>

        {/* Footer Buttons */}
        <div className="max-h-[36dvh] overflow-auto space-y-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
          <PrintActions
            slip={slip}
            profile={profile}
            title={'KOT-' + ticket.kotNumber}
            onPrinted={sample ? undefined : () => apiAction(endpoint, { method: 'POST', body: JSON.stringify({ mode: 'confirmed' }) })}
            queue={!sample && route ? {
              label: route.queue,
              submit: () => submitKot(ticket.id),
            } : undefined}
            payload={paperWidth => buildKotEscPosPayload({
              kotNumber: ticket.kotNumber, orderNumber: ticket.orderNumber,
              kitchenStation: ticket.kitchenStation, tableLabel: tableDisplay,
              orderTypeLabel, guestCount: ticket.guestCount, outletName,
              isVoidKot: ticket.isVoidKot, items: ticket.items, paperWidth, printedAt: new Date(ticket.createdAt),
            })}
          />
        </div>
      </motion.div>
    </div>
  );
}
