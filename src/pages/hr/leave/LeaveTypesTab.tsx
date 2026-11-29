import React, { useState } from 'react';
import { Eye, Plus, Power, ShieldCheck, Edit2, X, Check } from 'lucide-react';
import type { AccrualMethod, LeaveType, LeaveTypeConfig, PayrollImpact } from '../../../types/hr/leave';
import { useToast } from '../../../components/ui/Toast';

interface LeaveTypesTabProps {
  leaveTypes: LeaveTypeConfig[];
  onChange: (next: LeaveTypeConfig[]) => void;
  canEdit: boolean;
}

const accrualLabels: Record<AccrualMethod, string> = {
  MONTHLY: 'استحقاق شهري',
  ANNUAL_LUMP: 'دفعة سنوية',
  ON_DEMAND: 'عند الطلب / الاستحقاق',
  NONE: 'بدون رصيد',
};

const payrollLabels: Record<PayrollImpact, string> = {
  FULL_PAY: 'راتب كامل',
  PARTIAL_PAY: 'أجر جزئي حسب اللائحة',
  UNPAID_DEDUCTION: 'خصم من الراتب',
  COMPENSATORY: 'تعويض عن عمل إضافي',
};

const emptyDraft: Omit<LeaveTypeConfig, 'id'> = {
  code: '',
  name: '',
  baseType: 'OTHER',
  isPaid: true,
  accrualMethod: 'ON_DEMAND',
  eligibilityConditions: '',
  maxDaysPerYear: null,
  requiresDocument: false,
  approverRole: 'مشرف القسم + الموارد البشرية',
  deductsFromAnnual: false,
  payrollImpact: 'FULL_PAY',
  carryoverRules: 'لا تُرحّل',
  effectiveFrom: new Date().toISOString().slice(0, 10),
  isActive: true,
};

