import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Edit3 } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { typeLabels, formatDate, amountLabel } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const ContractsBodySection: React.FC<Props> = ({ ctx }) => {
  const { canManage, contracts, openEdit, statusBadge, visible } = ctx;
    const rows = contracts.filter((item) => visible(`${item.contractNumber} ${item.title} ${item.vendorName} ${item.locationName}`));
    return (
      <DataTable
                ariaLabel="العقود"
                rows={rows}
                rowKey={(item) => item.id}
                minWidth={800}
                columns={[
                  { key: 'contract', header: 'العقد', render: (item) => <span><span className="font-bold text-ink block">{item.title}</span><span className="text-xs text-muted">{item.contractNumber}</span></span> },
                  { key: 'type', header: 'النوع والموقع', render: (item) => <span>{typeLabels[item.contractType]}<span className="block text-xs text-muted">{item.locationName}</span></span> },
                  { key: 'vendor', header: 'المورد', render: (item) => item.vendorName },
                  { key: 'ends', header: 'الانتهاء', render: (item) => formatDate(item.endsAt) },
                  { key: 'next', header: 'الدفعة التالية', render: (item) => formatDate(item.nextPaymentDate) },
                  { key: 'amount', header: 'قيمة الدفعة', render: (item) => <span className="font-bold">{amountLabel(item.paymentAmount)} <span className="font-normal text-muted">/ {typeLabels[item.paymentCycle] || item.paymentCycle}</span></span> },
                  { key: 'status', header: 'الحالة', render: (item) => statusBadge(item.status) },
                  { key: 'actions', header: 'إجراءات', align: 'center', render: (item) => canManage ? <button onClick={() => openEdit('contracts', item.id)} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="تعديل"><Edit3 size={14} /></button> : null },
                ]}
              />

    );
};
