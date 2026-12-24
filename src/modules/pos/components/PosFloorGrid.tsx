import { TableDiagram, seatCount } from '../../../components/TableDiagram';
import { GitMerge, Users } from '@phosphor-icons/react';
import { motion } from 'motion/react';
import { useState } from 'react';
import { formatRupees } from '../../../api/client';
import type { AreaInfo, TableInfo } from '../../../types/pos';

interface PosFloorGridProps {
  areas: AreaInfo[];
  tables: TableInfo[];
  selectedArea: string;
  selectedTableId: string;
  guestCount: number;
  onSelectArea: (areaId: string) => void;
  /** An empty id clears the current table selection. */
  onSelectTable: (tableId: string) => void;
  onChangeGuestCount: (count: number) => void;
  onMergeTables?: (sourceTableId: string, targetTableId: string) => Promise<void>;
}

export function PosFloorGrid({
  areas,
  tables,
  selectedArea,
  selectedTableId,
  guestCount,
  onSelectArea,
  onSelectTable,
  onChangeGuestCount,
  onMergeTables,
}: PosFloorGridProps) {
  const [mergeSource, setMergeSource] = useState('');
  const [mergeTarget, setMergeTarget] = useState('');
  const [merging, setMerging] = useState(false);
  const visibleTables = tables.filter(
    (t) => selectedArea === 'all' || t.areaId === selectedArea,
  );
  const areaNameMap = new Map(areas.map((a) => [a.id, a.name]));

  return (
    <div className="flex h-full flex-col space-y-4">
      <p className="rounded-xl bg-blue-50 px-4 py-3 text-sm text-blue-900">
        Open an available or checked-in table to start an order. Check in reserved guests in Waitlist & bookings.
      </p>
      <div className="floor-picker-tools flex flex-wrap items-center justify-between gap-2 border-b border-[#DDE5DF] pb-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => onSelectArea('all')}
            className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
              selectedArea === 'all'
                ? 'bg-[#27614E] text-white hover:bg-[#163C34]'
                : 'bg-[#F5F7F4] text-[#455850] hover:bg-[#E5F0E9] hover:text-[#27614E]'
            }`}
          >
            All areas ({tables.length})
          </button>
          {areas.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => onSelectArea(a.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all ${
                selectedArea === a.id
                  ? 'bg-[#27614E] text-white hover:bg-[#163C34]'
                  : 'bg-[#F5F7F4] text-[#455850] hover:bg-[#E5F0E9] hover:text-[#27614E]'
              }`}
            >
              {a.name}
            </button>
          ))}
        </div>

        <label className="flex items-center gap-2 rounded-xl border border-[#DDE5DF] bg-[#F5F7F4] px-3 py-1.5 text-xs font-medium text-[#455850]">
          <Users className="h-3.5 w-3.5 stroke-[1.75] text-[#27614E]" />
          <span>Guests</span>
          <input
            type="number"
            min={1}
            max={20}
            value={guestCount}
            onChange={(e) => onChangeGuestCount(Math.max(1, Number(e.target.value) || 1))}
            className="num w-12 rounded-lg border border-[#DDE5DF] bg-white px-1.5 py-0.5 text-center text-xs font-semibold text-[#1C2C26]"
          />
        </label>
      </div>

      {visibleTables.length === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-2xl border border-dashed border-[#DDE5DF] bg-[#F5F7F4] py-12 text-xs text-[#64736B]">
          No dining tables configured for this area.
        </div>
      ) : (
        <div className="floor-plan">
          {visibleTables.map((tbl) => {
            const isSelected = selectedTableId === tbl.id;
            const statusLabel =
              tbl.status === 'seated' ? 'Checked in' : tbl.status === 'reserved' ? 'Reserved' : tbl.status === 'free'
                ? 'Available'
                : tbl.status === 'running'
                ? 'Occupied'
                : tbl.status === 'billed'
                ? 'Billed'
                : tbl.status;
            return (
              <motion.button
                whileHover={{ y: -2 }}
                whileTap={{ scale: 0.98 }}
                key={tbl.id}
                disabled={tbl.status === 'reserved' && !tbl.activeOrderId}
                type="button"
                onClick={() => onSelectTable(tbl.id)}
                className={`flex min-w-0 flex-col rounded-2xl border p-3.5 text-left transition-all duration-150 ${
                  isSelected
                    ? 'border-[#27614E] bg-[#E5F0E9] ring-2 ring-[#27614E]/25 shadow-[0_8px_20px_-6px_rgba(39,97,78,0.18)]'
                    : tbl.status !== 'free'
                    ? 'border-amber-200 bg-amber-50/40 hover:border-amber-300'
                    : 'border-[#DDE5DF] bg-white hover:border-emerald-300 hover:shadow-[0_6px_18px_-6px_rgba(39,97,78,0.12)]'
                }`}
              >
                <TableDiagram {...tbl}
                  label={tbl.activeOrder?.cancellationStatus === 'pending_approval' ? 'Cancel req' : statusLabel} />
                <div className="mt-1 w-full text-center text-xs font-semibold">
                  {tbl.name}
                  {tbl.areaId && <div className="text-[11px] font-normal text-[#64736B]">{areaNameMap.get(tbl.areaId)}</div>}
                </div>

                {tbl.activeOrder && (
                  <div className="mt-2.5 w-full space-y-1 rounded-xl border border-[#E5E7EB] bg-white/90 px-2.5 py-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-1">
                      <span className="font-mono font-bold text-[#111827]">
                        {tbl.activeOrder.orderNumber}
                      </span>
                      <span className="num font-bold text-[#27614E]">
                        {formatRupees(tbl.activeOrder.totalPaise)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#4B5563]">
                      <span>
                        {tbl.activeOrder.itemCount} item{tbl.activeOrder.itemCount === 1 ? '' : 's'}
                        {tbl.activeOrder.unsentKotCount > 0 && (
                          <strong className="ml-1 text-[#27614E]">
                            (+{tbl.activeOrder.unsentKotCount} new)
                          </strong>
                        )}
                      </span>
                      {tbl.activeOrder.kots && tbl.activeOrder.kots[0] && (
                        <span className="rounded bg-[#E5F0E9] px-1.5 py-0.5 font-semibold capitalize text-[#27614E]">
                          KDS: {tbl.activeOrder.kots[0].status}
                        </span>
                      )}
                    </div>
                    {tbl.activeOrder.lastEditedByName && (
                      <div className="truncate text-[10px] text-[#6B7280]">
                        Last edit: {tbl.activeOrder.lastEditedByName}
                      </div>
                    )}
                  </div>
                )}

                <div className="mt-auto flex flex-wrap items-center justify-between gap-1 pt-3 text-[11px] text-[#64736B]">
                  <span className="inline-flex items-center gap-1">
                    <Users className="h-3 w-3 stroke-[1.75]" /> {seatCount(tbl.capacity)}
                  </span>
                  {tbl.mergedIntoTableId ? (
                    <span className="font-medium text-violet-700">Merged</span>
                  ) : tbl.activeOrderId ? (
                    <span className="font-semibold text-[#27614E]">
                      {isSelected ? 'Editing order' : 'Open & Edit →'}
                    </span>
                  ) : (
                    <span className="font-semibold text-[#27614E]">
                      {isSelected ? 'Selected · Click to clear' : 'Select →'}
                    </span>
                  )}
                </div>
              </motion.button>
            );
          })}
        </div>
      )}

      {onMergeTables && tables.length >= 2 && (
        <div className="mt-auto flex flex-wrap items-center gap-2 rounded-xl border border-[#DDE5DF] bg-[#F5F7F4] p-2.5 text-xs">
          <span className="inline-flex items-center gap-1 font-semibold text-[#455850]">
            <GitMerge className="h-3.5 w-3.5 text-[#27614E]" /> Merge Tables:
          </span>
          <select
            value={mergeSource}
            onChange={(e) => setMergeSource(e.target.value)}
            className="rounded-lg border border-[#DDE5DF] bg-white px-2 py-1 text-xs"
          >
            <option value="">Source table...</option>
            {tables
              .filter((t) => !t.mergedIntoTableId && t.status !== 'billed')
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} ({t.name})
                </option>
              ))}
          </select>
          <span className="text-[#8C85A3]">→</span>
          <select
            value={mergeTarget}
            onChange={(e) => setMergeTarget(e.target.value)}
            className="rounded-lg border border-[#DDE5DF] bg-white px-2 py-1 text-xs"
          >
            <option value="">Target table...</option>
            {tables
              .filter((t) => t.id !== mergeSource && !t.mergedIntoTableId && t.status !== 'billed')
              .map((t) => (
                <option key={t.id} value={t.id}>
                  {t.code} ({t.name})
                </option>
              ))}
          </select>
          <button
            type="button"
            disabled={!mergeSource || !mergeTarget || mergeSource === mergeTarget || merging}
            onClick={async () => {
              setMerging(true);
              try {
                await onMergeTables(mergeSource, mergeTarget);
                setMergeSource('');
                setMergeTarget('');
              } finally {
                setMerging(false);
              }
            }}
            className="rounded-lg bg-[#27614E] px-3 py-1 font-semibold text-white disabled:opacity-45"
          >
            {merging ? 'Merging...' : 'Merge'}
          </button>
        </div>
      )}
    </div>
  );
}
