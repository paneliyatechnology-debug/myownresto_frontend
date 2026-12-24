import { useEffect, useState } from 'react';

export function paginationRange(total: number, page: number, pageSize: number) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const currentPage = Math.max(1, Math.min(page, pageCount));
  const start = (currentPage - 1) * pageSize;
  return { pageCount, currentPage, start, end: Math.min(start + pageSize, total) };
}

export function usePagination<T>(items: T[], resetKey = '') {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  useEffect(() => { setPage(1); }, [resetKey]);
  const { pageCount, currentPage, start, end } = paginationRange(items.length, page, pageSize);
  useEffect(() => { setPage((current) => Math.min(current, pageCount)); }, [pageCount]);
  return {
    items: items.slice(start, end),
    total: items.length,
    page: currentPage,
    pageCount,
    pageSize,
    setPage,
    setPageSize: (size: number) => { setPageSize(size); setPage(1); },
  };
}

type PaginationState = Pick<ReturnType<typeof usePagination>, 'total' | 'page' | 'pageCount' | 'pageSize' | 'setPage' | 'setPageSize'>;

export function Pagination({ state, label = 'records' }: { state: PaginationState; label?: string }) {
  const start = state.total ? (state.page - 1) * state.pageSize + 1 : 0;
  const end = Math.min(state.page * state.pageSize, state.total);
  return <nav aria-label={`${label} pagination`} className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 px-1 py-3 text-xs text-slate-600">
    <span>Showing {start}–{end} of {state.total} {label}</span>
    <div className="flex flex-wrap items-center gap-2">
      <label className="inline-flex items-center gap-1.5">Rows <select aria-label={`Rows per page for ${label}`} value={state.pageSize} onChange={(e) => state.setPageSize(Number(e.target.value))} className="rounded-lg border border-slate-200 bg-white px-2 py-1.5">{[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}</select></label>
      <button type="button" disabled={state.page <= 1} onClick={() => state.setPage(state.page - 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Previous</button>
      <span aria-live="polite">Page {state.page} of {state.pageCount}</span>
      <button type="button" disabled={state.page >= state.pageCount} onClick={() => state.setPage(state.page + 1)} className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold disabled:opacity-40">Next</button>
    </div>
  </nav>;
}
