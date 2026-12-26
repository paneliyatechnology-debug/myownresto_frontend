import {afterEach, expect, it, vi} from 'vitest';
import {pollVisible} from './poll';

afterEach(()=>{ vi.useRealTimers(); vi.unstubAllGlobals(); });

it('backs off on failure, pauses while hidden and cleans up timers',async()=>{
  vi.useFakeTimers();
  const page=Object.assign(new EventTarget(),{hidden:false});
  vi.stubGlobal('window',Object.assign(new EventTarget(),{setTimeout,clearTimeout}));
  vi.stubGlobal('document',page);
  vi.stubGlobal('navigator',{onLine:true});
  const read=vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true);
  const stop=pollVisible(read,1000);
  await vi.advanceTimersByTimeAsync(2999);
  expect(read).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(read).toHaveBeenCalledTimes(2);
  page.hidden=true;
  page.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledTimes(2);
  page.hidden=false;
  page.dispatchEvent(new Event('visibilitychange'));
  expect(read).toHaveBeenCalledTimes(3);
  stop();
  await vi.advanceTimersByTimeAsync(10000);
  expect(read).toHaveBeenCalledTimes(3);
});

it('skips rapid tab switches but reconciles immediately on reconnect', async () => {
  vi.useFakeTimers();
  const page = Object.assign(new EventTarget(), { hidden: false });
  const browser = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  vi.stubGlobal('window', browser);
  vi.stubGlobal('document', page);
  vi.stubGlobal('navigator', { onLine: true });
  const read = vi.fn().mockResolvedValue(true);
  const stop = pollVisible(read, 60000, 30000);
  page.dispatchEvent(new Event('visibilitychange'));
  await vi.advanceTimersByTimeAsync(5000);
  page.dispatchEvent(new Event('visibilitychange'));
  expect(read).not.toHaveBeenCalled();
  browser.dispatchEvent(new Event('online'));
  expect(read).toHaveBeenCalledTimes(1);
  stop();
});
