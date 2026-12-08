import React, { useMemo, useEffect, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { Boxes, Plus, Calendar, User, DollarSign, Search, Loader2, X, Wallet, TrendingUp, CheckCircle2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ProjectService, Project, ProjectStatus } from '../../../services/domains/projects/ProjectService';
import { createRoutedProjectService } from '../../../services/domains/projects/projectsLanOps';
import { CustomerService } from '../../../services/domains/customers/CustomerService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import type { Customer } from '../../../types';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { OperationalFieldsFilter, matchesOperationalFieldFilters, type OperationalFieldFilters } from '../../../components/products/OperationalFieldsFilter';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { OperationalFieldsRecordEditor } from '../../../components/products/OperationalFieldsRecordEditor';

import { useToast } from '../../../components/ui/Toast';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { useActivityPageCopy, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
const STATUS: Record<ProjectStatus, { label: string; color: string; bg: string }> = {
  PLANNED:   { label: 'قيد التخطيط', color: 'text-warning',   bg: 'bg-warning-soft border-warning-border' },
  ACTIVE:    { label: 'جاري التنفيذ', color: 'text-primary',    bg: 'bg-accent-soft border-accent-border' },
  ON_HOLD:   { label: 'متوقف',        color: 'text-warning', bg: 'bg-warning-soft border-warning-border' },
  COMPLETED: { label: 'مكتمل',        color: 'text-success', bg: 'bg-success-soft border-success-border' },
  CANCELLED: { label: 'ملغي',         color: 'text-danger',   bg: 'bg-danger-soft border-danger-border' },
};

const fmt = (n: number) => new Intl.NumberFormat('ar-EG').format(Math.round(n)) + ' ج';

export const ProjectsPage: React.FC = () => {
  const pageCopy = useActivityPageCopy('projects');
  const newProjectLabel = useBusinessTerm('actions.newProject');
  const toast = useToast();
  const service = new ProjectService();
  const routed = useMemo(() => createRoutedProjectService(), []);
  const fieldService = new OperationalFieldService();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const companyFilter = searchParams.get('company') || '';
  const siteFilter = searchParams.get('site') || '';
  const user = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(user, 'ui.projects.list.create');

  const [projects, setProjects] = useState<Project[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [fields, setFields] = useState<OperationalFieldDefinition[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [valuesByProject, setValuesByProject] = useState<Record<string, Record<string, string>>>({});
  const [fieldFilters, setFieldFilters] = useState<OperationalFieldFilters>({});
  const [form, setForm] = useState({
    name: '', customerId: '', projectType: 'BUILDING', contractorName: '',
    engineerName: '', city: '', startDate: '', expectedEndDate: '', contractValue: '', notes: '',
  });

  const load = () => {
    setLoading(true);
    try {
      const currentProjects = service.getProjects(search);
      setProjects(currentProjects);
      setFields(fieldService.getDefinitions('projects'));
      const valueMap = fieldService.getRecordValuesForRecords('projects', currentProjects.map((project) => project.id));
      setValuesByProject(valueMap);
      setCustomers(new CustomerService().getAllCustomers());
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل المشاريع.');
    } finally {
      setLoading(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, []);

  const filtered = projects.filter((project) =>
    (statusFilter === 'ALL' || project.status === statusFilter)
    && (!companyFilter || project.companyId === companyFilter)
    && (!siteFilter || project.siteId === siteFilter)
    && matchesOperationalFieldFilters(project.id, valuesByProject, fieldFilters),
  );
  const active = projects.filter((p) => p.status === 'ACTIVE').length;
  const totalValue = projects.reduce((s, p) => s + (p.contractValue || 0), 0);
  const totalSold = projects.reduce((s, p) => s + (p.totalSold || 0), 0);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      fieldService.validateRecordValues('projects', values, 'create');
      const project = await routed.createProject({
        name: form.name,
        customerId: form.customerId,
        projectType: form.projectType as any,
        contractorName: form.contractorName || undefined,
        engineerName: form.engineerName || undefined,
        city: form.city || undefined,
        startDate: form.startDate || undefined,
        expectedEndDate: form.expectedEndDate || undefined,
        contractValue: Number(form.contractValue) || 0,
        notes: form.notes || undefined,
      });
      await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['projects', project.id, values, 'create']);
      setValues({});
      setModalOpen(false);
      setForm({ name: '', customerId: '', projectType: 'BUILDING', contractorName: '', engineerName: '', city: '', startDate: '', expectedEndDate: '', contractValue: '', notes: '' });
      navigate(`/projects/${project.id}`);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إنشاء المشروع.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<Boxes className="w-5 h-5" />}
          title={
            <span className="flex items-center gap-2">
              {pageCopy?.title || 'مشاريع المقاولين والعملاء'}
              <span className="text-xs bg-accent-soft text-primary px-2 py-0.5 rounded-full font-bold border border-accent-border">{projects.length}</span>
            </span>
          }
          actions={canCreate && (
            <ActivityGate element="new-project"><button onClick={() => setModalOpen(true)} className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-sm font-semibold transition self-start sm:self-auto">
              <Plus className="w-4 h-4" /> {newProjectLabel}
            </button></ActivityGate>
          )}
        />
      </div>

      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { label: 'إجمالي المشاريع', value: String(projects.length), icon: Boxes, color: 'text-primary bg-accent-soft' },
          { label: 'مشاريع جارية', value: String(active), icon: Calendar, color: 'text-primary bg-accent-soft' },
          { label: 'قيمة العقود', value: fmt(totalValue), icon: Wallet, color: 'text-success bg-success-soft' },
          { label: 'إجمالي المبيعات', value: fmt(totalSold), icon: TrendingUp, color: 'text-warning bg-warning-soft' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-surface rounded-xl border border-line p-4 flex items-center gap-3">
              <div className={`w-10 h-10 rounded-xl ${card.color} flex items-center justify-center`}><Icon className="w-5 h-5" /></div>
              <div>
                <p className="text-[10px] text-muted font-bold">{card.label}</p>
                <p className="text-sm font-black text-ink">{card.value}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-4 pb-3 flex flex-col md:flex-row gap-3">
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="relative flex-1">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث بالاسم، الكود أو العميل ثم اضغط إدخال..." className="w-full pl-4 pr-10 py-2.5 bg-surface border border-line rounded-xl text-sm focus:outline-none focus:border-primary" />
        </form>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-4 py-2.5 bg-surface border border-line rounded-xl text-sm font-bold text-ink focus:outline-none focus:border-primary min-w-[160px]">
          <option value="ALL">جميع الحالات</option>
          {Object.entries(STATUS).map(([key, st]) => <option key={key} value={key}>{st.label}</option>)}
        </select>
      </div>
      {(companyFilter || siteFilter) && (
        <div className="px-4 pb-3 flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent-border bg-accent-soft px-2.5 py-1 text-[11px] font-bold text-primary">
            مفلترة حسب نطاق الشركة/الموقع
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams);
                next.delete('company');
                next.delete('site');
                setSearchParams(next, { replace: true });
              }}
              className="text-primary hover:text-danger"
              title="إزالة الفلتر"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        </div>
      )}
      <div className="px-4 pb-3 bg-surface border-b border-line">
        <OperationalFieldsFilter fields={fields} values={fieldFilters} onChange={setFieldFilters} />
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-4">
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-primary" /></div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {filtered.map((project) => {
              const st = STATUS[project.status];
              return (
                <div key={project.id} onClick={() => navigate(`/projects/${project.id}`)} className="bg-surface rounded-xl border border-line hover:border-line-strong p-5 cursor-pointer transition-all hover:shadow-lg group">
                  <div className="flex items-start justify-between gap-2 mb-1">
                    <h3 className="font-bold text-ink text-sm leading-snug group-hover:text-primary transition">{project.name}</h3>
                    <span className={`text-[10px] px-2 py-1 rounded-lg font-bold whitespace-nowrap border ${st.bg} ${st.color}`}>{st.label}</span>
                  </div>
                  <OperationalFieldsSummary fields={fields} values={valuesByProject[project.id] || {}} />
                  <OperationalFieldsRecordEditor
                    recordLabel={project.name}
                    fields={fields}
                    initialValues={valuesByProject[project.id] || {}}
                    canEdit={PermissionService.can(user, 'ui.projects.list.update')}
                    onSave={async (next) => {
                      await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['projects', project.id, next, 'update']);
                      setValuesByProject((previous) => ({ ...previous, [project.id]: next }));
                    }}
                  />
                  <p className="text-[10px] font-mono text-muted mb-3">{project.code}</p>
                  <div className="space-y-2 text-xs text-muted">
                    <div className="flex items-center gap-2"><User className="w-3.5 h-3.5" />{project.customerName}</div>
                    <div className="flex items-center gap-2"><DollarSign className="w-3.5 h-3.5" /><span className="text-primary font-bold">{fmt(project.contractValue)}</span></div>
                    <div className="flex items-center gap-2"><Calendar className="w-3.5 h-3.5" />{project.startDate || '—'}</div>
                    {project.unitsCount ? (
                      <div className="flex items-center gap-2"><CheckCircle2 className="w-3.5 h-3.5" />{project.deliveredUnits || 0} / {project.unitsCount} وحدة</div>
                    ) : null}
                  </div>
                  <div className="mt-4">
                    <div className="flex items-center justify-between text-[10px] text-muted mb-1.5">
                      <span>التقدم</span><span className="font-bold text-ink">{project.progress || 0}%</span>
                    </div>
                    <div className="h-1.5 bg-surface-sunken rounded-full overflow-hidden">
                      <div className={`h-full rounded-full transition-all ${project.progress === 100 ? 'bg-success' : 'bg-primary'}`} style={{ width: `${project.progress || 0}%` }} />
                    </div>
                  </div>
                </div>
              );
            })}
            {filtered.length === 0 && (
              <div className="col-span-full py-16 text-center text-muted border-2 border-dashed border-line rounded-2xl bg-surface">
                <Boxes className="w-12 h-12 text-muted mx-auto mb-3" />
                <p className="text-sm">لا توجد مشاريع مطابقة</p>
              </div>
            )}
          </div>
        )}
      </div>

      {modalOpen && (
        <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl border border-line shadow-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold text-ink">{newProjectLabel}</h3>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={handleCreate} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="col-span-2">
                  <label className="font-bold text-ink block mb-1">اسم المشروع *</label>
                  <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-semibold" />
                </div>
                <OperationalFieldsForm fields={fields} values={values} onChange={setValues} title="بيانات إضافية للمشروع" />
                <div>
                  <label className="font-bold text-ink block mb-1">العميل *</label>
                  <select required value={form.customerId} onChange={(e) => setForm({ ...form, customerId: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    <option value="">— اختر العميل —</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name} — {c.phone}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">نوع المشروع</label>
                  <select value={form.projectType} onChange={(e) => setForm({ ...form, projectType: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    <option value="BUILDING">عمارة</option>
                    <option value="VILLA">فيلا</option>
                    <option value="APARTMENT">شقة</option>
                    <option value="COMPOUND">كومباوند</option>
                    <option value="COMMERCIAL">تجاري</option>
                    <option value="OTHER">أخرى</option>
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">المقاول</label>
                  <input value={form.contractorName} onChange={(e) => setForm({ ...form, contractorName: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">المهندس المسؤول</label>
                  <input value={form.engineerName} onChange={(e) => setForm({ ...form, engineerName: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">المدينة</label>
                  <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">قيمة العقد (ج)</label>
                  <input type="number" min="0" step="0.01" value={form.contractValue} onChange={(e) => setForm({ ...form, contractValue: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">تاريخ البدء</label>
                  <input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">التسليم المتوقع</label>
                  <input type="date" value={form.expectedEndDate} onChange={(e) => setForm({ ...form, expectedEndDate: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                </div>
                <div className="col-span-2">
                  <label className="font-bold text-ink block mb-1">ملاحظات</label>
                  <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-3 border-t border-line">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">إلغاء</button>
                <button type="submit" disabled={saving} className="px-5 py-2 bg-primary hover:bg-primary disabled:opacity-60 text-white font-bold rounded-xl flex items-center gap-2">
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} إنشاء
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
