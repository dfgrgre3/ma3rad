import React, { useEffect, useMemo, useState } from 'react';
import { Award, CheckCircle2, FileSpreadsheet, Search, Target, TrendingUp, Users } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { salesInsightsService } from '../../../services/domains/sales/SalesInsightsService';
import { exportToExcel } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';

type PeriodKey = 'this_month' | 'last_month' | 'this_quarter' | 'this_year';

interface RepPerformanceRow {
  repId: string;
  repName: string;
  invoiceCount: number;
  salesTotal: number;
  collectedTotal: number;
  monthlyTarget: number;
  achievementPct: number | null;
  quotationsTotal: number;
  quotationsConverted: number;
  conversionPct: number | null;
}

const money = (value: number) =>
  new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }).format(value || 0);

function getPeriodRange(period: PeriodKey): { from: string; to: string; months: number } {
  const now = new Date();
  const iso = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

  if (period === 'this_month') {
    const from = new Date(now.getFullYear(), now.getMonth(), 1);
    return { from: iso(from), to: iso(now), months: 1 };
  }
  if (period === 'last_month') {
    const from = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const to = new Date(now.getFullYear(), now.getMonth(), 0);
    return { from: iso(from), to: iso(to), months: 1 };
  }
  if (period === 'this_quarter') {
    const qStartMonth = Math.floor(now.getMonth() / 3) * 3;
    const from = new Date(now.getFullYear(), qStartMonth, 1);
    return { from: iso(from), to: iso(now), months: now.getMonth() - qStartMonth + 1 };
  }
  const from = new Date(now.getFullYear(), 0, 1);
  return { from: iso(from), to: iso(now), months: now.getMonth() + 1 };
}

