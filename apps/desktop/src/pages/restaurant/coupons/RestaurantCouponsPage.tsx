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
import type { RestaurantCoupon, RestaurantCouponAudience, RestaurantCouponChannel, RestaurantMenuCategory, RestaurantMenuItem } from '../../../services/domains/restaurant/types';
import { RestaurantCrmService, type LoyaltyTier } from '../../../services/domains/restaurant/RestaurantCrmService';
import { RestaurantMenuService } from '../../../services/domains/restaurant/RestaurantMenuService';
import { RestaurantExportBar } from '../shared/RestaurantExportBar';
import { ConfirmModal } from '../shared/ConfirmModal';
import { AutoRefreshToggle } from '../shared/AutoRefreshToggle';
import { useAutoRefresh } from '../shared/useAutoRefresh';
import { createRoutedRestaurantEngagementService } from '../../../services/domains/restaurant/restaurantCrmLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

type CouponState = 'ACTIVE' | 'EXPIRED' | 'USED_UP' | 'INACTIVE';
const COUPON_STATE_LABEL: Record<CouponState, string> = { ACTIVE: 'فعّال', EXPIRED: 'منتهي', USED_UP: 'استُنفد/الميزانية', INACTIVE: 'موقوف' };

function couponState(c: RestaurantCoupon): CouponState {
  if (!c.isActive) return 'INACTIVE';
  if (c.endsAt && c.endsAt.slice(0, 10) < new Date().toISOString().slice(0, 10)) return 'EXPIRED';
  if (c.maxUses && c.usedCount >= c.maxUses) return 'USED_UP';
  if (c.budget != null && (c.discountCost ?? 0) >= c.budget) return 'USED_UP';
  return 'ACTIVE';
}

type CouponKind = 'PERCENT' | 'FIXED' | 'BOGO';
type CouponScope = 'ALL' | 'ITEMS' | 'CATEGORIES';
const SCOPE_LABEL: Record<CouponScope, string> = { ALL: 'الطلب كاملًا', ITEMS: 'أصناف محددة', CATEGORIES: 'فئات محددة' };
const CHANNEL_LABEL: Record<RestaurantCouponChannel, string> = { ALL: 'كل القنوات', POS: 'الكاشير', QR: 'منيو QR', DELIVERY: 'التوصيل' };
const AUDIENCE_LABEL: Record<RestaurantCouponAudience, string> = { ALL: 'كل العملاء', NEW: 'عملاء جدد', EXISTING: 'عملاء حاليون' };

interface CouponForm {
  id?: string; code: string; kind: CouponKind; percentValue: number;
  value: number; minOrder: number; maxUses: number | null;
  startsAt: string; endsAt: string; isActive: boolean;
  maxDiscount: number | null; appliesTo: CouponScope; channel: RestaurantCouponChannel; audience: RestaurantCouponAudience;
  stackable: boolean; perCustomerLimit: number | null;
  budget: number | null; priority: number; campaignName: string;
  buyQty: number; getQty: number; getPercent: number;
  requiredTierId: string;
  menuItemIds: string[]; categoryIds: string[];
}

const EMPTY_COUPON: CouponForm = {
  code: '', kind: 'PERCENT', percentValue: 10, value: 0, minOrder: 0, maxUses: null, startsAt: '', endsAt: '', isActive: true,
  maxDiscount: null, appliesTo: 'ALL', channel: 'ALL', audience: 'ALL', stackable: false, perCustomerLimit: null,
  budget: null, priority: 0, campaignName: '',
  buyQty: 1, getQty: 1, getPercent: 100, requiredTierId: '', menuItemIds: [], categoryIds: [],
};

const couponKind = (c: RestaurantCoupon): CouponKind => (c.buyQty && c.getQty ? 'BOGO' : c.type);

const couponToForm = (c: RestaurantCoupon): CouponForm => ({
  id: c.id, code: c.code, kind: couponKind(c), percentValue: c.percentValue ?? 0, value: c.value, minOrder: c.minOrder,
  maxUses: c.maxUses, startsAt: c.startsAt?.slice(0, 10) ?? '', endsAt: c.endsAt?.slice(0, 10) ?? '', isActive: c.isActive,
  maxDiscount: c.maxDiscount, appliesTo: c.appliesTo, channel: c.channel, audience: c.audience, stackable: c.stackable,
  perCustomerLimit: c.perCustomerLimit, budget: c.budget ?? null, priority: c.priority ?? 0, campaignName: c.campaignName ?? '', buyQty: c.buyQty ?? 1, getQty: c.getQty ?? 1, getPercent: c.getPercent ?? 100,
  requiredTierId: c.requiredTierId ?? '',
  menuItemIds: c.menuItemIds, categoryIds: c.categoryIds,
});

