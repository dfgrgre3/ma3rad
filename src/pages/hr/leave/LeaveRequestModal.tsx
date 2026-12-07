import React, { useMemo } from 'react';
import { CalendarDays, Check, FileText, Loader2, Save, Send, X } from 'lucide-react';
import type { LeaveType, LeaveTypeConfig } from '../../../types/hr/leave';
import type { LeaveBalanceSummary } from '../../../services/domains/hr/LeaveService';

export interface LeaveRequestFormState {
  employeeId: string;
  leaveTypeCode: string;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  reason: string;
  substituteEmployeeId: string;
  attachmentName: string;
  attachmentMimeType: string;
  attachmentDataUrl: string;
}

interface LeaveRequestModalProps {
  open: boolean;
  onClose: () => void;
  form: LeaveRequestFormState;
  setForm: React.Dispatch<React.SetStateAction<LeaveRequestFormState>>;
  employees: Array<{ id: string; name: string }>;
  leaveTypes: LeaveTypeConfig[];
  requestBalance: LeaveBalanceSummary | null;
  saving: boolean;
  editing: boolean;
  onSaveDraft: () => void;
  onSubmitForApproval: () => void;
  onAttachmentError: (message: string) => void;
}

export const LeaveRequestModal: React.FC<LeaveRequestModalProps> = ({
  open,
  onClose,
  form,
  setForm,
  employees,
  leaveTypes,
  requestBalance,
  saving,
  editing,
  onSaveDraft,
  onSubmitForApproval,
  onAttachmentError,
}) => {
  const activeTypes = useMemo(() => leaveTypes.filter((t) => t.isActive), [leaveTypes]);
  const selectedType = activeTypes.find((t) => t.code === form.leaveTypeCode) ?? activeTypes[0];

  const calculatedDays = useMemo(() => {
    if (!form.startDate || !form.endDate) return 0;
    const start = new Date(form.startDate);
    const end = new Date(form.endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return 0;
    return Math.floor((end.getTime() - start.getTime()) / (1000 * 60 * 60 * 24)) + 1;
  }, [form.startDate, form.endDate]);

  if (!open) return null;

  const balanceColor = !requestBalance
    ? ''
    : requestBalance.availableDays > 10
      ? 'bg-success/10 border-success/30 text-success'
      : requestBalance.availableDays >= 5
        ? 'bg-warning/10 border-warning/30 text-warning'
        : 'bg-danger/10 border-danger/30 text-danger';

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-surface border border-line rounded-2xl w-full max-w-xl shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between p-5 border-b border-line">
          <h3 className="font-black text-ink">{editing ? 'تعديل طلب الإجازة' : 'طلب إجازة جديد (10.3)'}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-surface-muted text-muted">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-3">
          {form.employeeId && requestBalance && (
            <div className={`rounded-xl border p-3 ${balanceColor}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CalendarDays className="w-4 h-4 shrink-0" />
                  <div>
                    <p className="text-xs font-black">الرصيد المتاح — {requestBalance.year}</p>
                    <p className="text-lg font-black">{requestBalance.availableDays} يوم متاح</p>
                  </div>
                </div>
                {calculatedDays > 0 && (
                  <div className="text-left">
                    <p className="text-[11px] opacity-80">عدد الأيام المطلوبة</p>
                    <p className="text-base font-black">{calculatedDays} يوم</p>
                  </div>
                )}
              </div>
            </div>
          )}

          <div className="grid gap-3 md:grid-cols-2 text-xs">
            <label className="text-ink-secondary">
              الموظف *
              <select
                className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
              >
                <option value="">اختر الموظف</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>{employee.name}</option>
                ))}
              </select>
            </label>

            <label className="text-ink-secondary">
              نوع الإجازة *
              <select
                className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                value={form.leaveTypeCode}
                onChange={(e) => {
                  const found = activeTypes.find((t) => t.code === e.target.value);
                  setForm({
                    ...form,
                    leaveTypeCode: e.target.value,
                    leaveType: found?.baseType ?? 'OTHER',
                  });
                }}
              >
                {activeTypes.map((t) => (
                  <option key={t.id} value={t.code}>{t.name} ({t.code})</option>
                ))}
              </select>
            </label>

            <label className="text-ink-secondary">
              تاريخ البداية *
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                value={form.startDate}
                onChange={(e) => setForm({ ...form, startDate: e.target.value })}
              />
            </label>

            <label className="text-ink-secondary">
              تاريخ النهاية *
              <input
                type="date"
                className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                value={form.endDate}
                onChange={(e) => setForm({ ...form, endDate: e.target.value })}
              />
            </label>

            <label className="text-ink-secondary">
              الشخص البديل (لتغطية العمل)
              <select
                className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                value={form.substituteEmployeeId}
                onChange={(e) => setForm({ ...form, substituteEmployeeId: e.target.value })}
              >
                <option value="">بدون بديل محدد</option>
                {employees
                  .filter((e) => e.id !== form.employeeId)
                  .map((employee) => (
                    <option key={employee.id} value={employee.id}>{employee.name}</option>
                  ))}
              </select>
            </label>

            <label className="text-ink-secondary">
              مرفقات {selectedType?.requiresDocument ? '(مطلوب *)' : '(اختياري)'}
              <div className="mt-1 flex items-center gap-2">
                <label className="flex-1 flex items-center gap-1.5 rounded-lg border border-dashed border-line px-2.5 py-2 text-xs cursor-pointer hover:bg-surface-muted">
                  <FileText className="w-3.5 h-3.5 text-muted shrink-0" />
                  <span className="truncate">{form.attachmentName || 'إرفاق مستند / تقرير...'}</span>
                  <input
                    type="file"
                    className="hidden"
                    accept="application/pdf,image/png,image/jpeg"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      if (file.size > 5 * 1024 * 1024) {
                        onAttachmentError('حجم المرفق يتجاوز الحد الأقصى (5 ميجابايت).');
                        return;
                      }
                      if (!['application/pdf', 'image/png', 'image/jpeg'].includes(file.type)) {
                        onAttachmentError('نوع المرفق غير مدعوم؛ استخدم PDF أو صورة PNG/JPEG.');
                        return;
                      }
                      const reader = new FileReader();
                      reader.onerror = () => onAttachmentError('تعذر قراءة الملف المرفق.');
                      reader.onload = () => {
                        const dataUrl = reader.result;
                        if (typeof dataUrl !== 'string') {
                          onAttachmentError('تعذر قراءة الملف المرفق.');
                          return;
                        }
                        setForm((current) => ({
                          ...current,
                          attachmentName: file.name,
                          attachmentMimeType: file.type,
                          attachmentDataUrl: dataUrl,
                        }));
                      };
                      reader.readAsDataURL(file);
                    }}
                  />
                </label>
              </div>
            </label>

            <label className="text-ink-secondary md:col-span-2">
              سبب الإجازة
              <input
                className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                value={form.reason}
                onChange={(e) => setForm({ ...form, reason: e.target.value })}
                placeholder="اكتب سبب الإجازة أو ملاحظات للمعتمد..."
              />
            </label>
          </div>

          {selectedType && (
            <div className="rounded-xl bg-surface-sunken border border-line p-3 text-[11px] text-ink-secondary space-y-1">
              <p><strong>مسار الاعتماد:</strong> {selectedType.approverRole}</p>
              <p><strong>القاعدة:</strong> {selectedType.isPaid ? 'مدفوعة الأجر' : 'غير مدفوعة'} · {selectedType.deductsFromAnnual ? 'تخصم من الرصيد السنوي' : 'لا تخصم من السنوي'}</p>
            </div>
          )}
        </div>

        <div className="flex flex-wrap justify-end gap-2 px-5 pb-5">
          <button
            className="rounded-xl border border-line px-4 py-2 text-xs font-bold"
            onClick={onClose}
          >
            إلغاء
          </button>
          <button
            className="flex items-center gap-1.5 rounded-xl border border-line bg-surface-muted px-4 py-2 text-xs font-bold text-ink disabled:opacity-50"
            disabled={saving}
            onClick={onSaveDraft}
          >
            <Save className="h-3.5 w-3.5" /> حفظ مسودة
          </button>
          <button
            className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50"
            disabled={saving}
            onClick={onSubmitForApproval}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} إرسال للموافقة
          </button>
        </div>
      </div>
    </div>
  );
};
