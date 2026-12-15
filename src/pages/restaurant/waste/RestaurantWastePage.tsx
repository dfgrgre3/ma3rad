import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Trash2, Plus, Send, CheckCircle2, XCircle, Printer, Eye, Pencil, Tags, PackagePlus, Paperclip, AlertTriangle, Clock3 } from 'lucide-react';
import { PageHeader } from '../../../components/ui/PageHeader';
import { Card, StatCard } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { DataTable, type DataTableColumn } from '../../../components/ui/DataTable';
import { Modal } from '../../../components/ui/Modal';
import { FormField } from '../../../components/ui/FormField';
import { useToast } from '../../../components/ui/Toast';
import { LoadingState } from '../../../components/ui/StateViews';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import {
  RestaurantWasteService, WASTE_CATEGORY_LABEL, WASTE_DEPARTMENTS, type WasteAnalytics, type WasteCategory, type WasteReason, type WasteRecord, type WasteReductionSuggestion, type WasteStatus, type WasteSummary,
} from '../../../services/domains/restaurant/RestaurantWasteService';
import { ApprovalRetryModal, extractApprovalId, isApprovalRequiredError } from '../shared/ApprovalRetryModal';
import { InventoryService } from '../../../services/domains/inventory/InventoryService';
import { ProductService } from '../../../services/domains/products/ProductService';
import type { Product } from '../../../types/products';
import { buildExportHtml, printHtml } from '../../../utils/export/export';
import { localDateString } from '../../../utils/shared/date';
import { ConfirmModal } from '../shared/ConfirmModal';
import { PromptModal } from '../shared/PromptModal';
import { RestaurantExportBar, RESTAURANT_EXPORT_PERMISSION } from '../shared/RestaurantExportBar';
import { createRoutedRestaurantWasteService } from '../../../services/domains/restaurant/restaurantRecipeWasteLanOps';

const currency = new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 });
const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

const STATUS_LABEL: Record<WasteStatus, string> = { DRAFT: 'مسودة', PENDING: 'بانتظار الاعتماد', APPROVED: 'معتمد', REJECTED: 'مرفوض' };
const STATUS_CLASS: Record<WasteStatus, string> = {
  DRAFT: 'bg-surface-muted text-muted', PENDING: 'bg-warning-soft text-warning',
  APPROVED: 'bg-success-soft text-success', REJECTED: 'bg-danger-soft text-danger',
};

interface WasteForm {
  id?: string;
  date: string; warehouseId: string; productId: string; quantity: string; reasonId: string;
  employeeId: string; employeeName: string; department: string; shiftId: string; lotId: string;
  notes: string; attachment: string | null; attachmentName: string | null;
}
const emptyForm = (warehouseId = ''): WasteForm => ({
  date: localDateString(), warehouseId, productId: '', quantity: '', reasonId: '', employeeId: '', employeeName: '',
  department: '', shiftId: '', lotId: '', notes: '', attachment: null, attachmentName: null,
});

