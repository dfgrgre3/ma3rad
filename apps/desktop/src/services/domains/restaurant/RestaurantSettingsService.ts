import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';

/**
 * Restaurant-wide settings persisted in `system_settings` under the
 * `restaurant.*` namespace. All reads/writes go through this service so the
 * permission checks live server-side (service layer) — pages must never write
 * these keys directly.
 */

export type RestaurantRoundingMode = 'NONE' | 'HALF' | 'ONE';

export interface RestaurantSettingsValues {
  serviceChargePct: number;
  taxPct: number;
  defaultPrepMinutes: number;
  defaultDeliveryFee: number;
  enableDineIn: boolean;
  enableTakeaway: boolean;
  enableDelivery: boolean;
  enableCounter: boolean;
  enablePickup: boolean;
  enableDriveThru: boolean;
  enableCurbside: boolean;
  enableRoomService: boolean;
  enableCatering: boolean;
  enableQrOrder: boolean;
  qrEnabled: boolean;
  /** Public online ordering page (/o) — pickup/delivery orders land in the external-orders inbox. */
  onlineEnabled: boolean;
  /** Branch served by the online page; empty = first branch with an available menu. */
  onlineBranchId: string;
  qrPort: number;
  qrPublicUrl: string;
  /**
   * Shared secret a trusted reverse proxy/tunnel must present in the
   * `x-qr-proxy-secret` header before public guests are let through the
   * local-only gate. Empty (default) = LAN-only, no public forwarding.
   */
  qrProxySecret: string;
  /**
   * Public slug of this branch on the central cloud-order relay
   * (apps/central-api/routes/cloudOrders.js). Empty (default) = relay off,
   * ordering stays on the local/proxy QR paths only.
   */
  cloudOrderSlug: string;
  // Working hours
  openTime: string;
  closeTime: string;
  /** Comma-separated weekday numbers (0 = Sunday … 6 = Saturday) the restaurant is closed. */
  closedDays: string;
  /** Printer (IP or system name) for packing / delivery slips; empty = receipt printer. */
  packingPrinter: string;
  deliveryPrinter: string;
  // Receipt
  receiptHeader: string;
  receiptFooter: string;
  receiptShowTax: boolean;
  receiptShowServiceCharge: boolean;
  // Tips & rounding
  tipsEnabled: boolean;
  /** Waiter commission, % of the billed net (before service/tax/tip); 0 = disabled. */
  waiterCommissionPct: number;
  /** Comma-separated tip percentages offered at payment, e.g. "5,10,15". */
  tipPresets: string;
  roundingMode: RestaurantRoundingMode;
  // Reservations policy
  reservationHoldMinutes: number;
  reservationMaxPartySize: number;
  reservationAdvanceDays: number;
  // Loyalty rules
  loyaltyPointsPerCurrency: number;
  loyaltyRedeemValue: number;
  loyaltyExpiryDays: number;
  loyaltySilverAt: number;
  loyaltyGoldAt: number;
}

export interface RestaurantOperationalSettings {
  serviceChargePct: number;
  taxPct: number;
  defaultDeliveryFee: number;
  enableDineIn: boolean;
  enableTakeaway: boolean;
  enableDelivery: boolean;
  enableCounter: boolean;
  enablePickup: boolean;
  enableDriveThru: boolean;
  enableCurbside: boolean;
  enableRoomService: boolean;
  enableCatering: boolean;
  enableQrOrder: boolean;
  tipsEnabled: boolean;
  waiterCommissionPct: number;
  tipPresets: number[];
  roundingMode: RestaurantRoundingMode;
  receiptHeader: string;
  receiptFooter: string;
  receiptShowTax: boolean;
  receiptShowServiceCharge: boolean;
}

export type RestaurantPolicySettings = Pick<RestaurantSettingsValues,
  'reservationHoldMinutes' | 'reservationMaxPartySize' | 'reservationAdvanceDays' |
  'loyaltyPointsPerCurrency' | 'loyaltyRedeemValue' | 'loyaltyExpiryDays' | 'loyaltySilverAt' | 'loyaltyGoldAt' |
  'openTime' | 'closeTime' | 'closedDays'>;

/** Thermal printer / e-invoicing configuration shown on receipts and the settings page. */
export interface RestaurantPrintTaxConfig {
  paperWidth: '80mm' | '58mm';
  autoCut: boolean;
  openDrawer: boolean;
  logoUrl: string;
  taxCountry: 'SA' | 'EG' | 'AE' | 'GENERIC';
  vatNumber: string;
  zatcaQr: boolean;
}

