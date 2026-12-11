import React from 'react';
import { useEmployeeContracts } from './useEmployeeContracts';
import { ContractsPageHeader } from './components/ContractsPageHeader';
import { ContractAlertsPanel } from './components/ContractAlertsPanel';
import { ContractKpiSummary } from './components/ContractKpiSummary';
import { ContractsTable } from './components/ContractsTable';
import { ContractSettlementsSection } from './components/ContractSettlementsSection';
import { ContractModals } from './components/ContractModals';
import { ContractForm } from './components/ContractForm';

export const EmployeeContractsPage: React.FC = () => {
  const ctx = useEmployeeContracts();
  const { showForm, canManage, formMode, form, setForm, salaryComponents, setSalaryComponents, employees, saving, submit, setShowForm } = ctx;

  return (
    <div className="space-y-5" dir="rtl">
      <ContractsPageHeader ctx={ctx} />
      <ContractAlertsPanel ctx={ctx} />
      <ContractKpiSummary ctx={ctx} />

      {showForm && canManage && (
        <ContractForm
          mode={formMode}
          form={form}
          setForm={setForm}
          salaryComponents={salaryComponents}
          setSalaryComponents={setSalaryComponents}
          employees={employees}
          saving={saving}
          onSubmit={submit}
          onCancel={() => setShowForm(false)}
        />
      )}

      <ContractsTable ctx={ctx} />
      <ContractSettlementsSection ctx={ctx} />
      <ContractModals ctx={ctx} />
    </div>
  );
};