export const RestaurantWastePage: React.FC = () => {
  const toast = useToast();
  const navigate = useNavigate();
  const can = usePermission();
  const canManage = can('restaurant.waste.manage');
  const canApprove = can('restaurant.waste.approve');
  const service = useMemo(() => createRoutedRestaurantWasteService(), []);
  const inventory = useMemo(() => new InventoryService(), []);
  const productsService = useMemo(() => new ProductService(), []);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [records, setRecords] = useState<WasteRecord[]>([]);
  const [summary, setSummary] = useState<WasteSummary | null>(null);
  const [analytics, setAnalytics] = useState<WasteAnalytics | null>(null);
  const [newCategory, setNewCategory] = useState<WasteCategory>('OTHER');
  const [reasons, setReasons] = useState<WasteReason[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [filters, setFilters] = useState({ status: '', reasonId: '', warehouseId: '', dateFrom: '', dateTo: '', search: '' });
  const [form, setForm] = useState<WasteForm | null>(null);
  const [detail, setDetail] = useState<WasteRecord | null>(null);
  const [reasonsOpen, setReasonsOpen] = useState(false);
  const [newReason, setNewReason] = useState('');
  const [rejecting, setRejecting] = useState<WasteRecord | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; message: string; label: string; run: () => void } | null>(null);
  const [employees, setEmployees] = useState<Array<{ id: string; name: string }>>([]);
  const [shifts, setShifts] = useState<Array<{ id: string; label: string }>>([]);
  const [lots, setLots] = useState<Array<{ id: string; lotNumber: string | null; expiryDate: string; remaining: number }>>([]);
  const [suggestions, setSuggestions] = useState<WasteReductionSuggestion[]>([]);
  const [approvalRetry, setApprovalRetry] = useState<{ record: WasteRecord; approvalId: string; message: string } | null>(null);

  const activeFilters = () => ({
    status: (filters.status || undefined) as WasteStatus | undefined,
    reasonId: filters.reasonId || undefined, warehouseId: filters.warehouseId || undefined,
    dateFrom: filters.dateFrom || undefined, dateTo: filters.dateTo || undefined, search: filters.search || undefined,
  });

  const load = () => {
    setLoading(true);
    try {
      setRecords(service.getRecords(activeFilters()));
      setSummary(service.getSummary(activeFilters()));
      setAnalytics(service.getAnalytics({ dateFrom: filters.dateFrom || undefined, dateTo: filters.dateTo || undefined, warehouseId: filters.warehouseId || undefined }));
      setReasons(service.getReasons(true));
      setWarehouses(inventory.getAllWarehouses());
      setProducts(productsService.getAllProducts().filter((p) => p.isActive));
      setEmployees(service.getEmployees());
      setShifts(service.getShifts());
      setSuggestions(service.getReductionSuggestions({ dateFrom: filters.dateFrom || undefined, dateTo: filters.dateTo || undefined, warehouseId: filters.warehouseId || undefined }));
    } catch (e: any) {
      toast.error('تعذر تحميل الهالك', e?.message);
    } finally { setLoading(false); }
  };
  useEffect(() => { load(); }, [filters]);

  const run = async (fn: () => void | Promise<unknown>, okMessage: string) => {
    setBusy(true);
    try { await fn(); toast.success(okMessage); load(); }
    catch (e: any) { toast.error('تعذر تنفيذ العملية', e?.message); }
    finally { setBusy(false); }
  };

  const selectedProduct = form ? products.find((p) => p.id === form.productId) : undefined;
  const unitCost = Number(selectedProduct?.costPrice ?? 0);
  const qty = Number(form?.quantity || 0);
  const available = useMemo(() => {
    if (!form?.warehouseId || !form.productId) return null;
    try { return service.getAvailableQuantity(form.warehouseId, form.productId); } catch { return null; }
  }, [form?.warehouseId, form?.productId, service]);

  useEffect(() => {
    if (!form?.warehouseId || !form.productId) { setLots([]); return; }
    try { setLots(service.getProductLots(form.warehouseId, form.productId)); } catch { setLots([]); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form?.warehouseId, form?.productId]);

  const openNew = () => setForm(emptyForm(warehouses[0]?.id ?? ''));
  const openEdit = (r: WasteRecord) => setForm({
    id: r.id, date: r.date, warehouseId: r.warehouseId, productId: r.productId, quantity: String(r.quantity), reasonId: r.reasonId,
    employeeId: r.employeeId ?? '', employeeName: r.employeeName ?? '', department: r.department ?? '', shiftId: r.shiftId ?? '', lotId: r.lotId ?? '',
    notes: r.notes ?? '', attachment: r.attachment, attachmentName: r.attachmentName,
  });

  const toInput = (f: WasteForm) => ({
    date: f.date, warehouseId: f.warehouseId, productId: f.productId, quantity: Number(f.quantity), reasonId: f.reasonId,
    employeeId: f.employeeId || null, employeeName: f.employeeName, department: f.department || null, shiftId: f.shiftId || null, lotId: f.lotId || null,
    notes: f.notes, attachment: f.attachment, attachmentName: f.attachmentName,
  });

  const saveForm = async (thenSubmit: boolean) => {
    if (!form) return;
    setBusy(true);
    try {
      const saved = await service.saveDraft(toInput(form), form.id);
      if (thenSubmit) await service.submitForApproval(saved.id);
      toast.success(thenSubmit ? 'تم الحفظ والإرسال للموافقة' : 'تم حفظ المسودة');
      setForm(null); load();
    } catch (e: any) { toast.error('تعذر الحفظ', e?.message); }
    finally { setBusy(false); }
  };

  const doApprove = async (r: WasteRecord, approvalId?: string) => {
    setBusy(true);
    try {
      await service.approve(r.id, approvalId);
      toast.success('تم اعتماد الهالك وخصم المخزون');
      setApprovalRetry(null);
      setDetail(null);
      load();
    } catch (e: any) {
      if (isApprovalRequiredError(e?.message)) {
        setApprovalRetry({ record: r, approvalId: extractApprovalId(e.message), message: e.message });
      } else {
        toast.error('تعذر الاعتماد', e?.message);
      }
    } finally { setBusy(false); }
  };

  const approveNow = (r: WasteRecord) => setConfirm({
    title: 'اعتماد الهالك',
    message: `سيتم خصم ${r.quantity} من «${r.productName}» من مخزن ${r.warehouseName} وتسجيل قيمة الهالك ضمن تكلفة التشغيل. متابعة؟`,
    label: 'اعتماد',
    run: () => { void doApprove(r); },
  });

  const onFile = (file?: File) => {
    if (!file || !form) return;
    if (file.size > MAX_ATTACHMENT_BYTES) { toast.error('المرفق أكبر من 2 ميجابايت'); return; }
    const reader = new FileReader();
    reader.onload = () => setForm((f) => (f ? { ...f, attachment: String(reader.result), attachmentName: file.name } : f));
    reader.readAsDataURL(file);
  };

  const exportColumns = [
    { key: 'number', label: 'رقم العملية' }, { key: 'date', label: 'التاريخ' }, { key: 'warehouse', label: 'المخزن' },
    { key: 'product', label: 'الصنف' }, { key: 'qty', label: 'الكمية', type: 'number' as const }, { key: 'unit', label: 'الوحدة' },
    { key: 'unitCost', label: 'تكلفة الوحدة', type: 'number' as const }, { key: 'total', label: 'إجمالي القيمة', type: 'number' as const },
    { key: 'reason', label: 'السبب' }, { key: 'category', label: 'نوع الهالك' }, { key: 'employee', label: 'الموظف' }, { key: 'status', label: 'الحالة' },
  ];
  const exportRows = (list: WasteRecord[]) => list.map((r) => ({
    number: r.wasteNumber, date: r.date, warehouse: r.warehouseName, product: r.productName, qty: r.quantity, unit: r.unit ?? '',
    unitCost: r.unitCost, total: r.totalValue, reason: r.reasonName, category: WASTE_CATEGORY_LABEL[r.reasonCategory] ?? '', employee: r.employeeName ?? '', status: STATUS_LABEL[r.status],
  }));

  const printRecord = (r: WasteRecord) => {
    try {
      printHtml(buildExportHtml({
        title: `إذن هالك ${r.wasteNumber}`, subtitle: `${r.date} — ${STATUS_LABEL[r.status]}`,
        columns: exportColumns, rows: exportRows([r]), permission: RESTAURANT_EXPORT_PERMISSION,
        kpis: [{ label: 'إجمالي القيمة', value: currency.format(r.totalValue) }],
        notes: r.notes ?? undefined,
      } as any));
    } catch (e: any) { toast.error(e?.message ?? 'تعذرت الطباعة'); }
  };
  const printReport = () => {
    try {
      printHtml(buildExportHtml({
        title: 'تقرير الهالك والتالف', subtitle: `${filters.dateFrom || 'البداية'} → ${filters.dateTo || 'اليوم'}`,
        columns: exportColumns, rows: exportRows(records), permission: RESTAURANT_EXPORT_PERMISSION,
        kpis: [
          { label: 'هالك معتمد', value: currency.format(summary?.approvedValue ?? 0), hint: `${summary?.approvedCount ?? 0} عملية` },
          { label: 'بانتظار الاعتماد', value: currency.format(summary?.pendingValue ?? 0), hint: `${summary?.pendingCount ?? 0} عملية` },
        ],
      } as any));
    } catch (e: any) { toast.error(e?.message ?? 'تعذرت الطباعة'); }
  };

  const columns: DataTableColumn<WasteRecord>[] = [
    { key: 'number', header: 'رقم العملية', render: (r) => <span className="font-medium">{r.wasteNumber}</span> },
    { key: 'date', header: 'التاريخ', render: (r) => r.date },
    { key: 'wh', header: 'المخزن', render: (r) => r.warehouseName },
    { key: 'product', header: 'الصنف', render: (r) => r.productName },
    { key: 'qty', header: 'الكمية', render: (r) => `${r.quantity}${r.unit ? ` ${r.unit}` : ''}` },
    { key: 'unit', header: 'تكلفة الوحدة', render: (r) => currency.format(r.unitCost) },
    { key: 'total', header: 'إجمالي القيمة', render: (r) => <b className="text-danger">{currency.format(r.totalValue)}</b> },
    { key: 'reason', header: 'السبب', render: (r) => r.reasonName },
    { key: 'cat', header: 'النوع', render: (r) => WASTE_CATEGORY_LABEL[r.reasonCategory] ?? r.reasonCategory },
    { key: 'emp', header: 'الموظف', render: (r) => (<span>{r.employeeName ?? '—'}{r.department ? <span className="block text-[10px] text-muted">{r.department}</span> : null}</span>) },
    { key: 'att', header: '', render: (r) => (r.attachment ? <Paperclip size={14} /> : null) },
    { key: 'status', header: 'الحالة', render: (r) => <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_CLASS[r.status]}`}>{STATUS_LABEL[r.status]}</span> },
    {
      key: 'actions', header: '', render: (r) => (
        <div className="flex gap-1">
          <Button size="sm" variant="ghost" iconOnly title="عرض" leadingIcon={<Eye size={14} />} onClick={() => setDetail(r)} />
          {canManage && (r.status === 'DRAFT' || r.status === 'REJECTED') && (
            <Button size="sm" variant="ghost" iconOnly title="تعديل" leadingIcon={<Pencil size={14} />} onClick={() => openEdit(r)} />
          )}
          {canManage && (r.status === 'DRAFT' || r.status === 'REJECTED') && (
            <Button size="sm" variant="ghost" iconOnly title="إرسال للموافقة" leadingIcon={<Send size={14} />}
              onClick={() => run(async () => await service.submitForApproval(r.id), 'تم الإرسال للموافقة')} />
          )}
          {canApprove && r.status === 'PENDING' && (
            <Button size="sm" variant="ghost" iconOnly title="اعتماد" leadingIcon={<CheckCircle2 size={14} className="text-success" />} onClick={() => approveNow(r)} />
          )}
          {canApprove && r.status === 'PENDING' && (
            <Button size="sm" variant="ghost" iconOnly title="رفض" leadingIcon={<XCircle size={14} className="text-danger" />} onClick={() => setRejecting(r)} />
          )}
          {canManage && (r.status === 'DRAFT' || r.status === 'REJECTED') && (
            <Button size="sm" variant="ghost" iconOnly title="حذف" leadingIcon={<Trash2 size={14} className="text-danger" />}
              onClick={() => setConfirm({ title: 'حذف', message: `حذف العملية ${r.wasteNumber}؟`, label: 'حذف', run: () => run(async () => await service.deleteDraft(r.id), 'تم الحذف') })} />
          )}
        </div>
      ),
    },
  ];

  const formValid = !!form && !!form.warehouseId && !!form.productId && qty > 0 && !!form.reasonId;

  return (
    <div className="space-y-4 p-6" dir="rtl">
      <PageHeader title="الهالك والتالف" description="تسجيل الهالك واعتماده — عند الاعتماد يُخصم المخزون وتُسجَّل القيمة ضمن تكلفة التشغيل"
        actions={(
          <div className="flex flex-wrap items-center gap-2">
            <RestaurantExportBar title="الهالك والتالف" fileName="restaurant-waste" columns={exportColumns} rows={exportRows(records)} />
            <Button variant="secondary" leadingIcon={<Printer size={16} />} onClick={printReport} disabled={records.length === 0}>طباعة التقرير</Button>
            {canManage && <Button variant="secondary" leadingIcon={<Tags size={16} />} onClick={() => setReasonsOpen(true)}>إضافة سبب</Button>}
            {canManage && <Button variant="secondary" leadingIcon={<PackagePlus size={16} />} onClick={() => navigate('/products')}>إضافة صنف</Button>}
            {canManage && <Button variant="primary" leadingIcon={<Plus size={16} />} onClick={openNew}>تسجيل هالك</Button>}
          </div>
        )} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatCard label="قيمة الهالك المعتمد" value={currency.format(summary?.approvedValue ?? 0)} icon={<Trash2 size={18} />} tone="danger" />
        <StatCard label="عمليات معتمدة" value={summary?.approvedCount ?? 0} icon={<CheckCircle2 size={18} />} />
        <StatCard label="بانتظار الاعتماد" value={`${summary?.pendingCount ?? 0} (${currency.format(summary?.pendingValue ?? 0)})`} icon={<Clock3 size={18} />} tone={summary?.pendingCount ? 'warning' : 'default'} />
        <StatCard label="مسودات" value={summary?.draftCount ?? 0} icon={<AlertTriangle size={18} />} />
      </div>

      {summary && summary.byReason.length > 0 && (
        <Card className="p-3">
          <div className="mb-2 text-sm font-semibold">الهالك المعتمد حسب السبب</div>
          <div className="space-y-1">
            {summary.byReason.map((s) => {
              const pct = summary.approvedValue > 0 ? (s.value / summary.approvedValue) * 100 : 0;
              return (
                <div key={s.reasonName} className="flex items-center gap-2 text-xs">
                  <span className="w-40 shrink-0">{s.reasonName}</span>
                  <div className="h-2 flex-1 rounded bg-surface-muted"><div className="h-2 rounded bg-danger" style={{ width: `${pct}%` }} /></div>
                  <span className="w-28 shrink-0 text-start">{currency.format(s.value)} ({s.count})</span>
                </div>
              );
            })}
          </div>
          {summary.byItem?.length > 0 && (
            <div className="mt-3">
              <div className="mb-2 text-sm font-semibold">أكبر الأصناف هالكاً (معتمد)</div>
              <div className="space-y-1">
                {summary.byItem.map((s) => (
                  <div key={s.productId} className="flex items-center gap-2 text-xs">
                    <span className="w-40 shrink-0">{s.productName}</span>
                    <span className="shrink-0 text-muted">{s.quantity} × ({s.count})</span>
                    <span className="text-start font-semibold text-danger">{currency.format(s.value)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      )}

      {analytics && (
        <Card className="space-y-3 p-3">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatCard label="مبيعات الفترة" value={currency.format(analytics.salesValue)} icon={<CheckCircle2 size={18} />} />
            <StatCard label="الهالك من المبيعات" value={`${analytics.wastePctOfSales}%`} icon={<Trash2 size={18} />} tone={analytics.wastePctOfSales > 3 ? 'danger' : 'default'} />
            <StatCard label="فرق غير مفسَّر (فعلي − نظري − هالك)" value={currency.format(analytics.unexplainedValue)} icon={<AlertTriangle size={18} />} tone={analytics.unexplainedValue > 0 ? 'warning' : 'default'} />
            <StatCard label="هالك معتمد" value={currency.format(analytics.wasteValue)} icon={<Trash2 size={18} />} />
          </div>
          {analytics.alerts.length > 0 && (
            <div className="space-y-1">
              {analytics.alerts.map((a) => (
                <div key={a.branchId} className="flex items-center gap-2 rounded-lg bg-danger-soft p-2 text-xs text-danger">
                  <AlertTriangle size={14} /><span><b>إنذار هالك:</b> {a.message}</span>
                </div>
              ))}
            </div>
          )}
          {analytics.byBranch.length > 1 && (
            <div>
              <div className="mb-1 text-sm font-semibold">الهالك حسب الفرع (كنسبة من مبيعاته)</div>
              <div className="flex flex-wrap gap-2 text-xs">
                {analytics.byBranch.map((b) => (
                  <span key={b.branchId} className={`rounded-full px-2 py-1 ${b.wastePctOfSales > 3 ? 'bg-danger-soft text-danger' : 'bg-surface-muted'}`}>
                    {b.branchName}: <b>{currency.format(b.wasteValue)}</b> ({b.wastePctOfSales}%)
                  </span>
                ))}
              </div>
            </div>
          )}
          {analytics.byCategory.length > 0 && (
            <div>
              <div className="mb-1 text-sm font-semibold">الهالك المعتمد حسب نوع السبب</div>
              <div className="flex flex-wrap gap-2 text-xs">
                {analytics.byCategory.map((c) => (
                  <span key={c.category} className="rounded-full bg-surface-muted px-2 py-1">{c.label}: <b>{currency.format(c.value)}</b> ({c.pctOfWaste}%)</span>
                ))}
              </div>
            </div>
          )}
          {analytics.consumption.length > 0 && (
            <div className="overflow-x-auto">
              <div className="mb-1 text-sm font-semibold">الاستهلاك الفعلي مقابل المفترض (حسب الوصفات)</div>
              <table className="w-full text-xs">
                <thead><tr className="text-start text-muted">
                  <th className="p-1 text-start">الخامة</th><th className="p-1 text-start">المفترض</th><th className="p-1 text-start">هالك مسجل</th>
                  <th className="p-1 text-start">الفعلي</th><th className="p-1 text-start">الفرق</th><th className="p-1 text-start">قيمة الفرق</th>
                </tr></thead>
                <tbody>
                  {analytics.consumption.slice(0, 15).map((c) => (
                    <tr key={c.productId} className="border-t">
                      <td className="p-1">{c.productName}</td><td className="p-1">{c.theoreticalQty}</td><td className="p-1">{c.wasteQty}</td>
                      <td className="p-1">{c.actualQty}</td>
                      <td className={`p-1 ${c.varianceQty > 0 ? 'text-danger' : ''}`}>{c.varianceQty} ({c.variancePct}%)</td>
                      <td className={`p-1 ${c.varianceValue > 0 ? 'text-danger' : ''}`}>{currency.format(c.varianceValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {suggestions.length > 0 && (
        <Card className="space-y-2 p-3">
          <div className="text-sm font-semibold">إجراءات مقترحة لتقليل الفاقد</div>
          <ul className="space-y-1.5">
            {suggestions.map((s, i) => (
              <li key={i} className="rounded-lg bg-[var(--cerami-surface-2)] p-2 text-xs">
                <b>{s.title}</b> — {s.action}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <input className="rounded-lg border px-2 py-1 text-xs" placeholder="بحث برقم العملية / الصنف / الموظف" value={filters.search}
            onChange={(e) => setFilters({ ...filters, search: e.target.value })} />
          <select className="rounded-lg border px-2 py-1 text-xs" value={filters.status} onChange={(e) => setFilters({ ...filters, status: e.target.value })}>
            <option value="">كل الحالات</option>
            {(Object.keys(STATUS_LABEL) as WasteStatus[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          </select>
          <select className="rounded-lg border px-2 py-1 text-xs" value={filters.reasonId} onChange={(e) => setFilters({ ...filters, reasonId: e.target.value })}>
            <option value="">كل الأسباب</option>
            {reasons.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
          </select>
          <select className="rounded-lg border px-2 py-1 text-xs" value={filters.warehouseId} onChange={(e) => setFilters({ ...filters, warehouseId: e.target.value })}>
            <option value="">كل المخازن</option>
            {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
          </select>
          <label className="flex items-center gap-1 text-xs">من <input type="date" className="rounded-lg border px-2 py-1" value={filters.dateFrom} onChange={(e) => setFilters({ ...filters, dateFrom: e.target.value })} /></label>
          <label className="flex items-center gap-1 text-xs">إلى <input type="date" className="rounded-lg border px-2 py-1" value={filters.dateTo} onChange={(e) => setFilters({ ...filters, dateTo: e.target.value })} /></label>
        </div>
        {loading ? <LoadingState /> : (
          <DataTable ariaLabel="عمليات الهالك" columns={columns} rows={records} rowKey={(r) => r.id}
            emptyTitle="لا توجد عمليات هالك" emptyDescription="سجّل أول عملية هالك لمتابعة أثرها على الربحية" />
        )}
      </Card>

      {/* Create / edit */}
      <Modal open={!!form} onClose={() => setForm(null)} title={form?.id ? 'تعديل عملية هالك' : 'تسجيل هالك'} size="lg"
        footer={(
          <>
            <Button variant="secondary" onClick={() => setForm(null)}>إلغاء</Button>
            <Button variant="secondary" loading={busy} disabled={!formValid} onClick={() => saveForm(false)}>حفظ كمسودة</Button>
            <Button variant="primary" loading={busy} disabled={!formValid} leadingIcon={<Send size={14} />} onClick={() => saveForm(true)}>إرسال للموافقة</Button>
          </>
        )}>
        {form && (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <FormField label="التاريخ" required><input type="date" className="w-full rounded-lg border px-2 py-1.5" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} /></FormField>
              <FormField label="المخزن" required>
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.warehouseId} onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}>
                  <option value="">اختر…</option>
                  {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
                </select>
              </FormField>
              <FormField label="الصنف" required>
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
                  <option value="">اختر…</option>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.sku ? ` (${p.sku})` : ''}</option>)}
                </select>
              </FormField>
              <FormField label="الكمية" required hint={available != null ? `المتاح بالمخزن: ${available}` : undefined}>
                <input type="number" min={0.001} step="0.001" className="w-full rounded-lg border px-2 py-1.5" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} />
              </FormField>
              <FormField label="سبب الهالك" required>
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.reasonId} onChange={(e) => setForm({ ...form, reasonId: e.target.value })}>
                  <option value="">اختر…</option>
                  {reasons.filter((r) => r.isActive).map((r) => <option key={r.id} value={r.id}>{r.name} — {WASTE_CATEGORY_LABEL[r.category]}</option>)}
                </select>
              </FormField>
              <FormField label="الموظف المسؤول" hint="يُسجَّل باسمك إن تُرك فارغًا">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.employeeId} onChange={(e) => setForm({ ...form, employeeId: e.target.value })}>
                  <option value="">أنا (مُنشئ العملية)</option>
                  {employees.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                </select>
              </FormField>
              <FormField label="القسم">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
                  <option value="">اختر…</option>
                  {WASTE_DEPARTMENTS.map((d) => <option key={d} value={d}>{d}</option>)}
                </select>
              </FormField>
              <FormField label="الوردية">
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.shiftId} onChange={(e) => setForm({ ...form, shiftId: e.target.value })}>
                  <option value="">بدون وردية محددة</option>
                  {shifts.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </FormField>
              <FormField label="دفعة المخزون (اختياري)" hint={lots.length === 0 ? 'لا توجد دفعات مرقمة لهذا الصنف بالمخزن' : undefined}>
                <select className="w-full rounded-lg border px-2 py-1.5" value={form.lotId} onChange={(e) => setForm({ ...form, lotId: e.target.value })}>
                  <option value="">بدون دفعة محددة</option>
                  {lots.map((l) => <option key={l.id} value={l.id}>{l.lotNumber ?? l.id} — تنتهي {l.expiryDate} (متبقٍ {l.remaining})</option>)}
                </select>
              </FormField>
            </div>
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-[var(--cerami-surface-2)] p-2 text-sm">
              <div>الوحدة: <b>{String((selectedProduct as any)?.sellUnit ?? (selectedProduct as any)?.baseUnit ?? '—')}</b></div>
              <div>تكلفة الوحدة: <b>{currency.format(unitCost)}</b></div>
              <div>إجمالي قيمة الهالك: <b className="text-danger">{currency.format(unitCost * qty)}</b></div>
              {available != null && qty > available && (
                <div className="col-span-2 text-xs text-danger">الكمية أكبر من الرصيد المتاح — لن يمكن اعتمادها حتى يتوفر الرصيد.</div>
              )}
            </div>
            <FormField label="ملاحظات"><input className="w-full rounded-lg border px-2 py-1.5" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></FormField>
            <FormField label="صورة أو مرفق (حتى 2 ميجابايت)">
              <div className="space-y-2">
                <input type="file" accept="image/*,application/pdf" className="text-sm" onChange={(e) => onFile(e.target.files?.[0])} />
                {form.attachment && (
                  <div className="flex items-center gap-2 text-xs">
                    {form.attachment.startsWith('data:image') && <img src={form.attachment} alt="" className="h-16 rounded border" />}
                    <span>{form.attachmentName}</span>
                    <Button size="sm" variant="ghost" onClick={() => setForm({ ...form, attachment: null, attachmentName: null })}>إزالة</Button>
                  </div>
                )}
              </div>
            </FormField>
          </div>
        )}
      </Modal>

      {/* Detail */}
      <Modal open={!!detail} onClose={() => setDetail(null)} title={detail ? `عملية هالك ${detail.wasteNumber}` : ''} size="lg"
        footer={detail && (
          <>
            <Button variant="secondary" leadingIcon={<Printer size={14} />} onClick={() => printRecord(detail)}>طباعة</Button>
            {canApprove && detail.status === 'PENDING' && <Button variant="danger" onClick={() => { setRejecting(detail); setDetail(null); }}>رفض</Button>}
            {canApprove && detail.status === 'PENDING' && <Button variant="success" loading={busy} leadingIcon={<CheckCircle2 size={14} />} onClick={() => approveNow(detail)}>اعتماد الهالك</Button>}
          </>
        )}>
        {detail && (
          <div className="space-y-2 text-sm">
            <span className={`rounded-full px-2 py-0.5 text-xs ${STATUS_CLASS[detail.status]}`}>{STATUS_LABEL[detail.status]}</span>
            <div className="grid grid-cols-2 gap-2">
              <div>التاريخ: <b>{detail.date}</b></div><div>المخزن: <b>{detail.warehouseName}</b></div>
              <div>الصنف: <b>{detail.productName}</b></div><div>الكمية: <b>{detail.quantity}{detail.unit ? ` ${detail.unit}` : ''}</b></div>
              <div>تكلفة الوحدة: <b>{currency.format(detail.unitCost)}</b></div><div>الإجمالي: <b className="text-danger">{currency.format(detail.totalValue)}</b></div>
              <div>السبب: <b>{detail.reasonName}</b></div><div>الموظف: <b>{detail.employeeName ?? '—'}</b></div>
              <div>القسم: <b>{detail.department ?? '—'}</b></div><div>الفرع: <b>{detail.branchName ?? '—'}</b></div>
              <div>الدفعة: <b>{detail.lotNumber ?? detail.lotId ?? '—'}</b></div><div>المورد: <b>{detail.supplierName ?? '—'}</b></div>
              <div>الوصفة المرتبطة: <b>{detail.recipeId ?? '—'}</b></div><div>الوردية: <b>{detail.shiftId ?? '—'}</b></div>
              <div>سُجّل بواسطة: <b>{detail.createdByName ?? '—'}</b></div>
              {detail.approvedByName && <div>اعتمده: <b>{detail.approvedByName}</b></div>}
            </div>
            {detail.notes && <p className="rounded bg-[var(--cerami-surface-2)] p-2">{detail.notes}</p>}
            {detail.rejectionReason && <p className="rounded bg-danger-soft p-2 text-danger">سبب الرفض: {detail.rejectionReason}</p>}
            {detail.attachment && (detail.attachment.startsWith('data:image')
              ? <img src={detail.attachment} alt={detail.attachmentName ?? 'مرفق'} className="max-h-64 rounded border" />
              : <a className="text-primary underline" href={detail.attachment} download={detail.attachmentName ?? 'attachment'}>{detail.attachmentName ?? 'تنزيل المرفق'}</a>)}
          </div>
        )}
      </Modal>

      {/* Reasons */}
      <Modal open={reasonsOpen} onClose={() => setReasonsOpen(false)} title="أسباب الهالك" size="md"
        footer={<Button variant="secondary" onClick={() => setReasonsOpen(false)}>إغلاق</Button>}>
        <div className="space-y-3">
          <div className="flex gap-2">
            <input className="flex-1 rounded-lg border px-2 py-1.5 text-sm" placeholder="سبب جديد" value={newReason} onChange={(e) => setNewReason(e.target.value)} />
            <select className="rounded-lg border px-2 py-1.5 text-sm" value={newCategory} onChange={(e) => setNewCategory(e.target.value as WasteCategory)}>
              {(Object.keys(WASTE_CATEGORY_LABEL) as WasteCategory[]).map((c) => <option key={c} value={c}>{WASTE_CATEGORY_LABEL[c]}</option>)}
            </select>
            <Button variant="primary" leadingIcon={<Plus size={14} />} disabled={!newReason.trim()}
              onClick={async () => { try { await service.addReason(newReason, newCategory); setNewReason(''); load(); } catch (e: any) { toast.error('تعذرت الإضافة', e?.message); } }}>إضافة</Button>
          </div>
          <ul className="space-y-1">
            {reasons.map((r) => (
              <li key={r.id} className="flex items-center justify-between rounded border px-2 py-1 text-sm">
                <span className={r.isActive ? '' : 'text-[var(--cerami-muted)] line-through'}>{r.name}</span>
                <select className="rounded border px-1 py-0.5 text-xs" value={r.category} disabled={!canManage}
                  onChange={async (e) => { try { await service.setReasonCategory(r.id, e.target.value as WasteCategory); load(); } catch (err: any) { toast.error(err?.message); } }}>
                  {(Object.keys(WASTE_CATEGORY_LABEL) as WasteCategory[]).map((c) => <option key={c} value={c}>{WASTE_CATEGORY_LABEL[c]}</option>)}
                </select>
                <Button size="sm" variant="ghost" onClick={async () => { try { await service.setReasonActive(r.id, !r.isActive); load(); } catch (e: any) { toast.error(e?.message); } }}>
                  {r.isActive ? 'إيقاف' : 'تفعيل'}
                </Button>
              </li>
            ))}
          </ul>
        </div>
      </Modal>

      <PromptModal open={!!rejecting} title="رفض عملية الهالك" label="سبب الرفض" required danger confirmLabel="رفض"
        onClose={() => setRejecting(null)}
        onSubmit={async (value: string) => { const r = rejecting; setRejecting(null); if (r) run(async () => await service.reject(r.id, value), 'تم رفض العملية'); }} />
      <ConfirmModal open={!!confirm} title={confirm?.title ?? ''} message={confirm?.message ?? ''} confirmLabel={confirm?.label} busy={busy}
        onConfirm={() => { const c = confirm; setConfirm(null); c?.run(); }} onClose={() => setConfirm(null)} />
      <ApprovalRetryModal
        open={!!approvalRetry}
        onClose={() => setApprovalRetry(null)}
        message={approvalRetry?.message}
        approvalId={approvalRetry?.approvalId ?? ''}
        onApprovalIdChange={(value) => setApprovalRetry((prev) => prev ? { ...prev, approvalId: value } : prev)}
        onRetry={() => { if (approvalRetry) void doApprove(approvalRetry.record, approvalRetry.approvalId || undefined); }}
        busy={busy}
      />
    </div>
  );
};
