import { SalesSnapshot } from '../components/AppPanels';
import { initialPanel } from '../routes/panel';
import { PageMark } from '../components/ui/PageMark';
import { localDay } from '../utils/calendar';
import { DatePicker } from '../components/DatePicker';
import { useBusiness } from '../modules/multiOutlet/services/businessView';
import { SectionNav } from '../components/ui/SectionNav';
import {
  ArrowLeft,
  ChartBar as BarChart3,
  BookOpen,
  CaretRight as ChevronRight,
  DownloadSimple as Download,
  FileXls as FileSpreadsheet,
  Package,
  Printer,
  Receipt,
  ArrowsClockwise as RefreshCw,
  MagnifyingGlass as Search,
  ShareNetwork as Share2,
  ShieldCheck,
  ShoppingCart,
  Star,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Pagination, usePagination } from '../components/Pagination';
import {
  DATE_PRESETS,
  type DatePresetKey,
  REPORT_CATALOG,
  REPORT_CATEGORIES,
  type ReportCategory,
  type ReportDefinition,
  resolveReportDateRange,
} from '../modules/reports/reportCatalog';
import {
  exportReportCsv,
  generateReport,
  type ReportOutput,
  shareReportWhatsApp,
} from '../modules/reports/reportEngine';

const PINNED_KEY = 'rasoios_pinned_reports';
const RECENT_KEY = 'rasoios_recent_reports';

function CategoryIcon({ category }: { category: ReportCategory }) {
  const cls = 'h-4 w-4 text-[#1D63ED]';
  switch (category) {
    case 'Sales':
      return <Receipt className={cls} />;
    case 'Purchases':
      return <ShoppingCart className={cls} />;
    case 'Inventory':
      return <Package className={cls} />;
    case 'Accounting':
      return <BookOpen className={cls} />;
    case 'GST':
      return <FileSpreadsheet className={cls} />;
    case 'Expenses & Audit':
      return <ShieldCheck className={cls} />;
    default:
      return <BarChart3 className={cls} />;
  }
}

