import React, { useMemo, useState } from 'react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { StatCard as UiStatCard } from '../../../components/ui/Card';
import {
  AlertTriangle,
  BadgeCheck,
  CheckCircle2,
  ClipboardCheck,
  FileCheck2,
  FileSignature,
  Fingerprint,
  HardHat,
  IdCard,
  PackageCheck,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Shirt,
  UserCheck,
  Warehouse,
} from 'lucide-react';

type OnboardingStatus = 'IN_PROGRESS' | 'PENDING_REQUIREMENTS' | 'READY_FOR_WORK' | 'READY_WITH_EXCEPTION';

type TaskKey =
  | 'fileReview'
  | 'contractPrep'
  | 'attendanceReg'
  | 'cardIssue'
  | 'uniformDelivery'
  | 'ppeDelivery'
  | 'factoryTraining'
  | 'commencementApproval';

interface WarehouseIssueRecord {
  id: string;
  issueNumber: string;
  warehouseName: string;
  itemName: string;
  category: 'زي عمل' | 'خوذة' | 'قفازات' | 'أحذية سلامة' | 'أخرى';
  quantity: number;
  deliveryDate: string;
  employeeAccount: string;
}

interface OnboardingRecord {
  id: string;
  employeeCode: string;
  employeeName: string;
  startDate: string;
  department: string;
  jobTitle: string;
  supervisor: string;
  trainingPlan: string;
  missingDocuments: string[];
  safetyInstructionsSigned: boolean;
  internalRegulationsSigned: boolean;
  custodyRequired: boolean;
  custodyAcknowledged: boolean;
  tasks: Record<TaskKey, boolean>;
  warehouseIssues: WarehouseIssueRecord[];
  approvedException: {
    active: boolean;
    reason: string;
    approvedBy: string;
    approvedAt: string;
  } | null;
  status: OnboardingStatus;
}

const todayStr = () => new Date().toISOString().slice(0, 10);

const INITIAL_RECORDS: OnboardingRecord[] = [
  {
    id: 'onb-1',
    employeeCode: 'EMP-2041',
    employeeName: 'أحمد محمود عبد الرحمن',
    startDate: todayStr(),
    department: 'الإنتاج - خط الفرز',
    jobTitle: 'فني تشغيل ماكينات',
    supervisor: 'م. خالد السيد',
    trainingPlan: 'خطة تعريف المصنع والسلامة المهنية (3 أيام)',
    missingDocuments: ['فيش وتشبيه', 'شهادة الخدمة العسكرية'],
    safetyInstructionsSigned: true,
    internalRegulationsSigned: true,
    custodyRequired: true,
    custodyAcknowledged: false,
    tasks: {
      fileReview: false,
      contractPrep: true,
      attendanceReg: true,
      cardIssue: false,
      uniformDelivery: true,
      ppeDelivery: false,
      factoryTraining: false,
      commencementApproval: false,
    },
    warehouseIssues: [
      {
        id: 'wh-101',
        issueNumber: 'ISS-PPE-0041',
        warehouseName: 'مخزن مهمات الوقاية',
        itemName: 'زي عمل موحد (أفرول)',
        category: 'زي عمل',
        quantity: 2,
        deliveryDate: todayStr(),
        employeeAccount: 'EMP-2041 - أحمد محمود عبد الرحمن',
      },
    ],
    approvedException: null,
    status: 'PENDING_REQUIREMENTS',
  },
  {
    id: 'onb-2',
    employeeCode: 'EMP-2042',
    employeeName: 'سارة علي حسن',
    startDate: todayStr(),
    department: 'مراقبة الجودة',
    jobTitle: 'مفتش جودة أول',
    supervisor: 'م. نهى إبراهيم',
    trainingPlan: 'برنامج معايير الجودة والسلامة المخبرية',
    missingDocuments: [],
    safetyInstructionsSigned: true,
    internalRegulationsSigned: true,
    custodyRequired: false,
    custodyAcknowledged: true,
    tasks: {
      fileReview: true,
      contractPrep: true,
      attendanceReg: true,
      cardIssue: true,
      uniformDelivery: true,
      ppeDelivery: true,
      factoryTraining: true,
      commencementApproval: true,
    },
    warehouseIssues: [
      {
        id: 'wh-102',
        issueNumber: 'ISS-PPE-0038',
        warehouseName: 'مخزن مهمات الوقاية',
        itemName: 'خوذة سلامة + قفازات + حذاء سيفتي',
        category: 'أخرى',
        quantity: 3,
        deliveryDate: todayStr(),
        employeeAccount: 'EMP-2042 - سارة علي حسن',
      },
    ],
    approvedException: null,
    status: 'READY_FOR_WORK',
  },
];

