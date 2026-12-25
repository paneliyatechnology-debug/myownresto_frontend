import { expect, it, vi } from 'vitest';
import type { FormEvent } from 'react';
import { rupeesInput } from './rupeesInput';
import { singleSubmit } from './singleSubmit';

it('handles typed rupees without silently changing the value', () => {
  for (const raw of ['-1', '1e4', ' ', 'NaN', '0.005', '999999999999999999']) {
    expect(rupeesInput(raw)).toBeNaN();
  }
  expect(rupeesInput(' .50 ')).toBe(50);
  expect(rupeesInput('1.09')).toBe(109);
});

it('blocks same-form reentry across renders and allows retry after failure', async () => {
  const event = { preventDefault: vi.fn(), currentTarget: {
    setAttribute: vi.fn(), removeAttribute: vi.fn(),
  }} as unknown as FormEvent<HTMLFormElement>;
  const handler = vi.fn(async () => {});
  handler.mockRejectedValueOnce(new Error('offline'));
  const first = singleSubmit(handler)(event);
  await singleSubmit(handler)(event);
  await expect(first).rejects.toThrow('offline');
  expect(handler).toHaveBeenCalledTimes(1);
  await singleSubmit(handler)(event);
  expect(handler).toHaveBeenCalledTimes(2);
});
