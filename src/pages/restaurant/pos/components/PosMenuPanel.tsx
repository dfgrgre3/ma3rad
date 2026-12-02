import React from 'react';
import { Search, Star, UtensilsCrossed } from 'lucide-react';
import type { RestaurantMenuCategory, RestaurantMenuItem } from '../../../../services/domains/restaurant/types';
import { fmt } from '../posShared';

interface PosMenuPanelProps {
  search: string;
  onSearch: (v: string) => void;
  searchRef: React.RefObject<HTMLInputElement>;
  featuredOnly: boolean;
  onToggleFeatured: () => void;
  availableOnly: boolean;
  onToggleAvailable: () => void;
  categories: RestaurantMenuCategory[];
  categoryId: string;
  onCategory: (id: string) => void;
  items: RestaurantMenuItem[];
  totalCount: number;
  onOpenItem: (item: RestaurantMenuItem) => void;
}

export const PosMenuPanel: React.FC<PosMenuPanelProps> = (props) => {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      {/* Search + quick toggles */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={15} className="absolute start-2.5 top-1/2 -translate-y-1/2 text-[var(--cerami-muted)]" />
          <input
            ref={props.searchRef}
            value={props.search}
            onChange={(e) => props.onSearch(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
            placeholder="بحث بالاسم أو الكود أو الباركود…"
            aria-label="بحث المنتجات"
            className="min-h-10 w-full rounded-xl border border-line bg-surface ps-8 pe-3 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
        <button
          type="button"
          onClick={props.onToggleFeatured}
          aria-pressed={props.featuredOnly}
          title="إظهار المفضلة فقط"
          className={`flex min-h-10 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${props.featuredOnly ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink-secondary hover:text-ink'}`}
        >
          <Star size={13} className={props.featuredOnly ? 'fill-current' : ''} /> مفضلة
        </button>
        <button
          type="button"
          onClick={props.onToggleAvailable}
          aria-pressed={props.availableOnly}
          title="إظهار المتاحة فقط"
          className={`flex min-h-10 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${props.availableOnly ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink-secondary hover:text-ink'}`}
        >
          المتاحة فقط
        </button>
      </div>

      {/* Categories */}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          onClick={() => props.onCategory('ALL')}
          className={`rounded-full border px-3 py-1 text-xs font-bold transition ${props.categoryId === 'ALL' ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink-secondary hover:text-ink'}`}
        >
          الكل ({props.totalCount})
        </button>
        {props.categories.map((c) => (
          <button
            key={c.id}
            type="button"
            onClick={() => props.onCategory(c.id)}
            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${props.categoryId === c.id ? 'border-primary bg-primary text-white' : 'border-line bg-surface text-ink-secondary hover:text-ink'}`}
          >
            {c.name}
          </button>
        ))}
      </div>

      {/* Product grid */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {props.items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-[var(--cerami-muted)]">
            <UtensilsCrossed size={28} strokeWidth={1.5} />
            لا توجد أصناف — أضفها من صفحة المنيو
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 pb-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
            {props.items.map((item) => {
              const unavailable = !item.isAvailable || item.isHidden;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => props.onOpenItem(item)}
                  disabled={unavailable}
                  className={`group flex flex-col overflow-hidden rounded-xl border bg-surface text-start transition ${unavailable ? 'cursor-not-allowed opacity-50' : 'border-line hover:border-primary hover:shadow-md'}`}
                >
                  <div className="relative aspect-[4/3] w-full bg-[var(--cerami-surface-2,var(--cerami-bg))]">
                    {item.imagePath ? (
                      <img src={item.imagePath} alt={item.productName} className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[var(--cerami-muted)]">
                        <UtensilsCrossed size={26} strokeWidth={1.2} />
                      </div>
                    )}
                    {item.isFeatured && (
                      <span className="absolute start-1.5 top-1.5 rounded-full bg-warning/90 p-1 text-warning"><Star size={10} className="fill-current" /></span>
                    )}
                    {unavailable && (
                      <span className="absolute inset-x-0 bottom-0 bg-black/60 py-0.5 text-center text-[10px] font-bold text-white">غير متاح</span>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col gap-0.5 p-2">
                    <div className="line-clamp-2 text-xs font-bold leading-4 text-ink">{item.productName}</div>
                    {item.stationName && <div className="text-[10px] text-[var(--cerami-muted)]">{item.stationName}</div>}
                    <div className="mt-auto flex items-center justify-between pt-1">
                      <span className="text-sm font-black text-[var(--cerami-primary)]">{item.sizes.length > 0 ? `من ${fmt(Math.min(...item.sizes.map((z) => z.price)))}` : fmt(item.unitPrice)}</span>
                      {item.modifierGroupIds.length > 0 && (
                        <span className="rounded bg-[var(--cerami-surface-2,#f1f1f1)] px-1.5 py-0.5 text-[9px] font-bold text-[var(--cerami-muted)]">قابل للتخصيص</span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
