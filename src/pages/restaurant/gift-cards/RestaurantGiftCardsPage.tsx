import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RestaurantTabStrip } from '../shared/RestaurantTabStrip';
import { Gift, Plus } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { RestaurantService } from '../../../services/domains/restaurant/RestaurantService';
import type { GiftCard, GiftCardStatus, GiftCardTxn } from '../../../services/domains/restaurant/RestaurantGiftCardService';
import { routeRestaurant } from '../../../services/domains/restaurant/restaurantLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATUS_LABEL: Record<GiftCardStatus, string> = { ACTIVE: 'فعالة', REDEEMED: 'مستنفدة', CANCELLED: 'ملغاة' };
const STATUS_CLASS: Record<GiftCardStatus, string> = {
  ACTIVE: 'bg-success-soft text-success', REDEEMED: 'bg-surface-muted text-muted', CANCELLED: 'bg-danger-soft text-danger',
};
const TXN_LABEL = { ISSUE: 'بيع', RELOAD: 'شحن', REDEEM: 'استبدال', CANCEL: 'إلغاء/استرداد', FREEZE: 'تجميد', UNFREEZE: 'رفع التجميد', TRANSFER: 'تحويل' } as const;

interface IssueForm { amount: string; method: 'CASH' | 'CARD'; expiresAt: string; recipientName: string; purchaserName: string; notes: string; cardKind: 'PHYSICAL' | 'ELECTRONIC'; recipientEmail: string; recipientPhone: string }
const EMPTY_FORM: IssueForm = { amount: '', method: 'CASH', expiresAt: '', recipientName: '', purchaserName: '', notes: '', cardKind: 'PHYSICAL', recipientEmail: '', recipientPhone: '' };

