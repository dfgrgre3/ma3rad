import { ActivitySettingsCentralPanel } from './components/CentralExtraPanels';
import React from 'react';
import { DataTable } from '../../components/ui/DataTable';
import {
  Layers,
  Save,
  RotateCcw,
  Search,
  Building,
  CheckCircle2,
  Sliders,
  History,
  Tag,
} from 'lucide-react';
import { platformAdminService } from '../../services/domains/platform/PlatformAdminService';
import { CentralUnsupportedNotice } from './components/CentralUnsupportedNotice';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../hooks/platform/useCentralDataSource'; 
import { canPlatform } from '../../hooks/platform/usePlatformPermission';
import type {
  PlatformTenant,
  PlatformTenantActivityConfig,
  PlatformTenantActivityVersion,
} from '../../services/domains/platform/platformTypes';
import {
  BUSINESS_ACTIVITY_FAMILIES,
  getActivityRows,
  type ActivityDefinition,
} from '../../config/activityCatalog';
import {
  getBusinessProfile,
} from '../../config/businessProfiles';
import {
  MODULE_REGISTRY,
  type ModuleDefinition,
} from '../../config/moduleRegistry';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { EmptyState, inputClass, formatDateTime } from './components/PlatformUI';

import { useToast } from '../../components/ui/Toast';
export const PlatformActivitySettingsPage: React.FC = () => {
  const toast = useToast();
  const canManageActivity = canPlatform('activity', 'platform.activity.update');
  const [tenants, setTenants] = React.useState<PlatformTenant[]>([]);
  const [selectedTenantId, setSelectedTenantId] = React.useState<string>('');
  const [loading, setLoading] = React.useState(true);
  const [saving, setSaving] = React.useState(false);

  // Tenant Activity State
  const [activityConfig, setActivityConfig] = React.useState<PlatformTenantActivityConfig | null>(null);
  const [versions, setVersions] = React.useState<PlatformTenantActivityVersion[]>([]);
  const [activeTab, setActiveTab] = React.useState<'catalog' | 'modules' | 'terminology' | 'history'>('catalog');

  // Activity Catalog State
  const [catalogSearch, setCatalogSearch] = React.useState('');
  const [selectedFamilyId, setSelectedFamilyId] = React.useState<string>('all');
  const allActivities = React.useMemo(() => getActivityRows(), []);

  // Form State for editing
  const [selectedActivityId, setSelectedActivityId] = React.useState<string>('');
  const [enabledModules, setEnabledModules] = React.useState<string[]>([]);
  const [customTerminology, setCustomTerminology] = React.useState<Record<string, string>>({});
  const [changeSummary, setChangeSummary] = React.useState('');
  const [rollbackVersion, setRollbackVersion] = React.useState<number | null>(null);

  const loadTenants = React.useCallback(async () => {
    const centralState = getCentralDataSourceState();
    try {
      const list = centralState.active
        ? await centralPlatformClient.listTenants()
        : platformAdminService.listTenants();
      setTenants(list);
      // Pick the first tenant only once — re-running this on every selection
      // would refetch the whole tenant list each time the user switches.
      setSelectedTenantId((prev) => prev || list[0]?.id || '');
    } catch (err) {
      toast.error('تعذر استرجاع قائمة العملاء');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  React.useEffect(() => {
    loadTenants();
  }, [loadTenants]);

  // Load activity config when selected tenant changes
  const loadTenantActivity = React.useCallback(async (tenantId: string) => {
    if (!tenantId) return;
    const centralState = getCentralDataSourceState();
    try {
      let config: PlatformTenantActivityConfig | null;
      let vList: PlatformTenantActivityVersion[];

      if (centralState.active) {
        config = (await centralPlatformClient.getTenantActivity(tenantId)) as PlatformTenantActivityConfig | null;
        vList = (await centralPlatformClient.listTenantActivityVersions(tenantId)) as PlatformTenantActivityVersion[];
      } else {
        config = platformAdminService.getTenantActivity(tenantId);
        vList = platformAdminService.listTenantActivityVersions(tenantId);
      }

      setActivityConfig(config);
      if (config) {
        setSelectedActivityId(config.activityId);
        setEnabledModules([...config.enabledModules || []]);
        setCustomTerminology({ ...(config.customTerminology || {}) });
      }
      setVersions(vList);
    } catch (err) {
      toast.error('تعذر استرجاع نشاط العميل');
    }
  }, [toast]);

  React.useEffect(() => {
    if (selectedTenantId) {
      loadTenantActivity(selectedTenantId);
    }
  }, [selectedTenantId, loadTenantActivity]);

  const handleApplyTemplate = (act: ActivityDefinition) => {
    const profile = getBusinessProfile(act.profileId || act.id);
    setSelectedActivityId(act.id);
    setEnabledModules([...profile.modules.enabledByDefault]);
    setChangeSummary(`تطبيق قالب النشاط: ${act.label}`);
    toast.info(`تم تحميل قالب [${act.label}]. اضغط "حفظ النشاط" لتطبيقه على هذا العميل.`);
  };

  const handleSaveActivity = async () => {
    if (!canManageActivity) { toast.error('لا تملك صلاحية إدارة الأنشطة'); return; }
    if (!selectedTenantId || !selectedActivityId) return;
    setSaving(true);
    const centralState = getCentralDataSourceState();
    try {
      const act = allActivities.find((a) => a.id === selectedActivityId);
      let updated: PlatformTenantActivityConfig;

      if (centralState.active) {
        // Central API contract only accepts activityId/enabledModules/
        // customTerminology — profileId & changeSummary are local-only fields
        // the server silently ignores, so they are not sent.
        updated = (await centralPlatformClient.saveTenantActivity(selectedTenantId, {
          activityId: selectedActivityId,
          enabledModules,
          customTerminology,
        })) as PlatformTenantActivityConfig;
      } else {
        updated = platformAdminService.saveTenantActivity({
          tenantId: selectedTenantId,
          activityId: selectedActivityId,
          profileId: act?.profileId || selectedActivityId,
          enabledModules,
          customTerminology,
          changeSummary: changeSummary.trim() || undefined,
        });
      }

      setActivityConfig(updated);
      setChangeSummary('');
      toast.success(`تم حفظ وتحديث إعدادات النشاط بنجاح (إصدار #${updated.version})`);
      loadTenantActivity(selectedTenantId);
    } catch (err) {
      toast.error('تعذر حفظ النشاط', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = (ver: number) => {
    if (!canManageActivity) { toast.error('لا تملك صلاحية إدارة الأنشطة'); return; }
    setRollbackVersion(ver);
  };

  const confirmRollback = async () => {
    const ver = rollbackVersion;
    if (ver == null) return;
    setRollbackVersion(null);
    setSaving(true);
    const centralState = getCentralDataSourceState();
    try {
      let restored: PlatformTenantActivityConfig;
      if (centralState.active) {
        restored = (await centralPlatformClient.rollbackTenantActivity(selectedTenantId, ver)) as PlatformTenantActivityConfig;
      } else {
        restored = platformAdminService.rollbackTenantActivity(selectedTenantId, ver);
      }
      setActivityConfig(restored);
      toast.success(`تم استرجاع إعدادات النشاط بنجاح إلى النسخة #${ver}`);
      loadTenantActivity(selectedTenantId);
    } catch (err) {
      toast.error('فشل الاسترجاع', err instanceof Error ? err.message : undefined);
    } finally {
      setSaving(false);
    }
  };

  const toggleModule = (modId: string) => {
    if (enabledModules.includes(modId)) {
      setEnabledModules(enabledModules.filter((m) => m !== modId));
    } else {
      setEnabledModules([...enabledModules, modId]);
    }
  };

  const filteredActivities = React.useMemo(() => {
    return allActivities.filter((act) => {
      const matchSearch =
        !catalogSearch.trim() ||
        act.label.toLowerCase().includes(catalogSearch.toLowerCase()) ||
        act.id.toLowerCase().includes(catalogSearch.toLowerCase());
      const matchFamily = selectedFamilyId === 'all' || act.familyId === selectedFamilyId;
      return matchSearch && matchFamily;
    });
  }, [allActivities, catalogSearch, selectedFamilyId]);

  const selectedTenant = tenants.find((t) => t.id === selectedTenantId);
  const centralMode = getCentralDataSourceState().active;

  return (
    <div className="space-y-5">
      <CentralUnsupportedNotice feature="إعدادات الأنشطة (Activity Settings)" />
      <PageHeader
        title="إدارة الأنشطة والقوالب التجارية للعملاء"
        description="تخصيص نشاط كل عميل بمعزل تام: قوالب الأنشطة، الوحدات، المصطلحات، وسجل استرجاع الإصدارات السابقة."
        icon={<Layers className="h-5 w-5 text-primary" />}
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="primary"
              size="sm"
              leadingIcon={<Save className="h-3.5 w-3.5" />}
              onClick={handleSaveActivity}
              disabled={saving || !selectedTenantId || !canManageActivity}
            >
              {saving ? 'جارٍ الحفظ...' : 'حفظ نشاط العميل'}
            </Button>
          </div>
        }
      />

      {/* Tenant Selection Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-line bg-surface p-4 shadow-sm">
        <div className="flex items-center gap-3">
          <Building className="h-5 w-5 text-muted" />
          <div>
            <label className="text-xs font-bold text-ink block">حدد العميل المستهدف:</label>
            <select
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className={`${inputClass} !py-1 text-xs min-w-[260px] font-semibold text-ink`}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.code}) — {t.businessType || 'عام'}
                </option>
              ))}
            </select>
          </div>
        </div>

        {activityConfig && selectedTenant && (
          <div className="flex items-center gap-4 text-xs bg-surface-muted border border-line rounded-lg px-4 py-2">
            <div>
              النشاط الحالي:{' '}
              <strong className="text-primary">
                {allActivities.find((a) => a.id === activityConfig.activityId)?.label || activityConfig.activityId}
              </strong>
            </div>
            <div>
              الإصدار المطبق: <strong className="text-ink">#{activityConfig.version}</strong>
            </div>
            <div>
              الوحدات النشطة: <strong className="text-success">{activityConfig.enabledModules.length}</strong>
            </div>
          </div>
        )}

        {centralMode && (
          <p className="w-full text-[10px] text-muted">
            في الوضع المركزي لا يُرسَل «وصف التغيير» (changeSummary) — واجهة الخادم تقبل حالياً النشاط والوحدات والمصطلحات فقط.
          </p>
        )}
      </div>

      {/* Tabs */}
      <div className="flex overflow-x-auto border-b border-line bg-surface px-2 pt-2 rounded-t-xl gap-1">
        <button
          onClick={() => setActiveTab('catalog')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold whitespace-nowrap transition-colors ${
            activeTab === 'catalog'
              ? 'border-primary text-primary bg-accent-soft/40'
              : 'border-transparent text-ink-secondary hover:text-ink'
          }`}
        >
          <Layers className="h-4 w-4" /> كتالوج وقوالب الأنشطة الجاهزة
        </button>
        <button
          onClick={() => setActiveTab('modules')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold whitespace-nowrap transition-colors ${
            activeTab === 'modules'
              ? 'border-primary text-primary bg-accent-soft/40'
              : 'border-transparent text-ink-secondary hover:text-ink'
          }`}
        >
          <Sliders className="h-4 w-4" /> الوحدات المطلوبة ({enabledModules.length})
        </button>
        <button
          onClick={() => setActiveTab('terminology')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold whitespace-nowrap transition-colors ${
            activeTab === 'terminology'
              ? 'border-primary text-primary bg-accent-soft/40'
              : 'border-transparent text-ink-secondary hover:text-ink'
          }`}
        >
          <Tag className="h-4 w-4" /> المصطلحات والشاشات
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-semibold whitespace-nowrap transition-colors ${
            activeTab === 'history'
              ? 'border-primary text-primary bg-accent-soft/40'
              : 'border-transparent text-ink-secondary hover:text-ink'
          }`}
        >
          <History className="h-4 w-4" /> سجل الإصدارات والاسترجاع ({versions.length})
        </button>
      </div>

      {/* Main Tab Content Card */}
      <div className="rounded-b-xl rounded-tr-xl border border-line bg-surface p-6 shadow-sm">
        {/* 1. Catalog Tab */}
        {activeTab === 'catalog' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-[260px] flex-1">
                <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
                <input
                  value={catalogSearch}
                  onChange={(e) => setCatalogSearch(e.target.value)}
                  placeholder="ابحث في أكثر من 80 نشاطاً تجارياً..."
                  className={`${inputClass} pr-9`}
                />
              </div>

              <select
                value={selectedFamilyId}
                onChange={(e) => setSelectedFamilyId(e.target.value)}
                className={`${inputClass} max-w-[220px]`}
              >
                <option value="all">كل القطاعات التجارية</option>
                {BUSINESS_ACTIVITY_FAMILIES.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
              {filteredActivities.map((act) => {
                const isCurrent = selectedActivityId === act.id;
                const profile = getBusinessProfile(act.profileId || act.id);
                return (
                  <div
                    key={act.id}
                    className={`rounded-xl border p-4 transition-all flex flex-col justify-between ${
                      isCurrent
                        ? 'border-primary bg-accent-soft/40 ring-1 ring-primary shadow-sm'
                        : 'border-line bg-surface hover:border-line-strong'
                    }`}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-xs font-bold text-ink">{act.label}</h4>
                        {isCurrent && (
                          <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-primary text-white text-[9.5px] px-2 py-0.5 font-bold">
                            <CheckCircle2 className="h-3 w-3" /> النشاط المحدد
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted mt-1 line-clamp-2">
                        {profile.description.ar}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-1">
                        {profile.modules.enabledByDefault.slice(0, 4).map((mod) => (
                          <span key={mod} className="rounded bg-surface-sunken text-ink-secondary px-1.5 py-0.5 text-[9.5px]">
                            {mod}
                          </span>
                        ))}
                        {profile.modules.enabledByDefault.length > 4 && (
                          <span className="text-[9.5px] text-muted">
                            +{profile.modules.enabledByDefault.length - 4} وحدات
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="pt-4 mt-3 border-t border-line flex items-center justify-between">
                      <span className="text-[10px] font-mono text-muted">{act.id}</span>
                      <Button
                        variant={isCurrent ? 'secondary' : 'ghost'}
                        size="sm"
                        onClick={() => handleApplyTemplate(act)}
                        className="text-xs"
                      >
                        {isCurrent ? 'إعادة تعيين القالب' : 'تطبيق القالب'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* 2. Modules Tab */}
        {activeTab === 'modules' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-bold text-ink">الوحدات المفعلة لنشاط هذا العميل</h3>
                <p className="text-xs text-muted">
                  تحديد الوحدات المتاحة لهذا العميل دون التأثير على أي عميل آخر على المنصة.
                </p>
              </div>
              <span className="text-xs font-semibold text-ink-secondary bg-surface-sunken px-3 py-1 rounded-full">
                {enabledModules.length} وحدة مفعلة
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3 pt-2">
              {MODULE_REGISTRY.map((mod: ModuleDefinition) => {
                const isEnabled = enabledModules.includes(mod.id);
                return (
                  <label
                    key={mod.id}
                    className={`flex items-start gap-3 p-3 rounded-xl border cursor-pointer transition-colors ${
                      isEnabled ? 'border-accent-border bg-accent-soft/30' : 'border-line bg-surface hover:bg-surface-muted'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={isEnabled}
                      onChange={() => toggleModule(mod.id)}
                      disabled={!canManageActivity}
                      className="mt-1 h-4 w-4 rounded border-line-strong text-primary focus:ring-primary"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-bold text-ink">{mod.label}</span>
                        <span className="text-[9.5px] font-mono text-muted">{mod.id}</span>
                      </div>
                      <p className="text-[11px] text-muted mt-0.5 line-clamp-1">{mod.description}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* 3. Terminology Tab */}
        {activeTab === 'terminology' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-bold text-ink">تخصيص المصطلحات والشاشات القطاعية</h3>
              <p className="text-xs text-muted">
                مواءمة مسميات النظام لتناسب طبيعة نشاط العميل (مثال: "صنف" مقابل "طبق" أو "خدمة" أو "عقار").
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 max-w-2xl pt-2">
              <div>
                <label className="text-xs font-bold text-ink block mb-1">مسمى المنتج / الصنف الأساسي</label>
                <input
                  type="text"
                  value={customTerminology['product_name'] || ''}
                  onChange={(e) => setCustomTerminology({ ...customTerminology, product_name: e.target.value })}
                  disabled={!canManageActivity}
                  className={inputClass}
                  placeholder="مثال: بلاطة، صنف، وجبة، قطعة، خدمة"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-ink block mb-1">مسمى الطرف المقابل (العميل)</label>
                <input
                  type="text"
                  value={customTerminology['customer_name'] || ''}
                  onChange={(e) => setCustomTerminology({ ...customTerminology, customer_name: e.target.value })}
                  disabled={!canManageActivity}
                  className={inputClass}
                  placeholder="مثال: عميل، زبون، ضيف، مريض، موكل"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-ink block mb-1">مسمى المخزن / المستودع</label>
                <input
                  type="text"
                  value={customTerminology['warehouse_name'] || ''}
                  onChange={(e) => setCustomTerminology({ ...customTerminology, warehouse_name: e.target.value })}
                  disabled={!canManageActivity}
                  className={inputClass}
                  placeholder="مثال: معرض، مستودع، فرع، صالة، مخزن"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-ink block mb-1">مسمى الفاتورة / أمر البيع</label>
                <input
                  type="text"
                  value={customTerminology['invoice_name'] || ''}
                  onChange={(e) => setCustomTerminology({ ...customTerminology, invoice_name: e.target.value })}
                  disabled={!canManageActivity}
                  className={inputClass}
                  placeholder="مثال: فاتورة ضريبية، شيك طاولة، إيصال، تذكرة"
                />
              </div>
            </div>
          </div>
        )}

        {/* 4. History & Rollback Tab */}
        {activeTab === 'history' && (
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-bold text-ink">سجل إصدارات النشاط والاسترجاع (Snapshots)</h3>
              <p className="text-xs text-muted">
                يتم حفظ نسخة تلقائية مع كل تعديل على نشاط العميل مع إمكانية استرجاع أي إصدار سابق فوراً.
              </p>
            </div>

            {versions.length === 0 ? (
              <EmptyState
                icon={<History className="h-5 w-5 text-muted" />}
                title="لا توجد إصدارات سابقة"
                description="سيتم إنشاء لقطات تاريخية عند إجراء أول عملية حفظ لنشاط العميل."
              />
            ) : (
              <div className="overflow-x-auto rounded-xl border border-line">
                <DataTable
                  ariaLabel="سجل إصدارات الأنشطة"
                  rows={versions}
                  rowKey={(ver) => String(ver.id)}
                  dense
                  tableClassName="text-xs"
                  rowClassName={() => 'transition hover:bg-surface-muted/70'}
                  columns={[
                    { key: 'ver', header: 'رقم الإصدار', render: (ver) => <span className="font-bold text-primary">#{ver.version}</span> },
                    { key: 'activity', header: 'النشاط التجاري', render: (ver) => <span className="font-semibold text-ink">{allActivities.find((a) => a.id === ver.activityId)?.label || ver.activityId}</span> },
                    { key: 'reason', header: 'سبب التحديث', render: (ver) => <span className="text-ink-secondary">{ver.changeSummary || '—'}</span> },
                    { key: 'by', header: 'المنفذ', render: (ver) => <span className="text-ink-secondary">{ver.createdBy || 'النظام'}</span> },
                    { key: 'date', header: 'تاريخ الإصدار', render: (ver) => <span className="font-mono text-muted" dir="ltr">{formatDateTime(ver.createdAt)}</span> },
                    {
                      key: 'action', header: 'الإجراء', align: 'center',
                      render: (ver) => canManageActivity ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          leadingIcon={<RotateCcw className="h-3 w-3 text-warning" />}
                          onClick={() => handleRollback(ver.version)}
                          className="text-xs"
                        >
                          استرجاع
                        </Button>
                      ) : null,
                    },
                  ]}
                />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Rollback confirmation */}
      <Modal
        open={rollbackVersion != null}
        onClose={() => setRollbackVersion(null)}
        title={`استرجاع إصدار النشاط #${rollbackVersion ?? ''}`}
        size="sm"
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setRollbackVersion(null)}>إلغاء</Button>
            <Button variant="primary" onClick={() => void confirmRollback()} disabled={saving}>
              {saving ? 'جارٍ الاسترجاع...' : 'تأكيد الاسترجاع'}
            </Button>
          </div>
        }
      >
        <p className="text-xs text-ink-secondary leading-relaxed">
          سيتم استرجاع إعدادات نشاط العميل «{selectedTenant?.name ?? ''}» إلى الإصدار #{rollbackVersion}.
          سيُنشأ إصدار جديد بنفس محتوى النسخة المختارة — لا تُحذف الإصدارات السابقة.
        </p>
      </Modal>
      <ActivitySettingsCentralPanel />
    </div>
  );
};

export default PlatformActivitySettingsPage;
