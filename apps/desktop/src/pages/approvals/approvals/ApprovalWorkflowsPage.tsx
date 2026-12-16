import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { approvalChainDomain } from '../../../services/domains/lan/routedDomains';
import { Link } from 'react-router-dom';
import {
  GitBranch, Plus, Trash2, ArrowUp, ArrowDown, UserCheck, Power,
  CheckCircle2, XCircle, Clock, AlertCircle, Eye, Save, Users, History,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import {
  ApprovalChainService,
  type ApprovalChainTemplate,
  type ChainScopeType,
} from '../../../services/domains/approvals/ApprovalChainService';
import { ApprovalQueryService } from '../../../services/domains/approvals/ApprovalQueryService';
import type { ApprovalRequest } from '../../../services/domains/approvals/approvalTypes';

interface StepDraft {
  approverKind: 'ROLE' | 'EMPLOYEE';
  approverRole: string;
  approverEmployeeId: string;
  label: string;
}

interface TemplateDraft {
  id: string | null;
  name: string;
  scopeType: ChainScopeType;
  scopeId: string;
  minAmount: string;
  maxAmount: string;
  isActive: boolean;
  steps: StepDraft[];
}

const EMPTY_DRAFT: TemplateDraft = {
  id: null,
  name: '',
  scopeType: 'GLOBAL',
  scopeId: '',
  minAmount: '',
  maxAmount: '',
  isActive: true,
  steps: [{ approverKind: 'ROLE', approverRole: '', approverEmployeeId: '', label: '' }],
};

const STATUS_LABELS: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'معلق', cls: 'bg-warning-soft text-warning border-warning-border' },
  APPROVED: { label: 'معتمد', cls: 'bg-success-soft text-success border-success-border' },
  REJECTED: { label: 'مرفوض', cls: 'bg-danger-soft text-danger border-danger-border' },
  CANCELLED: { label: 'ملغي', cls: 'bg-surface-sunken text-muted border-line' },
  EXPIRED: { label: 'منتهي', cls: 'bg-surface-sunken text-muted border-line' },
};

const TYPE_LABELS: Record<string, string> = {
  DISCOUNT: 'خصم بيع', PRICE_CHANGE: 'تغيير سعر', PRICE_OVERRIDE: 'تجاوز سعر',
  SALES_RETURN: 'مرتجع مبيعات', PURCHASE_RETURN: 'مرتجع مشتريات',
  STOCK_ADJUSTMENT: 'تسوية مخزون', PURCHASE_ORDER: 'أمر شراء', EXPENSE: 'مصروف',
  SUPPLIER_PAYMENT: 'دفعة مورد', INVOICE_VOID: 'إلغاء فاتورة',
  CREDIT_LIMIT: 'حد ائتماني', LEAVE: 'إجازة', DATA_DELETE: 'حذف بيانات', OTHER: 'أخرى',
};

