import { describe, expect, it } from 'vitest';
import { paginationRange } from './Pagination';

describe('paginationRange', () => {
  it('handles empty, partial and complete pages', () => {
    expect(paginationRange(0, 1, 10)).toEqual({ pageCount: 1, currentPage: 1, start: 0, end: 0 });
    expect(paginationRange(23, 2, 10)).toEqual({ pageCount: 3, currentPage: 2, start: 10, end: 20 });
    expect(paginationRange(23, 3, 10)).toEqual({ pageCount: 3, currentPage: 3, start: 20, end: 23 });
  });

  it('clamps the page when a filtered or deleted list shrinks', () => {
    expect(paginationRange(5, 8, 10)).toEqual({ pageCount: 1, currentPage: 1, start: 0, end: 5 });
  });
});
