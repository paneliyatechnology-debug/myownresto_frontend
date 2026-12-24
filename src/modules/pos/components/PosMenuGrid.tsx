import { useBusiness } from '../../multiOutlet/services/businessView';
import {
  Package, BowlFood, Bread, CaretLeft, CaretRight, Coffee, CookingPot, ForkKnife,
  Heart, IceCream, List, Minus, Pizza, Plus, SlidersHorizontal, SquaresFour,
} from '@phosphor-icons/react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatRupees } from '../../../api/client';
import type { Category, MenuItem } from '../../../types/pos';

interface PosMenuGridProps {
  items: MenuItem[];
  favorites: ReadonlySet<string>;
  onToggleFavorite: (id: string) => void;
  allItemsCountByCat?: Map<string, number>;
  categories: Category[];
  selectedCat: string;
  onSelectCategory: (catId: string) => void;
  totalItemsCount: number;
  channelEmpty?: boolean;
  loading: boolean;
  outOfStockItemIds: Set<string>;
  strictStockPolicy: boolean;
  cartQtyByItemId?: Map<string, number>;
  onItemClick: (item: MenuItem) => void;
  onDecrementItem?: (itemId: string) => void;
  onAddCustomItem?: () => void;
  onResetFilters?: () => void;
}

function categoryIcon(name: string) {
  if (/beverage|drink|coffee|tea|juice/i.test(name)) return Coffee;
  if (/dessert|sweet|ice cream/i.test(name)) return IceCream;
  if (/naan|bread|roti/i.test(name)) return Bread;
  if (/pizza/i.test(name)) return Pizza;
  if (/main|curry|dal/i.test(name)) return CookingPot;
  if (/rice|bowl|soup|salad/i.test(name)) return BowlFood;
  return ForkKnife;
}

function DishImage({ item, category }: { item: MenuItem; category?: string }) {
  const Fallback = useBusiness().retail ? Package : categoryIcon(category || item.name);
  const [failed, setFailed] = useState<string | null>(null);
  return item.imageUrl && item.imageUrl !== failed
    ? <img src={item.imageUrl} alt="" loading="lazy" decoding="async" onError={() => setFailed(item.imageUrl ?? null)} />
    : <Fallback weight="duotone" size={38} />;
}

