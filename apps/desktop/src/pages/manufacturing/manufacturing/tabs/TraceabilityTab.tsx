import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, GitBranch, Map, Search, ShieldAlert, Truck } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { BatchService } from '../../../../services/domains/inventory/BatchService';
import type {
  GenealogyInvestigation, GenealogyMap, RecallRecord, RecallSimulation, RecallSourceType,
  TraceabilitySearchHit,
} from '../../../../services/domains/manufacturing/ManufacturingService/types';
import type { TabProps } from './OverviewTab';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';
import { statusBadge } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';

const inputCls = 'rounded-lg border border-line px-2 py-1.5 text-xs';

/**
 * Lot genealogy tab: forward traceability (production order → raw material
 * suppliers/GRNs → produced batches → customer) and backward traceability
 * (supplier / goods receipt / purchase / raw batch → finished batches).
 */
export const TraceabilityTab: React.FC<TabProps> = ({ service, data, toast, loadState }) => {
  // ── Backward traceability filters ──────────────────────────────────────────
  const [supplierId, setSupplierId] = useState('');
  const [grnId, setGrnId] = useState('');
  const [purchaseId, setPurchaseId] = useState('');
  const [batchProductId, setBatchProductId] = useState('');
  const [batchId, setBatchId] = useState('');
  const [rawBatches, setRawBatches] = useState<any[]>([]);
  const [backward, setBackward] = useState<any[] | null>(null);
  const [backwardError, setBackwardError] = useState('');

  // ── Forward traceability ───────────────────────────────────────────────────
  const [orderId, setOrderId] = useState('');
  const [forward, setForward] = useState<any | null>(null);
  const [forwardError, setForwardError] = useState('');
  const [investigation, setInvestigation] = useState<GenealogyInvestigation | null>(null);
  const [investigationError, setInvestigationError] = useState('');
  const [genealogyMap, setGenealogyMap] = useState<GenealogyMap | null>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [searchHits, setSearchHits] = useState<TraceabilitySearchHit[] | null>(null);
  const [recallSource, setRecallSource] = useState<{ sourceType: RecallSourceType; sourceId: string }>({ sourceType: 'ORDER', sourceId: '' });
  const [recallSim, setRecallSim] = useState<RecallSimulation | null>(null);
  const [recallReason, setRecallReason] = useState('');
  const [recallSeverity, setRecallSeverity] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'>('MEDIUM');
  const [recalls, setRecalls] = useState<RecallRecord[]>([]);
  const recallKeyRef = React.useRef('');
  const [recallStatus, setRecallStatus] = useState('');

  const loadRecalls = () => {
    try { setRecalls(service.getRecallRecords(recallStatus ? { status: recallStatus as RecallRecord['status'] } : undefined)); }
    catch { setRecalls([]); }
  };
  useEffect(loadRecalls, [service, recallStatus]);

  const activeOrders = useMemo(
    () => (data.orders || []).filter((o) => !['CANCELLED'].includes(o.status)),
    [data.orders]
  );

  const onBatchProductChange = (productId: string) => {
    setBatchProductId(productId);
    setBatchId('');
    setRawBatches([]);
    if (!productId) return;
    try {
      setRawBatches(new BatchService().getBatchesForProduct(productId));
    } catch {
      setRawBatches([]);
    }
  };

  const runBackward = () => {
    const filter: Record<string, string> = {};
    if (supplierId) filter.supplierId = supplierId;
    if (grnId) filter.goodsReceiptId = grnId;
    if (purchaseId) filter.purchaseId = purchaseId;
    if (batchId) filter.productBatchId = batchId;
    if (Object.keys(filter).length === 0) {
      toast.error('اختر مورداً أو سند استلام أو فاتورة شراء أو تشغيلة خامة للتتبع.');
      return;
    }
    try {
      setBackward(service.getMaterialTraceability(filter));
      setBackwardError('');
    } catch (error: any) {
      setBackward(null);
      setBackwardError(error?.message || 'تعذر تنفيذ التتبع.');
    }
  };

  const runForward = () => {
    if (!orderId) {
      toast.error('اختر أمر الإنتاج أولاً.');
      return;
    }
    try {
      setForward(service.getOrderTraceability(orderId));
      setForwardError('');
    } catch (error: any) {
      setForward(null);
      setForwardError(error?.message || 'تعذر تحميل التتبع.');
    }
  };

  const runInvestigation = () => {
    if (!orderId) {
      toast.error('اختر أمر الإنتاج أولاً.');
      return;
    }
    try {
      setInvestigation(service.investigateGenealogy({ orderId }));
      setInvestigationError('');
    } catch (error: any) {
      setInvestigation(null);
      setInvestigationError(error?.message || 'تعذر تنفيذ التحقيق الموحد.');
    }
  };

  const runSearch = () => {
    try { setSearchHits(service.searchTraceability(searchTerm)); }
    catch (error: any) { setSearchHits([]); toast.error(error?.message || 'تعذر البحث.'); }
  };

  const openGenealogyMap = () => {
    if (!orderId) { toast.error('اختر أمر الإنتاج أولاً.'); return; }
    try { setGenealogyMap(service.getGenealogyMap(orderId)); }
    catch (error: any) { toast.error(error?.message || 'تعذر بناء خريطة التسلسل.'); }
  };

  const runRecallSimulation = () => {
    if (!recallSource.sourceId.trim()) { toast.error('أدخل رقم المصدر (تشغيلة/تسلسلي/أمر/دفعة).'); return; }
    try { setRecallSim(service.simulateRecall(recallSource)); }
    catch (error: any) { setRecallSim(null); toast.error(error?.message || 'تعذر تنفيذ محاكاة الاستدعاء.'); }
  };

  const createRecall = async () => {
    if (!recallSim) return;
    if (!recallReason.trim()) { toast.error('سبب الاستدعاء مطلوب.'); return; }
    try {
      await service.createRecallRecord({ ...recallSource, reason: recallReason, severity: recallSeverity, idempotencyKey: nextSubmitKey(recallKeyRef) });
      toast.success('تم إنشاء سجل الاستدعاء.');
      setRecallReason('');
      resetSubmitKey(recallKeyRef);
      loadRecalls();
    } catch (error: any) { toast.error(error?.message || 'تعذر إنشاء سجل الاستدعاء.'); }
  };

  const changeRecallStatus = async (id: string, status: RecallRecord['status']) => {
    try { await service.updateRecallStatus(id, status); toast.success('تم تحديث حالة الاستدعاء.'); loadRecalls(); }
    catch (error: any) { toast.error(error?.message || 'تعذر تحديث حالة الاستدعاء.'); }
  };

  const grnLabel = (row: any) => `${row.grnNumber || row.id}${row.supplierName ? ` — ${row.supplierName}` : ''}${row.date ? ` (${row.date})` : ''}`;
  const purchaseLabel = (row: any) => `${row.invoiceNumber || row.id}${row.supplierName ? ` — ${row.supplierName}` : ''}`;

  return (
    <div className="space-y-4">
      {/* ── Unified search: Lot / Serial / order / goods receipt ───────────── */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <h3 className="mb-2 text-sm font-black text-ink">بحث موحّد في سلسلة التتبع</h3>
        <div className="flex flex-wrap items-center gap-2">
          <input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') runSearch(); }}
            placeholder="رقم Lot أو Serial أو أمر إنتاج أو مستند استلام…" className={`${inputCls} min-w-72 flex-1`} />
          <button onClick={runSearch} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"><Search className="h-3.5 w-3.5" />بحث</button>
        </div>
        {searchHits && (
          <div className="mt-2 space-y-1">
            {searchHits.length === 0 ? <p className="text-xs text-muted">لا نتائج مطابقة.</p> : searchHits.map((hit) => (
              <button key={`${hit.kind}-${hit.id}`} onClick={() => {
                if (hit.kind === 'ORDER') { setOrderId(hit.id); setRecallSource({ sourceType: 'ORDER', sourceId: hit.id }); }
                else if (hit.kind === 'SERIAL') setRecallSource({ sourceType: 'SERIAL', sourceId: hit.id });
                else if (hit.kind === 'LOT') setRecallSource({ sourceType: 'PRODUCT_BATCH', sourceId: hit.id });
                else if (hit.kind === 'GOODS_RECEIPT') setGrnId(hit.id);
              }} className="flex w-full flex-wrap items-center gap-2 rounded border border-line px-2 py-1 text-start text-xs hover:bg-surface-muted">
                <span className="rounded bg-surface-muted px-1.5 py-0.5 text-[10px] font-bold">{hit.kind}</span>
                <span className="font-mono text-[11px]">{hit.label}</span>
                {hit.detail && <span className="text-muted">{hit.detail}</span>}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── Forward traceability: order → sources ─────────────────────────── */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <GitBranch className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">تتبع أمامي — من أمر الإنتاج إلى الخامات والعميل</h3>
        </div>
        <SourceGate loadState={loadState} sources={['orders']} compact>
        <div className="flex flex-wrap items-center gap-2">
          <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className={`${inputCls} min-w-64`}>
            <option value="">— اختر أمر الإنتاج —</option>
            {activeOrders.map((order) => (
              <option key={order.id} value={order.id}>{order.orderNumber} — {order.productName} ({order.quantity})</option>
            ))}
          </select>
          <button onClick={runForward} className="flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white">
            <Search className="h-3.5 w-3.5" /> تتبع
          </button>
          <button onClick={runInvestigation} className="flex items-center gap-1 rounded-lg bg-warning px-3 py-1.5 text-xs font-bold text-white">
            <GitBranch className="h-3.5 w-3.5" /> تحقيق موحد
          </button>
          <button onClick={openGenealogyMap} className="flex items-center gap-1 rounded-lg border border-line px-3 py-1.5 text-xs font-bold">
            <Map className="h-3.5 w-3.5" /> خريطة Genealogy
          </button>
        </div>
        </SourceGate>
        {genealogyMap && (
          <div className="mt-2 rounded-lg border border-line p-2">
            <div className="mb-2 flex items-center justify-between"><h4 className="text-xs font-black">خريطة التسلسل المرئية</h4><button onClick={() => setGenealogyMap(null)} className="text-[11px] text-muted">إغلاق</button></div>
            <div className="flex flex-wrap gap-1.5">
              {genealogyMap.nodes.map((node) => (
                <div key={node.id} className={`rounded-lg border px-2 py-1 text-[11px] ${node.kind === 'CUSTOMER' ? 'border-success/40 bg-success-soft/30' : node.kind === 'SUPPLIER' ? 'border-info/40 bg-info-soft/30' : node.kind === 'PRODUCTION_ORDER' ? 'border-primary/40 bg-primary/5' : 'border-line'}`}>
                  <div className="font-bold">{node.label}</div>
                  <div className="text-[9px] text-muted">{node.kind}{node.meta ? ` · ${node.meta}` : ''}</div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex flex-wrap gap-1 text-[10px] text-muted">
              {genealogyMap.edges.map((edge, index) => (
                <span key={index} className="rounded bg-surface-muted px-1.5 py-0.5">
                  {genealogyMap.nodes.find((n) => n.id === edge.from)?.label} → {genealogyMap.nodes.find((n) => n.id === edge.to)?.label}{edge.label ? ` (${edge.label})` : ''}
                </span>
              ))}
            </div>
          </div>
        )}
        {forwardError && <p className="mt-2 text-xs text-danger">{forwardError}</p>}

        {investigationError && <p className="mt-2 text-xs text-danger">{investigationError}</p>}
        {investigation && (
          <div className="mt-3 space-y-2 rounded-lg border border-line p-2">
            <h4 className="text-xs font-black text-ink">
              تحقيق التسلسل الموحد — {investigation.order.orderNumber} ({investigation.order.productName})
            </h4>
            <div className="flex flex-wrap gap-1 text-[11px]">
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">الدفعات: {investigation.batches.length}</span>
              <span className={`rounded-full px-2 py-0.5 ${investigation.deviations.open > 0 ? 'bg-warning-soft text-warning' : 'bg-surface-sunken'}`}>انحرافات مفتوحة: {investigation.deviations.open}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">انحرافات معتمدة: {investigation.deviations.accepted}</span>
              <span className={`rounded-full px-2 py-0.5 ${investigation.affectedBatches.length > 0 ? 'bg-danger-soft text-danger' : 'bg-surface-sunken'}`}>دفعات أخرى متأثرة: {investigation.affectedBatches.length}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">أرقام تسلسلية: {investigation.serials.length}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">مكونات مرتبطة: {investigation.components.length}</span>
              <span className={`rounded-full px-2 py-0.5 ${investigation.nonconformances.length > 0 ? 'bg-warning-soft text-warning' : 'bg-surface-sunken'}`}>عدم مطابقات: {investigation.nonconformances.length}</span>
              <span className={`rounded-full px-2 py-0.5 ${investigation.batchHolds.some((hold: any) => hold.status === 'HELD') ? 'bg-danger-soft text-danger' : 'bg-surface-sunken'}`}>حجوزات جودة: {investigation.batchHolds.filter((hold: any) => hold.status === 'HELD').length}</span>
              <span className={`rounded-full px-2 py-0.5 ${investigation.complaints.length > 0 ? 'bg-warning-soft text-warning' : 'bg-surface-sunken'}`}>شكاوى مفتوحة: {investigation.complaints.length}</span>
            </div>
            <ul className="list-inside list-disc text-xs text-ink-secondary">
              {investigation.findings.map((finding: string, index: number) => <li key={index}>{finding}</li>)}
            </ul>
            <DataTable
              ariaLabel="دفعات أمر الإنتاج في التحقيق"
              rows={investigation.batches}
              rowKey={(row) => row.id}
              dense
              columns={[
                { key: 'batch', header: 'التشغيلة', render: (row) => <span className="font-mono text-xs">{row.batchNumber}</span> },
                { key: 'status', header: 'الحالة', render: (row) => row.status },
                { key: 'yield', header: 'المردود', render: (row) => `${row.actualYield}/${row.expectedYield}` },
                { key: 'readings', header: 'قراءات', render: (row) => row.readings },
                { key: 'dev', header: 'انحرافات', render: (row) => row.deviationsOpen > 0 ? <span className="font-bold text-warning">{row.deviationsOpen} مفتوح</span> : row.deviationsAccepted > 0 ? <span className="text-success">{row.deviationsAccepted} معتمد</span> : '—' },
              ]}
              emptyTitle="لا توجد سجلات تشغيلة لهذا الأمر."
            />
            {investigation.affectedBatches.length > 0 && (
              <DataTable
                ariaLabel="دفعات أخرى استهلكت نفس المكونات"
                rows={investigation.affectedBatches}
                rowKey={(row) => `${row.batchId}|${row.sharedComponentProductId}|${row.sharedComponentBatchId || ''}`}
                dense
                columns={[
                  { key: 'batch', header: 'التشغيلة', render: (row) => <span className="font-mono text-xs">{row.batchNumber}</span> },
                  { key: 'order', header: 'أمر الإنتاج', render: (row) => row.orderNumber },
                  { key: 'product', header: 'المنتج', render: (row) => row.productName },
                  { key: 'component', header: 'المكوّن المشترك', render: (row) => row.sharedComponentName },
                  { key: 'lot', header: 'دفعة المكوّن', render: (row) => row.sharedComponentBatchId || '—' },
                ]}
                emptyTitle="لا توجد دفعات مشتركة."
              />
            )}
          </div>
        )}

        {forward && (
          <div className="mt-3 grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-line p-2">
              <h4 className="mb-1 text-xs font-black text-ink">ملخص الأمر</h4>
              <div className="space-y-1 text-xs text-ink-secondary">
                <div>المنتج: <b>{forward.productName}</b> — الكمية: {forward.quantity} / المنتج: {forward.producedQty} — {statusBadge(forward.status)}</div>
                {forward.salesOrderNumber && <div>أمر البيع: <span className="font-mono">{forward.salesOrderNumber}</span> — العميل: {forward.customerName || '—'}</div>}
                {forward.producedBatches.length > 0 && (
                  <div>التشغيلات: {forward.producedBatches.map((b: any) => `${b.batchNumber} (متبقٍ ${b.quantityRemaining}/${b.quantity})`).join('، ')}</div>
                )}
                {forward.operators.length > 0 && (
                  <div>المشغلون: {forward.operators.map((o: any) => `${o.name} (${o.minutes} د)`).join('، ')}</div>
                )}
                {forward.reworkOrders.length > 0 && (
                  <div className="text-primary">أوامر إعادة عمل: {forward.reworkOrders.map((r: any) => `${r.orderNumber} (${r.quantity})`).join('، ')}</div>
                )}
              </div>
            </div>
            <div className="rounded-lg border border-line p-2">
              <h4 className="mb-1 text-xs font-black text-ink">الخامات المصروفة ومصادرها ({forward.materials.length})</h4>
              {forward.materials.length === 0 ? (
                <p className="text-xs text-muted">لا توجد حركات صرف مسجلة بعد.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="text-start text-muted">
                      <th className="py-1 text-start">المادة</th><th className="text-start">الكمية</th><th className="text-start">المورد</th><th className="text-start">سند الاستلام</th><th className="text-start">فاتورة الشراء</th><th className="text-start">التشغيلة/الصلاحية/CoA</th>
                    </tr>
                  </thead>
                  <tbody>
                    {forward.materials.map((m: any, i: number) => (
                      <tr key={i} className="border-t border-line">
                        <td className="py-1">{m.componentName}</td>
                        <td>{m.quantity}</td>
                        <td>{m.supplierName || '—'}</td>
                        <td className="font-mono text-[11px]">{m.goodsReceiptNumber || (m.goodsReceiptId ? m.goodsReceiptId.slice(0, 12) : '—')}</td>
                        <td className="font-mono text-[11px]">{m.purchaseNumber || (m.purchaseId ? m.purchaseId.slice(0, 12) : '—')}</td>
                        <td className="text-[10px]">
                          {m.batchNumber || '—'}
                          {m.expiryDate ? ` · ${m.expiryDate}` : ''}
                          {m.coaResult ? ` · CoA ${m.coaResult}` : ''}
                          {m.coaUrl ? <a href={m.coaUrl} target="_blank" rel="noreferrer" className="mr-1 text-primary underline">فتح</a> : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {(forward.operations?.length || 0) > 0 && (
              <div className="rounded-lg border border-line p-2 lg:col-span-2">
                <h4 className="mb-1 text-xs font-black text-ink">العمليات والماكينات والمشغلون</h4>
                <div className="flex flex-wrap gap-1">
                  {forward.operations!.map((op: any) => (
                    <span key={op.id} className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px]">
                      #{op.sequence} {op.operationName || 'عملية'} · {op.workCenterName || '—'}
                      {op.operatorName ? ` · ${op.operatorName}` : ''} · {op.status}
                    </span>
                  ))}
                </div>
              </div>
            )}
            {((forward.serials?.length || 0) > 0 || (forward.packaging?.length || 0) > 0 || (forward.shipments?.length || 0) > 0) && (
              <div className="rounded-lg border border-line p-2 lg:col-span-2">
                <h4 className="mb-1 text-xs font-black text-ink">الأرقام التسلسلية والتعبئة والشحن</h4>
                <div className="flex flex-wrap gap-1 text-[11px]">
                  {(forward.serials || []).map((s: any) => <span key={s.id} className="rounded-full bg-info-soft px-2 py-0.5 text-info">S/N {s.serialNumber} · {s.status}</span>)}
                  {(forward.packaging || []).map((p: any) => <span key={p.unitId} className="rounded-full bg-surface-sunken px-2 py-0.5">{p.unitType} {p.code} · {p.quantity}{p.expiryDate ? ` · صلاحية ${p.expiryDate}` : ''}</span>)}
                  {(forward.shipments || []).map((s: any) => <span key={s.shipmentNumber} className="rounded-full bg-success-soft px-2 py-0.5 text-success">شحنة {s.shipmentNumber} · {s.status}{s.customerName ? ` · ${s.customerName}` : ''}</span>)}
                </div>
              </div>
            )}
            {forward.qualityChecks.length > 0 && (
              <div className="rounded-lg border border-line p-2 lg:col-span-2">
                <h4 className="mb-1 text-xs font-black text-ink">فحوصات الجودة ({forward.qualityChecks.length})</h4>
                <div className="flex flex-wrap gap-1">
                  {forward.qualityChecks.map((q: any) => (
                    <span key={q.id} className="rounded-full bg-surface-sunken px-2 py-0.5 text-[11px] text-ink-secondary">
                      {q.inspectionType}: {q.result} — مقبول {q.quantityAccepted} / مرفوض {q.quantityRejected}
                      {q.disposition !== 'NONE' && ` — ${q.disposition} (${q.dispositionQty})`}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* ── Backward traceability: material source → produced batches ──────── */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Truck className="h-4 w-4 text-success" />
          <h3 className="text-sm font-black text-ink">تتبع عكسي — من خامة/مورد إلى المنتجات النهائية</h3>
        </div>
        <SourceGate loadState={loadState} sources={['suppliers', 'goodsReceipts', 'purchases', 'products']} compact>
        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={`${inputCls} w-full`}>
            <option value="">— كل الموردين —</option>
            {(data.suppliers || []).map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <select value={grnId} onChange={(e) => setGrnId(e.target.value)} className={`${inputCls} w-full`}>
            <option value="">— كل سندات الاستلام —</option>
            {(data.goodsReceipts || []).map((g: any) => <option key={g.id} value={g.id}>{grnLabel(g)}</option>)}
          </select>
          <select value={purchaseId} onChange={(e) => setPurchaseId(e.target.value)} className={`${inputCls} w-full`}>
            <option value="">— كل فواتير الشراء —</option>
            {(data.purchases || []).map((p: any) => <option key={p.id} value={p.id}>{purchaseLabel(p)}</option>)}
          </select>
          <div className="flex gap-1">
            <select value={batchProductId} onChange={(e) => onBatchProductChange(e.target.value)} className={`${inputCls} flex-1`}>
              <option value="">— منتج الخامة —</option>
              {(data.products || []).map((p: any) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)} className={`${inputCls} flex-1`} disabled={!batchProductId}>
              <option value="">— التشغيلة —</option>
              {rawBatches.map((b: any) => (
                <option key={b.id} value={b.id}>{b.batchNumber} (متبقٍ {b.quantityRemainingM2 ?? b.quantityRemaining ?? '—'})</option>
              ))}
            </select>
          </div>
        </div>
        <div className="mt-2 flex items-center gap-2">
          <button onClick={runBackward} className="flex items-center gap-1 rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-white">
            <Search className="h-3.5 w-3.5" /> تتبع عكسي
          </button>
          <span className="text-[11px] text-muted">يمكن دمج أكثر من معيار — تُطبَّق كلها معاً.</span>
        </div>
        </SourceGate>
        {backwardError && <p className="mt-2 text-xs text-danger">{backwardError}</p>}

        {backward !== null && (
          <div className="mt-3 space-y-3">
            {backward.length === 0 ? (
              <p className="rounded-lg bg-surface-muted p-4 text-center text-xs text-muted">لا توجد تشغيلات منتجة مرتبطة بهذا المصدر.</p>
            ) : (
              backward.map((entry: any) => (
                <div key={`${entry.componentProductId}|${entry.goodsReceiptId}|${entry.supplierId}`} className="rounded-lg border border-line p-2">
                  <div className="mb-1 text-xs font-black text-ink">
                    {entry.componentName}
                    {entry.supplierName && <span className="mr-2 font-normal text-muted">المورد: {entry.supplierName}</span>}
                  </div>
                  <DataTable
                    ariaLabel="التشغيلات المنتجة"
                    rows={entry.producedBatches as any[]}
                    rowKey={(row) => row.batchId}
                    dense
                    columns={[
                      { key: 'batch', header: 'التشغيلة', render: (row) => <span className="font-mono text-xs">{row.batchNumber}</span> },
                      { key: 'product', header: 'المنتج', render: (row) => row.productName },
                      { key: 'order', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
                      { key: 'customer', header: 'العميل', render: (row) => row.customerName || '—' },
                      { key: 'qty', header: 'الكمية', render: (row) => row.quantity },
                      { key: 'date', header: 'تاريخ الإنتاج', render: (row) => row.producedDate || '—' },
                    ]}
                  />
                </div>
              ))
            )}
          </div>
        )}
      </div>

      {/* ── Recall simulation and records ─────────────────────────────────── */}
      <div className="rounded-xl border border-danger/30 bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <ShieldAlert className="h-4 w-4 text-danger" />
          <h3 className="text-sm font-black text-ink">محاكاة الاستدعاء وسجل الاستدعاءات</h3>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={recallSource.sourceType} onChange={(e) => setRecallSource((s) => ({ ...s, sourceType: e.target.value as RecallSourceType }))} className={inputCls}>
            <option value="ORDER">أمر إنتاج</option>
            <option value="MATERIAL_BATCH">تشغيلة خامة</option>
            <option value="PRODUCT_BATCH">دفعة منتج</option>
            <option value="SERIAL">رقم تسلسلي</option>
          </select>
          <input value={recallSource.sourceId} onChange={(e) => setRecallSource((s) => ({ ...s, sourceId: e.target.value }))} placeholder="رقم/معرّف المصدر" className={`${inputCls} min-w-64 flex-1`} />
          <button onClick={runRecallSimulation} className="flex items-center gap-1 rounded-lg bg-danger px-3 py-1.5 text-xs font-bold text-white"><AlertTriangle className="h-3.5 w-3.5" />محاكاة الأثر</button>
        </div>
        {recallSim && (
          <div className="mt-2 space-y-2 rounded-lg border border-danger/30 bg-danger-soft/10 p-2 text-xs">
            <div className="flex flex-wrap gap-1">
              <span className="rounded-full bg-danger-soft px-2 py-0.5 font-bold text-danger">المصدر: {recallSim.sourceLabel}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">أوامر: {recallSim.affectedOrders}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">منتجات: {recallSim.affectedProducts}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">عملاء: {recallSim.affectedCustomers}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">مصانع: {recallSim.affectedSites}</span>
              <span className="rounded-full bg-surface-sunken px-2 py-0.5">كمية: {recallSim.totalQuantity}</span>
              {recallSim.shipments.map((s) => <span key={s} className="rounded-full bg-warning-soft px-2 py-0.5 text-warning">شحنة {s}</span>)}
            </div>
            {recallSim.orders.length > 0 && (
              <table className="w-full text-right text-[11px]">
                <thead className="text-muted"><tr><th className="px-1 py-1">الأمر</th><th>المنتج</th><th>العميل</th><th>المصنع</th><th>الكمية</th></tr></thead>
                <tbody>{recallSim.orders.map((o) => (
                  <tr key={o.orderId} className="border-t border-line">
                    <td className="px-1 py-1 font-mono">{o.orderNumber}</td><td>{o.productName}</td>
                    <td>{o.customerName || '—'}</td><td>{o.siteId || '—'}</td><td>{o.quantity}</td>
                  </tr>
                ))}</tbody>
              </table>
            )}
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
              <input value={recallReason} onChange={(e) => setRecallReason(e.target.value)} placeholder="سبب الاستدعاء (إلزامي)" className={`${inputCls} flex-1`} />
              <select value={recallSeverity} onChange={(e) => setRecallSeverity(e.target.value as any)} className={inputCls}>
                <option value="LOW">منخفضة</option><option value="MEDIUM">متوسطة</option><option value="HIGH">عالية</option><option value="CRITICAL">حرجة</option>
              </select>
              <button onClick={createRecall} className="rounded-lg bg-danger px-3 py-1.5 text-xs font-bold text-white">إنشاء سجل استدعاء</button>
            </div>
          </div>
        )}

        <div className="mt-3 space-y-1">
          <div className="flex items-center gap-2">
            <h4 className="text-xs font-black">سجل الاستدعاءات</h4>
            <select value={recallStatus} onChange={(e) => setRecallStatus(e.target.value)} className="rounded border border-line px-1.5 py-0.5 text-[11px]">
              <option value="">كل الحالات</option><option value="DRAFT">مسودة</option><option value="INVESTIGATING">قيد التحقيق</option>
              <option value="CONFIRMED">مؤكد</option><option value="CLOSED">مغلق</option><option value="CANCELLED">ملغى</option>
            </select>
          </div>
          {recalls.length === 0 ? <p className="text-xs text-muted">لا توجد استدعاءات مسجلة.</p> : recalls.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-2 rounded border border-line px-2 py-1 text-[11px]">
              <span className="font-mono font-bold">{r.recallNumber}</span>
              <span>{r.sourceLabel || r.sourceId}</span>
              <span className="rounded-full bg-surface-muted px-2 py-0.5">{r.status}</span>
              <span className={r.severity === 'CRITICAL' || r.severity === 'HIGH' ? 'font-bold text-danger' : 'text-muted'}>{r.severity}</span>
              <span className="text-muted">منتجات {r.affectedProducts} · عملاء {r.affectedCustomers} · كمية {r.totalQuantity}</span>
              <select value={r.status} onChange={(e) => changeRecallStatus(r.id, e.target.value as RecallRecord['status'])} className="mr-auto rounded border border-line px-1 py-0.5 text-[10px]">
                <option value="DRAFT">مسودة</option><option value="INVESTIGATING">تحقيق</option><option value="CONFIRMED">تأكيد</option>
                <option value="CLOSED">إغلاق</option><option value="CANCELLED">إلغاء</option>
              </select>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
