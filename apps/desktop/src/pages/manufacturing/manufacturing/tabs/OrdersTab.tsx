import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { DataTable } from '../../../../components/ui/DataTable';
import { ProductPicker } from '../../../../components/products/ProductPicker';
import { Modal } from '../../../../components/ui/Modal';
import { exportToExcel } from '../../../../utils/export/export';
import { InventoryService } from '../../../../services/domains/inventory/InventoryService';
import { localDateString } from '../../../../utils/shared/date';
import {
  AlertTriangle, Download, Flame, PackageSearch, Plus, ShieldCheck,
} from 'lucide-react';
import { statusBadge } from './OverviewTab';
import type { TabProps } from './OverviewTab';
import { SourceGate } from '../ManufacturingSource';
import { isSourceFresh } from '../manufacturingShared';

const PRIORITY_OPTIONS = [
  { value: 'LOW', label: 'منخفضة' },
  { value: 'MEDIUM', label: 'متوسطة' },
  { value: 'HIGH', label: 'عالية' },
  { value: 'URGENT', label: 'عاجلة' },
];

const PRODUCTION_TYPES = [
  { value: 'MTO', label: 'حسب الطلب' },
  { value: 'MTS', label: 'للمخزون' },
  { value: 'FORECAST', label: 'حسب التوقعات' },
];

interface OperationDraft { workCenterId: string; plannedMinutes: string }

interface RequirementPreview {
  materials: Array<{ productId: string; name: string; required: number; available: number; deficit: number }>;
  centers: Array<{ id: string; name: string; requiredMinutes: number; capacityPerDay: number; days: number; active: boolean }>;
  estimatedValue: number;
  totalRequired: number;
  totalDeficit: number;
}

const ORDER_STATUS_FILTERS = ['PLANNED', 'RELEASED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED'];

const inputCls = 'w-full rounded-lg border border-line bg-surface px-2 py-1.5 text-xs';
const labelCls = 'block text-[11px] font-bold text-muted';

const emptyForm = {
  productId: '', bomId: '', quantity: '', priority: 'MEDIUM',
  startDate: '', dueDate: '', branchId: '', warehouseId: '', siteId: '',
  notes: '', productionType: 'MTO', lineId: '', requiresApproval: false,
};

