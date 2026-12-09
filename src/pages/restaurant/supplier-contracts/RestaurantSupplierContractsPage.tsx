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
  RestaurantSupplierContractService, type SupplierContract, type QuoteVsContractRow,
} from '../../../services/domains/restaurant/RestaurantSupplierContractService';
import { createRoutedRestaurantSupplierContractService } from '../../../services/domains/restaurant/restaurantOpsLanOps';

const num = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const STATE_LABEL = { EXPIRED: 'منتهٍ', EXPIRING_SOON: 'ينتهي خلال أسبوع', EXPIRING: 'ينتهي خلال شهر', ACTIVE: 'ساري', CANCELLED: 'ملغى' } as const;
const STATE_CLASS = { EXPIRED: 'text-danger', EXPIRING_SOON: 'text-danger', EXPIRING: 'text-warning', ACTIVE: 'text-success', CANCELLED: 'text-muted' } as const;
const VERDICT = { ABOVE_CONTRACT: ['أعلى من العقد', 'text-danger'], BELOW_CONTRACT: ['أقل من العقد', 'text-success'], AT_CONTRACT: ['مطابق', ''], NO_CONTRACT: ['لا عقد ساري', 'text-muted'] } as const;
const input = 'rounded-lg border bg-surface px-3 py-2 text-sm';

interface FormState { id?: string; supplierId: string; title: string; startsAt: string; endsAt: string; paymentTerms: string; notes: string; prices: { productId: string; unitPrice: string }[] }
const emptyForm = (): FormState => ({ supplierId: '', title: '', startsAt: '', endsAt: '', paymentTerms: '', notes: '', prices: [] });