export const SalesTargetsPage: React.FC = () => {
  const toast = useToast();
  const [period, setPeriod] = useState<PeriodKey>('this_month');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<RepPerformanceRow[]>([]);

  const range = useMemo(() => getPeriodRange(period), [period]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const salesRows = salesInsightsService.getSalesRepPerformance(range.from, range.to);
        if (!cancelled) {
          const mapped: RepPerformanceRow[] = salesRows.map((r) => {
            const target = r.monthlyTarget * range.months;
            return {
              repId: r.repId,
              repName: r.repName,
              invoiceCount: r.invoiceCount,
              salesTotal: r.salesTotal,
              collectedTotal: r.collectedTotal,
              monthlyTarget: target,
              achievementPct: target > 0 ? Math.round((r.salesTotal / target) * 100) : null,
              quotationsTotal: r.quotationsTotal,
              quotationsConverted: r.quotationsConverted,
              conversionPct: r.quotationsTotal > 0
                ? Math.round((r.quotationsConverted / r.quotationsTotal) * 100)
                : null,
            };
          });
          setRows(mapped);
        }
      } catch {
        if (!cancelled) setRows([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [range]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => r.repName.toLowerCase().includes(q));
  }, [rows, search]);

  const totals = useMemo(() => {
    const totalSales = filtered.reduce((s, r) => s + r.salesTotal, 0);
    const totalTarget = filtered.reduce((s, r) => s + r.monthlyTarget, 0);
    const totalQuotes = filtered.reduce((s, r) => s + r.quotationsTotal, 0);
    const totalConverted = filtered.reduce((s, r) => s + r.quotationsConverted, 0);
    return {
      totalSales,
      totalTarget,
      overallAchievement: totalTarget > 0 ? Math.round((totalSales / totalTarget) * 100) : null,
      overallConversion: totalQuotes > 0 ? Math.round((totalConverted / totalQuotes) * 100) : null,
    };
  }, [filtered]);

  const handleExport = () => {
    if (filtered.length === 0) {
      toast.info('لا توجد بيانات للتصدير');
      return;
    }
    exportToExcel({
      title: 'أهداف المبيعات وأداء المناديب',
      fileName: `sales-targets-${period}`,
      permission: 'sales.view',
      columns: [
        { label: 'المندوب / البائع', key: 'repName' },
        { label: 'عدد الفواتير', key: 'invoiceCount' },
        { label: 'المبيعات المحققة', key: 'salesTotal' },
        { label: 'التحصيل الفعلي', key: 'collectedTotal' },
        { label: 'المستهدف', key: 'monthlyTarget' },
        { label: 'نسبة التحقيق %', key: 'achievementPct' },
        { label: 'عروض الأسعار', key: 'quotationsTotal' },
        { label: 'العروض المحولة', key: 'quotationsConverted' },
        { label: 'معدل التحويل %', key: 'conversionPct' },
      ],
      rows: filtered.map((r) => ({
        repName: r.repName,
        invoiceCount: r.invoiceCount,
        salesTotal: r.salesTotal,
        collectedTotal: r.collectedTotal,
        monthlyTarget: r.monthlyTarget,
        achievementPct: r.achievementPct !== null ? `${r.achievementPct}%` : 'غير محدد',
        quotationsTotal: r.quotationsTotal,
        quotationsConverted: r.quotationsConverted,
        conversionPct: r.conversionPct !== null ? `${r.conversionPct}%` : '—',
      })),
    });
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
      <PageHeader
        icon={<Target className="h-5 w-5" />}
        title="أهداف المبيعات وأداء المناديب"
        description="متابعة المستهدف الشهري ونسب التحقيق ومعدل تحويل عروض الأسعار لفريق المبيعات"
        actions={
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3.5 py-2 text-xs font-bold text-ink hover:bg-surface-2"
          >
            <FileSpreadsheet className="h-4 w-4 text-success" />
            تصدير Excel
          </button>
        }
      />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              ['this_month', 'هذا الشهر'],
              ['last_month', 'الشهر الماضي'],
              ['this_quarter', 'هذا الربع'],
              ['this_year', 'هذا العام'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setPeriod(key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                period === key ? 'bg-primary text-white' : 'border border-line bg-surface text-muted hover:text-ink'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث باسم المندوب..."
            className="w-full rounded-xl border border-line bg-surface py-2 pr-9 pl-3 text-xs text-ink outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>إجمالي المبيعات المحققة</span>
            <TrendingUp className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-2 text-xl font-black text-ink">{money(totals.totalSales)}</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>إجمالي المستهدف</span>
            <Target className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-2 text-xl font-black text-ink">{money(totals.totalTarget)}</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>نسبة التحقيق الإجمالية</span>
            <Award className="h-4 w-4 text-success" />
          </div>
          <div className="mt-2 text-xl font-black text-ink">
            {totals.overallAchievement !== null ? `${totals.overallAchievement}%` : 'غير محدد'}
          </div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>معدل تحويل عروض الأسعار</span>
            <CheckCircle2 className="h-4 w-4 text-info" />
          </div>
          <div className="mt-2 text-xl font-black text-ink">
            {totals.overallConversion !== null ? `${totals.overallConversion}%` : '—'}
          </div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-2 text-muted">
              <tr>
                <th className="px-4 py-3 font-bold">المندوب / البائع</th>
                <th className="px-4 py-3 font-bold">الفواتير</th>
                <th className="px-4 py-3 font-bold">المبيعات المحققة</th>
                <th className="px-4 py-3 font-bold">التحصيل</th>
                <th className="px-4 py-3 font-bold">المستهدف</th>
                <th className="px-4 py-3 font-bold">نسبة التحقيق</th>
                <th className="px-4 py-3 font-bold">تحويل العروض</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted">
                    جاري تحميل بيانات الأداء...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted">
                    <Users className="mx-auto mb-2 h-6 w-6 opacity-50" />
                    لا توجد مبيعات مسجلة في هذه الفترة.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const pct = row.achievementPct ?? 0;
                  const barColor = pct >= 100 ? 'bg-success' : pct >= 70 ? 'bg-primary' : 'bg-warning';
                  return (
                    <tr key={row.repId} className="hover:bg-surface-2/60">
                      <td className="px-4 py-3 font-bold text-ink">{row.repName}</td>
                      <td className="px-4 py-3 text-ink">{row.invoiceCount}</td>
                      <td className="px-4 py-3 font-bold text-ink">{money(row.salesTotal)}</td>
                      <td className="px-4 py-3 text-success">{money(row.collectedTotal)}</td>
                      <td className="px-4 py-3 text-muted">{row.monthlyTarget > 0 ? money(row.monthlyTarget) : 'غير محدد'}</td>
                      <td className="px-4 py-3">
                        {row.achievementPct !== null ? (
                          <div className="flex items-center gap-2">
                            <div className="h-2 w-24 overflow-hidden rounded-full bg-surface-2">
                              <div className={`h-full ${barColor}`} style={{ width: `${Math.min(100, pct)}%` }} />
                            </div>
                            <span className="font-bold text-ink">{row.achievementPct}%</span>
                          </div>
                        ) : (
                          <span className="text-muted">—</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink">
                        {row.conversionPct !== null
                          ? `${row.conversionPct}% (${row.quotationsConverted}/${row.quotationsTotal})`
                          : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default SalesTargetsPage;
