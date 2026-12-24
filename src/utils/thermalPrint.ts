import { formatRupees } from '../api/client';
import { BillingBreakdown, computeLineUnitPaise } from '../services/billing';
import { CartLine } from '../types/pos';

export type ThermalPaperWidth = '58mm' | '72mm' | '76mm' | '80mm' | '112mm';

export interface ThermalSizeSpec {
  id: ThermalPaperWidth;
  label: string;
  inchLabel: string;
  rollMm: number;
  printableMm: number;
  cols: number;
  previewWidthPx: number;
  fontSizePx: number;
  lineHeight: number;
  paddingMm: string;
  useCase: string;
}

export const THERMAL_PAPER_SIZES: readonly ThermalSizeSpec[] = [
  {
    id: '58mm',
    label: '58mm',
    inchLabel: '2.25"',
    rollMm: 58,
    printableMm: 48,
    cols: 32,
    previewWidthPx: 232,
    fontSizePx: 10,
    lineHeight: 1.32,
    paddingMm: '2.5mm',
    useCase: 'Mini / Bluetooth / Handheld (also fits 57mm rolls)',
  },
  {
    id: '72mm',
    label: '72mm',
    inchLabel: '2.8"',
    rollMm: 72,
    printableMm: 64,
    cols: 42,
    previewWidthPx: 280,
    fontSizePx: 10.5,
    lineHeight: 1.35,
    paddingMm: '3mm',
    useCase: 'Compact 3" Star / mobile thermal roll',
  },
  {
    id: '76mm',
    label: '76mm',
    inchLabel: '3.0"',
    rollMm: 76,
    printableMm: 68,
    cols: 44,
    previewWidthPx: 296,
    fontSizePx: 10.5,
    lineHeight: 1.35,
    paddingMm: '3mm',
    useCase: 'Standard 76mm 3" counter printer',
  },
  {
    id: '80mm',
    label: '80mm',
    inchLabel: '3.125"',
    rollMm: 80,
    printableMm: 72,
    cols: 48,
    previewWidthPx: 320,
    fontSizePx: 11,
    lineHeight: 1.38,
    paddingMm: '3mm',
    useCase: 'Standard POS counter thermal roll (recommended)',
  },
  {
    id: '112mm',
    label: '112mm',
    inchLabel: '4.4"',
    rollMm: 112,
    printableMm: 104,
    cols: 64,
    previewWidthPx: 420,
    fontSizePx: 12,
    lineHeight: 1.42,
    paddingMm: '4mm',
    useCase: 'Wide kiosk / A6 thermal / wholesale bill roll',
  },
] as const;

export const THERMAL_PAPER_STORAGE_KEY = 'rasoios_thermal_paper_size';

export function getThermalSizeSpec(width: ThermalPaperWidth): ThermalSizeSpec {
  return THERMAL_PAPER_SIZES.find((s) => s.id === width) ?? THERMAL_PAPER_SIZES[3];
}

export function formatSignedRupees(paise: number): string {
  if (paise < 0) return `-${formatRupees(Math.abs(paise))}`;
  if (paise > 0) return `+${formatRupees(paise)}`;
  return formatRupees(0);
}

export function cleanPaymentSummary(summary: string): string {
  const trimmed = summary.trim();
  if (!trimmed) return 'Recorded';
  return trimmed.replace(/^Paid(?:\s+via)?\s*[:\-]?\s*/i, '') || trimmed;
}

function padPair(left: string, right: string, cols: number): string {
  const cleanLeft = left.trim();
  const cleanRight = right.trim();
  if (cleanLeft.length + cleanRight.length + 1 <= cols) {
    return `${cleanLeft}${' '.repeat(cols - cleanLeft.length - cleanRight.length)}${cleanRight}`;
  }
  return cleanLeft + '\n' + cleanRight.padStart(cols);
}

function asciiMoney(paise: number): string {
  const neg = paise < 0;
  const abs = (Math.abs(paise) / 100).toFixed(2);
  return `${neg ? '-' : ''}Rs.${abs}`;
}

export interface EscPosReceiptInput {
  orderNumber: string;
  tableName?: string;
  outletName?: string;
  outletAddress?: string;
  outletGstin?: string;
  lines: CartLine[];
  breakdown: BillingBreakdown;
  paymentSummary: string;
  paperWidth: ThermalPaperWidth;
  sample?: boolean;
  printedAt?: Date;
}

/**
 * Generates an ESC/POS byte payload sized to the selected roll's character column count.
 */
