import React, { useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, Building2, CheckCircle2, Plus } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { CompanyService } from '../../../services/domains/organization/CompanyService';
import {
  type IntercompanyTx,
  type IntercompanyTxType,
} from '../../../services/domains/finance/IntercompanyService';
import { createRoutedIntercompanyService } from '../../../services/domains/finance/financeLanOps';
import type { Company } from '../../../types';
import { useActivityElements } from '../../../hooks/domains/config/useActivityUi';
import { Link } from 'react-router-dom';
import { isActivityPathHidden } from '../../../config/activityPageVisibility';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';

const TYPE_LABEL: Record<IntercompanyTx['type'], string> = {
  SUPPLY_ORDER: 'طلب توريد داخلي',
  STOCK_TRANSFER: 'تحويل مخزني بين الشركات',
  SERVICE_CHARGE: 'تحميل مصروف / خدمة',
};

const fmt = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' ج';

export const IntercompanyLedgerPanel: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
  const companies = useMemo<Company[]>(() => {
    try {
      return new CompanyService().getAllCompanies(false);
    } catch {
      return [];
    }
  }, []);

  const service = useMemo(() => createRoutedIntercompanyService(), []);
  const el = useActivityElements('/finance/intercompany');
  const typeLabel = (t: IntercompanyTx['type']) => el[`type-${t}`]?.label ?? TYPE_LABEL[t];
  const allowedTypes = (Object.keys(TYPE_LABEL) as IntercompanyTx['type'][]).filter((t) => el[`type-${t}`]?.visible !== false);
  const companyLabel = el['company-label']?.label ?? 'الشركة';
  const hasInventoryLink = !isActivityPathHidden('/inventory/intercompany', getEffectiveBusinessType());
  const [filterType, setFilterType] = useState<'ALL' | IntercompanyTx['type']>('ALL');
  const [filterStatus, setFilterStatus] = useState<'ALL' | 'PENDING' | 'SETTLED'>('ALL');
  const [formError, setFormError] = useState('');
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
    type: (allowedTypes[0] ?? 'SERVICE_CHARGE') as IntercompanyTxType,
    amount: '',
  });

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const amount = Number(form.amount) || 0;
    if (!form.fromCompanyId || !form.toCompanyId || amount <= 0) return;
    if (form.fromCompanyId === form.toCompanyId) {
      setFormError('لا يمكن إنشاء معاملة داخلية بين الشركة ونفسها.');
      return;
    }
    setFormError('');
    const fromName = companies.find((c) => c.id === form.fromCompanyId)?.name || form.fromCompanyId;
    const toName = companies.find((c) => c.id === form.toCompanyId)?.name || form.toCompanyId;
    const created = await service.create({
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
  // Pending items older than 30 days, and the net position per company pair.
  const stale = txs.filter((t) => t.status !== 'SETTLED' && (Date.now() - new Date(`${t.date}T00:00:00`).getTime()) / 86400000 > 30);
  const staleAmount = stale.reduce((s, t) => s + t.amount, 0);
  const netting = useMemo(() => {
    const map = new Map<string, { a: string; b: string; aName: string; bName: string; net: number; count: number }>();
    for (const t of txs.filter((x) => x.status !== 'SETTLED')) {
      const [a, b] = [t.fromCompanyId, t.toCompanyId].sort();
      const key = `${a}|${b}`;
      const entry = map.get(key) ?? {
        a, b,
        aName: t.fromCompanyId === a ? t.fromCompanyName : t.toCompanyName,
        bName: t.fromCompanyId === b ? t.fromCompanyName : t.toCompanyName,
        net: 0, count: 0,
      };
      // Positive net = company A is owed by B (A supplied / charged B).
      entry.net += t.fromCompanyId === a ? t.amount : -t.amount;
      entry.count += 1;
      map.set(key, entry);
    }
    return [...map.values()].filter((e) => e.count > 0).sort((x, y) => Math.abs(y.net) - Math.abs(x.net));
  }, [txs]);
  const visibleTxs = txs.filter((t) => (filterType === 'ALL' || t.type === filterType) && (filterStatus === 'ALL' || (filterStatus === 'SETTLED' ? t.status === 'SETTLED' : t.status !== 'SETTLED')));
  const totalSettled = txs.filter((t) => t.status === 'SETTLED').reduce((s, t) => s + t.amount, 0);

  return (
    <div className="erp-page space-y-4">
      {!embedded && (
        <PageHeader
          icon={<ArrowLeftRight className="h-5 w-5" />}
          eyebrow="المجموعة والشركات"
          title={el.title?.label ?? 'التعاملات بين شركات المجموعة (Intercompany)'}
          description="إدارة طلبات التوريد الداخلية، التحويلات بين الشركات، والأرصدة المتبادلة للتسوية والتجميع المالي."
        />
      )}

      {/* KPIs */}
      <section className="grid grid-cols-1 gap-3 sm:grid-cols-4">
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
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">معلقة أكثر من 30 يوماً</div>
          <div className={`mt-1 text-xl font-black ${stale.length ? 'text-danger' : 'text-ink'}`}>{stale.length}</div>
        </div>
      </section>

      {staleAmount > 0 && (
        <div className="rounded-[2px] border border-warning-border bg-warning-soft p-3 text-xs font-bold text-warning">
          {stale.length} معاملة معلقة منذ أكثر من 30 يوماً بقيمة {fmt(staleAmount)} — سوِّها قبل إقفال الفترة لتفادي فروق التجميع.
        </div>
      )}

      {netting.length > 0 && (
        <section className="rounded-[2px] border border-line bg-surface p-3">
          <h2 className="mb-2 text-xs font-extrabold text-ink">صافي المقاصة بين {companyLabel === 'الشركة' ? 'الشركات' : companyLabel} (المعلق فقط)</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {netting.map((n) => {
              const creditor = n.net >= 0 ? n.aName : n.bName;
              const debtor = n.net >= 0 ? n.bName : n.aName;
              return (
                <div key={`${n.a}|${n.b}`} className="rounded-xl bg-surface-muted p-2.5">
                  <p className="truncate text-[10px] font-semibold text-muted">{n.count} معاملة معلقة</p>
                  <p className="mt-0.5 text-xs font-bold text-ink">{debtor} ← يسدد إلى {creditor}</p>
                  <p className="text-sm font-black text-primary">{fmt(Math.abs(n.net))}</p>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Create Form */}
      <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2.5 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-5">
        <select
          value={form.fromCompanyId}
          onChange={(e) => setForm((f) => ({ ...f, fromCompanyId: e.target.value }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        >
          <option value="">من {companyLabel}...</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={form.toCompanyId}
          onChange={(e) => setForm((f) => ({ ...f, toCompanyId: e.target.value }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        >
          <option value="">إلى {companyLabel}...</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select
          value={form.type}
          onChange={(e) => setForm((f) => ({ ...f, type: e.target.value as IntercompanyTx['type'] }))}
          className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
        >
          {allowedTypes.map((k) => (
            <option key={k} value={k}>{typeLabel(k)}</option>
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

      {formError && <div className="rounded-[2px] border border-danger-border bg-danger-soft p-2 text-xs font-bold text-danger">{formError}</div>}

      <div className="flex flex-wrap items-center gap-2 text-xs">
        <select value={filterType} onChange={(e) => setFilterType(e.target.value as typeof filterType)} className="rounded border border-line bg-surface-muted px-2.5 py-1.5">
          <option value="ALL">كل الأنواع</option>
          {allowedTypes.map((k) => <option key={k} value={k}>{typeLabel(k)}</option>)}
        </select>
        <select value={filterStatus} onChange={(e) => setFilterStatus(e.target.value as typeof filterStatus)} className="rounded border border-line bg-surface-muted px-2.5 py-1.5">
          <option value="ALL">كل الحالات</option>
          <option value="PENDING">المعلقة</option>
          <option value="SETTLED">المسواة</option>
        </select>
        {hasInventoryLink && (
          <Link to="/inventory/intercompany" className="mr-auto font-bold text-primary hover:underline">
            فتح طلبات التوريد المخزنية بين الشركات
          </Link>
        )}
      </div>

      {/* Table */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم المعاملة</th>
              <th className="px-3 py-2 font-bold">من {companyLabel}</th>
              <th className="px-3 py-2 font-bold">إلى {companyLabel}</th>
              <th className="px-3 py-2 font-bold">النوع</th>
              <th className="px-3 py-2 font-bold">القيمة</th>
              <th className="px-3 py-2 font-bold">التاريخ</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
              <th className="px-3 py-2 font-bold">إجراء</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {visibleTxs.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-muted">
                  لا توجد معاملات مطابقة.
                </td>
              </tr>
            ) : (
              visibleTxs.map((t) => (
                <tr key={t.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono font-bold text-primary">{t.code}</td>
                  <td className="px-3 py-2.5 font-bold">{t.fromCompanyName}</td>
                  <td className="px-3 py-2.5 font-bold">{t.toCompanyName}</td>
                  <td className="px-3 py-2.5">{typeLabel(t.type)}</td>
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
                        onClick={async () => {
                          await service.settle(t.id);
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
export default IntercompanyLedgerPanel;
