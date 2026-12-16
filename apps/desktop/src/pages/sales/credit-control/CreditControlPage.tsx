import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock, FileSpreadsheet, Search, ShieldAlert, Users } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { salesInsightsService, type CustomerAgingRow } from '../../../services/domains/sales/SalesInsightsService';
import { exportToExcel } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';

type FilterMode = 'all' | 'over_limit' | 'overdue_90';

const money = (value: number) =>
  new Intl.NumberFormat('ar-EG', { style: 'currency', currency: 'EGP', maximumFractionDigits: 0 }).format(value || 0);

export const CreditControlPage: React.FC = () => {
  const toast = useToast();
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [rows, setRows] = useState<CustomerAgingRow[]>([]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      try {
        const data = salesInsightsService.getCreditAging();
        if (!cancelled) setRows(data);
      } catch {
        if (!cancelled) setRows([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (filterMode === 'over_limit' && !(r.creditLimit > 0 && r.totalOutstanding > r.creditLimit)) return false;
      if (filterMode === 'overdue_90' && r.bucket90Plus <= 0) return false;
      if (q && !r.customerName.toLowerCase().includes(q) && !r.phone.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [rows, filterMode, search]);

  const summary = useMemo(() => {
    return filtered.reduce(
      (acc, r) => {
        acc.total += r.totalOutstanding;
        acc.b90 += r.bucket90Plus;
        if (r.creditLimit > 0 && r.totalOutstanding > r.creditLimit) acc.overLimitCount += 1;
        return acc;
      },
      { total: 0, b90: 0, overLimitCount: 0 },
    );
  }, [filtered]);

  const handleExport = () => {
    if (filtered.length === 0) {
      toast.info('لا توجد بيانات للتصدير');
      return;
    }
    exportToExcel({
      title: 'الرقابة الائتمانية وأعمار الديون',
      fileName: 'sales-credit-control-aging',
      permission: 'sales.view',
      columns: [
        { label: 'العميل', key: 'customerName' },
        { label: 'الهاتف', key: 'phone' },
        { label: 'الفواتير المفتوحة', key: 'openInvoices' },
        { label: 'حد الائتمان', key: 'creditLimit' },
        { label: 'إجمالي المديونية', key: 'totalOutstanding' },
        { label: '0-30 يوم', key: 'bucket0_30' },
        { label: '31-60 يوم', key: 'bucket31_60' },
        { label: '61-90 يوم', key: 'bucket61_90' },
        { label: '+90 يوم', key: 'bucket90Plus' },
      ],
      rows: filtered.map((r) => ({
        customerName: r.customerName,
        phone: r.phone,
        openInvoices: r.openInvoices,
        creditLimit: r.creditLimit,
        totalOutstanding: r.totalOutstanding,
        bucket0_30: r.bucket0_30,
        bucket31_60: r.bucket31_60,
        bucket61_90: r.bucket61_90,
        bucket90Plus: r.bucket90Plus,
      })),
    });
  };

  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 p-4 sm:p-6">
      <PageHeader
        icon={<ShieldAlert className="h-5 w-5" />}
        title="الرقابة الائتمانية وأعمار الديون"
        description="متابعة حدود الائتمان للعملاء والفواتير المتأخرة وأعمار المديونيات من مركز المبيعات"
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
              ['all', 'جميع العملاء المدينين'],
              ['over_limit', 'متجاوز حد الائتمان'],
              ['overdue_90', 'متأخر +90 يوم'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterMode(key)}
              className={`rounded-xl px-3.5 py-2 text-xs font-bold transition ${
                filterMode === key ? 'bg-primary text-white' : 'border border-line bg-surface text-muted hover:text-ink'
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
            placeholder="بحث باسم العميل أو الهاتف..."
            className="w-full rounded-xl border border-line bg-surface py-2 pr-9 pl-3 text-xs text-ink outline-none focus:border-primary"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>إجمالي المديونيات المفتوحة</span>
            <Clock className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-2 text-xl font-black text-ink">{money(summary.total)}</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>مديونيات متأخرة (+90 يوم)</span>
            <AlertTriangle className="h-4 w-4 text-danger" />
          </div>
          <div className="mt-2 text-xl font-black text-danger">{money(summary.b90)}</div>
        </div>
        <div className="rounded-2xl border border-line bg-surface p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>عملاء متجاوزون لحد الائتمان</span>
            <ShieldAlert className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-2 text-xl font-black text-ink">{summary.overLimitCount}</div>
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-line bg-surface">
        <div className="overflow-x-auto">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-2 text-muted">
              <tr>
                <th className="px-4 py-3 font-bold">العميل</th>
                <th className="px-4 py-3 font-bold">الفواتير</th>
                <th className="px-4 py-3 font-bold">حد الائتمان</th>
                <th className="px-4 py-3 font-bold">إجمالي المديونية</th>
                <th className="px-4 py-3 font-bold">0-30 يوم</th>
                <th className="px-4 py-3 font-bold">31-60 يوم</th>
                <th className="px-4 py-3 font-bold">61-90 يوم</th>
                <th className="px-4 py-3 font-bold">+90 يوم</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted">
                    جاري تحليل أعمار الديون...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-muted">
                    <Users className="mx-auto mb-2 h-6 w-6 opacity-50" />
                    لا توجد مديونيات مطابقة للبحث.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const overLimit = r.creditLimit > 0 && r.totalOutstanding > r.creditLimit;
                  return (
                    <tr key={r.customerId} className="hover:bg-surface-2/60">
                      <td className="px-4 py-3">
                        <div className="font-bold text-ink">{r.customerName}</div>
                        <div className="text-[11px] text-muted">{r.phone}</div>
                      </td>
                      <td className="px-4 py-3 text-ink">{r.openInvoices}</td>
                      <td className="px-4 py-3 text-muted">{r.creditLimit > 0 ? money(r.creditLimit) : 'غير محدد'}</td>
                      <td className="px-4 py-3">
                        <span className={`font-bold ${overLimit ? 'text-danger' : 'text-ink'}`}>
                          {money(r.totalOutstanding)}
                        </span>
                        {overLimit && (
                          <span className="mr-2 rounded-md bg-danger/10 px-1.5 py-0.5 text-[10px] font-bold text-danger">
                            تجاوز الحد
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink">{money(r.bucket0_30)}</td>
                      <td className="px-4 py-3 text-ink">{money(r.bucket31_60)}</td>
                      <td className="px-4 py-3 text-warning">{money(r.bucket61_90)}</td>
                      <td className="px-4 py-3 font-bold text-danger">{money(r.bucket90Plus)}</td>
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

export default CreditControlPage;
