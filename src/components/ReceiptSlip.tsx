import { forwardRef, useMemo } from 'react';
import { formatRupees } from '../api/client';
import { getActiveOutlet } from '../modules/multiOutlet/services/scopeService';
import { BillingBreakdown, computeLineUnitPaise } from '../services/billing';
import { localDb } from '../services/offline/localDatabase';
import { CartLine } from '../types/pos';
import { paperLayout } from '../utils/printerProfiles';
import { cleanPaymentSummary, formatSignedRupees } from '../utils/thermalPrint';

export interface ResolvedOutletBrand {
  outletId: string;
  name: string;
  address: string;
  gstin: string;
  phone: string;
  logoUrl: string;
}

export async function resolveOutletBrand(overrides: {
  outletName?: string;
  outletAddress?: string;
  outletGstin?: string;
  outletPhone?: string;
  outletLogoUrl?: string;
} = {}): Promise<ResolvedOutletBrand> {
  try {
    const outlet = await getActiveOutlet().catch(() => null);
    const menuSettings = outlet
      ? await localDb.onlineMenuSettings.where('outletId').equals(outlet.id).first().catch(() => undefined)
      : undefined;
    const storedLogo =
      outlet && typeof localStorage !== 'undefined'
        ? localStorage.getItem(`rasoios_outlet_logo_${outlet.id}`) || ''
        : '';

    const addressParts = outlet
      ? [outlet.address, outlet.city, outlet.state, outlet.postalCode].filter(Boolean).join(', ')
      : '';
    return {
      outletId: outlet?.id || '',
      name:
        overrides.outletName?.trim() ||
        menuSettings?.displayName?.trim() ||
        outlet?.legalName?.trim() ||
        outlet?.name?.trim() ||
        'Restaurant',
      address: overrides.outletAddress?.trim() || menuSettings?.locationText?.trim() || addressParts,
      gstin: overrides.outletGstin?.trim() || outlet?.gstin?.trim() || '',
      phone: overrides.outletPhone?.trim() || menuSettings?.contactPhone?.trim() || outlet?.phone?.trim() || '',
      logoUrl: overrides.outletLogoUrl?.trim() || storedLogo || menuSettings?.logoUrl?.trim() || '',
    };
  } catch {
    return {
      outletId: '',
      name: overrides.outletName?.trim() || 'Restaurant',
      address: overrides.outletAddress?.trim() || '',
      gstin: overrides.outletGstin?.trim() || '',
      phone: overrides.outletPhone?.trim() || '',
      logoUrl: overrides.outletLogoUrl?.trim() || '',
    };
  }
}

