import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { Ruler, Plus, Pencil, Power, Trash2, RefreshCw, Search, Link2, Calculator, Loader2, Star } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { UnitsService, UNIT_DIMENSIONS, type UnitConversionResult, type UnitDimension, type UnitOfMeasure, type UnitInput } from '../../../services/domains/products/UnitsService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';

interface UnitForm {
  code: string;
  nameAr: string;
  nameEn: string;
  dimension: UnitDimension;
  isBase: boolean;
  factorToBase: string;
  isActive: boolean;
  notes: string;
}

const emptyForm: UnitForm = {
  code: '',
  nameAr: '',
  nameEn: '',
  dimension: 'COUNT',
  isBase: false,
  factorToBase: '1',
  isActive: true,
  notes: '',
};

const inputClass =
  'w-full rounded-xl border border-line bg-surface px-3 py-2.5 text-sm text-ink outline-none transition focus:border-primary focus:ring-2 focus:ring-primary';

const DIMENSION_OPTIONS: Array<{ value: UnitDimension; label: string }> = [
  { value: 'WEIGHT', label: 'الوزن' },
  { value: 'LENGTH', label: 'الطول' },
  { value: 'AREA', label: 'المساحة' },
  { value: 'VOLUME', label: 'الحجم/السعة' },
  { value: 'COUNT', label: 'العدد/القطع' },
  { value: 'OTHER', label: 'أخرى' },
];

