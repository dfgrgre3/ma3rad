import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { approvalPolicyDomain, approvalChainDomain } from '../../../services/domains/lan/routedDomains';
import { AlertCircle, CheckCircle2, Loader2, Plus, Save, Search, Trash2 } from 'lucide-react';
import { APPROVAL_OPERATIONS, ApprovalPolicyService, type ApprovalPolicy, type ApprovalOperationDefinition } from '../../../services/domains/approvals/ApprovalPolicyService';
import { ApprovalChainService, type ApprovalChainTemplate, type ChainScopeType } from '../../../services/domains/approvals/ApprovalChainService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PageHeader } from '../../../components/ui/PageHeader';

interface RoleOption { code: string; name: string }
interface EmployeeOption { id: string; name: string }
type PolicyMap = Record<string, ApprovalPolicy>;

const SCOPE_LABELS: Record<string, string> = {
  BRANCH: 'فرع', WAREHOUSE: 'مستودع', COMPANY: 'شركة', SITE: 'موقع', PROJECT: 'مشروع', GLOBAL: 'عام',
};

interface StepDraft {
  approverKind: 'ROLE' | 'EMPLOYEE';
  approverRole: string;
  approverEmployeeId: string;
  label: string;
}

const emptyStep = (): StepDraft => ({ approverKind: 'ROLE', approverRole: '', approverEmployeeId: '', label: '' });

