import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowRightLeft, CheckCircle2, ChevronDown, ChevronUp,
  Eye, Play, Plus, Printer, Send, X, XCircle,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import {
  HrMovementsService,
  MOVEMENT_STATUS_LABELS,
  MOVEMENT_TYPE_LABELS,
  type JobMovement,
  type MovementStatus,
  type MovementType,
} from '../../../services/domains/hr/HrMovementsService';
import { createRoutedHrMovementsService } from '../../../services/domains/hr/hrLanOps';

const STATUS_COLORS: Record<MovementStatus, string> = {
  DRAFT:            'bg-surface-muted text-ink-muted border border-line',
  PENDING_APPROVAL: 'bg-warning/10 text-warning border border-warning/30',
  APPROVED:         'bg-success/10 text-success border border-success/30',
  REJECTED:         'bg-danger/10 text-danger border border-danger/30',
  EXECUTED:         'bg-primary/10 text-primary border border-primary/20',
  CANCELLED:        'bg-surface-muted text-ink-muted border border-line',
};

const today = () => new Date().toISOString().slice(0, 10);

const emptyForm = (): Omit<JobMovement, 'id' | 'movementNo' | 'approvedBy' | 'approvedAt' | 'rejectionReason' | 'executedAt' | 'status' | 'createdAt'> => ({
  employeeId: '',
  movementType: 'DEPT_TRANSFER',
  currentDepartment: '', currentDivision: '', currentFactory: '', currentJobTitle: '',
  currentGrade: '', currentCostCenter: '', currentShift: '', currentManager: '', currentSalary: 0,
  newDepartment: '', newDivision: '', newFactory: '', newJobTitle: '',
  newGrade: '', newCostCenter: '', newShift: '', newManager: '', newSalary: 0,
  reason: '', requestDate: today(), effectiveDate: today(), requestedBy: '',
});

const Field: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="space-y-1">
    <label className="text-[11px] font-bold text-ink-muted block">{label}</label>
    {children}
  </div>
);
const inp = 'w-full rounded-lg border border-line px-2.5 py-1.5 text-xs';

const routedHrMovementsService = createRoutedHrMovementsService();

