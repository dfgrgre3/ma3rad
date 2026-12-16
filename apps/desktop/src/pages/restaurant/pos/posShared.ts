import { SERVICE_MODE_LABELS } from '../../../services/domains/restaurant/restaurantConstants';
import { restaurantSettingsRouted } from '../../../services/domains/restaurant/restaurantSettingsRouted';
import type {
  RestaurantMenuItem,
  RestaurantModifierGroup,
  RestaurantOrderItem,
  RestaurantServiceMode,
} from '../../../services/domains/restaurant/types';
import {
  restaurantSettingsService,
  RestaurantSettingsService,
} from '../../../services/domains/restaurant/RestaurantSettingsService';

export interface PosModifierSelection {
  modifierId?: string;
  name: string;
  priceMinor: number;
}

export type PosCourse = 'APPETIZER' | 'MAIN' | 'DESSERT' | 'DRINK';

/** Suggested group names; the cashier can also type any other label. */
export const GROUP_PRESETS = ['وجبة 1', 'وجبة 2', 'مشروب إضافي', 'حلوى', 'طلب منفصل'];

export const COURSE_LABELS: Record<PosCourse, string> = {
  APPETIZER: 'مقبلات',
  MAIN: 'رئيسي',
  DESSERT: 'حلويات',
  DRINK: 'مشروبات',
};

/** A cart line that has not been sent to the kitchen yet. */
export interface PosCartLine {
  key: string;
  menuItem: RestaurantMenuItem;
  quantity: number;
  modifiers: PosModifierSelection[];
  /** Names of ingredients left out (independent from add-ons, free). */
  exclusions?: string[];
  notes: string;
  seatNo: number | null;
  /** Flat line discount in major currency units. */
  discount: number;
  /** Optional price override for the base unit (major units); modifiers are added on top. */
  unitPrice?: number;
  /** Mandatory reason when unitPrice differs from the server-resolved catalog price. */
  priceChangeReason?: string;
  /** Selected menu size for server-side size-price resolution. */
  sizeId?: string;
  /** Manager-authorized shortage override recorded after the order is saved. */
  stockOverride?: {
    reason: string;
    requiredStock: Record<string, number>;
    availableStock: Record<string, number>;
  };
  /** Optional course tag for Hold & Fire kitchen pacing. */
  course?: PosCourse;
  /** Urgent preparation priority. */
  priority?: boolean;
  /** Group label («وجبة 1», «حلوى»…). */
  groupLabel?: string;
  /** When true, this line is held in the cart and not sent to kitchen until fired. */
  hold?: boolean;
}

/** Form state of the order-type specific fields (strings for inputs, converted on submit). */
export interface PosTypeDetailsDraft {
  scheduledAt: string;
  vehicleInfo: string;
  roomNumber: string;
  eventGuests: number;
  deposit: number;
  packagingNotes: string;
  /** Packaging fee in major units. */
  packagingFee: number;
  deliveryInstructions: string;
  readyStatus: 'PREPARING' | 'READY' | 'HANDED_OVER';
}

export const EMPTY_TYPE_DETAILS: PosTypeDetailsDraft = {
  scheduledAt: '', vehicleInfo: '', roomNumber: '', eventGuests: 0, deposit: 0,
  packagingNotes: '', packagingFee: 0, deliveryInstructions: '', readyStatus: 'PREPARING',
};

export interface PosDraft {
  typeDetails: PosTypeDetailsDraft;
  mode: RestaurantServiceMode;
  tableId: string;
  customerId: string;
  guestCount: number;
  orderNotes: string;
  guestName: string;
  guestPhone: string;
  deliveryZone: string;
  deliveryAddress: string;
  deliveryPhone: string;
  deliveryFee: number;
  /** موقع العميل: «lat, lng» أو رابط خرائط. */
  deliveryLocation: string;
  lines: PosCartLine[];
}

export interface HeldPosOrder {
  id: string;
  savedAt: string;
  label: string;
  draft: PosDraft;
}

export const HELD_POS_KEY = 'restaurant_pos_held_v1';

/** system_settings key backing held POS orders (see RestaurantSettingsService). */
const HELD_ORDERS_DOC_KEY = RestaurantSettingsService.DOC_KEYS.posHeldOrders;

export const MODE_LABELS: Record<RestaurantServiceMode, string> = SERVICE_MODE_LABELS;

export const KITCHEN_STATUS_LABELS: Record<string, string> = {
  NEW: 'جديد',
  PREPARING: 'قيد التحضير',
  READY: 'جاهز',
  SERVED: 'سُلِّم',
  VOID: 'ملغى',
};

