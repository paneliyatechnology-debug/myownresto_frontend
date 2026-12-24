import { activeOutletId, getSessionUser } from '../api/client';
import { getThermalSizeSpec, THERMAL_PAPER_SIZES, THERMAL_PAPER_STORAGE_KEY, type ThermalPaperWidth } from './thermalPrint';

export type DocumentKind = 'kot' | 'bill';
export type Paper = ThermalPaperWidth | 'A4' | 'A5' | 'Letter' | 'Custom';
export type PrintProfile = {
  paper: Paper;
  width: number;
  height: number;
  hint: string;
  method: 'system' | 'serial';
  baud: number;
};
export interface ServerPrinter {
  offline?: boolean;
  gapMm?: number;
  dpi?: number;
  station: string;
  queue: string;
  format: 'text' | 'tspl' | 'escpos';
  widthMm: number;
  heightMm?: number;
  autoPrint: boolean;
  bills?: boolean;
  cols?: number;
}

export const papers: Paper[] = [...THERMAL_PAPER_SIZES.map(s => s.id), 'A4', 'A5', 'Letter', 'Custom'];
export const baudRates = [9600, 19200, 38400, 57600, 115200];
export const defaults: PrintProfile = { paper: '80mm', width: 100, height: 50, hint: '', method: 'system', baud: 9600 };

export function thermal(paper: Paper): paper is ThermalPaperWidth {
  return THERMAL_PAPER_SIZES.some(s => s.id === paper);
}

export function profileKey(kind: DocumentKind): string {
  const user = getSessionUser();
  return ['pos-print', user?.tenantId, activeOutletId(user), kind].join(':');
}

export function validProfile(p: PrintProfile): boolean {
  return !!p && papers.includes(p.paper) && typeof p.hint === 'string' && p.hint.length <= 60 &&
    (p.method === 'system' || (p.method === 'serial' && thermal(p.paper))) &&
    baudRates.includes(p.baud) && Number.isFinite(p.width) && p.width >= 25 && p.width <= 216 &&
    Number.isFinite(p.height) && p.height >= 20 && p.height <= 500;
}

export function loadProfile(kind: DocumentKind): PrintProfile {
  try {
    const value = JSON.parse(localStorage.getItem(profileKey(kind)) || 'null');
    if (validProfile(value)) return value;
    const old = localStorage.getItem(THERMAL_PAPER_STORAGE_KEY);
    if (THERMAL_PAPER_SIZES.some(s => s.id === old)) return { ...defaults, paper: old as ThermalPaperWidth };
  } catch { /* Storage can be blocked in a private browsing session. */ }
  return { ...defaults };
}

export function saveProfile(kind: DocumentKind, p: PrintProfile): boolean {
  if (!validProfile(p)) return false;
  try {
    localStorage.setItem(profileKey(kind), JSON.stringify(p));
    return true;
  } catch { return false; }
}

export function paperLayout(profile: PrintProfile) {
  const { paper, width, height } = validProfile(profile) ? profile : defaults;
  if (thermal(paper)) return { ...getThermalSizeSpec(paper), page: 'auto', margin: 0 };
  const custom = paper === 'Custom';
  const rollMm = custom ? width : { A4: 210, A5: 148, Letter: 216 }[paper];
  const margin = custom ? 1 : 10;
  return {
    rollMm, margin,
    label: custom ? width + ' × ' + height + ' mm' : paper,
    page: custom ? width + 'mm ' + height + 'mm' : paper,
    fontSizePx: custom ? (width < 58 ? 9 : 11) : 14,
    previewWidthPx: Math.min(520, Math.max(155, rollMm * 4)),
    lineHeight: 1.35,
  };
}

export function stationPrinter(printers: ServerPrinter[], station: string) {
  return printers.find(p => p.station === station.trim().toLowerCase()) ?? printers.find(p => p.station === '*');
}

// Print a copy outside animated, scrolling dialogs. A long order must be allowed to span pages.
export function systemPrint(slip: HTMLElement, profile: PrintProfile, title: string) {
  const layout = paperLayout(profile);
  const copy = slip.cloneNode(true) as HTMLElement;
  const style = document.createElement('style');
  const originalTitle = document.title;
  copy.classList.add('pos-print-copy');
  style.textContent = `
    @media screen { .pos-print-copy { display: none !important; } }
    @media print {
      @page { size: ${layout.page}; margin: ${layout.margin}mm !important; }
      body > :not(.pos-print-copy) { display: none !important; }
      body > .pos-print-copy {
        display: block !important; position: static !important;
        width: 100% !important; max-width: ${layout.rollMm}mm !important;
        overflow: visible !important; overflow-wrap: anywhere;
        padding: ${profile.paper === 'Custom' ? 0 : 2}mm !important;
        font-size: ${layout.fontSizePx}px !important; line-height: ${layout.lineHeight} !important;
      }
      .pos-print-copy .flex { flex-wrap: wrap; }
      .pos-print-copy .flex, .pos-print-copy .print-item { break-inside: avoid; }
    }`;
  document.head.append(style);
  document.body.append(copy);
  document.title = title.replace(/[^a-zA-Z0-9_-]/g, '-');
  const cleanup = () => {
    window.removeEventListener('afterprint', cleanup);
    window.clearTimeout(timeout);
    copy.remove();
    style.remove();
    document.title = originalTitle;
  };
  const timeout = window.setTimeout(cleanup, 120000);
  window.addEventListener('afterprint', cleanup);
  try {
    window.print();
  } catch (error) {
    cleanup();
    throw error;
  }
}
