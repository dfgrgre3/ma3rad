import React, { useEffect, useState } from 'react';
import { BadgePercent, HandCoins, Target, Users, UtensilsCrossed, Wallet } from 'lucide-react';
import { Card } from '../../../../components/ui/Card';
import { Button } from '../../../../components/ui/Button';
import { ItemGate } from '../itemGate';
import { fmt } from '../dashboardHelpers';
import { loadPeriodTarget, savePeriodTarget, targetRangeKey } from '../dashboardTargets';
import type { RestaurantDashboardContext } from '../useRestaurantDashboard';

interface Props {
  ctx: RestaurantDashboardContext;
}

const pct = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? '—' : `${fmt(v)}%`);

export const DashboardProfitabilitySection: React.FC<Props> = ({ ctx }) => {
  const {
    branchId, can, canFinance, cogs, contributionMargin, contributionPct, expenseRatioPct,
    foodCostPctInvoice, foodCostPctRecipe, grossProfit, invoiceCogs, laborCost, laborPct,
    navigate, overview, range, waste, wastePct,
  } = ctx;

  const rangeKey = targetRangeKey(range.from, range.to);
  const [targetInput, setTargetInput] = useState('');
  const [savedTarget, setSavedTarget] = useState<number | null>(null);

  useEffect(() => {
    const stored = loadPeriodTarget(branchId, rangeKey);
    setSavedTarget(stored);
    setTargetInput(stored != null ? String(stored) : '');
  }, [branchId, rangeKey]);

  if (!overview) return null;

  const netSales = overview.netSales;
  const achievement = savedTarget != null && savedTarget > 0 ? (netSales / savedTarget) * 100 : null;
  const remaining = savedTarget != null ? Math.max(0, savedTarget - netSales) : null;
  const canPayroll = can('payroll.view');

  const saveTarget = () => {
    const amount = Number(targetInput);
    const valid = Number.isFinite(amount) && amount > 0 ? amount : null;
    savePeriodTarget(branchId, rangeKey, valid);
    setSavedTarget(valid);
  };

  const cards = [
    {
      id: 'prof.foodCost', label: 'Food Cost — تكلفة الطعام', icon: <UtensilsCrossed className="h-4 w-4" />,
      value: foodCostPctInvoice == null || !canFinance ? '—' : pct(foodCostPctInvoice),
      hint: !canFinance ? 'يتطلب صلاحية مالية المطعم'
        : invoiceCogs != null ? `تكلفة مخزون الفواتير ${fmt(invoiceCogs)} من صافي المبيعات${foodCostPctRecipe != null ? ` · وحسب الوصفات ${pct(foodCostPctRecipe)} (تغطية ${cogs.coveragePct == null ? '—' : `${fmt(cogs.coveragePct)}%`})` : ''}`
        : 'لا توجد تكلفة فواتير مسجلة بعد',
      glyph: true as const, onOpen: () => navigate('/restaurant/menu-engineering'),
    },
    {
      id: 'prof.labor', label: 'Labor Cost — تكلفة العمالة', icon: <Users className="h-4 w-4" />,
      value: laborCost == null ? '—' : fmt(laborCost),
      hint: !canPayroll ? 'يتطلب صلاحية الرواتب (payroll.view)'
        : laborCost == null ? 'لا توجد كشوف رواتب معتمدة لأشهر هذه الفترة بعد'
        : `تمثل ${pct(laborPct)} من صافي المبيعات (رواتب معتمدة لأشهر الفترة)`,
      glyph: false as const, onOpen: () => navigate('/restaurant/branch-comparison'),
    },
    {
      id: 'prof.contribution', label: 'هامش المساهمة', icon: <BadgePercent className="h-4 w-4" />,
      value: contributionMargin == null || !canFinance ? '—' : fmt(contributionMargin),
      hint: contributionMargin == null ? 'مجمل الربح − العمالة (يحتاج رواتب معتمدة)' : `مجمل الربح − العمالة · ${pct(contributionPct)} من صافي المبيعات`,
      glyph: false as const, onOpen: () => navigate('/restaurant/reports'),
    },
    {
      id: 'prof.expenseRatio', label: 'نسبة المصروفات', icon: <Wallet className="h-4 w-4" />,
      value: expenseRatioPct == null ? '—' : pct(expenseRatioPct),
      hint: overview.expensesTotal === null ? 'يتطلب صلاحية عرض المصروفات'
        : waste != null ? `مصروفات ${fmt(overview.expensesTotal)} · والهالك المعتمد ${fmt(waste.value)} (${pct(wastePct)})`
        : `مصروفات الفترة ${fmt(overview.expensesTotal)} من صافي المبيعات`,
      glyph: true as const, onOpen: () => navigate('/restaurant/waste'),
    },
  ];

  return (
    <Card className="p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-extrabold"><HandCoins className="h-4 w-4" />الربحية والتكلفة والهدف</h3>
        <span className="text-[10px] text-muted">
          مجمل الربح: <b>{grossProfit == null || !canFinance ? '—' : fmt(grossProfit)}</b>
          {' '}· مقارنة بالفترة السابقة: <b>{overview.comparison?.salesDeltaPct == null ? 'لا توجد' : `${fmt(overview.comparison.salesDeltaPct)}%`}</b>
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {cards.map((c) => (
          <ItemGate key={c.id} id={c.id}>
            <button
              type="button" onClick={c.onOpen}
              className="w-full rounded-xl border bg-surface p-3 text-right transition hover:border-[var(--win-accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--win-accent)]"
            >
              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted">
                <span aria-hidden="true">{c.icon}</span><span>{c.label}</span>
              </div>
              <div className="mt-1 text-xl font-extrabold">{c.value}</div>
              <div className="mt-0.5 text-[10px] leading-4 text-muted">{c.hint}</div>
              <div className="mt-1 text-[10px] font-bold text-[var(--win-accent)]">عرض التفاصيل</div>
            </button>
          </ItemGate>
        ))}
      </div>

      <ItemGate id="prof.target">
        <div className="mt-3 rounded-xl border p-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex items-center gap-1.5 text-xs font-extrabold"><Target className="h-4 w-4" />هدف مبيعات الفترة (ميزانية المبيعات)</span>
            <input
              type="number" min={0} step="any" className="w-36 rounded-lg border px-2 py-1.5 text-xs"
              value={targetInput} onChange={(e) => setTargetInput(e.target.value)}
              placeholder="أدخل هدف صافي المبيعات" aria-label="هدف صافي مبيعات الفترة"
            />
            <Button size="sm" variant="secondary" onClick={saveTarget}>حفظ الهدف</Button>
            {savedTarget != null && <Button size="sm" variant="ghost" onClick={() => { savePeriodTarget(branchId, rangeKey, null); setSavedTarget(null); setTargetInput(''); }}>مسح</Button>}
          </div>
          {achievement != null && savedTarget != null ? (
            <div className="mt-2">
              <div className="h-2.5 overflow-hidden rounded-full bg-surface-muted" role="progressbar" aria-valuenow={Math.min(100, Math.round(achievement))} aria-valuemin={0} aria-valuemax={100} aria-label="نسبة تحقيق الهدف">
                <div className={`h-full rounded-full ${achievement >= 100 ? 'bg-success' : achievement >= 70 ? 'bg-warning' : 'bg-danger'}`} style={{ width: `${Math.min(100, achievement)}%` }} />
              </div>
              <p className="mt-1 text-[11px] text-muted">
                حققت <b className={achievement >= 100 ? 'text-success' : 'text-warning'}>{fmt(achievement)}%</b> من الهدف ({fmt(savedTarget)}) —
                {remaining != null && remaining > 0 ? `المتبقي ${fmt(remaining)} من صافي المبيعات ${fmt(netSales)}` : 'تم تجاوز الهدف'}.
                المصروفات الحالية {overview.expensesTotal === null ? 'غير متاحة' : `${fmt(overview.expensesTotal)} (${pct(expenseRatioPct)})`} من صافي المبيعات.
              </p>
            </div>
          ) : (
            <p className="mt-1 text-[10px] text-muted">حدّد هدفاً لفترة العرض الحالية لهذا الفرع لمتابعة نسبة التحقيق والمتبقي. يُحفظ على هذا الجهاز لحساب الفرع والفترة.</p>
          )}
        </div>
      </ItemGate>
    </Card>
  );
};
