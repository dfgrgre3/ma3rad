import React, { useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { Ticket, Plus, Pencil, Trash2, RefreshCw, CheckCircle2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantEngagementService } from '../../../services/domains/restaurant/RestaurantEngagementService';
import type { RestaurantCoupon } from '../../../services/domains/restaurant/types';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { ConfirmModal } from '../shared/ConfirmModal';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantEngagementService } from '../../../services/domains/restaurant/restaurantCrmLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

type CouponState = 'ACTIVE' | 'EXPIRED' | 'USED_UP' | 'INACTIVE';
const COUPON_STATE_LABEL: Record<CouponState, string> = { ACTIVE: 'فعّال', EXPIRED: 'منتهي', USED_UP: 'استُنفد', INACTIVE: 'موقوف' };

function couponState(c: RestaurantCoupon): CouponState {
  if (!c.isActive) return 'INACTIVE';
  if (c.endsAt && c.endsAt.slice(0, 10) < new Date().toISOString().slice(0, 10)) return 'EXPIRED';
  if (c.maxUses && c.usedCount >= c.maxUses) return 'USED_UP';
  return 'ACTIVE';
}

interface CouponForm {
  id?: string; code: string; type: 'PERCENT' | 'FIXED'; percentValue: number;
  value: number; minOrder: number; maxUses: number | null;
  startsAt: string; endsAt: string; isActive: boolean;
}

