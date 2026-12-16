import React, { useMemo } from 'react';
import { Card, StatCard } from '../../../components/ui/Card';
import {
  RestaurantFinanceService,
  type FinanceIntegrityCheck, type RestaurantLedgerPnl, type BranchAllocationReport,
} from '../../../services/domains/restaurant/RestaurantFinanceService';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const TONE: Record<FinanceIntegrityCheck['status'], string> = {
  OK: 'bg-success-soft text-success', WARN: 'bg-warning-soft text-warning', FAIL: 'bg-danger-soft text-danger',
};
const LABEL: Record<FinanceIntegrityCheck['status'], string> = { OK: 'سليم', WARN: 'تنبيه', FAIL: 'خطأ' };

/** Net profit computed from posted journal entries + integrity checks proving the data behind it is complete. */
export const LedgerProfitPanel: React.FC<{ from?: string; to?: string }> = ({ from, to }) => {
  const result = useMemo(() => {
    try {
      const svc = new RestaurantFinanceService();
      return {
        pnl: svc.getLedgerPnl(from, to),
        checks: svc.getIntegrityChecks(from, to),
        alloc: svc.getBranchAllocatedPnl(from, to),
        rules: svc.getCostAllocationRules(),
        error: null as string | null,
      };
    } catch (e: any) {
      return {
        pnl: null as RestaurantLedgerPnl | null,
        checks: [] as FinanceIntegrityCheck[],
        alloc: null as BranchAllocationReport | null,
        rules: [],
        error: e?.message ?? 'تعذر الحساب',
      };
    }
  }, [from, to]);

  if (result.error || !result.pnl) {
    return <Card className="p-4 text-sm text-danger">{result.error}</Card>;
  }
  const { pnl, checks, alloc, rules } = result;
  const bad = checks.filter((c) => c.status !== 'OK');
  const row = (label: string, v: number, strong = false) => (
    <tr className={strong ? 'border-t font-bold' : ''}><td className="py-1.5">{label}</td><td className="py-1.5 text-start">{currency.format(v)}</td></tr>
  );

  return (
    <div className="space-y-4">
      {bad.length > 0 && (
        <div className="rounded-lg border border-warning-border bg-warning-soft px-3 py-2 text-sm text-warning">
          صافي الربح أدناه محسوب من دفتر الأستاذ، لكن {bad.length} فحص يحتاج مراجعة قبل الاعتماد عليه (انظر «فحوصات التكامل»).
        </div>
      )}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="الإيرادات (من الدفتر)" value={currency.format(pnl.revenue)} />
        <StatCard label="مجمل الربح" value={currency.format(pnl.grossProfit)} />
        <StatCard label="صافي الربح" value={currency.format(pnl.netProfit)} tone={pnl.netProfit < 0 ? 'warning' : 'default'} />
        <StatCard label="هامش الصافي" value={pnl.netMarginPct == null ? '—' : `${pnl.netMarginPct}%`} />
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4">
          <h3 className="mb-2 text-sm font-bold">قائمة الدخل من قيود اليومية</h3>
          <table className="w-full text-sm"><tbody>
            {row('الإيرادات', pnl.revenue)}
            {row('تكلفة البضاعة المباعة', -pnl.cogs)}
            {row('مجمل الربح', pnl.grossProfit, true)}
            {row('العمالة (رواتب وأجور)', -pnl.labor)}
            {row('الإيجار', -pnl.rent)}
            {row('الكهرباء والمياه والغاز', -pnl.utilities)}
            {row('عمولات المنصات والدفع والبنوك', -pnl.platformAndPaymentFees)}
            {row('تسويق وتوصيل وصيانة ونظافة', -pnl.marketingDeliveryMaintenance)}
            {row('فروق الصندوق', -pnl.cashVariance)}
            {row('مصروفات تشغيلية أخرى', -pnl.otherOperating)}
            {row('صافي الربح', pnl.netProfit, true)}
          </tbody></table>
        </Card>

        <Card className="p-4">
          <h3 className="mb-2 text-sm font-bold">فحوصات التكامل المحاسبي</h3>
          <ul className="space-y-2 text-sm">
            {checks.map((c) => (
              <li key={c.key} className="flex items-start gap-2">
                <span className={`mt-0.5 shrink-0 rounded-full px-2 py-0.5 text-[11px] ${TONE[c.status]}`}>{LABEL[c.status]}</span>
                <span><b>{c.label}</b>{c.count > 0 ? ` (${c.count})` : ''}<span className="block text-xs text-[var(--cerami-muted)]">{c.detail}</span></span>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      {alloc && alloc.branches.length > 0 && (
        <Card className="p-4">
          <h3 className="mb-1 text-sm font-bold">ربحية الفروع بعد توزيع العمالة والإيجار</h3>
          <p className="mb-2 text-xs text-[var(--cerami-muted)]">
            العمالة ({currency.format(alloc.laborPool)}) والإيجار ({currency.format(alloc.rentPool)}) تُوزَّعان على الفروع بنسبة مبيعات كل فرع من إجمالي {currency.format(alloc.totalRevenue)}.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead><tr className="border-b text-[var(--cerami-muted)]">
                {['الفرع', 'الإيراد', 'نسبة المبيعات', 'تكلفة المواد', 'مصروفات مباشرة', 'العمالة الموزعة', 'الإيجار الموزع', 'صافي الربح'].map((h) => <th key={h} className="py-1.5 text-start font-medium">{h}</th>)}
              </tr></thead>
              <tbody>
                {alloc.branches.map((b) => (
                  <tr key={b.branchId ?? 'none'} className="border-b last:border-0">
                    <td className="py-1.5 font-medium">{b.branchName}</td>
                    <td className="py-1.5">{currency.format(b.revenue)}</td>
                    <td className="py-1.5">{b.salesSharePct}%</td>
                    <td className="py-1.5">{currency.format(b.cogs)}</td>
                    <td className="py-1.5">{currency.format(b.directOperating)}</td>
                    <td className="py-1.5">{currency.format(b.allocatedLabor)}</td>
                    <td className="py-1.5">{currency.format(b.allocatedRent)}</td>
                    <td className={`py-1.5 font-bold ${b.netProfit < 0 ? 'text-danger' : ''}`}>{currency.format(b.netProfit)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Card className="p-4">
        <h3 className="mb-2 text-sm font-bold">كيف تُحمَّل التكاليف على ربح المطعم</h3>
        <table className="w-full text-sm">
          <thead><tr className="border-b text-[var(--cerami-muted)]"><th className="py-1.5 text-start font-medium">التكلفة</th><th className="py-1.5 text-start font-medium">الحسابات</th><th className="py-1.5 text-start font-medium">الأساس</th></tr></thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.cost} className="border-b last:border-0 align-top"><td className="py-1.5 font-medium">{r.cost}</td><td className="py-1.5 font-mono text-xs">{r.accounts}</td><td className="py-1.5 text-xs">{r.basis}</td></tr>
            ))}
          </tbody>
        </table>
        <p className="mt-2 text-[11px] text-[var(--cerami-muted)]">
          يختلف هذا الرقم عن «صافي الربح» في لوحة المطعم لأن اللوحة تحسب التكلفة من وصفات الأصناف المباعة والمصروفات المسجلة فقط، بينما هنا يُحسب كل شيء من القيود المرحّلة بما فيها الرواتب والفروق.
        </p>
      </Card>
    </div>
  );
};
