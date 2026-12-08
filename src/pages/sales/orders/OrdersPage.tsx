import { routeCall } from '../../../services/domains/lan/LanClientService';
import { RecordVersion } from '../../../services/shared/optimisticLock';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PricingService } from '../../../services/domains/sales/PricingService';
import { OrderService, Order, OrderStatus, OrderStats, OrderStatusEntry } from '../../../services/domains/sales/OrderService';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import { CustomerService } from '../../../services/domains/customers/CustomerService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { PrintService } from '../../../services/shared/PrintService';
import { Customer, Product, Warehouse, PaymentType } from '../../../types';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import {
  basePriceFromUnitPrice, convertQuantity, pricePerUnit,
} from '../../../utils/products/uom';
import { openWhatsAppChat } from '../../../utils/shared/externalLinks';
import { PAGE_SIZE, emptyForm, fmt, FormState, Line } from '../../../types/sales/ordersPage';
import { buildOrderExportRows } from './helpers';
import { OrdersHeader } from './OrdersHeader';
import { OrdersStats } from './OrdersStats';
import { OrdersFilters } from './OrdersFilters';
import { OrdersTable } from './OrdersTable';
import { OrderFormModal } from './OrderFormModal';
import { OrderDetailModal } from './OrderDetailModal';
import { DeliveryModal } from './DeliveryModal';
import { TimelineModal } from './TimelineModal';
import { ConvertInvoiceModal } from './ConvertInvoiceModal';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsFilter, matchesOperationalFieldFilters, type OperationalFieldFilters } from '../../../components/products/OperationalFieldsFilter';
import { SavedFiltersMenu } from '../../../components/ui/SavedFiltersMenu';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';

