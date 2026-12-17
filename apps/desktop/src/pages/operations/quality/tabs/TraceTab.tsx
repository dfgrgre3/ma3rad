import React, { useState } from 'react';
import { AlertTriangle, FileSearch, PackageSearch, Play, Search, Truck } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import type { TraceResult } from '../../../../services/domains/operations/QmsService';
import { Modal } from '../../../../components/ui/Modal';

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

const TYPE_LABEL: Record<TraceResult['queryType'], string> = {
  BATCH: 'تشغيلة منتج', ORDER: 'أمر إنتاج', INVOICE: 'فاتورة بيع', GRN: 'إذن استلام', SUPPLIER_LOT: 'تشغيلة مورد',
};

export const TraceTab: React.FC<Props> = ({ services }) => {
  const { qms } = services;
  const [query, setQuery] = useState('');
  const [result, setResult] = useState<TraceResult | null>(null);
  const [recallOpen, setRecallOpen] = useState(false);
  const [recallReason, setRecallReason] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const search = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      setResult(qms.trace(query));
      setError('');
    } catch (err: any) { setError(err?.message || 'خطأ في البحث'); }
  };

  const startRecall = async () => {
    if (!result || !recallReason.trim()) return;
    try {
      const scope = result.queryType === 'ORDER' ? 'ORDER' : result.queryType === 'GRN' ? 'GRN' : 'PRODUCT';
      const refId = result.matchedOrderId || result.matchedGrnId || result.matchedBatchIds?.[0] || query;
      const r = await qms.startRecall({ scope: scope as any, refId, reason: recallReason });
      setRecallOpen(false); setRecallReason('');
      setNotice(`تم بدء السحب — ${r.affectedBatches} تشغيلة محجوزة.`);
      setError('');
    } catch (err: any) { setError(err?.message || 'تعذر بدء السحب'); }
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}
      {notice && <div role="status" className="rounded border border-success/30 bg-success-soft px-3 py-2 text-xs font-bold text-success">{notice}</div>}

      <form onSubmit={search} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="ابحث برقم تشغيلة المنتج، تشغيلة الخامة، أمر الإنتاج، فاتورة البيع، أو إذن الاستلام..."
            className="w-full rounded-[2px] border border-line bg-surface py-2.5 pr-10 pl-4 text-sm"
          />
        </div>
        <button type="submit" className="inline-flex items-center gap-1 rounded-[2px] bg-primary px-5 py-2.5 text-sm font-bold text-white hover:opacity-90">
          <FileSearch className="h-4 w-4" /> بحث
        </button>
      </form>

      {result && !result.found && (
        <div className="rounded-[2px] border border-line bg-surface p-8 text-center text-sm text-muted">
          لا توجد نتائج للبحث «{result.query}».
        </div>
      )}

      {result?.found && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2 rounded-[2px] border border-line bg-surface p-3 text-xs">
            <span className="font-bold text-ink">نوع المطابقة:</span>
            <span className="rounded-full bg-primary-soft px-2 py-0.5 font-bold text-primary">{TYPE_LABEL[result.queryType]}</span>
            <span className="text-muted">— «{result.query}»</span>
            <div className="mr-auto flex gap-2">
              <button onClick={() => setRecallOpen(true)} className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-[11px] font-bold text-white"><AlertTriangle className="h-3.5 w-3.5" /> بدء إجراء سحب Recall</button>
            </div>
          </div>

          {/* Chain visualization */}
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {/* Upstream: raw materials */}
            <section className="rounded-[2px] border border-line bg-surface p-3">
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink"><Truck className="h-4 w-4 text-primary" /> مصدر الخامات (المورد ← الإذن ← الجودة)</h3>
              {result.materialLots.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted">لا توجد تشغيلات خامات مرتبطة.</p>
              ) : (
                <div className="space-y-1.5">
                  {result.materialLots.map((l: any, i: number) => (
                    <div key={l.id || i} className="rounded border border-line p-2 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold">{l.componentName || l.componentProductId}</span>
                        <span className="font-mono text-muted">{l.quantity} {l.uom || ''}</span>
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted">
                        مورد: {l.supplierName || '—'} • إذن: {l.grnNumber || l.goodsReceiptId?.slice(0, 8) || '—'} • أمر شراء: {l.poNumber || l.purchaseId?.slice(0, 8) || '—'}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Production */}
            <section className="rounded-[2px] border border-line bg-surface p-3">
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink"><PackageSearch className="h-4 w-4 text-success" /> أمر التشغيل والماكينات والمشغلون</h3>
              {result.productionOrders.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted">لا توجد أوامر إنتاج مرتبطة.</p>
              ) : result.productionOrders.map((o: any) => (
                <div key={o.id} className="mb-2 rounded border border-line p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-primary">{o.orderNumber || o.order_number}</span>
                    <span className="text-muted">{o.status}</span>
                  </div>
                  <div className="text-muted">{o.productName} • كمية {o.quantity}</div>
                </div>
              ))}
              {result.operations.length > 0 && (
                <table className="mt-2 w-full text-right text-[11px]">
                  <thead className="text-muted"><tr><th className="py-1">#</th><th>العملية</th><th>مركز العمل</th><th>المشغل</th><th>الحالة</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {result.operations.map((op: any) => (
                      <tr key={op.id}>
                        <td className="py-1 text-center">{op.sequence}</td>
                        <td className="font-bold">{op.operationName || op.operation_name || '—'}</td>
                        <td>{op.workCenterName || op.workCenterCode || '—'}</td>
                        <td>{op.operatorName || op.operator_name || '—'}</td>
                        <td>{op.status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {/* Quality */}
            <section className="rounded-[2px] border border-line bg-surface p-3">
              <h3 className="mb-2 text-sm font-bold text-ink">نتائج الفحص</h3>
              {result.qualityChecks.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted">لا توجد فحوصات مرتبطة.</p>
              ) : (
                <table className="w-full text-right text-[11px]">
                  <thead className="text-muted"><tr><th className="py-1">النوع</th><th>العملية</th><th>مفحوص/مرفوض</th><th>النتيجة</th><th>القرار</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {result.qualityChecks.map((q: any) => (
                      <tr key={q.id}>
                        <td className="py-1">{q.inspectionType || q.inspection_type}</td>
                        <td>{q.operationName || '—'}</td>
                        <td className="text-center">{q.quantityInspected ?? q.quantity_inspected}/{q.quantityRejected ?? q.quantity_rejected}</td>
                        <td className={q.result === 'PASS' ? 'text-success' : q.result === 'FAIL' ? 'text-danger' : 'text-warning'}>{q.result}</td>
                        <td>{q.disposition && q.disposition !== 'NONE' ? q.disposition : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            {/* Finished batch + downstream */}
            <section className="rounded-[2px] border border-line bg-surface p-3">
              <h3 className="mb-2 text-sm font-bold text-ink">المنتج النهائي ← المخزن ← العميل</h3>
              {result.batches.length === 0 ? (
                <p className="py-4 text-center text-xs text-muted">لا توجد تشغيلات منتج نهائي.</p>
              ) : result.batches.map((b: any) => (
                <div key={b.id} className="mb-2 rounded border border-line p-2 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-primary">{b.batchNumber || b.batch_number}</span>
                    <span className="text-muted">{b.warehouseName || ''}</span>
                  </div>
                  <div className="text-muted">{b.productName} • {b.quantityM2 ?? b.quantity_m2} • {b.productionDate || b.production_date || ''}</div>
                </div>
              ))}
              {result.sales.length > 0 && (
                <table className="mt-2 w-full text-right text-[11px]">
                  <thead className="text-muted"><tr><th className="py-1">فاتورة</th><th>العميل</th><th>الكمية</th><th>التاريخ</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {result.sales.map((s: any, i: number) => (
                      <tr key={s.allocationId || i}>
                        <td className="py-1 font-mono font-bold">{s.invoiceNumber || '—'}</td>
                        <td>{s.customerName || '—'}</td>
                        <td className="text-center">{s.quantity}</td>
                        <td className="font-mono">{String(s.invoiceDate || '').slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              {result.holds.length > 0 && (
                <div className="mt-2 rounded border border-danger/30 bg-danger-soft p-2 text-[11px] font-bold text-danger">
                  {result.holds.length} حجز جودة نشط على هذه التشغيلات.
                </div>
              )}
            </section>
          </div>
        </div>
      )}

      {/* Recall modal */}
      <Modal open={recallOpen} onClose={() => setRecallOpen(false)} title="بدء إجراء سحب منتج (Recall)">
        <div className="space-y-3">
          <p className="text-xs text-muted">سيتم حجز جميع التشغيلات المتأثرة تحت «معلّقة» لمنع صرفها أو بيعها حتى انتهاء التحقيق.</p>
          <textarea value={recallReason} onChange={(e) => setRecallReason(e.target.value)} placeholder="سبب السحب (إلزامي)" className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" rows={3} />
          <div className="flex justify-end gap-2">
            <button onClick={() => setRecallOpen(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button onClick={startRecall} className="inline-flex items-center gap-1 rounded bg-danger px-4 py-1.5 text-xs font-bold text-white"><Play className="h-3.5 w-3.5" /> بدء السحب</button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