const TASK_DEFINITIONS: Array<{
  key: TaskKey;
  taskLabel: string;
  buttonLabel: string;
  mandatory: boolean;
  icon: React.FC<{ className?: string }>;
}> = [
  { key: 'fileReview', taskLabel: 'مراجعة الملف', buttonLabel: 'مراجعة واكتمال', mandatory: true, icon: FileCheck2 },
  { key: 'contractPrep', taskLabel: 'تجهيز العقد', buttonLabel: 'إنشاء العقد', mandatory: true, icon: FileSignature },
  { key: 'attendanceReg', taskLabel: 'التسجيل في الحضور', buttonLabel: 'ربط البصمة', mandatory: true, icon: Fingerprint },
  { key: 'cardIssue', taskLabel: 'إصدار البطاقة', buttonLabel: 'إصدار كارت', mandatory: true, icon: IdCard },
  { key: 'uniformDelivery', taskLabel: 'تسليم الزي', buttonLabel: 'تسجيل التسليم', mandatory: true, icon: Shirt },
  { key: 'ppeDelivery', taskLabel: 'تسليم معدات الوقاية', buttonLabel: 'صرف مهمات', mandatory: true, icon: HardHat },
  { key: 'factoryTraining', taskLabel: 'تدريب تعريف المصنع', buttonLabel: 'تسجيل التدريب', mandatory: true, icon: ClipboardCheck },
  { key: 'commencementApproval', taskLabel: 'اعتماد المباشرة', buttonLabel: 'اعتماد بدء العمل', mandatory: true, icon: BadgeCheck },
];

const STATUS_META: Record<OnboardingStatus, { label: string; cls: string }> = {
  IN_PROGRESS: { label: 'قيد التهيئة', cls: 'bg-accent-soft text-primary border-accent-border' },
  PENDING_REQUIREMENTS: { label: 'معلق - نواقص إلزامية', cls: 'bg-warning-soft text-warning border-warning-border' },
  READY_FOR_WORK: { label: 'جاهز للعمل', cls: 'bg-success-soft text-success border-success-border' },
  READY_WITH_EXCEPTION: { label: 'جاهز للعمل (باستثناء معتمد)', cls: 'bg-success-soft text-success border-success-border' },
};

const MANDATORY_PRE_APPROVAL_KEYS: TaskKey[] = [
  'fileReview',
  'contractPrep',
  'attendanceReg',
  'cardIssue',
  'uniformDelivery',
  'ppeDelivery',
  'factoryTraining',
];

const isAllMandatoryCompleted = (rec: OnboardingRecord): boolean => {
  const tasksDone = MANDATORY_PRE_APPROVAL_KEYS.every((k) => rec.tasks[k]);
  const docsDone = rec.missingDocuments.length === 0;
  const safetyDone = rec.safetyInstructionsSigned && rec.internalRegulationsSigned;
  const custodyDone = !rec.custodyRequired || rec.custodyAcknowledged;
  return tasksDone && docsDone && safetyDone && custodyDone;
};