export function PosMenuGrid({
  items,
  favorites,
  onToggleFavorite,
  allItemsCountByCat,
  categories,
  selectedCat,
  onSelectCategory,
  totalItemsCount, channelEmpty,
  loading,
  outOfStockItemIds,
  strictStockPolicy,
  cartQtyByItemId,
  onItemClick,
  onDecrementItem,
  onAddCustomItem,
  onResetFilters,
}: PosMenuGridProps) {
  const biz = useBusiness();
  const [viewMode, setViewMode] = useState<'grid' | 'list'>(biz.retail ? 'list' : 'grid');
  useEffect(() => setViewMode(biz.retail ? 'list' : 'grid'), [biz.retail]);
  const categoryNames = useMemo(() => new Map(categories.map(c => [c.id, c.name])), [categories]);
  const favoriteCount = allItemsCountByCat?.get('favorites') ?? 0;
  const filters = [
    { id: 'all', name: 'All items' },
    ...(favoriteCount ? [{ id: 'favorites', name: 'Favorites' }] : []),
    ...categories,
  ];
  const [overflow, setOverflow] = useState(false);
  const rail = useRef<HTMLDivElement>(null);
  const results = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const row = rail.current;
    if (!row) return;
    const observer = new ResizeObserver(() => setOverflow(row.scrollWidth > row.clientWidth + 1));
    observer.observe(row);
    observer.observe(row.children[0]);
    return () => observer.disconnect();
  }, []);

  const scrollCategories = (direction: number) => {
    const row = rail.current;
    if (row) row.scrollBy({ left: direction * row.clientWidth * .75 });
  };

  return (
    <>
      <div className="catalog-actions">
        {onAddCustomItem && (
          <button type="button" className="custom-dish" onClick={onAddCustomItem} aria-label="Custom item">
            <Plus weight="bold" /><span>Custom item</span>
          </button>
        )}
        <div className="switch-set">
          <button aria-pressed={viewMode === 'grid'} aria-label="Grid view" onClick={() => setViewMode('grid')}>
            <SquaresFour weight="fill" />
          </button>
          <button aria-pressed={viewMode === 'list'} aria-label="List view" onClick={() => setViewMode('list')}>
            <List weight="bold" />
          </button>
        </div>
      </div>
      <div className="category-strip">
        <div ref={rail} className="category-viewport">
          <div className="category-options">
            {filters.map(({ id, name }) => {
              const Icon = id === 'all' ? SquaresFour : id === 'favorites' ? Heart : biz.retail ? Package : categoryIcon(name);
              return (
                <button key={id} aria-pressed={selectedCat === id} onClick={(event) => {
                  onSelectCategory(id);
                  event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' });
                  results.current?.scrollTo(0, 0);
                }}>
                  <Icon weight="duotone" size={19} />{name}
                  <span>{id === 'all' ? totalItemsCount : allItemsCountByCat?.get(id) ?? 0}</span>
                </button>
              );
            })}
          </div>
        </div>
        {overflow && <div className="category-pagers">
          <button aria-label="Previous categories" onClick={() => scrollCategories(-1)}><CaretLeft /></button>
          <button aria-label="Next categories" onClick={() => scrollCategories(1)}><CaretRight /></button>
        </div>}
      </div>
      <div className="catalog-results" ref={results}>
        <span role="status" className="sr-only">{items.length} items</span>
        {loading && !totalItemsCount ? (
          <div className="catalog-empty">Loading items…</div>
        ) : !items.length ? (
          <div className="catalog-empty">
            {biz.retail ? <Package size={42} weight="duotone" /> : <BowlFood size={42} weight="duotone" />}
            {totalItemsCount ? 'No matching items' : channelEmpty ? 'No items available for this order type.' : biz.retail ? 'Add products in Products & pricing to start billing.' : 'Add menu items to start billing.'}
            {totalItemsCount > 0 && onResetFilters && <button className="app-secondary" onClick={onResetFilters}>Reset filters</button>}
          </div>
        ) : (
          <div className={`dish-grid ${viewMode === 'list' ? 'dish-list' : ''}`}>
            {items.map((item) => {
              const price = formatRupees(item.basePricePaise);
              const quantity = cartQtyByItemId?.get(item.id) ?? 0;
              const unavailable = outOfStockItemIds.has(item.id);
              const customizable = Boolean(item.variants?.length || item.addons?.length);
              const favorite = favorites.has(item.id);
              const diet = item.dietaryType === 'veg' ? 'Veg' : item.dietaryType === 'non_veg' ? 'Non-veg' : 'Egg';
              return (
                <article key={item.id} className={`dish ${quantity ? 'is-selected' : ''}`}>
                  <button className="dish-main" onClick={() => onItemClick(item)}
                    disabled={unavailable && strictStockPolicy} aria-label={`Add ${item.name}, ${biz.retail ? '' : diet + ', '}${price}`}>
                    <span className="dish-image">
                      <DishImage item={item} category={categoryNames.get(item.categoryId)} />
                      {!biz.retail && <span className="diet-mark" title={diet} data-diet={item.dietaryType} />}
                      {unavailable && <span className="stock-label">Out of stock</span>}
                    </span>
                    <span className="dish-name" title={item.name}>
                      {customizable && <SlidersHorizontal aria-label="Customizable" weight="bold" />}
                      {item.name}
                      {biz.retail && item.barcode && <small className="block text-xs font-normal text-slate-500">{item.barcode}</small>}
                    </span>
                    <span className="dish-price num" title={`GST ${item.gstRate ?? 5}%`}>
                      {price.replace(/\.00$/, '')}
                    </span>
                    {!quantity && <span className="dish-plus"><Plus weight="bold" /></span>}
                  </button>
                  <button className="dish-favorite" aria-pressed={favorite} aria-label={`Favorite ${item.name}`}
                    onClick={() => onToggleFavorite(item.id)}>
                    <Heart weight={favorite ? 'fill' : 'regular'} />
                  </button>
                  {quantity > 0 && (
                    <div className="dish-stepper">
                      {onDecrementItem && <button aria-label={`Remove one ${item.name}`} onClick={() => onDecrementItem(item.id)}><Minus weight="bold" /></button>}
                      <strong>{quantity}</strong>
                      <button aria-label={`Add one ${item.name}`} disabled={unavailable && strictStockPolicy} onClick={() => onItemClick(item)}><Plus weight="bold" /></button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
