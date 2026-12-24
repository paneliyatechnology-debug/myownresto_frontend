import { CaretDown, Check, MagnifyingGlass, X } from '@phosphor-icons/react';
import { AnimatePresence, motion } from 'motion/react';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export interface SelectOption {
  value: string;
  label: string;
  icon?: React.ReactNode;
  badge?: string;
  description?: string;
  disabled?: boolean;
}

interface SelectDropdownProps {
  value: string;
  onChange: (value: string) => void;
  options: SelectOption[];
  placeholder?: string;
  searchable?: boolean;
  searchPlaceholder?: string;
  disabled?: boolean;
  className?: string;
  buttonClassName?: string;
  size?: 'sm' | 'md';
  menuHeight?: number;
  required?: boolean;
  placeholderIcon?: React.ReactNode;
  ariaLabel?: string;
}

interface MenuCoords {
  top: number;
  left: number;
  width: number;
  openUpward: boolean;
  maxHeight: number;
}

export function SelectDropdown({
  value,
  onChange,
  options,
  placeholder = 'Select an option…',
  searchable,
  searchPlaceholder = 'Search options…',
  disabled = false,
  className = '',
  buttonClassName = '',
  size = 'md',
  menuHeight = 280,
  required,
  placeholderIcon,
  ariaLabel,
}: SelectDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [coords, setCoords] = useState<MenuCoords | null>(null);

  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listboxId = useId();
  const typeahead = useRef({ prefix: '', time: 0 });

  const selected = useMemo(
    () => options.find((opt) => opt.value === value) ?? null,
    [options, value],
  );

  const showSearch = searchable ?? options.length >= 6;

  const filteredOptions = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter(
      (opt) =>
        opt.label.toLowerCase().includes(q) ||
        (opt.badge && opt.badge.toLowerCase().includes(q)) ||
        (opt.description && opt.description.toLowerCase().includes(q)),
    );
  }, [options, query]);

  const updatePosition = useCallback(() => {
    if (!buttonRef.current || typeof window === 'undefined') return;
    const rect = buttonRef.current.getBoundingClientRect();
    const viewport = window.visualViewport;
    const vw = viewport?.width ?? window.innerWidth;
    const vh = viewport?.height ?? window.innerHeight;
    const x = viewport?.offsetLeft ?? 0;
    const y = viewport?.offsetTop ?? 0;
    const below = y + vh - rect.bottom - 18;
    const above = rect.top - y - 18;
    const openUpward = below < 220 && above > below;
    const available = Math.min(vh - 24, openUpward ? above : below);
    const chrome = showSearch ? 70 : 4;
    const maxHeight = Math.max(52, Math.min(menuHeight, available - chrome));
    const width = Math.min(vw - 24, Math.max(rect.width, 210));
    const left = Math.max(x + 12, Math.min(x + vw - width - 12, rect.left));
    const height = maxHeight + chrome;
    const top = openUpward
      ? Math.max(y + 12 + height, Math.min(y + vh - 12, rect.top - 6))
      : Math.max(y + 12, Math.min(y + vh - height - 12, rect.bottom + 6));
    setCoords({ top, left, width, openUpward, maxHeight });
  }, [showSearch, menuHeight]);

  useEffect(() => {
    if (!open) return;
    updatePosition();
    typeahead.current.prefix = '';
    setQuery('');
    const idx = filteredOptions.findIndex((o) => o.value === value);
    setActiveIndex(idx >= 0 ? idx : 0);

    const raf = requestAnimationFrame(() => {
      if (showSearch) searchRef.current?.focus({ preventScroll: true });
    });

    const onOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (buttonRef.current?.contains(target) || menuRef.current?.contains(target)) return;
      setOpen(false);
    };
    const onScrollOrResize = () => updatePosition();

    document.addEventListener('pointerdown', onOutside);
    window.visualViewport?.addEventListener('resize', onScrollOrResize);
    window.visualViewport?.addEventListener('scroll', onScrollOrResize);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('pointerdown', onOutside);
      window.visualViewport?.removeEventListener('resize', onScrollOrResize);
      window.visualViewport?.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open, showSearch, updatePosition]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  const positioned = !!coords;
  useEffect(() => {
    if (open && positioned) {
      const item = document.getElementById(listboxId + '-' + activeIndex);
      const list = item?.parentElement;
      if (!item || !list) return;
      const row = item.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      if (row.top < box.top) list.scrollTop += row.top - box.top;
      else if (row.bottom > box.bottom) list.scrollTop += row.bottom - box.bottom;
    }
  }, [open, positioned, activeIndex, listboxId]);

  const handleSelect = (opt: SelectOption) => {
    if (opt.disabled) return;
    onChange(opt.value);
    setOpen(false);
    buttonRef.current?.focus();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (disabled) return;
    if (!open) {
      if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (!showSearch && e.key.length === 1 && e.key.trim() && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      const time = Date.now();
      const previous = typeahead.current;
      const prefix = (time - previous.time < 700 ? previous.prefix : '') + e.key.toLowerCase();
      typeahead.current = { prefix, time };
      const match = filteredOptions.findIndex(opt => !opt.disabled && opt.label.toLowerCase().startsWith(prefix));
      if (match >= 0) setActiveIndex(match);
    } else if (e.key === 'Tab') {
      setOpen(false);
    } else if (!showSearch && (e.key === 'Home' || e.key === 'End')) {
      e.preventDefault();
      setActiveIndex(e.key === 'Home' ? 0 : filteredOptions.length - 1);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
      buttonRef.current?.focus();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((i) => Math.min(Math.max(0, filteredOptions.length - 1), i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((i) => Math.max(0, i - 1));
    } else if (e.key === 'Enter' || (!showSearch && e.key === ' ')) {
      e.preventDefault();
      const target = filteredOptions[activeIndex];
      if (target) handleSelect(target);
    }
  };

  const triggerPad = size === 'sm' ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs';

  return (
    <div className={`relative ${className}`} onKeyDown={handleKeyDown}>
      <button
        ref={buttonRef}
        type="button"
        disabled={disabled}
        role={showSearch ? undefined : 'combobox'}
        aria-required={required}
        aria-activedescendant={!showSearch && open && coords ? listboxId + '-' + activeIndex : undefined}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-label={required && ariaLabel && selected ? ariaLabel + ', ' + selected.label : ariaLabel}
        onClick={() => !disabled && setOpen((v) => !v)}
        className={`select-trigger flex w-full items-center justify-between gap-2 rounded-xl border bg-white text-left font-medium transition outline-none ${triggerPad} ${
          open
            ? 'border-[#1D63ED] ring-4 ring-[#1D63ED]/10'
            : 'border-[#E2E4EC] hover:border-[#94A3B8]'
        } ${disabled ? 'cursor-not-allowed opacity-55' : 'cursor-pointer'} ${buttonClassName}`}
      >
        {selected?.icon ?? placeholderIcon}
        <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
          <span className={`truncate font-semibold ${selected ? 'text-[#111827]' : 'text-[#9CA3AF]'}`}>
            {selected ? selected.label : placeholder}
          </span>
          {selected?.badge && (
            <span className="num shrink-0 rounded-md bg-[#F1F5F9] px-1.5 py-0.5 text-[11px] font-semibold text-[#334155]">
              {selected.badge}
            </span>
          )}
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.16 }}
          className="shrink-0 text-[#6B7280]"
        >
          <CaretDown size={13} weight="bold" />
        </motion.span>
      </button>

      {typeof document !== 'undefined' &&
        createPortal(
          <AnimatePresence>
            {open && coords && (
              <motion.div
                ref={menuRef}
                initial={{ opacity: 0, y: coords.openUpward ? 6 : -6, scale: 0.985 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: coords.openUpward ? 4 : -4, scale: 0.985 }}
                transition={{ duration: 0.15, ease: [0.22, 1, 0.36, 1] }}
                style={{
                  position: 'fixed',
                  top: coords.top,
                  left: coords.left,
                  width: coords.width,
                  translate: coords.openUpward ? '0 -100%' : undefined,
                  zIndex: 90,
                }}
                className="select-popup overflow-hidden"
              >
                {showSearch && (
                  <div className="border-b border-[#e2ebe3] bg-[#fafbf7] p-2">
                    <div className="relative flex items-center">
                      <MagnifyingGlass
                        size={13}
                        weight="bold"
                        className="pointer-events-none absolute left-2.5 text-[#64748B]"
                      />
                      <input
                        ref={searchRef}
                        aria-label={searchPlaceholder}
                        role="combobox"
                        aria-expanded={open}
                        aria-controls={listboxId}
                        aria-activedescendant={filteredOptions.length ? listboxId + '-' + activeIndex : undefined}
                        type="text"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                          placeholder={searchPlaceholder}
                        className="w-full rounded-lg border border-[#E2E8F0] bg-white py-1.5 pl-8 pr-7 text-xs text-[#0F172A] outline-none transition focus:border-[#1D63ED]"
                      />
                      {query && (
                        <button
                          type="button"
                          onClick={() => setQuery('')}
                          aria-label="Clear search"
                          className="absolute right-2 rounded p-0.5 text-[#94A3B8] hover:text-[#475569]"
                        >
                          <X size={11} weight="bold" />
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <ul
                  id={listboxId}
                  role="listbox"
                  aria-label={ariaLabel}
                  style={{ maxHeight: coords.maxHeight }}
                  className="overflow-y-auto p-1.5"
                >
                  {filteredOptions.length === 0 ? (
                    <li className="px-3 py-5 text-center text-xs font-medium text-[#94A3B8]">
                      No matching options
                    </li>
                  ) : (
                    filteredOptions.map((opt, idx) => {
                      const isSelected = opt.value === value;
                      const isHighlighted = idx === activeIndex;
                      return (
                        <li key={opt.value} id={listboxId + '-' + idx} data-active={isHighlighted} role="option" aria-selected={isSelected}>
                          <button
                            type="button"
                            onMouseDown={e => e.preventDefault()}
                            tabIndex={-1}
                            disabled={opt.disabled}
                            onPointerMove={e => { if (e.pointerType === "mouse") setActiveIndex(idx); }}
                            onClick={() => handleSelect(opt)}
                            className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-2.5 py-2 text-left text-xs transition ${
                              opt.disabled ? 'cursor-not-allowed opacity-45' : 'cursor-pointer'}`}
                          >
                            {opt.icon}
                            <div className="min-w-0 flex-1">
                              <div className="truncate">{opt.label}</div>
                              {opt.description && (
                                <div className="mt-0.5 truncate text-[10px] font-normal text-[#64748B]">
                                  {opt.description}
                                </div>
                              )}
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {opt.badge && (
                                <span
                                  className={`num rounded-md px-1.5 py-0.5 text-[11px] font-semibold ${
                                    isSelected
                                      ? 'bg-white text-[#22634e]'
                                      : 'bg-[#F1F5F9] text-[#475569]'
                                  }`}
                                >
                                  {opt.badge}
                                </span>
                              )}
                              {isSelected && <Check size={13} weight="bold" className="text-[#22634e]" />}
                            </div>
                          </button>
                        </li>
                      );
                    })
                  )}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body,
        )}
    </div>
  );
}