export const RESTAURANT_PRINT_TAX_DEFAULTS: RestaurantPrintTaxConfig = {
  paperWidth: '80mm', autoCut: true, openDrawer: true, logoUrl: '',
  taxCountry: 'SA', vatNumber: '', zatcaQr: true,
};

/** Happy-hour pricing window applied at POS. */
export interface RestaurantHappyHourConfig {
  enabled: boolean;
  discountPct: number;
  from: string;
  until: string;
}

export const RESTAURANT_HAPPY_HOUR_DEFAULTS: RestaurantHappyHourConfig = {
  enabled: false, discountPct: 20, from: '14:00', until: '17:00',
};

import { RESTAURANT_TAX_RULES_DEFAULTS, type RestaurantTaxRules } from './restaurantTax';
import { normalizeTimePriceRule, type RestaurantTimePriceRule } from '@ceramisys/domain-restaurant';

/** Manual-discount rules applied at POS checkout. */
export interface RestaurantDiscountPolicy {
  /** Max manual discount (% of the billed items) per role code; roles not listed are unlimited. ADMIN/SUPER_ADMIN are never limited. */
  roleMaxPct: Record<string, number>;
  /** Allow a manual discount and a coupon on the same bill (default: one discount type per bill). */
  allowStacking: boolean;
  /** Reject manual discounts that carry no reason (the POS window always asks for one). */
  requireReason: boolean;
  /** Ready-made discounts the cashier can pick in the POS discount window. */
  presets: RestaurantDiscountPreset[];
}

export type RestaurantDiscountPresetKind = 'CATEGORY' | 'MEAL' | 'EMPLOYEE' | 'VIP' | 'PAYMENT';

/** A named percentage discount scoped by category, meal, employee, VIP customer or payment method. */
export interface RestaurantDiscountPreset {
  id: string;
  name: string;
  kind: RestaurantDiscountPresetKind;
  pct: number;
  /** CATEGORY: menu category the discount applies to. */
  menuCategoryId?: string;
  /** MEAL: menu item the discount applies to. */
  menuItemId?: string;
  /** PAYMENT: payment method that unlocks the discount (e.g. CARD, CASH). */
  paymentMethod?: string;
  /** VIP: minimum loyalty points balance that qualifies the customer. */
  vipMinPoints?: number;
  active: boolean;
}

export const RESTAURANT_DISCOUNT_POLICY_DEFAULTS: RestaurantDiscountPolicy = {
  roleMaxPct: {}, allowStacking: false, requireReason: false, presets: [],
};

/** Named menu with a price adjustment (breakfast/lunch/dinner/aggregators…). */
export interface RestaurantMultiMenuConfig {
  id: string;
  name: string;
  priceAdjPct: number;
  active: boolean;
}

export const RESTAURANT_MULTI_MENUS_DEFAULTS: RestaurantMultiMenuConfig[] = [
  { id: 'breakfast', name: 'قائمة الإفطار', priceAdjPct: 0, active: true },
  { id: 'lunch', name: 'قائمة الغداء', priceAdjPct: 0, active: true },
  { id: 'dinner', name: 'قائمة العشاء', priceAdjPct: 0, active: true },
  { id: 'aggregators', name: 'قائمة تطبيقات التوصيل', priceAdjPct: 15, active: true },
];

/** Tips-pooling split configuration captured at shift level. */
export interface RestaurantTipsPoolingConfig {
  tipsTotal: number;
  waitersPct: number;
  waitersCount: number;
  kitchenCount: number;
}

export const RESTAURANT_TIPS_POOLING_DEFAULTS: RestaurantTipsPoolingConfig = {
  tipsTotal: 0, waitersPct: 70, waitersCount: 2, kitchenCount: 2,
};

export interface RestaurantFinanceAccountMapping {
  cogsPrefix: string;
  labor: string;
  rent: string;
  utilities: string[];
  fees: string[];
  marketingDeliveryMaintenance: string[];
  cashVariance: string;
}

export const RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS: RestaurantFinanceAccountMapping = {
  cogsPrefix: '51',
  labor: '5202',
  rent: '5203',
  utilities: ['5209', '5210', '5211'],
  fees: ['5206', '5207', '5216'],
  marketingDeliveryMaintenance: ['5212', '5213', '5214', '5215', '5204'],
  cashVariance: '5292',
};

/** One recorded tips distribution (kept as a capped JSON list). */
export interface RestaurantTipsDistributionEntry {
  id: string;
  at: string;
  shiftId: string | null;
  tipsTotal: number;
  waitersPct: number;
  waitersCount: number;
  kitchenCount: number;
  waitersShare: number;
  kitchenShare: number;
  perWaiter: number;
  perKitchen: number;
}

