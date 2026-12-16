import React from 'react';
import { useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { normalizePagePath, type AppConfigDomain, type AppConfigEntry, type AppConfigRule } from '../../../config/appConfiguration';
import { getRegisteredConfigTargets } from '../../../config/appConfigTargets';
import { APP_ROUTE_PATHS } from '../../../router/routePaths';
import { AppConfigService, type AppConfigVersion, type AppConfigState } from '../../../services/domains/config/AppConfigService';
import { ModuleRegistryService } from '../../../services/domains/config/ModuleRegistryService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useAppConfig } from '../../../hooks/domains/config/useAppConfig';
import { useToast } from '../../../components/ui/Toast';
import { type TabId, NAV_LABELS, defaultEntry, entryKey, newRuleId } from './appConfigHelpers';

export function useAppConfigurationPage() {
  const toast = useToast();
  const can = usePermission();
  const readOnly = !can('settings.update');
  const canViewHistory = can('audit.view');
  const state = useAppConfig();

  const [tab, setTab] = useState<TabId>('overview');
  const [entries, setEntries] = useState<AppConfigEntry[]>(state.entries);
  const [rules, setRules] = useState<AppConfigRule[]>(state.rules);
  const [dirty, setDirty] = useState(false);
  const [pageSearch, setPageSearch] = useState('');
  const [versions, setVersions] = useState<AppConfigVersion[]>([]);
  const [versionsError, setVersionsError] = useState<string | null>(null);
  const [moduleState, setModuleState] = useState(() => ModuleRegistryService.getModuleState());

  // Rule draft
  const [ruleKind, setRuleKind] = useState<'selector' | 'text'>('selector');
  const [rulePage, setRulePage] = useState('/dashboard');
  const [ruleSelector, setRuleSelector] = useState('');
  const [ruleMatch, setRuleMatch] = useState('');
  const [ruleReplacement, setRuleReplacement] = useState('');
  const [ruleAction, setRuleAction] = useState<'hide' | 'show' | 'text'>('hide');
  const [ruleNote, setRuleNote] = useState('');

  const [importText, setImportText] = useState('');

  const syncFromState = (next: AppConfigState) => {
    setEntries(next.entries);
    setRules(next.rules);
  };

  useEffect(() => {
    if (!dirty) syncFromState(state);
  }, [state, dirty]);

  useEffect(() => {
    if (tab !== 'history' || !canViewHistory) return;
    try {
      setVersions(AppConfigService.getVersions(60));
      setVersionsError(null);
    } catch (error) {
      setVersionsError(error instanceof Error ? error.message : String(error));
    }
  }, [tab, canViewHistory, state]);

  const formEntries = useMemo(
    () => new Map(entries.map((entry) => [entryKey(entry.domain, entry.key), entry])),
    [entries],
  );

  const pageCatalog = useMemo(() => {
    const seen = new Set<string>();
    const pages: Array<{ path: string; label: string }> = [];
    for (const routePath of APP_ROUTE_PATHS) {
      const path = normalizePagePath(routePath);
      if (path === '*' || seen.has(path)) continue;
      seen.add(path);
      const nav = NAV_LABELS.get(path);
      const label = nav || (path === '/' ? 'الرئيسية' : path.replace(/^\//, '').replace(/[/-]/g, ' '));
      pages.push({ path, label });
    }
    return pages.sort((a, b) => a.label.localeCompare(b.label, 'ar'));
  }, []);

  const registeredTargets = useMemo(() => {
    // Registered targets change when instrumented sections mount.
    void state;
    return getRegisteredConfigTargets();
  }, [state]);

  const registeredSections = useMemo(
    () => registeredTargets.filter((target) => target.domain === 'section'),
    [registeredTargets],
  );
  const registeredFields = useMemo(
    () => registeredTargets.filter((target) => target.domain === 'field'),
    [registeredTargets],
  );

  const stats = useMemo(() => {
    const pagesHidden = entries.filter((entry) => entry.domain === 'page' && !entry.enabled).length;
    const sectionsHidden = entries.filter((entry) => entry.domain === 'section' && !entry.enabled).length;
    const fieldsHidden = entries.filter((entry) => entry.domain === 'field' && !entry.enabled).length;
    return {
      entries: entries.length,
      rules: rules.length,
      pagesHidden,
      sectionsHidden,
      fieldsHidden,
      textOverrides: entries.filter((entry) => entry.domain === 'text').length,
    };
  }, [entries, rules]);

  const upsertEntry = (domain: AppConfigDomain, key: string, patch: Partial<AppConfigEntry>) => {
    setEntries((current) => {
      const id = entryKey(domain, key);
      const index = current.findIndex((entry) => entryKey(entry.domain, entry.key) === id);
      if (index < 0) return [...current, { ...defaultEntry(domain, key), ...patch }];
      const next = [...current];
      next[index] = { ...next[index], ...patch };
      return next;
    });
    setDirty(true);
  };

  const removeEntry = (domain: AppConfigDomain, key: string) => {
    setEntries((current) => current.filter((entry) => entryKey(entry.domain, entry.key) !== entryKey(domain, key)));
    setDirty(true);
  };

  const addRule = () => {
    try {
      const rule: AppConfigRule = ruleKind === 'selector'
        ? {
          id: newRuleId(),
          kind: 'selector',
          pagePath: normalizePagePath(rulePage),
          selector: ruleSelector.trim(),
          action: ruleAction,
          enabled: true,
          ...(ruleAction === 'text' ? { replacementText: ruleReplacement } : {}),
          ...(ruleNote.trim() ? { note: ruleNote.trim() } : {}),
        }
        : {
          id: newRuleId(),
          kind: 'text',
          pagePath: normalizePagePath(rulePage),
          matchText: ruleMatch,
          replacementText: ruleReplacement,
          action: 'text',
          enabled: true,
          ...(ruleNote.trim() ? { note: ruleNote.trim() } : {}),
        };
      // Validate early so the list never shows an unsavable rule.
      if (ruleKind === 'selector' && !rule.selector) throw new Error('اكتب محدد العنصر (CSS selector).');
      if (ruleKind === 'text' && !rule.matchText?.trim()) throw new Error('اكتب النص الأصلي المطلوب استبداله.');
      setRules((current) => [...current, rule]);
      setDirty(true);
      setRuleSelector('');
      setRuleMatch('');
      setRuleReplacement('');
      setRuleNote('');
      toast.success('تمت إضافة القاعدة إلى المسودة. اضغط «حفظ» لتطبيقها.');
    } catch (error) {
      toast.error('تعذر إضافة القاعدة', error instanceof Error ? error.message : String(error));
    }
  };

  const updateRule = (id: string, patch: Partial<AppConfigRule>) => {
    setRules((current) => current.map((rule) => (rule.id === id ? { ...rule, ...patch } : rule)));
    setDirty(true);
  };

  const removeRule = (id: string) => {
    setRules((current) => current.filter((rule) => rule.id !== id));
    setDirty(true);
  };

  const save = async () => {
    try {
      await routeCall('appConfig.saveConfig', AppConfigService, 'saveConfig', [{ entries, rules }, 'تحديث من محرك التكوين الديناميكي', AuthService.getCurrentUser()]);
      setDirty(false);
      toast.success('تم حفظ التكوين وتطبيقه على الواجهة.');
    } catch (error) {
      toast.error('تعذر حفظ التكوين', error instanceof Error ? error.message : String(error));
    }
  };

  const resetDraft = () => {
    syncFromState(AppConfigService.getState());
    setDirty(false);
  };

  const resetAll = async () => {
    if (!window.confirm('إعادة ضبط كل تكوين الواجهة؟ ستعود الصفحات والأقسام والنصوص إلى حالتها الأصلية، ولن تُحذف أي بيانات أعمال.')) return;
    try {
      await routeCall('appConfig.reset', AppConfigService, 'reset', [AuthService.getCurrentUser()]);
      setDirty(false);
      toast.success('تمت إعادة ضبط محرك التكوين.');
    } catch (error) {
      toast.error('تعذرت إعادة الضبط', error instanceof Error ? error.message : String(error));
    }
  };

  const exportConfig = async () => {
    try {
      const json = AppConfigService.exportJson(AuthService.getCurrentUser());
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `app-configuration-${new Date().toISOString().slice(0, 10)}.json`;
      anchor.click();
      URL.revokeObjectURL(url);
      try {
        await navigator.clipboard.writeText(json);
        toast.success('تم تصدير التكوين ونسخه إلى الحافظة.');
      } catch {
        toast.success('تم تصدير ملف التكوين.');
      }
    } catch (error) {
      toast.error('تعذر تصدير التكوين', error instanceof Error ? error.message : String(error));
    }
  };

  const importConfig = async (raw: string) => {
    if (!raw.trim()) {
      toast.error('ألصق محتوى ملف التكوين أولًا.');
      return;
    }
    if (!window.confirm('استيراد التكوين سيستبدل كل الأهداف والقواعد الحالية. هل تريد المتابعة؟')) return;
    try {
      await routeCall('appConfig.importJson', AppConfigService, 'importJson', [raw, AuthService.getCurrentUser()]);
      setImportText('');
      setDirty(false);
      toast.success('تم استيراد التكوين بنجاح.');
    } catch (error) {
      toast.error('تعذر استيراد التكوين', error instanceof Error ? error.message : String(error));
    }
  };

  const restoreVersion = async (version: AppConfigVersion) => {
    if (!window.confirm(`استعادة الإصدار ${version.version}؟ سيُنشأ إصدار جديد مطابق له.`)) return;
    try {
      await routeCall('appConfig.restoreVersion', AppConfigService, 'restoreVersion', [version.id, AuthService.getCurrentUser()]);
      setDirty(false);
      toast.success(`تمت استعادة الإصدار ${version.version}.`);
    } catch (error) {
      toast.error('تعذرت استعادة الإصدار', error instanceof Error ? error.message : String(error));
    }
  };

  const toggleModule = async (moduleId: string) => {
    try {
      const actor = AuthService.getCurrentUser();
      const enabled = ModuleRegistryService.isModuleEnabled(moduleId);
      if (enabled) await routeCall('modules.deactivate', ModuleRegistryService, 'deactivate', [moduleId, actor, 'من محرك التكوين']);
      else await routeCall('modules.activate', ModuleRegistryService, 'activate', [moduleId, actor, 'من محرك التكوين']);
      setModuleState(ModuleRegistryService.getModuleState());
      toast.success(enabled ? 'تم تعطيل الوحدة وإخفاء صفحاتها.' : 'تم تفعيل الوحدة.');
    } catch (error) {
      toast.error('تعذر تغيير حالة الوحدة', error instanceof Error ? error.message : String(error));
    }
  };

  const policyValue = (key: string) => formEntries.get(entryKey('policy', key))?.value ?? '';
  const numberingProps = (key: string) => formEntries.get(entryKey('numbering', key))?.props ?? {};
  const printValue = (key: string) => formEntries.get(entryKey('print', key))?.value ?? '';

  const filteredPages = useMemo(() => {
    const query = pageSearch.trim().toLocaleLowerCase('ar');
    return pageCatalog.filter((page) =>
      !query || page.label.toLocaleLowerCase('ar').includes(query) || page.path.toLocaleLowerCase('en').includes(query)
    );
  }, [pageCatalog, pageSearch]);

  return {
    addRule,
    can,
    canViewHistory,
    dirty,
    entries,
    exportConfig,
    filteredPages,
    formEntries,
    importConfig,
    importText,
    moduleState,
    numberingProps,
    pageCatalog,
    pageSearch,
    policyValue,
    printValue,
    readOnly,
    registeredFields,
    registeredSections,
    registeredTargets,
    removeEntry,
    removeRule,
    resetAll,
    resetDraft,
    restoreVersion,
    ruleAction,
    ruleKind,
    ruleMatch,
    ruleNote,
    rulePage,
    ruleReplacement,
    ruleSelector,
    rules,
    save,
    setDirty,
    setEntries,
    setImportText,
    setModuleState,
    setPageSearch,
    setRuleAction,
    setRuleKind,
    setRuleMatch,
    setRuleNote,
    setRulePage,
    setRuleReplacement,
    setRuleSelector,
    setRules,
    setTab,
    setVersions,
    setVersionsError,
    state,
    stats,
    syncFromState,
    tab,
    toast,
    toggleModule,
    updateRule,
    upsertEntry,
    versions,
    versionsError,
  };
}

export type AppConfigurationContext = ReturnType<typeof useAppConfigurationPage>;
