import React, { useMemo, useState } from 'react';
import {
  Check,
  Edit3,
  LogIn,
  LogOut,
  Paperclip,
  Plus,
  Printer,
  ShieldCheck,
  X,
  Ban,
} from 'lucide-react';
import type {
  PermissionApprovalStatus,
  PermissionMovementType,
  PermissionRecord,
} from './types';

export const MOVEMENT_TYPE_LABELS: Record<PermissionMovementType, string> = {
  TEMPORARY_EXIT: 'خروج مؤقت',
  LATE_ENTRY: 'دخول متأخر بإذن',
  EARLY_LEAVE: 'مغادرة مبكرة',
  PERSONAL: 'إذن شخصي',
  MEDICAL: 'إذن طبي',
  INTERNAL_TASK: 'مهمة داخلية',
  EXTERNAL_FACTORY: 'مهمة خارج المصنع',
};

const APPROVAL_LABELS: Record<PermissionApprovalStatus, string> = {
  PENDING: 'قيد الانتظار',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغى',
};

const APPROVAL_STYLES: Record<PermissionApprovalStatus, string> = {
  PENDING: 'bg-warning-soft text-warning border-warning-border',
  APPROVED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
  CANCELLED: 'bg-surface-sunken text-muted border-line',
};

interface PermissionsTabProps {
  records: PermissionRecord[];
  onChange: (next: PermissionRecord[]) => void;
  employees: Array<{ id: string; name: string; department?: string }>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const emptyForm = {
  employeeId: '',
  employeeName: '',
  movementType: 'TEMPORARY_EXIT' as PermissionMovementType,
  date: new Date().toISOString().slice(0, 10),
  exitTime: '10:00',
  expectedReturnTime: '12:00',
  reason: '',
  destination: '',
  attachmentName: '',
};

export const PermissionsTab: React.FC<PermissionsTabProps> = ({
  records,
  onChange,
  employees,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [filterType, setFilterType] = useState<string>('ALL');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [printRecord, setPrintRecord] = useState<PermissionRecord | null>(null);

  const filtered = useMemo(() => {
    return records.filter((r) => {
      if (filterType !== 'ALL' && r.movementType !== filterType) return false;
      if (filterStatus !== 'ALL' && r.approvalStatus !== filterStatus) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          r.employeeName.toLowerCase().includes(q) ||
          r.id.toLowerCase().includes(q) ||
          r.destination.toLowerCase().includes(q) ||
          r.reason.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [records, filterType, filterStatus, search]);

  const openAdd = () => {
    setEditingId(null);
    setForm(emptyForm);
    setModalOpen(true);
  };

  const openEdit = (rec: PermissionRecord) => {
    setEditingId(rec.id);
    setForm({
      employeeId: rec.employeeId,
      employeeName: rec.employeeName,
      movementType: rec.movementType,
      date: rec.date,
      exitTime: rec.exitTime,
      expectedReturnTime: rec.expectedReturnTime,
      reason: rec.reason,
      destination: rec.destination,
      attachmentName: rec.attachmentName || '',
    });
    setModalOpen(true);
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.employeeName.trim() || !form.reason.trim()) {
      onNotify('يرجى إدخال اسم الموظف والسبب', 'error');
      return;
    }

    if (editingId) {
      const next = records.map((r) =>
        r.id === editingId
          ? {
              ...r,
              employeeId: form.employeeId || r.employeeId,
              employeeName: form.employeeName.trim(),
              movementType: form.movementType,
              date: form.date,
              exitTime: form.exitTime,
              expectedReturnTime: form.expectedReturnTime,
              reason: form.reason.trim(),
              destination: form.destination.trim() || '—',
              attachmentName: form.attachmentName.trim() || undefined,
            }
          : r
      );
      onChange(next);
      onNotify('تم تعديل الإذن بنجاح', 'success');
    } else {
      const newRec: PermissionRecord = {
        id: `PERM-${Math.floor(1000 + Math.random() * 9000)}`,
        employeeId: form.employeeId || `EMP-${Date.now().toString().slice(-3)}`,
        employeeName: form.employeeName.trim(),
        movementType: form.movementType,
        date: form.date,
        exitTime: form.exitTime,
        expectedReturnTime: form.expectedReturnTime,
        reason: form.reason.trim(),
        destination: form.destination.trim() || '—',
        approvalStatus: 'PENDING',
        attachmentName: form.attachmentName.trim() || undefined,
        gateSynced: false,
        createdAt: new Date().toISOString(),
      };
      onChange([newRec, ...records]);
      onNotify('تمت إضافة الإذن بنجاح', 'success');
    }
    setModalOpen(false);
  };

  const updateStatus = (id: string, status: PermissionApprovalStatus) => {
    const next = records.map((r) =>
      r.id === id
        ? {
            ...r,
            approvalStatus: status,
            approvedBy: status === 'APPROVED' ? 'مدير الموارد البشرية' : r.approvedBy,
            gateSynced: status === 'APPROVED',
          }
        : r
    );
    onChange(next);
    const label =
      status === 'APPROVED'
        ? 'تم اعتماد الإذن ومطابقته مع بوابة الأمن والحضور'
        : status === 'REJECTED'
        ? 'تم رفض الإذن'
        : 'تم إلغاء الإذن';
    onNotify(label, status === 'APPROVED' ? 'success' : 'info');
  };

  const nowTime = () => {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const recordExit = (id: string) => {
    const t = nowTime();
    onChange(records.map((r) => (r.id === id ? { ...r, exitTime: t } : r)));
    onNotify(`تم تسجيل وقت الخروج (${t})`, 'success');
  };

  const recordReturn = (id: string) => {
    const t = nowTime();
    onChange(records.map((r) => (r.id === id ? { ...r, actualReturnTime: t } : r)));
    onNotify(`تم تسجيل وقت العودة الفعلي (${t})`, 'success');
  };

  return (
    <div className="space-y-4">
      {/* شريط الربط مع بوابة الأمن والحضور */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
        <div className="flex items-center gap-2 text-main">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <span>
            <strong>الربط مع بوابة الأمن والحضور:</strong> تصريح الخروج المعتمد يتطابق تلقائياً مع سجل بوابة الأمن والحضور؛ فلا يُخصم من الموظف وقت مصرح به بطريقة غير صحيحة.
          </span>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          إضافة إذن
        </button>
      </div>

      {/* الفلاتر */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث بالموظف، رقم الإذن، الوجهة، أو السبب..."
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main focus:border-primary focus:outline-none"
        />
        <select
          value={filterType}
          onChange={(e) => setFilterType(e.target.value)}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main focus:border-primary focus:outline-none"
        >
          <option value="ALL">كل أنواع الحركات</option>
          {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select
          value={filterStatus}
          onChange={(e) => setFilterStatus(e.target.value)}
          className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main focus:border-primary focus:outline-none"
        >
          <option value="ALL">كل حالات الموافقة</option>
          {Object.entries(APPROVAL_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      {/* جدول الأذونات */}
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-right text-sm">
          <thead className="border-b border-line bg-surface-sunken text-xs font-semibold text-muted">
            <tr>
              <th className="px-3 py-3">الموظف</th>
              <th className="px-3 py-3">نوع الإذن</th>
              <th className="px-3 py-3">التاريخ</th>
              <th className="px-3 py-3">الخروج</th>
              <th className="px-3 py-3">العودة المتوقعة</th>
              <th className="px-3 py-3">العودة الفعلية</th>
              <th className="px-3 py-3">الوجهة والسبب</th>
              <th className="px-3 py-3">الموافقة وبوابة الأمن</th>
              <th className="px-3 py-3">المرفقات</th>
              <th className="px-3 py-3">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={10} className="px-4 py-8 text-center text-muted">
                  لا توجد أذونات مطابقة للبحث.
                </td>
              </tr>
            ) : (
              filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-surface-sunken/50">
                  <td className="px-3 py-3 font-medium text-main">
                    <div>{rec.employeeName}</div>
                    <div className="text-xs text-muted">{rec.id}</div>
                  </td>
                  <td className="px-3 py-3">
                    <span className="inline-block rounded-md bg-surface-sunken px-2 py-1 text-xs font-medium text-main">
                      {MOVEMENT_TYPE_LABELS[rec.movementType]}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-muted">{rec.date}</td>
                  <td className="px-3 py-3 font-mono text-xs">{rec.exitTime}</td>
                  <td className="px-3 py-3 font-mono text-xs">{rec.expectedReturnTime}</td>
                  <td className="px-3 py-3 font-mono text-xs">
                    {rec.actualReturnTime || <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-main">{rec.destination}</div>
                    <div className="text-xs text-muted">{rec.reason}</div>
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${APPROVAL_STYLES[rec.approvalStatus]}`}
                    >
                      {APPROVAL_LABELS[rec.approvalStatus]}
                    </span>
                    {rec.gateSynced && (
                      <div className="mt-1 flex items-center gap-1 text-[11px] text-success">
                        <ShieldCheck className="h-3 w-3" />
                        متطابق مع البوابة
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs text-muted">
                    {rec.attachmentName ? (
                      <span className="inline-flex items-center gap-1 text-primary">
                        <Paperclip className="h-3.5 w-3.5" />
                        {rec.attachmentName}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      {rec.approvalStatus === 'PENDING' && (
                        <>
                          <button
                            type="button"
                            onClick={() => updateStatus(rec.id, 'APPROVED')}
                            title="اعتماد"
                            className="inline-flex items-center gap-1 rounded bg-success-soft px-2 py-1 text-xs font-medium text-success hover:opacity-80"
                          >
                            <Check className="h-3.5 w-3.5" />
                            اعتماد
                          </button>
                          <button
                            type="button"
                            onClick={() => updateStatus(rec.id, 'REJECTED')}
                            title="رفض"
                            className="inline-flex items-center gap-1 rounded bg-danger-soft px-2 py-1 text-xs font-medium text-danger hover:opacity-80"
                          >
                            <X className="h-3.5 w-3.5" />
                            رفض
                          </button>
                        </>
                      )}
                      {rec.approvalStatus === 'APPROVED' && (
                        <>
                          <button
                            type="button"
                            onClick={() => recordExit(rec.id)}
                            title="تسجيل الخروج"
                            className="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            تسجيل الخروج
                          </button>
                          <button
                            type="button"
                            onClick={() => recordReturn(rec.id)}
                            title="تسجيل العودة"
                            className="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                          >
                            <LogIn className="h-3.5 w-3.5" />
                            تسجيل العودة
                          </button>
                          <button
                            type="button"
                            onClick={() => setPrintRecord(rec)}
                            title="طباعة تصريح خروج"
                            className="inline-flex items-center gap-1 rounded border border-primary/30 bg-primary/10 px-2 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                          >
                            <Printer className="h-3.5 w-3.5" />
                            طباعة تصريح خروج
                          </button>
                        </>
                      )}
                      {rec.approvalStatus !== 'CANCELLED' && (
                        <>
                          <button
                            type="button"
                            onClick={() => openEdit(rec)}
                            title="تعديل"
                            className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-muted hover:text-main"
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            تعديل
                          </button>
                          <button
                            type="button"
                            onClick={() => updateStatus(rec.id, 'CANCELLED')}
                            title="إلغاء"
                            className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-danger hover:bg-danger-soft"
                          >
                            <Ban className="h-3.5 w-3.5" />
                            إلغاء
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* نافذة إضافة / تعديل إذن */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-main">
                {editingId ? 'تعديل إذن' : 'إضافة إذن جديد'}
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
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">الموظف</label>
                {employees.length > 0 ? (
                  <select
                    value={form.employeeId}
                    onChange={(e) => {
                      const emp = employees.find((x) => x.id === e.target.value);
                      setForm({
                        ...form,
                        employeeId: e.target.value,
                        employeeName: emp ? emp.name : form.employeeName,
                      });
                    }}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  >
                    <option value="">اختر موظفاً...</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={form.employeeName}
                    onChange={(e) => setForm({ ...form, employeeName: e.target.value })}
                    placeholder="اسم الموظف"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">نوع الإذن</label>
                  <select
                    value={form.movementType}
                    onChange={(e) =>
                      setForm({ ...form, movementType: e.target.value as PermissionMovementType })
                    }
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  >
                    {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">التاريخ</label>
                  <input
                    type="date"
                    value={form.date}
                    onChange={(e) => setForm({ ...form, date: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">وقت الخروج</label>
                  <input
                    type="time"
                    value={form.exitTime}
                    onChange={(e) => setForm({ ...form, exitTime: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    وقت العودة المتوقع
                  </label>
                  <input
                    type="time"
                    value={form.expectedReturnTime}
                    onChange={(e) => setForm({ ...form, expectedReturnTime: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">الوجهة</label>
                <input
                  type="text"
                  value={form.destination}
                  onChange={(e) => setForm({ ...form, destination: e.target.value })}
                  placeholder="مثال: السجل التجاري / مستشفى..."
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">السبب</label>
                <textarea
                  rows={2}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                  placeholder="سبب الإذن..."
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  required
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-muted">
                  المرفقات (اسم الملف أو مرجع)
                </label>
                <input
                  type="text"
                  value={form.attachmentName}
                  onChange={(e) => setForm({ ...form, attachmentName: e.target.value })}
                  placeholder="مثال: تقرير_طبي.pdf"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg border border-line px-4 py-2 text-sm text-muted hover:bg-surface-sunken"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90"
                >
                  حفظ الإذن
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* نافذة طباعة تصريح خروج */}
      {printRecord && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-lg font-bold text-main">تصريح خروج معتمد</h3>
              <button
                type="button"
                onClick={() => setPrintRecord(null)}
                className="rounded-lg p-1 text-muted hover:bg-surface-sunken"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="space-y-2 text-sm">
              <p>
                <strong>رقم التصريح:</strong> {printRecord.id}
              </p>
              <p>
                <strong>الموظف:</strong> {printRecord.employeeName}
              </p>
              <p>
                <strong>نوع الإذن:</strong> {MOVEMENT_TYPE_LABELS[printRecord.movementType]}
              </p>
              <p>
                <strong>التاريخ:</strong> {printRecord.date}
              </p>
              <p>
                <strong>وقت الخروج:</strong> {printRecord.exitTime} —{' '}
                <strong>العودة المتوقعة:</strong> {printRecord.expectedReturnTime}
              </p>
              <p>
                <strong>الوجهة:</strong> {printRecord.destination}
              </p>
              <p>
                <strong>السبب:</strong> {printRecord.reason}
              </p>
              <p>
                <strong>المعتمد:</strong> {printRecord.approvedBy || 'مدير الموارد البشرية'}
              </p>
            </div>
            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPrintRecord(null)}
                className="rounded-lg border border-line px-4 py-2 text-sm text-muted"
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white"
              >
                <Printer className="h-4 w-4" />
                طباعة
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