export const LeaveTypesTab: React.FC<LeaveTypesTabProps> = ({ leaveTypes, onChange, canEdit }) => {
  const toast = useToast();
  const [editing, setEditing] = useState<LeaveTypeConfig | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [preview, setPreview] = useState<LeaveTypeConfig | null>(null);
  const [approverModal, setApproverModal] = useState<LeaveTypeConfig | null>(null);
  const [approverInput, setApproverInput] = useState('');

  const openNew = () => {
    setIsNew(true);
    setEditing({ id: `lt-${Date.now()}`, ...emptyDraft });
  };

  const openEdit = (item: LeaveTypeConfig) => {
    setIsNew(false);
    setEditing({ ...item });
  };

  const saveEdit = () => {
    if (!editing) return;
    if (!editing.code.trim() || !editing.name.trim()) {
      toast.error('يرجى إدخال كود الإجازة واسمها.');
      return;
    }
    const next = isNew
      ? [...leaveTypes, editing]
      : leaveTypes.map((t) => (t.id === editing.id ? editing : t));
    onChange(next);
    setEditing(null);
    toast.success(isNew ? 'تمت إضافة نوع الإجازة.' : 'تم تحديث قاعدة الإجازة.');
  };

  const toggleActive = (item: LeaveTypeConfig) => {
    const next = leaveTypes.map((t) => (t.id === item.id ? { ...t, isActive: !t.isActive } : t));
    onChange(next);
    toast.success(item.isActive ? `تم إيقاف "${item.name}".` : `تم تفعيل "${item.name}".`);
  };

  const saveApprover = () => {
    if (!approverModal) return;
    const next = leaveTypes.map((t) =>
      t.id === approverModal.id ? { ...t, approverRole: approverInput.trim() || t.approverRole } : t
    );
    onChange(next);
    setApproverModal(null);
    toast.success('تم تحديث صلاحيات الاعتماد.');
  };

  return (
    <div className="space-y-4">
      <div className="bg-surface rounded-2xl border border-line p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div>
            <h2 className="font-black text-ink">أنواع الإجازات والسياسات (10.1)</h2>
            <p className="text-xs text-muted mt-0.5">
              تهيئة مرنة لأنواع الإجازات وقواعدها وأرصدتها حسب القانون والعقد واللائحة الداخلية.
            </p>
          </div>
          {canEdit && (
            <button
              onClick={openNew}
              className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white shadow-sm"
            >
              <Plus className="w-4 h-4" /> إضافة نوع
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead>
              <tr className="border-b border-line text-muted">
                <th className="py-2.5 px-2">الكود</th>
                <th className="py-2.5 px-2">اسم الإجازة</th>
                <th className="py-2.5 px-2">الأجر</th>
                <th className="py-2.5 px-2">احتساب الرصيد</th>
                <th className="py-2.5 px-2">الحد السنوي</th>
                <th className="py-2.5 px-2">مستند</th>
                <th className="py-2.5 px-2">خصم سنوي</th>
                <th className="py-2.5 px-2">الاعتماد</th>
                <th className="py-2.5 px-2">الحالة</th>
                <th className="py-2.5 px-2">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {leaveTypes.map((item) => (
                <tr key={item.id} className={!item.isActive ? 'opacity-55 bg-surface-sunken' : ''}>
                  <td className="py-2.5 px-2 font-mono font-bold text-primary">{item.code}</td>
                  <td className="py-2.5 px-2 font-bold text-ink">{item.name}</td>
                  <td className="py-2.5 px-2">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${item.isPaid ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                      {item.isPaid ? 'مدفوعة' : 'غير مدفوعة'}
                    </span>
                  </td>
                  <td className="py-2.5 px-2 text-ink-secondary">{accrualLabels[item.accrualMethod]}</td>
                  <td className="py-2.5 px-2 font-bold">{item.maxDaysPerYear ?? 'غير محدود'}</td>
                  <td className="py-2.5 px-2">{item.requiresDocument ? 'مطلوب' : 'اختياري'}</td>
                  <td className="py-2.5 px-2">{item.deductsFromAnnual ? 'نعم' : 'لا'}</td>
                  <td className="py-2.5 px-2 text-ink-secondary max-w-[160px] truncate" title={item.approverRole}>
                    {item.approverRole}
                  </td>
                  <td className="py-2.5 px-2">
                    <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${item.isActive ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>
                      {item.isActive ? 'نشط' : 'موقوف'}
                    </span>
                  </td>
                  <td className="py-2.5 px-2">
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setPreview(item)}
                        className="p-1.5 rounded-lg border border-line hover:bg-surface-muted text-ink-secondary"
                        title="معاينة سياسة الإجازة"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      {canEdit && (
                        <>
                          <button
                            onClick={() => openEdit(item)}
                            className="p-1.5 rounded-lg border border-line hover:bg-surface-muted text-primary"
                            title="تعديل القاعدة"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => {
                              setApproverModal(item);
                              setApproverInput(item.approverRole);
                            }}
                            className="p-1.5 rounded-lg border border-line hover:bg-surface-muted text-warning"
                            title="تعيين صلاحيات الاعتماد"
                          >
                            <ShieldCheck className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => toggleActive(item)}
                            className="p-1.5 rounded-lg border border-line hover:bg-surface-muted text-danger"
                            title={item.isActive ? 'إيقاف النوع' : 'تفعيل النوع'}
                          >
                            <Power className="w-3.5 h-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Preview Modal */}
      {preview && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-lg shadow-2xl p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-black text-ink">معاينة سياسة الإجازة: {preview.name} ({preview.code})</h3>
              <button onClick={() => setPreview(null)} className="p-1 rounded-lg hover:bg-surface-muted text-muted"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs">
              <div><span className="text-muted">الأجر:</span> <strong>{preview.isPaid ? 'مدفوعة' : 'غير مدفوعة'}</strong></div>
              <div><span className="text-muted">الحد السنوي:</span> <strong>{preview.maxDaysPerYear ?? 'غير محدود'} يوم</strong></div>
              <div><span className="text-muted">احتساب الرصيد:</span> <strong>{accrualLabels[preview.accrualMethod]}</strong></div>
              <div><span className="text-muted">تأثير الرواتب:</span> <strong>{payrollLabels[preview.payrollImpact]}</strong></div>
              <div><span className="text-muted">مستند مطلوب:</span> <strong>{preview.requiresDocument ? 'نعم' : 'لا'}</strong></div>
              <div><span className="text-muted">يخصم من السنوي:</span> <strong>{preview.deductsFromAnnual ? 'نعم' : 'لا'}</strong></div>
              <div className="col-span-2"><span className="text-muted">شروط الاستحقاق:</span> <strong>{preview.eligibilityConditions || '—'}</strong></div>
              <div className="col-span-2"><span className="text-muted">قواعد الترحيل:</span> <strong>{preview.carryoverRules || '—'}</strong></div>
              <div><span className="text-muted">من يعتمدها:</span> <strong>{preview.approverRole}</strong></div>
              <div><span className="text-muted">تاريخ السريان:</span> <strong>{preview.effectiveFrom}</strong></div>
            </div>
          </div>
        </div>
      )}

      {/* Approver Modal */}
      {approverModal && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-md shadow-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-black text-ink">تعيين صلاحيات الاعتماد — {approverModal.name}</h3>
              <button onClick={() => setApproverModal(null)} className="p-1 rounded-lg hover:bg-surface-muted text-muted"><X className="w-4 h-4" /></button>
            </div>
            <label className="block text-xs text-ink-secondary">
              سلسلة الاعتماد / الجهات المعتمدة
              <input
                className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm"
                value={approverInput}
                onChange={(e) => setApproverInput(e.target.value)}
                placeholder="مثال: مشرف القسم + الموارد البشرية"
              />
            </label>
            <div className="flex justify-end gap-2">
              <button onClick={() => setApproverModal(null)} className="rounded-xl border border-line px-4 py-2 text-xs font-bold">إلغاء</button>
              <button onClick={saveApprover} className="rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white">حفظ الصلاحيات</button>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-surface border border-line rounded-2xl w-full max-w-2xl shadow-2xl p-5 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="font-black text-ink">{isNew ? 'إضافة نوع إجازة جديد' : `تعديل قاعدة: ${editing.name}`}</h3>
              <button onClick={() => setEditing(null)} className="p-1 rounded-lg hover:bg-surface-muted text-muted"><X className="w-4 h-4" /></button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 text-xs">
              <label className="text-ink-secondary">كود الإجازة *
                <input className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.code}
                  onChange={(e) => setEditing({ ...editing, code: e.target.value.toUpperCase() })} />
              </label>
              <label className="text-ink-secondary">اسم الإجازة *
                <input className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.name}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })} />
              </label>
              <label className="text-ink-secondary">التصنيف الأساسي بالنظام
                <select className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.baseType}
                  onChange={(e) => setEditing({ ...editing, baseType: e.target.value as LeaveType })}>
                  <option value="ANNUAL">سنوية</option>
                  <option value="SICK">مرضية</option>
                  <option value="UNPAID">بدون أجر</option>
                  <option value="OTHER">أخرى</option>
                </select>
              </label>
              <label className="text-ink-secondary">طريقة احتساب الرصيد
                <select className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.accrualMethod}
                  onChange={(e) => setEditing({ ...editing, accrualMethod: e.target.value as AccrualMethod })}>
                  {Object.entries(accrualLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="text-ink-secondary">الحد المسموح به سنويًا (فارغ = غير محدود)
                <input type="number" min="0" className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm"
                  value={editing.maxDaysPerYear ?? ''}
                  onChange={(e) => setEditing({ ...editing, maxDaysPerYear: e.target.value === '' ? null : Number(e.target.value) })} />
              </label>
              <label className="text-ink-secondary">تأثيرها على الرواتب
                <select className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.payrollImpact}
                  onChange={(e) => setEditing({ ...editing, payrollImpact: e.target.value as PayrollImpact })}>
                  {Object.entries(payrollLabels).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label className="text-ink-secondary">من يعتمدها؟
                <input className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.approverRole}
                  onChange={(e) => setEditing({ ...editing, approverRole: e.target.value })} />
              </label>
              <label className="text-ink-secondary">تاريخ سريان السياسة
                <input type="date" className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.effectiveFrom}
                  onChange={(e) => setEditing({ ...editing, effectiveFrom: e.target.value })} />
              </label>
              <label className="text-ink-secondary sm:col-span-2">شروط الاستحقاق
                <input className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.eligibilityConditions}
                  onChange={(e) => setEditing({ ...editing, eligibilityConditions: e.target.value })} />
              </label>
              <label className="text-ink-secondary sm:col-span-2">قواعد ترحيل الرصيد
                <input className="mt-1 w-full rounded-lg border border-line px-2.5 py-2 text-sm" value={editing.carryoverRules}
                  onChange={(e) => setEditing({ ...editing, carryoverRules: e.target.value })} />
              </label>
              <label className="flex items-center gap-2 text-ink pt-1">
                <input type="checkbox" checked={editing.isPaid} onChange={(e) => setEditing({ ...editing, isPaid: e.target.checked })} />
                إجازة مدفوعة الأجر
              </label>
              <label className="flex items-center gap-2 text-ink pt-1">
                <input type="checkbox" checked={editing.requiresDocument} onChange={(e) => setEditing({ ...editing, requiresDocument: e.target.checked })} />
                تحتاج مستندًا مرفقًا
              </label>
              <label className="flex items-center gap-2 text-ink pt-1">
                <input type="checkbox" checked={editing.deductsFromAnnual} onChange={(e) => setEditing({ ...editing, deductsFromAnnual: e.target.checked })} />
                تخصم من الرصيد السنوي
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button onClick={() => setEditing(null)} className="rounded-xl border border-line px-4 py-2 text-xs font-bold">إلغاء</button>
              <button onClick={saveEdit} className="flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white">
                <Check className="w-4 h-4" /> حفظ القاعدة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