export const ApprovalSettingsPage: React.FC = () => {
  const service = useMemo(() => approvalPolicyDomain.create(), []);
  const chainService = useMemo(() => approvalChainDomain.create(), []);
  const canManage = PermissionService.can(AuthService.getCurrentUser(), 'approvals.settings.manage');
  const [policies, setPolicies] = useState<PolicyMap>({});
  const [roles, setRoles] = useState<RoleOption[]>([]);
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [templates, setTemplates] = useState<ApprovalChainTemplate[]>([]);
  const [search, setSearch] = useState('');
  const [savingCode, setSavingCode] = useState<string | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  // نموذج إنشاء سلسلة جديدة
  const [chainName, setChainName] = useState('');
  const [chainScope, setChainScope] = useState<ChainScopeType>('GLOBAL');
  const [chainScopeId, setChainScopeId] = useState('');
  const [chainMin, setChainMin] = useState('');
  const [chainMax, setChainMax] = useState('');
  const [chainSteps, setChainSteps] = useState<StepDraft[]>([emptyStep()]);

  const reloadChains = useCallback(() => {
    try { setTemplates(chainService.listTemplates()); }
    catch (error) { setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) }); }
  }, [chainService]);

  useEffect(() => {
    if (!canManage) return;
    try {
      setPolicies(Object.fromEntries(APPROVAL_OPERATIONS.map(({ code }) => [code, service.getPolicy(code)])));
      setRoles(DatabaseManager.getInstance().query<RoleOption>('SELECT code, name FROM roles ORDER BY name'));
      setEmployees(DatabaseManager.getInstance().query<EmployeeOption>(
        `SELECT id, COALESCE(name, full_name) AS name FROM employees WHERE is_active = 1 ORDER BY name`
      ));
      reloadChains();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  }, [canManage, service, chainService, reloadChains]);

  const update = (operationCode: string, patch: Partial<ApprovalPolicy>) => setPolicies((current) => ({
    ...current,
    [operationCode]: { ...current[operationCode], ...patch },
  }));
  const save = async (operation: ApprovalOperationDefinition) => {
    const policy = policies[operation.code];
    if (!policy) return;
    setSavingCode(operation.code);
    setMessage(null);
    try {
      await service.setPolicy(policy);
      setMessage({ ok: true, text: `تم حفظ سياسة «${operation.label}».` });
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    } finally { setSavingCode(null); }
  };
  const visibleOperations = APPROVAL_OPERATIONS.filter((operation) =>
    `${operation.label} ${operation.category} ${operation.code}`.toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  const categories = [...new Set(visibleOperations.map(({ category }) => category))];

  const saveChain = async () => {
    setMessage(null);
    try {
      await chainService.createTemplate({
        name: chainName,
        scopeType: chainScope,
        scopeId: chainScope === 'GLOBAL' ? null : chainScopeId,
        minAmount: chainMin === '' ? null : Number(chainMin),
        maxAmount: chainMax === '' ? null : Number(chainMax),
        steps: chainSteps.map((step) => ({
          approverKind: step.approverKind,
          approverRole: step.approverRole || null,
          approverEmployeeId: step.approverEmployeeId || null,
          label: step.label || null,
        })),
      });
      setChainName(''); setChainScope('GLOBAL'); setChainScopeId(''); setChainMin(''); setChainMax('');
      setChainSteps([emptyStep()]);
      setMessage({ ok: true, text: 'تم حفظ سلسلة الاعتماد.' });
      reloadChains();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  };

  const toggleChain = async (template: ApprovalChainTemplate) => {
    try {
      await chainService.setTemplateActive(template.id, !template.isActive);
      reloadChains();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  };

  const removeChain = async (template: ApprovalChainTemplate) => {
    if (!window.confirm(`حذف سلسلة «${template.name}»؟`)) return;
    try {
      await chainService.deleteTemplate(template.id);
      reloadChains();
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : String(error) });
    }
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader title="إعدادات الاعتمادات والموافقات" description="سياسات العمليات وصلاحيات التنفيذ والاعتماد وسلاسل الاعتماد متعددة المستويات." />
      {!canManage ? <section className="erp-card text-sm">لا تملك صلاحية إدارة سياسات الموافقات.</section> : (
        <>
          <section className="erp-card space-y-3">
            <p className="text-sm text-[var(--cerami-muted)]">حالة التكامل موضحة لكل عملية. تغيير السياسة لعملية غير موصولة لا يوقف تنفيذها بعد؛ اربطها بخدمة العملية قبل تفعيل وضع المنع أو الاعتماد.</p>
            <label className="relative block max-w-xl"><Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" /><input className="erp-input w-full pr-9" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="ابحث عن عملية أو قسم" /></label>
            {message && <div className={`flex items-center gap-2 text-sm ${message.ok ? 'text-success' : 'text-danger'}`}>{message.ok ? <CheckCircle2 className="h-4 w-4" /> : <AlertCircle className="h-4 w-4" />}{message.text}</div>}
          </section>

          <section className="erp-card space-y-4">
            <div>
              <h2 className="erp-card__title">سلاسل الاعتماد متعددة المستويات</h2>
              <p className="text-sm text-muted">سلاسل مرتبة تُطبَّق عند إنشاء طلبات الاعتماد عندما لا توجد سلسلة قسم للموظف. يُفضَّل أعلى نطاق تطابق (شركة/موقع/فرع) ثم أضيق شريحة قيمة. تُلتقط السلسلة في الطلب لحظة إنشائه.</p>
            </div>
            {templates.length > 0 && (
              <div className="space-y-2">
                {templates.map((template) => (
                  <article key={template.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-line px-3 py-2 text-sm">
                    <div>
                      <span className="font-semibold">{template.name}</span>
                      <span className="text-muted"> — {SCOPE_LABELS[template.scopeType] ?? template.scopeType}{template.scopeId ? ` (${template.scopeId})` : ''}</span>
                      {(template.minAmount != null || template.maxAmount != null) && (
                        <span className="text-muted"> — القيمة: {template.minAmount ?? '0'} إلى {template.maxAmount ?? '∞'}</span>
                      )}
                      <span className="text-muted"> — {template.steps.length} خطوة{template.isActive ? '' : ' (معطلة)'}</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button type="button" className="erp-button text-sm" onClick={() => toggleChain(template)}>{template.isActive ? 'تعطيل' : 'تفعيل'}</button>
                      <button type="button" className="erp-button text-sm text-danger" onClick={() => removeChain(template)}><Trash2 className="h-4 w-4" /></button>
                    </div>
                  </article>
                ))}
              </div>
            )}
            <div className="space-y-3 rounded border border-line p-3">
              <h3 className="font-semibold">سلسلة جديدة</h3>
              <div className="grid gap-3 md:grid-cols-3">
                <label className="space-y-1 text-sm"><span>الاسم</span><input className="erp-input w-full" value={chainName} onChange={(e) => setChainName(e.target.value)} placeholder="مثال: اعتماد مشتريات كبير" /></label>
                <label className="space-y-1 text-sm"><span>النطاق</span>
                  <select className="erp-input w-full" value={chainScope} onChange={(e) => setChainScope(e.target.value as ChainScopeType)}>
                    <option value="GLOBAL">عام (كل الشركات)</option><option value="COMPANY">شركة</option>
                    <option value="SITE">موقع</option><option value="BRANCH">فرع</option>
                  </select>
                </label>
                {chainScope !== 'GLOBAL' && (
                  <label className="space-y-1 text-sm"><span>معرّف النطاق</span><input className="erp-input w-full" value={chainScopeId} onChange={(e) => setChainScopeId(e.target.value)} placeholder="id الشركة/الموقع/الفرع" /></label>
                )}
                <label className="space-y-1 text-sm"><span>أدنى قيمة (اختياري)</span><input className="erp-input w-full" type="number" min="0" step="0.01" value={chainMin} onChange={(e) => setChainMin(e.target.value)} /></label>
                <label className="space-y-1 text-sm"><span>أقصى قيمة (اختياري)</span><input className="erp-input w-full" type="number" min="0" step="0.01" value={chainMax} onChange={(e) => setChainMax(e.target.value)} /></label>
              </div>
              <div className="space-y-2">
                <div className="flex items-center justify-between"><span className="text-sm font-semibold">الخطوات بالترتيب</span>
                  <button type="button" className="erp-button text-sm inline-flex items-center gap-1" onClick={() => setChainSteps((s) => [...s, emptyStep()])}><Plus className="h-4 w-4" />إضافة خطوة</button>
                </div>
                {chainSteps.map((step, index) => (
                  <div key={index} className="flex flex-wrap items-center gap-2 rounded border border-line p-2">
                    <span className="w-16 text-sm font-semibold">خطوة {index + 1}</span>
                    <select className="erp-input" value={step.approverKind} onChange={(e) => setChainSteps((s) => s.map((st, i) => i === index ? { ...st, approverKind: e.target.value as StepDraft['approverKind'] } : st))}>
                      <option value="ROLE">دور</option><option value="EMPLOYEE">موظف محدد</option>
                    </select>
                    {step.approverKind === 'ROLE' ? (
                      <select className="erp-input" value={step.approverRole} onChange={(e) => setChainSteps((s) => s.map((st, i) => i === index ? { ...st, approverRole: e.target.value } : st))}>
                        <option value="">اختر الدور…</option>
                        {roles.map((role) => <option key={role.code} value={role.code}>{role.name}</option>)}
                      </select>
                    ) : (
                      <select className="erp-input" value={step.approverEmployeeId} onChange={(e) => setChainSteps((s) => s.map((st, i) => i === index ? { ...st, approverEmployeeId: e.target.value } : st))}>
                        <option value="">اختر الموظف…</option>
                        {employees.map((emp) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                      </select>
                    )}
                    <input className="erp-input" placeholder="وصف الخطوة (اختياري)" value={step.label} onChange={(e) => setChainSteps((s) => s.map((st, i) => i === index ? { ...st, label: e.target.value } : st))} />
                    {chainSteps.length > 1 && (
                      <button type="button" className="erp-button text-sm text-danger" onClick={() => setChainSteps((s) => s.filter((_, i) => i !== index))}><Trash2 className="h-4 w-4" /></button>
                    )}
                  </div>
                ))}
              </div>
              <button type="button" className="erp-button erp-button--primary inline-flex items-center gap-2" onClick={saveChain}><Save className="h-4 w-4" />حفظ السلسلة</button>
            </div>
          </section>

          {categories.map((category) => (
            <section className="erp-card space-y-4" key={category}>
              <h2 className="erp-card__title">{category}</h2>
              {visibleOperations.filter((operation) => operation.category === category).map((operation) => {
                const policy = policies[operation.code];
                if (!policy) return <div key={operation.code} className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />جارٍ التحميل…</div>;
                const toggleRole = (field: 'executorRoles' | 'approverRoles', role: string) => {
                  const selected = policy[field];
                  update(operation.code, { [field]: selected.includes(role) ? selected.filter((item) => item !== role) : [...selected, role] });
                };
                const saveOperation = () => {
                  if (policy.mode === 'DISABLED' && !window.confirm(`سيتم منع «${operation.label}» حيثما كانت السياسة موصولة. هل تريد المتابعة؟`)) return;
                  save(operation);
                };
                return (
                  <article className="space-y-3 border-t border-line pt-4" key={operation.code}>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div><h3 className="font-semibold">{operation.label}</h3><p className={`text-xs ${operation.integrated ? 'text-success' : 'text-warning'}`}>{operation.integrated ? 'متصلة بالتنفيذ الفعلي' : 'إعداد فقط — ربط التنفيذ غير مكتمل'}</p></div>
                      <select className="erp-input" value={policy.mode} onChange={(event) => update(operation.code, { mode: event.target.value as ApprovalPolicy['mode'] })}>
                        <option value="APPROVAL">يتطلب موافقة</option><option value="DIRECT">تنفيذ مباشر</option><option value="DISABLED">ممنوع</option>
                      </select>
                    </div>
                    <label className="block max-w-sm space-y-1 text-sm"><span>حد القيمة قبل طلب الموافقة (اتركه فارغًا بلا حد)</span><input className="erp-input w-full" type="number" min="0" step="0.01" value={policy.maxValue ?? ''} onChange={(event) => update(operation.code, { maxValue: event.target.value === '' ? null : Number(event.target.value) })} /></label>
                    <label className="block max-w-sm space-y-1 text-sm"><span>عدد الموافقات المطلوبة</span><input className="erp-input w-full" type="number" min="1" max="10" value={policy.minApprovals} onChange={(event) => update(operation.code, { minApprovals: Number(event.target.value) })} /></label>
                    <label className="block max-w-sm space-y-1 text-sm"><span>نمط الاعتماد</span><select className="erp-input w-full" value={policy.approvalMode} onChange={(event) => update(operation.code, { approvalMode: event.target.value as ApprovalPolicy['approvalMode'] })}><option value="SINGLE">معتمد واحد</option><option value="MULTI">موافقات متعددة</option></select></label>
                    <div className="flex flex-wrap gap-3">
                      <label className="block max-w-xs space-y-1 text-sm"><span>نطاق السياسة</span>
                        <select className="erp-input w-full" value={policy.scopeType} onChange={(event) => update(operation.code, { scopeType: event.target.value as ApprovalPolicy['scopeType'], scopeId: null })}>
                          {Object.entries(SCOPE_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                        </select>
                      </label>
                      {policy.scopeType !== 'GLOBAL' && (
                        <label className="block max-w-xs space-y-1 text-sm"><span>معرّف النطاق (اختياري)</span>
                          <input className="erp-input w-full" value={policy.scopeId ?? ''} onChange={(event) => update(operation.code, { scopeId: event.target.value || null })} placeholder="اتركه فارغًا لكل النطاق" />
                        </label>
                      )}
                    </div>
                    <label className="block max-w-sm space-y-1 text-sm"><span>انتهاء الطلب (بالساعات، اتركه فارغًا بلا انتهاء)</span><input className="erp-input w-full" type="number" min="1" max="8760" value={policy.expiresAfterHours ?? ''} onChange={(event) => update(operation.code, { expiresAfterHours: event.target.value === '' ? null : Number(event.target.value) })} /></label>
                    <RolePicker title="أدوار التنفيذ (فارغ = أي دور لديه الصلاحية الأساسية)" roles={roles} selected={policy.executorRoles} onToggle={(role) => toggleRole('executorRoles', role)} />
                    <RolePicker title="أدوار الاعتماد (فارغ = صلاحية الاعتماد ونطاق الفرع)" roles={roles} selected={policy.approverRoles} onToggle={(role) => toggleRole('approverRoles', role)} />
                    <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={policy.allowSelfApproval} onChange={(event) => update(operation.code, { allowSelfApproval: event.target.checked })} />السماح لمنشئ الطلب باعتماده</label>
                    <div><button type="button" disabled={savingCode !== null} onClick={saveOperation} className="erp-button erp-button--primary inline-flex items-center gap-2"><Save className="h-4 w-4" />{savingCode === operation.code ? 'جارٍ الحفظ…' : 'حفظ هذه السياسة'}</button></div>
                  </article>
                );
              })}
            </section>
          ))}
        </>
      )}
    </div>
  );
};

const RolePicker: React.FC<{ title: string; roles: RoleOption[]; selected: string[]; onToggle: (role: string) => void }> = ({ title, roles, selected, onToggle }) => (
  <fieldset className="space-y-2"><legend className="text-sm font-semibold">{title}</legend><div className="flex flex-wrap gap-2">{roles.map((role) => <label key={role.code} className="flex items-center gap-2 rounded border px-3 py-2 text-sm"><input type="checkbox" checked={selected.includes(role.code)} onChange={() => onToggle(role.code)} />{role.name}</label>)}</div></fieldset>
);

export default ApprovalSettingsPage;
