import { routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import {
  PackageCheck, Plus, Search, CheckCircle2,
  AlertTriangle, ShieldAlert, ChevronDown, X,
  Clock
} from 'lucide-react';
import {
  ProcurementService, GoodsReceiptRow
} from '../../../services/domains/procurement/ProcurementService';
import { PurchaseOrderService } from '../../../services/domains/purchases/PurchaseOrderService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { OperationsService } from '../../../services/domains/operations/OperationsService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { useToast } from '../../../components/ui/Toast';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { useNavigate } from 'react-router-dom';
import type { Supplier, Product } from '../../../types';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0);

const STATUS_ICONS: Record<string, { color: string; icon: React.ElementType }> = {
  ACCEPTED: { color: 'bg-success-soft text-success border-success-border', icon: CheckCircle2 },
  ACCEPTED_WITH_REMARKS: { color: 'bg-warning-soft text-warning border-warning-border', icon: AlertTriangle },
  REJECTED: { color: 'bg-danger-soft text-danger border-danger-border', icon: ShieldAlert },
  PENDING_INSPECTION: { color: 'bg-accent-soft text-primary border-accent-border', icon: Clock },
};

export const GoodsReceiptsPage: React.FC = () => {
  const newReceiptLabel = useBusinessTerm('actions.newGoodsReceipt');
  const p = usePurchasingActivityCopy();
  const c = useSalesActivityCopy().common;
  const grnStatusLabel = (s: string, short = false) =>
    s === 'ACCEPTED' ? (short ? p.grnShortAccepted : p.grnStatusAccepted)
    : s === 'ACCEPTED_WITH_REMARKS' ? (short ? p.grnShortRemarks : p.grnStatusRemarks)
    : s === 'REJECTED' ? (short ? p.grnShortRejected : p.grnStatusRejected)
    : short ? p.grnShortPending : p.grnStatusPending;
  const service = useMemo(() => new ProcurementService(), []);
  const poService = useMemo(() => new PurchaseOrderService(), []);
  const toast = useToast();
  const navigate = useNavigate();
  const canCreate = PermissionService.can(AuthService.getCurrentUser(), 'ui.purchases.receipts.create');
  const formatReceiptTotals = (receipt: GoodsReceiptRow, key: 'totalReceived' | 'totalAccepted' | 'totalDamaged' | 'totalShortage') =>
    (receipt.quantityBreakdown || []).map((unit) => `${fmt(unit[key])} ${unit.unitLabel}`).join('، ') || fmt(0);
  const unitForProduct = (productId: string) => {
    const product = products.find((entry) => entry.id === productId);
    return product ? getProductUnitLabel(product) : p.grnDefaultUnit;
  };

  const [receipts, setReceipts] = useState<GoodsReceiptRow[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  // Modal: New Goods Receipt
  const [modalOpen, setModalOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<any[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [openPurchaseOrders, setOpenPurchaseOrders] = useState<any[]>([]);

  // Form State
  const [selectedPoId, setSelectedPoId] = useState('');
  const [selectedSupplierId, setSelectedSupplierId] = useState('');
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [deliveryNoteNumber, setDeliveryNoteNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [driverName, setDriverName] = useState('');
  const [supplierInvoiceNumber, setSupplierInvoiceNumber] = useState('');
  const [supplierInvoiceAttachment, setSupplierInvoiceAttachment] = useState('');
  const [notes, setNotes] = useState('');

  const [items, setItems] = useState<Array<{
    purchaseOrderItemId?: string;
    previouslyReceivedQuantityM2?: number;
    productId: string;
    productName: string;
    orderedQuantityM2: number;
    receivedQuantityM2: number;
    acceptedQuantityM2: number;
    damagedQuantityM2: number;
    shortageQuantityM2: number;
    batchNumber: string;
    toneShade: string;
    caliber: string;
    grade: string;
    unitCost: number;
    inspectionNotes: string;
    expiryDate: string;
    rejectionReason: string;
  }>>([]);

  const loadData = useCallback(() => {
    setLoading(true);
    (async () => {
      try {
        const rows = await service.getAllGoodsReceiptsAsync(search, statusFilter);
        setReceipts(rows);
      } catch (e: any) {
        toast.error(e?.message || p.grnToastLoadError);
      } finally {
        setLoading(false);
      }
    })();
  }, [search, statusFilter, service, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openNewReceiptModal = () => {
    (async () => {
      try {
        const [sups, prods] = await Promise.all([
          new SupplierService().getAllSuppliersAsync(),
          new ProductService().getAllProductsAsync(),
        ]);
        const whs = new OperationsService().getWarehouses();
        const pos = poService.getAllOrders('', 'ALL').filter((o) => ['SENT', 'CONFIRMED', 'PARTIAL'].includes(o.status));

        setSuppliers(sups);
        setWarehouses(whs);
        setProducts(prods);
        setOpenPurchaseOrders(pos);

      setSelectedPoId('');
      setSelectedSupplierId(sups[0]?.id || '');
      setSelectedWarehouseId(whs[0]?.id || 'wh_main');
      setDeliveryNoteNumber(`DN-${Date.now().toString().slice(-6)}`);
      setVehicleNumber('');
      setDriverName('');
      setNotes('');
      setItems([{
        productId: prods[0]?.id || '',
        productName: prods[0]?.name || '',
        orderedQuantityM2: 100,
        receivedQuantityM2: 100,
        acceptedQuantityM2: 100,
        damagedQuantityM2: 0,
        shortageQuantityM2: 0,
        batchNumber: `LOT-${Date.now().toString().slice(-5)}`,
        toneShade: 'A1',
        caliber: '0',
        grade: 'GRADE_1',
        unitCost: prods[0]?.costPrice || 120,
        inspectionNotes: p.grnDefaultInspectionNote,
        expiryDate: '',
        rejectionReason: '',
      }]);

        setModalOpen(true);
      } catch (e: any) {
        toast.error(e?.message);
      }
    })();
  };

  const handleSelectPo = (poId: string) => {
    setSelectedPoId(poId);
    if (!poId) return;
    poService.getOrderByIdAsync(poId).then((po) => {
      if (!po) return;

      setSelectedSupplierId(po.supplierId);
      setSelectedWarehouseId(po.warehouseId);
      setItems(
        po.items.map((it) => {
          const remaining = Math.max(0, it.quantityM2 - it.receivedM2);
          return {
            purchaseOrderItemId: it.id,
            previouslyReceivedQuantityM2: it.receivedM2,
            productId: it.productId,
            productName: it.productName,
            orderedQuantityM2: it.quantityM2,
            receivedQuantityM2: remaining,
            acceptedQuantityM2: remaining,
            damagedQuantityM2: 0,
            shortageQuantityM2: 0,
            batchNumber: `LOT-${Date.now().toString().slice(-4)}`,
            toneShade: 'T1',
            caliber: '0',
            grade: 'GRADE_1',
            unitCost: it.unitCost,
            inspectionNotes: p.grnPoInspectionNote,
        expiryDate: '',
        rejectionReason: '',
          };
        })
      );
    });
  };

  const handleItemChange = (idx: number, patch: Partial<typeof items[0]>) => {
    const updated = [...items];
    updated[idx] = { ...updated[idx], ...patch };

    // Accepted quantity is the usable portion of what physically arrived:
    // received - damaged. Shortage is compared against the PO and is not damaged stock.
    if ('receivedQuantityM2' in patch || 'damagedQuantityM2' in patch) {
      const rec = Number(updated[idx].receivedQuantityM2 || 0);
      const dam = Number(updated[idx].damagedQuantityM2 || 0);
      updated[idx].acceptedQuantityM2 = Math.max(0, rec - dam);
    }
    if ('receivedQuantityM2' in patch && updated[idx].purchaseOrderItemId) {
      const ordered = Number(updated[idx].orderedQuantityM2 || 0);
      const previouslyReceived = Number(updated[idx].previouslyReceivedQuantityM2 || 0);
      const received = Number(updated[idx].receivedQuantityM2 || 0);
      updated[idx].shortageQuantityM2 = Math.max(0, ordered - previouslyReceived - received);
    }
    setItems(updated);
  };

  const handleAddItem = () => {
    const p = products[0];
    setItems([
      ...items,
      {
        productId: p?.id || '',
        productName: p?.name || '',
        orderedQuantityM2: 0,
        receivedQuantityM2: 50,
        acceptedQuantityM2: 50,
        damagedQuantityM2: 0,
        shortageQuantityM2: 0,
        batchNumber: `LOT-${Date.now().toString().slice(-4)}`,
        toneShade: 'A1',
        caliber: '0',
        grade: 'GRADE_1',
        unitCost: p?.costPrice || 100,
        inspectionNotes: '',
        expiryDate: '',
        rejectionReason: '',
      },
    ]);
  };

  const handleCreateReceipt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedSupplierId) return toast.error(p.grnToastPickSupplier);
    if (!selectedWarehouseId) return toast.error(p.grnToastPickWarehouse);
    const validLines = items.filter((it) => it.productId && Number(it.receivedQuantityM2) > 0);
    if (!validLines.length) return toast.error(p.grnToastAddItem);

    if (validLines.some((it) => (Number(it.damagedQuantityM2 || 0) + Number(it.shortageQuantityM2 || 0)) > 0 && !it.rejectionReason.trim())) {
      return toast.error(p.grnToastRejectReason);
    }

    try {
      const res = await routeCall('procurement.createGoodsReceipt', service, 'createGoodsReceipt', [{
        purchaseOrderId: selectedPoId || undefined,
        supplierId: selectedSupplierId,
        warehouseId: selectedWarehouseId,
        deliveryNoteNumber: deliveryNoteNumber || undefined,
        vehicleNumber: vehicleNumber || undefined,
        driverName: driverName || undefined,
        supplierInvoiceNumber: supplierInvoiceNumber || undefined,
        supplierInvoiceAttachment: supplierInvoiceAttachment || undefined,
        notes: notes || undefined,
        items: validLines.map((it) => ({
          purchaseOrderItemId: it.purchaseOrderItemId,
          productId: it.productId,
          orderedQuantityM2: it.orderedQuantityM2,
          receivedQuantityM2: Number(it.receivedQuantityM2),
          acceptedQuantityM2: Number(it.acceptedQuantityM2),
          damagedQuantityM2: Number(it.damagedQuantityM2 || 0),
          shortageQuantityM2: Number(it.shortageQuantityM2 || 0),
          batchNumber: it.batchNumber,
          toneShade: it.toneShade,
          caliber: it.caliber,
          grade: it.grade,
          unitCost: Number(it.unitCost),
          inspectionNotes: it.inspectionNotes,
          expiryDate: it.expiryDate || undefined,
          rejectionReason: it.rejectionReason || undefined,
        })),
      }]);

      toast.success(purchasingTpl(p.grnToastCreatedTemplate, { number: res.grn.grnNumber }));
      setModalOpen(false);
      loadData();

      if (res.hasDiscrepancy) {
        if (confirm(purchasingTpl(p.grnDiscrepancyConfirmTemplate, { damaged: fmt(res.damagedTotal), shortage: fmt(res.shortageTotal) }))) {
          navigate('/purchases/claims');
        }
      }
    } catch (err: any) {
      toast.error(err?.message || p.grnToastCreateError);
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <div className="bg-surface px-6 pt-4">
        <PageHeader
          icon={<PackageCheck className="w-5 h-5" />}
          title={p.grnPageTitle}
          description={p.grnPageDescription}
          actions={canCreate && (
            <ActivityGate element="new-receipt"><button
              onClick={openNewReceiptModal}
              className="flex items-center gap-2 px-4 py-2.5 bg-warning hover:bg-warning text-white rounded-xl text-sm font-bold shadow-md shadow-warning/20 transition shrink-0"
            >
              <Plus className="w-4 h-4" /> {newReceiptLabel}
            </button></ActivityGate>
          )}
        />
      </div>

      {/* Filter bar */}
      <div className="p-4 bg-surface border-b border-line flex flex-wrap gap-3 items-center">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={p.grnSearchPlaceholder}
            className="w-full pl-4 pr-10 py-2.5 bg-surface border border-line rounded-xl text-sm focus:outline-none focus:border-warning"
          />
        </div>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-3 py-2.5 bg-surface-muted border border-line rounded-xl text-xs font-bold"
        >
          <option value="ALL">{p.grnAllStatuses}</option>
          <option value="ACCEPTED">{p.grnShortAccepted}</option>
          <option value="ACCEPTED_WITH_REMARKS">{p.grnShortRemarks}</option>
          <option value="REJECTED">{p.grnShortRejected}</option>
          <option value="PENDING_INSPECTION">{p.grnShortPending}</option>
        </select>
        <button onClick={loadData} className="px-4 py-2.5 border border-line rounded-xl text-xs font-bold bg-surface-muted hover:bg-surface-sunken">
          {p.grnRefreshLabel}
        </button>
      </div>

      {/* Receipts List */}
      <div className="flex-1 overflow-y-auto p-6 space-y-4">
        {receipts.map((r) => {
          const cfg = STATUS_ICONS[r.status] || { color: 'bg-surface-sunken', icon: CheckCircle2 };
          const Icon = cfg.icon;

          return (
            <article key={r.id} className="bg-surface border border-line rounded-2xl overflow-hidden shadow-sm hover:border-line-strong transition">
              <div className="p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-surface-muted border border-line flex items-center justify-center font-black text-xs text-ink">
                    GRN
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-base text-ink">{r.grnNumber}</span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 ${cfg.color}`}>
                        <Icon className="w-3 h-3" /> {grnStatusLabel(r.status)}
                      </span>
                    </div>
                    <div className="text-xs text-muted mt-1 flex flex-wrap gap-x-4 gap-y-1">
                      <span>{p.grnSupplierLabel} <strong className="text-ink">{r.supplierName}</strong></span>
                      <span>{p.grnWarehouseLabel} <strong className="text-ink">{r.warehouseName}</strong></span>
                      <span>{p.grnDateLabel} <strong>{r.date}</strong></span>
                      {r.orderNumber && <span>{p.grnOrderLabel} <strong className="text-warning">{r.orderNumber}</strong></span>}
                      {r.deliveryNoteNumber && <span>{p.grnDeliveryNoteLabel} <strong>{r.deliveryNoteNumber}</strong></span>}
                    </div>
                  </div>
                </div>

                {/* Totals & inspection breakdown */}
                <div className="flex items-center gap-3">
                  <div className="text-left bg-surface-muted p-2.5 rounded-xl border border-line text-xs">
                    <div className="text-muted">{p.grnReceivedLabel} <strong className="text-ink">{formatReceiptTotals(r, 'totalReceived')}</strong></div>
                    <div className="text-success font-bold">{p.grnAcceptedLabel} <strong>{formatReceiptTotals(r, 'totalAccepted')}</strong></div>
                    {(r.totalDamagedM2 > 0 || r.totalShortageM2 > 0) && (
                      <div className="text-danger font-black">{p.grnDamagedLabel} {formatReceiptTotals(r, 'totalDamaged')} · {p.grnShortageLabel} {formatReceiptTotals(r, 'totalShortage')}</div>
                    )}
                  </div>
                  <button
                    onClick={() => navigate(`/purchases/receipts/${r.id}`)}
                    className="p-2 border border-line rounded-xl text-ink-secondary hover:bg-surface-muted transition"
                    title={p.grnDetailTitle}
                  >
                    <ChevronDown className="w-4 h-4 -rotate-90" />
                  </button>
                </div>
              </div>
            </article>
          );
        })}

        {!receipts.length && !loading && (
          <div className="p-16 text-center text-muted border border-dashed border-line rounded-2xl">
            {p.grnEmpty}
          </div>
        )}
      </div>

      {/* Modal: Create GRN */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-primary/40 backdrop-blur-sm flex items-center justify-center p-4">
          <section className="bg-surface rounded-2xl shadow-2xl max-w-4xl w-full p-6 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-4 border-b border-line">
              <div>
                <h2 className="text-base font-black text-ink">{p.grnModalTitle}</h2>
                <p className="text-xs text-muted">{p.grnModalDesc}</p>
              </div>
              <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg hover:bg-surface-sunken"><X className="w-5 h-5 text-muted" /></button>
            </div>

            <form onSubmit={handleCreateReceipt} className="mt-4 space-y-4">
              {/* Linked PO & Supplier */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="grn-po" className="block text-xs font-bold text-ink mb-1">{p.grnLinkPoLabel}</label>
                  <select
                    id="grn-po"
                    value={selectedPoId}
                    onChange={(e) => handleSelectPo(e.target.value)}
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    <option value="">{p.grnLinkPoNone}</option>
                    {openPurchaseOrders.map((po) => (
                      <option key={po.id} value={po.id}>
                        {purchasingTpl(p.grnPoOptionTemplate, { order: po.orderNumber, supplier: po.supplierName, amount: po.totalAmount })}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="grn-supplier" className="block text-xs font-bold text-ink mb-1">{p.grnSupplierOrFactory}</label>
                  <select
                    id="grn-supplier"
                    value={selectedSupplierId}
                    onChange={(e) => setSelectedSupplierId(e.target.value)}
                    required
                    disabled={Boolean(selectedPoId)}
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    {suppliers.map((s) => (
                      <option key={s.id} value={s.id}>{s.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="grn-warehouse" className="block text-xs font-bold text-ink mb-1">{p.grnWarehouseLabel2}</label>
                  <select
                    id="grn-warehouse"
                    value={selectedWarehouseId}
                    onChange={(e) => setSelectedWarehouseId(e.target.value)}
                    required
                    className="w-full px-3 py-2 border rounded-xl text-xs font-bold bg-surface"
                  >
                    {warehouses.map((w) => (
                      <option key={w.id} value={w.id}>{w.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Supplier invoice */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="grn-supplier-invoice" className="block text-xs font-bold text-ink mb-1">{p.grnSupplierInvoiceLabel}</label>
                  <input
                    id="grn-supplier-invoice"
                    type="text"
                    value={supplierInvoiceNumber}
                    onChange={(e) => setSupplierInvoiceNumber(e.target.value)}
                    className="w-full px-3 py-2 border rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="grn-supplier-invoice-file" className="block text-xs font-bold text-ink mb-1">{p.grnInvoiceFileLabel}</label>
                  <input
                    id="grn-supplier-invoice-file"
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (!file) { setSupplierInvoiceAttachment(''); return; }
                      if (file.size > 2 * 1024 * 1024) { toast.error(p.grnFileTooLarge); e.target.value = ''; return; }
                      const reader = new FileReader();
                      reader.onload = () => setSupplierInvoiceAttachment(String(reader.result || ''));
                      reader.readAsDataURL(file);
                    }}
                    className="w-full px-3 py-1.5 border rounded-xl text-xs"
                  />
                  {supplierInvoiceAttachment && <span className="text-[10px] text-success">{p.grnFileAttached}</span>}
                </div>
              </div>

              {/* Transport & Note info */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="grn-delivery-note" className="block text-xs font-bold text-ink mb-1">{p.grnDeliveryNoteLabel2}</label>
                  <input
                    id="grn-delivery-note"
                    type="text"
                    value={deliveryNoteNumber}
                    onChange={(e) => setDeliveryNoteNumber(e.target.value)}
                    placeholder={p.grnDeliveryNotePlaceholder}
                    className="w-full px-3 py-2 border rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="grn-vehicle-number" className="block text-xs font-bold text-ink mb-1">{p.grnVehicleLabel}</label>
                  <input
                    id="grn-vehicle-number"
                    type="text"
                    value={vehicleNumber}
                    onChange={(e) => setVehicleNumber(e.target.value)}
                    placeholder={p.grnVehiclePlaceholder}
                    className="w-full px-3 py-2 border rounded-xl text-xs"
                  />
                </div>
                <div>
                  <label htmlFor="grn-driver-name" className="block text-xs font-bold text-ink mb-1">{p.grnDriverLabel}</label>
                  <input
                    id="grn-driver-name"
                    type="text"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder={p.grnDriverPlaceholder}
                    className="w-full px-3 py-2 border rounded-xl text-xs"
                  />
                </div>
              </div>

              {/* Items inspection table */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <div className="text-xs font-black text-ink">{p.grnItemsTitle}</div>
                  {!selectedPoId && (
                    <button type="button" onClick={handleAddItem} className="text-xs text-warning font-bold hover:underline">
                      {p.grnAddItem}
                    </button>
                  )}
                </div>

                <div className="space-y-3">
                  {items.map((it, idx) => (
                    <div key={idx} className="p-3 bg-surface-muted border border-line rounded-xl space-y-2 text-xs">
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                        <div className="sm:col-span-4">
                          <label htmlFor={`grn-item-${idx}-product`} className="block text-[10px] text-muted font-bold mb-0.5">{p.grnItemProductLabel}</label>
                          <ProductPicker
                            id={`grn-item-${idx}-product`}
                            value={it.productId}
                            selectedLabel={it.productName || products.find((product) => product.id === it.productId)?.name}
                            ariaLabel={purchasingTpl(p.grnItemAriaTemplate, { n: idx + 1 })}
                            onChange={(productId, product) => {
                              handleItemChange(idx, { productId, productName: product.name, grade: product.grade || '' });
                            }}
                            disabled={Boolean(selectedPoId)}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`grn-item-${idx}-received`} className="block text-[10px] text-muted font-bold mb-0.5">{p.grnItemReceivedLabel} ({unitForProduct(it.productId)})</label>
                          <input
                            id={`grn-item-${idx}-received`}
                            type="number"
                            step="0.01"
                            value={it.receivedQuantityM2}
                            onChange={(e) => handleItemChange(idx, { receivedQuantityM2: Number(e.target.value) })}
                            className="w-full bg-surface border rounded-lg px-2 py-1.5 text-center font-bold"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`grn-item-${idx}-damaged`} className="block text-[10px] text-danger font-bold mb-0.5">{p.grnItemDamagedLabel} ({unitForProduct(it.productId)})</label>
                          <input
                            id={`grn-item-${idx}-damaged`}
                            type="number"
                            step="0.01"
                            value={it.damagedQuantityM2}
                            onChange={(e) => handleItemChange(idx, { damagedQuantityM2: Number(e.target.value) })}
                            className="w-full bg-surface border rounded-lg px-2 py-1.5 text-center font-bold text-danger"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <label htmlFor={`grn-item-${idx}-shortage`} className="block text-[10px] text-warning font-bold mb-0.5">{p.grnItemShortageLabel} ({unitForProduct(it.productId)})</label>
                          <input
                            id={`grn-item-${idx}-shortage`}
                            type="number"
                            step="0.01"
                            value={it.shortageQuantityM2}
                            onChange={(e) => handleItemChange(idx, { shortageQuantityM2: Number(e.target.value) })}
                            className="w-full bg-surface border rounded-lg px-2 py-1.5 text-center font-bold text-warning"
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <div className="block text-[10px] text-success font-bold mb-0.5">{p.grnItemAcceptedLabel}</div>
                          <div className="w-full py-1.5 px-2 bg-success-soft border border-success-border rounded-lg text-center font-black text-success">
                            {formatProductQuantity(it.acceptedQuantityM2, products.find((product) => product.id === it.productId) || { productType: 'CERAMIC' })}
                          </div>
                        </div>
                      </div>

                      {/* Batch & Shade info */}
                      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 pt-1 border-t border-line">
                        <div>
                          <label htmlFor={`grn-item-${idx}-batch`} className="block text-[10px] text-muted">{p.grnBatchLabel}</label>
                          <input
                            id={`grn-item-${idx}-batch`}
                            type="text"
                            value={it.batchNumber}
                            onChange={(e) => handleItemChange(idx, { batchNumber: e.target.value })}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs font-mono"
                          />
                        </div>
                        <div>
                          <label htmlFor={`grn-item-${idx}-tone`} className="block text-[10px] text-muted">{p.grnToneLabel}</label>
                          <input
                            id={`grn-item-${idx}-tone`}
                            type="text"
                            value={it.toneShade}
                            onChange={(e) => handleItemChange(idx, { toneShade: e.target.value })}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label htmlFor={`grn-item-${idx}-caliber`} className="block text-[10px] text-muted">{p.grnCaliberLabel}</label>
                          <input
                            id={`grn-item-${idx}-caliber`}
                            type="text"
                            value={it.caliber}
                            onChange={(e) => handleItemChange(idx, { caliber: e.target.value })}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs"
                          />
                        </div>
                        <div>
                          <label htmlFor={`grn-item-${idx}-grade`} className="block text-[10px] text-muted">{p.grnGradeLabel}</label>
                          <input
                            id={`grn-item-${idx}-grade`}
                            type="text"
                            value={it.grade}
                            onChange={(e) => handleItemChange(idx, { grade: e.target.value })}
                            placeholder={p.grnGradePlaceholder}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs font-bold"
                          />
                        </div>
                        <div>
                          <label htmlFor={`grn-item-${idx}-expiry`} className="block text-[10px] text-muted">{p.grnExpiryLabel}</label>
                          <input
                            id={`grn-item-${idx}-expiry`}
                            type="date"
                            value={it.expiryDate}
                            onChange={(e) => handleItemChange(idx, { expiryDate: e.target.value })}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs"
                          />
                          <label htmlFor={`grn-item-${idx}-reject-reason`} className="mt-1 block text-[10px] text-muted">{p.grnRejectReasonLabel}</label>
                          <input
                            id={`grn-item-${idx}-reject-reason`}
                            type="text"
                            value={it.rejectionReason}
                            onChange={(e) => handleItemChange(idx, { rejectionReason: e.target.value })}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs"
                          />
                          <label htmlFor={`grn-item-${idx}-inspection-note`} className="mt-1 block text-[10px] text-muted">{p.grnInspectionNoteLabel}</label>
                          <input
                            id={`grn-item-${idx}-inspection-note`}
                            type="text"
                            value={it.inspectionNotes}
                            onChange={(e) => handleItemChange(idx, { inspectionNotes: e.target.value })}
                            placeholder={p.grnInspectionNotePlaceholder}
                            className="w-full bg-surface border rounded-lg px-2 py-1 text-xs"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="grn-notes" className="block text-xs font-bold text-ink mb-1">{p.grnNotesLabel}</label>
                <textarea
                  id="grn-notes"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder={p.grnNotesPlaceholder}
                  className="w-full px-3 py-2 border rounded-xl text-xs"
                  rows={2}
                />
              </div>

              <div className="flex justify-end gap-2 pt-4 border-t border-line">
                <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 bg-surface-sunken rounded-xl text-xs font-bold text-ink">
                  {p.grnCancelLabel}
                </button>
                <button type="submit" className="px-5 py-2 bg-warning text-white rounded-xl text-xs font-black shadow-md shadow-warning/20">
                  {p.grnSubmitLabel}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </div>
  );
};
