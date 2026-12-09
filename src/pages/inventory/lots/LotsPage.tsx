import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { expiryDomain } from '../../../services/domains/lan/routedDomains';
import { CalendarClock, CheckCircle2, Package, Plus, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { DataTable } from '../../../components/ui/DataTable';
import { useToast } from '../../../components/ui/Toast';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { ProductService } from '../../../services/domains/products/ProductService';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { ExpiryService, type ExpiryLot } from '../../../services/domains/inventory/ExpiryService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import type { Product, Warehouse } from '../../../types';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { useActivityControlHidden } from '../../../hooks/domains/config/useActivityUi';
import { LoadingState } from '../../../components/ui/StateViews';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'ui-input w-full';
const selectCls = inputCls;

export const LotsPage: React.FC = () => {
  const expiryService = useMemo(() => expiryDomain.create(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('inventory.adjust');
  const lotsHidden = useActivityControlHidden('inventory.lots');
  const lotLabel = 'إدارة التشغيلات والصلاحية';

  const [lots, setLots] = useState<ExpiryLot[]>([]);
  const [stats, setStats] = useState<ReturnType<ExpiryService['getDashboardStats']> | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [trackedProducts, setTrackedProducts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'expired' | 'expiring' | 'ok'>('all');
  const [lotModal, setLotModal] = useState(false);
  const [trackModal, setTrackModal] = useState(false);
  const [trackProductId, setTrackProductId] = useState('');
  const [detailModal, setDetailModal] = useState<ExpiryLot | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ExpiryLot | null>(null);
  const [lotForm, setLotForm] = useState({
    productId: '',
    warehouseId: '',
    lotNumber: '',
    expiryDate: '',
    quantity: '',
    receivedDate: '',
    supplierId: '',
    costPrice: '',
    notes: '',
  });

  const run = useCallback(async (fn: () => unknown) => {
    try { await fn(); } catch (e: any) { toast.error('خطأ', e?.message || 'حدث خطأ'); }
  }, [toast]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const statusFilter = filter === 'all' ? undefined : (filter as 'expired' | 'expiring' | 'ok');
      setLots(expiryService.getLots(statusFilter ? { status: statusFilter } : undefined));
      setStats(expiryService.getDashboardStats());
      setTrackedProducts(expiryService.getExpiryTrackedProducts());
      setProducts(can('products.view') ? new ProductService().getAllProducts() : []);
      setWarehouses(can('inventory.view') ? new InventoryService().getAllWarehouses() : []);
      setSuppliers(can('suppliers.view') ? new SupplierService().getAllSuppliers() : []);
    } catch (e: any) {
      toast.error('تعذر تحميل بيانات التشغيلات', e?.message);
    } finally {
      setLoading(false);
    }
  }, [expiryService, filter, can, toast]);

  useEffect(() => { load(); }, [load]);

  const lotTone = (lot: ExpiryLot) => {
    if (lot.isExpired) return 'bg-danger-soft text-danger';
    if (lot.isExpiringSoon) return 'bg-warning-soft text-warning';
    return 'bg-success-soft text-success';
  };

  const lotLabelText = (lot: ExpiryLot) => {
    if (lot.isExpired) return `منتهي منذ ${Math.abs(lot.daysToExpiry)} يوم`;
    if (lot.daysToExpiry === 0) return 'ينتهي اليوم';
    return `متبقي ${lot.daysToExpiry} يوم`;
  };

  const handleDeleteLot = (lot: ExpiryLot) => {
    setDeleteTarget(lot);
  };

  const confirmDeleteLot = () => {
    if (!deleteTarget) return;
    run(async () => {
      await expiryService.deleteLot(deleteTarget.id);
      toast.success('تم حذف التشغيلة');
      setDeleteTarget(null);
      load();
    });
  };

  const handleCreateLot = () => {
    run(async () => {
      if (!lotForm.productId) {
        toast.error('خطأ', 'المنتج مطلوب');
        return;
      }
      if (!lotForm.expiryDate) {
        toast.error('خطأ', 'تاريخ انتهاء الصلاحية مطلوب');
        return;
      }
      if (!lotForm.quantity || parseFloat(lotForm.quantity) <= 0) {
        toast.error('خطأ', 'الكمية يجب أن تكون أكبر من صفر');
        return;
      }

      await expiryService.createLot({
        productId: lotForm.productId,
        warehouseId: lotForm.warehouseId || undefined,
        lotNumber: lotForm.lotNumber || undefined,
        expiryDate: lotForm.expiryDate,
        quantity: parseFloat(lotForm.quantity),
        receivedDate: lotForm.receivedDate || undefined,
        supplierId: lotForm.supplierId || undefined,
        costPrice: lotForm.costPrice ? parseFloat(lotForm.costPrice) : undefined,
        notes: lotForm.notes || undefined,
      });

      toast.success('تم إنشاء التشغيلة', 'تم تفعيل تتبع الصلاحية للمنتج');
      setLotModal(false);
      setLotForm({
        productId: '',
        warehouseId: '',
        lotNumber: '',
        expiryDate: '',
        quantity: '',
        receivedDate: '',
        supplierId: '',
        costPrice: '',
        notes: '',
      });
      load();
    });
  };

  const columns = useMemo(() => [
    {
      key: 'product',
      header: 'المنتج',
      render: (lot: ExpiryLot) => (
        <div>
          <div className="font-bold text-ink">{lot.productName}</div>
          <div className="text-xs text-muted">{lot.productId}</div>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المخزن',
      render: (lot: ExpiryLot) => (
        <span className="font-bold text-ink">{lot.warehouseName || '—'}</span>
      ),
    },
    {
      key: 'lotNumber',
      header: 'رقم التشغيلة',
      render: (lot: ExpiryLot) => (
        <span className="font-mono font-black text-ink">{lot.lotNumber || '—'}</span>
      ),
    },
    {
      key: 'supplier',
      header: 'المورد',
      render: (lot: ExpiryLot) => (
        <span className="text-xs">{lot.supplierName || '—'}</span>
      ),
    },
    {
      key: 'productionDate',
      header: 'تاريخ الإنتاج',
      render: (lot: ExpiryLot) => (
        <span className="text-xs">{lot.receivedDate || '—'}</span>
      ),
    },
    {
      key: 'expiryDate',
      header: 'تاريخ الانتهاء',
      render: (lot: ExpiryLot) => (
        <span className="text-xs font-semibold">{lot.expiryDate}</span>
      ),
    },
    {
      key: 'quantity',
      header: 'الكمية الأصلية',
      align: 'center' as const,
      render: (lot: ExpiryLot) => (
        <span className="font-mono font-black text-ink">{formatProductQuantity(lot.quantity, products.find(p => p.id === lot.productId))}</span>
      ),
    },
    {
      key: 'quantityRemaining',
      header: 'الكمية المتبقية',
      align: 'center' as const,
      render: (lot: ExpiryLot) => (
        <span className="font-mono font-black text-ink">{formatProductQuantity(lot.quantityRemaining, products.find(p => p.id === lot.productId))}</span>
      ),
    },
    {
      key: 'costPrice',
      header: 'التكلفة',
      align: 'center' as const,
      render: (lot: ExpiryLot) => (
        <span className="font-mono font-black text-ink">{currency.format(lot.costPrice)}</span>
      ),
    },
    {
      key: 'status',
      header: 'حالة الصلاحية',
      align: 'center' as const,
      render: (lot: ExpiryLot) => (
        <span className={`px-2 py-1 rounded-full text-xs font-bold ${lotTone(lot)}`}>
          {lotLabelText(lot)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'center' as const,
      render: (lot: ExpiryLot) => (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            onClick={() => setDetailModal(lot)}
            className="rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink-secondary hover:bg-surface-sunken"
          >
            التفاصيل
          </button>
          {canManage && (
            <button
              onClick={() => handleDeleteLot(lot)}
              className="rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-bold text-danger hover:bg-danger-soft"
            >
              حذف
            </button>
          )}
        </div>
      ),
    },
  ], [canManage, products]);

  return (
    <div className="erp-page">
      <PageHeader
        title={lotLabel || 'إدارة التشغيلات والصلاحية'}
        description="تتبع التشغيلات وتواريخ انتهاء الصلاحية وإدارة حالة الجودة"
        icon={<CalendarClock className="w-6 h-6" />}
        actions={<div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={load} leadingIcon={<RefreshCw className="w-4 h-4" />}>تحديث</Button>
          {canManage && !lotsHidden && (
            <ActivityGate element="new-lot">
              <Button size="sm" onClick={() => {
                setLotForm({
                  productId: '',
                  warehouseId: '',
                  lotNumber: '',
                  expiryDate: '',
                  quantity: '',
                  receivedDate: '',
                  supplierId: '',
                  costPrice: '',
                  notes: '',
                });
                setLotModal(true);
              }} leadingIcon={<Plus className="w-4 h-4" />}>
                تشغيلة جديدة
              </Button>
            </ActivityGate>
          )}
        </div>}
      />

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
          <StatCard label="تشغيلات منتهية" value={stats.expiredCount} tone="danger" icon={<Package className="w-4 h-4" />} hint={currency.format(stats.expiredValue)} />
          <StatCard label="قاربت على الانتهاء" value={stats.expiringCount} tone="warning" icon={<ShieldAlert className="w-4 h-4" />} hint={currency.format(stats.expiringValue)} />
          <StatCard label="منتجات مُتتبعة" value={stats.trackedProducts} />
          <StatCard label="إجمالي التشغيلات" value={stats.totalLots} />
          <StatCard label="حالة البيع" value="محظور للمنتهي" tone="success" icon={<CheckCircle2 className="w-4 h-4" />} />
        </div>
      )}

      <div className="flex gap-2 items-center flex-wrap">
        {([['all', 'الكل'], ['expired', 'منتهية'], ['expiring', 'قاربت على الانتهاء'], ['ok', 'سليمة']] as const).map(([k, v]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium ${filter === k ? 'bg-[var(--cerami-primary)] text-white' : 'bg-[var(--cerami-bg)] text-[var(--cerami-muted)]'}`}>{v}</button>
        ))}
        {canManage && <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setTrackModal(true)}>تفعيل التتبع لمنتج</Button>}
      </div>

      {loading ? (
        <LoadingState />
      ) : (
        <Card padding="none">
          <DataTable
            ariaLabel="التشغيلات والصلاحية"
            rows={lots}
            rowKey={(lot) => lot.id}
            dense
            tableClassName="text-xs"
            columns={columns}
            emptyTitle="لا توجد تشغيلات — أضف تشغيلة بصلاحية لتفعيل الحظر التلقائي في نقطة البيع."
          />
        </Card>
      )}

      {/* Create Lot Modal */}
      <Modal open={lotModal} onClose={() => setLotModal(false)} title="تشغيلة / دفعة جديدة" size="md"
        footer={<div className="flex gap-2 justify-end">
          <Button variant="ghost" onClick={() => setLotModal(false)}>إلغاء</Button>
          <Button onClick={handleCreateLot} leadingIcon={<Plus className="w-4 h-4" />}>حفظ</Button>
        </div>}>
        <div className="grid grid-cols-2 gap-3">
          <FormField label="المنتج" required>
            <select className={selectCls} value={lotForm.productId} onChange={(e) => setLotForm({ ...lotForm, productId: e.target.value })}>
              <option value="">اختر...</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </FormField>
          <FormField label="المخزن">
            <select className={selectCls} value={lotForm.warehouseId} onChange={(e) => setLotForm({ ...lotForm, warehouseId: e.target.value })}>
              <option value="">—</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </FormField>
          <FormField label="رقم التشغيلة / الدفعة">
            <input className={inputCls} value={lotForm.lotNumber} onChange={(e) => setLotForm({ ...lotForm, lotNumber: e.target.value })} />
          </FormField>
          <FormField label="المورد">
            <select className={selectCls} value={lotForm.supplierId} onChange={(e) => setLotForm({ ...lotForm, supplierId: e.target.value })}>
              <option value="">—</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </FormField>
          <FormField label="تاريخ انتهاء الصلاحية" required>
            <input type="date" className={inputCls} value={lotForm.expiryDate} onChange={(e) => setLotForm({ ...lotForm, expiryDate: e.target.value })} />
          </FormField>
          <FormField label="الكمية" required>
            <input type="number" step="0.01" className={inputCls} value={lotForm.quantity} onChange={(e) => setLotForm({ ...lotForm, quantity: e.target.value })} />
          </FormField>
          <FormField label="تاريخ الاستلام">
            <input type="date" className={inputCls} value={lotForm.receivedDate} onChange={(e) => setLotForm({ ...lotForm, receivedDate: e.target.value })} />
          </FormField>
          <FormField label="تكلفة الوحدة">
            <input type="number" step="0.01" className={inputCls} value={lotForm.costPrice} onChange={(e) => setLotForm({ ...lotForm, costPrice: e.target.value })} />
          </FormField>
        </div>
        <FormField label="ملاحظات" className="mt-3">
          <input className={inputCls} value={lotForm.notes} onChange={(e) => setLotForm({ ...lotForm, notes: e.target.value })} />
        </FormField>
        <p className="text-[11px] text-[var(--cerami-muted)] mt-3">إنشاء تشغيلة سيُفعّل تتبع الصلاحية للمنتج تلقائياً ويحظر بيع الكمية المنتهية في نقطة البيع.</p>
      </Modal>

      {/* Detail Modal */}
      {detailModal && (
        <Modal open={!!detailModal} onClose={() => setDetailModal(null)} title={`تفاصيل التشغيلة ${detailModal.lotNumber || detailModal.id}`} size="lg"
          footer={<div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setDetailModal(null)}>إغلاق</Button>
          </div>}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-muted">المنتج</div>
                <div className="font-bold text-ink">{detailModal.productName}</div>
              </div>
              <div>
                <div className="text-xs text-muted">المخزن</div>
                <div className="font-bold text-ink">{detailModal.warehouseName || '—'}</div>
              </div>
              <div>
                <div className="text-xs text-muted">رقم التشغيلة</div>
                <div className="font-mono font-black text-ink">{detailModal.lotNumber || '—'}</div>
              </div>
              <div>
                <div className="text-xs text-muted">المورد</div>
                <div className="font-bold text-ink">{detailModal.supplierName || '—'}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-muted">تاريخ الإنتاج</div>
                <div className="font-bold text-ink">{detailModal.receivedDate || '—'}</div>
              </div>
              <div>
                <div className="text-xs text-muted">تاريخ الانتهاء</div>
                <div className="font-bold text-ink">{detailModal.expiryDate}</div>
              </div>
              <div>
                <div className="text-xs text-muted">الكمية الأصلية</div>
                <div className="font-bold text-ink">{formatProductQuantity(detailModal.quantity, products.find(p => p.id === detailModal.productId))}</div>
              </div>
              <div>
                <div className="text-xs text-muted">الكمية المتبقية</div>
                <div className="font-bold text-ink">{formatProductQuantity(detailModal.quantityRemaining, products.find(p => p.id === detailModal.productId))}</div>
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
              <div>
                <div className="text-xs text-muted">التكلفة</div>
                <div className="font-bold text-ink">{currency.format(detailModal.costPrice)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">حالة الصلاحية</div>
                <span className={`px-2 py-1 rounded-full text-xs font-bold ${lotTone(detailModal)}`}>
                  {lotLabelText(detailModal)}
                </span>
              </div>
            </div>

            {detailModal.notes && (
              <div className="border-t border-line pt-4">
                <div className="text-xs text-muted mb-1">ملاحظات</div>
                <div className="text-sm text-ink">{detailModal.notes}</div>
              </div>
            )}
          </div>
        </Modal>
      )}

      {trackModal && (
        <Modal
          open
          onClose={() => setTrackModal(false)}
          title="تفعيل تتبع الصلاحية لمنتج"
          footer={(
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setTrackModal(false)}>إلغاء</Button>
              <Button
                size="sm"
                disabled={!trackProductId}
                onClick={() => run(async () => {
                  await expiryService.setExpiryTracking(trackProductId, true);
                  toast.success('تم تفعيل تتبع الصلاحية للمنتج');
                  setTrackModal(false);
                  setTrackProductId('');
                  load();
                })}
              >
                تفعيل
              </Button>
            </div>
          )}
        >
          <div className="space-y-3">
            <label className="block text-xs font-medium text-muted">اختر المنتج</label>
            <select
              className="ui-input w-full"
              value={trackProductId}
              onChange={(e) => setTrackProductId(e.target.value)}
            >
              <option value="">-- اختر منتجاً --</option>
              {products
                .filter((p) => !trackedProducts.some((tp) => tp.id === p.id))
                .map((p) => (
                  <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
                ))}
            </select>
          </div>
        </Modal>
      )}

      {deleteTarget && (
        <Modal
          open
          onClose={() => setDeleteTarget(null)}
          title="حذف التشغيلة"
          footer={(
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)}>إلغاء</Button>
              <Button variant="danger" size="sm" onClick={confirmDeleteLot}>تأكيد الحذف</Button>
            </div>
          )}
        >
          <p className="text-sm text-ink">
            هل أنت متأكد من حذف تشغيلة «{deleteTarget.lotNumber || deleteTarget.productName}»؟ لا يمكن التراجع عن هذا الإجراء.
          </p>
        </Modal>
      )}
    </div>
  );
};

export default LotsPage;
