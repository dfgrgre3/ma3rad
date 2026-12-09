import React, { useRef, useState } from 'react';
import {
  ChevronLeft, ChevronRight, Clock, Flame, Heart, Info, Mic, Plus, Search, SlidersHorizontal, Star, Tag, TrendingUp, UtensilsCrossed, X,
} from 'lucide-react';
import type { RestaurantMenuCategory, RestaurantMenuItem } from '../../../../services/domains/restaurant/types';
import { fmt } from '../posShared';
import type { FavoriteCombo } from '../posCatalog';

export type PosQuickView = 'ALL' | 'FAVORITES' | 'RECENT' | 'BEST' | 'OFFERS';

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
  /** Opens the customization window. */
  onOpenItem: (item: RestaurantMenuItem) => void;
  quickView: PosQuickView;
  onQuickView: (v: PosQuickView) => void;
  favoriteIds: string[];
  favoriteCombos: FavoriteCombo[];
  offerIds: Set<string>;
  bestSellerIds: Set<string>;
  stockOutIds: Set<string>;
  onQuickAdd: (item: RestaurantMenuItem) => void;
  onToggleFavorite: (item: RestaurantMenuItem) => void;
  onShowAvailability: (item: RestaurantMenuItem) => void;
  onAddCombo: (combo: FavoriteCombo) => void;
  onRemoveCombo: (id: string) => void;
  /** Mandatory-choice check needs the modifier groups of the item. */
  needsOptions: (item: RestaurantMenuItem) => boolean;
}

const chipOn = 'border-primary bg-primary text-white';
const chipOff = 'border-line bg-surface text-ink-secondary hover:text-ink';
const iconBtn = 'flex h-6 w-6 items-center justify-center rounded-md border border-line bg-surface text-ink-secondary hover:border-primary hover:text-primary';

const VIEWS: Array<{ key: PosQuickView; label: string; icon: React.ReactNode }> = [
  { key: 'ALL', label: 'كل المنتجات', icon: <UtensilsCrossed size={12} /> },
  { key: 'FAVORITES', label: 'المفضلة', icon: <Heart size={12} /> },
  { key: 'RECENT', label: 'المباع مؤخراً', icon: <Clock size={12} /> },
  { key: 'BEST', label: 'الأكثر مبيعاً', icon: <TrendingUp size={12} /> },
  { key: 'OFFERS', label: 'العروض', icon: <Tag size={12} /> },
];

