import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import { TIPS_METHOD_LABELS, type TipEmployeeOption, type TipsDistributionMethod, type TipsSummary } from '../../../services/domains/restaurant/RestaurantWaiterPayService';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';
import { localDateString } from '../../../utils/shared/date';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });

/** الإكراميات الفعلية المسجّلة عند الدفع + توزيعها على موظفين كعمولات معلّقة في الموارد البشرية. */
export const TipsDistributionPanel: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantService(), []);
  const today = localDateString();
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const [summary, setSummary] = useState<TipsSummary | null>(null);
  const [employees, setEmployees] = useState<TipEmployeeOption[]>([]);
  const [allowed, setAllowed] = useState(true);
  const [waitersPct, setWaitersPct] = useState(70);
  const [servicePct, setServicePct] = useState(0);
  const [method, setMethod] = useState<TipsDistributionMethod>('FIXED');
  const [waiters, setWaiters] = useState<Set<string>>(new Set());
  const [kitchen, setKitchen] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    try {
      setSummary(service.getTipsSummary(from, to));
      setEmployees(service.getTipEligibleEmployees());
      setAllowed(true);
    } catch { setAllowed(false); }
  }, [service, from, to]);
  useEffect(load, [load]);

  if (!allowed) return null;

  const toggle = (set: Set<string>, setter: (s: Set<string>) => void, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id); else next.add(id);
    setter(next);
  };

  const serviceShare = ((summary?.serviceCharge ?? 0) * servicePct) / 100;
  const total = (summary?.totalTips ?? 0) + serviceShare;
  const waitersShare = (total * waitersPct) / 100;
  const kitchenShare = total - waitersShare;

  const distribute = async () => {
    setBusy(true);
    try {
      const r = await routeRestaurant(service, 'distributeTips', {
        from, to, method, serviceChargePct: servicePct, waitersPct, waiterEmployeeIds: [...waiters], kitchenEmployeeIds: [...kitchen],
      });
      toast.success(`تم توزيع ${currency.format(r.total)} على ${r.people} موظف — العمولات بانتظار الاعتماد في الموارد البشرية`);
      setWaiters(new Set()); setKitchen(new Set());
      load();
    } catch (e: any) { toast.error('تعذر توزيع الإكراميات', e?.message); }
    finally { setBusy(false); }
  };

  const picker = (title: string, set: Set<string>, setter: (s: Set<string>) => void, other: Set<string>) => (
    <div>
      <div className="mb-1 text-xs font-bold">{title} ({set.size})</div>
      <div className="max-h-40 space-y-1 overflow-auto rounded-lg border p-2 text-xs">
        {employees.length === 0 && <div className="text-[var(--cerami-muted)]">لا يوجد موظفون نشطون</div>}
        {employees.map((e) => (
          <label key={e.id} className="flex items-center gap-2">
            <input type="checkbox" checked={set.has(e.id)} disabled={other.has(e.id)} onChange={() => toggle(set, setter, e.id)} />
            {e.name}
          </label>
        ))}
      </div>
    </div>
  );

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold">الإكراميات الفعلية وتوزيعها على الموظفين</h3>
        <div className="flex items-center gap-2 text-xs">
          <input type="date" className="rounded-lg border px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} />
          <span>→</span>
          <input type="date" className="rounded-lg border px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-4 rounded-xl bg-[var(--cerami-surface-2)] p-3 text-xs">
        <div>إكراميات غير موزعة: <b className="text-primary">{currency.format(summary?.totalTips ?? 0)}</b> ({summary?.ordersCount ?? 0} طلب)</div>
        <div>رسوم خدمة غير موزعة: <b>{currency.format(summary?.serviceCharge ?? 0)}</b></div>
        {summary?.byWaiter.map((w) => (
          <div key={w.waiterId ?? 'none'}>{w.waiterName}: <b>{currency.format(w.tips)}</b></div>
        ))}
      </div>
      {(total > 0 || (summary?.totalTips ?? 0) > 0) ? (
        <>
          <label className="mb-3 block text-xs">
            <span className="mb-1 block font-medium">سياسة التوزيع</span>
            <select className="w-full rounded-lg border px-2 py-1.5 md:w-1/2" value={method} onChange={(e) => setMethod(e.target.value as TipsDistributionMethod)}>
              {(Object.keys(TIPS_METHOD_LABELS) as TipsDistributionMethod[]).map((m) => <option key={m} value={m}>{TIPS_METHOD_LABELS[m]}</option>)}
            </select>
            <span className="mt-2 block font-medium">نسبة الخدمة الموزعة على الطاقم (%)</span>
            <input type="number" min={0} max={100} className="w-full rounded-lg border px-2 py-1.5 md:w-1/2" value={servicePct} onChange={(e) => setServicePct(Math.min(100, Math.max(0, Number(e.target.value))))} />
            <span className="mt-1 block text-[var(--cerami-muted)]">تُضاف حصة {servicePct}% من رسوم الخدمة ({currency.format(serviceShare)}) إلى وعاء التوزيع.</span>
            <span className="mt-1 block text-[var(--cerami-muted)]">تُدوَّن السياسة المختارة في ملاحظة كل عمولة لتسهيل المراجعة.</span>
          </label>
          <div className="mb-3 grid gap-3 md:grid-cols-3">
            <label className="text-xs">
              <span className="mb-1 block font-medium">نسبة الصالة (%)</span>
              <input type="number" min={0} max={100} disabled={method === 'PARTICIPATION'} className="w-full rounded-lg border px-2 py-1.5" value={waitersPct}
                onChange={(e) => setWaitersPct(Math.min(100, Math.max(0, Number(e.target.value))))} />
              <span className="mt-1 block text-[var(--cerami-muted)]">الصالة {currency.format(waitersShare)} — المطبخ {currency.format(kitchenShare)}</span>
            </label>
            {picker('موظفو الصالة', waiters, setWaiters, kitchen)}
            {picker('موظفو المطبخ', kitchen, setKitchen, waiters)}
          </div>
          <Button size="sm" variant="primary" loading={busy} onClick={distribute}>توزيع كعمولات معلّقة</Button>
        </>
      ) : <div className="text-xs text-[var(--cerami-muted)]">لا توجد إكراميات غير موزعة في هذه الفترة.</div>}
    </Card>
  );
};
