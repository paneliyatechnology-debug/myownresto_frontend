import { downloadInvoice } from '../utils/invoicePdf';
import { Image as ImageIcon, Trash, X } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { ChangeEvent, useEffect, useRef, useState } from 'react';
import { billPrinter, printerLabel, submitBill } from '../services/directPrint';
import type { ServerPrinter } from '../utils/printerProfiles';
import { BillingBreakdown, computeLineUnitPaise } from '../services/billing';
import { localDb } from '../services/offline/localDatabase';
import { CartLine } from '../types/pos';
import { buildEscPosReceiptPayload } from '../utils/thermalPrint';
import { PrintActions, usePaper } from './PrintControls';
import { ReceiptSlip, resolveOutletBrand, type ResolvedOutletBrand } from './ReceiptSlip';
import { SuccessCheckLottie } from './animations/LottieAnimations';

interface ReceiptModalProps {
  open: boolean;
  orderNumber: string;
  tableName?: string;
  outletName?: string;
  outletAddress?: string;
  outletGstin?: string;
  outletPhone?: string;
  outletLogoUrl?: string;
  lines: CartLine[];
  breakdown: BillingBreakdown;
  paymentSummary: string;
  onClose: () => void;
  onPrinted?: () => Promise<unknown>;
  sample?: boolean;
  billDate?: string;
  billStatus?: string;
  printer?: ServerPrinter | null;
}

