import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, ArrowLeftRight, Banknote, Landmark, Search, Wallet } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { TreasuryService, type MoneyMovement, type PendingCheque, type BankTransfer, type TreasuryAccount, type TreasurySummary } from '../../../services/domains/finance/TreasuryService';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(n || 0) + ' ج';
const today = () => new Date().toISOString().slice(0, 10);
const monthAgo = () => { const d = new Date(); d.setDate(d.getDate() - 30); return d.toISOString().slice(0, 10); };



export const TreasuryPage: React.FC = () => {
  const service = useMemo(() => new TreasuryService(), []);
  const navigate = useNavigate();
  const [tab, setTab] = useState<'accounts' | 'movements' | 'cheques' | 'transfers'>('accounts');
  const [summary, setSummary] = useState<TreasurySummary | null>(null);
  const [accounts, setAccounts] = useState<TreasuryAccount[]>([]);
  const [registers, setRegisters] = useState<{ id: string; name: string; balance: number; isActive: boolean }[]>([]);
  const [movements, setMovements] = useState<MoneyMovement[]>([]);
  const [cheques, setCheques] = useState<PendingCheque[]>([]);
  const [transfers, setTransfers] = useState<BankTransfer[]>([]);
  const [from, setFrom] = useState(monthAgo());
  const [to, setTo] = useState(today());
  const [search, setSearch] = useState('');

  const reload = useCallback(() => {
    try { setSummary(service.getTreasurySummary()); } catch { setSummary(null); }
    try { setAccounts(service.getBankAccounts()); } catch { setAccounts([]); }
    try { setRegisters(service.listCashRegisters()); } catch { setRegisters([]); }
    try { setMovements(service.getMoneyMovements(from, to)); } catch { setMovements([]); }
    try { setCheques(service.getPendingCheques()); } catch { setCheques([]); }
    try { setTransfers(service.getBankTransfers(from, to)); } catch { setTransfers([]); }
  }, [service, from, to]);

  useEffect(() => { reload(); }, [reload]);

  const filteredMovements = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return movements;
    return movements.filter((m) =>
      m.partyName.toLowerCase().includes(q) || m.reference.toLowerCase().includes(q) ||
      m.description.toLowerCase().includes(q));
  }, [movements, search]);

  const kpis = summary ? [
    { label: 'أرصدة البنوك', value: fmt(summary.totalBankBalance), icon: Landmark, cls: 'text-primary' },
    { label: 'أرصدة الخزائن', value: fmt(summary.cashRegistersBalance), icon: Wallet, cls: 'text-success' },
    { label: 'تحصيلات (30 يوم)', value: fmt(summary.receipts30d), icon: Banknote, cls: 'text-success' },
    { label: 'مدفوعات (30 يوم)', value: fmt(summary.payments30d), icon: ArrowLeftRight, cls: 'text-danger' },
    { label: 'شيكات معلقة', value: `${summary.pendingChequesCount} — ${fmt(summary.pendingChequesAmount)}`, icon: AlertTriangle, cls: summary.overdueChequesCount > 0 ? 'text-danger' : 'text-warning' },
  ] : [];

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<Landmark className="h-5 w-5" />}
        eyebrow="الخزينة والبنوك"
        title="الخزينة والبنوك"
        description="حسابات البنوك والخزائن وأرصدتها، سندات القبض والصرف، الشيكات، التحويلات البنكية، والتسويات. سندات القبض/الصرف تُنشأ من دورات العملاء والموردين والمصروفات."
      />

      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {kpis.map((k) => (
          <div key={k.label} className="rounded-[2px] border border-line bg-surface p-3">
            <div className="flex items-center justify-between text-xs text-muted">
              <span>{k.label}</span><k.icon className={`h-4 w-4 ${k.cls}`} />
            </div>
            <div className={`mt-1 text-lg font-black ${k.cls}`}>{k.value}</div>
          </div>
        ))}
      </section>

      <section className="flex flex-wrap items-center justify-between gap-2 rounded-[2px] border border-line bg-surface p-3">
        <div className="flex flex-wrap gap-1.5">
          {([['accounts', 'حسابات البنوك والخزائن'], ['movements', 'حركة النقدية'], ['cheques', 'الشيكات'], ['transfers', 'التحويلات']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)}
              className={`rounded-[2px] px-3 py-1.5 text-xs font-bold ${tab === id ? 'bg-primary text-white' : 'bg-surface-muted text-ink-secondary'}`}>
              {label}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span>من</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-line bg-surface-muted px-2 py-1.5" />
          <span>إلى</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border border-line bg-surface-muted px-2 py-1.5" />
          <div className="relative">
            <Search className="absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث..."
              className="min-h-8 w-44 rounded-[2px] border border-line bg-surface-muted pr-8 pl-3 text-xs" />
          </div>
        </div>
      </section>

      {tab === 'accounts' && (
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <div className="border-b border-line bg-surface-muted px-3 py-2 text-xs font-bold">حسابات البنوك</div>
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line text-[11px] text-ink-secondary">
                <tr><th className="px-3 py-2 font-bold">الحساب</th><th>البنك</th><th>الرقم</th><th>الرصيد الدفتري</th><th>الحساب المحاسبي</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {accounts.length === 0 ? (
                  <tr><td colSpan={5} className="px-3 py-6 text-center text-muted">لا توجد حسابات بنكية.</td></tr>
                ) : accounts.map((a) => (
                  <tr key={a.id} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2 font-bold">{a.accountName}</td>
                    <td className="px-3 py-2">{a.bankName}</td>
                    <td className="px-3 py-2 font-mono">{a.accountNumber}</td>
                    <td className="px-3 py-2 font-bold text-primary">{fmt(a.bookBalance)}</td>
                    <td className="px-3 py-2 font-mono text-muted">{a.glAccountCode || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end border-t border-line p-2">
              <button type="button" onClick={() => navigate('/finance/bank-reconciliation')}
                className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">
                التسوية البنكية <ArrowLeftRight className="h-3 w-3" />
              </button>
            </div>
          </section>

          <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
            <div className="border-b border-line bg-surface-muted px-3 py-2 text-xs font-bold">الخزائن (أدراج النقدية)</div>
            <table className="w-full text-right text-xs">
              <thead className="border-b border-line text-[11px] text-ink-secondary">
                <tr><th className="px-3 py-2 font-bold">الخزينة</th><th>الرصيد</th><th>الحالة</th></tr>
              </thead>
              <tbody className="divide-y divide-line">
                {registers.length === 0 ? (
                  <tr><td colSpan={3} className="px-3 py-6 text-center text-muted">لا توجد خزائن.</td></tr>
                ) : registers.map((r) => (
                  <tr key={r.id} className="hover:bg-surface-muted/40">
                    <td className="px-3 py-2 font-bold">{r.name}</td>
                    <td className="px-3 py-2 font-bold text-success">{fmt(r.balance)}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${r.isActive ? 'bg-success-soft text-success' : 'bg-surface-muted text-muted'}`}>
                        {r.isActive ? 'نشطة' : 'موقوفة'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="flex justify-end gap-2 border-t border-line p-2">
              <button type="button" onClick={() => navigate('/finance/receivables')}
                className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">سندات القبض (عملاء)</button>
              <button type="button" onClick={() => navigate('/purchasing')}
                className="rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">سندات الصرف (موردون)</button>
            </div>
          </section>
        </div>
      )}

      {tab === 'movements' && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">التاريخ</th>
                <th className="px-3 py-2 font-bold">النوع</th>
                <th className="px-3 py-2 font-bold">الطرف</th>
                <th className="px-3 py-2 font-bold">المرجع</th>
                <th className="px-3 py-2 font-bold">البيان</th>
                <th className="px-3 py-2 font-bold">المبلغ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {filteredMovements.length === 0 ? (
                <tr><td colSpan={6} className="px-3 py-8 text-center text-muted">لا توجد حركات نقدية في الفترة.</td></tr>
              ) : filteredMovements.map((m) => (
                <tr key={m.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono text-muted">{m.date?.slice(0, 10)}</td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${m.type === 'RECEIPT' ? 'bg-success-soft text-success' : 'bg-danger-soft text-danger'}`}>
                      {m.type === 'RECEIPT' ? 'قبض' : 'صرف'}
                    </span>
                  </td>
                  <td className="px-3 py-2.5 font-bold">{m.partyName}</td>
                  <td className="px-3 py-2.5 font-mono text-primary">{m.reference}</td>
                  <td className="px-3 py-2.5 text-muted">{m.description}</td>
                  <td className={`px-3 py-2.5 font-bold ${m.type === 'RECEIPT' ? 'text-success' : 'text-danger'}`}>{fmt(m.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {tab === 'cheques' && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">رقم الشيك</th>
                <th className="px-3 py-2 font-bold">النوع</th>
                <th className="px-3 py-2 font-bold">الطرف</th>
                <th className="px-3 py-2 font-bold">البنك</th>
                <th className="px-3 py-2 font-bold">المبلغ</th>
                <th className="px-3 py-2 font-bold">الاستحقاق</th>
                <th className="px-3 py-2 font-bold">الحالة</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {cheques.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد شيكات معلقة.</td></tr>
              ) : cheques.map((c) => (
                <tr key={c.id} className={`hover:bg-surface-muted/40 ${c.daysToDue < 0 ? 'bg-danger-soft/40' : ''}`}>
                  <td className="px-3 py-2.5 font-mono font-bold text-primary">{c.chequeNumber}</td>
                  <td className="px-3 py-2.5">{c.type === 'RECEIVED' ? 'وارد' : 'صادر'}</td>
                  <td className="px-3 py-2.5 font-bold">{c.partyName}</td>
                  <td className="px-3 py-2.5">{c.bankName || '—'}</td>
                  <td className="px-3 py-2.5 font-bold">{fmt(c.amount)}</td>
                  <td className="px-3 py-2.5 font-mono">
                    {c.dueDate}
                    {c.daysToDue < 0 && <span className="mr-1 rounded-full bg-danger px-1.5 text-[9px] font-bold text-white">متأخر {-c.daysToDue}ي</span>}
                    {c.daysToDue >= 0 && c.daysToDue <= 7 && <span className="mr-1 rounded-full bg-warning px-1.5 text-[9px] font-bold text-white">خلال {c.daysToDue}ي</span>}
                  </td>
                  <td className="px-3 py-2.5">
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      c.status === 'DEPOSITED' ? 'bg-info/10 text-info' : 'bg-warning-soft text-warning'}`}>
                      {c.status === 'PENDING' ? 'معلق' : c.status === 'DEPOSITED' ? 'مودع' : c.status === 'RE_PRESENTED' ? 'معاد تقديمه' : c.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex justify-end border-t border-line p-2">
            <button type="button" onClick={() => navigate('/finance/cheques')}
              className="inline-flex items-center gap-1 rounded border border-line px-2 py-1 text-[10px] font-bold text-primary hover:bg-surface-muted">
              إدارة الشيكات كاملة <ArrowLeftRight className="h-3 w-3" />
            </button>
          </div>
        </section>
      )}

      {tab === 'transfers' && (
        <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
          <table className="w-full text-right text-xs">
            <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
              <tr>
                <th className="px-3 py-2 font-bold">التاريخ</th>
                <th className="px-3 py-2 font-bold">من حساب</th>
                <th className="px-3 py-2 font-bold">إلى حساب</th>
                <th className="px-3 py-2 font-bold">المبلغ</th>
                <th className="px-3 py-2 font-bold">البيان</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {transfers.length === 0 ? (
                <tr><td colSpan={5} className="px-3 py-8 text-center text-muted">لا توجد تحويلات بنكية في الفترة (تحويلات تُنشأ بقيود يدوية بين حسابين بنكيين).</td></tr>
              ) : transfers.map((t) => (
                <tr key={t.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2.5 font-mono text-muted">{t.date?.slice(0, 10)}</td>
                  <td className="px-3 py-2.5">{t.fromAccount}</td>
                  <td className="px-3 py-2.5">{t.toAccount}</td>
                  <td className="px-3 py-2.5 font-bold text-primary">{fmt(t.amount)}</td>
                  <td className="px-3 py-2.5 text-muted">{t.description}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
};

export default TreasuryPage;
