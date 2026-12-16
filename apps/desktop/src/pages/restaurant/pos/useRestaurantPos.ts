import { routeCall } from '../../../services/domains/lan/LanClientService';
import { kickCashDrawer } from '../../../services/domains/restaurant/cashDrawer';
import { resolveRestaurantPrice } from '../../../services/domains/restaurant/RestaurantPricingEngine';
import type { VoidItemSubmit } from '../shared/VoidItemModal';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseCoordinates, formatCoordinates } from '../../../utils/shared/geo';
import { useToast } from '../../../components/ui/Toast';
import { ORDER_TYPE_PROFILES } from '../../../services/domains/restaurant/restaurantConstants';
import { menuChannelForMode } from '../../../services/domains/restaurant/restaurantConstants';
import { RestaurantService, SERVICE_MODE_LABELS } from '../../../services/domains/restaurant/RestaurantService';
import { isWithinMenuItemAvailabilityWindow, RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantRecipeService } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import { CustomerService } from '../../../services/domains/customers/CustomerService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { getLanClientSnapshot, isLanClient } from '../../../services/domains/lan/LanClientService';
import {
  isHostOfflineError, loadOfflineOrders, loadOfflineBillings, newOfflineOrder, newOfflineBilling,
  saveOfflineOrders, saveOfflineBillings, type OfflineOrder, type OfflineBilling,
} from './posOfflineQueue';
import { CashierService } from '../../../services/domains/finance/CashierService';
import { SalesService } from '../../../services/domains/sales/SalesService';
import { PrintService } from '../../../services/shared/PrintService';
import { createRoutedRestaurantPrintFailureService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import { printKitchenTicketsByStation, printKitchenModificationTicket, type KotPrintFailure } from '../../../services/domains/restaurant/kitchenTicketPrinter';
import { printOrderTypeTickets, orderTypeHeaderLines, extraChannelsFor, loadPrintRouting } from '../../../services/domains/restaurant/orderTypePrinting';
import { stockPolicyService, type StockShortagePolicy } from '../../../services/domains/restaurant/StockPolicyService';
import { notifyRestaurantKdsUpdate } from '../../../services/domains/restaurant/restaurantEvents';
import { SettingsService } from '../../../services/domains/config/SettingsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { restaurantSettingsService, RESTAURANT_SETTINGS_DEFAULTS, type RestaurantOperationalSettings } from '../../../services/domains/restaurant/RestaurantSettingsService';
import { type BillTip } from '../../../services/domains/restaurant/billAdjustments';
import { RESTAURANT_TAX_RULES_DEFAULTS } from '../../../services/domains/restaurant/restaurantTax';
import { computeBillPreview, manualDiscountAmount, presetDiscount } from './posTotals';
import { blockedReason, ruleViolations, SIZE_PREFIX, TEMPERATURE_LABELS, TEMPERATURE_PREFIX, isTemperatureCode } from '../../../services/domains/restaurant/modifierRules';
import {
  FavoriteCombo, defaultModifierSelection, hasMandatoryChoices, loadFavorites, matchesQuery, saveFavorites, searchScore, unavailableReason,
  type PosFavorites,
} from './posCatalog';
import { extractApprovalId, isApprovalRequiredError } from '../shared/approvalError';
import { getRestaurantBehavior, type RestaurantBehaviorProfile } from '../../../config/restaurantOperatingModels';
import {
  openRestaurantCustomerDisplay,
  type RestaurantCustomerDisplay,
  type RestaurantDisplaySnapshot,
} from './restaurantCustomerDisplay';
import type { ThermalReceiptOptions } from '../../../services/shared/PrintService/receiptOptions';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import type { CashShift } from '../../../types/treasury/cash';
import type { Customer } from '../../../types/parties';
import type { SalesInvoice } from '../../../types';
import type { Warehouse } from '../../../types';
import type {
  RestaurantMenuCategory,
  RestaurantMenuItem,
  RestaurantModifierGroup,
  RestaurantOrder,
  RestaurantOrderItem,
  RestaurantCourse,
  RestaurantServiceMode,
  RestaurantTable,
  TemperatureCode,
} from '../../../services/domains/restaurant/types';
import {
  HELD_POS_KEY, cartToItemInputs, groupsForItem, lineTotal, lineUnitPrice,
  loadHeldOrders, modifierSelectionError, modifierTotal, orderItemToCartLine, round2, saveHeldOrders, fmt, COURSE_LABELS,
  EMPTY_TYPE_DETAILS, type HeldPosOrder, type PosCartLine, type PosDraft, type PosModifierSelection, type PosTypeDetailsDraft,
} from './posShared';

export type PosPaymentType = 'CASH' | 'CARD' | 'WALLET' | 'BANK_TRANSFER' | 'CHEQUE' | 'CREDIT' | 'MIXED';

export interface ItemModalState {
  item: RestaurantMenuItem;
  /** When set, the modal edits this existing order line instead of adding a cart line. */
  editItem?: RestaurantOrderItem;
  /** When set, the modal edits this unsent cart line. */
  editCartKey?: string;
}

export interface PosConfirmDialog {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export interface PosPromptDialog {
  title: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  /** Mask the input (e.g. manager PIN entry). */
  secret?: boolean;
  danger?: boolean;
  confirmLabel?: string;
  onSubmit: (value: string) => void;
}

const EMPTY_DRAFT: PosDraft = {
  mode: 'COUNTER',
  typeDetails: EMPTY_TYPE_DETAILS,
  tableId: '',
  customerId: '',
  guestCount: 1,
  orderNotes: '',
  guestName: '',
  guestPhone: '',
  deliveryZone: '',
  deliveryAddress: '',
  deliveryPhone: '',
  deliveryFee: 0,
  deliveryLocation: '',
  lines: [],
};

/** Temperature code stored in a line's «الحرارة: X» modifier (or ''). */
function tempCodeFromModifiers(mods: Array<{ name: string }>): TemperatureCode | '' {
  const label = mods.find((m) => m.name.startsWith(TEMPERATURE_PREFIX))?.name.slice(TEMPERATURE_PREFIX.length);
  const code = Object.entries(TEMPERATURE_LABELS).find(([, l]) => l === label)?.[0];
  return isTemperatureCode(code) ? code : '';
}

function buildTypeDetails(d: PosTypeDetailsDraft) {
  return {
    scheduledAt: d.scheduledAt ? new Date(d.scheduledAt).toISOString() : null,
    vehicleInfo: d.vehicleInfo,
    roomNumber: d.roomNumber,
    eventGuests: d.eventGuests > 0 ? Math.round(d.eventGuests) : null,
    depositMinor: Math.max(0, Math.round((d.deposit || 0) * 100)),
    packagingNotes: d.packagingNotes,
    packagingFeeMinor: Math.max(0, Math.round((d.packagingFee || 0) * 100)),
    deliveryInstructions: d.deliveryInstructions,
    readyStatus: d.readyStatus,
  };
}

/** ISO → value for <input type="datetime-local"> (local time). */
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function typeDetailsToDraft(t: RestaurantOrder['typeDetails'] | undefined): PosTypeDetailsDraft {
  if (!t) return EMPTY_TYPE_DETAILS;
  return {
    scheduledAt: toLocalInput(t.scheduledAt), vehicleInfo: t.vehicleInfo ?? '', roomNumber: t.roomNumber ?? '',
    eventGuests: t.eventGuests ?? 0, deposit: (t.depositMinor ?? 0) / 100,
    packagingNotes: t.packagingNotes ?? '', packagingFee: (t.packagingFeeMinor ?? 0) / 100, deliveryInstructions: t.deliveryInstructions ?? '', readyStatus: t.readyStatus,
  };
}

const PAYMENT_LABELS: Record<PosPaymentType, string> = {
  CASH: 'نقدي', CARD: 'بطاقة', WALLET: 'محفظة إلكترونية',
  BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك', CREDIT: 'آجل', MIXED: 'دفع مختلط',
};

let lineKeySeq = 0;
const nextLineKey = () => `line-${Date.now()}-${++lineKeySeq}`;

export function useRestaurantPos() {
  const toast = useToast();
  const [kotFailures, setKotFailures] = useState<KotPrintFailure[]>([]);
  const printFailureService = useMemo(() => createRoutedRestaurantPrintFailureService(), []);
  const addKotFailures = useCallback((failed: KotPrintFailure[]) => {
    setKotFailures((list) => [...list, ...failed]);
    for (const f of failed) void printFailureService.record(f.stationName, f.error).catch(() => { /* alerting must never block printing */ });
  }, [printFailureService]);
  const retryKotFailure = useCallback(async (f: KotPrintFailure) => {
    const ok = await f.retry();
    if (ok) {
      void printFailureService.resolveStation(f.stationName).catch(() => { /* best effort */ });
      setKotFailures((list) => list.filter((x) => x !== f));
      toast.success(`تمت طباعة تذكرة ${f.stationName}`);
    } else {
      toast.error(`تعذرت طباعة تذكرة ${f.stationName}`, f.error);
    }
  }, [toast, printFailureService]);
  const dismissKotFailure = useCallback((f: KotPrintFailure) => {
    setKotFailures((list) => list.filter((x) => x !== f));
    void printFailureService.resolveStation(f.stationName).catch(() => { /* best effort */ });
  }, [printFailureService]);
  const restaurant = useMemo(() => new RestaurantService(), []);
  const menuService = useMemo(() => new RestaurantMenuService(), []);
  const deliveryService = useMemo(() => new RestaurantDeliveryService(), []);
  const engagementService = useMemo(() => new RestaurantEngagementService(), []);
  const deliveryZones = useMemo(() => {
    try { return deliveryService.getZones().filter((z) => z.isActive); } catch { return []; }
  }, [deliveryService]);
  const customersService = useMemo(() => new CustomerService(), []);
  const inventoryService = useMemo(() => new InventoryService(), []);
  const cashierService = useMemo(() => new CashierService(), []);
  const salesService = useMemo(() => new SalesService(), []);
  const recipeService = useMemo(() => new RestaurantRecipeService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const branchAccess = useMemo(() => new BranchAccessService(), []);
  const stockPolicy = useMemo(() => stockPolicyService, []);

  const [loading, setLoading] = useState(true);
  const [categories, setCategories] = useState<RestaurantMenuCategory[]>([]);
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [groups, setGroups] = useState<RestaurantModifierGroup[]>([]);
  const [tables, setTables] = useState<RestaurantTable[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [enabledModes, setEnabledModes] = useState<Record<RestaurantServiceMode, boolean>>({
    DINE_IN: true, TAKEAWAY: true, DELIVERY: true, COUNTER: true,
    PICKUP: false, DRIVE_THRU: false, CURBSIDE: false, ROOM_SERVICE: false, CATERING: false, QR: false,
  });
  const [behavior, setBehavior] = useState<RestaurantBehaviorProfile>(() => getRestaurantBehavior('FULL_SERVICE'));
  const [servicePct, setServicePct] = useState(0);
  const [taxPct, setTaxPct] = useState(0);
  const [actor, setActor] = useState(AuthService.getCurrentUser());
  const [branchName, setBranchName] = useState('');
  const [activeShift, setActiveShift] = useState<CashShift | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  const [order, setOrder] = useState<RestaurantOrder | null>(null);
  const [draft, setDraft] = useState<PosDraft>({ ...EMPTY_DRAFT });
  const [discountPct, setDiscountPct] = useState(0);
  const [discountFixed, setDiscountFixed] = useState(0);
  const [discountReason, setDiscountReason] = useState('');
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(true);
  const [openOrders, setOpenOrders] = useState<RestaurantOrder[]>([]);
  const [heldOrders, setHeldOrders] = useState<HeldPosOrder[]>(() => loadHeldOrders());
  const [offlineOrders, setOfflineOrders] = useState<OfflineOrder[]>([]);
  const [offlineBillings, setOfflineBillings] = useState<OfflineBilling[]>([]);

  const [quickView, setQuickView] = useState<'ALL' | 'FAVORITES' | 'RECENT' | 'BEST' | 'OFFERS'>('ALL');
  const [favorites, setFavorites] = useState<PosFavorites>(() => loadFavorites(AuthService.getCurrentUser()?.id ?? ''));
  const [salesStats, setSalesStats] = useState<Array<{ menuItemId: string; quantity: number; lastSoldAt: string }>>([]);
  const [modalTemp, setModalTemp] = useState<TemperatureCode | ''>('');
  const [itemModal, setItemModal] = useState<ItemModalState | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [modalNotes, setModalNotes] = useState('');
  const [modalExclusions, setModalExclusions] = useState<string[]>([]);
  const [modalSeat, setModalSeat] = useState<number | ''>('');
  const [modalDiscount, setModalDiscount] = useState(0);
  const [modalPrice, setModalPrice] = useState('');
  const [modalSizeId, setModalSizeId] = useState('');
  const [modalMods, setModalMods] = useState<Record<string, string[]>>({});

  const [pendingOpen, setPendingOpen] = useState(false);
  const [discountModalOpen, setDiscountModalOpen] = useState(false);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<PosPaymentType>('CASH');
  const [cashReceived, setCashReceived] = useState('');
  /** Terminal / wallet / transfer reference per method + explicit "confirmed on terminal" flag. */
  const [paymentRefs, setPaymentRefs] = useState<Record<string, string>>({});
  const [terminalConfirmed, setTerminalConfirmed] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Record<string, number>>({ CASH: 0, CARD: 0, BANK_TRANSFER: 0, CHEQUE: 0, WALLET: 0 });
  const [splitBillMode, setSplitBillMode] = useState(false);
  const [billItemIds, setBillItemIds] = useState<Set<string>>(new Set());
  const [receipt, setReceipt] = useState<(SalesInvoice & { items: any[] }) | null>(null);
  const [processing, setProcessing] = useState(false);
  const [discountApprovalId, setDiscountApprovalId] = useState('');
  const [approvalRetry, setApprovalRetry] = useState<{ approvalId: string; message: string } | null>(null);
  const defaultPrepMinutes = useMemo(() => { try { return restaurantSettingsService.getSettings().defaultPrepMinutes || 0; } catch { return 0; } }, []);
  const [policy, setPolicy] = useState<RestaurantOperationalSettings>(() => ({
    serviceChargePct: 0, taxPct: 0, defaultDeliveryFee: 0,
    enableDineIn: true, enableTakeaway: true, enableDelivery: true, enableCounter: true,
    enablePickup: false, enableDriveThru: false, enableCurbside: false, enableRoomService: false, enableCatering: false, enableQrOrder: false,
    tipsEnabled: RESTAURANT_SETTINGS_DEFAULTS.tipsEnabled, waiterCommissionPct: 0, tipPresets: [5, 10, 15],
    roundingMode: RESTAURANT_SETTINGS_DEFAULTS.roundingMode,
    receiptHeader: '', receiptFooter: '', receiptShowTax: true, receiptShowServiceCharge: true,
  }));
  const [tip, setTip] = useState<BillTip | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponAppliedAmt, setCouponAppliedAmt] = useState(0);
  const [couponBusy, setCouponBusy] = useState(false);
  const [giftCard, setGiftCard] = useState<{ code: string; balance: number } | null>(null);
  const [giftBusy, setGiftBusy] = useState(false);
  const [loyaltyRedeemValue, setLoyaltyRedeemValue] = useState(0);
  const [receiptMeta, setReceiptMeta] = useState<{ serviceAmt: number; tipAmt: number; roundingAmt: number } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<PosConfirmDialog | null>(null);
  const [voidTarget, setVoidTarget] = useState<RestaurantOrderItem | null>(null);
  const [promptDialog, setPromptDialog] = useState<PosPromptDialog | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const can = useCallback(
    (permission: string) => PermissionService.can(actor, permission),
    [actor]
  );

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCategories(menuService.getCategories().filter((c) => c.isActive));
      try { setSalesStats(menuService.getItemSalesStats(30)); } catch { /* stats are optional */ }
      setMenuItems(menuService.getMenuItems({ availableOnly: false, includeHidden: false })
        .filter((item) => isWithinMenuItemAvailabilityWindow(item.availableFrom, item.availableUntil)));
      setGroups(menuService.getModifierGroups().filter((g) => g.isActive));
      setTables(restaurant.getTables().filter((t) => t.isActive));
      setCustomers(customersService.getAllCustomers());
      setWarehouses(inventoryService.getAllWarehouses());
      setOpenOrders(restaurant.getOpenOrders());
      const user = AuthService.getCurrentUser();
      setActor(user);
      try {
        const operational = restaurantSettingsService.getOperationalSettings();
        setServicePct(operational.serviceChargePct);
        const configuredTax = Number(SettingsService.getSettings().defaultTaxPercentage ?? 0) || 0;
        setTaxPct(operational.taxPct || configuredTax);
        setEnabledModes({
          DINE_IN: operational.enableDineIn,
          TAKEAWAY: operational.enableTakeaway,
          DELIVERY: operational.enableDelivery,
          COUNTER: operational.enableCounter,
          // Extended order types are opt-in (enabled in restaurant settings).
          PICKUP: operational.enablePickup,
          DRIVE_THRU: operational.enableDriveThru,
          CURBSIDE: operational.enableCurbside,
          ROOM_SERVICE: operational.enableRoomService,
          CATERING: operational.enableCatering,
          QR: operational.enableQrOrder,
        });
      } catch { /* settings optional */ }
      try {
        setBehavior(getRestaurantBehavior(SettingsService.getValue('restaurant.operating_model') || 'FULL_SERVICE'));
      } catch { /* defaults */ }
      try { setPolicy(restaurantSettingsService.getOperationalSettings()); } catch { /* defaults */ }
      try { setLoyaltyRedeemValue(restaurantSettingsService.getPolicySettings().loyaltyRedeemValue); } catch { /* defaults */ }
      try {
        const branches = branchAccess.getSelectableBranches(user ?? undefined);
        const currentId = branchAccess.getCurrentBranchId(user ?? undefined);
        setBranchName(branches.find((b) => b.id === currentId)?.name ?? branches[0]?.name ?? '');
      } catch { /* branch optional */ }
      setActiveShift(user ? await cashierService.getActiveShiftAsync(user.id) : null);
    } catch (e: any) {
      toast.error('تعذر تحميل بيانات نقطة البيع', e?.message);
    } finally {
      setLoading(false);
    }
  }, [restaurant, menuService, customersService, inventoryService, cashierService, branchAccess, toast]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => {
      window.removeEventListener('online', on);
      window.removeEventListener('offline', off);
    };
  }, []);

  useEffect(() => {
    if (!draft.customerId && customers.length) {
      const walkIn = customers.find((c) => c.name.includes('نقدي')) ?? customers[0];
      if (walkIn) setDraft((d) => ({ ...d, customerId: walkIn.id }));
    }
  }, [customers, draft.customerId]);

  // ── Catalog ──────────────────────────────────────────────────────────────

  // قواعد التسعير الزمني: تُعاد قراءتها كل دقيقة فتبدأ/تنتهي النوافذ دون إعادة تحميل.
  const [priceClock, setPriceClock] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setPriceClock((x) => x + 1), 60_000);
    return () => clearInterval(t);
  }, []);
  const timeRules = useMemo(() => {
    try { return restaurantSettingsService.getTimePriceRules(); } catch { return []; }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [priceClock]);

  const effectivePriceMap = useMemo(() => {
    try {
      const branchId = order?.branchId || tables[0]?.branchId || '';
      if (!branchId) return {};
      return menuService.resolveEffectivePriceMap(branchId, menuChannelForMode(draft.mode));
    } catch {
      return {};
    }
  }, [menuService, order?.branchId, tables, draft.mode]);

  const catalog = useMemo(() => {
    const q = search.trim();
    const statsById = new Map(salesStats.map((x) => [x.menuItemId, x]));
    const offerIds = new Set<string>();
    let items = menuItems
      .filter((item) => {
        if (categoryId !== 'ALL' && item.menuCategoryId !== categoryId) return false;
        if (item.serviceModes && !item.serviceModes.includes(menuChannelForMode(draft.mode))) return false;
        if (featuredOnly && !item.isFeatured) return false;
        if (availableOnly && (!item.isAvailable || item.isHidden)) return false;
        return !q || matchesQuery(item, q);
      })
      .map((item) => {
        let adjusted = item.unitPrice;
        try {
          const menus = restaurantSettingsService.getMultiMenus();
          const activeMenu = menus.find((m) => m.active && m.priceAdjPct !== 0);
          adjusted = resolveRestaurantPrice({
            branchId: order?.branchId || tables[0]?.branchId || '',
            channel: menuChannelForMode(draft.mode),
            productId: item.productId,
            categoryId: item.menuCategoryId ?? null,
            basePrice: item.unitPrice,
            priceMap: effectivePriceMap,
            timeRules,
            menuAdjustPct: activeMenu?.priceAdjPct ?? 0,
          }).price;
        } catch { /* pricing rules optional */ }
        if (adjusted < item.unitPrice - 0.001) offerIds.add(item.id);
        return adjusted !== item.unitPrice ? { ...item, unitPrice: adjusted } : item;
      });
    if (quickView === 'FAVORITES') items = items.filter((i) => favorites.itemIds.includes(i.id));
    else if (quickView === 'OFFERS') items = items.filter((i) => offerIds.has(i.id));
    else if (quickView === 'BEST') {
      items = items.filter((i) => (statsById.get(i.id)?.quantity ?? 0) > 0)
        .sort((a, b) => (statsById.get(b.id)?.quantity ?? 0) - (statsById.get(a.id)?.quantity ?? 0));
    } else if (quickView === 'RECENT') {
      items = items.filter((i) => statsById.has(i.id))
        .sort((a, b) => (statsById.get(b.id)!.lastSoldAt).localeCompare(statsById.get(a.id)!.lastSoldAt))
        .slice(0, 24);
    }
    if (q) items = [...items].sort((a, b) => searchScore(b, q) - searchScore(a, q));
    return { items, offerIds };
  }, [menuItems, effectivePriceMap, timeRules, search, categoryId, featuredOnly, availableOnly, draft.mode, quickView, favorites, salesStats]);
  const visibleItems = catalog.items;
  const offerIds = catalog.offerIds;

  /** Top sellers (by units over the last 30 days): the best ~10 % of items that sold at all. */
  const bestSellerIds = useMemo(() => {
    const sold = [...salesStats].filter((x) => x.quantity > 0).sort((a, b) => b.quantity - a.quantity);
    return new Set(sold.slice(0, Math.max(1, Math.min(10, Math.ceil(sold.length * 0.1)))).map((x) => x.menuItemId));
  }, [salesStats]);

  /** Items whose recipe ingredients are short for one portion (only when the stock policy is on). */
  const stockOutIds = useMemo(() => {
    const out = new Set<string>();
    try {
      if (!stockPolicy.getSettings().enabled) return out;
      for (const item of menuItems.slice(0, 250)) {
        try { if (!recipeService.checkIngredientStock(item.id, null, 1).ok) out.add(item.id); } catch { /* no recipe */ }
      }
    } catch { /* advisory */ }
    return out;
  }, [menuItems, stockPolicy, recipeService]);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === draft.customerId) ?? null,
    [customers, draft.customerId]
  );

  // ── Order items (non-void) ──────────────────────────────────────────────

  const orderItems = useMemo(
    () => (order?.items ?? []).filter((i) => i.kitchenStatus !== 'VOID'),
    [order]
  );

  // Loyalty redemption value on this bill (points × configured value, capped by the offers already applied).
  const loyaltyRedeemed = useMemo(() => {
    if (!order?.customerId) return 0;
    let value = loyaltyRedeemValue;
    if (!value) {
      try { value = restaurantSettingsService.getPolicySettings().loyaltyRedeemValue; } catch { return 0; }
    }
    try {
      const balance = engagementService.getLoyaltyBalance(order.customerId);
      if (!balance || !value) return 0;
      const offered = Math.floor(balance) * value;
      if (offered <= 0) return 0;
      const subtotal = round2(orderItems.reduce((sum, i) => sum + i.lineTotal, 0));
      const manual = manualDiscountAmount(subtotal, discountPct, discountFixed);
      const afterCoupon = round2(subtotal - manual - round2(Math.min(Math.max(0, subtotal - manual), couponAppliedAmt)));
      return round2(Math.min(offered, Math.max(0, afterCoupon)));
    } catch { return 0; }
  }, [order, orderItems, discountPct, discountFixed, couponAppliedAmt, loyaltyRedeemValue, engagementService]);

  const loyaltyBalance = useMemo(() => {
    if (!selectedCustomer?.id) return 0;
    try { return engagementService.getLoyaltyBalance(selectedCustomer.id); } catch { return 0; }
  }, [selectedCustomer, engagementService]);

  const warehouseId = warehouses[0]?.id ?? '';

  // ── Totals ───────────────────────────────────────────────────────────────

  const cartSubtotal = useMemo(
    () => round2(draft.lines.reduce((sum, l) => sum + lineTotal(l), 0)),
    [draft.lines]
  );

  const pendingServeCount = useMemo(
    () => orderItems.filter((i) => i.kitchenStatus !== 'SERVED').length,
    [orderItems]
  );

  /** Order-type rules: whether service charge / tax apply to the active order type. */
  const typeProfile = ORDER_TYPE_PROFILES[order?.serviceMode ?? draft.mode];
  const taxRules = useMemo(() => { try { return restaurantSettingsService.getTaxRules(); } catch { return RESTAURANT_TAX_RULES_DEFAULTS; } }, [payOpen, order?.id]);
  const effServicePct = typeProfile.serviceCharge ? servicePct : 0;
  const effTaxPct = typeProfile.tax ? taxPct : 0;

  /** Preview of the invoice for the current billable set (full order or selected subset). */
  const billPreview = useCallback((items: RestaurantOrderItem[], isFull: boolean) => computeBillPreview(items, isFull, {
    discountPct, discountFixed, couponAppliedAmt, loyaltyRedeemed, servicePct: effServicePct, taxPct: effTaxPct, taxRules, extraTaxes: typeProfile.tax,
    deliveryFee: order?.deliveryFee ?? 0, packagingFee: (order?.typeDetails.packagingFeeMinor ?? 0) / 100, tip, tipsEnabled: policy.tipsEnabled, roundingMode: policy.roundingMode,
  }), [taxRules, typeProfile.tax, discountPct, discountFixed, effServicePct, effTaxPct, order?.deliveryFee, order?.typeDetails.packagingFeeMinor, tip, policy.tipsEnabled, policy.roundingMode, couponAppliedAmt, loyaltyRedeemed]);

  const fullBillPreview = useMemo(
    () => (order ? billPreview(orderItems, true) : null),
    [order, orderItems, billPreview]
  );

  const splitPreview = useMemo(() => {
    if (!splitBillMode || !order) return null;
    const items = orderItems.filter((i) => billItemIds.has(i.id));
    return billPreview(items, false);
  }, [splitBillMode, order, orderItems, billItemIds, billPreview]);

  const activeBillPreview = splitPreview ?? fullBillPreview;

  /** Gift card applied to the current bill (paid as a WALLET leg referenced GC:<code>). */
  const giftApplied = giftCard && activeBillPreview ? round2(Math.min(giftCard.balance, activeBillPreview.total)) : 0;
  /** Preview shown in the payment modal: the amount still due after the gift card. */
  const payPreview = activeBillPreview && giftApplied > 0
    ? { ...activeBillPreview, total: round2(activeBillPreview.total - giftApplied) }
    : activeBillPreview;
  useEffect(() => { if (!payOpen) setGiftCard(null); }, [payOpen]);

  // ── Customer display (second screen) ────────────────────────────────────

  const customerDisplayRef = useRef<RestaurantCustomerDisplay | null>(null);
  const [customerDisplayOpen, setCustomerDisplayOpen] = useState(false);

  const customerDisplaySnapshot = useMemo<RestaurantDisplaySnapshot>(() => {
    const mode = order?.serviceMode ?? draft.mode;
    const tableId = order?.tableId ?? draft.tableId;
    const tableLabel = tables.find((t) => t.id === tableId)?.tableNumber != null
      ? `طاولة ${tables.find((t) => t.id === tableId)?.tableNumber}`
      : null;
    const sentItems = orderItems.map((i) => ({
      name: i.productName,
      qty: i.quantity,
      modifiers: (i.modifiers ?? []).map((m) => m.name).filter(Boolean).join('، '),
      notes: i.notes ?? '',
      price: i.unitPrice,
      lineTotal: i.lineTotal,
    }));
    const cartItems = draft.lines.map((l) => ({
      name: l.menuItem.productName,
      qty: l.quantity,
      modifiers: l.modifiers.map((m) => m.name).filter(Boolean).join('، '),
      notes: l.notes ?? '',
      price: lineUnitPrice(l),
      lineTotal: lineTotal(l),
    }));
    const items = [...sentItems, ...cartItems];
    const phase = receipt ? 'PAID' : items.length > 0 ? (orderItems.length > 0 ? 'SENT' : 'CART') : 'WAITING';
    const preview = activeBillPreview;
    const cartOnlyTotal = cartSubtotal;
    const subtotal = preview?.subtotal ?? cartOnlyTotal;
    const discount = preview ? round2(preview.discountAmt + preview.couponAmt + preview.loyaltyAmt) : 0;
    const service = preview?.serviceAmt ?? 0;
    const tax = preview?.taxAmt ?? 0;
    const deliveryFee = preview?.delivery ?? (mode === 'DELIVERY' ? draft.deliveryFee : 0);
    const total = preview?.total ?? cartOnlyTotal;
    const paid = receipt
      ? round2(preview?.total ?? total)
      : paymentType === 'CASH' && cashReceived !== ''
        ? Math.max(0, Number(cashReceived) || 0)
        : total;
    const change = Math.max(0, round2(paid - total));
    return {
      phase,
      restaurantName: SettingsService.getValue('showroomName') || branchName || 'مطعم',
      tableLabel,
      serviceModeLabel: SERVICE_MODE_LABELS[mode] ?? mode,
      guestCount: order?.guestCount ?? draft.guestCount,
      orderNumber: order?.orderNumber ?? null,
      items,
      subtotal,
      discount,
      service,
      tax,
      deliveryFee,
      total,
      paymentLabel: receipt || payOpen ? (PAYMENT_LABELS[paymentType] ?? null) : null,
      paid: phase === 'PAID' ? paid : 0,
      change: phase === 'PAID' ? change : 0,
    };
  }, [receipt, order, orderItems, draft.lines, draft.mode, draft.tableId, draft.guestCount, draft.deliveryFee,
    activeBillPreview, cartSubtotal, tables, branchName, paymentType, payOpen, cashReceived]);

  // Push every snapshot change to the customer window while it is open.
  useEffect(() => {
    const display = customerDisplayRef.current;
    if (!display) return;
    if (display.closed) {
      customerDisplayRef.current = null;
      setCustomerDisplayOpen(false);
      return;
    }
    display.push(customerDisplaySnapshot);
  }, [customerDisplaySnapshot]);

  // Never leave a stray customer window behind when leaving the POS.
  useEffect(() => () => {
    customerDisplayRef.current?.close();
    customerDisplayRef.current = null;
  }, []);

  const toggleCustomerDisplay = useCallback(() => {
    const existing = customerDisplayRef.current;
    if (existing && !existing.closed) {
      existing.close();
      customerDisplayRef.current = null;
      setCustomerDisplayOpen(false);
      return;
    }
    const display = openRestaurantCustomerDisplay();
    if (!display) {
      toast.error('تعذر فتح شاشة العميل', 'اسمح بالنوافذ المنبثقة (Pop-ups) من المتصفح.');
      return;
    }
    customerDisplayRef.current = display;
    setCustomerDisplayOpen(true);
    display.push(customerDisplaySnapshot);
  }, [customerDisplaySnapshot, toast]);

  // ── Coupons ──────────────────────────────────────────────────────────────

  const clearCoupon = useCallback(() => {
    setCouponCode('');
    setCouponAppliedAmt(0);
  }, []);

  /** Validates a coupon against the current order and applies its discount to the preview. */
  const applyCoupon = useCallback(async (rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) { clearCoupon(); return; }
    if (!order) { toast.error('لا يوجد طلب لتطبيق الكوبون'); return; }
    const subtotal = round2(orderItems.reduce((sum, i) => sum + i.lineTotal, 0));
    const manualDiscount = manualDiscountAmount(subtotal, discountPct, discountFixed);
    setCouponBusy(true);
    try {
      const result = await engagementService.validateCoupon(code, round2(subtotal - manualDiscount), order.branchId);
      setCouponCode(code);
      setCouponAppliedAmt(round2(result.discount));
      toast.success(`تم تطبيق الكوبون ${code}`, `خصم ${fmt(result.discount)}`);
    } catch (e: any) {
      clearCoupon();
      toast.error('كوبون غير صالح', e?.message);
    } finally {
      setCouponBusy(false);
    }
  }, [order, orderItems, discountPct, discountFixed, engagementService, clearCoupon, toast]);

  const clearGiftCard = useCallback(() => setGiftCard(null), []);

  /** Looks up a gift card and applies its balance (up to the bill total) as a payment. */
  const applyGiftCard = useCallback((rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) { setGiftCard(null); return; }
    setGiftBusy(true);
    try {
      const card = restaurant.lookupGiftCard(code);
      if (card.status !== 'ACTIVE') throw new Error(card.status === 'REDEEMED' ? 'البطاقة مستنفدة.' : 'البطاقة ملغاة.');
      if (card.expired) throw new Error('البطاقة منتهية الصلاحية.');
      if (card.balance <= 0) throw new Error('لا يوجد رصيد في البطاقة.');
      setGiftCard({ code: card.code, balance: card.balance });
      toast.success(`بطاقة ${card.code}`, `الرصيد ${fmt(card.balance)}`);
    } catch (e: any) {
      setGiftCard(null);
      toast.error('بطاقة هدية غير صالحة', e?.message);
    } finally {
      setGiftBusy(false);
    }
  }, [restaurant, toast]);

  const discountPolicy = useMemo(() => {
    try { return restaurantSettingsService.getDiscountPolicy(); } catch { return { roleMaxPct: {}, allowStacking: false, requireReason: false, presets: [] }; }
  }, [payOpen, discountModalOpen]);
  const isAdminActor = actor?.role === 'ADMIN' || actor?.role === 'SUPER_ADMIN';
  /** Highest manual discount (% of items) the current role may grant; null = unlimited. */
  const discountLimitPct: number | null = isAdminActor ? null : (discountPolicy.roleMaxPct[actor?.role ?? ''] ?? null);

  /** Applies a manual discount (percent or fixed). Coupons and manual discounts are exclusive unless the policy allows stacking. */
  const applyManualDiscount = useCallback((d: { type: 'PERCENT' | 'FIXED'; value: number; reason: string }) => {
    const subtotal = round2(orderItems.filter((i) => i.kitchenStatus !== 'VOID').reduce((sum, i) => sum + i.lineTotal, 0));
    const amount = d.type === 'FIXED' ? d.value : subtotal * (d.value / 100);
    if (!(d.value > 0)) { toast.error('أدخل قيمة الخصم'); return false; }
    if (d.type === 'PERCENT' && d.value > 100) { toast.error('النسبة لا تتجاوز 100%'); return false; }
    if (amount > subtotal + 0.001) { toast.error('الخصم أكبر من قيمة الأصناف'); return false; }
    if (!d.reason.trim()) { toast.error('سبب الخصم مطلوب'); return false; }
    if (discountLimitPct !== null && subtotal > 0 && (amount / subtotal) * 100 > discountLimitPct + 0.001) {
      toast.error(`الحد الأقصى للخصم لدورك ${discountLimitPct}%`); return false;
    }
    if (couponCode && !discountPolicy.allowStacking) clearCoupon();
    setDiscountPct(d.type === 'PERCENT' ? d.value : 0);
    setDiscountFixed(d.type === 'FIXED' ? d.value : 0);
    setDiscountReason(d.reason.trim());
    return true;
  }, [orderItems, discountLimitPct, couponCode, discountPolicy.allowStacking, clearCoupon, toast]);

  /** Presets that currently apply (or why not), with the value computed over the matching lines. */
  const discountPresets = useMemo(() => {
    if (!discountModalOpen) return [];
    let loyaltyPoints = 0;
    try { loyaltyPoints = order?.customerId ? engagementService.getLoyaltyBalance(order.customerId) : 0; } catch { /* none */ }
    const ctx = {
      lines: orderItems.filter((i) => i.kitchenStatus !== 'VOID').map((i) => ({
        menuItemId: i.menuItemId,
        menuCategoryId: menuItems.find((m) => m.id === i.menuItemId)?.menuCategoryId ?? null,
        lineTotal: i.lineTotal,
      })),
      paymentType, loyaltyPoints,
    };
    return discountPolicy.presets.filter((pr) => pr.active).map((pr) => ({ preset: pr, result: presetDiscount(pr, ctx) }));
  }, [discountModalOpen, discountPolicy.presets, orderItems, menuItems, paymentType, order?.customerId, engagementService]);

  const removeDiscount = useCallback(() => {
    setDiscountPct(0); setDiscountFixed(0); setDiscountReason(''); setDiscountApprovalId('');
    clearCoupon();
  }, [clearCoupon]);

  // ── Draft helpers ────────────────────────────────────────────────────────

  const patchDraft = useCallback((patch: Partial<PosDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  }, []);
  const patchTypeDetails = useCallback((patch: Partial<PosTypeDetailsDraft>) => {
    setDraft((d) => ({ ...d, typeDetails: { ...d.typeDetails, ...patch } }));
  }, []);

  const resetForNewOrder = useCallback(() => {
    setOrder(null);
    setDraft({ ...EMPTY_DRAFT, mode: behavior.defaultServiceMode });
    setBillItemIds(new Set());
    setSplitBillMode(false);
    setCouponCode('');
    setCouponAppliedAmt(0);
    setDiscountPct(0); setDiscountFixed(0); setDiscountReason(''); setDiscountApprovalId('');
  }, [behavior.defaultServiceMode]);

  const newOrder = useCallback(() => {
    const dirty = draft.lines.length > 0 || order;
    const proceed = () => {
      resetForNewOrder();
      toast.success('طلب جديد');
    };
    if (dirty) {
      setConfirmDialog({
        title: 'بدء طلب جديد',
        message: 'الطلب الحالي سيبقى في الطلبات المعلقة إن كان مفتوحاً.',
        confirmLabel: 'طلب جديد',
        onConfirm: proceed,
      });
      return;
    }
    proceed();
  }, [draft.lines.length, order, resetForNewOrder, toast]);

  // ── Cart (unsent lines) ──────────────────────────────────────────────────

  const addCartLine = useCallback((line: PosCartLine) => {
    setDraft((d) => ({ ...d, lines: [...d.lines, line] }));
  }, []);

  const updateCartLine = useCallback((key: string, patch: Partial<PosCartLine>) => {
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  }, []);

  const removeCartLine = useCallback((key: string) => {
    setDraft((d) => ({ ...d, lines: d.lines.filter((l) => l.key !== key) }));
  }, []);

  const clearCart = useCallback(() => {
    setDraft((d) => ({ ...d, lines: [] }));
  }, []);

  /** Submit cart lines to the kitchen: creates the order or appends to the open one. */
  /** Host unreachable: keep the NEW order locally, print the kitchen ticket, replay when the Host is back. */
  const queueOfflineOrder = useCallback(async (input: Record<string, unknown>, lines: PosCartLine[], submittedKeys: Set<string>) => {
    const entry = newOfflineOrder(input, { ...draft, lines: lines.map((l) => ({ ...l })) });
    try {
      const next = [...await loadOfflineOrders(), entry];
      await saveOfflineOrders(next);
      setOfflineOrders(next);
    } catch (error) {
      toast.error('تعذر حفظ الطلب محلياً', error instanceof Error ? error.message : 'مخزن الطلبات غير متاح — لم يُرسل الطلب.');
      return;
    }
    setDraft((d) => ({ ...d, lines: d.lines.filter((l) => !submittedKeys.has(l.key)) }));
    toast.warning(
      `لا يوجد اتصال بالجهاز الرئيسي — حُفظ الطلب ${entry.localNumber} محلياً`,
      'طُبعت تذكرة المطبخ، وسيُرسل الطلب تلقائياً عند عودة الاتصال. الدفع غير متاح قبل ذلك.',
    );
    const tableNo = tables.find((t) => t.id === draft.tableId)?.tableNumber;
    void printKitchenTicketsByStation({
      orderNumber: entry.localNumber,
      serviceMode: draft.mode,
      headerLines: ['طلب بدون اتصال — لم يُسجَّل في النظام بعد'],
      tableName: tableNo != null ? String(tableNo) : null,
      items: lines.map((l) => ({
        productName: l.menuItem.productName,
        quantity: l.quantity,
        kitchenStationId: l.menuItem.stationId ?? null,
        seatNumber: null,
        notes: l.notes ?? null,
        modifiers: l.modifiers.map((m) => m.name),
        exclusions: l.exclusions ?? [],
        priority: l.priority ? 1 : 0,
        course: l.course ? COURSE_LABELS[l.course] : null,
        groupLabel: l.groupLabel || null,
      })),
      stations: menuService.getStations(),
    }).then((r) => {
      if (r.failed.length) addKotFailures(r.failed);
    }).catch(() => { /* ticket failures are already surfaced by the toast above */ });
  }, [draft, toast, tables, menuService, addKotFailures]);

  const sendLinesToOrder = useCallback(async (lines: PosCartLine[]) => {
    if (processing || !lines.length) return;
    if (!draft.customerId) {
      toast.error('اختر العميل أولاً');
      return;
    }
    if (!warehouses.length) {
      toast.error('لا يوجد مخزن متاح');
      return;
    }
    const submittedKeys = new Set(lines.map((l) => l.key));
    const geo = draft.mode === 'DELIVERY' ? parseCoordinates(draft.deliveryLocation) : null;
    if (draft.mode === 'DELIVERY' && draft.deliveryLocation.trim() && !geo) {
      toast.error('موقع العميل غير مفهوم', 'اكتب الإحداثيات هكذا: 30.0444, 31.2357 أو الصق رابط خرائط جوجل.');
      return;
    }
    setProcessing(true);
    let createInput: Record<string, unknown> | null = null;
    try {
      const items = cartToItemInputs(lines).map((item) => ({
        ...item,
        unitPrice: can('restaurant.item.price_change') ? item.unitPrice : undefined,
        priceChangeReason: can('restaurant.item.price_change') ? item.priceChangeReason : undefined,
        discount: can('restaurant.discounts.apply') ? item.discount : undefined,
      }));
      const hasDelivery = ORDER_TYPE_PROFILES[draft.mode].fields.includes('delivery');
      let updated: RestaurantOrder;
      if (order) {
        updated = await routeRestaurant(restaurant, 'addItemsToOrder', order.id, items);
      } else {
        createInput = {
          serviceMode: draft.mode,
          tableId: draft.tableId || undefined,
          customerId: draft.customerId,
          warehouseId,
          guestCount: draft.guestCount,
          guestName: draft.guestName || undefined,
          guestPhone: draft.guestPhone || undefined,
          notes: draft.orderNotes || undefined,
          deliveryZone: hasDelivery ? draft.deliveryZone || undefined : undefined,
          deliveryAddress: hasDelivery ? draft.deliveryAddress || undefined : undefined,
          deliveryPhone: hasDelivery ? draft.deliveryPhone || undefined : undefined,
          deliveryFeeMinor: hasDelivery ? Math.round(draft.deliveryFee * 100) : 0,
          typeDetails: buildTypeDetails(draft.typeDetails),
          deliveryLat: geo?.lat ?? null,
          deliveryLng: geo?.lng ?? null,
          items,
        };
        updated = await routeRestaurant(restaurant, 'createOrder', createInput as unknown as Parameters<RestaurantService['createOrder']>[0]);
        if (draft.mode === 'DELIVERY' || draft.mode === 'CATERING') {
          try { await routeCall('restaurant.ensureDeliveryOrder', deliveryService, 'ensureDeliveryOrder', [updated.id]); } catch { /* optional */ }
        }
      }
      setOrder(updated);
      setDraft((d) => ({ ...d, lines: d.lines.filter((l) => !submittedKeys.has(l.key)) }));
      setOpenOrders(restaurant.getOpenOrders());
      toast.success(`تم إرسال الطلب ${updated.orderNumber} إلى المطبخ`);
      notifyRestaurantKdsUpdate('ITEMS_ADDED', updated.id);
      void printKitchenTicketsByStation({
        orderNumber: updated.orderNumber,
        serviceMode: updated.serviceMode,
        headerLines: orderTypeHeaderLines(updated),
        tableName: tables.find((t) => t.id === updated.tableId)?.tableNumber != null
          ? String(tables.find((t) => t.id === updated.tableId)?.tableNumber)
          : null,
        items: lines.map((l) => ({
          productName: l.menuItem.productName,
          quantity: l.quantity,
          kitchenStationId: l.menuItem.stationId ?? null,
          seatNumber: null,
          notes: l.notes ?? null,
          modifiers: l.modifiers.map((m) => m.name),
          exclusions: l.exclusions ?? [],
          priority: l.priority ? 1 : 0,
          course: l.course ? COURSE_LABELS[l.course] : null,
          groupLabel: l.groupLabel || null,
        })),
        stations: menuService.getStations(),
      }).then((r) => {
        if (r.failed.length) {
          addKotFailures(r.failed);
          toast.error('فشلت طباعة تذكرة المطبخ', r.failed.map((f) => `${f.stationName}: ${f.error}`).join(' | '));
        }
      }).catch((err) => toast.error('فشلت طباعة تذكرة المطبخ', err?.message));
      // Order-type channels (packing slip / delivery slip) per ORDER_TYPE_PROFILES.
      let fallbackPrinter = '';
      try { fallbackPrinter = printService.getSettings().thermalPrinterName || ''; } catch { /* none */ }
      void printOrderTypeTickets({
        order: updated,
        isAddition: !!order,
        fallbackPrinter,
        items: lines.map((l) => ({ productName: l.menuItem.productName, quantity: l.quantity, notes: l.notes || null, exclusions: l.exclusions ?? [] })),
      }).then((r) => {
        if (r.failed.length) {
          addKotFailures(r.failed);
          toast.error('فشلت طباعة تذاكر الطلب', r.failed.map((f) => `${f.stationName}: ${f.error}`).join(' | '));
        }
      }).catch((err) => toast.error('فشلت طباعة تذاكر الطلب', err?.message));
    } catch (e: any) {
      if (createInput && isLanClient() && isHostOfflineError(e)) {
        await queueOfflineOrder(createInput, lines, submittedKeys);
      } else {
        toast.error('تعذر إرسال الطلب', e?.message);
      }
    } finally {
      setProcessing(false);
    }
  }, [processing, draft, order, warehouses.length, warehouseId, restaurant, deliveryService, printService, toast, addKotFailures, can, menuService, queueOfflineOrder, tables]);

  // ── Item modal ───────────────────────────────────────────────────────────

  const openItemModal = useCallback((item: RestaurantMenuItem) => {
    if (!item.isAvailable || item.isHidden) {
      toast.error('الصنف غير متاح حالياً');
      return;
    }
    setItemModal({ item });
    setModalQty(1);
    setModalNotes('');
    setModalExclusions([]);
    setModalSeat('');
    setModalDiscount(0);
    const sizes = item.sizes.filter((z) => z.isAvailable);
    const def = sizes.find((z) => z.isDefault) ?? sizes[0];
    setModalSizeId(def?.id ?? '');
    setModalPrice(def ? String(def.price) : '');
    setModalMods(defaultModifierSelection(item, groupsForItem(item, groups)));
    setModalTemp(item.defaultTemperature ?? item.temperatureOptions?.[0] ?? '');
  }, [toast, groups]);

  /** Choose a size: its own price becomes the base price of the line. */
  const selectModalSize = useCallback((sizeId: string) => {
    if (!itemModal) return;
    const size = itemModal.item.sizes.find((z) => z.id === sizeId);
    if (!size) return;
    setModalSizeId(size.id);
    setModalPrice(String(size.price));
    // Drop options this size does not allow (e.g. double shot on a small cup).
    const removed: string[] = [];
    const next: Record<string, string[]> = {};
    for (const g of groupsForItem(itemModal.item, groups)) {
      next[g.id] = (modalMods[g.id] ?? []).filter((id) => {
        const m = g.modifiers.find((x) => x.id === id);
        const bad = m && (m.rules ?? []).some((r) => r.type === 'REQUIRES_SIZE' && r.sizeNames?.length && !r.sizeNames.includes(size.name));
        if (bad && m) removed.push(m.name);
        return !bad;
      });
    }
    if (removed.length) { setModalMods(next); toast.info(`أُزيلت إضافات لا تناسب حجم ${size.name}`, removed.join('، ')); }
  }, [itemModal, groups, modalMods, toast]);

  const openOrderItemEdit = useCallback((orderItem: RestaurantOrderItem) => {
    if (orderItem.kitchenStatus !== 'NEW') {
      toast.error('لا يمكن تعديل صنف بدأ تحضيره — ألغِه وأضفه من جديد');
      return;
    }
    const menuItem = menuItems.find((m) => m.id === orderItem.menuItemId)
      ?? menuItems.find((m) => m.productId === orderItem.productId);
    if (!menuItem) {
      toast.error('الصنف غير موجود في المنيو — لا يمكن تعديله من هنا');
      return;
    }
    setItemModal({ item: menuItem, editItem: orderItem });
    setModalQty(orderItem.quantity);
    setModalNotes(orderItem.notes ?? '');
    setModalExclusions((orderItem.exclusions ?? []).map((x) => x.name));
    setModalSeat(orderItem.seatNo ?? '');
    setModalDiscount(orderItem.discountMinor / 100);
    setModalPrice(String(orderItem.unitPrice));
    setModalSizeId(menuItem.sizes.find((z) => orderItem.modifiers.some((m) => m.name === `الحجم: ${z.name}`))?.id ?? '');
    const mods: Record<string, string[]> = {};
    const itemGroups = groupsForItem(menuItem, groups);
    for (const g of itemGroups) {
      mods[g.id] = orderItem.modifiers
        .filter((m) => m.modifierId && g.modifiers.some((gm) => gm.id === m.modifierId))
        .map((m) => m.modifierId!);
    }
    setModalMods(mods);
    setModalTemp(tempCodeFromModifiers(orderItem.modifiers));
  }, [menuItems, groups, toast]);

  const openCartLineEdit = useCallback((line: PosCartLine) => {
    setItemModal({ item: line.menuItem, editCartKey: line.key });
    setModalQty(line.quantity);
    setModalNotes(line.notes);
    setModalExclusions(line.exclusions ?? []);
    setModalSeat(line.seatNo ?? '');
    setModalDiscount(line.discount);
    setModalPrice(line.unitPrice !== undefined ? String(line.unitPrice) : '');
    setModalSizeId(line.menuItem.sizes.find((z) => line.modifiers.some((m) => m.name === `الحجم: ${z.name}`))?.id ?? '');
    const mods: Record<string, string[]> = {};
    for (const g of groupsForItem(line.menuItem, groups)) {
      mods[g.id] = line.modifiers
        .filter((m) => m.modifierId && g.modifiers.some((gm) => gm.id === m.modifierId))
        .map((m) => m.modifierId!);
    }
    setModalMods(mods);
    setModalTemp(tempCodeFromModifiers(line.modifiers));
  }, [groups]);

  const toggleModalMod = useCallback((group: RestaurantModifierGroup, modId: string) => {
    if (!itemModal) return;
    const itemGroups = groupsForItem(itemModal.item, groups);
    const selectedOptions = (mods: Record<string, string[]>) => itemGroups.flatMap((g) =>
      (mods[g.id] ?? []).map((id) => g.modifiers.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m));
    const sizeName = itemModal.item.sizes.find((z) => z.id === modalSizeId)?.name ?? null;
    const mod = group.modifiers.find((m) => m.id === modId);
    if (!mod) return;
    const current = modalMods[group.id] ?? [];
    const occurrences = current.filter((id) => id === modId).length;
    const repeatable = !!mod.maxQuantity && mod.maxQuantity > 1;
    const deselect = current.includes(modId) && !repeatable;
    if (!deselect) {
      const reason = blockedReason(mod, selectedOptions(modalMods), sizeName);
      if (reason) { toast.warning(`«${mod.name}» غير متاح`, reason); return; }
      if (mod.maxQuantity && occurrences >= mod.maxQuantity) {
        toast.warning(`وصلت للحد الأقصى`, `«${mod.name}» بحد أقصى ${mod.maxQuantity} مرة في الطلب.`);
        return;
      }
    }
    const nextGroup = deselect
      ? current.filter((m) => m !== modId)
      : group.maxSelect === 1 ? [modId]
        : group.maxSelect > 0 && current.length >= group.maxSelect ? current : [...current, modId];
    let next = { ...modalMods, [group.id]: nextGroup };
    if (deselect) {
      // Options that require the one just removed go with it.
      let changed = true;
      while (changed) {
        changed = false;
        const names = new Set(selectedOptions(next).map((m) => m.name));
        for (const g of itemGroups) {
          const keep = (next[g.id] ?? []).filter((id) => {
            const m = g.modifiers.find((x) => x.id === id);
            return !(m && (m.rules ?? []).some((r) => r.type === 'REQUIRES' && r.targetName && !names.has(r.targetName)));
          });
          if (keep.length !== (next[g.id] ?? []).length) { next = { ...next, [g.id]: keep }; changed = true; }
        }
      }
    }
    setModalMods(next);
  }, [itemModal, groups, modalMods, modalSizeId, toast]);

  /** Remove one occurrence of a repeatable modifier (maxQuantity > 1 stepper). */
  const decrementModalMod = useCallback((group: RestaurantModifierGroup, modId: string) => {
    const current = modalMods[group.id] ?? [];
    const at = current.lastIndexOf(modId);
    if (at < 0) return;
    setModalMods((prev) => {
      const nextGroup = (prev[group.id] ?? []).filter((_, i) => i !== at);
      let next = { ...prev, [group.id]: nextGroup };
      // Options requiring the removed one go with it (same cascade as toggle-off).
      let changed = true;
      while (changed) {
        changed = false;
        const names = new Set(
          Object.entries(next).flatMap(([gid, ids]) => ids.map((id) => groups.find((g) => g.id === gid)?.modifiers.find((m) => m.id === id)?.name).filter((n): n is string => !!n)),
        );
        for (const g of groups) {
          const keep = (next[g.id] ?? []).filter((id) => {
            const m = g.modifiers.find((x) => x.id === id);
            return !(m && (m.rules ?? []).some((r) => r.type === 'REQUIRES' && r.targetName && !names.has(r.targetName)));
          });
          if (keep.length !== (next[g.id] ?? []).length) { next = { ...next, [g.id]: keep }; changed = true; }
        }
      }
      return next;
    });
  }, [modalMods, groups]);

  /** Why a modifier cannot be picked right now (rules vs. current size / selection), or null. */
  const modifierBlockedReason = useCallback((group: RestaurantModifierGroup, modId: string): string | null => {
    if (!itemModal) return null;
    if ((modalMods[group.id] ?? []).includes(modId)) return null;
    const mod = group.modifiers.find((m) => m.id === modId);
    if (!mod) return null;
    const selected = groupsForItem(itemModal.item, groups).flatMap((g) =>
      (modalMods[g.id] ?? []).map((id) => g.modifiers.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m));
    return blockedReason(mod, selected, itemModal.item.sizes.find((z) => z.id === modalSizeId)?.name ?? null);
  }, [itemModal, groups, modalMods, modalSizeId]);

  const modalGroups = useMemo(() => {
    if (!itemModal) return [];
    const modeOk = (g: RestaurantModifierGroup) => !g.serviceModes?.length || g.serviceModes.includes(draft.mode);
    const base = groupsForItem(itemModal.item, groups).filter(modeOk);
    // Nested (combo) groups: surface a child group once its parent option is selected.
    const selectedModIds = new Set(Object.values(modalMods).flat());
    const childIds = new Set<string>();
    for (const g of base) {
      for (const m of g.modifiers) {
        if (selectedModIds.has(m.id) && m.childGroupId) childIds.add(m.childGroupId);
      }
    }
    const children = groups.filter((g) => childIds.has(g.id) && g.isActive && modeOk(g) && !base.some((b) => b.id === g.id));
    return [...base, ...children];
  }, [itemModal, groups, draft.mode, modalMods]);

  const modalPreview = useMemo(() => {
    if (!itemModal) return { modifiers: [] as PosModifierSelection[], unitPrice: 0, total: 0 };
    const modifiers: PosModifierSelection[] = [];
    const chosenSize = itemModal.item.sizes.find((z) => z.id === modalSizeId);
    if (chosenSize) modifiers.push({ name: `الحجم: ${chosenSize.name}`, priceMinor: 0 });
    if (isTemperatureCode(modalTemp)) modifiers.push({ name: `${TEMPERATURE_PREFIX}${TEMPERATURE_LABELS[modalTemp]}`, priceMinor: 0 });
    for (const g of modalGroups) {
      let taken = 0;
      for (const modId of modalMods[g.id] ?? []) {
        const mod = g.modifiers.find((m) => m.id === modId && m.isActive);
        if (!mod) continue;
        // The first `freeSelectCount` selections of a group are free of charge.
        const free = taken < (g.freeSelectCount ?? 0);
        taken += 1;
        modifiers.push({ modifierId: mod.id, name: mod.name, priceMinor: free ? 0 : mod.priceMinor });
      }
    }
    // carry over custom modifiers (no group) when editing an existing line
    const sourceModifiers = itemModal.editItem?.modifiers
      ?? (itemModal.editCartKey ? draft.lines.find((l) => l.key === itemModal.editCartKey)?.modifiers : undefined);
    if (sourceModifiers) {
      const knownIds = new Set(modalGroups.flatMap((g) => g.modifiers.map((m) => m.id)));
      for (const m of sourceModifiers) {
        if (m.name.startsWith(SIZE_PREFIX) || m.name.startsWith(TEMPERATURE_PREFIX)) continue; // re-derived from the current selection
        if (!m.modifierId || !knownIds.has(m.modifierId)) {
          if (!modifiers.some((x) => x.name === m.name)) {
            modifiers.push({ name: m.name, priceMinor: m.priceMinor });
          }
        }
      }
    }
    const base = modalPrice !== '' ? Number(modalPrice) : itemModal.item.unitPrice;
    const safeBase = Number.isFinite(base) && base >= 0 ? base : itemModal.item.unitPrice;
    const unitPrice = round2(safeBase + modifiers.reduce((s, m) => s + (m.priceMinor || 0) / 100, 0));
    const qty = Number.isFinite(modalQty) && modalQty > 0 ? modalQty : 1;
    return { modifiers, unitPrice, total: round2(unitPrice * qty - Math.max(0, modalDiscount || 0)) };
  }, [itemModal, modalGroups, modalMods, modalPrice, modalSizeId, modalTemp, modalQty, modalDiscount, draft.lines]);

  const confirmItemModal = useCallback(async (
    sendToKitchen = false,
    keepOpen = false,
    approvedPriceReason?: string,
    approvedStockOverride?: { reason: string; requiredStock: Record<string, number>; availableStock: Record<string, number> },
  ) => {
    if (!itemModal) return;
    if (modalDiscount > 0 && !can('restaurant.discounts.apply')) {
      toast.error('ليست لديك صلاحية منح خصم للصنف');
      return;
    }
    const baseOverride = modalPrice !== '' ? Number(modalPrice) : undefined;
    const rawPriceOverride = baseOverride !== undefined && Number.isFinite(baseOverride) && baseOverride >= 0
      ? baseOverride
      : undefined;
    const selectedSize = itemModal.item.sizes.find((size) => size.id === modalSizeId);
    const isCatalogSizePrice = !!selectedSize && rawPriceOverride !== undefined
      && Math.abs(rawPriceOverride - selectedSize.price) < 0.001;
    const isCatalogBasePrice = !selectedSize && rawPriceOverride !== undefined
      && Math.abs(rawPriceOverride - itemModal.item.unitPrice) < 0.001;
    const existingCartLine = itemModal.editCartKey
      ? draft.lines.find((line) => line.key === itemModal.editCartKey)
      : null;
    const existingEditPrice = itemModal.editItem?.unitPrice
      ?? existingCartLine?.unitPrice
      ?? undefined;
    const isExistingEditPrice = existingEditPrice !== undefined && rawPriceOverride !== undefined
      && Math.abs(rawPriceOverride - existingEditPrice) < 0.001;
    const needsPriceReason = rawPriceOverride !== undefined
      && !isCatalogSizePrice
      && !isCatalogBasePrice
      && !isExistingEditPrice;
    if (needsPriceReason && !can('restaurant.item.price_change')) {
      toast.error('ليست لديك صلاحية تغيير سعر الصنف');
      return;
    }
    if (needsPriceReason && !approvedPriceReason?.trim()) {
      setPromptDialog({
        title: 'تغيير سعر الصنف',
        label: 'سبب تغيير السعر',
        placeholder: 'مثال: تسعير خاص للعميل',
        required: true,
        confirmLabel: 'اعتماد السبب',
        onSubmit: async (reason) => {
          setPromptDialog(null);
          await confirmItemModal(sendToKitchen, keepOpen, reason);
        },
      });
      return;
    }
    const priceOverride = needsPriceReason
      ? rawPriceOverride
      : (isExistingEditPrice ? existingEditPrice : undefined);
    const submittedPriceReason = needsPriceReason
      ? approvedPriceReason
      : existingCartLine?.priceChangeReason;
    if (itemModal.item.sizes.some((z) => z.isAvailable) && !itemModal.item.sizes.some((z) => z.id === modalSizeId && z.isAvailable)) {
      toast.error('اختر حجم الصنف');
      return;
    }
    // required groups validation
    for (const g of modalGroups) {
      const selected = modalMods[g.id] ?? [];
      const selectionError = modifierSelectionError(g, selected.length);
      if (selectionError) {
        toast.error(selectionError);
        return;
      }
    }
    if ((itemModal.item.temperatureOptions ?? []).length > 0 && !modalTemp) {
      toast.error('اختر درجة الحرارة');
      return;
    }
    {
      const picked = modalGroups.flatMap((g) => (modalMods[g.id] ?? []).map((id) => g.modifiers.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m));
      const sizeNow = itemModal.item.sizes.find((z) => z.id === modalSizeId)?.name ?? null;
      const violations = ruleViolations(picked.map((m) => ({ name: m.name, rules: m.rules })), sizeNow);
      if (violations.length) { toast.error('اختيارات غير متوافقة', violations.join(' ')); return; }
    }
    // Stock check based on policy settings
    const policySettings = stockPolicy.getSettings();
    if (policySettings.enabled) {
      try {
        const selectedModifierIds = Object.values(modalMods).flat();
        const check = recipeService.checkIngredientStock(
          itemModal.item.id, modalSizeId || null, modalQty > 0 ? modalQty : 1, undefined, selectedModifierIds,
        );

        if (!check.ok) {
          const shortageMessage = check.shortages.slice(0, 3).map((x) =>
            `${x.productName}: المطلوب ${Number(x.required.toFixed(2))} — المتاح ${Number(x.available.toFixed(2))}`
          ).join('، ');

          switch (policySettings.policy) {
            case 'WARN':
              // Current behavior: allow with warning
              toast.warning('مخزون المكونات غير كافٍ لهذه الكمية', shortageMessage);
              break;

            case 'BLOCK':
              // Block the sale entirely
              toast.error('لا يمكن إضافة الصنف: مخزون المكونات غير كافٍ', shortageMessage);
              return;

            case 'MANAGER_OVERRIDE':
              // Check if user can override
              if (stockPolicy.canOverrideStock()) {
                if (!approvedStockOverride) {
                  setPromptDialog({
                    title: 'تجاوز نقص المخزون',
                    label: 'سبب التجاوز المفوض',
                    placeholder: 'مثال: اعتماد مدير على توافر بديل',
                    required: true,
                    confirmLabel: 'اعتماد التجاوز',
                    onSubmit: async (reason) => {
                      setPromptDialog(null);
                      const requiredStock = Object.fromEntries(check.shortages.map((x) => [x.productId, x.required]));
                      const availableStock = Object.fromEntries(check.shortages.map((x) => [x.productId, x.available]));
                      await confirmItemModal(sendToKitchen, keepOpen, approvedPriceReason, { reason, requiredStock, availableStock });
                    },
                  });
                  return;
                }
                toast.warning('مخزون المكونات غير كافٍ - تم اعتماد تجاوز مسجل', shortageMessage);
              } else {
                toast.error('لا يمكن إضافة الصنف: مخزون المكونات غير كافٍ (يتطلب صلاحية المدير)', shortageMessage);
                return;
              }
              break;
          }
        }
      } catch {
        if (policySettings.policy === 'BLOCK') {
          toast.error('تعذر التحقق من مخزون المكونات', 'تم منع الإضافة لضمان الامتثال لسياسة حظر النقص');
          return;
        }
        if (policySettings.policy === 'MANAGER_OVERRIDE') {
          if (!stockPolicy.canOverrideStock()) {
            toast.error('تعذر التحقق من مخزون المكونات ويتطلب تجاوزاً للمدير');
            return;
          }
          if (!approvedStockOverride) {
            setPromptDialog({
              title: 'تعذر التحقق من المخزون',
              label: 'سبب الموافقة الصريحة على التجاوز',
              placeholder: 'مثال: تم التحقق يدويًا من مخزون صالح وموثق',
              required: true,
              confirmLabel: 'اعتماد التجاوز موثقًا',
              onSubmit: async (reason) => {
                setPromptDialog(null);
                await confirmItemModal(sendToKitchen, keepOpen, approvedPriceReason, {
                  reason,
                  requiredStock: {},
                  availableStock: {},
                });
              },
            });
            return;
          }
          toast.warning('تعذر التحقق من المخزون', 'تم اعتماد تجاوز موثق ومفيد للمراجعة');
        }
      }
    }
    const { modifiers } = modalPreview;

    if (itemModal.editItem) {
      if (!order) { setItemModal(null); return; }
      // Replace the order line: remove + re-add with new options (NEW items only).
      setProcessing(true);
      try {
        const input = [{
          productId: itemModal.item.productId,
          menuItemId: itemModal.item.id,
          sizeId: modalSizeId || undefined,
          quantity: modalQty,
          unitPrice: priceOverride,
          priceChangeReason: approvedPriceReason,
          discount: modalDiscount || undefined,
          notes: modalNotes || undefined,
          seatNo: modalSeat === '' ? undefined : Number(modalSeat),
          modifiers,
          exclusions: modalExclusions.map((name) => ({ name })),
          stockOverride: approvedStockOverride,
        }];
        const updated = await routeRestaurant(restaurant, 'replaceOrderItem', itemModal.editItem.id, input);
        setOrder(updated);
        setItemModal(null);
        toast.success('تم تعديل الصنف');
      } catch (e: any) {
        toast.error('تعذر تعديل الصنف', e?.message);
      } finally {
        setProcessing(false);
      }
      return;
    }

    const line: PosCartLine = {
      key: nextLineKey(),
      menuItem: itemModal.item,
      quantity: modalQty,
      modifiers,
      exclusions: modalExclusions,
      notes: modalNotes,
      seatNo: modalSeat === '' ? null : Number(modalSeat),
      discount: modalDiscount || 0,
      unitPrice: priceOverride,
      priceChangeReason: submittedPriceReason,
      sizeId: modalSizeId || undefined,
      stockOverride: approvedStockOverride,
    };
    if (itemModal.editCartKey) {
      updateCartLine(itemModal.editCartKey, {
        quantity: modalQty,
        modifiers,
        exclusions: modalExclusions,
        notes: modalNotes,
        seatNo: modalSeat === '' ? null : Number(modalSeat),
        discount: modalDiscount || 0,
        unitPrice: priceOverride,
        priceChangeReason: submittedPriceReason,
        sizeId: modalSizeId || undefined,
        stockOverride: approvedStockOverride,
      });
      setItemModal(null);
      toast.success('تم تعديل الصنف');
      return;
    }

    if (sendToKitchen) {
      // Submit this line straight to the kitchen without touching the cart draft.
      void sendLinesToOrder([line]);
      setItemModal(null);
      return;
    }
    addCartLine(line);
    if (!keepOpen) setItemModal(null);
    toast.success(`أُضيف ${itemModal.item.productName} للسلة`);
  }, [itemModal, modalTemp, modalGroups, modalMods, modalPreview, modalQty, modalNotes, modalExclusions, modalSeat, modalDiscount, modalPrice, modalSizeId, recipeService, order, restaurant, stockPolicy, can, setPromptDialog, addCartLine, updateCartLine, toast, sendLinesToOrder]);

  // ── Catalog quick actions ────────────────────────────────────────────────

  /** Applies the stock policy for a quick add. Returns false when the sale must be blocked. */
  const stockGate = useCallback((item: RestaurantMenuItem, sizeId: string | null, qty: number): boolean => {
    const policySettings = stockPolicy.getSettings();
    if (!policySettings.enabled) return true;
    try {
      const check = recipeService.checkIngredientStock(item.id, sizeId, qty);
      if (check.ok) return true;
      const msg = check.shortages.slice(0, 3).map((x) =>
        `${x.productName}: المطلوب ${Number(x.required.toFixed(2))} — المتاح ${Number(x.available.toFixed(2))}`).join('، ');
      if (policySettings.policy === 'WARN') { toast.warning('مخزون المكونات غير كافٍ', msg); return true; }
      if (policySettings.policy === 'MANAGER_OVERRIDE' && stockPolicy.canOverrideStock()) {
        toast.error('يتطلب تسجيل سبب واضح لتجاوز نقص المخزون'); return false;
      }
      toast.error('لا يمكن إضافة الصنف: مخزون المكونات غير كافٍ', msg);
      return false;
    } catch {
      if (policySettings.policy === 'BLOCK') {
        toast.error('تعذر التحقق من مخزون المكونات', 'تم منع الإضافة لضمان الامتثال لسياسة حظر النقص');
        return false;
      }
      if (policySettings.policy === 'MANAGER_OVERRIDE') {
        if (!stockPolicy.canOverrideStock()) {
          toast.error('تعذر التحقق من مخزون المكونات ويتطلب تجاوزاً للمدير');
          return false;
        }
        toast.error('تعذر التحقق من مخزون المكونات', 'يتطلب سبب تجاوز مفوض ولا يمكن المتابعة.');
        return false;
      }
      toast.warning('تعذر التحقق من مخزون المكونات', 'سياسة التحذير سمحت بالإضافة');
      return true;
    }
  }, [stockPolicy, recipeService, toast]);

  /** Why an item cannot be sold now (menu flags or short ingredients), or null. */
  const itemUnavailableReason = useCallback((item: RestaurantMenuItem): string | null => {
    const base = unavailableReason(item);
    if (base) return base;
    if (stockOutIds.has(item.id)) {
      try {
        const check = recipeService.checkIngredientStock(item.id, null, 1);
        const msg = check.shortages.slice(0, 3).map((x) => `${x.productName} (المتاح ${Number(x.available.toFixed(2))})`).join('، ');
        return `مخزون المكونات غير كافٍ: ${msg}`;
      } catch { return 'مخزون المكونات غير كافٍ.'; }
    }
    return null;
  }, [stockOutIds, recipeService]);

  /** Card click: simple items go straight to the cart; sizes / mandatory options open the customization window. */
  const quickAddItem = useCallback((item: RestaurantMenuItem) => {
    const base = unavailableReason(item);
    if (base) { toast.error(`${item.productName} غير متاح`, base); return; }
    if (hasMandatoryChoices(item, groupsForItem(item, groups))) { openItemModal(item); return; }
    const quickPolicy = stockPolicy.getSettings();
    if (quickPolicy.enabled && quickPolicy.policy === 'MANAGER_OVERRIDE') {
      try {
        const check = recipeService.checkIngredientStock(item.id, null, 1);
        if (!check.ok && stockPolicy.canOverrideStock()) {
          setPromptDialog({
            title: 'تجاوز نقص المخزون',
            label: 'سبب التجاوز المفوض',
            required: true,
            confirmLabel: 'اعتماد التجاوز والإضافة',
            onSubmit: (reason) => {
              setPromptDialog(null);
              const modifiers: PosModifierSelection[] = [];
              const itemGroups = groupsForItem(item, groups);
              for (const g of itemGroups) {
                let taken = 0;
                for (const m of g.modifiers) {
                  if (m.isDefault && m.isActive) {
                    const free = taken < (g.freeSelectCount ?? 0);
                    taken += 1;
                    modifiers.push({
                      modifierId: m.id,
                      name: m.name,
                      priceMinor: free ? 0 : m.priceMinor,
                    });
                  }
                }
              }
              addCartLine({
                key: nextLineKey(), menuItem: item, quantity: 1, modifiers,
                notes: '', seatNo: null, discount: 0,
                sizeId: undefined,
                stockOverride: {
                  reason,
                  requiredStock: Object.fromEntries(check.shortages.map((x) => [x.productId, x.required])),
                  availableStock: Object.fromEntries(check.shortages.map((x) => [x.productId, x.available])),
                },
              });
              toast.success(`أُضيف ${item.productName} للسلة`);
            },
          });
          return;
        }
      } catch {
        toast.error('تعذر التحقق من مخزون المكونات');
        return;
      }
    }
    if (!stockGate(item, null, 1)) return;
    // Default options (e.g. a standard syrup) are part of a plain one-tap add.
    const itemGroups = groupsForItem(item, groups);
    const defaults = defaultModifierSelection(item, itemGroups);
    const modifiers: PosModifierSelection[] = [];
    for (const g of itemGroups) {
      let taken = 0;
      for (const id of defaults[g.id] ?? []) {
        const m = g.modifiers.find((x) => x.id === id);
        if (!m) continue;
        const free = taken < (g.freeSelectCount ?? 0);
        taken += 1;
        modifiers.push({ modifierId: m.id, name: m.name, priceMinor: free ? 0 : m.priceMinor });
      }
    }
    addCartLine({ key: nextLineKey(), menuItem: item, quantity: 1, modifiers, notes: '', seatNo: null, discount: 0 });
    toast.success(`أُضيف ${item.productName} للسلة`);
  }, [groups, openItemModal, stockGate, stockPolicy, recipeService, setPromptDialog, addCartLine, toast]);

  const showItemAvailability = useCallback((item: RestaurantMenuItem) => {
    const reason = itemUnavailableReason(item);
    if (reason) toast.warning(`${item.productName} — غير متاح`, reason);
    else toast.success(`${item.productName} متاح`, (item.prepMinutes || defaultPrepMinutes) ? `وقت التحضير المتوقع ${item.prepMinutes || defaultPrepMinutes} دقيقة` : undefined);
  }, [itemUnavailableReason, toast]);

  const updateFavorites = useCallback((next: PosFavorites) => {
    setFavorites(next);
    saveFavorites(AuthService.getCurrentUser()?.id ?? '', next);
  }, []);

  const toggleFavoriteItem = useCallback((item: RestaurantMenuItem) => {
    const has = favorites.itemIds.includes(item.id);
    updateFavorites({ ...favorites, itemIds: has ? favorites.itemIds.filter((x) => x !== item.id) : [...favorites.itemIds, item.id] });
    toast.success(has ? 'أُزيل من المفضلة' : 'أُضيف إلى المفضلة');
  }, [favorites, updateFavorites, toast]);

  /** Save the current customization (size, options, note, quantity) as a one-tap favourite. */
  const saveModalAsFavorite = useCallback(() => {
    if (!itemModal) return;
    const label = `${itemModal.item.productName}${itemModal.item.sizes.find((z) => z.id === modalSizeId) ? ` (${itemModal.item.sizes.find((z) => z.id === modalSizeId)!.name})` : ''}`;
    const combo: FavoriteCombo = {
      id: `fav-${Date.now()}`, label, menuItemId: itemModal.item.id, sizeId: modalSizeId,
      mods: modalMods, notes: modalNotes, quantity: modalQty > 0 ? modalQty : 1, temperature: modalTemp || undefined,
    };
    updateFavorites({ ...favorites, combos: [...favorites.combos, combo] });
    toast.success('تم حفظ التركيبة في المفضلة', label);
  }, [itemModal, modalSizeId, modalMods, modalNotes, modalQty, modalTemp, favorites, updateFavorites, toast]);

  const removeFavoriteCombo = useCallback((id: string) => {
    updateFavorites({ ...favorites, combos: favorites.combos.filter((c) => c.id !== id) });
  }, [favorites, updateFavorites]);

  /** One tap: add a saved favourite combination to the cart. */
  const addFavoriteCombo = useCallback((combo: FavoriteCombo) => {
    const item = menuItems.find((m) => m.id === combo.menuItemId);
    if (!item) { toast.error('الصنف لم يعد في المنيو'); return; }
    const base = unavailableReason(item);
    if (base) { toast.error(`${item.productName} غير متاح`, base); return; }
    const size = item.sizes.find((z) => z.id === combo.sizeId && z.isAvailable);
    if (item.sizes.some((z) => z.isAvailable) && !size) { toast.error('حجم هذه التركيبة لم يعد متاحاً'); return; }
    const modifiers: PosModifierSelection[] = [];
    if (size) modifiers.push({ name: `الحجم: ${size.name}`, priceMinor: 0 });
    const tempLabel = (TEMPERATURE_LABELS as Record<string, string>)[combo.temperature ?? ''];
    if ((item.temperatureOptions ?? []).length > 0) {
      if (!tempLabel || !combo.temperature || !item.temperatureOptions?.includes(combo.temperature)) { toast.error('درجة حرارة التركيبة لم تعد متاحة'); return; }
      modifiers.push({ name: `${TEMPERATURE_PREFIX}${tempLabel}`, priceMinor: 0 });
    }
    for (const g of groupsForItem(item, groups)) {
      let taken = 0;
      for (const modId of combo.mods[g.id] ?? []) {
        const mod = g.modifiers.find((m) => m.id === modId && m.isActive);
        if (!mod) continue;
        const free = taken < (g.freeSelectCount ?? 0);
        taken += 1;
        modifiers.push({ modifierId: mod.id, name: mod.name, priceMinor: free ? 0 : mod.priceMinor });
      }
      const err = modifierSelectionError(g, (combo.mods[g.id] ?? []).length);
      if (err) { toast.error('تركيبة المفضلة لم تعد صالحة', err); return; }
    }
    {
      const picked = modifiers.filter((m) => m.modifierId).map((m) => ({ name: m.name, rules: groups.flatMap((g) => g.modifiers).find((x) => x.id === m.modifierId)?.rules }));
      const violations = ruleViolations(picked, size?.name ?? null);
      if (violations.length) { toast.error('تركيبة المفضلة لم تعد متوافقة', violations.join(' ')); return; }
    }
    if (!stockGate(item, size?.id ?? null, combo.quantity)) return;
    addCartLine({
      key: nextLineKey(), menuItem: item, quantity: combo.quantity, modifiers, notes: combo.notes, seatNo: null,
      discount: 0, unitPrice: size ? size.price : undefined,
    });
    toast.success(`أُضيف ${combo.label} للسلة`);
  }, [menuItems, groups, stockGate, addCartLine, toast]);

  /** Reset every choice of the open customization window to the item's defaults. */
  /** Manual reprint of the packing / delivery slips of the open order (all live lines). */
  const reprintTypeSlips = useCallback(async () => {
    if (!order) return;
    const channels = extraChannelsFor(order, false, loadPrintRouting());
    if (channels.length === 0) { toast.error('نوع الطلب لا يطبع تذاكر تغليف أو توصيل'); return; }
    let fallbackPrinter = '';
    try { fallbackPrinter = printService.getSettings().thermalPrinterName || ''; } catch { /* none */ }
    const r = await printOrderTypeTickets({
      order, isAddition: false, fallbackPrinter, channels,
      items: orderItems.filter((i) => i.kitchenStatus !== 'VOID').map((i) => ({ productName: i.productName, quantity: i.quantity, notes: i.notes, exclusions: (i.exclusions ?? []).map((x) => x.name) })),
    });
    if (r.failed.length) {
      addKotFailures(r.failed);
      toast.error('فشلت إعادة الطباعة', r.failed.map((f) => `${f.stationName}: ${f.error}`).join(' | '));
    } else toast.success(`تمت إعادة طباعة ${r.printed} تذكرة`);
  }, [order, orderItems, toast]);

  const resetItemModal = useCallback(() => {
    if (!itemModal) return;
    const sizes = itemModal.item.sizes.filter((z) => z.isAvailable);
    const def = sizes.find((z) => z.isDefault) ?? sizes[0];
    setModalQty(1); setModalNotes(''); setModalExclusions([]); setModalSeat(''); setModalDiscount(0);
    setModalSizeId(def?.id ?? ''); setModalPrice(def ? String(def.price) : '');
    setModalMods(defaultModifierSelection(itemModal.item, groupsForItem(itemModal.item, groups)));
    setModalTemp(itemModal.item.defaultTemperature ?? itemModal.item.temperatureOptions?.[0] ?? '');
  }, [itemModal, groups]);

  // ── Send / hold / pending ────────────────────────────────────────────────

  const sendPendingToKitchen = useCallback(async () => {
    if (!draft.lines.length) {
      toast.error('السلة فارغة — أضف أصنافاً أولاً');
      return;
    }
    const readyLines = draft.lines.filter((l) => !l.hold);
    if (readyLines.length === 0) {
      toast.info('كل الأصناف في السلة مؤجلة — اضغط «إرسال المؤجل» لإرسالها للمطبخ');
      return;
    }
    const heldLines = draft.lines.filter((l) => l.hold);
    await sendLinesToOrder(readyLines);
    const stationMap = readyLines.reduce<Record<string, number>>((acc, l) => {
      const st = l.menuItem.stationName?.trim() || 'المطبخ الرئيسي';
      acc[st] = (acc[st] || 0) + l.quantity;
      return acc;
    }, {});
    const stationEntries = Object.entries(stationMap);
    if (stationEntries.length > 0) {
      window.dispatchEvent(new CustomEvent('pos:kitchen-route', { detail: stationMap }));
      if (stationEntries.length > 1) {
        toast.info(`توجيه الطابعات: ${stationEntries.map(([k, v]) => `${k} (${v})`).join(' • ')}`);
      }
    }
    if (heldLines.length > 0) {
      setDraft((d) => ({ ...d, lines: heldLines }));
    }
  }, [draft.lines, sendLinesToOrder, toast]);

  const fireHeldToKitchen = useCallback(async () => {
    const heldLines = draft.lines.filter((l) => l.hold);
    if (heldLines.length === 0) {
      toast.info('لا توجد أصناف مؤجلة');
      return;
    }
    await sendLinesToOrder(heldLines.map((l) => ({ ...l, hold: false })));
  }, [draft.lines, sendLinesToOrder, toast]);

  const holdOrder = useCallback(() => {
    if (draft.lines.length === 0) {
      if (order) {
        toast.info('الطلب مفتوح بالفعل — تجدونه في الطلبات المعلقة');
      } else {
        toast.error('لا يوجد طلب لتعليقه');
      }
      return;
    }
    const held: HeldPosOrder = {
      id: `held_${Date.now()}`,
      savedAt: new Date().toISOString(),
      label: `${draft.lines.length} صنف — ${new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' })}`,
      draft: { ...draft, lines: draft.lines.map((l) => ({ ...l })) },
    };
    const next = [...heldOrders, held];
    setHeldOrders(next);
    saveHeldOrders(next);
    setDraft((d) => ({ ...d, lines: [] }));
    toast.success('تم تعليق الطلب');
  }, [draft, order, heldOrders, toast]);

  const resumeHeld = useCallback((heldId: string) => {
    const held = heldOrders.find((h) => h.id === heldId);
    if (!held) return;
    const apply = () => {
      setDraft({ ...held.draft, typeDetails: { ...EMPTY_TYPE_DETAILS, ...held.draft.typeDetails }, lines: held.draft.lines.map((l) => ({ ...l, modifiers: [...l.modifiers] })) });
      setOrder(null);
      setHeldOrders((prev) => {
        const next = prev.filter((h) => h.id !== heldId);
        saveHeldOrders(next);
        return next;
      });
      setPendingOpen(false);
      toast.success('تم استرجاع الطلب المعلّق');
    };
    if (draft.lines.length > 0 || order) {
      setConfirmDialog({
        title: 'استرجاع طلب معلّق',
        message: 'استبدال الطلب الحالي بالطلب المعلّق؟',
        onConfirm: apply,
      });
      return;
    }
    apply();
  }, [heldOrders, draft.lines.length, order, toast]);

  const deleteHeld = useCallback((heldId: string) => {
    setHeldOrders((prev) => {
      const next = prev.filter((h) => h.id !== heldId);
      saveHeldOrders(next);
      return next;
    });
  }, []);

  /** Paid amount of earlier partial bills per open order, and recently cancelled orders (read-only snapshots). */
  const getOpenPaid = useCallback((): Record<string, number> => {
    try { return restaurant.getOpenOrderPaid(); } catch { return {}; }
  }, [restaurant]);
  const getCancelledOrders = useCallback((): RestaurantOrder[] => {
    try { return restaurant.getOrders({ status: 'CANCELLED', limit: 50 }); } catch { return []; }
  }, [restaurant]);
  const reopenOrderNow = useCallback(async (orderId: string, reason: string): Promise<boolean> => {
    try {
      await routeRestaurant(restaurant, 'reopenOrder', orderId, reason);
      setOpenOrders(restaurant.getOpenOrders());
      toast.success('تمت إعادة فتح الطلب');
      return true;
    } catch (e: any) { toast.error('تعذر إعادة فتح الطلب', e?.message); return false; }
  }, [restaurant, toast]);

  /** Set priority / course on a line already sent to the kitchen. */
  const setItemMeta = useCallback(async (item: RestaurantOrderItem, patch: { priority?: number; course?: RestaurantCourse | null }) => {
    try {
      const updated = await routeRestaurant(restaurant, 'setItemPriorityCourse', item.id, patch);
      setOrder(updated);
    } catch (e: any) { toast.error('تعذر تحديث الصنف', e?.message); }
  }, [restaurant, toast]);

  const setItemGroup = useCallback(async (item: RestaurantOrderItem, label: string) => {
    if ((item.groupLabel ?? '') === label.trim()) return;
    try { setOrder(await routeRestaurant(restaurant, 'setItemGroup', item.id, label.trim() || null)); }
    catch (e: any) { toast.error('تعذر تعيين المجموعة', e?.message); }
  }, [restaurant, toast]);

  /** Send every cart line of one group to the kitchen together, leaving the rest of the cart. */
  const sendGroup = useCallback(async (label: string) => {
    const lines = draft.lines.filter((l) => (l.groupLabel ?? '') === label).map((l) => ({ ...l, hold: false }));
    if (lines.length) await sendLinesToOrder(lines);
  }, [draft.lines, sendLinesToOrder]);

  /** Send one cart line to the kitchen on its own, leaving the rest of the cart untouched. */
  const sendSingleLine = useCallback(async (key: string) => {
    const line = draft.lines.find((l) => l.key === key);
    if (!line) return;
    await sendLinesToOrder([{ ...line, hold: false }]);
  }, [draft.lines, sendLinesToOrder]);

  const moveItemToOrder = useCallback(async (item: RestaurantOrderItem, targetOrderId: string): Promise<boolean> => {
    try {
      await routeRestaurant(restaurant, 'moveOrderItem', item.id, targetOrderId);
      if (order) setOrder(restaurant.getOrder(order.id));
      setOpenOrders(restaurant.getOpenOrders());
      toast.success('تم نقل الصنف إلى الطلب الآخر');
      return true;
    } catch (e: any) { toast.error('تعذر نقل الصنف', e?.message); return false; }
  }, [restaurant, order, toast]);

  const changeItemPriceNow = useCallback(async (item: RestaurantOrderItem, price: number, reason: string): Promise<boolean> => {
    try {
      const updated = await routeRestaurant(restaurant, 'changeItemPrice', item.id, price, reason);
      setOrder(updated);
      toast.success('تم تغيير السعر وتسجيله في سجل الرقابة');
      return true;
    } catch (e: any) { toast.error('تعذر تغيير السعر', e?.message); return false; }
  }, [restaurant, toast]);

  const duplicateCartLine = useCallback((line: PosCartLine) => {
    addCartLine({ ...line, key: nextLineKey(), modifiers: line.modifiers.map((m) => ({ ...m })), exclusions: [...(line.exclusions ?? [])], hold: false });
    toast.success('تم تكرار الصنف');
  }, [addCartLine, toast]);
  const duplicateOrderItem = useCallback((item: RestaurantOrderItem) => {
    const base = orderItemToCartLine(item, menuItems.find((m) => m.id === item.menuItemId));
    addCartLine({ ...base, key: nextLineKey(), discount: 0, seatNo: item.seatNo });
    toast.success('أُضيفت نسخة من الصنف إلى السلة');
  }, [menuItems, addCartLine, toast]);
  const getOrderAudit = useCallback((orderId: string) => {
    try { return restaurant.getOrderAuditLog(orderId); } catch { return []; }
  }, [restaurant]);

  const resumeOpenOrder = useCallback((orderId: string) => {
    const found = restaurant.getOrder(orderId);
    if (!found) { toast.error('الطلب غير موجود'); return; }
    const apply = () => {
      setOrder(found);
      setDraft((d) => ({
        ...d,
        lines: [],
        mode: found.serviceMode,
        tableId: found.tableId ?? '',
        customerId: found.customerId,
        guestCount: found.guestCount,
        orderNotes: found.notes ?? '',
        guestName: found.guestName ?? '',
        guestPhone: found.guestPhone ?? '',
        deliveryZone: found.deliveryZone ?? '',
        deliveryAddress: found.deliveryAddress ?? '',
        deliveryPhone: found.deliveryPhone ?? '',
        deliveryFee: found.deliveryFee,
        deliveryLocation: formatCoordinates(found.deliveryLat, found.deliveryLng),
        typeDetails: typeDetailsToDraft(found.typeDetails),
      }));
      setPendingOpen(false);
      toast.success(`تم فتح الطلب ${found.orderNumber}`);
    };
    if (draft.lines.length > 0) {
      setConfirmDialog({
        title: 'فتح طلب آخر',
        message: 'استبدال السلة الحالية؟',
        onConfirm: apply,
      });
      return;
    }
    apply();
  }, [restaurant, draft.lines.length, toast]);

  const refreshOrder = useCallback(() => {
    setOrder((prev) => (prev ? restaurant.getOrder(prev.id) : prev));
    setOpenOrders(restaurant.getOpenOrders());
  }, [restaurant]);

  // ── Order item actions ───────────────────────────────────────────────────

  /** Print a modification KOT when a line already sent to the kitchen is edited. */
  const printItemModification = useCallback((ord: RestaurantOrder, item: RestaurantOrderItem, change: string) => {
    const table = tables.find((t) => t.id === ord.tableId);
    void printKitchenModificationTicket({
      orderNumber: ord.orderNumber,
      serviceMode: ord.serviceMode,
      tableName: table?.tableNumber != null ? String(table.tableNumber) : null,
      change,
      item: {
        productName: item.productName,
        quantity: item.quantity,
        kitchenStationId: item.stationId ?? null,
        seatNumber: item.seatNo ?? null,
        notes: item.notes ?? null,
        modifiers: item.modifiers.map((m) => m.name),
        exclusions: (item.exclusions ?? []).map((x) => x.name),
      },
      stations: menuService.getStations(),
    });
  }, [tables, menuService]);

  const changeItemQty = useCallback(async (item: RestaurantOrderItem, delta: number) => {
    const next = round2(item.quantity + delta);
    if (next <= 0) { removeOrderItemNow(item); return; }
    const wasSent = item.kitchenStatus === 'PREPARING' || item.kitchenStatus === 'READY';
    if (wasSent && next < item.quantity) {
      toast.error('الصنف بدأ تحضيره', 'لا يمكن تقليل الكمية؛ استخدم إلغاء الصنف لتسجيل السبب والموافقة.');
      setVoidTarget(item);
      return;
    }
    if (next > item.quantity && item.menuItemId) {
      const policy = stockPolicy.getSettings();
      if (policy.enabled) {
        try {
          const check = recipeService.checkIngredientStock(
            item.menuItemId,
            null,
            next,
            order?.warehouseId,
            item.modifiers.map((m) => m.modifierId).filter((id): id is string => !!id),
            item.exclusions.map((e) => e.productId).filter((id): id is string => !!id),
          );
          if (!check.ok) {
            if (policy.policy === 'BLOCK') {
              toast.error('لا يمكن زيادة الكمية', 'مخزون المكونات غير كافٍ وفق سياسة حظر النقص');
              return;
            }
            if (policy.policy === 'MANAGER_OVERRIDE') {
              if (!stockPolicy.canOverrideStock()) {
                toast.error('يتطلب تجاوز نقص المخزون صلاحية المدير');
                return;
              }
              setPromptDialog({
                title: 'اعتماد زيادة الكمية',
                label: 'سبب التجاوز وموافقة المدير',
                required: true,
                confirmLabel: 'اعتماد الزيادة',
                onSubmit: async (reason) => {
                  setPromptDialog(null);
                  await routeRestaurant(restaurant, 'updateItemQuantity', item.id, next, {
                    stockOverride: {
                      reason,
                      requiredStock: Object.fromEntries(check.shortages.map((x) => [x.productId, x.required])),
                      availableStock: Object.fromEntries(check.shortages.map((x) => [x.productId, x.available])),
                    },
                  }).then((updated) => setOrder(updated)).catch((e: any) => toast.error(e?.message));
                },
              });
              return;
            }
          }
        } catch (e: any) {
          if (policy.policy === 'BLOCK' || policy.policy === 'MANAGER_OVERRIDE') {
            toast.error('تعذر التحقق من المخزون عند زيادة الكمية', e?.message);
            return;
          }
        }
      }
    }
    try {
      const updated = await routeRestaurant(restaurant, 'updateItemQuantity', item.id, next);
      setOrder(updated);
      if (wasSent && order) {
        const fresh = updated.items.find((i) => i.id === item.id);
        if (fresh) printItemModification(updated, fresh, `الكمية: ${item.quantity} → ${next}`);
      }
    } catch (e: any) { toast.error(e?.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant, toast, order, printItemModification, stockPolicy, recipeService, setPromptDialog, setVoidTarget]);

  const setItemQty = useCallback(async (item: RestaurantOrderItem, qty: number) => {
    if (!Number.isFinite(qty) || qty <= 0) return;
    const wasSent = item.kitchenStatus === 'PREPARING' || item.kitchenStatus === 'READY';
    if (wasSent && qty < item.quantity) {
      toast.error('الصنف بدأ تحضيره', 'لا يمكن تقليل الكمية؛ استخدم إلغاء الصنف لتسجيل السبب والموافقة.');
      setVoidTarget(item);
      return;
    }
    if (qty > item.quantity && item.menuItemId) {
      const policy = stockPolicy.getSettings();
      if (policy.enabled) {
        try {
          const check = recipeService.checkIngredientStock(
            item.menuItemId,
            null,
            qty,
            order?.warehouseId,
            item.modifiers.map((m) => m.modifierId).filter((id): id is string => !!id),
            item.exclusions.map((e) => e.productId).filter((id): id is string => !!id),
          );
          if (!check.ok) {
            if (policy.policy === 'BLOCK') {
              toast.error('لا يمكن زيادة الكمية', 'مخزون المكونات غير كافٍ وفق سياسة حظر النقص');
              return;
            }
            if (policy.policy === 'MANAGER_OVERRIDE') {
              if (!stockPolicy.canOverrideStock()) {
                toast.error('يتطلب تجاوز نقص المخزون صلاحية المدير');
                return;
              }
              setPromptDialog({
                title: 'اعتماد زيادة الكمية',
                label: 'سبب التجاوز وموافقة المدير',
                required: true,
                confirmLabel: 'اعتماد الزيادة',
                onSubmit: async (reason) => {
                  setPromptDialog(null);
                  await routeRestaurant(restaurant, 'updateItemQuantity', item.id, qty, {
                    stockOverride: {
                      reason,
                      requiredStock: Object.fromEntries(check.shortages.map((x) => [x.productId, x.required])),
                      availableStock: Object.fromEntries(check.shortages.map((x) => [x.productId, x.available])),
                    },
                  }).then((updated) => setOrder(updated)).catch((e: any) => toast.error(e?.message));
                },
              });
              return;
            }
          }
        } catch (e: any) {
          if (policy.policy === 'BLOCK' || policy.policy === 'MANAGER_OVERRIDE') {
            toast.error('تعذر التحقق من المخزون عند زيادة الكمية', e?.message);
            return;
          }
        }
      }
    }
    try {
      const updated = await routeRestaurant(restaurant, 'updateItemQuantity', item.id, qty);
      setOrder(updated);
      if (wasSent && order) {
        const fresh = updated.items.find((i) => i.id === item.id);
        if (fresh) printItemModification(updated, fresh, `الكمية: ${item.quantity} → ${qty}`);
      }
    } catch (e: any) { toast.error(e?.message); }
  }, [restaurant, toast, order, printItemModification, stockPolicy, recipeService, setPromptDialog, setVoidTarget]);

  /** Edit the kitchen note of a line that was already sent (PREPARING/READY). */
  const editSentItemNotes = useCallback((item: RestaurantOrderItem) => {
    setPromptDialog({
      title: `ملاحظة المطبخ — ${item.productName}`,
      label: 'ملاحظة الصنف',
      placeholder: 'مثال: بدون بصل، صلصة على جنب',
      confirmLabel: 'حفظ وتحديث المطبخ',
      onSubmit: async (value) => {
        try {
          const updated = await routeRestaurant(restaurant, 'updateItemNotes', item.id, value);
          setOrder(updated);
          const fresh = updated.items.find((i) => i.id === item.id);
          if (fresh && order) printItemModification(updated, fresh, `الملاحظة: ${fresh.notes ?? '—'}`);
          toast.success('تم تحديث الملاحظة وإرسال تذكرة التعديل للمطبخ');
        } catch (e: any) { toast.error(e?.message); }
      },
    });
  }, [restaurant, order, printItemModification, toast]);

  const removeOrderItemNow = useCallback(async (item: RestaurantOrderItem) => {
    if (item.kitchenStatus !== 'NEW') { setVoidTarget(item); return; }
    try {
      const updated = await routeRestaurant(restaurant, 'removeOrderItem', item.id);
      setOrder(updated ?? null);
      setOpenOrders(restaurant.getOpenOrders());
    } catch (e: any) { toast.error(e?.message); }
  }, [restaurant, toast]);

  /** إلغاء صنف: يفتح نافذة كود السبب (والموافقة عند اشتراط السياسة) بدل PIN غير مُتحقَّق منه. */
  const voidOrderItemNow = useCallback((item: RestaurantOrderItem) => { setVoidTarget(item); }, []);

  const submitVoidItem = useCallback(async (v: VoidItemSubmit) => {
    const item = voidTarget;
    if (!item) return;
    setOrder(await routeRestaurant(restaurant, 'voidOrderItem', item.id, v.reason || undefined, {
      reasonCode: v.reasonCode, approvalId: v.approvalId,
    }));
  }, [restaurant, voidTarget]);

  const saveOrderNotes = useCallback(async () => {
    if (!order) return;
    try {
      setOrder(await routeRestaurant(restaurant, 'updateOrderDetails', order.id, { notes: draft.orderNotes }));
      toast.success('تم حفظ ملاحظة الطلب');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, draft.orderNotes, restaurant, toast]);

  /** Push draft-level fields (guests, delivery, guest contact) onto the open order. */
  /** Edit delivery / packaging fee of the open order (major units); the bill preview recomputes from the saved order. */
  const setOrderFees = useCallback(async (fees: { delivery?: number; packaging?: number }) => {
    if (!order) { if (fees.delivery !== undefined) patchDraft({ deliveryFee: Math.max(0, fees.delivery) }); return; }
    try {
      setOrder(await routeRestaurant(restaurant, 'updateOrderDetails', order.id, {
        ...(fees.delivery !== undefined ? { deliveryFee: Math.max(0, fees.delivery) } : {}),
        ...(fees.packaging !== undefined ? { typeDetails: { packagingFeeMinor: Math.round(Math.max(0, fees.packaging) * 100) } } : {}),
      }));
      setOpenOrders(restaurant.getOpenOrders());
      toast.success('تم تحديث الرسوم');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, restaurant, patchDraft, toast]);

  /** Re-read the order, its payments and floor state from the database, then let the previews recompute. */
  const recalcOrder = useCallback(() => {
    setTables(restaurant.getTables().filter((t) => t.isActive));
    setOpenOrders(restaurant.getOpenOrders());
    if (order) { const fresh = restaurant.getOrder(order.id); if (fresh) setOrder(fresh); }
    toast.success('تمت إعادة حساب الفاتورة');
  }, [restaurant, order, toast]);

  const saveOrderDetails = useCallback(async () => {
    if (!order) return;
    try {
      setOrder(await routeRestaurant(restaurant, 'updateOrderDetails', order.id, {
        guestCount: draft.guestCount,
        guestName: draft.guestName || undefined,
        guestPhone: draft.guestPhone || undefined,
        deliveryZone: draft.deliveryZone,
        deliveryAddress: draft.deliveryAddress,
        deliveryPhone: draft.deliveryPhone,
        deliveryFee: draft.deliveryFee,
        typeDetails: buildTypeDetails(draft.typeDetails),
        ...(draft.deliveryLocation.trim() === ''
          ? { deliveryLat: null, deliveryLng: null }
          : (() => { const g = parseCoordinates(draft.deliveryLocation); if (!g) throw new Error('موقع العميل غير مفهوم.'); return { deliveryLat: g.lat, deliveryLng: g.lng }; })()),
      }));
      toast.success('تم حفظ بيانات الطلب');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, draft, restaurant, toast]);

  const changeMode = useCallback(async (mode: RestaurantServiceMode) => {
    if (!enabledModes[mode]) return;
    if (order) {
      try {
        setOrder(await routeRestaurant(restaurant, 'updateOrderDetails', order.id, { serviceMode: mode }));
        patchDraft({ mode });
      } catch (e: any) { toast.error(e?.message); }
    } else {
      patchDraft({ mode });
    }
  }, [enabledModes, order, restaurant, patchDraft, toast]);

  const assignTable = useCallback(async (tableId: string | null) => {
    if (!order) { patchDraft({ tableId: tableId ?? '' }); setTablePickerOpen(false); return; }
    try {
      setOrder(await routeRestaurant(restaurant, 'assignOrderToTable', order.id, tableId));
      patchDraft({ tableId: tableId ?? '' });
      setTablePickerOpen(false);
      toast.success(tableId ? 'تم نقل الطلب إلى الطاولة' : 'تم إلغاء ربط الطاولة');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, restaurant, patchDraft, toast]);

  const refreshFloor = useCallback(() => {
    setTables(restaurant.getTables().filter((t) => t.isActive));
    setOpenOrders(restaurant.getOpenOrders());
    if (order) { const fresh = restaurant.getOrder(order.id); if (fresh) setOrder(fresh); }
  }, [restaurant, order]);

  const waiterOptions = useMemo(() => {
    const names = new Set<string>();
    tables.forEach((t) => { if (t.waiterName) names.add(t.waiterName); });
    openOrders.forEach((o) => { if (o.waiterName) names.add(o.waiterName); });
    if (order?.waiterName) names.add(order.waiterName);
    return [...names];
  }, [tables, openOrders, order?.waiterName]);

  const assignWaiter = useCallback(async (waiterName: string) => {
    const tableId = order?.tableId ?? (draft.tableId || null);
    if (!tableId && !order) { toast.error('اختر طاولة أولاً لتعيين النادل'); return; }
    try {
      if (order) {
        // Order-level assignment: sets waiter attribution and mirrors the name onto its table.
        await routeRestaurant(restaurant, 'assignOrderWaiter', order.id, waiterName.trim() || null);
      } else if (tableId) {
        await routeRestaurant(restaurant, 'setTableWaiter', tableId, waiterName.trim() || null);
      }
      if (order) {
        const refreshed = restaurant.getOrder(order.id);
        if (refreshed) setOrder(refreshed);
      }
      setOpenOrders(restaurant.getOpenOrders());
      toast.success(waiterName.trim() ? 'تم تعيين النادل' : 'تم إلغاء تعيين النادل');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, draft.tableId, restaurant, toast]);

  /** Move the current OPEN order to another branch (permission + stock revalidated server-side). */
  const transferOrderToBranch = useCallback(async (branchId: string) => {
    if (!order || !branchId || branchId === order.branchId) return;
    try {
      await routeRestaurant(restaurant, 'assignOrderToBranch', order.id, branchId);
      toast.success('تم نقل الطلب إلى الفرع المستهدف');
      newOrder();
    } catch (e: any) { toast.error(e?.message); }
  }, [order, restaurant, toast, newOrder]);

  const mergeWithTable = useCallback(async (targetTableId: string) => {
    if (!order) { toast.error('لا يوجد طلب مفتوح لدمجه'); return; }
    const targetOrder = openOrders.find((o) => o.tableId === targetTableId && o.id !== order.id);
    if (!targetOrder) { toast.error('لا يوجد طلب مفتوح على الطاولة المستهدفة'); return; }
    try {
      // One atomic Host operation: moves every line (with modifiers) and closes the source.
      await routeRestaurant(restaurant, 'mergeOrders', targetOrder.id, order.id);
      const refreshedTarget = restaurant.getOrder(targetOrder.id);
      setOrder(refreshedTarget);
      patchDraft({ tableId: targetTableId });
      setOpenOrders(restaurant.getOpenOrders());
      setTablePickerOpen(false);
      toast.success(`تم دمج الطلب مع ${targetOrder.orderNumber}`);
    } catch (e: any) { toast.error(e?.message); }
  }, [order, openOrders, restaurant, patchDraft, toast]);

  const [splitOpen, setSplitOpen] = useState(false);
  const splitOrderNow = useCallback(async (selections: Array<{ itemId: string; quantity: number }>, tableId: string | null) => {
    if (!order) return;
    setProcessing(true);
    try {
      const created = await routeRestaurant(restaurant, 'splitOrderItems', order.id, selections, { tableId });
      setOrder(restaurant.getOrder(order.id));
      setOpenOrders(restaurant.getOpenOrders());
      setTables(restaurant.getTables().filter((t) => t.isActive));
      setSplitOpen(false);
      toast.success(`تم التقسيم إلى الطلب ${created.orderNumber}`, 'يمكنك فتحه من «الطلبات المعلقة».');
    } catch (e: any) { toast.error(e?.message); }
    finally { setProcessing(false); }
  }, [order, restaurant, toast]);

  /**
   * Cancels the open order. A reason is mandatory. After items reached the kitchen the
   * cancellation goes through the approval policy: users who may cancel are told which
   * approval is pending, and users who may only request (captain/cashier) file a request.
   */
  const cancelOrderNow = useCallback(() => {
    if (!order) { clearCart(); return; }
    const target = order;
    const sentToKitchen = target.items.some((i) => i.kitchenStatus === 'PREPARING' || i.kitchenStatus === 'READY' || i.kitchenStatus === 'SERVED');
    const canCancel = can('restaurant.orders.cancel');
    const canRequest = can('restaurant.invoices.cancel_request');
    if (!canCancel && !canRequest) { toast.error('ليست لديك صلاحية إلغاء الطلب'); return; }
    setPromptDialog({
      title: `${canCancel ? 'إلغاء' : 'طلب إلغاء'} الطلب ${target.orderNumber}`,
      label: sentToKitchen ? 'سبب الإلغاء (الطلب وصل للمطبخ — قد يتطلب موافقة)' : 'سبب الإلغاء',
      placeholder: 'مثال: العميل غادر، خطأ في الإدخال',
      confirmLabel: canCancel ? 'إلغاء الطلب' : 'إرسال طلب الإلغاء',
      required: true,
      danger: true,
      onSubmit: async (value: string) => {
        const reason = value.trim();
        if (!reason) { toast.error('سبب الإلغاء مطلوب'); return; }
        try {
          if (!canCancel) {
            await routeRestaurant(restaurant, 'requestOrderCancellation', target.id, reason);
            toast.success('تم إرسال طلب الإلغاء للمدير للموافقة');
            return;
          }
          await routeRestaurant(restaurant, 'cancelOrder', target.id, reason);
          setOrder(null);
          setOpenOrders(restaurant.getOpenOrders());
          toast.success('تم إلغاء الطلب');
        } catch (e: any) {
          if (isApprovalRequiredError(e?.message)) {
            toast.error('الإلغاء يتطلب موافقة', `${e?.message ?? ''} — بعد اعتماد الطلب أعد المحاولة.`);
          } else toast.error(e?.message);
        }
      },
    });
  }, [order, restaurant, clearCart, toast, can]);

  const flushingOfflineRef = useRef(false);
  const flushOfflineOrders = useCallback(async () => {
    if (flushingOfflineRef.current || !isLanClient()) return;
    flushingOfflineRef.current = true;
    try {
      let queue = await loadOfflineOrders();
      setOfflineOrders(queue);
      for (const item of queue) {
        let created: RestaurantOrder;
        try {
          created = await routeCall('restaurant.createOrder', restaurant, 'createOrder', [item.input as never], item.key) as RestaurantOrder;
          if (item.input.serviceMode === 'DELIVERY' || item.input.serviceMode === 'CATERING') {
            try { await routeCall('restaurant.ensureDeliveryOrder', deliveryService, 'ensureDeliveryOrder', [created.id]); } catch { /* optional */ }
          }
        } catch (e: any) {
          if (isHostOfflineError(e)) break; // still offline — keep everything and retry later
          // Rejected by the Host (e.g. table taken meanwhile): never lose it — restore as a held order.
          const held: HeldPosOrder = {
            id: `held_${item.id}`, savedAt: item.savedAt,
            label: `تعارض بعد الاتصال (${item.localNumber}): ${e?.message ?? ''}`.slice(0, 120),
            draft: item.draft,
          };
          const heldNext = [...loadHeldOrders().filter((order) => order.id !== held.id), held];
          saveHeldOrders(heldNext);
          const next = queue.filter((q) => q.id !== item.id);
          await saveOfflineOrders(next);
          queue = next;
          setHeldOrders(heldNext);
          toast.error(`تعذر تسجيل الطلب ${item.localNumber}`, `${e?.message ?? ''} — أُعيد إلى الطلبات المعلّقة لمراجعته.`);
          continue;
        }

        const next = queue.filter((q) => q.id !== item.id);
        try {
          await saveOfflineOrders(next);
        } catch (error) {
          toast.error(
            `تم إرسال ${item.localNumber} لكن تعذر تحديث الطابور المحلي`,
            error instanceof Error ? error.message : 'سيُعاد إرسال الطلب بنفس مفتاح منع التكرار عند المحاولة التالية.'
          );
          break;
        }
        queue = next;
        toast.success(`أُرسل الطلب ${item.localNumber} إلى النظام برقم ${created.orderNumber}`);
      }
      setOfflineOrders(queue);
      setOpenOrders(restaurant.getOpenOrders());
    } catch (error) {
      toast.error('تعذر معالجة طابور الطلبات غير المتصلة', error instanceof Error ? error.message : 'تعذر الوصول إلى التخزين المحلي.');
    } finally { flushingOfflineRef.current = false; }
  }, [restaurant, deliveryService, toast]);

  useEffect(() => {
    if (!isLanClient()) return undefined;
    void flushOfflineOrders();
    const timer = window.setInterval(() => { void flushOfflineOrders(); }, 15_000);
    window.addEventListener('online', flushOfflineOrders);
    return () => { window.clearInterval(timer); window.removeEventListener('online', flushOfflineOrders); };
  }, [flushOfflineOrders]);

  const flushingBillingsRef = useRef(false);
  const flushOfflineBillings = useCallback(async () => {
    if (flushingBillingsRef.current || !isLanClient()) return;
    flushingBillingsRef.current = true;
    try {
      let queue = await loadOfflineBillings();
      setOfflineBillings(queue);
      for (const item of queue) {
        try {
          await routeCall(
            'restaurant.billOrder',
            restaurant,
            'billOrder',
            [item.orderId, item.paymentType as never, item.options as never],
            item.key,
          );
          queue = queue.filter((billing) => billing.id !== item.id);
          await saveOfflineBillings(queue);
          setOfflineBillings(queue);
        } catch (error: any) {
          if (isHostOfflineError(error) || /الجهاز الرئيسي غير متصل|ECONNREFUSED|ETIMEDOUT/i.test(String(error?.message ?? error))) break;
          throw error;
        }
      }
    } catch (error: any) {
      toast.error('تعذر إرسال الفواتير المعلقة', error?.message);
    } finally {
      flushingBillingsRef.current = false;
    }
  }, [restaurant, toast]);

  useEffect(() => {
    if (!isLanClient()) return undefined;
    void flushOfflineBillings();
    const timer = window.setInterval(() => { void flushOfflineBillings(); }, 15_000);
    window.addEventListener('online', flushOfflineBillings);
    return () => { window.clearInterval(timer); window.removeEventListener('online', flushOfflineBillings); };
  }, [flushOfflineBillings]);

  /** Waiter flow: flags the table as asking for the bill so the cashier collects it. */
  const requestBillNow = useCallback(async () => {
    if (!order) { toast.error('لا يوجد طلب مفتوح'); return; }
    try {
      await routeRestaurant(restaurant, 'requestBill', order.id);
      setOpenOrders(restaurant.getOpenOrders());
      toast.success(`تم إرسال طلب الحساب للكاشير (${order.orderNumber})`);
    } catch (e: any) { toast.error(e?.message); }
  }, [order, restaurant, toast]);

  // ── Payment ──────────────────────────────────────────────────────────────

  const openPayment = useCallback(() => {
    if (!order) { toast.error('أرسل الطلب إلى المطبخ أولاً'); return; }
    setPaymentType('CASH');
    setCashReceived('');
    setPaymentRefs({});
    setTerminalConfirmed(false);
    setSplitAmounts({ CASH: 0, CARD: 0, BANK_TRANSFER: 0, CHEQUE: 0, WALLET: 0 });
    setSplitBillMode(false);
    setTip(null);
    // Re-read so a settings change made since page load is reflected in the previewed total.
    try { setPolicy(restaurantSettingsService.getOperationalSettings()); } catch { /* keep current */ }
    setBillItemIds(new Set(orderItems.filter((i) => i.kitchenStatus === 'SERVED').map((i) => i.id)));
    setPayOpen(true);
  }, [order, orderItems, toast]);

  const toggleBillItem = useCallback((itemId: string) => {
    setBillItemIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId); else next.add(itemId);
      return next;
    });
  }, []);

  /** فتح تلقائي بعد دفع نقدي عند تفعيل الخيار في إعدادات الطباعة؛ لا يعطّل التحصيل أبدًا. */
  const autoOpenDrawerAfterCash = useCallback(async (orderId: string) => {
    try {
      if (!restaurantSettingsService.getPrintTaxConfig().openDrawer) return;
      const res = await kickCashDrawer(printService.getSettings());
      if (!res.ok) { toast.warning('تعذر فتح الدرج تلقائيًا', res.error); return; }
      await routeRestaurant(restaurant, 'logCashDrawerOpen', 'AUTO', undefined, orderId);
    } catch { /* optional hardware */ }
  }, [printService, restaurant, toast]);

  const confirmPayment = useCallback(async (approvalIdOverride?: string) => {
    if (!order || processing) return;
    if (offlineBillings.some((item) => item.orderId === order.id)) {
      toast.error('التحصيل لهذا الطلب بانتظار الاتصال');
      return;
    }
    const approvalId = typeof approvalIdOverride === 'string' && approvalIdOverride.trim()
      ? approvalIdOverride.trim()
      : (discountApprovalId.trim() || undefined);
    const preview = activeBillPreview;
    if (!preview || preview.total <= 0) { toast.error('لا يوجد مبلغ للتحصيل'); return; }
    const giftAmt = giftCard ? round2(Math.min(giftCard.balance, preview.total)) : 0;
    const payDue = round2(preview.total - giftAmt);
    const billable = splitBillMode
      ? orderItems.filter((i) => billItemIds.has(i.id) && i.kitchenStatus !== 'VOID')
      : orderItems;
    if (!billable.length) { toast.error('حدد أصنافاً للفوترة'); return; }

    const discountMinor = Math.round(preview.discountAmt * 100);
    const serviceMinor = Math.round(preview.serviceAmt * 100);
    const itemIds = splitBillMode ? billable.map((i) => i.id) : undefined;
    const loyaltyRedemption = preview.loyaltyAmt > 0 && loyaltyRedeemValue > 0
      ? { points: Math.max(1, Math.floor(preview.loyaltyAmt / loyaltyRedeemValue)), discountAmount: preview.loyaltyAmt }
      : undefined;

    // Electronic tenders must carry a reference and an explicit terminal confirmation:
    // a card/wallet/transfer payment is never treated as successful before it is confirmed.
    const ELECTRONIC = ['CARD', 'WALLET', 'BANK_TRANSFER'];
    const electronicUsed = payDue <= 0.004 ? [] : paymentType === 'MIXED'
      ? ELECTRONIC.filter((m) => (splitAmounts[m] || 0) > 0)
      : ELECTRONIC.filter((m) => m === paymentType);
    if (electronicUsed.length) {
      const missing = electronicUsed.find((m) => !(paymentRefs[m] ?? '').trim());
      if (missing) { toast.error('أدخل مرجع المعاملة', 'مرجع العملية مطلوب للدفع الإلكتروني.'); return; }
      if (!terminalConfirmed) { toast.error('أكّد نجاح العملية', 'أكّد أن العملية نجحت على الجهاز قبل إتمام الدفع.'); return; }
    }

    // Build tender list
    const payments: { method: PosPaymentType; amount: number; reference?: string }[] = [];
    if (payDue <= 0.004) {
      // Fully covered by the gift card: no other tender leg.
    } else if (paymentType === 'MIXED') {
      for (const [method, amount] of Object.entries(splitAmounts)) {
        if (amount > 0) payments.push({ method: method as PosPaymentType, amount: round2(amount), reference: paymentRefs[method]?.trim() || undefined });
      }
      const tendered = round2(payments.filter((p) => p.method !== 'CREDIT').reduce((s, p) => s + p.amount, 0));
      const remainder = round2(payDue - tendered);
      if (remainder < -0.004) {
        toast.error('المبلغ المدفوع أكبر من المطلوب', 'عدّل مبالغ وسائل الدفع حتى لا تتجاوز إجمالي الفاتورة.');
        return;
      }
      if (remainder > 0.004) payments.push({ method: 'CREDIT', amount: remainder });
      // Overpayment needs no extra leg: paidAmount stays the tendered sum and
      // the invoice records it as fully paid (change is returned physically).
    } else if (paymentType === 'CREDIT') {
      payments.push({ method: 'CREDIT', amount: payDue });
    } else {
      const tendered = paymentType === 'CASH' && cashReceived !== ''
        ? Math.max(0, Number(cashReceived) || 0)
        : payDue;
      payments.push({ method: paymentType, amount: round2(tendered), reference: paymentRefs[paymentType]?.trim() || undefined });
      if (tendered < payDue - 0.004) {
        payments.push({ method: 'CREDIT', amount: round2(payDue - tendered) });
      }
    }

    if (giftCard && giftAmt > 0) {
      payments.unshift({ method: 'WALLET', amount: giftAmt, reference: `GC:${giftCard.code}` });
    }

    setProcessing(true);
    try {
      const invoice = await routeCall('restaurant.billOrder', restaurant, 'billOrder', [order.id, paymentType, {
        discountMinor,
        serviceChargeMinor: serviceMinor,
        taxPercentage: effTaxPct,
        tipAmount: preview.tipAmt > 0 ? preview.tipAmt : undefined,
        payments,
        itemIds,
        couponCode: couponCode || undefined,
        shiftId: activeShift?.id,
        loyaltyRedemption,
        giftCard: giftCard && giftAmt > 0 ? { code: giftCard.code, amount: giftAmt } : undefined,
        approvalId,
        discountReason: discountReason || undefined,
      }]);
      const full = salesService.getInvoiceById(invoice.id) ?? invoice;
      setReceipt(full as SalesInvoice & { items: any[] });
      setReceiptMeta({ serviceAmt: preview.serviceAmt, tipAmt: preview.tipAmt, roundingAmt: preview.roundingAmt });
      setPayOpen(false);
      if (payments.some((p) => p.method === 'CASH' && p.amount > 0)) void autoOpenDrawerAfterCash(order.id);
      const refreshed = restaurant.getOrder(order.id);
      setOrder(refreshed);
      setOpenOrders(restaurant.getOpenOrders());
      if (refreshed?.status === 'BILLED') {
        toast.success(`تم التحصيل — فاتورة ${invoice.invoiceNumber}`);
      } else {
        toast.success(`تم تحصيل جزء من الفاتورة — متبقي ${orderItems.length - billable.length} صنف`);
      }
    } catch (e: any) {
      if (isApprovalRequiredError(e?.message)) {
        setApprovalRetry({ approvalId: extractApprovalId(e.message), message: e.message });
      } else if (isLanClient() && /الجهاز الرئيسي غير متصل|ECONNREFUSED|ETIMEDOUT|network|offline/i.test(String(e?.message ?? e))) {
        try {
          const entry = newOfflineBilling(order.id, paymentType, {
            discountMinor,
            serviceChargeMinor: serviceMinor,
            taxPercentage: effTaxPct,
            tipAmount: preview.tipAmt > 0 ? preview.tipAmt : undefined,
            payments,
            itemIds,
            couponCode: couponCode || undefined,
            shiftId: activeShift?.id,
            loyaltyRedemption,
            giftCard: giftCard && giftAmt > 0 ? { code: giftCard.code, amount: giftAmt } : undefined,
            approvalId,
            discountReason: discountReason || undefined,
          });
          const queue = [...await loadOfflineBillings(), entry].filter((b, i, list) =>
            list.findIndex((x) => x.orderId === b.orderId && x.key === b.key) === i);
          await saveOfflineBillings(queue);
          setOfflineBillings(queue);
          setPayOpen(false);
          toast.warning(
            `تم حفظ التحصيل مؤقتاً`,
            `سيُرسل ${entry.localNumber} إلى الجهاز الرئيسي عند عودة الاتصال ولا تُكرر الفاتورة.`,
          );
        } catch (saveError: any) {
          toast.error('تعذر حفظ التحصيل محلياً', saveError?.message || 'لن تُفقد الفاتورة إلا عند تأمين التخزين.');
        }
      } else {
        toast.error('تعذر إتمام التحصيل', e?.message);
      }
    } finally {
      setProcessing(false);
    }
  }, [order, processing, offlineBillings, activeBillPreview, splitBillMode, orderItems, billItemIds, paymentType, splitAmounts, cashReceived, paymentRefs, terminalConfirmed, effTaxPct, couponCode, discountReason, loyaltyRedeemValue, loyaltyRedeemed, activeShift?.id, discountApprovalId, giftCard, autoOpenDrawerAfterCash, restaurant, salesService, toast]);

  /** Stored tax breakdown of the shown receipt (empty for invoices created before tax lines were stored). */
  const receiptTaxLines = useMemo(() => {
    if (!receipt) return [];
    try { return restaurant.getInvoiceTaxLines(receipt.id); } catch { return []; }
  }, [receipt, restaurant]);

  const printReceipt = useCallback(async () => {
    if (!receipt) return;
    try {
      const options: ThermalReceiptOptions = {
        headerLine: policy.receiptHeader,
        footerText: policy.receiptFooter,
        showTax: policy.receiptShowTax && receiptTaxLines.length <= 1,
        extraLines: [
          ...(policy.receiptShowTax && receiptTaxLines.length > 1
            ? receiptTaxLines.map((t) => ({ label: `${t.name} (${t.pct}%)`, amount: t.amount }))
            : []),
          { label: 'رسوم الخدمة', amount: receiptMeta?.serviceAmt ?? Number(receipt.extraFees || 0), show: policy.receiptShowServiceCharge },
          { label: 'الإكرامية', amount: receiptMeta?.tipAmt ?? 0 },
          { label: 'تقريب', amount: receiptMeta?.roundingAmt ?? 0 },
        ],
      };
      await printService.printThermalReceipt(receipt, options);
      toast.success('تم إرسال الإيصال للطابعة');
    } catch (e: any) {
      toast.error('تعذرت الطباعة', e?.message);
    }
  }, [receipt, receiptMeta, receiptTaxLines, policy, printService, toast]);

  /** Cancels a paid restaurant invoice (full reversal of totals + loyalty redemption restore). */
  const voidReceipt = useCallback(async (reason = 'إلغاء فاتورة نقطة بيع') => {
    if (!receipt) return;
    setProcessing(true);
    try {
      const invoice = await salesService.voidInvoice(receipt.id, reason);
      setReceipt(invoice as SalesInvoice & { items: any[] });
      toast.success(`تم إلغاء الفاتورة ${invoice.invoiceNumber}`);
      if (order) {
        setOrder(restaurant.getOrder(order.id));
        setOpenOrders(restaurant.getOpenOrders());
      }
    } catch (e: any) {
      toast.error('تعذر إلغاء الفاتورة', e?.message);
    } finally {
      setProcessing(false);
    }
  }, [receipt, order, restaurant, salesService, toast]);


  /** فتح يدوي («بدون بيع»): يتطلب سببًا ويُسجَّل في التدقيق. */
  const openCashDrawer = useCallback(() => {
    setPromptDialog({
      title: 'فتح درج النقدية (بدون بيع)',
      label: 'سبب الفتح',
      placeholder: 'مثال: صرف فكة، مصروف، تصحيح',
      required: true,
      confirmLabel: 'فتح الدرج',
      onSubmit: async (reason) => {
        setPromptDialog(null);
        const res = await kickCashDrawer(printService.getSettings());
        if (!res.ok) { toast.error('تعذر فتح الدرج', res.error); return; }
        try { await routeRestaurant(restaurant, 'logCashDrawerOpen', 'MANUAL', reason, order?.id ?? null); }
        catch (e: any) { toast.warning('فُتح الدرج لكن تعذر تسجيل السبب', e?.message); return; }
        toast.success('تم فتح درج النقدية');
      },
    });
  }, [printService, restaurant, order?.id, toast]);

  const closeReceipt = useCallback(() => {
    setReceipt(null);
    resetForNewOrder();
  }, [resetForNewOrder]);

  // ── Exposed ──────────────────────────────────────────────────────────────

  return {
    loading, toast, kotFailures, retryKotFailure, dismissKotFailure,
    categories, menuItems, groups, tables, customers, warehouses, enabledModes,
    deliveryZones,
    servicePct, setServicePct, taxPct, setTaxPct,
    policy, tip, setTip, receiptMeta,
    typeProfile, patchTypeDetails, modalTemp, setModalTemp, modifierBlockedReason,
    quickView, setQuickView, favorites, offerIds, bestSellerIds, stockOutIds, quickAddItem, showItemAvailability,
    itemUnavailableReason, toggleFavoriteItem, saveModalAsFavorite, removeFavoriteCombo, addFavoriteCombo, resetItemModal,
    actor, setActor, branchName, activeShift, online, can, printerName: (()=>{ try { return printService.getSettings().thermalPrinterName || ''; } catch { return ''; } })(),
    restaurantName: SettingsService.getValue('showroomName') || '', terminalId: (()=>{ try { return getLanClientSnapshot().config.deviceCode || ''; } catch { return ''; } })(),
    order, orderItems, pendingServeCount, draft, patchDraft, behavior,
    search, setSearch, categoryId, setCategoryId, featuredOnly, setFeaturedOnly, availableOnly, setAvailableOnly,
    visibleItems, selectedCustomer, warehouseId,
    cartSubtotal, fullBillPreview, splitPreview, activeBillPreview, discountPct, setDiscountPct, discountFixed, discountReason,
    discountModalOpen, setDiscountModalOpen, discountPolicy, discountPresets, discountLimitPct, applyManualDiscount, removeDiscount,
    openOrders, heldOrders, pendingOpen, setPendingOpen,
    reprintTypeSlips, setItemGroup, sendGroup, setItemMeta, sendSingleLine, moveItemToOrder, changeItemPriceNow, duplicateCartLine, duplicateOrderItem, getOrderAudit, getOpenPaid, getCancelledOrders, reopenOrderNow,
    itemModal, setItemModal, modalQty, setModalQty, modalNotes, setModalNotes, modalExclusions, setModalExclusions,
    modalSeat, setModalSeat, modalDiscount, setModalDiscount, modalPrice, setModalPrice, modalSizeId, selectModalSize,
    modalMods, modalGroups, modalPreview, toggleModalMod, decrementModalMod, openItemModal, openOrderItemEdit, openCartLineEdit, confirmItemModal,
    addCartLine, updateCartLine, removeCartLine, clearCart,
    sendPendingToKitchen, fireHeldToKitchen, holdOrder, resumeHeld, deleteHeld, resumeOpenOrder, refreshOrder,
    changeItemQty, setItemQty, removeOrderItemNow, voidOrderItemNow, voidTarget, setVoidTarget, submitVoidItem, editSentItemNotes,
    offlineOrders, offlineBillings, requestBillNow, saveOrderNotes, saveOrderDetails, changeMode, assignTable, assignWaiter, waiterOptions, transferOrderToBranch, mergeWithTable, cancelOrderNow, splitOpen, setSplitOpen, splitOrderNow,
    defaultPrepMinutes, tablePickerOpen, setTablePickerOpen, restaurant, refreshFloor, setOrderFees, recalcOrder,
    payOpen, setPayOpen, openPayment, paymentType, setPaymentType, PAYMENT_LABELS,
    cashReceived, setCashReceived, splitAmounts, setSplitAmounts,
    paymentRefs, setPaymentRefs, terminalConfirmed, setTerminalConfirmed,
    couponCode, couponAppliedAmt, couponBusy, applyCoupon, clearCoupon,
    giftCard, giftBusy, giftApplied, payPreview, applyGiftCard, clearGiftCard,
    loyaltyRedeemed, loyaltyBalance, loyaltyRedeemValue, setLoyaltyRedeemValue,
    splitBillMode, setSplitBillMode, billItemIds, setBillItemIds, toggleBillItem,
    confirmPayment, processing,
    discountApprovalId, setDiscountApprovalId, approvalRetry, setApprovalRetry,
    receipt, setReceipt, receiptTaxLines, printReceipt, voidReceipt, openCashDrawer, closeReceipt,
    newOrder,
    confirmDialog, setConfirmDialog, promptDialog, setPromptDialog,
    customerDisplayOpen, toggleCustomerDisplay,
    lineUnitPrice, lineTotal, modifierTotal, cartToItemInputs,
    orderItemToCartLine, MODE_LABELS: SERVICE_MODE_LABELS,
    searchRef, HELD_POS_KEY,
  };
}
