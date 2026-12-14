import type { RestaurantMenuItem, RestaurantModifierGroup, TemperatureCode } from '../../../services/domains/restaurant/types';
import { blockedReason } from '../../../services/domains/restaurant/modifierRules';

/** Arabic-aware normalisation: strips diacritics/tatweel and unifies alef, ya, ta-marbuta, hamza forms. */
export function normalizeText(value: string): string {
  return (value ?? '')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function haystackOf(item: RestaurantMenuItem): string[] {
  return [
    item.productName, item.productNameEn ?? '', ...(item.aliases ?? []), item.shortcut ?? '',
    item.productSku ?? '', item.productBarcode ?? '', item.categoryName ?? '',
    item.description ?? '', ...item.sizes.flatMap((z) => [z.name, z.sku ?? '']),
  ].map(normalizeText);
}

/** Every whitespace-separated token must appear in the name, codes, category, description or size names. */
export function matchesQuery(item: RestaurantMenuItem, query: string): boolean {
  const tokens = normalizeText(query).split(' ').filter(Boolean);
  if (tokens.length === 0) return true;
  const hay = haystackOf(item).join(' | ');
  return tokens.every((t) => hay.includes(t));
}

/** Higher = better: exact code, code prefix, name prefix, then name contains. */
export function searchScore(item: RestaurantMenuItem, query: string): number {
  const q = normalizeText(query);
  const name = normalizeText(item.productName);
  const sku = normalizeText(item.productSku ?? '');
  const bc = normalizeText(item.productBarcode ?? '');
  const shortcut = normalizeText(item.shortcut ?? '');
  const aliases = (item.aliases ?? []).map(normalizeText);
  if (q && shortcut === q) return 110;
  if (q && (bc === q || sku === q)) return 100;
  if (q && aliases.includes(q)) return 90;
  if (q && (bc.startsWith(q) || sku.startsWith(q))) return 80;
  if (name.startsWith(q)) return 60;
  if (name.includes(q)) return 40;
  return 10;
}

/** Why the item cannot be sold right now, or null when it can. */
export function unavailableReason(item: RestaurantMenuItem): string | null {
  if (item.isHidden) return 'الصنف مخفي من المنيو.';
  if (!item.isAvailable) return 'الصنف موقوف حالياً من المنيو (نفدت الكمية أو أوقفه المدير).';
  if (item.sizes.length > 0 && !item.sizes.some((z) => z.isAvailable)) return 'كل أحجام هذا الصنف غير متاحة حالياً.';
  return null;
}

/** Groups that force a choice (required or with a minimum selection). */
export function hasMandatoryChoices(item: RestaurantMenuItem, groups: RestaurantModifierGroup[]): boolean {
  if (item.sizes.some((z) => z.isAvailable)) return true;
  if ((item.temperatureOptions ?? []).length > 0) return true;
  return groups.some((g) => g.isActive && item.modifierGroupIds.includes(g.id) && (g.isRequired || g.minSelect > 0));
}

/** A "simple" item can go straight to the cart: no sizes and no mandatory modifier choices. */
export const isSimpleItem = hasMandatoryChoices;

export function priceRangeLabelParts(item: RestaurantMenuItem): { min: number; max: number } | null {
  const prices = item.sizes.filter((z) => z.isAvailable).map((z) => z.price);
  if (prices.length === 0) return null;
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

// ── Personal favourites (per cashier, kept on the device) ─────────────────

export interface FavoriteCombo {
  id: string;
  label: string;
  menuItemId: string;
  sizeId: string;
  /** groupId → selected modifier ids */
  mods: Record<string, string[]>;
  notes: string;
  quantity: number;
  temperature?: TemperatureCode;
}

export interface PosFavorites { itemIds: string[]; combos: FavoriteCombo[] }

const favKey = (userId: string) => `restaurant_pos_favorites_v1:${userId || 'anon'}`;

export function loadFavorites(userId: string): PosFavorites {
  try {
    const parsed = JSON.parse(localStorage.getItem(favKey(userId)) ?? 'null');
    return {
      itemIds: Array.isArray(parsed?.itemIds) ? parsed.itemIds : [],
      combos: Array.isArray(parsed?.combos) ? parsed.combos : [],
    };
  } catch { return { itemIds: [], combos: [] }; }
}

export function saveFavorites(userId: string, fav: PosFavorites): void {
  try { localStorage.setItem(favKey(userId), JSON.stringify(fav)); } catch { /* best effort */ }
}

export const QUICK_NOTES = ['بدون سكر', 'سكر زيادة', 'حليب قليل الدسم', 'الصوص على الجانب', 'تحضير جيد', 'بدون ثلج', 'سخن جداً', 'للتغليف'];

/** Allergen names split from the free-text `allergens` field. */
export function allergenList(item: RestaurantMenuItem): string[] {
  return (item.allergens ?? '').split(/[,،;\n]/).map((s) => s.trim()).filter(Boolean);
}

/** Options pre-selected for an item (default modifiers that the default size allows), as groupId → modifier ids. */
export function defaultModifierSelection(item: RestaurantMenuItem, groups: RestaurantModifierGroup[]): Record<string, string[]> {
  const sizes = item.sizes.filter((z) => z.isAvailable);
  const sizeName = (sizes.find((z) => z.isDefault) ?? sizes[0])?.name ?? null;
  const chosen: Array<{ name: string; rules?: any }> = [];
  const out: Record<string, string[]> = {};
  for (const g of groups) {
    if (!g.isActive || !item.modifierGroupIds.includes(g.id)) continue;
    const ids: string[] = [];
    for (const m of g.modifiers) {
      if (!m.isActive || !m.isDefault) continue;
      if (g.maxSelect > 0 && ids.length >= g.maxSelect) break;
      if (blockedReason(m, chosen, sizeName)) continue;
      ids.push(m.id); chosen.push(m);
    }
    out[g.id] = ids;
  }
  return out;
}
