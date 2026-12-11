import React, { useEffect, useMemo, useRef, useState } from 'react';
import { SettingsService } from '../../services/domains/config/SettingsService';
import { AuthService } from '../../services/domains/auth/AuthService';
import { useToast } from '../ui/Toast';
import { PlatformControlOverridesService } from '../../services/domains/platform/PlatformControlOverridesService';
import { InstallationAnalyticsService } from '../../services/domains/platform/InstallationAnalyticsService';
import {
  BUSINESS_TYPES,
  getActivityModuleIds,
  getDefaultBusinessConfiguration,
  getProfileModuleIds,
  parseBusinessConfiguration,
} from '../../config/businessProfiles';
import { withModuleDependencies } from '../../config/moduleRegistry';
import { getEffectiveBusinessType } from '../../services/domains/config/BusinessTypeService';
import { CURRENCIES, DEFAULT_SETUP_OPTIONS, STEPS } from './SetupWizard/setupConstants';
import { finishSetup } from './SetupWizard/finishSetup';
import { readSetupDraft } from './SetupWizard/setupPersistence';
import { readDefaultAdminState } from './SetupWizard/adminSecurity';
import { buildInitialForm } from './SetupWizard/initialForm';
import { normalizeSetupOptions } from './SetupWizard/requiredSetupSections';
import { useSystemChecks } from './SetupWizard/useSystemChecks';
import { useSetupDraftSaver } from './SetupWizard/useSetupDraftSaver';
import { SetupWizardHeader } from './SetupWizard/SetupWizardHeader';
import { SetupWizardFooter } from './SetupWizard/SetupWizardFooter';
import { CompanyStep } from './SetupWizard/steps/CompanyStep';
import { BranchStep } from './SetupWizard/steps/BranchStep';
import { ActivityStep } from './SetupWizard/steps/ActivityStep';
import { AccountingStep } from './SetupWizard/steps/AccountingStep';
import { ReviewStep } from './SetupWizard/steps/ReviewStep';
import type {
  BusinessConfiguration,
  DefaultAdminState,
  SetupForm,
  SetupOptionControlRenderer,
  SetupOptions,
  SetupWizardProps,
  SystemCheckResult,
} from './SetupWizard/setupTypes';

const STEP_CONTEXT = [
  'عرّف منشأتك وراجع جاهزية النظام قبل بدء التهيئة.',
  'أضف الفرع والمخزن الافتراضيين لتنظيم العمل اليومي.',
  'اختر نشاط المنشأة والوحدات التي تحتاجها.',
  'اضبط الأساسيات المالية وأنشئ بيانات دخول المدير.',
  'راجع اختياراتك واحفظ التهيئة قبل دخول النظام.',
];

