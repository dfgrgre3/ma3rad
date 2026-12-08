import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, ClipboardCheck, PauseCircle, Play, ShieldAlert, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import { ReadingsSection } from './IncomingTab';
import { Modal } from '../../../../components/ui/Modal';
import type { ProductionOrder, QualityCheck } from '../../../../services/domains/manufacturing/ManufacturingService';

interface Props {
  services: QmsServices;
  refreshKey: number;
  onChanged: () => void;
}

const RESULT_META: Record<string, { label: string; cls: string }> = {
  PENDING: { label: 'معلق', cls: 'bg-warning-soft text-warning' },
  PASS: { label: 'ناجح', cls: 'bg-success-soft text-success' },
  FAIL: { label: 'راسب', cls: 'bg-danger-soft text-danger' },
  CONDITIONAL: { label: 'مشروط', cls: 'bg-warning-soft text-warning' },
};

export const InProcessTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms, mfg } = services;
  const [checks, setChecks] = useState<QualityCheck[]>([]);
  const [orders, setOrders] = useState<ProductionOrder[]>([]);
  const [activeCheck, setActiveCheck] = useState<QualityCheck | null>(null);
  const [newCheck, setNewCheck] = useState({ orderId: '', operationId: '', inspected: '', accepted: '', rejected: '', notes: '' });
  const [error, setError] = useState('');

  const reload = useCallback(() => {
    try { setChecks((mfg?.getQualityChecks() || []).filter((c: any) => c.inspectionType === 'IN_PROCESS')); } catch { setChecks([]); }
    try {
      setOrders((mfg?.getProductionOrders() || []).filter((o) => ['RELEASED', 'IN_PROGRESS'].includes(o.status)));
    } catch { setOrders([]); }
  }, [mfg]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const selectedOrder = useMemo(() => orders.find((o) => o.id === newCheck.orderId), [orders, newCheck.orderId]);
  const qcOperations = useMemo(
    () => (selectedOrder?.operations || []).filter((op) => op.qcPoints || op.status === 'IN_PROGRESS' || op.status === 'PENDING'),
    [selectedOrder]
  );

  const startInspection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfg || !newCheck.orderId) return;
    try {
      const created = await mfg.createQualityCheck({
        productionOrderId: newCheck.orderId,
        inspectionType: 'IN_PROCESS',
        operationId: newCheck.operationId || undefined,
        result: 'PENDING',
        quantityInspected: Number(newCheck.inspected) || 0,
        quantityAccepted: Number(newCheck.accepted) || 0,
        quantityRejected: Number(newCheck.rejected) || 0,
        notes: newCheck.notes || undefined,
      } as any);
      setNewCheck({ orderId: '', operationId: '', inspected: '', accepted: '', rejected: '', notes: '' });
      reload(); onChanged(); setError('');
      setActiveCheck(created as any);
    } catch (err: any) { setError(err?.message || 'تعذر إنشاء الفحص'); }
  };

  const decide = async (check: QualityCheck, result: 'PASS' | 'FAIL' | 'CONDITIONAL', notes?: string) => {
    if (!mfg) return;
    try {
      await mfg.updateQualityCheck(check.id, { result, notes } as any);
      setActiveCheck(null); reload(); onChanged(); setError('');
    } catch (err: any) { setError(err?.message || 'تعذر تحديث النتيجة'); }
  };

  const openNc = async (check: QualityCheck) => {
    try {
      await qms.openNcFromCheck(check.id, 'HIGH');
      reload(); onChanged();
    } catch (err: any) { setError(err?.message || 'تعذر فتح حالة عدم المطابقة'); }
  };

  const pendingOps = useMemo(() => {
    const list: Array<{ order: ProductionOrder; op: any }> = [];
    for (const o of orders) {
      for (const op of o.operations || []) {
        if (op.qcPoints && op.status !== 'COMPLETED' && op.status !== 'SKIPPED') list.push({ order: o, op });
      }
    }
    return list;
  }, [orders]);

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      {/* QC points awaiting inspection */}
      <section className="rounded-[2px] border border-line bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink"><ClipboardCheck className="h-4 w-4 text-primary" /> نقاط الفحص في التوجيهات (Routing QC Points)</h3>
        {pendingOps.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">لا توجد عمليات ذات نقاط فحص معلقة.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {pendingOps.map(({ order, op }) => (
              <div key={op.id} className="rounded border border-line p-3 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-primary">{order.orderNumber}</span>
                  <span className="rounded bg-warning-soft px-1.5 py-0.5 text-[10px] font-bold text-warning">{op.status}</span>
                </div>
                <div className="mt-1 font-bold">{op.operationName || `عملية ${op.sequence}`}</div>
                <div className="text-muted">{op.workCenterName || '—'} • {op.plannedMinutes} د مخطط</div>
                {op.qcPoints && <div className="mt-1 rounded bg-danger-soft px-2 py-1 text-[10px] font-bold text-danger">QC: {op.qcPoints}</div>}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* New in-process check */}
      {mfg && (
        <form onSubmit={startInspection} className="grid grid-cols-2 gap-2 rounded-[2px] border border-line bg-surface p-3 sm:grid-cols-6">
          <select required value={newCheck.orderId} onChange={(e) => setNewCheck((f) => ({ ...f, orderId: e.target.value, operationId: '' }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="">أمر التشغيل...</option>
            {orders.map((o) => <option key={o.id} value={o.id}>{o.orderNumber} — {o.productName}</option>)}
          </select>
          <select value={newCheck.operationId} onChange={(e) => setNewCheck((f) => ({ ...f, operationId: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs">
            <option value="">المرحلة (اختياري)</option>
            {qcOperations.map((op) => <option key={op.id} value={op.id}>{op.operationName || `عملية ${op.sequence}`} {op.qcPoints ? '(QC)' : ''}</option>)}
          </select>
          <input type="number" step="any" placeholder="مفحوص" value={newCheck.inspected} onChange={(e) => setNewCheck((f) => ({ ...f, inspected: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
          <input type="number" step="any" placeholder="مقبول" value={newCheck.accepted} onChange={(e) => setNewCheck((f) => ({ ...f, accepted: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
          <input type="number" step="any" placeholder="مرفوض" value={newCheck.rejected} onChange={(e) => setNewCheck((f) => ({ ...f, rejected: e.target.value }))} className="rounded border border-line bg-surface-muted px-2 py-1.5 text-xs" />
          <button type="submit" className="inline-flex items-center justify-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Play className="h-3.5 w-3.5" /> بدء فحص</button>
          <input placeholder="ملاحظات / حدود مسموحة" value={newCheck.notes} onChange={(e) => setNewCheck((f) => ({ ...f, notes: e.target.value }))} className="rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs sm:col-span-6" />
        </form>
      )}

      {/* Checks table */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr>
              <th className="px-3 py-2">الأمر</th><th className="px-3 py-2">المرحلة</th><th className="px-3 py-2">العملية</th>
              <th className="px-3 py-2">الفاحص</th><th className="px-3 py-2">مفحوص/مرفوض</th>
              <th className="px-3 py-2">التوقيت</th><th className="px-3 py-2">النتيجة</th><th className="px-3 py-2">إجراءات</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {checks.length === 0 ? (
              <tr><td colSpan={8} className="px-3 py-8 text-center text-muted">لا توجد فحوصات أثناء التصنيع.</td></tr>
            ) : checks.map((c: any) => {
              const rm = RESULT_META[c.result] || RESULT_META.PENDING;
              return (
                <tr key={c.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{c.orderNumber || c.productionOrderId?.slice(0, 8)}</td>
                  <td className="px-3 py-2">{c.inspectionType === 'IN_PROCESS' ? 'أثناء الإنتاج' : c.inspectionType}</td>
                  <td className="px-3 py-2">{c.operationName || '—'}</td>
                  <td className="px-3 py-2">{c.inspectorName || '—'}</td>
                  <td className="px-3 py-2 text-center">{c.quantityInspected}/{c.quantityRejected}</td>
                  <td className="px-3 py-2 font-mono text-muted">{String(c.createdAt || '').slice(0, 16).replace('T', ' ')}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${rm.cls}`}>{rm.label}</span></td>
                  <td className="px-3 py-2">
                    <div className="flex gap-1">
                      <button onClick={() => setActiveCheck(c)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button>
                      {c.result === 'FAIL' && (
                        <button onClick={() => openNc(c)} className="rounded bg-danger px-2 py-1 text-[10px] font-bold text-white"><ShieldAlert className="inline h-3 w-3" /> NC</button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Check detail modal */}
      {activeCheck && (
        <Modal open onClose={() => setActiveCheck(null)} title={`فحص ${(activeCheck as any).orderNumber || ''} — ${activeCheck.operationName || 'أثناء الإنتاج'}`} size="lg">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded border border-line p-2"><div className="text-muted">مفحوص</div><div className="font-bold">{activeCheck.quantityInspected}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">مقبول</div><div className="font-bold text-success">{activeCheck.quantityAccepted}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">مرفوض</div><div className="font-bold text-danger">{activeCheck.quantityRejected}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">النتيجة</div><div className="font-bold">{RESULT_META[activeCheck.result]?.label}</div></div>
            </div>
            {activeCheck.notes && <div className="rounded bg-surface-muted p-2 text-xs">{activeCheck.notes}</div>}
            {activeCheck.defects?.length > 0 && (
              <div className="rounded border border-danger/30 bg-danger-soft p-2 text-xs">
                <div className="font-bold text-danger">العيوب:</div>
                {activeCheck.defects.map((d: any) => <div key={d.defectCodeId}>{d.defectCode} — {d.defectName}: {d.quantity}</div>)}
              </div>
            )}

            {activeCheck.result === 'PENDING' && mfg && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => decide(activeCheck, 'PASS')} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white"><CheckCircle2 className="h-3.5 w-3.5" /> قبول المرحلة</button>
                <button onClick={() => decide(activeCheck, 'CONDITIONAL')} className="inline-flex items-center gap-1 rounded bg-warning px-3 py-1.5 text-xs font-bold text-white"><PauseCircle className="h-3.5 w-3.5" /> تعليق المرحلة</button>
                <button onClick={() => decide(activeCheck, 'FAIL')} className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white"><XCircle className="h-3.5 w-3.5" /> رفض</button>
                <button onClick={() => { openNc(activeCheck); setActiveCheck(null); }} className="inline-flex items-center gap-1 rounded border border-danger px-3 py-1.5 text-xs font-bold text-danger"><ShieldAlert className="h-3.5 w-3.5" /> فتح حالة عدم مطابقة</button>
              </div>
            )}
            {activeCheck.result === 'FAIL' && (
              <button onClick={() => { openNc(activeCheck); setActiveCheck(null); }} className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white"><ShieldAlert className="h-3.5 w-3.5" /> فتح حالة عدم مطابقة</button>
            )}

            <ReadingsSection services={services} refType="MFG_CHECK" refId={activeCheck.id} />
          </div>
        </Modal>
      )}
    </div>
  );
};