export const UnitsPage: React.FC = () => {
  const service = useMemo(() => new UnitsService(), []);
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canManage = PermissionService.can(currentUser, 'products.update');

  const [units, setUnits] = useState<UnitOfMeasure[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [dimensionFilter, setDimensionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [tab, setTab] = useState<'units' | 'review'>('units');

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<UnitOfMeasure | null>(null);
  const [linkMode, setLinkMode] = useState(false);
  const [form, setForm] = useState<UnitForm>(emptyForm);
  const [saving, setSaving] = useState(false);

  // مراجعة التحويلات
  const [reviewFrom, setReviewFrom] = useState('');
  const [reviewTo, setReviewTo] = useState('');
  const [reviewQty, setReviewQty] = useState('1');
  const [reviewResult, setReviewResult] = useState<UnitConversionResult | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setUnits(service.getUnits());
    } catch (error) {
      toast.error('تعذر تحميل الوحدات', error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [service, toast]);

  useEffect(() => { load(); }, [load]);

  const review = useMemo(() => service.getConversionReview(), [service, units]);

  const filtered = useMemo(() => {
    const term = search.trim().toLowerCase();
    return units.filter((u) => {
      if (statusFilter === 'ACTIVE' && !u.isActive) return false;
      if (statusFilter === 'INACTIVE' && u.isActive) return false;
      if (dimensionFilter && u.dimension !== dimensionFilter) return false;
      if (!term) return true;
      return [u.code, u.nameAr, u.nameEn, u.notes].filter(Boolean).some((v) => String(v).toLowerCase().includes(term));
    });
  }, [units, search, dimensionFilter, statusFilter]);

  const totals = useMemo(
    () => ({
      total: units.length,
      active: units.filter((u) => u.isActive).length,
      dimensions: new Set(units.filter((u) => u.isActive).map((u) => u.dimension)).size,
      bases: units.filter((u) => u.isBase && u.isActive).length,
    }),
    [units]
  );

  const baseUnits = useMemo(
    () => units.filter((u) => u.isActive && u.dimension === form.dimension),
    [units, form.dimension]
  );

  const openCreate = (asLink = false) => {
    setEditing(null);
    setLinkMode(asLink);
    setForm({ ...emptyForm, dimension: 'COUNT' });
    setModalOpen(true);
  };

  const openEdit = (unit: UnitOfMeasure, asLink = false) => {
    setEditing(unit);
    setLinkMode(asLink);
    setForm({
      code: unit.code,
      nameAr: unit.nameAr,
      nameEn: unit.nameEn,
      dimension: unit.dimension,
      isBase: unit.isBase,
      factorToBase: String(unit.factorToBase),
      isActive: unit.isActive,
      notes: unit.notes ?? '',
    });
    setModalOpen(true);
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      const input: UnitInput = {
        code: form.code,
        nameAr: form.nameAr,
        nameEn: form.nameEn || undefined,
        dimension: form.dimension,
        isBase: form.isBase,
        factorToBase: Number(form.factorToBase),
        isActive: form.isActive,
        notes: form.notes || undefined,
      };
      if (editing) {
        await routeCall('units.updateUnit', service, 'updateUnit', [editing.id, input]);
        toast.success('تم تحديث الوحدة');
      } else {
        await routeCall('units.createUnit', service, 'createUnit', [input]);
        toast.success('تمت إضافة الوحدة');
      }
      setModalOpen(false);
      load();
    } catch (error) {
      toast.error('تعذر حفظ الوحدة', error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (unit: UnitOfMeasure) => {
    try {
      await routeCall('units.setActive', service, 'setActive', [unit.id, !unit.isActive]);
      toast.success(unit.isActive ? 'تم تعطيل الوحدة' : 'تم تفعيل الوحدة');
      load();
    } catch (error) {
      toast.error('تعذر تحديث الحالة', error instanceof Error ? error.message : String(error));
    }
  };

  const remove = async (unit: UnitOfMeasure) => {
    if (!window.confirm(`حذف الوحدة «${unit.nameAr}» (${unit.code})؟`)) return;
    try {
      await routeCall('units.deleteUnit', service, 'deleteUnit', [unit.id]);
      toast.success('تم حذف الوحدة');
      load();
    } catch (error) {
      toast.error('تعذر حذف الوحدة', error instanceof Error ? error.message : String(error));
    }
  };

  const runConversion = () => {
    try {
      const result = service.convert(Number(reviewQty), reviewFrom, reviewTo);
      setReviewResult(result);
    } catch (error) {
      setReviewResult(null);
      toast.error('تعذر التحويل', error instanceof Error ? error.message : String(error));
    }
  };

  const unitOptions = units.filter((u) => u.isActive);
  const reviewFromUnit = unitOptions.find((u) => u.id === reviewFrom);
  const reviewToUnit = unitOptions.find((u) => u.id === reviewTo);

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Ruler className="h-5 w-5" />}
        eyebrow="البيانات الأساسية"
        title="الوحدات والتحويلات"
        description="إدارة وحدات القياس ومعاملات التحويل — يضمن توحيد الوحدات بين أوامر الشراء والاستلام والصرف والإنتاج."
        actions={
          <div className="flex items-center gap-2">
            {canManage && (
              <>
                <Button variant="secondary" size="sm" onClick={() => openCreate(false)} leadingIcon={<Plus className="h-3.5 w-3.5" />}>
                  إضافة معامل تحويل
                </Button>
                <Button variant="secondary" size="sm" onClick={() => openCreate(true)} leadingIcon={<Link2 className="h-3.5 w-3.5" />}>
                  ربط وحدات
                </Button>
                <Button variant="primary" size="sm" onClick={() => openCreate(false)} leadingIcon={<Plus className="h-3.5 w-3.5" />}>
                  إضافة وحدة
                </Button>
              </>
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
          <p className="text-[11px] font-bold text-muted">إجمالي الوحدات</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.total}</p>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">وحدات نشطة</p>
          <p className="mt-1 text-2xl font-black text-success">{totals.active}</p>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">الأبعاد المغطاة</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.dimensions}</p>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <p className="text-[11px] font-bold text-muted">وحدات أساسية</p>
          <p className="mt-1 text-2xl font-black text-primary">{totals.bases}</p>
        </div>
      </section>

      {/* Tabs */}
      <div className="flex items-center gap-1 rounded-[2px] border border-line bg-surface-muted p-0.5 w-fit">
        {([
          { key: 'units', label: 'الوحدات' },
          { key: 'review', label: 'مراجعة التحويلات' },
        ] as const).map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={`rounded-[2px] px-3 py-1.5 text-xs font-bold transition ${tab === t.key ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'units' ? (
        <>
          {/* Filters */}
          <section className="flex flex-wrap items-center gap-3 rounded-[2px] border border-line bg-surface p-3">
            <div className="relative min-w-[200px] flex-1">
              <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="بحث بالكود أو الاسم..."
                className="w-full rounded-xl border border-line bg-surface py-2 pl-3 pr-9 text-sm text-ink outline-none focus:border-primary"
              />
            </div>
            <select value={dimensionFilter} onChange={(e) => setDimensionFilter(e.target.value)} className={`${inputClass} w-auto`}>
              <option value="">كل الأبعاد</option>
              {DIMENSION_OPTIONS.map((d) => (
                <option key={d.value} value={d.value}>{d.label}</option>
              ))}
            </select>
            <div className="flex items-center gap-1 rounded-[2px] border border-line bg-surface-muted p-0.5">
              {(['ACTIVE', 'ALL', 'INACTIVE'] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setStatusFilter(s)}
                  className={`rounded-[2px] px-2.5 py-1 text-xs font-bold transition ${statusFilter === s ? 'bg-primary text-white' : 'text-ink-secondary hover:bg-surface'}`}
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
                    <th className="px-3 py-2 font-bold">الكود</th>
                    <th className="px-3 py-2 font-bold">الاسم (عربي)</th>
                    <th className="px-3 py-2 font-bold">الاسم (إنجليزي)</th>
                    <th className="px-3 py-2 font-bold">البُعد</th>
                    <th className="px-3 py-2 font-bold">الوحدة الأساسية</th>
                    <th className="px-3 py-2 font-bold">معامل التحويل</th>
                    <th className="px-3 py-2 font-bold">الحالة</th>
                    <th className="px-3 py-2 font-bold">إجراءات</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {loading ? (
                    <tr><td colSpan={8} className="px-3 py-10 text-center text-muted"><Loader2 className="mx-auto h-5 w-5 animate-spin" /></td></tr>
                  ) : filtered.length === 0 ? (
                    <tr><td colSpan={8} className="px-3 py-10 text-center text-muted">لا توجد وحدات مطابقة.{canManage ? ' اضغط "إضافة وحدة" للبدء.' : ''}</td></tr>
                  ) : (
                    filtered.map((u) => (
                      <tr key={u.id} className="hover:bg-surface-muted/50">
                        <td className="px-3 py-2.5">
                          <span className="font-mono font-bold text-ink">{u.code}</span>
                          {u.isBase && <span className="mr-1.5 inline-flex items-center gap-0.5 rounded-full bg-primary-soft px-1.5 py-0.5 text-[9px] font-bold text-primary"><Star className="h-2.5 w-2.5" />أساسية</span>}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-ink">{u.nameAr}</td>
                        <td className="px-3 py-2.5 text-ink-secondary">{u.nameEn || '—'}</td>
                        <td className="px-3 py-2.5 text-ink-secondary">{service.getDimensionLabel(u.dimension)}</td>
                        <td className="px-3 py-2.5 text-ink-secondary">
                          {u.isBase ? '—' : (review.find((r) => r.id === u.id)?.baseUnitCode ?? '—')}
                        </td>
                        <td className="px-3 py-2.5 font-semibold">
                          {u.isBase ? '1' : `1 ${u.code} = ${u.factorToBase} من الأساسية`}
                        </td>
                        <td className="px-3 py-2.5">
                          <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${u.isActive ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                            {u.isActive ? 'نشطة' : 'معطلة'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5">
                          {canManage && (
                            <div className="flex items-center gap-1">
                              <button type="button" onClick={() => openEdit(u)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary" title="تعديل">
                                <Pencil className="h-3.5 w-3.5" />
                              </button>
                              <button type="button" onClick={() => openEdit(u, true)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary" title="ربط بوحدة أساسية / معامل تحويل">
                                <Link2 className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleActive(u)}
                                className={`rounded-lg p-1.5 hover:bg-surface-sunken ${u.isActive ? 'text-danger' : 'text-success'}`}
                                title={u.isActive ? 'تعطيل' : 'تفعيل'}
                              >
                                <Power className="h-3.5 w-3.5" />
                              </button>
                              <button type="button" onClick={() => remove(u)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-danger" title="حذف">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {/* Conversion checker */}
          <section className="space-y-3 rounded-[2px] border border-line bg-surface p-4">
            <h3 className="flex items-center gap-2 text-sm font-black text-ink">
              <Calculator className="h-4 w-4 text-primary" />
              فحص التحويل
            </h3>
            <div className="grid gap-3 sm:grid-cols-3">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الكمية</span>
                <input type="number" step="any" value={reviewQty} onChange={(e) => setReviewQty(e.target.value)} className={inputClass} />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">من وحدة</span>
                <select value={reviewFrom} onChange={(e) => setReviewFrom(e.target.value)} className={inputClass}>
                  <option value="">اختر</option>
                  {unitOptions.map((u) => (
                    <option key={u.id} value={u.id} disabled={reviewToUnit?.dimension !== u.dimension && !!reviewToUnit}>
                      {u.nameAr} ({u.code})
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">إلى وحدة</span>
                <select value={reviewTo} onChange={(e) => setReviewTo(e.target.value)} className={inputClass}>
                  <option value="">اختر</option>
                  {unitOptions.map((u) => (
                    <option key={u.id} value={u.id} disabled={reviewFromUnit?.dimension !== u.dimension && !!reviewFromUnit}>
                      {u.nameAr} ({u.code})
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <Button variant="primary" size="sm" onClick={runConversion} disabled={!reviewFrom || !reviewTo} leadingIcon={<Calculator className="h-3.5 w-3.5" />}>
              تحويل
            </Button>
            {reviewResult && (
              <div className="rounded-xl border border-success/30 bg-success-soft p-3 text-sm">
                <span className="font-black text-success">
                  {reviewResult.quantity} {reviewResult.fromUnit} = {reviewResult.result} {reviewResult.toUnit}
                </span>
              </div>
            )}
            {reviewFromUnit && reviewToUnit && reviewFromUnit.dimension !== reviewToUnit.dimension && (
              <p className="text-[11px] font-bold text-danger">الوحدتان من بُعدين مختلفين — لا يمكن التحويل بينهما.</p>
            )}
          </section>

          {/* Conversion review table */}
          <section className="overflow-hidden rounded-[2px] border border-line bg-surface">
            <div className="border-b border-line bg-surface-muted px-3 py-2 text-[11px] font-bold text-ink-secondary">
              جدول مراجعة التحويلات — كل الوحدات مع معاملها بالنسبة لوحدة بُعدها الأساسية
            </div>
            <div className="max-h-[420px] overflow-auto">
              <table className="w-full text-right text-xs">
                <thead className="sticky top-0 border-b border-line bg-surface-muted text-[10px] text-ink-secondary">
                  <tr>
                    <th className="px-3 py-2 font-bold">الكود</th>
                    <th className="px-3 py-2 font-bold">الاسم</th>
                    <th className="px-3 py-2 font-bold">البُعد</th>
                    <th className="px-3 py-2 font-bold">أساسية البُعد</th>
                    <th className="px-3 py-2 font-bold">1 وحدة =</th>
                    <th className="px-3 py-2 font-bold">الحالة</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {review.map((u) => (
                    <tr key={u.id} className="hover:bg-surface-muted/50">
                      <td className="px-3 py-2 font-mono font-bold">{u.code}</td>
                      <td className="px-3 py-2 font-bold">{u.nameAr}</td>
                      <td className="px-3 py-2 text-ink-secondary">{service.getDimensionLabel(u.dimension)}</td>
                      <td className="px-3 py-2 text-ink-secondary">{u.baseUnitCode ?? '—'}</td>
                      <td className="px-3 py-2 font-semibold">
                        {u.isBase ? `1 ${u.code}` : `${u.relativeFactor} ${u.baseUnitCode ?? ''}`}
                      </td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${u.isActive ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                          {u.isActive ? 'نشطة' : 'معطلة'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Create / Edit modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-primary/45 p-3 backdrop-blur-sm" onMouseDown={(e) => { if (e.target === e.currentTarget) setModalOpen(false); }}>
          <form onSubmit={submit} className="max-h-[92vh] w-full max-w-xl space-y-4 overflow-y-auto rounded-2xl bg-surface p-5 shadow-2xl sm:p-6">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-base font-black">
                <Ruler className="h-4 w-4 text-primary" />
                {editing ? (linkMode ? 'ربط الوحدة / تعديل المعامل' : 'تعديل وحدة') : linkMode ? 'ربط وحدات (معامل تحويل)' : 'إضافة وحدة'}
              </h2>
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg p-2 text-muted hover:bg-surface-sunken" aria-label="إغلاق">✕</button>
            </div>
            {linkMode && (
              <p className="rounded-xl border border-line bg-surface-muted px-3 py-2 text-[11px] text-ink-secondary">
                ربط الوحدة بُعدها الأساسي: حدد البُعد ثم «معامل التحويل إلى الأساسية» — مثال: الكرتونة = 24 قطعة، الطن = 1000 كجم.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">رمز الوحدة *</span>
                <input required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} className={inputClass} placeholder="KG, PCS, CARTON" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">البُعد *</span>
                <select
                  required
                  value={form.dimension}
                  onChange={(e) => setForm({ ...form, dimension: e.target.value as UnitDimension, isBase: false })}
                  className={inputClass}
                >
                  {DIMENSION_OPTIONS.map((d) => (
                    <option key={d.value} value={d.value}>{d.label}</option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الاسم بالعربية *</span>
                <input required value={form.nameAr} onChange={(e) => setForm({ ...form, nameAr: e.target.value })} className={inputClass} placeholder="كيلوجرام" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">الاسم بالإنجليزية</span>
                <input value={form.nameEn} onChange={(e) => setForm({ ...form, nameEn: e.target.value })} className={inputClass} placeholder="Kilogram" />
              </label>
              <label className="block">
                <span className="mb-1.5 block text-xs font-bold text-ink">
                  {form.isBase ? 'وحدة أساسية لهذا البُعد' : 'معامل التحويل إلى الأساسية *'}
                </span>
                <input
                  type="number"
                  step="any"
                  min="0"
                  required={!form.isBase}
                  disabled={form.isBase}
                  value={form.isBase ? '1' : form.factorToBase}
                  onChange={(e) => setForm({ ...form, factorToBase: e.target.value })}
                  className={`${inputClass} disabled:bg-surface-muted`}
                  placeholder={form.isBase ? '1' : 'مثال: 24 أو 1000'}
                />
                {!form.isBase && baseUnits.length > 0 && (
                  <span className="mt-1 block text-[10px] text-muted">
                    الأساسية الحالية: {baseUnits.filter((b) => b.isBase).map((b) => b.nameAr).join('، ') || 'لا توجد — ستُعيَّن هذه إن فُعّل «أساسية»'}
                  </span>
                )}
              </label>
              <label className="flex items-end gap-2 pb-1">
                <input
                  type="checkbox"
                  id="unit-is-base"
                  checked={form.isBase}
                  onChange={(e) => setForm({ ...form, isBase: e.target.checked, factorToBase: e.target.checked ? '1' : form.factorToBase })}
                  className="h-4 w-4 accent-primary"
                />
                <span className="text-xs font-bold text-ink">وحدة أساسية للبُعد</span>
              </label>
              <label className="block sm:col-span-2">
                <span className="mb-1.5 block text-xs font-bold text-ink">ملاحظات</span>
                <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputClass} placeholder="مثال: الكرتونة تحتوي 24 قطعة" />
              </label>
            </div>
            <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="h-4 w-4 accent-primary"
                />
                <span className="text-xs font-bold text-ink">وحدة نشطة</span>
              </label>
              <div className="flex gap-2">
                <Button type="button" variant="secondary" size="sm" onClick={() => setModalOpen(false)}>إلغاء</Button>
                <Button type="submit" variant="primary" size="sm" disabled={saving} leadingIcon={saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : undefined}>
                  {editing ? 'حفظ' : 'إضافة'}
                </Button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

export default UnitsPage;
