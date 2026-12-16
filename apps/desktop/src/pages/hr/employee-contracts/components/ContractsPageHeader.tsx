import React from 'react';
import { PageHeader } from '../../../../components/ui/PageHeader';
import { ActivityGate } from '../../../../components/ui/ActivityGate';
import { Bell, FileSignature, Plus, RefreshCw } from 'lucide-react';
import type { ContractStatus } from '../../../../types/hr/contract';
import type { EmployeeContractsContext } from '../useEmployeeContracts';
import { emptyForm } from '../contractHelpers';

interface Props {
  ctx: EmployeeContractsContext;
}

export const ContractsPageHeader: React.FC<Props> = ({ ctx }) => {
  const { alerts, canManage, employeeFilter, employees, load, newContractLabel, setEmployeeFilter, setForm, setFormMode, setSalaryComponents, setShowAlerts, setShowForm, setStatus, status } = ctx;
  return (
    <>
      {/* ── Header ── */}
      <PageHeader
        icon={<FileSignature className="h-5 w-5" />}
        title="إدارة العقود والمستندات"
        description="عقود الموظفين · التجديدات · الملاحق · الإنهاءات · التسويات النهائية"
        actions={
          <>
            {/* Alert badge */}
            {alerts.length > 0 && (
              <button
                className="relative flex items-center gap-1.5 rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-sm text-warning"
                onClick={() => setShowAlerts((v) => !v)}
              >
                <Bell className="h-4 w-4" />
                تنبيهات
                <span className="absolute -top-1.5 -left-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-danger text-[10px] font-bold text-white">
                  {alerts.length}
                </span>
              </button>
            )}

            {/* Employee filter */}
            {employees.length > 0 && (
              <select
                className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                value={employeeFilter}
                onChange={(e) => setEmployeeFilter(e.target.value)}
              >
                <option value="">كل الموظفين</option>
                {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
              </select>
            )}

            {/* Status filter */}
            <select
              className="rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              value={status}
              onChange={(e) => setStatus(e.target.value as ContractStatus | 'ALL')}
            >
              <option value="ALL">كل الحالات</option>
              <option value="DRAFT">مسودة</option>
              <option value="ACTIVE">نشط</option>
              <option value="TERMINATED">مُنهى</option>
            </select>

            <button className="rounded-lg border border-line bg-surface p-2 text-ink-secondary" onClick={load} title="تحديث">
              <RefreshCw className="h-4 w-4" />
            </button>

            {canManage && (
              <ActivityGate element="new-contract">
                <button
                  className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-medium text-white"
                  onClick={() => { setFormMode('create'); setShowForm((v) => !v); setForm(emptyForm); setSalaryComponents([]); }}
                >
                  <Plus className="h-4 w-4" /> {newContractLabel}
                </button>
              </ActivityGate>
            )}
          </>
        }
      />
    </>
  );
};
