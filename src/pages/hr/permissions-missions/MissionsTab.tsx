import React, { useMemo, useState } from 'react';
import {
  Banknote,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Paperclip,
  Plus,
  Receipt,
  ShieldCheck,
  X,
} from 'lucide-react';
import type { FinancialPostingTarget, MissionRecord, MissionStatus } from './types';

const MISSION_STATUS_LABELS: Record<MissionStatus, string> = {
  DRAFT: 'مسودة',
  ASSIGNED: 'تكليف معتمد',
  ADVANCE_PAID: 'تم صرف السلفة',
  EXECUTED: 'تم تأكيد التنفيذ',
  SETTLED: 'تمت التسوية المالية',
  CLOSED: 'مقفلة',
};

const MISSION_STATUS_STYLES: Record<MissionStatus, string> = {
  DRAFT: 'bg-surface-sunken text-muted border-line',
  ASSIGNED: 'bg-primary/10 text-primary border-primary/30',
  ADVANCE_PAID: 'bg-warning-soft text-warning border-warning-border',
  EXECUTED: 'bg-info/10 text-info border-info/30',
  SETTLED: 'bg-success-soft text-success border-success-border',
  CLOSED: 'bg-surface-sunken text-main border-line',
};

interface MissionsTabProps {
  records: MissionRecord[];
  onChange: (next: MissionRecord[]) => void;
  employees: Array<{ id: string; name: string }>;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

const emptyMissionForm = {
  employeeId: '',
  employeeName: '',
  entity: '',
  location: '',
  departureDate: new Date().toISOString().slice(0, 10),
  returnDate: new Date().toISOString().slice(0, 10),
  transportMethod: 'سيارة الشركة',
  transportCost: '0',
  missionAllowance: '0',
  assignmentOrderNo: '',
  financialTarget: 'COMPANY_EXPENSE' as FinancialPostingTarget,
};

export const MissionsTab: React.FC<MissionsTabProps> = ({
  records,
  onChange,
  employees,
  onNotify,
}) => {
  const [search, setSearch] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyMissionForm);