export const fmt = (value: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(value || 0);

export const round2 = (value: number) => Math.round((value || 0) * 100) / 100;

export function modifierTotal(line: { modifiers: PosModifierSelection[] }): number {
  return line.modifiers.reduce((sum, m) => sum + (m.priceMinor || 0) / 100, 0);
}

/** Final per-unit price of a cart line: base (or override) + modifier prices. */
export function lineUnitPrice(line: PosCartLine): number {
  return round2((line.unitPrice ?? line.menuItem.unitPrice) + modifierTotal(line));
}

export function lineTotal(line: PosCartLine): number {
  return round2(lineUnitPrice(line) * line.quantity - (line.discount || 0));
}

export function orderItemTotal(item: RestaurantOrderItem): number {
  return item.lineTotal;
}

export function groupsForItem(item: RestaurantMenuItem, groups: RestaurantModifierGroup[]): RestaurantModifierGroup[] {
  return groups.filter((g) => item.modifierGroupIds.includes(g.id) && g.isActive);
}

export function modifierSelectionError(group: RestaurantModifierGroup, selectedCount: number): string | null {
  const minSelect = group.isRequired ? Math.max(1, group.minSelect) : group.minSelect;
  if (selectedCount < minSelect) {
    return `مجموعة «${group.name}» تتطلب اختيار ${minSelect} على الأقل`;
  }
  if (group.maxSelect > 0 && selectedCount > group.maxSelect) {
    return `مجموعة «${group.name}» تسمح بحد أقصى ${group.maxSelect}`;
  }
  return null;
}

export function cartToItemInputs(lines: PosCartLine[]) {
  return lines.map((line) => ({
    productId: line.menuItem.productId,
    menuItemId: line.menuItem.id,
    sizeId: line.sizeId,
    quantity: line.quantity,
    unitPrice: line.unitPrice,
    priceChangeReason: line.priceChangeReason,
    discount: line.discount || undefined,
    notes: line.notes || undefined,
    exclusions: (line.exclusions ?? []).map((name) => ({ name })),
    priority: line.priority ? 1 : 0,
    course: line.course ?? null,
    groupLabel: line.groupLabel ?? null,
    seatNo: line.seatNo ?? undefined,
    stockOverride: line.stockOverride,
    modifiers: line.modifiers.map((m) => ({
      modifierId: m.modifierId,
      name: m.name,
      priceMinor: m.priceMinor,
    })),
  }));
}

export function groupLinesByStation(lines: PosCartLine[]): Record<string, PosCartLine[]> {
  return lines.reduce<Record<string, PosCartLine[]>>((acc, line) => {
    const station = line.menuItem.stationName?.trim() || 'المطبخ الرئيسي';
    if (!acc[station]) acc[station] = [];
    acc[station].push(line);
    return acc;
  }, {});
}

export function loadHeldOrders(): HeldPosOrder[] {
  try {
    const doc = restaurantSettingsService.getJsonDoc<HeldPosOrder[]>(HELD_ORDERS_DOC_KEY);
    if (Array.isArray(doc)) return doc;
  } catch { /* service unavailable (e.g. signed out) — fall back to localStorage */ }
  try {
    const raw = localStorage.getItem(HELD_POS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveHeldOrders(list: HeldPosOrder[]): void {
  const fallback = () => {
    try { localStorage.setItem(HELD_POS_KEY, JSON.stringify(list)); } catch { /* storage full/blocked — held orders are best-effort */ }
  };
  // Routed so a LAN client writes the shared document on the Host; any failure keeps the list locally.
  restaurantSettingsRouted
    .saveJsonDoc(HELD_ORDERS_DOC_KEY, list, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.staff)
    .then(() => { try { localStorage.removeItem(HELD_POS_KEY); } catch { /* ignore */ } })
    .catch(fallback);
}

export function orderItemToCartLine(item: RestaurantOrderItem, menuItem?: RestaurantMenuItem): PosCartLine {
  return {
    key: `edit-${item.id}`,
    menuItem: menuItem ?? {
      id: item.menuItemId ?? `product-${item.productId}`,
      branchId: '', productId: item.productId, productName: item.productName,
      sizes: [], visibleBranchIds: [], basePrice: item.unitPrice, branchPrices: [],
      productSku: null, productBarcode: null, baseUnit: item.baseUnit,
      menuCategoryId: null, categoryName: null, description: null,
      unitPrice: item.unitPrice, imagePath: null, spiceLevel: null, allergens: null,
      isFeatured: false, sortOrder: 0, isAvailable: true, isHidden: false,
      stationId: null, stationName: item.stationName ?? null, modifierGroupIds: [],
    },
    quantity: item.quantity,
    modifiers: item.modifiers.map((m) => ({ modifierId: m.modifierId ?? undefined, name: m.name, priceMinor: m.priceMinor })),
    notes: item.notes ?? '',
    exclusions: (item.exclusions ?? []).map((x) => x.name),
    priority: item.priority > 0,
    course: item.course ?? undefined,
    groupLabel: item.groupLabel ?? undefined,
    seatNo: item.seatNo,
    discount: item.discountMinor / 100,
    unitPrice: item.unitPrice,
  };
}
