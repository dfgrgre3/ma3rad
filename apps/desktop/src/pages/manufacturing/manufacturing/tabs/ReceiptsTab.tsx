import React, { useMemo, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';

export const ReceiptsTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const [open, setOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [goodQty, setGoodQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [reworkQty, setReworkQty] = useState('0');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);

  const eligibleOrders = useMemo(
    () => (data.orders || []).filter((o: any) => o.status === 'IN_PROGRESS' && Number(o.quantity) - Number(o.producedQty || 0) > 0),
    [data.orders]
  );

  const selectedOrder = eligibleOrders.find((o: any) => o.id === orderId) || null;
  const remaining = selectedOrder ? Number(selectedOrder.quantity) - Number(selectedOrder.producedQty || 0) : 0;

  const openForm = () => {
    setOrderId(eligibleOrders[0]?.id || '');
    setGoodQty('');
    setRejectedQty('0');
    setReworkQty('0');
    setNotes('');
    setOpen(true);
  };

  const selectOrder = (id: string) => {
    setOrderId(id);
    setGoodQty('');
  };

  const totalProduced = (Number(goodQty) || 0) + (Number(rejectedQty) || 0) + (Number(reworkQty) || 0);
  const qtyError = selectedOrder && totalProduced > remaining + 1e-6
    ? `إجمالي الكمية المنتجة (${totalProduced}) يتجاوز المتبقي (${remaining}).`
    : null;

  const submit = async () => {
    if (!selectedOrder || busy) return;
    const good = goodQty === '' ? remaining - (Number(rejectedQty) || 0) - (Number(reworkQty) || 0) : Number(goodQty);
    if (!Number.isFinite(good) || good < 0) {
      toast.error('كمية الإنتاج السليمة يجب أن تكون رقماً غير سالب.');
      return;
    }
    const rejected = Number(rejectedQty) || 0;
    const rework = Number(reworkQty) || 0;
    if (good + rejected + rework <= 0) {
      toast.error('أدخل كمية منتجة واحدة على الأقل.');
      return;
    }
    if (good + rejected + rework > remaining + 1e-6) {
      toast.error(qtyError || 'الكمية تتجاوز المتبقي من الأمر.');
      return;
    }
    setBusy(true);
    try {
      await service.completeOrder(selectedOrder.id, good, {
        rejectedQuantity: rejected || undefined,
        reworkQuantity: rework || undefined,
        notes: notes || undefined,
      });
      toast.success('تم تسجيل استلام الإنتاج.');
      setOpen(false);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل الاستلام.');
    } finally {
      setBusy(false);
    }
  };

  const totals = useMemo(() => (data.receipts || []).reduce((acc, row) => ({
    batches: acc.batches + 1,
    qty: acc.qty + row.quantity,
    held: acc.held + row.qcHeldQty,
  }), { batches: 0, qty: 0, held: 0 }), [data.receipts]);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">تشغيلات مستلمة</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.batches}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">إجمالي الكمية</p>
          <p className="mt-1 text-2xl font-black text-ink">{totals.qty.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">تحت فحص الجودة</p>
          <p className={`mt-1 text-2xl font-black ${totals.held > 0 ? 'text-warning' : 'text-success'}`}>{totals.held.toLocaleString()}</p>
        </div>
        <div className="rounded-xl border border-line bg-surface p-4">
          <p className="text-xs font-bold text-muted">أوامر جاهزة للاستلام</p>
          <p className="mt-1 text-2xl font-black text-primary">{eligibleOrders.length}</p>
        </div>
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-2 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-success" />
            <h3 className="text-sm font-black text-ink">سجل استلام الإنتاج التام</h3>
          </div>
          {canExecute && (
            <button
              className="rounded-lg bg-success px-3 py-1.5 text-xs font-bold text-white disabled:opacity-50"
              disabled={eligibleOrders.length === 0}
              onClick={openForm}
              title={eligibleOrders.length === 0 ? 'لا توجد أوامر قيد التنفيذ بكمية متبقية' : ''}
            >
              تسجيل استلام إنتاج
            </button>
          )}
        </div>
        <DataTable
          ariaLabel="سجل استلام الإنتاج"
          rows={data.receipts || []}
          rowKey={(row) => row.batchId}
          dense
          columns={[
            { key: 'batch', header: 'رقم التشغيلة', render: (row) => <span className="font-mono text-xs font-bold">{row.batchNumber}</span> },
            { key: 'product', header: 'المنتج', render: (row) => row.productName },
            { key: 'order', header: 'أمر التشغيل', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'qty', header: 'الكمية', render: (row) => row.quantity.toLocaleString() },
            { key: 'remaining', header: 'المتبقي بالتشغيلة', render: (row) => row.quantityRemaining.toLocaleString() },
            { key: 'warehouse', header: 'موقع التخزين', render: (row) => row.warehouseName || '—' },
            { key: 'date', header: 'تاريخ الإنتاج', render: (row) => row.productionDate || '—' },
            {
              key: 'qc', header: 'فحص الجودة',
              render: (row) => row.qcHeldQty > 0
                ? <span className="rounded-full bg-warning-soft px-2 py-0.5 text-[10px] font-bold text-warning">محجوز {row.qcHeldQty.toLocaleString()}</span>
                : <span className="rounded-full bg-success-soft px-2 py-0.5 text-[10px] font-bold text-success">مقبول</span>,
            },
            { key: 'status', header: 'حالة الأمر', render: (row) => statusBadge(row.orderStatus) },
          ]}
          emptyTitle="لا توجد تشغيلات مستلمة بعد — سجّل أول استلام إنتاج."
        />
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="تسجيل استلام إنتاج تام">
        <div className="space-y-3">
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-secondary">أمر التشغيل</span>
            <select value={orderId} onChange={(e) => selectOrder(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm">
              {eligibleOrders.map((o: any) => (
                <option key={o.id} value={o.id}>
                  {o.orderNumber} — {o.productName} (متبقٍ {Number(o.quantity) - Number(o.producedQty || 0)})
                </option>
              ))}
            </select>
          </label>
          {selectedOrder && (
            <div className="rounded-lg bg-surface-sunken/60 p-2.5 text-[11px] text-ink-secondary">
              المنتج: <b>{selectedOrder.productName}</b> · الكمية المطلوبة: {selectedOrder.quantity} · المنتج حتى الآن: {Number(selectedOrder.producedQty || 0)} · المتبقي: <b>{remaining}</b>
              {selectedOrder.operationShiftId && <span className="mr-2">· وردية: مربوطة</span>}
            </div>
          )}
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">الكمية السليمة</span>
              <input type="number" min="0" step="any" value={goodQty} onChange={(e) => setGoodQty(e.target.value)} placeholder={String(remaining)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">الكمية المرفوضة</span>
              <input type="number" min="0" step="any" value={rejectedQty} onChange={(e) => setRejectedQty(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">إعادة تشغيل</span>
              <input type="number" min="0" step="any" value={reworkQty} onChange={(e) => setReworkQty(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
          </div>
          {qtyError && <p className="text-[11px] font-bold text-danger">{qtyError}</p>}
          <p className="text-[10px] text-muted">
            السليم يدخل المخزون (أو حجر الجودة إن كانت الوصفة تتطلب فحصاً نهائياً). المرفوض يُسجل كهالك بخسارة تكلفة المواد، والمعاد تشغيله ينشئ أمر إعادة عمل مرتبطاً.
          </p>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-secondary">ملاحظات</span>
            <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
          </label>
          <div className="flex justify-end gap-2 pt-1">
            <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setOpen(false)}>إلغاء</button>
            <button className="rounded-lg bg-success px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy || !!qtyError} onClick={submit}>
              تأكيد الاستلام
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
};
