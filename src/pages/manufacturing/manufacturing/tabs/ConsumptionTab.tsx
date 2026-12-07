import React, { useMemo, useState } from 'react';
import { PackageMinus, PackagePlus, Search } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { usePermission } from '../../../../hooks/domains/auth/usePermission';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';

const MAT_STATUS: Record<string, string> = {
  PLANNED: 'مخططة', RESERVED: 'محجوزة', ISSUED: 'مصروفة جزئياً', CONSUMED: 'مصروفة', SHORTAGE: 'ناقص',
};

interface ConsumeState {
  materialId: string;
  label: string;
  maxQty: number;
}

interface ReturnState extends ConsumeState {
  notes: string;
}

export const ConsumptionTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast }) => {
  const can = usePermission();
  const canExecute = canManage || can('manufacturing.orders.execute');
  const [search, setSearch] = useState('');
  const [orderFilter, setOrderFilter] = useState('');
  const [consume, setConsume] = useState<ConsumeState | null>(null);
  const [consumeQty, setConsumeQty] = useState('');
  const [ret, setRet] = useState<ReturnState | null>(null);
  const [retQty, setRetQty] = useState('');
  const [busy, setBusy] = useState(false);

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
          canReturn: canExecute && order.status !== 'CANCELLED' && netConsumed > 0,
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
    setConsume({ materialId: row.materialId, label: row.materialName, maxQty: row.remaining });
    setConsumeQty(String(Math.max(0, row.remaining)));
  };

  const submitConsume = async () => {
    if (!consume || busy) return;
    const qty = Number(consumeQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      toast.error('أدخل كمية صحيحة أكبر من صفر.');
      return;
    }
    setBusy(true);
    try {
      await service.consumeMaterial(consume.materialId, qty);
      toast.success('تم تسجيل صرف المواد.');
      setConsume(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل الصرف.');
    } finally {
      setBusy(false);
    }
  };

  const openReturn = (row: any) => {
    setRet({ materialId: row.materialId, label: row.materialName, maxQty: row.netConsumed, notes: '' });
    setRetQty(String(Math.max(0, row.netConsumed)));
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
      await service.returnMaterial(ret.materialId, qty, ret.notes || undefined);
      toast.success('تم تسجيل مرتجع الخامة للمخزن.');
      setRet(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر تسجيل المرتجع.');
    } finally {
      setBusy(false);
    }
  };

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
        </div>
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
                  {!row.canIssue && !row.canReturn && '—'}
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد خامات مسجلة — أنشئ أوامر إنتاج بقوائم مواد."
        />
        <p className="mt-2 text-[11px] text-muted">
          «المتوقع» = المطلوب × نسبة الإنتاج المنجزة. «الصافي» = المصروف − المرتجع. زر «مرتجع» يعيد الخامة غير المصروفة للمخزن ويخفض تكلفة الأمر. الهالك على مستوى الخامات يُسجل عبر فحوصات الجودة في تبويب «الجودة».
        </p>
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
    </div>
  );
};