function getOutletInitials(name: string): string {
  const parts = name
    .replace(/[^a-zA-Z0-9\s-]/g, ' ')
    .trim()
    .split(/[\s-]+/)
    .filter(Boolean);
  if (parts.length === 0) return 'MR';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export interface ReceiptSlipProps {
  orderNumber: string;
  tableName?: string;
  brand: Pick<ResolvedOutletBrand, 'name' | 'address' | 'gstin' | 'phone' | 'logoUrl'>;
  lines: CartLine[];
  breakdown: BillingBreakdown;
  paymentSummary: string;
  sizeSpec: ReturnType<typeof paperLayout>;
  sample?: boolean;
}

/**
 * Printable thermal receipt slip shared between ReceiptModal and direct system printing.
 */
export const ReceiptSlip = forwardRef<HTMLDivElement, ReceiptSlipProps>(function ReceiptSlip(
  { orderNumber, tableName, brand, lines, breakdown, paymentSummary, sizeSpec, sample = false },
  ref,
) {
  const totalQty = useMemo(() => lines.reduce((sum, l) => sum + l.quantity, 0), [lines]);
  const cleanChannelLabel = (tableName || 'Counter').replace(/_/g, ' ');
  const cgstPaise = breakdown.cgstPaise || Math.floor(breakdown.gstPaise / 2);
  const sgstPaise = breakdown.sgstPaise || Math.max(0, breakdown.gstPaise - cgstPaise);
  const resolvedName = brand.name || 'Restaurant';
  const hotelInitials = getOutletInitials(resolvedName);
  const isCompact = sizeSpec.rollMm <= 58;

  return (
    <div
      ref={ref}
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
        <div className="mb-1.5 flex justify-center">
          {brand.logoUrl ? (
            <img
              src={brand.logoUrl}
              alt={`${resolvedName} logo`}
              className={`mx-auto object-contain grayscale contrast-200 ${
                isCompact ? 'max-h-10 max-w-[34mm]' : 'max-h-12 max-w-[44mm]'
              }`}
            />
          ) : (
            <div
              className={`inline-flex items-center justify-center rounded-lg border-2 border-black font-black tracking-tight text-black ${
                isCompact ? 'h-8 w-8 text-xs' : 'h-9 w-9 text-sm'
              }`}
            >
              {hotelInitials}
            </div>
          )}
        </div>

        <div
          className={`font-extrabold uppercase tracking-wide text-black ${
            isCompact ? 'text-[12px]' : 'text-[13px]'
          }`}
        >
          {resolvedName}
        </div>
        {brand.address && <div className="mt-0.5 text-[0.88em] leading-snug">{brand.address}</div>}
        {brand.phone && <div className="mt-0.5 text-[0.88em]">Ph: {brand.phone}</div>}
        {brand.gstin && <div className="mt-0.5 text-[0.88em] font-semibold">GSTIN: {brand.gstin}</div>}
        <div className="my-1.5 flex items-center justify-center">
          <span className="receipt-badge inline-block border border-black bg-black px-2.5 py-0.5 text-[0.85em] font-bold uppercase tracking-widest text-white">
            {sample ? 'TEST ONLY' : 'Tax Invoice'}
          </span>
        </div>
      </div>

      <div className="my-1.5 border-t border-dashed border-black" />

      <div className="space-y-0.5 text-[0.92em]">
        <div className="flex items-baseline justify-between gap-2">
          <span>
            Bill: <strong className="font-bold">{orderNumber}</strong>
          </span>
          <span className="font-semibold uppercase">{cleanChannelLabel}</span>
        </div>
        <div className="flex items-baseline justify-between gap-2">
          <span>Date: {new Date().toLocaleDateString()}</span>
          <span>{new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
        </div>
      </div>

      <div className="my-1.5 border-t border-dashed border-black" />

      <div className="flex items-center justify-between gap-1 pb-1 text-[0.85em] font-bold uppercase">
        <span className="min-w-0 flex-1">Item</span>
        <span className="w-7 shrink-0 text-center">Qty</span>
        <span className="shrink-0 whitespace-nowrap text-right" style={{ minWidth: isCompact ? '48px' : '60px' }}>
          Amt
        </span>
      </div>
      <div className="mb-1.5 border-t border-black" />

      <div className="space-y-1.5">
        {lines.map((l) => {
          const lineAmt = computeLineUnitPaise(l) * l.quantity;
          return (
            <div key={l.lineId} className="print-item">
              <div className="flex items-start justify-between gap-1">
                <span className="min-w-0 flex-1 break-words font-medium">
                  {l.item.name}
                  {l.variantName ? ` (${l.variantName})` : ''}
                </span>
                <span className="w-7 shrink-0 text-center">{l.quantity}</span>
                <span
                  className="shrink-0 whitespace-nowrap text-right font-semibold"
                  style={{ minWidth: isCompact ? '48px' : '60px' }}
                >
                  {formatRupees(lineAmt)}
                </span>
              </div>
              {l.addons.length > 0 && (
                <div className="pl-2 text-[0.85em]">+ {l.addons.map((a) => a.name).join(', ')}</div>
              )}
              {(l.itemDiscountPaise || 0) > 0 && (
                <div className="flex justify-between pl-2 text-[0.85em]">
                  <span>Item Disc</span>
                  <span>-{formatRupees(l.itemDiscountPaise || 0)}</span>
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="my-1.5 border-t border-dashed border-black" />
      <div className="flex justify-between text-[0.88em]">
        <span>Items: {lines.length}</span>
        <span>Total Qty: {totalQty}</span>
      </div>
      <div className="my-1.5 border-t border-dashed border-black" />

      <div className="space-y-0.5 text-[0.95em]">
        <div className="flex justify-between">
          <span>Subtotal</span>
          <span>{formatRupees(breakdown.subtotalPaise)}</span>
        </div>
        {breakdown.totalDiscountPaise > 0 && (
          <div className="flex justify-between">
            <span>Discount</span>
            <span>-{formatRupees(breakdown.totalDiscountPaise)}</span>
          </div>
        )}
        {breakdown.igstPaise > 0 ? (
          <div className="flex justify-between">
            <span>IGST</span>
            <span>{formatRupees(breakdown.igstPaise)}</span>
          </div>
        ) : (
          breakdown.gstPaise > 0 && (
            <>
              <div className="flex justify-between">
                <span>CGST</span>
                <span>{formatRupees(cgstPaise)}</span>
              </div>
              <div className="flex justify-between">
                <span>SGST</span>
                <span>{formatRupees(sgstPaise)}</span>
              </div>
            </>
          )
        )}
        {breakdown.serviceChargePaise > 0 && (
          <div className="flex justify-between">
            <span>Service Charge</span>
            <span>{formatRupees(breakdown.serviceChargePaise)}</span>
          </div>
        )}
        {breakdown.deliveryChargePaise > 0 && (
          <div className="flex justify-between">
            <span>Delivery Fee</span>
            <span>{formatRupees(breakdown.deliveryChargePaise)}</span>
          </div>
        )}
        {breakdown.roundOffPaise !== 0 && (
          <div className="flex justify-between">
            <span>Round Off</span>
            <span>{formatSignedRupees(breakdown.roundOffPaise)}</span>
          </div>
        )}
      </div>

      <div className="my-1.5 border-t border-black" />
      <div
        className={`flex items-baseline justify-between font-extrabold ${
          isCompact ? 'text-[12px]' : 'text-[13px]'
        }`}
      >
        <span>GRAND TOTAL</span>
        <span className="whitespace-nowrap">{formatRupees(breakdown.grandTotalPaise)}</span>
      </div>
      <div className="my-1.5 border-t-2 border-black" />

      <div className="text-[0.9em]">
        <span className="font-semibold">Paid:</span> {cleanPaymentSummary(paymentSummary)}
      </div>
      <div className="my-2 border-t border-dashed border-black" />
      <div className="text-center">
        <div className="text-[0.92em] font-bold">Thank you! Visit again.</div>
        <div className="mt-1 text-[0.82em] font-semibold tracking-wide">Powered by <img src="/myownresto.svg" alt="" style={{display:'inline-block', width:'1.45em', height:'1.45em', verticalAlign:'middle'}} /> MyOwnResto</div>
      </div>
    </div>
  );
});
