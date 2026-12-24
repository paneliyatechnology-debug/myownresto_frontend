import { expect, it } from 'vitest';
import { prepTotals } from './prepTotals';

it('groups active prep by item, variant and notes while excluding void and completed work', () => {
  const line = { itemName: 'Coffee', quantity: 2, isVoid: false };
  const ticket = { status: 'preparing', isVoidKot: false, items: [line] };
  expect(prepTotals([ticket, { ...ticket, status: 'new', items: [
    line, { ...line, notes: 'No sugar' }, { ...line, variantName: 'Large' },
    { ...line, struckOff: true }, { ...line, isVoid: true },
  ] }, { ...ticket, status: 'ready' }, { ...ticket, isVoidKot: true }]))
    .toEqual([['Coffee', 4], ['Coffee · No sugar', 2], ['Coffee · Large', 2]]);
});
