import React, { useCallback, useMemo, useState } from 'react';
import {
  AlertTriangle, ArrowRight, BadgeCheck, ClipboardList, Factory, PackageCheck,
  PackageMinus, PauseCircle, Play, Recycle, ScanSearch, UserCog, Wrench, XCircle,
} from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';

const OP_STATUS: Record<string, { label: string; className: string }> = {
  PENDING: { label: 'منتظرة', className: 'bg-surface-sunken text-ink-secondary' },
  IN_PROGRESS: { label: 'جارية', className: 'bg-warning-soft text-warning' },
  COMPLETED: { label: 'مكتملة', className: 'bg-success-soft text-success' },
  SKIPPED: { label: 'متخطاة', className: 'bg-surface-sunken text-muted' },
};

const MAT_STATUS: Record<string, string> = {
  PENDING: 'مخططة', RESERVED: 'محجوزة', ISSUED: 'مصروفة جزئياً', CONSUMED: 'مصروفة', SHORTAGE: 'ناقص',
};

type ModalKind =
  | 'completeOp' | 'skipOp' | 'downtime' | 'produce' | 'consume'
  | 'qcRequest' | 'scrap' | 'rework' | 'maintenance';

interface ModalState {
  kind: ModalKind;
  order: any;
  operation?: any;
  material?: any;
}

const MODAL_META: Record<ModalKind, { title: string; qtyLabel?: string; reason?: boolean; defect?: boolean }> = {
  completeOp: { title: 'إكمال العملية', qtyLabel: 'الدقائق الفعلية' },
  skipOp: { title: 'تخطي العملية', reason: true },
  downtime: { title: 'تسجيل توقف', qtyLabel: 'مدة التوقف (دقيقة)', reason: true },
  produce: { title: 'تسجيل إنتاج', qtyLabel: 'الكمية المنتجة' },
  consume: { title: 'تسجيل استهلاك خامات', qtyLabel: 'الكمية المصروفة' },
  qcRequest: { title: 'طلب فحص جودة', qtyLabel: 'الكمية المفحوصة', reason: true },
  scrap: { title: 'تسجيل هالك', qtyLabel: 'الكمية المهدرة', reason: true, defect: true },
  rework: { title: 'تسجيل إعادة تشغيل', qtyLabel: 'الكمية المعاد تشغيلها', reason: true, defect: true },
  maintenance: { title: 'طلب صيانة', reason: true },
};

/**
 * Shop-floor operator screen (الصفحة 33): large-touch execution surface for
 * tablet/ kiosk use next to the machine. Every button writes an auditable
 * event through ManufacturingService — nothing edits history in place.
 */