export function ReceiptModal({
  open,
  orderNumber,
  tableName,
  outletName,
  outletAddress,
  outletGstin,
  outletPhone,
  outletLogoUrl,
  lines,
  breakdown,
  paymentSummary,
  onClose,
  onPrinted,
  sample = false,
  billDate, billStatus,
  printer,
}: ReceiptModalProps) {
  const { profile, sizeSpec, slip, picker } = usePaper('bill');
  const [devicePrinter, setDevicePrinter] = useState<ServerPrinter>();
  useEffect(() => {
    if (open && printer === undefined) void billPrinter().then(setDevicePrinter).catch(() => setDevicePrinter(undefined));
  }, [open, printer]);
  const direct = printer === undefined ? devicePrinter : printer;
  const [printNote, setPrintNote] = useState<string | null>(null);
  const [hotelBrand, setHotelBrand] = useState<ResolvedOutletBrand>({
    outletId: '',
    name: outletName || '',
    address: outletAddress || '',
    gstin: outletGstin || '',
    phone: outletPhone || '',
    logoUrl: outletLogoUrl || '',
  });
  const logoInputRef = useRef<HTMLInputElement>(null);


  useEffect(() => {
    if (!open) return;
    let active = true;
    void resolveOutletBrand({ outletName, outletAddress, outletGstin, outletPhone, outletLogoUrl })
      .then((brand) => {
        if (active) setHotelBrand(brand);
      });
    return () => {
      active = false;
    };
  }, [open, outletName, outletAddress, outletGstin, outletPhone, outletLogoUrl]);

  const resolvedName = hotelBrand.name || outletName || 'Restaurant';

  const [saving,setSaving]=useState(false);
  async function saveBill() {
    setSaving(true);
    try {
      const b=breakdown;
      const totals:[string,number][]=[
        ['Subtotal',b.subtotalPaise],['Discount',-b.totalDiscountPaise],
        ['Service charge',b.serviceChargePaise],['Delivery',b.deliveryChargePaise],
        ['CGST',b.cgstPaise],['SGST',b.sgstPaise],['IGST',b.igstPaise],
        ['GST',b.cgstPaise || b.sgstPaise || b.igstPaise ? 0 : b.gstPaise],['Rounding',b.roundOffPaise]
      ];
      await downloadInvoice({
        title:'Sales bill',reference:orderNumber,logo:hotelBrand.logoUrl,
        status:[sample?'TEST / SAMPLE':'',billStatus?.toUpperCase()].filter(Boolean).join(' - ') || 'ORDER SUMMARY',
        groups:[
          ['Outlet',[resolvedName,hotelBrand.address,hotelBrand.phone,hotelBrand.gstin && 'GSTIN '+hotelBrand.gstin]],
          ['Order',[billDate || new Date().toLocaleString('en-IN'),tableName,paymentSummary]]
        ],
        items:lines.map(l=>{
          const rate=computeLineUnitPaise(l);
          return {name:[l.item.name,l.variantName,...l.addons.map(a=>a.name)].filter(Boolean).join(' + '),
            qty:String(l.quantity),rate,amount:rate*l.quantity};
        }),
        totals:totals.filter(([,value])=>!!value),
        final:['Bill total',b.grandTotalPaise],
      });
    } catch {setPrintNote('Unable to download the bill. Please try again.');}
    finally {setSaving(false);}
  }

  const handleLogoUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setPrintNote('Please select a PNG or JPG image for the hotel logo.');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setHotelBrand((prev) => ({ ...prev, logoUrl: dataUrl }));
      if (hotelBrand.outletId) {
        try {
          if (typeof localStorage !== 'undefined') {
            localStorage.setItem(`rasoios_outlet_logo_${hotelBrand.outletId}`, dataUrl);
          }
          const existing = await localDb.onlineMenuSettings
            .where('outletId')
            .equals(hotelBrand.outletId)
            .first();
          if (existing) {
            await localDb.onlineMenuSettings.update(existing.id, {
              logoUrl: dataUrl,
              updatedAt: new Date().toISOString(),
            });
          }
        } catch {
          /* non-fatal local logo persistence */
        }
      }
    };
    reader.readAsDataURL(file);
  };

  const clearCustomLogo = async () => {
    setHotelBrand((prev) => ({ ...prev, logoUrl: '' }));
    if (hotelBrand.outletId) {
      if (typeof localStorage !== 'undefined') {
        localStorage.removeItem(`rasoios_outlet_logo_${hotelBrand.outletId}`);
      }
      const existing = await localDb.onlineMenuSettings
        .where('outletId')
        .equals(hotelBrand.outletId)
        .first()
        .catch(() => undefined);
      if (existing) {
        await localDb.onlineMenuSettings
          .update(existing.id, { logoUrl: undefined, updatedAt: new Date().toISOString() })
          .catch(() => undefined);
      }
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-4">
      <motion.div
        initial={{ opacity: 0, scale: 0.96, y: 8 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="flex max-h-[92dvh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
      >
        {/* Header & Thermal Paper Size Picker */}
        <div className="space-y-2.5 border-b border-slate-200 px-4 py-3.5 sm:px-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <SuccessCheckLottie className="h-8 w-8 shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-slate-900">{sample ? 'Test bill preview' : 'Tax Invoice Preview'}</h3>
                <p className="text-[11px] text-slate-500">
                  {direct ? printerLabel(direct) : sizeSpec.label}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice preview"
              className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {direct ? <details className="text-xs"><summary className="cursor-pointer py-1">System print options</summary>{picker}</details> : picker}
        </div>

        {/* Scrollable Real-Scale Thermal Paper Preview */}
        <div className="flex-1 overflow-y-auto bg-slate-100/90 px-3 py-4 sm:px-5">
          <ReceiptSlip
            ref={slip}
            orderNumber={orderNumber}
            tableName={tableName}
            brand={hotelBrand}
            lines={lines}
            breakdown={breakdown}
            paymentSummary={paymentSummary}
            sizeSpec={sizeSpec}
            sample={sample}
          />
        </div>

        {/* Footer Controls */}
        <div className="max-h-[36dvh] overflow-auto space-y-2 border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
          {printNote && (
            <p className="rounded-lg bg-blue-50 px-2.5 py-1.5 text-[11px] font-medium text-blue-800">{printNote}</p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className={sample ? 'hidden' : 'flex items-center gap-1.5'}>
              <input
                ref={logoInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/svg+xml"
                onChange={handleLogoUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <ImageIcon className="h-3.5 w-3.5" />
                {hotelBrand.logoUrl ? 'Change Hotel Logo' : 'Upload Hotel Logo'}
              </button>
              {hotelBrand.logoUrl && (
                <button
                  type="button"
                  onClick={() => void clearCustomLogo()}
                  title="Use hotel monogram instead"
                  className="rounded-lg border border-slate-200 p-2 text-slate-500 hover:bg-slate-50 hover:text-rose-600"
                >
                  <Trash className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button type="button" disabled={saving} onClick={saveBill}
                className="rounded-lg bg-[#123c32] px-3 py-2 text-xs font-semibold text-white">
                {saving ? 'Preparing…' : 'Download PDF'}
              </button>
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
            <PrintActions
              slip={slip}
              profile={profile}
              title={'Invoice-' + orderNumber}
              onPrinted={onPrinted}
              queue={direct ? {
                label: direct.queue,
                submit: async () => {
                  await submitBill(direct, { sample, orderNumber, tableName, outletName, outletAddress, outletGstin,
                    lines, breakdown, paymentSummary });
                  if (onPrinted) await onPrinted().catch(() => {
                    throw new Error('Sent to printer. Reprint count unavailable. Do not resend.');
                  });
                },
              } : undefined}
              payload={paperWidth => buildEscPosReceiptPayload({
                sample, orderNumber, tableName, outletName: sample ? 'TEST ONLY' : resolvedName,
                outletAddress: hotelBrand.address || undefined, outletGstin: hotelBrand.gstin || undefined,
                lines, breakdown, paymentSummary, paperWidth,
              })}
            />
          </div>
        </div>
      </motion.div>
    </div>
  );
}
