import React, { useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Edit3,
  Factory,
  Link2,
  Lock,
  Plus,
  Send,
  UserPlus,
  X,
} from 'lucide-react';
import type { OvertimeRequestRecord, OvertimeRequestStatus } from './types';

const STATUS_LABELS: Record<OvertimeRequestStatus, string> = {
  DRAFT: 'مسودة',
  PENDING: 'بانتظار الموافقة',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  CLOSED: 'مغلق',
};

const STATUS_STYLES: Record<OvertimeRequestStatus, string> = {
  DRAFT: 'bg-surface-sunken text-muted border-line',
  PENDING: 'bg-warning-soft text-warning border-warning-border',
  APPROVED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
  CLOSED: 'bg-surface-sunken text-main border-line',
};

interface OvertimeRequestsTabProps {
  records: OvertimeRequestRecord[];
  onChange: (next: OvertimeRequestRecord[]) => void;
  employees: Array<{ id: string; name: string }>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const emptyForm = {
  factory: 'مصنع السيراميك الرئيسي',
  department: 'الإنتاج',
  section: '',
  productionLine: '',
  date: new Date().toISOString().slice(0, 10),
  baseShift: 'الوردية الصباحية (08:00 - 16:00)',
  requestedHours: '4',
  reason: '',
  productionOrderId: '',
  supervisor: '',
  hourlyRate: '150',
};

export const OvertimeRequestsTab: React.FC<OvertimeRequestsTabProps> = ({
  records,
  onChange,
  employees,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [addEmpTargetId, setAddEmpTargetId] = useState<string | null>(null);
  const [empNameInput, setEmpNameInput] = useState('');
  const [empHoursInput, setEmpHoursInput] = useState('3');

  const filtered = useMemo(() => {
    if (!search.trim()) return records;
    const q = search.trim().toLowerCase();
    return records.filter(
      (r) =>
        r.requestNo.toLowerCase().includes(q) ||
        r.productionOrderId.toLowerCase().includes(q) ||
        r.factory.toLowerCase().includes(q) ||
        r.productionLine.toLowerCase().includes(q) ||
        r.supervisor.toLowerCase().includes(q)
    );
  }, [records, search]);

  const openCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (rec: OvertimeRequestRecord) => {
    setEditingId(rec.id);
    setForm({
      factory: rec.factory,
      department: rec.department,
      section: rec.section,
      productionLine: rec.productionLine,
      date: rec.date,
      baseShift: rec.baseShift,
      requestedHours: String(rec.requestedHours),
      reason: rec.reason,
      productionOrderId: rec.productionOrderId,
      supervisor: rec.supervisor,
      hourlyRate: '150',
    });
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.factory.trim() || !form.reason.trim()) {
      onNotify('يرجى إدخال المصنع وسبب العمل الإضافي', 'error');
      return;
    }
    const reqHours = Number(form.requestedHours) || 0;
    const rate = Number(form.hourlyRate) || 150;

    if (editingId) {
      onChange(
        records.map((r) =>
          r.id === editingId
            ? {
                ...r,
                factory: form.factory.trim(),
                department: form.department.trim(),
                section: form.section.trim() || '—',
                productionLine: form.productionLine.trim() || '—',
                date: form.date,
                baseShift: form.baseShift,
                requestedHours: reqHours,
                reason: form.reason.trim(),
                productionOrderId: form.productionOrderId.trim() || '—',
                supervisor: form.supervisor.trim() || '—',
                estimatedCost: reqHours * rate,
              }
            : r
        )
      );
      onNotify('تم تعديل طلب العمل الإضافي', 'success');
    } else {
      const newRec: OvertimeRequestRecord = {
        id: `OT-${Math.floor(3000 + Math.random() * 6000)}`,
        requestNo: `OT-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
        factory: form.factory.trim(),
        department: form.department.trim(),
        section: form.section.trim() || '—',
        productionLine: form.productionLine.trim() || '—',
        date: form.date,
        baseShift: form.baseShift,
        requestedHours: reqHours,
        executedHours: 0,
        reason: form.reason.trim(),
        productionOrderId: form.productionOrderId.trim() || '—',
        supervisor: form.supervisor.trim() || '—',
        estimatedCost: reqHours * rate,
        status: 'DRAFT',
        employees: [],
        costChargedToProductionOrder: Boolean(form.productionOrderId.trim()),
        createdAt: new Date().toISOString(),
      };
      onChange([newRec, ...records]);
      onNotify('تم إنشاء طلب العمل الإضافي', 'success');
    }
    setModalOpen(false);
  };

  const updateStatus = (id: string, status: OvertimeRequestStatus, msg: string) => {
    onChange(records.map((r) => (r.id === id ? { ...r, status } : r)));
    onNotify(msg, status === 'REJECTED' ? 'info' : 'success');
  };

  const linkProductionOrder = (id: string) => {
    const po = window.prompt('أدخل رقم أمر الإنتاج (Production Order ID):', 'PO-2026-5000');
    if (!po || !po.trim()) return;
    onChange(
      records.map((r) =>
        r.id === id
          ? { ...r, productionOrderId: po.trim(), costChargedToProductionOrder: true }
          : r
      )
    );
    onNotify(`تم ربط الطلب بأمر الإنتاج (${po.trim()}) وتحميل التكلفة عليه`, 'success');
  };

  const setHoursForRequest = (id: string) => {
    const hrs = window.prompt('أدخل عدد الساعات المطلوبة:', '4');
    if (!hrs) return;
    const n = Number(hrs);
    if (Number.isNaN(n) || n <= 0) return;
    onChange(
      records.map((r) =>
        r.id === id ? { ...r, requestedHours: n, estimatedCost: n * 150 } : r
      )
    );
    onNotify(`تم تحديث الساعات المطلوبة إلى ${n} ساعة`, 'success');
  };

  const handleAddEmployee = (e: React.FormEvent) => {
    e.preventDefault();
    if (!addEmpTargetId || !empNameInput.trim()) return;
    const hrs = Number(empHoursInput) || 2;
    onChange(
      records.map((r) => {
        if (r.id !== addEmpTargetId) return r;
        const nextEmployees = [
          ...r.employees,
          {
            employeeId: `EMP-${Date.now().toString().slice(-3)}`,
            employeeName: empNameInput.trim(),
            requestedHours: hrs,
            actualAttendanceHours: hrs,
            authorizedHours: hrs,
            approvedForPayrollHours: hrs,
            hourlyRate: 150,
            executionStatus: 'PENDING_REVIEW' as const,
          },
        ];
        const totalReq = nextEmployees.reduce((s, x) => s + x.requestedHours, 0);
        return {
          ...r,
          employees: nextEmployees,
          requestedHours: totalReq,
          estimatedCost: nextEmployees.reduce((s, x) => s + x.requestedHours * x.hourlyRate, 0),
        };
      })
    );
    onNotify(`تمت إضافة ${empNameInput.trim()} إلى الطلب`, 'success');
    setAddEmpTargetId(null);
    setEmpNameInput('');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
        <div className="flex items-center gap-2 text-main">
          <Factory className="h-5 w-5 text-primary" />
          <span>
            <strong>الربط مع أوامر الإنتاج (Production Order ID):</strong> يتم تحميل تكلفة ساعات العمل الإضافي مباشرة على أمر الإنتاج المرتبط بدلاً من بقائها مصروفاً عاماً.
          </span>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          إنشاء طلب
        </button>
      </div>

      <div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث برقم الطلب، Production Order ID، المصنع، أو المشرف..."
          className="w-full max-w-md rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main focus:border-primary focus:outline-none"
        />
      </div>

      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-right text-sm">
          <thead className="border-b border-line bg-surface-sunken text-xs font-semibold text-muted">
            <tr>
              <th className="px-3 py-3">رقم الطلب والتاريخ</th>
              <th className="px-3 py-3">المصنع / الإدارة / القسم</th>
              <th className="px-3 py-3">خط الإنتاج والوردية</th>
              <th className="px-3 py-3">Production Order ID</th>
              <th className="px-3 py-3">الموظفون والساعات</th>
              <th className="px-3 py-3">المشرف والسبب</th>
              <th className="px-3 py-3">التكلفة التقديرية</th>
              <th className="px-3 py-3">الحالة</th>
              <th className="px-3 py-3">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-muted">
                  لا توجد طلبات عمل إضافي.
                </td>
              </tr>
            ) : (
              filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-surface-sunken/50">
                  <td className="px-3 py-3">
                    <div className="font-medium text-main">{rec.requestNo}</div>
                    <div className="text-xs text-muted">{rec.date}</div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div className="font-medium text-main">{rec.factory}</div>
                    <div className="text-muted">
                      {rec.department} — {rec.section}
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div className="font-medium text-main">{rec.productionLine}</div>
                    <div className="text-muted">{rec.baseShift}</div>
                  </td>
                  <td className="px-3 py-3">
                    <span className="inline-block rounded bg-primary/10 px-2 py-0.5 font-mono text-xs font-medium text-primary">
                      {rec.productionOrderId}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div>الموظفون: {rec.employees.length}</div>
                    <div>
                      مطلوب: <strong>{rec.requestedHours}</strong> س | منفذ:{' '}
                      <strong>{rec.executedHours}</strong> س
                    </div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div className="font-medium text-main">{rec.supervisor}</div>
                    <div className="text-muted">{rec.reason}</div>
                  </td>
                  <td className="px-3 py-3 font-medium text-main">
                    {rec.estimatedCost.toLocaleString()} ج.م
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${STATUS_STYLES[rec.status]}`}
                    >
                      {STATUS_LABELS[rec.status]}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAddEmpTargetId(rec.id);
                          setEmpNameInput('');
                          setEmpHoursInput('3');
                        }}
                        className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                      >
                        <UserPlus className="h-3.5 w-3.5" />
                        إضافة موظفين
                      </button>
                      <button
                        type="button"
                        onClick={() => setHoursForRequest(rec.id)}
                        className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                      >
                        <Clock className="h-3.5 w-3.5" />
                        تحديد الساعات
                      </button>
                      <button
                        type="button"
                        onClick={() => linkProductionOrder(rec.id)}
                        className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-1 text-xs text-primary hover:bg-primary/20"
                      >
                        <Link2 className="h-3.5 w-3.5" />
                        ربط بأمر إنتاج
                      </button>
                      {rec.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() =>
                            updateStatus(rec.id, 'PENDING', 'تم إرسال الطلب للموافقة')
                          }
                          className="inline-flex items-center gap-1 rounded bg-warning-soft px-2 py-1 text-xs font-medium text-warning"
                        >
                          <Send className="h-3.5 w-3.5" />
                          إرسال للموافقة
                        </button>
                      )}
                      {rec.status === 'PENDING' && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateStatus(rec.id, 'APPROVED', 'تم اعتماد الطلب')}
                            className="inline-flex items-center gap-1 rounded bg-success-soft px-2 py-1 text-xs font-medium text-success"
                          >
                            <Check className="h-3.5 w-3.5" />
                            اعتماد
                          </button>
                          <button
                            type="button"
                            onClick={() => updateStatus(rec.id, 'REJECTED', 'تم رفض الطلب')}
                            className="inline-flex items-center gap-1 rounded bg-danger-soft px-2 py-1 text-xs font-medium text-danger"
                          >
                            <X className="h-3.5 w-3.5" />
                            رفض
                          </button>
                        </>
                      )}
                      {rec.status !== 'CLOSED' && (
                        <button
                          type="button"
                          onClick={() => openEdit(rec)}
                          className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-muted hover:text-main"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          تعديل
                        </button>
                      )}
                      {rec.status === 'APPROVED' && (
                        <button
                          type="button"
                          onClick={() => updateStatus(rec.id, 'CLOSED', 'تم إغلاق الطلب')}
                          className="inline-flex items-center gap-1 rounded border border-line bg-surface-sunken px-2 py-1 text-xs text-main"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          إغلاق الطلب
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* نافذة إنشاء / تعديل طلب */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-main">
                {editingId ? 'تعديل طلب عمل إضافي' : 'إنشاء طلب عمل إضافي'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-muted hover:bg-surface-sunken"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleSave} className="space-y-3">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">المصنع</label>
                  <input
                    type="text"
                    value={form.factory}
                    onChange={(e) => setForm({ ...form, factory: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">الإدارة</label>
                  <input
                    type="text"
                    value={form.department}
                    onChange={(e) => setForm({ ...form, department: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">القسم</label>
                  <input
                    type="text"
                    value={form.section}
                    onChange={(e) => setForm({ ...form, section: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">خط الإنتاج</label>
                  <input
                    type="text"
                    value={form.productionLine}
                    onChange={(e) => setForm({ ...form, productionLine: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    تاريخ العمل الإضافي
                  </label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    الوردية الأساسية
                  </label>
                  <input
                    type="text"
                    value={form.baseShift}
                    onChange={(e) => setForm({ ...form, baseShift: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    الساعات المطلوبة
                  </label>
                  <input
                    type="number"
                    min={1}
                    value={form.requestedHours}
                    onChange={(e) => setForm({ ...form, requestedHours: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    Production Order ID
                  </label>
                  <input
                    type="text"
                    value={form.productionOrderId}
                    onChange={(e) => setForm({ ...form, productionOrderId: e.target.value })}
                    placeholder="PO-2026-5000"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    المشرف المسؤول
                  </label>
                  <input
                    type="text"
                    value={form.supervisor}
                    onChange={(e) => setForm({ ...form, supervisor: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  سبب طلب الإضافي
                </label>
                <textarea
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-line px-4 py-2 text-sm text-muted"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white"
                >
                  حفظ الطلب
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* نافذة إضافة موظف للطلب */}
      {addEmpTargetId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <h3 className="mb-4 text-base font-bold text-main">إضافة موظف لطلب العمل الإضافي</h3>
            <form onSubmit={handleAddEmployee} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">الموظف</label>
                {employees.length > 0 ? (
                  <select
                    value={empNameInput}
                    onChange={(e) => setEmpNameInput(e.target.value)}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  >
                    <option value="">اختر موظفاً...</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.name}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={empNameInput}
                    onChange={(e) => setEmpNameInput(e.target.value)}
                    placeholder="اسم الموظف"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                )}
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  الساعات المطلوبة
                </label>
                <input
                  type="number"
                  min={1}
                  value={empHoursInput}
                  onChange={(e) => setEmpHoursInput(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  required
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddEmpTargetId(null)}
                  className="rounded-lg border border-line px-4 py-2 text-sm text-muted"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white"
                >
                  إضافة
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
