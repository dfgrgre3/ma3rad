import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, Coins, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ProductProfitabilityService } from '../../../services/domains/finance/ProductProfitabilityService';
import { localDateString } from '../../../utils/shared/date';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n || 0) + ' ج';
const pct = (n: number | null) => (n === null ? '—' : `${n.toFixed(1)}%`);

type Range = 'month' | 'quarter' | 'year';

function rangeDates(range: Range): { from: string; to: string } {
  const today = localDateString();
  const [y, m] = today.split('-').map(Number);
  if (range === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (range === 'quarter') {
    const q = Math.floor((m - 1) / 3) * 3 + 1;
    return { from: `${y}-${String(q).padStart(2, '0')}-01`, to: today };
  }
  return { from: `${y}-01-01`, to: today };
}

interface Props {
  title: string;
  description: string;
  itemLabel: string;
  unitLabel: string;
}

/** Realised product margin for activities without a production line. */
export const TradeProfitabilityView: React.FC<Props> = ({ title, description, itemLabel, unitLabel }) => {
  const service = useMemo(() => new ProductProfitabilityService(), []);
  const navigate = useNavigate();
  const [range, setRange] = useState<Range>('month');
  const [search, setSearch] = useState('');
  const [sort, setSort] = useState<'revenue' | 'profit' | 'margin'>('revenue');

  const report = useMemo(() => {
    try {
      const { from, to } = rangeDates(range);
      return service.getReport(from, to);
    } catch {
      return null;
    }
  }, [service, range]);

  const rows = useMemo(() => {
    if (!report) return [];
    const q = search.trim().toLowerCase();
    const filtered = report.products.filter((p) => !q || p.productName.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q));
    return [...filtered].sort((a, b) =>
      sort === 'profit' ? b.grossProfit - a.grossProfit
        : sort === 'margin' ? (a.marginPercent ?? 999) - (b.marginPercent ?? 999)
          : b.revenue - a.revenue);
  }, [report, search, sort]);

  const losing = report?.products.filter((p) => p.grossProfit < 0) ?? [];

  return (
    <div className="erp-page space-y-4">
      <PageHeader icon={<Coins className="h-5 w-5" />} eyebrow="ربحية النشاط" title={title} description={description} />

      {!report ? (
        <div className="rounded-[2px] border border-line bg-surface p-6 text-center text-xs text-muted">تعذر تحميل التقرير — تحقق من صلاحية المالية.</div>
      ) : (
        <>
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-5">
            {[
              { label: 'الإيراد', value: fmt(report.totals.revenue), icon: Wallet, cls: 'text-primary' },
              { label: 'تكلفة المبيعات', value: fmt(report.totals.cost), icon: Coins, cls: 'text-ink' },
              { label: 'مجمل الربح', value: fmt(report.totals.grossProfit), icon: report.totals.grossProfit >= 0 ? TrendingUp : TrendingDown, cls: report.totals.grossProfit >= 0 ? 'text-success' : 'text-danger' },
              { label: 'هامش الربح', value: pct(report.totals.marginPercent), icon: TrendingUp, cls: 'text-success' },
              { label: `الكمية المباعة (${unitLabel})`, value: report.totals.quantity.toLocaleString('ar-EG'), icon: Wallet, cls: 'text-ink' },
            ].map((k) => (
              <div key={k.label} className="rounded-[2px] border border-line bg-surface p-3">
                <div className="flex items-center justify-between text-xs text-muted"><span>{k.label}</span><k.icon className={`h-4 w-4 ${k.cls}`} /></div>
                <div className={`mt-1 text-lg font-black ${k.cls}`}>{k.value}</div>
              </div>
            ))}
          </section>

          {(losing.length > 0 || report.thinMargins.length > 0) && (
            <section className="grid gap-3 lg:grid-cols-2">
              {losing.length > 0 && (
                <div className="rounded-[2px] border border-danger-border bg-danger-soft p-3 text-xs">
                  <div className="mb-1 flex items-center gap-1 font-extrabold text-danger"><AlertTriangle className="h-4 w-4" /> {itemLabel} تُباع بخسارة ({losing.length})</div>
                  <ul className="space-y-0.5 text-danger">
                    {losing.slice(0, 5).map((p) => <li key={p.productId}>{p.productName} — {fmt(p.grossProfit)}</li>)}
                  </ul>
                </div>
              )}
              {report.thinMargins.length > 0 && (
                <div className="rounded-[2px] border border-warning-border bg-warning-soft p-3 text-xs">
                  <div className="mb-1 flex items-center gap-1 font-extrabold text-warning"><AlertTriangle className="h-4 w-4" /> هامش سعر القائمة أقل من 10% ({report.thinMargins.length})</div>
                  <ul className="space-y-0.5 text-warning">
                    {report.thinMargins.slice(0, 5).map((p) => <li key={p.productId}>{p.productName} — تكلفة {fmt(p.costPrice)} / بيع {fmt(p.sellingPrice)} ({pct(p.marginPercent)})</li>)}
                  </ul>
                  <button type="button" onClick={() => navigate('/products')} className="mt-2 font-bold underline">مراجعة الأسعار</button>
                </div>
              )}
            </section>
          )}

          <section className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={`بحث عن ${itemLabel}...`}
                className="min-h-9 w-64 rounded-[2px] border border-line bg-surface-muted px-3 py-1.5 text-xs focus:border-primary focus:outline-none" />
              <select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
                <option value="revenue">الأعلى إيراداً</option>
                <option value="profit">الأعلى ربحاً</option>
                <option value="margin">الأقل هامشاً</option>
              </select>
            </div>
            <select value={range} onChange={(e) => setRange(e.target.value as Range)} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs font-bold">
              <option value="month">الشهر الحالي</option>
              <option value="quarter">الربع الحالي</option>
              <option value="year">السنة الحالية</option>
            </select>
          </section>

          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
                <tr>
                  <th className="px-3 py-2 font-bold">{itemLabel}</th>
                  <th className="px-3 py-2 font-bold">الكود</th>
                  <th className="px-3 py-2 font-bold">الكمية ({unitLabel})</th>
                  <th className="px-3 py-2 font-bold">الإيراد</th>
                  <th className="px-3 py-2 font-bold">التكلفة</th>
                  <th className="px-3 py-2 font-bold">مجمل الربح</th>
                  <th className="px-3 py-2 font-bold">الهامش</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.length === 0 ? (
                  <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد مبيعات في هذه الفترة.</td></tr>
                ) : rows.map((p) => (
                  <tr key={p.productId} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2.5 font-bold text-primary">{p.productName}</td>
                    <td className="px-3 py-2.5 font-mono text-muted">{p.sku}</td>
                    <td className="px-3 py-2.5">{p.quantity.toLocaleString('ar-EG')}</td>
                    <td className="px-3 py-2.5">{fmt(p.revenue)}</td>
                    <td className="px-3 py-2.5">{fmt(p.cost)}</td>
                    <td className={`px-3 py-2.5 font-bold ${p.grossProfit >= 0 ? 'text-success' : 'text-danger'}`}>{fmt(p.grossProfit)}</td>
                    <td className="px-3 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${(p.marginPercent ?? 0) < 10 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>{pct(p.marginPercent)}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
};
