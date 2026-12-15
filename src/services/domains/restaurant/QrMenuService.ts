import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { loadTimePriceRules } from './timePricingStore';
import { resolveRestaurantPrice } from './RestaurantPricingEngine';
import { resolvePriceListMap } from './priceListResolver';
import { menuChannelForMode } from './restaurantConstants';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { RestaurantService } from './RestaurantService';
import type { RestaurantOrderItemInput } from './types';

/**
 * QrMenuService — backend for the customer-facing QR self-ordering channel.
 *
 * Requests arrive through the local HTTP server in the Electron main process
 * and are bridged here (see QrMenuBridge). The service runs inside the
 * authenticated renderer session, so order creation reuses the regular
 * permissioned RestaurantService paths; the channel is tagged 'QR' and the
 * guest's self-declared name/phone are stored on the order.
 */

export interface QrMenuModifier {
  id: string;
  name: string;
  price: number;
}

export interface QrMenuModifierGroup {
  id: string;
  name: string;
  isRequired: boolean;
  minSelect: number;
  maxSelect: number;
  modifiers: QrMenuModifier[];
}

export interface QrMenuItem {
  id: string;
  name: string;
  description: string | null;
  price: number;
  spiceLevel: number | null;
  modifierGroups: QrMenuModifierGroup[];
}

export interface QrMenuCategory {
  id: string;
  name: string;
  items: QrMenuItem[];
}

export interface QrPublicMenu {
  restaurantName: string;
  tableLabel: string;
  tableNumber: number;
  categories: QrMenuCategory[];
}

export interface QrOrderItemInput {
  menuItemId: string;
  quantity: number;
  modifierIds?: string[];
  notes?: string;
}

export interface QrOrderResult {
  orderNumber: string;
  appended: boolean;
  itemCount: number;
}

export interface QrOrderStatus {
  orderNumber: string;
  status: string;
  items: Array<{ name: string; quantity: number; kitchenStatus: string }>;
}

export type OnlineOrderMode = 'TAKEAWAY' | 'DELIVERY';

export interface OnlineDeliveryZone {
  name: string;
  fee: number;
  minOrder: number;
  etaMinutes: number;
}

export interface OnlinePublicMenu {
  restaurantName: string;
  categories: QrMenuCategory[];
  modes: OnlineOrderMode[];
  zones: OnlineDeliveryZone[];
  /** Inside working hours (and not a closed day) right now. */
  open: boolean;
  hours: string;
  /** Estimates only — the exact tax/service are computed when staff accept the order. */
  serviceChargePct: number;
  taxPct: number;
}

export interface OnlineOrderInput {
  items?: QrOrderItemInput[];
  mode?: string;
  customerName?: string;
  phone?: string;
  address?: string;
  zone?: string;
  notes?: string;
}

export interface CloudOrderStatusUpdate {
  ref: string;
  branchRef: string;
  status: 'AWAITING_ACCEPTANCE' | 'ACCEPTED' | 'REJECTED' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  claimToken?: string;
}

export interface OnlineOrderResult {
  ref: string;
  status: 'PENDING';
  subtotal: number;
  deliveryFee: number;
  total: number;
  etaMinutes: number;
}

export interface OnlineOrderStatus {
  ref: string;
  /** PENDING = awaiting restaurant confirmation. */
  stage: 'PENDING' | 'REJECTED' | 'PREPARING' | 'READY' | 'OUT_FOR_DELIVERY' | 'DONE' | 'CANCELLED';
  mode: OnlineOrderMode;
  total: number;
  items: Array<{ name: string; quantity: number; kitchenStatus: string | null }>;
}

interface QrTableRow {
  id: string;
  branchId: string;
  tableNumber: number;
  label: string | null;
  sectionName: string | null;
  isActive: number;
}

const major = (minor: number | null | undefined) => Number(minor || 0) / 100;

function withinWindow(from: string | null, until: string | null, now = new Date()): boolean {
  if (!from && !until) return true;
  const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const fromOk = !from || hhmm >= from;
  const untilOk = !until || hhmm <= until;
  if (from && until && from > until) {
    // Overnight window (e.g. 22:00 → 02:00).
    return hhmm >= from || hhmm <= until;
  }
  return fromOk && untilOk;
}

export class QrMenuService {
  private db = DatabaseManager.getInstance();
  private restaurant = new RestaurantService();

  private guard(): void {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    AuthService.requireAuth();
  }

  private resolveTable(token: string): QrTableRow {
    if (!token || !/^[a-f0-9]{16,64}$/i.test(token)) {
      throw new Error('رمز الطاولة غير صالح.');
    }
    const table = this.db.query<QrTableRow>(
      `SELECT t.id, t.branch_id AS branchId, t.table_number AS tableNumber,
              t.label, t.is_active AS isActive, s.name AS sectionName
       FROM restaurant_tables t
       LEFT JOIN restaurant_sections s ON s.id = t.section_id
       WHERE t.qr_token = ?`,
      [token]
    )[0];
    if (!table || !table.isActive) throw new Error('رمز الطاولة غير صالح أو الطاولة موقوفة.');
    return table;
  }

  private restaurantName(branchId: string): string {
    const branch = this.db.query<{ name: string | null }>(
      `SELECT name FROM branches WHERE id = ?`, [branchId]
    )[0];
    if (branch?.name) return branch.name;
    const company = this.db.query<{ name: string | null }>(
      `SELECT name FROM companies ORDER BY created_at LIMIT 1`
    )[0];
    return company?.name ?? 'المطعم';
  }

  public getPublicMenu(token: string): QrPublicMenu {
    this.guard();
    const table = this.resolveTable(token);
    return {
      restaurantName: this.restaurantName(table.branchId),
      tableLabel: table.label ?? `طاولة ${table.tableNumber}`,
      tableNumber: table.tableNumber,
      categories: this.buildMenuCategories(table.branchId),
    };
  }