export function ReportsPage() {
  const biz = useBusiness();
  const catalog = useMemo(() => REPORT_CATALOG
    .filter(report => !biz.retail || report.id !== 'recipe-costing-report')
    .map(report => {
      const description = report.description
        .replace('Dine-In, Takeaway & Delivery', biz.tables ? 'Dine-In, Takeaway & Delivery' : biz.pickupLabel + ' & Delivery')
        .replace('kitchen & floor staffing', biz.tables ? 'kitchen & floor staffing' : 'staffing');
      return { ...report, description: biz.retail ? description
        .replace(/ingredients/gi, 'stock items').replace(/ingredient/gi, 'stock')
        .replace(/dish/g, 'product').replace(/menu/gi, 'product')
        .replace('recipe COGS', 'product COGS').replace('food cost', 'stock cost')
        .replace('spoilage, spill, and kitchen wastage', 'stock losses') : description };
    }), [biz.retail, biz.tables, biz.pickupLabel]);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<'ALL' | ReportCategory>(() => initialPanel('ALL',['Sales','GST']));
  const [activeReportId, setActiveReportId] = useState<string | null>(null);
  const activeReport = catalog.find(report => report.id === activeReportId);
  const [reportPins, setReportPins] = useState<Record<string, string[]>>({});
  const pinKey = PINNED_KEY + ':' + biz.type;

  const pinnedIds = useMemo(() => {
    if (reportPins[pinKey]) return reportPins[pinKey];
    try {
      const raw = localStorage.getItem(pinKey) ?? localStorage.getItem(PINNED_KEY);
      const saved = raw && JSON.parse(raw);
      if (Array.isArray(saved)) return saved as string[];
    } catch { /* Use the outlet's recommendations. */ }
    return [...biz.workflow.reports];
  }, [pinKey, reportPins, biz.workflow]);
  const [recentIds, setRecentIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  });

  const [preset, setPreset] = useState<DatePresetKey>('THIS_MONTH');
  const [customStart, setCustomStart] = useState(() => localDay());
  const [customEnd, setCustomEnd] = useState(() => localDay());
  const [tableSearch, setTableSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [output, setOutput] = useState<ReportOutput | null>(null);

  const range = useMemo(
    () => resolveReportDateRange(preset, customStart, customEnd),
    [preset, customStart, customEnd],
  );

  const togglePin = (id: string) => {
    const next = pinnedIds.includes(id) ? pinnedIds.filter(x => x !== id) : [id, ...pinnedIds];
    setReportPins(prev => ({ ...prev, [pinKey]: next }));
    try { localStorage.setItem(pinKey, JSON.stringify(next)); } catch { /* Session only. */ }
  };

  const openReport = (rep: ReportDefinition) => {
    setActiveReportId(rep.id);
    setTableSearch('');
    setRecentIds((prev) => {
      const next = [rep.id, ...prev.filter((x) => x !== rep.id)].slice(0, 6);
      try {
        localStorage.setItem(RECENT_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const runActiveReport = async (rep: ReportDefinition) => {
    setLoading(true);
    try {
      const res = await generateReport(rep.id, range, biz.type);
      setOutput(res);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'Failed to generate report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (activeReport) {
      void runActiveReport(activeReport);
    }
  }, [activeReport?.id, range.startDate, range.endDate, biz.type]);

  const filteredCatalog = useMemo(() => {
    const q = search.trim().toLowerCase();
    return catalog.filter((r) => {
      if (selectedCategory !== 'ALL' && r.category !== selectedCategory) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        r.category.toLowerCase().includes(q)
      );
    });
  }, [search, selectedCategory, catalog]);

  const groupedCatalog = useMemo(() => {
    const map = new Map<ReportCategory, ReportDefinition[]>();
    for (const r of filteredCatalog) {
      const list = map.get(r.category) ?? [];
      list.push(r);
      map.set(r.category, list);
    }
    return Array.from(map.entries());
  }, [filteredCatalog]);

  const pinnedReports = useMemo(
    () => pinnedIds.flatMap(id => catalog.filter(r => r.id === id)),
    [pinnedIds, catalog],
  );

  const recentReports = useMemo(
    () =>
      recentIds
        .map((id) => catalog.find((r) => r.id === id))
        .filter((r): r is ReportDefinition => Boolean(r)),
    [recentIds, catalog],
  );

  const filteredRows = useMemo(() => {
    if (!output) return [];
    const q = tableSearch.trim().toLowerCase();
    if (!q) return output.rows;
    return output.rows.filter((row) =>
      Object.values(row).some((v) => String(v ?? '').toLowerCase().includes(q)),
    );
  }, [output, tableSearch]);

  const pagedRows = usePagination(
    filteredRows,
    `${activeReport?.id || ''}:${range.startDate}:${range.endDate}:${tableSearch}`,
  );

  if (activeReport) {
    const isPinned = pinnedIds.includes(activeReport.id);
    return (
      <div className="report-print space-y-4">
        {/* Report Header */}
        <div className="page-heading">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setActiveReportId(null);
                setOutput(null);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-xs font-semibold text-[#111827] hover:bg-[#F3F4F6]"
            >
              <ArrowLeft className="h-3.5 w-3.5" /> All Reports
            </button>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-base font-semibold text-[#111827]">{activeReport.title}</h1>
                <button
                  type="button"
                  onClick={() => togglePin(activeReport.id)}
                  title={isPinned ? 'Unpin report' : 'Pin report'}
                  className="rounded p-1 text-[#6B7280] hover:bg-[#F3F4F6]"
                >
                  <Star
                    className={`h-4 w-4 ${
                      isPinned ? 'fill-[#bf6738] text-[#1D63ED]' : 'text-[#9CA3AF]'
                    }`}
                  />
                </button>
              </div>
              <p className="text-xs text-[#6B7280]">{activeReport.description}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void runActiveReport(activeReport)}
              disabled={loading}
              className="app-secondary text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Refresh
            </button>
            <button
              type="button"
              disabled={!output || output.rows.length === 0}
              onClick={() => output && exportReportCsv(activeReport.title, output)}
              className="app-secondary text-xs disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" /> CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="app-secondary text-xs"
            >
              <Printer className="h-3.5 w-3.5" /> Print / PDF
            </button>
            <button
              type="button"
              disabled={!output}
              onClick={() => output && shareReportWhatsApp(activeReport.title, range, output)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D63ED] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#1550C8] disabled:opacity-45"
            >
              <Share2 className="h-3.5 w-3.5" /> WhatsApp
            </button>
          </div>
        </div>

        {/* Date Presets */}
        {activeReport.supportsDateRange && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E5E7EB] bg-white px-4 py-3">
            <div className="report-presets flex flex-wrap items-center gap-1.5">
              {DATE_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  aria-pressed={preset === p.key}
                  onClick={() => setPreset(p.key)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    preset === p.key
                      ? 'bg-[#EEF4FF] text-[#1D63ED]'
                      : 'text-[#4B5563] hover:bg-[#F3F4F6] hover:text-[#111827]'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>
            {preset === 'CUSTOM' ? (
              <div className="date-range">
                <DatePicker label="Report start date" compact
                  value={customStart}
                  onChange={(day) => setCustomStart(day)}
                />
                <span className="text-[#6B7280]">to</span>
                <DatePicker label="Report end date" compact
                  value={customEnd}
                  onChange={(day) => setCustomEnd(day)}
                />
              </div>
            ) : (
              <span className="num text-xs font-medium text-[#6B7280]">
                {range.startDate} to {range.endDate}
              </span>
            )}
          </div>
        )}

        {/* KPI Cards */}
        {output && output.kpis.length > 0 && (
          <div className="metric-strip">
            {output.kpis.map((k) => (
              <div key={k.label} className="rounded-xl border border-[#E5E7EB] bg-white p-4">
                <div className="text-xs font-medium text-[#6B7280]">{k.label}</div>
                <div
                  className={`num mt-1 text-lg font-bold ${
                    k.tone === 'accent'
                      ? 'text-[#1D63ED]'
                      : k.tone === 'muted'
                      ? 'text-[#4B5563]'
                      : 'text-[#111827]'
                  }`}
                >
                  {k.value}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Data Table */}
        <div className="space-y-3 rounded-xl border border-[#E5E7EB] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="relative min-w-[220px] max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
              <input
                value={tableSearch}
                onChange={(e) => setTableSearch(e.target.value)}
                placeholder="Filter rows..."
                className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
              />
            </div>
            <span className="num text-xs text-[#6B7280]">{filteredRows.length} {filteredRows.length === 1 ? 'record' : 'records'}</span>
          </div>

          {loading ? (
            <div className="space-y-2 py-6">
              {Array.from({ length: 5 }).map((_, idx) => (
                <div key={idx} className="h-10 animate-pulse rounded-lg bg-[#F3F4F6]" />
              ))}
            </div>
          ) : !output || filteredRows.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[#D1D5DB] bg-[#F8F9FA] py-12 text-center text-xs text-[#6B7280]">
              {output?.emptyHint || 'No records found.'}
            </div>
          ) : (
            <>
              <div className="report-results overflow-x-auto rounded-xl border border-[#E5E7EB]">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-[#E5E7EB] bg-[#F8F9FA] text-[10px] font-semibold uppercase tracking-wider text-[#6B7280]">
                    <tr>
                      {output.columns.map((col) => (
                        <th
                          key={col.key}
                          className={`px-3.5 py-2.5 ${col.align === 'right' ? 'text-right' : ''}`}
                        >
                          {col.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6]">
                    {pagedRows.items.map((row, idx) => (
                      <tr key={idx} className="hover:bg-[#F8F9FA]">
                        {output.columns.map((col) => (
                          <td
                            key={col.key}
                            data-label={col.label}
                            className={`px-3.5 py-2.5 text-[#111827] ${
                              col.align === 'right' ? 'num text-right font-medium' : ''
                            }`}
                          >
                            {row[col.key] ?? '—'}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <Pagination state={pagedRows} label="rows" />
            </>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header & Search */}
      <div className="page-heading">
        <div><PageMark /><h1 className="text-lg font-semibold text-[#111827]">{biz.label('reports', 'Business Reports')}</h1>
          <p className="text-xs text-[#6B7280]">
            {catalog.length} sales, stock, GST, and accounting reports with CSV, PDF &amp; WhatsApp export.
          </p>
        </div>
        <div className="report-search relative w-full min-w-0 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6B7280]" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Search reports" placeholder="Search reports, GST, stock…"
            className="w-full rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] py-2 pl-9 pr-3 text-xs text-[#111827] focus:border-[#1D63ED] focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <div hidden={selectedCategory!=='ALL' || !!search.trim()}><MobileSummary/></div>
      <div className="section-layout">
        <SectionNav label="Report categories"  current={selectedCategory} onSelect={setSelectedCategory}
          items={[{ id: 'ALL' as const, label: 'All reports', badge: catalog.length },
            ...REPORT_CATEGORIES.map((category) => ({ id: category, label: category }))]} />
        <div className="section-content space-y-4">
      {/* Pinned & Recent Quick Access */}
      {selectedCategory === 'ALL' && !search.trim() && (
        <div className="grid gap-4 grid-cols-[repeat(auto-fit,minmax(min(330px,100%),1fr))]">
          {pinnedReports.length > 0 && (
            <section className="rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                <Star className="h-3.5 w-3.5 fill-[#bf6738] text-[#bf6738]" /> Pinned Reports
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {pinnedReports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => openReport(r)}
                    className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#F8F9FA] px-3 py-2 text-left transition hover:border-[#C7D9FD] hover:bg-[#EEF4FF]"
                  >
                    <span className="truncate text-xs font-semibold text-[#111827]">{r.title}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {recentReports.length > 0 && (
            <section className="rounded-xl border border-[#E5E7EB] bg-white p-4">
              <div className="mb-2.5 text-xs font-semibold uppercase tracking-wider text-[#6B7280]">
                Recently Viewed
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                {recentReports.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => openReport(r)}
                    className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-left transition hover:border-[#C7D9FD] hover:bg-[#EEF4FF]"
                  >
                    <span className="truncate text-xs font-medium text-[#111827]">{r.title}</span>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#6B7280]" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* Categorized Report Cards */}
      <div className="space-y-4">
        {groupedCatalog.map(([cat, list]) => (
          <section key={cat} className="rounded-xl border border-[#E5E7EB] bg-white p-4">
            <div className="mb-3 flex items-center gap-2">
              <CategoryIcon category={cat} />
              <h2 className="text-sm font-semibold text-[#111827]">{cat}</h2>
              <span className="num text-xs text-[#6B7280]">({list.length})</span>
            </div>
            <div className="report-list">
              {list.map((rep) => {
                const isPinned = pinnedIds.includes(rep.id);
                return (
                  <div
                    key={rep.id}
                    className="group flex flex-col justify-between rounded-xl border border-[#E5E7EB] bg-white p-3.5 transition hover:border-[#C7D9FD] hover:bg-[#F8FAFF]"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => openReport(rep)}
                        className="flex-1 text-left"
                      >
                        <div className="text-xs font-semibold text-[#111827] group-hover:text-[#1D63ED]">
                          {rep.title}
                        </div>
                        <p className="mt-1 line-clamp-2 text-[11px] text-[#6B7280]">
                          {rep.description}
                        </p>
                      </button>
                      <button
                        type="button"
                        onClick={() => togglePin(rep.id)}
                        title={isPinned ? 'Unpin' : 'Pin'}
                        className="rounded p-1 text-[#9CA3AF] hover:bg-white"
                      >
                        <Star
                          className={`h-3.5 w-3.5 ${
                            isPinned ? 'fill-[#bf6738] text-[#bf6738]' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))}
      </div>
        </div>
      </div>
    </div>
  );
}

function MobileSummary(){
  const [mobile,setMobile]=useState(()=>window.matchMedia('(max-width:1279px)').matches);
  useEffect(()=>{
    const media=window.matchMedia('(max-width:1279px)');
    const update=()=>setMobile(media.matches);
    media.addEventListener('change',update);
    return ()=>media.removeEventListener('change',update);
  },[]);
  return mobile?<SalesSnapshot/>:null;
}