export const SetupWizard: React.FC<SetupWizardProps> = ({ onComplete, preAuthFirstRun = false }) => {
  const toast = useToast();
  const bodyRef = useRef<HTMLDivElement>(null);
  const stepHeadingRef = useRef<HTMLHeadingElement>(null);
  const previousStep = useRef(0);
  const [draft] = useState(readSetupDraft);
  const [draftSaveError, setDraftSaveError] = useState<string | null>(null);
  const [draftSaveStatus, setDraftSaveStatus] = useState<'saving' | 'saved' | 'error'>('saving');
  const [step, setStep] = useState(() => draft?.step ?? 0);
  const [options, setOptions] = useState<SetupOptions>(() =>
    normalizeSetupOptions(draft?.options ?? DEFAULT_SETUP_OPTIONS, preAuthFirstRun));
  const [saving, setSaving] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [security, setSecurity] = useState<DefaultAdminState>(() => readDefaultAdminState(preAuthFirstRun));
  const [activitySearch, setActivitySearch] = useState('');
  const [activityFamily, setActivityFamily] = useState('all');
  const [systemCheckAttempt, setSystemCheckAttempt] = useState(0);
  const systemChecks = useSystemChecks(systemCheckAttempt);
  const [form, setForm] = useState<SetupForm>(() => buildInitialForm(draft, security, preAuthFirstRun));
  const [businessConfig, setBusinessConfig] = useState<BusinessConfiguration>(() => {
    const businessType = form.businessType || getEffectiveBusinessType();
    const savedConfig = draft?.businessConfig
      ? JSON.stringify(draft.businessConfig)
      : SettingsService.getValue('businessProfileConfig');
    return parseBusinessConfiguration(savedConfig, businessType);
  });
  const [platformWelcomeMessage, setPlatformWelcomeMessage] = useState<string>('');
  const [platformSetupHints, setPlatformSetupHints] = useState<Record<string, string>>({});

  // Track setup start and fetch platform-controlled setup configuration
  useEffect(() => {
    InstallationAnalyticsService.trackEvent({
      eventType: 'SETUP_STARTED',
      tenantId: SettingsService.getValue('tenantId') || undefined,
      deviceId: SettingsService.getValue('deviceId') || undefined,
      metadata: {
        resumedFromDraft: Boolean(draft),
      },
    });

    const fetchSetupConfig = async () => {
      try {
        const tenantId = SettingsService.getValue('tenantId') || 'GLOBAL';
        const payload = await PlatformControlOverridesService.fetchLiveControlsForTenant(tenantId);
        if (payload.updatePolicy?.notes) {
          setPlatformWelcomeMessage(payload.updatePolicy.notes);
        }
        // Could add more platform-controlled setup options here
      } catch (err) {
        console.warn('[SetupWizard] Failed to fetch platform setup config:', err);
      }
    };
    void fetchSetupConfig();
  }, []);

  useSetupDraftSaver({
    saving,
    step,
    form,
    businessConfig,
    options,
    setDraftSaveError,
    setDraftSaveStatus,
  });

  const currencySymbol = useMemo(
    () => CURRENCIES.find((c) => c.code === form.currency)?.symbol || form.currencySymbol,
    [form.currency, form.currencySymbol]
  );
  const visibleBusinessTypes = useMemo(() => {
    const query = activitySearch.trim().toLocaleLowerCase('ar');
    return BUSINESS_TYPES.filter((type) =>
      (activityFamily === 'all' || type.category === activityFamily)
      && (!query
        || type.label.toLocaleLowerCase('ar').includes(query)
        || type.description.toLocaleLowerCase('ar').includes(query)
        || type.familyLabel.toLocaleLowerCase('ar').includes(query))
    );
  }, [activityFamily, activitySearch]);

  const set = (key: keyof SetupForm, value: string) =>
    setForm((prev) => ({ ...prev, [key]: value }));
  const toggleSetupOption = (key: keyof SetupOptions) => {
    if (preAuthFirstRun) return;
    setOptions((current) => ({ ...current, [key]: !current[key] }));
  };

  const selectBusinessType = (businessType: string) => {
    if (businessType === form.businessType) return;
    setForm((prev) => ({
      ...prev,
      businessType,
      enabledModules: getProfileModuleIds(businessType),
    }));
    const defaults = getDefaultBusinessConfiguration(businessType);
    setBusinessConfig(options.inventory
      ? defaults
      : { ...defaults, trackInventory: businessConfig.trackInventory });
  };

  const toggleAdditionalActivity = (activityId: string, enabled: boolean) => {
    const additionalActivityIds = enabled
      ? [...new Set([...businessConfig.additionalActivityIds, activityId])]
      : businessConfig.additionalActivityIds.filter((id) => id !== activityId);
    const defaults = getDefaultBusinessConfiguration(form.businessType, additionalActivityIds);
    setBusinessConfig((current) => ({
      ...defaults,
      businessModel: current.businessModel === 'mixed' || defaults.businessModel === 'mixed'
        ? 'mixed'
        : current.businessModel,
      trackInventory: options.inventory
        ? current.trackInventory || defaults.trackInventory
        : current.trackInventory,
      units: [...new Set([...current.units, ...defaults.units])],
      customUnits: [...new Set([...current.customUnits, ...defaults.customUnits])],
      productAttributes: [...new Set([...current.productAttributes, ...defaults.productAttributes])],
    }));
    if (enabled) {
      setForm((current) => ({
        ...current,
        enabledModules: [...new Set([
          ...current.enabledModules,
          ...getActivityModuleIds(form.businessType, [...additionalActivityIds]),
        ])],
      }));
    }
  };

  const updateBusinessConfig = (patch: Partial<BusinessConfiguration>) =>
    setBusinessConfig((current) => ({ ...current, ...patch }));

  const setInventoryEnabled = (enabled: boolean) => {
    updateBusinessConfig({ trackInventory: enabled });
    setForm((current) => ({
      ...current,
      enabledModules: enabled
        ? [...new Set([...current.enabledModules, 'inventory'])]
        : current.enabledModules.filter((module) => module !== 'inventory'),
    }));
  };

  const toggleModule = (id: string) => setForm((prev) => ({
    ...prev,
    enabledModules: prev.enabledModules.includes(id)
      ? prev.enabledModules.filter((module) => module !== id)
      : withModuleDependencies([...prev.enabledModules, id]),
  }));

  const adminProfileError = security.required
    ? !preAuthFirstRun && !options.users
      ? null
      : preAuthFirstRun && form.adminUsername.trim().toLowerCase() === security.username.trim().toLowerCase()
        ? 'يجب اختيار اسم مستخدم جديد للمدير بدلًا من الاسم الافتراضي.'
        : form.adminUsername.trim().length < 3 || form.adminUsername.trim().length > 50 || /\s/.test(form.adminUsername.trim())
      ? 'اسم المستخدم يجب أن يتكون من 3 إلى 50 حرفًا دون مسافات.'
      : form.adminFullName.trim().length < 2 || form.adminFullName.trim().length > 100
        ? 'الاسم المعروض يجب أن يتكون من حرفين إلى 100 حرف.'
        : form.adminPhone.trim().length > 30
          ? 'رقم الهاتف لا يمكن أن يتجاوز 30 حرفًا.'
          : null
    : null;
  const passwordPolicyError = (() => {
    if (!security.required || !newPassword) return null;
    try {
      AuthService.validatePasswordPolicy(
        newPassword,
        preAuthFirstRun || options.users ? form.adminUsername.trim() : security.username,
      );
    } catch (error) {
      return error instanceof Error ? error.message : 'كلمة المرور غير مطابقة لسياسة الأمان.';
    }
    if (confirmPassword && newPassword !== confirmPassword) return 'كلمتا المرور غير متطابقتين.';
    return null;
  })();
  const passwordValid = !security.required
    || (Boolean(newPassword) && Boolean(confirmPassword) && !passwordPolicyError);
  const canContinue = step === 0
    ? !options.company || form.showroomName.trim().length >= 2
    : step === 1
      ? !options.branch || (form.branchName.trim().length >= 2 && form.warehouseName.trim().length >= 2)
      : step === 3
        ? !security.error && (!options.users || !adminProfileError) && passwordValid
        : true;

  // The default password may have been changed from the forced-password modal
  // (or another window) after this wizard mounted, so re-check before deciding
  // whether the admin password fields are still required.
  useEffect(() => {
    if (!security.required || step < 3) return;
    const current = readDefaultAdminState(preAuthFirstRun);
    if (!current.required) setSecurity(current);
  }, [step, security.required, preAuthFirstRun]);

  // Keep the wizard usable on short screens: whenever the step changes, scroll the
  // content area back to the top and move focus to the new step heading.
  useEffect(() => {
    if (previousStep.current === step) return;
    previousStep.current = step;
    bodyRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    stepHeadingRef.current?.focus({ preventScroll: true });
  }, [step]);

  const finish = () => finishSetup({
    toast,
    systemChecks,
    options,
    form,
    businessConfig,
    security,
    setSecurity,
    adminProfileError,
    passwordPolicyError,
    passwordValid,
    currencySymbol,
    newPassword,
    preAuthFirstRun,
    step,
    setStep,
    setSaving,
    onComplete,
  });

  const visibleSystemChecks: Array<[string, SystemCheckResult]> = [
    ['قاعدة البيانات', systemChecks.database],
    ['التخزين المحلي', systemChecks.storage],
    ['النسخ الاحتياطي', systemChecks.backup],
  ];
  const systemChecksRunning = visibleSystemChecks.some(([, result]) => result.state === 'checking');
  const setupOptionControl: SetupOptionControlRenderer = (key, title, description) => (
    <label
      htmlFor={`setup-option-${key}`}
      className="flex cursor-pointer items-start gap-3 rounded-xl border border-accent-border bg-accent-soft p-3 text-ink dark:bg-primary/30 "
    >
      <input
        id={`setup-option-${key}`}
        type="checkbox"
        checked={options[key]}
        onChange={() => toggleSetupOption(key)}
        disabled={saving || (preAuthFirstRun && key === 'users')}
        className="mt-0.5 h-4 w-4 shrink-0 accent-primary"
      />
      <span>
        <span className="block text-xs font-bold">{title}</span>
        <span className="mt-1 block text-[11px] leading-relaxed text-ink-secondary ">{description}</span>
      </span>
    </label>
  );

  return (
    <div
      className="setup-wizard flex min-h-dvh w-full items-center justify-center bg-gradient-to-br from-line via-white to-primary p-2 sm:p-4 dark:from-ink dark:via-ink dark:to-ink"
    >
      <div className="flex max-h-[calc(100dvh-1rem)] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-2xl shadow-ink/10 sm:max-h-[calc(100dvh-2rem)] sm:rounded-2xl ">
        {/* Header stays visible while only the step content scrolls. */}
        <SetupWizardHeader step={step} welcomeMessage={platformWelcomeMessage} preEntry={preAuthFirstRun} />

        <div
          ref={bodyRef}
          className="setup-wizard-content min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6 sm:py-5"
        >
          {draftSaveError && (
            <p role="alert" className="mb-4 rounded-lg border border-warning bg-warning-soft px-3 py-2 text-xs text-warning dark:bg-warning/40 ">
              لم نتمكن من حفظ تقدم الإعداد تلقائيًا. سيظل بإمكانك إعادة المحاولة عند الإنهاء. {draftSaveError}
            </p>
          )}
          <div className="mb-5 rounded-xl border border-primary/15 bg-gradient-to-l from-accent-soft to-surface-muted p-4">
          <p className="mb-1 text-xs font-bold uppercase tracking-wide text-success">الخطوة {step + 1} من {STEPS.length}</p>
          <h2 ref={stepHeadingRef} tabIndex={-1} className="text-xl font-black text-ink">
            {STEPS[step].label}
          </h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-secondary">{STEP_CONTEXT[step]}</p>
          </div>
          {step === 0 && (
            <CompanyStep
              preAuthFirstRun={preAuthFirstRun}
              options={options}
              form={form}
              set={set}
              setForm={setForm}
              systemChecks={systemChecks}
              visibleSystemChecks={visibleSystemChecks}
              systemChecksRunning={systemChecksRunning}
              onRecheckSystemChecks={() => setSystemCheckAttempt((attempt) => attempt + 1)}
              optionControl={setupOptionControl}
            />
          )}

          {step === 1 && (
            <BranchStep
              preAuthFirstRun={preAuthFirstRun}
              options={options}
              form={form}
              set={set}
              optionControl={setupOptionControl}
            />
          )}

          {step === 2 && (
            <ActivityStep
              preAuthFirstRun={preAuthFirstRun}
              options={options}
              form={form}
              set={set}
              businessConfig={businessConfig}
              visibleBusinessTypes={visibleBusinessTypes}
              activitySearch={activitySearch}
              setActivitySearch={setActivitySearch}
              activityFamily={activityFamily}
              setActivityFamily={setActivityFamily}
              selectBusinessType={selectBusinessType}
              toggleAdditionalActivity={toggleAdditionalActivity}
              toggleModule={toggleModule}
              updateBusinessConfig={updateBusinessConfig}
              optionControl={setupOptionControl}
            />
          )}

          {step === 3 && (
            <AccountingStep
              options={options}
              preAuthFirstRun={preAuthFirstRun}
              form={form}
              set={set}
              setForm={setForm}
              businessConfig={businessConfig}
              setInventoryEnabled={setInventoryEnabled}
              security={security}
              adminProfileError={adminProfileError}
              passwordPolicyError={passwordPolicyError}
              newPassword={newPassword}
              setNewPassword={setNewPassword}
              confirmPassword={confirmPassword}
              setConfirmPassword={setConfirmPassword}
              passwordVisible={passwordVisible}
              setPasswordVisible={setPasswordVisible}
              optionControl={setupOptionControl}
            />
          )}

          {step === 4 && (
            <ReviewStep
              preAuthFirstRun={preAuthFirstRun}
              options={options}
              form={form}
              businessConfig={businessConfig}
              security={security}
              currencySymbol={currencySymbol}
            />
          )}
        </div>

        <SetupWizardFooter
          step={step}
          canContinue={canContinue}
          passwordValid={passwordValid}
          saving={saving}
          draftSaveStatus={draftSaveStatus}
          onPrevious={() => setStep((s) => Math.max(0, s - 1))}
          onNext={() => canContinue && setStep((s) => s + 1)}
          onFinish={finish}
        />
      </div>
    </div>
  );
};