export const RestaurantGiftCardsPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => new RestaurantService(), []);
  const [loading, setLoading] = useState(true);
  const [cards, setCards] = useState<GiftCard[]>([]);
  const [liability, setLiability] = useState({ activeCards: 0, outstanding: 0 });
  const [status, setStatus] = useState<GiftCardStatus | 'ALL'>('ACTIVE');
  const [search, setSearch] = useState('');
  const [form, setForm] = useState<IssueForm | null>(null);
  const [issued, setIssued] = useState<GiftCard | null>(null);
  const [detail, setDetail] = useState<GiftCard | null>(null);
  const [txns, setTxns] = useState<GiftCardTxn[]>([]);
  const [cancelReason, setCancelReason] = useState('');
  const [freezeReason, setFreezeReason] = useState('');
  const [lookupCode, setLookupCode] = useState('');
  const [lookupResult, setLookupResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [reloadForm, setReloadForm] = useState<{ amount: string; method: 'CASH' | 'CARD' } | null>(null);
  const [transferForm, setTransferForm] = useState<{ name: string; email: string; phone: string } | null>(null);
  const [integrity, setIntegrity] = useState<{ checked: number; mismatches: Array<{ code: string; difference: number }> } | null>(null);
  const [fraud, setFraud] = useState<Array<{ code: string; kind: string; detail: string }>>([]);
  const [salesReport, setSalesReport] = useState<ReturnType<RestaurantService['getGiftCardSalesReport']> | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setCards(service.listGiftCards({ status, search }));
      setLiability(service.getGiftCardLiability());
      try { setIntegrity(service.getGiftCardIntegrity()); } catch { setIntegrity(null); }
      try { setFraud(service.getGiftCardFraudSignals()); } catch { setFraud([]); }
      try { setSalesReport(service.getGiftCardSalesReport()); } catch { setSalesReport(null); }
    } catch (e: any) { toast.error('تعذر تحميل البطاقات', e?.message); }
    finally { setLoading(false); }
  }, [service, status, search, toast]);
  useEffect(load, [load]);

  const openDetail = (card: GiftCard) => {
    setDetail(card); setCancelReason(''); setFreezeReason('');
    try { setTxns(service.getGiftCardTransactions(card.id)); } catch { setTxns([]); }
  };

  const issue = async () => {
    if (!form) return;
    setBusy(true);
    try {
      const card = await routeRestaurant(service, 'issueGiftCard', {
        amount: Number(form.amount), method: form.method, expiresAt: form.expiresAt || null,
        recipientName: form.recipientName, purchaserName: form.purchaserName, notes: form.notes,
        cardKind: form.cardKind, recipientEmail: form.recipientEmail, recipientPhone: form.recipientPhone,
      });
      setForm(null); setIssued(card); load();
    } catch (e: any) { toast.error('تعذر إصدار البطاقة', e?.message); }
    finally { setBusy(false); }
  };

  const cancelCard = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      await routeRestaurant(service, 'cancelGiftCard', detail.id, cancelReason);
      toast.success('تم إلغاء البطاقة واسترداد قيمتها');
      setDetail(null); load();
    } catch (e: any) { toast.error('تعذر إلغاء البطاقة', e?.message); }
    finally { setBusy(false); }
  };

  const toggleFreeze = async () => {
    if (!detail) return;
    setBusy(true);
    try {
      const updated = await routeRestaurant(service, 'setGiftCardFrozen', detail.id, !detail.frozen, freezeReason);
      toast.success(updated.frozen ? 'تم تجميد البطاقة' : 'تم رفع التجميد');
      setFreezeReason(''); setDetail(updated); setTxns(service.getGiftCardTransactions(updated.id)); load();
    } catch (e: any) { toast.error('تعذر تغيير حالة التجميد', e?.message); }
    finally { setBusy(false); }
  };

  const runLookup = () => {
    try {
      const c = service.lookupGiftCard(lookupCode);
      setLookupResult(`الرصيد المتبقي: ${currency.format(c.balance)} من ${currency.format(c.initialAmount)} — ${c.frozen ? 'مجمّدة' : c.expired ? 'منتهية' : STATUS_LABEL[c.status]}${c.expiresAt ? ` — تنتهي ${c.expiresAt}` : ''}`);
    } catch (e: any) { setLookupResult(e?.message ?? 'بطاقة غير موجودة.'); }
  };

  const columns: DataTableColumn<GiftCard>[] = [
    { key: 'code', header: 'الكود', render: (c) => <span className="font-mono font-bold">{c.code}</span> },
    { key: 'recipient', header: 'المستلم', render: (c) => <>{c.recipientName ?? '—'}<span className="block text-[10px] text-muted">{c.cardKind === 'ELECTRONIC' ? 'إلكترونية' : 'مادية'}</span></> },
    { key: 'initial', header: 'القيمة', align: 'end', render: (c) => currency.format(c.initialAmount) },
    { key: 'balance', header: 'الرصيد', align: 'end', render: (c) => <b>{currency.format(c.balance)}</b> },
    { key: 'expires', header: 'الانتهاء', render: (c) => c.expiresAt ? <span className={c.expired ? 'text-danger' : ''}>{c.expiresAt}{c.expired ? ' (منتهية)' : ''}</span> : '—' },
    { key: 'status', header: 'الحالة', render: (c) => <span className={`rounded-full px-2 py-0.5 text-xs ${c.frozen ? 'bg-warning-soft text-warning' : STATUS_CLASS[c.status]}`}>{c.frozen ? 'مجمّدة' : STATUS_LABEL[c.status]}</span> },
  ];

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <RestaurantTabStrip group="promotions" />
      <PageHeader
        title="بطاقات الهدايا"
        description="بيع بطاقات مدفوعة مسبقًا واستبدالها كوسيلة دفع في نقطة البيع"
        actions={<Button variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setForm({ ...EMPTY_FORM })}>بيع بطاقة</Button>}
      />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatCard label="بطاقات فعالة" value={liability.activeCards} icon={<Gift size={16} />} />
        <StatCard label="الالتزام القائم (حساب 2108)" value={currency.format(liability.outstanding)} />
        {salesReport && <StatCard label="أرصدة خاملة >180 يومًا" value={`${salesReport.dormantCount} (${currency.format(salesReport.dormantBalance)})`} tone={salesReport.dormantCount ? 'warning' : 'success'} />}
        {salesReport && <StatCard label="تنتهي خلال 30 يومًا" value={`${salesReport.expiringSoonCount} (${currency.format(salesReport.expiringSoonBalance)})`} tone={salesReport.expiringSoonCount ? 'warning' : 'success'} />}
      </div>
      {integrity && (
        <div className={`rounded-xl border p-3 text-sm ${integrity.mismatches.length ? 'border-danger-border bg-danger-soft text-danger' : 'border-success-border bg-success-soft text-success'}`}>
          {integrity.mismatches.length ? <span><b>⛔ سلامة الرصيد:</b> {integrity.mismatches.length} بطاقة رصيدها لا يطابق دفترها: {integrity.mismatches.slice(0, 5).map((m) => `${m.code} (فرق ${m.difference})`).join(' · ')}</span> : <span><b>✓ سلامة الرصيد:</b> كل الأرصدة ({integrity.checked} بطاقة) تطابق دفاترها — لا زيادة بلا حركة موثقة.</span>}
          {salesReport && <span className="block text-xs mt-1">مبيعات: بيع {currency.format(salesReport.issued)} ({salesReport.issuedCount}) • شحن {currency.format(salesReport.reloaded)} • استبدال {currency.format(salesReport.redeemed)} • إلغاء {currency.format(salesReport.cancelled)}</span>}
        </div>
      )}
      {fraud.length > 0 && (
        <div className="rounded-xl border border-danger-border bg-danger-soft p-3 text-sm text-danger">
          <b>🚨 مؤشرات احتيال/إساءة:</b>{fraud.map((f, i) => <span key={i} className="block text-xs">{f.code}: {f.kind} — {f.detail}</span>)}
        </div>
      )}
      <Card className="p-4">
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <b>استعلام عن رصيد بطاقة:</b>
          <input className="rounded-lg border px-3 py-1.5 font-mono text-sm" dir="ltr" placeholder="GC-XXXX-XXXX" value={lookupCode} onChange={(e) => setLookupCode(e.target.value)} />
          <Button size="sm" variant="secondary" onClick={runLookup} disabled={!lookupCode.trim()}>استعلام</Button>
          {lookupResult && <span className="text-xs font-bold">{lookupResult}</span>}
        </div>
      </Card>
      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2 text-sm">
          {(['ACTIVE', 'REDEEMED', 'CANCELLED', 'ALL'] as const).map((s) => (
            <button key={s} type="button" onClick={() => setStatus(s)}
              className={`rounded-lg border px-3 py-1 text-xs font-bold ${status === s ? 'border-primary bg-primary text-white' : 'border-line bg-surface'}`}>
              {s === 'ALL' ? 'الكل' : STATUS_LABEL[s]}
            </button>
          ))}
          <input className="ms-auto rounded-lg border px-3 py-1.5 text-sm" placeholder="بحث بالكود أو الاسم…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        {loading ? <LoadingState /> : (
          <DataTable ariaLabel="بطاقات الهدايا" columns={columns} rows={cards} rowKey={(c) => c.id} onRowClick={openDetail}
            emptyTitle="لا توجد بطاقات" emptyDescription="بع أول بطاقة هدية" />
        )}
      </Card>

      <Modal open={!!form} onClose={() => setForm(null)} title="بيع بطاقة هدية" size="md"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button>
          <Button variant="primary" loading={busy} disabled={!(Number(form?.amount) > 0)} onClick={issue}>بيع وتحصيل</Button></>}>
        {form && (
          <div className="grid grid-cols-2 gap-3 text-sm">
            <FormField label="القيمة" required><input type="number" min={1} className="w-full rounded-lg border px-2 py-1.5" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} /></FormField>
            <FormField label="طريقة الدفع" required>
              <select className="w-full rounded-lg border px-2 py-1.5" value={form.method} onChange={(e) => setForm({ ...form, method: e.target.value as 'CASH' | 'CARD' })}>
                <option value="CASH">نقدي (يُسجَّل على وردية الكاشير)</option><option value="CARD">بطاقة</option>
              </select>
            </FormField>
            <FormField label="تاريخ الانتهاء (اختياري)"><input type="date" className="w-full rounded-lg border px-2 py-1.5" value={form.expiresAt} onChange={(e) => setForm({ ...form, expiresAt: e.target.value })} /></FormField>
            <FormField label="نوع البطاقة">
              <select className="w-full rounded-lg border px-2 py-1.5" value={form.cardKind} onChange={(e) => setForm({ ...form, cardKind: e.target.value as IssueForm['cardKind'] })}>
                <option value="PHYSICAL">مادية</option><option value="ELECTRONIC">إلكترونية (تُرسل للعميل)</option>
              </select>
            </FormField>
            <FormField label="اسم المستلم"><input className="w-full rounded-lg border px-2 py-1.5" value={form.recipientName} onChange={(e) => setForm({ ...form, recipientName: e.target.value })} /></FormField>
            {form.cardKind === 'ELECTRONIC' && <>
              <FormField label="بريد المستلم"><input type="email" dir="ltr" className="w-full rounded-lg border px-2 py-1.5" value={form.recipientEmail} onChange={(e) => setForm({ ...form, recipientEmail: e.target.value })} /></FormField>
              <FormField label="هاتف المستلم (واتساب)"><input dir="ltr" className="w-full rounded-lg border px-2 py-1.5" value={form.recipientPhone} onChange={(e) => setForm({ ...form, recipientPhone: e.target.value })} /></FormField>
            </>}
            <FormField label="اسم المشتري"><input className="w-full rounded-lg border px-2 py-1.5" value={form.purchaserName} onChange={(e) => setForm({ ...form, purchaserName: e.target.value })} /></FormField>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
          </div>
        )}
      </Modal>

      <Modal open={!!issued} onClose={() => setIssued(null)} title="تم إصدار البطاقة" size="sm"
        footer={<Button variant="primary" onClick={() => setIssued(null)}>تم</Button>}>
        {issued && (
          <div className="space-y-2 text-center">
            <div className="text-xs text-muted">سلّم هذا الكود للعميل — يُستخدم عند الدفع</div>
            <div className="rounded-xl border-2 border-dashed border-primary p-4 font-mono text-2xl font-black tracking-widest" dir="ltr">{issued.code}</div>
            <div className="text-sm font-bold">القيمة: {currency.format(issued.initialAmount)} — {issued.cardKind === 'ELECTRONIC' ? 'إلكترونية' : 'مادية'}</div>
            {issued.recipientPhone && <a className="inline-block rounded-lg border px-3 py-1.5 text-xs font-bold" target="_blank" rel="noreferrer" href={`https://wa.me/${issued.recipientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(`بطاقة هدية بقيمة ${currency.format(issued.initialAmount)} — الكود: ${issued.code}`)}`}>إرسال عبر واتساب</a>}
            {issued.recipientEmail && <a className="inline-block rounded-lg border px-3 py-1.5 text-xs font-bold" href={`mailto:${issued.recipientEmail}?subject=${encodeURIComponent('بطاقة هدية')}&body=${encodeURIComponent(`كود البطاقة: ${issued.code}\nالقيمة: ${currency.format(issued.initialAmount)}`)}`}>إرسال بالبريد</a>}
          </div>
        )}
      </Modal>

      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `بطاقة ${detail.code}` : ''} size="md"
        footer={<Button variant="secondary" onClick={() => setDetail(null)}>إغلاق</Button>}>
        {detail && (
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap gap-4 rounded-xl bg-surface-muted p-3 text-xs">
              <div>الرصيد: <b>{currency.format(detail.balance)}</b> من {currency.format(detail.initialAmount)}</div>
              <div>الحالة: <b>{detail.frozen ? 'مجمّدة' : STATUS_LABEL[detail.status]}</b></div>
              {detail.frozen && detail.frozenReason && <div>سبب التجميد: {detail.frozenReason}</div>}
              {detail.purchaserName && <div>المشتري: {detail.purchaserName}</div>}
            </div>
            <table className="w-full text-xs">
              <thead><tr className="border-b text-start"><th className="py-1">الحركة</th><th>المبلغ</th><th>الرصيد بعدها</th><th>الفاتورة</th><th>التاريخ</th></tr></thead>
              <tbody>
                {txns.map((t) => (
                  <tr key={t.id} className="border-b last:border-0">
                    <td className="py-1">{TXN_LABEL[t.type]}</td><td>{currency.format(t.amount)}</td><td>{currency.format(t.balanceAfter)}</td><td className="font-mono">{t.invoiceId ?? '—'}</td><td>{t.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {detail.status === 'ACTIVE' && !detail.expired && (
              <div className="space-y-2 rounded-lg border p-2">
                <div className="text-xs font-bold">شحن رصيد البطاقة</div>
                <div className="flex flex-wrap items-end gap-2">
                  <FormField label="المبلغ" required><input type="number" min={0.01} step="0.01" className="w-28 rounded-lg border px-2 py-1.5" value={reloadForm?.amount ?? ''} onChange={(e) => setReloadForm({ amount: e.target.value, method: reloadForm?.method ?? 'CASH' })} /></FormField>
                  <FormField label="الدفع"><select className="rounded-lg border px-2 py-1.5" value={reloadForm?.method ?? 'CASH'} onChange={(e) => setReloadForm({ amount: reloadForm?.amount ?? '', method: e.target.value as 'CASH' | 'CARD' })}><option value="CASH">نقدي</option><option value="CARD">بطاقة</option></select></FormField>
                  <Button variant="secondary" loading={busy} disabled={!(Number(reloadForm?.amount) > 0)} onClick={async () => { if (!reloadForm) return; try { const updated = await routeRestaurant(service, 'reloadGiftCard', detail.id, Number(reloadForm.amount), reloadForm.method); toast.success('تم شحن البطاقة'); setDetail(updated); setTxns(service.getGiftCardTransactions(updated.id)); load(); } catch (e: any) { toast.error(e?.message); } }}>شحن وتحصيل</Button>
                </div>
                <div className="text-xs font-bold pt-1">تحويل البطاقة لشخص آخر</div>
                <div className="flex flex-wrap items-end gap-2">
                  <FormField label="اسم المستلم الجديد"><input className="w-36 rounded-lg border px-2 py-1.5" value={transferForm?.name ?? ''} onChange={(e) => setTransferForm({ name: e.target.value, email: transferForm?.email ?? '', phone: transferForm?.phone ?? '' })} /></FormField>
                  <FormField label="بريد المستلم"><input dir="ltr" className="w-36 rounded-lg border px-2 py-1.5" value={transferForm?.email ?? ''} onChange={(e) => setTransferForm({ name: transferForm?.name ?? '', email: e.target.value, phone: transferForm?.phone ?? '' })} /></FormField>
                  <FormField label="هاتف المستلم"><input dir="ltr" className="w-32 rounded-lg border px-2 py-1.5" value={transferForm?.phone ?? ''} onChange={(e) => setTransferForm({ name: transferForm?.name ?? '', email: transferForm?.email ?? '', phone: e.target.value })} /></FormField>
                  <Button variant="secondary" loading={busy} disabled={!transferForm?.name.trim() && !transferForm?.email.trim() && !transferForm?.phone.trim()} onClick={async () => { if (!transferForm) return; try { const updated = await routeRestaurant(service, 'transferGiftCard', detail.id, transferForm.name, transferForm.email || undefined, transferForm.phone || undefined); toast.success('تم تحويل البطاقة'); setDetail(updated); setTxns(service.getGiftCardTransactions(updated.id)); load(); } catch (e: any) { toast.error(e?.message); } }}>تحويل</Button>
                </div>
              </div>
            )}
            {detail.status === 'ACTIVE' && (
              <div className="flex items-end gap-2">
                {!detail.frozen && (
                  <FormField label="سبب التجميد" required className="flex-1">
                    <input className="w-full rounded-lg border px-2 py-1.5" value={freezeReason} onChange={(e) => setFreezeReason(e.target.value)} />
                  </FormField>
                )}
                <Button variant="secondary" loading={busy} disabled={!detail.frozen && !freezeReason.trim()} onClick={toggleFreeze}>{detail.frozen ? 'رفع التجميد' : 'تجميد البطاقة'}</Button>
              </div>
            )}
            {detail.status === 'ACTIVE' && !detail.frozen && detail.balance === detail.initialAmount && (
              <div className="flex items-end gap-2">
                <FormField label="سبب الإلغاء واسترداد الثمن" required className="flex-1">
                  <input className="w-full rounded-lg border px-2 py-1.5" value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
                </FormField>
                <Button variant="danger" loading={busy} disabled={!cancelReason.trim()} onClick={cancelCard}>إلغاء البطاقة</Button>
              </div>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
};
