import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Edit3, Trash2, Archive, Store } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { formatDate } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const AssetsBodySection: React.FC<Props> = ({ ctx }) => {
  const { assets, canManage, load, openEdit, service, statusBadge, visible } = ctx;
    const rows = assets.filter((item) => visible(`${item.name} ${item.code} ${item.locationName} ${item.serialNumber || ''}`));
    return (
      <DataTable
                ariaLabel="الأصول"
                rows={rows}
                rowKey={(item) => item.id}
                minWidth={860}
                columns={[
                  {
                    key: 'asset', header: 'الأصل',
                    render: (item) => (
                      <span>
                        <span className={`font-bold text-ink block ${item.archivedAt ? 'opacity-60' : ''}`}>{item.name}</span>
                        <span className="text-xs text-muted">{item.code}</span>
                        {item.archivedAt && <span className="text-xs text-danger block">مؤرشف منذ {formatDate(item.archivedAt)}</span>}
                      </span>
                    ),
                  },
                  { key: 'location', header: 'الموقع', render: (item) => item.locationName },
                  { key: 'category', header: 'الفئة / الرقم التسلسلي', render: (item) => <span>{item.category}<span className="block text-xs text-muted">{item.serialNumber || '—'}</span></span> },
                  { key: 'responsible', header: 'المسؤول (موظف)', render: (item) => item.responsibleName || 'غير محدد' },
                  { key: 'warranty', header: 'الضمان', render: (item) => formatDate(item.warrantyExpiresAt) },
                  { key: 'status', header: 'الحالة', render: (item) => statusBadge(item.status) },
                  {
                    key: 'actions', header: 'إجراءات', align: 'center',
                    render: (item) => canManage ? (
                      <div className="flex flex-wrap justify-center gap-1">
                        <button onClick={() => openEdit('assets', item.id)} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="تعديل"><Edit3 size={14} /></button>
                        {item.status === 'RETIRED' ? (
                          <button onClick={async () => { await service.restoreAsset(item.id); load(); }} className="rounded border border-success-border px-2 py-1 text-xs text-success hover:bg-success-soft" title="استعادة"><Store size={14} /></button>
                        ) : (
                          <>
                            <button onClick={async () => { await service.archiveAsset(item.id); load(); }} className="rounded border border-danger-border px-2 py-1 text-xs text-danger hover:bg-danger-soft" title="أرشفة"><Archive size={14} /></button>
                            <button onClick={async () => { await service.retireAsset(item.id); load(); }} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="استبعاد"><Trash2 size={14} /></button>
                          </>
                        )}
                      </div>
                    ) : null,
                  },
                ]}
              />

    );
};
