import { restaurantSettingsService, RestaurantSettingsService } from './RestaurantSettingsService';
import { restaurantSettingsRouted } from './restaurantSettingsRouted';

/**
 * Floor layout decorations, per-table rules and reservation policy/metadata.
 * Stored as JSON documents in `system_settings` (no schema change).
 */

export const FLOOR_DOC_KEYS = {
  layout: 'restaurant.floor_layout',
  tableRules: 'restaurant.table_rules',
  reservationRules: 'restaurant.reservation_rules',
  reservationMeta: 'restaurant.reservation_meta',
} as const;

// ── Floor layout (aisles / service zones / labels) ─────────────────────────

export type FloorDecorKind = 'AISLE' | 'ZONE' | 'WALL' | 'LABEL';

export interface FloorDecor {
  id: string;
  kind: FloorDecorKind;
  label: string;
  /** Position / size as percentages of the section canvas. */
  x: number; y: number; w: number; h: number;
  color: string;
}

export const FLOOR_DECOR_LABEL: Record<FloorDecorKind, string> = {
  AISLE: 'ممر', ZONE: 'منطقة خدمة', WALL: 'حاجز / جدار', LABEL: 'نص',
};

export const FLOOR_DECOR_DEFAULTS: Record<FloorDecorKind, Omit<FloorDecor, 'id'>> = {
  AISLE: { kind: 'AISLE', label: 'ممر', x: 50, y: 50, w: 30, h: 8, color: '#94a3b8' },
  ZONE: { kind: 'ZONE', label: 'منطقة خدمة', x: 50, y: 50, w: 30, h: 28, color: '#3b82f6' },
  WALL: { kind: 'WALL', label: '', x: 50, y: 50, w: 3, h: 30, color: '#475569' },
  LABEL: { kind: 'LABEL', label: 'نص', x: 50, y: 50, w: 16, h: 8, color: '#0f172a' },
};

export type FloorLayoutDoc = Record<string, FloorDecor[]>;

export function loadFloorLayout(): FloorLayoutDoc {
  try {
    const doc = restaurantSettingsService.getJsonDoc<FloorLayoutDoc>(FLOOR_DOC_KEYS.layout);
    return doc && typeof doc === 'object' ? doc : {};
  } catch { return {}; }
}

