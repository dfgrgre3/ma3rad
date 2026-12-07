import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { useNavigate } from 'react-router-dom';
import { ClipboardCheck, Plus, Search, X, Loader2, Trash2, Eye, RefreshCw, Truck, Send, Ban, CheckCircle2, Printer, Pencil } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useActivityPageCopy, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { PurchaseOrderService, PurchaseOrderRow, PurchaseOrderStatus } from '../../../services/domains/purchases/PurchaseOrderService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { OperationsService } from '../../../services/domains/operations/OperationsService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import type { Product, Supplier } from '../../../types';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { OperationalFieldsFilter, matchesOperationalFieldFilters, type OperationalFieldFilters } from '../../../components/products/OperationalFieldsFilter';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { printPurchaseOrder } from '../../../utils/purchases/printPurchaseOrder';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج.م';

const STATUS: Record<PurchaseOrderStatus, { label: string; color: string }> = {
  DRAFT: { label: 'مسودة', color: 'bg-surface-sunken text-ink-secondary border-line' },
  SENT: { label: 'مرسل للمورد', color: 'bg-accent-soft text-primary border-accent-border' },
  CONFIRMED: { label: 'مؤكد', color: 'bg-accent-soft text-primary border-accent-border' },
  PARTIAL: { label: 'استلام جزئي', color: 'bg-warning-soft text-warning border-warning-border' },
  RECEIVED: { label: 'مستلم', color: 'bg-success-soft text-success border-success-border' },
  CANCELLED: { label: 'ملغي', color: 'bg-danger-soft text-danger border-danger-border' },
};

type Line = { productId: string; quantityM2: number; unitCost: number; boxesCount: number };

