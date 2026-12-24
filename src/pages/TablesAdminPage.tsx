import { PageMark } from '../components/ui/PageMark';
import { Armchair, Minus, SquaresFour, Plus, Trash, X } from '@phosphor-icons/react';
import { TableDiagram, seatCount } from '../components/TableDiagram';
import React, { useEffect, useState, useRef } from 'react';
import { apiAction, apiFetch, getSessionUser, activeOutletId } from '../api/client';
import { FieldLabel } from '../components/FormField';
import { saveTableCache } from '../services/offline/localMenuRepository';
import { confirmAction } from '../utils/sweetAlert';
import type { AreaInfo, TableInfo } from '../types/pos';

export function TablesAdminPage() {
  const canManage=getSessionUser()?.permissions.includes('manage_outlets');
  const [editor, setEditor] = useState<'table' | 'area' | null>(null);
  const [filter, setFilter] = useState('');
  const [ready, setReady] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (editor) {
      if (!el.open) el.showModal();
      el.querySelector('input')?.focus();
    } else {
      el.close();
    }
  }, [editor]);
  const [areas, setAreas] = useState<AreaInfo[]>([]);
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [areaName, setAreaName] = useState('');
  const [tableForm, setTableForm] = useState({
    areaId: '',
    code: '',
    name: '',
    capacity: '4',
  });
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const outletId = activeOutletId() || 'default-outlet';

  const load = async () => {
    try {
      setErr(null);
      const data = await apiFetch<{ areas: AreaInfo[]; tables: TableInfo[] }>(
        `/api/v1/tables?outletId=${encodeURIComponent(outletId)}`,
      );
      const nextAreas = data.areas || [];
      const nextTables = data.tables || [];
      setAreas(nextAreas);
      setTables(nextTables);
      setTableForm(f => nextAreas.some(a => a.id === f.areaId)
        ? f : { ...f, areaId: nextAreas[0]?.id ?? '' });
      setFilter(current => nextAreas.some(a => a.id === current) ? current : '');
      await saveTableCache(outletId, nextAreas, nextTables).catch(() => undefined);
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Failed to load floor areas & tables');
    }
  };

  useEffect(() => {
    void load().finally(() => setReady(true));
  }, [outletId]);

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!areaName.trim() || loading) return;
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const created = await apiFetch<AreaInfo>('/api/v1/tables/areas', {
        method: 'POST',
        body: JSON.stringify({ name: areaName.trim(), outletId }),
      });
      setAreaName('');
      setTableForm((f) => ({ ...f, areaId: created.id }));
      setMsg(`Floor area "${created.name}" added`);
      await load();
      setEditor('table');
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not add floor area');
    } finally {
      setLoading(false);
    }
  };

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading || !validSeats || !tableForm.code.trim() || !tableForm.name.trim()) return;
    setLoading(true);
    setErr(null);
    setMsg(null);
    try {
      const code = tableForm.code.trim();
      const name = tableForm.name.trim();
      await apiAction('/api/v1/tables', {
        method: 'POST',
        body: JSON.stringify({
          areaId: tableForm.areaId,
          code,
          name,
          capacity,
          outletId,
        }),
      });
      setTableForm((f) => ({ ...f, code: '', name: '' }));
      setEditor(null);
      setFilter(current => current ? tableForm.areaId : '');
      setMsg(`Table "${name}" added — now available in Billing POS`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not add table');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTable = async (t: TableInfo) => {
    const ok = await confirmAction({
      title: `Delete ${t.name} (${t.code})?`,
      text: 'This table will be removed from your floor plan.',
      confirmText: 'Delete Table',
    });
    if (!ok) return;
    setErr(null);
    setMsg(null);
    try {
      await apiAction(`/api/v1/tables/${t.id}`, { method: 'DELETE' });
      setMsg(`Table "${t.name}" deleted`);
      await load();
    } catch (e) {
      setErr(e instanceof Error ? e.message : 'Could not delete table');
    }
  };

  const capacity = Number(tableForm.capacity);
  const validSeats = Number.isInteger(capacity) && capacity >= 1 && capacity <= 30;
  const changeSeats = (n: number) => setTableForm(f => ({ ...f, capacity: String(Math.min(30, Math.max(1, n))) }));
  const openEditor = (mode: 'area' | 'table', areaId?: string) => {
    setErr(null);
    setMsg(null);
    if (areaId) setTableForm(f => ({ ...f, areaId }));
    setEditor(mode);
  };

  const visibleTables = filter ? tables.filter(t => t.areaId === filter) : tables;
  const available = visibleTables.filter(t => t.status === 'free').length;
  const totalSeats = (list: TableInfo[]) => list.reduce((sum, t) => sum + t.capacity, 0);
  const notice = (err || msg) && (
    <div className="floor-notice" role={err ? 'alert' : 'status'}>
      {err || msg}
      <button type="button" aria-label="Dismiss" onClick={() => { setErr(null); setMsg(null); }}><X /></button>
    </div>
  );

  return (
    <div className="floor-page">
      <header className="page-heading">
        <div><PageMark /><h2>Tables &amp; floor</h2>
          <p>{areas.length} {areas.length === 1 ? 'area' : 'areas'} · {tables.length} {tables.length === 1 ? 'table' : 'tables'} · {seatCount(totalSeats(tables))}</p>
        </div>
        <div className="page-actions">
          {canManage && <button onClick={() => openEditor('area')}><SquaresFour />Add area</button>}
          {canManage && <button className="emphasis" disabled={!areas.length} onClick={() => openEditor('table', filter || undefined)}><Plus />Add table</button>}
        </div>
      </header>
      {!editor && notice}
      {areas.length > 0 && (
        <div className="floor-tools">
          <nav aria-label="Filter floor area">
            <button aria-pressed={!filter} onClick={() => setFilter('')}>All areas</button>
            {areas.map(area => <button key={area.id} aria-pressed={filter === area.id}
              onClick={() => setFilter(area.id)}>{area.name}</button>)}
          </nav>
          <div className="floor-key"><span>{available} free</span><span>{visibleTables.length - available} unavailable</span></div>
        </div>
      )}
      {!areas.length && !err && (
        <div className="floor-empty">
          <SquaresFour size={36} />
          {ready ? <>
            <h3>Start your floor plan</h3>
            <p>Create a dining area to start adding tables.</p>
            {canManage && <button className="app-primary" onClick={() => openEditor('area')}><Plus />Add first area</button>}
          </> : <p>Loading floor plan…</p>}
        </div>
      )}
      {areas.filter(area => !filter || filter === area.id).map(area => {
        const list = tables.filter(t => t.areaId === area.id);
        return (
          <section className="floor-room" key={area.id}>
            <header>
              <SquaresFour size={19} weight="duotone" />
              <h3>{area.name}</h3>
              <span>{list.length} {list.length === 1 ? 'table' : 'tables'} · {seatCount(totalSeats(list))}</span>
              {canManage && <button onClick={() => openEditor('table', area.id)} aria-label={`Add table to ${area.name}`}><Plus size={15} />Add table</button>}
            </header>
            {list.length === 0 ? <p>No tables in this area yet.</p> : (
              <div className="room-tables">
                {list.map(t => (
                  <figure key={t.id}>
                    <TableDiagram {...t} />
                    <figcaption>
                      <strong title={t.name}>{t.name}</strong>
                      <span><Armchair size={14} />{seatCount(t.capacity)}</span>
                      {canManage && t.status === 'free' && (
                        <button title="Delete table" aria-label={`Delete ${t.name} (${t.code})`} onClick={() => handleDeleteTable(t)}>
                          <Trash size={15} />
                        </button>
                      )}
                    </figcaption>
                  </figure>
                ))}
              </div>
            )}
          </section>
        );
      })}

      <dialog ref={dialog} className="floor-dialog" aria-labelledby="floor-title"
        onCancel={e => { e.preventDefault(); if (!loading) setEditor(null); }}
        onClick={e => { if (e.target === e.currentTarget && !loading) setEditor(null); }}>
        {canManage && editor && (
          <form key={editor} onSubmit={editor === 'area' ? handleCreateArea : handleCreateTable}>
            <header>
              <div>
                <h3 id="floor-title">{editor === 'area' ? 'Add floor area' : 'Add dining table'}</h3>
                <p>{editor === 'area' ? 'Group tables by dining section.' : 'Choose a location and set the number of seats.'}</p>
              </div>
              <button type="button" disabled={loading} aria-label="Close" onClick={() => setEditor(null)}><X size={19} /></button>
            </header>
            {notice}
            <div className={`floor-preview preview-${editor}`}>
              {editor === 'area' ? (
                <div className="preview-layout" aria-hidden="true">
                  <TableDiagram code="T1" capacity={4} /><TableDiagram code="T2" capacity={2} />
                  <TableDiagram code="T3" capacity={6} />
                </div>
              ) : validSeats ? (
                <TableDiagram code={tableForm.code.trim() || 'T1'} capacity={capacity} label={seatCount(capacity)} />
              ) : <Armchair size={34} />}
              <strong>{editor === 'area' ? areaName.trim() || 'New area' : tableForm.name.trim() || 'New table'}</strong>
            </div>
            {editor === 'area' ? (
              <FieldLabel label="Area name" required>
                <input required value={areaName} onChange={e => setAreaName(e.target.value)} placeholder="e.g. Main dining, Terrace, AC hall" />
              </FieldLabel>
            ) : (
              <>
                <FieldLabel label="Floor area" required>
                  <select required value={tableForm.areaId} onChange={e => setTableForm({ ...tableForm, areaId: e.target.value })}>
                    {areas.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                  </select>
                </FieldLabel>
                <div className="table-fields">
                  <FieldLabel label="Table name" required>
                    <input required value={tableForm.name} onChange={e => setTableForm({ ...tableForm, name: e.target.value })} placeholder="e.g. Table 1" />
                  </FieldLabel>
                  <FieldLabel label="Table code" required>
                    <input required value={tableForm.code} onChange={e => setTableForm({ ...tableForm, code: e.target.value })} placeholder="e.g. T1" />
                  </FieldLabel>
                </div>
                <fieldset>
                  <legend>Seats <span>1–30</span></legend>
                  <div className="seat-options">
                    {[2, 4, 5, 6, 8].map(n => <button type="button" key={n} aria-pressed={capacity === n}
                      onClick={() => changeSeats(n)}>{n}</button>)}
                    <div>
                      <button type="button" aria-label="Remove seat" disabled={capacity <= 1} onClick={() => changeSeats(capacity - 1)}><Minus /></button>
                      <input aria-label="Seats" required type="number" min={1} max={30} value={tableForm.capacity}
                        onChange={e => setTableForm({ ...tableForm, capacity: e.target.value })} />
                      <button type="button" aria-label="Add seat" disabled={capacity >= 30} onClick={() => changeSeats(capacity + 1)}><Plus /></button>
                    </div>
                  </div>
                </fieldset>
              </>
            )}
            <footer className="page-actions">
              <button type="button" disabled={loading} onClick={() => setEditor(null)}>Cancel</button>
              <button type="submit" className="emphasis" disabled={loading || (editor === 'area' ? !areaName.trim()
                : !tableForm.areaId || !tableForm.code.trim() || !tableForm.name.trim() || !validSeats)}>
                <Plus />{loading ? 'Saving…' : editor === 'area' ? 'Create area' : 'Add table'}
              </button>
            </footer>
          </form>
        )}
      </dialog>
    </div>
  );
}