  /** Available categories/items (with modifiers and price-list/time prices) for one branch. */
  private buildMenuCategories(branchId: string, channel: 'DINE_IN' | 'TAKEAWAY' | 'DELIVERY' | 'COUNTER' = 'DINE_IN'): QrMenuCategory[] {
    const categories = this.db.query<any>(
      `SELECT id, name, available_from, available_until FROM restaurant_menu_categories
       WHERE is_active = 1 AND (branch_id IS NULL OR branch_id = ?)
       ORDER BY sort_order, name`,
      [branchId]
    ).filter((c) => withinWindow(c.available_from, c.available_until));

    const items = this.db.query<any>(
      `SELECT m.id, m.product_id AS productId, m.menu_category_id AS categoryId, m.description,
              m.spice_level AS spiceLevel, m.sort_order AS sortOrder,
              COALESCE((SELECT bp.price_minor FROM restaurant_menu_branch_prices bp
                        WHERE bp.menu_item_id = m.id AND bp.size_id = '' AND bp.branch_id = ?), m.unit_price_minor) AS unitPriceMinor,
              p.name AS productName, m.available_from AS availableFrom, m.available_until AS availableUntil
       FROM restaurant_menu_items m
       JOIN products p ON p.id = m.product_id
       WHERE m.branch_id = ? AND m.is_available = 1 AND m.is_hidden = 0
         AND p.is_active = 1
       ORDER BY m.sort_order, p.name`,
      [branchId, branchId]
    ).filter((i) => withinWindow(i.availableFrom, i.availableUntil));

    // Modifier groups mapped to each menu item.
    const groupRows = this.db.query<any>(
      `SELECT g.id, g.name, g.is_required AS isRequired, g.min_select AS minSelect,
              g.max_select AS maxSelect, g.sort_order AS sortOrder, map.menu_item_id AS menuItemId
       FROM restaurant_modifier_groups g
       JOIN restaurant_item_modifier_map map ON map.group_id = g.id
       WHERE g.branch_id = ? AND g.is_active = 1
       ORDER BY g.sort_order, g.name`,
      [branchId]
    );
    const modifierRows = this.db.query<any>(
      `SELECT id, group_id AS groupId, name, price_minor AS priceMinor, sort_order AS sortOrder
       FROM restaurant_modifiers WHERE is_active = 1 ORDER BY sort_order, name`
    );
    const modsByGroup = new Map<string, QrMenuModifier[]>();
    for (const mod of modifierRows) {
      const list = modsByGroup.get(mod.groupId) ?? [];
      list.push({ id: mod.id, name: mod.name, price: major(mod.priceMinor) });
      modsByGroup.set(mod.groupId, list);
    }
    const groupsByItem = new Map<string, QrMenuModifierGroup[]>();
    for (const g of groupRows) {
      const list = groupsByItem.get(g.menuItemId) ?? [];
      list.push({
        id: g.id, name: g.name, isRequired: g.isRequired === 1,
        minSelect: g.minSelect, maxSelect: g.maxSelect,
        modifiers: modsByGroup.get(g.id) ?? [],
      });
      groupsByItem.set(g.menuItemId, list);
    }

    const knownCategoryIds = new Set(categories.map((c: any) => c.id));
    const result: QrMenuCategory[] = categories.map((c: any) => ({
      id: c.id,
      name: c.name,
      items: [],
    }));
    const byId = new Map(result.map((c) => [c.id, c]));
    const uncategorized: QrMenuCategory = { id: '__none__', name: 'أصناف أخرى', items: [] };

    const timeRules = loadTimePriceRules(this.db);
    const priceMap = resolvePriceListMap(this.db, branchId, channel);
    for (const item of items) {
      const entry: QrMenuItem = {
        id: item.id,
        name: item.productName,
        description: item.description ?? null,
        price: resolveRestaurantPrice({
          branchId,
          channel,
          productId: item.productId,
          categoryId: item.categoryId ?? null,
          basePrice: major(item.unitPriceMinor ?? 0),
          priceMap,
          timeRules,
        }).price,
        spiceLevel: item.spiceLevel ?? null,
        modifierGroups: groupsByItem.get(item.id) ?? [],
      };
      const cat = item.categoryId && knownCategoryIds.has(item.categoryId)
        ? byId.get(item.categoryId)
        : uncategorized;
      cat!.items.push(entry);
    }
    if (uncategorized.items.length) result.push(uncategorized);
    return result.filter((c) => c.items.length > 0);
  }


  private resolveModifier(
    menuItemId: string,
    modifierId: string,
    branchId: string,
  ): { modifierId: string; name: string; priceMinor: number } {
    const row = this.db.query<any>(
      `SELECT m.id, m.name, m.price_minor AS priceMinor
       FROM restaurant_modifiers m
       JOIN restaurant_modifier_groups g ON g.id = m.group_id
       JOIN restaurant_item_modifier_map map ON map.group_id = g.id
       WHERE m.id = ? AND m.is_active = 1 AND g.is_active = 1
         AND g.branch_id = ? AND map.menu_item_id = ?`,
      [modifierId, branchId, menuItemId]
    )[0];
    if (!row) throw new Error('أحد الإضافات المختارة غير صالح.');
    return { modifierId: row.id, name: row.name, priceMinor: row.priceMinor };
  }

