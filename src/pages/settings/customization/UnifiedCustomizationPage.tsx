import React, { useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import {
  BookText, FilePlus2, Globe2, LayoutTemplate, Plus, Save, Trash2,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import {
  BUSINESS_TERM_KEYS, BUSINESS_TERMINOLOGY, resolveBusinessTerm,
} from '../../../config/businessTerminology';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import { CustomizationService } from '../../../services/domains/config/CustomizationService';
import {
  CONFIGURATION_SCOPE_LABELS, CONFIGURATION_SCOPE_TYPES,
  type ConfigurationScopeType,
} from '../../../config/configurationScopes';
import type { CustomPage, CustomPageBlock } from '../../../config/customizationCatalog';

const inputCls = 'w-full rounded-xl border border-line bg-surface-muted px-3 py-2 text-xs text-ink focus:outline-none focus:ring-2 focus:ring-primary/30';
const labelCls = 'mb-1 block text-[11px] font-bold text-ink-secondary';

type Scope = ConfigurationScopeType | 'organization';
const SCOPES: Scope[] = ['organization', ...CONFIGURATION_SCOPE_TYPES.filter((type) => type !== 'platform')];
const scopeLabel = (scope: Scope) => scope === 'organization' ? 'على مستوى المؤسسة' : CONFIGURATION_SCOPE_LABELS[scope];

type Section = 'terms' | 'pages';

export const UnifiedCustomizationPage: React.FC = () => {
  const can = usePermission();
  const canEdit = can('settings.update');
  const toast = useToast();
  const [section, setSection] = useState<Section>('terms');

  // ── Terminology editor ──────────────────────────────────────────────────────
  const [scope, setScope] = useState<Scope>('organization');
  const [scopeId, setScopeId] = useState('');
  const [termSearch, setTermSearch] = useState('');
  const [termDraft, setTermDraft] = useState<Record<string, string>>({});
  const [revision, setRevision] = useState(0);

  useEffect(() => CustomizationService.subscribe(() => setRevision((value) => value + 1)), []);

  const businessType = getEffectiveBusinessType();
  const visibleTerms = useMemo(() => {
    const query = termSearch.trim().toLocaleLowerCase();
    return BUSINESS_TERM_KEYS.filter((key) => {
      const meta = BUSINESS_TERMINOLOGY[key];
      const current = resolveBusinessTerm(key, { businessType, language: 'ar', overrides: {} });
      return !query || key.toLocaleLowerCase().includes(query)
        || String(meta?.label || '').includes(query) || current.includes(query);
    });
  }, [termSearch, businessType]);

  const effectiveValue = (key: (typeof BUSINESS_TERM_KEYS)[number]): string => {
    const scoped = CustomizationService.getOverride('terminology', key);
    return scoped ?? resolveBusinessTerm(key, { businessType, language: 'ar', overrides: {} });
  };
  void revision; // force re-render on customization change

  const saveTerms = async () => {
    const entries = Object.entries(termDraft);
    if (entries.length === 0) { toast.info('لا توجد تغييرات للحفظ.'); return; }
    try {
      for (const [key, value] of entries) {
        await routeCall('customization.setOverride', CustomizationService, 'setOverride', ['terminology', key, value, scope, scope === 'organization' ? '' : scopeId.trim()]);
      }
      setTermDraft({});
      toast.success('تم حفظ المصطلحات بنجاح.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر حفظ المصطلحات.');
    }
  };

  // ── Custom page editor ──────────────────────────────────────────────────────
  const [pages, setPages] = useState<CustomPage[]>([]);
  const [editing, setEditing] = useState<CustomPage | null>(null);
  const [form, setForm] = useState({ path: '', label: '', description: '', icon: 'FileText', blocks: '' });

  const refreshPages = () => setPages(CustomizationService.listPages(true));
  useEffect(() => {
    refreshPages();
    return CustomizationService.subscribe(refreshPages);
  }, []);

  const startNew = () => {
    setEditing(null);
    setForm({ path: '', label: '', description: '', icon: 'FileText', blocks: '' });
  };

  const startEdit = (page: CustomPage) => {
    setEditing(page);
    setForm({
      path: page.path, label: page.label, description: page.description,
      icon: page.icon, blocks: JSON.stringify(page.blocks, null, 2),
    });
    setSection('pages');
  };

  const parseBlocks = (): CustomPageBlock[] | null => {
    if (!form.blocks.trim()) return [];
    try {
      const parsed = JSON.parse(form.blocks);
      if (!Array.isArray(parsed)) throw new Error('المحتوى يجب أن يكون قائمة.');
      return parsed as CustomPageBlock[];
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'صيغة المحتوى غير صالحة.');
      return null;
    }
  };

  const savePage = async () => {
    const blocks = parseBlocks();
    if (!blocks) return;
    try {
      if (editing) {
        await routeCall('customization.updatePage', CustomizationService, 'updatePage', [editing.id, {
          path: form.path, label: form.label, description: form.description,
          icon: form.icon, blocks,
        }]);
        toast.success('تم تحديث الصفحة.');
      } else {
        await routeCall('customization.createPage', CustomizationService, 'createPage', [{
          path: form.path, label: form.label, description: form.description,
          icon: form.icon, blocks,
        }]);
        toast.success('تم إنشاء الصفحة.');
      }
      startNew();
      refreshPages();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر حفظ الصفحة.');
    }
  };

  const togglePage = async (page: CustomPage) => {
    try {
      await routeCall('customization.updatePage', CustomizationService, 'updatePage', [page.id, { enabled: !page.enabled }]);
      refreshPages();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر تغيير حالة الصفحة.');
    }
  };

  const deletePage = async (page: CustomPage) => {
    try {
      await routeCall('customization.deletePage', CustomizationService, 'deletePage', [page.id]);
      if (editing?.id === page.id) startNew();
      toast.success('تم حذف الصفحة.');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'تعذر حذف الصفحة.');
    }
  };

  return (
    <div className="space-y-5">
      <PageHeader
        icon={<Globe2 className="h-5 w-5" />}
        title="التخصيص الموحّد"
        description="غيّر أسماء الصفحات والمصطلحات وأنشئ صفحات جديدة بالكامل من الإعدادات — على مستوى المؤسسة أو شركة أو فرع أو مستخدم محدد."
        disableActivityCopy
      />

      <div className="flex flex-wrap gap-2">
        <button onClick={() => setSection('terms')} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ${section === 'terms' ? 'bg-primary text-white' : 'border border-line bg-surface text-ink'}`}>
          <BookText className="h-4 w-4" /> المصطلحات والنصوص
        </button>
        <button onClick={() => setSection('pages')} className={`flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold ${section === 'pages' ? 'bg-primary text-white' : 'border border-line bg-surface text-ink'}`}>
          <LayoutTemplate className="h-4 w-4" /> الصفحات المخصصة
        </button>
      </div>

      {section === 'terms' && (
        <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls}>مستوى التخصيص</label>
              <select className={inputCls} value={scope} onChange={(event) => setScope(event.target.value as Scope)}>
                {SCOPES.map((item) => <option key={item} value={item}>{scopeLabel(item)}</option>)}
              </select>
            </div>
            {scope !== 'organization' && (
              <div>
                <label className={labelCls}>معرّف النطاق</label>
                <input className={inputCls} value={scopeId} onChange={(event) => setScopeId(event.target.value)} placeholder="مثال: fr-main أو user-12" />
              </div>
            )}
            <div>
              <label className={labelCls}>بحث</label>
              <input className={inputCls} value={termSearch} onChange={(event) => setTermSearch(event.target.value)} placeholder="ابحث عن مصطلح..." />
            </div>
          </div>

          <p className="text-[11px] leading-relaxed text-muted">
            التغييرات على مستوى المؤسسة تعمّ كل النظام. التغييرات على مستوى أعلى (شركة، فرع، جهاز، مستخدم) ت overriding في هذا النطاق فقط وتظهر فورًا في الواجهة.
          </p>

          <div className="grid max-h-[460px] gap-3 overflow-y-auto sm:grid-cols-2">
            {visibleTerms.map((key) => {
              const meta = BUSINESS_TERMINOLOGY[key];
              const value = termDraft[key] ?? effectiveValue(key);
              return (
                <div key={key} className="rounded-xl border border-line bg-surface-muted p-3">
                  <label className={labelCls}>{meta?.label || key}</label>
                  <input
                    className={inputCls}
                    value={value}
                    disabled={!canEdit}
                    onChange={(event) => setTermDraft((current) => ({ ...current, [key]: event.target.value }))}
                  />
                  <div className="mt-1 truncate text-[10px] text-muted" title={meta?.description}>{meta?.description || key}</div>
                </div>
              );
            })}
          </div>

          <div className="flex justify-end">
            <button disabled={!canEdit || Object.keys(termDraft).length === 0} onClick={saveTerms} className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-40">
              <Save className="h-4 w-4" /> حفظ المصطلحات ({Object.keys(termDraft).length})
            </button>
          </div>
        </section>
      )}

      {section === 'pages' && (
        <div className="grid gap-5 lg:grid-cols-[340px_1fr]">
          <section className="space-y-3 rounded-2xl border border-line bg-surface p-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-extrabold text-ink">الصفحات المخصصة</h3>
              <button onClick={startNew} className="flex items-center gap-1 rounded-lg bg-primary-soft px-2 py-1 text-[11px] font-bold text-primary">
                <Plus className="h-3.5 w-3.5" /> جديدة
              </button>
            </div>
            <div className="max-h-[520px] space-y-2 overflow-y-auto">
              {pages.length === 0 && <p className="py-8 text-center text-xs text-muted">لا توجد صفحات مخصصة بعد.</p>}
              {pages.map((page) => (
                <div key={page.id} className={`rounded-xl border p-3 ${editing?.id === page.id ? 'border-primary bg-primary-soft' : 'border-line bg-surface-muted'}`}>
                  <button className="block w-full text-right" onClick={() => startEdit(page)}>
                    <div className="text-xs font-bold text-ink">{page.label}</div>
                    <div className="mt-0.5 truncate text-[10px] text-muted" dir="ltr">{page.path}</div>
                  </button>
                  <div className="mt-2 flex gap-2">
                    <button onClick={() => togglePage(page)} className="text-[10px] font-bold text-muted hover:text-primary">{page.enabled ? 'إخفاء' : 'إظهار'}</button>
                    <button onClick={() => deletePage(page)} className="flex items-center gap-1 text-[10px] font-bold text-danger hover:underline"><Trash2 className="h-3 w-3" /> حذف</button>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="space-y-4 rounded-2xl border border-line bg-surface p-5">
            <h3 className="flex items-center gap-2 text-sm font-extrabold text-ink">
              <FilePlus2 className="h-4 w-4" /> {editing ? 'تعديل الصفحة' : 'صفحة جديدة'}
            </h3>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls}>عنوان الصفحة</label>
                <input className={inputCls} value={form.label} disabled={!canEdit} onChange={(event) => setForm({ ...form, label: event.target.value })} />
              </div>
              <div>
                <label className={labelCls}>المسار (يبدأ بـ /custom/)</label>
                <input className={inputCls} dir="ltr" value={form.path} disabled={!canEdit || !!editing} onChange={(event) => setForm({ ...form, path: event.target.value })} placeholder="/custom/exhibition-report" />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>الوصف</label>
                <input className={inputCls} value={form.description} disabled={!canEdit} onChange={(event) => setForm({ ...form, description: event.target.value })} />
              </div>
              <div>
                <label className={labelCls}>اسم الأيقونة (Lucide)</label>
                <input className={inputCls} dir="ltr" value={form.icon} disabled={!canEdit} onChange={(event) => setForm({ ...form, icon: event.target.value })} />
              </div>
              <div className="sm:col-span-2">
                <label className={labelCls}>المحتوى (JSON) — أنواع: heading, paragraph, metric, link, table</label>
                <textarea
                  className={`${inputCls} min-h-[220px] font-mono`}
                  dir="ltr"
                  value={form.blocks}
                  disabled={!canEdit}
                  onChange={(event) => setForm({ ...form, blocks: event.target.value })}
                  placeholder={'[\n  {"id":"intro","kind":"paragraph","label":"نبذة","value":"مرحبًا..."}\n]'}
                />
              </div>
            </div>
            <div className="flex justify-end gap-2">
              {editing && <button onClick={startNew} className="rounded-xl border border-line px-4 py-2 text-xs font-bold text-ink">إلغاء</button>}
              <button disabled={!canEdit || !form.label.trim() || !form.path.trim()} onClick={savePage} className="flex items-center gap-2 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-40">
                <Save className="h-4 w-4" /> {editing ? 'حفظ التعديلات' : 'إنشاء الصفحة'}
              </button>
            </div>
          </section>
        </div>
      )}
    </div>
  );
};

export default UnifiedCustomizationPage;