export const ShopFloorTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const canQuality = canManage || can('manufacturing.quality.manage') || can('manufacturing.disposition.manage');
  const canMaint = canManage || can('manufacturing.maintenance.manage');

  const floorRows = useMemo(() => data.productionFloor || [], [data.productionFloor]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const orderId = selectedId || floorRows.find((row) => row.status === 'IN_PROGRESS')?.orderId
    || floorRows[0]?.orderId || null;

  const [detail, setDetail] = useState<any>(null);
  const [detailError, setDetailError] = useState('');
  const [modal, setModal] = useState<ModalState | null>(null);
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState('');
  const [defectId, setDefectId] = useState('');
  const [operatorId, setOperatorId] = useState('');
  const [busy, setBusy] = useState(false);

  const loadDetail = useCallback((id: string) => {
    try {
      setDetail(service.getProductionOrder(id));
      setDetailError('');
    } catch (error: any) {
      setDetail(null);
      setDetailError(error?.message || 'تعذر تحميل الأمر.');
    }
  }, [service]);

  React.useEffect(() => {
    if (orderId) loadDetail(orderId);
    else { setDetail(null); setDetailError(''); }
  }, [orderId, loadDetail]);

  const order = detail;
  const operations: any[] = order?.operations || [];
  const materials: any[] = order?.materials || [];
  const currentOp = operations.find((op) => op.status === 'IN_PROGRESS')
    || operations.find((op) => op.status === 'PENDING') || null;
  const remaining = order ? Math.max(0, Number(order.quantity) - Number(order.producedQty || 0)) : 0;
  const progress = order && Number(order.quantity) > 0
    ? Math.round((Number(order.producedQty || 0) / Number(order.quantity)) * 100) : 0;

  const refresh = () => {
    if (orderId) loadDetail(orderId);
    reload();
  };

  const run = async (action: () => unknown, success: string) => {
    try {
      await action();
      toast.success(success);
      refresh();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    }
  };

  const openModal = (state: ModalState, qtyDefault = '') => {
    setModal(state);
    setQty(qtyDefault);
    setReason('');
    setDefectId('');
  };

  const submitModal = async () => {
    if (!modal || !order || busy) return;
    setBusy(true);
    try {
      const n = Number(qty);
      if (modal.kind === 'completeOp' && modal.operation) {
        await service.completeOperation(modal.operation.id, n);
        toast.success('تم إكمال العملية.');
      } else if (modal.kind === 'skipOp' && modal.operation) {
        await service.skipOperation(modal.operation.id, reason || undefined);
        toast.success('تم تخطي العملية.');
      } else if (modal.kind === 'downtime') {
        await service.recordDowntime({
          operationId: modal.operation?.id || currentOp?.id || undefined,
          workCenterId: modal.operation?.workCenterId || currentOp?.workCenterId || undefined,
          productionOrderId: order.id,
          minutes: n,
          reason: reason || undefined,
        });
        toast.success('تم تسجيل التوقف.');
      } else if (modal.kind === 'produce') {
        await service.completeOrder(order.id, n);
        toast.success('تم تسجيل الإنتاج.');
      } else if (modal.kind === 'consume' && modal.material) {
        await service.consumeMaterial(modal.material.id, n);
        toast.success('تم تسجيل استهلاك الخامات.');
      } else if (modal.kind === 'qcRequest') {
        await service.createQualityCheck({
          productionOrderId: order.id,
          operationId: currentOp?.id || undefined,
          inspectionType: 'IN_PROCESS',
          result: 'PENDING',
          quantityInspected: n || Number(order.producedQty || 0),
          notes: reason || undefined,
        });
        toast.success('تم إرسال طلب فحص الجودة.');
      } else if (modal.kind === 'scrap' || modal.kind === 'rework') {
        const disposition = modal.kind === 'scrap' ? 'SCRAP' : 'REWORK';
        const check = await service.createQualityCheck({
          productionOrderId: order.id,
          operationId: currentOp?.id || undefined,
          inspectionType: 'IN_PROCESS',
          result: 'FAIL',
          quantityInspected: n,
          quantityRejected: n,
          defects: defectId ? [{ defectCodeId: defectId, quantity: n }] : undefined,
          notes: reason || undefined,
        });
        await service.recordQualityDisposition(check.id, disposition, n, reason || undefined);
        toast.success(modal.kind === 'scrap' ? 'تم تسجيل الهالك وخصم قيمته.' : 'تم تسجيل إعادة التشغيل وإنشاء أمر إعادة عمل.');
      } else if (modal.kind === 'maintenance') {
        await service.createMaintenance({
          workCenterId: currentOp?.workCenterId || undefined,
          equipmentName: currentOp?.workCenterName || order.productName || 'معدات الإنتاج',
          maintenanceType: 'CORRECTIVE',
          notes: reason || `طلب صيانة من أرضية الإنتاج — ${order.orderNumber}`,
        });
        toast.success('تم إرسال طلب الصيانة.');
      }
      setModal(null);
      refresh();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ الإجراء.');
    } finally {
      setBusy(false);
    }
  };

  const meta = modal ? MODAL_META[modal.kind] : null;
  const modalNeedsQty = modal ? !['skipOp', 'maintenance'].includes(modal.kind) : false;

  const BigButton: React.FC<{
    icon: React.ReactNode; label: string; sub?: string;
    onClick?: () => void; disabled?: boolean; tone?: string;
  }> = ({ icon, label, sub, onClick, disabled, tone = 'border-line text-ink hover:border-primary' }) => (
    <button
      disabled={disabled}
      onClick={onClick}
      className={`flex min-h-[92px] flex-col items-center justify-center gap-1.5 rounded-2xl border-2 bg-surface p-3 text-center transition disabled:cursor-not-allowed disabled:opacity-40 ${tone}`}
    >
      <span className="text-primary">{icon}</span>
      <span className="text-sm font-black">{label}</span>
      {sub && <span className="text-[10px] text-muted">{sub}</span>}
    </button>
  );

  return (
    <div className="space-y-4">
      {/* Order picker */}
      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center gap-2">
          <Factory className="h-4 w-4 text-primary" />
          <h3 className="text-sm font-black text-ink">شاشة تنفيذ الإنتاج — اختر أمر التشغيل</h3>
        </div>
        {floorRows.length === 0 ? (
          <p className="p-4 text-center text-sm text-muted">لا توجد أوامر صادرة أو قيد التنفيذ على أرضية الإنتاج.</p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {floorRows.map((row) => (
              <button
                key={row.orderId}
                onClick={() => setSelectedId(row.orderId)}
                className={`rounded-xl border-2 px-3 py-2 text-start transition ${orderId === row.orderId ? 'border-primary bg-accent-soft' : 'border-line bg-surface hover:border-primary/50'}`}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-black">{row.orderNumber}</span>
                  {statusBadge(row.status)}
                </div>
                <div className="mt-0.5 text-[11px] text-muted">{row.productName} · {row.progressPercent}%</div>
              </button>
            ))}
          </div>
        )}
      </div>

      {orderId && !order && (
        <div className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-muted">
          {detailError || 'جارٍ تحميل الأمر…'}
        </div>
      )}

      {order && (
        <>
          {/* Active order header */}
          <div className="rounded-2xl border-2 border-primary/40 bg-accent-soft p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-lg font-black text-primary">{order.orderNumber}</span>
                  {statusBadge(order.status)}
                  {order.priority === 'URGENT' && <span className="rounded-full bg-danger-soft px-2 py-0.5 text-[10px] font-bold text-danger">عاجل</span>}
                </div>
                <p className="mt-1 text-sm font-bold text-ink">{order.productName} — {order.bomName}</p>
                <p className="text-xs text-muted">
                  الفرع: {order.branchName || '—'} · المخزن: {order.warehouseName || '—'}
                  {order.dueDate && <> · الاستحقاق: {order.dueDate}</>}
                </p>
              </div>
              <div className="text-end">
                <p className="text-2xl font-black text-ink">{Number(order.producedQty || 0)} <span className="text-sm font-bold text-muted">/ {order.quantity}</span></p>
                <p className="text-xs text-muted">المستهدف {order.quantity} — المُنتج {Number(order.producedQty || 0)}</p>
                <div className="mt-1 h-2 w-40 overflow-hidden rounded-full bg-surface-sunken">
                  <div className="h-full rounded-full bg-success" style={{ width: `${Math.min(100, progress)}%` }} />
                </div>
              </div>
            </div>
            {currentOp && (
              <div className="mt-3 rounded-xl border border-line bg-surface p-3">
                <p className="text-xs font-black text-muted">العملية الحالية: <span className="text-ink">#{currentOp.sequence} — {currentOp.operationName || currentOp.workCenterName || 'مركز عمل'}</span></p>
                <p className="mt-0.5 text-xs text-muted">
                  الحالة: {(OP_STATUS[currentOp.status] || {}).label || currentOp.status}
                  {' · '}المشغّل: {currentOp.operatorName || '—'}
                  {currentOp.startedAt && <> · بدأ: {new Date(currentOp.startedAt).toLocaleTimeString('ar')}</>}
                </p>
                {currentOp.qcPoints && (
                  <p className="mt-1 rounded-lg bg-warning-soft px-2 py-1 text-[11px] font-bold text-warning">
                    نقاط فحص مطلوبة: {currentOp.qcPoints}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Operations stepper */}
          {operations.length > 0 && (
            <div className="rounded-xl border border-line bg-surface p-3">
              <h4 className="mb-2 text-xs font-black text-ink">مراحل التشغيل</h4>
              <div className="flex flex-wrap gap-2">
                {operations.map((op: any) => {
                  const meta = OP_STATUS[op.status] || OP_STATUS.PENDING;
                  return (
                    <div key={op.id} className={`rounded-lg border px-2.5 py-1.5 text-xs ${op.status === 'IN_PROGRESS' ? 'border-warning bg-warning-soft' : 'border-line bg-surface-sunken'}`}>
                      <span className="font-black">#{op.sequence}</span> {op.operationName || op.workCenterName || ''}
                      {op.qcPoints && <span className="mr-1 rounded bg-warning-soft px-1 text-[9px] font-bold text-warning" title={op.qcPoints}>QC</span>}
                      <span className={`mr-1 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${meta.className}`}>{meta.label}</span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Execution buttons */}
          {canExecute && (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {order.status === 'RELEASED' && (
                <BigButton
                  icon={<Play className="h-7 w-7" />} label="بدء الأمر"
                  sub="تحرير للتشغيل"
                  onClick={() => run(() => service.startOrder(order.id, order.operationShiftId || undefined), 'بدأ أمر الإنتاج.')}
                  tone="border-success text-success hover:bg-success-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && currentOp?.status === 'PENDING' && (
                <BigButton
                  icon={<Play className="h-7 w-7" />} label="بدء العملية"
                  sub={`#${currentOp.sequence} ${currentOp.workCenterName || ''}`}
                  onClick={() => run(() => service.startOperation(currentOp.id), 'بدأت العملية.')}
                  tone="border-success text-success hover:bg-success-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && currentOp?.status === 'IN_PROGRESS' && (
                <BigButton
                  icon={<BadgeCheck className="h-7 w-7" />} label="إكمال العملية"
                  sub="تسجيل الدقائق الفعلية"
                  onClick={() => openModal({ kind: 'completeOp', order, operation: currentOp }, String(currentOp.plannedMinutes ?? 0))}
                  tone="border-primary text-primary hover:bg-accent-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && currentOp?.status === 'PENDING' && (
                <BigButton
                  icon={<ArrowRight className="h-7 w-7" />} label="تخطي العملية"
                  sub="غير مطلوبة لهذه الدفعة"
                  onClick={() => openModal({ kind: 'skipOp', order, operation: currentOp })}
                />
              )}
              {order.status === 'IN_PROGRESS' && (
                <BigButton
                  icon={<PauseCircle className="h-7 w-7" />} label="تسجيل توقف"
                  sub="سبب ومدة التوقف"
                  onClick={() => openModal({ kind: 'downtime', order, operation: currentOp || undefined })}
                  tone="border-warning text-warning hover:bg-warning-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && remaining > 0 && (
                <BigButton
                  icon={<PackageCheck className="h-7 w-7" />} label="تسجيل إنتاج"
                  sub={`المتبقي ${remaining}`}
                  onClick={() => openModal({ kind: 'produce', order }, String(remaining))}
                  tone="border-success text-success hover:bg-success-soft"
                />
              )}
              {order.status === 'IN_PROGRESS' && materials.some((m) => Number(m.plannedQty) - Number(m.consumedQty) > 0) && (
                <BigButton
                  icon={<PackageMinus className="h-7 w-7" />} label="استهلاك خامات"
                  sub="صرف من المخزن"
                  onClick={() => {
                    const first = materials.find((m) => Number(m.plannedQty) - Number(m.consumedQty) > 0);
                    openModal({ kind: 'consume', order, material: first }, String(Math.max(0, Number(first.plannedQty) - Number(first.consumedQty))));
                  }}
                />
              )}
              {canQuality && order.status === 'IN_PROGRESS' && (
                <>
                  <BigButton
                    icon={<ScanSearch className="h-7 w-7" />} label="طلب فحص جودة"
                    sub="فحص أثناء التشغيل"
                    onClick={() => openModal({ kind: 'qcRequest', order }, String(Number(order.producedQty || 0) || remaining))}
                  />
                  <BigButton
                    icon={<XCircle className="h-7 w-7" />} label="تسجيل هالك"
                    sub="يخصم من المخزون"
                    onClick={() => openModal({ kind: 'scrap', order }, '1')}
                    tone="border-danger text-danger hover:bg-danger-soft"
                  />
                  <BigButton
                    icon={<Recycle className="h-7 w-7" />} label="إعادة تشغيل"
                    sub="إنشاء أمر إعادة عمل"
                    onClick={() => openModal({ kind: 'rework', order }, '1')}
                    tone="border-warning text-warning hover:bg-warning-soft"
                  />
                </>
              )}
              {canMaint && order.status === 'IN_PROGRESS' && (
                <BigButton
                  icon={<Wrench className="h-7 w-7" />} label="طلب صيانة"
                  sub="للمعدات الحالية"
                  onClick={() => openModal({ kind: 'maintenance', order })}
                />
              )}
            </div>
          )}

          {/* Operator assignment */}
          {order.status === 'IN_PROGRESS' && currentOp && (
            <div className="rounded-xl border border-line bg-surface p-3">
              <div className="flex flex-wrap items-center gap-2">
                <UserCog className="h-4 w-4 text-muted" />
                <span className="text-xs font-black text-ink">تعيين مشغّل العملية #{currentOp.sequence}:</span>
                <select
                  className="rounded-lg border border-line bg-surface px-2 py-1 text-xs"
                  value={operatorId || currentOp.operatorId || ''}
                  onChange={(e) => {
                    const value = e.target.value;
                    setOperatorId(value);
                    run(() => service.setOperationOperator(currentOp.id, value || null), 'تم تعيين المشغّل.');
                  }}
                >
                  <option value="">— بدون —</option>
                  {(data.employees || []).map((emp: any) => (
                    <option key={emp.id} value={emp.id}>{emp.name || emp.fullName || emp.id}</option>
                  ))}
                </select>
                {currentOp.operatorName && <span className="text-[11px] text-muted">الحالي: {currentOp.operatorName}</span>}
              </div>
            </div>
          )}

          {/* Materials consumption */}
          <div className="rounded-xl border border-line bg-surface p-3">
            <div className="mb-2 flex items-center gap-2">
              <ClipboardList className="h-4 w-4 text-muted" />
              <h4 className="text-sm font-black text-ink">استهلاك الخامات</h4>
            </div>
            {materials.length === 0 ? (
              <p className="text-xs text-muted">لا توجد خامات معرفة على الأمر.</p>
            ) : (
              <DataTable
                ariaLabel="خامات أمر الإنتاج"
                rows={materials}
                rowKey={(row) => row.id}
                dense
                columns={[
                  { key: 'product', header: 'الخامة', render: (row) => row.productName || row.productId },
                  { key: 'planned', header: 'المخطط', render: (row) => row.plannedQty },
                  { key: 'consumed', header: 'المصروف', render: (row) => row.consumedQty },
                  { key: 'remaining', header: 'المتبقي', render: (row) => Math.max(0, Number(row.plannedQty) - Number(row.consumedQty)) },
                  { key: 'status', header: 'الحالة', render: (row) => MAT_STATUS[row.status] || row.status },
                  {
                    key: 'action', header: 'إجراء',
                    render: (row) => canExecute && ['RELEASED', 'IN_PROGRESS'].includes(order.status) && Number(row.plannedQty) - Number(row.consumedQty) > 0 && (
                      <button
                        className="rounded bg-accent-soft px-2 py-1 text-xs font-bold text-primary"
                        onClick={() => openModal({ kind: 'consume', order, material: row }, String(Math.max(0, Number(row.plannedQty) - Number(row.consumedQty))))}
                      >
                        صرف
                      </button>
                    ),
                  },
                ]}
              />
            )}
          </div>

          {order.notes && (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-surface-sunken p-3 text-xs text-ink-secondary">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
              <span><b>ملاحظات الأمر:</b> {order.notes}</span>
            </div>
          )}
        </>
      )}

      {/* Action modal */}
      <Modal
        open={!!modal}
        onClose={() => !busy && setModal(null)}
        title={meta?.title || ''}
        description={order ? `${order.orderNumber} — ${order.productName}` : ''}
        size="sm"
        busy={busy}
        footer={
          <>
            <button disabled={busy} onClick={() => setModal(null)} className="rounded-lg px-3 py-1.5 text-sm text-ink-secondary">إلغاء</button>
            <button disabled={busy} onClick={submitModal} className="rounded-lg bg-primary px-4 py-1.5 text-sm font-bold text-white">تأكيد</button>
          </>
        }
      >
        <div className="space-y-3">
          {modalNeedsQty && (
            <label className="block text-xs font-bold text-ink-secondary">
              {meta?.qtyLabel || 'الكمية'}
              <input
                type="number" min="0" step="any" value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
              />
            </label>
          )}
          {meta?.defect && (
            <label className="block text-xs font-bold text-ink-secondary">
              كود العيب (اختياري)
              <select value={defectId} onChange={(e) => setDefectId(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm">
                <option value="">— بدون كود عيب —</option>
                {(data.defectCodes || []).map((code: any) => (
                  <option key={code.id} value={code.id}>{code.code} — {code.name}</option>
                ))}
              </select>
            </label>
          )}
          {meta?.reason && !meta?.defect && (
            <label className="block text-xs font-bold text-ink-secondary">
              {modal?.kind === 'maintenance' ? 'وصف العطل / الطلب' : 'السبب'}
              <input
                type="text" value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm"
                placeholder={modal?.kind === 'maintenance' ? 'اكتب وصف العطل' : 'اكتب السبب'}
              />
            </label>
          )}
          {meta?.defect && (
            <label className="block text-xs font-bold text-ink-secondary">
              ملاحظات
              <input type="text" value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 w-full rounded-lg border border-line bg-surface px-3 py-2 text-sm" />
            </label>
          )}
          {modal?.kind === 'maintenance' && (
            <p className="rounded-lg bg-surface-sunken p-2 text-[11px] text-muted">
              سيتم إنشاء طلب صيانة تصحيحي{currentOp ? ` على ${currentOp.workCenterName || 'مركز العمل الحالي'}` : ''}.
            </p>
          )}
        </div>
      </Modal>
    </div>
  );
};