import { useToast } from '../../../components/ui/Toast';
export const OrdersPage: React.FC = () => {
  const toast = useToast();
  const copy = useSalesActivityCopy();
  const ord = copy.orders;
  const c = copy.common;
  const service = useMemo(() => new OrderService(), []);
  const customerService = useMemo(() => new CustomerService(), []);
  const productService = useMemo(() => new ProductService(), []);
  const inventoryService = useMemo(() => new InventoryService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const manufacturingService = useMemo(() => createRoutedManufacturingService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const user = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(user, 'ui.orders.orders.create');
  const canUpdate = PermissionService.can(user, 'ui.orders.orders.update');
  const canApprove = PermissionService.can(user, 'ui.orders.orders.approve');
  const canDelete = PermissionService.can(user, 'ui.orders.orders.delete');
  const canSendToProduction = PermissionService.can(user, 'manufacturing.orders.create')
    || PermissionService.can(user, 'manufacturing.manage');
  const canReschedule = PermissionService.can(user, 'orders.reschedule');

  const [docPreview, setDocPreview] = useState<{
    title: string;
    subtitle?: string;
    fileName: string;
    html: string;
    excel?: () => void;
  } | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [stats, setStats] = useState<OrderStats | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [salesReps, setSalesReps] = useState<ReturnType<typeof EmployeeService.getSalesReps>>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | OrderStatus>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  /** ETag of the order when the form was opened (BR-027). */
  const [editingVersion, setEditingVersion] = useState<number | undefined>(undefined);
  const [form, setForm] = useState<FormState>(emptyForm());
  const [saving, setSaving] = useState(false);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [fieldFilters, setFieldFilters] = useState<OperationalFieldFilters>({});
  const [valuesByOrder, setValuesByOrder] = useState<Record<string, Record<string, string>>>({});

  const [detail, setDetail] = useState<Order | null>(null);
  const [timeline, setTimeline] = useState<{ order: Order; entries: OrderStatusEntry[] } | null>(null);
  const [deliveryTarget, setDeliveryTarget] = useState<Order | null>(null);
  const [deliveryLines, setDeliveryLines] = useState<Record<string, number>>({});
  const [deliveryNote, setDeliveryNote] = useState('');
  const [convertTarget, setConvertTarget] = useState<Order | null>(null);
  const [convertPaymentType, setConvertPaymentType] = useState<PaymentType>('CREDIT');
  const [convertPaid, setConvertPaid] = useState('');
  const [convertNotes, setConvertNotes] = useState('');

  const [deliveryDateTarget, setDeliveryDateTarget] = useState<Order | null>(null);
  const [deliveryDateValue, setDeliveryDateValue] = useState('');
  const [noteTarget, setNoteTarget] = useState<Order | null>(null);
  const [noteText, setNoteText] = useState('');

  const load = useCallback(() => {
    setLoading(true);
    try {
      const allOrders = service.getOrders(search.trim(), statusFilter, dateFrom || undefined, dateTo || undefined);
      setOperationalFields(operationalFieldService.getDefinitions('orders'));
      const valueMap = operationalFieldService.getRecordValuesForRecords('orders', allOrders.map((order) => order.id));
      setValuesByOrder(valueMap);
      setOrders(allOrders.filter((order) => matchesOperationalFieldFilters(order.id, valueMap, fieldFilters)));
      setStats(service.getStats());
      setError(null);
    } catch (e: any) {
      setError(e?.message || ord.loadError);
    } finally {
      setLoading(false);
    }
  }, [service, operationalFieldService, search, statusFilter, dateFrom, dateTo, fieldFilters, ord.loadError]);

  useEffect(() => { load(); }, [load]);
  // Deep link from the customer page: /orders?customerId=... opens a prefilled new order.
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const presetCustomerId = searchParams.get('customerId');
  useEffect(() => {
    if (!presetCustomerId) return;
    try {
      const whs = loadReferences();
      setEditingId(null);
      setForm({ ...emptyForm(), customerId: presetCustomerId, warehouseId: whs.find((w) => w.isDefault)?.id || whs[0]?.id || '' });
      setOperationalFieldValues({});
      setFormOpen(true);
    } catch (e: any) { toast.error(e?.message || ord.toastLoadDataError); }
    setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presetCustomerId]);
  useEffect(() => { setPage(1); }, [search, statusFilter, dateFrom, dateTo]);
  useEffect(() => {
    const branchId = warehouses.find((w) => w.id === form.warehouseId)?.branchId;
    setSalesReps(EmployeeService.getSalesReps(branchId));
  }, [form.warehouseId, warehouses]);

  const totalPages = Math.max(1, Math.ceil(orders.length / PAGE_SIZE));
  const pageItems = orders.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const loadReferences = () => {
    setCustomers(customerService.getAllCustomers());
    setProducts(productService.getAllProducts());
    const whs = inventoryService.getAllWarehouses();
    setWarehouses(whs);
    setSalesReps(EmployeeService.getSalesReps());
    return whs;
  };

  const openCreate = () => {
    try {
      const whs = loadReferences();
      setEditingId(null);
      setForm({ ...emptyForm(), warehouseId: whs.find((w) => w.isDefault)?.id || whs[0]?.id || '' });
      setOperationalFieldValues({});
      setFormOpen(true);
    } catch (e: any) { toast.error(e?.message || ord.toastLoadDataError); }
  };

  const openEdit = (order: Order) => {
    try {
      loadReferences();
      const full = service.getOrder(order.id) || order;
      setEditingId(order.id);
      setEditingVersion(RecordVersion.get('orders', order.id));
      setForm({
        customerId: full.customerId,
        warehouseId: full.warehouseId,
        salesRepId: full.salesRepId || '',
        deliveryDate: full.expectedDeliveryDate || '',
        notes: full.notes || '',
        shipping: String(full.shippingCost || ''),
        discount: String(full.discountAmount || ''),
        tax: String(full.taxAmount || ''),
        lines: (full.items || []).map((i) => ({
          productId: i.productId,
          uom: i.baseUnit || 'M2',
          quantity: i.quantityM2,
          unitPrice: i.unitPrice,
          discountAmount: i.discountAmount || 0,
        })),
      });
      setOperationalFieldValues(operationalFieldService.getRecordValues('orders', order.id));
      setFormOpen(true);
    } catch (e: any) { toast.error(e?.message || ord.toastLoadDataError); }
  };

  const setLine = (idx: number, patch: Partial<Line>) =>
    setForm((prev) => ({ ...prev, lines: prev.lines.map((l, i) => (i === idx ? { ...l, ...patch } : l)) }));

  /** Price from the customer's assigned price list / overrides, falling back to the product base price. */
  const resolveCustomerPrice = (productId: string, fallback: number) => {
    if (!form.customerId) return fallback;
    try {
      const eff = new PricingService().getEffectivePrice(productId, form.customerId, 0).priceM2;
      return eff > 0 ? eff : fallback;
    } catch { return fallback; }
  };

  const pickProduct = (idx: number, productId: string) => {
    const p = products.find((x) => x.id === productId);
    setLine(idx, {
      productId,
      uom: p ? (p.baseUnit || 'M2') : '',
      unitPrice: p ? resolveCustomerPrice(p.id, p.sellingPriceM2 || 0) : 0,
    });
  };

  /** Switch the line unit while keeping the same effective base-unit price. */
  const changeLineUnit = (idx: number, unit: string) => {
    const line = form.lines[idx];
    const product = products.find((p) => p.id === line.productId);
    if (!product) return setLine(idx, { uom: unit });
    const basePrice = basePriceFromUnitPrice(line.unitPrice, line.uom || product.baseUnit || 'M2', product);
    const converted = pricePerUnit(basePrice, unit, product);
    setLine(idx, { uom: unit, unitPrice: Math.round(converted * 100) / 100 });
  };

  const lineBaseQuantity = (line: Line) => {
    const product = products.find((p) => p.id === line.productId);
    if (!product || !line.uom) return line.quantity;
    try {
      return convertQuantity(line.quantity, line.uom, product.baseUnit || 'M2', product);
    } catch {
      return line.quantity;
    }
  };

  const stockOf = (productId: string, warehouseId: string): number => {
    if (!productId || !warehouseId) return 0;
    try {
      const stock = inventoryService.getProductStock(productId, warehouseId);
      return Math.max(0, Number(stock?.availableM2 ?? stock?.quantityM2 ?? 0));
    } catch { return 0; }
  };

  const subtotal = form.lines.reduce((s, l) => s + l.quantity * l.unitPrice - (l.discountAmount || 0), 0);
  const total = Math.max(0, subtotal - (Number(form.discount) || 0) + (Number(form.tax) || 0) + (Number(form.shipping) || 0));

  const submitForm = async (e: React.FormEvent) => {
    e.preventDefault();
    const items = form.lines.filter((l) => l.productId && l.quantity > 0);
    if (!form.customerId) return toast.warning(ord.toastSelectCustomer);
    if (!form.warehouseId) return toast.warning(ord.toastSelectWarehouse);
    if (items.length === 0) return toast.warning(ord.toastAddLine);
    const creditCustomer = customers.find((c) => c.id === form.customerId);
    if (creditCustomer && creditCustomer.creditLimit > 0
      && Number(creditCustomer.currentBalance || 0) + total > creditCustomer.creditLimit) {
      if (!window.confirm(salesTpl(ord.toastCreditConfirmTemplate, { total: fmt(total), customer: creditCustomer.name, limit: fmt(creditCustomer.creditLimit) }))) return;
    }
    setSaving(true);
    try {
      operationalFieldService.validateRecordValues(
        'orders', operationalFieldValues, editingId ? 'update' : 'create', editingId || undefined,
      );
      const payload = {
        customerId: form.customerId,
        warehouseId: form.warehouseId,
        salesRepId: form.salesRepId,
        expectedDeliveryDate: form.deliveryDate || undefined,
        notes: form.notes || undefined,
        shippingCost: Number(form.shipping) || 0,
        discountAmount: Number(form.discount) || 0,
        taxAmount: Number(form.tax) || 0,
        items: items.map((l) => ({
          productId: l.productId,
          quantityM2: 0,
          quantity: l.quantity,
          uom: l.uom || undefined,
          unitPrice: l.unitPrice,
          discountAmount: l.discountAmount || 0,
        })),
      };
      if (editingId) {
        await routeCall('orders.updateOrder', service, 'updateOrder', [editingId, { ...payload, expectedVersion: editingVersion }]);
        await routeCall('operationalFields.setRecordValues', operationalFieldService, 'setRecordValues', ['orders', editingId, operationalFieldValues, 'update']);
      } else {
        const created = await routeCall('orders.createOrder', service, 'createOrder', [payload]);
        await routeCall('operationalFields.setRecordValues', operationalFieldService, 'setRecordValues', ['orders', created.id, operationalFieldValues, 'create']);
      }
      setFormOpen(false);
      load();
    } catch (err: any) {
      toast.error(err?.message || ord.toastSaveError);
    } finally {
      setSaving(false);
    }
  };

  const advance = async (order: Order) => {
    const next: Partial<Record<OrderStatus, OrderStatus>> = {
      PENDING: 'CONFIRMED', CONFIRMED: 'PROCESSING',
    };
    const target = next[order.status];
    if (!target) return;
    try { await routeCall('orders.updateStatus', service, 'updateStatus', [order.id, target]); load(); setDetail(null); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const setStatus = async (order: Order, status: OrderStatus) => {
    try { await routeCall('orders.updateStatus', service, 'updateStatus', [order.id, status]); load(); setDetail(null); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const cancel = async (order: Order) => {
    if (!window.confirm(salesTpl(ord.cancelConfirmTemplate, { orderNumber: order.orderNumber }))) return;
    try { await routeCall('orders.cancelOrder', service, 'cancelOrder', [order.id]); load(); setDetail(null); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const openTimeline = (order: Order) => {
    const full = service.getOrder(order.id) || order;
    setTimeline({ order: full, entries: service.getStatusHistory(order.id) });
  };

  const openDelivery = (order: Order) => {
    const full = service.getOrder(order.id) || order;
    const init: Record<string, number> = {};
    (full.items || []).forEach((item) => {
      const remaining = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
      init[item.id] = remaining;
    });
    setDeliveryTarget(full);
    setDeliveryLines(init);
    setDeliveryNote('');
  };

  const submitDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryTarget) return;
    const lines = Object.entries(deliveryLines)
      .map(([itemId, quantityM2]) => ({ itemId, quantityM2: Number(quantityM2) || 0 }))
      .filter((line) => line.quantityM2 > 0);
    if (lines.length === 0) return toast.warning(ord.toastDeliveryQty);
    setSaving(true);
    try {
      await routeCall('orders.recordDelivery', service, 'recordDelivery', [deliveryTarget.id, lines, deliveryNote || undefined]);
      setDeliveryTarget(null);
      setDetail(null);
      load();
      toast.success(ord.toastDeliverySaved);
    } catch (err: any) {
      toast.error(err?.message || ord.toastDeliveryError);
    } finally {
      setSaving(false);
    }
  };

  const removeOrder = async (order: Order) => {
    if (!window.confirm(salesTpl(ord.deleteCancelledConfirmTemplate, { orderNumber: order.orderNumber }))) return;
    try { await routeCall('orders.deleteCancelledOrder', service, 'deleteCancelledOrder', [order.id]); load(); setDetail(null); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const shareOnWhatsApp = (order: Order) => {
    const text = salesTpl(ord.whatsappTextTemplate, {
      customer: order.customerName || '',
      number: order.orderNumber,
      date: order.date,
      total: fmt(order.totalAmount),
      delivery: order.expectedDeliveryDate ? `موعد التسليم المتوقع: ${order.expectedDeliveryDate}\n` : '',
    });
    openWhatsAppChat(order.customerPhone || '', text);
  };

  const openConvert = (order: Order) => {
    const full = service.getOrder(order.id) || order;
    setConvertTarget(full);
    setConvertPaymentType('CREDIT');
    setConvertPaid('0');
    setConvertNotes('');
  };

  const submitConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget) return;
    setSaving(true);
    try {
      const invoice = await routeCall('orders.convertToInvoice', service, 'convertToInvoice', [convertTarget.id, {
        paymentType: convertPaymentType,
        paidAmount: Number(convertPaid) || 0,
        notes: convertNotes || undefined,
      }]);
      setConvertTarget(null);
      setDetail(null);
      load();
      toast.success(salesTpl(ord.toastInvoiceIssuedTemplate, { number: invoice.invoiceNumber }));
    } catch (err: any) {
      toast.error(err?.message || ord.toastInvoiceError);
    } finally {
      setSaving(false);
    }
  };

  // Document detail spec: large transactions open a dedicated detail page,
  // not a modal. The OrderDetailModal remains for any legacy caller.
  const openDetail = (order: Order) => navigate(`/orders/${order.id}`);

  const openDeliveryDateEdit = (order: Order) => {
    const full = service.getOrder(order.id) || order;
    setDeliveryDateTarget(full);
    setDeliveryDateValue(full.expectedDeliveryDate || '');
  };

  const submitDeliveryDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryDateTarget) return;
    setSaving(true);
    try {
      await routeCall('orders.updateExpectedDeliveryDate', service, 'updateExpectedDeliveryDate', [deliveryDateTarget.id, deliveryDateValue || null]);
      setDeliveryDateTarget(null);
      setDetail(null);
      load();
      toast.success(ord.toastDeliveryDateSaved);
    } catch (err: any) {
      toast.error(err?.message || ord.toastDeliveryDateError);
    } finally {
      setSaving(false);
    }
  };

  const openNote = (order: Order) => {
    const full = service.getOrder(order.id) || order;
    setNoteTarget(full);
    setNoteText('');
  };

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTarget) return;
    setSaving(true);
    try {
      await routeCall('orders.addOrderNote', service, 'addOrderNote', [noteTarget.id, noteText]);
      setNoteTarget(null);
      load();
      toast.success(ord.toastNoteSaved);
    } catch (err: any) {
      toast.error(err?.message || ord.toastNoteError);
    } finally {
      setSaving(false);
    }
  };

  /** Sends each order line's production need to manufacturing (dedup handled by the service). */
  const sendNeedsToProduction = async (order: Order) => {
    const full = service.getOrder(order.id) || order;
    let created = 0;
    let skipped = 0;
    let failed = 0;
    const errors: string[] = [];
    for (const item of full.items || []) {
      try {
        await manufacturingService.createProductionOrderFromSalesItem(item.id, {
          dueDate: full.expectedDeliveryDate || undefined,
        });
        created += 1;
      } catch (err: any) {
        const message = err?.message || '';
        if (message.includes('بالفعل') || message.includes('قائمة مواد') || message.includes('BOM')) {
          skipped += 1;
        } else {
          failed += 1;
          errors.push(`${item.productName}: ${message}`);
        }
      }
    }
    load();
    if (created > 0) toast.success(salesTpl(ord.toastProductionCreatedTemplate, { count: created }));
    if (skipped > 0) toast.warning(salesTpl(ord.toastProductionSkippedTemplate, { count: skipped }));
    if (failed > 0) toast.error(errors.slice(0, 3).join(' | ') || ord.toastProductionFailed);
    if (created === 0 && skipped === 0 && failed === 0) toast.warning(ord.toastNoLines);
  };

  const printOrder = (order: Order) => {
    const full = service.getOrder(order.id);
    if (full) printService.printOrder(full);
  };

  const exportRows = () => buildOrderExportRows(orders).map((row, index) => ({
    ...row,
    ...(operationalFieldService.getRecordValuesForExport('orders', [orders[index].id])[orders[index].id] || {}),
  }));

  const doExport = (_kind: 'excel' | 'pdf') => {
    const options = {
      title: ord.exportTitle,
      subtitle: salesTpl(ord.exportSubtitleTemplate, { count: orders.length }),
      columns: [
        { key: 'orderNumber', label: ord.exportColNumber },
        { key: 'date', label: ord.exportColDate },
        { key: 'customer', label: ord.exportColCustomer },
        { key: 'phone', label: ord.exportColPhone },
        { key: 'warehouse', label: ord.exportColWarehouse },
        { key: 'delivery', label: ord.exportColDelivery },
        { key: 'items', label: ord.exportColItems },
        { key: 'total', label: c.totalLabel },
        { key: 'status', label: ord.exportColStatus },
        { key: 'invoice', label: ord.exportColInvoice },
        ...operationalFields.map((field) => ({ key: field.name, label: field.name })),
      ],
      rows: exportRows(),
      fileName: 'sales-orders',
      permission: 'orders.export',
    };
    setDocPreview({
      title: ord.exportPreviewTitle,
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <OrdersHeader canCreate={canCreate} onExport={doExport} onCreate={openCreate} />

      <div className="p-4 bg-surface border-b border-line space-y-3">
        <OrdersStats stats={stats} />

        <OrdersFilters
          search={search}
          statusFilter={statusFilter}
          dateFrom={dateFrom}
          dateTo={dateTo}
          loading={loading}
          onSearchChange={setSearch}
          onStatusChange={setStatusFilter}
          onDateFromChange={setDateFrom}
          onDateToChange={setDateTo}
          onRefresh={load}
        />
        <OperationalFieldsFilter fields={operationalFields} values={fieldFilters} onChange={setFieldFilters} />
        <div className="flex justify-end">
          <SavedFiltersMenu
            scope="/orders"
            getFilters={() => ({ search, status: statusFilter, dateFrom, dateTo })}
            onApply={(f) => {
              setSearch(f.search ?? '');
              setStatusFilter((f.status as typeof statusFilter) ?? 'ALL');
              setDateFrom(f.dateFrom ?? '');
              setDateTo(f.dateTo ?? '');
            }}
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? <div className="py-16 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-primary" /></div> : (
          <OrdersTable
            orders={orders}
            pageItems={pageItems}
            page={page}
            totalPages={totalPages}
            pageSize={PAGE_SIZE}
            canCreate={canCreate}
            canUpdate={canUpdate}
            canApprove={canApprove}
            canDelete={canDelete}
            onViewDetails={openDetail}
            onPrintOrder={printOrder}
            onOpenTimeline={openTimeline}
            onShareOnWhatsApp={shareOnWhatsApp}
            onEditOrder={openEdit}
            onOpenDelivery={openDelivery}
            onOpenConvert={openConvert}
            onRemoveOrder={removeOrder}
            operationalFields={operationalFields}
            valuesByOrder={valuesByOrder}
            onPrevPage={() => setPage((p) => Math.max(1, p - 1))}
            onNextPage={() => setPage((p) => Math.min(totalPages, p + 1))}
          />
        )}
      </div>

      {/* Create / edit modal */}
      {formOpen && (
        <OrderFormModal
          editingId={editingId}
          form={form}
          setForm={setForm}
          customers={customers}
          products={products}
          warehouses={warehouses}
          salesReps={salesReps}
          saving={saving}
          onClose={() => setFormOpen(false)}
          onSubmit={submitForm}
          setLine={setLine}
          pickProduct={pickProduct}
          changeLineUnit={changeLineUnit}
          lineBaseQuantity={lineBaseQuantity}
          stockOf={stockOf}
          total={total}
          operationalFields={operationalFields}
          operationalFieldValues={operationalFieldValues}
          onOperationalFieldValuesChange={setOperationalFieldValues}
        />
      )}

      {/* Detail modal */}
      {detail && (
        <OrderDetailModal
          order={detail}
          canUpdate={canUpdate}
          canApprove={canApprove}
          onClose={() => setDetail(null)}
          onPrint={printOrder}
          onShareOnWhatsApp={shareOnWhatsApp}
          onOpenTimeline={openTimeline}
          onOpenDelivery={openDelivery}
          onAdvance={advance}
          onSetStatus={setStatus}
          onOpenConvert={openConvert}
          onCancel={cancel}
          canSendToProduction={canSendToProduction}
          canReschedule={canReschedule}
          onUpdateDeliveryDate={openDeliveryDateEdit}
          onAddNote={openNote}
          onSendToProduction={sendNeedsToProduction}
          operationalFields={operationalFields}
          operationalFieldValues={operationalFieldService.getRecordValues('orders', detail.id)}
        />
      )}

      {/* Delivery modal */}
      {deliveryTarget && (
        <DeliveryModal
          target={deliveryTarget}
          lines={deliveryLines}
          setLines={setDeliveryLines}
          note={deliveryNote}
          setNote={setDeliveryNote}
          saving={saving}
          batchSummaryItems={detail?.items}
          onClose={() => setDeliveryTarget(null)}
          onSubmit={submitDelivery}
        />
      )}

      {/* Timeline / tracking modal */}
      {timeline && (
        <TimelineModal
          order={timeline.order}
          entries={timeline.entries}
          onClose={() => setTimeline(null)}
          canUpdate={canUpdate}
          canSendToProduction={canSendToProduction}
          canReschedule={canReschedule}
          onUpdateDeliveryDate={openDeliveryDateEdit}
          onAddNote={openNote}
          onSendToProduction={sendNeedsToProduction}
        />
      )}

      {/* Delivery date edit modal */}
      {deliveryDateTarget && (
        <form onSubmit={submitDeliveryDate} className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeliveryDateTarget(null); }}>
          <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-black text-ink mb-1">{salesTpl(ord.deliveryDateTitleTemplate, { orderNumber: deliveryDateTarget.orderNumber })}</h3>
            <p className="text-[11px] text-muted mb-4">{ord.deliveryDateCustomerLabel}: {deliveryDateTarget.customerName || '—'}</p>
            <label className="font-bold text-ink block mb-1 text-xs">{ord.deliveryDateLabel}</label>
            <input type="date" value={deliveryDateValue} onChange={(e) => setDeliveryDateValue(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line mb-4" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeliveryDateTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">{c.cancelLabel}</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {ord.saveDateLabel}</button>
            </div>
          </div>
        </form>
      )}

      {/* Order note modal */}
      {noteTarget && (
        <form onSubmit={submitNote} className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setNoteTarget(null); }}>
          <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-black text-ink mb-1">{salesTpl(ord.noteTitleTemplate, { orderNumber: noteTarget.orderNumber })}</h3>
            <p className="text-[11px] text-muted mb-4">{ord.noteHint}</p>
            <textarea rows={3} value={noteText} onChange={(e) => setNoteText(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line mb-4 text-xs" placeholder={ord.notePlaceholder} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoteTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">{c.cancelLabel}</button>
              <button type="submit" disabled={saving || !noteText.trim()} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {ord.saveNoteLabel}</button>
            </div>
          </div>
        </form>
      )}

      {/* Convert modal */}
      {convertTarget && (
        <ConvertInvoiceModal
          target={convertTarget}
          paymentType={convertPaymentType}
          setPaymentType={setConvertPaymentType}
          paid={convertPaid}
          setPaid={setConvertPaid}
          notes={convertNotes}
          setNotes={setConvertNotes}
          saving={saving}
          onClose={() => setConvertTarget(null)}
          onSubmit={submitConvert}
        />
      )}

      {docPreview && (
        <DocumentPreviewModal
          title={docPreview.title}
          subtitle={docPreview.subtitle}
          fileName={docPreview.fileName}
          html={docPreview.html}
          onClose={() => setDocPreview(null)}
          onDownloadExcel={docPreview.excel}
        />
      )}
    </div>
  );
};