export const HrMovementsPage: React.FC = () => {
  const toast = useToast();
  const [movements, setMovements] = useState<JobMovement[]>([]);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [error, setError] = useState<string | null>(null);
  const [filterEmpId, setFilterEmpId] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Modals
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showRejectModal, setShowRejectModal] = useState<JobMovement | null>(null);
  const [showEffectiveDateModal, setShowEffectiveDateModal] = useState<JobMovement | null>(null);
  const [previewMovement, setPreviewMovement] = useState<JobMovement | null>(null);

  const [form, setForm] = useState(emptyForm());
  const [rejectionReason, setRejectionReason] = useState('');
  const [newEffectiveDate, setNewEffectiveDate] = useState(today());

  const load = useCallback(() => {
    setError(null);
    try { setMovements(HrMovementsService.getMovements(filterEmpId || undefined)); }
    catch (e: any) { setError(e?.message || 'تعذر تحميل الحركات الوظيفية'); }
  }, [filterEmpId]);

  useEffect(() => {
    load();
    EmployeeService.getAllAsync().then((emps) =>
      setEmployees(emps.map((e) => ({ id: e.id, name: e.name })))
    );
  }, [load]);

  const empName = (id: string) => employees.find((e) => e.id === id)?.name || id;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await routedHrMovementsService.createMovement(form);
      setShowCreateModal(false);
      setForm(emptyForm());
      toast.success('تم إنشاء الحركة الوظيفية');
      load();
    } catch (err: any) { toast.error(err?.message || 'فشل الإنشاء'); }
  };

  const act = async (fn: () => unknown, msg: string) => {
    try { await fn(); toast.success(msg); load(); }
    catch (e: any) { toast.error(e?.message || 'فشل الإجراء'); }
  };

  const handlePrint = (m: JobMovement) => {
    const win = window.open('', '_blank', 'width=760,height=600');
    if (!win) return;
    win.document.write(`<html dir="rtl" lang="ar"><head><title>قرار إداري — ${m.movementNo}</title></head>
      <body style="font-family:sans-serif;padding:40px;">
        <h2 style="text-align:center;">قرار إداري — ${MOVEMENT_TYPE_LABELS[m.movementType]}</h2>
        <p><strong>رقم الحركة:</strong> ${m.movementNo}</p>
        <p><strong>الموظف:</strong> ${empName(m.employeeId)}</p>
        <p><strong>نوع الحركة:</strong> ${MOVEMENT_TYPE_LABELS[m.movementType]}</p>
        <p><strong>من:</strong> ${m.currentDepartment || m.currentFactory || m.currentJobTitle || '—'}</p>
        <p><strong>إلى:</strong> ${m.newDepartment || m.newFactory || m.newJobTitle || '—'}</p>
        ${m.currentSalary || m.newSalary ? `<p><strong>الراتب الحالي:</strong> ${m.currentSalary} ج.م &nbsp;&nbsp; <strong>الراتب الجديد:</strong> ${m.newSalary || m.currentSalary} ج.م</p>` : ''}
        <p><strong>السبب:</strong> ${m.reason}</p>
        <p><strong>تاريخ السريان:</strong> ${m.effectiveDate}</p>
        <p><strong>مقدم الطلب:</strong> ${m.requestedBy}</p>
        <p><strong>المعتمد:</strong> ${m.approvedBy || '—'}</p>
        <p><strong>الحالة:</strong> ${MOVEMENT_STATUS_LABELS[m.status]}</p>
        <br/><br/>
        <p>التوقيع: ___________________________</p>
      </body></html>`);
    win.document.close(); win.print();
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden" dir="rtl">
      {/* Header */}
      <div className="bg-surface border-b border-line px-6 pt-4 pb-3 flex flex-wrap items-center justify-between gap-3">
        <PageHeader
          icon={<ArrowRightLeft className="h-5 w-5" />}
          title="النقل والترقيات وتغيير الوظائف"
          description="تسجيل كل حركة وظيفية — مسار الاعتماد — التنفيذ — تحديث ملف الموظف ومركز التكلفة"
        />
        <button onClick={() => setShowCreateModal(true)}
          className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white">
          <Plus className="h-4 w-4" /> إنشاء حركة وظيفية
        </button>
      </div>

      <div className="flex-1 overflow-auto p-6 space-y-4">
        {error && <div className="rounded-xl bg-danger-soft border border-danger-border px-4 py-2.5 text-xs font-bold text-danger">{error}</div>}

        {/* Filter */}
        <div className="flex items-center gap-2">
          <select value={filterEmpId} onChange={(e) => setFilterEmpId(e.target.value)} className="rounded-lg border border-line px-3 py-2 text-xs">
            <option value="">جميع الموظفين</option>
            {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
          </select>
          <button onClick={load} className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold">تحديث</button>
        </div>

        {/* Post-execution info banner */}
        <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-2.5 text-xs text-primary font-bold flex items-center gap-2">
          <ArrowRightLeft className="h-4 w-4 shrink-0" />
          بعد التنفيذ: يتحدث ملف الموظف، والوردية، والمدير المباشر، ومركز التكلفة بتاريخ السريان. تقارير الإدارة القديمة تظل محفوظة وتكلفة العمالة تتوزع بشكل صحيح بين الفترات.
        </div>

        {/* Table */}
        <div className="rounded-xl border border-line bg-surface overflow-hidden">
          <table className="w-full text-xs text-right">
            <thead className="border-b border-line bg-surface-muted text-ink-muted">
              <tr>
                <th className="py-2 px-3">رقم الحركة</th>
                <th className="py-2 px-3">الموظف</th>
                <th className="py-2 px-3">نوع الحركة</th>
                <th className="py-2 px-3">تاريخ الطلب</th>
                <th className="py-2 px-3">تاريخ السريان</th>
                <th className="py-2 px-3">مقدم الطلب</th>
                <th className="py-2 px-3">الحالة</th>
                <th className="py-2 px-3">الإجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {movements.map((m) => (
                <React.Fragment key={m.id}>
                  <tr className="hover:bg-surface-muted/50 transition-colors">
                    <td className="py-2 px-3 font-mono font-bold">{m.movementNo}</td>
                    <td className="py-2 px-3 font-bold">{empName(m.employeeId)}</td>
                    <td className="py-2 px-3">{MOVEMENT_TYPE_LABELS[m.movementType]}</td>
                    <td className="py-2 px-3">{m.requestDate}</td>
                    <td className="py-2 px-3">{m.effectiveDate}</td>
                    <td className="py-2 px-3">{m.requestedBy}</td>
                    <td className="py-2 px-3">
                      <span className={`rounded-full px-2 py-0.5 font-bold text-[11px] ${STATUS_COLORS[m.status]}`}>
                        {MOVEMENT_STATUS_LABELS[m.status]}
                      </span>
                    </td>
                    <td className="py-2 px-3">
                      <div className="flex flex-wrap gap-1">
                        {/* Preview before/after */}
                        <button onClick={() => setPreviewMovement(previewMovement?.id === m.id ? null : m)}
                          className="rounded border border-line px-2 py-1 flex items-center gap-1">
                          <Eye className="h-3 w-3" /> قبل/بعد
                        </button>
                        {/* Submit */}
                        {m.status === 'DRAFT' && (
                          <button onClick={() => act(() => routedHrMovementsService.submitForApproval(m.id), 'تم الإرسال للاعتماد')}
                            className="rounded bg-warning/10 text-warning px-2 py-1 flex items-center gap-1">
                            <Send className="h-3 w-3" /> إرسال للاعتماد
                          </button>
                        )}
                        {/* Approve */}
                        {m.status === 'PENDING_APPROVAL' && (
                          <button onClick={() => act(() => routedHrMovementsService.approve(m.id), 'تم الاعتماد')}
                            className="rounded bg-success/10 text-success px-2 py-1 flex items-center gap-1">
                            <CheckCircle2 className="h-3 w-3" /> اعتماد
                          </button>
                        )}
                        {/* Reject */}
                        {m.status === 'PENDING_APPROVAL' && (
                          <button onClick={() => setShowRejectModal(m)}
                            className="rounded bg-danger/10 text-danger px-2 py-1 flex items-center gap-1">
                            <XCircle className="h-3 w-3" /> رفض
                          </button>
                        )}
                        {/* Set effective date */}
                        {['APPROVED', 'DRAFT', 'PENDING_APPROVAL'].includes(m.status) && (
                          <button onClick={() => { setNewEffectiveDate(m.effectiveDate); setShowEffectiveDateModal(m); }}
                            className="rounded border border-line px-2 py-1">تاريخ السريان</button>
                        )}
                        {/* Execute */}
                        {m.status === 'APPROVED' && (
                          <button onClick={() => act(() => routedHrMovementsService.execute(m.id), 'تم تنفيذ الحركة وتحديث ملف الموظف')}
                            className="rounded bg-primary text-white px-2 py-1 flex items-center gap-1">
                            <Play className="h-3 w-3" /> تنفيذ
                          </button>
                        )}
                        {/* Cancel */}
                        {!['EXECUTED', 'CANCELLED'].includes(m.status) && (
                          <button onClick={() => act(() => routedHrMovementsService.cancel(m.id), 'تم إلغاء الحركة')}
                            className="rounded border border-line px-2 py-1 text-ink-muted">إلغاء</button>
                        )}
                        {/* Print */}
                        <button onClick={() => handlePrint(m)}
                          className="rounded border border-line px-2 py-1 flex items-center gap-1">
                          <Printer className="h-3 w-3" /> طباعة قرار
                        </button>
                        {/* Expand */}
                        <button onClick={() => setExpandedId(expandedId === m.id ? null : m.id)}
                          className="rounded border border-line px-2 py-1 flex items-center gap-1">
                          {expandedId === m.id ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                        </button>
                      </div>
                    </td>
                  </tr>

                  {/* Before/After Preview inline */}
                  {previewMovement?.id === m.id && (
                    <tr>
                      <td colSpan={8} className="bg-surface-muted px-6 py-4">
                        <p className="text-xs font-bold mb-3 text-primary">معاينة بيانات الموظف قبل وبعد الحركة</p>
                        <div className="grid grid-cols-2 gap-4 text-xs">
                          <div className="space-y-1.5 rounded-xl border border-line bg-surface p-3">
                            <p className="font-black text-danger mb-2">قبل الحركة</p>
                            {[
                              ['القسم', m.currentDepartment], ['الإدارة', m.currentDivision],
                              ['المصنع', m.currentFactory], ['المسمى الوظيفي', m.currentJobTitle],
                              ['الدرجة', m.currentGrade], ['مركز التكلفة', m.currentCostCenter],
                              ['الوردية', m.currentShift], ['المدير المباشر', m.currentManager],
                              ['الراتب', m.currentSalary ? `${m.currentSalary} ج.م` : '—'],
                            ].map(([label, val]) => val ? (
                              <div key={String(label)} className="flex justify-between border-b border-line pb-1">
                                <span className="text-ink-muted">{label}</span><span className="font-bold">{val}</span>
                              </div>
                            ) : null)}
                          </div>
                          <div className="space-y-1.5 rounded-xl border border-success/30 bg-success/5 p-3">
                            <p className="font-black text-success mb-2">بعد الحركة</p>
                            {[
                              ['القسم', m.newDepartment], ['الإدارة', m.newDivision],
                              ['المصنع', m.newFactory], ['المسمى الوظيفي', m.newJobTitle],
                              ['الدرجة', m.newGrade], ['مركز التكلفة', m.newCostCenter],
                              ['الوردية', m.newShift], ['المدير المباشر', m.newManager],
                              ['الراتب', m.newSalary ? `${m.newSalary} ج.م` : '—'],
                            ].map(([label, val]) => val ? (
                              <div key={String(label)} className="flex justify-between border-b border-success/20 pb-1">
                                <span className="text-ink-muted">{label}</span><span className="font-bold text-success">{val}</span>
                              </div>
                            ) : null)}
                          </div>
                        </div>
                        <p className="mt-3 text-xs text-ink-muted"><strong>السبب:</strong> {m.reason}</p>
                      </td>
                    </tr>
                  )}

                  {/* Expanded history row */}
                  {expandedId === m.id && (
                    <tr>
                      <td colSpan={8} className="bg-surface-muted px-6 py-3 text-xs space-y-1">
                        <p><strong>المعتمد:</strong> {m.approvedBy || '—'} {m.approvedAt ? `(${m.approvedAt})` : ''}</p>
                        {m.rejectionReason && <p className="text-danger"><strong>سبب الرفض:</strong> {m.rejectionReason}</p>}
                        {m.executedAt && <p className="text-success"><strong>تاريخ التنفيذ:</strong> {m.executedAt}</p>}
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              ))}
              {movements.length === 0 && (
                <tr><td colSpan={8} className="py-10 text-center text-ink-muted">لا توجد حركات وظيفية بعد</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Create Modal ── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <form onSubmit={handleCreate} className="w-full max-w-2xl rounded-2xl bg-surface p-5 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">إنشاء حركة وظيفية</h3>
              <button type="button" onClick={() => setShowCreateModal(false)}><X className="h-4 w-4" /></button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <Field label="الموظف">
                  <select required value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })} className={inp}>
                    <option value="">اختر الموظف...</option>
                    {employees.map((e) => <option key={e.id} value={e.id}>{e.name}</option>)}
                  </select>
                </Field>
              </div>
              <Field label="نوع الحركة">
                <select value={form.movementType} onChange={(e) => setForm({ ...form, movementType: e.target.value as MovementType })} className={inp}>
                  {Object.entries(MOVEMENT_TYPE_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </Field>
              <Field label="تاريخ الطلب">
                <input type="date" value={form.requestDate} onChange={(e) => setForm({ ...form, requestDate: e.target.value })} className={inp} />
              </Field>
              <Field label="تاريخ السريان">
                <input type="date" required value={form.effectiveDate} onChange={(e) => setForm({ ...form, effectiveDate: e.target.value })} className={inp} />
              </Field>
              <Field label="مقدم الطلب">
                <input value={form.requestedBy} onChange={(e) => setForm({ ...form, requestedBy: e.target.value })} placeholder="المدير / HR" className={inp} />
              </Field>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Current */}
              <div className="space-y-2 rounded-xl border border-line p-3">
                <p className="font-black text-danger text-xs">التبعية الحالية</p>
                <Field label="القسم"><input value={form.currentDepartment} onChange={(e) => setForm({ ...form, currentDepartment: e.target.value })} className={inp} /></Field>
                <Field label="الإدارة"><input value={form.currentDivision} onChange={(e) => setForm({ ...form, currentDivision: e.target.value })} className={inp} /></Field>
                <Field label="المصنع"><input value={form.currentFactory} onChange={(e) => setForm({ ...form, currentFactory: e.target.value })} className={inp} /></Field>
                <Field label="المسمى الوظيفي"><input value={form.currentJobTitle} onChange={(e) => setForm({ ...form, currentJobTitle: e.target.value })} className={inp} /></Field>
                <Field label="الدرجة الوظيفية"><input value={form.currentGrade} onChange={(e) => setForm({ ...form, currentGrade: e.target.value })} className={inp} /></Field>
                <Field label="مركز التكلفة"><input value={form.currentCostCenter} onChange={(e) => setForm({ ...form, currentCostCenter: e.target.value })} className={inp} /></Field>
                <Field label="الوردية"><input value={form.currentShift} onChange={(e) => setForm({ ...form, currentShift: e.target.value })} className={inp} /></Field>
                <Field label="المدير المباشر"><input value={form.currentManager} onChange={(e) => setForm({ ...form, currentManager: e.target.value })} className={inp} /></Field>
                <Field label="الراتب الحالي"><input type="number" value={form.currentSalary || ''} onChange={(e) => setForm({ ...form, currentSalary: Number(e.target.value) })} className={inp} /></Field>
              </div>
              {/* New */}
              <div className="space-y-2 rounded-xl border border-success/30 bg-success/5 p-3">
                <p className="font-black text-success text-xs">التبعية الجديدة</p>
                <Field label="القسم"><input value={form.newDepartment} onChange={(e) => setForm({ ...form, newDepartment: e.target.value })} className={inp} /></Field>
                <Field label="الإدارة"><input value={form.newDivision} onChange={(e) => setForm({ ...form, newDivision: e.target.value })} className={inp} /></Field>
                <Field label="المصنع"><input value={form.newFactory} onChange={(e) => setForm({ ...form, newFactory: e.target.value })} className={inp} /></Field>
                <Field label="المسمى الوظيفي"><input value={form.newJobTitle} onChange={(e) => setForm({ ...form, newJobTitle: e.target.value })} className={inp} /></Field>
                <Field label="الدرجة الوظيفية"><input value={form.newGrade} onChange={(e) => setForm({ ...form, newGrade: e.target.value })} className={inp} /></Field>
                <Field label="مركز التكلفة"><input value={form.newCostCenter} onChange={(e) => setForm({ ...form, newCostCenter: e.target.value })} className={inp} /></Field>
                <Field label="الوردية"><input value={form.newShift} onChange={(e) => setForm({ ...form, newShift: e.target.value })} className={inp} /></Field>
                <Field label="المدير المباشر"><input value={form.newManager} onChange={(e) => setForm({ ...form, newManager: e.target.value })} className={inp} /></Field>
                <Field label="الراتب الجديد (إن وجد)"><input type="number" value={form.newSalary || ''} onChange={(e) => setForm({ ...form, newSalary: Number(e.target.value) })} className={inp} /></Field>
              </div>
            </div>

            <Field label="السبب">
              <textarea required rows={2} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} className={`${inp} resize-none`} />
            </Field>

            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowCreateModal(false)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 font-bold text-white">حفظ الحركة</button>
            </div>
          </form>
        </div>
      )}

      {/* ── Reject Modal ── */}
      {showRejectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">رفض الحركة: {showRejectModal.movementNo}</h3>
              <button onClick={() => setShowRejectModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <textarea rows={3} placeholder="سبب الرفض..." value={rejectionReason} onChange={(e) => setRejectionReason(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowRejectModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={() => {
                act(() => routedHrMovementsService.reject(showRejectModal.id, rejectionReason), 'تم رفض الحركة');
                setShowRejectModal(null); setRejectionReason('');
              }} className="rounded-lg bg-danger px-4 py-2 font-bold text-white flex items-center gap-1">
                <XCircle className="h-3.5 w-3.5" /> تأكيد الرفض
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Effective Date Modal ── */}
      {showEffectiveDateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-xs rounded-2xl bg-surface p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold">تحديد تاريخ السريان</h3>
              <button onClick={() => setShowEffectiveDateModal(null)}><X className="h-4 w-4" /></button>
            </div>
            <input type="date" value={newEffectiveDate} onChange={(e) => setNewEffectiveDate(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowEffectiveDateModal(null)} className="rounded-lg border border-line px-4 py-2">إلغاء</button>
              <button onClick={() => {
                act(() => routedHrMovementsService.setEffectiveDate(showEffectiveDateModal.id, newEffectiveDate), 'تم تحديد تاريخ السريان');
                setShowEffectiveDateModal(null);
              }} className="rounded-lg bg-primary px-4 py-2 font-bold text-white">حفظ</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
