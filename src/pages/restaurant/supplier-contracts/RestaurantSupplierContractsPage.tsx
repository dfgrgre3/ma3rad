import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import {
  type SupplierContract, type QuoteVsContractRow, type SupplierFile, type SavingsLine,
} from '../../../services/domains/restaurant/RestaurantSupplierContractService';
import { createRoutedRestaurantSupplierContractService } from '../../../services/domains/restaurant/restaurantOpsLanOps';

const num = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATE_LABEL = { EXPIRED: 'منتهٍ', EXPIRING_SOON: 'ينتهي خلال أسبوع', EXPIRING: 'ينتهي خلال مهلة التنبيه', ACTIVE: 'ساري', CANCELLED: 'ملغى' } as const;
const STATE_CLASS = { EXPIRED: 'text-danger', EXPIRING_SOON: 'text-danger', EXPIRING: 'text-warning', ACTIVE: 'text-success', CANCELLED: 'text-muted' } as const;
const VERDICT = { ABOVE_CONTRACT: ['أعلى من العقد', 'text-danger'], BELOW_CONTRACT: ['أقل من العقد', 'text-success'], AT_CONTRACT: ['مطابق', ''], NO_CONTRACT: ['لا عقد معتمد ساري', 'text-muted'] } as const;
const APPROVAL_LABEL = { PENDING_APPROVAL: 'بانتظار الاعتماد', APPROVED: 'معتمد', REJECTED: 'مرفوض', CANCEL_REQUESTED: 'طلب إلغاء معلق' } as const;
const input = 'rounded-lg border bg-surface px-3 py-2 text-sm';
type TierForm = { minQty: string; unitPrice: string };
interface FormState { id?: string; supplierId: string; title: string; startsAt: string; endsAt: string; paymentTerms: string; deliveryTerms: string; minOrderValue: string; discountPct: string; bonusTerms: string; alertDays: string; notes: string; prices: { productId: string; unitPrice: string; tiers: TierForm[] }[] }
const emptyForm = (): FormState => ({ supplierId: '', title: '', startsAt: '', endsAt: '', paymentTerms: '', deliveryTerms: '', minOrderValue: '', discountPct: '', bonusTerms: '', alertDays: '30', notes: '', prices: [] });

export const RestaurantSupplierContractsPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantSupplierContractService(), []);
  const [tab, setTab] = useState<'contracts' | 'compare' | 'file' | 'savings'>('contracts');
  const [loading, setLoading] = useState(true);
  const [contracts, setContracts] = useState<SupplierContract[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string; unit: string | null }[]>([]);
  const [rfqs, setRfqs] = useState<{ id: string; rfqNumber: string; status: string }[]>([]);
  const [rfqId, setRfqId] = useState('');
  const [compare, setCompare] = useState<QuoteVsContractRow[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [selectedSupplier, setSelectedSupplier] = useState('');
  const [supplierFile, setSupplierFile] = useState<SupplierFile | null>(null);
  const [savingsLines, setSavingsLines] = useState<SavingsLine[]>([]);
  const [savingsTotals, setSavingsTotals] = useState<SupplierFile['savings']['totals'] | null>(null);
  const [evalForm, setEvalForm] = useState({ qualityScore: '5', priceScore: '5', commitmentScore: '5', notes: '' });
  const [incidentForm, setIncidentForm] = useState({ type: 'COMPLAINT' as 'COMPLAINT' | 'DELIVERY_FAILURE', severity: 'MEDIUM', details: '' });
  const [attachForm, setAttachForm] = useState({ contractId: '', kind: 'CONTRACT' as 'CONTRACT' | 'LICENSE' | 'OTHER', title: '', reference: '' });
  const [renewId, setRenewId] = useState<string | null>(null);
  const [renewDate, setRenewDate] = useState('');

  const load = useCallback(() => {
    try {
      setContracts(service.getContracts());
      setSuppliers(service.getSuppliers());
      setProducts(service.getProducts());
      setRfqs(service.getRfqs());
      const sav = service.getSavingsAnalysis();
      setSavingsLines(sav.lines); setSavingsTotals(sav.totals);
    } catch (e) { toast.error('تعذر تحميل العقود', e instanceof Error ? e.message : undefined); }
    finally { setLoading(false); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!rfqId) { setCompare([]); return; }
    try { setCompare(service.compareRfqWithContracts(rfqId)); } catch (e) { toast.error('تعذر المقارنة', e instanceof Error ? e.message : undefined); }
  }, [rfqId, service, toast]);
  useEffect(() => {
    if (!selectedSupplier) { setSupplierFile(null); return; }
    try { setSupplierFile(service.getSupplierFile(selectedSupplier)); } catch (e) { toast.error('تعذر تحميل ملف المورد', e instanceof Error ? e.message : undefined); }
  }, [selectedSupplier, service, toast, contracts]);

  const attention = contracts.filter((c) => c.state === 'EXPIRED' || c.state === 'EXPIRING_SOON' || c.state === 'EXPIRING').length;
  const act = async (fn: () => Promise<unknown> | unknown, ok: string) => { try { await fn(); toast.success(ok); load(); } catch (e) { toast.error('تعذرت العملية', e instanceof Error ? e.message : undefined); } };

  const save = async () => {
    if (!form) return;
    try {
      await service.saveContract({
        id: form.id, supplierId: form.supplierId, title: form.title, startsAt: form.startsAt || undefined, endsAt: form.endsAt,
        paymentTerms: form.paymentTerms || undefined, deliveryTerms: form.deliveryTerms || undefined,
        minOrderValue: form.minOrderValue ? Number(form.minOrderValue) : undefined, discountPct: form.discountPct ? Number(form.discountPct) : undefined,
        bonusTerms: form.bonusTerms || undefined, alertDays: form.alertDays ? Number(form.alertDays) : undefined, notes: form.notes || undefined,
        prices: form.prices.filter((p) => p.productId).map((p) => ({ productId: p.productId, unitPrice: Number(p.unitPrice) || 0, tiers: p.tiers.filter((t) => t.minQty !== '').map((t) => ({ minQty: Number(t.minQty) || 0, unitPrice: Number(t.unitPrice) || 0 })) })),
      });
      toast.success('تم حفظ العقد — بانتظار الاعتماد');
      setForm(null); load();
    } catch (e) { toast.error('تعذر حفظ العقد', e instanceof Error ? e.message : undefined); }
  };
  const edit = (c: SupplierContract) => setForm({
    id: c.id, supplierId: c.supplierId, title: c.title, startsAt: c.startsAt ?? '', endsAt: c.endsAt,
    paymentTerms: c.paymentTerms ?? '', deliveryTerms: c.deliveryTerms ?? '', minOrderValue: c.minOrderValue ? String(c.minOrderValue) : '', discountPct: c.discountPct ? String(c.discountPct) : '', bonusTerms: c.bonusTerms ?? '', alertDays: String(c.alertDays), notes: c.notes ?? '',
    prices: c.prices.map((p) => ({ productId: p.productId, unitPrice: String(p.unitPrice), tiers: p.tiers.map((t) => ({ minQty: String(t.minQty), unitPrice: String(t.unitPrice) })) })),
  });

  const cols: DataTableColumn<SupplierContract>[] = [
    { key: 't', header: 'العقد', render: (c) => <span className="font-medium">{c.title}</span> },
    { key: 's', header: 'المورد', render: (c) => c.supplierName },
    { key: 'e', header: 'ينتهي', render: (c) => `${c.endsAt}${c.status === 'ACTIVE' ? ` (${c.daysLeft} يوم)` : ''}` },
    { key: 'p', header: 'أصناف', render: (c) => c.prices.length },
    { key: 'ap', header: 'الاعتماد', render: (c) => <span className="font-bold">{APPROVAL_LABEL[c.approvalStatus]}</span> },
    { key: 'st', header: 'الحالة', render: (c) => <span className={`font-bold ${STATE_CLASS[c.state]}`}>{STATE_LABEL[c.state]}</span> },
    { key: 'a', header: '', render: (c) => c.status === 'ACTIVE' ? (
      <div className="flex flex-wrap gap-2">
        {c.approvalStatus !== 'APPROVED' && <><Button variant="secondary" onClick={() => act(() => service.decideContract(c.id, 'APPROVE'), 'تم الاعتماد')}>اعتماد</Button><Button variant="secondary" onClick={() => act(() => service.decideContract(c.id, 'REJECT'), 'تم الرفض')}>رفض</Button></>}
        <Button variant="secondary" onClick={() => { setRenewId(c.id); setRenewDate(''); }}>تجديد</Button>
        <Button variant="secondary" onClick={() => edit(c)}>تعديل</Button>
        {c.approvalStatus !== 'CANCEL_REQUESTED' && <Button variant="secondary" onClick={() => { if (window.confirm(`طلب إلغاء عقد «${c.title}»؟ لن يسري إلا بعد الاعتماد.`)) act(() => service.requestCancellation(c.id), 'تم طلب الإلغاء'); }}>طلب إلغاء</Button>}
      </div>) : null },
  ];
  const cmpCols: DataTableColumn<QuoteVsContractRow>[] = [
    { key: 'p', header: 'الصنف', render: (r) => r.productName },
    { key: 's', header: 'المورد', render: (r) => r.supplierName },
    { key: 'q', header: 'سعر العرض', render: (r) => num.format(r.quotedPrice) },
    { key: 'c', header: 'سعر العقد', render: (r) => r.contractPrice === null ? '—' : num.format(r.contractPrice) },
    { key: 'v', header: 'الفرق', render: (r) => r.variancePct === null ? '—' : `${r.variancePct > 0 ? '+' : ''}${num.format(r.variancePct)}%` },
    { key: 'd', header: 'الحكم', render: (r) => <span className={`font-bold ${VERDICT[r.verdict][1]}`}>{VERDICT[r.verdict][0]}</span> },
  ];
  const savCols: DataTableColumn<SavingsLine>[] = [
    { key: 'o', header: 'أمر الشراء', render: (r) => `${r.orderNumber} (${r.date})` },
    { key: 's', header: 'المورد', render: (r) => r.supplierName },
    { key: 'p', header: 'الصنف', render: (r) => r.productName },
    { key: 'q', header: 'الكمية', render: (r) => num.format(r.quantity) },
    { key: 'a', header: 'سعر الشراء الفعلي', render: (r) => num.format(r.actualUnitPrice) },
    { key: 'c', header: 'سعر العقد', render: (r) => r.contractUnitPrice === null ? '—' : num.format(r.contractUnitPrice) },
    { key: 'v', header: 'الفرق (فعلي−عقد)', render: (r) => r.varianceAmount === null ? '—' : num.format(r.varianceAmount) },
    { key: 'd', header: 'الحكم', render: (r) => <span className="font-bold">{r.verdict === 'OVERPRICED' ? 'زيادة عن العقد' : r.verdict === 'SAVING' ? 'توفير' : r.verdict === 'AT_CONTRACT' ? 'مطابق' : 'لا عقد معتمد'}</span> },
  ];

  if (loading) return <LoadingState />;
  const updPrice = (i: number, patch: Partial<FormState['prices'][number]>) => form && setForm({ ...form, prices: form.prices.map((x, j) => j === i ? { ...x, ...patch } : x) });

  return (
    <div className="space-y-4">
      <PageHeader title="عقود الموردين"
        description="ملف متكامل لكل مورد: شروط التعاقد والسداد والتوريد، أسعار ووحدات وشرائح كميات، حد أدنى للطلب، خصومات ومكافآت، مرفقات، سجل تعديل الأسعار، تقييم وشكاوى، وموافقات — مع مقارنة كل شراء فعلي بالعقد المعتمد." />
      {attention > 0 && <div className="rounded-xl border border-warning bg-warning-soft p-3 text-sm font-bold text-warning">{attention} عقد منتهٍ أو قارب على الانتهاء (حسب مهلة التنبيه لكل عقد) — راجع الأسعار قبل أن تفقد الاتفاق.</div>}
      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b pb-2">
          {([['contracts', 'العقود'], ['compare', 'مقارنة عرض بالعقد'], ['file', 'ملف المورد'], ['savings', 'وفورات التعاقد']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-sm ${tab === id ? 'bg-primary text-white' : 'bg-surface-muted'}`}>{label}</button>
          ))}
          {tab === 'contracts' && <Button className="mr-auto" variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setForm(emptyForm())}>عقد جديد</Button>}
        </div>
        {tab === 'contracts' && <DataTable ariaLabel="عقود الموردين" columns={cols} rows={contracts} rowKey={(c) => c.id} emptyTitle="لا توجد عقود" emptyDescription="أضف عقدًا بأسعار متفق عليها مع مورد." />}
        {tab === 'compare' && (
          <div className="space-y-3">
            <FormField label="طلب عروض الأسعار">
              <select className={input} value={rfqId} onChange={(e) => setRfqId(e.target.value)}>
                <option value="">اختر…</option>
                {rfqs.map((r) => <option key={r.id} value={r.id}>{r.rfqNumber} — {r.status}</option>)}
              </select>
            </FormField>
            <DataTable ariaLabel="مقارنة العروض بالعقود" columns={cmpCols} rows={compare} rowKey={(r) => `${r.supplierId}-${r.productId}`} emptyTitle="لا توجد بيانات" emptyDescription="اختر طلب عروض يحتوي عروضًا من موردين." />
          </div>
        )}
        {tab === 'file' && (
          <div className="space-y-4">
            <FormField label="المورد">
              <select className={input} value={selectedSupplier} onChange={(e) => setSelectedSupplier(e.target.value)}>
                <option value="">اختر موردًا…</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </FormField>
            {supplierFile && (
              <div className="space-y-4 text-sm">
                <div className="grid gap-2 sm:grid-cols-4">
                  <span>الجودة: <b>{supplierFile.average.quality ?? '—'}</b></span>
                  <span>السعر: <b>{supplierFile.average.price ?? '—'}</b></span>
                  <span>الالتزام: <b>{supplierFile.average.commitment ?? '—'}</b></span>
                  <span>شكاوى/فشل توريد مفتوح: <b>{supplierFile.openIncidents.length}</b></span>
                </div>
                <div>
                  <b>عقود المورد ({supplierFile.contracts.length})</b>
                  <ul className="mt-1 list-disc ps-5">{supplierFile.contracts.map((c) => <li key={c.id}>{c.title} — {c.startsAt ?? '…'} ← {c.endsAt} — دفع: {c.paymentTerms ?? '—'} — توريد: {c.deliveryTerms ?? '—'} — حد أدنى: {num.format(c.minOrderValue)} — خصم: {c.discountPct}% — مكافآت: {c.bonusTerms ?? '—'}</li>)}</ul>
                </div>
                <div className="grid gap-3 sm:grid-cols-3">
                  <FormField label="تقييم جديد (1–5: جودة/سعر/التزام)">
                    <div className="flex gap-1">
                      {[['qualityScore', 'جودة'], ['priceScore', 'سعر'], ['commitmentScore', 'التزام']].map(([k, l]) => <input key={k} type="number" min={1} max={5} className={`${input} w-20`} aria-label={l} value={(evalForm as any)[k]} onChange={(e) => setEvalForm({ ...evalForm, [k]: e.target.value })} />)}
                    </div>
                  </FormField>
                  <FormField label="ملاحظات التقييم"><input className={input} value={evalForm.notes} onChange={(e) => setEvalForm({ ...evalForm, notes: e.target.value })} /></FormField>
                  <div className="flex items-end"><Button variant="secondary" onClick={() => act(() => service.addEvaluation({ supplierId: selectedSupplier, qualityScore: Number(evalForm.qualityScore), priceScore: Number(evalForm.priceScore), commitmentScore: Number(evalForm.commitmentScore), notes: evalForm.notes || undefined }), 'تم حفظ التقييم')}>حفظ التقييم</Button></div>
                </div>
                <div className="grid gap-3 sm:grid-cols-4">
                  <FormField label="نوع البلاغ"><select className={input} value={incidentForm.type} onChange={(e) => setIncidentForm({ ...incidentForm, type: e.target.value as any })}><option value="COMPLAINT">شكوى</option><option value="DELIVERY_FAILURE">فشل توريد</option></select></FormField>
                  <FormField label="الخطورة"><select className={input} value={incidentForm.severity} onChange={(e) => setIncidentForm({ ...incidentForm, severity: e.target.value })}>{['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'].map((s) => <option key={s}>{s}</option>)}</select></FormField>
                  <FormField label="التفاصيل"><input className={input} value={incidentForm.details} onChange={(e) => setIncidentForm({ ...incidentForm, details: e.target.value })} /></FormField>
                  <div className="flex items-end"><Button variant="secondary" onClick={() => act(() => service.addIncident({ supplierId: selectedSupplier, type: incidentForm.type, severity: incidentForm.severity, details: incidentForm.details }), 'تم تسجيل البلاغ')}>تسجيل</Button></div>
                </div>
                <ul className="list-disc ps-5">{supplierFile.incidents.map((i) => <li key={i.id}>{i.type === 'COMPLAINT' ? 'شكوى' : 'فشل توريد'} [{i.severity}] {i.details} — {i.status} {i.status === 'OPEN' && <Button variant="secondary" onClick={() => act(() => service.resolveIncident(i.id), 'تم الحل')}>حل</Button>}</li>)}</ul>
                <div className="grid gap-3 sm:grid-cols-4">
                  <FormField label="عقد المرفق"><select className={input} value={attachForm.contractId} onChange={(e) => setAttachForm({ ...attachForm, contractId: e.target.value })}><option value="">اختر عقدًا…</option>{supplierFile.contracts.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select></FormField>
                  <FormField label="نوع المرفق"><select className={input} value={attachForm.kind} onChange={(e) => setAttachForm({ ...attachForm, kind: e.target.value as any })}><option value="CONTRACT">عقد</option><option value="LICENSE">ترخيص</option><option value="OTHER">أخرى</option></select></FormField>
                  <FormField label="عنوان المرفق"><input className={input} value={attachForm.title} onChange={(e) => setAttachForm({ ...attachForm, title: e.target.value })} /></FormField>
                  <FormField label="مرجع/رابط المرفق"><input className={input} value={attachForm.reference} onChange={(e) => setAttachForm({ ...attachForm, reference: e.target.value })} /></FormField>
                </div>
                <Button variant="secondary" onClick={() => act(() => service.addAttachment(attachForm), 'تمت إضافة المرفق')}>إضافة مرفق</Button>
                <ul className="list-disc ps-5">{supplierFile.attachments.map((a) => <li key={a.id}>{a.kind} — {a.title}: {a.reference}</li>)}</ul>
                <div>
                  <b>سجل تعديل الأسعار</b>
                  <ul className="mt-1 list-disc ps-5">{supplierFile.priceHistory.map((h) => <li key={h.id}>{h.productName}: {h.oldPrice === null ? 'جديد' : num.format(h.oldPrice)} ← {num.format(h.newPrice)} ({h.createdAt})</li>)}</ul>
                </div>
              </div>
            )}
          </div>
        )}
        {tab === 'savings' && (
          <div className="space-y-3">
            {savingsTotals && <div className="text-sm">إجمالي الشراء المغطى بعقد: <b>{num.format(savingsTotals.actualTotal)}</b> — بقيمة العقد: <b>{num.format(savingsTotals.contractTotal)}</b> — الفرق: <b>{num.format(savingsTotals.varianceAmount)}</b> ({savingsTotals.variancePct ?? '—'}%) — بنود مغطاة {savingsTotals.coveredLines}/{savingsTotals.totalLines} (غير مغطاة: {savingsTotals.uncoveredLines})</div>}
            <DataTable ariaLabel="تحليل وفورات التعاقد" columns={savCols} rows={savingsLines} rowKey={(r) => `${r.purchaseOrderId}-${r.productId}`} emptyTitle="لا توجد مشتريات" emptyDescription="ستظهر هنا كل عملية شراء مقارنة بسعر العقد المعتمد وقتها." />
          </div>
        )}
      </Card>

      <Modal open={!!renewId} onClose={() => setRenewId(null)} title="تجديد عقد مورد"
        footer={<><Button variant="secondary" onClick={() => setRenewId(null)}>إلغاء</Button><Button variant="primary" onClick={() => renewId && act(() => service.renewContract(renewId, renewDate), 'تم طلب التجديد — بانتظار الاعتماد').then(() => setRenewId(null))}>طلب التجديد</Button></>}>
        <FormField label="ينتهي في (الجديد)"><input type="date" className={input} value={renewDate} onChange={(e) => setRenewDate(e.target.value)} /></FormField>
      </Modal>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'تعديل عقد مورد' : 'عقد مورد جديد'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button variant="primary" onClick={save}>حفظ (بانتظار الاعتماد)</Button></>}>
        {form && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="المورد" required><select className={input} value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">اختر…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormField>
              <FormField label="عنوان العقد" required><input className={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></FormField>
              <FormField label="من تاريخ"><input type="date" className={input} value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></FormField>
              <FormField label="ينتهي في" required><input type="date" className={input} value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></FormField>
              <FormField label="شروط السداد"><input className={input} value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} /></FormField>
              <FormField label="شروط التوريد والتسليم"><input className={input} value={form.deliveryTerms} onChange={(e) => setForm({ ...form, deliveryTerms: e.target.value })} /></FormField>
              <FormField label="الحد الأدنى للطلب"><input type="number" min={0} step="0.01" className={input} value={form.minOrderValue} onChange={(e) => setForm({ ...form, minOrderValue: e.target.value })} /></FormField>
              <FormField label="نسبة الخصم %"><input type="number" min={0} max={100} step="0.01" className={input} value={form.discountPct} onChange={(e) => setForm({ ...form, discountPct: e.target.value })} /></FormField>
              <FormField label="المكافآت (مثلًا: خصم سنوي عند تجاوز…)"><input className={input} value={form.bonusTerms} onChange={(e) => setForm({ ...form, bonusTerms: e.target.value })} /></FormField>
              <FormField label="تنبيه قبل الانتهاء (أيام)"><input type="number" min={0} className={input} value={form.alertDays} onChange={(e) => setForm({ ...form, alertDays: e.target.value })} /></FormField>
              <FormField label="ملاحظات"><input className={input} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between"><b className="text-sm">الأسعار المتفق عليها (لكل صنف ووحدة) وشرائح الكميات</b>
                <Button variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => setForm({ ...form, prices: [...form.prices, { productId: '', unitPrice: '', tiers: [] }] })}>صنف</Button></div>
              {form.prices.map((p, i) => (
                <div key={i} className="space-y-1 rounded-lg border p-2">
                  <div className="flex items-center gap-2">
                    <select className={`${input} flex-1`} value={p.productId} onChange={(e) => updPrice(i, { productId: e.target.value })}>
                      <option value="">الصنف…</option>{products.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}{pr.unit ? ` (${pr.unit})` : ''}</option>)}
                    </select>
                    <input type="number" min={0} step="0.01" className={`${input} w-32`} placeholder="السعر" value={p.unitPrice} onChange={(e) => updPrice(i, { unitPrice: e.target.value })} />
                    <Button variant="secondary" onClick={() => updPrice(i, { tiers: [...p.tiers, { minQty: '', unitPrice: '' }] })}>شريحة</Button>
                    <button type="button" aria-label="حذف" onClick={() => setForm({ ...form, prices: form.prices.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
                  </div>
                  {p.tiers.map((t, ti) => (
                    <div key={ti} className="flex items-center gap-2 ps-4">
                      <span className="text-xs">من كمية</span>
                      <input type="number" min={0} step="0.01" className={`${input} w-28`} value={t.minQty} onChange={(e) => updPrice(i, { tiers: p.tiers.map((x, j) => j === ti ? { ...x, minQty: e.target.value } : x) })} />
                      <span className="text-xs">بسعر</span>
                      <input type="number" min={0} step="0.01" className={`${input} w-28`} value={t.unitPrice} onChange={(e) => updPrice(i, { tiers: p.tiers.map((x, j) => j === ti ? { ...x, unitPrice: e.target.value } : x) })} />
                      <button type="button" aria-label="حذف شريحة" onClick={() => updPrice(i, { tiers: p.tiers.filter((_, j) => j !== ti) })}><Trash2 size={14} /></button>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
