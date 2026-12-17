import React, { useCallback, useEffect, useState } from 'react';
import { Award, CheckCircle2, ClipboardCheck, FileBadge, Lock, PackageCheck, Play, XCircle } from 'lucide-react';
import type { QmsServices } from '../QualityHubPage';
import { ReadingsSection } from './IncomingTab';
import { Modal } from '../../../../components/ui/Modal';
import type { QualityCheck } from '../../../../services/domains/manufacturing/ManufacturingService';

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

export const FinalTab: React.FC<Props> = ({ services, refreshKey, onChanged }) => {
  const { qms, mfg } = services;
  const [queue, setQueue] = useState<{ holds: any[]; pendingChecks: any[] }>({ holds: [], pendingChecks: [] });
  const [checks, setChecks] = useState<QualityCheck[]>([]);
  const [certs, setCerts] = useState<any[]>([]);
  const [activeCheck, setActiveCheck] = useState<any>(null);
  const [certForm, setCertForm] = useState({ productName: '', batchRef: '', validUntil: '', notes: '' });
  const [holdForm, setHoldForm] = useState({ productId: '', quantity: '', reason: '', warehouseId: '' });
  const [showCert, setShowCert] = useState(false);
  const [showHold, setShowHold] = useState(false);
  const [showCreateCheck, setShowCreateCheck] = useState(false);
  const [orders, setOrders] = useState<any[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState('');
  const [error, setError] = useState('');

  const openCreateCheck = () => {
    if (!mfg) return;
    try {
      setOrders(mfg.getProductionOrders().filter((order: any) => order.status !== 'CANCELLED'));
      setSelectedOrderId('');
      setError('');
      setShowCreateCheck(true);
    } catch (e: any) { setError(e?.message || 'تعذر تحميل أوامر الإنتاج'); }
  };

  const createFinalCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mfg || !selectedOrderId) return;
    try {
      const order = orders.find((row) => row.id === selectedOrderId);
      if (!order) throw new Error('أمر الإنتاج المختار غير موجود.');
      const check = await mfg.createQualityCheck({
        productionOrderId: order.id, inspectionType: 'FINAL', result: 'PENDING',
        quantityInspected: order.quantity,
      } as any);
      setShowCreateCheck(false); reload(); onChanged(); setActiveCheck(check); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر إنشاء الفحص النهائي'); }
  };

  const reload = useCallback(() => {
    try { setQueue(qms.getFinalQueue()); } catch { setQueue({ holds: [], pendingChecks: [] }); }
    try { setChecks((mfg?.getQualityChecks() || []).filter((c: any) => c.inspectionType === 'FINAL')); } catch { setChecks([]); }
    try { setCerts(qms.getCertificates()); } catch { setCerts([]); }
  }, [qms, mfg]);
  useEffect(() => { reload(); }, [reload, refreshKey]);

  const decideCheck = async (check: any, result: 'PASS' | 'FAIL' | 'CONDITIONAL') => {
    if (!mfg) return;
    try {
      await mfg.updateQualityCheck(check.id, { result } as any);
      setActiveCheck(null); reload(); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر تحديث النتيجة'); }
  };

  const dispose = async (checkId: string, disposition: 'ACCEPT' | 'SCRAP' | 'REWORK' | 'RETURN', qty: number) => {
    if (!mfg) return;
    try {
      await mfg.recordQualityDisposition(checkId, disposition, qty);
      reload(); onChanged(); setError('');
    } catch (e: any) { setError(e?.message || 'تعذر تسجيل القرار'); }
  };

  const releaseHold = async (holdId: string) => {
    try { await qms.resolveHold(holdId, 'RELEASED'); reload(); onChanged(); } catch (e: any) { setError(e?.message); }
  };

  const issueCert = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await qms.issueCertificate({
        productName: certForm.productName, batchRef: certForm.batchRef || undefined,
        validUntil: certForm.validUntil || undefined, notes: certForm.notes || undefined,
      });
      setShowCert(false); setCertForm({ productName: '', batchRef: '', validUntil: '', notes: '' });
      reload(); onChanged();
    } catch (err: any) { setError(err?.message || 'تعذر إصدار الشهادة'); }
  };

  const createHold = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await qms.holdQuantity({
        productId: holdForm.productId, quantity: Number(holdForm.quantity) || 0,
        reason: holdForm.reason, warehouseId: holdForm.warehouseId || undefined,
      });
      setShowHold(false); setHoldForm({ productId: '', quantity: '', reason: '', warehouseId: '' });
      reload(); onChanged();
    } catch (err: any) { setError(err?.message || 'تعذر حجز الكمية'); }
  };

  return (
    <div className="space-y-4">
      {error && <div className="rounded border border-danger/30 bg-danger-soft px-3 py-2 text-xs font-bold text-danger">{error}</div>}

      <div className="flex flex-wrap gap-2">
        {mfg && (
          <button onClick={openCreateCheck} className="inline-flex items-center gap-1 rounded bg-primary px-3 py-1.5 text-xs font-bold text-white"><Play className="h-3.5 w-3.5" /> إنشاء فحص نهائي</button>
        )}
        <button onClick={() => setShowCert(true)} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white"><Award className="h-3.5 w-3.5" /> إصدار شهادة جودة</button>
        <button onClick={() => setShowHold(true)} className="inline-flex items-center gap-1 rounded border border-warning bg-warning-soft px-3 py-1.5 text-xs font-bold text-warning"><Lock className="h-3.5 w-3.5" /> حجز كمية</button>
      </div>

      <Modal open={showCreateCheck} onClose={() => setShowCreateCheck(false)} title="إنشاء فحص نهائي">
        <form onSubmit={createFinalCheck} className="space-y-3">
          <label className="flex flex-col gap-1 text-xs font-bold">
            أمر الإنتاج
            <select required value={selectedOrderId} onChange={(e) => setSelectedOrderId(e.target.value)}
              className="rounded border border-line bg-surface-muted px-2.5 py-2 text-xs">
              <option value="">اختر أمر إنتاج</option>
              {orders.map((order) => <option key={order.id} value={order.id}>{order.orderNumber} — {order.productName}</option>)}
            </select>
          </label>
          {orders.length === 0 && <p className="text-xs text-muted">لا توجد أوامر إنتاج متاحة للفحص.</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCreateCheck(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" disabled={!selectedOrderId} className="rounded bg-primary px-4 py-1.5 text-xs font-bold text-white disabled:opacity-50">إنشاء الفحص</button>
          </div>
        </form>
      </Modal>

      {/* QC holds awaiting release */}
      {queue.holds.length > 0 && (
        <section className="rounded-[2px] border border-warning/40 bg-warning-soft/40 p-3">
          <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink"><Lock className="h-4 w-4 text-warning" /> كميات محجوزة بانتظار قرار الجودة النهائي ({queue.holds.length})</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="text-[11px] text-ink-secondary"><tr><th className="py-1">الأمر</th><th>المنتج</th><th>الكمية</th><th>التشغيلة</th><th>تاريخ الحجز</th><th></th></tr></thead>
              <tbody className="divide-y divide-line">
                {queue.holds.map((h) => (
                  <tr key={h.holdId}>
                    <td className="py-1.5 font-mono font-bold text-primary">{h.orderNumber}</td>
                    <td className="py-1.5 font-bold">{h.productName}</td>
                    <td className="py-1.5 text-center">{h.quantity}</td>
                    <td className="py-1.5 font-mono text-muted">{h.batchId ? h.batchId.slice(0, 8) : '—'}</td>
                    <td className="py-1.5 font-mono text-muted">{String(h.heldAt || '').slice(0, 10)}</td>
                    <td className="py-1.5"><button onClick={() => releaseHold(h.holdId)} className="rounded bg-success px-2 py-1 text-[10px] font-bold text-white">إفراج للفراغ</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Pending + history of FINAL checks */}
      <section className="overflow-x-auto rounded-[2px] border border-line bg-surface">
        <table className="w-full text-right text-xs">
          <thead className="border-b border-line bg-surface-muted text-[11px] text-ink-secondary">
            <tr><th className="px-3 py-2">الأمر</th><th className="px-3 py-2">المنتج</th><th className="px-3 py-2">مفحوص/مقبول/مرفوض</th><th className="px-3 py-2">القرار</th><th className="px-3 py-2">النتيجة</th><th className="px-3 py-2">التاريخ</th><th className="px-3 py-2">إجراءات</th></tr>
          </thead>
          <tbody className="divide-y divide-line">
            {checks.length === 0 ? (
              <tr><td colSpan={7} className="px-3 py-8 text-center text-muted">لا توجد فحوصات نهائية.</td></tr>
            ) : checks.map((c: any) => {
              const rm = RESULT_META[c.result] || RESULT_META.PENDING;
              return (
                <tr key={c.id} className="hover:bg-surface-muted/40">
                  <td className="px-3 py-2 font-mono font-bold text-primary">{c.orderNumber || '—'}</td>
                  <td className="px-3 py-2 font-bold">{c.productName || '—'}</td>
                  <td className="px-3 py-2 text-center">{c.quantityInspected}/{c.quantityAccepted}/{c.quantityRejected}</td>
                  <td className="px-3 py-2">{c.disposition && c.disposition !== 'NONE' ? c.disposition : '—'}</td>
                  <td className="px-3 py-2"><span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${rm.cls}`}>{rm.label}</span></td>
                  <td className="px-3 py-2 font-mono text-muted">{String(c.createdAt || '').slice(0, 10)}</td>
                  <td className="px-3 py-2"><button onClick={() => setActiveCheck(c)} className="rounded bg-primary px-2 py-1 text-[10px] font-bold text-white">فتح</button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

      {/* Certificates */}
      <section className="rounded-[2px] border border-line bg-surface p-3">
        <h3 className="mb-2 flex items-center gap-1.5 text-sm font-bold text-ink"><FileBadge className="h-4 w-4 text-success" /> شهادات التحليل الصادرة ({certs.length})</h3>
        {certs.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">لا توجد شهادات صادرة.</p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {certs.slice(0, 12).map((c) => (
              <div key={c.id} className="rounded border border-line p-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-mono font-bold text-primary">{c.certNumber}</span>
                  <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${c.result === 'PASS' ? 'bg-success-soft text-success' : c.result === 'FAIL' ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}`}>{c.result === 'PASS' ? 'مطابق' : c.result === 'FAIL' ? 'غير مطابق' : 'مشروط'}</span>
                </div>
                <div className="mt-1 font-bold">{c.productName}</div>
                <div className="text-muted">تشغيلة: {c.batchRef || '—'} • {c.issuedDate}{c.validUntil ? ` • صالح حتى ${c.validUntil}` : ''}</div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Check detail modal */}
      {activeCheck && (
        <Modal open onClose={() => setActiveCheck(null)} title={`فحص نهائي — ${activeCheck.orderNumber || activeCheck.id}`} size="lg">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
              <div className="rounded border border-line p-2"><div className="text-muted">مفحوص</div><div className="font-bold">{activeCheck.quantityInspected}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">مقبول</div><div className="font-bold text-success">{activeCheck.quantityAccepted}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">مرفوض</div><div className="font-bold text-danger">{activeCheck.quantityRejected}</div></div>
              <div className="rounded border border-line p-2"><div className="text-muted">النتيجة</div><div className="font-bold">{RESULT_META[activeCheck.result]?.label}</div></div>
            </div>
            {activeCheck.notes && <div className="rounded bg-surface-muted p-2 text-xs">{activeCheck.notes}</div>}

            {activeCheck.result === 'PENDING' && mfg && (
              <div className="flex flex-wrap gap-2">
                <button onClick={() => decideCheck(activeCheck, 'PASS')} className="inline-flex items-center gap-1 rounded bg-success px-3 py-1.5 text-xs font-bold text-white"><CheckCircle2 className="h-3.5 w-3.5" /> مطابقة المواصفات</button>
                <button onClick={() => decideCheck(activeCheck, 'CONDITIONAL')} className="inline-flex items-center gap-1 rounded bg-warning px-3 py-1.5 text-xs font-bold text-white">قبول مشروط</button>
                <button onClick={() => decideCheck(activeCheck, 'FAIL')} className="inline-flex items-center gap-1 rounded bg-danger px-3 py-1.5 text-xs font-bold text-white"><XCircle className="h-3.5 w-3.5" /> رفض المنتج</button>
              </div>
            )}

            {mfg && activeCheck.result !== 'PENDING' && (
              <div className="rounded border border-line p-3">
                <h4 className="mb-2 flex items-center gap-1 text-xs font-bold"><PackageCheck className="h-3.5 w-3.5" /> قرار المعالجة (Disposal)</h4>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => dispose(activeCheck.id, 'ACCEPT', activeCheck.quantityAccepted || activeCheck.quantityInspected)} className="rounded bg-success px-3 py-1.5 text-xs font-bold text-white">قبول → مخزون الفراغ</button>
                  <button onClick={() => dispose(activeCheck.id, 'SCRAP', activeCheck.quantityRejected || 0)} className="rounded bg-danger px-3 py-1.5 text-xs font-bold text-white">إتلاف المرفوض</button>
                  <button onClick={() => dispose(activeCheck.id, 'REWORK', activeCheck.quantityRejected || 0)} className="rounded bg-warning px-3 py-1.5 text-xs font-bold text-white">إعادة تشغيل</button>
                </div>
              </div>
            )}

            <ReadingsSection services={services} refType="FINAL" refId={activeCheck.id} />

            <button onClick={() => { setShowCert(true); setCertForm((f) => ({ ...f, productName: activeCheck.productName || '', batchRef: activeCheck.orderNumber || '' })); setActiveCheck(null); }} className="inline-flex items-center gap-1 rounded border border-success px-3 py-1.5 text-xs font-bold text-success"><Award className="h-3.5 w-3.5" /> إصدار شهادة جودة لهذا الفحص</button>
          </div>
        </Modal>
      )}

      {/* Certificate modal */}
      <Modal open={showCert} onClose={() => setShowCert(false)} title="إصدار شهادة تحليل (COA)">
        <form onSubmit={issueCert} className="space-y-2">
          <input required placeholder="اسم المنتج" value={certForm.productName} onChange={(e) => setCertForm((f) => ({ ...f, productName: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="رقم التشغيلة / المرجع" value={certForm.batchRef} onChange={(e) => setCertForm((f) => ({ ...f, batchRef: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input type="date" placeholder="صالحة حتى" value={certForm.validUntil} onChange={(e) => setCertForm((f) => ({ ...f, validUntil: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="ملاحظات" value={certForm.notes} onChange={(e) => setCertForm((f) => ({ ...f, notes: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowCert(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-success px-4 py-1.5 text-xs font-bold text-white"><ClipboardCheck className="ml-1 inline h-3.5 w-3.5" />إصدار الشهادة</button>
          </div>
        </form>
      </Modal>

      {/* Hold modal */}
      <Modal open={showHold} onClose={() => setShowHold(false)} title="حجز كمية نهائية">
        <form onSubmit={createHold} className="space-y-2">
          <input required placeholder="معرف المنتج (product id)" value={holdForm.productId} onChange={(e) => setHoldForm((f) => ({ ...f, productId: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input required type="number" step="any" placeholder="الكمية" value={holdForm.quantity} onChange={(e) => setHoldForm((f) => ({ ...f, quantity: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input required placeholder="سبب الحجز" value={holdForm.reason} onChange={(e) => setHoldForm((f) => ({ ...f, reason: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <input placeholder="معرف المخزن (اختياري)" value={holdForm.warehouseId} onChange={(e) => setHoldForm((f) => ({ ...f, warehouseId: e.target.value }))} className="w-full rounded border border-line bg-surface-muted px-2.5 py-1.5 text-xs" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowHold(false)} className="rounded border border-line px-4 py-1.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" className="rounded bg-warning px-4 py-1.5 text-xs font-bold text-white"><Lock className="ml-1 inline h-3.5 w-3.5" />حجز الكمية</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
