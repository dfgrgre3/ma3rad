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
  type ConsolidatedStatements,
} from '../../../services/domains/finance/ConsolidationService';
import { localDateString } from '../../../utils/shared/date';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';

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
  const [statements, setStatements] = useState<ConsolidatedStatements | null>(null);
  const el = useActivityElements('/finance/consolidation');
  const showIcBalances = el['intercompany-balances']?.visible !== false;
  const showFactoryCols = el['factory-columns']?.visible !== false;
  const showProjectCol = el['project-column']?.visible !== false;
  const pageTitle = el.title?.label ?? 'التقارير الموحدة للمجموعة (Financial Consolidation)';
  const revenueLabel = el['revenue-label']?.label ?? 'الإيرادات الموحدة';
  const expenseLabel = el['expense-label']?.label ?? 'المصروفات الموحدة';
  const structureTitle = el['expense-structure-title']?.label ?? 'هيكل المصروفات الموحد (% من الإيراد)';
  const companyLabel = el['company-label']?.label ?? 'الشركة';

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
        const { from, to } = rangeToDates(range);
        setStatements(consolidation.getConsolidatedStatements(from, to));
      } catch {
        setStatements(null);
      }
      try {
        if (!showIcBalances) throw new Error('intercompany not used by this activity');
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
  }, [range, service, icService, consolidation, showIcBalances]);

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

  // Biggest expense accounts relative to consolidated revenue: the cost structure
  // of the group, whatever the activity's chart of accounts calls them.
  const expenseStructure = useMemo(() => {
    const base = Math.max(consolidatedRevenue, 0);
    return tbRows
      .filter((r) => r.type === 'EXPENSE')
      .map((r) => ({ code: r.groupCode, name: r.accountName, amount: Math.max(0, r.adjustedDebit - r.adjustedCredit) }))
      .filter((r) => r.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 6)
      .map((r) => ({ ...r, pct: base > 0 ? (r.amount / base) * 100 : null }));
  }, [tbRows, consolidatedRevenue]);
  const netMargin = consolidatedRevenue > 0 ? (consolidatedNet / consolidatedRevenue) * 100 : null;

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<FileSpreadsheet className="h-5 w-5" />}
        eyebrow="الإدارة المالية للمجموعة"
        title={pageTitle}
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

          {showIcBalances && <div className="flex items-center gap-2">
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
          </div>}
          {showIcBalances && <div className="flex items-center gap-2">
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
          </div>}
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
      {showIcBalances && balances.length > 0 && (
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
          <div className="text-xs text-muted">{revenueLabel} (بعد الاستبعاد)</div>
          <div className="mt-1 text-xl font-black text-success">{fmt(consolidatedRevenue)}</div>
          <div className="mt-0.5 text-[11px] text-muted">قبل الاستبعاد: {fmt(grossRevenue)}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">{expenseLabel} (بعد الاستبعاد)</div>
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

      {/* Financial position of the group */}
      {statements && (
        <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ['إجمالي الأصول', statements.totals.totalAssets, 'text-ink'],
            ['إجمالي الخصوم', statements.totals.totalLiabilities, 'text-danger'],
            ['حقوق الملكية', statements.totals.totalEquity, 'text-success'],
          ].map(([label, value, cls]) => (
            <div key={label as string} className="rounded-[2px] border border-line bg-surface p-3">
              <div className="text-xs text-muted">{label as string}</div>
              <div className={`mt-1 text-lg font-black ${cls as string}`}>{fmt(value as number)}</div>
            </div>
          ))}
          <div className="rounded-[2px] border border-line bg-surface p-3">
            <div className="text-xs text-muted">هامش الربح الصافي الموحد</div>
            <div className={`mt-1 text-lg font-black ${netMargin !== null && netMargin < 0 ? 'text-danger' : 'text-success'}`}>
              {netMargin === null ? '—' : `${netMargin.toFixed(1)}%`}
            </div>
          </div>
        </section>
      )}

      {/* Cost structure */}
      {expenseStructure.length > 0 && (
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h2 className="mb-2 text-xs font-extrabold text-ink">{structureTitle}</h2>
          <div className="space-y-1.5">
            {expenseStructure.map((row) => (
              <div key={row.code} className="flex items-center gap-3 text-xs">
                <span className="w-48 shrink-0 truncate text-ink-secondary">{row.name}</span>
                <div className="h-2 flex-1 rounded bg-surface-muted">
                  <div className="h-2 rounded bg-primary" style={{ width: `${Math.min(100, row.pct ?? 0)}%` }} />
                </div>
                <span className="w-24 shrink-0 text-left font-mono font-bold text-ink">{fmt(row.amount)}</span>
                <span className="w-12 shrink-0 text-left font-mono text-muted">{row.pct === null ? '—' : `${row.pct.toFixed(0)}%`}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Per-company Table */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">{companyLabel}</th>
              <th className="px-3 py-2 font-bold">العملة</th>
              <th className="px-3 py-2 font-bold">الإيرادات</th>
              <th className="px-3 py-2 font-bold">المصروفات</th>
              <th className="px-3 py-2 font-bold">صافي الربح</th>
              <th className="px-3 py-2 font-bold">الهامش</th>
              {showFactoryCols && <th className="px-3 py-2 font-bold">المصانع</th>}
              {showFactoryCols && <th className="px-3 py-2 font-bold">أوامر إنتاج مفتوحة</th>}
              {showProjectCol && <th className="px-3 py-2 font-bold">المشروعات</th>}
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
                <td className="px-3 py-2.5 font-mono text-muted">
                  {c.revenue > 0 ? `${((c.netProfit / c.revenue) * 100).toFixed(1)}%` : '—'}
                </td>
                {showFactoryCols && <td className="px-3 py-2.5 font-mono">{c.factoryCount}</td>}
                {showFactoryCols && <td className="px-3 py-2.5 font-mono">{c.openOrders}</td>}
                {showProjectCol && <td className="px-3 py-2.5 font-mono">{c.activeProjects}</td>}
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
