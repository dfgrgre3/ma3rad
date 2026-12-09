import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { intercompanySupplyDomain } from '../../../services/domains/lan/routedDomains';
import {
  ArrowLeftRight, Building2, Check, CheckCircle2, Loader2, Plus, RefreshCw, Send, XCircle,
} from 'lucide-react';
import { IntercompanySupplyService } from '../../../services/domains/inventory/IntercompanySupplyService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { useToast } from '../../../components/ui/Toast';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Modal } from '../../../components/ui/Modal';
import { getStatusTone } from '../../../config/statusColors';
import type { IntercompanyBalance, IntercompanyRequest, IntercompanyStatus } from '../../../services/domains/inventory/IntercompanySupplyService';
import { LoadingState, EmptyState } from '../../../components/ui/StateViews';

const STATUS_LABELS: Record<IntercompanyStatus, string> = {
  DRAFT: 'مسودة',
  SUBMITTED: 'بانتظار الاعتماد',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  IN_PROGRESS: 'قيد التنفيذ',
  COMPLETED: 'مكتمل',
  CANCELLED: 'ملغى',
};

const statusTone = (status: IntercompanyStatus) => getStatusTone(status).badge;

const TRANSFER_STATUS_LABELS: Record<string, string> = {
  REQUESTED: 'مطلوب',
  APPROVED: 'معتمد',
  PREPARING: 'قيد التجهيز',
  IN_TRANSIT: 'قيد النقل',
  RECEIVED_PARTIAL: 'استلام جزئي',
  RECEIVED_FULL: 'مستلم بالكامل',
  COMPLETED: 'مكتمل',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغى',
};

const inputClass = 'ui-input w-full';

interface DraftItem {
  productId: string;
  quantityM2: string;
  unitPrice: string;
}