export function buildEscPosReceiptPayload(input: EscPosReceiptInput): Uint8Array {
  const cols = getThermalSizeSpec(input.paperWidth).cols;
  return new TextEncoder().encode(receiptLines(input, cols, true).join('\n'));
}

export function receiptLines(input: Omit<EscPosReceiptInput, 'paperWidth'>, cols: number, serial = false): string[] {
  const rule = '-'.repeat(cols);
  const doubleRule = '='.repeat(cols);
  const ESC_INIT = '\x1b@';
  const ALIGN_CENTER = '\x1ba\x01';
  const ALIGN_LEFT = '\x1ba\x00';
  const BOLD_ON = '\x1bE\x01';
  const BOLD_OFF = '\x1bE\x00';
  const CUT_PAPER = '\x1dV\x41\x03';

  const out: string[] = [
    ESC_INIT,
    ALIGN_CENTER,
    BOLD_ON,
    (input.outletName || 'RESTAURANT').toUpperCase(),
    BOLD_OFF,
  ];
  if (input.outletAddress) out.push(input.outletAddress);
  if (input.outletGstin) out.push(`GSTIN: ${input.outletGstin}`);
  out.push(BOLD_ON, input.sample ? 'TEST ONLY' : 'TAX INVOICE', BOLD_OFF, ALIGN_LEFT, rule);

  const label = (input.tableName || 'Counter').replace(/_/g, ' ');
  out.push(padPair(`Bill: ${input.orderNumber}`, label, cols));
  out.push(`Date: ${(input.printedAt ?? new Date()).toLocaleString()}`);
  out.push(rule);
  out.push(padPair('QTY  ITEM', 'AMT', cols));
  out.push(rule);

  for (const l of input.lines) {
    const unitAmt = computeLineUnitPaise(l) * l.quantity;
    const itemTitle = `${l.quantity}x ${l.item.name}${l.variantName ? ` (${l.variantName})` : ''}`;
    out.push(padPair(itemTitle, asciiMoney(unitAmt), cols));
    if (l.addons.length > 0) {
      out.push(`  + ${l.addons.map((a) => a.name).join(', ')}`);
    }
    if ((l.itemDiscountPaise || 0) > 0) {
      out.push(padPair('  Item Disc', `-${asciiMoney(l.itemDiscountPaise || 0)}`, cols));
    }
  }

  out.push(rule);
  out.push(padPair('Subtotal', asciiMoney(input.breakdown.subtotalPaise), cols));
  if (input.breakdown.totalDiscountPaise > 0) {
    out.push(padPair('Discount', `-${asciiMoney(input.breakdown.totalDiscountPaise)}`, cols));
  }
  if (input.breakdown.igstPaise > 0) {
    out.push(padPair('IGST', asciiMoney(input.breakdown.igstPaise), cols));
  } else if (input.breakdown.gstPaise > 0) {
    out.push(padPair('CGST', asciiMoney(input.breakdown.cgstPaise), cols));
    out.push(padPair('SGST', asciiMoney(input.breakdown.sgstPaise), cols));
  }
  if (input.breakdown.serviceChargePaise > 0) {
    out.push(padPair('Service Charge', asciiMoney(input.breakdown.serviceChargePaise), cols));
  }
  if (input.breakdown.deliveryChargePaise > 0) {
    out.push(padPair('Delivery Fee', asciiMoney(input.breakdown.deliveryChargePaise), cols));
  }
  if (input.breakdown.roundOffPaise !== 0) {
    const prefix = input.breakdown.roundOffPaise > 0 ? '+' : '';
    out.push(padPair('Round Off', `${prefix}${asciiMoney(input.breakdown.roundOffPaise)}`, cols));
  }
  out.push(doubleRule, BOLD_ON);
  out.push(padPair('GRAND TOTAL', asciiMoney(input.breakdown.grandTotalPaise), cols));
  out.push(BOLD_OFF, doubleRule);
  out.push(`Payment: ${cleanPaymentSummary(input.paymentSummary)}`);
  out.push(ALIGN_CENTER, '', 'Thank you! Visit again.', 'Powered by MyOwnResto', '', '', CUT_PAPER);

  const controls = new Set([ESC_INIT, ALIGN_CENTER, ALIGN_LEFT, BOLD_ON, BOLD_OFF, CUT_PAPER]);
  return out.flatMap(row => {
    if (controls.has(row)) return serial ? [row] : [];
    if (!serial && !row) return [];
    return row.replace(/[\x00-\x09\x0b-\x1f\x7f]/g, ' ').split('\n');
  });
}

