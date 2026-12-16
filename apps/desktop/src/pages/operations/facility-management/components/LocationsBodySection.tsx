import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Edit3, Archive, Store } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { typeLabels, formatDate } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const LocationsBodySection: React.FC<Props> = ({ ctx }) => {
  const { canManage, load, locations, openEdit, service, statusBadge, visible } = ctx;
    const rows = locations.filter((item) => visible(`${item.name} ${item.code || ''} ${item.branchName}`));
    return (
      <DataTable
                ariaLabel="المواقع"
                rows={rows}
                rowKey={(item) => item.id}
                minWidth={720}
                columns={[
                  {
                    key: 'location', header: 'الموقع',
                    render: (item) => (
                      <span>
                        <span className={`font-bold text-ink block ${item.archivedAt ? 'opacity-60' : ''}`}>{item.name}</span>
                        <span className="text-xs text-muted">{item.code || 'بدون رمز'}</span>
                        {item.archivedAt && <span className="text-xs text-danger block">مؤرشف منذ {formatDate(item.archivedAt)}</span>}
                      </span>
                    ),
                  },
                  { key: 'type', header: 'التصنيف', render: (item) => typeLabels[item.locationType] || item.locationType },
                  { key: 'branch', header: 'الفرع', render: (item) => item.branchName },
                  { key: 'manager', header: 'المسؤول', render: (item) => item.managerName || 'غير محدد' },
                  { key: 'status', header: 'الحالة', render: (item) => item.archivedAt ? statusBadge('RETIRED') : statusBadge('ACTIVE') },
                  {
                    key: 'actions', header: 'إجراءات', align: 'center',
                    render: (item) => canManage ? (
                      <div className="flex flex-wrap justify-center gap-1">
                        <button onClick={() => openEdit('locations', item.id)} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="تعديل"><Edit3 size={14} /></button>
                        {item.archivedAt ? (
                          <button onClick={async () => { await service.restoreLocation(item.id); load(); }} className="rounded border border-success-border px-2 py-1 text-xs text-success hover:bg-success-soft" title="استعادة"><Store size={14} /></button>
                        ) : (
                          <button onClick={async () => { await service.archiveLocation(item.id); load(); }} className="rounded border border-danger-border px-2 py-1 text-xs text-danger hover:bg-danger-soft" title="أرشفة"><Archive size={14} /></button>
                        )}
                      </div>
                    ) : null,
                  },
                ]}
              />

    );
};
