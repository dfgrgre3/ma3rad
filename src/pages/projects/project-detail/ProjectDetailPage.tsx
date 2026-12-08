import React, { useMemo, useEffect, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { DataTable } from '../../../components/ui/DataTable';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowRight, Boxes, Building2, Calendar, CheckCircle2, DollarSign, Loader2,
  MapPin, Package, Plus, Trash2, User, Wallet, Activity,
} from 'lucide-react';
import { ProjectService, Project, ProjectUnit, ProjectProduct, ProjectStatus } from '../../../services/domains/projects/ProjectService';
import { createRoutedProjectService } from '../../../services/domains/projects/projectsLanOps';
import { ProjectControlsPanel } from '../../../components/projects/ProjectControlsPanel';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import type { Product } from '../../../types';
import { useBusinessProfileMeta, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { OperationalFieldsRecordEditor } from '../../../components/products/OperationalFieldsRecordEditor';

import { useToast } from '../../../components/ui/Toast';
const STATUS: Record<ProjectStatus, { label: string; color: string }> = {
  PLANNED: { label: 'قيد التخطيط', color: 'text-warning bg-warning-soft border-warning-border' },
  ACTIVE: { label: 'جاري التنفيذ', color: 'text-primary bg-accent-soft border-accent-border' },
  ON_HOLD: { label: 'متوقف', color: 'text-warning bg-warning-soft border-warning-border' },
  COMPLETED: { label: 'مكتمل', color: 'text-success bg-success-soft border-success-border' },
  CANCELLED: { label: 'ملغي', color: 'text-danger bg-danger-soft border-danger-border' },
};

const UNIT_TYPES: Record<string, string> = {
  BUILDING: 'عمارة', FLOOR: 'طابق', APARTMENT: 'شقة', ROOM: 'غرفة',
};

const fmt = (n: number) => new Intl.NumberFormat('ar-EG').format(Math.round(n)) + ' ج';

export const ProjectDetailPage: React.FC = () => {
  const toast = useToast();
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const projectsLabel = useBusinessTerm('entities.projects.plural');
  const { label: businessProfileLabel } = useBusinessProfileMeta();
  const service = new ProjectService();
  const routed = useMemo(() => createRoutedProjectService(), []);
  const fieldService = new OperationalFieldService();
  const user = AuthService.getCurrentUser();
  const canUpdate = PermissionService.can(user, 'ui.projects.detail.update');
  const canApprove = PermissionService.can(user, 'ui.projects.detail.approve');

  const [project, setProject] = useState<Project | null>(null);
  const [units, setUnits] = useState<ProjectUnit[]>([]);
  const [products, setProducts] = useState<ProjectProduct[]>([]);
  const [catalog, setCatalog] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<'units' | 'products' | 'controls' | 'info'>('units');

  const [unitForm, setUnitForm] = useState({ name: '', unitType: 'APARTMENT', areaM2: '', parentId: '' });
  const [productForm, setProductForm] = useState({ productId: '', unitId: '', plannedQuantityM2: '', agreedPriceM2: '' });
  const [saving, setSaving] = useState(false);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});

  const load = () => {
    setLoading(true);
    try {
      const p = service.getProjectById(id);
      if (!p) { setError('المشروع غير موجود.'); return; }
      setProject(p);
      setOperationalFields(fieldService.getDefinitions('projects'));
      setOperationalFieldValues(fieldService.getRecordValues('projects', id));
      setUnits(service.getUnits(id));
      setProducts(service.getProjectProducts(id));
      setCatalog(new ProductService().getAllProducts());
      setError(null);
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل بيانات المشروع.');
    } finally {
      setLoading(false);
    }
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [id]);

  const changeStatus = async (status: ProjectStatus) => {
    try { await routed.updateProject(id, { status }); load(); } catch (e: any) { toast.warning(e?.message); }
  };

  const addUnit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await routed.createUnit({
        projectId: id,
        name: unitForm.name,
        unitType: unitForm.unitType as any,
        areaM2: Number(unitForm.areaM2) || 0,
        parentId: unitForm.parentId || undefined,
      });
      setUnitForm({ name: '', unitType: 'APARTMENT', areaM2: '', parentId: '' });
      load();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إضافة الوحدة.');
    } finally {
      setSaving(false);
    }
  };

  const setUnitStatus = async (unit: ProjectUnit, status: ProjectUnit['status']) => {
    try { await routed.updateUnit(unit.id, { status }); load(); } catch (e: any) { toast.warning(e?.message); }
  };

  const removeUnit = async (unit: ProjectUnit) => {
    if (!confirm(`حذف الوحدة "${unit.name}"؟`)) return;
    try { await routed.deleteUnit(unit.id); load(); } catch (e: any) { toast.warning(e?.message); }
  };

  const addProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.productId) { toast.warning('اختر المنتج.'); return; }
    setSaving(true);
    try {
      await routed.addProjectProduct({
        projectId: id,
        productId: productForm.productId,
        unitId: productForm.unitId || undefined,
        plannedQuantityM2: Number(productForm.plannedQuantityM2) || 0,
        agreedPriceM2: Number(productForm.agreedPriceM2) || 0,
      });
      setProductForm({ productId: '', unitId: '', plannedQuantityM2: '', agreedPriceM2: '' });
      load();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إضافة البند.');
    } finally {
      setSaving(false);
    }
  };

  const removeProduct = async (item: ProjectProduct) => {
    if (!confirm(`حذف البند "${item.productName}"؟`)) return;
    try { await routed.deleteProjectProduct(item.id); load(); } catch (e: any) { toast.warning(e?.message); }
  };

  if (loading) {
    return <div className="h-full flex items-center justify-center bg-surface-muted"><Loader2 className="w-7 h-7 animate-spin text-primary" /></div>;
  }

  if (error || !project) {
    return (
      <div className="h-full flex flex-col items-center justify-center gap-3 bg-surface-muted">
        <Boxes className="w-12 h-12 text-muted" />
        <p className="text-sm text-ink-secondary">{error || 'المشروع غير موجود.'}</p>
        <button onClick={() => navigate('/projects')} className="px-4 py-2 bg-primary text-white rounded-xl text-sm font-bold">العودة للمشاريع</button>
      </div>
    );
  }

  const st = STATUS[project.status];
  const plannedTotal = products.reduce((s, p) => s + p.plannedQuantityM2 * p.agreedPriceM2, 0);
  const deliveredTotal = products.reduce((s, p) => s + p.deliveredQuantityM2 * p.agreedPriceM2, 0);

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface border-b border-line px-6 py-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={() => navigate('/projects')} className="p-2 rounded-lg text-muted hover:bg-surface-sunken transition shrink-0" title="رجوع">
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="w-11 h-11 rounded-xl bg-accent-soft border border-accent-border flex items-center justify-center shrink-0">
              <Building2 className="w-5 h-5 text-primary" />
            </div>
            <div className="min-w-0">
              <h1 className="text-base font-black text-ink truncate">{project.name}</h1>
              <div className="mt-1 text-[11px] font-bold text-primary">{projectsLabel} · {businessProfileLabel}</div>
              <p className="text-xs text-muted font-mono">{project.code} • {project.customerName}</p>
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <span className={`text-[11px] px-3 py-1.5 rounded-lg font-bold border ${st.color}`}>{st.label}</span>
            {canUpdate && (
              <select value={project.status} onChange={(e) => changeStatus(e.target.value as ProjectStatus)} className="px-3 py-1.5 text-xs font-bold bg-surface border border-line rounded-lg focus:outline-none focus:border-primary">
                {Object.entries(STATUS).map(([key, s]) => <option key={key} value={key}>{s.label}</option>)}
              </select>
            )}
          </div>
        </div>
      </div>

      <div className="p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        {[
          { label: 'قيمة العقد', value: fmt(project.contractValue), icon: Wallet, color: 'text-success bg-success-soft' },
          { label: 'إجمالي المبيعات', value: fmt(project.totalSold), icon: DollarSign, color: 'text-primary bg-accent-soft' },
          { label: 'المسدد', value: fmt(project.totalPaid), icon: CheckCircle2, color: 'text-success bg-success-soft' },
          { label: 'المتبقي', value: fmt(project.outstandingAmount), icon: Activity, color: 'text-danger bg-danger-soft' },
          { label: 'التقدم', value: `${project.progress || 0}%`, icon: Boxes, color: 'text-primary bg-accent-soft' },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="bg-surface rounded-xl border border-line p-3.5 flex items-center gap-2.5">
              <div className={`w-9 h-9 rounded-lg ${card.color} flex items-center justify-center shrink-0`}><Icon className="w-4 h-4" /></div>
              <div className="min-w-0">
                <p className="text-[10px] text-muted font-bold">{card.label}</p>
                <p className="text-sm font-black text-ink truncate">{card.value}</p>
              </div>
            </div>
          );
        })}
      </div>

      <div className="px-4">
        <div className="bg-surface rounded-xl border border-line p-3">
          <div className="flex items-center justify-between text-[10px] text-muted mb-1.5">
            <span>نسبة الإنجاز (الوحدات المسلّمة)</span>
            <span className="font-bold text-ink">{project.progress || 0}%</span>
          </div>
          <div className="h-2 bg-surface-sunken rounded-full overflow-hidden">
            <div className={`h-full rounded-full transition-all ${(project.progress || 0) === 100 ? 'bg-success' : 'bg-primary'}`} style={{ width: `${project.progress || 0}%` }} />
          </div>
        </div>
      </div>

      <div className="px-4 mt-3 flex gap-1 border-b border-line">
        {[
          { key: 'units', label: `الوحدات (${units.length})` },
          { key: 'products', label: `بنود المنتجات (${products.length})` },
          { key: 'controls', label: 'المتابعة والميزانية' },
          { key: 'info', label: 'بيانات المشروع' },
        ].map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key as any)}
            className={`px-4 py-2 text-xs font-bold rounded-t-lg transition ${tab === t.key ? 'bg-surface border border-line border-b-white text-primary -mb-px' : 'text-muted hover:text-ink'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'units' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-surface rounded-xl border border-line overflow-hidden">
              <DataTable
              ariaLabel="وحدات المشروع"
              rows={units}
              rowKey={(u) => u.id}
              dense
              tableClassName="text-xs"
              columns={[
                {
                  key: 'name', header: 'الوحدة',
                  render: (u) => (
                    <span className="font-bold text-ink">
                      {u.name}
                      {u.parentId && <span className="text-[10px] text-muted"> (تابعة)</span>}
                    </span>
                  ),
                },
                { key: 'type', header: 'النوع', render: (u) => <span className="text-muted">{UNIT_TYPES[u.unitType]}</span> },
                { key: 'area', header: 'المساحة', render: (u) => <span className="font-mono text-ink-secondary">{u.areaM2} م²</span> },
                {
                  key: 'status', header: 'الحالة',
                  render: (u) => canUpdate ? (
                    <select value={u.status} onChange={(e) => setUnitStatus(u, e.target.value as any)} className={`text-[10px] font-bold px-2 py-1 rounded-lg border focus:outline-none ${u.status === 'DELIVERED' ? 'bg-success-soft text-success border-success-border' : u.status === 'IN_PROGRESS' ? 'bg-accent-soft text-primary border-accent-border' : 'bg-surface-muted text-ink-secondary border-line'}`}>
                      <option value="PENDING">بالانتظار</option>
                      <option value="IN_PROGRESS">جاري</option>
                      <option value="DELIVERED">تم التسليم</option>
                    </select>
                  ) : (
                    <span className="text-[10px] font-bold">{u.status}</span>
                  ),
                },
                {
                  key: 'actions', header: '',
                  render: (u) => canUpdate ? (
                    <button onClick={() => removeUnit(u)} className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-soft transition" title="حذف">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : null,
                },
              ]}
              emptyTitle="لا توجد وحدات مسجلة بعد"
            />
            </div>

            {canUpdate && (
              <form onSubmit={addUnit} className="bg-surface rounded-xl border border-line p-4 space-y-3 text-xs h-fit">
                <h3 className="font-black text-ink flex items-center gap-1.5"><Plus className="w-4 h-4 text-primary" /> إضافة وحدة</h3>
                <div>
                  <label className="font-bold text-ink block mb-1">الاسم *</label>
                  <input required value={unitForm.name} onChange={(e) => setUnitForm({ ...unitForm, name: e.target.value })} placeholder="مثال: شقة 101" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="font-bold text-ink block mb-1">النوع</label>
                    <select value={unitForm.unitType} onChange={(e) => setUnitForm({ ...unitForm, unitType: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                      {Object.entries(UNIT_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="font-bold text-ink block mb-1">المساحة (م²)</label>
                    <input type="number" min="0" step="0.01" value={unitForm.areaM2} onChange={(e) => setUnitForm({ ...unitForm, areaM2: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                  </div>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">تابعة لـ</label>
                  <select value={unitForm.parentId} onChange={(e) => setUnitForm({ ...unitForm, parentId: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    <option value="">بدون (مستوى أول)</option>
                    {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
                <button type="submit" disabled={saving} className="w-full py-2 bg-primary hover:bg-primary disabled:opacity-60 text-white font-bold rounded-xl flex items-center justify-center gap-2">
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} إضافة
                </button>
              </form>
            )}
          </div>
        )}

        {tab === 'products' && (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            <div className="lg:col-span-2 bg-surface rounded-xl border border-line overflow-hidden">
              <DataTable
              ariaLabel="منتجات المشروع"
              rows={products}
              rowKey={(p) => p.id}
              dense
              tableClassName="text-xs"
              columns={[
                { key: 'product', header: 'المنتج', render: (p) => <span className="font-bold text-ink">{p.productName}</span> },
                { key: 'unit', header: 'الوحدة', render: (p) => <span className="text-muted">{p.unitName || '—'}</span> },
                { key: 'planned', header: 'المخطط (م²)', render: (p) => <span className="font-mono">{p.plannedQuantityM2}</span> },
                {
                  key: 'delivered', header: 'المسلّم (م²)',
                  render: (p) => canUpdate ? (
                    <input
                      type="number" min="0" step="0.01" defaultValue={p.deliveredQuantityM2}
                      onBlur={async (e) => {
                        const v = Number(e.target.value);
                        if (v !== p.deliveredQuantityM2) {
                          try { await routed.updateProjectProduct(p.id, { deliveredQuantityM2: v }); load(); } catch (err: any) { toast.error(err?.message); }
                        }
                      }}
                      className="w-20 px-2 py-1 bg-surface border border-line rounded-lg font-mono"
                    />
                  ) : p.deliveredQuantityM2,
                },
                { key: 'price', header: 'السعر/م²', render: (p) => <span className="font-mono">{fmt(p.agreedPriceM2)}</span> },
                { key: 'total', header: 'الإجمالي', render: (p) => <span className="font-bold text-primary">{fmt(p.plannedQuantityM2 * p.agreedPriceM2)}</span> },
                {
                  key: 'actions', header: '',
                  render: (p) => canUpdate ? (
                    <button onClick={() => removeProduct(p)} className="p-1.5 rounded-lg text-muted hover:text-danger hover:bg-danger-soft transition" title="حذف">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  ) : null,
                },
              ]}
              emptyTitle="لا توجد بنود منتجات"
            />
            {products.length > 0 && (
              <div className="bg-surface-muted border-t border-line px-3 py-2 text-xs flex items-center justify-between">
                <span className="font-bold text-ink-secondary">الإجمالي المخطط / المسلّم</span>
                <span className="flex gap-6">
                  <span className="font-black text-ink">{fmt(plannedTotal)}</span>
                  <span className="font-bold text-success">{fmt(deliveredTotal)}</span>
                </span>
              </div>
            )}
            </div>

            {canUpdate && (
              <form onSubmit={addProduct} className="bg-surface rounded-xl border border-line p-4 space-y-3 text-xs h-fit">
                <h3 className="font-black text-ink flex items-center gap-1.5"><Package className="w-4 h-4 text-primary" /> إضافة بند منتج</h3>
                <div>
                  <label className="font-bold text-ink block mb-1">المنتج *</label>
                  <ProductPicker
                    required
                    value={productForm.productId}
                    selectedLabel={catalog.find((product) => product.id === productForm.productId)?.name}
                    placeholder="— اختر المنتج —"
                    ariaLabel="استعراض أصناف المشروع"
                    onChange={(productId) => setProductForm({ ...productForm, productId })}
                  />
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">الوحدة</label>
                  <select value={productForm.unitId} onChange={(e) => setProductForm({ ...productForm, unitId: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    <option value="">بدون تحديد</option>
                    {units.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="font-bold text-ink block mb-1">الكمية (م²) *</label>
                    <input type="number" required min="0.01" step="0.01" value={productForm.plannedQuantityM2} onChange={(e) => setProductForm({ ...productForm, plannedQuantityM2: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                  </div>
                  <div>
                    <label className="font-bold text-ink block mb-1">السعر/م²</label>
                    <input type="number" min="0" step="0.01" value={productForm.agreedPriceM2} onChange={(e) => setProductForm({ ...productForm, agreedPriceM2: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" />
                  </div>
                </div>
                <button type="submit" disabled={saving} className="w-full py-2 bg-primary hover:bg-primary disabled:opacity-60 text-white font-bold rounded-xl flex items-center justify-center gap-2">
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} إضافة
                </button>
              </form>
            )}
          </div>
        )}

        {tab === 'controls' && (
          <ProjectControlsPanel projectId={id} canUpdate={canUpdate} canApprove={canApprove} />
        )}

        {tab === 'info' && (
          <div className="space-y-4">
          <div className="bg-surface rounded-xl border border-line p-5 grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-4 text-sm">
            {[
              { label: 'كود المشروع', value: project.code, icon: Boxes },
              { label: 'العميل', value: project.customerName || '—', icon: User },
              { label: 'هاتف العميل', value: project.customerPhone || '—', icon: User },
              { label: 'نوع المشروع', value: project.projectType, icon: Building2 },
              { label: 'المقاول', value: project.contractorName || '—', icon: User },
              { label: 'هاتف المقاول', value: project.contractorPhone || '—', icon: User },
              { label: 'المهندس', value: project.engineerName || '—', icon: User },
              { label: 'هاتف المهندس', value: project.engineerPhone || '—', icon: User },
              { label: 'العنوان', value: project.address || '—', icon: MapPin },
              { label: 'المدينة', value: project.city || '—', icon: MapPin },
              { label: 'تاريخ البدء', value: project.startDate || '—', icon: Calendar },
              { label: 'التسليم المتوقع', value: project.expectedEndDate || '—', icon: Calendar },
              { label: 'تاريخ التسليم الفعلي', value: project.actualEndDate || '—', icon: Calendar },
              { label: 'ملاحظات', value: project.notes || '—', icon: Activity },
            ].map((row) => {
              const Icon = row.icon;
              return (
                <div key={row.label} className="flex items-start gap-3 border-b border-line pb-3">
                  <Icon className="w-4 h-4 text-muted mt-0.5 shrink-0" />
                  <div>
                    <p className="text-[10px] text-muted font-bold">{row.label}</p>
                    <p className="text-sm font-semibold text-ink">{row.value}</p>
                  </div>
                </div>
              );
            })}
          </div>
          <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
          <OperationalFieldsRecordEditor
            recordLabel={project.name}
            fields={operationalFields}
            initialValues={operationalFieldValues}
            canEdit={canUpdate}
            onSave={async (values) => {
              await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['projects', id, values, 'update']);
              setOperationalFieldValues(values);
            }}
          />
          </div>
        )}
      </div>
    </div>
  );
};
