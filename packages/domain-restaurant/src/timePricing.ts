import { round2 } from './restaurantMoney.ts';
/**
 * التسعير الزمني للمطعم (Happy hour / Dayparts): قواعد تعدّل سعر الصنف حسب
 * اليوم والوقت والتصنيف. دالة نقية تُستخدم في الـ POS وعند التسعير على الخادم (QR).
 */
export interface RestaurantTimePriceRule {
  id: string;
  name: string;
  active: boolean;
  /** 0 = الأحد … 6 = السبت. فارغ = كل الأيام. */
  days: number[];
  /** HH:MM. فارغ في أي منهما = اليوم كله. من > إلى = نافذة تعبر منتصف الليل. */
  from: string;
  until: string;
  /** نسبة التعديل: سالب = خصم، موجب = زيادة. */
  adjustPct: number;
  /** معرّفات تصنيفات المنيو. فارغ = كل الأصناف. */
  categoryIds: string[];
  /** Validity window (YYYY-MM-DD) for offers; empty = unbounded. */
  validFrom?: string;
  validTo?: string;
}

export const DAY_LABELS = ['الأحد', 'الإثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'] as const;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

const hhmmOf = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;

export function normalizeTimePriceRule(raw: Partial<RestaurantTimePriceRule>, index = 0): RestaurantTimePriceRule {
  const pct = Number(raw.adjustPct);
  return {
    id: String(raw.id || `tpr_${Date.now().toString(36)}_${index}`),
    name: String(raw.name || `قاعدة ${index + 1}`).trim(),
    active: raw.active !== false,
    days: Array.isArray(raw.days) ? [...new Set(raw.days.map(Number).filter((d) => d >= 0 && d <= 6))].sort() : [],
    from: HHMM.test(String(raw.from ?? '')) ? String(raw.from) : '',
    until: HHMM.test(String(raw.until ?? '')) ? String(raw.until) : '',
    adjustPct: Number.isFinite(pct) ? Math.max(-90, Math.min(100, pct)) : 0,
    categoryIds: Array.isArray(raw.categoryIds) ? raw.categoryIds.map(String) : [],
    validFrom: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.validFrom ?? '')) ? String(raw.validFrom) : undefined,
    validTo: /^\d{4}-\d{2}-\d{2}$/.test(String(raw.validTo ?? '')) ? String(raw.validTo) : undefined,
  };
}

/** هل القاعدة سارية الآن (يوم + وقت) — بغضّ النظر عن التصنيف؟ */
export function isTimePriceRuleActive(rule: RestaurantTimePriceRule, now: Date = new Date()): boolean {
  if (!rule.active || !rule.adjustPct) return false;
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (rule.validFrom && todayStr < rule.validFrom) return false;
  if (rule.validTo && todayStr > rule.validTo) return false;
  const hhmm = hhmmOf(now);
  const windowed = !!rule.from && !!rule.until && rule.from !== rule.until;
  const overnight = windowed && rule.from > rule.until;
  let inTime = true;
  let day = now.getDay();
  if (windowed) {
    if (!overnight) inTime = hhmm >= rule.from && hhmm <= rule.until;
    else if (hhmm >= rule.from) inTime = true;
    else if (hhmm <= rule.until) { inTime = true; day = (day + 6) % 7; } // بعد منتصف الليل تتبع يوم البداية
    else inTime = false;
  }
  if (!inTime) return false;
  return rule.days.length === 0 || rule.days.includes(day);
}

/** أول قاعدة سارية تنطبق على التصنيف (الترتيب في القائمة = الأولوية). */
export function findTimePriceRule(
  rules: RestaurantTimePriceRule[], categoryId: string | null | undefined, now: Date = new Date(),
): RestaurantTimePriceRule | null {
  return rules.find((r) => isTimePriceRuleActive(r, now)
    && (r.categoryIds.length === 0 || (!!categoryId && r.categoryIds.includes(categoryId)))) ?? null;
}

export function applyTimePricing(
  basePrice: number, categoryId: string | null | undefined, rules: RestaurantTimePriceRule[], now: Date = new Date(),
): { price: number; rule: RestaurantTimePriceRule | null } {
  const rule = findTimePriceRule(rules, categoryId, now);
  if (!rule) return { price: basePrice, rule: null };
  return { price: round2(basePrice * (1 + rule.adjustPct / 100)), rule };
}