export const PurchaseOrdersPage: React.FC = () => {
  const navigate = useNavigate();
  const pageCopy = useActivityPageCopy('purchaseOrders');
  const newPurchaseOrderLabel = useBusinessTerm('actions.newPurchaseOrder');
  const p = usePurchasingActivityCopy();
  const c = useSalesActivityCopy().common;
  const statusLabel = (s: PurchaseOrderStatus) =>
    s === 'DRAFT' ? p.statusDraft : s === 'SENT' ? p.statusSent : s === 'CONFIRMED' ? p.statusConfirmed
    : s === 'PARTIAL' ? p.statusPartial : s === 'RECEIVED' ? p.statusReceived : p.statusCancelled;
  const service = useMemo(() => new PurchaseOrderService(), []);
  const fieldService = useMemo(() => new OperationalFieldService(), []);
  const toast = useToast();
  const currentUser = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(currentUser, 'ui.purchases.orders.create');
  const canUpdate = PermissionService.can(currentUser, 'ui.purchases.orders.update');
  // قيود أقسام أوامر الشراء من المنصة المركزية — قائمة/أصناف/استلامات.
  const pageAccess = usePageAccess('/purchases/orders');
  const canViewList = pageAccess.allows('ui.purchases.orders.section.list.view');
  const canViewItems = pageAccess.allows('ui.purchases.orders.section.items.view');
  const canManageItems = pageAccess.allows('ui.purchases.orders.section.items.manage');
  const canViewReceipts = pageAccess.allows('ui.purchases.orders.section.receipts.view');

  const [rows, setRows] = useState<PurchaseOrderRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PurchaseOrderStatus>('ALL');
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [expectedDate, setExpectedDate] = useState('');
  const [notes, setNotes] = useState('');
  const [paymentTerms, setPaymentTerms] = useState('');
  const [discount, setDiscount] = useState(0);
  const [tax, setTax] = useState(0);
  const [shipping, setShipping] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([{ productId: '', quantityM2: 0, unitCost: 0, boxesCount: 0 }]);
  const [saving, setSaving] = useState(false);
  const [fields, setFields] = useState<OperationalFieldDefinition[]>([]);
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldFilters, setFieldFilters] = useState<OperationalFieldFilters>({});

  const load = useCallback(() => {
    setLoading(true);
    (async () => {
      try {
        const currentRows = await service.getAllOrdersAsync(search, statusFilter);
        setFields(fieldService.getDefinitions('purchase_orders'));
        const fieldValues = fieldService.getRecordValuesForRecords('purchase_orders', currentRows.map((row) => row.id));
        setRows(currentRows.filter((row) => matchesOperationalFieldFilters(row.id, fieldValues, fieldFilters)));
      }
      catch (e: any) { toast.error(e?.message || p.toastLoadError); }
      finally { setLoading(false); }
    })();
  }, [service, fieldService, search, statusFilter, setLoading, setFields, setRows, fieldFilters, toast]);

  useEffect(() => { load();   }, [statusFilter, fieldFilters, load]);

  // Document detail spec: orders open a dedicated detail page, not inline expansion.
  const openDetails = (row: PurchaseOrderRow) => {
    if (!canViewItems) { toast.warning(p.itemsDisabledWarning); return; }
    navigate(`/purchases/orders/${row.id}`);
  };

  const openModal = (editRow?: PurchaseOrderRow) => {
    try {
      setSuppliers(new SupplierService().getAllSuppliers());
      setWarehouses(new OperationsService().getWarehouses().map((w) => ({ id: w.id, name: w.name })));
      setProducts(new ProductService().getAllProducts());
      const full = editRow ? service.getOrderById(editRow.id) : null;
      if (editRow && !full) throw new Error(p.orderNotFound);
      setEditingId(full ? full.id : null);
      setSupplierId(full?.supplierId || ''); setWarehouseId(full?.warehouseId || '');
      setExpectedDate(full?.expectedDate || ''); setNotes(full?.notes || '');
      setPaymentTerms(full?.paymentTerms || '');
      setDiscount(full?.discountAmount || 0); setTax(full?.taxAmount || 0); setShipping(full?.shippingCost || 0);
      setLines(full
        ? full.items.map((i) => ({ productId: i.productId, quantityM2: i.quantityM2, unitCost: i.unitCost, boxesCount: i.boxesCount }))
        : [{ productId: '', quantityM2: 0, unitCost: 0, boxesCount: 0 }]);
      setValues({});
      setModalOpen(true);
    } catch (e: any) { toast.error(e?.message); }
  };

  const setLine = (idx: number, patch: Partial<Line>) => setLines((prev) => prev.map((line, i) => i === idx ? { ...line, ...patch } : line));

  const pickProduct = (idx: number, productId: string) => {
    const product = products.find((p) => p.id === productId);
    setLine(idx, { productId, unitCost: product?.costPrice || 0 });
  };

  const subtotal = lines.reduce((sum, line) => sum + (Number(line.quantityM2) || 0) * (Number(line.unitCost) || 0), 0);
  const grandTotal = subtotal - (Number(discount) || 0) + (Number(tax) || 0) + (Number(shipping) || 0);

  const printRow = (row: PurchaseOrderRow) => {
    try {
      const full = service.getOrderById(row.id);
      if (!full) throw new Error(p.orderNotFound);
      printPurchaseOrder(full);
    } catch (e: any) { toast.error(e?.message || p.toastPrintError); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) return toast.error(p.toastSelectSupplier);
    if (!warehouseId) return toast.error(p.toastSelectWarehouse);
    const items = lines.filter((line) => line.productId && Number(line.quantityM2) > 0);
    if (items.length === 0) return toast.error(p.toastAddItem);
    setSaving(true);
    try {
      fieldService.validateRecordValues('purchase_orders', values, editingId ? 'update' : 'create');
      const payload = {
        supplierId, warehouseId, expectedDate: expectedDate || undefined, notes: notes || undefined,
        paymentTerms: paymentTerms || undefined,
        discountAmount: Number(discount) || 0, taxAmount: Number(tax) || 0, shippingCost: Number(shipping) || 0,
        items: items.map((line) => ({
          productId: line.productId,
          quantityM2: Number(line.quantityM2),
          boxesCount: line.boxesCount || undefined,
          unitCost: Number(line.unitCost),
        })),
      };
      const created = editingId
        ? await routeCall('purchaseOrders.updateOrder', service, 'updateOrder', [editingId, payload])
        : await routeCall('purchaseOrders.createOrder', service, 'createOrder', [payload]);
      await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['purchase_orders', created.id, values, editingId ? 'update' : 'create'] as any);
      setValues({});
      toast.success(editingId ? p.toastUpdated : p.toastCreated);
      setModalOpen(false);
      load();
    } catch (err: any) {
      toast.error(err?.message || p.toastSaveError);
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (row: PurchaseOrderRow, status: PurchaseOrderStatus) => {
    try { await routeCall('purchaseOrders.updateStatus', service, 'updateStatus', [row.id, status]); load(); toast.success(p.toastStatusUpdated); }
    catch (e: any) { toast.error(e?.message); }
  };

  const receive = async (row: PurchaseOrderRow) => {
    if (!confirm(purchasingTpl(p.receiveConfirmTemplate, { order: row.orderNumber, invoice: p.purchaseInvoiceNoun, amount: fmt(row.totalAmount), supplier: row.supplierName || p.supplierObj }))) return;
    try {
      const invoice = await routeCall('purchaseOrders.receiveOrder', service, 'receiveOrder', [row.id]);
      toast.success(purchasingTpl(p.toastReceivedTemplate, { invoice: invoice.invoiceNumber }));
      load();
    } catch (e: any) { toast.error(e?.message); }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface px-6 pt-4">
        <PageHeader
          icon={<ClipboardCheck className="w-5 h-5" />}
          title={pageCopy?.title || 'أوامر الشراء'}
          description={pageCopy?.description || 'من أمر الشراء إلى فاتورة التوريد واستلام المخزون'}
          actions={<>
            <button onClick={load} className="p-2 rounded-xl border border-line bg-surface-muted text-ink-secondary hover:bg-surface-sunken" title={p.refreshLabel}>
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {canCreate && canManageItems && (
              <button onClick={() => openModal()} className="flex items-center gap-2 px-4 py-2 bg-warning hover:bg-warning text-white rounded-xl text-sm font-bold">
                <Plus className="w-4 h-4" /> {newPurchaseOrderLabel}
              </button>
            )}
          </>}
        />
      </div>

      {canViewList && (
      <div className="p-4 bg-surface border-b border-line flex flex-col sm:flex-row gap-3">
        <form onSubmit={(e) => { e.preventDefault(); load(); }} className="relative flex-1">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={p.searchPlaceholder} className="w-full pr-10 pl-4 py-2.5 bg-surface border border-line rounded-xl text-sm focus:outline-none focus:border-warning" />
        </form>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
          <option value="ALL">{p.allStatuses}</option>
          {Object.keys(STATUS).map((key) => <option key={key} value={key}>{statusLabel(key as PurchaseOrderStatus)}</option>)}
        </select>
        <OperationalFieldsFilter fields={fields} values={fieldFilters} onChange={setFieldFilters} />
      </div>
      )}

      {canViewList && (
      <div className="flex-1 overflow-auto p-6">
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-6 h-6 animate-spin text-warning" /></div>
        ) : (
          <div className="bg-surface border border-line rounded-xl overflow-hidden">
            <>
                        <DataTable
                          ariaLabel={p.purchaseOrderNoun + 'ات'}
                          rows={rows}
                          rowKey={(row) => row.id}
                          columns={[
                            { key: 'num', header: p.colNumber, render: (row) => <span className="font-mono font-bold text-warning">{row.orderNumber}</span> },
                            { key: 'date', header: p.colDate, render: (row) => <span className="text-muted">{row.date}</span> },
                            { key: 'supplier', header: p.colSupplier, render: (row) => <span className="font-semibold">{row.supplierName || '—'}</span> },
                            { key: 'warehouse', header: p.colWarehouse, render: (row) => <span className="text-ink-secondary">{row.warehouseName || '—'}</span> },
                            { key: 'expected', header: p.colExpected, render: (row) => <span className="text-muted">{row.expectedDate || '—'}</span> },
                            { key: 'items', header: p.colItems, render: (row) => row.itemsCount || 0 },
                            { key: 'total', header: p.colTotal, render: (row) => <span className="font-mono font-bold">{fmt(row.totalAmount)}</span> },
                            { key: 'status', header: p.colStatus, render: (row) => <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${STATUS[row.status].color}`}>{statusLabel(row.status)}</span> },
                            {
                              key: 'actions', header: p.colActions,
                              render: (row) => (
                                <div className="flex flex-wrap items-center gap-1">
                                  <button onClick={() => openDetails(row)} className="p-1.5 rounded-lg bg-surface-muted border border-line text-ink-secondary" title={p.actionDetails}><Eye className="w-3.5 h-3.5" /></button>
                                  <button onClick={() => printRow(row)} className="p-1.5 rounded-lg bg-surface-muted border border-line text-ink-secondary" title={p.actionPrint}><Printer className="w-3.5 h-3.5" /></button>
                                  {canUpdate && row.status === 'DRAFT' && <button onClick={() => openModal(row)} className="p-1.5 rounded-lg bg-surface-muted border border-line text-ink-secondary" title={p.actionEdit}><Pencil className="w-3.5 h-3.5" /></button>}
                                  {canUpdate && row.status === 'DRAFT' && <button onClick={() => changeStatus(row, 'SENT')} className="p-1.5 rounded-lg bg-accent-soft border border-accent-border text-primary" title={p.actionSend}><Send className="w-3.5 h-3.5" /></button>}
                                  {canUpdate && row.status === 'SENT' && <button onClick={() => changeStatus(row, 'CONFIRMED')} className="p-1.5 rounded-lg bg-accent-soft border border-accent-border text-primary" title={p.actionConfirm}><CheckCircle2 className="w-3.5 h-3.5" /></button>}
                                  {canCreate && canViewReceipts && !['RECEIVED', 'CANCELLED'].includes(row.status) && <button onClick={() => receive(row)} className="p-1.5 rounded-lg bg-success-soft border border-success-border text-success" title={p.actionReceive}><Truck className="w-3.5 h-3.5" /></button>}
                                  {canUpdate && !['RECEIVED', 'CANCELLED'].includes(row.status) && <button onClick={() => { if (confirm(`${p.actionCancel}؟`)) changeStatus(row, 'CANCELLED'); }} className="p-1.5 rounded-lg bg-danger-soft border border-danger-border text-danger" title={p.actionCancel}><Ban className="w-3.5 h-3.5" /></button>}
                                </div>
                              ),
                            },
                          ]}
                          emptyTitle={p.emptyOrders}
                        />
                      </>

          </div>
        )}
      </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-surface rounded-2xl border border-line shadow-2xl max-w-3xl w-full p-6 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold">{editingId ? p.modalEdit : p.modalNew}</h3>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
            </div>
            <form onSubmit={submit} className="space-y-3 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="font-bold text-ink block mb-1">{p.fieldSupplier} *</label>
                  <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    <option value="">{p.selectSupplier}</option>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{p.fieldWarehouse} *</label>
                  <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                    <option value="">{p.selectWarehouse}</option>
                    {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                  </select>
                </div>
                <div>
                  <label className="font-bold text-ink block mb-1">{p.fieldExpectedDate}</label>
                  <input type="date" value={expectedDate} onChange={(e) => setExpectedDate(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
                <div className="sm:col-span-3">
                  <label className="font-bold text-ink block mb-1">{p.fieldPaymentTerms}</label>
                  <input type="text" value={paymentTerms} onChange={(e) => setPaymentTerms(e.target.value)} placeholder="مثال: آجل 30 يوماً من الاستلام" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
                </div>
              </div>

              <div className="border border-line rounded-xl overflow-hidden">
                <DataTable
                                  ariaLabel={p.fieldItemsAria}
                                  rows={lines.map((line, i) => ({ ...line, _i: i }))}
                                  rowKey={(line) => String(line._i)}
                                  dense
                                  columns={[
                                    {
                                      key: 'product', header: p.colProduct,
                                      render: (line) => (
                                        <ProductPicker
                                          value={line.productId}
                                          selectedLabel={products.find((product) => product.id === line.productId)?.name}
                                          ariaLabel={`استعراض ${p.itemsNoun} ${p.purchaseOrderNoun} للسطر ${line._i + 1}`}
                                          onChange={(productId) => pickProduct(line._i, productId)}
                                        />
                                      ),
                                    },
                                    { key: 'qty', header: 'الكمية / الوحدة', render: (line) => <input type="number" min={0} step="0.01" value={line.quantityM2 || ''} onChange={(e) => setLine(line._i, { quantityM2: Number(e.target.value) || 0 })} placeholder={products.find((product) => product.id === line.productId) ? getProductUnitLabel(products.find((product) => product.id === line.productId)!) : 'الوحدة'} className="w-full px-2 py-1.5 bg-surface-muted border border-line rounded-lg font-mono" /> },
                                    { key: 'cost', header: 'تكلفة الوحدة', render: (line) => <input type="number" min={0} step="0.01" value={line.unitCost || ''} onChange={(e) => setLine(line._i, { unitCost: Number(e.target.value) || 0 })} className="w-full px-2 py-1.5 bg-surface-muted border border-line rounded-lg font-mono" /> },
                                    { key: 'boxes', header: 'الكراتين', render: (line) => <input type="number" min={0} step="0.01" disabled={products.find((product) => product.id === line.productId)?.productType === 'GENERAL'} value={line.boxesCount || ''} onChange={(e) => setLine(line._i, { boxesCount: Number(e.target.value) || 0 })} className="w-full px-2 py-1.5 bg-surface-muted border border-line rounded-lg font-mono disabled:bg-surface-sunken" /> },
                                    { key: 'total', header: p.colTotal, render: (line) => <span className="font-bold">{fmt((Number(line.quantityM2) || 0) * (Number(line.unitCost) || 0))}</span> },
                                    { key: 'actions', header: '', render: (line) => <button type="button" onClick={() => setLines((prev) => prev.length > 1 ? prev.filter((_, i) => i !== line._i) : prev)} className="p-1 text-muted hover:text-danger"><Trash2 className="w-3.5 h-3.5" /></button> },
                                  ]}
                                />

                <div className="p-2 border-t border-line">
                  <button type="button" onClick={() => setLines((prev) => [...prev, { productId: '', quantityM2: 0, unitCost: 0, boxesCount: 0 }])} className="text-[11px] font-bold text-warning hover:text-warning flex items-center gap-1"><Plus className="w-3 h-3" /> إضافة صنف</button>
                </div>
              </div>

              <div><label className="font-bold text-ink block mb-1">ملاحظات</label><textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" /></div>
              <OperationalFieldsForm fields={fields} values={values} onChange={setValues} title="بيانات إضافية لأمر الشراء" />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div><label className="font-bold text-ink block mb-1">الخصم</label><input type="number" min={0} step="0.01" value={discount || ''} onChange={(e) => setDiscount(Number(e.target.value) || 0)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
                <div><label className="font-bold text-ink block mb-1">الضريبة</label><input type="number" min={0} step="0.01" value={tax || ''} onChange={(e) => setTax(Number(e.target.value) || 0)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
                <div><label className="font-bold text-ink block mb-1">الشحن</label><input type="number" min={0} step="0.01" value={shipping || ''} onChange={(e) => setShipping(Number(e.target.value) || 0)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              </div>

              <div className="flex items-center justify-between bg-warning-soft border border-warning-border rounded-xl px-4 py-3">
                <span className="text-xs font-bold text-warning">الإجمالي النهائي (إجمالي الأصناف {fmt(subtotal)})</span>
                <span className="text-lg font-black text-warning">{fmt(grandTotal)}</span>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-line">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">{c.cancelLabel}</button>
                <button type="submit" disabled={saving} className="px-5 py-2 bg-warning hover:bg-warning text-white font-bold rounded-xl flex items-center gap-2">
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {c.saveLabel} {p.purchaseOrderNoun}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
