import React from 'react';
import { Check } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { typeLabels, formatDate } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const SafetyBodySection: React.FC<Props> = ({ ctx }) => {
  const { canManage, load, safetyRecords, service, statusBadge, visible } = ctx;
    const rows = safetyRecords.filter((item) => visible(`${item.title} ${item.locationName} ${item.assetName || ''} ${item.checklistName || ''} ${item.observations || ''}`));
    return (
      <div className="divide-y divide-line-strong">
        {rows.map((item) => (
          <article key={item.id} className="grid gap-3 px-4 py-4 lg:grid-cols-[minmax(0,1.4fr)_minmax(140px,.7fr)_minmax(130px,.7fr)_minmax(140px,.8fr)_auto] lg:items-center">
            <div>
              <div className="flex flex-wrap items-center gap-2">{statusBadge(item.result)}<span className="text-xs text-muted">{typeLabels[item.recordType]}{item.riskLevel ? ` · خطورة ${typeLabels[item.riskLevel] || item.riskLevel}` : ''}</span></div>
              <h3 className="mt-1 font-bold text-ink">{item.title}</h3>
              <p className="mt-1 text-xs text-muted">{item.locationName}{item.assetName ? ` · ${item.assetName}` : ''}{item.checklistName ? ` · ${item.checklistName}` : ''}</p>
              {item.observations && <p className="mt-1 text-sm text-ink-secondary">{item.observations}</p>}
            </div>
            <div className="text-sm"><div className="text-xs text-muted">الإجراء التصحيحي</div><div>{item.correctiveAction || 'لا يوجد'}</div></div>
            <div className="text-sm"><div className="text-xs text-muted">موعد المتابعة</div><div>{formatDate(item.dueDate)}</div></div>
            <div className="text-sm"><div className="text-xs text-muted">مسجل بواسطة</div><div>{item.recorderName}</div></div>
            {canManage && item.result !== 'CLOSED' && <button onClick={async () => { await service.closeSafetyRecord(item.id); load(); }} className="inline-flex items-center gap-1 rounded border border-success-border px-2.5 py-1.5 text-xs font-bold text-success hover:bg-success-soft"><Check size={14} /> إغلاق</button>}
          </article>
        ))}
      </div>
    );
};