/** Routed: on a LAN client the write runs on the Host so every device sees the same layout. */
export function saveFloorLayout(doc: FloorLayoutDoc): Promise<unknown> {
  return restaurantSettingsRouted.saveJsonDoc(FLOOR_DOC_KEYS.layout, doc, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
}

// ── Table rules (flexible capacity, merge rules, events, service hours) ────

export interface TableRule {
  minCapacity?: number;
  /** Max seats when extra chairs are added (>= table.capacity). */
  maxCapacity?: number;
  /** Tables may only be merged with tables of the same group. Empty = any mergeable table. */
  mergeGroup?: string;
  /** Default true. When false the table can never be merged. */
  mergeable?: boolean;
  /** Held for events / group bookings: normal reservations cannot use it. */
  eventsOnly?: boolean;
  /** Service window (HH:mm) in which the table accepts reservations. */
  serviceFrom?: string;
  serviceTo?: string;
  /** Max seated minutes before the table is flagged over its service target (overrides the floor global target). */
  maxStayMinutes?: number;
  /** Max cleaning minutes before a cleaning table is flagged breaching its SLA. */
  cleaningSlaMinutes?: number;
}

export type TableRulesDoc = Record<string, TableRule>;

export function loadTableRules(): TableRulesDoc {
  try {
    const doc = restaurantSettingsService.getJsonDoc<TableRulesDoc>(FLOOR_DOC_KEYS.tableRules);
    return doc && typeof doc === 'object' ? doc : {};
  } catch { return {}; }
}

export function saveTableRule(tableId: string, rule: TableRule): Promise<unknown> {
  const all = loadTableRules();
  const clean: TableRule = {};
  if (rule.minCapacity) clean.minCapacity = rule.minCapacity;
  if (rule.maxCapacity) clean.maxCapacity = rule.maxCapacity;
  if (rule.mergeGroup?.trim()) clean.mergeGroup = rule.mergeGroup.trim();
  if (rule.mergeable === false) clean.mergeable = false;
  if (rule.eventsOnly) clean.eventsOnly = true;
  if (rule.serviceFrom && rule.serviceTo) { clean.serviceFrom = rule.serviceFrom; clean.serviceTo = rule.serviceTo; }
  if (rule.maxStayMinutes && rule.maxStayMinutes > 0) clean.maxStayMinutes = Math.round(rule.maxStayMinutes);
  if (rule.cleaningSlaMinutes && rule.cleaningSlaMinutes > 0) clean.cleaningSlaMinutes = Math.round(rule.cleaningSlaMinutes);
  if (Object.keys(clean).length) all[tableId] = clean; else delete all[tableId];
  return restaurantSettingsRouted.saveJsonDoc(FLOOR_DOC_KEYS.tableRules, all, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
}

/** Returns an Arabic reason when two tables may not be merged, otherwise null. */
export function mergeViolation(a: string, b: string, rules: TableRulesDoc): string | null {
  const ra = rules[a] ?? {}; const rb = rules[b] ?? {};
  if (ra.mergeable === false || rb.mergeable === false) return 'إحدى الطاولتين غير قابلة للدمج حسب قواعد الطاولات.';
  if ((ra.mergeGroup || rb.mergeGroup) && ra.mergeGroup !== rb.mergeGroup) return 'الطاولتان في مجموعتَي دمج مختلفتين.';
  return null;
}

// ── Reservation policy ─────────────────────────────────────────────────────

export interface ReservationRules {
  /** Booking slot length used for the per-slot cap. */
  slotMinutes: number;
  /** How long a booking occupies its table (double-booking window). */
  durationMinutes: number;
  /** Max active bookings that may start in the same slot. 0 = unlimited. */
  maxPerSlot: number;
  /** Cancelling later than this many hours before the booking forfeits the deposit. */
  lateCancelHours: number;
  forfeitDepositOnNoShow: boolean;
  reminderHoursBefore: number;
  /** Dial code prepended to local numbers that start with 0 (e.g. 20 for Egypt). */
  countryCode: string;
  confirmTemplate: string;
  reminderTemplate: string;
}

export const RESERVATION_RULES_DEFAULTS: ReservationRules = {
  slotMinutes: 30,
  durationMinutes: 90,
  maxPerSlot: 8,
  lateCancelHours: 2,
  forfeitDepositOnNoShow: true,
  reminderHoursBefore: 3,
  countryCode: '20',
  confirmTemplate: 'مرحبًا {name}، تم تأكيد حجزك لـ {guests} أفراد بتاريخ {date} الساعة {time}. بانتظارك!',
  reminderTemplate: 'تذكير: حجزك اليوم {date} الساعة {time} لـ {guests} أفراد. نرجو الحضور في الموعد، وفي حال التأخر أكثر من {hold} دقيقة قد يُلغى الحجز.',
};

export function loadReservationRules(): ReservationRules {
  try {
    const doc = restaurantSettingsService.getJsonDoc<Partial<ReservationRules>>(FLOOR_DOC_KEYS.reservationRules);
    return { ...RESERVATION_RULES_DEFAULTS, ...(doc ?? {}) };
  } catch { return { ...RESERVATION_RULES_DEFAULTS }; }
}

export function saveReservationRules(rules: ReservationRules): Promise<unknown> {
  return restaurantSettingsRouted.saveJsonDoc(FLOOR_DOC_KEYS.reservationRules, rules, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.settings);
}

// ── Reservation metadata (extra tables, event flag, deposit lifecycle) ─────

export type DepositState = 'HELD' | 'REFUNDED' | 'FORFEITED';

export interface ReservationMeta {
  /** Additional tables for group / event bookings (primary table stays in the row). */
  extraTableIds?: string[];
  isEvent?: boolean;
  depositState?: DepositState;
  depositNote?: string;
  /** Amount (minor units) already posted to the ledger as a liability (2109). Undefined = legacy deposit, never posted. */
  depositPostedMinor?: number;
  /** How the deposit was paid; decides the asset account used for receipt/refund (CASH→1101, CARD/BANK_TRANSFER→1102). */
  depositMethod?: 'CASH' | 'CARD' | 'BANK_TRANSFER';
  confirmationSentAt?: string;
  reminderSentAt?: string;
  cancelReason?: string;
  childrenCount?: number;
  /** Booking channel: in-restaurant, phone, website or app. */
  sourceChannel?: 'WALKIN' | 'PHONE' | 'WEBSITE' | 'APP';
  /** Linked CRM/loyalty customer id (matched by phone when available). */
  customerId?: string | null;
}

export type ReservationMetaDoc = Record<string, ReservationMeta>;

export function loadReservationMeta(): ReservationMetaDoc {
  try {
    const doc = restaurantSettingsService.getJsonDoc<ReservationMetaDoc>(FLOOR_DOC_KEYS.reservationMeta);
    return doc && typeof doc === 'object' ? doc : {};
  } catch { return {}; }
}

/** Host-side (used inside RestaurantService, which already runs where the data lives). */
export function patchReservationMetaLocal(id: string, patch: Partial<ReservationMeta>): void {
  const all = loadReservationMeta();
  all[id] = { ...(all[id] ?? {}), ...patch };
  restaurantSettingsService.saveJsonDoc(FLOOR_DOC_KEYS.reservationMeta, all, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.staff);
}

/** Client-side, routed to the Host on a LAN client. */
export function patchReservationMeta(id: string, patch: Partial<ReservationMeta>): Promise<unknown> {
  const all = loadReservationMeta();
  all[id] = { ...(all[id] ?? {}), ...patch };
  return restaurantSettingsRouted.saveJsonDoc(FLOOR_DOC_KEYS.reservationMeta, all, RestaurantSettingsService.DOC_WRITE_PERMISSIONS.staff);
}

export function fillTemplate(tpl: string, v: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => String(v[k] ?? ''));
}

/** Minutes since midnight for "HH:mm"; NaN when malformed. */
export function toMinutes(t?: string | null): number {
  if (!t) return NaN;
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function withinWindow(time: string, from?: string, to?: string): boolean {
  if (!from || !to) return true;
  const t = toMinutes(time); const f = toMinutes(from); const e = toMinutes(to);
  if (![t, f, e].every(Number.isFinite)) return true;
  return f <= e ? t >= f && t <= e : t >= f || t <= e;
}

/** Builds a wa.me / sms: link for a guest phone number. */
export function messageLink(channel: 'WHATSAPP' | 'SMS', phone: string, text: string, countryCode: string): string | null {
  let digits = phone.replace(/[^\d+]/g, '');
  if (!digits) return null;
  if (digits.startsWith('+')) digits = digits.slice(1);
  else if (digits.startsWith('00')) digits = digits.slice(2);
  else if (digits.startsWith('0')) digits = `${countryCode}${digits.slice(1)}`;
  if (digits.length < 8) return null;
  return channel === 'WHATSAPP'
    ? `https://wa.me/${digits}?text=${encodeURIComponent(text)}`
    : `sms:+${digits}?body=${encodeURIComponent(text)}`;
}