const formToInput = (f: CouponForm) => ({
  id: f.id, code: f.code,
  type: f.kind === 'FIXED' ? 'FIXED' as const : 'PERCENT' as const,
  percentValue: f.kind === 'PERCENT' ? f.percentValue : undefined,
  value: f.kind === 'FIXED' ? f.value : undefined,
  minOrder: f.minOrder, maxUses: f.maxUses,
  startsAt: f.startsAt || undefined, endsAt: f.endsAt || undefined, isActive: f.isActive,
  maxDiscount: f.maxDiscount, appliesTo: f.appliesTo, channel: f.channel, audience: f.audience,
  stackable: f.stackable, perCustomerLimit: f.perCustomerLimit,
  budget: f.budget, priority: f.priority, campaignName: f.campaignName || undefined,
  buyQty: f.kind === 'BOGO' ? f.buyQty : null, getQty: f.kind === 'BOGO' ? f.getQty : null,
  getPercent: f.kind === 'BOGO' ? f.getPercent : null,
  requiredTierId: f.requiredTierId || null,
  menuItemIds: f.appliesTo === 'ITEMS' ? f.menuItemIds : [], categoryIds: f.appliesTo === 'CATEGORIES' ? f.categoryIds : [],
});

const numOrNull = (v: string) => (v === '' ? null : Number(v));
const toggleId = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

