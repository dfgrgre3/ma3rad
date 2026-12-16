import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Edit3, History } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { formatDate, amountLabel } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const MachinesBodySection: React.FC<Props> = ({ ctx }) => {
  const { assets, canManage, load, maintenanceSchedules, openEdit, service, setActiveTab, setError, setForm, setMachineDetailId, setModalOpen, statusBadge, visible, workOrders } = ctx;
    const machines = assets.filter((item) => item.isMachine && !item.archivedAt);
    const rows = machines.filter((item) => visible(`${item.name} ${item.code} ${item.productionLineName || ''} ${item.manufacturer || ''} ${item.model || ''} ${item.serialNumber || ''}`));
    const breakdownsFor = (assetId: string) => workOrders.filter((wo) => wo.assetId === assetId && wo.requestType === 'CORRECTIVE');
    const nextMaintenanceFor = (assetId: string) => maintenanceSchedules
      .filter((ms) => ms.assetId === assetId)
      .sort((a, b) => a.nextDueDate.localeCompare(b.nextDueDate))[0];
    return (
      <DataTable
        ariaLabel="الماكينات"
        rows={rows}
        rowKey={(item) => item.id}
        minWidth={980}
        columns={[
          {
            key: 'machine', header: 'الماكينة',
            render: (item) => (
              <span>
                <span className="font-bold text-ink block">{item.name}</span>
                <span className="text-xs text-muted">{item.code} · {item.locationName}</span>
              </span>
            ),
          },
          { key: 'line', header: 'خط الإنتاج', render: (item) => item.productionLineName || '—' },
          {
            key: 'spec', header: 'الصانع / الموديل / التسلسلي',
            render: (item) => (
              <span className="text-xs">
                {item.manufacturer || '—'}{item.model ? ` · ${item.model}` : ''}
                <span className="block text-muted">{item.serialNumber || 'بدون رقم تسلسلي'}</span>
              </span>
            ),
          },
          {
            key: 'purchase', header: 'الشراء',
            render: (item) => (
              <span className="text-xs">
                {formatDate(item.purchaseDate)}
                {item.supplier ? <span className="block text-muted">{item.supplier}</span> : null}
                {item.purchasePrice ? <span className="block font-bold">{amountLabel(item.purchasePrice)}</span> : null}
              </span>
            ),
          },
          {
            key: 'capacity', header: 'الطاقة / الساعات / الطاقة',
            render: (item) => (
              <span className="text-xs">
                {item.capacityNote || '—'}
                <span className="block text-muted">
                  {[item.allowedHours != null ? `${item.allowedHours} س/يوم` : null, item.energyConsumption != null ? `${item.energyConsumption} ك.و.س` : null].filter(Boolean).join(' · ') || '—'}
                </span>
              </span>
            ),
          },
          { key: 'operator', header: 'مسؤول التشغيل', render: (item) => item.responsibleEmployeeName || item.responsibleName || 'غير محدد' },
          {
            key: 'breakdowns', header: 'الأعطال / الصيانة',
            render: (item) => {
              const breakdowns = breakdownsFor(item.id);
              const next = nextMaintenanceFor(item.id);
              return (
                <span className="text-xs">
                  <span className={breakdowns.length ? 'font-bold text-danger' : 'text-success'}>{breakdowns.length} عطل</span>
                  <span className="block text-muted">{next ? `الصيانة التالية: ${formatDate(next.nextDueDate)}` : 'لا خطة صيانة'}</span>
                </span>
              );
            },
          },
          { key: 'status', header: 'الحالة', render: (item) => statusBadge(item.status) },
          {
            key: 'actions', header: 'إجراءات', align: 'center',
            render: (item) => (
              <div className="flex flex-wrap justify-center gap-1">
                <button onClick={() => setMachineDetailId(item.id)} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="سجل الأعطال والصيانة"><History size={14} /></button>
                {canManage && (
                  <>
                    <button onClick={() => openEdit('machines', item.id)} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="تعديل"><Edit3 size={14} /></button>
                    {item.status !== 'RETIRED' && (
                      <button
                        onClick={async () => { try { await service.setMachineRunState(item.id, item.status !== 'ACTIVE'); load(); } catch (e: any) { setError(e?.message || 'تعذر تغيير حالة الماكينة.'); } }}
                        className={`rounded border px-2 py-1 text-xs ${item.status === 'ACTIVE' ? 'border-line text-ink-secondary hover:bg-surface-muted' : 'border-success text-success hover:bg-success-soft'}`}
                        title={item.status === 'ACTIVE' ? 'إيقاف الماكينة' : 'تشغيل الماكينة'}
                      >{item.status === 'ACTIVE' ? 'إيقاف' : 'تشغيل'}</button>
                    )}
                    <button
                      onClick={() => { setActiveTab('maintenance'); setForm({ locationId: item.locationId, assetId: item.id, requestType: 'CORRECTIVE', title: `عطل في ${item.name}`, priority: 'NORMAL' }); setModalOpen(true); }}
                      className="rounded border border-danger-border px-2 py-1 text-xs text-danger hover:bg-danger-soft" title="إنشاء طلب صيانة / عطل"
                    >طلب صيانة</button>
                  </>
                )}
              </div>
            ),
          },
        ]}
      />
    );
};