  private walkInCustomerId(): string {
    const existing = this.db.query<{ id: string }>(
      `SELECT id FROM customers WHERE code = 'QR-GUEST' OR name LIKE '%نقدي%' LIMIT 1`
    )[0];
    if (existing) return existing.id;
    const id = `cus_qr_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
    this.db.run(
      `INSERT INTO customers (id, code, name, phone, customer_type) VALUES (?, 'QR-GUEST', 'عميل QR نقدي', '0000000000', 'RETAIL')`,
      [id]
    );
    return id;
  }

  private defaultWarehouseId(): string {
    const row = this.db.query<{ id: string }>(
      `SELECT id FROM warehouses WHERE is_active = 1
       ORDER BY is_default DESC, created_at LIMIT 1`
    )[0] ?? this.db.query<{ id: string }>(`SELECT id FROM warehouses LIMIT 1`)[0];
    if (!row) throw new Error('لا يوجد مخزن معرّف في النظام.');
    return row.id;
  }

  public createQrOrder(
    token: string,
    input: { items?: QrOrderItemInput[]; guestName?: string; guestPhone?: string; guestCount?: number },
  ): QrOrderResult {
    this.guard();
    const table = this.resolveTable(token);
    const rawItems = Array.isArray(input?.items) ? input.items : [];
    if (!rawItems.length) throw new Error('أضف صنفاً واحداً على الأقل.');
    if (rawItems.length > 100) throw new Error('عدد الأصناف كبير جداً.');

    const guestName = (input.guestName ?? '').trim().slice(0, 120) || null;
    const guestPhone = (input.guestPhone ?? '').trim().slice(0, 40) || null;
    const guestCount = Math.min(50, Math.max(1, Math.floor(Number(input.guestCount) || 1)));

    const items: RestaurantOrderItemInput[] = rawItems.map((entry) => {
      const menuItemId = String(entry?.menuItemId ?? '');
      const quantity = Number(entry?.quantity);
      if (!menuItemId || !Number.isFinite(quantity) || quantity <= 0 || quantity > 999) {
        throw new Error('بيانات أحد الأصناف غير صالحة.');
      }
      const menuItem = this.db.query<any>(
        `SELECT m.id, m.product_id AS productId, m.is_available AS isAvailable, m.is_hidden AS isHidden
         FROM restaurant_menu_items m JOIN products p ON p.id = m.product_id
         WHERE m.id = ? AND m.branch_id = ? AND m.is_available = 1 AND m.is_hidden = 0
           AND p.is_active = 1`,
        [menuItemId, table.branchId]
      )[0];
      if (!menuItem) throw new Error('أحد الأصناف غير متاح في المنيو.');
      const modifierIds = Array.isArray(entry.modifierIds) ? entry.modifierIds.slice(0, 20) : [];
      const modifiers = modifierIds.map((mid) => this.resolveModifier(menuItemId, String(mid), table.branchId));
      return {
        productId: menuItem.productId,
        menuItemId,
        quantity,
        notes: (entry.notes ?? '').trim().slice(0, 300) || undefined,
        modifiers,
      };
    });

    const openOrder = this.db.query<{ id: string; orderNumber: string }>(
      `SELECT id, order_number AS orderNumber FROM restaurant_orders
       WHERE table_id = ? AND status = 'OPEN' ORDER BY created_at DESC LIMIT 1`,
      [table.id]
    )[0];

    const notes = `طلب ذاتي QR${guestName ? ` — ${guestName}` : ''}`;
    if (openOrder) {
      this.restaurant.addItemsToOrder(openOrder.id, items);
      this.db.run(
        `UPDATE restaurant_orders SET guest_name = COALESCE(guest_name, ?),
           guest_phone = COALESCE(guest_phone, ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [guestName, guestPhone, openOrder.id]
      );
      return { orderNumber: openOrder.orderNumber, appended: true, itemCount: rawItems.length };
    }

