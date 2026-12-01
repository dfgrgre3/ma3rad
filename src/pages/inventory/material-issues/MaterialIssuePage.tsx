import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeftRight, CheckCircle2, FileText, Package, Plus, RefreshCw, XCircle } from 'lucide-react';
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
import { MaterialIssueService, type MaterialIssue } from '../../../services/domains/inventory/MaterialIssueService';
import type { Product, Warehouse } from '../../../types';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { useActivityControlHidden } from '../../../hooks/domains/config/useActivityUi';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const inputCls = 'w-full rounded-lg border border-[var(--cerami-border)] bg-[var(--cerami-surface)] px-3 py-2 text-sm';
const selectCls = inputCls;

export const MaterialIssuePage: React.FC = () => {
  const service = useMemo(() => new MaterialIssueService(), []);
  const toast = useToast();
  const can = usePermission();
  const canManage = can('inventory.issue');
  const canApprove = can('inventory.issue.approve');
  const materialIssueHidden = useActivityControlHidden('inventory.material-issues');
  const issueLabel = 'أذون صرف المواد';

  const [issues, setIssues] = useState<MaterialIssue[]>([]);
  const [stats, setStats] = useState<ReturnType<MaterialIssueService['getIssueStats']> | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'posted' | 'cancelled'>('all');
  const [issueModal, setIssueModal] = useState(false);
  const [detailModal, setDetailModal] = useState<MaterialIssue | null>(null);
  const [issueForm, setIssueForm] = useState({
    requestorType: 'MANUAL' as 'PRODUCTION' | 'MAINTENANCE' | 'SALES' | 'MANUAL',
    requestorName: '',
    warehouseId: '',
    notes: '',
  });
  const [items, setItems] = useState<Array<{
    productId: string;
    productName: string;
    productSku: string;
    quantityM2: number;
    quantityBoxes?: number;
    warehouseLocation?: string;
    lotNumber?: string;
    notes?: string;
  }>>([]);

  const run = useCallback((fn: () => void) => {
    try { fn(); } catch (e: any) { toast.error('خطأ', e?.message || 'حدث خطأ'); }
  }, [toast]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      const statusFilter = filter === 'all' ? undefined : filter.toUpperCase();
      setIssues(service.getAllIssues({ status: statusFilter }));
      setStats(service.getIssueStats());
      setProducts(can('products.view') ? new ProductService().getAllProducts() : []);
      setWarehouses(can('inventory.view') ? new InventoryService().getAllWarehouses() : []);
    } catch (e: any) {
      toast.error('تعذر تحميل بيانات أذون الصرف', e?.message);
    } finally {
      setLoading(false);
    }
  }, [service, filter, can, toast]);

  useEffect(() => { load(); }, [load]);

  const statusTone = (status: string) => {
    switch (status) {
      case 'POSTED': return 'bg-success-soft text-success';
      case 'APPROVED': return 'bg-primary-soft text-primary';
      case 'DRAFT': return 'bg-warning-soft text-warning';
      case 'CANCELLED': return 'bg-danger-soft text-danger';
      default: return 'bg-surface-muted text-muted';
    }
  };

  const statusLabel = (status: string) => {
    switch (status) {
      case 'POSTED': return 'مرحّل';
      case 'APPROVED': return 'معتمد';
      case 'DRAFT': return 'مسودة';
      case 'CANCELLED': return 'ملغى';
      default: return status;
    }
  };

  const requestorTypeLabel = (type: string) => {
    switch (type) {
      case 'PRODUCTION': return 'إنتاج';
      case 'MAINTENANCE': return 'صيانة';
      case 'SALES': return 'مبيعات';
      case 'MANUAL': return 'يدوي';
      default: return type;
    }
  };

  const addItem = () => {
    setItems([...items, {
      productId: '',
      productName: '',
      productSku: '',
      quantityM2: 1,
    }]);
  };

  const removeItem = (index: number) => {
    setItems(items.filter((_, i) => i !== index));
  };

  const updateItem = (index: number, field: string, value: any) => {
    const newItems = [...items];
    newItems[index] = { ...newItems[index], [field]: value };
    if (field === 'productId') {
      const product = products.find(p => p.id === value);
      if (product) {
        newItems[index].productName = product.name;
        newItems[index].productSku = product.sku;
      }
    }
    setItems(newItems);
  };

  const handleCreateIssue = () => {
    run(() => {
      if (!issueForm.requestorName.trim()) {
        toast.error('خطأ', 'اسم الجهة الطالبة مطلوب');
        return;
      }
      if (!issueForm.warehouseId) {
        toast.error('خطأ', 'المخزن مطلوب');
        return;
      }
      if (items.length === 0) {
        toast.error('خطأ', 'يجب إضافة صنف واحد على الأقل');
        return;
      }
      if (items.some(item => !item.productId || item.quantityM2 <= 0)) {
        toast.error('خطأ', 'يرجى إكمال بيانات جميع الأصناف');
        return;
      }

      service.createIssue({
        requestorType: issueForm.requestorType,
        requestorName: issueForm.requestorName,
        warehouseId: issueForm.warehouseId,
        items,
        notes: issueForm.notes,
      });

      toast.success('تم إنشاء إذن الصرف', 'بانتظار الاعتماد');
      setIssueModal(false);
      setIssueForm({ requestorType: 'MANUAL', requestorName: '', warehouseId: '', notes: '' });
      setItems([]);
      load();
    });
  };

  const handleApprove = (issueId: string) => {
    run(() => {
      service.approveIssue(issueId);
      toast.success('تم اعتماد إذن الصرف');
      load();
    });
  };

  const handleReject = (issueId: string) => {
    run(() => {
      service.rejectIssue(issueId);
      toast.success('تم رفض إذن الصرف');
      load();
    });
  };

  const handlePost = (issueId: string) => {
    run(() => {
      service.postIssue(issueId);
      toast.success('تم ترحيل إذن الصرف وتحديث المخزون');
      load();
    });
  };

  const handleCancel = (issueId: string) => {
    run(() => {
      service.cancelIssue(issueId);
      toast.success('تم إلغاء إذن الصرف');
      load();
    });
  };

  const columns = useMemo(() => [
    {
      key: 'issueNumber',
      header: 'رقم الإذن',
      render: (issue: MaterialIssue) => (
        <span className="font-mono font-black text-ink">{issue.issueNumber}</span>
      ),
    },
    {
      key: 'requestor',
      header: 'الجهة الطالبة',
      render: (issue: MaterialIssue) => (
        <div>
          <div className="font-bold text-ink">{issue.requestorName}</div>
          <div className="text-xs text-muted">{requestorTypeLabel(issue.requestorType)}</div>
        </div>
      ),
    },
    {
      key: 'warehouse',
      header: 'المخزن',
      render: (issue: MaterialIssue) => (
        <span className="font-bold text-ink">{issue.warehouseName}</span>
      ),
    },
    {
      key: 'date',
      header: 'التاريخ',
      render: (issue: MaterialIssue) => (
        <span className="text-xs">{issue.date}</span>
      ),
    },
    {
      key: 'items',
      header: 'عدد الأصناف',
      align: 'center' as const,
      render: (issue: MaterialIssue) => (
        <span className="font-bold text-ink">{issue.items.length}</span>
      ),
    },
    {
      key: 'totalQuantity',
      header: 'إجمالي الكمية',
      align: 'center' as const,
      render: (issue: MaterialIssue) => (
        <span className="font-mono font-black text-ink">{issue.totalQuantity.toFixed(2)}</span>
      ),
    },
    {
      key: 'totalValue',
      header: 'إجمالي القيمة',
      align: 'center' as const,
      render: (issue: MaterialIssue) => (
        <span className="font-mono font-black text-ink">{currency.format(issue.totalValue)}</span>
      ),
    },
    {
      key: 'status',
      header: 'الحالة',
      align: 'center' as const,
      render: (issue: MaterialIssue) => (
        <span className={`px-2 py-1 rounded-full text-xs font-bold ${statusTone(issue.status)}`}>
          {statusLabel(issue.status)}
        </span>
      ),
    },
    {
      key: 'actions',
      header: 'الإجراءات',
      align: 'center' as const,
      render: (issue: MaterialIssue) => (
        <div className="flex flex-wrap items-center justify-center gap-1.5">
          <button
            onClick={() => setDetailModal(issue)}
            className="rounded-lg border border-line px-2.5 py-1 text-xs font-bold text-ink-secondary hover:bg-surface-sunken"
          >
            التفاصيل
          </button>
          {issue.status === 'DRAFT' && issue.approvalStatus === 'PENDING' && canApprove && (
            <>
              <button
                onClick={() => handleApprove(issue.id)}
                className="rounded-lg bg-success px-2.5 py-1 text-xs font-bold text-white hover:bg-success"
              >
                اعتماد
              </button>
              <button
                onClick={() => handleReject(issue.id)}
                className="rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-bold text-danger hover:bg-danger-soft"
              >
                رفض
              </button>
            </>
          )}
          {issue.status === 'DRAFT' && issue.approvalStatus === 'APPROVED' && canManage && (
            <button
              onClick={() => handlePost(issue.id)}
              className="rounded-lg bg-primary px-2.5 py-1 text-xs font-bold text-white hover:bg-primary"
            >
              ترحيل
            </button>
          )}
          {issue.status !== 'POSTED' && issue.status !== 'CANCELLED' && canManage && (
            <button
              onClick={() => handleCancel(issue.id)}
              className="rounded-lg bg-danger-soft px-2.5 py-1 text-xs font-bold text-danger hover:bg-danger-soft"
            >
              إلغاء
            </button>
          )}
        </div>
      ),
    },
  ], [canApprove, canManage]);

  return (
    <div className="space-y-4">
      <PageHeader
        title={issueLabel || 'أذون صرف المواد'}
        description="إدارة أذون صرف الخامات والمستلزمات وقطع الغيار من المخازن"
        icon={<ArrowLeftRight className="w-6 h-6" />}
        actions={<div className="flex gap-2">
          <Button variant="secondary" size="sm" onClick={load} leadingIcon={<RefreshCw className="w-4 h-4" />}>تحديث</Button>
          {canManage && !materialIssueHidden && (
            <ActivityGate element="new-material-issue">
              <Button size="sm" onClick={() => {
                setIssueForm({ requestorType: 'MANUAL', requestorName: '', warehouseId: '', notes: '' });
                setItems([]);
                setIssueModal(true);
              }} leadingIcon={<Plus className="w-4 h-4" />}>
                إذن صرف جديد
              </Button>
            </ActivityGate>
          )}
        </div>}
      />

      {stats && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <StatCard label="إجمالي الأذون" value={stats.totalIssues} />
          <StatCard label="بانتظار الاعتماد" value={stats.pendingApproval} tone="warning" />
          <StatCard label="مرحّلة اليوم" value={stats.postedToday} tone="success" />
          <StatCard label="إجمالي القيمة" value={currency.format(stats.totalValue)} tone="default" />
        </div>
      )}

      <div className="flex gap-2 items-center flex-wrap">
        {([['all', 'الكل'], ['pending', 'بانتظار الاعتماد'], ['approved', 'معتمد'], ['posted', 'مرحّل'], ['cancelled', 'ملغى']] as const).map(([k, v]) => (
          <button key={k} onClick={() => setFilter(k)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium ${filter === k ? 'bg-[var(--cerami-primary)] text-white' : 'bg-[var(--cerami-bg)] text-[var(--cerami-muted)]'}`}>{v}</button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><div className="w-8 h-8 border-2 border-line border-primary rounded-full animate-spin" /></div>
      ) : (
        <Card padding="none">
          <DataTable
            ariaLabel="أذون صرف المواد"
            rows={issues}
            rowKey={(issue) => issue.id}
            dense
            tableClassName="text-xs"
            columns={columns}
            emptyTitle="لا توجد أذون صرف"
          />
        </Card>
      )}

      {/* Create Issue Modal */}
      <Modal open={issueModal} onClose={() => setIssueModal(false)} title="إذن صرف جديد" size="xl"
        footer={<div className="flex gap-2 justify-end">
          <Button variant="ghost" onClick={() => setIssueModal(false)}>إلغاء</Button>
          <Button onClick={handleCreateIssue} leadingIcon={<FileText className="w-4 h-4" />}>إنشاء الإذن</Button>
        </div>}>
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <FormField label="نوع الجهة الطالبة" required>
              <select className={selectCls} value={issueForm.requestorType} onChange={(e) => setIssueForm({ ...issueForm, requestorType: e.target.value as any })}>
                <option value="MANUAL">يدوي</option>
                <option value="PRODUCTION">إنتاج</option>
                <option value="MAINTENANCE">صيانة</option>
                <option value="SALES">مبيعات</option>
              </select>
            </FormField>
            <FormField label="اسم الجهة الطالبة" required>
              <input className={inputCls} value={issueForm.requestorName} onChange={(e) => setIssueForm({ ...issueForm, requestorName: e.target.value })} placeholder="مثال: أمر إنتاج #123" />
            </FormField>
            <FormField label="المخزن" required>
              <select className={selectCls} value={issueForm.warehouseId} onChange={(e) => setIssueForm({ ...issueForm, warehouseId: e.target.value })}>
                <option value="">اختر المخزن...</option>
                {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </FormField>
            <FormField label="ملاحظات">
              <input className={inputCls} value={issueForm.notes} onChange={(e) => setIssueForm({ ...issueForm, notes: e.target.value })} />
            </FormField>
          </div>

          <div className="border-t border-line pt-4">
            <div className="flex items-center justify-between mb-3">
              <h4 className="font-bold text-ink">الأصناف</h4>
              <Button size="sm" variant="secondary" onClick={addItem} leadingIcon={<Plus className="w-3 h-3" />}>إضافة صنف</Button>
            </div>
            <div className="space-y-3 max-h-96 overflow-y-auto">
              {items.map((item, index) => (
                <div key={index} className="bg-surface-muted p-3 rounded-xl border border-line">
                  <div className="grid grid-cols-1 md:grid-cols-6 gap-3">
                    <FormField label="الصنف" className="md:col-span-2">
                      <select className={selectCls} value={item.productId} onChange={(e) => updateItem(index, 'productId', e.target.value)}>
                        <option value="">اختر الصنف...</option>
                        {products.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>)}
                      </select>
                    </FormField>
                    <FormField label={`الكمية (${getProductUnitLabel(products.find(p => p.id === item.productId))})`}>
                      <input type="number" className={inputCls} value={item.quantityM2} onChange={(e) => updateItem(index, 'quantityM2', parseFloat(e.target.value) || 0)} min="0.01" step="0.01" />
                    </FormField>
                    <FormField label="الموقع التخزيني">
                      <input className={inputCls} value={item.warehouseLocation || ''} onChange={(e) => updateItem(index, 'warehouseLocation', e.target.value)} placeholder="اختياري" />
                    </FormField>
                    <FormField label="رقم التشغيلة">
                      <input className={inputCls} value={item.lotNumber || ''} onChange={(e) => updateItem(index, 'lotNumber', e.target.value)} placeholder="اختياري" />
                    </FormField>
                    <div className="flex items-end">
                      <Button size="sm" variant="danger" onClick={() => removeItem(index)} leadingIcon={<XCircle className="w-3 h-3" />}>حذف</Button>
                    </div>
                  </div>
                  <FormField label="ملاحظات الصنف" className="mt-2">
                    <input className={inputCls} value={item.notes || ''} onChange={(e) => updateItem(index, 'notes', e.target.value)} placeholder="اختياري" />
                  </FormField>
                </div>
              ))}
              {items.length === 0 && (
                <div className="text-center py-8 text-muted">
                  <Package className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>لا توجد أصناف. اضغط "إضافة صنف" للبدء.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {/* Detail Modal */}
      {detailModal && (
        <Modal open={!!detailModal} onClose={() => setDetailModal(null)} title={`تفاصيل إذن الصرف ${detailModal.issueNumber}`} size="lg"
          footer={<div className="flex gap-2 justify-end">
            <Button variant="ghost" onClick={() => setDetailModal(null)}>إغلاق</Button>
          </div>}>
          <div className="space-y-4">
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              <div>
                <div className="text-xs text-muted">الجهة الطالبة</div>
                <div className="font-bold text-ink">{detailModal.requestorName}</div>
                <div className="text-xs text-muted">{requestorTypeLabel(detailModal.requestorType)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">المخزن</div>
                <div className="font-bold text-ink">{detailModal.warehouseName}</div>
              </div>
              <div>
                <div className="text-xs text-muted">التاريخ</div>
                <div className="font-bold text-ink">{detailModal.date}</div>
              </div>
              <div>
                <div className="text-xs text-muted">الحالة</div>
                <span className={`px-2 py-1 rounded-full text-xs font-bold ${statusTone(detailModal.status)}`}>
                  {statusLabel(detailModal.status)}
                </span>
              </div>
            </div>

            <div className="border-t border-line pt-4">
              <h4 className="font-bold text-ink mb-3">الأصناف</h4>
              <div className="space-y-2">
                {detailModal.items.map((item) => (
                  <div key={item.id} className="bg-surface-muted p-3 rounded-xl border border-line">
                    <div className="flex justify-between items-start">
                      <div>
                        <div className="font-bold text-ink">{item.productName}</div>
                        <div className="text-xs text-muted">{item.productSku}</div>
                      </div>
                      <div className="text-left">
                        <div className="font-mono font-black text-ink">{formatProductQuantity(item.quantityM2, products.find(p => p.id === item.productId))}</div>
                        <div className="text-xs text-muted">{currency.format(item.totalValue)}</div>
                      </div>
                    </div>
                    {(item.warehouseLocation || item.lotNumber || item.notes) && (
                      <div className="mt-2 text-xs text-muted space-y-1">
                        {item.warehouseLocation && <div>الموقع: {item.warehouseLocation}</div>}
                        {item.lotNumber && <div>التشغيلة: {item.lotNumber}</div>}
                        {item.notes && <div>ملاحظات: {item.notes}</div>}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="border-t border-line pt-4 grid grid-cols-2 md:grid-cols-4 gap-4 text-sm">
              <div>
                <div className="text-xs text-muted">إجمالي الكمية</div>
                <div className="font-bold text-ink">{detailModal.totalQuantity.toFixed(2)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">إجمالي القيمة</div>
                <div className="font-bold text-ink">{currency.format(detailModal.totalValue)}</div>
              </div>
              <div>
                <div className="text-xs text-muted">أنشئ بواسطة</div>
                <div className="font-bold text-ink">{detailModal.issuedByName}</div>
              </div>
              <div>
                <div className="text-xs text-muted">اعتمد بواسطة</div>
                <div className="font-bold text-ink">{detailModal.approvedByName || '—'}</div>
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
    </div>
  );
};

export default MaterialIssuePage;
