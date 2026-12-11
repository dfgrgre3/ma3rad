import React from 'react';
import { ItemGate } from '../itemGate';
import { KpiCardProps } from '../dashboardHelpers';
import { DeltaBadge } from './DeltaBadge';

export const KpiCard: React.FC<KpiCardProps & { id: string }> = ({ id, label, value, icon, tone = 'default', delta, hint, onOpen }) => (
  <ItemGate id={id}><button
    type="button"
    onClick={onOpen}
    className="erp-stat erp-stat--default block w-full cursor-pointer text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
  >
    <div className="erp-stat__label">
      <span className="erp-stat__icon" aria-hidden="true">{icon}</span>
      <span>{label}</span>
    </div>
    <p className={`erp-stat__value ${tone === 'danger' ? 'text-danger' : tone === 'warning' ? 'text-warning' : tone === 'success' ? 'text-success' : ''}`}>{value}</p>
    <p className="erp-stat__hint flex flex-wrap items-center gap-x-2">
      {delta !== undefined ? <DeltaBadge pct={delta} /> : hint ? <span>{hint}</span> : null}
      {onOpen && <span className="font-bold text-[var(--win-accent)]">عرض التفاصيل</span>}
    </p>
  </button></ItemGate>
);
