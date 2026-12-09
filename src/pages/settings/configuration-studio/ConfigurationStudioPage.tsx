import React, { useMemo, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import {
  Activity, Layers, ShieldCheck, Target, Zap,
} from 'lucide-react';
import { useAppConfig } from '../../../hooks/domains/config/useAppConfig';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActionRegistryService } from '../../../services/domains/config/ActionRegistryService';
import { FeatureService } from '../../../services/domains/config/FeatureService';
import { ModuleRegistryService } from '../../../services/domains/config/ModuleRegistryService';
import { AppConfigService } from '../../../services/domains/config/AppConfigService';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { CONFIGURATION_SCOPE_LABELS, CONFIGURATION_SCOPE_PRECEDENCE } from '../../../config/configurationScopes';
import { ACTION_REGISTRY } from '../../../config/actionRegistry';
import { FEATURE_REGISTRY } from '../../../config/featureRegistry';

type TabId = 'actions' | 'features' | 'scopes' | 'diagnostics';

const TABS: Array<{ id: TabId; label: string; icon: React.ElementType }> = [
  { id: 'actions', label: 'الأزرار والإجراءات', icon: Zap },
  { id: 'features', label: 'الميزات والاشتراكات', icon: Target },
  { id: 'scopes', label: 'النطاقات والوراثة', icon: Layers },
  { id: 'diagnostics', label: 'التشخيصات', icon: Activity },
];

const inputCls = 'w-full rounded-xl border border-line bg-surface-muted px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/30 ';

