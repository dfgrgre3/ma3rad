import React, { useMemo, useState } from 'react';
import { PackageCheck } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { isSourceFresh } from '../manufacturingShared';

export const ReceiptsTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, loadState }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const [open, setOpen] = useState(false);
  const [orderId, setOrderId] = useState('');
  const [goodQty, setGoodQty] = useState('');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [reworkQty, setReworkQty] = useState('0');
  const [notes, setNotes] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [receiptKey, setReceiptKey] = useState('');
  const [serialText, setSerialText] = useState('');
  const [certificateRef, setCertificateRef] = useState('');
  const [busy, setBusy] = useState(false);
  const canReverse = canManage || can('manufacturing.orders.approve');
  const canOverride = canManage || can('manufacturing.orders.approve');
  const [overrideReason, setOverrideReason] = useState('');

  const warehouseOptions = useMemo(
    () => (data.warehouses || []).map((w: any) => ({ id: String(w.id), name: String(w.name ?? w.id) })),
    [data.warehouses],
  );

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
    setWarehouseId('');
    setReceiptKey(`rcpt:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`);
    setSerialText('');
    setCertificateRef('');
    setOverrideReason('');
    setOpen(true);
  };

  const selectOrder = (id: string) => {
    setOrderId(id);
    setGoodQty('');
  };

  const totalProduced = (Number(goodQty) || 0) + (Number(rejectedQty) || 0) + (Number(reworkQty) || 0);
  const overBy = selectedOrder ? Math.round((totalProduced - remaining) * 1e6) / 1e6 : 0;
  const overLimit = Boolean(selectedOrder) && overBy > 1e-6;
  const maxOverflow = selectedOrder ? Math.max(0, Math.round(Number(selectedOrder.quantity) * 0.05 * 1e6) / 1e6) : 0;
  const qtyError = overLimit && (!canOverride || overBy > maxOverflow + 1e-6)
    ? `إجمالي الكمية المنتجة (${totalProduced}) يتجاوز المتبقي (${remaining})${canOverride ? ` — الحد الأقصى للتجاوز المعتمد ${maxOverflow}` : ' — التجاوز يتطلب صلاحية اعتماد'}.`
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
      if (!canOverride) { toast.error(qtyError || 'الكمية تتجاوز المتبقي من الأمر.'); return; }
      if (!overrideReason.trim()) { toast.error('اكتب مبرر تجاوز الكمية المعتمد.'); return; }
      if (good + rejected + rework - remaining > maxOverflow + 1e-6) { toast.error(qtyError || 'التجاوز أكبر من الحد المسموح.'); return; }
    }
    setBusy(true);
    try {
      await service.completeOrder(selectedOrder.id, good, {
        rejectedQuantity: rejected || undefined,
        reworkQuantity: rework || undefined,
        notes: notes || undefined,
        warehouseId: warehouseId || undefined,
        idempotencyKey: receiptKey || undefined,
        serialNumbers: serialText.split(/[,\n]/).map((s) => s.trim()).filter(Boolean),
        certificateRef: certificateRef.trim() || undefined,
        overrideReason: overrideReason.trim() || undefined,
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

  /* ----- تقرير المستلم/غير المستلم ومطابقة المشغل مع المخزن ----- */
  const receiptReport = useMemo(() => (data.orders || [])
    .filter((order: any) => ['IN_PROGRESS', 'COMPLETED'].includes(order.status))
    .map((order: any) => {
      const orderReceipts = (data.receipts || []).filter((row: any) => row.orderId === order.id);
      const receivedGood = orderReceipts.reduce((sum: number, row: any) => sum + Number(row.quantity || 0), 0);
      const held = orderReceipts.reduce((sum: number, row: any) => sum + Number(row.qcHeldQty || 0), 0);
      const produced = Number(order.producedQty || 0);
      const ordered = Number(order.quantity || 0);
      return {
        orderId: order.id, orderNumber: order.orderNumber, productName: order.productName, status: order.status,
        ordered, produced, receivedGood, held,
        notReceived: Math.max(0, ordered - receivedGood),
        difference: Math.round((produced - (receivedGood + held)) * 1e6) / 1e6,
      };
    }), [data.orders, data.receipts]);

  const printLabel = (row: any) => {
    try {
      const win = window.open('', '_blank');
      if (!win) throw new Error('المتصفح منع فتح نافذة الملصق.');
      const esc = (v: unknown) => String(v ?? '').replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));
      win.document.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><title>ملصق ${esc(row.batchNumber)}</title>
<style>body{font-family:Tahoma;padding:12px}.label{width:320px;border:2px solid #222;padding:10px}.t{font-size:14px;font-weight:bold}.m{font-size:11px;margin-top:3px}.code{font-family:monospace;font-size:13px;letter-spacing:2px;margin-top:8px;border-top:1px dashed #555;padding-top:6px}</style></head>
<body onload="window.print()"><div class="label">
<div class="t">${esc(row.productName)}</div>
<div class="m">أمر التشغيل: ${esc(row.orderNumber)}</div>
<div class="m">الكمية: ${esc(row.quantity)} · مخزن: ${esc(row.warehouseName || '—')}</div>
<div class="m">الفحص: ${row.qcHeldQty > 0 ? `محجوز جودة ${esc(row.qcHeldQty)}` : 'مقبول'}</div>
<div class="m">التاريخ: ${esc(row.productionDate || row.receivedDate || '')}</div>
<div class="code">${esc(row.batchNumber)}</div>
</div></body></html>`);
      win.document.close();
    } catch (e: any) { toast.error(e?.message || 'تعذر طباعة الملصق.'); }
  };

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
              disabled={eligibleOrders.length === 0 || Boolean(loadState && (!isSourceFresh(loadState, 'orders') || !isSourceFresh(loadState, 'warehouses')))}
              onClick={openForm}
              title={eligibleOrders.length === 0 ? 'لا توجد أوامر قيد التنفيذ بكمية متبقية' : ''}
            >
              تسجيل استلام إنتاج
            </button>
          )}
        </div>
        <SourceGate loadState={loadState} sources={['receipts', 'orders', 'warehouses']} compact>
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
            {
              key: 'label', header: 'ملصق',
              render: (row) => (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={() => printLabel(row)} className="rounded bg-surface-sunken px-2 py-1 text-[10px] font-bold text-ink-secondary hover:bg-accent-soft hover:text-primary">
                    طباعة العبوة
                  </button>
                  {canReverse && row.quantity > 0 && (
                    <button type="button"
                      onClick={async () => {
                        const reason = window.prompt(`سبب عكس الاستلام ${row.batchNumber}؟ (سند عكسي)`)?.trim();
                        if (!reason) return;
                        try {
                          await service.reverseProductionReceipt(row.batchId, reason);
                          toast.success('تم عكس الاستلام وإنشاء السند العكسي.');
                          reload();
                        } catch (error: any) { toast.error(error?.message || 'تعذر عكس الاستلام.'); }
                      }}
                      className="rounded bg-danger-soft px-2 py-1 text-[10px] font-bold text-danger hover:bg-danger-border">
                      عكس
                    </button>
                  )}
                </div>
              ),
            },
            { key: 'status', header: 'حالة الأمر', render: (row) => statusBadge(row.orderStatus) },
          ]}
          emptyTitle="لا توجد تشغيلات مستلمة بعد — سجّل أول استلام إنتاج."
        />
        </SourceGate>
      </div>

      <div className="grid gap-3 xl:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">تقرير الإنتاج المستلم وغير المستلم</h3>
          <DataTable
            ariaLabel="تقرير الإنتاج المستلم وغير المستلم"
            rows={receiptReport}
            rowKey={(row) => row.orderId}
            dense
            columns={[
              { key: 'order', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'product', header: 'المنتج', render: (row) => row.productName },
              { key: 'ordered', header: 'مطلوب', render: (row) => row.ordered.toLocaleString() },
              { key: 'received', header: 'مستلم', render: (row) => <span className="font-bold text-success">{row.receivedGood.toLocaleString()}</span> },
              { key: 'held', header: 'محجوز جودة', render: (row) => row.held > 0 ? <span className="font-bold text-warning">{row.held.toLocaleString()}</span> : '—' },
              { key: 'notReceived', header: 'غير مستلم', render: (row) => <span className={row.notReceived > 0 ? 'font-bold text-warning' : 'text-success'}>{row.notReceived.toLocaleString()}</span> },
              { key: 'status', header: 'الأمر', render: (row) => statusBadge(row.status) },
            ]}
            emptyTitle="لا توجد أوامر قيد التنفيذ أو مكتملة."
          />
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">مطابقة تقرير المشغل مع الاستلام المخزني</h3>
          <DataTable
            ariaLabel="مطابقة تقرير المشغل مع الاستلام المخزني"
            rows={receiptReport}
            rowKey={(row) => row.orderId}
            dense
            columns={[
              { key: 'order', header: 'الأمر', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
              { key: 'produced', header: 'تقرير المشغل', render: (row) => row.produced.toLocaleString() },
              { key: 'warehouse', header: 'مستلم مخزنيًا', render: (row) => (row.receivedGood + row.held).toLocaleString() },
              {
                key: 'diff', header: 'الفرق',
                render: (row) => (
                  <span className={Math.abs(row.difference) > 0.001 ? 'font-bold text-danger' : 'font-bold text-success'}>
                    {row.difference > 0 ? '+' : ''}{row.difference.toLocaleString()}
                  </span>
                ),
              },
              {
                key: 'verdict', header: 'التقييم',
                render: (row) => Math.abs(row.difference) > 0.001
                  ? <span className="text-[10px] font-bold text-danger">يتطلب مراجعة</span>
                  : <span className="text-[10px] font-bold text-success">مطابق</span>,
              },
            ]}
            emptyTitle="لا توجد بيانات للمطابقة."
          />
          <p className="mt-1 text-[10px] text-muted">الفرق = ما أبلغ عنه المشغل (منتَج) − ما استُلم مخزنيًا (سليم + محجوز جودة). أي فرق غير صفري يحتاج مراجعة قبل إغلاق الأمر.</p>
        </div>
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
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-secondary">المخزن المستلم</span>
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm">
              <option value="">مخزن أمر الإنتاج الافتراضي</option>
              {warehouseOptions.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </label>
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
          {overLimit && !qtyError && (
            <label className="block rounded-lg border border-warning-border bg-warning-soft p-2">
              <span className="mb-1 block text-[11px] font-bold text-warning">تجاوز الكمية المتبقية ({overBy}) بموجب اعتماد — المبرر إلزامي</span>
              <input value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="سبب التجاوز (عينة إضافية، تصحيح جرد…)" />
            </label>
          )}
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-secondary">الأرقام المسلسلة (للمنتجات التي تتطلبها — سطر أو فاصلة لكل قطعة)</span>
            <textarea rows={2} value={serialText} onChange={(e) => setSerialText(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="SN-0001, SN-0002" dir="ltr" />
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-bold text-ink-secondary">مرجع شهادة الجودة (تُربط بالدفعة)</span>
            <input value={certificateRef} onChange={(e) => setCertificateRef(e.target.value)} className="w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="QC-CERT-..." />
          </label>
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
