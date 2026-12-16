import React from 'react';
import { CheckCircle2, FilePlus2, Loader2, Trash2 } from 'lucide-react';
import type { ContractType } from '../../../../types/hr/contract';
import { typeLabels, emptyForm, FormMode } from '../contractHelpers';

export function ContractForm({
  mode,
  form,
  setForm,
  salaryComponents,
  setSalaryComponents,
  employees,
  saving,
  onSubmit,
  onCancel,
}: {
  mode: FormMode;
  form: typeof emptyForm;
  setForm: React.Dispatch<React.SetStateAction<typeof emptyForm>>;
  salaryComponents: Array<{ name: string; amount: string }>;
  setSalaryComponents: React.Dispatch<React.SetStateAction<Array<{ name: string; amount: string }>>>;
  employees: Array<{ id: string; name: string }>;
  saving: boolean;
  onSubmit: (e: React.FormEvent) => void;
  onCancel: () => void;
}) {
  return (
    <form onSubmit={onSubmit} className="rounded-2xl border border-line bg-surface p-6">
      <div className="mb-4 flex items-center gap-2">
        <FilePlus2 className="h-5 w-5 text-primary" />
        <h2 className="font-bold text-ink">{mode === 'create' ? 'إنشاء عقد جديد' : 'تعديل المسودة'}</h2>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Employee */}
        <label className="text-xs text-muted">
          الموظف <span className="text-danger">*</span>
          <select
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.employeeId}
            onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
            disabled={mode === 'edit-draft'}
          >
            <option value="">اختر الموظف</option>
            {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
          </select>
        </label>

        {/* Contract type */}
        <label className="text-xs text-muted">
          نوع العقد
          <select
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.contractType}
            onChange={(e) => setForm({ ...form, contractType: e.target.value as ContractType })}
          >
            {Object.entries(typeLabels).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>

        {/* Job title */}
        <label className="text-xs text-muted">
          الوظيفة <span className="text-danger">*</span>
          <input
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.jobTitle}
            onChange={(e) => setForm({ ...form, jobTitle: e.target.value })}
            placeholder="مثال: محاسب أول"
          />
        </label>

        {/* Work location */}
        <label className="text-xs text-muted">
          مكان العمل
          <input
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.workLocation}
            onChange={(e) => setForm({ ...form, workLocation: e.target.value })}
            placeholder="مثال: المقر الرئيسي"
          />
        </label>

        {/* Work hours */}
        <label className="text-xs text-muted">
          ساعات العمل
          <input
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.workHours}
            onChange={(e) => setForm({ ...form, workHours: e.target.value })}
            placeholder="مثال: 8 ساعات / 5 أيام"
          />
        </label>

        {/* Start date */}
        <label className="text-xs text-muted">
          تاريخ البداية <span className="text-danger">*</span>
          <input
            type="date"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.startDate}
            onChange={(e) => setForm({ ...form, startDate: e.target.value })}
          />
        </label>

        {/* End date */}
        <label className="text-xs text-muted">
          تاريخ الانتهاء (اختياري)
          <input
            type="date"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.endDate}
            onChange={(e) => setForm({ ...form, endDate: e.target.value })}
          />
        </label>

        {/* Salary */}
        <label className="text-xs text-muted">
          الراتب المتفق عليه
          <input
            type="number" min="0" step="0.01"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.salary}
            onChange={(e) => setForm({ ...form, salary: e.target.value })}
          />
        </label>

        {/* Renewal notice */}
        <label className="text-xs text-muted">
          مهلة تنبيه التجديد (أيام)
          <input
            type="number" min="0" max="365" step="1"
            className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
            value={form.renewalNoticeDays}
            onChange={(e) => setForm({ ...form, renewalNoticeDays: e.target.value })}
          />
        </label>
      </div>

      {/* Salary components */}
      <div className="mt-4">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-xs font-semibold text-muted">مكونات الراتب</span>
          <button
            type="button"
            className="rounded-lg border border-line px-2 py-1 text-xs text-ink-secondary hover:bg-surface-sunken"
            onClick={() => setSalaryComponents((c) => [...c, { name: '', amount: '' }])}
          >
            + إضافة مكوّن
          </button>
        </div>
        {salaryComponents.map((comp, i) => (
          <div key={i} className="mb-2 flex items-end gap-2">
            <label className="flex-1 text-xs text-muted">
              اسم المكوّن
              <input
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                placeholder="مثال: بدل سكن"
                value={comp.name}
                onChange={(e) => setSalaryComponents((c) => c.map((item, idx) => idx === i ? { ...item, name: e.target.value } : item))}
              />
            </label>
            <label className="w-28 text-xs text-muted">
              المبلغ
              <input
                type="number" min="0" step="0.01"
                className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
                value={comp.amount}
                onChange={(e) => setSalaryComponents((c) => c.map((item, idx) => idx === i ? { ...item, amount: e.target.value } : item))}
              />
            </label>
            <button
              type="button"
              className="mb-1 rounded-lg p-2 text-danger hover:bg-danger-soft"
              onClick={() => setSalaryComponents((c) => c.filter((_, idx) => idx !== i))}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ))}
      </div>

      {/* Additional terms */}
      <label className="mt-4 block text-xs text-muted">
        شروط إضافية
        <textarea
          className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
          rows={2}
          value={form.additionalTerms}
          onChange={(e) => setForm({ ...form, additionalTerms: e.target.value })}
          placeholder="أي شروط أو بنود إضافية..."
        />
      </label>

      {/* Notes */}
      <label className="mt-3 block text-xs text-muted">
        ملاحظات
        <input
          className="mt-1 w-full rounded-lg border border-line px-2 py-2 text-sm"
          value={form.notes}
          onChange={(e) => setForm({ ...form, notes: e.target.value })}
        />
      </label>

      <div className="mt-5 flex justify-end gap-2">
        <button type="button" className="rounded-lg border border-line px-4 py-2 text-sm" onClick={onCancel}>
          إلغاء
        </button>
        <button
          type="submit"
          disabled={saving}
          className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm text-white disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
          {mode === 'create' ? 'حفظ كمسودة' : 'تحديث المسودة'}
        </button>
      </div>
    </form>
  );
}
