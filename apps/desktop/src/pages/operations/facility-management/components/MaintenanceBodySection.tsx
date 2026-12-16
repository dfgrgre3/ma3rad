import React from 'react';
import { Archive, History, RotateCcw } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { typeLabels, formatDate, amountLabel } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const MaintenanceBodySection: React.FC<Props> = ({ ctx }) => {
  const { canManage, load, loadWoDetail, service, setWoDetailId, statusBadge, visible, workOrders } = ctx;
    const rows = workOrders.filter((item) => visible(`${item.workOrderNumber} ${item.title} ${item.locationName} ${item.assetName || ''} ${item.vendorName || ''}`));
    return (
      <div className="divide-y divide-line-strong">
        {rows.map((item) => (
          <article key={item.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(130px,.7fr)_minmax(130px,.7fr)_minmax(130px,.8fr)_minmax(170px,auto)] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-muted">{item.workOrderNumber}</span>{statusBadge(item.status)}
                <span className="text-xs text-muted">{typeLabels[item.requestType]}</span>
              </div>
              <h3 className="mt-1 font-bold text-ink">{item.title}</h3>
              <p className="mt-1 text-xs text-muted">{item.locationName}{item.assetName ? ` · ${item.assetName}` : ''}</p>
              {item.description && <p className="mt-1 text-sm text-ink-secondary">{item.description}</p>}
              <div className="mt-2 flex flex-wrap gap-2 text-xs text-muted">
                <span>طلب من: {item.requesterName}</span>
                {item.assignedTo && <span>الفني: {item.assigneeName}</span>}
                <span>ساعات العمل: {item.workHours}</span>
                <span>وقت الاستجابة: {item.responseTimeMinutes} د</span>
                <span>وقت الحل: {item.resolutionTimeMinutes} د</span>
                {item.slaTargetMinutes && <span className={item.slaMet ? 'text-success' : 'text-danger'}>التزام SLA: {item.slaMet ? 'نعم' : 'لا'}</span>}
              </div>
            </div>
            <div className="text-sm">
              <div className="text-xs text-muted">التكلفة الإجمالية</div>
              <div className="font-bold">{amountLabel(Number(item.laborCost) + Number(item.partsCost) + Number(item.serviceCost))}</div>
            </div>
            <div className="text-sm">
              <div className="text-xs text-muted">الموعد</div>
              <div>{formatDate(item.scheduledDate)}</div>
            </div>
            <div className="text-sm">
              <div className="text-xs text-muted">تاريخ الإكمال</div>
              <div>{formatDate(item.completedDate)}</div>
            </div>
            <div className="flex flex-wrap gap-1 justify-end lg:justify-start">
              {canManage && !['COMPLETED', 'CANCELLED'].includes(item.status) && (
                <>
                  <button onClick={async () => { await service.approveWorkOrder(item.id); load(); }} className="rounded border border-accent-border px-2 py-1 text-xs font-bold text-primary hover:bg-accent-soft" disabled={item.status !== 'OPEN'} title="اعتماد">{item.status === 'OPEN' ? 'اعتماد' : '—'}</button>
                  <button onClick={() => { setWoDetailId(item.id); loadWoDetail(item.id); }} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="تفاصيل الدورة"><History size={14} /></button>
                  <button onClick={async () => { await service.startWorkOrder(item.id); load(); }} className="rounded border border-accent-border px-2 py-1 text-xs font-bold text-primary hover:bg-accent-soft" disabled={item.status !== 'APPROVED'} title="بدء التنفيذ">بدء</button>
                  <button onClick={() => { setWoDetailId(item.id); loadWoDetail(item.id); }} className="rounded border border-success-border px-2 py-1 text-xs font-bold text-success hover:bg-success-soft" disabled={item.status !== 'IN_PROGRESS'} title="إكمال مع فحص جودة">إكمال</button>
                </>
              )}
              {canManage && item.status === 'COMPLETED' && (
                <button onClick={() => { setWoDetailId(item.id); loadWoDetail(item.id); }} className="rounded border border-danger-border px-2 py-1 text-xs font-bold text-danger hover:bg-danger-soft" title="إعادة فتح"><RotateCcw size={14} /></button>
              )}
              {canManage && !item.archivedAt && (
                <button onClick={async () => { await service.archiveAsset(item.id); load(); }} className="rounded border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-muted" title="أرشفة"><Archive size={14} /></button>
              )}
            </div>
          </article>
        ))}
      </div>
    );
};
