import React from 'react';
import { X } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { formatNumber, formatDate, amountLabel } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const FacilityMachineModal: React.FC<Props> = ({ ctx }) => {
  const { assets, canManage, machineDetailId, maintenanceSchedules, setActiveTab, setForm, setMachineDetailId, setModalOpen, statusBadge, workOrders } = ctx;
  return (
    <>
      {/* --- MODAL: MACHINE DETAIL (breakdowns / maintenance / spare parts) --- */}
      {machineDetailId && (() => {
        const machine = assets.find((i) => i.id === machineDetailId);
        if (!machine) return null;
        const relatedOrders = workOrders.filter((wo) => wo.assetId === machine.id);
        const breakdowns = relatedOrders.filter((wo) => wo.requestType === 'CORRECTIVE');
        const schedules = maintenanceSchedules.filter((ms) => ms.assetId === machine.id);
        const sparePartOrders = relatedOrders.filter((wo) => wo.partsCost > 0 || wo.inventoryTransactionId);
        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setMachineDetailId(null); }}>
            <section role="dialog" aria-modal="true" aria-labelledby="machine-detail-title" className="max-h-[92vh] w-full max-w-4xl overflow-y-auto border border-line bg-surface shadow-2xl">
              <div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4">
                <div>
                  <p className="text-xs font-bold text-success">بطاقة ماكينة</p>
                  <h2 id="machine-detail-title" className="mt-1 text-lg font-black text-ink">{machine.name} <span className="text-sm font-normal text-muted">({machine.code})</span></h2>
                </div>
                <button onClick={() => setMachineDetailId(null)} aria-label="إغلاق" className="flex h-9 w-9 items-center justify-center border border-line text-muted hover:bg-surface-muted"><X size={18} /></button>
              </div>
              <div className="space-y-5 p-5">
                <div className="grid gap-3 sm:grid-cols-4">
                  <div className="border border-line p-3"><div className="text-xs text-muted">خط الإنتاج</div><div className="font-bold text-ink">{machine.productionLineName || '—'}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">الصانع / الموديل</div><div className="font-bold text-ink">{machine.manufacturer || '—'}{machine.model ? ` · ${machine.model}` : ''}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">الرقم التسلسلي</div><div className="font-bold text-ink">{machine.serialNumber || '—'}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">الحالة</div><div>{statusBadge(machine.status)}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">الطاقة الإنتاجية</div><div className="font-bold text-ink">{machine.capacityNote || '—'}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">الساعات المسموحة</div><div className="font-bold text-ink">{machine.allowedHours != null ? `${machine.allowedHours} ساعة/يوم` : '—'}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">استهلاك الطاقة</div><div className="font-bold text-ink">{machine.energyConsumption != null ? `${machine.energyConsumption} ك.و.س` : '—'}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">حساس / وحدة تحكم</div><div className="font-bold text-ink">{machine.controllerRef || 'غير مرتبطة'}</div></div>
                  <div className="border border-line p-3"><div className="text-xs text-muted">مسؤول التشغيل</div><div className="font-bold text-ink">{machine.responsibleEmployeeName || machine.responsibleName || '—'}</div></div>
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-bold text-ink">الأداء</h3>
                  {(() => {
                    const done = breakdowns.filter((wo) => wo.status === 'COMPLETED');
                    const downMin = breakdowns.reduce((sum, wo) => sum + Number(wo.resolutionTimeMinutes || 0), 0);
                    const avgFix = done.length ? Math.round(done.reduce((sum, wo) => sum + Number(wo.resolutionTimeMinutes || 0), 0) / done.length) : 0;
                    const cost = relatedOrders.reduce((sum, wo) => sum + Number(wo.laborCost || 0) + Number(wo.partsCost || 0) + Number(wo.serviceCost || 0), 0);
                    return (
                      <div className="grid gap-3 sm:grid-cols-4">
                        <div className="border border-line p-3"><div className="text-xs text-muted">عدد الأعطال</div><div className="font-bold text-ink">{breakdowns.length}</div></div>
                        <div className="border border-line p-3"><div className="text-xs text-muted">زمن التوقف (ساعة)</div><div className="font-bold text-ink">{(downMin / 60).toFixed(1)}</div></div>
                        <div className="border border-line p-3"><div className="text-xs text-muted">متوسط زمن الإصلاح (دقيقة)</div><div className="font-bold text-ink">{avgFix}</div></div>
                        <div className="border border-line p-3"><div className="text-xs text-muted">تكلفة الصيانة</div><div className="font-bold text-ink">{amountLabel(cost)}</div></div>
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-bold text-ink">سجل الأعطال <span className="text-xs font-normal text-muted">({breakdowns.length})</span></h3>
                  {breakdowns.length === 0 ? <p className="text-xs text-muted">لا توجد أعطال مسجلة.</p> : (
                    <div className="divide-y divide-line border border-line">
                      {breakdowns.map((wo) => (
                        <div key={wo.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="font-mono text-muted">{wo.workOrderNumber}</span>
                          <span className="flex-1 font-bold text-ink">{wo.title}</span>
                          {statusBadge(wo.status)}
                          <span className="text-muted">{formatDate(wo.completedDate || wo.scheduledDate)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-bold text-ink">خطة الصيانة <span className="text-xs font-normal text-muted">({schedules.length})</span></h3>
                  {schedules.length === 0 ? <p className="text-xs text-muted">لا توجد جداول صيانة مرتبطة.</p> : (
                    <div className="divide-y divide-line border border-line">
                      {schedules.map((ms) => (
                        <div key={ms.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="font-bold text-ink">{ms.title}</span>
                          <span className="text-muted">كل {formatNumber(ms.intervalDays)} يوم</span>
                          <span className={ms.nextDueDate <= new Date().toISOString().slice(0, 10) ? 'font-bold text-danger' : 'text-muted'}>التالي: {formatDate(ms.nextDueDate)}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="mb-2 text-sm font-bold text-ink">قطع الغيار المصروفة <span className="text-xs font-normal text-muted">({sparePartOrders.length})</span></h3>
                  {sparePartOrders.length === 0 ? <p className="text-xs text-muted">لا توجد حركات قطع غيار مرتبطة.</p> : (
                    <div className="divide-y divide-line border border-line">
                      {sparePartOrders.map((wo) => (
                        <div key={wo.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-xs">
                          <span className="font-mono text-muted">{wo.workOrderNumber}</span>
                          <span className="flex-1 text-ink-secondary">{wo.title}</span>
                          {wo.stockTransactionNumber && <span className="text-muted">حركة: {wo.stockTransactionNumber}</span>}
                          {wo.partsCost > 0 && <span className="font-bold text-ink">{amountLabel(wo.partsCost)}</span>}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex justify-end gap-2">
                  {canManage && (
                    <button
                      onClick={() => { setMachineDetailId(null); setActiveTab('maintenance'); setForm({ locationId: machine.locationId, assetId: machine.id, requestType: 'CORRECTIVE', title: `عطل في ${machine.name}`, priority: 'NORMAL' }); setModalOpen(true); }}
                      className="rounded bg-success px-4 py-2 text-sm font-bold text-white hover:bg-success"
                    >إنشاء طلب صيانة</button>
                  )}
                  <button onClick={() => setMachineDetailId(null)} className="rounded border border-line px-4 py-2 text-sm text-ink-secondary hover:bg-surface-muted">إغلاق</button>
                </div>
              </div>
            </section>
          </div>
        );
      })()}
    </>
  );
};
