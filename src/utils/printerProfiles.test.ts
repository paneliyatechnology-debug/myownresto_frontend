import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defaults, loadProfile, paperLayout, saveProfile, stationPrinter, type ServerPrinter } from './printerProfiles';
import { printViaWebSerial, THERMAL_PAPER_STORAGE_KEY } from './thermalPrint';

describe('device printing', () => {
  const storage = new Map<string,string>();
  const login = (tenantId: string, outletId: string) => {
    storage.set('rasoios_user', JSON.stringify({ tenantId, outletId, permissions: [] }));
  };

  beforeEach(() => {
    storage.clear();
    vi.stubGlobal('localStorage', { getItem: (k: string) => storage.get(k) ?? null, setItem: (k: string, v: string) => storage.set(k, v) });
    login('hotel-1', 'outlet-1');
  });
  afterEach(() => vi.unstubAllGlobals());

  it('keeps the old roll size as a fallback and isolates each outlet and document', () => {
    storage.set(THERMAL_PAPER_STORAGE_KEY, '58mm');
    expect(loadProfile('kot').paper).toBe('58mm');
    expect(saveProfile('kot', { ...defaults, paper: 'Custom', width: 60, height: 35 })).toBe(true);
    expect(paperLayout(loadProfile('kot')).page).toBe('60mm 35mm');
    expect(loadProfile('bill').paper).toBe('58mm');
    login('hotel-1', 'outlet-2');
    expect(loadProfile('kot').paper).toBe('58mm');
    login('hotel-2', 'outlet-1');
    expect(loadProfile('kot').paper).toBe('58mm');
  });

  it('uses driver length for rolls and rejects unsupported serial and paper combinations', () => {
    expect(paperLayout(defaults).page).toBe('auto');
    expect(paperLayout({ ...defaults, paper: 'A4' }).page).toBe('A4');
    expect(saveProfile('bill', { ...defaults, paper: 'A4', method: 'serial' })).toBe(false);
    expect(saveProfile('kot', { ...defaults, paper: 'Custom', height: 0 })).toBe(false);
  });

  it('matches the same station as server routing', () => {
    const kitchen: ServerPrinter = { station: '*', queue: 'Kitchen', format: 'text', autoPrint: false, widthMm: 80 };
    const bar = { ...kitchen, station: 'bar', queue: 'Bar' };
    expect(stationPrinter([kitchen, bar], ' BAR ')).toBe(bar);
    expect(stationPrinter([kitchen, bar], 'oven')).toBe(kitchen);
    expect(stationPrinter([], 'bar')).toBeUndefined();
  });

  it('opens the selected baud rate and closes the port after a failed write', async () => {
    const writer = { write: vi.fn().mockRejectedValue(new Error('offline')), releaseLock: vi.fn() };
    const port = { writable: { getWriter: () => writer }, open: vi.fn(), close: vi.fn().mockResolvedValue(undefined) };
    vi.stubGlobal('navigator', { serial: { requestPort: async () => port } });
    await expect(printViaWebSerial(new Uint8Array([1]), 19200)).rejects.toThrow('offline');
    expect(port.open).toHaveBeenCalledWith({ baudRate: 19200 });
    expect(writer.releaseLock).toHaveBeenCalledOnce();
    expect(port.close).toHaveBeenCalledOnce();
  });
});
