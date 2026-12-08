import { routeCall } from '../../../services/domains/lan/LanClientService';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { parseCoordinates, formatCoordinates } from '../../../utils/shared/geo';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantService, SERVICE_MODE_LABELS } from '../../../services/domains/restaurant/RestaurantService';
import { isWithinMenuItemAvailabilityWindow, RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantRecipeService } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { RestaurantDeliveryService } from '../../../services/domains/restaurant/RestaurantDeliveryService';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import { CustomerService } from '../../../services/domains/customers/CustomerService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { CashierService } from '../../../services/domains/finance/CashierService';
import { SalesService } from '../../../services/domains/sales/SalesService';
import { ElectronicInvoiceService } from '../../../services/domains/sales/ElectronicInvoiceService';
import { PrintService } from '../../../services/shared/PrintService';
import { printKitchenTicketsByStation, printKitchenModificationTicket, type KotPrintFailure } from '../../../services/domains/restaurant/kitchenTicketPrinter';
import { stockPolicyService, type StockShortagePolicy } from '../../../services/domains/restaurant/StockPolicyService';
import { paymentTransactionService, type PaymentTransaction } from '../../../services/domains/restaurant/payment/PaymentTransactionService';
import { pullPaymentWebhookEvents } from '../../../services/domains/restaurant/PaymentWebhookClient';
import { notifyRestaurantKdsUpdate } from '../../../services/domains/restaurant/restaurantEvents';
import { SettingsService } from '../../../services/domains/config/SettingsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { restaurantSettingsService, RESTAURANT_SETTINGS_DEFAULTS, type RestaurantOperationalSettings } from '../../../services/domains/restaurant/RestaurantSettingsService';
import { type BillTip } from '../../../services/domains/restaurant/billAdjustments';
import { computeBillPreview } from './posTotals';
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
  RestaurantServiceMode,
  RestaurantTable,
} from '../../../services/domains/restaurant/types';
import {
  HELD_POS_KEY, cartToItemInputs, groupsForItem, lineTotal, lineUnitPrice,
  loadHeldOrders, modifierSelectionError, modifierTotal, orderItemToCartLine, round2, saveHeldOrders, fmt,
  type HeldPosOrder, type PosCartLine, type PosDraft, type PosModifierSelection,
} from './posShared';

export type PosPaymentType = 'CASH' | 'CARD' | 'WALLET' | 'BANK_TRANSFER' | 'CHEQUE' | 'CREDIT' | 'MIXED' | 'ONLINE';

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

const PAYMENT_LABELS: Record<PosPaymentType, string> = {
  CASH: 'نقدي', CARD: 'بطاقة', WALLET: 'محفظة إلكترونية',
  BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك', CREDIT: 'آجل', MIXED: 'دفع مختلط',
  ONLINE: 'دفع QR إلكتروني',
};

let lineKeySeq = 0;
const nextLineKey = () => `line-${Date.now()}-${++lineKeySeq}`;

