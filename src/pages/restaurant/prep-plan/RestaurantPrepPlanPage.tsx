import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Save, CheckCircle2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import type { PrepItem, PrepPlan, PrepShortfall, PlanComparisonRow, IntradayAdjustment } from '../../../services/domains/restaurant/RestaurantPrepPlanService';
import { createRoutedRestaurantPrepPlanService } from '../../../services/domains/restaurant/restaurantPrepPlanLanOps';

const nf = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'rounded-lg border bg-surface px-3 py-2 text-sm';
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10); };

export const RestaurantPrepPlanPage: React.FC = () => {
  const toast = useToast();
  const canManage = usePermission()('restaurant.kitchen.manage');
  const service = useMemo(() => createRoutedRestaurantPrepPlanService(), []);
  const [date, setDate] = useState(tomorrow());
  const [weeks, setWeeks] = useState(4);
  const [plan, setPlan] = useState<PrepPlan | null>(null);
  const [items, setItems] = useState<PrepItem[]>([]);
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(true);
  const [shortfalls, setShortfalls] = useState<PrepShortfall[]>([]);
  const [holidayLabel, setHolidayLabel] = useState('');
  const [holidayBoost, setHolidayBoost] = useState(0);
  const [comparison, setComparison] = useState<PlanComparisonRow[]>([]);
  const [intraday, setIntraday] = useState<IntradayAdjustment[]>([]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const saved = service.getPlan(date);
      const p = saved ?? service.suggest(date, weeks, { holidayLabel: holidayLabel || undefined, holidayBoostPct: holidayBoost || undefined });
      setPlan(p); setItems(p.items); setNotes(p.notes ?? '');
      setShortfalls(saved ? service.getShortfalls(date) : []);
    } catch (e) { toast.error('تعذر تحميل خطة التحضير', e instanceof Error ? e.message : undefined); } finally { setLoading(false); }
  }, [service, date, weeks, holidayLabel, holidayBoost, toast]);
  useEffect(() => { load(); }, [load]);

  const locked = plan?.status === 'DONE';
  const setQty = (id: string, key: 'plannedQty' | 'preparedQty', v: string) =>
    setItems((cur) => cur.map((i) => i.menuItemId === id ? { ...i, [key]: v === '' ? (key === 'preparedQty' ? null : 0) : Math.max(0, Number(v)) } : i));

  const ingredients = plan?.ingredients ?? [];

  const save = async () => {
    try {
      await service.savePlan({ planDate: date, notes, holidayLabel: plan?.holidayLabel ?? (holidayLabel || undefined), seasonalityFactor: plan?.seasonalityFactor ?? undefined, expectedGuests: plan?.expectedGuests ?? undefined, laborMinutes: plan?.laborMinutes ?? undefined, items: items.map((i) => ({ menuItemId: i.menuItemId, forecastQty: i.forecastQty, plannedQty: i.plannedQty, stationName: i.stationName, startTime: i.startTime, byHour: i.byHour })) });
      toast.success('تم حفظ الخطة'); load();
    } catch (e) { toast.error('تعذر حفظ الخطة', e instanceof Error ? e.message : undefined); }
  };
  const complete = async () => {
    if (!plan?.id) return;
    try {
      await service.completePlan(plan.id, items.map((i) => ({ menuItemId: i.menuItemId, preparedQty: i.preparedQty ?? i.plannedQty })));
      toast.success('أُغلقت الخطة'); load();
    } catch (e) { toast.error('تعذر إغلاق الخطة', e instanceof Error ? e.message : undefined); }
  };

  const buy = async () => {
    try {
      const r = await service.createPurchaseRequest(date);
      toast.success(`أُنشئ طلب شراء بـ ${r.items} صنف`);
    } catch (e) { toast.error('تعذر إنشاء طلب الشراء', e instanceof Error ? e.message : undefined); }
  };

  const total = items.reduce((s, i) => s + i.plannedQty, 0);
  const noRecipe = items.filter((i) => !i.hasRecipe).length;

  return (
    <div className="space-y-4">
      <PageHeader title="خطة التحضير" description="توقّع مبيعات اليوم من نفس اليوم في الأسابيع السابقة، ثم احتياج المكوّنات من الوصفات النشطة." />
      <div className="grid gap-3 sm:grid-cols-4">
        <StatCard label="أصناف الخطة" value={String(items.length)} tone="default" />
        <StatCard label="إجمالي الحصص" value={nf.format(total)} tone="default" />
        <StatCard label="أصناف بلا وصفة" value={String(noRecipe)} tone={noRecipe ? 'warning' : 'success'} />
        <StatCard label="الحالة" value={locked ? 'مكتملة' : plan?.id ? (plan.approvedAt ? 'معتمدة' : 'مسودة محفوظة') : 'اقتراح'} tone={locked || plan?.approvedAt ? 'success' : 'default'} />
        <StatCard label="العمالة اللازمة" value={plan?.laborMinutes != null ? `${nf.format(plan.laborMinutes)} دقيقة (${plan.cooksNeeded ?? '—'} طباخ)` : '—'} tone="default" />
        <StatCard label="حجوزات متوقعة" value={plan?.expectedGuests != null ? `${plan.expectedGuests} ضيف` : '—'} tone="default" />
        <StatCard label="العامل الموسمي" value={plan?.seasonalityFactor != null ? `×${nf.format(plan.seasonalityFactor)}` : '—'} hint={plan?.holidayLabel ?? undefined} tone="default" />
      </div>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-end gap-3">
          <FormField label="تاريخ التحضير"><input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} /></FormField>
          <FormField label="أسابيع الاعتماد"><input type="number" min={1} max={12} className={`${inputCls} w-24`} value={weeks} onChange={(e) => setWeeks(Number(e.target.value) || 4)} /></FormField>
          <FormField label="مناسبة/عطلة"><input className={inputCls} value={holidayLabel} onChange={(e) => setHolidayLabel(e.target.value)} placeholder="مثال: عيد، مباراة" /></FormField>
          <FormField label="أثر المناسبة %"><input type="number" min={-50} max={200} className={`${inputCls} w-24`} value={holidayBoost} onChange={(e) => setHolidayBoost(Number(e.target.value) || 0)} /></FormField>
          <Button variant="secondary" leadingIcon={<RefreshCw size={14} />} onClick={load}>تحديث</Button>
          {canManage && !locked && <Button variant="primary" leadingIcon={<Save size={14} />} onClick={save} disabled={!items.length}>حفظ الخطة</Button>}
          {canManage && plan?.id && !locked && !plan.approvedAt && <Button variant="secondary" onClick={async () => { try { await service.approvePlan(plan.id!); toast.success('اعتمدت الخطة من رئيس المطبخ'); load(); } catch (e) { toast.error('تعذر الاعتماد', e instanceof Error ? e.message : undefined); } }}>اعتماد الخطة</Button>}
          {canManage && plan?.id && !locked && <Button variant="primary" leadingIcon={<CheckCircle2 size={14} />} onClick={complete}>إغلاق بالكميات المحضّرة</Button>}
          <Button variant="secondary" onClick={() => { try { setIntraday(service.refreshIntraday(date)); } catch (e) { toast.error('تعذر التحديث اللحظي', e instanceof Error ? e.message : undefined); } }}>تحديث أثناء اليوم</Button>
          <Button variant="secondary" onClick={() => { try { setComparison(service.getPlanComparison(date)); } catch (e) { toast.error('تعذر المقارنة', e instanceof Error ? e.message : undefined); } }}>مخطط × محضّر × مباع</Button>
        </div>
        {loading ? <LoadingState /> : items.length === 0 ? <div className="text-sm text-muted">لا توجد مبيعات سابقة لهذا اليوم من الأسبوع لبناء توقع.</div> : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>التوقع</th><th>المخطط</th><th>المحضّر</th><th>المحطة</th><th>وقت البدء</th><th>وصفة</th><th>عوامل التوقع</th></tr></thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.menuItemId} className="border-t">
                  <td className="p-1.5 font-semibold">{i.productName}</td>
                  <td>{nf.format(i.forecastQty)}</td>
                  <td><input type="number" min={0} disabled={locked || !canManage} className={`${inputCls} w-24`} value={i.plannedQty} onChange={(e) => setQty(i.menuItemId, 'plannedQty', e.target.value)} /></td>
                  <td><input type="number" min={0} disabled={locked || !canManage || !plan?.id} className={`${inputCls} w-24`} value={i.preparedQty ?? ''} onChange={(e) => setQty(i.menuItemId, 'preparedQty', e.target.value)} /></td>
                  <td>{i.stationName ?? '—'}</td><td>{i.startTime ?? '—'}</td>
                  <td className={i.hasRecipe ? 'text-success' : 'text-warning'}>{i.hasRecipe ? 'نعم' : 'لا'}</td>
                  <td className="max-w-[260px] text-[11px] text-muted">{(i.forecastFactors ?? []).join(' • ')}{i.byHour?.length ? ` — ذروة ${i.byHour.reduce((m, h) => h.expectedQty > m.expectedQty ? h : m, i.byHour[0]).hour}:00` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <div className="mt-3"><FormField label="ملاحظات"><input className={`${inputCls} w-full`} value={notes} disabled={locked} onChange={(e) => setNotes(e.target.value)} /></FormField></div>
      </Card>
      <Card className="p-4">
        <h3 className="mb-2 font-semibold">احتياج المكوّنات {plan?.id ? '(للخطة المحفوظة)' : '(للاقتراح)'}</h3>
        {ingredients.length === 0 ? <div className="text-sm text-muted">لا توجد مكوّنات (تأكد من وجود وصفات نشطة).</div> : (
          <table className="w-full text-sm">
            <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المكوّن</th><th>الكمية المطلوبة</th><th>الوحدة</th></tr></thead>
            <tbody>{ingredients.map((g) => <tr key={`${g.productId}${g.unit}`} className="border-t"><td className="p-1.5 font-semibold">{g.productName}</td><td>{nf.format(g.requiredQty)}</td><td>{g.unit ?? '—'}</td></tr>)}</tbody>
          </table>
        )}
        {plan?.id && (
          <div className="mt-3 rounded-lg border p-3">
            <div className="mb-1 flex items-center justify-between">
              <h4 className="text-sm font-semibold">العجز عن المخزون الحالي</h4>
              {canManage && shortfalls.length > 0 && <Button size="sm" variant="primary" onClick={buy}>إنشاء طلب شراء</Button>}
            </div>
            {shortfalls.length === 0 ? <div className="text-xs text-success">المخزون يغطي احتياج الخطة.</div> : (
              <table className="w-full text-sm">
                <thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المكوّن</th><th>المطلوب+احتياطي</th><th>المتاح الصالح</th><th>وارد مؤكد</th><th>مستبعد لانتهاء الصلاحية</th><th>العجز</th></tr></thead>
                <tbody>{shortfalls.map((s) => <tr key={s.productId} className="border-t"><td className="p-1.5 font-semibold">{s.productName}</td><td>{nf.format(s.required)}</td><td>{nf.format(s.available)}</td><td>{nf.format(s.incomingQty ?? 0)}</td><td>{nf.format(s.expiredExcludedQty ?? 0)}</td><td className="font-bold text-danger">{nf.format(s.shortfall)}</td></tr>)}</tbody>
              </table>
            )}
          </div>
        )}
        <p className="mt-2 text-xs text-muted">الاحتياج محسوب على الكميات المخطط لها وقت التحميل/الحفظ؛ احفظ الخطة بعد تعديل الكميات لتحديثه. العجز يُحسب بعد استبعاد الدفعات المنتهية قبل تاريخ الخطة وإضافة الوارد المؤكد واحتياطي الحد الأدنى.</p>
      </Card>
      {plan?.byStation && plan.byStation.length > 0 && (
        <Card className="p-4"><h3 className="mb-2 font-semibold">الكميات والعمالة حسب المحطة</h3>
          <table className="w-full text-sm"><thead><tr className="text-right text-xs text-muted"><th className="p-1.5">المحطة</th><th>أصناف</th><th>حصص مخططة</th><th>دقائق تحضير</th></tr></thead>
          <tbody>{plan.byStation.map((s) => <tr key={s.station} className="border-t"><td className="p-1.5 font-semibold">{s.station}</td><td>{s.items}</td><td>{nf.format(s.plannedQty)}</td><td>{nf.format(s.laborMinutes)}</td></tr>)}</tbody></table></Card>
      )}
      {intraday.length > 0 && (
        <Card className="p-4"><h3 className="mb-2 font-semibold">تحديث الخطة أثناء اليوم (وتيرة المبيعات الفعلية)</h3>
          <table className="w-full text-sm"><thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>مخطط</th><th>بِيع حتى الآن</th><th>متوقع بقية اليوم</th><th>مقترح</th><th>ملاحظة</th></tr></thead>
          <tbody>{intraday.map((r) => <tr key={r.menuItemId} className="border-t"><td className="p-1.5 font-semibold">{r.productName}</td><td>{nf.format(r.plannedQty)}</td><td>{nf.format(r.soldSoFar)}</td><td>{nf.format(r.expectedRestOfDay)}</td><td className="font-bold">{nf.format(r.suggestedPlannedQty)}</td><td className="text-xs text-muted">{r.note}</td></tr>)}</tbody></table></Card>
      )}
      {comparison.length > 0 && (
        <Card className="p-4"><h3 className="mb-2 font-semibold">مقارنة المخطط × المحضّر × المباع × المتبقي/الهالك</h3>
          <table className="w-full text-sm"><thead><tr className="text-right text-xs text-muted"><th className="p-1.5">الصنف</th><th>مخطط</th><th>محضّر</th><th>مباع</th><th>متبقي</th><th>انحراف التحضير</th></tr></thead>
          <tbody>{comparison.map((r) => <tr key={r.menuItemId} className="border-t"><td className="p-1.5 font-semibold">{r.productName}</td><td>{nf.format(r.plannedQty)}</td><td>{r.preparedQty === null ? '—' : nf.format(r.preparedQty)}</td><td>{nf.format(r.soldQty)}</td><td className={r.leftoverQty && r.leftoverQty > 0 ? 'font-bold text-warning' : ''}>{r.leftoverQty === null ? '—' : nf.format(r.leftoverQty)}</td><td>{r.variancePct === null ? '—' : `${nf.format(r.variancePct)}%`}</td></tr>)}</tbody></table></Card>
      )}
    </div>
  );
};
