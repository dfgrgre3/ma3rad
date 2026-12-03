import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';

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
  qrEnabled: boolean;
  qrPort: number;
  qrPublicUrl: string;
  // Working hours
  openTime: string;
  closeTime: string;
  /** Comma-separated weekday numbers (0 = Sunday … 6 = Saturday) the restaurant is closed. */
  closedDays: string;
  // Receipt
  receiptHeader: string;
  receiptFooter: string;
  receiptShowTax: boolean;
  receiptShowServiceCharge: boolean;
  // Tips & rounding
  tipsEnabled: boolean;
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

export interface RestaurantExternalIntegrationConfig {
  id: string;
  name: string;
  category: 'DELIVERY' | 'PAYMENT' | 'MESSAGING';
  enabled: boolean;
  apiKey: string;
  merchantId: string;
  autoAccept: boolean;
  lastSyncAt?: string;
  syncedItemsCount?: number;
}

export interface RestaurantOperationalSettings {
  serviceChargePct: number;
  taxPct: number;
  defaultDeliveryFee: number;
  enableDineIn: boolean;
  enableTakeaway: boolean;
  enableDelivery: boolean;
  enableCounter: boolean;
  tipsEnabled: boolean;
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

export const RESTAURANT_SETTINGS_DEFAULTS: RestaurantSettingsValues = {
  serviceChargePct: 0,
  taxPct: 0,
  defaultPrepMinutes: 15,
  defaultDeliveryFee: 0,
  enableDineIn: true,
  enableTakeaway: true,
  enableDelivery: true,
  enableCounter: true,
  qrEnabled: false,
  qrPort: 47823,
  qrPublicUrl: '',
  openTime: '09:00',
  closeTime: '23:00',
  closedDays: '',
  receiptHeader: '',
  receiptFooter: 'شكرًا لزيارتكم',
  receiptShowTax: true,
  receiptShowServiceCharge: true,
  tipsEnabled: false,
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
  qrEnabled: 'restaurant.qr_enabled',
  qrPort: 'restaurant.qr_port',
  qrPublicUrl: 'restaurant.qr_public_url',
  openTime: 'restaurant.open_time',
  closeTime: 'restaurant.close_time',
  closedDays: 'restaurant.closed_days',
  receiptHeader: 'restaurant.receipt_header',
  receiptFooter: 'restaurant.receipt_footer',
  receiptShowTax: 'restaurant.receipt_show_tax',
  receiptShowServiceCharge: 'restaurant.receipt_show_service_charge',
  tipsEnabled: 'restaurant.tips_enabled',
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
  'enableDineIn', 'enableTakeaway', 'enableDelivery', 'enableCounter', 'qrEnabled',
  'receiptShowTax', 'receiptShowServiceCharge', 'tipsEnabled',
]);
const STRING_KEYS = new Set<keyof RestaurantSettingsValues>([
  'openTime', 'closeTime', 'closedDays', 'receiptHeader', 'receiptFooter', 'tipPresets', 'roundingMode',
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
    return this.readAll();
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
      tipsEnabled: all.tipsEnabled,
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
    if (values.tipPresets.trim() && parseTipPresets(values.tipPresets).length === 0) {
      throw new Error('نسب الإكرامية غير صحيحة — استخدم أرقامًا مفصولة بفاصلة مثل 5,10,15.');
    }
    const normalized: RestaurantSettingsValues = {
      ...values,
      qrPort: port,
      closedDays: parseClosedDays(values.closedDays).join(','),
      tipPresets: parseTipPresets(values.tipPresets).join(','),
      roundingMode: (['NONE', 'HALF', 'ONE'] as const).includes(values.roundingMode) ? values.roundingMode : 'NONE',
    };
    this.db.executeTransaction((d) => {
      (Object.keys(SETTINGS_KEYS) as Array<keyof RestaurantSettingsValues>).forEach((k) => {
        const v = normalized[k];
        d.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
          SETTINGS_KEYS[k],
          typeof v === 'boolean' ? (v ? '1' : '0') : String(v),
        ]);
      });
    });
  }

  public getIntegrations(): RestaurantExternalIntegrationConfig[] | null {
    const user = this.actor();
    PermissionService.require(user, 'restaurant.settings', 'view');
    const rows = this.db.query<{ value?: string }>(
      'SELECT value FROM system_settings WHERE key = ?',
      ['restaurant.external_integrations'],
    );
    const raw = rows[0]?.value;
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as RestaurantExternalIntegrationConfig[]) : null;
    } catch {
      return null;
    }
  }

  public saveIntegrations(configs: RestaurantExternalIntegrationConfig[]): void {
    const user = this.actor();
    PermissionService.require(user, 'restaurant.settings', 'edit');
    const serialized = JSON.stringify(Array.isArray(configs) ? configs : []);
    this.db.executeTransaction((d) => {
      d.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
        'restaurant.external_integrations',
        serialized,
      ]);
    });
  }
}

export const restaurantSettingsService = new RestaurantSettingsService();
