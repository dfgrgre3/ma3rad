import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { DataTable } from '../../../components/ui/DataTable';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { CalendarDays, Check, ChevronDown, Clock3, PackageCheck, Search, Truck, Warehouse } from 'lucide-react';
import { PurchaseOrderService, PurchaseOrderRow, PurchaseOrderItem } from '../../../services/domains/purchases/PurchaseOrderService';
import { useToast } from '../../../components/ui/Toast';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { exportToExcel, exportToPdf } from '../../../utils/export/export';
import { localDateString } from '../../../utils/shared/date';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

type IncomingOrder = PurchaseOrderRow & { items: PurchaseOrderItem[] };
const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);
const left = (item: PurchaseOrderItem) => Math.max(0, item.quantityM2 - item.receivedM2);

export const IncomingProductsPage: React.FC = () => {
  const service = useMemo(() => new PurchaseOrderService(), []);
  const fieldService = useMemo(() => new OperationalFieldService(), []);
  const toast = useToast();
  const p = usePurchasingActivityCopy();
  const [orders, setOrders] = useState<IncomingOrder[]>([]);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [valuesByOrder, setValuesByOrder] = useState<Record<string, Record<string, string>>>({});
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [supplierFilter, setSupplierFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [expanded, setExpanded] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<IncomingOrder | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [receiptNotes, setReceiptNotes] = useState('');

  const load = useCallback(() => {
    const rows = service.getAllOrders('', 'ALL').filter((row) => ['SENT', 'CONFIRMED', 'PARTIAL'].includes(row.status));
    const ordersWithItems = rows.map((row) => service.getOrderById(row.id)).filter((row): row is IncomingOrder => Boolean(row));
    setOrders(ordersWithItems);
    setOperationalFields(fieldService.getDefinitions('purchase_orders'));
    setValuesByOrder(fieldService.getRecordValuesForExport('purchase_orders', ordersWithItems.map((order) => order.id)));
  }, [service, fieldService]);
  useEffect(() => { load(); }, [load]);
  const today = localDateString();
  const filtered = orders.filter((o) => `${o.orderNumber} ${o.supplierName || ''} ${o.warehouseName || ''} ${o.items.map((i) => `${i.productName} ${i.productCode || ''} ${i.barcode || ''}`).join(' ')}`.toLocaleLowerCase().includes(search.toLocaleLowerCase()) && (!overdueOnly || Boolean(o.expectedDate && o.expectedDate < today)) && (!supplierFilter || o.supplierId === supplierFilter) && (!warehouseFilter || o.warehouseId === warehouseFilter) && (statusFilter === 'ALL' || o.status === statusFilter) && (!dateFrom || Boolean(o.expectedDate && o.expectedDate >= dateFrom)) && (!dateTo || Boolean(o.expectedDate && o.expectedDate <= dateTo)));
  const canUpdate = PermissionService.can(AuthService.getCurrentUser(), 'ui.purchases.incoming.update');
  const updateFollowUp = async (order: IncomingOrder, date: string, notes: string) => { try { await routeCall('purchaseOrders.updateFollowUp', service, 'updateFollowUp', [order.id, date || null, notes]); load(); toast.success(p.inToastFollowUp); } catch (e: any) { toast.error(e?.message || p.inToastFollowUpError); } };
  const exportRows = () => filtered.flatMap(order => order.items.filter(item => left(item)>0).map(item => ({
    order: order.orderNumber,
    supplier: order.supplierName,
    phone: order.supplierPhone,
    product: item.productName,
    code: item.productCode,
    quantity: item.quantityM2,
    received: item.receivedM2,
    remaining: left(item),
    unit: getProductUnitLabel(item),
    cost: item.unitCost,
    remainingValue: left(item) * item.unitCost,
    warehouse: order.warehouseName,
    expected: order.expectedDate,
    status: order.status,
    ...(valuesByOrder[order.id] || {}),
  })));
  const report = (format:'excel'|'pdf') => {
    const options = {
      title: p.inReportTitle,
      columns: [
        { key: 'order', label: p.inColOrder }, { key: 'supplier', label: p.supplierSingular },
        { key: 'phone', label: p.inColPhone }, { key: 'product', label: p.colProduct },
        { key: 'code', label: p.inColCode }, { key: 'quantity', label: p.inColQuantity },
        { key: 'received', label: p.inColReceived }, { key: 'remaining', label: p.inColRemaining },
        { key: 'unit', label: p.inColUnit }, { key: 'cost', label: p.inColCost },
        { key: 'remainingValue', label: p.inColRemainingValue }, { key: 'warehouse', label: p.warehouseNoun },
        { key: 'expected', label: p.inColExpected }, { key: 'status', label: p.inColStatus },
        ...operationalFields.map((field) => ({ key: field.name, label: field.name })),
      ],
      rows: exportRows(),
      fileName: p.inReportFileName,
      permission: 'purchases.export',
    };
    if (format === 'excel') exportToExcel(options);
    else exportToPdf(options);
  };
  const openReceipt = (order: IncomingOrder) => {
    setReceipt(order);
    setQuantities(Object.fromEntries(order.items.map((item) => [item.id, left(item) ? String(left(item)) : '0'])));
    setReceiptNotes('');
  };
  const submitReceipt = async () => {
    if (!receipt) return;
    try {
      const invoice = await routeCall('purchaseOrders.receiveQuantities', service, 'receiveQuantities', [receipt.id, Object.fromEntries(Object.entries(quantities).map(([id, value]) => [id, Number(value)])), receiptNotes]);
      toast.success(purchasingTpl(p.inToastReceiptTemplate, { invoice: invoice.invoiceNumber }));
      setReceipt(null); load();
    } catch (error: any) { toast.error(error?.message || p.inToastReceiptError); }
  };

  return <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
    <div className="bg-surface border-b border-line px-6 pt-4">
      <PageHeader
        icon={<PackageCheck className="w-5 h-5" />}
        title={p.inPageTitle}
        description={p.inPageDescription}
        meta={<div className="rounded-xl bg-warning-soft border border-warning-border px-4 py-2 text-sm font-black text-warning">{purchasingTpl(p.inOpenCountTemplate, { count: filtered.length })}</div>}
      />
    </div>
    <div className="p-4 bg-surface border-b border-line flex flex-wrap gap-3 items-center">
      <div className="relative flex-1 min-w-56"><Search className="absolute right-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted"/><input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={p.inSearchPlaceholder} className="w-full pr-10 pl-3 py-2.5 rounded-xl border border-line text-sm" /></div>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} /> {p.inOverdueOnly}</label>
      <select value={supplierFilter} onChange={(e)=>setSupplierFilter(e.target.value)} className="border rounded-xl px-3 py-2 text-sm"><option value="">{p.inAllSuppliers}</option>{Array.from(new Map(orders.map(o=>[o.supplierId,o.supplierName||'—'])).entries()).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
      <select value={warehouseFilter} onChange={(e)=>setWarehouseFilter(e.target.value)} className="border rounded-xl px-3 py-2 text-sm"><option value="">{p.inAllWarehouses}</option>{Array.from(new Map(orders.map(o=>[o.warehouseId,o.warehouseName||'—'])).entries()).map(([id,name])=><option key={id} value={id}>{name}</option>)}</select>
      <select value={statusFilter} onChange={(e)=>setStatusFilter(e.target.value)} className="border rounded-xl px-3 py-2 text-sm"><option value="ALL">{p.inAllStatuses}</option><option value="SENT">{p.inStatusSent}</option><option value="CONFIRMED">{p.inStatusConfirmed}</option><option value="PARTIAL">{p.inStatusPartial}</option></select>
      <input aria-label={p.inExpectedFromAria} type="date" value={dateFrom} onChange={(e)=>setDateFrom(e.target.value)} className="border rounded-xl px-2 py-2 text-sm"/><input aria-label={p.inExpectedToAria} type="date" value={dateTo} onChange={(e)=>setDateTo(e.target.value)} className="border rounded-xl px-2 py-2 text-sm"/>
      <button onClick={load} className="px-4 py-2 rounded-xl border border-line text-sm font-bold">{p.inRefreshLabel}</button>
      <ActivityGate element="export"><button onClick={()=>report('excel')} className="px-3 py-2 rounded-xl bg-success text-white text-sm">{p.inExportExcel}</button></ActivityGate><ActivityGate element="print"><button onClick={()=>report('pdf')} className="px-3 py-2 rounded-xl bg-primary text-white text-sm">{p.inExportPdf}</button></ActivityGate>
    </div>
    <main className="flex-1 overflow-auto p-4 space-y-3">
      {filtered.map((order) => {
        const overdue = Boolean(order.expectedDate && order.expectedDate < today);
        const expandedNow = expanded === order.id;
        return <article key={order.id} className="bg-surface border border-line rounded-2xl overflow-hidden">
          <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
            <button className="text-right" onClick={() => setExpanded(expandedNow ? null : order.id)}><div className="font-black">{purchasingTpl(p.inOrderTitleTemplate, { number: order.orderNumber })} <ChevronDown className={`inline w-4 h-4 transition ${expandedNow ? 'rotate-180' : ''}`} /></div><div className="text-xs text-muted mt-1">{p.inSupplierLabel} {order.supplierName || '—'} · {order.supplierPhone || p.inNoPhone} · {order.supplierAddress || p.inNoAddress} · {p.inOrderDateLabel} {order.date}</div></button>
            <div className="flex flex-wrap items-center gap-3 text-xs text-ink-secondary"><span className="inline-flex items-center gap-1"><Warehouse className="w-3.5 h-3.5"/>{order.warehouseName || '—'}</span><span className="inline-flex items-center gap-1"><CalendarDays className="w-3.5 h-3.5"/>{p.inExpectedLabel} {order.expectedDate || p.inExpectedNone}</span><span className={`inline-flex items-center gap-1 font-bold ${overdue ? 'text-danger' : 'text-warning'}`}>{overdue ? <Clock3 className="w-3.5 h-3.5"/> : <Truck className="w-3.5 h-3.5"/>}{overdue ? p.inOverdueLabel : order.status === 'PARTIAL' ? p.inPartialLabel : p.inPendingLabel}</span><ActivityGate element="new-receipt"><button onClick={() => openReceipt(order)} className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-success text-white font-bold"><Check className="w-4 h-4"/> {p.inRecordReceipt}</button></ActivityGate></div>
          </div>
          <div className="overflow-x-auto"><DataTable
                ariaLabel={p.inTableAria}
                rows={order.items.filter((i: any) => left(i) > 0)}
                rowKey={(item: any) => String(item.id)}
                dense
                tableClassName="text-sm"
                columns={[
                  {
                    key: 'product', header: p.inColProduct,
                    render: (item: any) => (
                      <span className="block font-semibold">
                        {item.productName}
                        <small className="block font-normal text-muted">{[item.productCode, item.barcode, item.brandName, item.grade, item.size, item.categoryName].filter(Boolean).join(' · ')}</small>
                      </span>
                    ),
                  },
                  { key: 'req', header: p.inColReq, render: (item: any) => <span>{formatProductQuantity(item.quantityM2, item)}</span> },
                  { key: 'recv', header: p.inColRecv, render: (item: any) => <span>{formatProductQuantity(item.receivedM2, item)}</span> },
                  { key: 'left', header: p.inColLeft, render: (item: any) => <span className="font-black text-warning">{formatProductQuantity(left(item), item)}</span> },
                  { key: 'price', header: p.inColPrice, render: (item: any) => <span>{fmt(item.unitCost)} ج.م / {getProductUnitLabel(item)}</span> },
                  { key: 'val', header: p.inColValue, render: (item: any) => <span>{fmt(left(item) * item.unitCost)} ج.م</span> },
                ]}
              /></div>
          {canUpdate && <div className="px-4 pb-4 flex flex-wrap gap-3"><label className="text-xs">{p.inExpectedDateLabel}<input type="date" defaultValue={order.expectedDate || ''} onBlur={(e)=>updateFollowUp(order,e.target.value,order.notes || '')} className="mr-2 border rounded-lg p-1.5"/></label><label className="text-xs flex-1">{p.inFollowUpNotesLabel}<input type="text" defaultValue={order.notes || ''} onBlur={(e)=>updateFollowUp(order,order.expectedDate || '',e.target.value)} className="mr-2 w-full border rounded-lg p-1.5"/></label></div>}
          {expandedNow && <div className="p-4 bg-surface-muted border-t text-xs"><strong>{p.inReceiptHistoryTitle}</strong>{service.getReceiptHistory(order.id).length ? service.getReceiptHistory(order.id).map((r) => <div key={`${r.id}-${r.productName}`} className="mt-2">{purchasingTpl(p.inHistoryItemTemplate, { date: r.receivedAt, invoice: r.invoiceNumber, product: r.productName, qty: `${formatProductQuantity(r.quantity, r)}${r.notes ? ` · ${r.notes}` : ''}` })}</div>) : <span className="text-muted"> {p.inHistoryEmpty}</span>}</div>}
        </article>;
      })}
      {!filtered.length && <div className="bg-surface border border-dashed border-line-strong rounded-2xl p-12 text-center text-muted">{p.inEmpty}</div>}
    </main>
    {receipt && <div className="fixed inset-0 z-50 bg-primary/40 flex items-center justify-center p-4"><section className="bg-surface rounded-2xl shadow-xl max-w-2xl w-full p-5 max-h-[90vh] overflow-auto"><h2 className="font-black text-lg">{purchasingTpl(p.inReceiptModalTitleTemplate, { number: receipt.orderNumber })}</h2><p className="text-xs text-muted mt-1">{p.inReceiptModalDesc}</p><div className="mt-4 space-y-3">{receipt.items.filter((i) => left(i) > 0).map((item) => <label key={item.id} className="grid grid-cols-[1fr_9rem] gap-3 items-center border rounded-xl p-3"><span className="text-sm font-bold">{item.productName}<small className="block text-muted font-normal">{p.inReceiptRemainingLabel} {formatProductQuantity(left(item), item)}</small></span><input type="number" min="0" max={left(item)} step="0.01" value={quantities[item.id] || ''} onChange={(e) => setQuantities((prev) => ({ ...prev, [item.id]: e.target.value }))} className="border rounded-lg px-3 py-2" /></label>)}</div><textarea value={receiptNotes} onChange={(e) => setReceiptNotes(e.target.value)} placeholder={p.inReceiptNotesPlaceholder} className="mt-3 w-full border rounded-xl p-3 text-sm"/><div className="mt-4 flex justify-end gap-2"><button onClick={() => setReceipt(null)} className="px-4 py-2 rounded-lg bg-surface-sunken">{p.inCancelLabel}</button><button onClick={submitReceipt} className="px-4 py-2 rounded-lg bg-success text-white font-bold">{p.inSubmitLabel}</button></div></section></div>}
  </div>;
};
