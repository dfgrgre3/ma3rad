import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { availabilityDomain } from '../../../services/domains/lan/routedDomains';
import { CalendarCheck, Lock, RefreshCw, Unlock } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useToast } from '../../../components/ui/Toast';
import { ProductPicker } from '../../../components/products/ProductPicker';
import {
  AvailabilityPromiseService, type AvailabilityCheck, type PromiseResult,
} from '../../../services/domains/sales/AvailabilityPromiseService';

const BASIS_LABEL: Record<string, string> = {
  ATP: 'من المخزون والتوريدات (ATP)', CTP: 'من التصنيع (CTP)', MIXED: 'مخزون + تصنيع', NONE: 'غير ممكن التقدير',
};
const KIND_LABEL: Record<string, string> = { ON_HAND: 'رصيد متاح', PURCHASE: 'أمر شراء', PRODUCTION: 'أمر إنتاج' };
const STATUS_LABEL: Record<AvailabilityCheck['status'], string> = { ESTIMATE: 'تقدير', HOLD: 'حجز مبدئي', RELEASED: 'محرَّر' };

export const AvailabilityPage: React.FC = () => {
  const service = useMemo(() => availabilityDomain.create(), []);
  const toast = useToast();
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [checks, setChecks] = useState<AvailabilityCheck[]>([]);
  const [form, setForm] = useState({ productId: '', productLabel: '', quantity: '', requestedDate: '', warehouseId: '' });
  const [result, setResult] = useState<PromiseResult | null>(null);

  const refresh = useCallback(() => {
    try { setWarehouses(service.getWarehouses()); setChecks(service.getChecks()); } catch (e: any) { toast.error(e?.message || 'تعذر تحميل البيانات'); }
  }, [service, toast]);
  useEffect(() => { refresh(); }, [refresh]);

  const input = () => ({
    productId: form.productId, quantity: Number(form.quantity), requestedDate: form.requestedDate || undefined,
    warehouseId: form.warehouseId || undefined,
  });

  const run = async (fn: () => unknown, ok?: string) => {
    try { await fn(); if (ok) toast.success(ok); } catch (e: any) { toast.error(e?.message || 'تعذر تنفيذ العملية'); }
  };

  return (
    <div className="erp-page space-y-4">
      <PageHeader
        icon={<CalendarCheck className="h-5 w-5" />}
        eyebrow="المبيعات"
        title="توفر ووعد التسليم ATP/CTP"
        description="يحسب أقرب تاريخ يمكن الوعد به: من المخزون والتوريدات المفتوحة أولًا، ثم من قدرة التصنيع. النتيجة تقديرية حتى تأكيد الجدول."
      />

      <form
        onSubmit={(e) => { e.preventDefault(); run(() => setResult(service.check(input()))); }}
        className="grid grid-cols-1 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-5"
      >
        <div className="sm:col-span-2">
          <ProductPicker required value={form.productId} selectedLabel={form.productLabel} placeholder="الصنف" onChange={(id, p) => setForm((f) => ({ ...f, productId: id, productLabel: p?.name || '' }))} />
        </div>
        <input required type="number" min="0.001" step="any" placeholder="الكمية" value={form.quantity} onChange={(e) => setForm((f) => ({ ...f, quantity: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
        <input type="date" title="تاريخ التسليم المطلوب" value={form.requestedDate} onChange={(e) => setForm((f) => ({ ...f, requestedDate: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
        <select value={form.warehouseId} onChange={(e) => setForm((f) => ({ ...f, warehouseId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs">
          <option value="">كل المخازن المصرح بها</option>
          {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </select>
        <button type="submit" className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white sm:col-span-5">احسب وعد التسليم</button>
      </form>

      {result && (
        <section className="space-y-3 rounded-[2px] border border-line bg-surface p-3">
          <div className="flex flex-wrap items-center gap-3">
            <h3 className="text-sm font-bold">{result.productName} — {result.quantity}</h3>
            <span className="rounded-full bg-surface-muted px-2 py-0.5 text-[10px] font-bold">{BASIS_LABEL[result.basis]}</span>
            <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">تقديري</span>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-4">
            <div className="rounded border border-line p-2"><div className="text-[11px] text-muted">متاح الآن</div><div className="text-lg font-bold">{result.availableNow}</div></div>
            <div className="rounded border border-line p-2"><div className="text-[11px] text-muted">تاريخ الوعد</div><div className="text-lg font-bold">{result.promiseDate || '—'}</div></div>
            <div className="rounded border border-line p-2"><div className="text-[11px] text-muted">التاريخ المطلوب</div><div className="text-lg font-bold">{result.requestedDate || '—'}</div></div>
            <div className={`rounded border p-2 ${result.meetsRequestedDate === false ? 'border-danger/40 bg-danger-soft' : result.meetsRequestedDate ? 'border-success/40 bg-success-soft' : 'border-line'}`}>
              <div className="text-[11px] text-muted">يحقق الموعد المطلوب؟</div>
              <div className="text-lg font-bold">{result.meetsRequestedDate === null ? '—' : result.meetsRequestedDate ? 'نعم' : 'لا'}</div>
            </div>
          </div>

          {result.atpTimeline.length > 0 && (
            <div className="overflow-x-auto rounded border border-line">
              <table className="w-full text-right text-xs">
                <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-2 py-1.5">التاريخ</th><th className="px-2 py-1.5">المصدر</th><th className="px-2 py-1.5">الكمية</th><th className="px-2 py-1.5">المرجع</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {result.atpTimeline.map((e, i) => <tr key={i}><td className="px-2 py-1.5 font-mono">{e.date}</td><td className="px-2 py-1.5">{KIND_LABEL[e.kind]}</td><td className="px-2 py-1.5">{e.qty}</td><td className="px-2 py-1.5 font-mono">{e.ref || '—'}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}

          {result.ctp && (
            <div className="space-y-1 rounded border border-line p-2 text-xs">
              <h4 className="font-bold">قدرة التصنيع (CTP) للعجز {result.ctp.shortfall}</h4>
              {result.ctp.hasBom && <p>جاهزية الخامات: <b>{result.ctp.materialsReadyDate}</b> — مدة التشغيل: <b>{result.ctp.productionDays ?? '—'}</b> يوم — طابور الانتظار: <b>{result.ctp.queueDays ?? '—'}</b> يوم{result.ctp.bottleneck ? ` — عنق الزجاجة: ${result.ctp.bottleneck}` : ''}</p>}
              {result.ctp.materialShortages.map((m) => <p key={m.productId} className="text-warning">نقص خامة {m.productName}: {m.missing} (توريد {m.leadTimeDays ?? 'غير محدد'} يوم)</p>)}
            </div>
          )}
          {result.notes.map((n, i) => <p key={i} className="text-[11px] text-muted">• {n}</p>)}

          <div className="flex flex-wrap gap-2">
            <button onClick={() => run(async () => { await service.save(input()); refresh(); }, 'تم حفظ الوعد')} className="rounded border border-primary px-3 py-1.5 text-xs font-bold text-primary">حفظ الوعد</button>
            <button disabled={!form.warehouseId || result.availableNow <= 0} title={form.warehouseId ? '' : 'اختر مخزنًا'} onClick={() => run(async () => { await service.save({ ...input(), hold: true }); refresh(); }, 'تم الحجز المبدئي (3 أيام)')} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40"><Lock className="h-3.5 w-3.5" />حجز مبدئي للمتاح</button>
          </div>
        </section>
      )}

      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary"><tr><th className="px-3 py-2">الصنف</th><th className="px-3 py-2">الكمية</th><th className="px-3 py-2">المطلوب</th><th className="px-3 py-2">الوعد</th><th className="px-3 py-2">الأساس</th><th className="px-3 py-2">الحالة</th><th className="px-3 py-2"></th></tr></thead>
          <tbody className="divide-y divide-line">
            {checks.length === 0 ? <tr><td colSpan={7} className="px-3 py-6 text-center text-muted">لا توجد وعود محفوظة.</td></tr> : checks.map((c) => (
              <tr key={c.id}>
                <td className="px-3 py-2 font-bold">{c.productName}</td><td className="px-3 py-2">{c.quantity}</td>
                <td className="px-3 py-2 font-mono">{c.requestedDate || '—'}</td><td className="px-3 py-2 font-mono">{c.promiseDate || '—'}</td>
                <td className="px-3 py-2">{BASIS_LABEL[c.basis]}</td><td className="px-3 py-2">{STATUS_LABEL[c.status]}</td>
                <td className="flex gap-1 px-3 py-2">
                  <button title="إعادة حساب" onClick={() => run(() => setResult(service.recalc(c.id)))} className="rounded border border-line p-1"><RefreshCw className="h-3.5 w-3.5" /></button>
                  {c.status === 'HOLD' && <button title="تحرير الحجز" onClick={() => run(async () => { await service.releaseHold(c.id); refresh(); }, 'تم تحرير الحجز')} className="rounded border border-warning p-1 text-warning"><Unlock className="h-3.5 w-3.5" /></button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
};

export default AvailabilityPage;
