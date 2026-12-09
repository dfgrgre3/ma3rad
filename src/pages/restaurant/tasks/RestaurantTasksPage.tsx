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
  RestaurantTaskService,
  type RestaurantTask,
  type RestaurantTaskEmployee,
  type RestaurantTaskEvidence,
  type RestaurantTaskStatus,
} from '../../../services/domains/restaurant/RestaurantTaskService';
import { createRoutedRestaurantTaskService } from '../../../services/domains/restaurant/restaurantOpsLanOps';
import { isLanClient } from '../../../services/domains/lan/LanClientService';

const STATUS: Record<RestaurantTaskStatus, { label: string; className: string }> = {
  ASSIGNED: { label: 'مسندة', className: 'bg-primary/10 text-primary' },
  SUBMITTED: { label: 'بانتظار المراجعة', className: 'bg-warning-soft text-warning' },
  APPROVED: { label: 'معتمدة', className: 'bg-success-soft text-success' },
  REJECTED: { label: 'مرفوضة — يلزم إعادة الإرسال', className: 'bg-danger-soft text-danger' },
  CANCELLED: { label: 'ملغاة', className: 'bg-muted/40 text-muted' },
};

interface TaskForm {
  title: string;
  description: string;
  assigneeEmployeeId: string;
  dueAt: string;
}

export const RestaurantTasksPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantTaskService(), []);
  const canManage = usePermission()('restaurant.tasks.manage');
  const [tasks, setTasks] = useState<RestaurantTask[]>([]);
  const [employees, setEmployees] = useState<RestaurantTaskEmployee[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState<TaskForm>({ title: '', description: '', assigneeEmployeeId: '', dueAt: '' });
  const [evidenceTask, setEvidenceTask] = useState<RestaurantTask | null>(null);
  const [evidence, setEvidence] = useState<RestaurantTaskEvidence[]>([]);
  const [reviewTask, setReviewTask] = useState<RestaurantTask | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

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

  useEffect(() => { load(); }, [load]);

  const createTask = async () => {
    try {
      await service.createTask({
        title: form.title,
        description: form.description,
        assigneeEmployeeId: form.assigneeEmployeeId,
        dueAt: form.dueAt ? new Date(form.dueAt).toISOString() : null,
      });
      setFormOpen(false);
      setForm({ title: '', description: '', assigneeEmployeeId: '', dueAt: '' });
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
    { key: 'title', header: 'المهمة', render: (task) => <div className="font-semibold">{task.title}<div className="text-xs font-normal text-muted">{task.description}</div></div> },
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
          {canManage && task.status === 'SUBMITTED' && (
            <Button size="sm" variant="primary" leadingIcon={<ClipboardCheck size={13} />} onClick={() => setReviewTask(task)}>مراجعة واعتماد</Button>
          )}
        </div>
      ),
    },
  ];

  if (loading && tasks.length === 0) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <PageHeader
        title="مهام المطعم"
        description="إسناد المهام بموعد محدد، وإرفاق دليل التنفيذ، ثم مراجعة المدير واعتماده — جميع الانتقالات مسجلة في سجل التدقيق."
        actions={canManage ? <Button variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setFormOpen(true)}>مهمة جديدة</Button> : undefined}
      />
      {error && <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft p-3 text-sm text-danger">{error}</div>}
      <Card className="p-3">
        <DataTable
          ariaLabel="مهام المطعم"
          columns={columns}
          rows={tasks}
          rowKey={(task) => task.id}
          emptyTitle="لا توجد مهام"
          emptyDescription="ستظهر هنا المهام المسندة إليك أو إلى الفروع التي تديرها."
        />
      </Card>

      <Modal open={formOpen} onClose={() => setFormOpen(false)} title="إنشاء مهمة" size="md"
        footer={<><Button variant="secondary" onClick={() => setFormOpen(false)}>إلغاء</Button><Button variant="primary" disabled={!form.title.trim() || !form.assigneeEmployeeId} onClick={createTask}>إسناد المهمة</Button></>}>
        <div className="space-y-3">
          <FormField label="عنوان المهمة" required><input className="w-full rounded-lg border px-3 py-2" value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} /></FormField>
          <FormField label="التفاصيل"><textarea className="w-full rounded-lg border px-3 py-2" rows={3} value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></FormField>
          <FormField label="الموظف" required>
            <select className="w-full rounded-lg border bg-surface px-3 py-2" value={form.assigneeEmployeeId} onChange={(event) => setForm({ ...form, assigneeEmployeeId: event.target.value })}>
              <option value="">اختر الموظف</option>
              {employees.map((employee) => <option key={employee.employeeId} value={employee.employeeId}>{employee.name}</option>)}
            </select>
          </FormField>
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
        <FormField label="ملاحظة المراجعة (مطلوبة عند الرفض)">
          <textarea className="w-full rounded-lg border px-3 py-2" rows={3} value={reviewNote} onChange={(event) => setReviewNote(event.target.value)} />
        </FormField>
        {reviewTask && <Button className="mt-3" size="sm" variant="secondary" onClick={() => openEvidence(reviewTask)}>عرض الأدلة</Button>}
      </Modal>
    </div>
  );
};
