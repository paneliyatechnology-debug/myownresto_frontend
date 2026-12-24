import { Minus, Plus, X } from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { formatRupees } from '../../../api/client';
import type { CartLine, ItemAddon, MenuItem } from '../../../types/pos';
import { validateItemCustomization } from '../services/customizationService';
import { DietaryBadge } from './DietaryBadge';

interface CustomerItemModalProps {
  item: MenuItem;
  retail?: boolean;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}

export function CustomerItemModal({
  item,
  retail,
  onClose,
  onAdd,
}: CustomerItemModalProps) {
  const variants = item.variants ?? [];
  const addons = item.addons ?? [];
  const defaultVariant = variants.find((v) => v.isDefault) ?? variants[0];

  const [selectedVariantId, setSelectedVariantId] = useState<string>(defaultVariant?.id ?? '');
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState<number>(1);
  const [notes, setNotes] = useState<string>('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const groupedAddons = useMemo(() => {
    const map = new Map<string, ItemAddon[]>();
    for (const a of addons) {
      const list = map.get(a.groupName) ?? [];
      list.push(a);
      map.set(a.groupName, list);
    }
    return Array.from(map.entries());
  }, [addons]);

  const activeVariant = variants.find((v) => v.id === selectedVariantId);
  const unitBase = activeVariant ? activeVariant.pricePaise : item.basePricePaise;
  const addonsSum = addons
    .filter((a) => selectedAddonIds.includes(a.id))
    .reduce((s, a) => s + a.pricePaise, 0);
  const lineTotal = (unitBase + addonsSum) * quantity;

  const toggleAddon = (id: string) => {
    setSelectedAddonIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    );
    setValidationError(null);
  };

  const handleConfirm = () => {
    const res = validateItemCustomization(item, {
      selectedVariantId: selectedVariantId || undefined,
      selectedAddonIds,
      quantity,
      notes,
    });
    if (!res.valid || !res.cartLine) {
      setValidationError(res.errors[0] || 'Please check item selections');
      return;
    }
    onAdd(res.cartLine);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/50 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={item.name}
        onClick={(e) => e.stopPropagation()}
        className="dish-sheet w-full max-w-md overflow-hidden rounded-t-3xl border border-slate-200 bg-white shadow-2xl sm:rounded-2xl"
      >
        {item.imageUrl && (
          <div className="dish-hero relative h-44 w-full bg-slate-100">
            <img
              src={item.imageUrl}
              alt={item.name}
              className="h-full w-full object-cover"
            />
            <button
              type="button"
              onClick={onClose}
              aria-label="Close item details"
              className="absolute right-3 top-3 rounded-full bg-white/90 p-1.5 text-slate-700 shadow-sm backdrop-blur hover:bg-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                {!retail && <DietaryBadge type={item.dietaryType} />}
                <h3 className="text-base font-bold tracking-tight text-slate-900">
                  {item.name}
                </h3>
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                <span className="num font-semibold text-slate-900">
                  {formatRupees(unitBase)}
                </span>
                <span>·</span>
                <span>
                  GST {item.gstRate}% ({item.gstMode === 'inclusive' ? 'incl.' : 'excl.'})
                </span>
              </div>
              {item.description && (
                <p className="mt-2 text-xs leading-relaxed text-slate-500">
                  {item.description}
                </p>
              )}
            </div>
            {!item.imageUrl && (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close item details"
                className="shrink-0 rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <div className="dish-options mt-4 space-y-4">
            {variants.length > 0 && (
              <div>
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                    Choose Portion
                  </span>
                  <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                    Required
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {variants.map((v) => {
                    const active = selectedVariantId === v.id;
                    return (
                      <button
                        key={v.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setSelectedVariantId(v.id);
                          setValidationError(null);
                        }}
                        className={`flex items-center justify-between rounded-xl border px-3 py-2.5 text-xs font-semibold transition ${
                          active
                            ? 'border-[#1D63ED] bg-[#EEF4FF] text-[#1D63ED]'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span>{v.name}</span>
                        <span className="num">{formatRupees(v.pricePaise)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {groupedAddons.map(([groupName, groupItems]) => {
              const req = groupItems.some((g) => g.isRequired);
              return (
                <div key={groupName}>
                  <div className="mb-2 flex items-center justify-between">
                    <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                      {groupName}
                    </span>
                    {req && (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                        Required
                      </span>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    {groupItems.map((addon) => {
                      const checked = selectedAddonIds.includes(addon.id);
                      return (
                        <label
                          key={addon.id}
                          className={`flex cursor-pointer items-center justify-between rounded-xl border px-3 py-2.5 text-xs transition ${
                            checked
                              ? 'border-[#1D63ED] bg-[#EEF4FF]/60'
                              : 'border-slate-200 hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleAddon(addon.id)}
                              className="h-4 w-4 rounded accent-[#1D63ED]"
                            />
                            <span className="font-medium text-slate-800">{addon.name}</span>
                          </div>
                          <span className="num font-semibold text-slate-600">
                            +{formatRupees(addon.pricePaise)}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}

            <div>
              <label htmlFor="dish-notes" className="mb-1.5 block text-[11px] font-bold uppercase tracking-wider text-slate-500">
                {retail ? 'Item notes' : 'Cooking instructions'}
              </label>
              <input
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                id="dish-notes"
                placeholder={retail ? 'Optional instructions' : 'Less spicy, no onion…'}
                maxLength={200}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition focus:border-[#1D63ED] focus:bg-white focus:ring-2 focus:ring-[#1D63ED]/15"
              />
            </div>
          </div>

          {validationError && (
            <div className="mt-3 rounded-xl border border-slate-300 bg-slate-100 px-3 py-2 text-xs font-semibold text-slate-900">
              {validationError}
            </div>
          )}

          <div className="dish-footer mt-5 flex items-center gap-3 border-t border-slate-100 pt-4">
            <div className="flex items-center rounded-xl border border-slate-200 bg-slate-50 p-0.5">
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                className="rounded-lg p-2 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <span className="num min-w-[30px] text-center text-sm font-bold text-slate-900">
                {quantity}
              </span>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => setQuantity((q) => Math.min(99, q + 1))}
                className="rounded-lg p-2 text-slate-600 hover:bg-white hover:text-slate-900"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
            </div>

            <button
              type="button"
              disabled={!item.isAvailable}
              onClick={handleConfirm}
              className="flex-1 rounded-xl bg-[#1D63ED] px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-[#1550C8] disabled:bg-slate-300"
            >
              {item.isAvailable ? `Add to cart · ${formatRupees(lineTotal)}` : 'Currently Unavailable'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