export const RestaurantCouponsPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantEngagementService(), []);
  const [loading, setLoading] = useState(true);
  const [coupons, setCoupons] = useState<RestaurantCoupon[]>([]);
  const [form, setForm] = useState<CouponForm | null>(null);
  const [test, setTest] = useState<{ code: string; total: number; result: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RestaurantCoupon | null>(null);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try { setCoupons(service.getCoupons()); setError(null); }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل الكوبونات.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const save = async () => {
    if (!form?.code.trim()) { toast.error('كود الكوبون مطلوب.'); return; }
    try {
      await service.saveCoupon({
        id: form.id, code: form.code, type: form.type,
        percentValue: form.type === 'PERCENT' ? form.percentValue : undefined,
        value: form.type === 'FIXED' ? form.value : undefined,
        minOrder: form.minOrder, maxUses: form.maxUses,
        startsAt: form.startsAt || undefined, endsAt: form.endsAt || undefined,
        isActive: form.isActive,
      } as any);
      toast.success('تم حفظ الكوبون.');
      setForm(null);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الحفظ.'); }
  };

  const runTest = () => {
    if (!test?.code.trim()) return;
    try {
      const r = service.validateCoupon(test.code.trim(), test.total);
      setTest({ ...test, result: `خصم ${currency.format(r.discount)}` });
    } catch (e) {
      setTest({ ...test, result: e instanceof Error ? e.message : 'كوبون غير صالح.' });
    }
  };

  const columns: DataTableColumn<RestaurantCoupon>[] = [
    { key: 'code', header: 'الكود', render: (c) => <span className="font-mono font-extrabold">{c.code}</span> },
    { key: 'value', header: 'الخصم', align: 'end', render: (c) => c.type === 'PERCENT' ? `${c.percentValue}%` : currency.format(c.value) },
    { key: 'min', header: 'حد أدنى', align: 'end', render: (c) => currency.format(c.minOrder) },
    { key: 'uses', header: 'الاستخدام', align: 'end', render: (c) => `${c.usedCount}${c.maxUses ? ` / ${c.maxUses}` : ''}` },
    { key: 'cost', header: 'تكلفة الخصم الفعلي', align: 'end', render: (c) => currency.format(c.discountCost ?? 0) },
    { key: 'period', header: 'السريان', render: (c) => `${c.startsAt ?? '—'} → ${c.endsAt ?? '—'}` },
    { key: 'active', header: 'الحالة', render: (c) => COUPON_STATE_LABEL[couponState(c)] },
    {
      key: 'actions', header: '', render: (c) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setForm({
            id: c.id, code: c.code, type: c.type, percentValue: c.percentValue ?? 0,
            value: c.value, minOrder: c.minOrder, maxUses: c.maxUses,
            startsAt: c.startsAt ?? '', endsAt: c.endsAt ?? '', isActive: c.isActive,
          })}><Pencil className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" onClick={async () => {
            try {
              await service.saveCoupon({
                id: c.id, code: c.code, type: c.type, percentValue: c.percentValue ?? undefined,
                value: c.value, minOrder: c.minOrder, maxUses: c.maxUses,
                startsAt: c.startsAt ?? undefined, endsAt: c.endsAt ?? undefined, isActive: !c.isActive,
              });
              load();
            }
            catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
          }}>{c.isActive ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <span className="text-[10px] font-bold text-muted">تفعيل</span>}</Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(c)}><Trash2 className="h-3.5 w-3.5 text-danger" /></Button>
        </div>
      ),
    },
  ];

  const [couponSearch, setCouponSearch] = useState('');
  const [couponStatus, setCouponStatus] = useState<'ALL' | CouponState>('ALL');
  const visibleCoupons = useMemo(() => coupons.filter((c) => {
    if (couponSearch.trim() && !c.code.toLowerCase().includes(couponSearch.trim().toLowerCase())) return false;
    return couponStatus === 'ALL' || couponState(c) === couponStatus;
  }), [coupons, couponSearch, couponStatus]);

  if (loading) return <LoadingState />;

  return (
    <div className="space-y-4 p-4" dir="rtl">
      <RestaurantTabStrip group="promotions" />
      <PageHeader
        title="كوبونات وعروض"
        description="إنشاء كوبونات خصم نسبة/مبلغ مع حدود الاستخدام وفترات السريان"
        icon={<Ticket className="h-5 w-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث بالكود" value={couponSearch} onChange={(e) => setCouponSearch(e.target.value)} />
            <select className="rounded-lg border px-2 py-1 text-xs" value={couponStatus} onChange={(e) => setCouponStatus(e.target.value as typeof couponStatus)}>
              <option value="ALL">كل الحالات</option>
              <option value="ACTIVE">فعّال</option>
              <option value="EXPIRED">منتهي</option>
              <option value="USED_UP">استُنفد</option>
              <option value="INACTIVE">موقوف</option>
            </select>
            <AutoRefreshToggle value={autoRefresh} onChange={setAutoRefresh} />
            <RestaurantExportBar
              title="الكوبونات" fileName="restaurant-coupons"
              columns={[{ key: 'code', label: 'الكود' }, { key: 'type', label: 'النوع' }, { key: 'value', label: 'القيمة', type: 'number' },
                { key: 'minOrder', label: 'حد أدنى', type: 'number' }, { key: 'used', label: 'الاستخدام' }, { key: 'period', label: 'الفترة' }, { key: 'status', label: 'الحالة' }]}
              rows={visibleCoupons.map((c) => ({
                code: c.code, type: c.type === 'PERCENT' ? 'نسبة' : 'مبلغ', value: c.type === 'PERCENT' ? (c.percentValue ?? 0) : c.value, minOrder: c.minOrder,
                used: `${c.usedCount}${c.maxUses ? ` / ${c.maxUses}` : ''}`, period: `${c.startsAt?.slice(0, 10) ?? '—'} → ${c.endsAt?.slice(0, 10) ?? '—'}`,
                status: ({ ACTIVE: 'فعّال', EXPIRED: 'منتهي', USED_UP: 'استُنفد', INACTIVE: 'موقوف' } as const)[couponState(c)],
              }))}
            />
            <Button size="sm" onClick={() => setForm({ code: '', type: 'PERCENT', percentValue: 10, value: 0, minOrder: 0, maxUses: null, startsAt: '', endsAt: '', isActive: true })}><Plus className="ml-1 h-4 w-4" />كوبون جديد</Button>
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      <div className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <DataTable ariaLabel="الكوبونات" columns={columns} rows={visibleCoupons} rowKey={(c) => c.id} emptyTitle="لا توجد كوبونات" />
        </Card>
        <Card>
          <h3 className="mb-3 text-sm font-extrabold">اختبار كوبون</h3>
          <div className="space-y-2">
            <input className="w-full rounded-lg border px-2 py-1.5 text-xs" placeholder="كود الكوبون" value={test?.code ?? ''} onChange={(e) => setTest({ code: e.target.value, total: test?.total ?? 0, result: test?.result ?? '' })} />
            <input type="number" className="w-full rounded-lg border px-2 py-1.5 text-xs" placeholder="إجمالي الطلب" value={test?.total ?? ''} onChange={(e) => setTest({ code: test?.code ?? '', total: Number(e.target.value), result: test?.result ?? '' })} />
            <Button size="sm" className="w-full" onClick={runTest}>تحقق</Button>
            {test?.result && <p className="rounded-lg bg-muted/40 p-2 text-xs font-bold">{test.result}</p>}
          </div>
        </Card>
      </div>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'تعديل كوبون' : 'كوبون جديد'} size="sm"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button onClick={save}>حفظ</Button></>}>
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="الكود" required>
                <input className="w-full rounded-lg border px-2 py-1.5 font-mono" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
              </FormField>
              <FormField label="النوع">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as any })}>
                  <option value="PERCENT">نسبة %</option>
                  <option value="FIXED">مبلغ ثابت</option>
                </select>
              </FormField>
            </div>
            {form.type === 'PERCENT' ? (
              <FormField label="النسبة %">
                <input type="number" min={1} max={100} className="w-full rounded-lg border px-2 py-1.5" value={form.percentValue} onChange={(e) => setForm({ ...form, percentValue: Number(e.target.value) })} />
              </FormField>
            ) : (
              <FormField label="قيمة الخصم">
                <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
              </FormField>
            )}
            <div className="grid grid-cols-2 gap-3">
              <FormField label="حد أدنى للطلب">
                <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.minOrder} onChange={(e) => setForm({ ...form, minOrder: Number(e.target.value) })} />
              </FormField>
              <FormField label="أقصى استخدامات">
                <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={form.maxUses ?? ''} onChange={(e) => setForm({ ...form, maxUses: e.target.value ? Number(e.target.value) : null })} />
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <FormField label="يبدأ من">
                <input type="date" className="w-full rounded-lg border px-2 py-1.5" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} />
              </FormField>
              <FormField label="ينتهي في">
                <input type="date" className="w-full rounded-lg border px-2 py-1.5" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} />
              </FormField>
            </div>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />نشط</label>
          </div>
        )}
      </Modal>

      <ConfirmModal
        open={!!deleteTarget}
        title="حذف الكوبون"
        message={`حذف الكوبون ${deleteTarget?.code ?? ''}؟`}
        confirmLabel="حذف"
        onClose={() => setDeleteTarget(null)}
        onConfirm={async () => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (!target) return;
          try { await service.deleteCoupon(target.id); toast.success('تم الحذف.'); load(); }
          catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الحذف.'); }
        }}
      />
    </div>
  );
};

export default RestaurantCouponsPage;
