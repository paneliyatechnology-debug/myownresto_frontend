import {
  Check,
  CheckSquare,
  Circle,
  Minus,
  Plus,
  Square,
  X,
} from '@phosphor-icons/react';
import { useMemo, useState } from 'react';
import { formatRupees } from '../api/client';
import { CartLine, ItemAddon, MenuItem } from '../types/pos';

interface ItemCustomizeModalProps {
  item: MenuItem;
  onClose: () => void;
  onAdd: (line: CartLine) => void;
}

export function ItemCustomizeModal({ item, onClose, onAdd }: ItemCustomizeModalProps) {
  const variants = item.variants ?? [];
  const addons = item.addons ?? [];

  const defaultVariant = variants.find((v) => v.isDefault) ?? variants[0];
  const [selectedVariantId, setSelectedVariantId] = useState<string>(defaultVariant?.id ?? '');
  const [selectedAddonIds, setSelectedAddonIds] = useState<string[]>([]);
  const [quantity, setQuantity] = useState<number>(1);
  const [notes, setNotes] = useState<string>('');
  const [attemptedSubmit, setAttemptedSubmit] = useState(false);

  const groupedAddons = useMemo(() => {
    const map = new Map<string, ItemAddon[]>();
    for (const a of addons) {
      const list = map.get(a.groupName) ?? [];
      list.push(a);
      map.set(a.groupName, list);
    }
    return Array.from(map.entries());
  }, [addons]);

  const missingRequiredGroup = useMemo(() => {
    for (const [groupName, groupItems] of groupedAddons) {
      const isRequired = groupItems.some((g) => g.isRequired);
      if (isRequired && !groupItems.some((g) => selectedAddonIds.includes(g.id))) {
        return groupName;
      }
    }
    return null;
  }, [groupedAddons, selectedAddonIds]);

  const activeVariant = variants.find((v) => v.id === selectedVariantId);
  const unitBase = activeVariant ? activeVariant.pricePaise : item.basePricePaise;
  const chosenAddons = addons.filter((a) => selectedAddonIds.includes(a.id));
  const addonsSum = chosenAddons.reduce((s, a) => s + a.pricePaise, 0);
  const lineTotal = (unitBase + addonsSum) * quantity;

  const isSingleChoiceGroup = (groupName: string) =>
    /spice|level|sauce|temperature|portion|size|choice/i.test(groupName);

  const toggleAddon = (id: string, groupName: string, groupItems: ItemAddon[]) => {
    const singleChoice = isSingleChoiceGroup(groupName);
    const required = groupItems.some((entry) => entry.isRequired);
    setSelectedAddonIds((prev) => {
      const alreadySelected = prev.includes(id);
      if (singleChoice) {
        if (alreadySelected && !required) return prev.filter((entry) => entry !== id);
        return [...prev.filter((entry) => !groupItems.some((option) => option.id === entry)), id];
      }
      return alreadySelected ? prev.filter((entry) => entry !== id) : [...prev, id];
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#202124]/35 p-4 backdrop-blur-[2px]">
      <div role="dialog" aria-modal="true" aria-labelledby="customize-item-title" className="w-full max-w-lg rounded-2xl border border-[#E7E8EE] bg-white p-4 shadow-[0_18px_46px_-16px_rgba(32,33,36,0.28)] sm:p-5">
        <div className="flex items-start justify-between">
          <div>
            <h3 id="customize-item-title" className="text-[17px] font-semibold text-[#202124]">{item.name}</h3>
            <p className="text-[13px] text-[#686B78]">Customize portion, modifiers &amp; kitchen note</p>
          </div>
          <button aria-label="Close customization" onClick={onClose} className="rounded-lg p-1 text-[#9295A1] hover:bg-[#F1F2F6]">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-4 max-h-[min(54dvh,30rem)] space-y-4 overflow-y-auto pr-1">
          {variants.length > 0 && (
            <div>
              <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium uppercase tracking-wider text-[#686B78]">
                <span>Portion / Variant</span><span className="normal-case tracking-normal text-[#9295A1]">Choose one</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {variants.map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setSelectedVariantId(v.id)}
                    aria-pressed={selectedVariantId === v.id}
                    className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold ${
                      selectedVariantId === v.id
                        ? 'border-[#6D5DF6] bg-[#F0EDFF] text-[#5B4CE1] ring-1 ring-[#D9D0FF]'
                        : 'border-[#E7E8EE] text-[#202124] hover:bg-[#FAFAFC]'
                    }`}
                  >
                    <span>{v.name}</span>
                    <span className="num">{formatRupees(v.pricePaise)}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {groupedAddons.map(([groupName, groupItems]) => {
            const required = groupItems.some((g) => g.isRequired);
            const singleChoice = isSingleChoiceGroup(groupName);
            const hasSelection = groupItems.some((g) => selectedAddonIds.includes(g.id));
            return (
              <div key={groupName} className={`rounded-xl p-2 ${attemptedSubmit && required && !hasSelection ? 'bg-[#FDEDEE]/55 ring-1 ring-[#F7CDD0]' : 'bg-[#FAFAFC]'}`}>
                <div className="mb-1.5 flex items-center justify-between text-[12px] font-medium uppercase tracking-wider text-[#686B78]">
                  <span>{groupName}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] normal-case tracking-normal ${required ? 'bg-[#FDEDEE] text-[#C73940]' : 'bg-[#F0EDFF] text-[#5B4CE1]'}`}>
                    {required ? 'Required · choose one' : singleChoice ? 'Choose one' : 'Select any'}
                  </span>
                </div>
                <div className="space-y-1.5">
                  {groupItems.map((a) => {
                    const checked = selectedAddonIds.includes(a.id);
                    return (
                      <button
                        key={a.id}
                        type="button"
                        onClick={() => toggleAddon(a.id, groupName, groupItems)}
                        aria-pressed={checked}
                        className={`flex w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${
                          checked
                            ? 'border-[#6D5DF6] bg-[#F0EDFF] text-[#5B4CE1] ring-1 ring-[#D9D0FF]'
                            : 'border-[#E7E8EE] text-[#202124] hover:bg-[#FAFAFC]'
                        }`}
                      >
                        <span className="flex items-center gap-2"><span className="text-[#6D5DF6]">{singleChoice ? (checked ? <Check className="h-4 w-4" /> : <Circle className="h-4 w-4" />) : (checked ? <CheckSquare className="h-4 w-4" /> : <Square className="h-4 w-4" />)}</span>{a.name}</span>
                        <span className="num text-[12px]">
                          {a.pricePaise > 0 ? `+${formatRupees(a.pricePaise)}` : 'Free'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}

          <div>
            <label className="mb-1 flex items-center justify-between text-xs font-semibold text-slate-600">
              <span>Special Kitchen Instructions</span><span className="font-normal text-[#9295A1]">Optional</span>
            </label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Less oil, extra spicy, no onion"
              className="app-control w-full text-xs"
            />
          </div>
        </div>

        {attemptedSubmit && missingRequiredGroup && (
          <div className="mt-3 rounded-lg bg-rose-50 px-3 py-1.5 text-xs font-semibold text-rose-700">
            Please select an option for {missingRequiredGroup}
          </div>
        )}

        <div className="mt-4 flex flex-col-reverse gap-3 border-t border-[#F0F0F5] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setQuantity((q) => Math.max(1, q - 1))}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E8EE] hover:bg-[#FAFAFC]"
            >
              <Minus className="h-3.5 w-3.5" />
            </button>
            <span className="num w-6 text-center text-sm font-bold">{quantity}</span>
            <button
              type="button"
              onClick={() => setQuantity((q) => q + 1)}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#E7E8EE] hover:bg-[#FAFAFC]"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <div className="text-right"><div className="text-[10px] font-medium uppercase tracking-wide text-[#9295A1]">Total</div><div className="num text-sm font-semibold text-[#202124]">{formatRupees(lineTotal)}</div></div>
          <button
            type="button"
            onClick={() => {
              if (missingRequiredGroup) {
                setAttemptedSubmit(true);
                return;
              }
              onAdd({
                lineId: crypto.randomUUID(),
                item,
                variantName: activeVariant?.name,
                unitPricePaise: unitBase,
                addons: chosenAddons.map((a) => ({
                  id: a.id,
                  name: a.name,
                  pricePaise: a.pricePaise,
                })),
                quantity,
                notes,
                itemDiscountPaise: 0,
                kotSentQty: 0,
              });
              onClose();
            }}
            className="rounded-lg bg-[#6D5DF6] px-4 py-2 text-xs font-semibold text-white hover:bg-[#5B4CE1]"
          >
            Add to Bill
          </button>
          </div>
        </div>
      </div>
    </div>
  );
}
