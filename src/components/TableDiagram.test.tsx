import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { TableDiagram } from './TableDiagram';

describe('TableDiagram', () => {
  it('draws one distinct chair for every seat in the setup range', () => {
    for (let capacity = 1; capacity <= 30; capacity++) {
      const html = renderToStaticMarkup(<TableDiagram code="A1" capacity={capacity} />);
      const positions = [...html.matchAll(/data-seat="\d+" transform="([^"]+)"/g)].map(m => m[1]);
      expect(positions).toHaveLength(capacity);
      expect(new Set(positions).size).toBe(capacity);
      expect(html).not.toMatch(/NaN|Infinity/);
    }
  });

  it('describes capacity and occupancy independently of colour', () => {
    const html = renderToStaticMarkup(<TableDiagram code="T5" capacity={5} status="running" />);
    expect(html).toContain('aria-label="T5, 5 seats, Occupied"');
  });
});
