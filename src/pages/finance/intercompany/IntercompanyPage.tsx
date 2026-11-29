import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Building2, CheckCircle2, Plus } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { CompanyService } from '../../../services/domains/organization/CompanyService';
import {
  IntercompanyService,
  type IntercompanyTx,
  type IntercompanyTxType,
} from '../../../services/domains/finance/IntercompanyService';
import type { Company } from '../../../types';

const TYPE_LABEL: Record<IntercompanyTx['type'], string> = {
  SUPPLY_ORDER: 'طلب توريد داخلي',
  STOCK_TRANSFER: 'تحويل مخزني بين الشركات',
  SERVICE_CHARGE: 'تحميل مصروف / خدمة',
};

const fmt = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' ج';

export const IntercompanyPage: React.FC = () => {
  const companies = useMemo<Company[]>(() => {
    try {
      return new CompanyService().getAllCompanies(false);
    } catch {
      return [];
    }
  }, []);

  const service = useMemo(() => new IntercompanyService(), []);
  const [txs, setTxs] = useState<IntercompanyTx[]>([]);

  useEffect(() => {
    try {
      setTxs(service.getAll());
    } catch {
      setTxs([]);
    }
  }, [service]);
  const [form, setForm] = useState({
    fromCompanyId: companies[0]?.id || '',
    toCompanyId: companies[1]?.id || companies[0]?.id || '',
    type: 'SUPPLY_ORDER' as IntercompanyTxType,
    amount: '',
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(form.amount) || 0;
    if (!form.fromCompanyId || !form.toCompanyId || amount <= 0) return;
    const fromName = companies.find((c) => c.id === form.fromCompanyId)?.name || form.fromCompanyId;
    const toName = companies.find((c) => c.id === form.toCompanyId)?.name || form.toCompanyId;
    const created = service.create({
      fromCompanyId: form.fromCompanyId,
      fromCompanyName: fromName,
      toCompanyId: form.toCompanyId,
      toCompanyName: toName,
      type: form.type,
      amount,
    });
    setTxs((prev) => [created, ...prev]);
    setForm((f) => ({ ...f, amount: '' }));
  };

  const totalPending = txs.filter((t) => t.status === 'PENDING').reduce((s, t) => s + t.amount, 0);
  const totalSettled = txs.filter((t) => t.status === 'SETTLED').reduce((s, t) => s + t.amount, 0);

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<ArrowLeftRight className="h-5 w-5" />}
        eyebrow="المجموعة والشركات"
        title="التعاملات بين شركات المجموعة (Intercompany)"
        description="إدارة طلبات التوريد الداخلية، التحويلات بين الشركات، والأرصدة المتبادلة للتسوية والتجميع المالي."
      />

      {/* KPIs */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>الشركات النشطة</span>
            <Building2 className="h-4 w-4 text-primary" />
          </div>
          <div className="mt-1 text-2xl font-black text-ink">{companies.length}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">أرصدة متبادلة معلقة</div>
          <div className="mt-1 text-xl font-black text-warning">{fmt(totalPending)}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>معاملات تمت تسويتها</span>
            <CheckCircle2 className="h-4 w-4 text-success" />
          </div>
          <div className="mt-1 text-xl font-black text-success">{fmt(totalSettled)}</div>
        </div>
      </section>

      {/* Create Form */}
      <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2.5 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-5">
        <select
          value={form.fromCompanyId}
          onChange={(e) => setForm((f) => ({ ...f, fromCompanyId: e.target.value }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        >
          <option value="">من شركة...</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={form.toCompanyId}
          onChange={(e) => setForm((f) => ({ ...f, toCompanyId: e.target.value }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        >
          <option value="">إلى شركة...</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={form.type}
          onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as IntercompanyTx['type'] }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        >
          {Object.entries(TYPE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>{v}</option>
          ))}
        </select>
        <input
          type="number"
          min={1}
          placeholder="القيمة"
          value={form.amount}
          onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        />
        <button
          type="submit"
          className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          إنشاء معاملة داخلية
        </button>
      </form>

      {/* Table */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم المعاملة</th>
              <th className="px-3 py-2 font-bold">من شركة</th>
              <th className="px-3 py-2 font-bold">إلى شركة</th>
              <th className="px-3 py-2 font-bold">النوع</th>
              <th className="px-3 py-2 font-bold">القيمة</th>
              <th className="px-3 py-2 font-bold">التاريخ</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {txs.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-muted">
                  لا توجد معاملات بين الشركات مسجلة.
                </td>
              </tr>
            ) : (
              txs.map((t) => (
                <tr key={t.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono font-bold text-primary">{t.code}</td>
                  <td className="px-3 py-2.5 font-bold">{t.fromCompanyName}</td>
                  <td className="px-3 py-2.5 font-bold">{t.toCompanyName}</td>
                  <td className="px-3 py-2.5">{TYPE_LABEL[t.type]}</td>
                  <td className="px-3 py-2.5 font-bold text-ink">{fmt(t.amount)}</td>
                  <td className="px-3 py-2.5 font-mono text-muted">{t.date}</td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        t.status === 'SETTLED'
                          ? 'bg-success-soft text-success'
                          : 'bg-warning-soft text-warning'
                      }`}
                    >
                      {t.status === 'SETTLED' ? 'مسواة' : 'معلقة'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5">
                    {t.status !== 'SETTLED' && (
                      <button
                        type="button"
                        onClick={() => {
                          service.settle(t.id);
                          setTxs((prev) =>
                            prev.map((x) => (x.id === t.id ? { ...x, status: 'SETTLED' } : x))
                          );
                        }}
                        className="rounded bg-success-soft px-2 py-1 text-[10px] font-bold text-success hover:opacity-80"
                      >
                        تسوية
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
};
export default IntercompanyPage;
