import React, { useState } from 'react';
import { X, Trash2 } from 'lucide-react';
import type { FacilityContext } from '../useFacilityManagement';
import { typeLabels, formatDate, amountLabel } from '../facilityHelpers';

interface Props {
  ctx: FacilityContext;
}

export const FacilityWorkOrderModal: React.FC<Props> = ({ ctx }) => {
  const { canManage, load, loadWoDetail, service, setWoAttachments, setWoDetailId, setWoHistory, statusBadge, woAttachments, woDetailId, woHistory, workOrders } = ctx;
  const [attachmentBusy, setAttachmentBusy] = useState(false);
  const [attachmentError, setAttachmentError] = useState('');

  const addWorkOrderAttachment = async (workOrderId: string) => {
    setAttachmentError('');
    const importer = window.ceramisys?.documents?.importFile;
    if (!importer) { setAttachmentError('رفع الملفات غير متاح في هذه البيئة.'); return; }
    setAttachmentBusy(true);
    try {
      const file = await importer();
      if (!file?.ok) {
        if (file?.error) throw new Error(file.error);
        return;
      }
      if (!file.storageName || !file.fileName) throw new Error('لم يتم اختيار الملف بشكل صحيح.');
      await service.addWorkOrderAttachment({
        workOrderId,
        fileName: file.fileName,
        mimeType: file.mimeType ?? null,
        fileSize: file.fileSize ?? null,
        storagePath: file.storageName,
      });
      loadWoDetail(workOrderId);
      load();
    } catch (cause) {
      setAttachmentError(cause instanceof Error ? cause.message : 'تعذر إضافة المرفق.');
    } finally {
      setAttachmentBusy(false);
    }
  };

  const openWorkOrderAttachment = async (storagePath: string) => {
    setAttachmentError('');
    const opener = window.ceramisys?.documents?.openFile;
    if (!opener) { setAttachmentError('فتح الملفات غير متاح في هذه البيئة.'); return; }
    const result = await opener(storagePath);
    if (!result?.ok) setAttachmentError(result?.error || 'تعذر فتح الملف.');
  };

  return (
    <>
      {/* --- MODAL: WORK ORDER DETAIL / LIFECYCLE --- */}
      {woDetailId && <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) { setWoDetailId(null); setWoAttachments([]); setWoHistory([]); } }}><section role="dialog" aria-modal="true" aria-labelledby="wo-detail-title" className="max-h-[92vh] w-full max-w-4xl overflow-y-auto border border-line bg-surface shadow-2xl"><div className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4"><div><p className="text-xs font-bold text-success">أمر عمل - تفاصيل ودورة الحياة</p><h2 id="wo-detail-title" className="mt-1 text-lg font-black text-ink">تفاصيل الأمر</h2></div><button onClick={() => { setWoDetailId(null); setWoAttachments([]); setWoHistory([]); }} aria-label="إغلاق" className="flex h-9 w-9 items-center justify-center border border-line text-muted hover:bg-surface-muted"><X size={18} /></button></div><div className="p-6">
        {(() => {
          const item = workOrders.find((i) => i.id === woDetailId);
          if (!item) return <div className="text-sm text-muted">جاري التحميل...</div>;
          return (
            <div className="space-y-6">
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">رقم الأمر</div><div className="font-mono font-bold text-ink">{item.workOrderNumber}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">الحالة</div><div className="font-bold">{statusBadge(item.status)}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">النوع</div><div className="font-bold text-ink">{typeLabels[item.requestType]}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">الأولوية</div><div className="font-bold text-ink">{item.priority}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">الموقع</div><div className="font-bold text-ink">{item.locationName}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">الأصل</div><div className="font-bold text-ink">{item.assetName || 'غير محدد'}</div></div>
              </div>
              <div className="border border-line p-4 rounded">
                <div className="text-xs font-bold text-ink mb-2">الوصف</div>
                <div className="text-ink-secondary">{item.description || '—'}</div>
              </div>
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">تكلفة العمالة</div><div className="font-bold text-ink">{amountLabel(item.laborCost)}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">تكلفة قطع الغيار</div><div className="font-bold text-ink">{amountLabel(item.partsCost)}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">تكلفة الخدمات</div><div className="font-bold text-ink">{amountLabel(item.serviceCost)}</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">المجموع</div><div className="font-bold text-success">{amountLabel(Number(item.laborCost) + Number(item.partsCost) + Number(item.serviceCost))}</div></div>
              </div>
              <div className="grid gap-4 sm:grid-cols-4">
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">ساعات العمل المسجلة</div><div className="font-bold text-ink">{item.workHours} ساعة</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">وقت الاستجابة</div><div className="font-bold text-ink">{item.responseTimeMinutes} دقيقة</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">وقت الحل</div><div className="font-bold text-ink">{item.resolutionTimeMinutes} دقيقة</div></div>
                <div className="border border-line p-4 rounded"><div className="text-xs text-muted">هدف SLA</div><div className={`font-bold text-ink ${item.slaTargetMinutes ? (item.slaMet ? 'text-success' : 'text-danger') : 'text-muted'}`}>{item.slaTargetMinutes ? `${item.slaTargetMinutes} دقيقة - الالتزام: ${item.slaMet ? 'نعم' : 'لا'}` : 'غير محدد'}</div></div>
              </div>
              <div className="border border-line p-4 rounded">
                <div className="flex items-center justify-between mb-2"><div className="text-xs font-bold text-ink">الفني المسؤول</div>{item.assigneeName ? <span className="text-sm text-ink-secondary">{item.assigneeName}</span> : <span className="text-sm text-muted">غير محدّد</span>}</div>
                <div className="flex items-center justify-between mb-2"><div className="text-xs font-bold text-ink">طلب من</div><span className="text-sm text-ink-secondary">{item.requesterName}</span></div>
                <div className="flex items-center justify-between mb-2"><div className="text-xs font-bold text-ink">موعد التنفيذ</div><span className="text-sm text-ink-secondary">{formatDate(item.scheduledDate)}</span></div>
                <div className="flex items-center justify-between"><div className="text-xs font-bold text-ink">تاريخ الإكمال</div><span className={`text-sm font-bold ${item.completedDate ? 'text-success' : 'text-muted'}`}>{formatDate(item.completedDate) || '—'}</span></div>
              </div>
              {item.resolutionNotes && (
                <div className="border border-line p-4 rounded"><div className="text-xs font-bold text-ink mb-2">ملاحظات الإكمال</div><div className="text-ink-secondary">{item.resolutionNotes}</div></div>
              )}
              <div className="border border-line p-4 rounded">
                <div className="flex items-center justify-between mb-3"><div className="text-xs font-bold text-ink">المرفقات</div><button onClick={() => addWorkOrderAttachment(item.id)} disabled={attachmentBusy || !canManage} className="text-xs text-success hover:underline disabled:cursor-not-allowed disabled:opacity-50">{attachmentBusy ? 'جارٍ الرفع…' : 'إدارة المرفقات'}</button></div>
                {attachmentError && <div className="mb-2 text-xs text-danger">{attachmentError}</div>}
                <div className="grid gap-2">
                  {woAttachments.length === 0 && <div className="text-xs text-muted">لا توجد مرفقات.</div>}
                  {woAttachments.map((att) => (
                    <div key={att.id} className="flex items-center justify-between gap-2 text-xs text-ink-secondary">
                      <button onClick={() => openWorkOrderAttachment(att.storagePath)} className="truncate text-start hover:text-success hover:underline">{att.fileName}</button>
                      <button onClick={async () => { await service.removeWorkOrderAttachment(att.id); loadWoDetail(item.id); load(); }} className="text-danger hover:text-danger"><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>
              </div>
              <div className="border border-line p-4 rounded">
                <div className="flex items-center justify-between mb-3"><div className="text-xs font-bold text-ink">سجل التغييرات والتاريخ</div><span className="text-xs text-muted">{woHistory.length} حدث</span></div>
                <div className="space-y-2">
                  {woHistory.length === 0 && <div className="text-xs text-muted">لا توجد أحداث مسجلة.</div>}
                  {woHistory.map((log) => (
                    <div key={log.id} className="flex items-start gap-2 text-xs text-ink-secondary">
                      <span className="flex-shrink-0 text-muted">{formatDate(log.createdAt)}</span>
                      <div>
                        <span className="font-bold text-ink">{log.actorName}</span>
                        <span className="text-muted"> - {log.action}</span>
                        {log.newValues && <div className="mt-1 text-xs text-muted break-all">{log.newValues}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="flex gap-2">
                {canManage && item.status === 'OPEN' && <button onClick={async () => { await service.approveWorkOrder(item.id); setWoDetailId(null); load(); }} className="rounded border border-accent-border px-3 py-1.5 text-xs font-bold text-primary hover:bg-accent-soft">اعتماد الأمر</button>}
                {canManage && item.status === 'APPROVED' && <button onClick={async () => { await service.startWorkOrder(item.id); setWoDetailId(null); load(); }} className="rounded border border-accent-border px-3 py-1.5 text-xs font-bold text-primary hover:bg-accent-soft">بدء التنفيذ</button>}
                {canManage && item.status === 'IN_PROGRESS' && <button onClick={() => { setWoDetailId(null); load(); }} className="rounded border border-success-border px-3 py-1.5 text-xs font-bold text-success hover:bg-success-soft">إكمال الأمر مع فحص الجودة</button>}
                {canManage && (item.status === 'COMPLETED' || item.status === 'CANCELLED') && <button onClick={async () => { const reason = window.prompt('سبب إعادة الفتح:'); if (reason !== null) { await service.reopenWorkOrder({ id: item.id, reason }); setWoDetailId(null); load(); } }} className="rounded border border-danger-border px-3 py-1.5 text-xs font-bold text-danger hover:bg-danger-soft">إعادة فتح الأمر</button>}
                <button onClick={() => { setWoDetailId(null); setWoAttachments([]); setWoHistory([]); }} className="rounded border border-line px-3 py-1.5 text-xs text-ink-secondary hover:bg-surface-muted">إغلاق</button>
              </div>
            </div>
          );
        })()}
      </div></section></div>}
    </>
  );
};