    const order = this.restaurant.createOrder({
      serviceMode: 'DINE_IN',
      channel: 'QR',
      tableId: table.id,
      customerId: this.walkInCustomerId(),
      warehouseId: this.defaultWarehouseId(),
      guestCount,
      guestName: guestName ?? undefined,
      guestPhone: guestPhone ?? undefined,
      notes,
      items,
    });
    return { orderNumber: order.orderNumber, appended: false, itemCount: rawItems.length };
  }

  public getStandaloneMenu(mode: 'KIOSK' | 'WAITER'): QrPublicMenu {
    this.guard();
    const branchId = this.onlineBranchId();
    return {
      restaurantName: this.restaurantName(branchId),
      tableLabel: mode === 'KIOSK' ? 'كشك طلب ذاتي' : 'تطبيق النادل',
      tableNumber: 0,
      categories: this.buildMenuCategories(branchId, mode === 'KIOSK' ? 'COUNTER' : 'DINE_IN'),
    };
  }

  public getWaiterContext(): { restaurantName: string; tables: Array<{ id: string; number: number; label: string | null; occupied: boolean; billRequested: boolean }> } {
    this.guard();
    const branchId = this.onlineBranchId();
    const tables = this.restaurant.getTables()
      .filter((table) => table.branchId === branchId)
      .map((table) => ({
        id: table.id,
        number: table.tableNumber,
        label: table.label,
        occupied: table.occupied,
        billRequested: table.billRequested,
      }));
    return { restaurantName: this.restaurantName(branchId), tables };
  }

  private buildStandaloneItems(branchId: string, rawItems: QrOrderItemInput[]): RestaurantOrderItemInput[] {
    if (!Array.isArray(rawItems) || rawItems.length === 0) throw new Error('أضف صنفاً واحداً على الأقل.');
    if (rawItems.length > 100) throw new Error('عدد الأصناف كبير جداً.');
    return rawItems.map((entry) => {
      const menuItemId = String(entry?.menuItemId ?? '');
      const quantity = Number(entry?.quantity);
      if (!menuItemId || !Number.isFinite(quantity) || quantity <= 0 || quantity > 999) {
        throw new Error('بيانات أحد الأصناف غير صالحة.');
      }
      const menuItem = this.db.query<{ productId: string }>(
        `SELECT m.product_id AS productId FROM restaurant_menu_items m JOIN products p ON p.id = m.product_id
         WHERE m.id = ? AND m.branch_id = ? AND m.is_available = 1 AND m.is_hidden = 0 AND p.is_active = 1`,
        [menuItemId, branchId]
      )[0];
      if (!menuItem) throw new Error('أحد الأصناف غير متاح.');
      const modifierIds = Array.isArray(entry.modifierIds) ? entry.modifierIds.slice(0, 20) : [];
      const modifiers = modifierIds.map((mid) => this.resolveModifier(menuItemId, String(mid), branchId));
      return {
        productId: menuItem.productId,
        menuItemId,
        quantity,
        notes: String(entry.notes ?? '').trim().slice(0, 300) || undefined,
        modifiers,
      };
    });
  }

  public createStandaloneOrder(input: {
    mode: 'KIOSK' | 'WAITER';
    tableId?: string;
    items?: QrOrderItemInput[];
    guestName?: string;
    guestPhone?: string;
    guestCount?: number;
  }): QrOrderResult {
    this.guard();
    const branchId = this.onlineBranchId();
    const items = this.buildStandaloneItems(branchId, input.items ?? []);
    if (input.mode === 'WAITER') {
      if (!input.tableId) throw new Error('اختر طاولة للطلب.');
      const table = this.db.query<{ id: string; branchId: string; isActive: number }>(
        `SELECT id, branch_id AS branchId, is_active AS isActive FROM restaurant_tables WHERE id = ?`,
        [input.tableId]
      )[0];
      if (!table || !table.isActive || table.branchId !== branchId) throw new Error('الطاولة غير متاحة.');
      const openOrder = this.db.query<{ id: string; orderNumber: string }>(
        `SELECT id, order_number AS orderNumber FROM restaurant_orders WHERE table_id = ? AND status = 'OPEN' LIMIT 1`,
        [table.id]
      )[0];
      if (openOrder) {
        this.restaurant.addItemsToOrder(openOrder.id, items);
        return { orderNumber: openOrder.orderNumber, appended: true, itemCount: items.length };
      }
      const order = this.restaurant.createOrder({
        serviceMode: 'DINE_IN',
        channel: 'QR',
        tableId: table.id,
        customerId: this.walkInCustomerId(),
        warehouseId: this.defaultWarehouseId(),
        guestCount: Math.min(50, Math.max(1, Number(input.guestCount) || 1)),
        guestName: String(input.guestName ?? '').trim() || undefined,
        guestPhone: String(input.guestPhone ?? '').trim() || undefined,
        notes: 'طلب من تطبيق النادل المستقل',
        items,
      });
      return { orderNumber: order.orderNumber, appended: false, itemCount: items.length };
    }

    const order = this.restaurant.createOrder({
      serviceMode: 'COUNTER',
      channel: 'QR',
      customerId: this.walkInCustomerId(),
      warehouseId: this.defaultWarehouseId(),
      guestCount: 1,
      guestName: String(input.guestName ?? '').trim() || 'عميل الكشك',
      notes: 'طلب ذاتي من كشك الطلب',
      items,
    });
    return { orderNumber: order.orderNumber, appended: false, itemCount: items.length };
  }

  public getPaymentStatus(token: string, orderNumber: string): {
    orderNumber: string;
    status: 'PENDING' | 'PAID';
    amount: number;
  } {
    this.guard();
    const table = this.resolveTable(token);
    const order = this.db.query<{ id: string; orderNumber: string; totalMinor: number; paid: number }>(
      `SELECT o.id, o.order_number AS orderNumber,
              COALESCE(o.service_charge_minor, 0) + COALESCE(o.tax_minor, 0)
                + COALESCE((SELECT SUM(quantity * unit_price_minor - COALESCE(discount_minor, 0)
                                  + COALESCE((SELECT SUM(price_minor)
                                              FROM restaurant_order_item_modifiers im
                                              WHERE im.order_item_id = oi.id), 0))
                            FROM restaurant_order_items oi WHERE oi.order_id = o.id), 0) AS totalMinor,
              COALESCE(o.paid, 0) AS paid
       FROM restaurant_orders o WHERE o.table_id = ? AND o.order_number = ? ORDER BY o.created_at DESC LIMIT 1`,
      [table.id, orderNumber]
    )[0];
    if (!order) throw new Error('الطلب غير موجود لهذه الطاولة.');
    return { orderNumber: order.orderNumber, status: order.paid === 1 ? 'PAID' : 'PENDING', amount: major(order.totalMinor) };
  }

  public requestTablePayment(token: string, orderNumber: string, provider: string): {
    orderNumber: string;
    status: 'PENDING';
    amount: number;
  } {
    this.guard();
    const table = this.resolveTable(token);
    const order = this.db.query<{ id: string; orderNumber: string; totalMinor: number }>(
      `SELECT o.id, o.order_number AS orderNumber,
              COALESCE(o.service_charge_minor, 0) + COALESCE(o.tax_minor, 0)
                + COALESCE((SELECT SUM(quantity * unit_price_minor
                                  + COALESCE((SELECT SUM(price_minor)
                                              FROM restaurant_order_item_modifiers im
                                              WHERE im.order_item_id = oi.id), 0))
                            FROM restaurant_order_items oi WHERE oi.order_id = o.id), 0) AS totalMinor
       FROM restaurant_orders o WHERE o.table_id = ? AND o.order_number = ? ORDER BY o.created_at DESC LIMIT 1`,
      [table.id, orderNumber]
    )[0];
    if (!order) throw new Error('الطلب غير موجود لهذه الطاولة.');
    const allowed = new Set(['CARD', 'CASH', 'WALLET']);
    const gateway = allowed.has(String(provider).toUpperCase()) ? String(provider).toUpperCase() : 'CARD';
    const amount = Number(order.totalMinor || 0);
    const id = `restpay_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    this.db.run(
      `INSERT INTO restaurant_payment_transactions
       (id, order_id, order_number, gateway_id, gateway_name, amount, currency, status)
       VALUES (?, ?, ?, ?, ?, ?, 'EGP', 'PENDING')`,
      [id, order.id, order.orderNumber, gateway, gateway, amount]
    );
    return { orderNumber: order.orderNumber, status: 'PENDING', amount: major(amount) };
  }

  // ── Public online ordering (pickup / delivery, no table) ───────────────
  //
  // Guests order from `/o` on the same local HTTP server. Orders are never
  // sent straight to the kitchen: they land in the external-orders inbox
  // (platform 'ONLINE') and become real orders when staff accept them, which
  // protects the kitchen from spam/fake orders on an internet-exposed link.

  private readSetting(key: string): string | null {
    return this.db.query<{ value: string }>(`SELECT value FROM system_settings WHERE key = ?`, [key])[0]?.value ?? null;
  }

  private assertOnlineEnabled(): void {
    if (this.readSetting('restaurant.online_enabled') === '0') {
      throw new Error('الطلب الأونلاين غير مفعّل حالياً.');
    }
  }

  private onlineBranchId(): string {
    const configured = this.readSetting('restaurant.online_branch_id');
    if (configured) return configured;
    const row = this.db.query<{ id: string }>(
      `SELECT b.id FROM branches b
       WHERE EXISTS (SELECT 1 FROM restaurant_menu_items m WHERE m.branch_id = b.id AND m.is_available = 1)
       ORDER BY b.id LIMIT 1`
    )[0];
    if (!row) throw new Error('لا يوجد فرع بمنيو متاح للطلب الأونلاين.');
    return row.id;
  }

  /** Working hours from restaurant settings (overnight ranges and closed weekdays supported). */
  private onlineHours(now = new Date()): { open: boolean; label: string } {
    const openTime = this.readSetting('restaurant.open_time') || '00:00';
    const closeTime = this.readSetting('restaurant.close_time') || '23:59';
    const closed = (this.readSetting('restaurant.closed_days') || '')
      .split(',')
      .map((x) => x.trim())
      .filter((x) => x !== '')
      .map(Number)
      .filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
    const label = `${openTime} – ${closeTime}`;
    if (closed.includes(now.getDay())) return { open: false, label };
    const hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const open = openTime <= closeTime
      ? hhmm >= openTime && hhmm <= closeTime
      : hhmm >= openTime || hhmm <= closeTime;
    return { open, label };
  }

  private onlineModes(): OnlineOrderMode[] {
    const modes: OnlineOrderMode[] = [];
    if (this.readSetting('restaurant.enable_takeaway') !== '0') modes.push('TAKEAWAY');
    if (this.readSetting('restaurant.enable_delivery') !== '0') modes.push('DELIVERY');
    return modes;
  }

  private onlineZones(branchId: string): Array<OnlineDeliveryZone & { feeMinor: number; minOrderMinor: number }> {
    return this.db.query<any>(
      `SELECT name, fee_minor AS feeMinor, min_order_minor AS minOrderMinor, eta_minutes AS etaMinutes
       FROM restaurant_delivery_zones
       WHERE is_active = 1 AND (branch_id = ? OR branch_ids LIKE ?)
       ORDER BY name`,
      [branchId, `%"${branchId}"%`]
    ).map((z: any) => ({
      name: z.name,
      fee: major(z.feeMinor),
      feeMinor: Number(z.feeMinor || 0),
      minOrder: major(z.minOrderMinor),
      minOrderMinor: Number(z.minOrderMinor || 0),
      etaMinutes: Number(z.etaMinutes || 45),
    }));
  }

  public getOnlineMenu(): OnlinePublicMenu {
    this.guard();
    this.assertOnlineEnabled();
    const branchId = this.onlineBranchId();
    const modes = this.onlineModes();
    if (!modes.length) throw new Error('الطلب الأونلاين متوقف مؤقتاً.');
    const hours = this.onlineHours();
    return {
      restaurantName: this.restaurantName(branchId),
      categories: this.buildMenuCategories(branchId, 'TAKEAWAY'),
      open: hours.open,
      hours: hours.label,
      serviceChargePct: Number(this.readSetting('restaurant.service_charge_pct')) || 0,
      taxPct: Number(this.readSetting('restaurant.tax_pct')) || 0,
      modes,
      zones: modes.includes('DELIVERY')
        ? this.onlineZones(branchId).map(({ name, fee, minOrder, etaMinutes }) => ({ name, fee, minOrder, etaMinutes }))
        : [],
    };
  }

  public createOnlineOrder(input: OnlineOrderInput): OnlineOrderResult {
    return this.createOnlineOrderInternal(input);
  }

  public createCloudOnlineOrder(
    input: OnlineOrderInput,
    cloudOrderRef: string,
    claimToken: string
  ): OnlineOrderResult {
    if (!/^WEB-[A-F0-9]{8}$/.test(cloudOrderRef) || !/^[a-f0-9]{48}$/.test(claimToken)) {
      throw new Error('مرجع أو رمز حجز الطلب السحابي غير صالح.');
    }
    return this.createOnlineOrderInternal(input, { ref: cloudOrderRef, claimToken });
  }

  private createOnlineOrderInternal(
    input: OnlineOrderInput,
    cloudOrder?: { ref: string; claimToken: string }
  ): OnlineOrderResult {
    this.guard();
    const cloudOrderRef = cloudOrder?.ref ?? null;
    if (cloudOrderRef) {
      const candidates = this.db.query<{
        branchRef: string;
        branchId: string;
        subtotalMinor: number;
        totalMinor: number;
        rawJson: string | null;
      }>(
        `SELECT external_ref AS branchRef, branch_id AS branchId,
                subtotal_minor AS subtotalMinor, total_minor AS totalMinor, raw_json AS rawJson
         FROM restaurant_external_delivery_orders
         WHERE platform = 'ONLINE' AND raw_json LIKE ?`,
        [`%"cloudOrderRef":"${cloudOrderRef}"%`]
      );
      for (const existing of candidates) {
        let raw: Record<string, unknown>;
        try { raw = JSON.parse(existing.rawJson || '{}'); } catch { continue; }
        if (raw.cloudOrderRef !== cloudOrderRef) continue;
        if (cloudOrder) {
          raw.cloudOrderClaimToken = cloudOrder.claimToken;
          this.db.run(
            `UPDATE restaurant_external_delivery_orders SET raw_json = ? WHERE platform = 'ONLINE' AND external_ref = ?`,
            [JSON.stringify(raw), existing.branchRef]
          );
        }
        return {
          ref: existing.branchRef,
          status: 'PENDING',
          subtotal: major(existing.subtotalMinor),
          deliveryFee: major(existing.totalMinor - existing.subtotalMinor),
          total: major(existing.totalMinor),
          etaMinutes: Number(raw.etaMinutes) || 30,
        };
      }
    }
    this.assertOnlineEnabled();
    const branchId = this.onlineBranchId();
    const modes = this.onlineModes();
    const hours = this.onlineHours();
    if (!hours.open) throw new Error(`المطعم مغلق الآن — مواعيد العمل ${hours.label}.`);

    const mode = String(input?.mode ?? '').toUpperCase() as OnlineOrderMode;
    if (!modes.includes(mode)) throw new Error('نوع الطلب غير متاح حالياً.');

    const customerName = (input.customerName ?? '').trim().slice(0, 120);
    if (customerName.length < 2) throw new Error('الاسم مطلوب.');
    const phone = (input.phone ?? '').replace(/[^\d+]/g, '').slice(0, 20);
    if (phone.replace(/\D/g, '').length < 8) throw new Error('رقم الموبايل غير صالح.');

    let address: string | null = null;
    let zone: (OnlineDeliveryZone & { feeMinor: number; minOrderMinor: number }) | null = null;
    if (mode === 'DELIVERY') {
      address = (input.address ?? '').trim().slice(0, 300);
      if (address.length < 5) throw new Error('عنوان التوصيل مطلوب.');
      const zones = this.onlineZones(branchId);
      if (zones.length) {
        zone = zones.find((z) => z.name === String(input.zone ?? '')) ?? null;
        if (!zone) throw new Error('اختر منطقة التوصيل.');
      }
    }

    const rawItems = Array.isArray(input.items) ? input.items : [];
    if (!rawItems.length) throw new Error('أضف صنفاً واحداً على الأقل.');
    if (rawItems.length > 50) throw new Error('عدد الأصناف كبير جداً.');

    const timeRules = loadTimePriceRules(this.db);
    const pricingChannel = menuChannelForMode(mode);
    const priceMap = resolvePriceListMap(this.db, branchId, pricingChannel);
    let subtotalMinor = 0;
    const lines = rawItems.map((entry) => {
      const menuItemId = String(entry?.menuItemId ?? '');
      const quantity = Math.floor(Number(entry?.quantity));
      if (!menuItemId || !Number.isFinite(quantity) || quantity <= 0 || quantity > 99) {
        throw new Error('بيانات أحد الأصناف غير صالحة.');
      }
      const menuItem = this.db.query<any>(
        `SELECT m.id, m.product_id AS productId, m.menu_category_id AS categoryId,
                COALESCE((SELECT bp.price_minor FROM restaurant_menu_branch_prices bp
                          WHERE bp.menu_item_id = m.id AND bp.size_id = '' AND bp.branch_id = ?), m.unit_price_minor) AS unitPriceMinor,
                m.available_from AS availableFrom, m.available_until AS availableUntil, p.name AS productName
         FROM restaurant_menu_items m JOIN products p ON p.id = m.product_id
         WHERE m.id = ? AND m.branch_id = ? AND m.is_available = 1 AND m.is_hidden = 0 AND p.is_active = 1`,
        [branchId, menuItemId, branchId]
      )[0];
      if (!menuItem || !withinWindow(menuItem.availableFrom, menuItem.availableUntil)) {
        throw new Error('أحد الأصناف غير متاح حالياً.');
      }
      const modifierIds = Array.isArray(entry.modifierIds) ? entry.modifierIds.slice(0, 20) : [];
      const modifiers = modifierIds.map((mid) => this.resolveModifier(menuItemId, String(mid), branchId));
      const baseMinor = Math.round(resolveRestaurantPrice({
        branchId,
        channel: pricingChannel,
        productId: menuItem.productId,
        categoryId: menuItem.categoryId ?? null,
        basePrice: major(menuItem.unitPriceMinor ?? 0),
        priceMap,
        timeRules,
      }).price * 100);
      const unitMinor = baseMinor + modifiers.reduce((sum, m) => sum + Number(m.priceMinor || 0), 0);
      subtotalMinor += unitMinor * quantity;
      const note = (entry.notes ?? '').trim().slice(0, 300);
      return {
        menuItemId,
        name: menuItem.productName as string,
        quantity,
        // Base price only: modifiers are carried separately so the kitchen ticket and recipes see them.
        unitPrice: baseMinor / 100,
        modifiers: modifiers.map((m) => m.name),
        modifierDetails: modifiers.map((m) => ({ modifierId: m.modifierId, name: m.name, priceMinor: Number(m.priceMinor || 0) })),
        notes: note || undefined,
      };
    });

    if (zone && zone.minOrderMinor > 0 && subtotalMinor < zone.minOrderMinor) {
      throw new Error(`الحد الأدنى للطلب في منطقة «${zone.name}» هو ${zone.minOrder}.`);
    }
    const deliveryFeeMinor = zone ? zone.feeMinor : 0;

    // Anti-spam: bound what an anonymous visitor can leave in the inbox.
    const pendingForPhone = this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM restaurant_external_delivery_orders
       WHERE platform = 'ONLINE' AND status = 'NEW' AND phone = ?`, [phone]
    )[0]?.n ?? 0;
    if (pendingForPhone >= 3) throw new Error('لديك طلبات بانتظار التأكيد — انتظر رد المطعم.');
    const pendingTotal = this.db.query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM restaurant_external_delivery_orders WHERE platform = 'ONLINE' AND status = 'NEW'`
    )[0]?.n ?? 0;
    if (pendingTotal >= 60) throw new Error('الطلبات الأونلاين مزدحمة حالياً — حاول بعد قليل.');

    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let suffix = '';
    for (let i = 0; i < 8; i += 1) suffix += alphabet[Math.floor(Math.random() * alphabet.length)];
    const ref = `WEB-${suffix}`;
    const eta = zone?.etaMinutes ?? 30;
    const notes = (input.notes ?? '').trim().slice(0, 300);

    this.db.run(
      `INSERT INTO restaurant_external_delivery_orders
        (id, platform, external_ref, branch_id, customer_name, phone, address, items_json, raw_json,
         subtotal_minor, total_minor, commission_minor, fees_minor)
       VALUES (?, 'ONLINE', ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0)`,
      [
        `rex_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        ref, branchId, customerName, phone, address,
        JSON.stringify(lines),
        JSON.stringify({
          source: cloudOrderRef ? 'cloud-order-relay' : 'online-site',
          serviceMode: mode,
          zone: zone?.name ?? null,
          deliveryFeeMinor,
          etaMinutes: eta,
          notes: notes || null,
          ...(cloudOrderRef
            ? {
                cloudOrderRef,
                cloudOrderClaimToken: cloudOrder!.claimToken,
              }
            : {}),
        }),
        subtotalMinor, subtotalMinor + deliveryFeeMinor,
      ]
    );
    return {
      ref,
      status: 'PENDING',
      subtotal: subtotalMinor / 100,
      deliveryFee: deliveryFeeMinor / 100,
      total: (subtotalMinor + deliveryFeeMinor) / 100,
      etaMinutes: eta,
    };
  }

  public getCloudOrderStatusUpdates(): CloudOrderStatusUpdate[] {
    const rows = this.db.query<{
      id: string;
      branchRef: string;
      status: string;
      rawJson: string | null;
      restaurantOrderId: string | null;
    }>(
      `SELECT id, external_ref AS branchRef, status, raw_json AS rawJson,
              restaurant_order_id AS restaurantOrderId
       FROM restaurant_external_delivery_orders
       WHERE platform = 'ONLINE' AND raw_json LIKE '%"cloudOrderRef"%'`
    );
    const updates: CloudOrderStatusUpdate[] = [];
    for (const row of rows) {
      let raw: Record<string, unknown>;
      try { raw = JSON.parse(row.rawJson || '{}'); } catch { continue; }
      const ref = typeof raw.cloudOrderRef === 'string' ? raw.cloudOrderRef : '';
      if (!/^WEB-[A-F0-9]{8}$/.test(ref)) continue;
      const claimToken = typeof raw.cloudOrderClaimToken === 'string' ? raw.cloudOrderClaimToken : undefined;

      let status: CloudOrderStatusUpdate['status'];
      if (row.status === 'NEW') status = 'AWAITING_ACCEPTANCE';
      else if (row.status === 'REJECTED') status = 'REJECTED';
      else if (row.status === 'CANCELLED') status = 'CANCELLED';
      else if (row.status === 'DELIVERED') status = 'COMPLETED';
      else if (row.status === 'ACCEPTED') {
        status = this.getAcceptedCloudOrderStatus(row.restaurantOrderId);
      } else {
        continue;
      }
      if (raw.cloudOrderStatusSynced !== status) {
        updates.push({ ref, branchRef: row.branchRef, status, claimToken });
      }
    }
    return updates;
  }

  public markCloudOrderStatusSynced(update: CloudOrderStatusUpdate): void {
    const row = this.db.query<{ id: string; rawJson: string | null }>(
      `SELECT id, raw_json AS rawJson FROM restaurant_external_delivery_orders
       WHERE platform = 'ONLINE' AND external_ref = ?`,
      [update.branchRef]
    )[0];
    if (!row) return;
    let raw: Record<string, unknown>;
    try { raw = JSON.parse(row.rawJson || '{}'); } catch { return; }
    if (raw.cloudOrderRef !== update.ref) return;
    delete raw.cloudOrderClaimToken;
    this.db.run(
      `UPDATE restaurant_external_delivery_orders SET raw_json = ? WHERE id = ?`,
      [JSON.stringify({ ...raw, cloudOrderStatusSynced: update.status }), row.id]
    );
  }

  private getAcceptedCloudOrderStatus(orderId: string | null): CloudOrderStatusUpdate['status'] {
    if (!orderId) return 'ACCEPTED';
    const order = this.db.query<{ status: string; readyStatus: string | null }>(
      `SELECT status, ready_status AS readyStatus FROM restaurant_orders WHERE id = ?`,
      [orderId]
    )[0];
    if (order?.status === 'CANCELLED') return 'CANCELLED';
    if (order?.status === 'BILLED') return 'COMPLETED';

    const delivery = this.db.query<{ status: string }>(
      `SELECT status FROM restaurant_delivery_orders WHERE order_id = ?`,
      [orderId]
    )[0];
    if (delivery?.status === 'DELIVERED') return 'COMPLETED';
    if (delivery?.status === 'CANCELLED') return 'CANCELLED';
    if (delivery?.status === 'READY' || delivery?.status === 'OUT_FOR_DELIVERY') return 'READY';
    if (delivery?.status === 'PREPARING') return 'PREPARING';
    if (order?.readyStatus === 'READY') return 'READY';

    const kitchen = this.db.query<{ kitchenStatus: string }>(
      `SELECT kitchen_status AS kitchenStatus FROM restaurant_order_items
       WHERE order_id = ? AND kitchen_status != 'VOID'`,
      [orderId]
    );
    if (kitchen.length && kitchen.every((item) => ['READY', 'SERVED'].includes(item.kitchenStatus))) return 'READY';
    if (kitchen.some((item) => item.kitchenStatus === 'PREPARING')) return 'PREPARING';
    return 'ACCEPTED';
  }

  public getOnlineOrderStatus(ref: string): OnlineOrderStatus {
    this.guard();
    const clean = String(ref ?? '').trim();
    if (!/^WEB-[A-Z0-9]{8}$/.test(clean)) throw new Error('الطلب غير موجود.');
    const row = this.db.query<any>(
      `SELECT status, restaurant_order_id AS orderId, total_minor AS totalMinor, raw_json AS rawJson
       FROM restaurant_external_delivery_orders WHERE platform = 'ONLINE' AND external_ref = ?`,
      [clean]
    )[0];
    if (!row) throw new Error('الطلب غير موجود.');
    let mode: OnlineOrderMode = 'DELIVERY';
    try { if (JSON.parse(row.rawJson || '{}').serviceMode === 'TAKEAWAY') mode = 'TAKEAWAY'; } catch { /* default */ }

    let items: OnlineOrderStatus['items'] = [];
    let stage: OnlineOrderStatus['stage'];
    if (row.status === 'NEW') stage = 'PENDING';
    else if (row.status === 'REJECTED') stage = 'REJECTED';
    else if (row.status === 'CANCELLED') stage = 'CANCELLED';
    else if (row.status === 'DELIVERED') stage = 'DONE';
    else if (row.status === 'OUT_FOR_DELIVERY') stage = 'OUT_FOR_DELIVERY';
    else stage = 'PREPARING';

    if (row.orderId) {
      const order = this.db.query<{ status: string }>(`SELECT status FROM restaurant_orders WHERE id = ?`, [row.orderId])[0];
      const kitchen = this.db.query<any>(
        `SELECT p.name AS productName, i.quantity, i.kitchen_status AS kitchenStatus
         FROM restaurant_order_items i JOIN products p ON p.id = i.product_id
         WHERE i.order_id = ? AND i.kitchen_status != 'VOID' ORDER BY i.created_at`,
        [row.orderId]
      );
      items = kitchen.map((i: any) => ({ name: i.productName, quantity: i.quantity, kitchenStatus: i.kitchenStatus }));
      if (order?.status === 'CANCELLED') stage = 'CANCELLED';
      else if (order?.status === 'BILLED' && stage === 'PREPARING') stage = 'DONE';
      else if (stage === 'PREPARING' && kitchen.length && kitchen.every((i: any) => ['READY', 'SERVED'].includes(i.kitchenStatus))) {
        stage = 'READY';
      }
    } else {
      try {
        const parsed = JSON.parse(this.db.query<{ j: string }>(
          `SELECT items_json AS j FROM restaurant_external_delivery_orders WHERE platform = 'ONLINE' AND external_ref = ?`, [clean]
        )[0]?.j || '[]');
        items = parsed.map((i: any) => ({ name: String(i.name), quantity: Number(i.quantity), kitchenStatus: null }));
      } catch { /* no preview */ }
    }
    return { ref: clean, stage, mode, total: major(row.totalMinor), items };
  }

  public getOrderStatus(token: string, orderNumber: string): QrOrderStatus {
    this.guard();
    const table = this.resolveTable(token);
    const order = this.db.query<any>(
      `SELECT id, order_number AS orderNumber, status FROM restaurant_orders
       WHERE table_id = ? AND order_number = ?
       ORDER BY created_at DESC LIMIT 1`,
      [table.id, String(orderNumber ?? '').trim()]
    )[0];
    if (!order) throw new Error('الطلب غير موجود.');
    const items = this.db.query<any>(
      `SELECT p.name AS productName, i.quantity, i.kitchen_status AS kitchenStatus
       FROM restaurant_order_items i JOIN products p ON p.id = i.product_id
       WHERE i.order_id = ? AND i.kitchen_status != 'VOID' ORDER BY i.created_at`,
      [order.id]
    );
    return {
      orderNumber: order.orderNumber,
      status: order.status,
      items: items.map((i: any) => ({
        name: i.productName,
        quantity: i.quantity,
        kitchenStatus: i.kitchenStatus,
      })),
    };
  }

  public submitFeedback(
    token: string,
    input: { orderNumber?: string; rating?: number; comment?: string; guestName?: string },
  ): { ok: true } {
    this.guard();
    const table = this.resolveTable(token);
    const rating = Math.round(Number(input?.rating));
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      throw new Error('التقييم يجب أن يكون بين 1 و 5.');
    }
    const orderNumber = (input?.orderNumber ?? '').trim();
    const order = orderNumber
      ? this.db.query<{ id: string }>(
          `SELECT id FROM restaurant_orders WHERE table_id = ? AND order_number = ? LIMIT 1`,
          [table.id, orderNumber]
        )[0]
      : null;
    this.db.run(
      `INSERT INTO restaurant_feedback
        (id, branch_id, order_id, customer_name, rating, comment, is_complaint, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        `rfb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
        table.branchId,
        order?.id ?? null,
        (input?.guestName ?? '').trim().slice(0, 120) || 'عميل QR',
        rating,
        (input?.comment ?? '').trim().slice(0, 1000) || null,
        rating <= 2 ? 1 : 0,
      ]
    );
    return { ok: true };
  }

}
