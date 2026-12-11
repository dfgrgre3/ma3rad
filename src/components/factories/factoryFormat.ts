import { localDateString } from '../../utils/shared/date';

/**
 * دوال تنسيق مشتركة لشاشات المصانع (مركز القيادة، لوحة المصنع، ملف المصنع).
 * توحيد التنسيق يمنع اختلاف عرض الأرقام والتواريخ بين الشاشات.
 */
const nfInt = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 });
const nfDec = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 1 });

export const fmtInt = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(value) ? '—' : nfInt.format(Math.round(value));

export const fmtDec = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(value) ? '—' : nfDec.format(value);

export const fmtPct = (value: number | null | undefined): string =>
  value == null || !Number.isFinite(value) ? '—' : nfDec.format(value) + '%';

/** صيغة قصيرة للتاريخ: يوم/شهر من سلسلة YYYY-MM-DD */
export const shortDate = (value: string | null | undefined): string => {
  if (!value) return '—';
  const raw = value.length > 10 ? value.slice(0, 10) : value;
  const parts = raw.split('-');
  return parts.length === 3 ? parts[2] + '/' + parts[1] : raw;
};

export const clockNow = (): string =>
  new Date().toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' });

/** يحوّل عدد الأيام إلى تاريخ البداية/النهاية لنافذة مخصصة. */
export const dateRangeFromDays = (days: number): { from: string; to: string } => {
  const to = new Date();
  const from = new Date(to);
  from.setDate(from.getDate() - Math.max(1, Math.floor(days)) + 1);
  return { from: localDateString(from), to: localDateString(to) };
};

/** نافذة مخصصة بتاريخ صريح، مع تحقق من الشكل والترتيب. */
export const normalizeDateRange = (
  from: string,
  to: string,
): { from: string; to: string } | null => {
  const dateRe = /^\d{4}-\d{2}-\d{2}$/;
  if (!dateRe.test(from) || !dateRe.test(to)) return null;
  if (from > to) return { from: to, to: from };
  return { from, to };
};

/** ينفّذ دالة بأمان: أي استثناء أو null يصبح قيمة احتياطية. */
export function safe<T>(fn: () => T, fallback: T): T {
  try {
    const value = fn();
    return value == null ? fallback : value;
  } catch {
    return fallback;
  }
}