export const ConfigurationStudioPage: React.FC = () => {
  const can = usePermission();
  const toast = useToast();
  const state = useAppConfig();
  const [activeTab, setActiveTab] = useState<TabId>('actions');
  const [selectedActionId, setSelectedActionId] = useState(ACTION_REGISTRY[0]?.id ?? '');
  const [actionLabel, setActionLabel] = useState('');
  const [actionVisible, setActionVisible] = useState(true);
  const [actionConfirm, setActionConfirm] = useState(false);
  const [selectedFeatureId, setSelectedFeatureId] = useState(FEATURE_REGISTRY[0]?.id ?? '');
  const [scopeType, setScopeType] = useState<(typeof CONFIGURATION_SCOPE_PRECEDENCE)[number]>('branch');
  const [scopeId, setScopeId] = useState('');
  const [scopePagePath, setScopePagePath] = useState('/dashboard');
  const [scopeEnabled, setScopeEnabled] = useState(true);
  const [scopeLabel, setScopeLabel] = useState('');

  const admin = AuthService.getCurrentUser();
  const canUpdate = can('settings.update');

  const branches = useMemo(() => {
    try {
      return DatabaseManager.getInstance().query<{ id: string; name: string }>('SELECT id, name FROM branches');
    } catch {
      return [];
    }
  }, []);

  const selectedAction = useMemo(
    () => ActionRegistryService.resolve(selectedActionId, admin),
    [selectedActionId, admin],
  );

  const selectedFeature = useMemo(
    () => FeatureService.resolve(selectedFeatureId, admin),
    [selectedFeatureId, admin],
  );

  const saveAction = async () => {
    if (!canUpdate) return;
    const entry = {
      domain: 'action' as const,
      key: selectedActionId,
      enabled: actionVisible,
      label: actionLabel,
      value: '',
      props: { confirm: actionConfirm },
    };
    try {
      await routeCall('appConfig.upsertEntry', AppConfigService, 'upsertEntry', [entry as any, 'تحديث إجراء', admin]);
    } catch (error) {
      toast.error('تعذر حفظ الإجراء', error instanceof Error ? error.message : String(error));
    }
  };

  const saveFeatureEntitlement = async (entitled: boolean) => {
    if (!canUpdate) return;
    try {
      await routeCall('features.setEntitled', FeatureService, 'setEntitled', [selectedFeatureId, entitled, admin]);
    } catch (error) {
      toast.error('تعذر حفظ الصلاحية', error instanceof Error ? error.message : String(error));
    }
  };

  const saveScope = async () => {
    if (!canUpdate || !scopeId.trim()) return;
    try {
    await routeCall('appConfig.saveScopeEntry', AppConfigService, 'saveScopeEntry', [
      scopeType,
      scopeId.trim(),
      {
        domain: 'page',
        key: scopePagePath,
        enabled: scopeEnabled,
        label: scopeLabel,
        value: '',
        props: {},
      } as any,
      'تحديث إعداد النطاق',
      admin,
    ]);
    } catch (error) {
      toast.error('تعذر حفظ إعداد النطاق', error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="space-y-4 p-3 lg:p-4">
      <PageHeader
        icon={<ShieldCheck className="h-5 w-5" />}
        title="استوديو التكوين الديناميكي"
        description="إدارة الأزرار والميزات والنطاقات (مستأجر / شركة / فرع / جهاز / مستخدم) مع الوراثة والتشخيص."
        meta={
          <span className="flex items-center gap-2 rounded-2xl border border-line bg-surface px-4 py-2 text-xs text-ink-secondary">
            <ShieldCheck className="h-4 w-4 text-success" />
            <span>الحالة: {state.entries.length} إعداد أساسي · {state.scopedEntries.length} تجاوز نطاق</span>
          </span>
        }
      />

      <nav className="flex flex-wrap gap-2">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-bold transition ${
                active ? 'bg-primary text-white shadow-lg shadow-primary/30' : 'bg-surface text-ink-secondary hover:bg-surface-muted'
              }`}
            >
              <Icon className="h-4 w-4" />
              {tab.label}
            </button>
          );
        })}
      </nav>

      {activeTab === 'actions' && (
        <section className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="mb-3 text-sm font-black text-ink">الإجراءات المسجلة</h2>
            <div className="max-h-[480px] space-y-2 overflow-y-auto">
              {ACTION_REGISTRY.map((action) => {
                const resolved = ActionRegistryService.resolve(action.id, admin);
                return (
                  <button
                    key={action.id}
                    type="button"
                    onClick={() => {
                      setSelectedActionId(action.id);
                      setActionLabel(resolved.label === action.label ? '' : resolved.label);
                      setActionVisible(resolved.visible);
                      setActionConfirm(resolved.confirm);
                    }}
                    className={`w-full rounded-xl border px-3 py-2 text-right text-xs transition ${
                      selectedActionId === action.id
                        ? 'border-primary bg-accent-soft text-primary'
                        : 'border-line bg-surface-muted text-ink hover:bg-surface-sunken'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{action.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] ${resolved.enabled ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                        {resolved.enabled ? 'مفعّل' : 'مقيّد'}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-muted">{action.id}</div>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
            <h2 className="text-lg font-black text-ink">تكوين الإجراء: {selectedActionId}</h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-ink-secondary">العنوان (تجاوز)</label>
                <input
                  className={inputCls}
                  value={actionLabel}
                  onChange={(e) => setActionLabel(e.target.value)}
                  placeholder={selectedAction.label}
                />
              </div>
              <div className="flex items-center gap-6 pt-6">
                <label className="flex items-center gap-2 text-xs font-bold text-ink">
                  <input type="checkbox" checked={actionVisible} onChange={(e) => setActionVisible(e.target.checked)} />
                  مرئي
                </label>
                <label className="flex items-center gap-2 text-xs font-bold text-ink">
                  <input type="checkbox" checked={actionConfirm} onChange={(e) => setActionConfirm(e.target.checked)} />
                  يتطلب تأكيد
                </label>
              </div>
            </div>
            <div className="rounded-xl bg-surface-muted p-3 text-xs text-ink-secondary">
              <div>الحالة الفعّالة: <strong>{selectedAction.enabled ? 'مسموح' : 'مقيّد'}</strong></div>
              {selectedAction.reason && <div className="mt-1 text-danger">{selectedAction.reason}</div>}
              <div className="mt-1">الصلاحيات (غير قابلة للتخفيف): {(selectedAction.definition?.permissions ?? []).join('، ') || '—'}</div>
            </div>
            <button
              type="button"
              disabled={!canUpdate}
              onClick={saveAction}
              className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white shadow-lg shadow-primary/30 disabled:opacity-50"
            >
              حفظ تكوين الإجراء
            </button>
          </div>
        </section>
      )}

      {activeTab === 'features' && (
        <section className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="rounded-2xl border border-line bg-surface p-4">
            <h2 className="mb-3 text-sm font-black text-ink">الميزات المسجلة</h2>
            <div className="max-h-[480px] space-y-2 overflow-y-auto">
              {FEATURE_REGISTRY.map((feature) => {
                const resolved = FeatureService.resolve(feature.id, admin);
                return (
                  <button
                    key={feature.id}
                    type="button"
                    onClick={() => setSelectedFeatureId(feature.id)}
                    className={`w-full rounded-xl border px-3 py-2 text-right text-xs transition ${
                      selectedFeatureId === feature.id
                        ? 'border-primary bg-accent-soft text-primary'
                        : 'border-line bg-surface-muted text-ink hover:bg-surface-sunken'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">{feature.label}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] ${resolved.allowed ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                        {resolved.allowed ? 'متاحة' : 'مقيّدة'}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-muted">{feature.id}</div>
                  </button>
                );
              })}
            </div>
          </aside>

          <div className="space-y-4 rounded-2xl border border-line bg-surface p-6">
            <h2 className="text-lg font-black text-ink">تكوين الميزة: {selectedFeatureId}</h2>
            <div className="rounded-xl bg-surface-muted p-3 text-xs text-ink-secondary">
              <div>التوفر (وحدة): <strong>{selectedFeature.available ? 'مفعّل' : 'غير مفعّل'}</strong></div>
              <div className="mt-1">الاستحقاق (اشتراك): <strong>{selectedFeature.entitled ? 'مستحق' : 'غير مستحق'}</strong></div>
              <div className="mt-1">الصلاحية: <strong>{selectedFeature.permitted ? 'ممنوحة' : 'غير ممنوحة'}</strong></div>
              {selectedFeature.reason && <div className="mt-1 text-danger">{selectedFeature.reason}</div>}
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={!canUpdate}
                onClick={() => saveFeatureEntitlement(true)}
                className="rounded-xl bg-success px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                تفعيل الاستحقاق
              </button>
              <button
                type="button"
                disabled={!canUpdate}
                onClick={() => saveFeatureEntitlement(false)}
                className="rounded-xl bg-danger px-4 py-2 text-sm font-bold text-white disabled:opacity-50"
              >
                إلغاء الاستحقاق
              </button>
            </div>
            <p className="text-[11px] text-muted">
              إلغاء الاستحقاق (اشتراك) لا يحذف البيانات. الوحدة والصلاحيات تُدار من مكانها الأصلي.
            </p>
          </div>
        </section>
      )}

      {activeTab === 'scopes' && (
        <section className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <h2 className="text-lg font-black text-ink">تجاوزات النطاق (وراثة)</h2>
          <p className="text-xs text-muted">
            حدد النطاق (فرع/جهاز/مستخدم/...) ثم أدخل تجاوزًا. الأعلى سلطة (منصة ← مستأجر ← نشاط ← شركة ← فرع ← جهاز ← مستخدم) يفوز عند التعارض.
          </p>
          <div className="grid gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">نوع النطاق</label>
              <select className={inputCls} value={scopeType} onChange={(e) => setScopeType(e.target.value as any)}>
                {CONFIGURATION_SCOPE_PRECEDENCE.map((type) => (
                  <option key={type} value={type}>{CONFIGURATION_SCOPE_LABELS[type]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">معرّف النطاق</label>
              <input
                className={inputCls}
                value={scopeId}
                onChange={(e) => setScopeId(e.target.value)}
                placeholder="br_main"
              />
              {scopeType === 'branch' && Array.isArray(branches) && branches.length > 0 && (
                <select className={inputCls + ' mt-2'} value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
                  <option value="">— اختر فرعًا —</option>
                  {branches.map((branch: any) => (
                    <option key={branch.id} value={branch.id}>{branch.name || branch.id}</option>
                  ))}
                </select>
              )}
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">صفحة (path)</label>
              <input className={inputCls} value={scopePagePath} onChange={(e) => setScopePagePath(e.target.value)} placeholder="/dashboard" />
            </div>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            <label className="flex items-center gap-2 text-xs font-bold text-ink">
              <input type="checkbox" checked={scopeEnabled} onChange={(e) => setScopeEnabled(e.target.checked)} />
              مفعّلة
            </label>
            <div>
              <label className="mb-1 block text-[11px] font-bold text-ink-secondary">عنوان (تجاوز)</label>
              <input className={inputCls} value={scopeLabel} onChange={(e) => setScopeLabel(e.target.value)} placeholder="عنوان مخصص" />
            </div>
          </div>
          <button
            type="button"
            disabled={!canUpdate}
            onClick={saveScope}
            className="rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white shadow-lg shadow-primary/30 disabled:opacity-50"
          >
            حفظ تجاوز النطاق
          </button>

          <div className="mt-4 rounded-xl bg-surface-muted p-3 text-xs text-ink-secondary">
            <div>السياق الفعّال: {AppConfigService.getActiveContext().userId ?? '—'} · {AppConfigService.getActiveContext().branchId ?? '—'}</div>
            <div className="mt-1">تجاوزات مسجلة: {state.scopedEntries.length}</div>
          </div>
        </section>
      )}

      {activeTab === 'diagnostics' && (
        <section className="space-y-4 rounded-2xl border border-line bg-surface p-6">
          <h2 className="text-lg font-black text-ink">تشخيصات التكوين</h2>
          <ul className="space-y-2 text-sm text-ink">
            <li>• إعدادات أساسية: {state.entries.length}</li>
            <li>• قواعد DOM/نص: {state.rules.length}</li>
            <li>• تجاوزات نطاق: {state.scopedEntries.length}</li>
            <li>• سلسلة النطاقات: {state.scopeChain.map((ref) => `${ref.type}:${ref.id}`).join(' → ') || '—'}</li>
            <li>• الوحدات المفعّلة: {ModuleRegistryService.getEnabledModuleIds().join('، ')}</li>
            <li>• عدد الإجراءات المسجلة: {ACTION_REGISTRY.length}</li>
            <li>• عدد الميزات المسجلة: {FEATURE_REGISTRY.length}</li>
          </ul>
          <p className="text-[11px] text-muted">
            استخدم «محرك التكوين الديناميكي» (/settings/app-configuration) لإدارة الصفحات/Aقسام/الحقول/النصوص/السياسات/الترقيم/الطباعة.
          </p>
        </section>
      )}
    </div>
  );
};