/** Last kitchen help request broadcast to other KDS screens. */
export interface RestaurantKdsHelpAlert {
  orderId: string;
  orderNumber: string;
  station: string;
  at: string;
  /** Why help was requested (e.g. ingredient stock-out at preparation start). */
  reason?: string;
}

export const RESTAURANT_SETTINGS_DEFAULTS: RestaurantSettingsValues = {
  serviceChargePct: 0,
  taxPct: 0,
  defaultPrepMinutes: 15,
  defaultDeliveryFee: 0,
  enableDineIn: true,
  enableTakeaway: true,
  enableDelivery: true,
  enableCounter: true,
  enablePickup: false,
  enableDriveThru: false,
  enableCurbside: false,
  enableRoomService: false,
  enableCatering: false,
  enableQrOrder: false,
  qrEnabled: true,
  onlineEnabled: true,
  onlineBranchId: '',
  qrPort: 47823,
  qrPublicUrl: '',
  qrProxySecret: '',
  cloudOrderSlug: '',
  openTime: '09:00',
  closeTime: '23:00',
  closedDays: '',
  packingPrinter: '',
  deliveryPrinter: '',
  receiptHeader: '',
  receiptFooter: 'شكرًا لزيارتكم',
  receiptShowTax: true,
  receiptShowServiceCharge: true,
  tipsEnabled: false,
  waiterCommissionPct: 0,
  tipPresets: '5,10,15',
  roundingMode: 'NONE',
  reservationHoldMinutes: 15,
  reservationMaxPartySize: 12,
  reservationAdvanceDays: 30,
  loyaltyPointsPerCurrency: 1,
  loyaltyRedeemValue: 0.1,
  loyaltyExpiryDays: 0,
  loyaltySilverAt: 500,
  loyaltyGoldAt: 2000,
};

const SETTINGS_KEYS: Record<keyof RestaurantSettingsValues, string> = {
  serviceChargePct: 'restaurant.service_charge_pct',
  taxPct: 'restaurant.tax_pct',
  defaultPrepMinutes: 'restaurant.default_prep_minutes',
  defaultDeliveryFee: 'restaurant.default_delivery_fee',
  enableDineIn: 'restaurant.enable_dine_in',
  enableTakeaway: 'restaurant.enable_takeaway',
  enableDelivery: 'restaurant.enable_delivery',
  enableCounter: 'restaurant.enable_counter',
  enablePickup: 'restaurant.enable_pickup',
  enableDriveThru: 'restaurant.enable_drive_thru',
  enableCurbside: 'restaurant.enable_curbside',
  enableRoomService: 'restaurant.enable_room_service',
  enableCatering: 'restaurant.enable_catering',
  enableQrOrder: 'restaurant.enable_qr_order',
  qrEnabled: 'restaurant.qr_enabled',
  onlineEnabled: 'restaurant.online_enabled',
  onlineBranchId: 'restaurant.online_branch_id',
  qrPort: 'restaurant.qr_port',
  qrPublicUrl: 'restaurant.qr_public_url',
  qrProxySecret: 'restaurant.qr_proxy_secret',
  cloudOrderSlug: 'restaurant.cloud_order_slug',
  openTime: 'restaurant.open_time',
  closeTime: 'restaurant.close_time',
  closedDays: 'restaurant.closed_days',
  packingPrinter: 'restaurant.print_packing_printer',
  deliveryPrinter: 'restaurant.print_delivery_printer',
  receiptHeader: 'restaurant.receipt_header',
  receiptFooter: 'restaurant.receipt_footer',
  receiptShowTax: 'restaurant.receipt_show_tax',
  receiptShowServiceCharge: 'restaurant.receipt_show_service_charge',
  tipsEnabled: 'restaurant.tips_enabled',
  waiterCommissionPct: 'restaurant.waiter_commission_pct',
  tipPresets: 'restaurant.tip_presets',
  roundingMode: 'restaurant.rounding_mode',
  reservationHoldMinutes: 'restaurant.reservation_hold_minutes',
  reservationMaxPartySize: 'restaurant.reservation_max_party_size',
  reservationAdvanceDays: 'restaurant.reservation_advance_days',
  loyaltyPointsPerCurrency: 'restaurant.loyalty_points_per_currency',
  loyaltyRedeemValue: 'restaurant.loyalty_redeem_value',
  loyaltyExpiryDays: 'restaurant.loyalty_expiry_days',
  loyaltySilverAt: 'restaurant.loyalty_silver_at',
  loyaltyGoldAt: 'restaurant.loyalty_gold_at',
};

