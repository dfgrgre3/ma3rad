import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Banknote, FileText, Scale, Search, Truck } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { PayablesService, type PayableInvoice, type PayablePayment, type SupplierBalance, type PayablesSummary } from '../../../services/domains/finance/PayablesService';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n || 0) + ' ج';

const BUCKET_LABEL: Record<string, string> = {
  CURRENT: 'غير مستحقة', D1_30: '1–30 يوم', D31_60: '31–60 يوم', D61_90: '61–90 يوم', D90_PLUS: 'أكثر من 90 يوم',
};
const BUCKET_CLS: Record<string, string> = {
  CURRENT: 'bg-success-soft text-success', D1_30: 'bg-info/10 text-info',
  D31_60: 'bg-warning-soft text-warning', D61_90: 'bg-warning/20 text-warning', D90_PLUS: 'bg-danger-soft text-danger',
};

export const PayablesPage: React.FC = () => {
  const service = useMemo(() => new PayablesService(), []);
  const navigate = useNavigate();
  const el = useActivityElements('/finance/payables');
  const [commitments, setCommitments] = useState({ orderCount: 0, totalAmount: 0, overdueDeliveries: 0 });
  const [tab, setTab] = useState<'invoices' | 'suppliers' | 'payments' | 'aging'>('invoices');
  const [summary, setSummary] = useState<PayablesSummary | null>(null);
  const [invoices, setInvoices] = useState<PayableInvoice[]>([]);
  const [balances, setBalances] = useState<SupplierBalance[]>([]);
  const [payments, setPayments] = useState<PayablePayment[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [supplierFilter, setSupplierFilter] = useState('');
  const [search, setSearch] = useState('');
  const [statement, setStatement] = useState<ReturnType<PayablesService['getSupplierStatement']> | null>(null);
  const [statementSupplier, setStatementSupplier] = useState('');

  const reload = useCallback(() => {
    try { setSummary(service.getPayablesSummary()); } catch { setSummary(null); }
    try { setInvoices(service.listPayableInvoices({ supplierId: supplierFilter || undefined })); } catch { setInvoices([]); }
    try { setBalances(service.getSupplierBalances()); } catch { setBalances([]); }
    try { setPayments(service.listSupplierPayments({ supplierId: supplierFilter || undefined })); } catch { setPayments([]); }
    try { setSuppliers(service.listSuppliers()); } catch { setSuppliers([]); }
    try { setCommitments(service.getOpenCommitments()); } catch { /* optional */ }
  }, [service, supplierFilter]);

  useEffect(() => { reload(); }, [reload]);

  const filteredInvoices = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return invoices;
    return invoices.filter((i) =>
      i.invoiceNumber.toLowerCase().includes(q) ||
      (i.supplierInvoiceNumber || '').toLowerCase().includes(q) ||
      i.supplierName.toLowerCase().includes(q));
  }, [invoices, search]);

  const openStatement = (supplierId: string) => {
    if (!supplierId) return;
    setStatementSupplier(supplierId);
    try { setStatement(service.getSupplierStatement(supplierId)); } catch { setStatement(null); }
  };

  // Cash needed to settle open supplier invoices, by when it falls due.
  const paymentPlan = useMemo(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const plan = { overdue: 0, week: 0, month: 0, later: 0 };
    for (const inv of invoices) {
      if (inv.remainingAmount <= 0) continue;
      if (!inv.dueDate) { plan.later += inv.remainingAmount; continue; }
      const days = Math.floor((new Date(`${inv.dueDate.slice(0, 10)}T00:00:00`).getTime() - today.getTime()) / 86400000);
      if (days < 0) plan.overdue += inv.remainingAmount;
      else if (days <= 7) plan.week += inv.remainingAmount;
      else if (days <= 30) plan.month += inv.remainingAmount;
      else plan.later += inv.remainingAmount;
    }
    return plan;
  }, [invoices]);
  const topSuppliers = useMemo(() => {
    const total = balances.reduce((s, b) => s + Math.max(0, b.balance), 0);
    const top = [...balances].sort((a, b) => b.balance - a.balance).slice(0, 3);
    return { total, top, share: total > 0 ? top.reduce((s, b) => s + b.balance, 0) / total : 0 };
  }, [balances]);

  const kpis = summary ? [
    { label: 'إجمالي المستحقات', value: fmt(summary.totalPayables), icon: Scale, cls: 'text-danger' },
    { label: 'متأخرات', value: fmt(summary.overduePayables), icon: AlertTriangle, cls: 'text-warning' },
    { label: 'مدفوع هذا الشهر', value: fmt(summary.paidThisMonth), icon: Banknote, cls: 'text-success' },
    { label: 'فواتير مفتوحة', value: String(summary.openInvoices), icon: FileText, cls: 'text-primary' },
    { label: 'عدد الموردين', value: String(summary.supplierCount), icon: Truck, cls: 'text-ink' },
  ] : [];

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Scale className="h-5 w-5" />}
        eyebrow="الحسابات المدينة — الموردون"
        title={el.title?.label ?? 'حسابات الموردين'}
        description="فواتير الموردين وأرصدتها ومدفوعاتها وأعمار الديون وكشوف الحسابات. الدفع والتسجيل يتم من دورة المشتريات."
      />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-[2px] border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{k.label}</span><k.icon className={`h-4 w-4 ${k.cls}`} />
            </div>
            <div className={`mt-1 text-lg font-black ${k.cls}`}>{k.value}</div>
          </div>
        ))}
      </section>

      {summary && summary.totalPayables > 0 && (
        <section className="grid gap-3 lg:grid-cols-3">
          <div className="rounded-[2px] border border-line bg-surface p-3 lg:col-span-2">
            <h2 className="mb-2 text-xs font-extrabold text-ink">خطة السداد: السيولة المطلوبة حسب الاستحقاق</h2>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {([['متأخر الآن', paymentPlan.overdue, 'text-danger'], ['خلال 7 أيام', paymentPlan.week, 'text-warning'], ['8–30 يوم', paymentPlan.month, 'text-ink'], ['بعد 30 يوماً / بلا استحقاق', paymentPlan.later, 'text-muted']] as const).map(([label, value, cls]) => (
                <div key={label} className="rounded-xl bg-surface-muted p-2.5">
                  <div className="text-[10px] text-muted">{label}</div>
                  <div className={`text-sm font-black ${cls}`}>{fmt(value)}</div>
                </div>
              ))}
            </div>
          </div>
          <div className="rounded-[2px] border border-line bg-surface p-3">
            <h2 className="mb-1 text-xs font-extrabold text-ink">{el.concentration?.label ?? 'تركّز المستحقات في أكبر 3 موردين'}</h2>
            <div className={`text-lg font-black ${topSuppliers.share > 0.7 ? 'text-warning' : 'text-ink'}`}>{Math.round(topSuppliers.share * 100)}%</div>
            <div className="mt-1 space-y-0.5 text-[11px] text-muted">
              {topSuppliers.top.map((b) => <div key={b.supplierId} className="flex justify-between"><span className="truncate">{b.supplierName}</span><span className="font-mono">{fmt(b.balance)}</span></div>)}
            </div>
          </div>
          {commitments.orderCount > 0 && (
            <button type="button" onClick={() => navigate('/purchases/orders')} className="rounded-[2px] border border-line bg-surface p-3 text-right hover:border-primary/50 lg:col-span-3">
              <span className="text-xs text-muted">{el.commitments?.label ?? 'أوامر شراء قيد التنفيذ'}: </span>
              <b className="text-sm">{commitments.orderCount} أمر · {fmt(commitments.totalAmount)}</b>
              {commitments.overdueDeliveries > 0 && <span className="mr-3 text-xs font-bold text-danger">{commitments.overdueDeliveries} متأخر عن موعد التسليم</span>}
              <span className="mr-3 text-[11px] text-muted">التزامات ستتحول إلى مستحقات عند الاستلام والفوترة</span>
            </button>
          )}
        </section>
      )}

      <section className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap gap-1.5">
          {([['invoices', el['tab-invoices']?.label ?? 'فواتير الموردين'], ['suppliers', el['tab-suppliers']?.label ?? 'أرصدة الموردين'], ['payments', 'المدفوعات'], ['aging', 'أعمار الديون']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${tab === id ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)}
            className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="">كل الموردين</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..."
              className="min-h-8 w-52 rounded-[2px] border border-line bg-surface-muted pr-8 pl-3 text-xs" />
          </div>
        </div>
      </section>

      {tab === 'invoices' && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">رقم الفاتورة</th>
                <th className="px-3 py-2 font-bold">المورد</th>
                <th className="px-3 py-2 font-bold">التاريخ</th>
                <th className="px-3 py-2 font-bold">الاستحقاق</th>
                <th className="px-3 py-2 font-bold">الإجمالي</th>
                <th className="px-3 py-2 font-bold">المدفوع</th>
                <th className="px-3 py-2 font-bold">المتبقي</th>
                <th className="px-3 py-2 font-bold">عمر الدين</th>
                <th className="px-3 py-2 font-bold">المطابقة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredInvoices.length === 0 ? (
                <tr><td colSpan={9} className="px-3 py-8 text-center text-muted">لا توجد فواتير مستحقة على الموردين.</td></tr>
              ) : filteredInvoices.map((i) => (
                <tr key={i.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono font-bold text-primary">{i.invoiceNumber}</td>
                  <td className="px-3 py-2.5 font-bold">{i.supplierName}</td>
                  <td className="px-3 py-2.5 font-mono text-muted">{i.date?.slice(0, 10)}</td>
                  <td className="px-3 py-2.5 font-mono">{i.dueDate?.slice(0, 10) || '—'}</td>
                  <td className="px-3 py-2.5">{fmt(i.totalAmount)}</td>
                  <td className="px-3 py-2.5 text-success">{fmt(i.paidAmount)}</td>
                  <td className="px-3 py-2.5 font-bold text-danger">{fmt(i.remainingAmount)}</td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${BUCKET_CLS[i.agingBucket]}`}>
                      {BUCKET_LABEL[i.agingBucket]}{i.daysOverdue > 0 ? ` (${i.daysOverdue}ي)` : ''}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      i.matchingStatus === 'MATCHED' ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
                      {i.matchingStatus === 'MATCHED' ? 'مطابقة' : i.matchingStatus || '—'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'suppliers' && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">المورد</th>
                <th className="px-3 py-2 font-bold">عدد الفواتير</th>
                <th className="px-3 py-2 font-bold">إجمالي المفوتر</th>
                <th className="px-3 py-2 font-bold">المدفوع</th>
                <th className="px-3 py-2 font-bold">الرصيد</th>
                <th className="px-3 py-2 font-bold">متأخر</th>
                <th className="px-3 py-2 font-bold">أقدم استحقاق</th>
                <th className="px-3 py-2 font-bold">إجراءات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {balances.length === 0 ? (
                <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد مستحقات على الموردين.</td></tr>
              ) : balances.map((b) => (
                <tr key={b.supplierId} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-bold">{b.supplierName}</td>
                  <td className="px-3 py-2.5">{b.invoiceCount}</td>
                  <td className="px-3 py-2.5">{fmt(b.totalInvoiced)}</td>
                  <td className="px-3 py-2.5 text-success">{fmt(b.totalPaid)}</td>
                  <td className="px-3 py-2.5 font-bold text-danger">{fmt(b.balance)}</td>
                  <td className="px-3 py-2.5">
                    {b.overdueAmount > 0
                      ? <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">{fmt(b.overdueAmount)}</span>
                      : <span className="text-muted">—</span>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-muted">{b.oldestDueDate || '—'}</td>
                  <td className="px-3 py-2.5">
                    <button type="button" onClick={() => openStatement(b.supplierId)}
                      className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">كشف حساب</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'payments' && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">رقم السند</th>
                <th className="px-3 py-2 font-bold">المورد</th>
                <th className="px-3 py-2 font-bold">التاريخ</th>
                <th className="px-3 py-2 font-bold">المبلغ</th>
                <th className="px-3 py-2 font-bold">طريقة الدفع</th>
                <th className="px-3 py-2 font-bold">ملاحظات</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {payments.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-8 text-center text-muted">لا توجد مدفوعات مسجلة.</td></tr>
              ) : payments.map((p) => (
                <tr key={p.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono font-bold text-primary">{p.receiptNumber}</td>
                  <td className="px-3 py-2.5 font-bold">{p.supplierName}</td>
                  <td className="px-3 py-2.5 font-mono text-muted">{p.date?.slice(0, 10)}</td>
                  <td className="px-3 py-2.5 font-bold text-success">{fmt(p.amount)}</td>
                  <td className="px-3 py-2.5">{p.paymentType}</td>
                  <td className="px-3 py-2.5 text-muted">{p.notes || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'aging' && summary && (
        <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {summary.aging.map((a) => (
            <div key={a.bucket} className="rounded-[2px] border border-line bg-surface p-4 text-center">
              <div className={`mx-auto mb-2 w-fit rounded-full px-3 py-1 text-[11px] font-bold ${BUCKET_CLS[a.bucket]}`}>{a.label}</div>
              <div className="text-xl font-black text-ink">{fmt(a.amount)}</div>
              <div className="mt-1 text-[11px] text-muted">{a.count} فاتورة</div>
            </div>
          ))}
        </section>
      )}

      {/* Statement modal */}
      {statement && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setStatement(null)}>
          <div className="max-h-[85vh] w-full max-w-3xl overflow-y-auto rounded-lg bg-surface p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-black">كشف حساب — {statement.supplierName}</h3>
              <button type="button" onClick={() => setStatement(null)} className="text-muted hover:text-ink">✕</button>
            </div>
            <div className="mb-3 grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded border border-line p-2"><div className="text-muted">رصيد أول المدة</div><b>{fmt(statement.openingBalance)}</b></div>
              <div className="rounded border border-line p-2"><div className="text-muted">فواتير</div><b>{statement.invoices.length}</b></div>
              <div className="rounded border border-line p-2"><div className="text-muted">رصيد آخر المدة</div><b className="text-danger">{fmt(statement.closingBalance)}</b></div>
            </div>
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line text-[10px] text-muted">
                <tr><th className="py-1">البيان</th><th>مدين</th><th>دائن</th><th>الرصيد</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {statement.invoices.map((i) => (
                  <tr key={`i-${i.id}`}>
                    <td className="py-1">فاتورة {i.invoiceNumber} — {i.date?.slice(0, 10)}</td>
                    <td className="text-danger">{fmt(i.totalAmount)}</td><td></td><td></td>
                  </tr>
                ))}
                {statement.payments.map((p) => (
                  <tr key={`p-${p.id}`}>
                    <td className="py-1">دفعة {p.receiptNumber} — {p.date?.slice(0, 10)}</td>
                    <td></td><td className="text-success">{fmt(p.amount)}</td><td></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="mt-3 flex justify-end gap-2">
              <button type="button" onClick={() => navigate('/purchases')} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white">
                <ArrowLeft className="h-3.5 w-3.5" /> إدارة المشتريات والمدفوعات
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default PayablesPage;
