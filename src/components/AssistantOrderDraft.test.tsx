import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { AssistantConfirmedOrder, AssistantOrderDraft, formatDraftText } from './AssistantOrderDraft';

describe('AssistantOrderDraft', () => {
  it('formats inclusive and exclusive GST draft text accurately', () => {
    const text = formatDraftText([
      { itemId: '1', name: 'Dosa', quantity: 2, unitPricePaise: 10000, gstRate: 5, gstMode: 'exclusive' },
      { itemId: '2', name: 'Tea', quantity: 1, unitPricePaise: 2100, gstRate: 5, gstMode: 'inclusive' },
    ]);
    expect(text).toContain('Dosa × 2 @ ₹100.00 · GST ₹10.00 extra');
    expect(text).toContain('Tea × 1 @ ₹21.00 · GST ₹1.00 included');
    expect(text).toContain('Estimate ₹231.00 before extras and rounding.');
  });

  it('renders order draft card with disabled confirm before table selection', () => {
    const html = renderToStaticMarkup(
      <AssistantOrderDraft
        draft={{
          outletId: 'o-1',
          estimatedTotalPaise: 21000,
          items: [
            { itemId: '1', name: 'Dosa', quantity: 2, unitPricePaise: 10000, gstRate: 5, gstMode: 'exclusive' },
          ],
        }}
        busyExternal={false}
        canOpenPos
        canOpenKds
        onConfirmed={() => {}}
        onCancel={() => {}}
        onCopy={() => {}}
      />,
    );
    expect(html).toContain('Order draft');
    expect(html).toContain('Dosa');
    expect(html).toContain('₹210.00');
    expect(html).toContain('Confirm &amp; Send KOT');
    expect(html).toMatch(/disabled=""[^>]*>Confirm &amp; Send KOT/);
  });

  it('renders confirmed order summary with order number, table, KOT and quick links', () => {
    const html = renderToStaticMarkup(
      <AssistantConfirmedOrder
        result={{
          mode: 'created',
          order: { id: 'o-1', orderNumber: 'ORD-101', status: 'kot_sent', totalPaise: 21000, tableId: 't-3' },
          table: { id: 't-3', code: 'T3', name: 'Table 3' },
          kots: [{ id: 'k-1', kotNumber: 'KOT-101-MAI', kitchenStation: 'main', status: 'preparing' }],
          answer: 'Order ORD-101 created for Table T3 and sent to kitchen (KOT-101-MAI).',
        }}
        canOpenPos
        canOpenKds
        canOpenOrders
      />,
    );
    expect(html).toContain('Order created &amp; KOT sent to kitchen');
    expect(html).toContain('ORD-101');
    expect(html).toContain('Table T3');
    expect(html).toContain('KOT-101-MAI · main');
    expect(html).toContain('₹210.00');
    expect(html).toContain('Open POS');
    expect(html).toContain('Open Kitchen');
    expect(html).toContain('View Orders');
  });
});