export function useRestaurantPos() {
  const toast = useToast();
  const [kotFailures, setKotFailures] = useState<KotPrintFailure[]>([]);
  const retryKotFailure = useCallback(async (f: KotPrintFailure) => {
    const ok = await f.retry();
    if (ok) {
      setKotFailures((list) => list.filter((x) => x !== f));
      toast.success(`تمت طباعة تذكرة ${f.stationName}`);
    } else {
      toast.error(`تعذرت طباعة تذكرة ${f.stationName}`, f.error);
    }
  }, [toast]);
  const dismissKotFailure = useCallback((f: KotPrintFailure) => setKotFailures((list) => list.filter((x) => x !== f)), []);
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
  const einvoiceService = useMemo(() => new ElectronicInvoiceService(), []);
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
  });
  const [behavior, setBehavior] = useState<RestaurantBehaviorProfile>(() => getRestaurantBehavior('FULL_SERVICE'));
  const [servicePct, setServicePct] = useState(0);
  const [taxPct, setTaxPct] = useState(0);
  const [actor, setActor] = useState(AuthService.getCurrentUser());
  const [branchName, setBranchName] = useState('');
  const [activeShift, setActiveShift] = useState<CashShift | null>(null);
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine));

  const [order, setOrder] = useState<RestaurantOrder | null>(null);
  const [onlinePaymentTx, setOnlinePaymentTx] = useState<PaymentTransaction | null>(null);
  const [draft, setDraft] = useState<PosDraft>({ ...EMPTY_DRAFT });
  const [discountPct, setDiscountPct] = useState(0);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState<string>('ALL');
  const [featuredOnly, setFeaturedOnly] = useState(false);
  const [availableOnly, setAvailableOnly] = useState(true);
  const [openOrders, setOpenOrders] = useState<RestaurantOrder[]>([]);
  const [heldOrders, setHeldOrders] = useState<HeldPosOrder[]>(() => loadHeldOrders());

  const [itemModal, setItemModal] = useState<ItemModalState | null>(null);
  const [modalQty, setModalQty] = useState(1);
  const [modalNotes, setModalNotes] = useState('');
  const [modalSeat, setModalSeat] = useState<number | ''>('');
  const [modalDiscount, setModalDiscount] = useState(0);
  const [modalPrice, setModalPrice] = useState('');
  const [modalSizeId, setModalSizeId] = useState('');
  const [modalMods, setModalMods] = useState<Record<string, string[]>>({});

  const [pendingOpen, setPendingOpen] = useState(false);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [paymentType, setPaymentType] = useState<PosPaymentType>('CASH');
  const [cashReceived, setCashReceived] = useState('');
  /** Terminal / wallet / transfer reference per method + explicit "confirmed on terminal" flag. */
  const [paymentRefs, setPaymentRefs] = useState<Record<string, string>>({});
  const [terminalConfirmed, setTerminalConfirmed] = useState(false);
  const [splitAmounts, setSplitAmounts] = useState<Record<string, number>>({ CASH: 0, CARD: 0, BANK_TRANSFER: 0, CHEQUE: 0, WALLET: 0, ONLINE: 0 });
  const [splitBillMode, setSplitBillMode] = useState(false);
  const [billItemIds, setBillItemIds] = useState<Set<string>>(new Set());
  const [receipt, setReceipt] = useState<(SalesInvoice & { items: any[] }) | null>(null);
  const [processing, setProcessing] = useState(false);
  const [discountApprovalId, setDiscountApprovalId] = useState('');
  const [approvalRetry, setApprovalRetry] = useState<{ approvalId: string; message: string } | null>(null);
  const [policy, setPolicy] = useState<RestaurantOperationalSettings>(() => ({
    serviceChargePct: 0, taxPct: 0, defaultDeliveryFee: 0,
    enableDineIn: true, enableTakeaway: true, enableDelivery: true, enableCounter: true,
    tipsEnabled: RESTAURANT_SETTINGS_DEFAULTS.tipsEnabled, tipPresets: [5, 10, 15],
    roundingMode: RESTAURANT_SETTINGS_DEFAULTS.roundingMode,
    receiptHeader: '', receiptFooter: '', receiptShowTax: true, receiptShowServiceCharge: true,
  }));
  const [tip, setTip] = useState<BillTip | null>(null);
  const [couponCode, setCouponCode] = useState('');
  const [couponAppliedAmt, setCouponAppliedAmt] = useState(0);
  const [couponBusy, setCouponBusy] = useState(false);
  const [loyaltyRedeemValue, setLoyaltyRedeemValue] = useState(0);
  const [receiptMeta, setReceiptMeta] = useState<{ serviceAmt: number; tipAmt: number; roundingAmt: number } | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<PosConfirmDialog | null>(null);
  const [promptDialog, setPromptDialog] = useState<PosPromptDialog | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const can = useCallback(
    (permission: string) => PermissionService.can(actor, permission),
    [actor]
  );

  const load = useCallback(() => {
    setLoading(true);
    try {
      setCategories(menuService.getCategories().filter((c) => c.isActive));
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
        const db = (restaurant as any).db;
        const rows: { key: string; value: string }[] = db.query(
          `SELECT key, value FROM system_settings WHERE key IN (
            'restaurant.service_charge_pct','restaurant.tax_pct',
            'restaurant.enable_dine_in','restaurant.enable_takeaway','restaurant.enable_delivery','restaurant.enable_counter')`
        );
        const map = new Map(rows.map((r: any) => [r.key, r.value]));
        setServicePct(Number(map.get('restaurant.service_charge_pct') ?? 0) || 0);
        const configuredTax = Number(SettingsService.getSettings().defaultTaxPercentage ?? 0) || 0;
        setTaxPct(Number(map.get('restaurant.tax_pct') ?? configuredTax) || configuredTax);
        setEnabledModes({
          DINE_IN: map.get('restaurant.enable_dine_in') !== '0',
          TAKEAWAY: map.get('restaurant.enable_takeaway') !== '0',
          DELIVERY: map.get('restaurant.enable_delivery') !== '0',
          COUNTER: map.get('restaurant.enable_counter') !== '0',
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
      setActiveShift(user ? cashierService.getActiveShift(user.id) : null);
    } catch (e: any) {
      toast.error('تعذر تحميل بيانات نقطة البيع', e?.message);
    } finally {
      setLoading(false);
    }
  }, [restaurant, menuService, customersService, inventoryService, cashierService, branchAccess, toast]);

  useEffect(() => { load(); }, [load]);

  // Track the latest online-payment transaction for the open order so the
  // cashier can see/verify a guest's QR payment request.
  useEffect(() => {
    if (!order?.id) { setOnlinePaymentTx(null); return; }
    try {
      setOnlinePaymentTx(paymentTransactionService.getTransactionByOrderId(order.id));
    } catch {
      setOnlinePaymentTx(null);
    }
  }, [order?.id, order?.status]);

  // Periodically pull payment-gateway webhook callbacks from Central Server
  // (silent) so online payments confirm even if the guest never polls.
  useEffect(() => {
    const pull = async () => {
      try {
        const r = await pullPaymentWebhookEvents();
        if (r.verified > 0 && order?.id) {
          setOnlinePaymentTx(paymentTransactionService.getTransactionByOrderId(order.id));
        }
      } catch { /* offline / not configured — polling stays manual */ }
    };
    const t = setInterval(() => void pull(), 60000);
    return () => clearInterval(t);
  }, [order?.id]);

  const verifyOnlinePayment = useCallback(async () => {
    if (!order?.id) return;
    try {
      let tx = paymentTransactionService.getTransactionByOrderId(order.id);
      if (!tx) { toast.info('لا يوجد دفع إلكتروني لهذا الطلب.'); return; }
      if (!['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(tx.status)) {
        await paymentTransactionService.verifyTransaction(tx.id);
        tx = paymentTransactionService.getTransaction(tx.id);
      }
      setOnlinePaymentTx(tx);
      if (tx?.status === 'SUCCEEDED') toast.success('تم تأكيد الدفع الإلكتروني.');
      else if (tx?.status === 'FAILED') toast.error(tx.error || 'فشلت عملية الدفع الإلكتروني.');
      else toast.info('الدفع الإلكتروني ما زال قيد الانتظار.');
    } catch (e: any) {
      toast.error('تعذر التحقق من الدفع', e?.message);
    }
  }, [order?.id, toast]);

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

  const effectivePriceMap = useMemo(() => {
    try {
      const branchId = order?.branchId || tables[0]?.branchId || '';
      if (!branchId) return {};
      return menuService.resolveEffectivePriceMap(branchId, draft.mode);
    } catch {
      return {};
    }
  }, [menuService, order?.branchId, tables, draft.mode]);

  const visibleItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems
      .filter((item) => {
        if (categoryId !== 'ALL' && item.menuCategoryId !== categoryId) return false;
        if (item.serviceModes && !item.serviceModes.includes(draft.mode)) return false;
        if (featuredOnly && !item.isFeatured) return false;
        if (availableOnly && (!item.isAvailable || item.isHidden)) return false;
        if (!q) return true;
        return item.productName.toLowerCase().includes(q)
          || (item.productSku ?? '').toLowerCase().includes(q)
          || (item.productBarcode ?? '').toLowerCase().includes(q);
      })
      .map((item) => {
        const base = effectivePriceMap[item.productId] ?? item.unitPrice;
        let adjusted = base;
        try {
          const hh = restaurantSettingsService.getHappyHourConfig();
          if (hh.enabled && hh.discountPct > 0 && hh.from && hh.until) {
            const now = new Date();
            const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
            const inWindow = hh.from <= hh.until
              ? (hhmm >= hh.from && hhmm <= hh.until)
              : (hhmm >= hh.from || hhmm <= hh.until);
            if (inWindow) adjusted = round2(adjusted * (1 - hh.discountPct / 100));
          }
          const menus = restaurantSettingsService.getMultiMenus();
          const activeMenu = menus.find((m) => m.active && m.priceAdjPct !== 0);
          if (activeMenu) adjusted = round2(adjusted * (1 + activeMenu.priceAdjPct / 100));
        } catch { /* pricing rules optional */ }
        return adjusted !== item.unitPrice ? { ...item, unitPrice: adjusted } : item;
      });
  }, [menuItems, effectivePriceMap, search, categoryId, featuredOnly, availableOnly, draft.mode]);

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
      const manual = round2(Math.min(subtotal, subtotal * (discountPct / 100)));
      const afterCoupon = round2(subtotal - manual - round2(Math.min(Math.max(0, subtotal - manual), couponAppliedAmt)));
      return round2(Math.min(offered, Math.max(0, afterCoupon)));
    } catch { return 0; }
  }, [order, orderItems, discountPct, couponAppliedAmt, loyaltyRedeemValue, engagementService]);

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

  /** Preview of the invoice for the current billable set (full order or selected subset). */
  const billPreview = useCallback((items: RestaurantOrderItem[], isFull: boolean) => computeBillPreview(items, isFull, {
    discountPct, couponAppliedAmt, loyaltyRedeemed, servicePct, taxPct,
    deliveryFee: order?.deliveryFee ?? 0, tip, tipsEnabled: policy.tipsEnabled, roundingMode: policy.roundingMode,
  }), [discountPct, servicePct, taxPct, order?.deliveryFee, tip, policy.tipsEnabled, policy.roundingMode, couponAppliedAmt, loyaltyRedeemed]);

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
  const applyCoupon = useCallback((rawCode: string) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) { clearCoupon(); return; }
    if (!order) { toast.error('لا يوجد طلب لتطبيق الكوبون'); return; }
    const subtotal = round2(orderItems.reduce((sum, i) => sum + i.lineTotal, 0));
    const manualDiscount = round2(Math.min(subtotal, subtotal * (discountPct / 100)));
    setCouponBusy(true);
    try {
      const result = engagementService.validateCoupon(code, round2(subtotal - manualDiscount), order.branchId);
      setCouponCode(code);
      setCouponAppliedAmt(round2(result.discount));
      toast.success(`تم تطبيق الكوبون ${code}`, `خصم ${fmt(result.discount)}`);
    } catch (e: any) {
      clearCoupon();
      toast.error('كوبون غير صالح', e?.message);
    } finally {
      setCouponBusy(false);
    }
  }, [order, orderItems, discountPct, engagementService, clearCoupon, toast]);

  // ── Draft helpers ────────────────────────────────────────────────────────

  const patchDraft = useCallback((patch: Partial<PosDraft>) => {
    setDraft((d) => ({ ...d, ...patch }));
  }, []);

  const resetForNewOrder = useCallback(() => {
    setOrder(null);
    setDraft({ ...EMPTY_DRAFT, mode: behavior.defaultServiceMode });
    setBillItemIds(new Set());
    setSplitBillMode(false);
    setCouponCode('');
    setCouponAppliedAmt(0);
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
    try {
      const items = cartToItemInputs(lines);
      let updated: RestaurantOrder;
      if (order) {
        updated = await routeRestaurant(restaurant, 'addItemsToOrder', order.id, items);
      } else {
        updated = await routeRestaurant(restaurant, 'createOrder', {
          serviceMode: draft.mode,
          tableId: draft.tableId || undefined,
          customerId: draft.customerId,
          warehouseId,
          guestCount: draft.guestCount,
          guestName: draft.guestName || undefined,
          guestPhone: draft.guestPhone || undefined,
          notes: draft.orderNotes || undefined,
          deliveryZone: draft.mode === 'DELIVERY' ? draft.deliveryZone || undefined : undefined,
          deliveryAddress: draft.mode === 'DELIVERY' ? draft.deliveryAddress || undefined : undefined,
          deliveryPhone: draft.mode === 'DELIVERY' ? draft.deliveryPhone || undefined : undefined,
          deliveryFeeMinor: draft.mode === 'DELIVERY' ? Math.round(draft.deliveryFee * 100) : 0,
          deliveryLat: geo?.lat ?? null,
          deliveryLng: geo?.lng ?? null,
          items,
        });
        if (draft.mode === 'DELIVERY') {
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
        tableName: tables.find((t) => t.id === updated.tableId)?.tableNumber != null
          ? String(tables.find((t) => t.id === updated.tableId)?.tableNumber)
          : null,
        items: lines.map((l) => ({
          productName: l.menuItem.productName,
          quantity: l.quantity,
          kitchenStationId: l.menuItem.stationId ?? null,
          seatNumber: null,
          notes: l.notes ?? null,
        })),
        stations: menuService.getStations(),
      }).then((r) => {
        if (r.failed.length) {
          setKotFailures((list) => [...list, ...r.failed]);
          toast.error('فشلت طباعة تذكرة المطبخ', r.failed.map((f) => `${f.stationName}: ${f.error}`).join(' | '));
        }
      }).catch((err) => toast.error('فشلت طباعة تذكرة المطبخ', err?.message));
    } catch (e: any) {
      toast.error('تعذر إرسال الطلب', e?.message);
    } finally {
      setProcessing(false);
    }
  }, [processing, draft, order, warehouses.length, warehouseId, restaurant, deliveryService, toast]);

  // ── Item modal ───────────────────────────────────────────────────────────

  const openItemModal = useCallback((item: RestaurantMenuItem) => {
    if (!item.isAvailable || item.isHidden) {
      toast.error('الصنف غير متاح حالياً');
      return;
    }
    setItemModal({ item });
    setModalQty(1);
    setModalNotes('');
    setModalSeat('');
    setModalDiscount(0);
    const sizes = item.sizes.filter((z) => z.isAvailable);
    const def = sizes.find((z) => z.isDefault) ?? sizes[0];
    setModalSizeId(def?.id ?? '');
    setModalPrice(def ? String(def.price) : '');
    setModalMods({});
  }, [toast]);

  /** Choose a size: its own price becomes the base price of the line. */
  const selectModalSize = useCallback((sizeId: string) => {
    const size = itemModal?.item.sizes.find((z) => z.id === sizeId);
    if (!size) return;
    setModalSizeId(size.id);
    setModalPrice(String(size.price));
  }, [itemModal]);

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
  }, [menuItems, groups, toast]);

  const openCartLineEdit = useCallback((line: PosCartLine) => {
    setItemModal({ item: line.menuItem, editCartKey: line.key });
    setModalQty(line.quantity);
    setModalNotes(line.notes);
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
  }, [groups]);

  const toggleModalMod = useCallback((group: RestaurantModifierGroup, modId: string) => {
    setModalMods((prev) => {
      const current = prev[group.id] ?? [];
      const next = current.includes(modId)
        ? current.filter((m) => m !== modId)
        : group.maxSelect === 1
          ? [modId]
          : group.maxSelect > 0 && current.length >= group.maxSelect
            ? current
            : [...current, modId];
      return { ...prev, [group.id]: next };
    });
  }, []);

  const modalGroups = useMemo(
    () => (itemModal ? groupsForItem(itemModal.item, groups) : []),
    [itemModal, groups]
  );

  const modalPreview = useMemo(() => {
    if (!itemModal) return { modifiers: [] as PosModifierSelection[], unitPrice: 0, total: 0 };
    const modifiers: PosModifierSelection[] = [];
    const chosenSize = itemModal.item.sizes.find((z) => z.id === modalSizeId);
    if (chosenSize) modifiers.push({ name: `الحجم: ${chosenSize.name}`, priceMinor: 0 });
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
        if (m.name.startsWith('الحجم: ')) continue; // size is re-derived from the current selection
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
  }, [itemModal, modalGroups, modalMods, modalPrice, modalSizeId, modalQty, modalDiscount, draft.lines]);

  const confirmItemModal = useCallback(async (sendToKitchen = false) => {
    if (!itemModal) return;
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
    // Stock check based on policy settings
    const policySettings = stockPolicy.getSettings();
    if (policySettings.enabled) {
      try {
        const check = recipeService.checkIngredientStock(itemModal.item.id, modalSizeId || null, modalQty > 0 ? modalQty : 1);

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
                toast.warning('مخزون المكونات غير كافٍ - سيتم تسجيل تجاوز', shortageMessage);
                // Record override when order is saved
              } else {
                toast.error('لا يمكن إضافة الصنف: مخزون المكونات غير كافٍ (يتطلب صلاحية المدير)', shortageMessage);
                return;
              }
              break;
          }
        }
      } catch { /* stock check is advisory — never block the sale */ }
    }
    const { modifiers } = modalPreview;
    const baseOverride = modalPrice !== '' ? Number(modalPrice) : undefined;
    const priceOverride = baseOverride !== undefined && Number.isFinite(baseOverride) && baseOverride >= 0
      ? baseOverride
      : undefined;

    if (itemModal.editItem) {
      if (!order) { setItemModal(null); return; }
      // Replace the order line: remove + re-add with new options (NEW items only).
      setProcessing(true);
      try {
        const input = [{
          productId: itemModal.item.productId,
          menuItemId: itemModal.item.id,
          quantity: modalQty,
          unitPrice: priceOverride,
          discount: modalDiscount || undefined,
          notes: modalNotes || undefined,
          seatNo: modalSeat === '' ? undefined : Number(modalSeat),
          modifiers,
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
      notes: modalNotes,
      seatNo: modalSeat === '' ? null : Number(modalSeat),
      discount: modalDiscount || 0,
      unitPrice: priceOverride,
    };
    if (itemModal.editCartKey) {
      updateCartLine(itemModal.editCartKey, {
        quantity: modalQty,
        modifiers,
        notes: modalNotes,
        seatNo: modalSeat === '' ? null : Number(modalSeat),
        discount: modalDiscount || 0,
        unitPrice: priceOverride,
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
    setItemModal(null);
    toast.success(`أُضيف ${itemModal.item.productName} للسلة`);
  }, [itemModal, modalGroups, modalMods, modalPreview, modalQty, modalNotes, modalSeat, modalDiscount, modalPrice, modalSizeId, recipeService, order, restaurant, addCartLine, updateCartLine, toast, sendLinesToOrder]);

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
      setDraft({ ...held.draft, lines: held.draft.lines.map((l) => ({ ...l, modifiers: [...l.modifiers] })) });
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
      },
      stations: menuService.getStations(),
    });
  }, [tables, menuService]);

  const changeItemQty = useCallback(async (item: RestaurantOrderItem, delta: number) => {
    const next = round2(item.quantity + delta);
    if (next <= 0) { removeOrderItemNow(item); return; }
    const wasSent = item.kitchenStatus === 'PREPARING' || item.kitchenStatus === 'READY';
    try {
      const updated = await routeRestaurant(restaurant, 'updateItemQuantity', item.id, next);
      setOrder(updated);
      if (wasSent && order) {
        const fresh = updated.items.find((i) => i.id === item.id);
        if (fresh) printItemModification(updated, fresh, `الكمية: ${item.quantity} → ${next}`);
      }
    } catch (e: any) { toast.error(e?.message); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant, toast, order, printItemModification]);

  const setItemQty = useCallback(async (item: RestaurantOrderItem, qty: number) => {
    if (!Number.isFinite(qty) || qty <= 0) return;
    const wasSent = item.kitchenStatus === 'PREPARING' || item.kitchenStatus === 'READY';
    try {
      const updated = await routeRestaurant(restaurant, 'updateItemQuantity', item.id, qty);
      setOrder(updated);
      if (wasSent && order) {
        const fresh = updated.items.find((i) => i.id === item.id);
        if (fresh) printItemModification(updated, fresh, `الكمية: ${item.quantity} → ${qty}`);
      }
    } catch (e: any) { toast.error(e?.message); }
  }, [restaurant, toast, order, printItemModification]);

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
    try {
      const updated = await routeRestaurant(restaurant, 'removeOrderItem', item.id);
      setOrder(updated ?? null);
      setOpenOrders(restaurant.getOpenOrders());
    } catch (e: any) { toast.error(e?.message); }
  }, [restaurant, toast]);

  const voidOrderItemNow = useCallback((item: RestaurantOrderItem, reason?: string) => {
    const runVoid = async (finalReason?: string) => {
      try {
        setOrder(await routeRestaurant(restaurant, 'voidOrderItem', item.id, finalReason || undefined));
      } catch (e: any) { toast.error(e?.message); }
    };
    if (reason !== undefined) { runVoid(reason); return; }
    const pinDialog: PosPromptDialog = {
      title: 'موافقة المدير على الإلغاء',
      label: 'رمز المدير (PIN)',
      placeholder: 'أدخل رمز PIN',
      required: true,
      secret: true,
      danger: true,
      confirmLabel: 'متابعة',
      onSubmit: (pin) => {
        if (pin.trim().length < 4) {
          toast.error('موافقة المدير (PIN من 4 أرقام على الأقل) مطلوبة لإلغاء الصنف');
          setPromptDialog({ ...pinDialog });
          return;
        }
        setPromptDialog({
          title: `إلغاء الصنف — ${item.productName}`,
          label: 'سبب الإلغاء',
          placeholder: 'مثال: خطأ في الطلب',
          required: true,
          danger: true,
          confirmLabel: 'تأكيد الإلغاء',
          onSubmit: (value) => {
            runVoid(value.trim() || undefined);
            setPromptDialog(null);
          },
        });
      },
    };
    setPromptDialog(pinDialog);
  }, [restaurant, toast]);

  const saveOrderNotes = useCallback(async () => {
    if (!order) return;
    try {
      setOrder(await routeRestaurant(restaurant, 'updateOrderDetails', order.id, { notes: draft.orderNotes }));
      toast.success('تم حفظ ملاحظة الطلب');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, draft.orderNotes, restaurant, toast]);

  /** Push draft-level fields (guests, delivery, guest contact) onto the open order. */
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

  const waiterOptions = useMemo(() => {
    const names = new Set<string>();
    tables.forEach((t) => { if (t.waiterName) names.add(t.waiterName); });
    openOrders.forEach((o) => { if (o.waiterName) names.add(o.waiterName); });
    if (order?.waiterName) names.add(order.waiterName);
    return [...names];
  }, [tables, openOrders, order?.waiterName]);

  const assignWaiter = useCallback(async (waiterName: string) => {
    const tableId = order?.tableId ?? (draft.tableId || null);
    if (!tableId) { toast.error('اختر طاولة أولاً لتعيين النادل'); return; }
    try {
      await routeRestaurant(restaurant, 'setTableWaiter', tableId, waiterName.trim() || null);
      if (order) {
        const refreshed = restaurant.getOrder(order.id);
        if (refreshed) setOrder(refreshed);
      }
      setOpenOrders(restaurant.getOpenOrders());
      toast.success(waiterName.trim() ? 'تم تعيين النادل' : 'تم إلغاء تعيين النادل');
    } catch (e: any) { toast.error(e?.message); }
  }, [order, draft.tableId, restaurant, toast]);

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

  const cancelOrderNow = useCallback(() => {
    if (!order) { clearCart(); return; }
    const target = order;
    setConfirmDialog({
      title: `إلغاء الطلب ${target.orderNumber}؟`,
      message: 'سيتم إلغاء الطلب نهائياً.',
      confirmLabel: 'إلغاء الطلب',
      danger: true,
      onConfirm: async () => {
        try {
          await routeRestaurant(restaurant, 'cancelOrder', target.id);
          setOrder(null);
          setOpenOrders(restaurant.getOpenOrders());
          toast.success('تم إلغاء الطلب');
        } catch (e: any) { toast.error(e?.message); }
      },
    });
  }, [order, restaurant, clearCart, toast]);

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

  const confirmPayment = useCallback(async (approvalIdOverride?: string) => {
    if (!order || processing) return;
    const approvalId = typeof approvalIdOverride === 'string' && approvalIdOverride.trim()
      ? approvalIdOverride.trim()
      : (discountApprovalId.trim() || undefined);
    const preview = activeBillPreview;
    if (!preview || preview.total <= 0) { toast.error('لا يوجد مبلغ للتحصيل'); return; }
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
    const ELECTRONIC = ['CARD', 'WALLET', 'BANK_TRANSFER', 'ONLINE'];
    const electronicUsed = paymentType === 'MIXED'
      ? ELECTRONIC.filter((m) => (splitAmounts[m] || 0) > 0)
      : ELECTRONIC.filter((m) => m === paymentType);
    if (electronicUsed.length) {
      const missing = electronicUsed.find((m) => !(paymentRefs[m] ?? '').trim());
      if (missing) { toast.error('أدخل مرجع المعاملة', 'مرجع العملية مطلوب للدفع الإلكتروني.'); return; }
      if (!terminalConfirmed) { toast.error('أكّد نجاح العملية', 'أكّد أن العملية نجحت على الجهاز قبل إتمام الدفع.'); return; }
    }

    // Build tender list
    const payments: { method: PosPaymentType; amount: number; reference?: string }[] = [];
    if (paymentType === 'MIXED') {
      for (const [method, amount] of Object.entries(splitAmounts)) {
        if (amount > 0) payments.push({ method: method as PosPaymentType, amount: round2(amount), reference: paymentRefs[method]?.trim() || undefined });
      }
      const tendered = round2(payments.filter((p) => p.method !== 'CREDIT').reduce((s, p) => s + p.amount, 0));
      const remainder = round2(preview.total - tendered);
      if (remainder < -0.004) {
        toast.error('المبلغ المدفوع أكبر من المطلوب', 'عدّل مبالغ وسائل الدفع حتى لا تتجاوز إجمالي الفاتورة.');
        return;
      }
      if (remainder > 0.004) payments.push({ method: 'CREDIT', amount: remainder });
      // Overpayment needs no extra leg: paidAmount stays the tendered sum and
      // the invoice records it as fully paid (change is returned physically).
    } else if (paymentType === 'CREDIT') {
      payments.push({ method: 'CREDIT', amount: preview.total });
    } else {
      const tendered = paymentType === 'CASH' && cashReceived !== ''
        ? Math.max(0, Number(cashReceived) || 0)
        : preview.total;
      payments.push({ method: paymentType, amount: round2(tendered), reference: paymentRefs[paymentType]?.trim() || undefined });
      if (tendered < preview.total - 0.004) {
        payments.push({ method: 'CREDIT', amount: round2(preview.total - tendered) });
      }
    }

    setProcessing(true);
    try {
      const invoice = await routeCall('restaurant.billOrder', restaurant, 'billOrder', [order.id, paymentType, {
        discountMinor,
        serviceChargeMinor: serviceMinor,
        taxPercentage: taxPct,
        tipAmount: preview.tipAmt > 0 ? preview.tipAmt : undefined,
        payments,
        itemIds,
        couponCode: couponCode || undefined,
        shiftId: activeShift?.id,
        loyaltyRedemption,
        approvalId,
      }]);
      const full = salesService.getInvoiceById(invoice.id) ?? invoice;
      setReceipt(full as SalesInvoice & { items: any[] });
      setReceiptMeta({ serviceAmt: preview.serviceAmt, tipAmt: preview.tipAmt, roundingAmt: preview.roundingAmt });
      setPayOpen(false);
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
      } else {
        toast.error('تعذر إتمام التحصيل', e?.message);
      }
    } finally {
      setProcessing(false);
    }
  }, [order, processing, activeBillPreview, splitBillMode, orderItems, billItemIds, paymentType, splitAmounts, cashReceived, paymentRefs, terminalConfirmed, taxPct, couponCode, loyaltyRedeemValue, loyaltyRedeemed, activeShift?.id, discountApprovalId, restaurant, salesService, toast]);

  const printReceipt = useCallback(async () => {
    if (!receipt) return;
    try {
      const options: ThermalReceiptOptions = {
        headerLine: policy.receiptHeader,
        footerText: policy.receiptFooter,
        showTax: policy.receiptShowTax,
        extraLines: [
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
  }, [receipt, receiptMeta, policy, printService, toast]);

  /** Cancels a paid restaurant invoice (full reversal of totals + loyalty redemption restore). */
  const voidReceipt = useCallback(async (reason = 'إلغاء فاتورة نقطة بيع') => {
    if (!receipt) return;
    setProcessing(true);
    try {
      const invoice = salesService.voidInvoice(receipt.id, reason);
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

  const sendElectronicInvoice = useCallback(async () => {
    if (!receipt) return;
    setProcessing(true);
    try {
      const einv = einvoiceService.createElectronicInvoice({
        salesInvoiceId: receipt.id,
        customerId: receipt.customerId,
      });
      const submitted = await einvoiceService.submitElectronicInvoice(einv.id);
      toast.success(`تم إرسال الفاتورة الإلكترونية (${submitted.status})`);
    } catch (e: any) {
      toast.error('تعذر إرسال الفاتورة إلكترونياً', e?.message);
    } finally {
      setProcessing(false);
    }
  }, [receipt, einvoiceService, toast]);

  const openCashDrawer = useCallback(async () => {
    try {
      const settings = printService.getSettings();
      if (!settings.thermalPrinterName || !window.ceramisys?.printing?.raw) {
        toast.error('لا توجد طابعة إيصالات مضبوطة لفتح الدرج');
        return;
      }
      // ESC p 0 — kick cash drawer on most ESC/POS printers
      const bytes = new Uint8Array([0x1b, 0x70, 0x00, 0x19, 0xfa]);
      const isNetwork = settings.thermalTransport === 'network';
      const res = await window.ceramisys.printing.raw(bytes, settings.thermalPrinterName, isNetwork
        ? { transport: 'network', host: settings.thermalHost, port: 9100 }
        : undefined);
      if (res?.ok) toast.success('تم فتح درج النقدية');
      else toast.error('تعذر فتح الدرج', res?.error);
    } catch (e: any) {
      toast.error('تعذر فتح الدرج', e?.message);
    }
  }, [printService, toast]);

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
    actor, branchName, activeShift, online, can,
    order, orderItems, pendingServeCount, draft, patchDraft, behavior,
    search, setSearch, categoryId, setCategoryId, featuredOnly, setFeaturedOnly, availableOnly, setAvailableOnly,
    visibleItems, selectedCustomer, warehouseId,
    cartSubtotal, fullBillPreview, splitPreview, activeBillPreview, discountPct, setDiscountPct,
    openOrders, heldOrders, pendingOpen, setPendingOpen,
    itemModal, setItemModal, modalQty, setModalQty, modalNotes, setModalNotes,
    modalSeat, setModalSeat, modalDiscount, setModalDiscount, modalPrice, setModalPrice, modalSizeId, selectModalSize,
    modalMods, modalGroups, modalPreview, toggleModalMod, openItemModal, openOrderItemEdit, openCartLineEdit, confirmItemModal,
    addCartLine, updateCartLine, removeCartLine, clearCart,
    sendPendingToKitchen, fireHeldToKitchen, holdOrder, resumeHeld, deleteHeld, resumeOpenOrder, refreshOrder,
    changeItemQty, setItemQty, removeOrderItemNow, voidOrderItemNow, editSentItemNotes,
    saveOrderNotes, saveOrderDetails, changeMode, assignTable, assignWaiter, waiterOptions, mergeWithTable, cancelOrderNow,
    tablePickerOpen, setTablePickerOpen,
    payOpen, setPayOpen, openPayment, paymentType, setPaymentType, PAYMENT_LABELS,
    cashReceived, setCashReceived, splitAmounts, setSplitAmounts,
    paymentRefs, setPaymentRefs, terminalConfirmed, setTerminalConfirmed,
    couponCode, couponAppliedAmt, couponBusy, applyCoupon, clearCoupon,
    loyaltyRedeemed, loyaltyBalance, loyaltyRedeemValue, setLoyaltyRedeemValue,
    splitBillMode, setSplitBillMode, billItemIds, setBillItemIds, toggleBillItem,
    confirmPayment, processing,
    discountApprovalId, setDiscountApprovalId, approvalRetry, setApprovalRetry,
    receipt, setReceipt, printReceipt, sendElectronicInvoice, voidReceipt, openCashDrawer, closeReceipt,
    newOrder,
    confirmDialog, setConfirmDialog, promptDialog, setPromptDialog,
    customerDisplayOpen, toggleCustomerDisplay,
    onlinePaymentTx, verifyOnlinePayment,
    lineUnitPrice, lineTotal, modifierTotal, cartToItemInputs,
    orderItemToCartLine, MODE_LABELS: SERVICE_MODE_LABELS,
    searchRef, HELD_POS_KEY,
  };
}
