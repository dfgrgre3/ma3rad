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
import { createRoutedRestaurantNutritionService } from '../../../services/domains/restaurant/restaurantNutritionLanOps';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 1 });
const inputCls = 'w-full rounded-lg border bg-surface px-3 py-2 text-sm';
const NUM_FIELDS: Array<[keyof NutritionFacts, string]> = [
  ['calories', 'السعرات (kcal)'], ['proteinG', 'بروتين (جم)'], ['carbsG', 'كربوهيدرات (جم)'], ['fatG', 'دهون (جم)'],
  ['sugarG', 'سكر (جم)'], ['sodiumMg', 'صوديوم (ملجم)'], ['fiberG', 'ألياف (جم)'],
];

export const RestaurantNutritionPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.menu.manage');
  const service = useMemo(() => createRoutedRestaurantNutritionService(), []);
  const [rows, setRows] = useState<MenuItemNutritionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [missingOnly, setMissingOnly] = useState(false);
  const [edit, setEdit] = useState<{ row: MenuItemNutritionRow; form: Record<string, string> } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    try { setRows(service.list()); } catch (e) { toast.error('تعذر تحميل القيم الغذائية', e instanceof Error ? e.message : undefined); } finally { setLoading(false); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);

  const open = (row: MenuItemNutritionRow) => {
    const f = row.facts;
    setEdit({ row, form: { servingSize: f.servingSize ?? '', notes: f.notes ?? '', ...Object.fromEntries(NUM_FIELDS.map(([k]) => [k, f[k] == null ? '' : String(f[k])])) } });
  };
  const save = async () => {
    if (!edit) return;
    try { await service.save(edit.row.menuItemId, edit.form); setEdit(null); load(); }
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
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>الحصة</th><th>سعرات</th><th>بروتين</th><th>كربو</th><th>دهون</th><th>مسببات الحساسية</th><th /></tr></thead>
            <tbody>
              {visible.map((r) => (
                <tr key={r.menuItemId} className="border-t">
                  <td className="p-1.5 font-semibold">{r.productName}</td>
                  <td>{r.facts.servingSize ?? '—'}</td>
                  <td>{r.facts.calories == null ? '—' : nf.format(r.facts.calories)}</td>
                  <td>{r.facts.proteinG == null ? '—' : nf.format(r.facts.proteinG)}</td>
                  <td>{r.facts.carbsG == null ? '—' : nf.format(r.facts.carbsG)}</td>
                  <td>{r.facts.fatG == null ? '—' : nf.format(r.facts.fatG)}</td>
                  <td className="text-xs">{r.allergens ?? '—'}</td>
                  <td>{canManage && <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />} onClick={() => open(r)} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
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
            <FormField label="ملاحظات"><input className={inputCls} value={edit.form.notes} onChange={(e) => setEdit({ ...edit, form: { ...edit.form, notes: e.target.value } })} /></FormField>
          </div>
        )}
      </Modal>
    </div>
  );
};
