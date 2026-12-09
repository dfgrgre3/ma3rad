import React, { useEffect, useMemo, useState } from 'react';
import { commercialContractsDomain } from '../../services/domains/lan/routedDomains';
import { AlertTriangle, FileSignature, Plus, Search } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import {
  CommercialContractService,
  type CommercialContract,
  type ContractPartyType,
  type ContractStatus,
} from '../../services/domains/contracts/CommercialContractService';

const STATUS_META: Record<ContractStatus, { label: string; cls: string }> = {
  DRAFT: { label: 'مسودة', cls: 'bg-surface-sunken text-ink-secondary' },
  ACTIVE: { label: 'ساري', cls: 'bg-success-soft text-success' },
  EXPIRED: { label: 'منتهي', cls: 'bg-danger-soft text-danger' },
  SUSPENDED: { label: 'موقوف', cls: 'bg-warning-soft text-warning' },
};

const fmt = (n: number) =>
  new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 0 }).format(Math.round(n)) + ' ج';

export const CommercialContractsPage: React.FC = () => {
  const service = useMemo(() => commercialContractsDomain.create(), []);
  const [contracts, setContracts] = useState<CommercialContract[]>([]);
  const [search, setSearch] = useState('');
  const [partyFilter, setPartyFilter] = useState<'ALL' | ContractPartyType>('ALL');
  const [showForm, setShowForm] = useState(false);

  useEffect(() => {
    try {
      setContracts(service.getAll());
    } catch {
      setContracts([]);
    }
  }, [service]);
  const [form, setForm] = useState({
    title: '',
    partyType: 'CUSTOMER' as ContractPartyType,
    partyName: '',
    value: '',
    startDate: '',
    endDate: '',
  });

  const filtered = useMemo(
    () =>
      contracts.filter((c) => {
        const matchParty = partyFilter === 'ALL' || c.partyType === partyFilter;
        const q = search.trim().toLowerCase();
        const matchSearch =
          !q ||
          c.code.toLowerCase().includes(q) ||
          c.title.toLowerCase().includes(q) ||
          c.partyName.toLowerCase().includes(q);
        return matchParty && matchSearch;
      }),
    [contracts, partyFilter, search]
  );

  const totalValue = contracts.reduce((s, c) => s + c.value + c.changeOrdersAmount, 0);
  const totalBilled = contracts.reduce((s, c) => s + c.billedAmount, 0);
  const activeCount = contracts.filter((c) => c.status === 'ACTIVE').length;
  const expiringSoon = contracts.filter((c) => {
    if (!c.endDate || c.status !== 'ACTIVE') return false;
    const diff = (new Date(c.endDate).getTime() - Date.now()) / 86400000;
    return diff >= 0 && diff <= 30;
  }).length;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.title.trim() || !form.partyName.trim()) return;
    const created = await service.create({
      title: form.title.trim(),
      partyType: form.partyType,
      partyName: form.partyName.trim(),
      value: Number(form.value) || 0,
      startDate: form.startDate || new Date().toISOString().slice(0, 10),
      endDate: form.endDate || '',
    });
    setContracts((prev) => [created, ...prev]);
    setForm({ title: '', partyType: 'CUSTOMER', partyName: '', value: '', startDate: '', endDate: '' });
    setShowForm(false);
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<FileSignature className="h-5 w-5" />}
        eyebrow="إدارة العقود والالتزامات"
        title="العقود التجارية والمستخلصات"
        description="إدارة عقود العملاء والموردين، أوامر التغيير، المستخلصات، وتنبيهات انتهاء العقود."
      />

      {/* KPIs */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">العقود السارية</div>
          <div className="mt-1 text-2xl font-black text-primary">{activeCount}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">إجمالي قيمة العقود</div>
          <div className="mt-1 text-xl font-black text-ink">{fmt(totalValue)}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="text-xs text-muted">المفوتر / المستخلصات</div>
          <div className="mt-1 text-xl font-black text-success">{fmt(totalBilled)}</div>
        </div>
        <div className="rounded-[2px] border border-line bg-surface p-3">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>تنتهي خلال 30 يوماً</span>
            <AlertTriangle className="h-4 w-4 text-warning" />
          </div>
          <div className="mt-1 text-2xl font-black text-warning">{expiringSoon}</div>
        </div>
      </section>

      {/* Toolbar */}
      <section className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث برقم العقد أو الطرف..."
              className="min-h-8 rounded-[2px] border border-line bg-surface-muted pr-8 pl-3 text-xs focus:border-primary focus:outline-none"
            />
          </div>
          <select
            value={partyFilter}
            onChange={(e) => setPartyFilter(e.target.value as any)}
            className="min-h-8 rounded-[2px] border border-line bg-surface-muted px-2.5 text-xs font-bold"
          >
            <option value="ALL">جميع العقود</option>
            <option value="CUSTOMER">عقود العملاء</option>
            <option value="SUPPLIER">عقود الموردين</option>
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-[2px] bg-primary px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
        >
          <Plus className="h-3.5 w-3.5" />
          عقد جديد
        </button>
      </section>

      {showForm && (
        <form onSubmit={handleCreate} className="grid grid-cols-1 gap-2.5 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-6">
          <input
            type="text"
            required
            placeholder="عنوان العقد"
            value={form.title}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-2"
          />
          <select
            value={form.partyType}
            onChange={(e) => setForm((f) => ({ ...f, partyType: e.target.value as ContractPartyType }))}
            className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs"
          >
            <option value="CUSTOMER">عميل</option>
            <option value="SUPPLIER">مورد</option>
          </select>
          <input
            type="text"
            required
            placeholder="اسم العميل / المورد"
            value={form.partyName}
            onChange={(e) => setForm((f) => ({ ...f, partyName: e.target.value }))}
            className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
          />
          <input
            type="number"
            min={0}
            placeholder="قيمة العقد"
            value={form.value}
            onChange={(e) => setForm((f) => ({ ...f, value: e.target.value }))}
            className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs"
          />
          <button
            type="submit"
            className="rounded bg-success px-3 py-1.5 text-xs font-bold text-white hover:opacity-90"
          >
            حفظ العقد
          </button>
        </form>
      )}

      {/* Table */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2 font-bold">رقم العقد</th>
              <th className="px-3 py-2 font-bold">العنوان</th>
              <th className="px-3 py-2 font-bold">النوع</th>
              <th className="px-3 py-2 font-bold">الطرف المقابل</th>
              <th className="px-3 py-2 font-bold">القيمة</th>
              <th className="px-3 py-2 font-bold">المفوتر</th>
              <th className="px-3 py-2 font-bold">البداية / النهاية</th>
              <th className="px-3 py-2 font-bold">الحالة</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-3 py-8 text-center text-muted">
                  لا توجد عقود تجارية مسجلة.
                </td>
              </tr>
            ) : (
              filtered.map((c) => {
                const st = STATUS_META[c.status];
                return (
                  <tr key={c.id} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2.5 font-mono font-bold text-primary">{c.code}</td>
                    <td className="px-3 py-2.5 font-bold text-ink">{c.title}</td>
                    <td className="px-3 py-2.5">{c.partyType === 'CUSTOMER' ? 'عميل' : 'مورد'}</td>
                    <td className="px-3 py-2.5">{c.partyName}</td>
                    <td className="px-3 py-2.5 font-bold">{fmt(c.value + c.changeOrdersAmount)}</td>
                    <td className="px-3 py-2.5 font-bold text-success">{fmt(c.billedAmount)}</td>
                    <td className="px-3 py-2.5 font-mono text-[11px] text-muted">
                      {c.startDate} → {c.endDate || '—'}
                    </td>
                    <td className="px-3 py-2.5">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${st.cls}`}>
                        {st.label}
                      </span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </section>
    </div>
  );
};
export default CommercialContractsPage;
