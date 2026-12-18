import React, { useMemo, useState } from 'react';
import { PackageMinus, PackagePlus, Search } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { isSourceFresh } from '../manufacturingShared';

const MAT_STATUS: Record<string, string> = {
  PLANNED: 'مخططة', RESERVED: 'محجوزة', ISSUED: 'مصروفة جزئياً', CONSUMED: 'مصروفة', SHORTAGE: 'ناقص',
};

interface ConsumeState {
  materialId: string;
  label: string;
  maxQty: number;
  operations: Array<{ id: string; name: string; workCenterId: string; workCenterName: string }>;
}

interface ReturnState extends ConsumeState {
  notes: string;
}

const EMPTY_CONSUME_EXTRA = {
  operationId: '', warehouseId: '', locationId: '', lotRef: '', serialRef: '',
  barcode: '', expiryDate: '', overrideReason: '',
};

export const ConsumptionTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, loadState }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const canOverride = canManage || can('manufacturing.orders.approve');
  const [search, setSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState('');
  const [consume, setConsume] = useState<ConsumeState | null>(null);
  const [consumeQty, setConsumeQty] = useState('');
  const [consumeExtra, setConsumeExtra] = useState({ ...EMPTY_CONSUME_EXTRA });
  const [ret, setRet] = useState<ReturnState | null>(null);
  const [retQty, setRetQty] = useState('');
  const [retExtra, setRetExtra] = useState({ warehouseId: '', locationId: '', lotRef: '' });
  const [loss, setLoss] = useState<{ materialId: string; label: string; maxQty: number } | null>(null);
  const [lossForm, setLossForm] = useState({ kind: 'DAMAGE', quantity: '', notes: '' });
  const [busy, setBusy] = useState(false);

  const warehouseOptions = useMemo(
    () => (data.warehouses || []).map((w: any) => ({ id: String(w.id), name: String(w.name ?? w.id) })),
    [data.warehouses],
  );

  // Flatten every material line of non-cancelled orders into one register.
  const rows = useMemo(() => {
    const list: any[] = [];
    for (const order of data.orders || []) {
      if (order.status === 'CANCELLED') continue;
      if (orderFilter && order.id !== orderFilter) continue;
      const produced = Number(order.producedQty || 0);
      const ordered = Number(order.quantity || 0);
      const producedShare = ordered > 0 ? Math.min(1, produced / ordered) : 0;
      for (const material of order.materials || []) {
        const name = material.productName || material.productId || '';
        if (search && !name.includes(search) && !(order.orderNumber || '').includes(search)) continue;
        const planned = Number(material.plannedQty || 0);
        const consumed = Number(material.consumedQty || 0);
        const returned = Number(material.returnedQty || 0);
        const netConsumed = Math.round((consumed - returned) * 1e6) / 1e6;
        const reserved = Number(material.reservedQty || 0);
        const expected = Math.round(planned * producedShare * 1e6) / 1e6;
        list.push({
          materialId: material.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          orderStatus: order.status,
          productName: order.productName,
          materialName: name,
          planned,
          reserved,
          consumed,
          returned,
          netConsumed,
          remaining: Math.round((planned - netConsumed) * 1e6) / 1e6,
          expected,
          variance: Math.round((netConsumed - expected) * 1e6) / 1e6,
          status: material.status,
          canIssue: canExecute && ['RELEASED', 'IN_PROGRESS'].includes(order.status) && (planned - netConsumed) > 0 && material.status !== 'CONSUMED',
          canReturn: canExecute && (order.status as string) !== 'CANCELLED' && netConsumed > 0,
        });
      }
    }
    return list;
  }, [data.orders, orderFilter, search, canExecute]);

  const totals = useMemo(() => rows.reduce((acc, row) => ({
    planned: acc.planned + row.planned,
    reserved: acc.reserved + row.reserved,
    consumed: acc.consumed + row.netConsumed,
    returned: acc.returned + row.returned,
    remaining: acc.remaining + row.remaining,
    variance: acc.variance + row.variance,
  }), { planned: 0, reserved: 0, consumed: 0, returned: 0, remaining: 0, variance: 0 }), [rows]);

  const openConsume = (row: any) => {
    const order = (data.orders || []).find((o: any) => o.id === row.orderId);
    const operations = (order?.operations || []).map((op: any) => ({
      id: op.id, name: op.operationName || `عملية #${Number(op.sequence) + 1}`,
      workCenterId: op.workCenterId, workCenterName: op.workCenterName || op.workCenterId,
    }));
    setConsume({ materialId: row.materialId, label: row.materialName, maxQty: row.remaining, operations });
    setConsumeQty(String(Math.max(0, row.remaining)));
    setConsumeExtra({ ...EMPTY_CONSUME_EXTRA });
  };

  const submitConsume = async () => {
    if (!consume || busy) return;
    const qty = Number(consumeQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error('أدخل كمية صحيحة أكبر من صفر.');
      return;
    }
    if (qty > consume.maxQty && !consumeExtra.overrideReason.trim()) {
      toast.error(`الكمية تتجاوز المتبقي (${consume.maxQty}) — أدخل مبرر التجاوز أو اعتمادًا.`);
      return;
    }
    setBusy(true);
    try {
      const op = consume.operations.find((o) => o.id === consumeExtra.operationId);
      await service.consumeMaterial(consume.materialId, qty, {
        operationId: consumeExtra.operationId || undefined,
        workCenterId: op?.workCenterId || undefined,
        warehouseId: consumeExtra.warehouseId || undefined,
        locationId: consumeExtra.locationId || undefined,
        lotRef: consumeExtra.lotRef || undefined,
        serialRef: consumeExtra.serialRef || undefined,
        barcode: consumeExtra.barcode || undefined,
        expiryDate: consumeExtra.expiryDate || undefined,
        overrideReason: consumeExtra.overrideReason || undefined,
      });
      toast.success('تم تسجيل صرف المواد وتوثيقه.');
      setConsume(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل الصرف.');
    } finally {
      setBusy(false);
    }
  };

  const openReturn = (row: any) => {
    setRet({ materialId: row.materialId, label: row.materialName, maxQty: row.netConsumed, notes: '', operations: [] });
    setRetQty(String(Math.max(0, row.netConsumed)));
    setRetExtra({ warehouseId: '', locationId: '', lotRef: '' });
  };

  const submitReturn = async () => {
    if (!ret || busy) return;
    const qty = Number(retQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error('أدخل كمية صحيحة أكبر من صفر.');
      return;
    }
    setBusy(true);
    try {
      await service.returnMaterial(ret.materialId, qty, ret.notes || undefined, {
        warehouseId: retExtra.warehouseId || undefined,
        locationId: retExtra.locationId || undefined,
        lotRef: retExtra.lotRef || undefined,
      });
      toast.success('تم تسجيل مرتجع الخامة للمخزن.');
      setRet(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل المرتجع.');
    } finally {
      setBusy(false);
    }
  };

  const submitLoss = async () => {
    if (!loss || busy) return;
    const qty = Number(lossForm.quantity);
    if (!Number.isFinite(qty) || qty <= 0) { toast.error('أدخل كمية صحيحة للتلف/الفقد.'); return; }
    if (!lossForm.notes.trim()) { toast.error('توثيق السبب مطلوب.'); return; }
    setBusy(true);
    try {
      await service.recordMaterialLoss(loss.materialId, qty, lossForm.kind as 'DAMAGE' | 'LOSS', lossForm.notes.trim());
      toast.success(lossForm.kind === 'DAMAGE' ? 'تم تسجيل الخامة التالفة.' : 'تم تسجيل الخامة الفاقدة.');
      setLoss(null);
      setLossForm({ kind: 'DAMAGE', quantity: '', notes: '' });
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر التسجيل.');
    } finally {
      setBusy(false);
    }
  };

  const runBackflush = async () => {
    if (!orderFilter || busy) return;
    setBusy(true);
    try {
      const result = await service.backflushOrderMaterials(orderFilter);
      toast.success(`Backflush: صرف ${result.issued} بندًا، وتجاوز ${result.skipped}.`);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تنفيذ Backflush.');
    } finally {
      setBusy(false);
    }
  };

  /* ----- تقرير انحراف المواد لكل أمر ولكل منتج ----- */
  const byOrder = useMemo(() => {
    const map = new Map<string, { key: string; label: string; planned: number; consumed: number; expected: number; variance: number }>();
    for (const row of rows) {
      if (!map.has(row.orderId)) map.set(row.orderId, { key: row.orderId, label: `${row.orderNumber} · ${row.productName}`, planned: 0, consumed: 0, expected: 0, variance: 0 });
      const entry = map.get(row.orderId)!;
      entry.planned += row.planned; entry.consumed += row.netConsumed; entry.expected += row.expected; entry.variance += row.variance;
    }
    return [...map.values()].map((entry) => ({ ...entry, variancePercent: entry.expected > 0 ? Math.round((entry.variance / entry.expected) * 10000) / 100 : null }));
  }, [rows]);

  const byProduct = useMemo(() => {
    const map = new Map<string, { key: string; label: string; planned: number; consumed: number; expected: number; variance: number }>();
    for (const row of rows) {
      const key = String(row.productName || '—');
      if (!map.has(key)) map.set(key, { key, label: key, planned: 0, consumed: 0, expected: 0, variance: 0 });
      const entry = map.get(key)!;
      entry.planned += row.planned; entry.consumed += row.netConsumed; entry.expected += row.expected; entry.variance += row.variance;
    }
    return [...map.values()].map((entry) => ({ ...entry, variancePercent: entry.expected > 0 ? Math.round((entry.variance / entry.expected) * 10000) / 100 : null }));
  }, [rows]);

  const activeOrders = useMemo(
    () => (data.orders || []).filter((o: any) => ['RELEASED', 'IN_PROGRESS'].includes(o.status)),
    [data.orders]
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
        {[
          { label: 'المطلوب حسب BOM', value: totals.planned },
          { label: 'المحجوز', value: totals.reserved },
          { label: 'الصافي المستهلك', value: totals.consumed },
          { label: 'المرتجع للمخزن', value: totals.returned },
          { label: 'المتبقي', value: totals.remaining },
          { label: 'إجمالي الفرق', value: totals.variance, warn: totals.variance > 0.001 },
        ].map((kpi) => (
          <div key={kpi.label} className="rounded-xl border border-line bg-surface p-4">
            <p className="text-xs font-bold text-muted">{kpi.label}</p>
            <p className={`mt-1 text-xl font-black ${kpi.warn ? 'text-danger' : 'text-ink'}`}>{Number(kpi.value).toLocaleString()}</p>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-line bg-surface p-3">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-black text-ink">سجل استهلاك الخامات</h3>
          <div className="relative mr-auto">
            <Search className="absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="بحث بمادة أو رقم أمر…"
              className="w-56 rounded-lg border border-line py-1.5 pl-3 pr-8 text-xs"
            />
          </div>
          <select value={orderFilter} onChange={(e) => setOrderFilter(e.target.value)} className="rounded-lg border border-line px-2 py-1.5 text-xs">
            <option value="">كل الأوامر</option>
            {activeOrders.map((o: any) => <option key={o.id} value={o.id}>{o.orderNumber} — {o.productName}</option>)}
          </select>
          {orderFilter && (
            <button type="button" disabled={busy || !canExecute || Boolean(loadState && !isSourceFresh(loadState, 'orders'))} onClick={runBackflush}
              className="rounded-lg bg-surface-sunken px-2 py-1.5 text-[11px] font-bold text-ink-secondary disabled:opacity-50"
              title="صرف المواد المتبقية المتوقعة حسب نسبة الإنتاج المنجزة">
              Backflush للأمر
            </button>
          )}
        </div>
        <SourceGate loadState={loadState} sources={['orders', 'warehouses']} compact>
        <DataTable
          ariaLabel="استهلاك الخامات"
          rows={rows}
          rowKey={(row) => row.materialId}
          dense
          columns={[
            { key: 'order', header: 'أمر الإنتاج', render: (row) => <span className="font-mono text-xs">{row.orderNumber}</span> },
            { key: 'product', header: 'المنتج النهائي', render: (row) => <span className="text-[11px] text-muted">{row.productName}</span> },
            { key: 'material', header: 'الخامة', render: (row) => row.materialName },
            { key: 'planned', header: 'مطلوب BOM', render: (row) => row.planned.toLocaleString() },
            { key: 'reserved', header: 'محجوز', render: (row) => row.reserved.toLocaleString() },
            { key: 'consumed', header: 'مصروف فعلياً', render: (row) => row.consumed.toLocaleString() },
            {
              key: 'returned', header: 'مرتجع',
              render: (row) => row.returned > 0 ? <span className="text-xs font-bold text-info">{row.returned.toLocaleString()}</span> : '—',
            },
            { key: 'net', header: 'الصافي', render: (row) => row.netConsumed.toLocaleString() },
            { key: 'remaining', header: 'المتبقي', render: (row) => <span className={row.remaining > 0 ? 'font-bold text-warning' : ''}>{row.remaining.toLocaleString()}</span> },
            { key: 'expected', header: 'المتوقع', render: (row) => row.expected.toLocaleString() },
            {
              key: 'variance', header: 'الفرق',
              render: (row) => (
                <span className={`text-xs font-bold ${Math.abs(row.variance) > 0.001 ? 'text-danger' : 'text-muted'}`}>
                  {row.variance > 0 ? '+' : ''}{row.variance.toLocaleString()}
                </span>
              ),
            },
            { key: 'status', header: 'الحالة', render: (row) => <span className="rounded-full bg-surface-sunken px-2 py-0.5 text-[10px] font-bold text-ink-secondary">{MAT_STATUS[row.status] || row.status}</span> },
            { key: 'orderStatus', header: 'الأمر', render: (row) => statusBadge(row.orderStatus) },
            {
              key: 'action', header: 'إجراء',
              render: (row) => (
                <div className="flex items-center gap-1">
                  {row.canIssue && (
                    <button className="flex items-center gap-1 rounded bg-accent-soft px-2 py-1 text-[11px] font-bold text-primary" onClick={() => openConsume(row)}>
                      <PackageMinus className="h-3 w-3" /> صرف
                    </button>
                  )}
                  {row.canReturn && (
                    <button className="flex items-center gap-1 rounded bg-surface-sunken px-2 py-1 text-[11px] font-bold text-ink-secondary" onClick={() => openReturn(row)} title="إرجاع خامة غير مصروفة للمخزن">
                      <PackagePlus className="h-3 w-3" /> مرتجع
                    </button>
                  )}
                  {row.canReturn && (
                    <button className="flex items-center gap-1 rounded bg-danger-soft px-2 py-1 text-[11px] font-bold text-danger"
                      onClick={() => { setLoss({ materialId: row.materialId, label: row.materialName, maxQty: row.netConsumed }); setLossForm({ kind: 'DAMAGE', quantity: '', notes: '' }); }}
                      title="تسجيل خامة تالفة أو فاقدة (بدون إرجاع للمخزن)">
                      <PackageMinus className="h-3 w-3" /> تالف/فاقد
                    </button>
                  )}
                  {!row.canIssue && !row.canReturn && '—'}
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد خامات مسجلة — أنشئ أوامر إنتاج بقوائم مواد."
        />
        </SourceGate>
        <p className="mt-2 text-[11px] text-muted">
          «المتوقع» = المطلوب × نسبة الإنتاج المنجزة. «الصافي» = المصروف − المرتجع. زر «مرتجع» يعيد الخامة غير المصروفة للمخزن ويخفض تكلفة الأمر. الهالك على مستوى الخامات يُسجل عبر فحوصات الجودة في تبويب «الجودة».
        </p>
      </div>

      {/* تقرير انحراف المواد لكل أمر ولكل منتج */}
      <div className="grid gap-3 xl:grid-cols-2">
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">انحراف الاستهلاك — لكل أمر إنتاج</h3>
          <DataTable
            ariaLabel="انحراف استهلاك المواد لكل أمر"
            rows={byOrder}
            rowKey={(row) => row.key}
            dense
            columns={[
              { key: 'label', header: 'الأمر / المنتج', render: (row) => <span className="text-[11px] font-bold">{row.label}</span> },
              { key: 'planned', header: 'BOM', render: (row) => row.planned.toLocaleString() },
              { key: 'consumed', header: 'صافي مستهلك', render: (row) => row.consumed.toLocaleString() },
              { key: 'expected', header: 'متوقع', render: (row) => row.expected.toLocaleString() },
              { key: 'variance', header: 'الانحراف', render: (row) => <span className={Math.abs(row.variance) > 0.001 ? 'font-bold text-danger' : 'text-muted'}>{row.variance > 0 ? '+' : ''}{row.variance.toLocaleString()}</span> },
              { key: 'percent', header: '%', render: (row) => row.variancePercent == null ? '—' : `${row.variancePercent}%` },
            ]}
            emptyTitle="لا توجد أوامر بعد."
          />
        </div>
        <div className="rounded-xl border border-line bg-surface p-3">
          <h3 className="mb-2 text-sm font-black text-ink">انحراف الاستهلاك — لكل منتج</h3>
          <DataTable
            ariaLabel="انحراف استهلاك المواد لكل منتج"
            rows={byProduct}
            rowKey={(row) => row.key}
            dense
            columns={[
              { key: 'label', header: 'المنتج', render: (row) => <span className="text-[11px] font-bold">{row.label}</span> },
              { key: 'planned', header: 'BOM', render: (row) => row.planned.toLocaleString() },
              { key: 'consumed', header: 'صافي مستهلك', render: (row) => row.consumed.toLocaleString() },
              { key: 'expected', header: 'متوقع', render: (row) => row.expected.toLocaleString() },
              { key: 'variance', header: 'الانحراف', render: (row) => <span className={Math.abs(row.variance) > 0.001 ? 'font-bold text-danger' : 'text-muted'}>{row.variance > 0 ? '+' : ''}{row.variance.toLocaleString()}</span> },
              { key: 'percent', header: '%', render: (row) => row.variancePercent == null ? '—' : `${row.variancePercent}%` },
            ]}
            emptyTitle="لا توجد بيانات منتجات بعد."
          />
        </div>
      </div>

      <Modal open={!!consume} onClose={() => setConsume(null)} title={`صرف خامة — ${consume?.label || ''}`}>
        {consume && (
          <div className="space-y-3">
            <p className="text-xs text-muted">الحد الأقصى للصرف: <b>{consume.maxQty.toLocaleString()}</b></p>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">الكمية المصروفة</span>
              <input
                type="number"
                min="0"
                max={consume.maxQty}
                step="any"
                value={consumeQty}
                onChange={(e) => setConsumeQty(e.target.value)}
                className="w-full rounded-lg border border-line px-3 py-2 text-sm"
              />
            </label>
            <div className="grid grid-cols-2 gap-2 md:grid-cols-3">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">العملية / مركز العمل</span>
                <select value={consumeExtra.operationId} onChange={(e) => setConsumeExtra({ ...consumeExtra, operationId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs">
                  <option value="">— بدون ربط بعملية —</option>
                  {consume.operations.map((op) => <option key={op.id} value={op.id}>{op.name} · {op.workCenterName}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">المخزن</span>
                <select value={consumeExtra.warehouseId} onChange={(e) => setConsumeExtra({ ...consumeExtra, warehouseId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs">
                  <option value="">مخزن الأمر الافتراضي</option>
                  {warehouseOptions.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">الموقع التخزيني</span>
                <input value={consumeExtra.locationId} onChange={(e) => setConsumeExtra({ ...consumeExtra, locationId: e.target.value })} placeholder="معرّف/كود الرف" className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">باركود / QR</span>
                <input value={consumeExtra.barcode} onChange={(e) => setConsumeExtra({ ...consumeExtra, barcode: e.target.value })} placeholder="امسح الباركود" className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" dir="ltr" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">Lot / Serial</span>
                <div className="flex gap-1">
                  <input value={consumeExtra.lotRef} onChange={(e) => setConsumeExtra({ ...consumeExtra, lotRef: e.target.value })} placeholder="Lot (FEFO إن تُرك فارغًا)" className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" />
                  <input value={consumeExtra.serialRef} onChange={(e) => setConsumeExtra({ ...consumeExtra, serialRef: e.target.value })} placeholder="Serial" className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" />
                </div>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">تاريخ الصلاحية</span>
                <input type="date" value={consumeExtra.expiryDate} onChange={(e) => setConsumeExtra({ ...consumeExtra, expiryDate: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" />
              </label>
            </div>
            {Number(consumeQty) > consume.maxQty && (
              <label className="block rounded-lg border border-warning-border bg-warning-soft p-2">
                <span className="mb-1 block text-[11px] font-bold text-warning">
                  تجاوز المتبقي ({consume.maxQty.toLocaleString()}) — مبرر التجاوز إلزامي {canOverride ? '' : 'ويتطلب صلاحية اعتماد'}
                </span>
                <input value={consumeExtra.overrideReason} onChange={(e) => setConsumeExtra({ ...consumeExtra, overrideReason: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" placeholder="سبب الصرف الزائد…" />
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setConsume(null)}>إلغاء</button>
              <button className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submitConsume}>
                تسجيل الصرف
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!ret} onClose={() => setRet(null)} title={`مرتجع خامة — ${ret?.label || ''}`}>
        {ret && (
          <div className="space-y-3">
            <p className="text-xs text-muted">الصافي المصروف القابل للإرجاع: <b>{ret.maxQty.toLocaleString()}</b></p>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">كمية الإرجاع</span>
              <input
                type="number"
                min="0"
                max={ret.maxQty}
                step="any"
                value={retQty}
                onChange={(e) => setRetQty(e.target.value)}
                className="w-full rounded-lg border border-line px-3 py-2 text-sm"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">المخزن المستلم</span>
                <select value={retExtra.warehouseId} onChange={(e) => setRetExtra({ ...retExtra, warehouseId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs">
                  <option value="">مخزن الأمر</option>
                  {warehouseOptions.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">الموقع التخزيني</span>
                <input value={retExtra.locationId} onChange={(e) => setRetExtra({ ...retExtra, locationId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" />
              </label>
              <label className="block">
                <span className="mb-1 block text-[11px] font-bold text-ink-secondary">Lot</span>
                <input value={retExtra.lotRef} onChange={(e) => setRetExtra({ ...retExtra, lotRef: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5 text-xs" />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">ملاحظات (اختياري)</span>
              <input
                value={ret.notes}
                onChange={(e) => setRet((prev) => prev ? { ...prev, notes: e.target.value } : prev)}
                placeholder="سبب الإرجاع…"
                className="w-full rounded-lg border border-line px-3 py-2 text-sm"
              />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setRet(null)}>إلغاء</button>
              <button className="rounded-lg bg-primary px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submitReturn}>
                تسجيل المرتجع
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={!!loss} onClose={() => setLoss(null)} title={`خامة تالفة / فاقدة — ${loss?.label || ''}`}>
        {loss && (
          <div className="space-y-3">
            <p className="text-xs text-muted">الصافي المصروف المتاح للتسجيل: <b>{loss.maxQty.toLocaleString()}</b> — لا يعود شيء للمخزن، ويُوثَّق السبب.</p>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">النوع</span>
              <select value={lossForm.kind} onChange={(e) => setLossForm({ ...lossForm, kind: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm">
                <option value="DAMAGE">تالف</option>
                <option value="LOSS">فاقد</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">الكمية</span>
              <input type="number" min="0" max={loss.maxQty} step="any" value={lossForm.quantity} onChange={(e) => setLossForm({ ...lossForm, quantity: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-ink-secondary">السبب والتوثيق *</span>
              <input value={lossForm.notes} onChange={(e) => setLossForm({ ...lossForm, notes: e.target.value })} className="w-full rounded-lg border border-line px-3 py-2 text-sm" placeholder="مثال: كسر أثناء المناولة…" />
            </label>
            <div className="flex justify-end gap-2 pt-1">
              <button className="rounded-lg border border-line px-4 py-2 text-xs font-bold text-ink-secondary" onClick={() => setLoss(null)}>إلغاء</button>
              <button className="rounded-lg bg-danger px-4 py-2 text-xs font-bold text-white disabled:opacity-50" disabled={busy} onClick={submitLoss}>تسجيل</button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
