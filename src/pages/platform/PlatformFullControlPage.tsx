import React, { useEffect, useRef, useState } from 'react';
import {
  Sliders,
  Plus,
  Trash2,
  Save,
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Rocket,
  PauseCircle,
  Type,
  MousePointerClick,
  Building2,
  FormInput,
  List,
  Table,
  Palette,
  FileText,
  Download,
  Upload,
} from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { useToast } from '../../components/ui/Toast';
import { platformAdminService } from '../../services/domains/platform/PlatformAdminService';
import { ChangeLogService, type ChangeLogEntry } from '../../services/domains/platform/ChangeLogService';
import type { PlatformTenant } from '../../services/domains/platform/platformTypes';
import {
  PlatformControlOverridesService,
  type PageControlConfig,
  type TenantUpdatePolicy,
  type UpdateChannel,
  type InputOverride,
  type DropdownOverride,
  type TableOverride,
  type StyleOverride,
  type PageTemplate,
} from '../../services/domains/platform/PlatformControlOverridesService';
import { listTenantPages } from '../../config/tenantPageCatalog';
import { getActivityRows } from '../../config/activityCatalog';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../hooks/platform/useCentralDataSource';
import { usePlatformControl } from '../../contexts/PlatformControlContext';
import { PageVersionsPanel } from './components/PageVersionsPanel';
import {
  FullCatalogScannerService,
  onFullScanProgress,
  type FullScanProgress,
  type FullScanResult,
} from '../../services/domains/platform/FullCatalogScannerService';

type ActiveTab = 'PAGES' | 'UPDATES' | 'COMMANDS' | 'TEMPLATES' | 'CHANGELOG';
type ControlType = 'buttons' | 'texts' | 'inputs' | 'dropdowns' | 'tables' | 'styles' | 'links' | 'images' | 'videos' | 'containers' | 'sections' | 'banners';