export const EmployeeOnboardingPage: React.FC = () => {
  const [records, setRecords] = useState<OnboardingRecord[]>(INITIAL_RECORDS);
  const [selectedId, setSelectedId] = useState<string>(INITIAL_RECORDS[0].id);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Warehouse issue modal state
  const [warehouseModalOpen, setWarehouseModalOpen] = useState(false);
  const [warehouseMode, setWarehouseMode] = useState<'uniform' | 'ppe'>('ppe');
  const [issueForm, setIssueForm] = useState({
    itemName: 'خوذة سلامة صناعية',
    category: 'خوذة' as WarehouseIssueRecord['category'],
    quantity: 1,
    deliveryDate: todayStr(),
  });

  // Exception modal state
  const [exceptionModalOpen, setExceptionModalOpen] = useState(false);
  const [exceptionForm, setExceptionForm] = useState({ reason: '', approvedBy: 'مدير الموارد البشرية' });

  // New onboarding modal state
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [newForm, setNewForm] = useState({
    employeeCode: '',
    employeeName: '',
    startDate: todayStr(),
    department: '',
    jobTitle: '',
    supervisor: '',
    trainingPlan: 'خطة تعريف المصنع والسلامة المهنية',
    custodyRequired: false,
  });

  const selected = useMemo(
    () => records.find((r) => r.id === selectedId) || records[0] || null,
    [records, selectedId]
  );

  const stats = useMemo(() => {
    const total = records.length;
    const ready = records.filter((r) => r.status === 'READY_FOR_WORK' || r.status === 'READY_WITH_EXCEPTION').length;
    const pending = records.filter((r) => r.status === 'PENDING_REQUIREMENTS').length;
    const inProgress = records.filter((r) => r.status === 'IN_PROGRESS').length;
    return { total, ready, pending, inProgress };
  }, [records]);

  const updateRecord = (id: string, updater: (rec: OnboardingRecord) => OnboardingRecord) => {
    setRecords((prev) => prev.map((r) => (r.id === id ? updater(r) : r)));
  };

  const handleTaskAction = (rec: OnboardingRecord, key: TaskKey) => {
    setError(null);
    setNotice(null);

    if (key === 'uniformDelivery') {
      setWarehouseMode('uniform');
      setIssueForm({
        itemName: 'زي عمل موحد',
        category: 'زي عمل',
        quantity: 2,
        deliveryDate: todayStr(),
      });
      setWarehouseModalOpen(true);
      return;
    }

    if (key === 'ppeDelivery') {
      setWarehouseMode('ppe');
      setIssueForm({
        itemName: 'خوذة + قفازات + حذاء سلامة',
        category: 'خوذة',
        quantity: 1,
        deliveryDate: todayStr(),
      });
      setWarehouseModalOpen(true);
      return;
    }

    if (key === 'commencementApproval') {
      const mandatoryOk = isAllMandatoryCompleted(rec);
      const hasException = Boolean(rec.approvedException?.active);
      if (!mandatoryOk && !hasException) {
        setError('لا يمكن تحويل حالة الموظف إلى «جاهز للعمل» قبل اكتمال جميع المتطلبات الإلزامية أو وجود استثناء معتمد.');
        return;
      }
      updateRecord(rec.id, (prev) => ({
        ...prev,
        tasks: { ...prev.tasks, commencementApproval: true },
        status: hasException && !mandatoryOk ? 'READY_WITH_EXCEPTION' : 'READY_FOR_WORK',
      }));
      setNotice(`تم اعتماد مباشرة العمل للموظف ${rec.employeeName} وأصبح جاهزًا للظهور في جداول الإنتاج والورديات.`);
      return;
    }

    updateRecord(rec.id, (prev) => {
      const nextTasks = { ...prev.tasks, [key]: true };
      const nextMissing = key === 'fileReview' ? [] : prev.missingDocuments;
      return {
        ...prev,
        tasks: nextTasks,
        missingDocuments: nextMissing,
        status: prev.status === 'PENDING_REQUIREMENTS' ? 'IN_PROGRESS' : prev.status,
      };
    });
    const def = TASK_DEFINITIONS.find((t) => t.key === key);
    setNotice(`تم تنفيذ مهمة «${def?.taskLabel || key}» بنجاح.`);
  };

  const handleConfirmWarehouseIssue = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    const issueNumber = `ISS-PPE-${String(Math.floor(1000 + Math.random() * 9000))}`;
    const newIssue: WarehouseIssueRecord = {
      id: `wh-${Date.now()}`,
      issueNumber,
      warehouseName: 'مخزن مهمات الوقاية',
      itemName: issueForm.itemName,
      category: issueForm.category,
      quantity: Number(issueForm.quantity) || 1,
      deliveryDate: issueForm.deliveryDate,
      employeeAccount: `${selected.employeeCode} - ${selected.employeeName}`,
    };

    updateRecord(selected.id, (prev) => ({
      ...prev,
      warehouseIssues: [newIssue, ...prev.warehouseIssues],
      tasks: {
        ...prev.tasks,
        uniformDelivery: warehouseMode === 'uniform' ? true : prev.tasks.uniformDelivery,
        ppeDelivery: warehouseMode === 'ppe' ? true : prev.tasks.ppeDelivery,
      },
    }));
    setWarehouseModalOpen(false);
    setNotice(`تم تسجيل حركة صرف فعلية (${issueNumber}) من مخزن مهمات الوقاية على حساب الموظف.`);
  };

  const handleSaveException = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected || !exceptionForm.reason.trim()) return;
    updateRecord(selected.id, (prev) => ({
      ...prev,
      approvedException: {
        active: true,
        reason: exceptionForm.reason.trim(),
        approvedBy: exceptionForm.approvedBy.trim() || 'مدير الموارد البشرية',
        approvedAt: todayStr(),
      },
    }));
    setExceptionModalOpen(false);
    setExceptionForm({ reason: '', approvedBy: 'مدير الموارد البشرية' });
    setNotice('تم تسجيل استثناء معتمد، ويمكن الآن اعتماد بدء العمل.');
  };

  const handleCreateOnboarding = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newForm.employeeName.trim() || !newForm.department.trim()) return;
    const id = `onb-${Date.now()}`;
    const created: OnboardingRecord = {
      id,
      employeeCode: newForm.employeeCode.trim() || `EMP-${Math.floor(2100 + Math.random() * 900)}`,
      employeeName: newForm.employeeName.trim(),
      startDate: newForm.startDate,
      department: newForm.department.trim(),
      jobTitle: newForm.jobTitle.trim() || 'موظف جديد',
      supervisor: newForm.supervisor.trim() || 'غير محدد',
      trainingPlan: newForm.trainingPlan.trim(),
      missingDocuments: ['صورة البطاقة', 'مسوغات التعيين'],
      safetyInstructionsSigned: false,
      internalRegulationsSigned: false,
      custodyRequired: newForm.custodyRequired,
      custodyAcknowledged: !newForm.custodyRequired,
      tasks: {
        fileReview: false,
        contractPrep: false,
        attendanceReg: false,
        cardIssue: false,
        uniformDelivery: false,
        ppeDelivery: false,
        factoryTraining: false,
        commencementApproval: false,
      },
      warehouseIssues: [],
      approvedException: null,
      status: 'IN_PROGRESS',
    };
    setRecords((prev) => [created, ...prev]);
    setSelectedId(id);
    setNewModalOpen(false);
    setNotice(`تمت إضافة ${created.employeeName} إلى شاشة مباشرة العمل والتهيئة.`);
  };

  return (
    <div className="space-y-6 p-4 md:p-6" dir="rtl">
      <PageHeader
        title="مباشرة العمل وتهيئة الموظف (Onboarding)"
        description="ضمان جاهزية الموظف الجديد فعليًا للعمل قبل ظهوره في جداول الإنتاج والورديات"
        actions={
          <button
            type="button"
            onClick={() => setNewModalOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white hover:opacity-90"
          >
            <Plus className="h-4 w-4" />
            إضافة موظف للتهيئة
          </button>
        }
      />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <UiStatCard label="إجمالي الموظفين الجدد" value={stats.total} icon={<UserCheck className="h-5 w-5" />} />
        <UiStatCard label="جاهز للعمل" value={stats.ready} tone="success" icon={<BadgeCheck className="h-5 w-5" />} />
        <UiStatCard label="قيد التهيئة" value={stats.inProgress} icon={<ClipboardCheck className="h-5 w-5" />} />
        <UiStatCard label="معلق - نواقص" value={stats.pending} tone="warning" icon={<AlertTriangle className="h-5 w-5" />} />
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger">
          <ShieldAlert className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-success-border bg-success-soft px-4 py-3 text-sm text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Employees List */}
        <div className="lg:col-span-4 space-y-3">
          <div className="rounded-xl border border-line bg-surface p-4">
            <h2 className="mb-3 text-sm font-semibold text-ink">قائمة الموظفين قيد التهيئة</h2>
            <div className="space-y-2">
              {records.map((rec) => {
                const active = rec.id === selected?.id;
                const meta = STATUS_META[rec.status];
                return (
                  <button
                    key={rec.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(rec.id);
                      setError(null);
                      setNotice(null);
                    }}
                    className={`w-full rounded-lg border p-3 text-right transition ${
                      active ? 'border-primary bg-accent-soft/40' : 'border-line bg-surface hover:bg-surface-sunken'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-ink">{rec.employeeName}</span>
                      <span className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${meta.cls}`}>
                        {meta.label}
                      </span>
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      {rec.employeeCode} • {rec.department} • {rec.jobTitle}
                    </div>
                    <div className="mt-1 text-xs text-muted">تاريخ المباشرة: {rec.startDate}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Selected Employee Details */}
        {selected && (
          <div className="lg:col-span-8 space-y-6">
            {/* Core Data Card */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
                <div>
                  <h2 className="text-lg font-semibold text-ink">{selected.employeeName}</h2>
                  <p className="text-xs text-muted">
                    كود الموظف: {selected.employeeCode} | المشرف المسؤول: {selected.supervisor}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`rounded-full border px-3 py-1 text-xs font-semibold ${STATUS_META[selected.status].cls}`}>
                    {STATUS_META[selected.status].label}
                  </span>
                  {selected.status !== 'READY_FOR_WORK' && selected.status !== 'READY_WITH_EXCEPTION' && (
                    <button
                      type="button"
                      onClick={() => setExceptionModalOpen(true)}
                      className="rounded-lg border border-warning-border bg-warning-soft px-3 py-1 text-xs font-medium text-warning hover:opacity-90"
                    >
                      تسجيل استثناء معتمد
                    </button>
                  )}
                </div>
              </div>

              <div className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
                <div className="rounded-lg bg-surface-sunken p-3">
                  <div className="text-xs text-muted">تاريخ مباشرة العمل</div>
                  <div className="mt-0.5 font-medium text-ink">{selected.startDate}</div>
                </div>
                <div className="rounded-lg bg-surface-sunken p-3">
                  <div className="text-xs text-muted">القسم</div>
                  <div className="mt-0.5 font-medium text-ink">{selected.department}</div>
                </div>
                <div className="rounded-lg bg-surface-sunken p-3">
                  <div className="text-xs text-muted">الوظيفة</div>
                  <div className="mt-0.5 font-medium text-ink">{selected.jobTitle}</div>
                </div>
                <div className="rounded-lg bg-surface-sunken p-3 sm:col-span-2">
                  <div className="text-xs text-muted">خطة التدريب الأولي</div>
                  <div className="mt-0.5 font-medium text-ink">{selected.trainingPlan}</div>
                </div>
                <div className="rounded-lg bg-surface-sunken p-3">
                  <div className="text-xs text-muted">الظهور في الإنتاج والورديات</div>
                  <div className="mt-0.5 font-medium text-ink">
                    {selected.status === 'READY_FOR_WORK' || selected.status === 'READY_WITH_EXCEPTION'
                      ? 'مُفعّل (يظهر في الجداول)'
                      : 'محجوب لحين الجاهزية'}
                  </div>
                </div>
              </div>

              {/* Acknowledgments & Missing Docs */}
              <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="rounded-lg border border-line p-3">
                  <div className="text-xs font-semibold text-ink">المستندات الناقصة</div>
                  {selected.missingDocuments.length === 0 ? (
                    <div className="mt-1 text-xs text-success">لا توجد مستندات ناقصة</div>
                  ) : (
                    <ul className="mt-1 list-inside list-disc text-xs text-warning">
                      {selected.missingDocuments.map((doc) => (
                        <li key={doc}>{doc}</li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="rounded-lg border border-line p-3 space-y-2 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.safetyInstructionsSigned}
                      onChange={(e) =>
                        updateRecord(selected.id, (p) => ({ ...p, safetyInstructionsSigned: e.target.checked }))
                      }
                    />
                    <span>تعليمات السلامة</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selected.internalRegulationsSigned}
                      onChange={(e) =>
                        updateRecord(selected.id, (p) => ({ ...p, internalRegulationsSigned: e.target.checked }))
                      }
                    />
                    <span>استلام اللائحة الداخلية</span>
                  </label>
                  {selected.custodyRequired && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selected.custodyAcknowledged}
                        onChange={(e) =>
                          updateRecord(selected.id, (p) => ({ ...p, custodyAcknowledged: e.target.checked }))
                        }
                      />
                      <span>إقرار استلام العهدة</span>
                    </label>
                  )}
                </div>
              </div>

              {selected.approvedException?.active && (
                <div className="mt-4 rounded-lg border border-warning-border bg-warning-soft p-3 text-xs text-warning">
                  <div className="font-semibold">استثناء معتمد: {selected.approvedException.reason}</div>
                  <div>المُعتمد: {selected.approvedException.approvedBy} • التاريخ: {selected.approvedException.approvedAt}</div>
                </div>
              )}
            </div>

            {/* Tasks & Buttons */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <h3 className="mb-3 text-sm font-semibold text-ink">المهام وإجراءات التهيئة</h3>
              <div className="divide-y divide-line">
                {TASK_DEFINITIONS.map((task) => {
                  const Icon = task.icon;
                  const done = selected.tasks[task.key];
                  return (
                    <div key={task.key} className="flex items-center justify-between gap-3 py-3">
                      <div className="flex items-center gap-3">
                        <div className={`rounded-lg p-2 ${done ? 'bg-success-soft text-success' : 'bg-surface-sunken text-muted'}`}>
                          <Icon className="h-4 w-4" />
                        </div>
                        <div>
                          <div className="text-sm font-medium text-ink">{task.taskLabel}</div>
                          <div className="text-xs text-muted">{done ? 'مكتمل' : 'قيد الانتظار'}</div>
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={done}
                        onClick={() => handleTaskAction(selected, task.key)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                          done
                            ? 'bg-success-soft text-success cursor-default'
                            : 'bg-primary text-white hover:opacity-90'
                        }`}
                      >
                        {done ? 'تم التنفيذ ✓' : task.buttonLabel}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Warehouse PPE & Uniform Issues */}
            <div className="rounded-xl border border-line bg-surface p-5">
              <div className="mb-3 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Warehouse className="h-4 w-4 text-primary" />
                  <h3 className="text-sm font-semibold text-ink">حركات الصرف من مخزن مهمات الوقاية</h3>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setWarehouseMode('ppe');
                    setWarehouseModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-line px-3 py-1 text-xs font-medium text-ink hover:bg-surface-sunken"
                >
                  <PackageCheck className="h-3.5 w-3.5" />
                  صرف مهمات جديد
                </button>
              </div>
              {selected.warehouseIssues.length === 0 ? (
                <p className="text-xs text-muted">لم يتم تسجيل حركات صرف من مخزن مهمات الوقاية لهذا الموظف بعد.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-right text-xs">
                    <thead className="border-b border-line text-muted">
                      <tr>
                        <th className="py-2">رقم الإذن</th>
                        <th className="py-2">المخزن</th>
                        <th className="py-2">الصنف</th>
                        <th className="py-2">الكمية</th>
                        <th className="py-2">تاريخ التسليم</th>
                        <th className="py-2">حساب الموظف المستلم</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {selected.warehouseIssues.map((wh) => (
                        <tr key={wh.id}>
                          <td className="py-2 font-medium text-ink">{wh.issueNumber}</td>
                          <td className="py-2 text-muted">{wh.warehouseName}</td>
                          <td className="py-2 text-ink">{wh.itemName}</td>
                          <td className="py-2 text-ink">{wh.quantity}</td>
                          <td className="py-2 text-muted">{wh.deliveryDate}</td>
                          <td className="py-2 text-muted">{wh.employeeAccount}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Warehouse Issue Modal */}
      {warehouseModalOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" dir="rtl">
          <form onSubmit={handleConfirmWarehouseIssue} className="w-full max-w-md rounded-xl bg-surface p-5 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h3 className="text-sm font-semibold text-ink">صرف من مخزن مهمات الوقاية</h3>
              <button type="button" onClick={() => setWarehouseModalOpen(false)} className="text-xs text-muted">إغلاق</button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-muted">حساب الموظف المستلم</label>
                <input
                  type="text"
                  readOnly
                  value={`${selected.employeeCode} - ${selected.employeeName}`}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-muted">الفئة</label>
                <select
                  value={issueForm.category}
                  onChange={(e) => setIssueForm((p) => ({ ...p, category: e.target.value as WarehouseIssueRecord['category'] }))}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                >
                  <option value="زي عمل">زي عمل</option>
                  <option value="خوذة">خوذة</option>
                  <option value="قفازات">قفازات</option>
                  <option value="أحذية سلامة">أحذية سلامة</option>
                  <option value="أخرى">أخرى</option>
                </select>
              </div>
              <div>
                <label className="mb-1 block text-muted">الصنف</label>
                <input
                  type="text"
                  required
                  value={issueForm.itemName}
                  onChange={(e) => setIssueForm((p) => ({ ...p, itemName: e.target.value }))}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-muted">الكمية</label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={issueForm.quantity}
                    onChange={(e) => setIssueForm((p) => ({ ...p, quantity: Number(e.target.value) }))}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-muted">تاريخ التسليم</label>
                  <input
                    type="date"
                    required
                    value={issueForm.deliveryDate}
                    onChange={(e) => setIssueForm((p) => ({ ...p, deliveryDate: e.target.value }))}
                    className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                  />
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setWarehouseModalOpen(false)} className="rounded-lg border border-line px-4 py-2 text-xs">
                إلغاء
              </button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-white">
                تأكيد الصرف المخزني
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Exception Modal */}
      {exceptionModalOpen && selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" dir="rtl">
          <form onSubmit={handleSaveException} className="w-full max-w-md rounded-xl bg-surface p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-semibold text-ink">تسجيل استثناء معتمد لمباشرة العمل</h3>
            <div className="space-y-3 text-xs">
              <div>
                <label className="mb-1 block text-muted">سبب الاستثناء</label>
                <textarea
                  required
                  rows={3}
                  value={exceptionForm.reason}
                  onChange={(e) => setExceptionForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="مثال: استكمال الفيش الجنائي خلال 7 أيام بموافقة مدير المصنع"
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                />
              </div>
              <div>
                <label className="mb-1 block text-muted">المُعتمد</label>
                <input
                  type="text"
                  required
                  value={exceptionForm.approvedBy}
                  onChange={(e) => setExceptionForm((p) => ({ ...p, approvedBy: e.target.value }))}
                  className="w-full rounded-lg border border-line bg-surface px-3 py-2 text-ink"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setExceptionModalOpen(false)} className="rounded-lg border border-line px-4 py-2 text-xs">
                إلغاء
              </button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-white">
                حفظ الاستثناء
              </button>
            </div>
          </form>
        </div>
      )}

      {/* New Onboarding Modal */}
      {newModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" dir="rtl">
          <form onSubmit={handleCreateOnboarding} className="w-full max-w-lg rounded-xl bg-surface p-5 shadow-xl space-y-4">
            <h3 className="text-sm font-semibold text-ink">إضافة موظف جديد للتهيئة</h3>
            <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
              <input
                type="text"
                placeholder="كود الموظف (اختياري)"
                value={newForm.employeeCode}
                onChange={(e) => setNewForm((p) => ({ ...p, employeeCode: e.target.value }))}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <input
                type="text"
                required
                placeholder="اسم الموظف الجديد"
                value={newForm.employeeName}
                onChange={(e) => setNewForm((p) => ({ ...p, employeeName: e.target.value }))}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <input
                type="date"
                required
                value={newForm.startDate}
                onChange={(e) => setNewForm((p) => ({ ...p, startDate: e.target.value }))}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <input
                type="text"
                required
                placeholder="القسم"
                value={newForm.department}
                onChange={(e) => setNewForm((p) => ({ ...p, department: e.target.value }))}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <input
                type="text"
                placeholder="الوظيفة"
                value={newForm.jobTitle}
                onChange={(e) => setNewForm((p) => ({ ...p, jobTitle: e.target.value }))}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <input
                type="text"
                placeholder="المشرف المسؤول"
                value={newForm.supervisor}
                onChange={(e) => setNewForm((p) => ({ ...p, supervisor: e.target.value }))}
                className="rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <input
                type="text"
                placeholder="خطة التدريب الأولي"
                value={newForm.trainingPlan}
                onChange={(e) => setNewForm((p) => ({ ...p, trainingPlan: e.target.value }))}
                className="sm:col-span-2 rounded-lg border border-line bg-surface px-3 py-2 text-ink"
              />
              <label className="sm:col-span-2 flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={newForm.custodyRequired}
                  onChange={(e) => setNewForm((p) => ({ ...p, custodyRequired: e.target.checked }))}
                />
                <span>يتطلب إقرار استلام عهدة</span>
              </label>
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNewModalOpen(false)} className="rounded-lg border border-line px-4 py-2 text-xs">
                إلغاء
              </button>
              <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-xs font-medium text-white">
                حفظ
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
