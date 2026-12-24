import { afterEach, expect, it, vi } from 'vitest';
import { observeViewport } from './viewport';

afterEach(() => vi.unstubAllGlobals());

it('keeps dialogs in the visible area while typing and clears bounds on blur or zoom', () => {
  const viewport = Object.assign(new EventTarget(), { scale: 1, height: 740, offsetTop: 0 });
  const bounds = new Map<string, string>();
  const root = {
    toggleAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    style: {
      setProperty: (key: string, value: string) => bounds.set(key, value),
      removeProperty: (key: string) => bounds.delete(key),
    },
  };
  let editing = true;
  const doc = Object.assign(new EventTarget(), {
    documentElement: root,
    activeElement: { matches: () => editing },
  });
  vi.stubGlobal('window', { visualViewport: viewport, innerHeight: 740 });
  vi.stubGlobal('document', doc);
  vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => { cb(0); return 1; });
  vi.stubGlobal('cancelAnimationFrame', vi.fn());

  const release = observeViewport();
  doc.dispatchEvent(new Event('focusin'));
  expect(bounds.size).toBe(0);
  viewport.height = 410;
  viewport.dispatchEvent(new Event('resize'));
  viewport.offsetTop = 62;
  viewport.dispatchEvent(new Event('scroll'));
  expect(root.toggleAttribute).toHaveBeenLastCalledWith('data-keyboard', true);
  expect(Object.fromEntries(bounds)).toEqual({ '--visible-height': '410px', '--visible-top': '62px' });

  viewport.scale = 2;
  viewport.dispatchEvent(new Event('resize'));
  expect(bounds.size).toBe(0);
  viewport.scale = 1;
  viewport.dispatchEvent(new Event('resize'));
  editing = false;
  doc.dispatchEvent(new Event('focusout'));
  expect(bounds.size).toBe(0);
  expect(root.toggleAttribute).toHaveBeenLastCalledWith('data-keyboard', false);

  release();
  root.toggleAttribute.mockClear();
  viewport.dispatchEvent(new Event('scroll'));
  doc.dispatchEvent(new Event('focusin'));
  expect(root.toggleAttribute).not.toHaveBeenCalled();
});

it('leaves the CSS viewport fallback alone when visualViewport is unavailable', () => {
  vi.stubGlobal('window', {});
  const release = observeViewport();
  expect(release).not.toThrow();
});
