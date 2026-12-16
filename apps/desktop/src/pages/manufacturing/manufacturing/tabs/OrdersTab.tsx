import React, { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DataTable } from '../../../../components/ui/DataTable';
import { ProductPicker } from '../../../../components/products/ProductPicker';
import { Modal } from '../../../../components/ui/Modal';
import { exportToExcel } from '../../../../utils/export/export';
import { Download, Plus } from 'lucide-react';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'منخفضة' },
  { value: 'MEDIUM', label: 'متوسطة' },
  { value: 'HIGH', label: 'عالية' },
  { value: 'URGENT', label: 'عاجلة' },
];

interface OperationDraft { workCenterId: string; plannedMinutes: string }

const ORDER_STATUS_FILTERS = ['PLANNED', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];

export const OrdersTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState(() => {
    const status = searchParams.get('status');
    return status && ORDER_STATUS_FILTERS.includes(status) ? status : '';
  });
  // مزامنة فلتر الحالة مع رابط المعاملات (مثل /manufacturing/orders&status=IN_PROGRESS).
  useEffect(() => {
    const status = searchParams.get('status');
    setStatusFilter(status && ORDER_STATUS_FILTERS.includes(status) ? status : '');
  }, [searchParams]);
  const [form, setForm] = useState({
    productId: '', bomId: '', quantity: '', priority: 'MEDIUM',
    startDate: '', dueDate: '', branchId: '', warehouseId: '', notes: '',
  });
  const [operations, setOperations] = useState<OperationDraft[]>([]);
  const [cancelTarget, setCancelTarget] = useState<{ id: string; orderNumber: string } | null>(null);

  const activeBoms = data.boms.filter((bom) => bom.status === 'ACTIVE' && (!form.productId || bom.productId === form.productId));
  const companyFilter = searchParams.get('company') || '';
  const siteFilter = searchParams.get('site') || '';
  const orders = (statusFilter ? data.orders.filter((o) => o.status === statusFilter) : data.orders)
    .filter((o) => !companyFilter || o.companyId === companyFilter)
    .filter((o) => !siteFilter || o.siteId === siteFilter);

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      await service.createProductionOrder({
        productId: form.productId,
        bomId: form.bomId,
        quantity: Number(form.quantity) || 0,
        priority: form.priority as any,
        startDate: form.startDate || undefined,
        dueDate: form.dueDate || undefined,
        branchId: form.branchId || undefined,
        warehouseId: form.warehouseId || undefined,
        notes: form.notes || undefined,
        operations: operations
          .filter((op) => op.workCenterId)
          .map((op) => ({ workCenterId: op.workCenterId, plannedMinutes: Number(op.plannedMinutes) || 0 })),
      });
      setForm({ productId: '', bomId: '', quantity: '', priority: 'MEDIUM', startDate: '', dueDate: '', branchId: '', warehouseId: '', notes: '' });
      setOperations([]);
      toast.success('تم إنشاء أمر الإنتاج.');
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنشاء أمر الإنتاج.');
    }
  };

  const run = async (action: () => unknown, success: string) => {
    try { await action(); toast.success(success); reload(); }
    catch (error: any) { toast.error(error?.message || 'تعذر تنفيذ الإجراء.'); }
  };

  const exportOrders = () => {
    exportToExcel({
      title: 'تقرير أوامر الإنتاج',
      columns: [
        { key: 'orderNumber', label: 'رقم الأمر' },
        { key: 'productName', label: 'المنتج' },
        { key: 'quantity', label: 'الكمية' },
        { key: 'priority', label: 'الأولوية' },
        { key: 'status', label: 'الحالة' },
        { key: 'salesOrderNumber', label: 'أمر البيع' },
        { key: 'customerName', label: 'العميل' },
        { key: 'startDate', label: 'البدء' },
        { key: 'dueDate', label: 'الاستحقاق' },
      ],
      rows: orders.map((order) => ({
        orderNumber: order.orderNumber,
        productName: order.productName,
        quantity: order.quantity,
        priority: PRIORITY_OPTIONS.find((p) => p.value === order.priority)?.label || order.priority,
        status: ({ PLANNED: 'مخطط', RELEASED: 'صادر', IN_PROGRESS: 'قيد التنفيذ', COMPLETED: 'مكتمل', CANCELLED: 'ملغى' } as Record<string, string>)[order.status] || order.status,
        salesOrderNumber: order.salesOrderNumber || '',
        customerName: order.customerName || '',
        startDate: order.startDate || '',
        dueDate: order.dueDate || '',
      })),
      fileName: 'production-orders',
      kpis: [
        { label: 'إجمالي الأوامر', value: orders.length },
        { label: 'قيد التنفيذ', value: orders.filter((o) => o.status === 'IN_PROGRESS').length },
        { label: 'مكتملة', value: orders.filter((o) => o.status === 'COMPLETED').length },
      ],
      permission: 'manufacturing.export',
    });
  };

  return (
    <div className="grid gap-3 lg:grid-cols-3">
      <div className="lg:col-span-2">
        <div className="mb-2 flex flex-wrap items-center gap-1">
          <button onClick={() => setStatusFilter('')} className={`rounded-full px-3 py-1 text-xs font-bold ${!statusFilter ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary'}`}>الكل</button>
          {ORDER_STATUS_FILTERS.map((status) => (
            <button key={status} onClick={() => setStatusFilter(status)} className={`rounded-full px-3 py-1 text-xs font-bold ${statusFilter === status ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary'}`}>{statusBadge(status)}</button>
          ))}
          <button onClick={exportOrders} className="ms-auto flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 text-xs font-bold text-success" title="تصدير Excel">
            <Download className="h-3.5 w-3.5" /> تصدير
          </button>
        </div>
        <DataTable
          ariaLabel="أوامر الإنتاج"
          rows={orders}
          rowKey={(order) => order.id}
          onRowClick={(order) => navigate(`/manufacturing/orders/${order.id}`)}
          columns={[
            {
              key: 'number', header: 'الرقم',
              render: (order) => (
                <span className="font-mono text-xs">
                  {order.orderNumber}
                  {order.reworkOfOrderId && (
                    <span className="mr-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" title="أمر إعادة عمل">RW</span>
                  )}
                </span>
              ),
            },
            { key: 'product', header: 'المنتج', render: (order) => order.productName },
            {
              key: 'qty', header: 'الكمية',
              render: (order) => {
                const produced = Number(order.producedQty || 0);
                return produced > 0 ? <span>{produced}/{order.quantity}</span> : order.quantity;
              },
            },
            { key: 'priority', header: 'الأولوية', render: (order) => PRIORITY_OPTIONS.find((p) => p.value === order.priority)?.label || order.priority },
            { key: 'status', header: 'الحالة', render: (order) => statusBadge(order.status) },
            { key: 'sales', header: 'أمر البيع', render: (order) => order.salesOrderNumber ? <span className="font-mono text-xs">{order.salesOrderNumber}</span> : '—' },
            { key: 'customer', header: 'العميل', render: (order) => order.customerName || '—' },
            { key: 'due', header: 'الاستحقاق', render: (order) => order.dueDate || '—' },
            {
              key: 'action', header: 'الإجراء',
              render: (order) => (
                <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                  {canManage && order.status === 'PLANNED' && (
                    <>
                      <button className="rounded bg-accent-soft px-2 py-1 text-xs text-primary" onClick={() => run(() => service.releaseOrder(order.id), 'تم إصدار الأمر.')}>إصدار</button>
                      <button className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => setCancelTarget({ id: order.id, orderNumber: order.orderNumber })}>إلغاء</button>
                    </>
                  )}
                  {canManage && order.status === 'RELEASED' && (
                    <button className="rounded bg-warning-soft px-2 py-1 text-xs text-warning" onClick={() => run(() => service.startOrder(order.id), 'تم بدء الأمر.')}>بدء</button>
                  )}
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد أوامر إنتاج."
        />
      </div>

      {canManage && (
        <form onSubmit={create} className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
          <h3 className="font-black text-ink">إنشاء أمر إنتاج</h3>
          <ProductPicker
            required
            value={form.productId}
            selectedLabel={data.products.find((product) => product.id === form.productId)?.name}
            placeholder="المنتج"
            ariaLabel="استعراض أصناف أمر الإنتاج"
            onChange={(productId) => setForm({ ...form, productId, bomId: '' })}
          />
          <select required value={form.bomId} onChange={(e) => setForm({ ...form, bomId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5">
            <option value="">BOM نشط{form.productId ? ' للمنتج' : ''}</option>
            {activeBoms.map((bom) => <option key={bom.id} value={bom.id}>{bom.name} ({bom.version})</option>)}
          </select>
          <div className="grid grid-cols-2 gap-2">
            <input required type="number" min="0.001" step="0.001" placeholder="الكمية" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} className="rounded-lg border border-line px-2 py-1.5" />
            <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="rounded-lg border border-line px-2 py-1.5">
              {PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <label className="text-muted">تاريخ البدء<input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5" /></label>
            <label className="text-muted">الاستحقاق<input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className="mt-0.5 w-full rounded-lg border border-line px-2 py-1.5" /></label>
          </div>
          <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5">
            <option value="">الفرع الافتراضي</option>
            {data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
          </select>
          <select value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5">
            <option value="">المخزن الافتراضي للفرع</option>
            {data.warehouses.map((warehouse: any) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
          </select>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="font-bold text-ink-secondary">العمليات / مراكز العمل</span>
              <button type="button" className="text-primary" onClick={() => setOperations([...operations, { workCenterId: '', plannedMinutes: '' }])}>+ إضافة عملية</button>
            </div>
            {operations.map((op, index) => (
              <div key={index} className="grid grid-cols-[1fr_80px_28px] gap-1">
                <select required value={op.workCenterId} onChange={(e) => setOperations(operations.map((o, i) => i === index ? { ...o, workCenterId: e.target.value } : o))} className="rounded-lg border border-line px-2 py-1.5">
                  <option value="">مركز العمل</option>
                  {data.workCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}</option>)}
                </select>
                <input type="number" min="0" placeholder="دقائق" value={op.plannedMinutes} onChange={(e) => setOperations(operations.map((o, i) => i === index ? { ...o, plannedMinutes: e.target.value } : o))} className="rounded-lg border border-line px-2 py-1.5" />
                <button type="button" className="rounded-lg border border-line text-danger" onClick={() => setOperations(operations.filter((_, i) => i !== index))}>×</button>
              </div>
            ))}
          </div>

          <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full rounded-lg border border-line px-2 py-1.5" />
          <button type="submit" className="flex w-full items-center justify-center gap-1 rounded-lg bg-primary py-1.5 font-bold text-white">
            <Plus className="h-3.5 w-3.5" /> إنشاء
          </button>
        </form>
      )}
      <Modal
        open={!!cancelTarget}
        onClose={() => setCancelTarget(null)}
        title="إلغاء أمر الإنتاج"
        description={cancelTarget ? `هل تريد إلغاء الأمر ${cancelTarget.orderNumber}؟` : undefined}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setCancelTarget(null)}>عودة</button>
            <button
              type="button"
              className="rounded-lg bg-danger px-3 py-1.5 text-xs font-bold text-white"
              onClick={() => {
                if (!cancelTarget) return;
                const target = cancelTarget;
                setCancelTarget(null);
                void run(() => service.cancelOrder(target.id), 'تم إلغاء الأمر.');
              }}
            >
              تأكيد الإلغاء
            </button>
          </div>
        }
      >
        <p className="text-sm text-ink-secondary">لن يكون أمر الإنتاج متاحًا لاستكمال التنفيذ بعد إلغائه.</p>
      </Modal>
    </div>
  );
};
