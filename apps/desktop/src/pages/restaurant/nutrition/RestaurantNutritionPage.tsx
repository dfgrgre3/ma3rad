import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { estimateCaloriesFromMacros, type MenuItemNutritionRow, type NutritionFacts } from '../../../services/domains/restaurant/RestaurantNutritionService';
import { RestaurantNutritionService } from '../../../services/domains/restaurant/RestaurantNutritionService';
import { createRoutedRestaurantNutritionService } from '../../../services/domains/restaurant/restaurantNutritionLanOps';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 1 });
const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const NUM_FIELDS: Array<[keyof NutritionFacts, string]> = [
  ['calories', 'السعرات (kcal)'], ['proteinG', 'بروتين (جم)'], ['carbsG', 'كربوهيدرات (جم)'], ['fatG', 'دهون (جم)'],
  ['saturatedFatG', 'دهون مشبعة (جم)'], ['sugarG', 'سكر (جم)'], ['sodiumMg', 'صوديوم (ملجم)'], ['fiberG', 'ألياف (جم)'], ['servingWeightG', 'وزن الحصة بعد التحضير (جم)'],
];
const REVIEW_LABEL: Record<string, string> = { VERIFIED: 'موثقة', ESTIMATED: 'تقديرية', UNVERIFIED: 'غير مراجعة' };

