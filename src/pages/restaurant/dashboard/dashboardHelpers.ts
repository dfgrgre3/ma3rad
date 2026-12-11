import React from 'react';
import type { RestaurantTable } from '../../../services/domains/restaurant/types';
import { addLocalDays, localDateString } from '../../../utils/shared/date';

export const STATUS_LABEL: Record<string, string> = {
  OPEN: 'مفتوح', BILLED: 'مفوتر', CANCELLED: 'ملغى',
};

export const SERVICE_MODE_LABEL: Record<string, string> = {
  DINE_IN: 'صالة', TAKEAWAY: 'سفري', DELIVERY: 'توصيل', COUNTER: 'كاونتر',
};

export const PAYMENT_LABEL: Record<string, string> = {
  CASH: 'نقدي', CARD: 'بطاقة', BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك',
  WALLET: 'محفظة', INSTALMENT: 'أقساط', MIXED: 'مختلط', CREDIT: 'آجل',
};

export const PAYMENT_STATUS_LABEL: Record<string, string> = {
  PAID: 'مدفوعة', PARTIAL: 'جزئية', UNPAID: 'غير مدفوعة', OVERDUE: 'متأخرة',
};

export const PIE_COLORS = ['#0ea5e9', '#f59e0b', '#10b981', '#ef4444', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316'];

export const fmt = (n: number | null | undefined) =>
  (n ?? 0).toLocaleString('ar-EG', { maximumFractionDigits: 2 });

export const fmtDate = (d?: string | null) => (d ? String(d).slice(0, 10) : '—');

export const tableTone = (t: RestaurantTable): string => {
  if (t.billRequested) return 'bg-warning-soft border-warning-border text-warning';
  if (t.occupied) return 'bg-success-soft border-success-border text-success';
  if (t.needsCleaning) return 'bg-danger-soft border-danger-border text-danger';
  return 'bg-surface border-border text-ink-secondary';
};

export type PeriodKey = 'today' | 'yesterday' | 'last7' | 'week' | 'last30' | 'month' | 'custom';

export const PERIOD_LABEL: Record<PeriodKey, string> = {
  today: 'اليوم', yesterday: 'أمس', last7: 'آخر 7 أيام', week: 'هذا الأسبوع',
  last30: 'آخر 30 يومًا', month: 'هذا الشهر', custom: 'فترة مخصصة',
};

export const periodRange = (period: PeriodKey, customFrom: string, customTo: string) => {
  const today = new Date();
  if (period === 'today') {
    const d = localDateString(today);
    return { from: d, to: d };
  }
  if (period === 'yesterday') {
    const d = localDateString(addLocalDays(today, -1));
    return { from: d, to: d };
  }
  if (period === 'last7') {
    return { from: localDateString(addLocalDays(today, -6)), to: localDateString(today) };
  }
  if (period === 'last30') {
    return { from: localDateString(addLocalDays(today, -29)), to: localDateString(today) };
  }
  if (period === 'week') {
    const daysSinceSaturday = (today.getDay() + 1) % 7;
    return { from: localDateString(addLocalDays(today, -daysSinceSaturday)), to: localDateString(today) };
  }
  if (period === 'month') {
    return {
      from: localDateString(new Date(today.getFullYear(), today.getMonth(), 1)),
      to: localDateString(today),
    };
  }
  return { from: customFrom || undefined, to: customTo || undefined };
};

export const previousRange = (from?: string, to?: string) => {
  if (!from || !to) return null;
  const start = new Date(`${from}T00:00:00`);
  const end = new Date(`${to}T00:00:00`);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (!Number.isFinite(days) || days < 1) return null;
  const prevEnd = addLocalDays(start, -1);
  return { from: localDateString(addLocalDays(prevEnd, -(days - 1))), to: localDateString(prevEnd) };
};

export type ChartType = 'area' | 'bar' | 'line';

export const CHART_TYPE_LABEL: Record<ChartType, string> = { area: 'مساحة', bar: 'أعمدة', line: 'خط' };

export const ChartTooltipStyle = {
  backgroundColor: 'var(--cerami-tooltip-surface)',
  borderColor: 'var(--cerami-tooltip-border)',
  color: 'var(--cerami-text)',
  borderRadius: '6px',
  fontSize: '11px',
  padding: '4px 8px',
};

export const readLanDevices = async () => {
  const info = await window.ceramisys?.lanHost?.getInfo?.();
  if (!info || !info.running) return null;
  return info.devices.filter((d) => !d.revoked);
};

export const safe = <T,>(fn: () => T): { value: T | null; error: string | null } => {
  try { return { value: fn(), error: null }; }
  catch (e) { return { value: null, error: e instanceof Error ? e.message : String(e) }; }
};

export interface KpiCardProps {
  label: string;
  value: React.ReactNode;
  icon: React.ReactNode;
  tone?: 'default' | 'success' | 'danger' | 'warning';
  delta?: number | null;
  hint?: string;
  onOpen?: () => void;
}