export interface EscPosKotInput {
  kotNumber: string;
  orderNumber?: string | null;
  kitchenStation: string;
  tableLabel: string;
  orderTypeLabel?: string;
  guestCount?: number | null;
  outletName?: string;
  isVoidKot?: boolean;
  items: Array<{
    itemName: string;
    variantName?: string | null;
    quantity: number;
    notes?: string | null;
    isVoid?: boolean;
  }>;
  paperWidth: ThermalPaperWidth;
  printedAt?: Date;
}

export function buildKotEscPosPayload(input: EscPosKotInput): Uint8Array {
  const spec = getThermalSizeSpec(input.paperWidth);
  const cols = spec.cols;
  const rule = '-'.repeat(cols);
  const doubleRule = '='.repeat(cols);
  const ESC_INIT = '\x1b@';
  const ALIGN_CENTER = '\x1ba\x01';
  const ALIGN_LEFT = '\x1ba\x00';
  const BOLD_ON = '\x1bE\x01';
  const BOLD_OFF = '\x1bE\x00';
  const CUT_PAPER = '\x1dV\x41\x03';

  const out: string[] = [
    ESC_INIT,
    ALIGN_CENTER,
    BOLD_ON,
    (input.outletName || 'RESTAURANT').toUpperCase(),
    input.isVoidKot ? '*** VOID KOT ***' : 'KITCHEN ORDER TICKET',
    BOLD_OFF,
    ALIGN_LEFT,
    doubleRule,
    padPair(`KOT: ${input.kotNumber}`, `STN: ${input.kitchenStation.toUpperCase()}`, cols),
    padPair(
      input.orderTypeLabel ? `${input.orderTypeLabel}: ${input.tableLabel}` : `Table: ${input.tableLabel}`,
      input.orderNumber ? `Ord: ${input.orderNumber}` : '',
      cols,
    ),
  ];
  if (input.guestCount) {
    out.push(`Guests: ${input.guestCount}`);
  }
  out.push(`Time: ${(input.printedAt ?? new Date()).toLocaleString()}`);
  out.push(rule);
  out.push('QTY   DISH');
  out.push(rule);

  for (const item of input.items) {
    const prefix = item.isVoid ? '[VOID] ' : '';
    const qtyText = `${item.quantity}x`.padEnd(5, ' ');
    const variant = item.variantName ? ` (${item.variantName})` : '';
    out.push(`${prefix}${qtyText}${item.itemName}${variant}`);
    if (item.notes) {
      out.push(`   Note: ${item.notes}`);
    }
  }

  const totalQty = input.items.reduce((s, it) => s + it.quantity, 0);
  out.push(doubleRule);
  out.push(padPair(`Items: ${input.items.length}`, `Total Qty: ${totalQty}`, cols));
  out.push(ALIGN_CENTER, '', 'Powered by MyOwnResto', '', '', CUT_PAPER);

  return new TextEncoder().encode(out.join('\n'));
}

interface WebSerialPortLike {
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  writable: WritableStream<Uint8Array> | null;
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

async function writeToSerialPort(port: WebSerialPortLike, payload: Uint8Array, baudRate: number): Promise<void> {
  await port.open({ baudRate });
  try {
    const writer = port.writable?.getWriter();
    if (!writer) throw new Error('Printer port is not writable.');
    try {
      await writer.write(payload);
    } finally {
      writer.releaseLock();
    }
  } finally {
    await port.close().catch(() => undefined);
  }
}

export async function printViaWebSerial(payload: Uint8Array, baudRate = 9600): Promise<void> {
  const nav = navigator as Navigator & {
    serial?: { requestPort: () => Promise<WebSerialPortLike> };
  };
  if (!nav.serial) {
    throw new Error('Direct USB/Serial printing requires Chrome or Edge over localhost/HTTPS.');
  }
  const port = await nav.serial.requestPort();
  await writeToSerialPort(port, payload, baudRate);
}

export async function printViaAuthorizedWebSerial(payload: Uint8Array, baudRate = 9600): Promise<boolean> {
  const nav = navigator as Navigator & {
    serial?: { getPorts?: () => Promise<WebSerialPortLike[]> };
  };
  const ports = await nav.serial?.getPorts?.();
  if (!ports || ports.length === 0) return false;
  await writeToSerialPort(ports[0], payload, baudRate);
  return true;
}
