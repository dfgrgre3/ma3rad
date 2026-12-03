import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Factory, PackageCheck, FileText, Wrench } from 'lucide-react';
import type { OperationalMilestone } from '../../../../services/domains/finance/FinancialCalendarEventsService';
import { fullDate } from './constants';

const KIND_META: Record<OperationalMilestone['kind'], { label: string; Icon: React.ElementType; cls: string }> = {
  PRODUCTION: { label: 'تسليم إنتاج', Icon: Factory, cls: 'bg-accent-soft text-primary border-accent-border' },
  MAINTENANCE: { label: 'صيانة', Icon: Wrench, cls: 'bg-warning-soft text-warning border-warning-border' },
  SUPPLY: { label: 'توريد', Icon: PackageCheck, cls: 'bg-success-soft text-success border-success-border' },
  QUOTATION: { label: 'عرض سعر', Icon: FileText, cls: 'bg-surface-sunken text-ink-secondary border-line' },
};

/**
 * Operational dates behind the cash calendar (production deadlines, maintenance,
 * supplier deliveries, quotation expiries) — only the ones the activity runs.
 */
export const OperationalMilestones: React.FC<{ items: OperationalMilestone[]; title: string }> = ({ items, title }) => {
  const navigate = useNavigate();
  if (items.length === 0) return null;
  return (
    <section className="rounded-2xl border border-line bg-surface">
      <header className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-xs font-extrabold text-ink">{title}</h2>
        <span className="text-[11px] text-muted">{items.length} موعد في الفترة المعروضة</span>
      </header>
      <div className="max-h-72 divide-y divide-line overflow-auto">
        {items.map((m) => {
          const meta = KIND_META[m.kind];
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => navigate(m.link)}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-right transition hover:bg-surface-muted"
            >
              <span className={`inline-flex shrink-0 items-center gap-1 rounded border px-2 py-0.5 text-[10px] font-bold ${meta.cls}`}>
                <meta.Icon className="h-3.5 w-3.5" /> {meta.label}
              </span>
              <span className="min-w-0 flex-1">
                <span className={`block truncate text-sm font-bold ${m.overdue ? 'text-danger' : 'text-ink'}`}>{m.title}</span>
                <span className="block truncate text-[11px] text-muted">{m.subtitle}</span>
              </span>
              <span className={`shrink-0 text-[11px] ${m.overdue ? 'font-bold text-danger' : 'text-muted'}`}>
                {fullDate(m.date)}{m.overdue ? ' · متأخر' : ''}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
};