export const OrdersTab: React.FC<TabProps> = ({ service, data, reload, canManage, toast, sites, loadState }) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [statusFilter, setStatusFilter] = useState(() => {
    const status = searchParams.get('status');
    return status && ORDER_STATUS_FILTERS.includes(status) ? status : '';
  });
  const [urgentOnly, setUrgentOnly] = useState(false);
  const [source, setSource] = useState<'manual' | 'sales' | 'mps' | 'mrp'>('manual');
  const [salesItemId, setSalesItemId] = useState('');
  const [mpsId, setMpsId] = useState('');

  useEffect(() => {
    const status = searchParams.get('status');
    setStatusFilter(status && ORDER_STATUS_FILTERS.includes(status) ? status : '');
  }, [searchParams]);

  const [form, setForm] = useState(emptyForm);
  // مفتاح ثابت لمحاولة الإنشاء الحالية: إعادة الإرسال لا تنشئ أمرًا ثانيًا.
  const createKeyRef = useRef('');
  const [operations, setOperations] = useState<OperationDraft[]>([]);
  const [preview, setPreview] = useState<RequirementPreview | null>(null);
  const [previewBusy, setPreviewBusy] = useState(false);
  const [cancelTarget, setCancelTarget] = useState<{ id: string; orderNumber: string } | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [rejectTarget, setRejectTarget] = useState<{ id: string; orderNumber: string } | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [editTarget, setEditTarget] = useState<any>(null);
  const [editForm, setEditForm] = useState({ priority: 'MEDIUM', startDate: '', dueDate: '', notes: '' });
  const [releaseException, setReleaseException] = useState<{ order: any; blockers: string[] } | null>(null);
  const [exceptionReason, setExceptionReason] = useState('');

  const routes = useMemo(() => {
    try { return service.getManufacturingRoutes(); } catch { return []; }
  }, [service]);

  const activeBoms = data.boms.filter((bom) => bom.status === 'ACTIVE' && (!form.productId || bom.productId === form.productId));
  const companyFilter = searchParams.get('company') || '';
  const siteFilter = searchParams.get('site') || '';
  const orders = (statusFilter ? data.orders.filter((o) => o.status === statusFilter) : data.orders)
    .filter((o) => !companyFilter || o.companyId === companyFilter)
    .filter((o) => !siteFilter || o.siteId === siteFilter)
    .filter((o) => !urgentOnly || o.priority === 'URGENT');

  const lineOptions = useMemo(() => {
    const map = new Map<string, string>();
    data.workCenters.forEach((center) => {
      if (center.productionLineId) map.set(center.productionLineId, center.productionLineName || center.productionLineId);
    });
    return [...map.entries()];
  }, [data.workCenters]);

  const operationCenters = data.workCenters.filter((center) => !form.lineId || center.productionLineId === form.lineId);
  const selectedBom = data.boms.find((bom) => bom.id === form.bomId) ?? null;
  const selectedRoute = selectedBom?.manufacturingRouteId
    ? routes.find((route) => route.id === selectedBom.manufacturingRouteId)
    : null;

  const estimatedValue = preview?.estimatedValue ?? 0;
  const autoApproval = estimatedValue >= 50_000 || ['HIGH', 'URGENT'].includes(form.priority);
  const requiresApproval = form.requiresApproval || autoApproval;

  const scheduleFinishByOrder = useMemo(() => {
    const map = new Map<string, string>();
    for (const row of data.productionSchedule) {
      if (!row.estimatedFinishDate) continue;
      const current = map.get(row.orderId);
      if (!current || row.estimatedFinishDate > current) map.set(row.orderId, row.estimatedFinishDate);
    }
    return map;
  }, [data.productionSchedule]);

  const orderProgress = (order: any): number => {
    const floor = data.productionFloor.find((row) => row.orderId === order.id);
    if (floor) return Math.max(0, Math.min(100, Math.round(Number(floor.progressPercent) || 0)));
    const ops = order.operations || [];
    if (ops.length) return Math.round((ops.filter((op: any) => ['COMPLETED', 'SKIPPED'].includes(op.status)).length / ops.length) * 100);
    const qty = Number(order.quantity) || 0;
    return qty > 0 ? Math.round(((Number(order.producedQty) || 0) / qty) * 100) : 0;
  };

  /** موانع الإطلاق: مواد، سعة، نسخ معتمدة، جودة أساسية، ماكينات. */
  const releaseBlockers = (order: any): string[] => {
    const blockers: string[] = [];
    const bom = data.boms.find((row) => row.id === order.bomId);
    if (!bom || bom.status !== 'ACTIVE') blockers.push('BOM غير معتمد أو غير نشط');
    if (bom?.manufacturingRouteId) {
      const route = routes.find((row) => row.id === bom.manufacturingRouteId);
      if (!route || route.status !== 'ACTIVE') blockers.push('Routing المعتمد غير نشط');
    }
    const shortages = data.materialShortages.filter((row) => row.orderId === order.id);
    if (shortages.length) blockers.push(`نقص ${shortages.length} خامة (${shortages.reduce((sum, row) => sum + (Number(row.deficitQty) || 0), 0)})`);
    const centerIds = new Set<string>((order.operations || []).map((op: any) => op.workCenterId));
    const overloaded = data.capacityPlan.filter((row) => centerIds.has(row.workCenterId) && (row.loadPercent ?? 0) > 100);
    if (overloaded.length) blockers.push(`اختناق سعة في ${overloaded.length} مركز عمل`);
    const inactive = data.workCenters.filter((row) => centerIds.has(row.id) && !row.isActive);
    if (inactive.length) blockers.push(`${inactive.length} ماكينة/مركز عمل غير نشط`);
    const pendingQc = data.qualityChecks.filter((row) => row.productionOrderId === order.id && row.result === 'PENDING');
    if (pendingQc.length) blockers.push(`${pendingQc.length} فحص جودة معلق`);
    return blockers;
  };

  const run = async (action: () => unknown, success: string) => {
    try { await action(); toast.success(success); reload(); }
    catch (error: any) { toast.error(error?.message || 'تعذر تنفيذ الإجراء.'); }
  };

  const requestRelease = (order: any) => {
    const blockers = releaseBlockers(order);
    if (blockers.length === 0) {
      void run(() => service.releaseOrder(order.id), 'تم إصدار الأمر.');
      return;
    }
    if (!canManage) {
      toast.error(`لا يمكن إطلاق الأمر: ${blockers.join('، ')}`);
      return;
    }
    setExceptionReason('');
    setReleaseException({ order, blockers });
  };

  const confirmReleaseException = async () => {
    if (!releaseException || !exceptionReason.trim()) { toast.error('سبب الاستثناء مطلوب.'); return; }
    const { order, blockers } = releaseException;
    try {
      const stamp = `[استثناء إطلاق معتمد ${localDateString()}] ${exceptionReason.trim()} | الموانع: ${blockers.join('، ')}`;
      await service.updateProductionOrder(order.id, { notes: `${order.notes ? `${order.notes}\n` : ''}${stamp}` });
      await service.releaseOrder(order.id);
      toast.success('تم إطلاق الأمر باستثناء معتمد ومُسجَّل.');
      setReleaseException(null);
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إطلاق الأمر بالاستثناء.');
    }
  };

  const create = async (event: React.FormEvent) => {
    event.preventDefault();
    try {
      const typeLabel = PRODUCTION_TYPES.find((type) => type.value === form.productionType)?.label || form.productionType;
      const mpsEntry = data.mpsEntries.find((entry) => entry.id === mpsId);
      const notes = [
        `[نوع الإنتاج: ${typeLabel}]`,
        mpsEntry ? `[MPS ${mpsEntry.id}]` : '',
        form.notes,
      ].filter(Boolean).join(' ');
      const idempotencyKey = createKeyRef.current
        || (createKeyRef.current = globalThis.crypto?.randomUUID?.() ?? `po-${Date.now()}-${Math.random().toString(16).slice(2)}`);
      await service.createProductionOrder({
        idempotencyKey,
        productId: form.productId,
        bomId: form.bomId,
        quantity: Number(form.quantity) || 0,
        priority: form.priority as any,
        startDate: form.startDate || undefined,
        dueDate: form.dueDate || undefined,
        branchId: form.branchId || undefined,
        warehouseId: form.warehouseId || undefined,
        siteId: form.siteId || undefined,
        notes,
        requiresApproval: requiresApproval || undefined,
        operations: operations
          .filter((op) => op.workCenterId)
          .map((op) => ({ workCenterId: op.workCenterId, plannedMinutes: Number(op.plannedMinutes) || 0 })),
      });
      setForm(emptyForm);
      setOperations([]);
      setPreview(null);
      createKeyRef.current = '';
      toast.success('تم إنشاء أمر الإنتاج.');
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر إنشاء أمر الإنتاج.');
    }
  };

  const createFromSales = async () => {
    const candidate = data.salesCandidates.find((row) => row.orderItemId === salesItemId);
    if (!candidate) { toast.error('اختر بند أمر بيع.'); return; }
    if (data.orders.some((order) => order.orderItemId === candidate.orderItemId && order.status !== 'CANCELLED')) {
      toast.error('يوجد أمر إنتاج غير ملغى لهذا البند بالفعل — لا يُسمح بالتكرار.');
      return;
    }
    try {
      await service.createProductionOrderFromSalesItem(candidate.orderItemId, {
        quantity: Number(form.quantity) || candidate.quantity,
        bomId: form.bomId || candidate.bomId || undefined,
        priority: form.priority as any,
        startDate: form.startDate || undefined,
        dueDate: form.dueDate || undefined,
        branchId: form.branchId || undefined,
        warehouseId: form.warehouseId || undefined,
        siteId: form.siteId || undefined,
        notes: `[نوع الإنتاج: حسب الطلب] ${form.notes}`.trim(),
        requiresApproval: requiresApproval || undefined,
      });
      toast.success('تم إنشاء أمر الإنتاج من بند أمر البيع.');
      setSalesItemId('');
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر التحويل من أمر البيع.');
    }
  };

  const createFromMrpRow = async (row: (typeof data.mrp.plannedProduction)[number]) => {
    if (row.orderItemId && data.orders.some((order) => order.orderItemId === row.orderItemId && order.status !== 'CANCELLED')) {
      toast.error('هذا البند تم تحويله لأمر إنتاج بالفعل — لا يُسمح بالتكرار.');
      return;
    }
    try {
      await service.createProductionOrder({
        productId: row.productId,
        bomId: row.bomId,
        quantity: row.quantity,
        dueDate: row.neededBy || undefined,
        startDate: row.latestStartDate || undefined,
        siteId: form.siteId || undefined,
        salesOrderId: row.salesOrderId || undefined,
        orderItemId: row.orderItemId || undefined,
        priority: form.priority as any,
        notes: `[نوع الإنتاج: حسب الطلب] [MRP ${row.orderItemId}]`,
        requiresApproval: requiresApproval || undefined,
      });
      toast.success('تم إنشاء أمر إنتاج من بند MRP.');
      reload();
    } catch (error: any) {
      toast.error(error?.message || 'تعذر التحويل من MRP.');
    }
  };

  const applyMps = () => {
    const entry = data.mpsEntries.find((row) => row.id === mpsId);
    if (!entry) return;
    setForm((current) => ({
      ...current,
      productId: entry.productId,
      bomId: entry.bomId || '',
      quantity: String(entry.quantity),
      dueDate: entry.needDate,
      branchId: entry.branchId || '',
      warehouseId: entry.warehouseId || '',
      siteId: entry.siteId || '',
      productionType: 'FORECAST',
      notes: `من الخطة الرئيسية ${entry.id}`,
    }));
    setPreview(null);
  };

  const calculateRequirements = () => {
    if (!form.bomId || !(Number(form.quantity) > 0)) { toast.error('اختر BOM وكمية صحيحة أولاً.'); return; }
    setPreviewBusy(true);
    try {
      const qty = Number(form.quantity);
      const leaves = service.getBomLeafRequirements(form.bomId, qty);
      const inventory = new InventoryService();
      const materials = leaves.map((leaf) => {
        let available = 0;
        if (form.warehouseId) {
          try {
            const stock: any = inventory.getProductStock(leaf.componentProductId, form.warehouseId);
            available = Number(stock?.availableM2 ?? stock?.quantityM2 ?? 0);
          } catch { available = 0; }
        }
        const required = Number(leaf.quantity) || 0;
        return { productId: leaf.componentProductId, name: leaf.componentName || leaf.componentProductId, required, available, deficit: Math.max(0, required - available) };
      });
      const bomOps = service.getBomOperations(form.bomId);
      const centerMap = new Map<string, { id: string; name: string; requiredMinutes: number; capacityPerDay: number; active: boolean }>();
      for (const op of bomOps) {
        const center = data.workCenters.find((row) => row.id === op.workCenterId);
        const current = centerMap.get(op.workCenterId) ?? {
          id: op.workCenterId, name: center?.name || op.workCenterName || op.workCenterId,
          requiredMinutes: 0, capacityPerDay: Number(center?.capacityPerDay) || 480, active: center ? !!center.isActive : true,
        };
        current.requiredMinutes += (Number(op.setupMinutes) || 0) + (Number(op.minutesPerUnit) || 0) * qty;
        centerMap.set(op.workCenterId, current);
      }
      const centers = [...centerMap.values()]
        .map((row) => ({ ...row, days: row.capacityPerDay > 0 ? row.requiredMinutes / row.capacityPerDay : 0 }))
        .sort((a, b) => b.days - a.days);
      let estimatedValue = 0;
      try { estimatedValue = (service.getBomCostEstimate(form.bomId).totalCost || 0) * qty; } catch { estimatedValue = 0; }
      setPreview({
        materials,
        centers,
        estimatedValue,
        totalRequired: materials.reduce((sum, row) => sum + row.required, 0),
        totalDeficit: materials.reduce((sum, row) => sum + row.deficit, 0),
      });
      if (materials.some((row) => row.deficit > 0)) toast.error('توجد نواقص مواد — راجع المعاينة قبل الإنشاء.');
      else toast.success('المواد متوفرة في المخزن المحدد (حسب المعاينة).');
    } catch (error: any) {
      toast.error(error?.message || 'تعذر حساب الاحتياجات.');
    } finally {
      setPreviewBusy(false);
    }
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
          <button
            onClick={() => setUrgentOnly((value) => !value)}
            className={`flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${urgentOnly ? 'bg-danger text-white' : 'bg-danger-soft text-danger'}`}
          >
            <Flame className="h-3.5 w-3.5" /> عاجلة ({data.orders.filter((order) => order.priority === 'URGENT' && order.status !== 'CANCELLED').length})
          </button>
          <button onClick={exportOrders} className="ms-auto flex items-center gap-1 rounded-full bg-success-soft px-3 py-1 text-xs font-bold text-success" title="تصدير Excel">
            <Download className="h-3.5 w-3.5" /> تصدير
          </button>
        </div>
        <SourceGate loadState={loadState} sources={['orders']} compact>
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
                  {order.reworkOfOrderId && <span className="mr-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary" title="أمر إعادة عمل">RW</span>}
                  {order.priority === 'URGENT' && <span className="mr-1 rounded bg-danger-soft px-1.5 py-0.5 text-[10px] font-bold text-danger">عاجل</span>}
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
            {
              key: 'approval', header: 'الاعتماد',
              render: (order) => (
                <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${order.approvalStatus === 'APPROVED' ? 'bg-success-soft text-success' : order.approvalStatus === 'REJECTED' ? 'bg-danger-soft text-danger' : order.approvalStatus === 'PENDING' ? 'bg-warning-soft text-warning' : 'bg-surface-sunken text-muted'}`}>
                  {({ APPROVED: 'معتمد', PENDING: 'معلق', REJECTED: 'مرفوض', NONE: 'بدون' } as Record<string, string>)[order.approvalStatus] || order.approvalStatus}
                </span>
              ),
            },
            {
              key: 'progress', header: 'الإنجاز',
              render: (order) => {
                const value = orderProgress(order);
                const finish = scheduleFinishByOrder.get(order.id);
                return (
                  <div>
                    <div className="h-1.5 w-16 overflow-hidden rounded-full bg-surface-sunken"><div className={`h-full rounded-full ${value >= 100 ? 'bg-success' : value >= 50 ? 'bg-primary' : 'bg-warning'}`} style={{ width: `${value}%` }} /></div>
                    <span className="text-[10px] text-muted">{value}%{finish ? ` · ${finish.slice(0, 10)}` : ''}</span>
                  </div>
                );
              },
            },
            { key: 'due', header: 'الاستحقاق', render: (order) => <span className={order.dueDate && order.dueDate < localDateString() && !['COMPLETED', 'CANCELLED'].includes(order.status) ? 'font-bold text-danger' : ''}>{order.dueDate || '—'}</span> },
            {
              key: 'action', header: 'الإجراء',
              render: (order) => (
                <div className="flex flex-wrap gap-1" onClick={(e) => e.stopPropagation()}>
                  {canManage && order.status === 'PLANNED' && (
                    <>
                      {order.approvalStatus === 'PENDING' ? (
                        <>
                          <button className="rounded bg-success-soft px-2 py-1 text-xs text-success" onClick={() => run(() => service.approveProductionOrder(order.id), 'تم اعتماد الأمر.')}>اعتماد</button>
                          <button className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => { setRejectReason(''); setRejectTarget({ id: order.id, orderNumber: order.orderNumber }); }}>رفض</button>
                        </>
                      ) : (
                        <button
                          className="rounded bg-accent-soft px-2 py-1 text-xs text-primary disabled:opacity-40"
                          disabled={Boolean(loadState && ['boms', 'materialShortages', 'capacityPlan', 'workCenters', 'qualityChecks'].some((key) => !isSourceFresh(loadState, key as any)))}
                          title={loadState && ['boms', 'materialShortages', 'capacityPlan', 'workCenters', 'qualityChecks'].some((key) => !isSourceFresh(loadState, key as any)) ? 'تعذر التحقق من جاهزية الإصدار: أحد مصادر الفحص غير متاح.' : ''}
                          onClick={() => requestRelease(order)}
                        >إصدار</button>
                      )}
                      <button className="rounded bg-surface-muted px-2 py-1 text-xs text-ink-secondary" onClick={() => { setEditForm({ priority: order.priority, startDate: order.startDate || '', dueDate: order.dueDate || '', notes: order.notes || '' }); setEditTarget(order); }}>تعديل</button>
                      <button className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => { setCancelReason(''); setCancelTarget({ id: order.id, orderNumber: order.orderNumber }); }}>إلغاء</button>
                    </>
                  )}
                  {canManage && order.status === 'RELEASED' && (
                    <button className="rounded bg-warning-soft px-2 py-1 text-xs text-warning" onClick={() => run(() => service.startOrder(order.id), 'تم بدء الأمر.')}>بدء</button>
                  )}
                  {canManage && order.status === 'IN_PROGRESS' && (
                    <button className="rounded bg-danger-soft px-2 py-1 text-xs text-danger" onClick={() => { setCancelReason(''); setCancelTarget({ id: order.id, orderNumber: order.orderNumber }); }}>إلغاء</button>
                  )}
                </div>
              ),
            },
          ]}
          emptyTitle="لا توجد أوامر إنتاج."
        />
        </SourceGate>
      </div>

      {canManage && (
        <div className="space-y-3">
          <div className="flex flex-wrap gap-1 rounded-xl border border-line bg-surface p-2 text-[11px]">
            {([['manual', 'يدوي'], ['sales', 'من أمر بيع'], ['mps', 'من MPS'], ['mrp', 'من MRP']] as const).map(([key, label]) => (
              <button key={key} onClick={() => setSource(key)} className={`rounded-full px-3 py-1 font-bold ${source === key ? 'bg-primary text-white' : 'bg-surface-sunken text-ink-secondary'}`}>{label}</button>
            ))}
          </div>

          {source === 'sales' && (
            <SourceGate loadState={loadState} sources={['salesCandidates', 'orders']} compact>
            <div className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
              <h3 className="font-black text-ink">التحويل من أمر بيع</h3>
              <select value={salesItemId} onChange={(e) => setSalesItemId(e.target.value)} className={inputCls}>
                <option value="">— اختر بند أمر بيع —</option>
                {data.salesCandidates.map((row) => {
                  const duplicate = data.orders.some((order) => order.orderItemId === row.orderItemId && order.status !== 'CANCELLED');
                  return <option key={row.orderItemId} value={row.orderItemId} disabled={duplicate}>{row.salesOrderNumber} · {row.productName} · {row.quantity}{duplicate ? ' (محوَّل مسبقًا)' : ''}</option>;
                })}
              </select>
              <button className="w-full rounded-lg bg-primary py-1.5 font-bold text-white disabled:opacity-50" disabled={!salesItemId} onClick={createFromSales}>إنشاء أمر من أمر البيع</button>
            </div>
            </SourceGate>
          )}

          {source === 'mps' && (
            <SourceGate loadState={loadState} sources={['mpsEntries']} compact>
            <div className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
              <h3 className="font-black text-ink">من الخطة الرئيسية MPS</h3>
              <select value={mpsId} onChange={(e) => setMpsId(e.target.value)} className={inputCls}>
                <option value="">— اختر بند MPS —</option>
                {data.mpsEntries.filter((row) => row.status === 'OPEN').map((row) => (
                  <option key={row.id} value={row.id}>{row.productName || row.productId} · {row.quantity} · {row.needDate}</option>
                ))}
              </select>
              <button className="w-full rounded-lg bg-primary py-1.5 font-bold text-white disabled:opacity-50" disabled={!mpsId} onClick={applyMps}>تعبئة النموذج من MPS</button>
            </div>
            </SourceGate>
          )}

          {source === 'mrp' && (
            <SourceGate loadState={loadState} sources={['mrp', 'orders']} compact>
            <div className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
              <h3 className="font-black text-ink">من خطة MRP</h3>
              <div className="max-h-64 space-y-1 overflow-y-auto">
                {data.mrp.plannedProduction.length === 0 && <p className="text-muted">لا توجد احتياجات MRP مفتوحة.</p>}
                {data.mrp.plannedProduction.slice(0, 30).map((row) => {
                  const converted = !!row.orderItemId && data.orders.some((order) => order.orderItemId === row.orderItemId && order.status !== 'CANCELLED');
                  return (
                    <div key={`${row.orderItemId}-${row.productId}`} className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-2 py-1">
                      <div className="min-w-0">
                        <div className="truncate font-bold text-ink">{row.productName}</div>
                        <div className="text-[10px] text-muted">{row.quantity} · {row.neededBy || '—'}{row.salesOrderNumber ? ` · ${row.salesOrderNumber}` : ''}</div>
                      </div>
                      <button className="shrink-0 rounded bg-primary px-2 py-1 text-[10px] font-bold text-white disabled:opacity-40" disabled={converted} onClick={() => createFromMrpRow(row)}>
                        {converted ? 'محوَّل' : 'إنشاء'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
            </SourceGate>
          )}

          <SourceGate loadState={loadState} sources={['boms', 'workCenters']} compact>
          <form onSubmit={create} className="space-y-2 rounded-xl border border-line bg-surface p-3 text-xs">
            <h3 className="font-black text-ink">إنشاء أمر إنتاج</h3>
            <ProductPicker
              required
              value={form.productId}
              selectedLabel={data.products.find((product) => product.id === form.productId)?.name}
              placeholder="المنتج"
              ariaLabel="استعراض أصناف أمر الإنتاج"
              onChange={(productId) => { setForm({ ...form, productId, bomId: '' }); setPreview(null); }}
            />
            <select required value={form.bomId} onChange={(e) => { setForm({ ...form, bomId: e.target.value }); setPreview(null); }} className={inputCls}>
              <option value="">BOM نشط{form.productId ? ' للمنتج' : ''}</option>
              {activeBoms.map((bom) => <option key={bom.id} value={bom.id}>{bom.name} ({bom.version})</option>)}
            </select>
            {form.productId && activeBoms.length === 0 && (
              <p className="rounded-lg bg-warning-soft px-2 py-1 text-[10px] font-bold text-warning">
                لا يوجد BOM نشط لهذا المنتج — اعتمد قائمة مواد (ACTIVE) أولاً قبل إنشاء أمر إنتاج.
              </p>
            )}
            {(selectedBom || selectedRoute) && (
              <div className="rounded-lg bg-surface-muted p-2 text-[10px] text-muted">
                BOM: {selectedBom ? `${selectedBom.version} · ${selectedBom.status}` : '—'}
                {' · '}Routing: {selectedRoute ? `${selectedRoute.code} v${selectedRoute.version} (${selectedRoute.status})` : 'بدون مسار مستقل'}
              </div>
            )}
            <div className="grid grid-cols-2 gap-2">
              <input required type="number" min="0.001" step="0.001" placeholder="الكمية" value={form.quantity} onChange={(e) => { setForm({ ...form, quantity: e.target.value }); setPreview(null); }} className={inputCls} />
              <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className={inputCls}>
                {PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelCls}>نوع الإنتاج
                <select value={form.productionType} onChange={(e) => setForm({ ...form, productionType: e.target.value })} className={`${inputCls} mt-0.5`}>
                  {PRODUCTION_TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
                </select>
              </label>
              <label className={labelCls}>المصنع
                <select value={form.siteId} onChange={(e) => setForm({ ...form, siteId: e.target.value })} className={`${inputCls} mt-0.5`}>
                  <option value="">كل المصانع</option>
                  {(sites || []).map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelCls}>الخط / القسم
                <select value={form.lineId} onChange={(e) => setForm({ ...form, lineId: e.target.value })} className={`${inputCls} mt-0.5`}>
                  <option value="">كل الخطوط</option>
                  {lineOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </label>
              <label className={labelCls}>المخزن
                <select value={form.warehouseId} onChange={(e) => { setForm({ ...form, warehouseId: e.target.value }); setPreview(null); }} className={`${inputCls} mt-0.5`}>
                  <option value="">المخزن الافتراضي</option>
                  {data.warehouses.map((warehouse: any) => <option key={warehouse.id} value={warehouse.id}>{warehouse.name}</option>)}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <label className={labelCls}>تاريخ البدء<input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} className={`${inputCls} mt-0.5`} /></label>
              <label className={labelCls}>الاستحقاق<input type="date" value={form.dueDate} onChange={(e) => setForm({ ...form, dueDate: e.target.value })} className={`${inputCls} mt-0.5`} /></label>
            </div>
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className={inputCls}>
              <option value="">الفرع الافتراضي</option>
              {data.branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}
            </select>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <span className="font-bold text-ink-secondary">العمليات / مراكز العمل</span>
                <button type="button" className="text-primary" onClick={() => setOperations([...operations, { workCenterId: '', plannedMinutes: '' }])}>+ إضافة عملية</button>
              </div>
              {operations.map((op, index) => (
                <div key={index} className="grid grid-cols-[1fr_80px_28px] gap-1">
                  <select required value={op.workCenterId} onChange={(e) => setOperations(operations.map((o, i) => i === index ? { ...o, workCenterId: e.target.value } : o))} className={inputCls}>
                    <option value="">مركز العمل</option>
                    {operationCenters.map((wc) => <option key={wc.id} value={wc.id}>{wc.name}{!wc.isActive ? ' (غير نشط)' : ''}</option>)}
                  </select>
                  <input type="number" min="0" placeholder="دقائق" value={op.plannedMinutes} onChange={(e) => setOperations(operations.map((o, i) => i === index ? { ...o, plannedMinutes: e.target.value } : o))} className={inputCls} />
                  <button type="button" className="rounded-lg border border-line text-danger" onClick={() => setOperations(operations.filter((_, i) => i !== index))}>×</button>
                </div>
              ))}
            </div>

            <input placeholder="ملاحظات" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={inputCls} />

            <label className="flex items-center gap-2 rounded-lg bg-surface-muted px-2 py-1.5 text-[11px]">
              <input type="checkbox" checked={requiresApproval} disabled={autoApproval} onChange={(e) => setForm({ ...form, requiresApproval: e.target.checked })} />
              يتطلب اعتمادًا قبل الإطلاق
              {autoApproval && <span className="text-warning">(تلقائي: قيمة/أولوية عالية)</span>}
            </label>

            <div className="flex gap-2">
              <button type="button" className="flex flex-1 items-center justify-center gap-1 rounded-lg border border-line py-1.5 font-bold text-ink-secondary" onClick={calculateRequirements} disabled={previewBusy}>
                <PackageSearch className="h-3.5 w-3.5" /> حساب الاحتياجات
              </button>
              <button type="submit" className="flex flex-1 items-center justify-center gap-1 rounded-lg bg-primary py-1.5 font-bold text-white">
                <Plus className="h-3.5 w-3.5" /> إنشاء
              </button>
            </div>

            {preview && (
              <div className="space-y-2 rounded-lg border border-line p-2">
                <div className="flex flex-wrap items-center gap-2 text-[10px]">
                  <span className="rounded-full bg-surface-sunken px-2 py-0.5">قيمة تقديرية: {preview.estimatedValue.toLocaleString()}</span>
                  <span className={`rounded-full px-2 py-0.5 ${preview.totalDeficit > 0 ? 'bg-danger-soft text-danger' : 'bg-success-soft text-success'}`}>عجز المواد: {preview.totalDeficit.toLocaleString()}</span>
                  <span className={`rounded-full px-2 py-0.5 ${preview.centers.some((row) => row.days > 1) ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}`}>أيام الطاقة: {preview.centers[0]?.days.toFixed(1) ?? '0'}</span>
                </div>
                <div className="max-h-40 overflow-y-auto rounded border border-line">
                  <table className="ui-data-table erp-table--dense text-[10px]">
                    <caption className="sr-only">احتياجات المواد</caption>
                    <thead><tr><th>الخامة</th><th>مطلوب</th><th>متاح</th><th>عجز</th></tr></thead>
                    <tbody>
                      {preview.materials.map((row) => (
                        <tr key={row.productId}><td>{row.name}</td><td>{row.required}</td><td>{row.available}</td><td className={row.deficit ? 'font-bold text-danger' : 'text-success'}>{row.deficit}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <div className="max-h-32 overflow-y-auto rounded border border-line">
                  <table className="ui-data-table erp-table--dense text-[10px]">
                    <caption className="sr-only">الطاقة المطلوبة</caption>
                    <thead><tr><th>المركز</th><th>دقائق</th><th>سعة/يوم</th><th>أيام</th></tr></thead>
                    <tbody>
                      {preview.centers.map((row) => (
                        <tr key={row.id}><td>{row.name}{!row.active ? ' (غير نشط)' : ''}</td><td>{Math.round(row.requiredMinutes)}</td><td>{row.capacityPerDay}</td><td className={row.days > 1 ? 'font-bold text-danger' : ''}>{row.days.toFixed(1)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {!form.warehouseId && <p className="text-[10px] text-warning">اختر مخزنًا لحساب المتاح من كل خامة.</p>}
              </div>
            )}
          </form>
          </SourceGate>
        </div>
      )}

      {/* إلغاء */}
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
                void run(() => service.cancelOrder(target.id, cancelReason || undefined), 'تم إلغاء الأمر وتحرير الحجوزات.');
              }}
            >
              تأكيد الإلغاء
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          <p className="text-ink-secondary">سيتم إلغاء الأمر وتحرير المواد المحجوزة وتسوية التكاليف المرتبطة. لا يمكن استكمال التنفيذ بعد الإلغاء.</p>
          <input value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} placeholder="سبب الإلغاء" className={inputCls} />
        </div>
      </Modal>

      {/* رفض الاعتماد */}
      <Modal
        open={!!rejectTarget}
        onClose={() => setRejectTarget(null)}
        title="رفض اعتماد أمر الإنتاج"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setRejectTarget(null)}>عودة</button>
            <button
              type="button"
              className="rounded-lg bg-danger px-3 py-1.5 text-xs font-bold text-white"
              onClick={() => {
                if (!rejectTarget) return;
                const target = rejectTarget;
                setRejectTarget(null);
                void run(() => service.rejectProductionOrder(target.id, rejectReason || undefined), 'تم رفض الأمر.');
              }}
            >
              تأكيد الرفض
            </button>
          </div>
        }
      >
        <input value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="سبب الرفض" className={inputCls} />
      </Modal>

      {/* تعديل قبل الإطلاق فقط */}
      <Modal
        open={!!editTarget}
        onClose={() => setEditTarget(null)}
        title={`تعديل ${editTarget?.orderNumber || ''}`}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setEditTarget(null)}>عودة</button>
            <button
              type="button"
              className="rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white"
              onClick={() => {
                if (!editTarget) return;
                const target = editTarget;
                setEditTarget(null);
                void run(() => service.updateProductionOrder(target.id, {
                  priority: editForm.priority as any,
                  startDate: editForm.startDate || null,
                  dueDate: editForm.dueDate || null,
                  notes: editForm.notes || null,
                }), 'تم تحديث الأمر.');
              }}
            >
              حفظ
            </button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          <label className={labelCls}>الأولوية
            <select value={editForm.priority} onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })} className={`${inputCls} mt-0.5`}>
              {PRIORITY_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label className={labelCls}>البدء<input type="date" value={editForm.startDate} onChange={(e) => setEditForm({ ...editForm, startDate: e.target.value })} className={`${inputCls} mt-0.5`} /></label>
            <label className={labelCls}>الاستحقاق<input type="date" value={editForm.dueDate} onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })} className={`${inputCls} mt-0.5`} /></label>
          </div>
          <label className={labelCls}>ملاحظات<input value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} className={`${inputCls} mt-0.5`} /></label>
          <p className="text-[10px] text-muted">التعديل متاح للأوامر المخططة فقط؛ بعد الإطلاق تُدار التغييرات عبر إلغاء/إعادة إنشاء أو مسار التغيير الهندسي.</p>
        </div>
      </Modal>

      {/* استثناء الإطلاق */}
      <Modal
        open={!!releaseException}
        onClose={() => setReleaseException(null)}
        title="إطلاق باستثناء معتمد"
        description={releaseException?.order?.orderNumber}
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="rounded-lg border border-line px-3 py-1.5 text-xs" onClick={() => setReleaseException(null)}>عودة</button>
            <button type="button" className="rounded-lg bg-warning px-3 py-1.5 text-xs font-bold text-white" onClick={confirmReleaseException}>إطلاق بالاستثناء</button>
          </div>
        }
      >
        <div className="space-y-2 text-xs">
          <div className="rounded-lg bg-danger-soft p-2 text-danger">
            <div className="mb-1 flex items-center gap-1 font-black"><AlertTriangle className="h-3.5 w-3.5" /> الموانع الحالية</div>
            <ul className="list-inside list-disc">{releaseException?.blockers.map((blocker) => <li key={blocker}>{blocker}</li>)}</ul>
          </div>
          <div className="flex items-start gap-1 rounded-lg bg-surface-sunken p-2 text-[11px] text-muted">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            الاستثناء يُسجَّل في ملاحظات الأمر مع التاريخ والمستخدم والموانع، ثم يُطلق الأمر. استخدمه فقط بعد قرار رسمي.
          </div>
          <input value={exceptionReason} onChange={(e) => setExceptionReason(e.target.value)} placeholder="سبب الاستثناء (إلزامي)" className={inputCls} />
        </div>
      </Modal>
    </div>
  );
};