export const RestaurantSupplierContractsPage: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => createRoutedRestaurantSupplierContractService(), []);
  const [tab, setTab] = useState<'contracts' | 'compare'>('contracts');
  const [loading, setLoading] = useState(true);
  const [contracts, setContracts] = useState<SupplierContract[]>([]);
  const [suppliers, setSuppliers] = useState<{ id: string; name: string }[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  const [rfqs, setRfqs] = useState<{ id: string; rfqNumber: string; status: string }[]>([]);
  const [rfqId, setRfqId] = useState('');
  const [compare, setCompare] = useState<QuoteVsContractRow[]>([]);
  const [form, setForm] = useState<FormState | null>(null);

  const load = useCallback(() => {
    try {
      setContracts(service.getContracts());
      setSuppliers(service.getSuppliers());
      setProducts(service.getProducts());
      setRfqs(service.getRfqs());
    } catch (e) { toast.error('تعذر تحميل العقود', e instanceof Error ? e.message : undefined); }
    finally { setLoading(false); }
  }, [service, toast]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    if (!rfqId) { setCompare([]); return; }
    try { setCompare(service.compareRfqWithContracts(rfqId)); } catch (e) { toast.error('تعذر المقارنة', e instanceof Error ? e.message : undefined); }
  }, [rfqId, service, toast]);

  const attention = contracts.filter((c) => c.state === 'EXPIRED' || c.state === 'EXPIRING_SOON' || c.state === 'EXPIRING').length;

  const save = async () => {
    if (!form) return;
    try {
      await service.saveContract({
        id: form.id, supplierId: form.supplierId, title: form.title, startsAt: form.startsAt || undefined, endsAt: form.endsAt,
        paymentTerms: form.paymentTerms || undefined, notes: form.notes || undefined,
        prices: form.prices.filter((p) => p.productId).map((p) => ({ productId: p.productId, unitPrice: Number(p.unitPrice) || 0 })),
      });
      toast.success('تم حفظ العقد');
      setForm(null); load();
    } catch (e) { toast.error('تعذر حفظ العقد', e instanceof Error ? e.message : undefined); }
  };
  const cancel = async (c: SupplierContract) => {
    if (!window.confirm(`إلغاء عقد «${c.title}»؟`)) return;
    try { await service.cancelContract(c.id); load(); } catch (e) { toast.error('تعذر الإلغاء', e instanceof Error ? e.message : undefined); }
  };
  const edit = (c: SupplierContract) => setForm({
    id: c.id, supplierId: c.supplierId, title: c.title, startsAt: c.startsAt ?? '', endsAt: c.endsAt,
    paymentTerms: c.paymentTerms ?? '', notes: c.notes ?? '', prices: c.prices.map((p) => ({ productId: p.productId, unitPrice: String(p.unitPrice) })),
  });

  const cols: DataTableColumn<SupplierContract>[] = [
    { key: 't', header: 'العقد', render: (c) => <span className="font-medium">{c.title}</span> },
    { key: 's', header: 'المورد', render: (c) => c.supplierName },
    { key: 'e', header: 'ينتهي', render: (c) => `${c.endsAt}${c.status === 'ACTIVE' ? ` (${c.daysLeft} يوم)` : ''}` },
    { key: 'p', header: 'أصناف', render: (c) => c.prices.length },
    { key: 'st', header: 'الحالة', render: (c) => <span className={`font-bold ${STATE_CLASS[c.state]}`}>{STATE_LABEL[c.state]}</span> },
    { key: 'a', header: '', render: (c) => c.status === 'ACTIVE' ? (
      <div className="flex gap-2"><Button variant="secondary" onClick={() => edit(c)}>تعديل</Button><Button variant="secondary" onClick={() => cancel(c)}>إلغاء</Button></div>) : null },
  ];
  const cmpCols: DataTableColumn<QuoteVsContractRow>[] = [
    { key: 'p', header: 'الصنف', render: (r) => r.productName },
    { key: 's', header: 'المورد', render: (r) => r.supplierName },
    { key: 'q', header: 'سعر العرض', render: (r) => num.format(r.quotedPrice) },
    { key: 'c', header: 'سعر العقد', render: (r) => r.contractPrice === null ? '—' : num.format(r.contractPrice) },
    { key: 'v', header: 'الفرق', render: (r) => r.variancePct === null ? '—' : `${r.variancePct > 0 ? '+' : ''}${num.format(r.variancePct)}%` },
    { key: 'd', header: 'الحكم', render: (r) => <span className={`font-bold ${VERDICT[r.verdict][1]}`}>{VERDICT[r.verdict][0]}</span> },
  ];

  if (loading) return <LoadingState />;
  return (
    <div className="space-y-4">
      <PageHeader title="عقود الموردين"
        description="أسعار متفق عليها لكل صنف مع تاريخ الانتهاء، وتنبيه قبل الانتهاء، ومقارنة عروض الأسعار بسعر العقد." />
      {attention > 0 && <div className="rounded-xl border border-warning bg-warning-soft p-3 text-sm font-bold text-warning">{attention} عقد منتهٍ أو قارب على الانتهاء — راجع الأسعار قبل أن تفقد الاتفاق.</div>}
      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-2 border-b pb-2">
          {([['contracts', 'العقود'], ['compare', 'مقارنة عرض بالعقد']] as const).map(([id, label]) => (
            <button key={id} type="button" onClick={() => setTab(id)} className={`rounded-lg px-3 py-1.5 text-sm ${tab === id ? 'bg-primary text-white' : 'bg-surface-muted'}`}>{label}</button>
          ))}
          {tab === 'contracts' && <Button className="mr-auto" variant="primary" leadingIcon={<Plus size={14} />} onClick={() => setForm(emptyForm())}>عقد جديد</Button>}
        </div>
        {tab === 'contracts' ? (
          <DataTable ariaLabel="عقود الموردين" columns={cols} rows={contracts} rowKey={(c) => c.id} emptyTitle="لا توجد عقود" emptyDescription="أضف عقدًا بأسعار متفق عليها مع مورد." />
        ) : (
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
      </Card>

      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'تعديل عقد مورد' : 'عقد مورد جديد'} size="lg"
        footer={<><Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button><Button variant="primary" onClick={save}>حفظ</Button></>}>
        {form && (
          <div className="space-y-3">
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField label="المورد" required><select className={input} value={form.supplierId} onChange={(e) => setForm({ ...form, supplierId: e.target.value })}><option value="">اختر…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></FormField>
              <FormField label="عنوان العقد" required><input className={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></FormField>
              <FormField label="من تاريخ"><input type="date" className={input} value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></FormField>
              <FormField label="ينتهي في" required><input type="date" className={input} value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></FormField>
              <FormField label="شروط الدفع"><input className={input} value={form.paymentTerms} onChange={(e) => setForm({ ...form, paymentTerms: e.target.value })} /></FormField>
              <FormField label="ملاحظات"><input className={input} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between"><b className="text-sm">الأسعار المتفق عليها</b>
                <Button variant="secondary" leadingIcon={<Plus size={14} />} onClick={() => setForm({ ...form, prices: [...form.prices, { productId: '', unitPrice: '' }] })}>صنف</Button></div>
              {form.prices.map((p, i) => (
                <div key={i} className="flex items-center gap-2">
                  <select className={`${input} flex-1`} value={p.productId} onChange={(e) => setForm({ ...form, prices: form.prices.map((x, j) => j === i ? { ...x, productId: e.target.value } : x) })}>
                    <option value="">الصنف…</option>{products.map((pr) => <option key={pr.id} value={pr.id}>{pr.name}</option>)}
                  </select>
                  <input type="number" min={0} step="0.01" className={`${input} w-32`} placeholder="السعر" value={p.unitPrice} onChange={(e) => setForm({ ...form, prices: form.prices.map((x, j) => j === i ? { ...x, unitPrice: e.target.value } : x) })} />
                  <button type="button" aria-label="حذف" onClick={() => setForm({ ...form, prices: form.prices.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
                </div>
              ))}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
