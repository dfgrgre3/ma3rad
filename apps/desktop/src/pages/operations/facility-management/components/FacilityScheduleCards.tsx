import React from 'react';
import type { FacilityContext } from '../useFacilityManagement';
import { formatNumber, formatDate } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const FacilityScheduleCards: React.FC<Props> = ({ ctx }) => {
  const { activeTab, canManage, load, maintenanceSchedules, service, setError, setNotice } = ctx;
  return (
    <>
      {activeTab === 'maintenance' && maintenanceSchedules.length > 0 && <section className="border border-success-border bg-success-soft/50 p-4">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-bold text-ink">جداول الصيانة الوقائية</h2><span className="text-xs text-muted">{formatNumber(maintenanceSchedules.length)} جدول</span></div>
        <div className="grid gap-2 md:grid-cols-2">{maintenanceSchedules.map((schedule) => <article key={schedule.id} className="flex flex-wrap items-center justify-between gap-3 border border-success-border bg-surface p-3"><div><div className="font-bold text-ink">{schedule.title}</div><div className="mt-1 text-xs text-muted">{schedule.locationName}{schedule.assetName ? ` · ${schedule.assetName}` : ''} · كل {formatNumber(schedule.intervalDays)} يوم · التالي {formatDate(schedule.nextDueDate)}</div></div>{canManage && schedule.nextDueDate <= new Date().toISOString().slice(0, 10) && <button onClick={async () => { try { await service.createDueScheduleWorkOrder(schedule.id); setNotice('تم إنشاء أمر الصيانة الوقائية المستحق.'); load(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'تعذر إنشاء أمر الصيانة.'); } }} className="border border-success px-3 py-1.5 text-xs font-bold text-success hover:bg-success-soft">إنشاء أمر مستحق</button>}</article>)}</div>
      </section>}
    </>
  );
};
