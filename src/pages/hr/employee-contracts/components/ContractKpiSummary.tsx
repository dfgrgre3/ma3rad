import React from 'react';
import type { EmployeeContractsContext } from '../useEmployeeContracts';

interface Props {
  ctx: EmployeeContractsContext;
}

export const ContractKpiSummary: React.FC<Props> = ({ ctx }) => {
  const { summary } = ctx;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          { label: 'عقود نشطة', value: summary.active, tone: 'border-success-border bg-success-soft text-success' },
          { label: 'قاربت الانتهاء', value: summary.expiring, tone: 'border-warning-border bg-warning-soft text-warning' },
          { label: 'منتهية', value: summary.expired, tone: 'border-danger-border bg-danger-soft text-danger' },
          { label: 'مسودات', value: summary.draft, tone: 'border-line bg-surface-sunken text-ink-secondary' },
        ].map((card) => (
          <div key={card.label} className={`rounded-xl border p-4 ${card.tone}`}>
            <p className="text-xs font-bold opacity-70">{card.label}</p>
            <p className="mt-1 text-3xl font-black">{card.value}</p>
          </div>
        ))}
      </div>
    </>
  );
};
