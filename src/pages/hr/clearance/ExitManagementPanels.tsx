import React, { useState } from 'react';
import {
  AlertCircle, Calculator, CheckCircle2, ChevronDown, ChevronUp,
  ClipboardCheck, FileText, Paperclip, Send, UserMinus, XCircle,
} from 'lucide-react';
import {
  EmployeeClearanceService,
} from '../../../services/domains/hr/EmployeeClearanceService';
import { Employee } from '../../../services/domains/hr/EmployeeService';
import { createRoutedEmployeeClearanceService } from '../../../services/domains/hr/hrLanOps';

/* ───────────────────────────────────────────
   Shared Helpers
─────────────────────────────────────────── */

type ToastFn = (msg: string, type?: 'success' | 'error' | 'info') => void;

const todayStr = () => new Date().toISOString().slice(0, 10);

/* ───────────────────────────────────────────
   21.1  Termination Request Panel
─────────────────────────────────────────── */

type TerminationType =
  | 'RESIGNATION'
  | 'CONTRACT_END'
  | 'LEGAL_TERMINATION'
  | 'RETIREMENT'
  | 'DEATH'
  | 'OTHER';

type TerminationStatus =
  | 'DRAFT'
  | 'PENDING_REVIEW'
  | 'DOCS_REQUESTED'
  | 'APPROVED'
  | 'CLEARANCE_STARTED';

interface TerminationRequest {
  id: string;
  employeeId: string;
  employeeName: string;
  terminationType: TerminationType;
  terminationDate: string;
  lastWorkDay: string;
  reason: string;
  requestedBy: string;
  noticePeriodDays: number;
  legalNotes: string;
  documents: string[];
  status: TerminationStatus;
  createdAt: string;
  clearanceId?: string;
}

const TERMINATION_TYPE_LABEL: Record<TerminationType, string> = {
  RESIGNATION: 'استقالة',
  CONTRACT_END: 'انتهاء عقد',
  LEGAL_TERMINATION: 'إنهاء خدمة وفق الإجراءات القانونية',
  RETIREMENT: 'تقاعد',
  DEATH: 'وفاة',
  OTHER: 'أسباب أخرى',
};

const TERMINATION_STATUS_LABEL: Record<TerminationStatus, string> = {
  DRAFT: 'مسودة',
  PENDING_REVIEW: 'قيد المراجعة',
  DOCS_REQUESTED: 'طلب مستندات',
  APPROVED: 'معتمد',
  CLEARANCE_STARTED: 'بدأ إخلاء الطرف',
};

const statusTone = (s: TerminationStatus) => {
  if (s === 'APPROVED' || s === 'CLEARANCE_STARTED') return 'bg-success-soft text-success border-success-border';
  if (s === 'PENDING_REVIEW' || s === 'DOCS_REQUESTED') return 'bg-warning-soft text-warning border-warning-border';
  return 'bg-surface-muted text-ink-secondary border-line';
};

export interface TerminationRequestPanelProps {
  employees: Employee[];
  onToast: ToastFn;
}

const routedEmployeeClearanceService = createRoutedEmployeeClearanceService();