export const RestaurantNutritionPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.menu.manage');
  const service = useMemo(() => createRoutedRestaurantNutritionService(), []);
  const [rows, setRows] = useState<MenuItemNutritionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [edit, setEdit] = useState<{ row: MenuItemNutritionRow; form: Record<string, string> } | null>(null);
  const [ingredients, setIngredients] = useState<ReturnType<RestaurantNutritionService['getIngredients']>>([]);
  const [ingForm, setIngForm] = useState<Record<string, string>>({});
  const [labelView, setLabelView] = useState<{ row: MenuItemNutritionRow; lang: 'ar' | 'en'; format: 'standard' | 'compact' } | null>(null);
  const direct = useMemo(() => new RestaurantNutritionService(), []);

  const load = useCallback(() => {
    setLoading(true);
    try { setRows(service.list()); } catch (e) { toast.error('تعذر تحميل القيم الغذائية', e instanceof Error ? e.message : undefined); } finally { setLoading(false); }
    try { setIngredients(direct.getIngredients()); } catch { setIngredients([]); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);

  const open = (row: MenuItemNutritionRow) => {
    const f = row.facts;
    setEdit({ row, form: { servingSize: f.servingSize ?? '', notes: f.notes ?? '', reviewStatus: row.reviewStatus ?? 'UNVERIFIED', crossContamination: row.crossContamination ?? '', ...Object.fromEntries(NUM_FIELDS.map(([k]) => [k, f[k] == null ? '' : String(f[k])])) } });
  };
  const save = async () => {
    if (!edit) return;
    try {
      await service.save(edit.row.menuItemId, edit.form);
      if (edit.form.reviewStatus) await service.setReviewStatus(edit.row.menuItemId, edit.form.reviewStatus as any);
      if (edit.form.crossContamination !== undefined) await service.setCrossContamination(edit.row.menuItemId, edit.form.crossContamination || null);
      setEdit(null); load();
    }
    catch (e) { toast.error('تعذر الحفظ', e instanceof Error ? e.message : undefined); }
  };

  const visible = rows.filter((r) => (!missingOnly || !r.hasNutrition) && (!search || r.productName.includes(search)));
  const missing = rows.filter((r) => !r.hasNutrition).length;
  const est = edit ? estimateCaloriesFromMacros({ proteinG: Number(edit.form.proteinG) || null, carbsG: Number(edit.form.carbsG) || null, fatG: Number(edit.form.fatG) || null }) : null;
  const entered = edit && edit.form.calories !== '' ? Number(edit.form.calories) : null;

  return (
    <div className="space-y-4">
      <PageHeader title="القيم الغذائية" description="السعرات والماكروز لكل حصة من أصناف المنيو، بجانب مسببات الحساسية المسجلة في الصنف." />
      <div className="grid gap-3 sm:grid-cols-3">
        <StatCard label="الأصناف" value={String(rows.length)} tone="default" />
        <StatCard label="لها قيم غذائية" value={String(rows.length - missing)} tone="success" />
        <StatCard label="بدون قيم غذائية" value={String(missing)} tone={missing ? 'warning' : 'success'} />
      </div>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <input className={`${inputCls} max-w-xs`} placeholder="بحث بالاسم…" value={search} onChange={(e) => setSearch(e.target.value)} />
          <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={missingOnly} onChange={(e) => setMissingOnly(e.target.checked)} /> الناقصة فقط</label>
        </div>
        {loading ? <LoadingState /> : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>الحصة</th><th>سعرات</th><th>بروتين</th><th>كربو</th><th>دهون</th><th>مشبعة</th><th>الحالة/المصدر</th><th>مسببات الحساسية</th><th /></tr></thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.menuItemId} className="border-t">
                  <td className="p-1.5 font-semibold">{r.productName}</td>
                  <td>{r.facts.servingSize ?? '—'}</td>
                  <td>{r.facts.calories == null ? '—' : nf.format(r.facts.calories)}</td>
                  <td>{r.facts.proteinG == null ? '—' : nf.format(r.facts.proteinG)}</td>
                  <td>{r.facts.carbsG == null ? '—' : nf.format(r.facts.carbsG)}</td>
                  <td>{r.facts.fatG == null ? '—' : nf.format(r.facts.fatG)}</td>
                  <td>{r.facts.saturatedFatG == null ? '—' : nf.format(r.facts.saturatedFatG)}</td>
                  <td className="text-xs">
                    <span className={r.reviewStatus === 'VERIFIED' ? 'font-bold text-success' : r.reviewStatus === 'ESTIMATED' ? 'text-warning' : 'text-muted'}>{REVIEW_LABEL[r.reviewStatus ?? 'UNVERIFIED'] ?? '—'}</span>
                    {r.source && <span className="block text-muted">{r.source}</span>}
                    {r.isStale && <span className="block font-bold text-danger">الوصفة أحدث — أعد الحساب</span>}
                    {r.visibleToCustomer === false && <span className="block text-muted">مخفي عن العملاء</span>}
                  </td>
                  <td className="text-xs">{(r.allergenList ?? []).map((a) => `${a.nameAr}${a.level === 'MAY_CONTAIN' ? ' (قد يحتوي)' : ''}`).join('، ') || r.allergens || '—'}{r.crossContamination && <span className="block text-warning">تلوث متبادل: {r.crossContamination}</span>}</td>
                  <td className="whitespace-nowrap">
                    {canManage && <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />} onClick={() => open(r)} />}
                    {canManage && <Button size="sm" variant="secondary" onClick={async () => { try { await service.saveComputedNutrition(r.menuItemId); toast.success('حُسبت من الوصفة الفعلية'); load(); } catch (e) { toast.error('تعذر الحساب من الوصفة', e instanceof Error ? e.message : undefined); } }}>حساب من الوصفة</Button>}
                    {r.hasNutrition && <Button size="sm" variant="secondary" onClick={() => setLabelView({ row: r, lang: 'ar', format: 'standard' })}>بطاقة</Button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      {canManage && (
        <Card className="space-y-3 p-4">
          <div className="font-bold">تغذية المكونات لكل 100 جم (مصدرها بيانات الموردين/الملصقات)</div>
          <div className="flex flex-wrap items-end gap-2">
            <FormField label="المكوّن"><select className={inputCls} value={ingForm.productId ?? ''} onChange={(e) => { const p = ingredients.find((x) => x.id === e.target.value); setIngForm({ productId: e.target.value, calories: p?.nutrition?.calories != null ? String(p.nutrition.calories) : '', proteinG: p?.nutrition?.proteinG != null ? String(p.nutrition.proteinG) : '', carbsG: p?.nutrition?.carbsG != null ? String(p.nutrition.carbsG) : '', fatG: p?.nutrition?.fatG != null ? String(p.nutrition.fatG) : '', saturatedFatG: p?.nutrition?.saturatedFatG != null ? String(p.nutrition.saturatedFatG) : '', sugarG: p?.nutrition?.sugarG != null ? String(p.nutrition.sugarG) : '', fiberG: p?.nutrition?.fiberG != null ? String(p.nutrition.fiberG) : '', sodiumMg: p?.nutrition?.sodiumMg != null ? String(p.nutrition.sodiumMg) : '', source: p?.nutrition?.source ?? 'SUPPLIER' }); }}>{ingredients.map((p) => <option key={p.id} value={p.id}>{p.name}{p.nutrition ? '' : ' (بدون بيانات)'}</option>)}</select></FormField>
            {([['calories', 'سعرات'], ['proteinG', 'بروتين'], ['carbsG', 'كربو'], ['fatG', 'دهون'], ['saturatedFatG', 'مشبعة'], ['sugarG', 'سكر'], ['fiberG', 'ألياف'], ['sodiumMg', 'صوديوم ملجم']] as const).map(([k, l]) => (
              <FormField key={k} label={l}><input type="number" min={0} step="0.1" className={`${inputCls} w-20`} value={ingForm[k] ?? ''} onChange={(e) => setIngForm({ ...ingForm, [k]: e.target.value })} /></FormField>
            ))}
            <FormField label="المصدر"><select className={inputCls} value={ingForm.source ?? 'SUPPLIER'} onChange={(e) => setIngForm({ ...ingForm, source: e.target.value })}><option value="SUPPLIER">بيانات مورد</option><option value="LABEL">ملصق منتج</option><option value="ESTIMATE">تقدير</option><option value="MANUAL">يدوي</option></select></FormField>
            <Button size="sm" variant="primary" disabled={!ingForm.productId} onClick={async () => { try { await service.saveIngredientNutrition({ productId: ingForm.productId!, calories: ingForm.calories ? Number(ingForm.calories) : null, proteinG: ingForm.proteinG ? Number(ingForm.proteinG) : null, carbsG: ingForm.carbsG ? Number(ingForm.carbsG) : null, fatG: ingForm.fatG ? Number(ingForm.fatG) : null, saturatedFatG: ingForm.saturatedFatG ? Number(ingForm.saturatedFatG) : null, sugarG: ingForm.sugarG ? Number(ingForm.sugarG) : null, fiberG: ingForm.fiberG ? Number(ingForm.fiberG) : null, sodiumMg: ingForm.sodiumMg ? Number(ingForm.sodiumMg) : null, source: (ingForm.source ?? 'SUPPLIER') as any }); toast.success('حُفظت تغذية المكوّن'); load(); } catch (e) { toast.error('تعذر الحفظ', e instanceof Error ? e.message : undefined); } }}>حفظ المكوّن</Button>
          </div>
          <p className="text-xs text-muted">بعد حفظ المكونات اضغط «حساب من الوصفة» على الصنف لتحديث قيمه، ثم راجعه (توثيق/تقديري) من نافذة التعديل ليظهر للعميل عبر QR.</p>
        </Card>
      )}
      {labelView && (
        <Modal open onClose={() => setLabelView(null)} title={`بطاقة غذائية — ${labelView.row.productName}`} size="md"
          footer={<><Button variant="secondary" onClick={() => setLabelView(null)}>إغلاق</Button><Button variant="primary" onClick={() => window.print()}>طباعة</Button></>}>
          <div className="space-y-2 text-sm">
            <div className="flex gap-2">
              {(['ar', 'en'] as const).map((l) => <Button key={l} size="sm" variant={labelView.lang === l ? 'primary' : 'secondary'} onClick={() => setLabelView({ ...labelView, lang: l })}>{l === 'ar' ? 'العربية' : 'English'}</Button>)}
              {(['standard', 'compact'] as const).map((f) => <Button key={f} size="sm" variant={labelView.format === f ? 'primary' : 'secondary'} onClick={() => setLabelView({ ...labelView, format: f })}>{f === 'standard' ? 'قياسية' : 'مختصرة'}</Button>)}
            </div>
            {(() => { try { const lab = direct.getLabel(labelView.row.menuItemId, labelView.lang, labelView.format); return (
              <div className="rounded border p-3">
                <b>{lab.title}</b>
                {lab.lines.map((l) => <div key={l.key} className="flex justify-between border-b py-1"><span>{l.label}</span><b>{l.value}</b></div>)}
                {lab.allergens.length > 0 && <p className="mt-2 text-xs">⚠ {lab.allergens.join(' • ')}</p>}
                {lab.crossContamination && <p className="text-xs text-warning">⚠ {lab.crossContamination}</p>}
                <p className="mt-1 text-[11px] text-muted">{labelView.lang === 'ar' ? 'حالة المراجعة' : 'Review status'}: {REVIEW_LABEL[lab.reviewStatus] ?? lab.reviewStatus}</p>
              </div>); } catch (e) { return <p className="text-danger text-xs">{e instanceof Error ? e.message : 'تعذر إنشاء البطاقة'}</p>; } })()}
          </div>
        </Modal>
      )}
      <Modal open={!!edit} onClose={() => setEdit(null)} title={`القيم الغذائية — ${edit?.row.productName ?? ''}`} size="lg"
        footer={<><Button variant="secondary" onClick={() => setEdit(null)}>إلغاء</Button><Button variant="primary" onClick={save}>حفظ</Button></>}>
        {edit && (
          <div className="space-y-3">
            <FormField label="حجم الحصة (مثال: 250 جم)"><input className={inputCls} value={edit.form.servingSize} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, servingSize: e.target.value } })} /></FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              {NUM_FIELDS.map(([k, label]) => (
                <FormField key={k} label={label}><input type="number" min={0} className={inputCls} value={edit.form[k]} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, [k]: e.target.value } })} /></FormField>
              ))}
            </div>
            {est != null && entered != null && Math.abs(est - entered) > Math.max(30, est * 0.2) && (
              <p className="text-xs text-warning">تنبيه: السعرات المحسوبة من الماكروز ≈ {nf.format(est)} kcal وتختلف كثيرًا عن المُدخلة.</p>
            )}
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="حالة المراجعة"><select className={inputCls} value={edit.form.reviewStatus ?? 'UNVERIFIED'} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, reviewStatus: e.target.value } })}><option value="UNVERIFIED">غير مراجعة (مخفية عن العميل)</option><option value="ESTIMATED">تقديرية (تظهر للعميل)</option><option value="VERIFIED">موثقة (تظهر للعميل)</option></select></FormField>
              <FormField label="احتمال التلوث المتبادل"><input className={inputCls} value={edit.form.crossContamination ?? ''} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, crossContamination: e.target.value } })} placeholder="مثال: يُحضَّر في مطبخ يتعامل مع المكسرات" /></FormField>
            </div>
            <FormField label="ملاحظات"><input className={inputCls} value={edit.form.notes} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, notes: e.target.value } })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