export const IntercompanySupplyPanel: React.FC = () => {
  const toast = useToast();
  const service = useMemo(() => intercompanySupplyDomain.create(), []);
  const user = AuthService.getCurrentUser();
  const canCreate = PermissionService.can(user, 'ui.companies.intercompany.create');
  const canSubmit = PermissionService.can(user, 'ui.companies.intercompany.submit');
  const canApprove = PermissionService.can(user, 'ui.companies.intercompany.approve');
  const canExecute = PermissionService.can(user, 'ui.companies.intercompany.execute');
  const canUpdate = PermissionService.can(user, 'ui.companies.intercompany.update');

  const [requests, setRequests] = useState<IntercompanyRequest[]>([]);
  const [balances, setBalances] = useState<IntercompanyBalance[]>([]);
  const [companies, setCompanies] = useState<Array<{ id: string; code: string; name: string; currency: string | null }>>([]);
  const [products, setProducts] = useState<any[]>([]);
  const [warehousesByCompany, setWarehousesByCompany] = useState<Record<string, Array<{ id: string; name: string }>>>({});
  const [statusFilter, setStatusFilter] = useState<IntercompanyStatus | 'ALL'>('ALL');
  const [loading, setLoading] = useState(true);
  const [formOpen, setFormOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    fromCompanyId: '', toCompanyId: '', fromWarehouseId: '', toWarehouseId: '',
    pricingType: 'COST' as 'COST' | 'LIST' | 'MANUAL', notes: '',
  });
  const [items, setItems] = useState<DraftItem[]>([{ productId: '', quantityM2: '', unitPrice: '' }]);

  const load = useCallback(() => {
    setLoading(true);
    try {
      setRequests(service.getRequests(statusFilter === 'ALL' ? {} : { status: statusFilter }));
      setBalances(service.getIntercompanyBalances());
      setCompanies(service.getEligibleCompanies());
      setProducts(new ProductService().getAllProducts());
    } catch (error) {
      toast.error('تعذر تحميل طلبات التوريد الداخلي', error instanceof Error ? error.message : String(error));
    } finally {
      setLoading(false);
    }
  }, [service, statusFilter, toast]);

  useEffect(() => { load(); }, [load]);

  const loadWarehouses = useCallback(async (companyId: string) => {
    if (!companyId) return;
    try {
      const warehouses = await Promise.resolve(service.getCompanyWarehouses(companyId));
      setWarehousesByCompany((prev) => ({ ...prev, [companyId]: warehouses }));
    } catch { /* surfaced on submit */ }
  }, [service]);

  useEffect(() => {
    if (form.fromCompanyId) void loadWarehouses(form.fromCompanyId);
    if (form.toCompanyId) void loadWarehouses(form.toCompanyId);
  }, [form.fromCompanyId, form.toCompanyId, loadWarehouses]);

  const fromWarehouses = warehousesByCompany[form.fromCompanyId] ?? [];
  const toWarehouses = warehousesByCompany[form.toCompanyId] ?? [];

  const run = async (action: () => IntercompanyRequest | void | Promise<IntercompanyRequest | void>, success: string) => {
    setSaving(true);
    try {
      await Promise.resolve(action());
      toast.success(success);
      load();
    } catch (error) {
      toast.error('تعذر تنفيذ الإجراء', error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  const submitForm = (event: React.FormEvent) => {
    event.preventDefault();
    void run(() => service.createRequest({
      fromCompanyId: form.fromCompanyId,
      toCompanyId: form.toCompanyId,
      fromWarehouseId: form.fromWarehouseId,
      toWarehouseId: form.toWarehouseId,
      pricingType: form.pricingType,
      notes: form.notes || undefined,
      items: items
        .filter((item) => item.productId && Number(item.quantityM2) > 0)
        .map((item) => ({
          productId: item.productId,
          quantityM2: Number(item.quantityM2),
          unitPrice: item.unitPrice ? Number(item.unitPrice) : undefined,
        })),
    }), 'تم إنشاء طلب التوريد الداخلي.');
    setFormOpen(false);
    setForm({ fromCompanyId: '', toCompanyId: '', fromWarehouseId: '', toWarehouseId: '', pricingType: 'COST', notes: '' });
    setItems([{ productId: '', quantityM2: '', unitPrice: '' }]);
  };

  const currency = companies.find((c) => c.id === form.fromCompanyId)?.currency
    ?? companies.find((c) => c.id === form.toCompanyId)?.currency
    ?? 'EGP';
  const formatMoney = (value: number) => {
    try {
      return new Intl.NumberFormat('ar-EG', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
    } catch {
      return `${value.toLocaleString('ar-EG')} ${currency}`;
    }
  };

  return (
    <div className="erp-page">
      <PageHeader
        icon={<ArrowLeftRight className="h-5 w-5" />}
        eyebrow="المخازن WMS"
        title="التوريد بين شركات المجموعة"
        description="طلبات توريد داخلية معتمدة تنشئ تحويلًا مخزنيًا بين شركتين وتقيّدها محاسبيًا كذمم متبادلة."
        actions={
          <>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as IntercompanyStatus | 'ALL')} className={`${inputClass} w-auto`} aria-label="تصفية حسب الحالة">
              <option value="ALL">كل الحالات</option>
              {Object.entries(STATUS_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button onClick={load} className="inline-flex items-center gap-1.5 rounded-xl border border-line px-3 py-2 text-xs font-bold text-ink-secondary hover:bg-surface-muted">
              <RefreshCw className="h-3.5 w-3.5" /> تحديث
            </button>
            {canCreate && (
              <button onClick={() => setFormOpen(true)} className="inline-flex items-center gap-1.5 rounded-xl bg-primary px-4 py-2 text-xs font-bold text-white">
                <Plus className="h-4 w-4" /> طلب توريد جديد
              </button>
            )}
          </>
        }
      />

      {formOpen && (
        <Modal
          open
          onClose={() => setFormOpen(false)}
          title="طلب توريد داخلي جديد"
          icon={<ArrowLeftRight className="h-4 w-4" />}
          size="xl"
          busy={saving}
        >
        <form onSubmit={submitForm} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs font-bold text-ink-secondary">
              الشركة المورّدة
              <select required value={form.fromCompanyId} onChange={(e) => setForm({ ...form, fromCompanyId: e.target.value, fromWarehouseId: '' })} className={`${inputClass} mt-1`}>
                <option value="">اختر الشركة</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-ink-secondary">
              مخزن الإرسال
              <select required value={form.fromWarehouseId} onChange={(e) => setForm({ ...form, fromWarehouseId: e.target.value })} className={`${inputClass} mt-1`}>
                <option value="">اختر المخزن</option>
                {fromWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-ink-secondary">
              الشركة المستلمة
              <select required value={form.toCompanyId} onChange={(e) => setForm({ ...form, toCompanyId: e.target.value, toWarehouseId: '' })} className={`${inputClass} mt-1`}>
                <option value="">اختر الشركة</option>
                {companies.filter((c) => c.id !== form.fromCompanyId).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-ink-secondary">
              مخزن الاستلام
              <select required value={form.toWarehouseId} onChange={(e) => setForm({ ...form, toWarehouseId: e.target.value })} className={`${inputClass} mt-1`}>
                <option value="">اختر المخزن</option>
                {toWarehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
              </select>
            </label>
            <label className="text-xs font-bold text-ink-secondary">
              نوع التسعير
              <select value={form.pricingType} onChange={(e) => setForm({ ...form, pricingType: e.target.value as 'COST' | 'MANUAL' })} className={`${inputClass} mt-1`}>
                <option value="COST">بتكلفة الصنف</option>
                <option value="MANUAL">سعر تحويل يدوي</option>
              </select>
            </label>
            <label className="text-xs font-bold text-ink-secondary sm:col-span-3">
              ملاحظات
              <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className={`${inputClass} mt-1`} placeholder="سبب التوريد أو مرجع المشروع" />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-black">الأصناف</h3>
              <button type="button" onClick={() => setItems([...items, { productId: '', quantityM2: '', unitPrice: '' }])} className="text-xs font-bold text-primary hover:underline">+ إضافة صنف</button>
            </div>
            {items.map((item, index) => (
              <div key={index} className="grid gap-2 sm:grid-cols-[1fr_120px_120px_32px]">
                <select required value={item.productId} onChange={(e) => setItems(items.map((it, i) => i === index ? { ...it, productId: e.target.value } : it))} className={inputClass}>
                  <option value="">اختر الصنف</option>
                  {products.filter((p) => p.isActive !== false).map((p) => <option key={p.id} value={p.id}>{p.name} {p.sku ? `(${p.sku})` : ''}</option>)}
                </select>
                <input required type="number" min="0.001" step="0.001" value={item.quantityM2} onChange={(e) => setItems(items.map((it, i) => i === index ? { ...it, quantityM2: e.target.value } : it))} placeholder="الكمية" className={inputClass} />
                {form.pricingType === 'MANUAL' ? (
                  <input type="number" min="0" step="0.01" value={item.unitPrice} onChange={(e) => setItems(items.map((it, i) => i === index ? { ...it, unitPrice: e.target.value } : it))} placeholder="سعر الوحدة" className={inputClass} />
                ) : <span className="self-center text-center text-[10px] text-muted">بسعر التكلفة</span>}
                <button type="button" onClick={() => setItems(items.filter((_, i) => i !== index))} disabled={items.length === 1} className="rounded-lg text-muted hover:bg-danger-soft hover:text-danger disabled:opacity-30" aria-label="حذف الصنف">
                  <XCircle className="mx-auto h-5 w-5" />
                </button>
              </div>
            ))}
          </div>

          <div className="flex justify-end gap-2 border-t border-line pt-3">
            <button type="button" onClick={() => setFormOpen(false)} className="rounded-xl bg-surface-sunken px-4 py-2.5 text-xs font-bold text-ink-secondary">إلغاء</button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50">
              {saving && <Loader2 className="h-4 w-4 animate-spin" />} إنشاء الطلب
            </button>
          </div>
        </form>
        </Modal>
      )}

      {balances.length > 0 && (
        <section className="rounded-2xl border border-line bg-surface p-4">
          <h2 className="mb-3 text-xs font-black">أرصدة الذمم بين الشركات (قبل استبعاد التجميع)</h2>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {balances.map((balance, index) => (
              <div key={`${balance.companyId}-${balance.accountCode}-${index}`} className="rounded-xl bg-surface-muted p-3">
                <p className="truncate text-[10px] font-semibold text-muted">{balance.companyName ?? balance.companyId} — {balance.accountName ?? balance.accountCode}</p>
                <p className={`mt-1 text-sm font-black ${balance.netBalance >= 0 ? 'text-ink' : 'text-danger'}`}>
                  {formatMoney(Math.abs(balance.netBalance))} {balance.netBalance < 0 ? 'دائن' : 'مدين'}
                </p>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="space-y-3">
        {loading ? (
          <LoadingState />
        ) : requests.length === 0 ? (
          <EmptyState
            icon={Building2}
            title={`لا توجد طلبات توريد داخلي${statusFilter !== 'ALL' ? ' بهذه الحالة' : ''}.`}
          />
        ) : requests.map((request) => (
          <article key={request.id} className="rounded-2xl border border-line bg-surface p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-xs font-black text-ink">{request.requestNumber}</span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusTone(request.status)}`}>{STATUS_LABELS[request.status]}</span>
                  {request.transferStatus && (
                    <span className="rounded-full bg-surface-sunken px-2.5 py-0.5 text-[10px] font-bold text-muted">
                      التحويل: {TRANSFER_STATUS_LABELS[request.transferStatus] ?? request.transferStatus}
                    </span>
                  )}
                </div>
                <p className="mt-1.5 flex items-center gap-1.5 text-sm font-bold text-ink">
                  <Building2 className="h-4 w-4 text-primary" />
                  {request.fromCompanyName ?? '—'}
                  <ArrowLeftRight className="h-3.5 w-3.5 text-muted" />
                  {request.toCompanyName ?? '—'}
                </p>
                <p className="mt-1 text-[11px] text-muted">
                  {request.fromWarehouseName ?? '—'} ← {request.toWarehouseName ?? '—'}
                  {' · '}{request.items.length} صنف{request.requesterName ? ` · ${request.requesterName}` : ''}
                  {request.rejectionReason ? ` · سبب الرفض: ${request.rejectionReason}` : ''}
                </p>
              </div>
              <div className="text-end">
                <p className="text-sm font-black text-ink">{formatMoney(request.totalValue)}</p>
                <p className="text-[10px] text-muted">{request.pricingType === 'MANUAL' ? 'تسعير يدوي' : request.pricingType === 'LIST' ? 'سعر القائمة' : 'بتكلفة الصنف'}</p>
              </div>
            </div>

            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
              {request.status === 'DRAFT' && canSubmit && (
                <button onClick={() => run(() => service.submitRequest(request.id), 'تم إرسال الطلب للاعتماد.')} disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-accent-soft px-3 py-1.5 text-xs font-bold text-primary disabled:opacity-40">
                  <Send className="h-3.5 w-3.5" /> إرسال للاعتماد
                </button>
              )}
              {request.status === 'SUBMITTED' && canApprove && (
                <>
                  <button onClick={() => run(() => service.approveRequest(request.id), 'تم اعتماد الطلب.')} disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-success-soft px-3 py-1.5 text-xs font-bold text-success disabled:opacity-40">
                    <Check className="h-3.5 w-3.5" /> اعتماد
                  </button>
                  <button onClick={() => {
                    const reason = window.prompt('سبب رفض الطلب (اختياري):');
                    if (reason === null) return;
                    void run(() => service.rejectRequest(request.id, reason || undefined), 'تم رفض الطلب.');
                  }} disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-danger-soft px-3 py-1.5 text-xs font-bold text-danger disabled:opacity-40">
                    <XCircle className="h-3.5 w-3.5" /> رفض
                  </button>
                </>
              )}
              {request.status === 'APPROVED' && canExecute && (
                <button onClick={() => run(() => service.executeRequest(request.id), 'تم إنشاء التحويل المخزني — راجع شاشة التحويلات للإرسال والاستلام.')} disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-1.5 text-xs font-bold text-white disabled:opacity-40">
                  <ArrowLeftRight className="h-3.5 w-3.5" /> تنفيذ التحويل
                </button>
              )}
              {request.status === 'IN_PROGRESS' && canExecute && request.transferStatus && ['RECEIVED_FULL', 'COMPLETED'].includes(request.transferStatus) && !request.journalEntrySellerId && (
                <button onClick={() => run(() => service.settleRequest(request.id), 'تم ترحيل القيود بين الشركتين.')} disabled={saving} className="inline-flex items-center gap-1 rounded-lg bg-success-soft px-3 py-1.5 text-xs font-bold text-success disabled:opacity-40">
                  <CheckCircle2 className="h-3.5 w-3.5" /> تسوية وترحيل القيود
                </button>
              )}
              {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(request.status) && canUpdate && !request.transferId && (
                <button onClick={() => run(() => service.cancelRequest(request.id), 'تم إلغاء الطلب.')} disabled={saving} className="ms-auto rounded-lg px-3 py-1.5 text-xs font-bold text-danger hover:bg-danger-soft disabled:opacity-40">
                  إلغاء
                </button>
              )}
              {request.status === 'COMPLETED' && (
                <span className="ms-auto inline-flex items-center gap-1 text-[10px] font-bold text-success">
                  <CheckCircle2 className="h-3.5 w-3.5" /> تم ترحيل القيدين محاسبيًا
                </span>
              )}
            </div>
          </article>
        ))}
      </section>
    </div>
  );
};

export default IntercompanySupplyPanel;
