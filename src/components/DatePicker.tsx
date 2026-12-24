import { CalendarBlank, CaretLeft, CaretRight, X } from '@phosphor-icons/react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { dayAt, localDay, moveMonth } from '../utils/calendar';
import './date-picker.css';

const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const weekdays = ['Su','Mo','Tu','We','Th','Fr','Sa'];

type Props = {
  label: string;
  value?: string;
  onChange: (day: string) => void;
  max?: string;
  required?: boolean;
  compact?: boolean;
};

export function DatePicker({ compact, ...props }: Props) {
  const { label, value } = props;
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const [year, month, day] = (value || '').split('-');
  const display = value && months[Number(month) - 1] ? day + ' ' + months[Number(month) - 1].slice(0, 3) + ' ' + year : label;

  return <>
    <button ref={trigger} type="button" className={compact ? 'date-trigger compact' : 'date-trigger'}
      aria-label={value ? label + ', ' + display : label} aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)}>
      <CalendarBlank size={18} weight="duotone" aria-hidden />
      <span>{display}</span>
    </button>
    {open && createPortal(<CalendarDialog {...props} close={() => {
      setOpen(false);
      trigger.current?.focus({ preventScroll: true });
    }} />, document.body)}
  </>;
}

function CalendarDialog({ label, value, max, required, onChange, close }: Props & { close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const today = localDay();
  const limit = max || '9999-12-31';
  const [cursor, setCursor] = useState(() => new Date((value || (today > limit ? limit : today)) + 'T12:00:00'));
  const year = cursor.getFullYear();
  const month = cursor.getMonth();
  const offset = dayAt(year, month, 1).getDay();
  const count = dayAt(year, month + 1, 0).getDate();
  const focusDay = useRef(true);
  const lastYear = Number(limit.slice(0, 4));

  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    focusDay.current = true;
    return () => node.close();
  }, []);

  useEffect(() => {
    if (focusDay.current) dialog.current?.querySelector<HTMLButtonElement>('[data-day][tabindex="0"]')?.focus();
    focusDay.current = false;
  }, [cursor]);

  function navigate(next: Date, focus = false) {
    if (next.getFullYear() < 1 || next.getFullYear() > 9999) return;
    focusDay.current = focus;
    setCursor(localDay(next) > limit ? new Date(limit + 'T12:00:00') : next);
  }
  function choose(day: string) {
    dialog.current?.close();
    close();
    onChange(day);
  }
  const moves: Record<string, number> = {
    ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7,
    Home: -cursor.getDay(), End: 6 - cursor.getDay(),
  };
  return <dialog ref={dialog} className="date-dialog" aria-label={label}
    onCancel={close} onClick={event => {
      event.stopPropagation();
      if (event.target === dialog.current) close();
    }} onKeyDown={event => event.stopPropagation()}>
    <div className="date-body">
      <header>
        <CalendarBlank size={20} weight="duotone" />
        <strong>{label}</strong>
        <button type="button" aria-label="Close calendar" onClick={close}><X size={17} /></button>
      </header>
      <div className="date-nav">
        <button type="button" aria-label="Previous month" disabled={year === 1 && month === 0}
          onClick={() => navigate(moveMonth(cursor, -1))}><CaretLeft /></button>
        <select aria-label="Month" value={month} onChange={e => navigate(moveMonth(cursor, Number(e.target.value) - month))}>
          {months.map((name, i) => <option key={name} value={i}
            disabled={localDay(dayAt(year, i, 1)) > limit}>{name}</option>)}
        </select>
        <select aria-label="Year" value={year} onChange={e => navigate(moveMonth(cursor, 12 * (Number(e.target.value) - year)))}>
          {Array.from({ length: Math.min(lastYear, year + 25) - Math.max(1, year - 120) + 1 }, (_, i) => {
            const y = Math.min(lastYear, year + 25) - i;
            return <option key={y}>{y}</option>;
          })}
        </select>
        <button type="button" aria-label="Next month" disabled={localDay(cursor).slice(0, 7) >= limit.slice(0, 7)}
          onClick={() => navigate(moveMonth(cursor, 1))}><CaretRight /></button>
      </div>
      <div className="date-days" onKeyDown={e => {
        if (e.key in moves) navigate(dayAt(year, month, cursor.getDate() + moves[e.key]), true);
        else if (e.key === 'PageUp' || e.key === 'PageDown') navigate(moveMonth(cursor, e.key === 'PageUp' ? -1 : 1), true);
        else return;
        e.preventDefault();
      }}>
        {weekdays.map(name => <span key={name}>{name}</span>)}
        {Array.from({ length: count }, (_, i) => {
          const day = localDay(dayAt(year, month, i + 1));
          return <button key={day} type="button" data-day={day} disabled={day > limit}
            style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
            aria-label={i + 1 + ' ' + months[month] + ' ' + year}
            aria-current={today === day ? 'date' : undefined} aria-pressed={day === value}
            tabIndex={cursor.getDate() === i + 1 ? 0 : -1}
            onClick={() => choose(day)}>{i + 1}</button>;
        })}
      </div>
      <footer>
        {!required && <button type="button" disabled={!value} onClick={() => choose('')}>Clear</button>}
        <button type="button" disabled={today > limit} onClick={() => choose(today)}>Today</button>
      </footer>
    </div>
  </dialog>;
}