export const TerminationRequestPanel: React.FC<TerminationRequestPanelProps> = ({ employees, onToast }) => {
  const [requests, setRequests] = useState<TerminationRequest[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [form, setForm] = useState({
    employeeId: '',
    terminationType: 'RESIGNATION' as TerminationType,
    terminationDate: todayStr(),
    lastWorkDay: todayStr(),
    reason: '',
    requestedBy: '',
    noticePeriodDays: 30,
    legalNotes: '',
    documents: '',
  });

  const f = (k: keyof typeof form, v: string | number) => setForm((p) => ({ ...p, [k]: v }));

  const createRequest = () => {
    if (!form.employeeId) { onToast('يجب اختيار الموظف.', 'error'); return; }
    if (!form.reason.trim()) { onToast('سبب إنهاء الخدمة مطلوب.', 'error'); return; }
    const emp = employees.find((e) => e.id === form.employeeId);
    const id = `trm_${Date.now()}`;
    setRequests((prev) => [
      {
        id,
        employeeId: form.employeeId,
        employeeName: emp?.name || form.employeeId,
        terminationType: form.terminationType,
        terminationDate: form.terminationDate,
        lastWorkDay: form.lastWorkDay,
        reason: form.reason.trim(),
        requestedBy: form.requestedBy.trim(),
        noticePeriodDays: Number(form.noticePeriodDays),
        legalNotes: form.legalNotes.trim(),
        documents: form.documents.split('\n').map((d) => d.trim()).filter(Boolean),
        status: 'DRAFT',
        createdAt: new Date().toISOString(),
      },
      ...prev,
    ]);
    setShowForm(false);
    onToast('تم إنشاء طلب إنهاء الخدمة.', 'success');
    setForm({ employeeId: '', terminationType: 'RESIGNATION', terminationDate: todayStr(), lastWorkDay: todayStr(), reason: '', requestedBy: '', noticePeriodDays: 30, legalNotes: '', documents: '' });
  };

  const transition = (id: string, next: TerminationStatus, msg: string) => {
    setRequests((prev) => prev.map((r) => r.id === id ? { ...r, status: next } : r));
    onToast(msg, 'success');
  };

  const startClearance = async (req: TerminationRequest) => {
    if (req.status !== 'APPROVED') { onToast('يجب اعتماد الطلب أولاً.', 'error'); return; }
    try {
      const created = await routedEmployeeClearanceService.createEmployeeClearance({
        employeeId: req.employeeId,
        terminationDate: req.terminationDate,
        reason: `${TERMINATION_TYPE_LABEL[req.terminationType]}: ${req.reason}`,
      });
      setRequests((prev) => prev.map((r) => r.id === req.id ? { ...r, status: 'CLEARANCE_STARTED', clearanceId: created.id } : r));
      onToast(`تم بدء إخلاء الطرف رقم ${created.clearanceNumber}.`, 'success');
    } catch (e: any) {
      onToast(e?.message || 'تعذر إنشاء إخلاء الطرف.', 'error');
    }
  };

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-black">طلبات إنهاء الخدمة ({requests.length})</h2>
        <button onClick={() => setShowForm((v) => !v)} className="flex items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary/90">
          <UserMinus className="h-3.5 w-3.5" /> إنشاء طلب
        </button>
      </div>

      {showForm && (
        <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
          <h3 className="text-xs font-black">طلب إنهاء خدمة جديد</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-[10px] font-bold text-muted">الموظف
              <select value={form.employeeId} onChange={(e) => f('employeeId', e.target.value)} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm">
                <option value="">اختر الموظف</option>
                {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name} ({emp.code})</option>)}
              </select>
            </label>
            <label className="block text-[10px] font-bold text-muted">نوع الإنهاء
              <select value={form.terminationType} onChange={(e) => f('terminationType', e.target.value as TerminationType)} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm">
                {(Object.keys(TERMINATION_TYPE_LABEL) as TerminationType[]).map((t) => <option key={t} value={t}>{TERMINATION_TYPE_LABEL[t]}</option>)}
              </select>
            </label>
            <label className="block text-[10px] font-bold text-muted">تاريخ الإنهاء
              <input type="date" value={form.terminationDate} onChange={(e) => f('terminationDate', e.target.value)} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block text-[10px] font-bold text-muted">آخر يوم عمل
              <input type="date" value={form.lastWorkDay} onChange={(e) => f('lastWorkDay', e.target.value)} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block text-[10px] font-bold text-muted">فترة الإخطار (أيام)
              <input type="number" min="0" value={form.noticePeriodDays} onChange={(e) => f('noticePeriodDays', e.target.value)} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block text-[10px] font-bold text-muted">مقدم الطلب
              <input value={form.requestedBy} onChange={(e) => f('requestedBy', e.target.value)} placeholder="اسم مقدم الطلب" className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
          </div>
          <label className="block text-[10px] font-bold text-muted">سبب الإنهاء
            <textarea value={form.reason} onChange={(e) => f('reason', e.target.value)} rows={2} className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <label className="block text-[10px] font-bold text-muted">ملاحظات قانونية
            <textarea value={form.legalNotes} onChange={(e) => f('legalNotes', e.target.value)} rows={2} placeholder="أي ملاحظات من الشؤون القانونية..." className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <label className="block text-[10px] font-bold text-muted">المستندات المطلوبة (سطر لكل مستند)
            <textarea value={form.documents} onChange={(e) => f('documents', e.target.value)} rows={2} placeholder="خطاب الاستقالة&#10;شهادة ميلاد..." className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <div className="flex gap-2">
            <button onClick={createRequest} className="rounded-lg bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success/90">إنشاء الطلب</button>
            <button onClick={() => setShowForm(false)} className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary hover:bg-surface-muted">إلغاء</button>
          </div>
        </div>
      )}

      {requests.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line bg-surface py-16 text-center">
          <UserMinus className="mx-auto h-10 w-10 text-muted" />
          <p className="mt-3 text-sm font-bold text-ink-secondary">لا توجد طلبات إنهاء خدمة.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {requests.map((req) => (
            <div key={req.id} className="rounded-xl border border-line bg-surface">
              <div className="flex flex-wrap items-center gap-3 p-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-black">{req.employeeName}</span>
                    <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${statusTone(req.status)}`}>{TERMINATION_STATUS_LABEL[req.status]}</span>
                    <span className="rounded bg-surface-muted px-2 py-0.5 text-[10px] text-ink-secondary">{TERMINATION_TYPE_LABEL[req.terminationType]}</span>
                  </div>
                  <p className="mt-0.5 text-[10px] text-muted">تاريخ الإنهاء: {req.terminationDate} • آخر يوم: {req.lastWorkDay} • إخطار: {req.noticePeriodDays} يوم</p>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {req.status === 'DRAFT' && (
                    <button onClick={() => transition(req.id, 'PENDING_REVIEW', 'تم إرسال الطلب للمراجعة.')} className="rounded border border-primary/30 px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent-soft">
                      <Send className="inline h-3 w-3 me-1" />مراجعة
                    </button>
                  )}
                  {req.status === 'PENDING_REVIEW' && (
                    <>
                      <button onClick={() => transition(req.id, 'DOCS_REQUESTED', 'تم طلب المستندات.')} className="rounded border border-warning-border px-2 py-1 text-[10px] font-bold text-warning hover:bg-warning-soft">
                        <Paperclip className="inline h-3 w-3 me-1" />طلب مستندات
                      </button>
                      <button onClick={() => transition(req.id, 'APPROVED', 'تم اعتماد الطلب.')} className="rounded border border-success-border px-2 py-1 text-[10px] font-bold text-success hover:bg-success-soft">
                        <CheckCircle2 className="inline h-3 w-3 me-1" />اعتماد
                      </button>
                    </>
                  )}
                  {req.status === 'DOCS_REQUESTED' && (
                    <button onClick={() => transition(req.id, 'APPROVED', 'تم اعتماد الطلب.')} className="rounded border border-success-border px-2 py-1 text-[10px] font-bold text-success hover:bg-success-soft">
                      <CheckCircle2 className="inline h-3 w-3 me-1" />اعتماد الإجراء
                    </button>
                  )}
                  {req.status === 'APPROVED' && (
                    <button onClick={() => startClearance(req)} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white hover:bg-success/90">
                      <ClipboardCheck className="inline h-3 w-3 me-1" />بدء إخلاء الطرف
                    </button>
                  )}
                  {req.status === 'CLEARANCE_STARTED' && req.clearanceId && (
                    <span className="text-[10px] text-success font-bold">✓ إخلاء الطرف بدأ</span>
                  )}
                  <button onClick={() => setExpandedId((prev) => prev === req.id ? null : req.id)} className="rounded border border-line px-2 py-1 text-[10px] text-ink-secondary hover:bg-surface-muted">
                    {expandedId === req.id ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                </div>
              </div>

              {expandedId === req.id && (
                <div className="border-t border-line px-3 pb-3 pt-2 space-y-2">
                  <div className="grid grid-cols-1 gap-2 text-[10px] sm:grid-cols-2">
                    <div><span className="text-muted">السبب: </span>{req.reason}</div>
                    {req.legalNotes && <div><span className="text-muted">ملاحظات قانونية: </span>{req.legalNotes}</div>}
                    {req.requestedBy && <div><span className="text-muted">مقدم الطلب: </span>{req.requestedBy}</div>}
                  </div>
                  {req.documents.length > 0 && (
                    <div>
                      <span className="text-[10px] font-bold text-muted">المستندات المطلوبة:</span>
                      <ul className="mt-1 space-y-0.5">
                        {req.documents.map((doc, i) => (
                          <li key={i} className="flex items-center gap-1 text-[10px]">
                            <FileText className="h-3 w-3 text-muted" /> {doc}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

/* ───────────────────────────────────────────
   21.2  Multi-Department Clearance Panel
─────────────────────────────────────────── */

type DeptClearanceStatus = 'PENDING' | 'COMPLETED' | 'ESCALATED';

interface DeptRow {
  dept: string;
  task: string;
  status: DeptClearanceStatus;
  attachedDoc: string | null;
  assetDeficiency: string | null;
  escalatedAt: string | null;
}

const DEPT_ROWS: Array<{ dept: string; task: string }> = [
  { dept: 'المخازن', task: 'تسليم العهد والمهمات' },
  { dept: 'تكنولوجيا المعلومات', task: 'إيقاف حسابات الدخول' },
  { dept: 'الأمن', task: 'استلام الكارت والتصاريح' },
  { dept: 'المالية', task: 'تسوية السلف والمبالغ' },
  { dept: 'الإنتاج', task: 'تسليم الأدوات والمهام' },
  { dept: 'الصيانة', task: 'تسليم المعدات والعهد الفنية' },
  { dept: 'HR', task: 'مراجعة الملف والمستندات' },
];

const deptStatusTone = (s: DeptClearanceStatus) => {
  if (s === 'COMPLETED') return 'bg-success-soft text-success border-success-border';
  if (s === 'ESCALATED') return 'bg-danger-soft text-danger border-danger-border';
  return 'bg-warning-soft text-warning border-warning-border';
};

const deptStatusLabel: Record<DeptClearanceStatus, string> = {
  PENDING: 'بانتظار الإنجاز',
  COMPLETED: 'مكتمل',
  ESCALATED: 'تم التصعيد',
};

export interface MultiDeptClearancePanelProps {
  onToast: ToastFn;
}

export const MultiDeptClearancePanel: React.FC<MultiDeptClearancePanelProps> = ({ onToast }) => {
  const initRows = (): DeptRow[] =>
    DEPT_ROWS.map((r) => ({ ...r, status: 'PENDING', attachedDoc: null, assetDeficiency: null, escalatedAt: null }));

  const [isSent, setIsSent] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isClosed, setIsClosed] = useState(false);
  const [rows, setRows] = useState<DeptRow[]>(initRows());
  const [certIssued, setCertIssued] = useState(false);

  const setRow = (dept: string, patch: Partial<DeptRow>) =>
    setRows((prev) => prev.map((r) => r.dept === dept ? { ...r, ...patch } : r));

  const send = () => {
    if (!isOpen) { onToast('يجب فتح إخلاء الطرف أولاً.', 'error'); return; }
    setIsSent(true);
    onToast('تم إرسال مهام إخلاء الطرف لجميع الإدارات.', 'success');
  };

  const approve = () => {
    const allDone = rows.every((r) => r.status === 'COMPLETED');
    if (!allDone) { onToast('يجب اكتمال جميع الإدارات قبل الاعتماد.', 'error'); return; }
    onToast('تم اعتماد إخلاء الطرف.', 'success');
  };

  const close = () => {
    if (!certIssued) { onToast('يجب إصدار شهادة الخبرة أولاً.', 'error'); return; }
    setIsClosed(true);
    onToast('تم إغلاق إخلاء الطرف.', 'success');
  };

  const completedCount = rows.filter((r) => r.status === 'COMPLETED').length;

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-black">إخلاء الطرف متعدد الإدارات</h2>
          <p className="text-[10px] text-muted">تتابع كل إدارة مهامها بشكل مستقل</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isOpen && !isClosed && (
            <button onClick={() => { setIsOpen(true); onToast('تم فتح إخلاء الطرف.', 'success'); }} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary/90">
              <ClipboardCheck className="h-3.5 w-3.5" /> فتح إخلاء الطرف
            </button>
          )}
          {isOpen && !isSent && !isClosed && (
            <button onClick={send} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-bold text-white hover:bg-primary/90">
              <Send className="h-3.5 w-3.5" /> إرسال لكل إدارة
            </button>
          )}
          {isSent && !isClosed && (
            <button onClick={approve} className="flex items-center gap-1 rounded-lg bg-success px-3 py-2 text-xs font-bold text-white hover:bg-success/90">
              <CheckCircle2 className="h-3.5 w-3.5" /> اعتماد إخلاء الطرف
            </button>
          )}
          {isSent && !certIssued && !isClosed && (
            <button onClick={() => { setCertIssued(true); onToast('تم إصدار شهادة الخبرة.', 'success'); }} className="flex items-center gap-1 rounded-lg border border-line px-3 py-2 text-xs font-bold text-ink hover:bg-surface-muted">
              <FileText className="h-3.5 w-3.5" /> إصدار شهادة خبرة
            </button>
          )}
          {certIssued && !isClosed && (
            <button onClick={close} className="flex items-center gap-1 rounded-lg border border-danger-border px-3 py-2 text-xs font-bold text-danger hover:bg-danger-soft">
              <XCircle className="h-3.5 w-3.5" /> إغلاق إخلاء الطرف
            </button>
          )}
        </div>
      </div>

      {/* Progress bar */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="flex items-center justify-between text-[10px] text-muted mb-1">
          <span>التقدم الكلي</span>
          <span>{completedCount} / {rows.length} إدارة</span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-muted">
          <div
            className="h-2 rounded-full bg-success transition-all"
            style={{ width: `${(completedCount / rows.length) * 100}%` }}
          />
        </div>
      </div>

      {isClosed && (
        <div className="rounded-xl border border-success-border bg-success-soft px-4 py-3">
          <p className="text-xs font-black text-success">✓ تم إغلاق إخلاء الطرف بنجاح</p>
          {certIssued && <p className="text-[10px] text-success mt-0.5">صدرت شهادة الخبرة</p>}
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-line">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-line bg-surface-muted">
              <th className="px-3 py-2 text-start font-bold text-muted">الإدارة</th>
              <th className="px-3 py-2 text-start font-bold text-muted">المهمة المطلوبة</th>
              <th className="px-3 py-2 text-start font-bold text-muted">الحالة</th>
              <th className="px-3 py-2 text-start font-bold text-muted">إجراءات</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.dept} className="border-b border-line last:border-0 hover:bg-surface-muted/50">
                <td className="px-3 py-2 font-bold">{row.dept}</td>
                <td className="px-3 py-2 text-ink-secondary">{row.task}</td>
                <td className="px-3 py-2">
                  <span className={`inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${deptStatusTone(row.status)}`}>
                    {deptStatusLabel[row.status]}
                  </span>
                  {row.escalatedAt && <div className="mt-0.5 text-[9px] text-danger">تصعيد: {row.escalatedAt}</div>}
                  {row.assetDeficiency && <div className="mt-0.5 text-[9px] text-warning">عجز: {row.assetDeficiency}</div>}
                  {row.attachedDoc && <div className="mt-0.5 text-[9px] text-muted"><Paperclip className="inline h-2.5 w-2.5" /> {row.attachedDoc}</div>}
                </td>
                <td className="px-3 py-2">
                  {!isClosed && isSent && (
                    <div className="flex flex-wrap gap-1">
                      {row.status !== 'COMPLETED' && (
                        <button
                          onClick={() => setRow(row.dept, { status: 'COMPLETED' })}
                          className="rounded border border-success-border px-2 py-0.5 text-[10px] font-bold text-success hover:bg-success-soft"
                        >
                          <CheckCircle2 className="inline h-3 w-3 me-0.5" />إنجاز
                        </button>
                      )}
                      <button
                        onClick={() => {
                          const doc = window.prompt('اسم المستند المرفق:');
                          if (doc?.trim()) setRow(row.dept, { attachedDoc: doc.trim() });
                        }}
                        className="rounded border border-line px-2 py-0.5 text-[10px] text-ink-secondary hover:bg-surface-muted"
                      >
                        <Paperclip className="inline h-3 w-3 me-0.5" />إرفاق
                      </button>
                      <button
                        onClick={() => {
                          const def = window.prompt('وصف عجز العهدة:');
                          if (def?.trim()) setRow(row.dept, { assetDeficiency: def.trim() });
                        }}
                        className="rounded border border-warning-border px-2 py-0.5 text-[10px] text-warning hover:bg-warning-soft"
                      >
                        <AlertCircle className="inline h-3 w-3 me-0.5" />عجز
                      </button>
                      {row.status !== 'ESCALATED' && (
                        <button
                          onClick={() => {
                            setRow(row.dept, { status: 'ESCALATED', escalatedAt: new Date().toLocaleString('ar-EG') });
                            onToast(`تم تصعيد مهمة ${row.dept}.`, 'info');
                          }}
                          className="rounded border border-danger-border px-2 py-0.5 text-[10px] text-danger hover:bg-danger-soft"
                        >
                          <AlertCircle className="inline h-3 w-3 me-0.5" />تصعيد
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
};

/* ───────────────────────────────────────────
   21.3  Final Settlement Panel
─────────────────────────────────────────── */

type SettlementStatus = 'DRAFT' | 'HR_APPROVED' | 'FINANCE_APPROVED' | 'ISSUED' | 'PAID' | 'CLOSED';

const SETTLEMENT_STATUS_LABEL: Record<SettlementStatus, string> = {
  DRAFT: 'مسودة',
  HR_APPROVED: 'معتمد HR',
  FINANCE_APPROVED: 'معتمد المالية',
  ISSUED: 'تم إصدار المستند',
  PAID: 'تم الصرف',
  CLOSED: 'ملف مغلق',
};

const settlementStatusTone = (s: SettlementStatus) => {
  if (s === 'CLOSED' || s === 'PAID') return 'bg-success-soft text-success border-success-border';
  if (s === 'ISSUED' || s === 'FINANCE_APPROVED') return 'bg-accent-soft text-primary border-accent-border';
  if (s === 'HR_APPROVED') return 'bg-warning-soft text-warning border-warning-border';
  return 'bg-surface-muted text-ink-secondary border-line';
};

export interface FinalSettlementPanelProps {
  onToast: ToastFn;
}

export const FinalSettlementPanel: React.FC<FinalSettlementPanelProps> = ({ onToast }) => {
  const [status, setStatus] = useState<SettlementStatus>('DRAFT');
  const [calc, setCalc] = useState({
    lastDaySalary: '',
    leaveDaysBalance: '',
    leaveValuePerDay: '',
    incentivesDue: '',
    deductions: '',
    remainingAdvances: '',
    otherObligations: '',
  });
  const [net, setNet] = useState<number | null>(null);
  const [issuedAt, setIssuedAt] = useState<string | null>(null);
  const [paidAt, setPaidAt] = useState<string | null>(null);

  const n = (v: string) => Number(v) || 0;

  const calculate = () => {
    const leaveValue = n(calc.leaveDaysBalance) * n(calc.leaveValuePerDay);
    const result = n(calc.lastDaySalary) + leaveValue + n(calc.incentivesDue)
      - n(calc.deductions) - n(calc.remainingAdvances) - n(calc.otherObligations);
    setNet(result);
    onToast(`صافي التسوية: ${result.toLocaleString('ar-EG')} ريال`, 'success');
  };

  const nextStep = (next: SettlementStatus, msg: string, extraFn?: () => void) => {
    setStatus(next);
    if (extraFn) extraFn();
    onToast(msg, 'success');
  };

  const fields: Array<{ key: keyof typeof calc; label: string; sign: '+' | '-' }> = [
    { key: 'lastDaySalary', label: 'الراتب حتى آخر يوم', sign: '+' },
    { key: 'leaveDaysBalance', label: 'رصيد الإجازات (أيام)', sign: '+' },
    { key: 'leaveValuePerDay', label: 'قيمة اليوم من الإجازة', sign: '+' },
    { key: 'incentivesDue', label: 'الحوافز المستحقة', sign: '+' },
    { key: 'deductions', label: 'الاستقطاعات المعتمدة', sign: '-' },
    { key: 'remainingAdvances', label: 'السلف المتبقية', sign: '-' },
    { key: 'otherObligations', label: 'التزامات أخرى', sign: '-' },
  ];

  return (
    <div className="space-y-4" dir="rtl">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-sm font-black">التسوية النهائية</h2>
          <p className="text-[10px] text-muted">احتساب واعتماد وصرف مستحقات الموظف عند إنهاء الخدمة</p>
        </div>
        <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold ${settlementStatusTone(status)}`}>
          {SETTLEMENT_STATUS_LABEL[status]}
        </span>
      </div>

      {status === 'CLOSED' ? (
        <div className="rounded-xl border border-success-border bg-success-soft p-4 text-center space-y-1">
          <CheckCircle2 className="mx-auto h-8 w-8 text-success" />
          <p className="text-sm font-black text-success">تم إغلاق ملف الخدمة</p>
          <p className="text-[10px] text-success">حالة الموظف: منتهي الخدمة</p>
          <p className="text-[10px] text-success">تم إيقاف الجداول المستقبلية والصلاحيات</p>
          <p className="text-[10px] text-success">الملف محفوظ للأرشفة والمراجعة</p>
          {paidAt && <p className="text-[10px] text-success">تاريخ الصرف: {paidAt}</p>}
          {net !== null && <p className="text-sm font-black text-success mt-2">صافي المستحق: {net.toLocaleString('ar-EG')} ريال</p>}
        </div>
      ) : (
        <>
          <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
            <h3 className="text-xs font-black flex items-center gap-1.5">
              <Calculator className="h-4 w-4" /> احتساب التسوية
            </h3>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {fields.map(({ key, label, sign }) => (
                <label key={key} className="block text-[10px] font-bold text-muted">
                  <span className={`me-1 font-black ${sign === '+' ? 'text-success' : 'text-danger'}`}>{sign}</span>
                  {label}
                  <input
                    type="number"
                    min="0"
                    value={calc[key]}
                    onChange={(e) => setCalc((p) => ({ ...p, [key]: e.target.value }))}
                    disabled={status !== 'DRAFT'}
                    className="mt-1 w-full rounded-lg border border-line px-3 py-2 text-sm disabled:opacity-60"
                    placeholder="0"
                  />
                </label>
              ))}
            </div>

            {net !== null && (
              <div className={`rounded-lg border px-4 py-3 ${net >= 0 ? 'border-success-border bg-success-soft' : 'border-danger-border bg-danger-soft'}`}>
                <div className="text-[10px] font-bold text-muted">صافي التسوية النهائية</div>
                <div className={`text-lg font-black ${net >= 0 ? 'text-success' : 'text-danger'}`}>
                  {net.toLocaleString('ar-EG')} ريال
                </div>
                <div className="mt-1 text-[9px] text-muted">
                  = الراتب ({n(calc.lastDaySalary).toLocaleString('ar-EG')})
                  + إجازات ({(n(calc.leaveDaysBalance) * n(calc.leaveValuePerDay)).toLocaleString('ar-EG')})
                  + حوافز ({n(calc.incentivesDue).toLocaleString('ar-EG')})
                  − استقطاعات ({n(calc.deductions).toLocaleString('ar-EG')})
                  − سلف ({n(calc.remainingAdvances).toLocaleString('ar-EG')})
                  − التزامات ({n(calc.otherObligations).toLocaleString('ar-EG')})
                </div>
              </div>
            )}

            {status === 'DRAFT' && (
              <button onClick={calculate} className="flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary/90">
                <Calculator className="h-3.5 w-3.5" /> احتساب التسوية
              </button>
            )}
          </div>

          {/* Approval flow */}
          <div className="rounded-xl border border-line bg-surface p-4 space-y-3">
            <h3 className="text-xs font-black">مسار الاعتماد والإصدار</h3>
            <div className="flex flex-wrap gap-2">
              {status === 'DRAFT' && net !== null && (
                <button onClick={() => nextStep('HR_APPROVED', 'تم اعتماد التسوية من HR.')} className="rounded-lg bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success/90">
                  <CheckCircle2 className="inline h-3.5 w-3.5 me-1" />اعتماد HR
                </button>
              )}
              {status === 'HR_APPROVED' && (
                <button onClick={() => nextStep('FINANCE_APPROVED', 'تم اعتماد التسوية من المالية.')} className="rounded-lg bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success/90">
                  <CheckCircle2 className="inline h-3.5 w-3.5 me-1" />اعتماد المالية
                </button>
              )}
              {status === 'FINANCE_APPROVED' && (
                <button
                  onClick={() => nextStep('ISSUED', 'تم إصدار مستند التسوية.', () => setIssuedAt(new Date().toLocaleString('ar-EG')))}
                  className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white hover:bg-primary/90"
                >
                  <FileText className="inline h-3.5 w-3.5 me-1" />إصدار المستند
                </button>
              )}
              {status === 'ISSUED' && (
                <button
                  onClick={() => nextStep('PAID', 'تم تسجيل الصرف.', () => setPaidAt(new Date().toLocaleString('ar-EG')))}
                  className="rounded-lg bg-success px-4 py-2 text-xs font-bold text-white hover:bg-success/90"
                >
                  <CheckCircle2 className="inline h-3.5 w-3.5 me-1" />تسجيل الصرف
                </button>
              )}
              {status === 'PAID' && (
                <button
                  onClick={() => {
                    if (!window.confirm('إغلاق ملف الخدمة نهائياً؟ لا يمكن التراجع.')) return;
                    nextStep('CLOSED', 'تم إغلاق ملف الخدمة نهائياً.');
                  }}
                  className="rounded-lg border border-danger-border bg-danger-soft px-4 py-2 text-xs font-bold text-danger hover:bg-danger-soft/80"
                >
                  <XCircle className="inline h-3.5 w-3.5 me-1" />إغلاق ملف الخدمة
                </button>
              )}
            </div>

            {/* Timeline */}
            <div className="space-y-1 text-[10px]">
              {(['DRAFT', 'HR_APPROVED', 'FINANCE_APPROVED', 'ISSUED', 'PAID', 'CLOSED'] as SettlementStatus[]).map((s, i, arr) => {
                const done = arr.indexOf(status) >= i;
                return (
                  <div key={s} className={`flex items-center gap-2 ${done ? 'text-ink' : 'text-muted'}`}>
                    <div className={`h-2 w-2 rounded-full ${done ? 'bg-success' : 'bg-line'}`} />
                    <span className={done ? 'font-bold' : ''}>{SETTLEMENT_STATUS_LABEL[s]}</span>
                    {s === 'ISSUED' && issuedAt && done && <span className="text-muted">— {issuedAt}</span>}
                    {s === 'PAID' && paidAt && done && <span className="text-muted">— {paidAt}</span>}
                  </div>
                );
              })}
            </div>
          </div>
        </>
      )}
    </div>
  );
};
