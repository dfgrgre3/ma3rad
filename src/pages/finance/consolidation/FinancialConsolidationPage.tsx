import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, FileSpreadsheet, RefreshCw } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Button } from '../../../components/ui/Button';
import {
  GroupHoldingService,
  type GroupHoldingOverview,
  type GroupPeriodRange,
} from '../../../services/domains/dashboard/GroupHoldingService';
import {
  IntercompanySupplyService,
  type IntercompanyBalance,
} from '../../../services/domains/inventory/IntercompanySupplyService';
import {
  ConsolidationService,
  type ConsolidatedAccountRow,
} from '../../../services/domains/finance/ConsolidationService';
import { localDateString } from '../../../utils/shared/date';

const fmt = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' ج';

const TYPE_LABEL: Record<string, string> = {
  ASSET: 'أصول',
  LIABILITY: 'خصوم',
  EQUITY: 'حقوق ملكية',
  REVENUE: 'إيرادات',
  EXPENSE: 'مصروفات',
};

function rangeToDates(range: GroupPeriodRange): { from: string; to: string } {
  const today = localDateString();
  const [y, m] = today.split('-').map(Number);
  if (range === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (range === 'quarter') {
    const qStart = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${String(qStart).padStart(2, '0')}-01`, to: today };
  }
  return { from: `${y}-01-01`, to: today };
}

// حسابات المعاملات الداخلية المخصصة للاستبعاد عند التجميع
// (راجع IC_ACCOUNTS في IntercompanyService).
const IC_REVENUE_ACCOUNT = '4150';
const IC_EXPENSE_ACCOUNT = '5150';

export const FinancialConsolidationPage: React.FC = () => {
  const service = useMemo(() => new GroupHoldingService(), []);
  const icService = useMemo(() => new IntercompanySupplyService(), []);
  const consolidation = useMemo(() => new ConsolidationService(), []);
  const [range, setRange] = useState<GroupPeriodRange>('year');
  const [revenueElimination, setRevenueElimination] = useState<string>('0');
  const [expenseElimination, setExpenseElimination] = useState<string>('0');
  const [balances, setBalances] = useState<IntercompanyBalance[]>([]);
  const [tbRows, setTbRows] = useState<ConsolidatedAccountRow[]>([]);
  const [data, setData] = useState<GroupHoldingOverview | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setData(service.getOverview(range));
      try {
        const { from, to } = rangeToDates(range);
        setTbRows(consolidation.getConsolidatedTrialBalance(from, to));
      } catch {
        setTbRows([]);
      }
      try {
        const rows = icService.getIntercompanyBalances();
        setBalances(rows);
        // صافي حساب الإيراد الداخلي دائن (سالب بالاصطلاح) → قيمة موجبة للاستبعاد.
        const rev = rows
          .filter((b) => b.accountCode === IC_REVENUE_ACCOUNT)
          .reduce((sum, b) => sum - b.netBalance, 0);
        const exp = rows
          .filter((b) => b.accountCode === IC_EXPENSE_ACCOUNT)
          .reduce((sum, b) => sum + b.netBalance, 0);
        setRevenueElimination(String(Math.max(0, Math.round(rev * 100) / 100)));
        setExpenseElimination(String(Math.max(0, Math.round(exp * 100) / 100)));
      } catch {
        // بلا صلاحية عرض طلبات التوريد الداخلي — يبقى الإدخال اليدوي متاحاً.
        setBalances([]);
      }
    } finally {
      setLoading(false);
    }
  }, [range, service, icService, consolidation]);

  useEffect(() => {
    load();
  }, [load]);

  const elimRev = Number(revenueElimination) || 0;
  const elimExp = Number(expenseElimination) || 0;
  const grossRevenue = data?.totals.revenue ?? 0;
  const grossExpenses = data?.totals.expenses ?? 0;
  const consolidatedRevenue = Math.max(0, grossRevenue - elimRev);
  const consolidatedExpenses = Math.max(0, grossExpenses - elimExp);
  const consolidatedNet = consolidatedRevenue - consolidatedExpenses;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<FileSpreadsheet className="h-5 w-5" />}
        eyebrow="الإدارة المالية للمجموعة"
        title="التقارير الموحدة للمجموعة (Financial Consolidation)"
        description="تجميع القوائم المالية لجميع شركات المجموعة مع استبعاد الأرصدة والمعاملات المتبادلة — تُحسب الاستبعادات تلقائياً من قيود التوريد الداخلي المرحّلة."
      />

      {/* Controls */}
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-3">
          <select
            value={range}
            onChange={(e) => setRange(e.target.value as GroupPeriodRange)}
            className="min-h-8 rounded border border-line bg-surface-muted px-2.5 text-xs font-bold"
          >
            <option value="month">الشهر الحالي</option>
            <option value="quarter">الربع الحالي</option>
            <option value="year">السنة الحالية</option>
          </select>

          <div className="flex items-center gap-2">
            <label htmlFor="ic-elim-rev" className="text-xs font-bold text-ink-secondary">
              استبعاد إيرادات داخلية:
            </label>
            <input
              id="ic-elim-rev"
              type="number"
              min={0}
              step="0.01"
              value={revenueElimination}
              onChange={(e) => setRevenueElimination(e.target.value)}
              className="w-32 rounded border border-line bg-surface-muted px-2.5 py-1 text-xs font-bold"
            />
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="ic-elim-exp" className="text-xs font-bold text-ink-secondary">
              استبعاد مصروفات داخلية:
            </label>
            <input
              id="ic-elim-exp"
              type="number"
              min={0}
              step="0.01"
              value={expenseElimination}
              onChange={(e) => setExpenseElimination(e.target.value)}
              className="w-32 rounded border border-line bg-surface-muted px-2.5 py-1 text-xs font-bold"
            />
          </div>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={load}
          disabled={loading}
          leadingIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
        >
          تحديث
        </Button>
      </section>

      {/* Intercompany balances feeding the eliminations */}
      {balances.length > 0 && (
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h2 className="mb-2 flex items-center gap-1.5 text-xs font-extrabold text-ink">
            <ArrowLeftRight className="h-3.5 w-3.5 text-primary" />
            أرصدة الذمم المتبادلة بين الشركات (قبل الاستبعاد)
          </h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {balances.map((b, i) => (
              <div key={`${b.companyId}-${b.accountCode}-${i}`} className="rounded-xl bg-surface-muted p-2.5">
                <p className="truncate text-[10px] font-semibold text-muted">
                  {b.companyName ?? b.companyId} — {b.accountName ?? b.accountCode}
                </p>
                <p className={`mt-0.5 text-sm font-black ${b.netBalance >= 0 ? 'text-ink' : 'text-danger'}`}>
                  {fmt(Math.abs(b.netBalance))} {b.netBalance < 0 ? 'دائن' : 'مدين'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Consolidated Summary */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">الإيرادات الموحدة (بعد الاستبعاد)</div>
          <div className="mt-1 text-xl font-black text-success">{fmt(consolidatedRevenue)}</div>
          <div className="mt-0.5 text-[11px] text-muted">قبل الاستبعاد: {fmt(grossRevenue)}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">المصروفات الموحدة (بعد الاستبعاد)</div>
          <div className="mt-1 text-xl font-black text-ink">{fmt(consolidatedExpenses)}</div>
          <div className="mt-0.5 text-[11px] text-muted">قبل الاستبعاد: {fmt(grossExpenses)}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">صافي الربح الموحد للمجموعة</div>
          <div className={`mt-1 text-xl font-black ${consolidatedNet >= 0 ? 'text-success' : 'text-danger'}`}>
            {fmt(consolidatedNet)}
          </div>
          <div className="mt-0.5 text-[11px] text-muted">
            المستبعد: إيرادات {fmt(elimRev)} · مصروفات {fmt(elimExp)}
          </div>
        </div>
      </section>

      {/* Per-company Table */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">الشركة</th>
              <th className="px-3 py-2 font-bold">العملة</th>
              <th className="px-3 py-2 font-bold">الإيرادات</th>
              <th className="px-3 py-2 font-bold">المصروفات</th>
              <th className="px-3 py-2 font-bold">صافي الربح</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {(data?.companies || []).map((c) => (
              <tr key={c.id} className="hover:bg-surface-muted/40">
                <td className="px-3 py-2.5 font-bold text-ink">{c.name}</td>
                <td className="px-3 py-2.5 font-mono text-muted">{c.currency}</td>
                <td className="px-3 py-2.5 font-bold text-success">{fmt(c.revenue)}</td>
                <td className="px-3 py-2.5 font-bold">{fmt(c.expenses)}</td>
                <td className={`px-3 py-2.5 font-black ${c.netProfit >= 0 ? 'text-success' : 'text-danger'}`}>
                  {fmt(c.netProfit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {/* Consolidated Trial Balance */}
      {tbRows.length > 0 && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <h2 className="border-b border-line px-3 py-2 text-xs font-extrabold text-ink">
            ميزان المراجعة الموحد (بعد استبعاد المعاملات الداخلية)
          </h2>
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">الكود الموحد</th>
                <th className="px-3 py-2 font-bold">الحساب</th>
                <th className="px-3 py-2 font-bold">النوع</th>
                <th className="px-3 py-2 font-bold">مدين</th>
                <th className="px-3 py-2 font-bold">دائن</th>
                <th className="px-3 py-2 font-bold">مستبعد (مدين/دائن)</th>
                <th className="px-3 py-2 font-bold">الصافي بعد الاستبعاد</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {tbRows.map((row) => {
                const net =
                  row.type === 'ASSET' || row.type === 'EXPENSE'
                    ? row.adjustedDebit - row.adjustedCredit
                    : row.adjustedCredit - row.adjustedDebit;
                const hasElim = row.eliminationDebit > 0 || row.eliminationCredit > 0;
                return (
                  <tr key={row.groupCode} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2 font-mono font-bold text-ink">{row.groupCode}</td>
                    <td className="px-3 py-2 text-ink-secondary">{row.accountName}</td>
                    <td className="px-3 py-2 text-muted">{TYPE_LABEL[row.type] ?? row.type}</td>
                    <td className="px-3 py-2">{fmt(row.debit)}</td>
                    <td className="px-3 py-2">{fmt(row.credit)}</td>
                    <td className="px-3 py-2 text-muted">
                      {hasElim ? `${fmt(row.eliminationDebit)} / ${fmt(row.eliminationCredit)}` : '—'}
                    </td>
                    <td className={`px-3 py-2 font-black ${net >= 0 ? 'text-ink' : 'text-danger'}`}>
                      {fmt(Math.abs(net))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
};
export default FinancialConsolidationPage;
