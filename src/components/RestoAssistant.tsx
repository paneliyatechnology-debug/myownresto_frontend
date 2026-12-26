import { AssistantBill, type SalesBill } from './AssistantBill';
import {
  AssistantConfirmedOrder,
  AssistantOrderDraft,
  type ConfirmedOrderResult,
  type OrderDraft,
} from './AssistantOrderDraft';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Sparkle,
  ArrowUp,
  ChartBar,
  CookingPot,
  Table,
  Receipt,
  Plus,
  NotePencil,
  Copy,
  Paperclip,
  ClockCounterClockwise,
  Trash,
  Info,
  X,
} from '@phosphor-icons/react';
import { activeOutletId, apiAction, apiFetch } from '../api/client';

type Proposal = { id: string; name: string; isAvailable: boolean; outletId: string };
type Reply = {
  invoices?: SalesBill[];
  suggestions?: string[];
  topic?: string;
  intent?: string;
  provider?: string;
  model?: string;
  toolsUsed?: string[];
  conversationId?: string;
  assistantMessageId?: string;
  expiresAt?: string;
  retentionDays?: number;
  retentionNotice?: string;
  compressed?: boolean;
  draft?: boolean;
  orderDraft?: OrderDraft;
  confirmedOrder?: ConfirmedOrderResult;
  draftCancelled?: boolean;
  answer: string;
  proposal?: Proposal;
};

type ConversationSummary = {
  id: string;
  title: string;
  messageCount: number;
  compressed: boolean;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
};

type ConversationsResponse = {
  retentionDays: number;
  retentionNotice: string;
  conversations: ConversationSummary[];
};

type LoadedConversationResponse = {
  retentionDays: number;
  retentionNotice: string;
  conversation: { id: string; title: string; createdAt: string; updatedAt: string; expiresAt: string };
  messages: Array<{
    id: string;
    role: 'user' | 'assistant';
    content: string;
    compressed?: boolean;
    metadata?: {
      intent?: string;
      provider?: string;
      model?: string;
      toolsUsed?: string[];
      topic?: string;
      invoices?: SalesBill[];
      confirmedOrder?: ConfirmedOrderResult;
    };
    createdAt: string;
  }>;
};

const RETENTION_NOTICE =
  'Chat history is automatically compressed to optimize storage and retained for 30 days (1 month). Conversations older than 1 month are permanently deleted and cannot be recovered.';

const TOOL_LABELS: Record<string, string> = {
  get_outlet_info: 'outlet',
  get_sales_summary: 'sales',
  get_dish_sales: 'dish sales',
  get_expenses_summary: 'expenses',
  get_recent_invoices: 'invoices',
  get_tables_status: 'tables',
  get_running_orders: 'running orders',
  get_kitchen_status: 'kitchen KOTs',
  get_online_orders: 'online orders',
  search_menu: 'menu',
  create_order_draft: 'order draft',
  propose_menu_availability: 'menu update',
  get_inventory_status: 'inventory',
  get_recipe_details: 'recipe',
  get_suppliers_and_purchase_orders: 'suppliers',
  get_bookings_and_waitlist: 'bookings',
  get_customers_summary: 'customers',
  get_offers_and_campaigns: 'offers',
  get_staff_and_tasks: 'staff & shifts',
};

const prompts = [
  [ChartBar, 'Shift briefing'],
  [ChartBar, 'Sales & expenses today'],
  [ChartBar, 'આજનું વેચાણ'],
  [CookingPot, 'Top dishes last 7 days'],
  [Table, 'Free tables for 4'],
  [Receipt, 'Running orders'],
  [ChartBar, 'Compare sales'],
  [ChartBar, 'Average bill yesterday'],
  [Receipt, 'Discounts today'],
  [Receipt, 'Void bills today'],
  [CookingPot, 'Show our menu items'],
  [Receipt, 'Write a WhatsApp offer message'],
] as const;