export const PlatformFullControlPage: React.FC = () => {
  const toast = useToast();
  const { discoverAndPublish, refreshControls } = usePlatformControl();
  const [activeTab, setActiveTab] = useState<ActiveTab>('PAGES');
  const [activeControlType, setActiveControlType] = useState<ControlType>('buttons');
  const [commandTenantId, setCommandTenantId] = useState<string>('GLOBAL');
  const [commandType, setCommandType] = useState<string>('OPEN_PAGE');
  const [commandPath, setCommandPath] = useState<string>('/dashboard');
  const [commandMessage, setCommandMessage] = useState<string>('');
  const [commandTitle, setCommandTitle] = useState<string>('');
  const [commandUrl, setCommandUrl] = useState<string>('');
  const [sendingCommand, setSendingCommand] = useState(false);
  const [commandHistory, setCommandHistory] = useState<Array<{
    id: string;
    tenantId: string;
    command: string;
    status: string;
    createdBy?: string;
    createdAt: string;
    completedAt?: string | null;
    targetCount?: number;
    reported?: number;
    expiresAt?: string | null;
    results?: Array<{ deviceId: string; deviceName: string | null; ok: boolean; message: string | null; reportedAt: string }>;
  }>>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [scanProgress, setScanProgress] = useState<FullScanProgress | null>(null);
  const [scanning, setScanning] = useState(false);
  const [lastScan, setLastScan] = useState<FullScanResult | null>(null);
  const [changelogEntries, setChangelogEntries] = useState<ChangeLogEntry[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [filterByType, setFilterByType] = useState<ControlType | 'all'>('all');
  const [selectedPages, setSelectedPages] = useState<Set<string>>(new Set());
  const [undoStack, setUndoStack] = useState<PageControlConfig[][]>([]);
  const [redoStack, setRedoStack] = useState<PageControlConfig[][]>([]);
  const [showLivePreview, setShowLivePreview] = useState(false);
  const [showVersions, setShowVersions] = useState(false);

  // Page, Button & Text Control state — declared before the undo/redo effect
  // below so the keyboard shortcut can reference it safely.
  const [pages, setPages] = useState<PageControlConfig[]>([]);

  useEffect(() => {
    return onFullScanProgress((progress) => {
      setScanProgress(progress);
      if (progress.phase === 'done' || progress.phase === 'error') setScanning(false);
    });
  }, []);

  // Keyboard shortcuts for undo/redo
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          handleRedo();
        } else {
          handleUndo();
        }
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [undoStack, redoStack, pages]);
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [scopeTenantId, setScopeTenantId] = useState<string>('GLOBAL');
  const [scopeDirty, setScopeDirty] = useState(false);
  const [, setScopeDrafts] = useState<Record<string, PageControlConfig[]>>({});
  const scopeDraftsRef = useRef<Record<string, PageControlConfig[]>>({});
  const dirtyScopesRef = useRef<Set<string>>(new Set());
  const scopeLoadRequestRef = useRef(0);

  const [selectedRoute, setSelectedRoute] = useState<string>('/dashboard');
  const [newPageRoute, setNewPageRoute] = useState('');
  const [newPageTitle, setNewPageTitle] = useState('');

  const [newBtnLabel, setNewBtnLabel] = useState('');
  const [newTextOrig, setNewTextOrig] = useState('');
  const [newTextCustom, setNewTextCustom] = useState('');

  // New control states
  const [newInputId, setNewInputId] = useState('');
  const [newInputLabel, setNewInputLabel] = useState('');
  const [newInputType, setNewInputType] = useState<InputOverride['type']>('text');
  const [newInputPlaceholder, setNewInputPlaceholder] = useState('');

  const [newDropdownId, setNewDropdownId] = useState('');
  const [newDropdownLabel, setNewDropdownLabel] = useState('');

  const [newTableId, setNewTableId] = useState('');
  const [newTableLabel, setNewTableLabel] = useState('');

  const [newStyleTarget, setNewStyleTarget] = useState<StyleOverride['target']>('page');
  const [newStyleProperty, setNewStyleProperty] = useState<StyleOverride['property']>('color');
  const [newStyleValue, setNewStyleValue] = useState('');

  // Templates state
  const [templates, setTemplates] = useState<PageTemplate[]>([]);
  const [newTemplateName, setNewTemplateName] = useState('');
  const [newTemplateDescription, setNewTemplateDescription] = useState('');

  // Tenant Update Control state
  const [policies, setPolicies] = useState<TenantUpdatePolicy[]>([]);
  // Draft values so typing a target version does not write to the server on
  // every keystroke; it is committed on blur.
  const [versionDrafts, setVersionDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const loadTenants = async () => {
      if (getCentralDataSourceState().active) {
        try {
          setTenants(await centralPlatformClient.listTenants());
          return;
        } catch {
          // Fall through to the local cache when the central server is unreachable.
        }
      }
      try {
        setTenants(platformAdminService.listTenants());
      } catch {
        setTenants([]);
      }
    };
    void loadTenants();
    setPolicies(PlatformControlOverridesService.listTenantUpdatePolicies());
    setTemplates(PlatformControlOverridesService.listPageTemplates());
    if (getCentralDataSourceState().active) {
      void PlatformControlOverridesService.fetchTemplatesFromServer()
        .then(setTemplates)
        .catch(() => toast.error('تعذر تحميل القوالب المركزية — يُعرض آخر نسخة محفوظة محليًا.'));
    }
    // Pull the authoritative policies from the central server (another admin
    // session may have changed them).
    void PlatformControlOverridesService.fetchTenantUpdatePoliciesFromServer().then((remote) => {
      if (remote?.length) setPolicies(remote);
    });
  }, []);

  useEffect(() => {
    const requestId = ++scopeLoadRequestRef.current;
    const loaded = scopeDraftsRef.current[scopeTenantId]
      ?? PlatformControlOverridesService.listPageConfigs(scopeTenantId);
    if (scopeDraftsRef.current[scopeTenantId]) {
      dirtyScopesRef.current.add(scopeTenantId);
      setScopeDirty(true);
    }
    setPages(loaded);
    if (loaded.length > 0 && !loaded.some((p) => p.route === selectedRoute)) {
      setSelectedRoute(loaded[0].route);
    }
    // The central server is the source of truth for what the client app sees.
    void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((remote) => {
      if (
        requestId === scopeLoadRequestRef.current
        && !dirtyScopesRef.current.has(scopeTenantId)
        && remote?.length
      ) {
        setPages(remote);
        if (!remote.some((p) => p.route === selectedRoute)) {
          setSelectedRoute(remote[0].route);
        }
      }
    });
  }, [scopeTenantId]);

  useEffect(() => {
    if (!scopeDirty) return;
    scopeDraftsRef.current[scopeTenantId] = [...pages];
    setScopeDrafts((prev) => ({ ...prev, [scopeTenantId]: [...pages] }));
  }, [pages, scopeTenantId, scopeDirty]);

  const activePage = pages.find((p) => p.route === selectedRoute) ?? pages[0] ?? null;

  const updateActivePage = (updater: (page: PageControlConfig) => PageControlConfig) => {
    if (!activePage) return;
    pushToUndo();
    setPages((prev) =>
      prev.map((p) =>
        p.route === activePage.route
          ? { ...updater(p), updatedAt: new Date().toISOString() }
          : p,
      ),
    );
  };

  // ─── Control Type Handlers ────────────────────────────────────────────────
  const handleAddInput = () => {
    if (!newInputId.trim() || !newInputLabel.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      inputs: [
        ...(p.inputs ?? []),
        {
          id: newInputId.trim(),
          label: newInputLabel.trim(),
          type: newInputType,
          visible: true,
          disabled: false,
          readOnly: false,
          placeholder: newInputPlaceholder.trim() || undefined,
          required: false,
        },
      ],
    }));
    setNewInputId('');
    setNewInputLabel('');
    setNewInputType('text');
    setNewInputPlaceholder('');
  };

  const handleAddDropdown = () => {
    if (!newDropdownId.trim() || !newDropdownLabel.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      dropdowns: [
        ...(p.dropdowns ?? []),
        {
          id: newDropdownId.trim(),
          label: newDropdownLabel.trim(),
          visible: true,
          disabled: false,
          options: [],
        },
      ],
    }));
    setNewDropdownId('');
    setNewDropdownLabel('');
  };

  const handleAddTable = () => {
    if (!newTableId.trim() || !newTableLabel.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      tables: [
        ...(p.tables ?? []),
        {
          id: newTableId.trim(),
          label: newTableLabel.trim(),
          visible: true,
          columns: [],
          readOnly: false,
          allowAdd: true,
          allowDelete: true,
          allowEdit: true,
        },
      ],
    }));
    setNewTableId('');
    setNewTableLabel('');
  };

  const handleAddStyle = () => {
    if (!newStyleValue.trim() || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      styles: [
        ...(p.styles ?? []),
        {
          id: `style-${Date.now()}`,
          target: newStyleTarget,
          property: newStyleProperty,
          value: newStyleValue.trim(),
        },
      ],
    }));
    setNewStyleValue('');
  };

  // ─── Template Handlers ────────────────────────────────────────────────────
  const isCentral = () => getCentralDataSourceState().active;

  const handleSaveAsTemplate = async () => {
    if (!newTemplateName.trim() || !activePage) return;
    const template: PageTemplate = {
      id: `template-${Date.now()}`,
      name: newTemplateName.trim(),
      description: newTemplateDescription.trim() || undefined,
      config: activePage,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    try {
      if (isCentral()) {
        await PlatformControlOverridesService.saveTemplateToServer(template);
        setTemplates(await PlatformControlOverridesService.fetchTemplatesFromServer());
      } else {
        PlatformControlOverridesService.savePageTemplate(template);
        setTemplates(PlatformControlOverridesService.listPageTemplates());
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر حفظ القالب');
      return;
    }
    setNewTemplateName('');
    setNewTemplateDescription('');
    toast.success(isCentral() ? 'تم حفظ القالب مركزيًا' : 'تم حفظ القالب بنجاح');
  };

  const handleApplyTemplate = (templateId: string) => {
    if (!activePage) return;
    const success = PlatformControlOverridesService.applyTemplateToPage(
      activePage.route,
      templateId,
      scopeTenantId,
      isCentral() ? templates : undefined,
    );
    if (success) {
      const updatedPages = PlatformControlOverridesService.listPageConfigs(scopeTenantId);
      setPages(updatedPages);
      toast.success('تم تطبيق القالب على الصفحة');
    } else {
      toast.error('فشل في تطبيق القالب');
    }
  };

  const handleDeleteTemplate = async (templateId: string) => {
    try {
      if (isCentral()) {
        await PlatformControlOverridesService.deleteTemplateFromServer(templateId);
        setTemplates(await PlatformControlOverridesService.fetchTemplatesFromServer());
      } else {
        PlatformControlOverridesService.deletePageTemplate(templateId);
        setTemplates(PlatformControlOverridesService.listPageTemplates());
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : 'تعذر حذف القالب');
      return;
    }
    toast.success('تم حذف القالب');
  };

  const handleSavePages = async () => {
    const res = await PlatformControlOverridesService.syncPageConfigsToServer(pages, scopeTenantId);
    if (res.synced) {
      setScopeDirty(false);
      dirtyScopesRef.current.delete(scopeTenantId);
      delete scopeDraftsRef.current[scopeTenantId];
      setScopeDrafts((prev) => {
        const next = { ...prev };
        delete next[scopeTenantId];
        return next;
      });
      toast.success('تم حفظ ومزامنة إعدادات الصفحات والأزرار والنصوص مع السيرفر المركزي');
    } else {
      toast.error(`تعذر الحفظ المركزي${res.error ? `: ${res.error}` : ''}`);
    }
  };

  const pushToUndo = () => {
    setUndoStack(prev => [...prev, [...pages]]);
    setRedoStack([]);
    setScopeDirty(true);
    dirtyScopesRef.current.add(scopeTenantId);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack(prev => prev.slice(0, -1));
    setRedoStack(prev => [...prev, [...pages]]);
    setPages(previous);
    toast.success('تم التراجع عن آخر تغيير');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack(prev => prev.slice(0, -1));
    setUndoStack(prev => [...prev, [...pages]]);
    setPages(next);
    toast.success('تم إعادة التطبيق');
  };

  const handleAddPage = () => {
    const route = newPageRoute.trim();
    const title = newPageTitle.trim();
    if (!route || !title) {
      toast.error('يرجى إدخال مسار الصفحة واسمها');
      return;
    }
    if (pages.some((p) => p.route === route)) {
      toast.error('مسار الصفحة موجود بالفعل');
      return;
    }
    const created: PageControlConfig = {
      route,
      title,
      enabled: true,
      readOnly: false,
      buttons: [],
      texts: [],
      inputs: [],
      dropdowns: [],
      tables: [],
      styles: [],
      updatedAt: new Date().toISOString(),
    };
    const next = [...pages, created];
    setPages(next);
    setScopeDirty(true);
    setSelectedRoute(route);
    setNewPageRoute('');
    setNewPageTitle('');
  };

  const handleAddButton = () => {
    const label = newBtnLabel.trim();
    if (!label || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      buttons: [
        ...p.buttons,
        {
          id: `btn-${Date.now()}`,
          label,
          visible: true,
          disabled: false,
        },
      ],
    }));
    setNewBtnLabel('');
  };

  const handleAddText = () => {
    const orig = newTextOrig.trim();
    const custom = newTextCustom.trim();
    if (!orig || !custom || !activePage) return;
    updateActivePage((p) => ({
      ...p,
      texts: [
        ...p.texts,
        {
          key: `txt-${Date.now()}`,
          originalText: orig,
          customText: custom,
        },
      ],
    }));
    setNewTextOrig('');
    setNewTextCustom('');
  };

  const loadCommandHistory = async () => {
    setHistoryLoading(true);
    try {
      const history = await PlatformControlOverridesService.fetchCommandHistory();
      setCommandHistory(history);
    } catch {
      // السجل عرضي فقط — لا نعطل إرسال الأوامر عند تعذر قراءته.
    } finally {
      setHistoryLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'COMMANDS') void loadCommandHistory();
    if (activeTab === 'CHANGELOG') {
      void ChangeLogService.getMergedRecentEntries(100)
        .then(setChangelogEntries)
        .catch(() => setChangelogEntries(ChangeLogService.getRecentEntries(100)));
    }
  }, [activeTab]);

  const getPolicyForTenant = (tenant: PlatformTenant): TenantUpdatePolicy => {
    return (
      policies.find((p) => p.tenantId === tenant.id) ?? {
        tenantId: tenant.id,
        tenantName: tenant.name,
        channel: 'STABLE',
        targetVersion: 'v2.4.0',
        freezeUpdates: false,
        forceUpdatePending: false,
        lastUpdatedAt: new Date().toISOString(),
      }
    );
  };

  const updateTenantPolicy = async (tenant: PlatformTenant, patch: Partial<TenantUpdatePolicy>) => {
    const current = getPolicyForTenant(tenant);
    const updated: TenantUpdatePolicy = {
      ...current,
      ...patch,
      lastUpdatedAt: new Date().toISOString(),
    };
    setPolicies(PlatformControlOverridesService.saveTenantUpdatePolicy(updated));
    const res = await PlatformControlOverridesService.syncTenantUpdatePolicyToServer(updated);
    if (res.synced) {
      toast.success(`تم حفظ ومزامنة سياسة التحديثات للعميل: ${tenant.name}`);
    } else {
      toast.error(`تم الحفظ محلياً فقط، تعذر المزامنة: ${tenant.name}`);
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="التحكم الشامل في الصفحات والنصوص والتحديثات"
        description="تحكم كامل في كل صفحة، كل زر، وكل كلمة في النظام — بالإضافة إلى إدارة التحديثات لكل عميل على حدة."
        icon={<Sliders className="h-5 w-5" />}
        actions={
          <div className="flex gap-2">
            <Button
              variant={activeTab === 'PAGES' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('PAGES')}
            >
              الصفحات والعناصر
            </Button>
            <Button
              variant={activeTab === 'UPDATES' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('UPDATES')}
            >
              التحكم في التحديثات لكل عميل
            </Button>
            <Button
              variant={activeTab === 'COMMANDS' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('COMMANDS')}
            >
              أوامر فورية للعملاء
            </Button>
            <Button
              variant={activeTab === 'TEMPLATES' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('TEMPLATES')}
            >
              القوالب
            </Button>
            <Button
              variant={activeTab === 'CHANGELOG' ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setActiveTab('CHANGELOG')}
            >
              سجل التغييرات
            </Button>
          </div>
        }
      />

      {activeTab === 'PAGES' && (
        <div className="space-y-4">
          {/* Scope Selector */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm">
            <div className="flex items-center gap-3">
              <Building2 className="h-4 w-4 text-primary" />
              <span className="text-xs font-bold text-ink">نطاق التطبيق:</span>
              <select
                value={scopeTenantId}
                onChange={(e) => {
                  const nextScope = e.target.value;
                  if (nextScope === scopeTenantId) return;
                  if (scopeDirty && !window.confirm('يوجد تعديلات غير محفوظة مركزيًا في النطاق الحالي. هل تريد حفظ النسخة المحلية والتبديل إلى النطاق الآخر؟')) {
                    return;
                  }
                  if (scopeDirty) {
                    scopeDraftsRef.current[scopeTenantId] = [...pages];
                    setScopeDrafts((prev) => ({ ...prev, [scopeTenantId]: [...pages] }));
                    PlatformControlOverridesService.savePageConfigs(pages, scopeTenantId);
                  }
                  setScopeDirty(false);
                  dirtyScopesRef.current.delete(scopeTenantId);
                  setUndoStack([]);
                  setRedoStack([]);
                  ++scopeLoadRequestRef.current;
                  setScopeTenantId(nextScope);
                }}
                className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs font-semibold text-ink focus:outline-none"
              >
                <option value="GLOBAL">عام — جميع المشتركين (Global)</option>
                <optgroup label="نشاط تجاري">
                  {getActivityRows().map((activity) => (
                    <option key={activity.id} value={`activity:${activity.id}`}>
                      نشاط: {activity.label} ({activity.id})
                    </option>
                  ))}
                </optgroup>
                <optgroup label="عملاء محددون">
                {tenants.map((t) => (
                  <option key={t.id} value={t.id}>
                    عميل محدد: {t.name} ({t.code})
                  </option>
                ))}
                </optgroup>
              </select>
            </div>
            <div className="max-w-md text-[11px] leading-5 text-muted">
              أولوية التطبيق: الإعداد العام ← نشاط النشاط التجاري ← تجاوز العميل المحدد.
              {scopeDirty ? ' لديك تغييرات غير محفوظة مركزيًا في النطاق الحالي.' : ''}
            </div>
            <div className="flex flex-wrap gap-2">
              {scopeTenantId !== 'GLOBAL' && (
                <Button
                  variant="danger"
                  size="sm"
                  onClick={async () => {
                    if (!window.confirm('سيتم حذف كل تجاوزات الصفحات لهذا النطاق من السيرفر المركزي والعودة للإعداد الموروث. هل تريد المتابعة؟')) return;
                    const res = await PlatformControlOverridesService.resetPageConfigsOnServer(scopeTenantId);
                    if (!res.reset) {
                      toast.error(res.error || 'تعذر إعادة ضبط النطاق.');
                      return;
                    }
                    delete scopeDraftsRef.current[scopeTenantId];
                    setScopeDrafts((prev) => {
                      const next = { ...prev };
                      delete next[scopeTenantId];
                      return next;
                    });
                    dirtyScopesRef.current.delete(scopeTenantId);
                    setScopeDirty(false);
                    setUndoStack([]);
                    setRedoStack([]);
                    setPages(PlatformControlOverridesService.listPageConfigs(scopeTenantId));
                    toast.success('تمت إعادة ضبط النطاق.');
                  }}
                >
                  إعادة ضبط النطاق
                </Button>
              )}
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Rocket className="h-3.5 w-3.5" />}
                disabled={scanning}
                onClick={async () => {
                  setScanning(true);
                  setScanProgress({ phase: 'start' });
                  const result = await FullCatalogScannerService.scan(scopeTenantId);
                  setScanning(false);
                  setLastScan(result);
                  if (result.ok) {
                    toast.success(`تم مسح ${result.pages} صفحة واكتشاف ${result.controls} عنصراً وإرسالها للسيرفر`);
                    if (result.warnings?.length) {
                      toast.warning(`${result.warnings.length} صفحة قد يكون اكتشافها ناقصًا — راجع تفاصيل المسح أسفل الأزرار`);
                    }
                    const { merged, configs } = await PlatformControlOverridesService.mergeDiscoveredIntoPageConfigs(scopeTenantId);
                    if (merged > 0) {
                      setPages(configs);
                      toast.success(`تمت إضافة ${merged} عنصراً جديداً لمحرر التحكم — يمكنك تعديلها الآن مباشرة`);
                    } else {
                      void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((pages) => {
                        if (pages?.length) setPages(pages);
                      });
                    }
                  } else {
                    toast.error(result.error === 'scan-already-running' ? 'المسح يعمل بالفعل' : 'تعذر إكمال المسح الشامل');
                  }
                }}
              >
                {scanning && scanProgress?.phase === 'page'
                  ? `جارٍ المسح ${scanProgress.current}/${scanProgress.total}...`
                  : 'مسح شامل لكل الصفحات'}
              </Button>
              <Button
                variant="secondary"
                size="sm"
                leadingIcon={<Eye className="h-3.5 w-3.5" />}
                onClick={async () => {
                  const result = await discoverAndPublish();
                  if (result.ok) {
                    toast.success(`تم اكتشاف ${result.count} عنصراً من الواجهة وإرسالها للسيرفر`);
                    const { merged, configs } = await PlatformControlOverridesService.mergeDiscoveredIntoPageConfigs(scopeTenantId);
                    if (merged > 0) {
                      setPages(configs);
                      toast.success(`أضيف ${merged} عنصراً جديداً لمحرر التحكم — جاهز للتعديل`);
                    } else {
                      void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((pages) => {
                        if (pages?.length) setPages(pages);
                      });
                    }
                  } else {
                    toast.error('تعذر إرسال الاكتشاف للسيرفر — تحقق من الاتصال');
                  }
                }}
              >
                اكتشاف تلقائي لكل الأزرار والنصوص
              </Button>
              <Button
                variant="primary"
                size="sm"
                leadingIcon={<Save className="h-3.5 w-3.5" />}
                onClick={handleSavePages}
              >
                حفظ كافة التعديلات
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={undoStack.length === 0}
                onClick={handleUndo}
                title="تراجع (Ctrl+Z)"
              >
                تراجع
              </Button>
              <Button
                variant="secondary"
                size="sm"
                disabled={redoStack.length === 0}
                onClick={handleRedo}
                title="إعادة (Ctrl+Y)"
              >
                إعادة
              </Button>
              <Button
                variant={showLivePreview ? 'primary' : 'secondary'}
                size="sm"
                onClick={() => setShowLivePreview(!showLivePreview)}
                title="معاينة حية للتغييرات"
              >
                معاينة حية
              </Button>
              {getCentralDataSourceState().active && (
                <Button
                  variant={showVersions ? 'primary' : 'secondary'}
                  size="sm"
                  onClick={() => setShowVersions(!showVersions)}
                  title="سجل الإصدارات المركزي والاستعادة"
                >
                  الإصدارات
                </Button>
              )}
            </div>
          </div>

          {showVersions && (
            <PageVersionsPanel
              scopeTenantId={scopeTenantId}
              onRestored={() => {
                dirtyScopesRef.current.delete(scopeTenantId);
                delete scopeDraftsRef.current[scopeTenantId];
                setScopeDirty(false);
                void PlatformControlOverridesService.fetchPageConfigsFromServer(scopeTenantId).then((remote) => {
                  if (remote) setPages(remote);
                });
              }}
            />
          )}

          {scanning && scanProgress?.phase === 'page' && (
            <div className="rounded-lg border border-primary/30 bg-primary/5 px-3 py-2 text-[11px] font-semibold text-primary">
              جارٍ فحص: {scanProgress.route} — تم اكتشاف {scanProgress.current} من {scanProgress.total} صفحة
            </div>
          )}

          {lastScan && (lastScan.warnings?.length || lastScan.positionalIds) ? (
            <details className="rounded-lg border border-warning/40 bg-warning/5 px-3 py-2 text-[11px] text-ink-secondary">
              <summary className="cursor-pointer font-bold text-warning">
                تفاصيل آخر مسح شامل: {lastScan.warnings?.length ?? 0} صفحة بحاجة لمراجعة
                {lastScan.positionalIds ? ` · ${lastScan.positionalIds} عنصرًا بمعرّف موضعي هش` : ''}
              </summary>
              <ul className="mt-2 space-y-1">
                {(lastScan.warnings ?? []).map((w) => (
                  <li key={`${w.route}-${w.reason}`} className="flex flex-wrap gap-2">
                    <span dir="ltr" className="font-mono">{w.route}</span>
                    <span className="font-semibold">
                      {w.reason === 'timeout' ? 'لم تستقر الصفحة قبل المهلة (قد تكون البيانات لم تُحمَّل)'
                        : w.reason === 'redirected' ? `أُعيد توجيهها${w.detail ? ` إلى ${w.detail}` : ''} (صلاحية أو ترخيص؟)`
                        : w.reason === 'empty' ? 'لم تُظهر عناصر (فارغة أو تحتاج بيانات)'
                        : 'تعذر مسحها'}
                    </span>
                  </li>
                ))}
              </ul>
              {lastScan.positionalIds ? (
                <p className="mt-2 text-muted">العناصر بلا id أو name أو data-control-id تُعرَّف بترتيبها في الصفحة، وقد تنتقل تعديلاتها إلى عنصر آخر إذا تغيّر التخطيط. أضف data-control-id للعناصر المهمة.</p>
              ) : null}
            </details>
          ) : null}

          {showLivePreview && (
            <div className="rounded-lg border border-success/30 bg-success/5 px-3 py-2 text-[11px] font-semibold text-success">
              وضع المعاينة الحية مفعل — التغييرات تُطبق فوراً على الواجهة
            </div>
          )}

          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            {/* Pages List */}
            <div className="space-y-3 rounded-xl border border-line bg-surface p-4 shadow-sm lg:col-span-4">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-muted">
                  صفحات النظام ({pages.length})
                </h3>
                <span className="text-[10px] text-muted">{selectedPages.size} محدد</span>
              </div>

              {/* Search and Filter */}
              <div className="space-y-2">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="بحث في الصفحات..."
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                />
                <select
                  value={filterByType}
                  onChange={(e) => setFilterByType(e.target.value as ControlType | 'all')}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                >
                  <option value="all">جميع الأنواع</option>
                  <option value="buttons">الأزرار</option>
                  <option value="texts">النصوص</option>
                  <option value="inputs">الحقول</option>
                  <option value="dropdowns">القوائم</option>
                  <option value="tables">الجداول</option>
                  <option value="styles">التنسيق</option>
                  <option value="links">الروابط</option>
                  <option value="images">الصور</option>
                  <option value="videos">الفيديو</option>
                  <option value="containers">الحاويات</option>
                  <option value="sections">الأقسام</option>
                  <option value="banners">الإشعارات</option>
                </select>
              </div>

              {/* Bulk Actions */}
              {selectedPages.size > 0 && (
                <div className="flex gap-2 rounded-lg border border-line bg-surface-sunken p-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      // Bulk enable
                      const updated = pages.map(p =>
                        selectedPages.has(p.route) ? { ...p, enabled: true } : p
                      );
                      setPages(updated);
                      setScopeDirty(true);
                      toast.success(`تم تفعيل ${selectedPages.size} صفحة`);
                    }}
                  >
                    تفعيل الكل
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      // Bulk disable
                      const updated = pages.map(p =>
                        selectedPages.has(p.route) ? { ...p, enabled: false } : p
                      );
                      setPages(updated);
                      setScopeDirty(true);
                      toast.success(`تم تعطيل ${selectedPages.size} صفحة`);
                    }}
                  >
                    تعطيل الكل
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => {
                      // Bulk delete
                      const updated = pages.filter(p => !selectedPages.has(p.route));
                      setPages(updated);
                      setScopeDirty(true);
                      setSelectedPages(new Set());
                      toast.success(`تم حذف ${selectedPages.size} صفحة`);
                    }}
                  >
                    حذف الكل
                  </Button>
                </div>
              )}

              <div className="flex flex-col gap-1.5 max-h-96 overflow-y-auto">
                {pages
                  .filter(p => {
                    if (searchQuery && !p.title.toLowerCase().includes(searchQuery.toLowerCase()) && !p.route.toLowerCase().includes(searchQuery.toLowerCase())) {
                      return false;
                    }
                    if (filterByType !== 'all') {
                      const hasType = Boolean(p[filterByType]?.length);
                      if (!hasType) return false;
                    }
                    return true;
                  })
                  .map((p) => (
                    <div
                      key={p.route}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="checkbox"
                        checked={selectedPages.has(p.route)}
                        onChange={(e) => {
                          const newSet = new Set(selectedPages);
                          if (e.target.checked) {
                            newSet.add(p.route);
                          } else {
                            newSet.delete(p.route);
                          }
                          setSelectedPages(newSet);
                        }}
                        className="rounded border-line"
                      />
                      <button
                        type="button"
                        onClick={() => setSelectedRoute(p.route)}
                        className={`flex-1 flex items-center justify-between rounded-lg border px-3 py-2 text-right text-xs font-bold transition ${
                          activePage?.route === p.route
                            ? 'border-primary bg-primary/10 text-primary'
                            : 'border-line bg-surface-sunken text-ink hover:border-line-strong'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="truncate">{p.title}</p>
                          <p className="truncate font-mono text-[10px] opacity-70">{p.route}</p>
                        </div>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] ${
                            p.enabled ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                          }`}
                        >
                          {p.enabled ? 'مفعلة' : 'مخفية'}
                        </span>
                      </button>
                    </div>
                  ))}
              </div>

              <div className="border-t border-line pt-3 space-y-2">
                <p className="text-[11px] font-bold text-muted">إضافة صفحة للتحكم:</p>
                <select
                  value={newPageRoute}
                  onChange={(e) => {
                    const route = e.target.value;
                    setNewPageRoute(route);
                    const known = listTenantPages().find((page) => page.path === route);
                    if (known) setNewPageTitle(known.label);
                  }}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-xs text-ink"
                >
                  <option value="">اختر صفحة من قائمة صفحات النظام...</option>
                  {listTenantPages()
                    .filter((page) => !pages.some((p) => p.route === page.path))
                    .map((page) => (
                      <option key={page.path} value={page.path}>
                        {page.label} ({page.path})
                      </option>
                    ))}
                </select>
                <input
                  type="text"
                  value={newPageTitle}
                  onChange={(e) => setNewPageTitle(e.target.value)}
                  placeholder="اسم الصفحة"
                  className="w-full rounded-lg border border-line bg-surface-sunken px-2.5 py-1.5 text-xs text-ink"
                />
                <Button
                  variant="secondary"
                  size="sm"
                  className="w-full"
                  leadingIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={handleAddPage}
                >
                  إضافة صفحة
                </Button>
              </div>
            </div>

            {/* Active Page Controls */}
            {activePage && (
              <div className="space-y-4 lg:col-span-8">
                {/* Page Status */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm">
                  <div>
                    <h3 className="text-sm font-black text-ink">{activePage.title}</h3>
                    <p className="font-mono text-[11px] text-muted">{activePage.route}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      variant={activePage.enabled ? 'secondary' : 'danger'}
                      size="sm"
                      leadingIcon={activePage.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                      onClick={() => updateActivePage((p) => ({ ...p, enabled: !p.enabled }))}
                    >
                      {activePage.enabled ? 'الصفحة ظاهرة' : 'الصفحة مخفية'}
                    </Button>
                    <Button
                      variant={activePage.readOnly ? 'danger' : 'secondary'}
                      size="sm"
                      leadingIcon={activePage.readOnly ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                      onClick={() => updateActivePage((p) => ({ ...p, readOnly: !p.readOnly }))}
                    >
                      {activePage.readOnly ? 'وضع القراءة فقط' : 'تعديل مسموح'}
                    </Button>
                  </div>
                </div>

                {/* Control Type Tabs */}
                <div className="flex flex-wrap gap-2 border-b border-line pb-3">
                  <Button
                    variant={activeControlType === 'buttons' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('buttons')}
                  >
                    <MousePointerClick className="h-3.5 w-3.5 ml-1" />
                    الأزرار ({activePage.buttons.length})
                  </Button>
                  <Button
                    variant={activeControlType === 'texts' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('texts')}
                  >
                    <Type className="h-3.5 w-3.5 ml-1" />
                    النصوص ({activePage.texts.length})
                  </Button>
                  <Button
                    variant={activeControlType === 'inputs' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('inputs')}
                  >
                    <FormInput className="h-3.5 w-3.5 ml-1" />
                    حقول الإدخال ({activePage.inputs?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'dropdowns' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('dropdowns')}
                  >
                    <List className="h-3.5 w-3.5 ml-1" />
                    القوائم المنسدلة ({activePage.dropdowns?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'tables' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('tables')}
                  >
                    <Table className="h-3.5 w-3.5 ml-1" />
                    الجداول ({activePage.tables?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'styles' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('styles')}
                  >
                    <Palette className="h-3.5 w-3.5 ml-1" />
                    التنسيق ({activePage.styles?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'links' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('links')}
                  >
                    روابط ({activePage.links?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'images' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('images')}
                  >
                    صور ({activePage.images?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'videos' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('videos')}
                  >
                    فيديو ({activePage.videos?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'containers' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('containers')}
                  >
                    حاويات ({activePage.containers?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'sections' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('sections')}
                  >
                    أقسام ({activePage.sections?.length ?? 0})
                  </Button>
                  <Button
                    variant={activeControlType === 'banners' ? 'primary' : 'secondary'}
                    size="sm"
                    onClick={() => setActiveControlType('banners')}
                  >
                    إشعارات ({activePage.banners?.length ?? 0})
                  </Button>
                </div>

                {/* Buttons Control */}
                {activeControlType === 'buttons' && (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <MousePointerClick className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في أزرار الصفحة</h4>
                    </div>
                    <div className="space-y-2">
                      {activePage.buttons.map((btn) => (
                        <div
                          key={btn.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{btn.label}</span>
                            <input
                              type="text"
                              value={btn.customText ?? ''}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.map((b) =>
                                    b.id === btn.id ? { ...b, customText: e.target.value } : b,
                                  ),
                                }))
                              }
                              placeholder="تغيير نص الزر (اختياري)"
                              className="rounded border border-line bg-surface px-2 py-1 text-[11px] text-ink"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.map((b) =>
                                    b.id === btn.id ? { ...b, visible: !b.visible } : b,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                btn.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {btn.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.map((b) =>
                                    b.id === btn.id ? { ...b, disabled: !b.disabled } : b,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                btn.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'
                              }`}
                            >
                              {btn.disabled ? 'معطل' : 'نشط'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  buttons: p.buttons.filter((b) => b.id !== btn.id),
                                }))
                              }
                              className="rounded-md p-1 text-danger hover:bg-danger/10"
                              aria-label="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                      <input
                        type="text"
                        value={newBtnLabel}
                        onChange={(e) => setNewBtnLabel(e.target.value)}
                        placeholder="اسم الزر الجديد للتحكم به..."
                        className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                      />
                      <Button variant="secondary" size="sm" onClick={handleAddButton}>
                        إضافة زر
                      </Button>
                    </div>
                  </div>
                )}

                {/* ─── New Control Types: Links / Images / Videos / Containers / Sections / Banners ─── */}
                {['links', 'images', 'videos', 'containers', 'sections', 'banners'].includes(activeControlType) && (() => {
                  const cfgKey = activeControlType as 'links' | 'images' | 'videos' | 'containers' | 'sections' | 'banners';
                  const items: any[] = (activePage as any)[cfgKey] ?? [];
                  const titles: Record<string, string> = { links: 'الروابط', images: 'الصور', videos: 'الفيديوهات', containers: 'الحاويات', sections: 'الأقسام', banners: 'الإشعارات' };
                  const itemLabel = (it: any) => it.label || it.title || it.alt || it.src || it.name || it.id;
                  const updateItem = (id: string, patch: any) =>
                    updateActivePage((p: any) => ({
                      ...p,
                      [cfgKey]: (p[cfgKey] ?? []).map((x: any) => (x.id === id ? { ...x, ...patch } : x)),
                    }));
                  const removeItem = (id: string) =>
                    updateActivePage((p: any) => ({ ...p, [cfgKey]: (p[cfgKey] ?? []).filter((x: any) => x.id !== id) }));
                  return (
                    <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                      <h4 className="text-xs font-black text-ink">التحكم في {titles[cfgKey]} ({items.length})</h4>
                      <p className="text-[10px] text-muted">تظهر هذه العناصر تلقائياً بعد المسح الشامل أو نشر الكتالوج من العميل. يمكنك إخفاؤها أو تخصيصها لكل عميل.</p>
                      <div className="space-y-2">
                        {items.map((it) => (
                          <div key={it.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5">
                            <div className="min-w-0 flex-1">
                              <p className="truncate text-xs font-bold text-ink">{itemLabel(it)}</p>
                              <p className="truncate font-mono text-[10px] text-muted">{it.id}</p>
                              {cfgKey === 'links' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.customText ?? ''} onChange={(e) => updateItem(it.id, { customText: e.target.value })} placeholder="نص مخصص" className="w-28 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                  <input value={it.customHref ?? ''} onChange={(e) => updateItem(it.id, { customHref: e.target.value })} placeholder="رابط مخصص" className="w-36 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                </div>
                              )}
                              {cfgKey === 'images' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.customSrc ?? ''} onChange={(e) => updateItem(it.id, { customSrc: e.target.value })} placeholder="مصدر مخصص" className="w-40 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                  <input value={it.customAlt ?? ''} onChange={(e) => updateItem(it.id, { customAlt: e.target.value })} placeholder="نص بديل" className="w-28 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                </div>
                              )}
                              {cfgKey === 'videos' && (
                                <div className="mt-1 flex flex-wrap gap-2 text-[10px] font-bold text-muted">
                                  {(['autoplay', 'controls', 'loop', 'muted'] as const).map((f) => (
                                    <label key={f} className="flex items-center gap-1">
                                      <input type="checkbox" checked={Boolean(it[f])} onChange={(e) => updateItem(it.id, { [f]: e.target.checked })} className="rounded border-line" />
                                      {f}
                                    </label>
                                  ))}
                                </div>
                              )}
                              {cfgKey === 'containers' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.backgroundColor ?? ''} onChange={(e) => updateItem(it.id, { backgroundColor: e.target.value })} placeholder="لون الخلفية" className="w-24 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                  <input value={it.maxWidth ?? ''} onChange={(e) => updateItem(it.id, { maxWidth: e.target.value })} placeholder="أقصى عرض" className="w-20 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                </div>
                              )}
                              {cfgKey === 'sections' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input type="number" value={it.order ?? 0} onChange={(e) => updateItem(it.id, { order: parseInt(e.target.value) || 0 })} className="w-16 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" placeholder="الترتيب" />
                                  <input value={it.backgroundColor ?? ''} onChange={(e) => updateItem(it.id, { backgroundColor: e.target.value })} placeholder="لون الخلفية" className="w-24 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" dir="ltr" />
                                </div>
                              )}
                              {cfgKey === 'banners' && (
                                <div className="mt-1 flex flex-wrap gap-1">
                                  <input value={it.customTitle ?? ''} onChange={(e) => updateItem(it.id, { customTitle: e.target.value })} placeholder="عنوان مخصص" className="w-28 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                  <input value={it.customMessage ?? ''} onChange={(e) => updateItem(it.id, { customMessage: e.target.value })} placeholder="رسالة مخصصة" className="w-40 rounded border border-line bg-surface px-2 py-0.5 text-[10px]" />
                                  <select value={it.type ?? 'info'} onChange={(e) => updateItem(it.id, { type: e.target.value })} className="rounded border border-line bg-surface px-1 py-0.5 text-[10px]">
                                    <option value="info">معلومة</option><option value="success">نجاح</option><option value="warning">تحذير</option><option value="error">خطأ</option>
                                  </select>
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5">
                              <button type="button" onClick={() => updateItem(it.id, { visible: it.visible === false })}
                                className={`rounded-md px-2 py-1 text-[11px] font-bold ${it.visible !== false ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'}`}>
                                {it.visible !== false ? 'ظاهر' : 'مخفي'}
                              </button>
                              {cfgKey !== 'banners' && (
                                <button type="button" onClick={() => updateItem(it.id, { disabled: !it.disabled })}
                                  className={`rounded-md px-2 py-1 text-[11px] font-bold ${it.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'}`}>
                                  {it.disabled ? 'معطل' : 'نشط'}
                                </button>
                              )}
                              {cfgKey === 'containers' && (
                                <button type="button" onClick={() => updateItem(it.id, { collapsed: !it.collapsed })}
                                  className="rounded-md px-2 py-1 text-[11px] font-bold bg-surface text-muted">
                                  {it.collapsed ? 'مطوي' : 'مفتوح'}
                                </button>
                              )}
                              <button type="button" onClick={() => removeItem(it.id)} className="rounded-md p-1 text-danger hover:bg-danger/10" aria-label="حذف">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        ))}
                        {items.length === 0 && <p className="py-4 text-center text-[11px] text-muted">لا توجد عناصر — شغّل "مسح شامل" لاكتشافها تلقائياً.</p>}
                      </div>
                    </div>
                  );
                })()}

                {/* Inputs Control */}
                {activeControlType === 'inputs' && (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <FormInput className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في حقول الإدخال</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.inputs ?? []).map((input) => (
                        <div
                          key={input.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{input.label}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">{input.type}</span>
                            <input
                              type="text"
                              value={input.customPlaceholder ?? ''}
                              onChange={(e) =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, customPlaceholder: e.target.value } : inp,
                                  ),
                                }))
                              }
                              placeholder="تغيير النص التوضيحي (اختياري)"
                              className="rounded border border-line bg-surface px-2 py-1 text-[11px] text-ink"
                            />
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, visible: !inp.visible } : inp,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                input.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {input.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, disabled: !inp.disabled } : inp,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                input.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'
                              }`}
                            >
                              {input.disabled ? 'معطل' : 'نشط'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).map((inp) =>
                                    inp.id === input.id ? { ...inp, readOnly: !inp.readOnly } : inp,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                input.readOnly ? 'bg-primary/15 text-primary' : 'bg-surface text-muted'
                              }`}
                            >
                              {input.readOnly ? 'قراءة فقط' : 'قابل للتعديل'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  inputs: (p.inputs ?? []).filter((inp) => inp.id !== input.id),
                                }))
                              }
                              className="rounded-md p-1 text-danger hover:bg-danger/10"
                              aria-label="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                    <input
                      type="text"
                      value={newInputId}
                      onChange={(e) => setNewInputId(e.target.value)}
                      placeholder="معرف الحقل (ID)..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    />
                    <input
                      type="text"
                      value={newInputLabel}
                      onChange={(e) => setNewInputLabel(e.target.value)}
                      placeholder="اسم الحقل..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    />
                    <select
                      value={newInputType}
                      onChange={(e) => setNewInputType(e.target.value as InputOverride['type'])}
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-2"
                    >
                      <option value="text">نص</option>
                      <option value="number">رقم</option>
                      <option value="email">بريد إلكتروني</option>
                      <option value="password">كلمة مرور</option>
                      <option value="date">تاريخ</option>
                      <option value="textarea">منطقة نصية</option>
                    </select>
                    <input
                      type="text"
                      value={newInputPlaceholder}
                      onChange={(e) => setNewInputPlaceholder(e.target.value)}
                      placeholder="النص التوضيحي..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    />
                    <Button variant="secondary" size="sm" className="sm:col-span-1" onClick={handleAddInput}>
                      إضافة
                    </Button>
                  </div>
                </div>
                )}

                {/* Dropdowns Control */}
                {activeControlType === 'dropdowns' && (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <List className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في القوائم المنسدلة</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.dropdowns ?? []).map((dropdown) => (
                        <div
                          key={dropdown.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{dropdown.label}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">
                              {dropdown.options.length} خيارات
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  dropdowns: (p.dropdowns ?? []).map((dd) =>
                                    dd.id === dropdown.id ? { ...dd, visible: !dd.visible } : dd,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                dropdown.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {dropdown.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  dropdowns: (p.dropdowns ?? []).map((dd) =>
                                    dd.id === dropdown.id ? { ...dd, disabled: !dd.disabled } : dd,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                dropdown.disabled ? 'bg-warning/15 text-warning' : 'bg-surface text-muted'
                              }`}
                            >
                              {dropdown.disabled ? 'معطل' : 'نشط'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  dropdowns: (p.dropdowns ?? []).filter((dd) => dd.id !== dropdown.id),
                                }))
                              }
                              className="rounded-md p-1 text-danger hover:bg-danger/10"
                              aria-label="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newDropdownId}
                      onChange={(e) => setNewDropdownId(e.target.value)}
                      placeholder="معرف القائمة (ID)..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <input
                      type="text"
                      value={newDropdownLabel}
                      onChange={(e) => setNewDropdownLabel(e.target.value)}
                      placeholder="اسم القائمة..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <Button variant="secondary" size="sm" onClick={handleAddDropdown}>
                      إضافة قائمة
                    </Button>
                  </div>
                </div>
                )}

                {/* Tables Control */}
                {activeControlType === 'tables' && (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Table className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في الجداول</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.tables ?? []).map((table) => (
                        <div
                          key={table.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{table.label}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">
                              {table.columns.length} أعمدة
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  tables: (p.tables ?? []).map((tbl) =>
                                    tbl.id === table.id ? { ...tbl, visible: !tbl.visible } : tbl,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                table.visible ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger'
                              }`}
                            >
                              {table.visible ? 'ظاهر' : 'مخفي'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  tables: (p.tables ?? []).map((tbl) =>
                                    tbl.id === table.id ? { ...tbl, readOnly: !tbl.readOnly } : tbl,
                                  ),
                                }))
                              }
                              className={`rounded-md px-2 py-1 text-[11px] font-bold ${
                                table.readOnly ? 'bg-primary/15 text-primary' : 'bg-surface text-muted'
                              }`}
                            >
                              {table.readOnly ? 'قراءة فقط' : 'قابل للتعديل'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                updateActivePage((p) => ({
                                  ...p,
                                  tables: (p.tables ?? []).filter((tbl) => tbl.id !== table.id),
                                }))
                              }
                              className="rounded-md p-1 text-danger hover:bg-danger/10"
                              aria-label="حذف"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                    <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newTableId}
                      onChange={(e) => setNewTableId(e.target.value)}
                      placeholder="معرف الجدول (ID)..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <input
                      type="text"
                      value={newTableLabel}
                      onChange={(e) => setNewTableLabel(e.target.value)}
                      placeholder="اسم الجدول..."
                      className="flex-1 rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink"
                    />
                    <Button variant="secondary" size="sm" onClick={handleAddTable}>
                      إضافة جدول
                    </Button>
                  </div>
                </div>
                )}

                {/* Styles Control */}
                {activeControlType === 'styles' && (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Palette className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">التحكم في التنسيق</h4>
                    </div>
                    <div className="space-y-2">
                      {(activePage.styles ?? []).map((style) => (
                        <div
                          key={style.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-sunken p-2.5"
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="text-xs font-bold text-ink">{style.target}</span>
                            <span className="rounded bg-surface px-2 py-0.5 text-[10px] text-muted">{style.property}</span>
                            <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-bold text-primary">{style.value}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              updateActivePage((p) => ({
                                ...p,
                                styles: (p.styles ?? []).filter((s) => s.id !== style.id),
                              }))
                            }
                            className="rounded-md p-1 text-danger hover:bg-danger/10"
                            aria-label="حذف"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                    <select
                      value={newStyleTarget}
                      onChange={(e) => setNewStyleTarget(e.target.value as StyleOverride['target'])}
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    >
                      <option value="page">الصفحة</option>
                      <option value="button">الأزرار</option>
                      <option value="input">حقول الإدخال</option>
                      <option value="table">الجداول</option>
                      <option value="text">النصوص</option>
                    </select>
                    <select
                      value={newStyleProperty}
                      onChange={(e) => setNewStyleProperty(e.target.value as StyleOverride['property'])}
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-3"
                    >
                      <option value="color">اللون</option>
                      <option value="backgroundColor">لون الخلفية</option>
                      <option value="fontSize">حجم الخط</option>
                      <option value="fontFamily">نوع الخط</option>
                      <option value="fontWeight">وزن الخط</option>
                      <option value="padding">الحشو</option>
                      <option value="margin">الهامش</option>
                      <option value="borderRadius">استدارة الحدود</option>
                      <option value="border">الحدود</option>
                    </select>
                    <input
                      type="text"
                      value={newStyleValue}
                      onChange={(e) => setNewStyleValue(e.target.value)}
                      placeholder="القيمة (مثال: red, 16px, bold)..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-5"
                    />
                    <Button variant="secondary" size="sm" className="sm:col-span-1" onClick={handleAddStyle}>
                      إضافة
                    </Button>
                  </div>
                </div>
                )}

                {/* Text / Word Overrides */}
                {activeControlType === 'texts' && (
                  <div className="rounded-xl border border-line bg-surface p-4 shadow-sm space-y-3">
                    <div className="flex items-center gap-2">
                      <Type className="h-4 w-4 text-primary" />
                      <h4 className="text-xs font-black text-ink">تعديل الكلمات والنصوص في الصفحة</h4>
                    </div>
                    <div className="space-y-2">
                      {activePage.texts.map((txt) => (
                        <div
                          key={txt.key}
                          className="grid grid-cols-1 gap-2 rounded-lg border border-line bg-surface-sunken p-2.5 sm:grid-cols-12 sm:items-center"
                        >
                          <span className="text-xs font-semibold text-muted sm:col-span-5">
                            الأصل: {txt.originalText}
                          </span>
                          <input
                            type="text"
                            value={txt.customText}
                            onChange={(e) =>
                              updateActivePage((p) => ({
                                ...p,
                                texts: p.texts.map((t) =>
                                  t.key === txt.key ? { ...t, customText: e.target.value } : t,
                                ),
                              }))
                            }
                            className="rounded border border-line bg-surface px-2.5 py-1 text-xs font-bold text-ink sm:col-span-6"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              updateActivePage((p) => ({
                                ...p,
                                texts: p.texts.filter((t) => t.key !== txt.key),
                              }))
                            }
                            className="justify-self-end rounded p-1 text-danger hover:bg-danger/10 sm:col-span-1"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ))}
                    </div>
                    <div className="grid grid-cols-1 gap-2 pt-1 sm:grid-cols-12">
                    <input
                      type="text"
                      value={newTextOrig}
                      onChange={(e) => setNewTextOrig(e.target.value)}
                      placeholder="الكلمة أو النص الأصلي..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-5"
                    />
                    <input
                      type="text"
                      value={newTextCustom}
                      onChange={(e) => setNewTextCustom(e.target.value)}
                      placeholder="النص البديل..."
                      className="rounded-lg border border-line bg-surface-sunken px-3 py-1.5 text-xs text-ink sm:col-span-5"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      className="sm:col-span-2"
                      onClick={handleAddText}
                    >
                      إضافة نص
                    </Button>
                  </div>
                </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'TEMPLATES' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-black text-ink">إدارة قوالب الصفحات</h3>
            <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input
                type="text"
                value={newTemplateName}
                onChange={(e) => setNewTemplateName(e.target.value)}
                placeholder="اسم القالب..."
                className="rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
              <input
                type="text"
                value={newTemplateDescription}
                onChange={(e) => setNewTemplateDescription(e.target.value)}
                placeholder="وصف القالب (اختياري)..."
                className="rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
              />
            </div>
            <div className="flex gap-2">
              <Button
                variant="primary"
                size="sm"
                onClick={handleSaveAsTemplate}
                disabled={!activePage || !newTemplateName.trim()}
              >
                <Save className="h-3.5 w-3.5 ml-1" />
                حفظ الصفحة الحالية كقالب
              </Button>
            </div>
          </div>

          <div className="space-y-3">
            {templates.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">لا توجد قوالب محفوظة حالياً.</p>
            ) : (
              templates.map((template) => (
                <div
                  key={template.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-sunken p-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-black text-ink">{template.name}</p>
                    {template.description && (
                      <p className="text-[11px] text-muted">{template.description}</p>
                    )}
                    <p className="text-[10px] text-muted mt-1">
                      تم الإنشاء: {new Date(template.createdAt).toLocaleDateString('ar-SA')}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (activePage) {
                          handleApplyTemplate(template.id);
                        }
                      }}
                      disabled={!activePage}
                    >
                      <Download className="h-3.5 w-3.5 ml-1" />
                      تطبيق على الصفحة الحالية
                    </Button>
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => handleDeleteTemplate(template.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {activeTab === 'CHANGELOG' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-black text-ink">سجل التغييرات</h3>
            <div className="space-y-2 max-h-96 overflow-y-auto">
              {changelogEntries.length === 0 ? (
                <p className="py-8 text-center text-xs text-muted">لا توجد تغييرات مسجلة حالياً.</p>
              ) : (
                changelogEntries.map((entry) => (
                  <div
                    key={entry.id}
                    className="rounded-lg border border-line bg-surface-sunken p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-black text-ink">{entry.description}</p>
                        <p className="text-[10px] text-muted mt-1">
                          {entry.tenantName} • {new Date(entry.changedAt).toLocaleString('ar-SA')}
                        </p>
                      </div>
                      <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${
                        entry.changeType === 'PAGE_CONTROL' ? 'bg-primary/20 text-primary' :
                        entry.changeType === 'UPDATE_POLICY' ? 'bg-warning/20 text-warning' :
                        entry.changeType === 'COMMAND' ? 'bg-success/20 text-success' :
                        entry.changeType === 'DISCOVERED_CATALOG' ? 'bg-info/20 text-info' :
                        'bg-surface text-muted'
                      }`}>
                        {entry.changeType}
                      </span>
                    </div>
                    {entry.details && Object.keys(entry.details).length > 0 && (
                      <div className="mt-2 rounded bg-surface p-2 text-[10px] text-muted">
                        <pre className="whitespace-pre-wrap">{JSON.stringify(entry.details, null, 2)}</pre>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {activeTab === 'UPDATES' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-black text-ink">
              إدارة قنوات التحديث والإصدارات لكل عميل ({tenants.length})
            </h3>
            {tenants.length === 0 ? (
              <p className="py-8 text-center text-xs text-muted">لا يوجد عملاء مسجلين حالياً.</p>
            ) : (
              <div className="space-y-2.5">
                {tenants.map((tenant) => {
                  const policy = getPolicyForTenant(tenant);
                  return (
                    <div
                      key={tenant.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-sunken p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-black text-ink">
                          {tenant.name} <span className="font-mono text-[10px] text-muted">({tenant.code})</span>
                        </p>
                        <p className="text-[11px] text-muted">
                          الإصدار المستهدف: <span className="font-mono font-bold text-ink">{policy.targetVersion}</span>
                          {policy.forceUpdatePending && (
                            <span className="mr-2 rounded bg-warning/15 px-1.5 py-0.5 text-[10px] font-bold text-warning">
                              تحديث إجباري معلق
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          value={policy.channel}
                          onChange={(e) =>
                            updateTenantPolicy(tenant, { channel: e.target.value as UpdateChannel })
                          }
                          className="rounded-lg border border-line bg-surface px-2.5 py-1.5 text-xs font-bold text-ink"
                        >
                          <option value="STABLE">مستقر (Stable)</option>
                          <option value="BETA">تجريبي (Beta)</option>
                          <option value="ALPHA">ألفا (Alpha)</option>
                          <option value="PINNED">مثبت (Pinned)</option>
                        </select>

                        <input
                          type="text"
                          value={versionDrafts[tenant.id] ?? policy.targetVersion}
                          onChange={(e) =>
                            setVersionDrafts((prev) => ({ ...prev, [tenant.id]: e.target.value }))
                          }
                          onBlur={() => {
                            const draft = versionDrafts[tenant.id];
                            if (draft === undefined) return;
                            setVersionDrafts((prev) => {
                              const next = { ...prev };
                              delete next[tenant.id];
                              return next;
                            });
                            if (draft !== policy.targetVersion) {
                              void updateTenantPolicy(tenant, { targetVersion: draft });
                            }
                          }}
                          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-xs font-bold text-ink"
                          placeholder="v2.4.0"
                        />
                        <input
                          type="text"
                          value={policy.minVersion ?? ''}
                          onChange={(e) =>
                            updateTenantPolicy(tenant, { minVersion: e.target.value || undefined })
                          }
                          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-xs font-bold text-ink"
                          placeholder="الحد الأدنى"
                        />
                        <input
                          type="text"
                          value={policy.maxVersion ?? ''}
                          onChange={(e) =>
                            updateTenantPolicy(tenant, { maxVersion: e.target.value || undefined })
                          }
                          className="w-24 rounded-lg border border-line bg-surface px-2 py-1.5 font-mono text-xs font-bold text-ink"
                          placeholder="الحد الأقصى"
                        />

                        <Button
                          variant={policy.freezeUpdates ? 'danger' : 'secondary'}
                          size="sm"
                          leadingIcon={<PauseCircle className="h-3.5 w-3.5" />}
                          onClick={() =>
                            updateTenantPolicy(tenant, { freezeUpdates: !policy.freezeUpdates })
                          }
                        >
                          {policy.freezeUpdates ? 'التحديثات مجمدة' : 'تجميد التحديثات'}
                        </Button>

                        <Button
                          variant="primary"
                          size="sm"
                          leadingIcon={<Rocket className="h-3.5 w-3.5" />}
                          onClick={() =>
                            updateTenantPolicy(tenant, {
                              forceUpdatePending: true,
                              freezeUpdates: false,
                            })
                          }
                        >
                          فرض تحديث فوري
                        </Button>
                        {policy.forceUpdatePending && (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => updateTenantPolicy(tenant, { forceUpdatePending: false })}
                          >
                            إنهاء الإجبار
                          </Button>
                        )}

                        {/* Schedule Controls */}
                        <div className="flex items-center gap-2">
                          <select
                            value={policy.schedule?.type || 'IMMEDIATE'}
                            onChange={(e) =>
                              updateTenantPolicy(tenant, {
                                schedule: {
                                  type: e.target.value as 'IMMEDIATE' | 'SCHEDULED' | 'MANUAL' | 'MAINTENANCE_WINDOW',
                                  scheduledAt: policy.schedule?.scheduledAt,
                                  notifyBefore: policy.schedule?.notifyBefore,
                                  autoInstall: policy.schedule?.autoInstall,
                                  maintenanceWindowStart: policy.schedule?.maintenanceWindowStart,
                                  maintenanceWindowEnd: policy.schedule?.maintenanceWindowEnd,
                                },
                              })
                            }
                            className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-bold text-ink"
                          >
                            <option value="IMMEDIATE">فوري</option>
                            <option value="SCHEDULED">مجدول</option>
                            <option value="MANUAL">يدوي</option>
                            <option value="MAINTENANCE_WINDOW">نافذة صيانة</option>
                          </select>
                          {policy.schedule?.type === 'SCHEDULED' && (
                            <input
                              type="datetime-local"
                              value={policy.schedule?.scheduledAt || ''}
                              onChange={(e) =>
                                updateTenantPolicy(tenant, {
                                  schedule: {
                                    ...policy.schedule,
                                    type: 'SCHEDULED',
                                    scheduledAt: e.target.value,
                                  },
                                })
                              }
                              className="rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
                            />
                          )}
                        </div>

                        {/* Notification Controls */}
                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-bold text-muted">إشعار قبل:</label>
                          <input
                            type="number"
                            value={policy.schedule?.notifyBefore || 60}
                            onChange={(e) =>
                              updateTenantPolicy(tenant, {
                                schedule: {
                                  ...policy.schedule,
                                  type: policy.schedule?.type || 'IMMEDIATE',
                                  notifyBefore: parseInt(e.target.value) || 60,
                                },
                              })
                            }
                            className="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
                            min="0"
                            max="1440"
                          />
                          <span className="text-[11px] text-muted">دقيقة</span>
                        </div>

                        {/* Auto-install toggle */}
                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
                          <input
                            type="checkbox"
                            checked={policy.schedule?.autoInstall ?? false}
                            onChange={(e) =>
                              updateTenantPolicy(tenant, {
                                schedule: {
                                  ...policy.schedule,
                                  type: policy.schedule?.type || 'IMMEDIATE',
                                  autoInstall: e.target.checked,
                                },
                              })
                            }
                            className="rounded border-line"
                          />
                          تثبيت تلقائي
                        </label>
                      </div>

                      {/* Advanced Update Controls */}
                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
                        <span className="text-[10px] font-black uppercase tracking-wider text-muted">خيارات متقدمة:</span>

                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
                          <input
                            type="checkbox"
                            checked={policy.allowDowngrade ?? false}
                            onChange={(e) => updateTenantPolicy(tenant, { allowDowngrade: e.target.checked })}
                            className="rounded border-line"
                          />
                          السماح بالتراجع
                        </label>

                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
                          <input
                            type="checkbox"
                            checked={policy.requireApproval ?? false}
                            onChange={(e) => updateTenantPolicy(tenant, { requireApproval: e.target.checked })}
                            className="rounded border-line"
                          />
                          يتطلب موافقة
                        </label>

                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
                          <input
                            type="checkbox"
                            checked={policy.healthCheckRequired ?? false}
                            onChange={(e) => updateTenantPolicy(tenant, { healthCheckRequired: e.target.checked })}
                            className="rounded border-line"
                          />
                          فحص صحة إلزامي
                        </label>

                        <label className="flex items-center gap-1.5 text-[11px] font-bold text-muted">
                          <input
                            type="checkbox"
                            checked={policy.compatibilityCheckRequired ?? false}
                            onChange={(e) => updateTenantPolicy(tenant, { compatibilityCheckRequired: e.target.checked })}
                            className="rounded border-line"
                          />
                          فحص توافق إلزامي
                        </label>

                        <Button
                          variant={policy.maintenanceMode ? 'danger' : 'secondary'}
                          size="sm"
                          leadingIcon={<PauseCircle className="h-3.5 w-3.5" />}
                          onClick={() =>
                            updateTenantPolicy(tenant, {
                              maintenanceMode: !policy.maintenanceMode,
                              maintenanceReason: policy.maintenanceMode ? '' : policy.maintenanceReason,
                            })
                          }
                        >
                          {policy.maintenanceMode ? 'إنهاء الصيانة' : 'وضع الصيانة'}
                        </Button>

                        <div className="flex items-center gap-2">
                          <label className="text-[11px] font-bold text-muted">أجهزة غير متصلة:</label>
                          <input
                            type="number"
                            value={policy.maxDevicesOffline ?? 0}
                            onChange={(e) => updateTenantPolicy(tenant, { maxDevicesOffline: parseInt(e.target.value) || 0 })}
                            className="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
                            min="0"
                          />
                          <span className="text-[11px] text-muted">فترة سماح (ساعة):</span>
                          <input
                            type="number"
                            value={policy.offlineGracePeriod ?? 24}
                            onChange={(e) => updateTenantPolicy(tenant, { offlineGracePeriod: parseInt(e.target.value) || 24 })}
                            className="w-16 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs text-ink"
                            min="1"
                          />
                        </div>
                      </div>

                      {/* Maintenance window controls */}
                      {policy.schedule?.type === 'MAINTENANCE_WINDOW' && (
                        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-warning/30 bg-warning-soft/50 p-2">
                          <span className="text-[11px] font-bold text-warning">نافذة الصيانة:</span>
                          <input
                            type="time"
                            value={policy.schedule?.maintenanceWindowStart || '02:00'}
                            onChange={(e) =>
                              updateTenantPolicy(tenant, {
                                schedule: {
                                  ...policy.schedule,
                                  type: 'MAINTENANCE_WINDOW',
                                  maintenanceWindowStart: e.target.value,
                                },
                              })
                            }
                            className="rounded border border-line bg-surface px-2 py-1 text-xs"
                          />
                          <span className="text-[11px] text-muted">إلى</span>
                          <input
                            type="time"
                            value={policy.schedule?.maintenanceWindowEnd || '06:00'}
                            onChange={(e) =>
                              updateTenantPolicy(tenant, {
                                schedule: {
                                  ...policy.schedule,
                                  type: 'MAINTENANCE_WINDOW',
                                  maintenanceWindowEnd: e.target.value,
                                },
                              })
                            }
                            className="rounded border border-line bg-surface px-2 py-1 text-xs"
                          />
                          <input
                            type="text"
                            value={policy.maintenanceReason || ''}
                            onChange={(e) => updateTenantPolicy(tenant, { maintenanceReason: e.target.value })}
                            placeholder="سبب الصيانة (اختياري)"
                            className="flex-1 rounded border border-line bg-surface px-2 py-1 text-xs"
                          />
                        </div>
                      )}

                      {/* Rollback history */}
                      {policy.rollbacks && policy.rollbacks.length > 0 && (
                        <div className="mt-2 rounded-lg border border-line bg-surface p-2">
                          <p className="mb-1 text-[10px] font-black uppercase tracking-wider text-muted">
                            سجل التراجع ({policy.rollbacks.length})
                          </p>
                          {policy.rollbacks.slice(0, 3).map((rb) => (
                            <p key={rb.id} className="text-[10px] text-muted">
                              {rb.fromVersion} → {rb.toVersion} — {new Date(rb.rolledBackAt).toLocaleDateString('ar-SA')}
                              {rb.reason ? ` (${rb.reason})` : ''}
                            </p>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {activeTab === 'COMMANDS' && (
        <div className="space-y-4">
          <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
            <h3 className="mb-1 text-sm font-black text-ink">إرسال أمر فوري إلى برنامج العميل</h3>
            <p className="mb-4 text-[11px] text-muted">
              يصل الأمر إلى الكمبيوتر المكتبي للعميل في الحال (داخل دورة التحديث الحية) وينفّذ مباشرة.
            </p>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">العميل المستهدف</label>
                <select
                  value={commandTenantId}
                  onChange={(e) => setCommandTenantId(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                >
                  <option value="GLOBAL">جميع العملاء</option>
                  {tenants.map((tenant) => (
                    <option key={tenant.id} value={tenant.id}>{tenant.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-bold text-muted">نوع الأمر</label>
                <select
                  value={commandType}
                  onChange={(e) => setCommandType(e.target.value)}
                  className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                >
                  <option value="OPEN_PAGE">فتح صفحة</option>
                  <option value="RELOAD">إعادة تحميل الواجهة</option>
                  <option value="RELAUNCH">إعادة تشغيل البرنامج</option>
                  <option value="LOCK">قفل البرنامج</option>
                  <option value="UNLOCK">فتح القفل</option>
                  <option value="MESSAGE">عرض رسالة</option>
                  <option value="CHECK_UPDATE">فحص التحديثات</option>
                  <option value="INSTALL_UPDATE">تثبيت التحديث</option>
                  <option value="RUN_DIAGNOSTICS">تشغيل تشخيص الجهاز</option>
                  <option value="SHOW_NOTIFICATION">عرض إشعار</option>
                  <option value="OPEN_URL">فتح رابط</option>
                  <option value="CLEAR_CACHE">مسح ذاكرة التخزين المؤقت</option>
                  <option value="RESTART_SYNC">إعادة تشغيل المزامنة</option>
                  <option value="EXPORT_DATA">تصدير البيانات</option>
                  <option value="IMPORT_CONFIG">استيراد الإعدادات</option>
                  <option value="TAKE_SCREENSHOT">أخذ لقطة شاشة</option>
                </select>
              </div>
              {commandType === 'OPEN_PAGE' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">مسار الصفحة</label>
                  <input
                    type="text"
                    value={commandPath}
                    onChange={(e) => setCommandPath(e.target.value)}
                    placeholder="/sales"
                    className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}
              {commandType === 'MESSAGE' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">نص الرسالة</label>
                  <input
                    type="text"
                    value={commandMessage}
                    onChange={(e) => setCommandMessage(e.target.value)}
                    placeholder="رسالة للعميل"
                    className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}
              {commandType === 'SHOW_NOTIFICATION' && (
                <>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-muted">عنوان الإشعار</label>
                    <input
                      type="text"
                      value={commandTitle}
                      onChange={(e) => setCommandTitle(e.target.value)}
                      placeholder="عنوان الإشعار"
                      className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] font-bold text-muted">نص الإشعار</label>
                    <input
                      type="text"
                      value={commandMessage}
                      onChange={(e) => setCommandMessage(e.target.value)}
                      placeholder="نص الإشعار"
                      className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                    />
                  </div>
                </>
              )}
              {commandType === 'OPEN_URL' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">الرابط</label>
                  <input
                    type="text"
                    value={commandUrl}
                    onChange={(e) => setCommandUrl(e.target.value)}
                    placeholder="https://example.com"
                    className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}
              {commandType === 'EXPORT_DATA' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">مسار التصدير</label>
                  <input
                    type="text"
                    value={commandPath}
                    onChange={(e) => setCommandPath(e.target.value)}
                    placeholder="C:\\exports\\data.json"
                    className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}
              {commandType === 'IMPORT_CONFIG' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">مسار ملف الإعدادات</label>
                  <input
                    type="text"
                    value={commandPath}
                    onChange={(e) => setCommandPath(e.target.value)}
                    placeholder="C:\\config\\settings.json"
                    className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}
              {commandType === 'TAKE_SCREENSHOT' && (
                <div>
                  <label className="mb-1 block text-[11px] font-bold text-muted">مسار حفظ اللقطة</label>
                  <input
                    type="text"
                    value={commandPath}
                    onChange={(e) => setCommandPath(e.target.value)}
                    placeholder="C:\\screenshots\\screenshot.png"
                    className="w-full rounded-lg border border-line bg-surface-sunken px-3 py-2 text-xs text-ink"
                  />
                </div>
              )}
              <div className="flex items-end">
                <Button
                  variant="primary"
                  size="sm"
                  className="w-full"
                  disabled={sendingCommand}
                  onClick={async () => {
                    setSendingCommand(true);
                    const payload: Record<string, unknown> = {};
                    if (commandType === 'OPEN_PAGE') payload.path = commandPath;
                    if (commandType === 'MESSAGE') payload.message = commandMessage;
                    if (commandType === 'SHOW_NOTIFICATION') {
                      payload.title = commandTitle;
                      payload.message = commandMessage;
                    }
                    if (commandType === 'OPEN_URL') payload.url = commandUrl;
                    if (commandType === 'EXPORT_DATA' || commandType === 'IMPORT_CONFIG' || commandType === 'TAKE_SCREENSHOT') {
                      payload.path = commandPath;
                    }
                    const targets = commandTenantId === 'GLOBAL' ? tenants.map((t) => t.id) : [commandTenantId];
                    let allOk = true;
                    for (const target of targets) {
                      const res = await PlatformControlOverridesService.sendCommand(target, commandType, payload);
                      if (!res.ok) allOk = false;
                    }
                    setSendingCommand(false);
                    if (allOk) {
                      toast.success('تم إرسال الأمر إلى العميل بنجاح');
                      void refreshControls();
                      void loadCommandHistory();
                    } else {
                      toast.error('تعذر إرسال الأمر — تحقق من اتصال السيرفر المركزي');
                    }
                  }}
                >
                  إرسال الأمر الآن
                </Button>
              </div>
            </div>
          </div>

          <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-black text-ink">سجل تنفيذ الأوامر</h3>
                <p className="mt-0.5 text-[11px] text-muted">
                  PENDING = بانتظار الجهاز · CLAIMED = مستلم · DONE = نفّذ · FAILED = فشل
                </p>
              </div>
              <Button
                variant="secondary"
                size="sm"
                disabled={historyLoading}
                onClick={() => void loadCommandHistory()}
              >
                {historyLoading ? 'جارٍ التحديث...' : 'تحديث السجل'}
              </Button>
            </div>
            {commandHistory.length === 0 ? (
              <p className="py-4 text-center text-xs text-muted">لا توجد أوامر مرسلة بعد.</p>
            ) : (
              <div className="max-h-72 overflow-auto rounded-lg border border-line">
                <table className="w-full text-right text-xs">
                  <thead className="sticky top-0 bg-surface-sunken text-[10px] font-black text-muted">
                    <tr>
                      <th className="px-3 py-2">العميل</th>
                      <th className="px-3 py-2">الأمر</th>
                      <th className="px-3 py-2">الحالة</th>
                      <th className="px-3 py-2">نتائج الأجهزة</th>
                      <th className="px-3 py-2">المنفّذ</th>
                      <th className="px-3 py-2">الوقت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {commandHistory.map((cmd) => (
                      <tr key={cmd.id} className="border-t border-line">
                        <td className="px-3 py-2 font-mono text-[10px]">{cmd.tenantId}</td>
                        <td className="px-3 py-2 font-bold">{cmd.command}</td>
                        <td className="px-3 py-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                            cmd.status === 'DONE' ? 'bg-success/15 text-success'
                              : cmd.status === 'FAILED' || cmd.status === 'EXPIRED' ? 'bg-danger/15 text-danger'
                                : cmd.status === 'CLAIMED' || cmd.status === 'PARTIAL' ? 'bg-warning/15 text-warning'
                                  : 'bg-surface-sunken text-muted'
                          }`}>
                            {cmd.status}
                          </span>
                        </td>
                        <td className="px-3 py-2 text-[10px]">
                          {cmd.results && cmd.results.length > 0 ? (
                            <details>
                              <summary className="cursor-pointer font-bold">
                                {cmd.reported}/{cmd.targetCount ?? 1} أجهزة ردّت
                              </summary>
                              <ul className="mt-1 space-y-0.5">
                                {cmd.results.map((r) => (
                                  <li key={r.deviceId} className={r.ok ? 'text-success' : 'text-danger'}>
                                    {r.ok ? '✓' : '✗'} {r.deviceName || r.deviceId}{r.message ? ` — ${r.message}` : ''}
                                  </li>
                                ))}
                              </ul>
                            </details>
                          ) : (
                            <span className="text-muted">
                              {cmd.status === 'EXPIRED' ? 'انتهت المهلة دون رد' : `بانتظار الرد (0/${cmd.targetCount ?? 1})`}
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-2 text-[10px]">{cmd.createdBy || '—'}</td>
                        <td className="px-3 py-2 text-[10px] text-muted">
                          {new Date(cmd.createdAt).toLocaleString('ar')}
                        </td>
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
  );
};

export default PlatformFullControlPage;
