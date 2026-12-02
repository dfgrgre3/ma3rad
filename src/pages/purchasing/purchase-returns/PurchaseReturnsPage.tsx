import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useIdempotencyKey } from '../../../hooks/shared/useIdempotencyKey';
import {
  RotateCcw, Plus, Search, Calendar, Printer, Loader2, X, AlertTriangle, Eye,
  RefreshCw, FileSpreadsheet, FileDown, ChevronLeft, ChevronRight, Banknote,
  Wallet, TrendingDown, FileText, CheckCircle2, PackageX,
} from 'lucide-react';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { PageHeader } from '../../../components/ui/PageHeader';
import {
  PurchaseReturnService, PurchaseReturnRow, ReturnablePurchaseItem, PurchaseReturnStats, PurchaseRefundMethod,
} from '../../../services/domains/purchases/PurchaseReturnService';
import { PurchaseService } from '../../../services/domains/purchases/PurchaseService';
import { PrintService } from '../../../services/shared/PrintService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { useToast } from '../../../components/ui/Toast';
import { DataTable } from '../../../components/ui/DataTable';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { OperationalFieldsRecordEditor } from '../../../components/products/OperationalFieldsRecordEditor';
import { OperationalFieldsFilter, matchesOperationalFieldFilters, type OperationalFieldFilters } from '../../../components/products/OperationalFieldsFilter';

const PAGE_SIZE = 15;

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج';

const REFUND_METHODS: { value: PurchaseRefundMethod; label: string }[] = [
  { value: 'BALANCE', label: 'خصم من حساب المورد' },
  { value: 'CASH', label: 'استرداد نقدي من الخزينة' },
];

const REFUND_LABEL: Record<string, string> = {
  CASH: 'نقدي',
  BALANCE: 'حساب المورد',
};

const RETURN_REASONS = [
  'بضاعة تالفة',
  'كسر أثناء النقل',
  'عيب صناعة',
  'صنف خاطئ',
  'عدم مطابقة المواصفات',
  'زيادة كمية',
  'مقاس غير مطابق',
];

type ReturnLine = ReturnablePurchaseItem & { quantityM2: number };
type ReturnDetail = PurchaseReturnRow & { items: any[] };

