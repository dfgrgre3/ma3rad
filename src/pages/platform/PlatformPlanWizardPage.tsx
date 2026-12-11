import React from 'react';
import { PlanWizardStep0SelectPlan } from './components/planWizard/PlanWizardStep0SelectPlan';
import { PlanWizardStep2Features } from './components/planWizard/PlanWizardStep2Features';
import { PlanWizardStep4Review } from './components/planWizard/PlanWizardStep4Review';
import { useSearchParams } from 'react-router-dom';
import {
  BadgeCheck,
  Check,
  ChevronLeft,
  ChevronRight,
  Layers3,
  LayoutGrid,
  MonitorSmartphone,
  Package,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import { platformAdminService } from '../../services/domains/platform/PlatformAdminService';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../hooks/platform/useCentralDataSource';
import { canPlatform } from '../../hooks/platform/usePlatformPermission';
import type { PlatformPlanInput } from '../../services/domains/platform/platformTypes';

import { PLATFORM_MODULE_TO_REGISTRY_IDS } from '../../config/platformModuleMap';
import { listTenantPageGroups, listTenantPages, type TenantPage, type TenantPageGroup } from '../../config/tenantPageCatalog';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { PageHeader } from '../../components/ui/PageHeader';
import { inputClass } from './components/PlatformUI';
import { useToast } from '../../components/ui/Toast';
import {
  emptyFeatureForm,
  normalizeFeature,
  normalizeModule,
  normalizePlan,
  numericInput,
  type CatalogFeature,
  type CatalogModule,
  type CatalogPlan,
  type FeatureFormState,
} from './PlatformPlanWizardPage/shared';
import {
  expandPermissionCodes,
  featureHiddenPathsForPlan,
  permissionsForPagePath,
} from './components/access/pageAccessRules';
import {
  emptyFeatureConfigDraft,
  featureConfigSignature,
  serializeFeatureConfig,
  splitFeatureConfig,
  type TenantFeatureConfigDraft,
} from './components/access/featureConfigDraft';
import { PlanDetailsModal } from './PlatformPlanWizardPage/PlanDetailsModal';
import { PagePermissionsModal, type PagePermissionDraft } from './components/access/PagePermissionsModal';
import { PlanPreviewPanel } from './PlatformPlanWizardPage/PlanPreviewPanel';
import { CopyFromPlanModal } from './PlatformPlanWizardPage/CopyFromPlanModal';
import { PlanWizardStep1Modules } from './components/planWizard/PlanWizardStep1Modules';
import { PlanWizardStep3Pages } from './components/planWizard/PlanWizardStep3Pages';
import { FeatureFlagModal } from './components/planWizard/FeatureFlagModal';
import { PagePickerModal } from './components/planWizard/PagePickerModal';

// ─── Step indicator ────────────────────────────────────────────────────────────

const WIZARD_STEPS = [
  { key: 'plan', label: 'الخطة', icon: <Layers3 className="h-4 w-4" /> },
  { key: 'modules', label: 'الوحدات والصفحات', icon: <LayoutGrid className="h-4 w-4" /> },
  { key: 'features', label: 'المميزات', icon: <Sparkles className="h-4 w-4" /> },
  { key: 'pages', label: 'إظهار وإخفاء الصفحات', icon: <MonitorSmartphone className="h-4 w-4" /> },
  { key: 'review', label: 'المراجعة والتطبيق', icon: <BadgeCheck className="h-4 w-4" /> },
];

const StepIndicator: React.FC<{ step: number }> = ({ step }) => (
  <div className="mb-5">
    <ol className="flex items-center gap-1 sm:gap-2">
      {WIZARD_STEPS.map((item, index) => {
        const done = index < step;
        const active = index === step;
        return (
          <React.Fragment key={item.key}>
            {index > 0 && <span className={`h-px flex-1 ${index <= step ? 'bg-success' : 'bg-surface-sunken'}`} />}
            <li className="flex items-center gap-2">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-[11px] font-black transition ${
                  done
                    ? 'border-success bg-success text-white'
                    : active
                      ? 'border-success bg-success-soft text-success'
                      : 'border-line bg-surface-muted text-muted'
                }`}
                title={item.label}
                aria-current={active ? 'step' : undefined}
              >
                {done ? <Check className="h-4 w-4" /> : index + 1}
              </span>
              <span className={`hidden text-[11px] font-semibold lg:inline ${active ? 'text-success' : done ? 'text-ink-secondary' : 'text-muted'}`}>
                {item.label}
              </span>
            </li>
          </React.Fragment>
        );
      })}
    </ol>
    <div className="mt-2 flex items-center justify-between lg:hidden">
      <span className="text-[12px] font-bold text-ink">الخطوة {step + 1} من {WIZARD_STEPS.length}</span>
      <span className="text-[11px] font-semibold text-success">{WIZARD_STEPS[step].label}</span>
    </div>
  </div>
);

// ─── Main wizard page ─────────────────────────────────────────────────────────

export const PlatformPlanWizardPage: React.FC = () => {
  const toast = useToast();
  const [searchParams] = useSearchParams();
  const canManage = canPlatform('product', 'platform.product.update') || canPlatform('plans');
  const canManagePlans = canPlatform('plans');

  const [step, setStep] = React.useState(0);
  const [loading, setLoading] = React.useState(true);
  const [applying, setApplying] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [centralActive, setCentralActive] = React.useState(false);

  const [plans, setPlans] = React.useState<CatalogPlan[]>([]);
  const [modules, setModules] = React.useState<CatalogModule[]>([]);
  const [features, setFeatures] = React.useState<CatalogFeature[]>([]);
  const [pageGroups, setPageGroups] = React.useState<TenantPageGroup[]>([]);

  const [selectedPlanId, setSelectedPlanId] = React.useState<string | null>(null);
  const [moduleDraft, setModuleDraft] = React.useState<Set<string>>(new Set());
  const [featureDraft, setFeatureDraft] = React.useState<Set<string>>(new Set());
  const [featureConfig, setFeatureConfig] = React.useState<TenantFeatureConfigDraft>(emptyFeatureConfigDraft);
  const [draftLoaded, setDraftLoaded] = React.useState(false);
  // Serialized snapshot of the last loaded/applied page config — drives the
  // "unapplied changes" badge for page-permission edits.
  const featureConfigBaselineRef = React.useRef<string>('');

  // Plan details modal (create + edit)
  const [planFormOpen, setPlanFormOpen] = React.useState(false);
  const [editingPlan, setEditingPlan] = React.useState<CatalogPlan | null>(null);
  const [planSaving, setPlanSaving] = React.useState(false);

  // Feature modal / picker / delete
  const [featureFormOpen, setFeatureFormOpen] = React.useState(false);
  const [featureForm, setFeatureForm] = React.useState<FeatureFormState>(emptyFeatureForm);
  const [pagePickerOpen, setPagePickerOpen] = React.useState(false);
  const [deleteTarget, setDeleteTarget] = React.useState<CatalogFeature | null>(null);
  const [featureSaving, setFeatureSaving] = React.useState(false);
  const [featureSearch, setFeatureSearch] = React.useState('');

  // Copy-from-plan modal
  const [copyOpen, setCopyOpen] = React.useState(false);
  const [copying, setCopying] = React.useState(false);

  // Per-page permissions modal
  const [pagePermTarget, setPagePermTarget] = React.useState<TenantPage | null>(null);

  // Memoized so the modal's seed effect does not reset in-progress edits on
  // every parent re-render.
  const pagePermInitialDisabled = React.useMemo(
    () =>
      pagePermTarget
        ? permissionsForPagePath(pagePermTarget.path)
            .filter((perm) => expandPermissionCodes(perm.code).some((code) => featureConfig.disabledPermissions.has(code)))
            .map((perm) => perm.code)
        : [],
    [pagePermTarget, featureConfig.disabledPermissions]
  );

  const selectedPlan = React.useMemo(
    () => plans.find((plan) => plan.id === selectedPlanId) ?? null,
    [plans, selectedPlanId]
  );

  const allPages = React.useMemo(() => listTenantPages(), []);
  const catalogPaths = React.useMemo(() => new Set(allPages.map((page) => page.path)), [allPages]);

  // Pages owned by each platform module code (via the platform→registry map).
  const pagesByModuleCode = React.useMemo(() => {
    const map = new Map<string, TenantPage[]>();
    for (const [code, registryIds] of Object.entries(PLATFORM_MODULE_TO_REGISTRY_IDS)) {
      const ownerIds = new Set(registryIds);
      map.set(code, allPages.filter((page) => page.moduleId !== null && ownerIds.has(page.moduleId)));
    }
    return map;
  }, [allPages]);

  // registry module id → platform module codes that own it (inverted map, for preview).
  const registryToPlatformCodes = React.useMemo(() => {
    const map = new Map<string, string[]>();
    for (const [code, registryIds] of Object.entries(PLATFORM_MODULE_TO_REGISTRY_IDS)) {
      for (const registryId of registryIds) {
        const list = map.get(registryId) ?? [];
        list.push(code);
        map.set(registryId, list);
      }
    }
    return map;
  }, []);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const centralState = getCentralDataSourceState();
      if (centralState.misconfigured) {
        throw new Error('مصدر البيانات مضبوط على «المركزي» لكن جسر الاتصال بالسيرفر غير متاح في هذا الإصدار.');
      }
      const central = centralState.active;
      setCentralActive(central);
      if (central) {
        // Let failures surface in the error state — an empty catalog is not a
        // successful load.
        const [pl, md, fl] = await Promise.all([
          centralPlatformClient.listPlans(),
          centralPlatformClient.listModules(),
          centralPlatformClient.listFeatureFlags(),
        ]);
        setPlans((Array.isArray(pl) ? pl : []).map(normalizePlan));
        setModules((Array.isArray(md) ? md : []).map(normalizeModule));
        setFeatures((Array.isArray(fl) ? fl : []).map(normalizeFeature));
      } else {
        setPlans(platformAdminService.listPlans().map(normalizePlan));
        setModules(platformAdminService.listModules().map(normalizeModule));
        setFeatures(platformAdminService.listFeatureFlags().map(normalizeFeature));
      }
      setPageGroups(listTenantPageGroups());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذر تحميل بيانات الكتالوج.');
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    load();
  }, [load]);

  // ─── Plan feature-config (hiddenMenus + featurePermissions + disabledPermissions) ───

  const loadPlanFeatureConfig = React.useCallback(
    async (planId: string): Promise<TenantFeatureConfigDraft> => {
      if (centralActive) {
        try {
          const data = await centralPlatformClient.getFeaturePermissions({ tenantId: null, planId });
          return splitFeatureConfig(data, catalogPaths);
        } catch {
          return emptyFeatureConfigDraft();
        }
      }
      try {
        const settings = platformAdminService.getSettings();
        const read = (key: string): unknown => {
          const raw = settings[key];
          if (raw == null) return undefined;
          if (typeof raw === 'string') {
            try { return JSON.parse(raw); } catch { return undefined; }
          }
          return raw;
        };
        return splitFeatureConfig(
          {
            hiddenMenus: (read(`planCatalog.hiddenPages.${planId}`) as string[] | undefined) ?? [],
            disabledPermissions: (read(`planCatalog.disabledPermissions.${planId}`) as string[] | undefined) ?? [],
            featurePermissions: (read(`planCatalog.featurePermissions.${planId}`) as Array<Record<string, unknown>> | undefined) ?? [],
          },
          catalogPaths
        );
      } catch {
        return emptyFeatureConfigDraft();
      }
    },
    [centralActive, catalogPaths]
  );

  // Guards against a slower earlier selection overwriting a newer one.
  const selectSeqRef = React.useRef(0);
  const selectPlan = React.useCallback(
    async (plan: CatalogPlan) => {
      const seq = ++selectSeqRef.current;
      setSelectedPlanId(plan.id);
      setModuleDraft(new Set(plan.includedModules));
      setFeatureDraft(new Set(plan.features));
      setDraftLoaded(false);
      const config = await loadPlanFeatureConfig(plan.id);
      if (seq !== selectSeqRef.current) return; // superseded by a newer selection
      setFeatureConfig(config);
      featureConfigBaselineRef.current = featureConfigSignature(config);
      setDraftLoaded(true);
    },
    [loadPlanFeatureConfig]
  );

  React.useEffect(() => {
    if (!selectedPlanId && plans.length > 0) {
      // Deep-link support: /platform/plan-catalog?plan=<id> preselects a plan.
      const wanted = searchParams.get('plan');
      const def =
        (wanted ? plans.find((plan) => plan.id === wanted) : undefined) ??
        plans.find((plan) => plan.isDefault && plan.isActive) ??
        plans.find((plan) => plan.isActive) ??
        plans[0];
      if (def) void selectPlan(def);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plans]);

  const resetDrafts = () => {
    if (!selectedPlan) return;
    setModuleDraft(new Set(selectedPlan.includedModules));
    setFeatureDraft(new Set(selectedPlan.features));
    void loadPlanFeatureConfig(selectedPlan.id).then((config) => {
      setFeatureConfig(config);
      featureConfigBaselineRef.current = featureConfigSignature(config);
    });
  };

  // ─── Plan details (create + edit) ─────────────────────────────────────────

  const openCreatePlan = () => {
    setEditingPlan(null);
    setPlanFormOpen(true);
  };

  const openEditPlan = (plan: CatalogPlan) => {
    if (!canManagePlans) {
      toast.warning('لا تملك صلاحية إدارة الخطط');
      return;
    }
    setEditingPlan(plan);
    setPlanFormOpen(true);
  };

  const savePlanDetails = async (input: PlatformPlanInput) => {
    if (!canManagePlans) {
      toast.error('لا تملك صلاحية إدارة الخطط');
      return;
    }
    const name = input.name?.trim() ?? '';
    const code = input.code?.trim() ?? '';
    if (!name || !code) {
      toast.error('اسم الخطة ورمزها مطلوبان');
      return;
    }
    if (!editingPlan && !/^[A-Z0-9_]+$/.test(code)) {
      toast.error('رمز الخطة يجب أن يحتوي على أحرف إنجليزية كبيرة وأرقام و_ فقط');
      return;
    }
    setPlanSaving(true);
    try {
      const payload: PlatformPlanInput = {
        ...input,
        name,
        code,
        price: numericInput(input.price),
        monthlyPrice: input.monthlyPrice == null ? undefined : numericInput(input.monthlyPrice),
        yearlyPrice: input.yearlyPrice == null ? undefined : numericInput(input.yearlyPrice),
        trialDays: input.trialDays == null ? undefined : numericInput(input.trialDays),
        seatsLimit: numericInput(input.seatsLimit, 1),
        branchesLimit: numericInput(input.branchesLimit, 1),
        devicesLimit: numericInput(input.devicesLimit, 1),
      };
      const saved = editingPlan
        ? centralActive
          ? await centralPlatformClient.updatePlan(editingPlan.id, payload as Record<string, any>)
          : platformAdminService.updatePlan(editingPlan.id, payload)
        : centralActive
          ? await centralPlatformClient.createPlan(payload as Record<string, any>)
          : platformAdminService.createPlan(payload);
      toast.success(editingPlan ? 'تم تحديث بيانات الخطة' : 'تم إنشاء الخطة', name);
      setPlanFormOpen(false);
      setEditingPlan(null);
      await load();
      const savedPlan = normalizePlan(saved);
      if (savedPlan.id) void selectPlan(savedPlan);
    } catch (err) {
      toast.error(editingPlan ? 'تعذر تحديث الخطة' : 'تعذر إنشاء الخطة', err instanceof Error ? err.message : undefined);
    } finally {
      setPlanSaving(false);
    }
  };

  // ─── Feature flag operations ──────────────────────────────────────────────

  const openFeatureForm = (feature?: CatalogFeature) => {
    setFeatureForm(
      feature
        ? {
            id: feature.id,
            code: feature.code,
            name: feature.name,
            description: feature.description ?? '',
            category: feature.category ?? '',
            isEnabled: feature.isEnabled,
            rolloutPercent: feature.rolloutPercent,
            isStagingOnly: feature.isStagingOnly,
            minPlanTier: feature.minPlanTier ?? '',
            pagePaths: [...feature.pagePaths],
          }
        : { ...emptyFeatureForm }
    );
    setFeatureFormOpen(true);
  };

  const saveFeature = async () => {
    if (!featureForm.code.trim() || !featureForm.name.trim()) {
      toast.error('رمز الميزة واسمها مطلوبان');
      return;
    }
    setFeatureSaving(true);
    try {
      const rollout = Number(featureForm.rolloutPercent);
      const safeRollout = Number.isFinite(rollout) ? Math.min(100, Math.max(0, Math.round(rollout))) : 100;
      const payload = {
        id: featureForm.id,
        code: featureForm.code.trim(),
        name: featureForm.name.trim(),
        description: featureForm.description || undefined,
        category: featureForm.category || undefined,
        isEnabled: featureForm.isEnabled,
        rolloutPercent: safeRollout,
        isStagingOnly: featureForm.isStagingOnly,
        minPlanTier: featureForm.minPlanTier || null,
        pagePaths: featureForm.pagePaths,
      };
      if (centralActive) {
        if (featureForm.id) {
          await centralPlatformClient.updateFeatureFlag(featureForm.id, {
            name: payload.name,
            description: payload.description,
            isEnabled: payload.isEnabled,
            rolloutPercentage: payload.rolloutPercent,
            pagePaths: payload.pagePaths,
          });
        } else {
          await centralPlatformClient.createFeatureFlag({
            key: payload.code,
            name: payload.name,
            description: payload.description,
            isEnabled: payload.isEnabled,
            rolloutPercentage: payload.rolloutPercent,
            pagePaths: payload.pagePaths,
          });
        }
      } else {
        platformAdminService.upsertFeatureFlag(payload);
      }
      toast.success(featureForm.id ? 'تم تحديث الميزة' : 'تم إنشاء الميزة');
      setFeatureFormOpen(false);
      await load();
    } catch (err) {
      toast.error('تعذر حفظ الميزة', err instanceof Error ? err.message : undefined);
    } finally {
      setFeatureSaving(false);
    }
  };

  const toggleFeatureEnabled = async (feature: CatalogFeature) => {
    try {
      if (centralActive) {
        await centralPlatformClient.updateFeatureFlag(feature.id, { isEnabled: !feature.isEnabled });
      } else {
        platformAdminService.setFeatureEnabled(feature.id, !feature.isEnabled);
      }
      toast.success(feature.isEnabled ? 'تم تعطيل الميزة' : 'تم تفعيل الميزة');
      await load();
    } catch (err) {
      toast.error('تعذر تحديث الميزة', err instanceof Error ? err.message : undefined);
    }
  };

  const confirmDeleteFeature = async () => {
    if (!deleteTarget) return;
    setFeatureSaving(true);
    try {
      if (centralActive) {
        await centralPlatformClient.deleteFeatureFlag(deleteTarget.id);
      } else {
        platformAdminService.deleteFeatureFlag(deleteTarget.id);
        // Strip the deleted code from every plan's feature list, reporting any
        // plan that could not be updated instead of failing silently.
        let stripFailures = 0;
        for (const plan of plans) {
          if (plan.features.includes(deleteTarget.code)) {
            try {
              platformAdminService.updatePlan(plan.id, {
                name: plan.name,
                code: plan.code,
                features: plan.features.filter((code) => code !== deleteTarget.code),
              });
            } catch {
              stripFailures += 1;
            }
          }
        }
        if (stripFailures > 0) {
          toast.warning('حُذفت الميزة لكن تعذر تحديث بعض الخطط', `${stripFailures} خطة ما زالت تشير إليها — راجع صفحة الخطط.`);
        }
      }
      if (selectedPlanId && featureDraft.has(deleteTarget.code)) {
        setFeatureDraft((current) => {
          const next = new Set(current);
          next.delete(deleteTarget.code);
          return next;
        });
      }
      toast.success('تم حذف الميزة', deleteTarget.name);
      setDeleteTarget(null);
      await load();
    } catch (err) {
      toast.error('تعذر حذف الميزة', err instanceof Error ? err.message : undefined);
    } finally {
      setFeatureSaving(false);
    }
  };

  // ─── Per-page permissions draft ───────────────────────────────────────────

  const pagePermCodes = React.useCallback(
    (path: string) => new Set(permissionsForPagePath(path).map((perm) => perm.code)),
    []
  );

  const savePagePermissions = (page: TenantPage, draft: PagePermissionDraft) => {
    setFeatureConfig((current) => {
      const hiddenMenus = new Set(current.hiddenMenus);
      if (draft.hidden) hiddenMenus.add(page.path);
      else hiddenMenus.delete(page.path);

      const featurePerms = new Map(current.featurePerms);
      if (draft.featurePerm) featurePerms.set(page.path, draft.featurePerm);
      else featurePerms.delete(page.path);

      const disabledPermissions = new Set(current.disabledPermissions);
      // Clear the whole code family (canonical + legacy aliases) so re-enabling
      // a permission does not leave stale expanded codes behind.
      for (const code of pagePermCodes(page.path)) {
        for (const expanded of expandPermissionCodes(code)) disabledPermissions.delete(expanded);
      }
      for (const code of draft.disabledCodes) disabledPermissions.add(code);

      return { ...current, hiddenMenus, featurePerms, disabledPermissions };
    });
    toast.success('حُفظت صلاحيات الصفحة في المسودة', page.label);
  };

  // ─── Copy settings from another plan ──────────────────────────────────────

  const copyFromPlan = async (source: CatalogPlan) => {
    if (!selectedPlan) return;
    setCopying(true);
    try {
      setModuleDraft(new Set(source.includedModules));
      setFeatureDraft(new Set(source.features));
      const config = await loadPlanFeatureConfig(source.id);
      setFeatureConfig(config);
      setCopyOpen(false);
      toast.success('نُسخت إعدادات الباقة المصدر إلى المسودة', `${source.name} → ${selectedPlan.name} — راجع ثم اضغط «تطبيق على الباقة»`);
    } catch (err) {
      toast.error('تعذر نسخ الإعدادات', err instanceof Error ? err.message : undefined);
    } finally {
      setCopying(false);
    }
  };

  // ─── Apply (plan catalog + full feature config) ───────────────────────────

  const apply = async () => {
    if (!selectedPlan) {
      toast.error('اختر خطة أولاً');
      return;
    }
    setApplying(true);
    try {
      if (centralActive) {
        await centralPlatformClient.updatePlan(selectedPlan.id, {
          includedModules: [...moduleDraft],
          features: [...featureDraft],
        });
      } else {
        platformAdminService.updatePlan(selectedPlan.id, {
          name: selectedPlan.name,
          code: selectedPlan.code,
          includedModules: [...moduleDraft],
          features: [...featureDraft],
        });
      }

      const serialized = serializeFeatureConfig(featureConfig);
      const hiddenPaths = serialized.hiddenMenus;
      const featurePermissions = serialized.featurePermissions;
      const disabledPermissions = [
        ...new Set(serialized.disabledPermissions.flatMap(expandPermissionCodes)),
      ];

      if (centralActive) {
        // The PUT upserts only the (tenant_id NULL, plan_id) row server-side,
        // so global/tenant-scoped configs are untouched.
        await centralPlatformClient.setFeaturePermissions({
          planId: selectedPlan.id,
          hiddenMenus: hiddenPaths,
          disabledPermissions,
          featurePermissions,
        });
      } else {
        const settings = platformAdminService.getSettings();
        platformAdminService.updateSettings({
          ...settings,
          [`planCatalog.hiddenPages.${selectedPlan.id}`]: JSON.stringify(hiddenPaths),
          [`planCatalog.disabledPermissions.${selectedPlan.id}`]: JSON.stringify(disabledPermissions),
          [`planCatalog.featurePermissions.${selectedPlan.id}`]: JSON.stringify(featurePermissions),
        });
      }

      toast.success(
        'تم تطبيق إعدادات الخطة',
        `${selectedPlan.name} — ${moduleDraft.size} وحدة، ${featureDraft.size} ميزة، ${hiddenPaths.length} صفحة مخفية، ${disabledPermissions.length} صلاحية معطلة`
      );
      featureConfigBaselineRef.current = featureConfigSignature(featureConfig);
      await load();
      await selectPlan({ ...selectedPlan, includedModules: [...moduleDraft], features: [...featureDraft] });
    } catch (err) {
      toast.error('تعذر تطبيق الإعدادات', err instanceof Error ? err.message : undefined);
    } finally {
      setApplying(false);
    }
  };

  // ─── Derived counts ───────────────────────────────────────────────────────

  const hiddenCount = featureConfig.hiddenMenus.size;
  const visiblePageCount = allPages.length - hiddenCount;
  const filteredFeatures = React.useMemo(() => {
    const term = featureSearch.trim().toLowerCase();
    if (!term) return features;
    return features.filter(
      (feature) => feature.name.toLowerCase().includes(term) || feature.code.toLowerCase().includes(term) || (feature.category ?? '').toLowerCase().includes(term)
    );
  }, [features, featureSearch]);

  const planChanged =
    selectedPlan &&
    (moduleDraft.size !== selectedPlan.includedModules.length ||
      featureDraft.size !== selectedPlan.features.length ||
      [...moduleDraft].some((code) => !selectedPlan.includedModules.includes(code)) ||
      [...featureDraft].some((code) => !selectedPlan.features.includes(code)));

  const featureConfigKey = React.useMemo(() => featureConfigSignature(featureConfig), [featureConfig]);
  const configChanged = draftLoaded && featureConfigKey !== featureConfigBaselineRef.current;

  // Preview: pages hidden because their owning feature is not in the plan.
  const featureHiddenPaths = React.useMemo(
    () => new Set(featureHiddenPathsForPlan(features, featureDraft)),
    [features, featureDraft]
  );

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <div className="space-y-4">
      <PageHeader
        title="منشئ الخطط والصفحات والمميزات"
        description="معالج بخطوات متتابعة: اختر الباقة، عدّل بياناتها، حدد الوحدات والمميزات، وتحكم في إظهار وإخفاء كل صفحات موقع المستخدمين وصلاحياتها الدقيقة — ثم راجع المعاينة وطبق."
        icon={<Package className="h-5 w-5" />}
      />

      <StepIndicator step={step} />

      {error && (
        <div role="alert" className="rounded-lg border border-danger-border bg-danger-soft px-4 py-2.5 text-xs font-semibold text-danger">
          {error}
        </div>
      )}

      {loading ? (
        <div className="rounded-xl border border-line bg-surface py-16 text-center text-sm font-semibold text-muted shadow-sm">
          جارٍ تحميل كتالوج الخطط والصفحات...
        </div>
      ) : (
        <>
          {/* ─── Step 0: Plan selection ─── */}
          {step === 0 && (
            <PlanWizardStep0SelectPlan
              plans={plans}
              selectedPlan={selectedPlan}
              selectedPlanId={selectedPlanId}
              canManage={canManage}
              canManagePlans={canManagePlans}
              onSelectPlan={selectPlan}
              onOpenCopy={() => setCopyOpen(true)}
              onOpenCreatePlan={openCreatePlan}
              onOpenEditPlan={openEditPlan}
            />
          )}

          {/* ─── Step 1: Modules & their pages ─── */}
          {step === 1 && selectedPlan && (
            <PlanWizardStep1Modules
              selectedPlanName={selectedPlan.name}
              modules={modules}
              moduleDraft={moduleDraft}
              pagesByModuleCode={pagesByModuleCode}
              hiddenPages={featureConfig.hiddenMenus}
              onModuleChange={(code, enabled) =>
                setModuleDraft((current) => {
                  const draft = new Set(current);
                  if (enabled) draft.add(code);
                  else draft.delete(code);
                  return draft;
                })
              }
            />
          )}

          {/* ─── Step 2: Features ─── */}
          {step === 2 && selectedPlan && (
            <PlanWizardStep2Features
              selectedPlan={selectedPlan}
              featureSearch={featureSearch}
              setFeatureSearch={setFeatureSearch}
              canManage={canManage}
              openFeatureForm={openFeatureForm}
              filteredFeatures={filteredFeatures}
              featureDraft={featureDraft}
              setFeatureDraft={setFeatureDraft}
              toggleFeatureEnabled={toggleFeatureEnabled}
              setDeleteTarget={setDeleteTarget}
              inputClass={inputClass}
            />
          )}

          {/* ─── Step 3: Page visibility + granular permissions per plan ─── */}
          {step === 3 && selectedPlan && (
            <PlanWizardStep3Pages
              planName={selectedPlan.name}
              allPages={allPages}
              pageGroups={pageGroups}
              featureConfig={featureConfig}
              draftLoaded={draftLoaded}
              canManage={canManage}
              centralActive={centralActive}
              onFeatureConfigChange={setFeatureConfig}
              onOpenPagePermissions={setPagePermTarget}
            />
          )}

          {/* ─── Step 4: Review, preview & apply ─── */}
          {step === 4 && selectedPlan && (
            <PlanWizardStep4Review
              selectedPlan={selectedPlan}
              canManagePlans={canManagePlans}
              openEditPlan={openEditPlan}
              moduleDraft={moduleDraft}
              modules={modules}
              featureDraft={featureDraft}
              features={features}
              visiblePageCount={visiblePageCount}
              allPagesCount={allPages.length}
              hiddenCount={hiddenCount}
              featureConfig={featureConfig}
              renderPreview={() => (
                <PlanPreviewPanel
                  pageGroups={pageGroups}
                  hiddenDraft={featureConfig.hiddenMenus}
                  featureHiddenPaths={featureHiddenPaths}
                  registryToPlatformCodes={registryToPlatformCodes}
                  moduleDraft={moduleDraft}
                  featurePermsDraft={featureConfig.featurePerms}
                  disabledPermsDraft={featureConfig.disabledPermissions}
                />
              )}
            />
          )}
        </>
      )}

      {/* ─── Footer navigation ─── */}
      {!loading && selectedPlan && (
        <div className="flex items-center justify-between rounded-xl border border-line bg-surface px-4 py-3 shadow-sm">
          <div className="flex items-center gap-2">
            <Button variant="ghost" size="sm" onClick={resetDrafts} disabled={applying} leadingIcon={<RotateCcw className="h-3.5 w-3.5" />}>
              استعادة افتراضيات الباقة
            </Button>
            {(planChanged || configChanged) && step < 4 && (
              <span className="rounded-full bg-warning-soft px-2.5 py-1 text-[10px] font-bold text-warning">توجد تغييرات غير مطبقة</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {step > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setStep((s) => s - 1)} disabled={applying} leadingIcon={<ChevronRight className="h-4 w-4" />}>
                السابق
              </Button>
            )}
            {step < WIZARD_STEPS.length - 1 ? (
              <Button variant="primary" size="sm" onClick={() => setStep((s) => s + 1)} disabled={!draftLoaded} leadingIcon={<ChevronLeft className="h-4 w-4" />}>
                التالي
              </Button>
            ) : (
              <Button
                variant="primary"
                size="sm"
                onClick={() => void apply()}
                loading={applying}
                disabled={!canManage || !draftLoaded}
                leadingIcon={<Check className="h-4 w-4" />}
              >
                تطبيق على الباقة
              </Button>
            )}
          </div>
        </div>
      )}

      {/* ─── Plan details modal (create + edit) ─── */}
      <PlanDetailsModal
        open={planFormOpen}
        onClose={() => {
          setPlanFormOpen(false);
          setEditingPlan(null);
        }}
        editing={editingPlan}
        modules={modules}
        saving={planSaving}
        canManagePlans={canManagePlans}
        onSubmit={(input) => void savePlanDetails(input)}
      />

      <FeatureFlagModal
        open={featureFormOpen}
        featureForm={featureForm}
        setFeatureForm={setFeatureForm}
        saving={featureSaving}
        canManage={canManage}
        onClose={() => setFeatureFormOpen(false)}
        onSave={() => void saveFeature()}
        onOpenPagePicker={() => setPagePickerOpen(true)}
      />

      {/* ─── Page picker (shared) ─── */}
      <PagePickerModal
        open={pagePickerOpen}
        onClose={() => setPagePickerOpen(false)}
        title={featureForm.id ? `صفحات الميزة — ${featureForm.name}` : 'صفحات الميزة الجديدة'}
        selected={new Set(featureForm.pagePaths)}
        onChange={(next) => setFeatureForm({ ...featureForm, pagePaths: [...next] })}
      />

      {/* ─── Per-page permissions modal ─── */}
      <PagePermissionsModal
        open={Boolean(pagePermTarget)}
        onClose={() => setPagePermTarget(null)}
        page={pagePermTarget}
        initiallyHidden={pagePermTarget ? featureConfig.hiddenMenus.has(pagePermTarget.path) : false}
        initialFeaturePerm={pagePermTarget ? featureConfig.featurePerms.get(pagePermTarget.path) : undefined}
        initialDisabledCodes={pagePermInitialDisabled}
        canManage={canManage}
        onSave={(draft) => {
          if (pagePermTarget) savePagePermissions(pagePermTarget, draft);
        }}
      />

      {/* ─── Copy from plan modal ─── */}
      <CopyFromPlanModal
        open={copyOpen}
        onClose={() => setCopyOpen(false)}
        plans={plans}
        excludePlanId={selectedPlanId}
        loading={copying}
        onCopy={(source) => void copyFromPlan(source)}
      />

      {/* ─── Delete feature confirm ─── */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="حذف الميزة"
        description={deleteTarget ? `سيتم حذف «${deleteTarget.name}» (${deleteTarget.code}) نهائياً مع تجاوزاتها، وإزالتها من كل الباقات التي تشملها.` : ''}
        size="sm"
        busy={featureSaving}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)} disabled={featureSaving}>إلغاء</Button>
            <Button variant="danger" onClick={() => void confirmDeleteFeature()} loading={featureSaving}>حذف نهائي</Button>
          </div>
        }
      >
        {deleteTarget && (
          <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-[12px] font-semibold text-danger">
            تحذير: لا يمكن التراجع عن هذا الإجراء. الصفحات التي كانت مملوكة لهذه الميزة ستصبح متاحة حسب قواعد الإخفاء الأخرى.
          </div>
        )}
      </Modal>
    </div>
  );
};

export default PlatformPlanWizardPage;
