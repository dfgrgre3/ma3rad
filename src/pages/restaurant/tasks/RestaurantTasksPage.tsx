import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardCheck, Eye, Plus, Upload } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { FormField } from '../../../components/ui/FormField';
import { Modal } from '../../../components/ui/Modal';
import { LoadingState } from '../../../components/ui/StateViews';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  RESTAURANT_TASK_CATEGORIES,
  type RestaurantTask,
  type RestaurantTaskRecurrence,
  type RestaurantTaskPriority,
  type RestaurantTaskEmployee,
  type RestaurantTaskEvidence,
  type RestaurantTaskStatus,
} from '../../../services/domains/restaurant/RestaurantTaskService';
import { createRoutedRestaurantTaskService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { isLanClient } from '../../../services/domains/lan/LanClientService';

const STATUS: Record<RestaurantTaskStatus, { label: string; className: string }> = {
  ASSIGNED: { label: 'مسندة', className: 'bg-primary/10 text-primary' },
  SUBMITTED: { label: 'بانتظار المراجعة', className: 'bg-warning-soft text-warning' },
  APPROVED: { label: 'معتمدة', className: 'bg-success-soft text-success' },
  REJECTED: { label: 'مرفوضة — يلزم إعادة الإرسال', className: 'bg-danger-soft text-danger' },
  CANCELLED: { label: 'ملغاة', className: 'bg-muted/40 text-muted' },
};

const PRIORITY: Record<RestaurantTaskPriority, { label: string; className: string }> = {
  LOW: { label: 'منخفضة', className: 'bg-muted/40 text-muted' },
  NORMAL: { label: 'عادية', className: 'bg-primary/10 text-primary' },
  HIGH: { label: 'مرتفعة', className: 'bg-warning-soft text-warning' },
  URGENT: { label: 'عاجلة', className: 'bg-danger-soft text-danger' },
};
const categoryLabel = (id: string) => RESTAURANT_TASK_CATEGORIES.find((c) => c.id === id)?.label ?? id;
const EMPTY_FORM: TaskForm = { checklistText: '', recurrence: 'NONE', title: '', description: '', assigneeEmployeeId: '', dueAt: '', priority: 'NORMAL', category: 'GENERAL', area: '', instructions: '' };

interface TaskForm {
  checklistText: string;
  recurrence: RestaurantTaskRecurrence;
  priority: RestaurantTaskPriority;
  category: string;
  area: string;
  instructions: string;
  title: string;
  description: string;
  assigneeEmployeeId: string;
  dueAt: string;
}

export const RestaurantTasksPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantTaskService(), []);
  const canManage = usePermission()('restaurant.tasks.manage');
  const currentUserId = AuthService.getCurrentUser()?.id ?? null;
  const [tasks, setTasks] = useState<RestaurantTask[]>([]);
  const [employees, setEmployees] = useState<RestaurantTaskEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TaskForm>(EMPTY_FORM);
  const [evidenceTask, setEvidenceTask] = useState<RestaurantTask | null>(null);
  const [evidence, setEvidence] = useState<RestaurantTaskEvidence[]>([]);
  const [reviewTask, setReviewTask] = useState<RestaurantTask | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [cancelTarget, setCancelTarget] = useState<{ task: RestaurantTask; note: string } | null>(null);
  const [fStatus, setFStatus] = useState<'ALL' | RestaurantTaskStatus>('ALL');
  const [fPriority, setFPriority] = useState<'ALL' | RestaurantTaskPriority>('ALL');
  const [fAssignee, setFAssignee] = useState('ALL');
  const [fSearch, setFSearch] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    try {
      setTasks(service.getTasks());
      setEmployees(canManage ? service.getEmployees() : []);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'تعذر تحميل المهام.');
    } finally {
      setLoading(false);
    }
  }, [service, canManage]);

  useEffect(() => {
    if (!canManage) { load(); return; }
    // Daily series are materialised lazily: create today's occurrences, then load.
    void Promise.resolve(service.generateRecurringTasks())
      .catch((error) => {
        toast.error('تعذر إنشاء مهام التكرار', error instanceof Error ? error.message : undefined);
        return 0;
      })
      .finally(() => load());
  }, [load, canManage, service, toast]);

  const checklistItems = () => form.checklistText.split('\n').map((line) => line.trim()).filter(Boolean);

  const openEdit = (task: RestaurantTask) => {
    setEditingId(task.id);
    setForm({
      title: task.title, description: task.description ?? '', assigneeEmployeeId: task.assigneeEmployeeId ?? '',
      dueAt: task.dueAt ? task.dueAt.slice(0, 16) : '', priority: task.priority, category: task.category,
      area: task.area ?? '', instructions: task.instructions ?? '', checklistText: task.checklist.map((i) => i.text).join('\n'),
      recurrence: task.recurrence,
    });
    setFormOpen(true);
  };

  const saveTask = async () => {
    if (!editingId) return createTask();
    try {
      await service.updateTask(editingId, {
        title: form.title, description: form.description, dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
        priority: form.priority, category: form.category, area: form.area, instructions: form.instructions, checklist: checklistItems(),
      });
      setFormOpen(false); setEditingId(null); setForm(EMPTY_FORM);
      toast.success('تم تعديل المهمة.');
      load();
    } catch (e) { toast.error('تعذر تعديل المهمة', e instanceof Error ? e.message : undefined); }
  };

  const confirmCancel = async () => {
    if (!cancelTarget) return;
    try {
      await service.cancelTask(cancelTarget.task.id, cancelTarget.note);
      toast.success('تم إلغاء المهمة.');
      setCancelTarget(null);
      load();
    } catch (e) { toast.error('تعذر إلغاء المهمة', e instanceof Error ? e.message : undefined); }
  };

  const toggleItem = async (task: RestaurantTask, index: number, done: boolean) => {
    try { await service.setChecklistItem(task.id, index, done); load(); }
    catch (e) { toast.error('تعذر تحديث القائمة', e instanceof Error ? e.message : undefined); }
  };

  const createTask = async () => {
    try {
      await service.createTask({
        title: form.title,
        description: form.description,
        assigneeEmployeeId: form.assigneeEmployeeId,
        dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
        priority: form.priority,
        category: form.category,
        area: form.area,
        instructions: form.instructions,
        checklist: checklistItems(),
        recurrence: form.recurrence,
      });
      setFormOpen(false);
      setForm(EMPTY_FORM);
      toast.success('تم إنشاء المهمة وإسنادها.');
      load();
    } catch (e) {
      toast.error('تعذر إنشاء المهمة', e instanceof Error ? e.message : undefined);
    }
  };

  const attachEvidence = async (task: RestaurantTask, file?: File) => {
    if (!file) return;
    setSubmitting(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('تعذرت قراءة الملف.'));
        reader.onload = () => typeof reader.result === 'string'
          ? resolve(reader.result)
          : reject(new Error('صيغة الملف غير صالحة.'));
        reader.readAsDataURL(file);
      });
      // The LAN Host rejects request bodies over 2 MB; a base64 data URL is ~4/3 of the file size.
      if (isLanClient() && dataUrl.length > 1_900_000) { toast.error('الملف كبير جداً للإرسال إلى الجهاز الرئيسي (الحد الأقصى نحو 1.4 ميجابايت).'); return; }
      await service.addEvidence(task.id, { fileName: file.name, mimeType: file.type, dataUrl });
      toast.success('تم إرفاق الدليل.');
      load();
      if (evidenceTask?.id === task.id) setEvidence(service.getEvidence(task.id));
    } catch (e) {
      toast.error('تعذر إرفاق الدليل', e instanceof Error ? e.message : undefined);
    } finally {
      setSubmitting(false);
    }
  };

  const openEvidence = (task: RestaurantTask) => {
    try {
      setEvidence(service.getEvidence(task.id));
      setEvidenceTask(task);
    } catch (e) {
      toast.error('تعذر تحميل الأدلة', e instanceof Error ? e.message : undefined);
    }
  };

  const submitTask = async (task: RestaurantTask) => {
    try {
      await service.submitTask(task.id);
      toast.success('أُرسلت المهمة إلى المدير للمراجعة.');
      load();
    } catch (e) {
      toast.error('تعذر إرسال المهمة', e instanceof Error ? e.message : undefined);
    }
  };

  const review = async (decision: 'APPROVED' | 'REJECTED') => {
    if (!reviewTask) return;
    try {
      await service.reviewTask(reviewTask.id, decision, reviewNote);
      toast.success(decision === 'APPROVED' ? 'تم اعتماد إنجاز المهمة.' : 'رُفض الدليل وأعيدت المهمة للموظف.');
      setReviewTask(null);
      setReviewNote('');
      load();
    } catch (e) {
      toast.error('تعذرت مراجعة المهمة', e instanceof Error ? e.message : undefined);
    }
  };

  const columns: DataTableColumn<RestaurantTask>[] = [
    { key: 'number', header: 'رقم المهمة', render: (task) => <span className="font-mono text-xs">{task.taskNumber}</span> },
    { key: 'title', header: 'المهمة', render: (task) => <div className="font-semibold">{task.title}<div className="text-xs font-normal text-muted">{categoryLabel(task.category)}{task.area ? ` — ${task.area}` : ''}</div><div className="text-xs font-normal text-muted">{task.description}</div>{task.recurrence === 'DAILY' && <div className="text-xs font-normal text-primary">↻ تتكرر يوميًا</div>}
      {task.checklist.length > 0 && (
        <ul className="mt-1 space-y-0.5 text-xs font-normal">
          {task.checklist.map((item, i) => (
            <li key={i}><label className="flex items-center gap-1">
              <input type="checkbox" checked={item.done} disabled={!(task.status === 'ASSIGNED' || task.status === 'REJECTED') || task.assigneeUserId !== currentUserId}
                onChange={(e) => void toggleItem(task, i, e.target.checked)} />{item.text}
            </label></li>
          ))}
        </ul>
      )}
      {task.instructions && <details className="text-xs font-normal"><summary className="cursor-pointer text-primary">دليل التنفيذ</summary><p className="whitespace-pre-wrap">{task.instructions}</p></details>}</div> },
    { key: 'priority', header: 'الأولوية', render: (task) => <span className={`rounded px-2 py-0.5 text-xs ${PRIORITY[task.priority]?.className ?? ''}`}>{PRIORITY[task.priority]?.label ?? task.priority}</span> },
    { key: 'assignee', header: 'الموظف', render: (task) => task.assigneeName },
    { key: 'due', header: 'الموعد', render: (task) => task.dueAt ? new Date(task.dueAt).toLocaleString('ar-EG') : '—' },
    { key: 'evidence', header: 'الدليل', render: (task) => task.evidenceCount },
    { key: 'status', header: 'الحالة', render: (task) => <span className={`rounded px-2 py-0.5 text-xs ${STATUS[task.status].className}`}>{STATUS[task.status].label}</span> },
    {
      key: 'actions', header: 'الإجراء', render: (task) => (
        <div className="flex flex-wrap gap-1">
          {task.evidenceCount > 0 && <Button size="sm" variant="ghost" leadingIcon={<Eye size={13} />} onClick={() => openEvidence(task)}>الدليل</Button>}
          {task.status === 'ASSIGNED' || task.status === 'REJECTED' ? (
            <>
              <label className="inline-flex cursor-pointer items-center gap-1 rounded border px-2 py-1 text-xs hover:bg-surface-muted">
                <Upload size={13} /> إرفاق
                <input className="hidden" type="file" accept="image/jpeg,image/png,image/webp,application/pdf"
                  disabled={submitting} onChange={(event) => {
                    void attachEvidence(task, event.currentTarget.files?.[0]);
                    event.currentTarget.value = '';
                  }} />
              </label>
              <Button size="sm" variant="primary" disabled={task.evidenceCount < 1} onClick={() => submitTask(task)}>إرسال للمراجعة</Button>
            </>
          ) : null}
          {canManage && (task.status === 'ASSIGNED' || task.status === 'REJECTED') && <Button size="sm" variant="ghost" onClick={() => openEdit(task)}>تعديل</Button>}
          {canManage && task.status !== 'APPROVED' && task.status !== 'CANCELLED' && <Button size="sm" variant="ghost" onClick={() => setCancelTarget({ task, note: '' })}>إلغاء</Button>}
          {canManage && task.status === 'SUBMITTED' && (
            <Button size="sm" variant="primary" leadingIcon={<ClipboardCheck size={13} />} onClick={() => setReviewTask(task)}>مراجعة واعتماد</Button>
          )}
        </div>
      ),
    },
  ];

  const visible = tasks.filter((t) =>
    (fStatus === 'ALL' || t.status === fStatus)
    && (fPriority === 'ALL' || t.priority === fPriority)
    && (fAssignee === 'ALL' || t.assigneeUserId === fAssignee)
    && (!fSearch.trim() || `${t.title} ${t.taskNumber} ${t.area ?? ''}`.toLowerCase().includes(fSearch.trim().toLowerCase())));
  const assignees = [...new Map(tasks.map((t) => [t.assigneeUserId, t.assigneeName])).entries()];

  if (loading && tasks.length === 0) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="مهام المطعم"
        description="إسناد المهام بموعد محدد، وإرفاق دليل التنفيذ، ثم مراجعة المدير واعتماده — جميع الانتقالات مسجلة في سجل التدقيق."
        actions={canManage ? <Button variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setFormOpen(true)}>مهمة جديدة</Button> : undefined}
      />
      {error && <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft p-3 text-sm text-danger">{error}</div>}
      <Card className="flex flex-wrap items-center gap-2 p-3 text-xs">
        <input className="rounded-lg border px-2 py-1" placeholder="بحث بالعنوان أو الرقم أو المحطة" value={fSearch} onChange={(e) => setFSearch(e.target.value)} />
        <select className="rounded-lg border px-2 py-1" value={fStatus} onChange={(e) => setFStatus(e.target.value as typeof fStatus)}>
          <option value="ALL">كل الحالات</option>
          {(Object.keys(STATUS) as RestaurantTaskStatus[]).map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
        </select>
        <select className="rounded-lg border px-2 py-1" value={fPriority} onChange={(e) => setFPriority(e.target.value as typeof fPriority)}>
          <option value="ALL">كل الأولويات</option>
          {(Object.keys(PRIORITY) as RestaurantTaskPriority[]).map((k) => <option key={k} value={k}>{PRIORITY[k].label}</option>)}
        </select>
        {canManage && (
          <select className="rounded-lg border px-2 py-1" value={fAssignee} onChange={(e) => setFAssignee(e.target.value)}>
            <option value="ALL">كل الموظفين</option>
            {assignees.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        <span className="text-ink-secondary">{visible.length} / {tasks.length}</span>
      </Card>
      <Card className="p-3">
        <DataTable
          ariaLabel="مهام المطعم"
          columns={columns}
          rows={visible}
          rowKey={(task) => task.id}
          emptyTitle="لا توجد مهام"
          emptyDescription="ستظهر هنا المهام المسندة إليك أو إلى الفروع التي تديرها."
        />
      </Card>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title={editingId ? 'تعديل مهمة' : 'إنشاء مهمة'} size="md"
        footer={<><Button variant="secondary" onClick={() => { setFormOpen(false); setEditingId(null); }}>إلغاء</Button><Button variant="primary" disabled={!form.title.trim() || !form.assigneeEmployeeId} onClick={saveTask}>{editingId ? 'حفظ التعديل' : 'إسناد المهمة'}</Button></>}>
        <div className="space-y-3">
          <FormField label="عنوان المهمة" required><input className="w-full rounded-lg border px-3 py-2" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></FormField>
          <FormField label="التفاصيل"><textarea className="w-full rounded-lg border px-3 py-2" rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></FormField>
          <FormField label="الموظف" required>
            <select disabled={!!editingId} className="w-full rounded-lg border bg-surface px-3 py-2" value={form.assigneeEmployeeId} onChange={(event) => setForm({ ...form, assigneeEmployeeId: event.target.value })}>
              <option value="">اختر الموظف</option>
              {employees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.name}</option>)}
            </select>
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <FormField label="الفئة">
              <select className="w-full rounded-lg border bg-surface px-3 py-2" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>
                {RESTAURANT_TASK_CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select>
            </FormField>
            <FormField label="الأولوية">
              <select className="w-full rounded-lg border bg-surface px-3 py-2" value={form.priority} onChange={(event) => setForm({ ...form, priority: event.target.value as RestaurantTaskPriority })}>
                {(Object.keys(PRIORITY) as RestaurantTaskPriority[]).map((p) => <option key={p} value={p}>{PRIORITY[p].label}</option>)}
              </select>
            </FormField>
          </div>
          <FormField label="المحطة / المنطقة"><input className="w-full rounded-lg border px-3 py-2" value={form.area} onChange={(event) => setForm({ ...form, area: event.target.value })} placeholder="مثال: محطة المشروبات" /></FormField>
          <FormField label="دليل التنفيذ (ما المطلوب إثباته؟)"><textarea className="w-full rounded-lg border px-3 py-2" rows={3} value={form.instructions} onChange={(event) => setForm({ ...form, instructions: event.target.value })} placeholder="مثال: صورة للثلاجة بعد الجرد مع قراءة الحرارة" /></FormField>
          <FormField label="قائمة المراجعة (بند في كل سطر)"><textarea className="w-full rounded-lg border px-3 py-2" rows={3} value={form.checklistText} onChange={(event) => setForm({ ...form, checklistText: event.target.value })} placeholder={'تنظيف السطح\nقراءة الحرارة\nتصوير الثلاجة'} /></FormField>
          {!editingId && (
            <FormField label="التكرار">
              <select className="w-full rounded-lg border bg-surface px-3 py-2" value={form.recurrence} onChange={(event) => setForm({ ...form, recurrence: event.target.value as RestaurantTaskRecurrence })}>
                <option value="NONE">مرة واحدة</option><option value="DAILY">يوميًا (يحتاج موعد تسليم)</option>
              </select>
            </FormField>
          )}
          <FormField label="موعد التسليم"><input type="datetime-local" className="w-full rounded-lg border px-3 py-2" value={form.dueAt} onChange={(event) => setForm({ ...form, dueAt: event.target.value })} /></FormField>
        </div>
      </Modal>

      <Modal open={!!evidenceTask} onClose={() => setEvidenceTask(null)} title={`أدلة المهمة: ${evidenceTask?.title ?? ''}`} size="lg">
        <div className="space-y-3">
          {evidence.map((item) => (
            <div key={item.id} className="flex items-center justify-between gap-3 rounded border p-3">
              <div><div className="font-semibold">{item.fileName}</div><div className="text-xs text-muted">{new Date(item.uploadedAt).toLocaleString('ar-EG')}</div></div>
              <a className="text-sm text-primary underline" href={item.dataUrl} download={item.fileName} target="_blank" rel="noreferrer">فتح / تنزيل</a>
            </div>
          ))}
          {!evidence.length && <p className="text-center text-sm text-muted">لا توجد أدلة مرفقة.</p>}
        </div>
      </Modal>

      <Modal open={!!reviewTask} onClose={() => setReviewTask(null)} title="مراجعة دليل التنفيذ" size="md"
        footer={<>
          <Button variant="secondary" onClick={() => setReviewTask(null)}>إلغاء</Button>
          <Button variant="ghost" onClick={() => review('REJECTED')}>رفض وإعادة للموظف</Button>
          <Button variant="primary" onClick={() => review('APPROVED')}>اعتماد الإنجاز</Button>
        </>}>
        <p className="mb-3 text-sm">{reviewTask?.title} — مرفقات: {reviewTask?.evidenceCount ?? 0}</p>
        {reviewTask?.instructions && <p className="mb-3 whitespace-pre-wrap rounded-lg bg-surface-muted p-2 text-xs"><b>دليل التنفيذ المطلوب:</b> {reviewTask.instructions}</p>}
        <FormField label="ملاحظة المراجعة (مطلوبة عند الرفض)">
          <textarea className="w-full rounded-lg border px-3 py-2" rows={3} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} />
        </FormField>
        {reviewTask && <Button className="mt-3" size="sm" variant="secondary" onClick={() => openEvidence(reviewTask)}>عرض الأدلة</Button>}
      </Modal>

      <Modal open={!!cancelTarget} onClose={() => setCancelTarget(null)} title="إلغاء المهمة" size="sm"
        footer={<><Button variant="secondary" onClick={() => setCancelTarget(null)}>رجوع</Button><Button variant="primary" disabled={!cancelTarget?.note.trim()} onClick={confirmCancel}>تأكيد الإلغاء</Button></>}>
        <p className="mb-2 text-sm">{cancelTarget?.task.title}{cancelTarget?.task.recurrence === 'DAILY' ? ' — سيتوقف تكرارها أيضًا.' : ''}</p>
        <FormField label="سبب الإلغاء" required><input className="w-full rounded-lg border px-3 py-2" value={cancelTarget?.note ?? ''} onChange={(e) => setCancelTarget(cancelTarget ? { ...cancelTarget, note: e.target.value } : null)} /></FormField>
      </Modal>
    </div>
  );
};