export const ApprovalWorkflowsPage: React.FC = () => {
  const toast = useToast();
  const can = usePermission();
  const canManage = can('approvals.settings.manage');
  const canViewInbox = can('ui.approvals.inbox.view');

  const service = useMemo(() => approvalChainDomain.create(), []);
  const [templates, setTemplates] = useState<ApprovalChainTemplate[]>([]);
  const [draft, setDraft] = useState<TemplateDraft | null>(null);
  const [selectedId, setSelectedId] = useState<string>('');
  const [lookups, setLookups] = useState<ReturnType<ApprovalChainService['getEditorLookups']> | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewValue, setPreviewValue] = useState('');
  const [previewResult, setPreviewResult] = useState<string | null>(null);
  const [recentRequests, setRecentRequests] = useState<ApprovalRequest[]>([]);
  const [showHistory, setShowHistory] = useState(false);

  const loadTemplates = useCallback(() => {
    try {
      setTemplates(service.listTemplates());
      setLoadError(null);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : String(e));
      setTemplates([]);
    }
  }, [service]);

  useEffect(() => {
    loadTemplates();
    if (canManage) {
      try {
        setLookups(service.getEditorLookups());
      } catch { /* handled by listTemplates error */ }
    }
  }, [canManage, loadTemplates, service]);

  useEffect(() => {
    if (!canViewInbox) return;
    try {
      setRecentRequests(new ApprovalQueryService().getRequests('ALL', '', 'ALL').slice(0, 10));
    } catch { /* inbox permission may differ */ }
  }, [canViewInbox]);

  const scopeOptions = useMemo(() => {
    if (!lookups) return [] as { id: string; name: string }[];
    switch (draft?.scopeType) {
      case 'BRANCH': return lookups.branches;
      case 'COMPANY': return lookups.companies;
      case 'SITE': return lookups.sites;
      default: return [];
    }
  }, [lookups, draft?.scopeType]);

  const openTemplate = (tpl: ApprovalChainTemplate) => {
    setSelectedId(tpl.id);
    setPreviewResult(null);
    setDraft({
      id: tpl.id,
      name: tpl.name,
      scopeType: tpl.scopeType,
      scopeId: tpl.scopeId || '',
      minAmount: tpl.minAmount != null ? String(tpl.minAmount) : '',
      maxAmount: tpl.maxAmount != null ? String(tpl.maxAmount) : '',
      isActive: tpl.isActive,
      steps: tpl.steps.map((s) => ({
        approverKind: s.approverKind === 'EMPLOYEE' ? 'EMPLOYEE' : 'ROLE',
        approverRole: s.approverRole || '',
        approverEmployeeId: s.approverEmployeeId || '',
        label: s.label || '',
      })),
    });
  };

  const startNew = () => {
    setSelectedId('');
    setPreviewResult(null);
    setDraft({ ...EMPTY_DRAFT, steps: [{ ...EMPTY_DRAFT.steps[0] }] });
  };

  const updateDraft = (patch: Partial<TemplateDraft>) => {
    setDraft((d) => (d ? { ...d, ...patch } : d));
  };

  const updateStep = (index: number, patch: Partial<StepDraft>) => {
    setDraft((d) => d ? {
      ...d,
      steps: d.steps.map((s, i) => (i === index ? { ...s, ...patch } : s)),
    } : d);
  };

  const moveStep = (index: number, dir: -1 | 1) => {
    setDraft((d) => {
      if (!d) return d;
      const target = index + dir;
      if (target < 0 || target >= d.steps.length) return d;
      const steps = [...d.steps];
      const [moved] = steps.splice(index, 1);
      steps.splice(target, 0, moved);
      return { ...d, steps };
    });
  };

  const handleSave = async () => {
    if (!draft || saving) return;
    setSaving(true);
    try {
      const steps = draft.steps.map((s) => ({
        approverKind: s.approverKind,
        approverRole: s.approverKind === 'ROLE' ? s.approverRole : null,
        approverEmployeeId: s.approverKind === 'EMPLOYEE' ? s.approverEmployeeId : null,
        label: s.label || null,
      }));
      const input = {
        name: draft.name,
        scopeType: draft.scopeType,
        scopeId: draft.scopeId || null,
        minAmount: draft.minAmount === '' ? null : Number(draft.minAmount),
        maxAmount: draft.maxAmount === '' ? null : Number(draft.maxAmount),
        steps,
      };
      if (draft.id) {
        await service.updateTemplate(draft.id, input);
        toast.success('تم حفظ سلسلة الاعتماد');
      } else {
        const { id } = await service.createTemplate(input);
        toast.success('تم إنشاء سلسلة الاعتماد');
        setSelectedId(id);
        setDraft({ ...draft, id });
      }
      loadTemplates();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const handleToggle = async (tpl: ApprovalChainTemplate) => {
    try {
      await service.setTemplateActive(tpl.id, !tpl.isActive);
      toast.success(tpl.isActive ? 'تم إيقاف السلسلة' : 'تم تفعيل السلسلة');
      loadTemplates();
      if (draft?.id === tpl.id) updateDraft({ isActive: !tpl.isActive });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const handleDelete = async (tpl: ApprovalChainTemplate) => {
    if (!confirm(`حذف سلسلة الاعتماد "${tpl.name}"؟`)) return;
    try {
      await service.deleteTemplate(tpl.id);
      toast.success('تم حذف السلسلة');
      if (draft?.id === tpl.id) setDraft(null);
      setSelectedId('');
      loadTemplates();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : String(e));
    }
  };

  const handlePreview = () => {
    const value = Number(previewValue);
    if (!Number.isFinite(value) || value < 0) {
      setPreviewResult('أدخل قيمة رقمية صحيحة للمعاينة.');
      return;
    }
    try {
      const actor = AuthService.getCurrentUser();
      let branchId: string | null = null;
      if (actor) {
        try {
          branchId = new BranchAccessService().getDefaultAccessibleBranchId(actor);
        } catch { branchId = null; }
      }
      const steps = service.resolveChain(
        DatabaseManager.getInstance(),
        [],
        { requestedValue: value, branchId }
      );
      if (!steps.length) {
        setPreviewResult('لا توجد سلسلة قالب مطابقة لهذه القيمة والنطاق — يُعتمد الطلب عبر سياسة الأدوار الافتراضية.');
        return;
      }
      const names = steps.map((s, i) => `${i + 1}. ${s.label || s.approverRole || s.approverEmployeeId || 'معتمد'}`).join(' ← ');
      setPreviewResult(`السلسلة المطبقة (${steps.length} مراحل): ${names}`);
    } catch (e) {
      setPreviewResult(e instanceof Error ? e.message : String(e));
    }
  };

  const stepLabel = (s: { approverKind?: string; approverRole?: string | null; approverEmployeeId?: string | null; label?: string | null }) =>
    s.label || (s.approverKind === 'EMPLOYEE'
      ? lookups?.employees.find((e) => e.id === s.approverEmployeeId)?.name || 'موظف'
      : lookups?.roles.find((r) => r.code === s.approverRole)?.name || s.approverRole || 'دور');

  return (
    <div className="space-y-6">
      <PageHeader
        title="محرك مسارات الموافقات"
        description="سلاسل اعتماد متعددة المراحل قابلة للضبط: مراحل مرتبة، أدوار أو موظفون محددون، وشروط قيمة ونطاق — تُلتقط لحظة إنشاء كل طلب اعتماد"
        icon={<GitBranch className="w-5 h-5 text-primary" />}
        actions={
          <div className="flex items-center gap-2">
            {canViewInbox && (
              <Link
                to="/approvals"
                className="px-3 py-2 rounded-xl border border-line bg-surface text-ink text-xs font-semibold hover:bg-surface-muted flex items-center gap-1.5"
              >
                <Users className="w-4 h-4" />
                صندوق الموافقات
              </Link>
            )}
            {canManage && (
              <button
                onClick={startNew}
                className="px-3 py-2 rounded-xl bg-primary text-white text-xs font-semibold hover:opacity-90 flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                سلسلة جديدة
              </button>
            )}
          </div>
        }
      />

      {loadError && (
        <div className="p-4 rounded-2xl bg-danger-soft border border-danger-border text-danger text-sm flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          {loadError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* قائمة السلاسل */}
        <div className="lg:col-span-4 space-y-2">
          {templates.length === 0 && !loadError && (
            <div className="bg-surface border border-line rounded-2xl p-8 text-center text-xs text-muted">
              لا توجد سلاسل اعتماد بعد — أنشئ أول سلسلة لتبدأ.
            </div>
          )}
          {templates.map((tpl) => (
            <button
              key={tpl.id}
              onClick={() => openTemplate(tpl)}
              className={`w-full text-right p-4 rounded-2xl border transition ${
                selectedId === tpl.id
                  ? 'bg-primary/5 border-primary'
                  : 'bg-surface border-line hover:border-line-strong'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold text-ink">{tpl.name}</span>
                <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold border ${
                  tpl.isActive
                    ? 'bg-success-soft text-success border-success-border'
                    : 'bg-surface-sunken text-muted border-line'
                }`}>
                  {tpl.isActive ? 'مفعلة' : 'موقوفة'}
                </span>
              </div>
              <p className="text-xs text-muted mt-1">
                {tpl.steps.length} مراحل · {tpl.scopeType}
                {tpl.minAmount != null || tpl.maxAmount != null
                  ? ` · القيمة ${tpl.minAmount ?? '0'} – ${tpl.maxAmount ?? '∞'}`
                  : ' · كل القيم'}
              </p>
              <p className="text-[11px] text-primary mt-1 truncate">
                {tpl.steps.map(stepLabel).join(' ← ')}
              </p>
            </button>
          ))}
        </div>

        {/* المحرر */}
        <div className="lg:col-span-8 space-y-4">
          {draft ? (
            <>
              <div className="bg-surface border border-line rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h3 className="text-sm font-bold text-ink">
                    {draft.id ? 'تعديل سلسلة الاعتماد' : 'سلسلة اعتماد جديدة'}
                  </h3>
                  <div className="flex items-center gap-2">
                    {draft.id && canManage && (
                      <button
                        onClick={() => {
                          const tpl = templates.find((t) => t.id === draft.id);
                          if (tpl) handleToggle(tpl);
                        }}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold border flex items-center gap-1 ${
                          draft.isActive
                            ? 'bg-danger-soft text-danger border-danger-border'
                            : 'bg-success-soft text-success border-success-border'
                        }`}
                      >
                        <Power className="w-3.5 h-3.5" />
                        {draft.isActive ? 'إيقاف' : 'تفعيل'}
                      </button>
                    )}
                    {draft.id && canManage && (
                      <button
                        onClick={() => {
                          const tpl = templates.find((t) => t.id === draft.id);
                          if (tpl) handleDelete(tpl);
                        }}
                        className="px-3 py-1.5 rounded-xl bg-danger-soft text-danger border border-danger-border text-xs font-semibold flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        حذف
                      </button>
                    )}
                    {canManage && (
                      <button
                        onClick={handleSave}
                        disabled={saving}
                        className="px-4 py-1.5 rounded-xl bg-primary text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Save className="w-3.5 h-3.5" />
                        {saving ? 'جارٍ الحفظ…' : 'حفظ السلسلة'}
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  <div className="md:col-span-1">
                    <label className="text-[11px] text-muted block mb-1">اسم السلسلة</label>
                    <input
                      value={draft.name}
                      onChange={(e) => updateDraft({ name: e.target.value })}
                      disabled={!canManage}
                      placeholder="مثال: اعتماد أوامر الشراء الكبيرة"
                      className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted block mb-1">نطاق التطبيق</label>
                    <select
                      value={draft.scopeType}
                      onChange={(e) => updateDraft({ scopeType: e.target.value as ChainScopeType, scopeId: '' })}
                      disabled={!canManage}
                      className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink disabled:opacity-60"
                    >
                      <option value="GLOBAL">عام (كل النظام)</option>
                      <option value="BRANCH">فرع</option>
                      <option value="COMPANY">شركة</option>
                      <option value="SITE">موقع</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-muted block mb-1">
                      {draft.scopeType === 'GLOBAL' ? 'النطاق' : 'اختر ' + { BRANCH: 'الفرع', COMPANY: 'الشركة', SITE: 'الموقع' }[draft.scopeType]}
                    </label>
                    <select
                      value={draft.scopeId}
                      onChange={(e) => updateDraft({ scopeId: e.target.value })}
                      disabled={!canManage || draft.scopeType === 'GLOBAL'}
                      className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink disabled:opacity-60"
                    >
                      <option value="">{draft.scopeType === 'GLOBAL' ? 'كل النطاقات' : 'اختر…'}</option>
                      {scopeOptions.map((o) => (
                        <option key={o.id} value={o.id}>{o.name}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] text-muted block mb-1">الحد الأدنى للقيمة (ج.م)</label>
                    <input
                      type="number" min="0" value={draft.minAmount}
                      onChange={(e) => updateDraft({ minAmount: e.target.value })}
                      disabled={!canManage}
                      placeholder="بدون حد"
                      className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink disabled:opacity-60"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] text-muted block mb-1">الحد الأقصى للقيمة (ج.م)</label>
                    <input
                      type="number" min="0" value={draft.maxAmount}
                      onChange={(e) => updateDraft({ maxAmount: e.target.value })}
                      disabled={!canManage}
                      placeholder="بدون حد"
                      className="w-full px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink disabled:opacity-60"
                    />
                  </div>
                </div>
                <p className="text-[11px] text-muted">
                  تُطبَّق السلسلة على طلبات الاعتماد التي تقع قيمتها داخل الشريحة والنطاق المحددين.
                  عند تطابق أكثر من سلسلة تُختار الأعلى تخصّصاً (نطاق أضيق ثم شريحة أضيق).
                </p>
              </div>

              {/* المراحل */}
              <div className="bg-surface border border-line rounded-2xl p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-ink">مراحل الاعتماد ({draft.steps.length})</h3>
                  {canManage && (
                    <button
                      onClick={() => updateDraft({ steps: [...draft.steps, { approverKind: 'ROLE', approverRole: '', approverEmployeeId: '', label: '' }] })}
                      className="px-3 py-1.5 rounded-xl bg-surface-muted border border-line text-xs font-semibold text-ink hover:bg-surface-sunken flex items-center gap-1"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      إضافة مرحلة
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {draft.steps.map((step, idx) => (
                    <div key={idx} className="p-4 rounded-xl bg-surface-muted border border-line space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-primary">
                          #{idx + 1} · المرحلة {idx + 1}
                          {step.label ? ` — ${step.label}` : ''}
                        </span>
                        {canManage && (
                          <div className="flex items-center gap-1">
                            <button onClick={() => moveStep(idx, -1)} disabled={idx === 0} title="تحريك لأعلى"
                              className="p-1.5 rounded-lg bg-surface border border-line text-ink disabled:opacity-40">
                              <ArrowUp className="w-3.5 h-3.5" />
                            </button>
                            <button onClick={() => moveStep(idx, 1)} disabled={idx === draft.steps.length - 1} title="تحريك لأسفل"
                              className="p-1.5 rounded-lg bg-surface border border-line text-ink disabled:opacity-40">
                              <ArrowDown className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => updateDraft({ steps: draft.steps.filter((_, i) => i !== idx) })}
                              disabled={draft.steps.length <= 1}
                              title="حذف مرحلة"
                              className="p-1.5 rounded-lg bg-danger-soft text-danger border border-danger-border disabled:opacity-40"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                        <div>
                          <label className="text-[11px] text-muted block mb-1">نوع المعتمد</label>
                          <select
                            value={step.approverKind}
                            onChange={(e) => updateStep(idx, { approverKind: e.target.value as 'ROLE' | 'EMPLOYEE' })}
                            disabled={!canManage}
                            className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink disabled:opacity-60"
                          >
                            <option value="ROLE">دور (أي مستخدم بالدور)</option>
                            <option value="EMPLOYEE">موظف محدد</option>
                          </select>
                        </div>
                        <div>
                          <label className="text-[11px] text-muted block mb-1 flex items-center gap-1">
                            <UserCheck className="w-3 h-3" />
                            {step.approverKind === 'ROLE' ? 'الدور المعتمد' : 'الموظف المعتمد'}
                          </label>
                          {step.approverKind === 'ROLE' ? (
                            <select
                              value={step.approverRole}
                              onChange={(e) => updateStep(idx, { approverRole: e.target.value })}
                              disabled={!canManage}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink disabled:opacity-60"
                            >
                              <option value="">اختر الدور…</option>
                              {(lookups?.roles || []).map((r) => (
                                <option key={r.code} value={r.code}>{r.name} ({r.code})</option>
                              ))}
                            </select>
                          ) : (
                            <select
                              value={step.approverEmployeeId}
                              onChange={(e) => updateStep(idx, { approverEmployeeId: e.target.value })}
                              disabled={!canManage}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink disabled:opacity-60"
                            >
                              <option value="">اختر الموظف…</option>
                              {(lookups?.employees || []).map((e) => (
                                <option key={e.id} value={e.id}>{e.name}</option>
                              ))}
                            </select>
                          )}
                        </div>
                        <div>
                          <label className="text-[11px] text-muted block mb-1">وصف المرحلة (اختياري)</label>
                          <input
                            value={step.label}
                            onChange={(e) => updateStep(idx, { label: e.target.value })}
                            disabled={!canManage}
                            placeholder="مثال: مدير المشتريات"
                            className="w-full px-2.5 py-1.5 rounded-lg bg-surface border border-line text-xs text-ink disabled:opacity-60"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-muted flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  تُنفَّذ المراحل بالتتابع: كل مرحلة تنتظر اعتماد المعين قبل انتقال الطلب للتالية.
                  تُسجَّل كل موافقة/رفض مع اسم المعتمد والتوقيت والسبب في سجل القرارات.
                </p>
              </div>

              {/* المعاينة */}
              <div className="bg-surface border border-line rounded-2xl p-5 space-y-3">
                <h3 className="text-sm font-bold text-ink flex items-center gap-2">
                  <Eye className="w-4 h-4 text-primary" />
                  معاينة تطبيق السلاسل
                </h3>
                <div className="flex items-center gap-2">
                  <input
                    type="number" min="0" value={previewValue}
                    onChange={(e) => setPreviewValue(e.target.value)}
                    placeholder="قيمة الطلب التجريبية (ج.م)"
                    className="w-56 px-3 py-2 rounded-xl bg-surface-muted border border-line text-xs text-ink"
                  />
                  <button
                    onClick={handlePreview}
                    className="px-4 py-2 rounded-xl bg-primary/10 text-primary text-xs font-bold hover:bg-primary/20"
                  >
                    اختبار
                  </button>
                </div>
                {previewResult && (
                  <p className="text-xs text-ink bg-surface-muted rounded-xl p-3 border border-line">{previewResult}</p>
                )}
              </div>
            </>
          ) : (
            <div className="bg-surface border border-line rounded-2xl p-12 text-center text-xs text-muted">
              {canManage
                ? 'اختر سلسلة من القائمة أو أنشئ سلسلة جديدة.'
                : 'لا توجد سلاسل للاختيار — يتطلب العرض صلاحية إدارة سلاسل الاعتماد.'}
            </div>
          )}

          {/* آخر الطلبات */}
          {canViewInbox && recentRequests.length > 0 && (
            <div className="bg-surface border border-line rounded-2xl p-5 space-y-3">
              <button
                onClick={() => setShowHistory((v) => !v)}
                className="flex items-center gap-2 text-sm font-bold text-ink"
              >
                <History className="w-4 h-4 text-primary" />
                آخر طلبات الاعتماد ({recentRequests.length})
                {showHistory ? <XCircle className="w-3.5 h-3.5 text-muted" /> : <CheckCircle2 className="w-3.5 h-3.5 text-muted" />}
              </button>
              {showHistory && (
                <div className="space-y-2">
                  {recentRequests.map((req) => {
                    const st = STATUS_LABELS[req.status] || STATUS_LABELS.PENDING;
                    let history: Array<{ decision?: string; user?: string; notes?: string; at?: string }> = [];
                    try { history = req.decisionHistory ? JSON.parse(req.decisionHistory) : []; } catch { /* ignore */ }
                    return (
                      <div key={req.id} className="p-3 rounded-xl bg-surface-muted border border-line">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold text-ink">
                            {req.requestNumber} — {req.title}
                          </span>
                          <span className={`text-[10px] px-2 py-0.5 rounded-lg font-bold border ${st.cls}`}>
                            {st.label}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted mt-1">
                          {TYPE_LABELS[req.requestType] || req.requestType}
                          {req.requestedValue != null ? ` · القيمة ${Number(req.requestedValue).toFixed(2)} ج.م` : ''}
                          {req.requestedByName ? ` · مقدم الطلب: ${req.requestedByName}` : ''}
                          {req.decidedByName ? ` · آخر قرار: ${req.decidedByName}` : ''}
                        </p>
                        {history.length > 0 && (
                          <p className="text-[10px] text-muted mt-1">
                            سجل القرارات: {history.map((h) => `${h.user || '—'}: ${h.decision || ''}${h.notes ? ` (${h.notes})` : ''}`).join(' · ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default ApprovalWorkflowsPage;