const BOOL_KEYS = new Set<keyof RestaurantSettingsValues>([
  'enableDineIn', 'enableTakeaway', 'enableDelivery', 'enableCounter', 'enablePickup', 'enableDriveThru', 'enableCurbside', 'enableRoomService', 'enableCatering', 'enableQrOrder', 'qrEnabled', 'onlineEnabled',
  'receiptShowTax', 'receiptShowServiceCharge', 'tipsEnabled',
]);
const STRING_KEYS = new Set<keyof RestaurantSettingsValues>([
  'openTime', 'closeTime', 'closedDays', 'packingPrinter', 'deliveryPrinter', 'receiptHeader', 'receiptFooter', 'tipPresets', 'roundingMode', 'qrPublicUrl', 'qrProxySecret', 'cloudOrderSlug', 'onlineBranchId',
]);
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

export function parseTipPresets(value: string): number[] {
  return value.split(',').map((p) => Number(p.trim())).filter((n) => Number.isFinite(n) && n > 0 && n <= 100);
}

export function parseClosedDays(value: string): number[] {
  return value.split(',').map((p) => Number(p.trim())).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
}

function assertRange(label: string, value: number, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${label} يجب أن تكون بين ${min} و${max}.`);
  }
}

export class RestaurantSettingsService {
  private db = DatabaseManager.getInstance();
  getIntegrations: any;
  saveIntegrations: any;

  private actor() {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    return AuthService.requireAuth();
  }

  private readAll(): RestaurantSettingsValues {
    const rows = this.db.query<{ key: string; value: string }>(
      `SELECT key, value FROM system_settings WHERE key LIKE 'restaurant.%'`
    );
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const next = { ...RESTAURANT_SETTINGS_DEFAULTS };
    (Object.keys(SETTINGS_KEYS) as Array<keyof RestaurantSettingsValues>).forEach((k) => {
      const v = map.get(SETTINGS_KEYS[k]);
      if (v == null) return;
      (next as Record<string, unknown>)[k] = BOOL_KEYS.has(k)
        ? v !== '0'
        : STRING_KEYS.has(k) ? v : Number(v) || 0;
    });
    if (!['NONE', 'HALF', 'ONE'].includes(next.roundingMode)) next.roundingMode = 'NONE';
    return next;
  }

  /**
   * Full settings for the settings page. Any restaurant role may read them;
   * only `restaurant.settings.manage` may change them (enforced in saveSettings).
   */
  public getSettings(): RestaurantSettingsValues {
    const actor = this.actor();
    PermissionService.requireAny(actor, [
      'restaurant.settings.manage',
      'restaurant.manage',
      'restaurant.view',
    ]);
    const all = this.readAll();
    // Secrets are never returned in clear text to non-settings managers.
    if (!PermissionService.can(actor, 'restaurant.settings.manage') && all.qrProxySecret) {
      all.qrProxySecret = `•••${all.qrProxySecret.slice(-4)}`;
    }
    return all;
  }

  /** Operational subset needed by POS/KDS — available to anyone who can work orders. */
  public getOperationalSettings(): RestaurantOperationalSettings {
    const actor = this.actor();
    PermissionService.requireAny(actor, [
      'restaurant.view',
      'restaurant.orders.create',
      'restaurant.orders.update',
    ]);
    const all = this.readAll();
    return {
      serviceChargePct: all.serviceChargePct,
      taxPct: all.taxPct,
      defaultDeliveryFee: all.defaultDeliveryFee,
      enableDineIn: all.enableDineIn,
      enableTakeaway: all.enableTakeaway,
      enableDelivery: all.enableDelivery,
      enableCounter: all.enableCounter,
      enablePickup: all.enablePickup,
      enableDriveThru: all.enableDriveThru,
      enableCurbside: all.enableCurbside,
      enableRoomService: all.enableRoomService,
      enableCatering: all.enableCatering,
      enableQrOrder: all.enableQrOrder,
      tipsEnabled: all.tipsEnabled,
      waiterCommissionPct: all.waiterCommissionPct,
      tipPresets: parseTipPresets(all.tipPresets),
      roundingMode: all.roundingMode,
      receiptHeader: all.receiptHeader,
      receiptFooter: all.receiptFooter,
      receiptShowTax: all.receiptShowTax,
      receiptShowServiceCharge: all.receiptShowServiceCharge,
    };
  }

  /** Loyalty, reservation and working-hours policy for pages that read it. */
  public getPolicySettings(): RestaurantPolicySettings {
    const actor = this.actor();
    PermissionService.requireAny(actor, ['restaurant.view', 'restaurant.manage', 'restaurant.settings.manage', 'restaurant.orders.update', 'restaurant.orders.create']);
    const all = this.readAll();
    return {
      reservationHoldMinutes: all.reservationHoldMinutes,
      reservationMaxPartySize: all.reservationMaxPartySize,
      reservationAdvanceDays: all.reservationAdvanceDays,
      loyaltyPointsPerCurrency: all.loyaltyPointsPerCurrency,
      loyaltyRedeemValue: all.loyaltyRedeemValue,
      loyaltyExpiryDays: all.loyaltyExpiryDays,
      loyaltySilverAt: all.loyaltySilverAt,
      loyaltyGoldAt: all.loyaltyGoldAt,
      openTime: all.openTime,
      closeTime: all.closeTime,
      closedDays: all.closedDays,
    };
  }

  public saveSettings(values: RestaurantSettingsValues): void {
    const actor = this.actor();
    PermissionService.require(actor, 'restaurant.settings.manage');
    const port = Math.trunc(Number(values.qrPort));
    if (!Number.isFinite(port) || port < 1024 || port > 65535) {
      throw new Error('منفذ سيرفر QR غير صالح.');
    }
    assertRange('نسبة الخدمة', values.serviceChargePct, 0, 100);
    assertRange('نسبة الضريبة', values.taxPct, 0, 100);
    assertRange('نسبة عمولة النادل', values.waiterCommissionPct, 0, 100);
    assertRange('مدة الاحتفاظ بالحجز', values.reservationHoldMinutes, 0, 240);
    assertRange('أقصى عدد أفراد للحجز', values.reservationMaxPartySize, 1, 500);
    assertRange('أيام الحجز المسبق', values.reservationAdvanceDays, 0, 365);
    assertRange('نقاط الولاء لكل وحدة عملة', values.loyaltyPointsPerCurrency, 0, 1000);
    assertRange('قيمة استبدال النقطة', values.loyaltyRedeemValue, 0, 1000);
    assertRange('صلاحية النقاط (أيام)', values.loyaltyExpiryDays, 0, 3650);
    if (!TIME_RE.test(values.openTime) || !TIME_RE.test(values.closeTime)) {
      throw new Error('صيغة وقت الفتح/الإغلاق غير صحيحة (HH:MM).');
    }
    if (values.loyaltyGoldAt < values.loyaltySilverAt) {
      throw new Error('حد المستوى الذهبي يجب ألا يقل عن حد المستوى الفضي.');
    }
    if (values.cloudOrderSlug && !/^[a-z0-9][a-z0-9-]{2,63}$/.test(values.cloudOrderSlug.trim().toLowerCase())) {
      throw new Error('معرّف رابط الطلب السحابي يجب أن يكون 3-64 خانة من a-z و0-9 و- فقط.');
    }
    if (values.qrProxySecret && values.qrProxySecret.trim().length < 16) {
      throw new Error('سر بروكسي QR يجب أن يكون 16 حرفاً على الأقل، أو اتركه فارغاً لإبقاء الوصول محلياً فقط.');
    }
    if (values.tipPresets.trim() && parseTipPresets(values.tipPresets).length === 0) {
      throw new Error('نسب الإكرامية غير صحيحة — استخدم أرقامًا مفصولة بفاصلة مثل 5,10,15.');
    }
    const normalized: RestaurantSettingsValues = {
      ...values,
      cloudOrderSlug: values.cloudOrderSlug.trim().toLowerCase(),
      qrPort: port,
      closedDays: parseClosedDays(values.closedDays).join(','),
      tipPresets: parseTipPresets(values.tipPresets).join(','),
      roundingMode: (['NONE', 'HALF', 'ONE'] as const).includes(values.roundingMode) ? values.roundingMode : 'NONE',
    };
    const before = this.readAll();
    const changedKeys = (Object.keys(SETTINGS_KEYS) as Array<keyof RestaurantSettingsValues>).filter((k) => String((before as any)[k]) !== String((normalized as any)[k]));
    this.db.executeTransaction((d) => {
      (Object.keys(SETTINGS_KEYS) as Array<keyof RestaurantSettingsValues>).forEach((k) => {
        const v = normalized[k];
        d.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
          SETTINGS_KEYS[k],
          typeof v === 'boolean' ? (v ? '1' : '0') : String(v),
        ]);
      });
    });
    if (changedKeys.length) {
      writeAuditLog({
        userId: actor.id, userName: actor.fullName, action: 'تعديل إعدادات مطعم عامة', module: 'RESTAURANT', recordId: 'restaurant-settings',
        oldValues: JSON.stringify(Object.fromEntries(changedKeys.map((k) => [k, (before as any)[k]]))),
        newValues: JSON.stringify(Object.fromEntries(changedKeys.map((k) => [k, (normalized as any)[k]]))),
        source: 'RESTAURANT',
      });
    }
  }

  // ── JSON document settings ────────────────────────────────────────────
  //
  // Small JSON documents persisted under the `restaurant.*` namespace in
  // `system_settings` so they sync with the rest of the restaurant
  // configuration instead of living in per-device localStorage. Legacy
  // localStorage keys are imported once on first read.

  /** system_settings keys for the JSON documents below. */
  public static readonly DOC_KEYS = {
    printTax: 'restaurant.print_tax_config',
    happyHour: 'restaurant.happy_hour',
    multiMenus: 'restaurant.multi_menus',
    timePriceRules: 'restaurant.time_price_rules',
    tipsPooling: 'restaurant.tips_pooling',
    tipsHistory: 'restaurant.tips_history',
    posHeldOrders: 'restaurant.pos_held_orders',
    kdsPostponed: 'restaurant.kds_postponed',
    kdsHelpAlert: 'restaurant.kds_help_alert',
    printRouting: 'restaurant.print_routing',
    discountPolicy: 'restaurant.discount_policy',
    taxRules: 'restaurant.tax_rules',
    financeAccountMapping: 'restaurant.finance_account_mapping',
  } as const;

  /** Legacy localStorage keys migrated into the documents above. */
  private static readonly LEGACY_STORAGE_KEYS: Record<string, string> = {
    [RestaurantSettingsService.DOC_KEYS.printTax]: 'restaurant_pos_print_zatca_v1',
    [RestaurantSettingsService.DOC_KEYS.happyHour]: 'restaurant_happy_hour_v1',
    [RestaurantSettingsService.DOC_KEYS.multiMenus]: 'restaurant_multi_menus_v1',
    [RestaurantSettingsService.DOC_KEYS.tipsPooling]: 'restaurant_tips_pooling_v1',
    [RestaurantSettingsService.DOC_KEYS.tipsHistory]: 'restaurant_tips_history_v1',
    [RestaurantSettingsService.DOC_KEYS.posHeldOrders]: 'restaurant_pos_held_v1',
    [RestaurantSettingsService.DOC_KEYS.kdsPostponed]: 'restaurant_kds_postponed_v1',
    [RestaurantSettingsService.DOC_KEYS.kdsHelpAlert]: 'restaurant_kds_help_alert_v1',
  };

  private static readonly DOC_READ_PERMS = [
    'restaurant.view',
    'restaurant.manage',
    'restaurant.settings.manage',
    'restaurant.menu.view',
    'restaurant.menu.manage',
    'restaurant.orders.create',
    'restaurant.orders.update',
  ];

  /** Permissions allowed to write operational docs (held orders, KDS flags). */
  public static readonly DOC_WRITE_PERMISSIONS = {
    settings: ['restaurant.settings.manage', 'restaurant.manage'],
    menu: ['restaurant.menu.manage', 'restaurant.settings.manage', 'restaurant.manage'],
    tips: ['restaurant.settings.manage', 'restaurant.manage', 'restaurant.orders.update'],
    staff: [
      'restaurant.orders.create',
      'restaurant.orders.update',
      'restaurant.manage',
      'restaurant.settings.manage',
      'restaurant.view',
    ],
  } as const;

  /**
   * Read a JSON document from `system_settings`. When the row is absent, a
   * legacy localStorage value (if any) is imported once and removed.
   * Returns `null` when neither source has a value.
   */
  public getJsonDoc<T>(key: string): T | null {
    const actor = this.actor();
    PermissionService.requireAny(actor, RestaurantSettingsService.DOC_READ_PERMS);
    const rows = this.db.query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?', [key]
    );
    const raw = rows[0]?.value;
    if (raw != null) {
      try { return JSON.parse(raw) as T; } catch { return null; }
    }
    const legacyKey = RestaurantSettingsService.LEGACY_STORAGE_KEYS[key];
    if (!legacyKey || typeof localStorage === 'undefined') return null;
    try {
      const legacy = localStorage.getItem(legacyKey);
      if (legacy == null) return null;
      const parsed = JSON.parse(legacy) as T;
      this.db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [key, legacy]);
      localStorage.removeItem(legacyKey);
      return parsed;
    } catch {
      return null;
    }
  }

  /** Persist a JSON document under `system_settings`. */
  public saveJsonDoc(key: string, value: unknown, permissions: readonly string[]): void {
    const actor = this.actor();
    PermissionService.requireAny(actor, [...permissions]);
    this.db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
      key,
      JSON.stringify(value ?? null),
    ]);
    // Audit configuration-grade documents (not high-frequency operational docs like held orders/KDS flags).
    const AUDITED_DOCS = new Set<string>([
      RestaurantSettingsService.DOC_KEYS.printTax, RestaurantSettingsService.DOC_KEYS.taxRules,
      RestaurantSettingsService.DOC_KEYS.discountPolicy, RestaurantSettingsService.DOC_KEYS.financeAccountMapping,
      RestaurantSettingsService.DOC_KEYS.happyHour, RestaurantSettingsService.DOC_KEYS.multiMenus,
      RestaurantSettingsService.DOC_KEYS.timePriceRules, RestaurantSettingsService.DOC_KEYS.tipsPooling,
      RestaurantSettingsService.DOC_KEYS.printRouting,
    ]);
    if (AUDITED_DOCS.has(key)) {
      writeAuditLog({
        userId: actor.id, userName: actor.fullName, action: 'تعديل وثيقة إعدادات مطعم', module: 'RESTAURANT', recordId: key,
        newValues: JSON.stringify({ key }), source: 'RESTAURANT',
      });
    }
  }

  public getPrintTaxConfig(): RestaurantPrintTaxConfig {
    const doc = this.getJsonDoc<Partial<RestaurantPrintTaxConfig>>(RestaurantSettingsService.DOC_KEYS.printTax);
    return { ...RESTAURANT_PRINT_TAX_DEFAULTS, ...(doc ?? {}) };
  }

  public savePrintTaxConfig(config: RestaurantPrintTaxConfig): void {
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.printTax, config, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
  }

  public getTaxRules(): RestaurantTaxRules {
    const doc = this.getJsonDoc<Partial<RestaurantTaxRules>>(RestaurantSettingsService.DOC_KEYS.taxRules);
    return { ...RESTAURANT_TAX_RULES_DEFAULTS, ...(doc ?? {}), extra: Array.isArray(doc?.extra) ? doc!.extra! : [] };
  }

  public getDiscountPolicy(): RestaurantDiscountPolicy {
    const doc = this.getJsonDoc<Partial<RestaurantDiscountPolicy>>(RestaurantSettingsService.DOC_KEYS.discountPolicy);
    return { ...RESTAURANT_DISCOUNT_POLICY_DEFAULTS, ...(doc ?? {}), roleMaxPct: { ...(doc?.roleMaxPct ?? {}) }, presets: Array.isArray(doc?.presets) ? doc!.presets! : [] };
  }

  public getHappyHourConfig(): RestaurantHappyHourConfig {
    const doc = this.getJsonDoc<Partial<RestaurantHappyHourConfig>>(RestaurantSettingsService.DOC_KEYS.happyHour);
    return { ...RESTAURANT_HAPPY_HOUR_DEFAULTS, ...(doc ?? {}) };
  }

  public saveHappyHourConfig(config: RestaurantHappyHourConfig): void {
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.happyHour, config, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.menu);
  }

  /**
   * قواعد التسعير الزمني. إن لم تُحفظ قواعد بعد تُشتق قاعدة واحدة من إعداد Happy Hour القديم
   * (إن كان مفعّلًا) فلا يتغير سلوك المطاعم القائمة.
   */
  public getTimePriceRules(): RestaurantTimePriceRule[] {
    const doc = this.getJsonDoc<Partial<RestaurantTimePriceRule>[]>(RestaurantSettingsService.DOC_KEYS.timePriceRules);
    if (Array.isArray(doc)) return doc.map((r, i) => normalizeTimePriceRule(r, i));
    const hh = this.getHappyHourConfig();
    if (hh.enabled && hh.discountPct > 0 && hh.from && hh.until) {
      return [normalizeTimePriceRule({ id: 'tpr_happy_hour', name: 'Happy Hour', active: true, from: hh.from, until: hh.until, adjustPct: -hh.discountPct })];
    }
    return [];
  }

  public saveTimePriceRules(rules: RestaurantTimePriceRule[]): void {
    const clean = rules.map((r, i) => normalizeTimePriceRule(r, i));
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.timePriceRules, clean, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.menu);
  }

  public getMultiMenus(): RestaurantMultiMenuConfig[] {
    const doc = this.getJsonDoc<RestaurantMultiMenuConfig[]>(RestaurantSettingsService.DOC_KEYS.multiMenus);
    return Array.isArray(doc) && doc.length > 0 ? doc : RESTAURANT_MULTI_MENUS_DEFAULTS;
  }

  public saveMultiMenus(menus: RestaurantMultiMenuConfig[]): void {
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.multiMenus, menus, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.menu);
  }

  public getTipsPoolingConfig(): RestaurantTipsPoolingConfig {
    const doc = this.getJsonDoc<Partial<RestaurantTipsPoolingConfig>>(RestaurantSettingsService.DOC_KEYS.tipsPooling);
    return { ...RESTAURANT_TIPS_POOLING_DEFAULTS, ...(doc ?? {}) };
  }

  public saveTipsPoolingConfig(config: RestaurantTipsPoolingConfig): void {
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.tipsPooling, config, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.tips);
  }

  public getFinanceAccountMapping(): RestaurantFinanceAccountMapping {
    const doc = this.getJsonDoc<Partial<RestaurantFinanceAccountMapping>>(RestaurantSettingsService.DOC_KEYS.financeAccountMapping);
    return {
      ...RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS,
      ...(doc ?? {}),
      utilities: Array.isArray(doc?.utilities) ? doc.utilities : RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS.utilities,
      fees: Array.isArray(doc?.fees) ? doc.fees : RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS.fees,
      marketingDeliveryMaintenance: Array.isArray(doc?.marketingDeliveryMaintenance)
        ? doc.marketingDeliveryMaintenance
        : RESTAURANT_FINANCE_ACCOUNT_MAPPING_DEFAULTS.marketingDeliveryMaintenance,
    };
  }

  public saveFinanceAccountMapping(config: RestaurantFinanceAccountMapping): void {
    const normalizeList = (values: string[]) => Array.from(new Set((values ?? []).map((code) => code.trim()).filter(Boolean)));
    const clean: RestaurantFinanceAccountMapping = {
      cogsPrefix: config.cogsPrefix?.trim() || '',
      labor: config.labor?.trim() || '',
      rent: config.rent?.trim() || '',
      utilities: normalizeList(config.utilities),
      fees: normalizeList(config.fees),
      marketingDeliveryMaintenance: normalizeList(config.marketingDeliveryMaintenance),
      cashVariance: config.cashVariance?.trim() || '',
    };
    const exactCodes = [
      ['العمالة', clean.labor],
      ['الإيجار', clean.rent],
      ['مفرق نقدي', clean.cashVariance],
      ...clean.utilities.map((code) => ['المرافق', code] as [string, string]),
      ...clean.fees.map((code) => ['الرسوم', code] as [string, string]),
      ...clean.marketingDeliveryMaintenance.map((code) => ['التسويق والصيانة والتوصيل', code] as [string, string]),
    ].filter(([, code]) => !!code);
    const owners = new Map<string, string>();
    for (const [category, code] of exactCodes) {
      const owner = owners.get(code);
      if (owner) throw new Error(`الحساب ${code} مكرر في تصنيفين: ${owner} و${category}.`);
      owners.set(code, category);
      const account = this.db.query<{ code: string }>(
        `SELECT code FROM chart_of_accounts WHERE code = ? AND is_active = 1`,
        [code]
      )[0];
      if (!account) throw new Error(`الحساب ${code} غير موجود أو موقوف في دليل الحسابات.`);
    }
    if (!clean.cogsPrefix) throw new Error('بادئة حساب تكلفة البضاعة المباعة مطلوبة.');
    const cogsAccount = this.db.query<{ code: string }>(
      `SELECT code FROM chart_of_accounts WHERE is_active = 1 AND code LIKE ? LIMIT 1`,
      [`${clean.cogsPrefix}%`]
    )[0];
    if (!cogsAccount) throw new Error(`لا يوجد حساب نشط يبدأ بالبادئة ${clean.cogsPrefix}.`);
    for (const [category, code] of exactCodes) {
      if (code.startsWith(clean.cogsPrefix)) {
        throw new Error(`الحساب ${code} يندرج تحت تصنيف تكلفة البضاعة (${clean.cogsPrefix}) ولا يجوز ربطه أيضاً بـ${category}.`);
      }
    }
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.financeAccountMapping, clean, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
  }

  public getTipsHistory(): RestaurantTipsDistributionEntry[] {
    const doc = this.getJsonDoc<RestaurantTipsDistributionEntry[]>(RestaurantSettingsService.DOC_KEYS.tipsHistory);
    return Array.isArray(doc) ? doc : [];
  }

  /** Prepend a distribution entry and keep only the most recent 50. */
  public appendTipsDistribution(entry: RestaurantTipsDistributionEntry): void {
    const next = [entry, ...this.getTipsHistory()].slice(0, 50);
    this.saveJsonDoc(RestaurantSettingsService.DOC_KEYS.tipsHistory, next, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.tips);
  }

}

export const restaurantSettingsService = new RestaurantSettingsService();