export const PurchaseReturnsPage: React.FC = () => {
  const returnIdempotency = useIdempotencyKey();
  const service = useMemo(() => new PurchaseReturnService(), []);
  const purchaseService = useMemo(() => new PurchaseService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const fieldService = useMemo(() => new OperationalFieldService(), []);
  const toast = useToast();
  const canReturn = PermissionService.can(AuthService.getCurrentUser(), 'ui.purchases.returns.return');

  const [rows, setRows] = useState<PurchaseReturnRow[]>([]);
  const [stats, setStats] = useState<PurchaseReturnStats | null>(null);
  const [topReasons, setTopReasons] = useState<{ reason: string; count: number; amount: number }[]>([]);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [purchases, setPurchases] = useState<any[]>([]);
  const [purchaseId, setPurchaseId] = useState('');
  const [lines, setLines] = useState<ReturnLine[]>([]);
  const [reason, setReason] = useState('');
  const [refundMethod, setRefundMethod] = useState<PurchaseRefundMethod>('BALANCE');
  const [saving, setSaving] = useState(false);

  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [valuesByReturn, setValuesByReturn] = useState<Record<string, Record<string, string>>>({});
  const [fieldFilters, setFieldFilters] = useState<OperationalFieldFilters>({});
  const [docPreview, setDocPreview] = useState<{
    title: string; subtitle?: string; fileName: string; html: string; excel?: () => void;
  } | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    (async () => {
      try {
        const [currentRows, statsResult, reasons] = await Promise.all([
          service.getAllReturnsAsync(search, dateFrom || undefined, dateTo || undefined),
          service.getStatsAsync(),
          service.getTopReturnReasonsAsync(4),
        ]);
        setOperationalFields(fieldService.getDefinitions('purchase_returns'));
        const fieldValues = fieldService.getRecordValuesForRecords('purchase_returns', currentRows.map((row) => row.id));
        setValuesByReturn(fieldValues);
        setRows(currentRows.filter((row) => matchesOperationalFieldFilters(row.id, fieldValues, fieldFilters)));
        setStats(statsResult);
        setTopReasons(reasons);
        setError(null);
      } catch (e: any) {
        setError(e?.message || 'تعذر تحميل مرتجعات الشراء.');
      } finally {
        setLoading(false);
      }
    })();
  }, [service, fieldService, search, dateFrom, dateTo, fieldFilters, setLoading, setOperationalFields, setValuesByReturn, setRows, setStats, setTopReasons, setError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { if (openFromLink) openModal(); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { setPage(1); }, [search, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const pageItems = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  // ?supplierId=…&new=1 (from the supplier page) opens the form limited to that supplier's invoices.
  const [searchParams] = useSearchParams();
  const presetSupplierId = searchParams.get('supplierId') || '';
  const openFromLink = searchParams.get('new') === '1';

  const openModal = () => {
    (async () => {
      try {
        setPurchases(await purchaseService.getAllPurchasesAsync());
        setPurchaseId('');
        setLines([]);
        setReason('');
        setRefundMethod('BALANCE');
        setOperationalFieldValues({});
        setModalOpen(true);
      } catch (e: any) { toast.error(e?.message || 'تعذر تحميل فواتير الشراء.'); }
    })();
  };

  const pickPurchase = (id: string) => {
    setPurchaseId(id);
    if (!id) { setLines([]); return; }
    try {
      setLines(
        service.getReturnableItems(id)
          .filter((item) => item.returnableM2 > 0)
          .map((item) => ({ ...item, quantityM2: 0 }))
      );
    } catch (e: any) {
      setLines([]);
      toast.error(e?.message || 'تعذر تحميل أصناف الفاتورة.');
    }
  };

  const setLine = (idx: number, patch: Partial<ReturnLine>) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  const total = lines.reduce((sum, l) => sum + l.quantityM2 * l.unitCost, 0);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const selected = lines.filter((l) => l.quantityM2 > 0);
    if (!purchaseId) return toast.error('اختر فاتورة الشراء أولًا.');
    if (selected.length === 0) return toast.error('أدخل كمية مرتجعة لصنف واحد على الأقل.');
    const over = selected.find((l) => l.quantityM2 > l.returnableM2 + 1e-6);
    if (over) return toast.error(`الكمية المرتجعة من "${over.productName}" تتجاوز المتاح (${formatProductQuantity(over.returnableM2, over)}).`);
    if (!reason.trim()) return toast.error('سبب المرتجع مطلوب.');
    setSaving(true);
    try {
      fieldService.validateRecordValues('purchase_returns', operationalFieldValues, 'create');
      const created = service.createReturn({
        purchaseId,
        reason,
        refundMethod,
        items: selected.map((l) => ({ productId: l.productId, quantityM2: l.quantityM2 })),
        idempotencyKey: returnIdempotency.getKey(),
      });
      fieldService.setRecordValues('purchase_returns', created.id, operationalFieldValues, 'create');
      returnIdempotency.resetKey();
      toast.success('تم تسجيل مرتجع الشراء وتحديث المخزون وحساب المورد.');
      setModalOpen(false);
      setOperationalFieldValues({});
      load();
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل المرتجع.');
    } finally {
      setSaving(false);
    }
  };

  const doExport = () => {
    const options = {
      title: 'سجل مرتجعات الشراء',
      subtitle: `عدد المرتجعات: ${rows.length} • إجمالي القيمة: ${fmt(stats?.totalAmount ?? 0)}`,
      columns: [
        { key: 'returnNumber', label: 'رقم المرتجع' },
        { key: 'originalInvoiceNumber', label: 'فاتورة الشراء' },
        { key: 'supplierName', label: 'المورد' },
        { key: 'date', label: 'التاريخ' },
        { key: 'reason', label: 'السبب' },
        { key: 'totalAmount', label: 'القيمة' },
        { key: 'refundedAmount', label: 'نقدي' },
        { key: 'remainingToBalance', label: 'على حساب المورد' },
        { key: 'refundMethod', label: 'طريقة التسوية' },
        ...operationalFields.map((field) => ({ key: field.name, label: field.name })),
      ],
      rows: rows.map((r) => ({
        returnNumber: r.returnNumber,
        originalInvoiceNumber: r.originalInvoiceNumber,
        supplierName: r.supplierName || '—',
        date: r.date,
        reason: r.reason,
        totalAmount: r.totalAmount,
        refundedAmount: r.refundedAmount,
        remainingToBalance: r.remainingToBalance,
        refundMethod: REFUND_LABEL[r.refundMethod] || r.refundMethod,
        ...(fieldService.getRecordValuesForExport('purchase_returns', [r.id])[r.id] || {}),
      })),
      fileName: 'purchase-returns',
      permission: 'purchases.export',
    };
    setDocPreview({
      title: 'معاينة سجل مرتجعات الشراء',
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface px-6 pt-4">
        <PageHeader
          icon={<RotateCcw className="w-5 h-5" />}
          title="مرتجعات الشراء"
          description="إرجاع أصناف للمورد مع عكس المخزون وتحديث حساب المورد أو الخزينة"
          actions={<>
            <button onClick={doExport} className="flex items-center gap-1.5 px-3 py-2 bg-surface border border-line hover:bg-surface-muted text-ink rounded-xl text-xs font-bold"><FileSpreadsheet className="w-4 h-4 text-success" /> جدول بيانات</button>
            <button onClick={doExport} className="flex items-center gap-1.5 px-3 py-2 bg-surface border border-line hover:bg-surface-muted text-ink rounded-xl text-xs font-bold"><FileDown className="w-4 h-4 text-danger" /> مستند</button>
            <button onClick={load} className="p-2 rounded-xl border border-line bg-surface-muted text-ink-secondary hover:bg-surface-sunken" title="تحديث">
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            {canReturn && (
              <ActivityGate element="new-return"><button onClick={openModal} className="flex items-center gap-2 px-4 py-2 bg-danger hover:bg-danger text-white rounded-xl text-sm font-bold transition">
                <Plus className="w-4 h-4" /> تسجيل مرتجع
              </button></ActivityGate>
            )}
          </>}
        />
      </div>

      <div className="p-4 bg-surface border-b border-line space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <Stat label="عدد المرتجعات" value={String(stats?.count ?? 0)} icon={RotateCcw} tone="text-ink bg-surface-muted border-line" />
          <Stat label="إجمالي القيمة" value={fmt(stats?.totalAmount ?? 0)} icon={TrendingDown} tone="text-danger bg-danger-soft border-danger-border" />
          <Stat label="مُسترد نقداً" value={fmt(stats?.cashRefunded ?? 0)} icon={Banknote} tone="text-warning bg-warning-soft border-warning-border" />
          <Stat label="على حساب المورد" value={fmt(stats?.creditedToBalance ?? 0)} icon={Wallet} tone="text-primary bg-accent-soft border-accent-border" />
          <Stat label="مرتجعات اليوم" value={`${stats?.todayCount ?? 0} • ${fmt(stats?.todayAmount ?? 0)}`} icon={CheckCircle2} tone="text-success bg-success-soft border-success-border" />
        </div>

        {topReasons.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold text-muted">أكثر أسباب الإرجاع:</span>
            {topReasons.map((r) => (
              <span key={r.reason} className="text-[10px] font-bold px-2 py-1 rounded-lg bg-danger-soft border border-danger-border text-danger">
                {r.reason} <span className="text-danger">×{r.count}</span> — {fmt(r.amount)}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="بحث برقم المرتجع أو الفاتورة أو المورد أو السبب..." className="w-full pl-4 pr-10 py-2.5 bg-surface-muted border border-line rounded-xl text-sm font-medium focus:outline-none focus:border-danger" />
          </div>
          <OperationalFieldsFilter fields={operationalFields} values={fieldFilters} onChange={setFieldFilters} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-surface-muted border border-line rounded-xl px-2 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-muted" />
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-transparent text-[11px] font-bold outline-none" />
              <span className="text-muted">—</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-transparent text-[11px] font-bold outline-none" />
            </div>
            {(dateFrom || dateTo || search) && (
              <button onClick={() => { setSearch(''); setDateFrom(''); setDateTo(''); }} className="px-3 py-2 bg-surface-muted border border-line rounded-xl text-ink-secondary hover:bg-surface-sunken text-xs font-bold">تفريغ</button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? (
          <div className="py-16 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-danger" /></div>
        ) : (
          <>
            <div className="bg-surface border border-line rounded-2xl overflow-x-auto shadow-sm">
              <DataTable
                            ariaLabel="مرتجعات الشراء"
                            rows={pageItems}
                            rowKey={(row) => row.id}
                            minWidth={920}
                            columns={[
                              { key: 'num', header: 'رقم المرتجع', render: (row) => <span className="font-mono font-bold text-danger">{row.returnNumber}</span> },
                              { key: 'invoice', header: 'فاتورة الشراء', render: (row) => <span className="font-mono text-ink">{row.originalInvoiceNumber}</span> },
                              { key: 'supplier', header: 'المورد', render: (row) => <span className="font-bold text-ink">{row.supplierName || '—'}</span> },
                              { key: 'warehouse', header: 'المخزن', render: (row) => <span className="text-ink-secondary">{row.warehouseName || '—'}</span> },
                              { key: 'date', header: 'التاريخ', render: (row) => <span className="inline-flex items-center gap-1 text-ink-secondary"><Calendar className="w-3 h-3" />{row.date || '—'}</span> },
                              { key: 'items', header: 'الأصناف', render: (row) => <span className="font-mono">{row.itemsCount || 0}</span> },
                              { key: 'total', header: 'القيمة', render: (row) => <span className="font-black text-danger">{fmt(row.totalAmount)}</span> },
                              {
                                key: 'refund', header: 'نقدي / حساب المورد',
                                render: (row) => (
                                  <div className="text-[10px] text-muted">
                                    <div className="flex items-center gap-1">
                                      {row.refundMethod === 'CASH' ? <Banknote className="w-3.5 h-3.5 text-warning" /> : <Wallet className="w-3.5 h-3.5 text-primary" />}
                                      <span className="font-bold text-ink">{REFUND_LABEL[row.refundMethod] || '—'}</span>
                                    </div>
                                    <div className="mt-0.5">نقدي: {fmt(row.refundedAmount)} • حساب: {fmt(row.remainingToBalance)}</div>
                                  </div>
                                ),
                              },
                              ...operationalFields.map((field) => ({
                                key: `op-${field.id}`, header: field.name,
                                render: (row: PurchaseReturnRow) => <span className="text-ink-secondary">{valuesByReturn[row.id]?.[field.name] || '—'}</span>,
                              })),
                              {
                                key: 'actions', header: 'إجراءات', align: 'end',
                                render: (row) => (
                                  <div className="flex items-center gap-1 justify-end">
                                    <Btn onClick={() => setDetail(service.getReturnById(row.id) as ReturnDetail)} tone="slate"><Eye className="w-3.5 h-3.5" /> تفاصيل</Btn>
                                    <Btn onClick={() => printService.printPurchaseReturn(service.getReturnById(row.id))} tone="slate"><Printer className="w-3.5 h-3.5" /></Btn>
                                  </div>
                                ),
                              },
                            ]}
                            emptyTitle="لا توجد مرتجعات شراء مسجلة"
                          />

            </div>

            {rows.length > PAGE_SIZE && (
              <div className="flex items-center justify-between mt-4 text-xs text-muted">
                <span>{(page - 1) * PAGE_SIZE + 1} — {Math.min(page * PAGE_SIZE, rows.length)} من {rows.length}</span>
                <div className="flex items-center gap-1">
                  <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
                  <span className="px-3 font-bold">{page} / {totalPages}</span>
                  <button disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {modalOpen && (
        <Modal onClose={() => setModalOpen(false)} wide>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black text-ink flex items-center gap-2"><RotateCcw className="w-5 h-5 text-danger" /> تسجيل مرتجع شراء</h3>
            <button onClick={() => setModalOpen(false)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
          </div>
          <form onSubmit={submit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-ink block mb-1">فاتورة الشراء *</label>
              <select required value={purchaseId} onChange={(e) => pickPurchase(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl font-bold">
                <option value="">— اختر فاتورة —</option>
                {purchases.filter((p) => !presetSupplierId || p.supplierId === presetSupplierId).map((p) => <option key={p.id} value={p.id}>{p.invoiceNumber} — {p.supplierName} — {fmt(p.totalAmount)}</option>)}
              </select>
            </div>

            {purchaseId && lines.length === 0 && (
              <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning flex items-center gap-2"><PackageX className="w-4 h-4" /> لا توجد كميات متاحة للإرجاع من هذه الفاتورة (تم إرجاع كل الكميات سابقاً).</div>
            )}

            {lines.length > 0 && (
              <div className="border border-line rounded-xl overflow-hidden">
                <DataTable
                                ariaLabel="أصناف مرتجع الشراء"
                                rows={lines.map((l, i) => ({ ...l, _i: i }))}
                                rowKey={(l) => l.productId}
                                dense
                                columns={[
                                  { key: 'product', header: 'الصنف', render: (l) => <span className="font-semibold text-ink">{l.productName}<div className="text-[9px] text-muted font-normal">{l.grade}</div></span> },
                                  { key: 'purchased', header: 'المشترى', render: (l) => <span className="font-mono">{formatProductQuantity(l.purchasedM2, l)}</span> },
                                  { key: 'returned', header: 'مُرجع سابقاً', render: (l) => <span className="font-mono text-muted">{formatProductQuantity(l.returnedM2, l)}</span> },
                                  { key: 'available', header: 'القابل للإرجاع', render: (l) => <span className="font-mono font-bold text-success">{formatProductQuantity(l.returnableM2, l)}</span> },
                                  { key: 'cost', header: 'سعر التكلفة', render: (l) => <span className="font-mono">{fmt(l.unitCost)}</span> },
                                  {
                                    key: 'qty', header: 'كمية الإرجاع',
                                    render: (l) => (
                                      <input type="number" min={0} max={l.returnableM2} step={l.productType === 'GENERAL' && ['BOX', 'PIECE', 'SET'].includes(l.baseUnit || '') ? 1 : 0.01} value={l.quantityM2 || ''} onChange={(e) => setLine(l._i, { quantityM2: Math.min(Number(e.target.value) || 0, l.returnableM2) })} className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg font-mono" aria-label={`كمية الإرجاع ${getProductUnitLabel(l)}`} />
                                    ),
                                  },
                                  { key: 'total', header: 'الإجمالي', render: (l) => <span className="font-bold text-danger">{fmt(l.quantityM2 * l.unitCost)}</span> },
                                ]}
                              />

              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-ink block mb-1">طريقة التسوية</label>
                <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as PurchaseRefundMethod)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl font-bold">
                  {REFUND_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}
                </select>
              </div>
              <div className="bg-surface-muted border border-line rounded-xl px-3 py-2 text-[10px] text-muted self-end">
                {refundMethod === 'CASH'
                  ? 'يُضاف المبلغ إلى رصيد الخزينة ويُخصم من حساب المورد.'
                  : 'يُخصم المبلغ من رصيد المورد المستحق دون حركة نقدية.'}
                <div className="mt-0.5 text-[9px] text-muted">سيتم عكس الكميات من المخزن وتسجيل الحركة في دفتر المخزون.</div>
              </div>
            </div>

            <div>
              <label className="font-bold text-ink block mb-1">سبب المرتجع *</label>
              <input list="purchase-return-reasons" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="مثال: كسر، عيب صناعة، صنف خاطئ..." className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl" />
              <datalist id="purchase-return-reasons">
                {RETURN_REASONS.map((r) => <option key={r} value={r} />)}
              </datalist>
            </div>
            <OperationalFieldsForm fields={operationalFields} values={operationalFieldValues} onChange={setOperationalFieldValues} title="بيانات إضافية للمرتجع" />

            <div className="flex items-center justify-between bg-danger-soft border border-danger-border rounded-xl px-4 py-3">
              <span className="text-xs font-bold text-danger flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> إجمالي قيمة المرتجع</span>
              <span className="text-lg font-black text-danger">{fmt(total)}</span>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <button type="button" onClick={() => setModalOpen(false)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">إلغاء</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-danger hover:bg-danger text-white font-bold rounded-xl flex items-center gap-2">
                {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileText className="w-3.5 h-3.5" />} ترحيل المرتجع
              </button>
            </div>
          </form>
        </Modal>
      )}

      {detail && (
        <Modal onClose={() => setDetail(null)} wide>
          <div className="flex items-start justify-between mb-4">
            <div>
              <h3 className="text-base font-black text-ink">مرتجع {detail.returnNumber}</h3>
              <p className="text-[11px] text-muted mt-1">فاتورة الشراء: {detail.originalInvoiceNumber} • {detail.date}</p>
            </div>
            <button onClick={() => setDetail(null)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-1  sm:grid-cols-4 gap-3 mb-4">
            <Info label="المورد" value={detail.supplierName || '—'} />
            <Info label="المخزن" value={detail.warehouseName || '—'} />
            <Info label="القيمة" value={fmt(detail.totalAmount)} />
            <Info label="طريقة التسوية" value={REFUND_LABEL[detail.refundMethod] || '—'} />
          </div>
          <div className="grid grid-cols-1  sm:grid-cols-3 gap-3 mb-4">
            <Info label="المُسترد نقداً" value={fmt(detail.refundedAmount)} />
            <Info label="على حساب المورد" value={fmt(detail.remainingToBalance)} />
            <Info label="بواسطة" value={detail.createdByName || '—'} />
          </div>
          {detail.reason && <div className="bg-danger-soft border border-danger-border rounded-xl p-3 text-[11px] text-danger mb-4"><b>سبب الإرجاع:</b> {detail.reason}</div>}
          <OperationalFieldsSummary fields={operationalFields} values={fieldService.getRecordValues('purchase_returns', detail.id)} />
          <OperationalFieldsRecordEditor recordLabel={detail.returnNumber} fields={operationalFields} initialValues={fieldService.getRecordValues('purchase_returns', detail.id)} canEdit={canReturn} onSave={(values) => {
            fieldService.setRecordValues('purchase_returns', detail.id, values);
            load();
          }} />
          <div className="border border-line rounded-xl overflow-x-auto mb-4">
            <DataTable
                          ariaLabel="أصناف مرتجع الشراء"
                          rows={detail.items || []}
                          rowKey={(i: any) => i.id}
                          minWidth={560}
                          dense
                          columns={[
                            { key: 'product', header: 'الصنف', render: (i: any) => <span className="font-bold text-ink">{i.productName}</span> },
                            { key: 'grade', header: 'الفرز', render: (i: any) => i.grade },
                            { key: 'qty', header: 'الكمية', render: (i: any) => <span className="font-mono">{formatProductQuantity(Number(i.quantityM2), i)}</span> },
                            { key: 'boxes', header: 'الكراتين', render: (i: any) => <span className="font-mono">{i.boxesCount}</span> },
                            { key: 'cost', header: 'سعر التكلفة', render: (i: any) => <span className="font-mono">{fmt(i.unitCost)}</span> },
                            { key: 'total', header: 'قيمة الارتجاع', render: (i: any) => <span className="font-bold">{fmt(i.totalRefund)}</span> },
                          ]}
                          emptyTitle="لا توجد بنود"
                        />

          </div>
          <div className="flex justify-end pt-3 border-t border-line">
            <button onClick={() => printService.printPurchaseReturn(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> طباعة المرتجع</button>
          </div>
        </Modal>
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

const Stat: React.FC<{ label: string; value: string; icon: React.ElementType; tone: string }> = ({ label, value, icon: Icon, tone }) => (
  <div className={`rounded-xl border px-3 py-2.5 ${tone}`}>
    <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold opacity-80">{label}</span><Icon className="w-4 h-4 opacity-70" /></div>
    <div className="text-sm font-black mt-1 truncate">{value}</div>
  </div>
);

const Btn: React.FC<{ onClick: () => void; tone: 'slate'; children: React.ReactNode }> = ({ onClick, tone, children }) => {
  const styles: Record<string, string> = { slate: 'bg-surface-sunken hover:bg-surface-sunken text-ink border-line' };
  return <button onClick={onClick} className={`px-3 py-1.5 border rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${styles[tone]}`}>{children}</button>;
};

const Modal: React.FC<{ children: React.ReactNode; onClose: () => void; wide?: boolean }> = ({ children, onClose, wide }) => (
  <div className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={`bg-surface rounded-2xl border border-line shadow-2xl w-full ${wide ? 'max-w-5xl' : 'max-w-lg'} p-6 max-h-[92vh] overflow-y-auto`}>{children}</div>
  </div>
);

const Info: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
  </div>
);
