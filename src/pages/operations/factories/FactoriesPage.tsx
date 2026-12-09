import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { siteDomain } from '../../../services/domains/lan/routedDomains';
import { useSearchParams } from 'react-router-dom';
import {
  Building2,
  Clock3,
  Factory,
  GitBranch,
  Loader2,
  Network,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Search,
  Wallet,
} from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { SiteService, type OrgTreeCompany } from '../../../services/domains/organization/SiteService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { createRoutedEmployeeOrganizationService } from '../../../services/domains/hr/hrLanOps';
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import { createRoutedManufacturingService, type RoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { OperationsShiftService } from '../../../services/domains/operations/OperationsShiftService';
import type { OrgSite, OrgSiteInput } from '../../../types';
import { createRoutedOperationsShiftService } from '../../../services/domains/operations/operationsLanOps';

interface FactoryForm {
  name: string;
  code: string;
  companyId: string;
  branchId: string;
  city: string;
  address: string;
  phone: string;
  notes: string;
}

const emptyForm: FactoryForm = {
  name: '',
  code: '',
  companyId: '',
  branchId: '',
  city: '',
  address: '',
  phone: '',
  notes: '',
};

const inputClass =
  'w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary';

type SiteStats = { productionOrders: number; workCenters: number; warehouses: number; projects: number };
type SiteStructure = ReturnType<SiteService['getSiteStructure']>;

type ChildEntity = 'DEPARTMENT' | 'PRODUCTION_LINE' | 'COST_CENTER' | 'SHIFT';

const EMPTY_CHILD: Record<ChildEntity, { code: string; name: string; extra: string }> = {
  DEPARTMENT: { code: '', name: '', extra: '' },
  PRODUCTION_LINE: { code: '', name: '', extra: '' },
  COST_CENTER: { code: '', name: '', extra: '' },
  SHIFT: { code: '', name: '', extra: '08:00' },
};

const CHILD_LABELS: Record<ChildEntity, { title: string; button: string; icon: React.ReactNode }> = {
  DEPARTMENT: { title: 'إضافة قسم', button: 'إضافة القسم', icon: <GitBranch className="h-3.5 w-3.5" /> },
  PRODUCTION_LINE: { title: 'إضافة خط إنتاج', button: 'إضافة الخط', icon: <Factory className="h-3.5 w-3.5" /> },
  COST_CENTER: { title: 'إضافة مركز تكلفة', button: 'إضافة المركز', icon: <Wallet className="h-3.5 w-3.5" /> },
  SHIFT: { title: 'إضافة وردية', button: 'إضافة الوردية', icon: <Clock3 className="h-3.5 w-3.5" /> },
};

export const FactoriesPage: React.FC = () => {
  const siteService = useMemo(() => siteDomain.create(), []);
  const hrOrg = useMemo(() => createRoutedEmployeeOrganizationService(), []);
  const manufacturing = useMemo(() => createRoutedManufacturingService(), []);
  const shifts = useMemo(() => createRoutedOperationsShiftService(), []);
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(currentUser, 'ui.branches.sites.create');
  const canUpdate = PermissionService.can(currentUser, 'ui.branches.sites.update');

  const [searchParams] = useSearchParams();
  const [factories, setFactories] = useState<OrgSite[]>([]);
  const [stats, setStats] = useState<Record<string, SiteStats>>({});
  const [tree, setTree] = useState<OrgTreeCompany[]>([]);
  const [companyFilter, setCompanyFilter] = useState(() => searchParams.get('company') || '');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<OrgSite | null>(null);
  const [form, setForm] = useState<FactoryForm>(emptyForm);
  const [structureSite, setStructureSite] = useState<OrgSite | null>(null);
  const [structure, setStructure] = useState<SiteStructure | null>(null);
  const [structureLoading, setStructureLoading] = useState(false);
  const [treeView, setTreeView] = useState(false);
  const [childType, setChildType] = useState<ChildEntity | null>(null);
  const [childForm, setChildForm] = useState(EMPTY_CHILD.DEPARTMENT);
  const [childSaving, setChildSaving] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const list = siteService.getSites({
        siteType: 'PLANT',
        companyId: companyFilter || undefined,
        includeInactive: statusFilter !== 'ACTIVE',
      });
      setFactories(list);
      setStats(siteService.getSiteOperationalStats(list.map((s) => s.id)));
      setTree(siteService.getOrganizationTree());
    } catch (error) {
      toast.error('تعذر تحميل المصانع', error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [siteService, companyFilter, statusFilter, toast]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    const company = searchParams.get('company') || '';
    setCompanyFilter((prev) => (prev === company ? prev : company));
  }, [searchParams]);

  const companies = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of tree) map.set(c.id, c.name);
    for (const f of factories) if (!map.has(f.companyId)) map.set(f.companyId, f.companyName ?? f.companyId);
    return [...map.entries()].map(([id, name]) => ({ id, name }));
  }, [tree, factories]);

  const branchesOfCompany = useMemo(() => {
    const company = tree.find((c) => c.id === form.companyId);
    return company?.branches ?? [];
  }, [tree, form.companyId]);

  const filtered = useMemo(() => {
    const term = search.trim();
    return factories.filter((f) => {
      if (statusFilter === 'ACTIVE' && !f.isActive) return false;
      if (statusFilter === 'INACTIVE' && f.isActive) return false;
      if (!term) return true;
      return [f.name, f.code, f.city, f.companyName, f.branchName]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(term.toLowerCase()));
    });
  }, [factories, search, statusFilter]);

  const totals = useMemo(
    () => ({
      total: factories.length,
      active: factories.filter((f) => f.isActive).length,
      orders: Object.values(stats).reduce((sum, s) => sum + s.productionOrders, 0),
      warehouses: Object.values(stats).reduce((sum, s) => sum + s.warehouses, 0),
    }),
    [factories, stats]
  );

  const openCreate = () => {
    setEditing(null);
    setForm({ ...emptyForm, companyId: companyFilter || '' });
    setModalOpen(true);
  };

  const openEdit = (factory: OrgSite) => {
    setEditing(factory);
    setForm({
      name: factory.name,
      code: factory.code ?? '',
      companyId: factory.companyId,
      branchId: factory.branchId ?? '',
      city: factory.city ?? '',
      address: factory.address ?? '',
      phone: factory.phone ?? '',
      notes: factory.notes ?? '',
    });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const input: OrgSiteInput = {
        name: form.name.trim(),
        code: form.code.trim() || undefined,
        companyId: form.companyId || undefined,
        branchId: form.branchId || null,
        siteType: 'PLANT',
        city: form.city.trim() || undefined,
        address: form.address.trim() || undefined,
        phone: form.phone.trim() || undefined,
        notes: form.notes.trim() || undefined,
      };
      if (editing) {
        await Promise.resolve(await siteService.updateSite(editing.id, input));
        toast.success('تم تحديث المصنع');
      } else {
        await Promise.resolve(await siteService.createSite(input));
        toast.success('تمت إضافة المصنع');
      }
      setModalOpen(false);
      load();
    } catch (error) {
      toast.error('تعذر حفظ المصنع', error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const openStructure = (factory: OrgSite) => {
    setStructureSite(factory);
    setStructure(null);
    setTreeView(false);
    setChildType(null);
    setStructureLoading(true);
    try {
      setStructure(siteService.getSiteStructure(factory.id));
    } catch (error) {
      toast.error('تعذر تحميل هيكل المصنع', error instanceof Error ? error.message : String(error));
    } finally {
      setStructureLoading(false);
    }
  };

  /** الأزرار الناقصة: إضافة قسم/خط إنتاج/مركز تكلفة/وردية داخل سياق المصنع.
   *  نمرّر branch_id الخاص بالمصنع حتى تبقى ملكية السجلات مرتبطة بالشركة/الفرع. */
  const saveChild = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!structureSite || !childType) return;
    setChildSaving(true);
    try {
      const branchId = structureSite.branchId || undefined;
      const siteId = structureSite.id;
      const name = childForm.name.trim();
      if (childType === 'DEPARTMENT') {
        await Promise.resolve(hrOrg.createDepartment({ name, code: childForm.code.trim() || undefined, branchId, siteId }));
        toast.success('تمت إضافة القسم');
      } else if (childType === 'PRODUCTION_LINE') {
        await Promise.resolve(await manufacturing.createProductionLine({ code: childForm.code.trim(), name, branchId }));
        toast.success('تمت إضافة خط الإنتاج');
      } else if (childType === 'COST_CENTER') {
        await Promise.resolve(hrOrg.createCostCenter({ code: childForm.code.trim(), name, branchId, siteId }));
        toast.success('تمت إضافة مركز التكلفة');
      } else {
        await Promise.resolve(await shifts.saveShiftDefinition({
          name,
          branchId,
          location: structureSite.name,
          startTime: childForm.extra || '08:00',
          endTime: '16:00',
        }));
        toast.success('تمت إضافة الوردية');
      }
      setChildType(null);
      setChildForm(EMPTY_CHILD[childType]);
      setStructure(siteService.getSiteStructure(structureSite.id));
      load();
    } catch (error) {
      toast.error('تعذر إضافة العنصر', error instanceof Error ? error.message : String(error));
    } finally {
      setChildSaving(false);
    }
  };

  const toggleActive = async (factory: OrgSite) => {
    try {
      await Promise.resolve(await siteService.setSiteActive(factory.id, !factory.isActive));
      toast.success(factory.isActive ? 'تم تعطيل المصنع' : 'تم تفعيل المصنع');
      load();
    } catch (error) {
      toast.error('تعذر تحديث حالة المصنع', error instanceof Error ? error.message : String(error));
    }
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Factory className="h-5 w-5" />}
        eyebrow="الهيكل التنظيمي"
        title="المصانع (PLANT Sites)"
        description="إدارة مصانع المجموعة — كل مصنع موقع إنتاج مرتبط بشركة وفرع، وتتبع له أوامر الإنتاج ومراكز العمل والمخازن والمشروعات."
        actions={
          <div className="flex items-center gap-2">
            {canCreate && (
              <Button variant="primary" size="sm" onClick={openCreate} leadingIcon={<Factory className="h-3.5 w-3.5" />}>
                إضافة مصنع
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={load} disabled={loading} leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}>
              تحديث
            </Button>
          </div>
        }
      />

      {/* Stats */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">إجمالي المصانع</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.total}</p>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">مصانع نشطة</p>
          <p className="mt-1 text-2xl font-black text-success">{totals.active}</p>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">أوامر إنتاج مرتبطة</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.orders}</p>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">مخازن تابعة</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.warehouses}</p>
        </div>
      </section>

      {/* Filters */}
      <section className="flex flex-wrap items-center gap-3 rounded-[2px] border border-line bg-surface p-3">
        <div className="relative min-w-[200px] flex-1">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو الكود أو المدينة..."
            className="w-full rounded-xl border border-line bg-surface py-2 pl-3 pr-9 text-sm text-ink outline-none focus:border-primary"
          />
        </div>
        <select value={companyFilter} onChange={(e) => setCompanyFilter(e.target.value)} className={`${inputClass} w-auto`}>
          <option value="">جميع الشركات</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <div className="flex items-center gap-1 rounded-[2px] border border-line bg-surface-muted p-0.5">
          {(['ACTIVE', 'ALL', 'INACTIVE'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setStatusFilter(s)}
              className={`rounded-[2px] px-2.5 py-1 text-xs font-bold transition ${
                statusFilter === s ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface'
              }`}
            >
              {s === 'ACTIVE' ? 'نشطة' : s === 'ALL' ? 'الكل' : 'معطلة'}
            </button>
          ))}
        </div>
      </section>

      {/* Table */}
      <section className="overflow-hidden rounded-[2px] border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">المصنع</th>
                <th className="px-3 py-2 font-bold">الشركة</th>
                <th className="px-3 py-2 font-bold">الفرع</th>
                <th className="px-3 py-2 font-bold">الموقع</th>
                <th className="px-3 py-2 font-bold">أوامر إنتاج</th>
                <th className="px-3 py-2 font-bold">مراكز عمل</th>
                <th className="px-3 py-2 font-bold">مخازن</th>
                <th className="px-3 py-2 font-bold">مشاريع</th>
                <th className="px-3 py-2 font-bold">الحالة</th>
                <th className="px-3 py-2 font-bold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-3 py-10 text-center text-muted">
                    <Loader2 className="mx-auto h-5 w-5 animate-spin" />
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-3 py-10 text-center text-muted">
                    لا توجد مصانع مطابقة.{canCreate ? ' اضغط "إضافة مصنع" للبدء.' : ''}
                  </td>
                </tr>
              ) : (
                filtered.map((f) => {
                  const s = stats[f.id] ?? { productionOrders: 0, workCenters: 0, warehouses: 0, projects: 0 };
                  return (
                    <tr key={f.id} className="hover:bg-surface-muted/50">
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-ink">{f.name}</div>
                        {f.code && <div className="font-mono text-[10px] text-muted">{f.code}</div>}
                      </td>
                      <td className="px-3 py-2.5 text-ink-secondary">{f.companyName ?? '—'}</td>
                      <td className="px-3 py-2.5 text-ink-secondary">{f.branchName ?? 'على مستوى الشركة'}</td>
                      <td className="px-3 py-2.5 text-ink-secondary">
                        {[f.city, f.address].filter(Boolean).join(' — ') || '—'}
                      </td>
                      <td className="px-3 py-2.5 font-semibold">{s.productionOrders}</td>
                      <td className="px-3 py-2.5 font-semibold">{s.workCenters}</td>
                      <td className="px-3 py-2.5 font-semibold">{s.warehouses}</td>
                      <td className="px-3 py-2.5 font-semibold">{s.projects}</td>
                      <td className="px-3 py-2.5">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${f.isActive ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                          {f.isActive ? 'نشط' : 'معطل'}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openStructure(f)}
                            className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary"
                            title="عرض الهيكل"
                          >
                            <Network className="h-3.5 w-3.5" />
                          </button>
                          {canUpdate && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEdit(f)}
                                className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary"
                                title="تعديل"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleActive(f)}
                                className={`rounded-lg p-1.5 hover:bg-surface-sunken ${f.isActive ? 'text-danger' : 'text-success'}`}
                                title={f.isActive ? 'تعطيل' : 'تفعيل'}
                              >
                                <Power className="h-3.5 w-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Create / Edit modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-surface p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-black">
                <Factory className="h-4 w-4 text-primary" />
                {editing ? 'تعديل مصنع' : 'إضافة مصنع'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg p-2 text-muted hover:bg-surface-sunken" aria-label="إغلاق">✕</button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">اسم المصنع *</span>
                <input required minLength={2} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} placeholder="مثال: مصنع العاشر" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الكود</span>
                <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className={inputClass} placeholder="تلقائي إذا تُرك فارغًا" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الشركة *</span>
                <select
                  required
                  value={form.companyId}
                  onChange={(e) => setForm({ ...form, companyId: e.target.value, branchId: '' })}
                  className={inputClass}
                >
                  <option value="">اختر الشركة</option>
                  {companies.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الفرع (اختياري)</span>
                <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className={inputClass} disabled={!form.companyId}>
                  <option value="">على مستوى الشركة</option>
                  {branchesOfCompany.map((b) => (
                    <option key={b.id} value={b.id}>{b.name}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">المدينة</span>
                <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الهاتف</span>
                <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={inputClass} />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-xs font-bold text-ink">العنوان</span>
                <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} className={inputClass} />
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-xs font-bold text-ink">ملاحظات</span>
                <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} rows={2} className={inputClass} />
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => setModalOpen(false)}>إلغاء</Button>
              <Button type="submit" variant="primary" size="sm" disabled={saving} leadingIcon={saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}>
                {editing ? 'حفظ التعديلات' : 'إضافة المصنع'}
              </Button>
            </div>
          </form>
        </div>
      )}
      {/* Structure modal */}
      {structureSite && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setStructureSite(null); }}>
          <div className="max-h-[90vh] w-full max-w-2xl space-y-4 overflow-y-auto rounded-2xl bg-surface p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="flex items-center gap-2 text-base font-black">
                  <Network className="h-4 w-4 text-primary" />
                  هيكل المصنع — {structureSite.name}
                </h2>
                <p className="mt-1 text-[11px] text-muted">
                  {structureSite.companyName ?? '—'} {structureSite.branchName ? `← ${structureSite.branchName}` : ''} ← {structureSite.name}
                  {structureSite.address ? ` — ${[structureSite.city, structureSite.address].filter(Boolean).join('، ')}` : ''}
                </p>
              </div>
              <button type="button" onClick={() => setStructureSite(null)} className="rounded-lg p-2 text-muted hover:bg-surface-sunken" aria-label="إغلاق">✕</button>
            </div>

            {/* أزرار الإضافة داخل سياق المصنع */}
            <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
              <span className="text-[11px] font-bold text-muted">إضافة سريعة:</span>
              {(Object.keys(CHILD_LABELS) as ChildEntity[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => { setChildType(key); setChildForm(EMPTY_CHILD[key]); }}
                  className="flex items-center gap-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-[11px] font-bold text-ink hover:border-primary hover:text-primary"
                >
                  {CHILD_LABELS[key].icon} {CHILD_LABELS[key].title}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setTreeView((v) => !v)}
                className="mr-auto flex items-center gap-1 rounded-lg border border-line bg-surface-muted px-2 py-1.5 text-[11px] font-bold text-ink hover:border-primary"
              >
                <GitBranch className="h-3.5 w-3.5" /> {treeView ? 'عرض القوائم' : 'عرض الشجرة'}
              </button>
            </div>

            {childType && (
              <form onSubmit={saveChild} className="space-y-2 rounded-xl border border-primary bg-primary-soft/40 p-3">
                <h3 className="flex items-center gap-1 text-xs font-black">
                  {CHILD_LABELS[childType].icon} {CHILD_LABELS[childType].title}
                  <span className="font-normal text-muted">— مرتبط بـ {structureSite.name}</span>
                </h3>
                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    required={childType !== 'SHIFT'}
                    placeholder={childType === 'SHIFT' ? 'اسم الوردية (مثال: صباحية)' : 'الرمز'}
                    value={childForm.code}
                    onChange={(e) => setChildForm({ ...childForm, code: e.target.value })}
                    className={inputClass}
                  />
                  <input
                    required
                    placeholder={childType === 'SHIFT' ? 'اسم الوردية' : 'الاسم'}
                    value={childForm.name}
                    onChange={(e) => setChildForm({ ...childForm, name: e.target.value })}
                    className={inputClass}
                  />
                  {childType === 'SHIFT' ? (
                    <input
                      type="time"
                      value={childForm.extra}
                      onChange={(e) => setChildForm({ ...childForm, extra: e.target.value })}
                      className={inputClass}
                    />
                  ) : (
                    <input
                      placeholder={childType === 'DEPARTMENT' ? 'الوصف (اختياري)' : 'وصف (اختياري)'}
                      value={childForm.extra}
                      onChange={(e) => setChildForm({ ...childForm, extra: e.target.value })}
                      className={inputClass}
                    />
                  )}
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" size="sm" onClick={() => setChildType(null)}>إلغاء</Button>
                  <Button type="submit" variant="primary" size="sm" disabled={childSaving} leadingIcon={childSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}>
                    {CHILD_LABELS[childType].button}
                  </Button>
                </div>
              </form>
            )}

            {structureLoading || !structure ? (
              <div className="py-10 text-center text-muted"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></div>
            ) : treeView ? (
              <div className="space-y-2">
                {tree.filter((c) => !structureSite.companyId || c.id === structureSite.companyId).map((company) => {
                  const branch = company.branches.find((b) => b.id === structureSite.branchId);
                  return (
                    <div key={company.id} className="rounded-xl border border-line bg-surface-muted/40 p-3">
                      <div className="flex items-center gap-2 font-black text-ink"><Building2 className="h-4 w-4 text-primary" /> {company.name}</div>
                      <div className="mr-5 border-r border-line pr-4 pt-2">
                        <div className="rounded-lg border border-line bg-surface px-3 py-2 text-xs font-bold text-ink">
                          <GitBranch className="ml-1 inline h-3.5 w-3.5 text-muted" /> {branch?.name ?? 'على مستوى الشركة'}
                          <div className="mr-5 mt-2 space-y-1 border-r border-line pr-3">
                            <div className="rounded-lg border border-primary bg-primary-soft/30 px-3 py-2 text-xs font-black text-ink">
                              <Factory className="ml-1 inline h-3.5 w-3.5 text-primary" /> {structureSite.name}
                              <div className="mr-4 mt-2 grid gap-1 border-r border-line pr-3 text-[11px] font-normal text-ink-secondary sm:grid-cols-2">
                                {([
                                  ['الأقسام والإدارات', structure.departments],
                                  ['خطوط الإنتاج', structure.productionLines],
                                  ['مراكز العمل', structure.workCenters],
                                  ['المخازن', structure.warehouses],
                                  ['مراكز التكلفة', structure.costCenters],
                                  ['الورديات', shifts.getShiftDefinitions(structureSite.branchId || undefined)],
                                ] as Array<[string, Array<{ id: string; name: string; code?: string | null } | any>]>).map(([title, items]) => (
                                  <div key={title} className="rounded-lg border border-line bg-surface px-2 py-1.5">
                                    <span className="font-bold text-ink">{title} ({items.length})</span>
                                    {items.length > 0 && (
                                      <ul className="mt-1 list-disc pr-4 text-muted">
                                        {items.map((item: any) => <li key={item.id}>{item.name}{item.code ? ` (${item.code})` : ''}</li>)}
                                      </ul>
                                    )}
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2">
                {([
                  { key: 'departments' as const, title: 'الأقسام والإدارات' },
                  { key: 'productionLines' as const, title: 'خطوط الإنتاج' },
                  { key: 'workCenters' as const, title: 'مراكز العمل' },
                  { key: 'warehouses' as const, title: 'المخازن' },
                  { key: 'costCenters' as const, title: 'مراكز التكلفة' },
                ]).map((section) => {
                  const items = structure[section.key];
                  return (
                    <section key={section.key} className="rounded-xl border border-line bg-surface-muted/40 p-3">
                      <h3 className="mb-2 text-xs font-black text-ink">
                        {section.title} <span className="text-muted">({items.length})</span>
                      </h3>
                      {items.length === 0 ? (
                        <p className="text-[11px] text-muted">لا توجد عناصر مرتبطة.</p>
                      ) : (
                        <ul className="space-y-1">
                          {items.map((item: any) => (
                            <li key={item.id} className="flex items-center justify-between rounded-lg bg-surface px-2 py-1.5 text-[11px]">
                              <span className="font-bold text-ink">{item.name}</span>
                              <span className="flex items-center gap-2 text-muted">
                                {item.code && <span className="font-mono text-[9px]">{item.code}</span>}
                                {item.managerName && <span>مدير: {item.managerName}</span>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
                <section className="rounded-xl border border-line bg-surface-muted/40 p-3">
                  <h3 className="mb-2 text-xs font-black text-ink">
                    الورديات <span className="text-muted">({shifts.getShiftDefinitions(structureSite.branchId || undefined).length})</span>
                  </h3>
                  <ul className="space-y-1">
                    {shifts.getShiftDefinitions(structureSite.branchId || undefined).map((s) => (
                      <li key={s.id} className="flex items-center justify-between rounded-lg bg-surface px-2 py-1.5 text-[11px]">
                        <span className="font-bold text-ink">{s.name}</span>
                        <span className="text-muted">{s.startTime} – {s.endTime}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default FactoriesPage;
