import React from 'react';
import { fmt } from './DailyModalUtils';

interface QuickSaleSummaryProps {
  subtotal: number;
  discount: number;
  tax: number;
  shipping: number;
  total: number;
  paid: number;
  remaining: number;
  labelText: (id: string, fallback: string) => string;
}

export const QuickSaleSummary: React.FC<QuickSaleSummaryProps> = ({
  subtotal,
  discount,
  tax,
  shipping,
  total,
  paid,
  remaining,
  labelText,
}) => (
  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 rounded-xl bg-surface-muted border border-line px-4 py-3 text-center">
    <div>
      <span className="block text-[11px] text-muted">{labelText('qs-subtotal', 'قيمة الأصناف')}</span>
      <span className="text-sm font-black text-ink">{fmt(subtotal)}</span>
    </div>
    <div><span className="block text-[11px] text-muted">الخصم والضريبة والنقل</span><span className="text-sm font-black text-ink">-{fmt(discount)} · +{fmt(tax + shipping)}</span></div>
    <div><span className="block text-[11px] text-muted">الإجمالي</span><span className="text-sm font-black text-ink">{fmt(total)}</span></div>
    <div>
      <span className="block text-[11px] text-muted">المدفوع</span>
      <span className="text-sm font-black text-success">{fmt(paid)}</span>
    </div>
    <div>
      <span className="block text-[11px] text-muted">المتبقي</span>
      <span className="text-sm font-black text-warning">{fmt(remaining)}</span>
    </div>
  </div>
);

export default QuickSaleSummary;
