import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useToast } from '../../../components/ui/Toast';
import { localDateString } from '../../../utils/shared/date';
import {
  RestaurantWorkforcePlanService,
  type AreaCapacities,
  type AreaProductivityRow,
  type ShiftPlanResult,
  type ShiftStaffingSuggestion,
} from '../../../services/domains/restaurant/RestaurantWorkforcePlanService';
import { createRoutedRestaurantWorkforcePlanService } from '../../../services/domains/restaurant/restaurantOpsLanOps';

const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const STATUS_LABEL: Record<AreaProductivityRow['status'], { label: string; tone: string }> = {
  OVERLOADED: { label: 'ضغط زائد', tone: 'text-danger' },
  BALANCED: { label: 'متوازن', tone: 'text-success' },
  UNDERUSED: { label: 'طاقة غير مستغلة', tone: 'text-warning' },
  NO_DATA: { label: 'لا جدول منشور', tone: 'text-ink-secondary' },
};

function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDateString(d);
}

export const StaffPlanningTab: React.FC<{ canManage: boolean; onApplied: () => void }> = ({ canManage, onApplied }) => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantWorkforcePlanService(), []);
  const [weekday, setWeekday] = useState<'ALL' | number>('ALL');
  const [plan, setPlan] = useState<ShiftPlanResult | null>(null);
  const [productivity, setProductivity] = useState<AreaProductivityRow[]>([]);
  const [from, setFrom] = useState(daysAgo(30));
  const [to, setTo] = useState(localDateString());
  const [busy, setBusy] = useState(false);
  const [capForm, setCapForm] = useState<AreaCapacities | null>(null);

  const load = useCallback(() => {
    try {
      setPlan(service.suggestShiftStaffing({ weekday: weekday === 'ALL' ? null : weekday }));
      setProductivity(service.getAreaProductivity(from, to));
    } catch (e) {
      toast.error('تعذر تحميل التخطيط الذكي', e instanceof Error ? e.message : String(e));
    }
  }, [service, weekday, from, to, toast]);
  useEffect(() => { load(); }, [load]);

  const apply = async (rows: ShiftStaffingSuggestion[]) => {
    setBusy(true);
    try {
      const result = await service.applyShiftStaffing(rows.map((r) => ({ area: r.area, shiftId: r.shiftId, count: r.suggested })));
      if (result.skipped.length) toast.warning(`طُبّق ${result.applied} وتعذر ${result.skipped.length}`, result.skipped.map((s) => s.reason).join(' — '));
      else toast.success(`تم تطبيق ${result.applied} احتياج`);
      onApplied(); load();
    } catch (e) {
      toast.error('تعذر التطبيق', e instanceof Error ? e.message : String(e));
    } finally { setBusy(false); }
  };

  const saveCapacities = async () => {
    if (!capForm) return;
    try {
      await service.setCapacities(capForm);
      toast.success('تم حفظ طاقة الأقسام');
      setCapForm(null); load();
    } catch (e) { toast.error('تعذر الحفظ', e instanceof Error ? e.message : String(e)); }
  };

  const changed = (plan?.suggestions ?? []).filter((s) => s.suggested > 0 && s.delta !== 0);

  return (
    <div className="space-y-4">
      {capForm && (
        <Card className="border border-primary p-4">
          <div className="mb-1 font-semibold">طاقة الفرد في الساعة لكل قسم</div>
          <p className="mb-3 text-xs text-ink-secondary">تحدد كم يستطيع موظف واحد إنجازه في الساعة؛ تعتمد عليها اقتراحات العمالة ونسبة الاستغلال. قدّرها من خبرة مطبخك وصالتك.</p>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            {([
              ['kitchenItemsPerCookHour', 'المطبخ — أصناف/ساعة لكل طاهٍ'],
              ['ordersPerWaiterHour', 'الصالة — طلبات/ساعة لكل نادل'],
              ['ordersPerCashierHour', 'الكاشير — طلبات/ساعة'],
              ['deliveriesPerDriverHour', 'التوصيل — توصيلات/ساعة لكل مندوب'],
            ] as const).map(([key, label]) => (
              <label key={key} className="space-y-1 text-xs text-ink-secondary">{label}
                <input type="number" min={0.1} max={1000} step="0.5" className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink"
                  value={capForm[key]} onChange={(e) => setCapForm({ ...capForm, [key]: Number(e.target.value) })} />
              </label>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <Button variant="primary" onClick={saveCapacities}>حفظ</Button>
            <Button variant="secondary" onClick={() => setCapForm(null)}>إلغاء</Button>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="font-semibold">اقتراح العمالة لكل وردية حسب الطلب المتوقع</div>
            <p className="text-xs text-ink-secondary">
              مبني على متوسط آخر {plan?.weeksUsed ?? 0} أسبوع من الطلبات الفعلية، عند ذروة كل وردية
              (مطبخ {plan?.capacities.kitchenItemsPerCookHour} صنف/ساعة، نادل {plan?.capacities.ordersPerWaiterHour} طلب/ساعة،
              كاشير {plan?.capacities.ordersPerCashierHour}، توصيل {plan?.capacities.deliveriesPerDriverHour}).
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select className="rounded-lg border border-line bg-white px-3 py-2 text-sm" value={String(weekday)}
              onChange={(e) => setWeekday(e.target.value === 'ALL' ? 'ALL' : Number(e.target.value))}>
              <option value="ALL">أعلى احتياج في الأسبوع</option>
              {WEEKDAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}
            </select>
            {canManage && <Button variant="secondary" onClick={() => plan && setCapForm({ ...plan.capacities })}>طاقة الأقسام</Button>}
            {canManage && <Button variant="primary" disabled={busy || changed.length === 0} onClick={() => apply(changed)}>تطبيق كل الاقتراحات ({changed.length})</Button>}
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-right text-sm">
            <thead className="bg-surface-muted text-ink-secondary">
              <tr><th className="px-3 py-2">الوردية</th><th className="px-3 py-2">المنطقة</th><th className="px-3 py-2">المقترح</th><th className="px-3 py-2">الحالي</th><th className="px-3 py-2">الفرق</th><th className="px-3 py-2">ساعة الذروة</th><th className="px-3 py-2" /></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {(plan?.suggestions ?? []).map((s) => (
                <tr key={`${s.area}|${s.shiftId}`}>
                  <td className="px-3 py-2">{s.shiftName}</td>
                  <td className="px-3 py-2">{s.areaLabel}</td>
                  <td className="px-3 py-2 font-semibold">{s.suggested}</td>
                  <td className="px-3 py-2">{s.current}</td>
                  <td className={`px-3 py-2 font-bold ${s.delta > 0 ? 'text-danger' : s.delta < 0 ? 'text-warning' : 'text-success'}`}>{s.delta > 0 ? `+${s.delta}` : s.delta}</td>
                  <td className="px-3 py-2">{s.peakHour == null ? '—' : `${String(s.peakHour).padStart(2, '0')}:00 (${s.peakLoad}/ساعة)`}</td>
                  <td className="px-3 py-2">{canManage && s.suggested > 0 && s.delta !== 0 && (
                    <Button size="sm" variant="secondary" disabled={busy} onClick={() => apply([s])}>تطبيق</Button>
                  )}</td>
                </tr>
              ))}
              {plan && plan.suggestions.length === 0 && (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-ink-secondary">لا توجد طلبات كافية أو ورديات نشطة لاقتراح العمالة.</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-ink-secondary">«الفرق» موجب = الاحتياج الحالي أقل من المقترح. التطبيق يحدّث احتياج العمالة فقط، ولا يعيّن موظفين.</p>
      </Card>

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <div className="font-semibold">إنتاجية الأقسام (على ساعات العمل المجدولة)</div>
          <div className="flex items-center gap-2 text-sm">
            من <input type="date" className="rounded-lg border border-line bg-white px-2 py-1" value={from} onChange={(e) => setFrom(e.target.value)} />
            إلى <input type="date" className="rounded-lg border border-line bg-white px-2 py-1" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-right text-sm">
            <thead className="bg-surface-muted text-ink-secondary">
              <tr><th className="px-3 py-2">القسم</th><th className="px-3 py-2">ساعات العمل</th><th className="px-3 py-2">الإنتاج</th><th className="px-3 py-2">لكل ساعة عمل</th><th className="px-3 py-2">الاستغلال</th><th className="px-3 py-2">الحالة</th></tr>
            </thead>
            <tbody className="divide-y divide-line">
              {productivity.map((r) => (
                <tr key={r.area}>
                  <td className="px-3 py-2 font-medium">{r.areaLabel}</td>
                  <td className="px-3 py-2">{r.staffHours}</td>
                  <td className="px-3 py-2">{r.output} {r.outputUnit}</td>
                  <td className="px-3 py-2">{r.staffHours ? r.outputPerStaffHour : '—'}</td>
                  <td className="px-3 py-2">{r.staffHours ? `${r.utilizationPct}%` : '—'}</td>
                  <td className={`px-3 py-2 font-semibold ${STATUS_LABEL[r.status].tone}`}>{STATUS_LABEL[r.status].label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-2 text-[11px] text-ink-secondary">الاستغلال = إنتاج الساعة الفعلي ÷ طاقة الفرد المفترضة. أقل من 40% طاقة غير مستغلة، وأكثر من 100% ضغط زائد. يعتمد على الجداول المنشورة.</p>
      </Card>
    </div>
  );
};