export const PosMenuPanel: React.FC<PosMenuPanelProps> = (props) => {
  const [listening, setListening] = useState(false);
  const recRef = useRef<any>(null);
  const SpeechCtor: any = typeof window !== 'undefined' ? ((window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition) : null;

  const startVoice = () => {
    if (!SpeechCtor) return;
    if (listening) { recRef.current?.stop(); return; }
    const rec = new SpeechCtor();
    rec.lang = 'ar-EG';
    rec.interimResults = false;
    rec.onresult = (e: any) => props.onSearch(String(e.results?.[0]?.[0]?.transcript ?? '').trim());
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    try { rec.start(); } catch { setListening(false); }
  };

  const catIds = ['ALL', ...props.categories.map((c) => c.id)];
  const stepCategory = (delta: number) => {
    const i = Math.max(0, catIds.indexOf(props.categoryId));
    props.onCategory(catIds[(i + delta + catIds.length) % catIds.length]);
    if (props.quickView !== 'ALL') props.onQuickView('ALL');
  };
  const searching = props.search.trim().length > 0;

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
            onKeyDown={(e) => {
              if (e.key === 'Enter') { e.preventDefault(); if (props.items.length === 1) props.onQuickAdd(props.items[0]); }
              if (e.key === 'Escape' && searching) { e.stopPropagation(); props.onSearch(''); }
            }}
            placeholder="بحث بالاسم أو الكود أو الباركود أو التصنيف…"
            aria-label="بحث المنتجات"
            className="min-h-10 w-full rounded-xl border border-line bg-surface ps-8 pe-16 text-sm text-ink focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
          <div className="absolute end-1.5 top-1/2 flex -translate-y-1/2 items-center gap-1">
            {searching && (
              <button type="button" onClick={() => props.onSearch('')} aria-label="مسح البحث" className={iconBtn}><X size={12} /></button>
            )}
            {SpeechCtor && (
              <button type="button" onClick={startVoice} aria-label="بحث صوتي" aria-pressed={listening}
                className={`${iconBtn} ${listening ? 'border-danger bg-danger text-white' : ''}`}><Mic size={12} /></button>
            )}
          </div>
        </div>
        <button type="button" onClick={props.onToggleFeatured} aria-pressed={props.featuredOnly} title="إظهار الأصناف المميزة فقط"
          className={`flex min-h-10 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${props.featuredOnly ? chipOn : chipOff}`}>
          <Star size={13} className={props.featuredOnly ? 'fill-current' : ''} /> مميزة
        </button>
        <button type="button" onClick={props.onToggleAvailable} aria-pressed={props.availableOnly} title="إظهار المتاحة فقط"
          className={`flex min-h-10 items-center gap-1 rounded-xl border px-3 text-xs font-bold transition ${props.availableOnly ? chipOn : chipOff}`}>
          المتاحة فقط
        </button>
      </div>
      {searching && (
        <div className="text-[11px] font-bold text-ink-secondary" role="status">
          {props.items.length === 0 ? 'لا نتائج مطابقة' : `${props.items.length} نتيجة${props.items.length === 1 ? ' — اضغط Enter للإضافة' : ''}`}
        </div>
      )}

      {/* Quick views */}
      <div className="flex flex-wrap gap-1.5">
        {VIEWS.map((v) => (
          <button key={v.key} type="button" onClick={() => props.onQuickView(v.key)} aria-pressed={props.quickView === v.key}
            className={`flex items-center gap-1 rounded-full border px-3 py-1 text-xs font-bold transition ${props.quickView === v.key ? chipOn : chipOff}`}>
            {v.icon} {v.label}
          </button>
        ))}
      </div>

      {/* Categories with previous / next */}
      <div className="flex items-center gap-1.5">
        <button type="button" onClick={() => stepCategory(-1)} className={iconBtn} aria-label="التصنيف السابق" title="التصنيف السابق"><ChevronRight size={14} /></button>
        <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
          <button type="button" onClick={() => { props.onCategory('ALL'); props.onQuickView('ALL'); }}
            className={`rounded-full border px-3 py-1 text-xs font-bold transition ${props.categoryId === 'ALL' && props.quickView === 'ALL' ? chipOn : chipOff}`}>
            الكل ({props.totalCount})
          </button>
          {props.categories.map((c) => (
            <button key={c.id} type="button" onClick={() => { props.onCategory(c.id); props.onQuickView('ALL'); }}
              className={`rounded-full border px-3 py-1 text-xs font-bold transition ${props.categoryId === c.id && props.quickView === 'ALL' ? chipOn : chipOff}`}>
              {c.name}
            </button>
          ))}
        </div>
        <button type="button" onClick={() => stepCategory(1)} className={iconBtn} aria-label="التصنيف التالي" title="التصنيف التالي"><ChevronLeft size={14} /></button>
      </div>

      {/* Product grid */}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {props.quickView === 'FAVORITES' && props.favoriteCombos.length > 0 && (
          <div className="mb-2">
            <div className="mb-1 text-[11px] font-bold text-ink-secondary">تركيباتي المفضلة (إضافة بلمسة واحدة)</div>
            <div className="flex flex-wrap gap-1.5">
              {props.favoriteCombos.map((c) => (
                <span key={c.id} className="flex items-center gap-1 rounded-xl border border-primary bg-primary/5 ps-3 pe-1 text-xs font-bold text-primary">
                  <button type="button" onClick={() => props.onAddCombo(c)} className="py-1.5">{c.quantity > 1 ? `${c.quantity}× ` : ''}{c.label}{c.notes ? ` — ${c.notes}` : ''}</button>
                  <button type="button" onClick={() => props.onRemoveCombo(c.id)} aria-label="حذف التركيبة" className={iconBtn}><X size={11} /></button>
                </span>
              ))}
            </div>
          </div>
        )}
        {props.items.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-sm text-[var(--cerami-muted)]">
            <UtensilsCrossed size={28} strokeWidth={1.5} />
            {props.quickView === 'ALL' ? 'لا توجد أصناف — أضفها من صفحة المنيو'
              : props.quickView === 'FAVORITES' ? 'لا أصناف مفضلة بعد — اضغط القلب على أي صنف'
              : props.quickView === 'OFFERS' ? 'لا عروض نشطة حالياً'
              : 'لا توجد بيانات مبيعات كافية بعد'}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-2 pb-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">
            {props.items.map((item) => {
              const menuOff = !item.isAvailable || item.isHidden || (item.sizes.length > 0 && !item.sizes.some((z) => z.isAvailable));
              const stockOut = props.stockOutIds.has(item.id);
              const dim = menuOff || stockOut;
              const best = props.bestSellerIds.has(item.id);
              const offer = props.offerIds.has(item.id);
              const fav = props.favoriteIds.includes(item.id);
              const mandatory = props.needsOptions(item);
              const sizes = item.sizes.filter((z) => z.isAvailable);
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-disabled={menuOff}
                  onClick={() => props.onQuickAdd(item)}
                  onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); props.onQuickAdd(item); } }}
                  className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-surface text-start transition ${dim ? 'opacity-60' : ''} ${menuOff ? 'border-line' : 'border-line hover:border-primary hover:shadow-md'}`}
                >
                  <div className="relative aspect-[4/3] w-full bg-[var(--cerami-surface-2,var(--cerami-bg))]">
                    {item.imagePath ? (
                      <img src={item.imagePath} alt={item.productName} className="h-full w-full object-cover" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                    ) : (
                      <div className="flex h-full items-center justify-center text-[var(--cerami-muted)]"><UtensilsCrossed size={26} strokeWidth={1.2} /></div>
                    )}
                    <div className="absolute start-1.5 top-1.5 flex flex-col items-start gap-1">
                      {item.isFeatured && <span className="rounded-full bg-warning/90 p-1 text-warning" title="صنف مميز"><Star size={10} className="fill-current" /></span>}
                      {best && <span className="flex items-center gap-0.5 rounded-full bg-danger px-1.5 py-0.5 text-[9px] font-black text-white"><Flame size={9} /> الأكثر مبيعاً</span>}
                      {offer && <span className="flex items-center gap-0.5 rounded-full bg-success px-1.5 py-0.5 text-[9px] font-black text-white"><Tag size={9} /> عرض</span>}
                    </div>
                    {(menuOff || stockOut) && (
                      <span className="absolute inset-x-0 bottom-0 bg-black/65 py-0.5 text-center text-[10px] font-bold text-white">{menuOff ? 'غير متاح' : 'نفد المخزون'}</span>
                    )}
                    {/* Hover actions: only those that apply to this item */}
                    <div className="absolute end-1.5 top-1.5 flex flex-col gap-1 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                      <button type="button" className={iconBtn} aria-label="إضافة إلى المفضلة" aria-pressed={fav} title="المفضلة"
                        onClick={(e) => { e.stopPropagation(); props.onToggleFavorite(item); }}>
                        <Heart size={12} className={fav ? 'fill-current text-danger' : ''} />
                      </button>
                      {!menuOff && !mandatory && (
                        <button type="button" className={iconBtn} aria-label="إضافة سريعة" title="إضافة سريعة"
                          onClick={(e) => { e.stopPropagation(); props.onQuickAdd(item); }}><Plus size={12} /></button>
                      )}
                      {!menuOff && (item.modifierGroupIds.length > 0 || sizes.length > 0) && (
                        <button type="button" className={iconBtn} aria-label={sizes.length > 0 ? 'اختيار الحجم' : 'تخصيص'} title={sizes.length > 0 ? 'اختيار الحجم / تخصيص' : 'تخصيص'}
                          onClick={(e) => { e.stopPropagation(); props.onOpenItem(item); }}><SlidersHorizontal size={12} /></button>
                      )}
                      <button type="button" className={iconBtn} aria-label="التوفر والتفاصيل" title="التوفر والتفاصيل"
                        onClick={(e) => { e.stopPropagation(); props.onShowAvailability(item); }}><Info size={12} /></button>
                    </div>
                  </div>
                  <div className="flex flex-1 flex-col gap-0.5 p-2">
                    <div className="line-clamp-2 text-xs font-bold leading-4 text-ink">{item.productName}</div>
                    <div className="flex items-center gap-1 text-[10px] text-[var(--cerami-muted)]">
                      {item.categoryName && <span>{item.categoryName}</span>}
                      {(item.shortcut || item.productSku) && <span className="rounded bg-surface-sunken px-1 font-mono" title="اختصار / كود الصنف">{item.shortcut || item.productSku}</span>}
                    </div>
                    {sizes.length > 1 ? (
                      <div className="mt-auto flex flex-wrap gap-1 pt-1">
                        {sizes.slice(0, 3).map((z) => (
                          <span key={z.id} className="rounded bg-surface-sunken px-1.5 py-0.5 text-[10px] font-bold text-ink-secondary">{z.name} {fmt(z.price)}</span>
                        ))}
                        {sizes.length > 3 && <span className="text-[10px] text-[var(--cerami-muted)]">+{sizes.length - 3}</span>}
                      </div>
                    ) : (
                      <div className="mt-auto flex items-center justify-between pt-1">
                        <span className="text-sm font-black text-[var(--cerami-primary)]">{sizes.length === 1 ? fmt(sizes[0].price) : fmt(item.unitPrice)}</span>
                        {mandatory && <span className="rounded bg-surface-sunken px-1.5 py-0.5 text-[9px] font-bold text-[var(--cerami-muted)]">يتطلب اختيار</span>}
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
