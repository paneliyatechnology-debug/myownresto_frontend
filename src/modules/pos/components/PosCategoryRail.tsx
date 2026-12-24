import {
  Cake as CakeSlice,
  Coffee,
  Flame,
  SquaresFour as LayoutGrid,
  BowlFood as Soup,
  ForkKnife as UtensilsCrossed,
  Grains as Wheat,
} from '@phosphor-icons/react';
import { motion } from 'motion/react';
import type { Category, MenuItem } from '../../../types/pos';

interface PosCategoryRailProps {
  categories: Category[];
  items: MenuItem[];
  selectedCat: string;
  onSelect: (catId: string) => void;
}

function getCategoryIcon(name: string) {
  const n = name.toLowerCase();
  if (n.includes('tandoor') || n.includes('starter') || n.includes('grill')) return Flame;
  if (n.includes('curry') || n.includes('curries') || n.includes('main')) return Soup;
  if (n.includes('bev') || n.includes('drink') || n.includes('chai') || n.includes('coffee')) return Coffee;
  if (n.includes('bread') || n.includes('naan') || n.includes('roti')) return Wheat;
  if (n.includes('dessert') || n.includes('sweet')) return CakeSlice;
  return UtensilsCrossed;
}

export function PosCategoryRail({
  categories,
  items,
  selectedCat,
  onSelect,
}: PosCategoryRailProps) {
  return (
    <aside className="flex w-full shrink-0 gap-2 overflow-x-auto rounded-2xl border border-[#E9E4F5] bg-white/95 p-3 shadow-[0_8px_24px_-8px_rgba(109,40,217,0.06)] xl:w-[215px] xl:flex-col xl:overflow-x-visible xl:overflow-y-auto">
      <div className="hidden items-center justify-between px-1.5 pb-1.5 pt-0.5 xl:flex">
        <span className="text-xs font-semibold text-[#1B172B]">Categories</span>
        <span className="rounded-lg bg-[#F7F4FF] p-1 text-[#6D28D9]">
          <LayoutGrid className="h-3.5 w-3.5 stroke-[1.75]" />
        </span>
      </div>

      <motion.button
        whileTap={{ scale: 0.98 }}
        type="button"
        onClick={() => onSelect('all')}
        className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-all duration-150 ${
          selectedCat === 'all'
            ? 'bg-[#EFEAFF] font-semibold text-[#6D28D9] shadow-[0_1px_3px_rgba(109,40,217,0.08)]'
            : 'font-medium text-[#524D66] hover:bg-[#F7F4FF] hover:text-[#1B172B]'
        }`}
      >
        <span className="flex min-w-0 items-center gap-2">
          <LayoutGrid className="h-3.5 w-3.5 shrink-0 stroke-[1.75]" />
          <span className="truncate">All Items</span>
        </span>
        <span
          className={`num rounded-full px-2 py-0.5 text-[10px] font-semibold ${
            selectedCat === 'all'
              ? 'bg-white text-[#6D28D9]'
              : 'bg-[#F5F3FB] text-[#6F6A82]'
          }`}
        >
          {items.length}
        </span>
      </motion.button>

      {categories.map((cat) => {
        const count = items.filter((i) => i.categoryId === cat.id).length;
        const active = selectedCat === cat.id;
        const Icon = getCategoryIcon(cat.name);
        return (
          <motion.button
            whileTap={{ scale: 0.98 }}
            key={cat.id}
            type="button"
            onClick={() => onSelect(cat.id)}
            className={`flex shrink-0 items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left text-xs transition-all duration-150 ${
              active
                ? 'bg-[#EFEAFF] font-semibold text-[#6D28D9] shadow-[0_1px_3px_rgba(109,40,217,0.08)]'
                : 'font-medium text-[#524D66] hover:bg-[#F7F4FF] hover:text-[#1B172B]'
            }`}
          >
            <span className="flex min-w-0 items-center gap-2">
              <Icon className={`h-3.5 w-3.5 shrink-0 stroke-[1.75] ${active ? 'text-[#6D28D9]' : 'text-[#8C85A3]'}`} />
              <span className="truncate">{cat.name}</span>
            </span>
            <span
              className={`num rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                active ? 'bg-white text-[#6D28D9]' : 'bg-[#F5F3FB] text-[#6F6A82]'
              }`}
            >
              {count}
            </span>
          </motion.button>
        );
      })}
    </aside>
  );
}
