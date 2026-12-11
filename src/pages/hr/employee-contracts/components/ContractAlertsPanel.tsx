import React from 'react';
import type { EmployeeContractsContext } from '../useEmployeeContracts';

interface Props {
  ctx: EmployeeContractsContext;
}

export const ContractAlertsPanel: React.FC<Props> = ({ ctx }) => {
  const { alerts, setShowAlerts, showAlerts } = ctx;
  return (
    <>
      {showAlerts && alerts.length > 0 && (
        <section className="rounded-2xl border border-warning-border bg-warning-soft p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="font-bold text-warning">التنبيهات ({alerts.length})</h2>
            <button className="text-xs text-muted hover:text-ink" onClick={() => setShowAlerts(false)}>إخفاء</button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {alerts.map((alert) => {
              const Icon = alert.icon;
              return (
                <div
                  key={alert.id}
                  className={`flex items-start gap-2 rounded-lg p-3 text-sm ${
                    alert.type === 'danger'
                      ? 'bg-danger-soft text-danger'
                      : alert.type === 'warning'
                      ? 'bg-warning-soft text-warning'
                      : 'bg-accent-soft text-primary'
                  }`}
                >
                  <Icon className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-semibold">{alert.message}</p>
                    <p className="text-xs opacity-80">{alert.employeeName} · <span className="font-mono">{alert.contractNumber}</span></p>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
    </>
  );
};
