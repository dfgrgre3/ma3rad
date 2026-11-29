import React, { useEffect, useState } from 'react';
import {
  GitBranch,
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  UserCheck,
  Play,
  Power,
  CheckCircle2,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';

export interface WorkflowStage {
  id: string;
  name: string;
  actionLabel: string;
  approverRole: string;
  backupApproverRole: string;
  targetHours: number;
  escalateOnDelay: boolean;
  skipCondition: string;
}

export interface ApprovalWorkflowDefinition {
  id: string;
  name: string;
  transactionType: string;
  mode: 'SEQUENTIAL' | 'PARALLEL';
  isActive: boolean;
  stages: WorkflowStage[];
  decisionLog: Array<{ at: string; summary: string }>;
}

const STORAGE_KEY = 'hr_approval_workflows_v1';

const DEFAULT_WORKFLOWS: ApprovalWorkflowDefinition[] = [
  {
    id: 'wf-salary-change',
    name: 'مسار اعتماد تغيير الراتب',
    transactionType: 'طلب تغيير راتب',
    mode: 'SEQUENTIAL',
    isActive: true,
    stages: [
      {
        id: 'st-1',
        name: 'المرحلة الأولى',
        actionLabel: 'مراجعة',
        approverRole: 'مدير الإدارة',
        backupApproverRole: 'نائب مدير الإدارة',
        targetHours: 24,
        escalateOnDelay: true,
        skipCondition: 'لا يوجد',
      },
      {
        id: 'st-2',
        name: 'المرحلة الثانية',
        actionLabel: 'مراجعة',
        approverRole: 'مدير الموارد البشرية',
        backupApproverRole: 'مسؤول شؤون العاملين',
        targetHours: 24,
        escalateOnDelay: true,
        skipCondition: 'لا يوجد',
      },
      {
        id: 'st-3',
        name: 'المرحلة الثالثة',
        actionLabel: 'مراجعة الأثر المالي',
        approverRole: 'المدير المالي',
        backupApproverRole: 'المالية',
        targetHours: 48,
        escalateOnDelay: true,
        skipCondition: 'تجاوز إذا كانت الزيادة أقل من 5%',
      },
      {
        id: 'st-4',
        name: 'المرحلة الأخيرة',
        actionLabel: 'اعتماد نهائي',
        approverRole: 'المدير العام',
        backupApproverRole: 'مدير المصنع',
        targetHours: 48,
        escalateOnDelay: false,
        skipCondition: 'لا يوجد',
      },
    ],
    decisionLog: [
      { at: new Date().toISOString(), summary: 'تم إنشاء المسار الافتراضي لطلبات تغيير الراتب' },
    ],
  },
];

export const ApprovalWorkflowsPage: React.FC = () => {
  const toast = useToast();
  const [workflows, setWorkflows] = useState<ApprovalWorkflowDefinition[]>([]);
  const [selectedId, setSelectedId] = useState<string>('');
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed: ApprovalWorkflowDefinition[] = raw ? JSON.parse(raw) : DEFAULT_WORKFLOWS;
      const list = parsed.length > 0 ? parsed : DEFAULT_WORKFLOWS;
      setWorkflows(list);
      setSelectedId(list[0].id);
    } catch {
      setWorkflows(DEFAULT_WORKFLOWS);
      setSelectedId(DEFAULT_WORKFLOWS[0].id);
    }
  }, []);

  const saveWorkflows = (next: ApprovalWorkflowDefinition[]) => {
    setWorkflows(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  };

  const selected = workflows.find((w) => w.id === selectedId) || workflows[0] || null;

  const updateSelected = (updater: (wf: ApprovalWorkflowDefinition) => ApprovalWorkflowDefinition) => {
    if (!selected) return;
    const next = workflows.map((w) => (w.id === selected.id ? updater(w) : w));
    saveWorkflows(next);
  };

  const handleCreateWorkflow = () => {
    const newWf: ApprovalWorkflowDefinition = {
      id: `wf-${Date.now()}`,
      name: 'مسار اعتماد جديد',
      transactionType: 'طلب إجازة',
      mode: 'SEQUENTIAL',
      isActive: true,
      stages: [
        {
          id: `st-${Date.now()}`,
          name: 'المرحلة الأولى',
          actionLabel: 'مراجعة واعتماد',
          approverRole: 'المدير المباشر',
          backupApproverRole: 'مدير HR',
          targetHours: 24,
          escalateOnDelay: true,
          skipCondition: 'لا يوجد',
        },
      ],
      decisionLog: [{ at: new Date().toISOString(), summary: 'تم إنشاء مسار اعتماد جديد' }],
    };
    const next = [newWf, ...workflows];
    saveWorkflows(next);
    setSelectedId(newWf.id);
    toast.success('تم إنشاء مسار اعتماد جديد');
  };

  const handleAddStage = () => {
    if (!selected) return;
    const stage: WorkflowStage = {
      id: `st-${Date.now()}`,
      name: `المرحلة ${selected.stages.length + 1}`,
      actionLabel: 'مراجعة',
      approverRole: 'مدير الموارد البشرية',
      backupApproverRole: 'مسؤول النظام',
      targetHours: 24,
      escalateOnDelay: true,
      skipCondition: 'لا يوجد',
    };
    updateSelected((wf) => ({
      ...wf,
      stages: [...wf.stages, stage],
      decisionLog: [{ at: new Date().toISOString(), summary: `إضافة مرحلة: ${stage.name}` }, ...wf.decisionLog],
    }));
  };

  const handleDeleteStage = (stageId: string) => {
    if (!selected) return;
    if (selected.stages.length <= 1) {
      toast.error('يجب أن يحتوي المسار على مرحلة واحدة على الأقل');
      return;
    }
    updateSelected((wf) => ({
      ...wf,
      stages: wf.stages.filter((s) => s.id !== stageId),
      decisionLog: [{ at: new Date().toISOString(), summary: 'تم حذف مرحلة من المسار' }, ...wf.decisionLog],
    }));
  };

  const handleMoveStage = (index: number, dir: -1 | 1) => {
    if (!selected) return;
    const targetIndex = index + dir;
    if (targetIndex < 0 || targetIndex >= selected.stages.length) return;
    const nextStages = [...selected.stages];
    const [moved] = nextStages.splice(index, 1);
    nextStages.splice(targetIndex, 0, moved);
    updateSelected((wf) => ({ ...wf, stages: nextStages }));
  };

  const handleTestWorkflow = () => {
    if (!selected) return;
    if (selected.stages.length === 0) {
      setTestResult('فشل الاختبار: لا توجد مراحل في المسار.');
      return;
    }
    const summary = `نجح اختبار "${selected.name}" (${selected.mode === 'SEQUENTIAL' ? 'متسلسل' : 'متوازٍ'}) عبر ${selected.stages.length} مراحل: ${selected.stages.map((s) => s.approverRole).join(' ← ')}.`;
    setTestResult(summary);
    updateSelected((wf) => ({
      ...wf,
      decisionLog: [{ at: new Date().toISOString(), summary: 'تم اختبار المسار بنجاح' }, ...wf.decisionLog],
    }));
    toast.success('تم اختبار المسار بنجاح');
  };

  const handleToggleActive = () => {
    if (!selected) return;
    const nextState = !selected.isActive;
    updateSelected((wf) => ({
      ...wf,
      isActive: nextState,
      decisionLog: [
        { at: new Date().toISOString(), summary: nextState ? 'تم تفعيل المسار' : 'تم إيقاف المسار' },
        ...wf.decisionLog,
      ],
    }));
    toast.success(nextState ? 'تم تفعيل المسار' : 'تم إيقاف المسار');
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="محرك مسارات الموافقات (Approval Workflow)"
        description="إعداد مسارات الاعتماد الموحدة، المراحل، المسؤولين والبدلاء، التصعيد، وشروط التجاوز"
        icon={<GitBranch className="w-5 h-5 text-primary" />}
        actions={
          <button
            onClick={handleCreateWorkflow}
            className="px-3 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 flex items-center gap-1.5"
          >
            <Plus className="w-4 h-4" />
            إنشاء مسار
          </button>
        }
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* قائمة المسارات */}
        <div className="lg:col-span-4 space-y-2">
          {workflows.map((wf) => (
            <button
              key={wf.id}
              onClick={() => {
                setSelectedId(wf.id);
                setTestResult(null);
              }}
              className={`w-full text-right p-4 rounded-2xl border transition ${
                selected?.id === wf.id
                  ? 'bg-primary/5 border-primary'
                  : 'bg-surface border-line hover:border-line-strong'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">{wf.name}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-lg font-bold border ${
                    wf.isActive
                      ? 'bg-success-soft text-success border-success-border'
                      : 'bg-surface-sunken text-muted border-line'
                  }`}
                >
                  {wf.isActive ? 'مفعل' : 'متوقف'}
                </span>
              </div>
              <p className="text-xs text-muted mt-1">
                {wf.transactionType} · {wf.stages.length} مراحل · {wf.mode === 'SEQUENTIAL' ? 'متسلسل' : 'متوازٍ'}
              </p>
            </button>
          ))}
        </div>

        {/* تفاصيل المسار المحدد */}
        {selected && (
          <div className="lg:col-span-8 space-y-4">
            <div className="bg-surface border border-line rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="text-sm font-bold text-ink">إعدادات المسار</h3>
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    onClick={handleTestWorkflow}
                    className="px-3 py-1.5 rounded-xl bg-primary/10 text-primary text-xs font-semibold hover:bg-primary/20 flex items-center gap-1"
                  >
                    <Play className="w-3.5 h-3.5" />
                    اختبار المسار
                  </button>
                  <button
                    onClick={handleToggleActive}
                    className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1 ${
                      selected.isActive
                        ? 'bg-danger-soft text-danger border-danger-border'
                        : 'bg-success-soft text-success border-success-border'
                    }`}
                  >
                    <Power className="w-3.5 h-3.5" />
                    {selected.isActive ? 'إيقاف' : 'تفعيل'}
                  </button>
                </div>
              </div>

              {testResult && (
                <div className="p-3 rounded-xl bg-success-soft border border-success-border text-success text-xs flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{testResult}</span>
                </div>
              )}

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div>
                  <label className="text-[11px] text-muted block mb-1">اسم المسار</label>
                  <input
                    value={selected.name}
                    onChange={(e) => updateSelected((wf) => ({ ...wf, name: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted block mb-1">نوع المعاملة</label>
                  <input
                    value={selected.transactionType}
                    onChange={(e) => updateSelected((wf) => ({ ...wf, transactionType: e.target.value }))}
                    className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="text-[11px] text-muted block mb-1">نمط الاعتماد</label>
                  <select
                    value={selected.mode}
                    onChange={(e) =>
                      updateSelected((wf) => ({ ...wf, mode: e.target.value as 'SEQUENTIAL' | 'PARALLEL' }))
                    }
                    className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink"
                  >
                    <option value="SEQUENTIAL">متسلسل (مرحلة تلو الأخرى)</option>
                    <option value="PARALLEL">متوازٍ (جميع المراحل معاً)</option>
                  </select>
                </div>
              </div>
            </div>

            {/* المراحل */}
            <div className="bg-surface border border-line rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-ink">مراحل الاعتماد ({selected.stages.length})</h3>
                <button
                  onClick={handleAddStage}
                  className="px-3 py-1.5 rounded-xl bg-surface-muted border border-line text-xs font-semibold text-ink hover:bg-surface-sunken flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  إضافة مرحلة
                </button>
              </div>

              <div className="space-y-3">
                {selected.stages.map((stage, idx) => (
                  <div key={stage.id} className="p-4 rounded-xl bg-surface-muted border border-line space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-primary">
                        #{idx + 1} · {stage.name}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => handleMoveStage(idx, -1)}
                          disabled={idx === 0}
                          title="تحريك لأعلى"
                          className="p-1.5 rounded-lg bg-surface border border-line text-ink disabled:opacity-40"
                        >
                          <ArrowUp className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleMoveStage(idx, 1)}
                          disabled={idx === selected.stages.length - 1}
                          title="تحريك لأسفل"
                          className="p-1.5 rounded-lg bg-surface border border-line text-ink disabled:opacity-40"
                        >
                          <ArrowDown className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDeleteStage(stage.id)}
                          title="حذف مرحلة"
                          className="p-1.5 rounded-lg bg-danger-soft text-danger border border-danger-border"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[11px] text-muted block mb-1">اسم المرحلة</label>
                        <input
                          value={stage.name}
                          onChange={(e) =>
                            updateSelected((wf) => ({
                              ...wf,
                              stages: wf.stages.map((s) => (s.id === stage.id ? { ...s, name: e.target.value } : s)),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-muted block mb-1 flex items-center gap-1">
                          <UserCheck className="w-3 h-3" /> المسؤول
                        </label>
                        <input
                          value={stage.approverRole}
                          onChange={(e) =>
                            updateSelected((wf) => ({
                              ...wf,
                              stages: wf.stages.map((s) =>
                                s.id === stage.id ? { ...s, approverRole: e.target.value } : s
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-muted block mb-1">بديل المسؤول</label>
                        <input
                          value={stage.backupApproverRole}
                          onChange={(e) =>
                            updateSelected((wf) => ({
                              ...wf,
                              stages: wf.stages.map((s) =>
                                s.id === stage.id ? { ...s, backupApproverRole: e.target.value } : s
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-muted block mb-1 flex items-center gap-1">
                          <Clock className="w-3 h-3" /> مدة الاستجابة (ساعة)
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={stage.targetHours}
                          onChange={(e) =>
                            updateSelected((wf) => ({
                              ...wf,
                              stages: wf.stages.map((s) =>
                                s.id === stage.id ? { ...s, targetHours: Number(e.target.value) || 24 } : s
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink"
                        />
                      </div>
                      <div>
                        <label className="text-[11px] text-muted block mb-1">شروط تجاوز المرحلة</label>
                        <input
                          value={stage.skipCondition}
                          onChange={(e) =>
                            updateSelected((wf) => ({
                              ...wf,
                              stages: wf.stages.map((s) =>
                                s.id === stage.id ? { ...s, skipCondition: e.target.value } : s
                              ),
                            }))
                          }
                          className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink"
                        />
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="inline-flex items-center gap-2 text-xs text-ink cursor-pointer">
                          <input
                            type="checkbox"
                            checked={stage.escalateOnDelay}
                            onChange={(e) =>
                              updateSelected((wf) => ({
                                ...wf,
                                stages: wf.stages.map((s) =>
                                  s.id === stage.id ? { ...s, escalateOnDelay: e.target.checked } : s
                                ),
                              }))
                            }
                          />
                          التصعيد عند التأخير
                        </label>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* سجل القرارات */}
            <div className="bg-surface border border-line rounded-2xl p-5 space-y-2">
              <h3 className="text-sm font-bold text-ink flex items-center gap-1.5">
                <AlertCircle className="w-4 h-4 text-primary" />
                سجل القرارات والتعديلات
              </h3>
              <div className="space-y-1.5 max-h-40 overflow-y-auto">
                {selected.decisionLog.map((log, i) => (
                  <div key={i} className="text-xs flex justify-between text-muted bg-surface-muted px-3 py-2 rounded-xl">
                    <span className="text-ink">{log.summary}</span>
                    <span className="font-mono">{log.at.replace('T', ' ').slice(0, 16)}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};

export default ApprovalWorkflowsPage;