export const RestaurantCouponsPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantEngagementService(), []);
  const [loading, setLoading] = useState(true);
  const [coupons, setCoupons] = useState<RestaurantCoupon[]>([]);
  const [form, setForm] = useState<CouponForm | null>(null);
  const [test, setTest] = useState<{ code: string; total: number; result: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RestaurantCoupon | null>(null);
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [categories, setCategories] = useState<RestaurantMenuCategory[]>([]);
  const [tiers, setTiers] = useState<LoyaltyTier[]>([]);
  const [abuse, setAbuse] = useState<Array<{ kind: string; subject: string; count: number; detail: string }>>([]);

  const load = (silent?: unknown) => {
    if (silent !== true) setLoading(true);
    try {
      setCoupons(service.getCoupons()); setError(null);
      try { setAbuse(service.getAbuseReport()); } catch { setAbuse([]); }
      try {
        const menu = new RestaurantMenuService();
        setMenuItems(menu.getMenuItems({ includeHidden: true })); setCategories(menu.getCategories());
      } catch { /* الأصناف اختيارية لعرض الكوبونات */ }
      try { setTiers(new RestaurantCrmService().getTiers().filter((t) => t.isActive)); } catch { /* المستويات اختيارية */ }
    }
    catch (e) { setError(e instanceof Error ? e.message : 'تعذر تحميل الكوبونات.'); }
    finally { setLoading(false); }
  };
  useEffect(() => { load(); }, []);
  const { autoRefresh, setAutoRefresh } = useAutoRefresh(() => load(true), 30000, false);

  const save = async () => {
    if (!form?.code.trim()) { toast.error('كود الكوبون مطلوب.'); return; }
    try {
      await service.saveCoupon(formToInput(form));
      toast.success('تم حفظ الكوبون.');
      setForm(null);
      load();
    } catch (e) { toast.error(e instanceof Error ? e.message : 'فشل الحفظ.'); }
  };

  const runTest = async () => {
    if (!test?.code.trim()) return;
    try {
      const r = await service.validateCoupon(test.code.trim(), test.total);
      setTest({ ...test, result: `خصم ${currency.format(r.discount)}` });
    } catch (e) {
      setTest({ ...test, result: e instanceof Error ? e.message : 'كوبون غير صالح.' });
    }
  };

  const columns: DataTableColumn<RestaurantCoupon>[] = [
    { key: 'code', header: 'الكود', render: (c) => <span className="font-mono font-extrabold">{c.code}</span> },
    { key: 'value', header: 'الخصم', align: 'end', render: (c) => c.buyQty && c.getQty ? `اشترِ ${c.buyQty} واحصل على ${c.getQty}${c.getPercent && c.getPercent < 100 ? ` (${c.getPercent}%)` : ''}` : c.type === 'PERCENT' ? `${c.percentValue}%` : currency.format(c.value) },
    { key: 'scope', header: 'النطاق', render: (c) => `${SCOPE_LABEL[c.appliesTo]}${c.appliesTo === 'ITEMS' ? ` (${c.menuItemIds.length})` : c.appliesTo === 'CATEGORIES' ? ` (${c.categoryIds.length})` : ''}` },
    { key: 'channel', header: 'القناة / الفئة', render: (c) => `${CHANNEL_LABEL[c.channel]} · ${AUDIENCE_LABEL[c.audience]}${c.requiredTierId ? ` · مستوى: ${tiers.find((t) => t.id === c.requiredTierId)?.name ?? '—'}+` : ''}` },
    { key: 'stack', header: 'الجمع', render: (c) => (c.stackable ? 'يُجمع مع عروض أخرى' : 'لا يُجمع') },
    { key: 'min', header: 'حد أدنى', align: 'end', render: (c) => currency.format(c.minOrder) },
    { key: 'uses', header: 'الاستخدام', align: 'end', render: (c) => `${c.usedCount}${c.maxUses ? ` / ${c.maxUses}` : ''}` },
    { key: 'cost', header: 'تكلفة الخصم/الميزانية', align: 'end', render: (c) => `${currency.format(c.discountCost ?? 0)}${c.budget != null ? ` / ${currency.format(c.budget)}` : ''}${c.priority ? ` · أولوية ${c.priority}` : ''}` },
    { key: 'period', header: 'السريان', render: (c) => `${c.startsAt ?? '—'} → ${c.endsAt ?? '—'}` },
    { key: 'active', header: 'الحالة', render: (c) => COUPON_STATE_LABEL[couponState(c)] },
    {
      key: 'actions', header: '', render: (c) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" onClick={() => setForm(couponToForm(c))}><Pencil className="h-3.5 w-3.5" /></Button>
          <Button size="sm" variant="ghost" onClick={async () => {
            try {
              await service.saveCoupon(formToInput({ ...couponToForm(c), isActive: !c.isActive }));
              load();
            }
            catch (e) { toast.error(e instanceof Error ? e.message : 'فشل.'); }
          }}>{c.isActive ? <CheckCircle2 className="h-3.5 w-3.5 text-success" /> : <span className="text-[10px] font-bold text-muted">تفعيل</span>}</Button>
          <Button size="sm" variant="ghost" title="أثر الكوبون على المبيعات" onClick={async () => { try { const im = service.getCouponImpact(c.id); toast.success(`أثر ${c.code}`, `استخدامات ${im.redemptions} • تكلفة ${currency.format(im.discountCost)} • إيراد بطلباته ${currency.format(im.revenueWithCoupon)} • متوسط فاتورة بطلباته ${im.avgTicketWith == null ? '—' : currency.format(im.avgTicketWith)} مقابل عام ${im.overallAvgTicket == null ? '—' : currency.format(im.overallAvgTicket)} (رفع ${im.liftPct == null ? '—' : `${im.liftPct}%`})`); } catch (e: any) { toast.error(e?.message); } }}><span className="text-[10px] font-bold">أثر</span></Button>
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
            <Button size="sm" onClick={() => setForm({ ...EMPTY_COUPON })}><Plus className="ml-1 h-4 w-4" />كوبون جديد</Button>
            <Button size="sm" variant="ghost" onClick={load}><RefreshCw className="h-4 w-4" /></Button>
          </div>
        }
      />
      {error && <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-xs font-bold text-danger">{error}</div>}

      {abuse.length > 0 && (
        <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger">
          <b>🚨 مؤشرات إساءة استخدام محتملة:</b>
          {abuse.map((a, i) => <span key={i} className="block text-xs">{a.kind}: {a.subject} — {a.count} ({a.detail})</span>)}
        </div>
      )}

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

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'تعديل كوبون' : 'كوبون جديد'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button onClick={save}>حفظ</Button></>}>
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="الكود" required>
                <input className="w-full rounded-lg border px-2 py-1.5 font-mono" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} />
              </FormField>
              <FormField label="النوع">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value as CouponKind })}>
                  <option value="PERCENT">نسبة %</option>
                  <option value="FIXED">مبلغ ثابت</option>
                  <option value="BOGO">اشترِ واحصل (BOGO)</option>
                </select>
              </FormField>
            </div>
            {form.kind === 'PERCENT' && (
              <FormField label="النسبة %">
                <input type="number" min={1} max={100} className="w-full rounded-lg border px-2 py-1.5" value={form.percentValue} onChange={(e) => setForm({ ...form, percentValue: Number(e.target.value) })} />
              </FormField>
            )}
            {form.kind === 'FIXED' && (
              <FormField label="قيمة الخصم">
                <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} />
              </FormField>
            )}
            {form.kind === 'BOGO' && (
              <div className="grid grid-cols-3 gap-3">
                <FormField label="اشترِ (وحدات)"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={form.buyQty} onChange={(e) => setForm({ ...form, buyQty: Math.max(1, Number(e.target.value)) })} /></FormField>
                <FormField label="احصل على (وحدات)"><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={form.getQty} onChange={(e) => setForm({ ...form, getQty: Math.max(1, Number(e.target.value)) })} /></FormField>
                <FormField label="خصم الوحدة الممنوحة %"><input type="number" min={1} max={100} className="w-full rounded-lg border px-2 py-1.5" value={form.getPercent} onChange={(e) => setForm({ ...form, getPercent: Math.min(100, Math.max(1, Number(e.target.value))) })} /></FormField>
              </div>
            )}
            <div className="grid grid-cols-3 gap-3">
              <FormField label="ينطبق على">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.appliesTo} onChange={(e) => setForm({ ...form, appliesTo: e.target.value as CouponScope })}>
                  {(Object.keys(SCOPE_LABEL) as CouponScope[]).map((k) => <option key={k} value={k}>{SCOPE_LABEL[k]}</option>)}
                </select>
              </FormField>
              <FormField label="القناة">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value as RestaurantCouponChannel })}>
                  {(Object.keys(CHANNEL_LABEL) as RestaurantCouponChannel[]).map((k) => <option key={k} value={k}>{CHANNEL_LABEL[k]}</option>)}
                </select>
              </FormField>
              <FormField label="فئة العملاء">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.audience} onChange={(e) => setForm({ ...form, audience: e.target.value as RestaurantCouponAudience })}>
                  {(Object.keys(AUDIENCE_LABEL) as RestaurantCouponAudience[]).map((k) => <option key={k} value={k}>{AUDIENCE_LABEL[k]}</option>)}
                </select>
              </FormField>
            </div>
            {form.appliesTo === 'ITEMS' && (
              <FormField label={`الأصناف المشمولة (${form.menuItemIds.length})`}>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border p-2 text-xs">
                  {menuItems.map((m) => (
                    <label key={m.id} className="flex items-center gap-2"><input type="checkbox" checked={form.menuItemIds.includes(m.id)} onChange={() => setForm({ ...form, menuItemIds: toggleId(form.menuItemIds, m.id) })} />{m.productName}</label>
                  ))}
                  {menuItems.length === 0 && <span className="text-muted">لا توجد أصناف في المنيو.</span>}
                </div>
              </FormField>
            )}
            {form.appliesTo === 'CATEGORIES' && (
              <FormField label={`الفئات المشمولة (${form.categoryIds.length})`}>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border p-2 text-xs">
                  {categories.map((cat) => (
                    <label key={cat.id} className="flex items-center gap-2"><input type="checkbox" checked={form.categoryIds.includes(cat.id)} onChange={() => setForm({ ...form, categoryIds: toggleId(form.categoryIds, cat.id) })} />{cat.name}</label>
                  ))}
                  {categories.length === 0 && <span className="text-muted">لا توجد فئات.</span>}
                </div>
              </FormField>
            )}
            <div className="grid grid-cols-2 gap-3">
              <FormField label="أقصى خصم للاستخدام الواحد">
                <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.maxDiscount ?? ''} onChange={(e) => setForm({ ...form, maxDiscount: numOrNull(e.target.value) })} />
              </FormField>
              <FormField label="حد الاستخدام لكل عميل">
                <input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={form.perCustomerLimit ?? ''} onChange={(e) => setForm({ ...form, perCustomerLimit: numOrNull(e.target.value) })} />
              </FormField>
              <FormField label="ميزانية الحملة الإجمالية (فارغ = بلا حد)">
                <input type="number" min={0} step="0.01" className="w-full rounded-lg border px-2 py-1.5" value={form.budget ?? ''} onChange={(e) => setForm({ ...form, budget: numOrNull(e.target.value) })} />
              </FormField>
              <FormField label="أولوية التطبيق عند الجمع (الأعلى أولًا)">
                <input type="number" step="1" className="w-full rounded-lg border px-2 py-1.5" value={form.priority} onChange={(e) => setForm({ ...form, priority: Number(e.target.value) || 0 })} />
              </FormField>
              <FormField label="اسم الحملة">
                <input className="w-full rounded-lg border px-2 py-1.5" value={form.campaignName} onChange={(e) => setForm({ ...form, campaignName: e.target.value })} placeholder="مثال: افتتاح، شتاء…" />
              </FormField>
            </div>
            <FormField label="مقصور على مستوى ولاء">
              <select className="w-full rounded-lg border px-2 py-1.5" value={form.requiredTierId} onChange={(e) => setForm({ ...form, requiredTierId: e.target.value })}>
                <option value="">كل المستويات</option>
                {tiers.map((t) => <option key={t.id} value={t.id}>{t.name} (من {t.minPoints} نقطة)</option>)}
              </select>
            </FormField>
            <label className="flex items-center gap-2 text-xs font-bold"><input type="checkbox" checked={form.stackable} onChange={(e) => setForm({ ...form, stackable: e.target.checked })} />يمكن جمعه مع عروض أخرى (عند التعطيل لا يُجمع مع أي عرض آخر)</label>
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