function expiryBadge(expiresAt: string) {
  const daysLeft = Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 86400000);
  if (!Number.isFinite(daysLeft)) return { label: '30d retention', urgent: false };
  if (daysLeft <= 0) return { label: 'Expires today', urgent: true };
  if (daysLeft <= 3) return { label: `Expires in ${daysLeft}d`, urgent: true };
  return { label: `${daysLeft}d left`, urgent: false };
}

function formatChatTime(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function RestoAssistant({
  editMenu,
  canCreateOrder = false,
  fullHeight = false,
  identity,
  has = () => false,
}: {
  editMenu: boolean;
  canCreateOrder?: boolean;
  fullHeight?: boolean;
  identity?: string;
  has?: (key: string) => boolean;
}) {
  const [input, setInput] = useState('');
  const [turns, update] = useState<{ q: string; reply: Reply }[]>([]);
  const [conversationId, setConversationId] = useState<string | undefined>(undefined);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [retentionNotice, setRetentionNotice] = useState<string>(RETENTION_NOTICE);
  const [historyOpen, setHistoryOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [loadingChat, setLoadingChat] = useState(false);
  const [historyError, setHistoryError] = useState('');
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const outlet = activeOutletId();
  const last = turns.at(-1);
  const [notice, message] = useState('');

  useEffect(() => {
    if (list.current) list.current.scrollTop = list.current.scrollHeight;
  }, [turns.length, busy]);

  const loadConversations = useCallback(async () => {
    if (!outlet || activeOutletId() !== outlet) return;
    setLoadingHistory(true);
    setHistoryError('');
    try {
      const data = await apiFetch<ConversationsResponse>('/api/v1/ai/conversations');
      if (activeOutletId() !== outlet) return;
      if (Array.isArray(data?.conversations)) setConversations(data.conversations);
      if (data?.retentionNotice) setRetentionNotice(data.retentionNotice);
    } catch (e) {
      if (activeOutletId() === outlet) {
        setHistoryError(e instanceof Error ? e.message : 'Unable to load chat history.');
      }
    } finally {
      setLoadingHistory(false);
    }
  }, [outlet]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  const key = 'ai.brief.' + identity + '.' + outlet;
  const [daily, setDaily] = useState(() => {
    try {
      return !!identity && localStorage.getItem(key) === 'yes';
    } catch {
      return false;
    }
  });
  useEffect(() => {
    if (!daily || !identity) return;
    const day = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
    try {
      if (localStorage.getItem(key + '.day') === day) return;
      localStorage.setItem(key + '.day', day);
      void send('Shift briefing');
    } catch {
      message('Daily briefing needs browser storage.');
    }
  }, [daily, key]);

  function startNewChat() {
    if (busy || loadingChat) return;
    setConversationId(undefined);
    update([]);
    setInput('');
    message('');
    setHistoryError('');
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setHistoryOpen(false);
  }

  async function openConversation(id: string) {
    if (busy || loadingChat || !outlet || activeOutletId() !== outlet) return;
    setLoadingChat(true);
    setHistoryError('');
    message('');
    try {
      const data = await apiFetch<LoadedConversationResponse>(
        '/api/v1/ai/conversations/' + encodeURIComponent(id),
      );
      if (activeOutletId() !== outlet) return;
      const rebuilt: { q: string; reply: Reply }[] = [];
      let pendingUser = '';
      for (const m of data.messages ?? []) {
        if (m.role === 'user') {
          if (pendingUser) {
            rebuilt.push({ q: pendingUser, reply: { answer: 'No response saved.' } });
          }
          pendingUser = m.content;
        } else {
          rebuilt.push({
            q: pendingUser || 'Message',
            reply: {
              answer: m.content,
              assistantMessageId: m.id,
              conversationId: data.conversation.id,
              expiresAt: data.conversation.expiresAt,
              compressed: m.compressed,
              intent: m.metadata?.intent,
              provider: m.metadata?.provider,
              model: m.metadata?.model,
              toolsUsed: m.metadata?.toolsUsed,
              topic: m.metadata?.topic,
              invoices: m.metadata?.invoices,
              confirmedOrder: m.metadata?.confirmedOrder,
            },
          });
          pendingUser = '';
        }
      }
      if (pendingUser) {
        rebuilt.push({ q: pendingUser, reply: { answer: 'No response saved.' } });
      }
      setConversationId(data.conversation.id);
      update(rebuilt);
      if (typeof window !== 'undefined' && window.innerWidth < 1024) setHistoryOpen(false);
      if (data.retentionNotice) setRetentionNotice(data.retentionNotice);
    } catch (e) {
      if (activeOutletId() === outlet) {
        setHistoryError(
          e instanceof Error
            ? e.message
            : 'This conversation is no longer available (expired after 30 days or deleted).',
        );
        void loadConversations();
      }
    } finally {
      setLoadingChat(false);
    }
  }

  async function removeConversation(id: string) {
    if (busy || loadingChat || !outlet || activeOutletId() !== outlet) return;
    setHistoryError('');
    try {
      await apiAction('/api/v1/ai/conversations/' + encodeURIComponent(id), { method: 'DELETE' });
      if (activeOutletId() !== outlet) return;
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (conversationId === id) {
        setConversationId(undefined);
        update([]);
      }
      message('Conversation deleted.');
    } catch (e) {
      if (activeOutletId() === outlet) {
        setHistoryError(e instanceof Error ? e.message : 'Could not delete conversation.');
      }
    }
  }

  function buildHistory() {
    const history: { role: 'user' | 'assistant'; text: string }[] = [];
    for (const t of turns.slice(-6)) {
      history.push({ role: 'user', text: t.q.slice(0, 500) });
      if (t.reply.answer) history.push({ role: 'assistant', text: t.reply.answer.slice(0, 750) });
    }
    return history;
  }

  async function send(q: string, upload?: File, proposal?: Proposal) {
    if (lock.current || !outlet || activeOutletId() !== outlet || !q.trim()) return;
    if (upload && upload.size > 8 * 1024 * 1024) {
      message('Choose a file up to 8 MB.');
      return;
    }
    lock.current = true;
    setBusy(true);
    message('');
    if (!upload && !proposal) setInput('');
    let reply: Reply;
    try {
      if (proposal) {
        if (!editMenu || outlet !== proposal.outletId) throw new Error('Check menu permissions and outlet.');
        await apiAction('/api/v1/menu/items/' + encodeURIComponent(proposal.id) + '/availability', {
          method: 'PATCH',
          body: JSON.stringify({ isAvailable: proposal.isAvailable }),
        });
        reply = { answer: proposal.name + (proposal.isAvailable ? ' is now available.' : ' is now unavailable.') };
      } else {
        const form = new FormData();
        if (upload) {
          form.append('file', upload);
          form.append('question', input.trim() || 'Scan document');
          if (conversationId) form.append('conversationId', conversationId);
          setInput('');
        }
        reply = await apiFetch<Reply>('/api/v1/ai/assistant', {
          method: 'POST',
          body: upload
            ? form
            : JSON.stringify({
                question: q,
                topic: last?.reply.topic,
                history: buildHistory(),
                ...(conversationId ? { conversationId } : {}),
              }),
        });
      }
      if (upload && reply.intent !== 'scan') {
        throw new Error('This server could not read the attachment. Check the server version and retry.');
      }
      if (activeOutletId() === outlet && reply.conversationId) {
        setConversationId(reply.conversationId);
        if (reply.retentionNotice) setRetentionNotice(reply.retentionNotice);
        void loadConversations();
      }
    } catch (e) {
      reply = { answer: e instanceof Error ? e.message : 'Could not connect. Please retry.' };
    } finally {
      lock.current = false;
      setBusy(false);
    }
    if (activeOutletId() === outlet) update((t) => [...t.slice(-29), { q, reply }]);
  }

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      message('Copied');
    } catch {
      message('Select the text to copy manually.');
    }
  }

  const proposal = last?.reply.proposal;
  const actions = [
    ...prompts,
    ...(has('orders') ? [[Receipt, 'Last 3 invoices'] as const] : []),
    ...(has('kds') ? [[CookingPot, 'Late KOTs'] as const] : []),
    ...(has('online_orders') ? [[Receipt, 'Online orders status'] as const] : []),
    ...(has('bookings') ? [[Table, 'Bookings & waitlist'] as const] : []),
    ...(has('inventory') ? [[Receipt, 'Low stock'] as const, [Receipt, 'Supplier request'] as const] : []),
    ...(has('adstudio') ? [[Receipt, 'Active coupons & offers'] as const] : []),
    ...(has('loyalty') ? [[Receipt, 'Top VIP customers'] as const] : []),
    ...(has('staff') ? [[Receipt, 'Staff & pending tasks'] as const] : []),
  ];
  const engineLabel =
    last?.reply.provider === 'gemini'
      ? 'Gemini AI · Live POS tools'
      : last?.reply.provider === 'openai'
        ? 'OpenAI · Live POS tools'
        : last?.reply.provider === 'resto-local'
          ? 'Local fallback · Current outlet'
          : 'AI Copilot · Current outlet';

  return (
    <section
      aria-label="MyOwnResto AI"
      className={[
        'relative flex w-full overflow-hidden rounded-2xl border border-[#d7e2da] bg-white text-[#153d34] shadow-sm sm:rounded-3xl',
        fullHeight ? 'h-full min-h-[420px] flex-1' : 'min-h-[540px]',
      ].join(' ')}
      style={fullHeight ? undefined : { height: 'calc(100dvh - 150px)' }}
    >
      {/* Mobile backdrop */}
      {historyOpen && (
        <button
          type="button"
          aria-label="Close history backdrop"
          onClick={() => setHistoryOpen(false)}
          className="absolute inset-0 z-10 bg-slate-900/20 lg:hidden"
        />
      )}

      {/* History sidebar / drawer */}
      {historyOpen && (
        <aside
          aria-label="Chat history"
          className="absolute inset-y-0 left-0 z-20 flex w-[290px] max-w-[85%] shrink-0 flex-col border-r border-[#e0e8e2] bg-[#f6f9f7] shadow-xl lg:static lg:w-[300px] lg:shadow-none xl:w-[320px]"
        >
          <div className="flex items-center justify-between gap-2 border-b border-[#e2ebe4] px-4 py-3.5">
            <div className="min-w-0">
              <h4 className="text-sm font-semibold text-[#153d34]">Chat history</h4>
              <p className="text-[11px] text-slate-500">Last 30 days · Auto-compressed</p>
            </div>
            <button
              type="button"
              aria-label="Close history"
              onClick={() => setHistoryOpen(false)}
              className="rounded-lg p-1.5 text-slate-500 hover:bg-[#e6f1eb] hover:text-[#153d34]"
            >
              <X size={16} />
            </button>
          </div>

          <div className="px-3 pt-3">
            <button
              type="button"
              disabled={busy || loadingChat}
              onClick={startNewChat}
              className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#103c33] px-3 py-2.5 text-xs font-semibold text-white transition hover:bg-[#174f43] disabled:opacity-50"
            >
              <NotePencil size={16} />
              New chat
            </button>
          </div>

          <div className="mx-3 mt-3 rounded-xl border border-amber-200/80 bg-amber-50/90 px-3 py-2 text-[11px] leading-4 text-amber-900">
            <div className="mb-0.5 flex items-center gap-1.5 font-semibold">
              <Info size={13} weight="fill" className="shrink-0 text-amber-700" />
              30-Day Retention Policy
            </div>
            <p className="text-[11px] leading-4 text-amber-900/90">{retentionNotice}</p>
          </div>

          {historyError && (
            <p role="alert" className="mx-3 mt-2 rounded-lg bg-rose-50 px-2.5 py-1.5 text-xs text-rose-700">
              {historyError}
            </p>
          )}

          <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3">
            {loadingHistory && !conversations.length ? (
              <p className="px-2 py-3 text-xs text-slate-500">Loading history…</p>
            ) : !conversations.length ? (
              <div className="rounded-xl border border-dashed border-[#cfe0d5] px-3 py-6 text-center text-xs text-slate-500">
                No saved conversations in the last 30 days.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {conversations.map((c) => {
                  const active = c.id === conversationId;
                  const exp = expiryBadge(c.expiresAt);
                  return (
                    <li
                      key={c.id}
                      className={`group flex items-start gap-1 rounded-xl border px-2.5 py-2 transition ${
                        active
                          ? 'border-[#103c33] bg-[#e6f1eb] shadow-sm'
                          : 'border-transparent bg-white hover:border-[#cfe0d5] hover:bg-[#fbfdfb]'
                      }`}
                    >
                      <button
                        type="button"
                        disabled={loadingChat || busy}
                        onClick={() => void openConversation(c.id)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <p className="truncate text-[13px] font-semibold text-[#153d34]">{c.title}</p>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[10.5px] text-slate-500">
                          <span>{formatChatTime(c.updatedAt)}</span>
                          <span>· {c.messageCount} msg</span>
                          {c.compressed && (
                            <span className="rounded bg-[#dce9e1] px-1.5 py-px text-[9.5px] font-semibold text-[#103c33]">
                              Compressed
                            </span>
                          )}
                          <span className={exp.urgent ? 'font-semibold text-amber-700' : ''}>
                            {exp.label}
                          </span>
                        </div>
                      </button>
                      <button
                        type="button"
                        aria-label={`Delete conversation ${c.title}`}
                        title="Delete conversation"
                        disabled={busy || loadingChat}
                        onClick={() => void removeConversation(c.id)}
                        className="rounded-lg p-1 text-slate-400 opacity-70 transition hover:bg-rose-50 hover:text-rose-600 hover:opacity-100"
                      >
                        <Trash size={14} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </aside>
      )}

      {/* Main chat pane */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-white">
        <header className="flex shrink-0 items-center gap-3 border-b border-[#eaf0ec] px-4 py-3 sm:px-6">
          <span className="rounded-xl bg-[#103c33] p-2 text-[#ffda89] shadow-sm">
            <Sparkle size={20} weight="fill" />
          </span>
          <div className="min-w-0 flex-1">
            <h3 className="truncate text-base font-semibold leading-tight">MyOwnResto AI</h3>
            <p className="truncate text-xs text-slate-500">{engineLabel}</p>
          </div>
          <button
            type="button"
            disabled={busy || loadingChat}
            onClick={() => {
              const next = !historyOpen;
              setHistoryOpen(next);
              if (next) void loadConversations();
            }}
            aria-label="Chat history"
            aria-expanded={historyOpen}
            className={`flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-medium transition ${
              historyOpen
                ? 'border-[#103c33] bg-[#e9f3ec] text-[#103c33]'
                : 'border-[#d6e0d9] hover:bg-[#f3f7f4]'
            }`}
          >
            <ClockCounterClockwise size={17} />
            <span className="hidden sm:inline">History</span>
            {conversations.length > 0 && (
              <span className="rounded-full bg-[#103c33] px-1.5 py-0.5 text-[10px] font-semibold text-white">
                {conversations.length}
              </span>
            )}
          </button>
          <button
            type="button"
            disabled={busy || loadingChat}
            onClick={startNewChat}
            aria-label="New chat"
            className="flex items-center gap-1.5 rounded-full border border-[#d6e0d9] px-3 py-1.5 text-sm font-medium transition hover:bg-[#f3f7f4]"
          >
            <NotePencil size={17} />
            <span className="hidden sm:inline">New chat</span>
          </button>
        </header>

        <div ref={list} className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-8 lg:px-12" aria-live="polite">
          {loadingChat && (
            <p className="mx-auto mb-4 max-w-4xl animate-pulse text-sm text-slate-500">
              Loading saved conversation…
            </p>
          )}
          {!last && !loadingChat && (
            <div className="mx-auto flex h-full max-w-3xl flex-col justify-center py-4">
              <div className="mb-3 inline-flex w-fit items-center gap-1.5 rounded-full bg-[#edf5f0] px-3 py-1 text-xs font-semibold text-[#103c33]">
                <Sparkle size={14} weight="fill" />
                Live Restaurant &amp; Hotel Copilot
              </div>
              <h2 className="text-3xl font-bold tracking-tight text-[#103c33] sm:text-4xl">
                How can I help today?
              </h2>
              <p className="mb-5 mt-2 text-sm text-slate-600 sm:text-base">
                ગુજરાતી · English · Roman Gujarati · Hindi — ask anything about sales, tables, kitchen KOTs, stock, menu, bookings, or draft a table order.
              </p>

              <div className="mb-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                {actions.slice(0, 6).map(([Icon, label]) => (
                  <button
                    key={label}
                    type="button"
                    disabled={busy}
                    className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#e3ebe5] bg-[#f6faf7] px-4 py-3 text-left text-sm font-semibold text-[#153d34] transition hover:border-[#103c33]/40 hover:bg-[#eaf4ee]"
                    onClick={() => void send(label)}
                  >
                    <Icon size={20} className="shrink-0 text-[#103c33]" />
                    <span>{label}</span>
                  </button>
                ))}
                {has('pos') && canCreateOrder && (
                  <button
                    type="button"
                    disabled={busy}
                    className="flex min-h-14 items-center gap-3 rounded-2xl border border-[#103c33]/20 bg-[#103c33] px-4 py-3 text-left text-sm font-semibold text-white transition hover:bg-[#174f43] sm:col-span-2 lg:col-span-3"
                    onClick={() => void send('Order example')}
                  >
                    <Receipt size={20} className="shrink-0 text-[#ffda89]" />
                    <span>Draft POS order &amp; send KOT directly to kitchen</span>
                  </button>
                )}
              </div>

              <div className="mb-4 flex items-start gap-2 rounded-xl border border-amber-200/80 bg-amber-50/70 px-3.5 py-2.5 text-xs leading-5 text-amber-900">
                <Info size={15} weight="fill" className="mt-0.5 shrink-0 text-amber-700" />
                <span>
                  <strong>30-Day Chat Retention:</strong> {retentionNotice}
                </span>
              </div>

              <details className="mb-3 text-sm">
                <summary className="cursor-pointer py-1.5 font-medium text-slate-600 hover:text-[#103c33]">
                  More hotel tools and examples
                </summary>
                <div className="mt-2 flex flex-wrap gap-2">
                  {actions.slice(6).map(([, q]) => (
                    <button
                      type="button"
                      disabled={busy}
                      key={q}
                      className="app-secondary"
                      onClick={() => void send(q)}
                    >
                      {q}
                    </button>
                  ))}
                  {has('pos') && (
                    <button type="button" disabled={busy} className="app-secondary" onClick={() => void send('Order example')}>
                      Draft from menu
                    </button>
                  )}
                  {has('inventory') && (
                    <button type="button" disabled={busy} className="app-secondary" onClick={() => void send('Recipe example')}>
                      Saved recipes
                    </button>
                  )}
                  {has('staff') && (
                    <button
                      type="button"
                      className="app-secondary"
                      onClick={() => setInput('Draft closing checklist for staff')}
                    >
                      Draft staff checklist
                    </button>
                  )}
                  {editMenu && (
                    <p className="w-full pt-1 text-xs text-slate-500">
                      Tip: Ask naturally, e.g. “Paneer Tikka bandh kari do” or “T3 par 2 Masala Dosa order banavo”.
                    </p>
                  )}
                </div>
              </details>

              <label className="flex w-fit cursor-pointer items-center gap-2 text-xs text-slate-600">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={daily}
                  onChange={(e) => {
                    try {
                      localStorage.setItem(key, e.target.checked ? 'yes' : 'no');
                      setDaily(e.target.checked);
                    } catch {
                      message('Browser storage unavailable.');
                    }
                  }}
                />
                Daily shift briefing on first AI visit
              </label>
            </div>
          )}

          {turns.map(({ q, reply }, i) => {
            const isLatest = i === turns.length - 1;
            const showOrderDraft = Boolean(
              reply.orderDraft &&
                !reply.confirmedOrder &&
                !reply.draftCancelled &&
                canCreateOrder &&
                has('pos') &&
                outlet === reply.orderDraft.outletId &&
                isLatest,
            );
            const usedLabels = (reply.toolsUsed ?? []).map(
              (t) => TOOL_LABELS[t] || t.replace(/_/g, ' '),
            );
            return (
              <article key={i} className="mx-auto mb-7 max-w-4xl text-[15px] leading-7 [overflow-wrap:anywhere]">
                <div className="mb-4 ml-auto w-fit max-w-[82%] rounded-2xl rounded-tr-sm bg-[#e7f2eb] px-4 py-2.5 text-sm font-medium text-[#103c33] sm:text-[15px]">
                  {q}
                </div>
                <div className="flex gap-3.5">
                  <span className="mt-1 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#edf5f0] text-[#103c33]">
                    <Sparkle size={17} weight="fill" />
                  </span>
                  <div className="min-w-0 flex-1">
                    {usedLabels.length > 0 && (
                      <p className="mb-1.5 inline-flex items-center gap-1.5 rounded-full bg-[#f0f6f2] px-2.5 py-0.5 text-[11px] font-medium text-emerald-900">
                        Checked live: {usedLabels.join(', ')}
                      </p>
                    )}
                    {reply.confirmedOrder ? (
                      <AssistantConfirmedOrder
                        result={reply.confirmedOrder}
                        canOpenPos={has('pos')}
                        canOpenKds={has('kds')}
                        canOpenOrders={has('orders')}
                      />
                    ) : showOrderDraft && reply.orderDraft ? (
                      <div className="space-y-3">
                        {reply.answer && !reply.answer.startsWith('DRAFT ·') && (
                          <p className="whitespace-pre-wrap">{reply.answer}</p>
                        )}
                        <AssistantOrderDraft
                          draft={reply.orderDraft}
                          conversationId={reply.conversationId ?? conversationId}
                          messageId={reply.assistantMessageId}
                          busyExternal={busy}
                          canOpenPos={has('pos')}
                          canOpenKds={has('kds')}
                          canOpenOrders={has('orders')}
                          onCopy={(text) => void copyText(text)}
                          onCancel={() =>
                            update((t) =>
                              t.map((v, n) =>
                                n === i
                                  ? {
                                      q,
                                      reply: {
                                        ...reply,
                                        draftCancelled: true,
                                        draft: false,
                                        answer: 'Order draft cancelled. Nothing created.',
                                      },
                                    }
                                  : v,
                              ),
                            )
                          }
                          onConfirmed={(result) => {
                            message(
                              result.mode === 'appended'
                                ? 'Added to running order & KOT sent.'
                                : 'Order created & KOT sent.',
                            );
                            update((t) =>
                              t.map((v, n) =>
                                n === i
                                  ? {
                                      q,
                                      reply: {
                                        ...reply,
                                        confirmedOrder: result,
                                        draft: false,
                                        answer: result.answer,
                                      },
                                    }
                                  : v,
                              ),
                            );
                          }}
                        />
                      </div>
                    ) : reply.draft && isLatest && (!reply.provider || reply.provider === 'resto-local') ? (
                      <textarea
                        aria-label="Edit draft"
                        className="w-full rounded-xl border border-[#cddbd4] p-3 text-sm"
                        rows={6}
                        value={reply.answer}
                        onChange={(e) =>
                          update((t) =>
                            t.map((v, n) =>
                              n === i ? { q, reply: { ...reply, answer: e.target.value } } : v,
                            ),
                          )
                        }
                      />
                    ) : (
                      <p className="whitespace-pre-wrap text-[#1d342e]">{reply.answer}</p>
                    )}
                    {reply.invoices?.map((b) => (
                      <AssistantBill key={b.id} bill={b} />
                    ))}
                    {reply.suggestions && reply.suggestions.length > 0 && isLatest && !busy && (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {reply.suggestions.map((s) => {
                          const editable = /^(Order |Recipe |Task )/i.test(s);
                          return (
                            <button
                              type="button"
                              key={s}
                              disabled={busy}
                              className="rounded-full border border-[#cfe0d5] bg-[#f6faf7] px-3.5 py-1.5 text-xs font-medium text-[#153d34] transition hover:border-[#103c33] hover:bg-[#e9f3ec]"
                              onClick={() => (editable ? setInput(s) : void send(s))}
                            >
                              {editable ? `${s} · edit` : s}
                            </button>
                          );
                        })}
                      </div>
                    )}
                    {!showOrderDraft && !reply.confirmedOrder && (
                      <button
                        type="button"
                        className="mt-2.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-slate-500 transition hover:bg-[#f2f6f3] hover:text-[#153d34]"
                        onClick={() => void copyText(reply.answer)}
                      >
                        <Copy size={14} />
                        Copy{reply.draft ? ' draft' : ''}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}

          {proposal && editMenu && !busy && (
            <div className="mx-auto mb-6 flex max-w-4xl gap-2 pl-12">
              <button className="app-primary" onClick={() => void send('Confirm · ' + proposal.name, undefined, proposal)}>
                {proposal.isAvailable ? 'Enable item' : 'Disable item'}
              </button>
              <button
                className="app-secondary"
                onClick={() =>
                  update((t) => [...t.slice(0, -1), { q: last!.q, reply: { answer: 'Cancelled. No changes made.' } }])
                }
              >
                Cancel
              </button>
            </div>
          )}
          {busy && (
            <div className="mx-auto flex max-w-4xl items-center gap-3 pl-12 text-sm text-slate-500">
              <span className="h-2 w-2 animate-ping rounded-full bg-emerald-600" />
              <span className="animate-pulse">Thinking &amp; checking live POS…</span>
            </div>
          )}
        </div>

        <footer className="shrink-0 border-t border-[#eef2ef] bg-white px-4 pb-3 pt-3 sm:px-8 lg:px-12">
          <div className="mx-auto w-full max-w-4xl">
            {notice && (
              <div role="status" className="mb-2 rounded-lg bg-[#edf5f0] px-3 py-1.5 text-xs font-medium text-[#153d34]">
                {notice}
              </div>
            )}
            {last?.reply.topic && !busy && (
              <div className="mb-2 flex flex-wrap gap-2">
                {['Today', 'Yesterday', 'Last 7 days'].map((q) => (
                  <button
                    key={q}
                    type="button"
                    className="rounded-full border border-[#d6e0d9] px-3 py-1 text-xs font-medium hover:bg-[#f3f7f4]"
                    onClick={() => void send(q)}
                  >
                    {q}
                  </button>
                ))}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void send(input.trim());
              }}
              className="flex items-center gap-2.5 rounded-full border border-[#c7d6ce] bg-[#fafcfb] px-2.5 py-2 shadow-sm transition focus-within:border-[#103c33] focus-within:bg-white focus-within:ring-2 focus-within:ring-[#103c33]/10"
            >
              <input
                type="file"
                ref={file}
                hidden
                accept="image/png,image/jpeg,application/pdf"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void send(input.trim() ? `${f.name} · ${input.trim()}` : f.name, f);
                }}
              />
              <button
                disabled={busy}
                aria-label="Scan PDF or image"
                title="Scan PDF or image"
                type="button"
                className="rounded-full bg-[#edf2ef] p-2 text-[#153d34] transition hover:bg-[#dfebe4]"
                onClick={() => file.current?.click()}
              >
                <Plus size={19} />
              </button>
              <input
                aria-label="Ask MyOwnResto AI"
                className="min-w-0 flex-1 bg-transparent px-1 text-[15px] outline-none placeholder:text-slate-400"
                maxLength={500}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder="Ask anything — e.g. T3 par 2 dosa order banavo, sales report, low stock…"
              />
              <button
                disabled={busy || !input.trim()}
                type="submit"
                aria-label="Ask"
                className="rounded-full bg-[#103c33] p-2.5 text-white transition hover:bg-[#174f43] disabled:opacity-40"
              >
                <ArrowUp size={19} />
              </button>
            </form>
            <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-center text-[11px] text-slate-500">
              <span className="inline-flex items-center gap-1">
                <Paperclip size={13} />
                PDF / JPEG / PNG · 8 MB
              </span>
              <span>·</span>
              <span>Chats are automatically compressed &amp; permanently deleted after 30 days (1 month)</span>
            </p>
          </div>
        </footer>
      </div>
    </section>
  );
}