  const filtered = useMemo(() => {
    if (!search.trim()) return records;
    const q = search.trim().toLowerCase();
    return records.filter(
      (r) =>
        r.employeeName.toLowerCase().includes(q) ||
        r.entity.toLowerCase().includes(q) ||
        r.location.toLowerCase().includes(q) ||
        r.assignmentOrderNo.toLowerCase().includes(q)
    );
  }, [records, search]);

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.employeeName.trim() || !form.entity.trim() || !form.location.trim()) {
      onNotify('يرجى إدخال اسم الموظف والجهة ومكان المهمة', 'error');
      return;
    }

    const newMission: MissionRecord = {
      id: `MISS-${Math.floor(2000 + Math.random() * 8000)}`,
      employeeId: form.employeeId || `EMP-${Date.now().toString().slice(-3)}`,
      employeeName: form.employeeName.trim(),
      entity: form.entity.trim(),
      location: form.location.trim(),
      departureDate: form.departureDate,
      returnDate: form.returnDate,
      transportMethod: form.transportMethod.trim() || 'سيارة الشركة',
      transportCost: Number(form.transportCost) || 0,
      missionAllowance: Number(form.missionAllowance) || 0,
      assignmentOrderNo:
        form.assignmentOrderNo.trim() || `ORD-${new Date().getFullYear()}-${Math.floor(100 + Math.random() * 900)}`,
      advanceAmount: 0,
      settledAmount: 0,
      financialStatus: 'PENDING',
      financialTarget: form.financialTarget,
      attachments: [],
      status: 'DRAFT',
      createdAt: new Date().toISOString(),
    };

    onChange([newMission, ...records]);
    onNotify('تم إنشاء المأمورية بنجاح', 'success');
    setModalOpen(false);
    setForm(emptyMissionForm);
  };

  const approveAssignment = (id: string) => {
    onChange(records.map((r) => (r.id === id ? { ...r, status: 'ASSIGNED' } : r)));
    onNotify('تم اعتماد أمر التكليف', 'success');
  };

  const payAdvance = (id: string) => {
    const rec = records.find((r) => r.id === id);
    if (!rec) return;
    const defaultAdvance = rec.transportCost + rec.missionAllowance;
    onChange(
      records.map((r) =>
        r.id === id
          ? {
              ...r,
              advanceAmount: r.advanceAmount || defaultAdvance,
              status: 'ADVANCE_PAID',
            }
          : r
      )
    );
    onNotify(`تم صرف سلفة مأمورية بقيمة ${defaultAdvance.toLocaleString()} ج.م`, 'success');
  };

  const confirmExecution = (id: string) => {
    onChange(
      records.map((r) =>
        r.id === id
          ? {
              ...r,
              completionReport: r.completionReport || 'تم تنفيذ المأمورية وإنجاز المطلوب.',
              status: 'EXECUTED',
            }
          : r
      )
    );
    onNotify('تم تأكيد تنفيذ المأمورية وإثبات تقرير الإنجاز', 'success');
  };

  const attachDocument = (id: string) => {
    const docName = `مستند_مأمورية_${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.pdf`;
    onChange(
      records.map((r) =>
        r.id === id ? { ...r, attachments: [...r.attachments, docName] } : r
      )
    );
    onNotify(`تم إرفاق المستند (${docName})`, 'success');
  };

  const settleExpenses = (id: string) => {
    onChange(
      records.map((r) =>
        r.id === id
          ? {
              ...r,
              settledAmount: r.transportCost + r.missionAllowance,
              financialStatus: 'POSTED_TO_FINANCE',
              status: 'SETTLED',
            }
          : r
      )
    );
    onNotify('تمت تسوية المصروفات وترحيلها إلى المالية وفق سياسة الشركة', 'success');
  };

  const closeMission = (id: string) => {
    onChange(records.map((r) => (r.id === id ? { ...r, status: 'CLOSED' } : r)));
    onNotify('تم إقفال المأمورية', 'info');
  };

  return (
    <div className="space-y-4">
      {/* شريط الربط مع المالية */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
        <div className="flex items-center gap-2 text-main">
          <ShieldCheck className="h-5 w-5 text-primary" />
          <span>
            <strong>الربط مع المالية:</strong> بدلات المأموريات ومصاريف الانتقال تتحول تلقائياً عند التسوية إلى مستحقات موظف أو مصروفات تشغيلية وفق سياسة الشركة.
          </span>
        </div>
        <button
          type="button"
          onClick={() => {
            setForm(emptyMissionForm);
            setModalOpen(true);
          }}
          className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" />
          إنشاء مأمورية
        </button>
      </div>

      {/* بحث */}
      <div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="بحث باسم الموظف، الجهة، مكان المهمة، أو رقم أمر التكليف..."
          className="w-full max-w-md rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main focus:border-primary focus:outline-none"
        />
      </div>

      {/* جدول المأموريات */}
      <div className="overflow-x-auto rounded-xl border border-line bg-surface">
        <table className="w-full text-right text-sm">
          <thead className="border-b border-line bg-surface-sunken text-xs font-semibold text-muted">
            <tr>
              <th className="px-3 py-3">الموظف وأمر التكليف</th>
              <th className="px-3 py-3">الجهة ومكان المهمة</th>
              <th className="px-3 py-3">تاريخ الذهاب والعودة</th>
              <th className="px-3 py-3">وسيلة الانتقال</th>
              <th className="px-3 py-3">التكاليف والبدل</th>
              <th className="px-3 py-3">تقرير الإنجاز والمستندات</th>
              <th className="px-3 py-3">التسوية المالية</th>
              <th className="px-3 py-3">الحالة</th>
              <th className="px-3 py-3">الإجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-muted">
                  لا توجد مأموريات مسجلة.
                </td>
              </tr>
            ) : (
              filtered.map((rec) => (
                <tr key={rec.id} className="hover:bg-surface-sunken/50">
                  <td className="px-3 py-3">
                    <div className="font-medium text-main">{rec.employeeName}</div>
                    <div className="text-xs text-muted">أمر تكليف: {rec.assignmentOrderNo}</div>
                  </td>
                  <td className="px-3 py-3">
                    <div className="font-medium text-main">{rec.entity}</div>
                    <div className="text-xs text-muted">{rec.location}</div>
                  </td>
                  <td className="px-3 py-3 text-xs text-muted">
                    <div>ذهاب: {rec.departureDate}</div>
                    <div>عودة: {rec.returnDate}</div>
                  </td>
                  <td className="px-3 py-3 text-xs text-main">{rec.transportMethod}</td>
                  <td className="px-3 py-3 text-xs">
                    <div>انتقال: {rec.transportCost.toLocaleString()} ج.م</div>
                    <div>بدل: {rec.missionAllowance.toLocaleString()} ج.م</div>
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div className="text-main">
                      {rec.completionReport || <span className="text-muted">لم يُضف بعد</span>}
                    </div>
                    {rec.attachments.length > 0 && (
                      <div className="mt-1 flex items-center gap-1 text-primary">
                        <Paperclip className="h-3 w-3" />
                        {rec.attachments.length} مرفق
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-3 text-xs">
                    <div className="font-medium text-main">
                      {rec.financialStatus === 'POSTED_TO_FINANCE'
                        ? `مرحّل (${rec.settledAmount.toLocaleString()} ج.م)`
                        : 'بانتظار التسوية'}
                    </div>
                    <div className="text-muted">
                      {rec.financialTarget === 'EMPLOYEE_DUES' ? 'مستحقات موظف' : 'مصروفات شركة'}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={`inline-block rounded-full border px-2.5 py-0.5 text-xs font-medium ${MISSION_STATUS_STYLES[rec.status]}`}
                    >
                      {MISSION_STATUS_LABELS[rec.status]}
                    </span>
                  </td>
                  <td className="px-3 py-3">
                    <div className="flex flex-wrap items-center gap-1">
                      {rec.status === 'DRAFT' && (
                        <button
                          type="button"
                          onClick={() => approveAssignment(rec.id)}
                          className="inline-flex items-center gap-1 rounded bg-primary/10 px-2 py-1 text-xs font-medium text-primary hover:bg-primary/20"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          اعتماد التكليف
                        </button>
                      )}
                      {rec.status === 'ASSIGNED' && (
                        <button
                          type="button"
                          onClick={() => payAdvance(rec.id)}
                          className="inline-flex items-center gap-1 rounded bg-warning-soft px-2 py-1 text-xs font-medium text-warning hover:opacity-80"
                        >
                          <Banknote className="h-3.5 w-3.5" />
                          صرف سلفة مأمورية
                        </button>
                      )}
                      {(rec.status === 'ASSIGNED' || rec.status === 'ADVANCE_PAID') && (
                        <button
                          type="button"
                          onClick={() => confirmExecution(rec.id)}
                          className="inline-flex items-center gap-1 rounded border border-line bg-surface px-2 py-1 text-xs text-main hover:bg-surface-sunken"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          تأكيد التنفيذ
                        </button>
                      )}
                      {rec.status !== 'CLOSED' && (
                        <button
                          type="button"
                          onClick={() => attachDocument(rec.id)}
                          className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-xs text-muted hover:text-main"
                        >
                          <Paperclip className="h-3.5 w-3.5" />
                          إرفاق مستندات
                        </button>
                      )}
                      {rec.status === 'EXECUTED' && (
                        <button
                          type="button"
                          onClick={() => settleExpenses(rec.id)}
                          className="inline-flex items-center gap-1 rounded bg-success-soft px-2 py-1 text-xs font-medium text-success hover:opacity-80"
                        >
                          <Receipt className="h-3.5 w-3.5" />
                          تسوية المصروفات
                        </button>
                      )}
                      {rec.status === 'SETTLED' && (
                        <button
                          type="button"
                          onClick={() => closeMission(rec.id)}
                          className="inline-flex items-center gap-1 rounded border border-line bg-surface-sunken px-2 py-1 text-xs font-medium text-main hover:opacity-80"
                        >
                          <Lock className="h-3.5 w-3.5" />
                          إقفال المأمورية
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

      {/* نافذة إنشاء مأمورية */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-line bg-surface p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-lg font-bold text-main">إنشاء مأمورية جديدة</h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1 text-muted hover:bg-surface-sunken"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-muted">اسم الموظف</label>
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
                  <label className="mb-1 block text-xs font-medium text-muted">الجهة</label>
                  <input
                    type="text"
                    value={form.entity}
                    onChange={(e) => setForm({ ...form, entity: e.target.value })}
                    placeholder="اسم الجهة"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">مكان المهمة</label>
                  <input
                    type="text"
                    value={form.location}
                    onChange={(e) => setForm({ ...form, location: e.target.value })}
                    placeholder="المدينة / الموقع"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">تاريخ الذهاب</label>
                  <input
                    type="date"
                    value={form.departureDate}
                    onChange={(e) => setForm({ ...form, departureDate: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">تاريخ العودة</label>
                  <input
                    type="date"
                    value={form.returnDate}
                    onChange={(e) => setForm({ ...form, returnDate: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                    required
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">وسيلة الانتقال</label>
                  <input
                    type="text"
                    value={form.transportMethod}
                    onChange={(e) => setForm({ ...form, transportMethod: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">تكاليف الانتقال</label>
                  <input
                    type="number"
                    min={0}
                    value={form.transportCost}
                    onChange={(e) => setForm({ ...form, transportCost: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">بدل المأمورية</label>
                  <input
                    type="number"
                    min={0}
                    value={form.missionAllowance}
                    onChange={(e) => setForm({ ...form, missionAllowance: e.target.value })}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">أمر التكليف</label>
                  <input
                    type="text"
                    value={form.assignmentOrderNo}
                    onChange={(e) => setForm({ ...form, assignmentOrderNo: e.target.value })}
                    placeholder="تلقائي إذا تُرك فارغاً"
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted">
                    التوجيه المالي
                  </label>
                  <select
                    value={form.financialTarget}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        financialTarget: e.target.value as FinancialPostingTarget,
                      })
                    }
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm text-main"
                  >
                    <option value="COMPANY_EXPENSE">مصروفات شركة</option>
                    <option value="EMPLOYEE_DUES">مستحقات موظف</option>
                  </select>
                </div>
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
                  حفظ المأمورية
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
