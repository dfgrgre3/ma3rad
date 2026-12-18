import React, { useMemo, useState } from 'react';
import {
  AlertTriangle, BadgeCheck, BarChart3, ClipboardList, Factory, Recycle, ScanSearch, Trash2,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { nextSubmitKey, resetSubmitKey } from '../../../../utils/manufacturing/submitKey';
import { ScrapControlPanel } from './scrap/ScrapControlPanel';

const DISP: Record<string, { label: string; className: string }> = {
  NONE: { label: 'بانتظار القرار', className: 'bg-warning-soft text-warning' },
  ACCEPT: { label: 'مقبول', className: 'bg-success-soft text-success' },
  SCRAP: { label: 'إتلاف', className: 'bg-danger-soft text-danger' },
  REWORK: { label: 'إعادة تشغيل', className: 'bg-accent-soft text-primary' },
  RETURN: { label: 'إرجاع', className: 'bg-surface-sunken text-ink-secondary' },
};

const INSPECTION: Record<string, string> = { INCOMING: 'وارد', IN_PROCESS: 'أثناء التشغيل', FINAL: 'نهائي' };

const dispBadge = (d: string) => {
  const meta = DISP[d] || DISP.NONE;
  return <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${meta.className}`}>{meta.label}</span>;
};

type ModalKind = 'scrap' | 'rework' | 'qcRequest';

/**
 * Page 37 — سجل الهالك وإعادة التشغيل: registry of every rejected quantity,
 * its quality disposition, posted scrap cost, linked rework orders and a
 * defect root-cause analysis.
 */
export const ScrapReworkTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, siteId, loadState }) => {
  const can = usePermission();
  const canQuality = canManage || can('manufacturing.quality.manage') || can('manufacturing.disposition.manage');

  const report = data.scrapRework;
  const entries = report?.entries || [];
  const pending = report?.pending || [];
  const causeAnalysis = report?.causeAnalysis || [];
  const totals = report?.totals;

  const [modal, setModal] = useState<null | { kind: ModalKind }>(null);
  const [orderId, setOrderId] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [defectId, setDefectId] = useState('');
  const [machineId, setMachineId] = useState('');
  const [operatorId, setOperatorId] = useState('');
  const [shiftName, setShiftName] = useState('');
  const [productBatchId, setProductBatchId] = useState('');
  const [scrapCost, setScrapCost] = useState('');
  const [reworkCost, setReworkCost] = useState('');
  const [repairability, setRepairability] = useState('');
  const [useAsIsQty, setUseAsIsQty] = useState('');
  const [busy, setBusy] = useState(false);
  const qualityKeyRef = React.useRef('');
  const [decision, setDecision] = useState<{ entry: any; disposition: 'SCRAP' | 'REWORK' | 'RETURN' | 'ACCEPT' } | null>(null);
  const [decisionQty, setDecisionQty] = useState('');

  const eligibleOrders = useMemo(
    () => (data.orders || []).filter((o: any) => !['CANCELLED', 'COMPLETED'].includes(o.status)),
    [data.orders]
  );

  const openAction = (kind: ModalKind) => {
    setModal({ kind });
    setOrderId(eligibleOrders[0]?.id || '');
    setQty('');
    setReason('');
    setDefectId('');
    setMachineId('');
    setOperatorId('');
    setShiftName('');
    setProductBatchId('');
    setScrapCost('');
    setReworkCost('');
    setRepairability('');
    setUseAsIsQty('');
  };

  const submitAction = async () => {
    if (!modal || busy) return;
    setBusy(true);
    try {
      const n = Number(qty);
      if (modal.kind === 'qcRequest') {
        await service.createQualityCheck({
          idempotencyKey: nextSubmitKey(qualityKeyRef),
          productionOrderId: orderId,
          inspectionType: 'FINAL',
          result: 'PENDING',
          quantityInspected: n || undefined,
          notes: reason || undefined,
        });
        resetSubmitKey(qualityKeyRef);
        toast.success('تم إنشاء طلب فحص جودة.');
      } else {
        const disposition = modal.kind === 'scrap' ? 'SCRAP' : 'REWORK';
        const check = await service.createQualityCheck({
          idempotencyKey: nextSubmitKey(qualityKeyRef),
          productionOrderId: orderId,
          inspectionType: 'IN_PROCESS',
          result: 'FAIL',
          quantityInspected: n,
          quantityRejected: n,
          defects: defectId ? [{ defectCodeId: defectId, quantity: n }] : undefined,
          notes: reason || undefined,
          machineId: machineId || undefined,
          operatorId: operatorId || undefined,
          shiftName: shiftName || undefined,
          productBatchId: productBatchId || undefined,
          scrapCost: scrapCost === '' ? undefined : Number(scrapCost),
          reworkCost: reworkCost === '' ? undefined : Number(reworkCost),
          repairability: (repairability || undefined) as any,
          useAsIsQty: useAsIsQty === '' ? undefined : Number(useAsIsQty),
        });
        await service.recordQualityDisposition(check.id, disposition, n, reason || undefined);
        resetSubmitKey(qualityKeyRef);
        toast.success(modal.kind === 'scrap' ? 'تم تسجيل الهالك.' : 'تم تسجيل إعادة التشغيل وإنشاء أمر إعادة عمل.');
      }
      setModal(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  const submitDecision = async () => {
    if (!decision || busy) return;
    const n = Number(decisionQty);
    if (!Number.isFinite(n) || n <= 0) {
      toast.error('أدخل كمية صحيحة أكبر من صفر.');
      return;
    }
    setBusy(true);
    try {
      await service.recordQualityDisposition(decision.entry.checkId, decision.disposition, n, decision.entry.notes || undefined);
      toast.success(
        decision.disposition === 'SCRAP' ? 'تم اعتماد الإتلاف.'
          : decision.disposition === 'REWORK' ? 'تم اعتماد إعادة التشغيل.'
            : decision.disposition === 'RETURN' ? 'تم اعتماد الإرجاع.'
              : 'تم اعتماد الاستخدام كما هو (Use-as-is).');
      setDecision(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل القرار.');
    } finally {
      setBusy(false);
    }
  };

  const kpis = [
    { label: 'كمية مهلكة', value: totals?.scrapQty ?? 0, tone: 'text-danger', icon: <Trash2 className="h-4 w-4" /> },
    { label: 'تكلفة الهالك', value: (totals?.scrapCost ?? 0).toLocaleString(), tone: 'text-danger', icon: <AlertTriangle className="h-4 w-4" /> },
    { label: 'كمية إعادة تشغيل', value: totals?.reworkQty ?? 0, tone: 'text-primary', icon: <Recycle className="h-4 w-4" /> },
    { label: 'بانتظار قرار الجودة', value: totals?.pendingQty ?? 0, tone: (totals?.pendingChecks ?? 0) > 0 ? 'text-warning' : 'text-success', icon: <ScanSearch className="h-4 w-4" /> },
  ];

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((kpi) => (
          <div key={kpi.label} className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4">
            <span className="text-muted">{kpi.icon}</span>
            <div>
              <p className="text-[11px] font-bold text-muted">{kpi.label}</p>
              <p className={`text-xl font-black ${kpi.tone}`}>{kpi.value}</p>
            </div>
          </div>
        ))}
      </div>

      <ScrapControlPanel service={service} data={data} reload={reload} canManage={canManage} toast={toast} canQuality={canQuality} siteId={siteId} />

      {/* Pending quality decisions */}
      {pending.length > 0 && (
        <div className="rounded-xl border border-warning bg-warning-soft/40 p-3">
          <div className="mb-2 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-warning" />
            <h3 className="text-sm font-black text-ink">كميات مرفوضة بانتظار قرار الجودة ({pending.length})</h3>
          </div>
          <div className="space-y-2">
            {pending.map((entry) => (
              <div key={entry.checkId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface p-2.5 text-xs">
                <div>
                  <span className="font-mono font-bold">{entry.orderNumber}</span> — {entry.productName}
                  <span className="mr-2 text-muted">مرفوض {entry.quantityRejected} · متبقٍ {entry.pendingQty}</span>
                  {entry.defects.length > 0 && (
                    <span className="mr-2 text-muted">({entry.defects.map((d) => `${d.defectCode}:${d.quantity}`).join('، ')})</span>
                  )}
                </div>
                {canQuality && (
                  <div className="flex gap-1.5">
                    <button
                      className="rounded-lg bg-danger-soft px-2.5 py-1 text-[11px] font-bold text-danger"
                      onClick={() => { setDecision({ entry, disposition: 'SCRAP' }); setDecisionQty(String(entry.pendingQty)); }}
                    >اعتماد إتلاف</button>
                    <button
                      className="rounded-lg bg-accent-soft px-2.5 py-1 text-[11px] font-bold text-primary"
                      onClick={() => { setDecision({ entry, disposition: 'REWORK' }); setDecisionQty(String(entry.pendingQty)); }}
                    >اعتماد إعادة تشغيل</button>
                    <button
                      className="rounded-lg bg-surface-sunken px-2.5 py-1 text-[11px] font-bold text-ink-secondary"
                      onClick={() => { setDecision({ entry, disposition: 'RETURN' }); setDecisionQty(String(entry.pendingQty)); }}
                    >إرجاع</button>
                    <button
                      className="rounded-lg bg-success-soft px-2.5 py-1 text-[11px] font-bold text-success"
                      onClick={() => { setDecision({ entry, disposition: 'ACCEPT' }); setDecisionQty(String(entry.pendingQty)); }}
                    >Use-as-is</button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Registry */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-4 w-4 text-muted" />
            <h3 className="text-sm font-black text-ink">سجل الهالك وإعادة التشغيل</h3>
          </div>
          {canQuality && (
            <SourceGate loadState={loadState} sources={['orders', 'defectCodes', 'employees', 'workCenters']} compact>
            <div className="flex gap-1.5">
              <button onClick={() => openAction('qcRequest')} className="flex items-center gap-1 rounded-lg border border-line px-2.5 py-1.5 text-xs font-bold text-ink-secondary">
                <BadgeCheck className="h-3.5 w-3.5" /> إرسال لفحص الجودة
              </button>
              <button onClick={() => openAction('scrap')} className="flex items-center gap-1 rounded-lg bg-danger-soft px-2.5 py-1.5 text-xs font-bold text-danger">
                <Trash2 className="h-3.5 w-3.5" /> تسجيل هالك
              </button>
              <button onClick={() => openAction('rework')} className="flex items-center gap-1 rounded-lg bg-warning-soft px-2.5 py-1.5 text-xs font-bold text-warning">
                <Recycle className="h-3.5 w-3.5" /> تسجيل إعادة تشغيل
              </button>
            </div>
            </SourceGate>
          )}
        </div>
        <SourceGate loadState={loadState} sources={['scrapRework']} compact>
        <DataTable
          ariaLabel="سجل الهالك وإعادة التشغيل"
          rows={entries}
          rowKey={(row) => row.checkId}
          dense
          columns={[
            { key: 'date', header: 'التاريخ', render: (row) => (row.dispositionAt || row.createdAt || '').slice(0, 10) },
            { key: 'order', header: 'أمر التشغيل', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'inspection', header: 'نوع الفحص', render: (row) => INSPECTION[row.inspectionType] || row.inspectionType },
            { key: 'rejected', header: 'المرفوض', render: (row) => row.quantityRejected },
            {
              key: 'disposition', header: 'القرار',
              render: (row) => (
                <span className="flex items-center gap-1">
                  {dispBadge(row.disposition)}
                  {row.dispositionQty > 0 && <span className="text-[10px] text-muted">({row.dispositionQty})</span>}
                </span>
              ),
            },
            {
              key: 'defects', header: 'أسباب العيب',
              render: (row) => row.defects.length === 0 ? '—' : row.defects.map((d) => `${d.defectCode} (${d.quantity})`).join('، '),
            },
            {
              key: 'cost', header: 'تكلفة الهالك',
              render: (row) => row.scrapCost > 0 ? <b className="text-danger">{row.scrapCost.toLocaleString()}</b> : '—',
            },
            {
              key: 'rework', header: 'أمر إعادة العمل',
              render: (row) => row.reworkOrderNumber
                ? <span className="font-mono text-[11px]">{row.reworkOrderNumber} {statusBadge(row.reworkOrderStatus || '')}</span>
                : '—',
            },
          ]}
          emptyTitle="لا توجد سجلات هالك أو إعادة تشغيل بعد."
          emptyDescription="عند تسجيل كميات مرفوضة في فحوصات الجودة ستظهر هنا."
        />
        </SourceGate>
      </div>

      {/* Cause analysis */}
      {causeAnalysis.length > 0 && (
        <div className="rounded-xl border border-line bg-surface p-3">
          <div className="mb-2 flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-muted" />
            <h3 className="text-sm font-black text-ink">تحليل الأسباب الجذرية</h3>
          </div>
          <DataTable
            ariaLabel="تحليل أسباب الهالك"
            rows={causeAnalysis}
            rowKey={(row) => row.defectCodeId}
            dense
            columns={[
              { key: 'code', header: 'كود العيب', render: (row) => <span className="font-mono text-xs font-bold">{row.defectCode}</span> },
              { key: 'name', header: 'العيب', render: (row) => row.defectName },
              { key: 'scrap', header: 'كمية مهلكة', render: (row) => <b className="text-danger">{row.scrapQty}</b> },
              { key: 'rework', header: 'كمية إعادة تشغيل', render: (row) => row.reworkQty },
              { key: 'total', header: 'الإجمالي', render: (row) => row.totalQty },
              { key: 'checks', header: 'عدد الفحوصات', render: (row) => row.checksCount },
            ]}
          />
        </div>
      )}

      {/* New scrap/rework/qc modal */}
      <Modal
        open={!!modal}
        onClose={() => !busy && setModal(null)}
        title={modal?.kind === 'scrap' ? 'تسجيل هالك' : modal?.kind === 'rework' ? 'تسجيل إعادة تشغيل' : 'إرسال لفحص الجودة'}
        size="sm"
        busy={busy}
        footer={
          <>
            <button disabled={busy} onClick={() => setModal(null)} className="rounded-lg px-3 py-1.5 text-sm text-ink-secondary">إلغاء</button>
            <button disabled={busy} onClick={submitAction} className="rounded-lg bg-primary px-4 py-1.5 text-sm font-bold text-white">تأكيد</button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block text-xs font-bold text-ink-secondary">
            أمر الإنتاج
            <select value={orderId} onChange={(e) => setOrderId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
              {eligibleOrders.map((o: any) => (
                <option key={o.id} value={o.id}>{o.orderNumber} — {o.productName} ({o.status})</option>
              ))}
            </select>
          </label>
          {modal?.kind !== 'qcRequest' && (
            <label className="block text-xs font-bold text-ink-secondary">
              الكمية {modal?.kind === 'scrap' ? 'المهدرة' : modal?.kind === 'rework' ? 'المعاد تشغيلها' : 'المفحوصة'}
              <input type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
            </label>
          )}
          {modal?.kind === 'qcRequest' && (
            <label className="block text-xs font-bold text-ink-secondary">
              الكمية المفحوصة (اختياري)
              <input type="number" min="0" step="any" value={qty} onChange={(e) => setQty(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
            </label>
          )}
          {modal?.kind !== 'qcRequest' && (
            <label className="block text-xs font-bold text-ink-secondary">
              كود العيب (اختياري)
              <select value={defectId} onChange={(e) => setDefectId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                <option value="">— بدون —</option>
                {(data.defectCodes || []).map((code: any) => (
                  <option key={code.id} value={code.id}>{code.code} — {code.name}</option>
                ))}
              </select>
            </label>
          )}
          {modal?.kind !== 'qcRequest' && (
            <>
              <div className="grid grid-cols-2 gap-2">
                <label className="block text-xs font-bold text-ink-secondary">الماكينة
                  <select value={machineId} onChange={(e) => setMachineId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm">
                    <option value="">— بدون —</option>
                    {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-bold text-ink-secondary">المشغل
                  <select value={operatorId} onChange={(e) => setOperatorId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm">
                    <option value="">— بدون —</option>
                    {data.employees.map((emp: any) => <option key={emp.id} value={emp.id}>{emp.name}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-bold text-ink-secondary">الوردية
                  <input value={shiftName} onChange={(e) => setShiftName(e.target.value)} placeholder="صباحية/مسائية" className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm" />
                </label>
                <label className="block text-xs font-bold text-ink-secondary">دفعة المنتج
                  <input value={productBatchId} onChange={(e) => setProductBatchId(e.target.value)} placeholder="معرّف دفعة المنتج" className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm" />
                </label>
                <label className="block text-xs font-bold text-ink-secondary">تكلفة الهالك المباشرة
                  <input type="number" min="0" step="any" value={scrapCost} onChange={(e) => setScrapCost(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm" />
                </label>
                <label className="block text-xs font-bold text-ink-secondary">تكلفة إعادة التشغيل
                  <input type="number" min="0" step="any" value={reworkCost} onChange={(e) => setReworkCost(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm" />
                </label>
                <label className="block text-xs font-bold text-ink-secondary">قابلية الإصلاح
                  <select value={repairability} onChange={(e) => setRepairability(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm">
                    <option value="">— غير محددة —</option><option value="REPAIRABLE">قابل للإصلاح</option><option value="UNREPAIRABLE">غير قابل للإصلاح</option><option value="RETURNABLE">قابل للإرجاع</option>
                  </select>
                </label>
                <label className="block text-xs font-bold text-ink-secondary">كمية Use-as-is
                  <input type="number" min="0" step="any" value={useAsIsQty} onChange={(e) => setUseAsIsQty(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-2 py-2 text-sm" />
                </label>
              </div>
            </>
          )}
          <label className="block text-xs font-bold text-ink-secondary">
            ملاحظات
            <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
          </label>
          {modal?.kind === 'rework' && (
            <p className="rounded-lg bg-accent-soft p-2 text-[11px] text-primary">
              سيتم إنشاء أمر إنتاج إعادة عمل مرتبط بهذا الأمر تلقائياً.
            </p>
          )}
          {modal?.kind === 'scrap' && (
            <p className="rounded-lg bg-danger-soft p-2 text-[11px] text-danger">
              سيتم خصم الكمية من المخزون وترحيل قيمتها كخسارة هالك.
            </p>
          )}
        </div>
      </Modal>

      {/* Disposition decision modal */}
      <Modal
        open={!!decision}
        onClose={() => !busy && setDecision(null)}
        title={decision?.disposition === 'SCRAP' ? 'اعتماد إتلاف' : decision?.disposition === 'REWORK' ? 'اعتماد إعادة تشغيل' : decision?.disposition === 'RETURN' ? 'اعتماد إرجاع' : 'اعتماد Use-as-is'}
        description={decision ? `${decision.entry.orderNumber} — ${decision.entry.productName} · مرفوض ${decision.entry.quantityRejected}` : ''}
        size="sm"
        busy={busy}
        footer={
          <>
            <button disabled={busy} onClick={() => setDecision(null)} className="rounded-lg px-3 py-1.5 text-sm text-ink-secondary">إلغاء</button>
            <button disabled={busy} onClick={submitDecision} className="rounded-lg bg-primary px-4 py-1.5 text-sm font-bold text-white">اعتماد</button>
          </>
        }
      >
        <label className="block text-xs font-bold text-ink-secondary">
          الكمية {decision?.disposition === 'SCRAP' ? 'المُتلفة' : decision?.disposition === 'REWORK' ? 'المعاد تشغيلها' : decision?.disposition === 'RETURN' ? 'المُرجعة' : 'المقبولة كما هي'} (المتبقي {decision?.entry.pendingQty})
          <input type="number" min="0" step="any" value={decisionQty} onChange={(e) => setDecisionQty(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
        </label>
        {decision?.disposition === 'REWORK' && (
          <p className="mt-2 rounded-lg bg-accent-soft p-2 text-[11px] text-primary">
            سيتم سحب الكمية من المخزون وإنشاء أمر إعادة عمل مرتبط.
          </p>
        )}
        {decision?.disposition === 'SCRAP' && (
          <p className="mt-2 rounded-lg bg-danger-soft p-2 text-[11px] text-danger">
            سيتم خصم الكمية من المخزون وترحيل قيمة الهالك.
          </p>
        )}
      </Modal>

      {entries.length === 0 && pending.length === 0 && causeAnalysis.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-line p-10 text-center">
          <Factory className="h-8 w-8 text-muted" />
          <p className="text-sm font-bold text-ink">لا توجد بيانات هالك بعد</p>
          <p className="text-xs text-muted">ستظهر هنا الكميات المرفوضة وقرارات الجودة وتكلفة الهالك وتحليل الأسباب.</p>
        </div>
      )}
    </div>
  );
};
