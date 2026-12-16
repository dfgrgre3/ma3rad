import { routeWrite, routeCall } from '../../services/domains/lan/LanClientService';
import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Receipt, Search, Printer, RotateCcw, Plus, Eye,
  FileSpreadsheet, FileDown,
  RefreshCw, Wallet, TrendingUp, Banknote, CalendarDays, Percent, XCircle, Info,
} from 'lucide-react';
import { SalesService, InvoiceFilters, InvoiceStats } from '../../services/domains/sales/SalesService';
import { CustomerService } from '../../services/domains/customers/CustomerService';
import { InventoryService } from '../../services/domains/inventory/InventoryService';
import { PrintService } from '../../services/shared/PrintService';
import { AuthService } from '../../services/domains/auth/AuthService';
import { PermissionService } from '../../services/domains/auth/PermissionService';
import { SalesInvoice, SalesInvoiceItem, CustomerPayment, PaymentType, Customer, Warehouse as WarehouseType } from '../../types';
import { CeramicMath } from '../../utils/products/ceramicMath';
import { formatProductQuantity } from '../../utils/products/productUnits';
import { exportToExcel, buildExportHtml } from '../../utils/export/export';
import { SalesModals } from './SalesModals';
import { PageHeader } from '../ui/PageHeader';
import { Button } from '../ui/Button';
import { ActivityGate } from '../ui/ActivityGate';
import { useActivityElementHidden } from '../../hooks/domains/config/useActivityUi';
import { StatCard } from '../ui/Card';
import { FilterToolbar } from '../ui/FilterToolbar';
import { DataTable } from '../ui/DataTable';
import { useToast } from '../ui/Toast';
import { localDateString } from '../../utils/shared/date';
import { openWhatsAppChat } from '../../utils/shared/externalLinks';
import { useBusinessProfileMeta, useBusinessTerm } from '../../hooks/domains/config/useBusinessTerm';
import { useSalesActivityCopy } from '../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../config/salesActivityCopy';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../services/domains/products/OperationalFieldService';
import { OperationalFieldsFilter, matchesOperationalFieldFilters, type OperationalFieldFilters } from '../products/OperationalFieldsFilter';
import { FinanceEnterpriseService } from '../../services/domains/finance/FinanceEnterpriseService';
import type { BankAccount } from '../../types/finance';

type InvoiceRow = SalesInvoice & { itemsCount?: number; returnedAmount?: number };

const PAGE_SIZE = 20;
const fmt = (n: number) => CeramicMath.formatCurrency(Number(n) || 0);

const paymentStatusLabel = (status: string, inv: { badgePaid: string; badgePartial: string; badgeUnpaid: string }): string =>
  status === 'PAID' ? inv.badgePaid : status === 'PARTIAL' ? inv.badgePartial : inv.badgeUnpaid;

const _paymentTypeLabel: Record<string, string> = {
  CASH: 'نقدي',
  CARD: 'بطاقة',
  BANK_TRANSFER: 'تحويل بنكي',
  CHEQUE: 'شيك',
  CREDIT: 'آجل',
  MIXED: 'مختلط',
};

export const SalesView: React.FC = React.memo(() => {
  const navigate = useNavigate();
  const salesLabel = useBusinessTerm('modules.sales');
  const newInvoiceLabel = useBusinessTerm('actions.newInvoice');
  const { label: businessProfileLabel } = useBusinessProfileMeta();
  const copy = useSalesActivityCopy();
  const hideColPaid = useActivityElementHidden('col-paid', '/sales');
  const hideColRemaining = useActivityElementHidden('col-remaining', '/sales');
  const c = copy.common;
  const inv = copy.invoices;
  const salesService = useMemo(() => new SalesService(), []);
  const customerService = useMemo(() => new CustomerService(), []);
  const inventoryService = useMemo(() => new InventoryService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const financeEnterpriseService = useMemo(() => new FinanceEnterpriseService(), []);
  const user = AuthService.getCurrentUser();
  const canVoid = PermissionService.can(user, 'ui.sales.invoices.void');
  const canCollect = PermissionService.can(user, 'ui.customers.detail.payment');
  const canViewDebts = PermissionService.can(user, 'ui.finance.receivables.view');
  const canViewCustomerStatement = PermissionService.can(user, 'ui.customers.list.view') && canViewDebts;
  const canViewReturns = PermissionService.can(user, 'ui.returns.returns.view');
  const canRefund = PermissionService.can(user, 'ui.sales.invoices.refund');
  const canExport = PermissionService.can(user, 'ui.sales.invoices.export');
  const canCreate = PermissionService.can(user, 'ui.sales.invoices.create');
  const canUpdateInvoice = PermissionService.can(user, 'ui.sales.invoices.update');
  const canExportCustomers = PermissionService.can(user, 'ui.customers.list.export');
  const toast = useToast();

  const [invoices, setInvoices] = useState<InvoiceRow[]>([]);
  const [stats, setStats] = useState<InvoiceStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [paymentFilter, setPaymentFilter] = useState<'ALL' | 'PAID' | 'PARTIAL' | 'UNPAID'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'COMPLETED' | 'VOID'>('COMPLETED');
  const [customerFilter, setCustomerFilter] = useState('');
  const [warehouseFilter, setWarehouseFilter] = useState('');
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseType[]>([]);
  const [page, setPage] = useState(1);

  const [docPreview, setDocPreview] = useState<{
    title: string;
    subtitle?: string;
    fileName: string;
    html: string;
    excel?: () => void;
    whatsapp?: () => void;
  } | null>(null);
  const [selected, setSelected] = useState<(SalesInvoice & { items: SalesInvoiceItem[] }) | null>(null);
  const [payments, setPayments] = useState<CustomerPayment[]>([]);
  const [voidTarget, setVoidTarget] = useState<InvoiceRow | null>(null);
  const [voidReason, setVoidReason] = useState('');
  const [payTarget, setPayTarget] = useState<(SalesInvoice & { items: SalesInvoiceItem[] }) | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [payType, setPayType] = useState<PaymentType>('CASH');
  const [payBankAccountId, setPayBankAccountId] = useState('');
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [payNotes, setPayNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldFilters, setOperationalFieldFilters] = useState<OperationalFieldFilters>({});
  const [operationalValuesByInvoice, setOperationalValuesByInvoice] = useState<Record<string, Record<string, string>>>({});

  const [statement, setStatement] = useState<ReturnType<CustomerService['getCustomerStatement']> | null>(null);

  const filters: InvoiceFilters = useMemo(() => ({
    search,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
    paymentStatus: paymentFilter,
    invoiceStatus: statusFilter,
    customerId: customerFilter || undefined,
    warehouseId: warehouseFilter || undefined,
  }), [search, dateFrom, dateTo, paymentFilter, statusFilter, customerFilter, warehouseFilter]);

  useEffect(() => {
    try {
      setCustomers(customerService.getAllCustomers());
      setWarehouses(inventoryService.getAllWarehouses());
      const accounts = financeEnterpriseService.getBankAccounts().filter((account) => account.isActive);
      setBankAccounts(accounts);
      setPayBankAccountId(accounts[0]?.id || '');
    } catch {
      /* reference data is optional for the list screen */
    }
  }, [customerService, inventoryService, financeEnterpriseService]);

  const applyPreset = (preset: 'today' | 'yesterday' | 'week' | 'month' | 'clear') => {
    const today = new Date();
    const iso = (d: Date) => localDateString(d);
    if (preset === 'clear') { setDateFrom(''); setDateTo(''); return; }
    if (preset === 'today') { setDateFrom(iso(today)); setDateTo(iso(today)); return; }
    if (preset === 'yesterday') {
      const y = new Date(today); y.setDate(y.getDate() - 1);
      setDateFrom(iso(y)); setDateTo(iso(y)); return;
    }
    if (preset === 'week') {
      const start = new Date(today); start.setDate(start.getDate() - 6);
      setDateFrom(iso(start)); setDateTo(iso(today)); return;
    }
    const start = new Date(today.getFullYear(), today.getMonth(), 1);
    setDateFrom(iso(start)); setDateTo(iso(today));
  };

  const openStatement = (customerId: string) => {
    try {
      setStatement(customerService.getCustomerStatement(customerId));
    } catch (e: any) {
      toast.error('تعذر فتح كشف الحساب', e?.message);
    }
  };

  const statementExportOptions = (st: NonNullable<typeof statement>) => ({
    title: `كشف حساب العميل - ${st.customer.name}`,
    subtitle: `الرصيد الحالي: ${fmt(st.customer.currentBalance || 0)}`,
    columns: [
      { key: 'date', label: 'التاريخ' },
      { key: 'docNumber', label: 'المستند' },
      { key: 'description', label: 'البيان' },
      { key: 'debit', label: 'مدين' },
      { key: 'credit', label: 'دائن' },
      { key: 'balanceAfter', label: 'الرصيد' },
    ],
    rows: st.transactions.map((tx) => ({
      date: tx.date, docNumber: tx.docNumber, description: tx.description,
      debit: tx.debit, credit: tx.credit, balanceAfter: tx.balanceAfter,
    })),
    fileName: `statement-${st.customer.code || st.customer.id}`,
    permission: 'customers.export',
  });

  const clearFilters = () => {
    setSearch(''); setDateFrom(''); setDateTo('');
    setPaymentFilter('ALL'); setStatusFilter('COMPLETED');
    setCustomerFilter(''); setWarehouseFilter('');
  };

  const load = () => {
    setLoading(true);
    (async () => {
      try {
        const [currentInvoices, statsResult] = await Promise.all([
          salesService.getInvoicesFilteredAsync(filters) as Promise<InvoiceRow[]>,
          salesService.getStatsAsync(filters),
        ]);
        setOperationalFields(operationalFieldService.getDefinitions('sales_invoices'));
        const valueMap = operationalFieldService.getRecordValuesForRecords('sales_invoices', currentInvoices.map((invoice) => invoice.id));
        setOperationalValuesByInvoice(valueMap);
        setInvoices(currentInvoices.filter((invoice) => matchesOperationalFieldFilters(invoice.id, valueMap, operationalFieldFilters)));
        setStats(statsResult);
        setError(null);
      } catch (e: any) {
        setError(e?.message || 'تعذر تحميل فواتير المبيعات.');
      } finally {
        setLoading(false);
      }
    })();
  };

  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load();   }, [filters, operationalFieldFilters]);

  useEffect(() => { setPage(1); }, [filters]);

  const totalPages = Math.max(1, Math.ceil(invoices.length / PAGE_SIZE));
  const pageItems = invoices.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const openDetails = (invoice: InvoiceRow) => {
    navigate(`/sales/invoices/${invoice.id}`);
  };

  const refreshSelected = (invoiceId: string) => {
    (async () => {
      const [full, payments] = await Promise.all([
        salesService.getInvoiceByIdAsync(invoiceId),
        canViewDebts ? salesService.getInvoicePaymentsAsync(invoiceId) : Promise.resolve([]),
      ]);
      setSelected(full);
      setPayments(payments);
    })();
  };

  const openVoid = (invoice: InvoiceRow) => {
    setVoidTarget(invoice);
    setVoidReason('');
  };

  const submitVoid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!voidTarget) return;
    if (!voidReason.trim()) { toast.warning('سبب الإلغاء مطلوب', 'يرجى إدخال سبب الإلغاء.'); return; }
    setSaving(true);
    try {
      await routeWrite('sales.voidInvoice', { invoiceId: voidTarget.id, reason: voidReason.trim() }, () => salesService.voidInvoice(voidTarget.id, voidReason.trim()), `void:${voidTarget.id}`);
      setVoidTarget(null);
      setSelected(null);
      load();
    } catch (err: any) {
      toast.error('تعذر إلغاء الفاتورة', err?.message);
    } finally {
      setSaving(false);
    }
  };

  const openPayment = (invoice: SalesInvoice & { items: SalesInvoiceItem[] }) => {
    if (!invoice || invoice.remainingAmount <= 0) return;
    setPayTarget(invoice);
    setPayAmount(String(invoice.remainingAmount));
    setPayType('CASH');
    setPayNotes('');
  };

  const submitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget) return;
    const amount = Number(payAmount);
    if (!amount || amount <= 0) { toast.warning('مبلغ غير صحيح', 'يرجى إدخال مبلغ صحيح أكبر من الصفر.'); return; }
    if (amount > payTarget.remainingAmount) { toast.warning('مبلغ أكبر من المتبقي', 'المبلغ أكبر من المتبقي على الفاتورة.'); return; }
    setSaving(true);
    try {
      await routeCall('sales.recordInvoicePayment', salesService, 'recordInvoicePayment', [payTarget.id, amount, payType, undefined, undefined, payNotes, undefined, undefined, payBankAccountId || undefined]);
      setPayTarget(null);
      refreshSelected(payTarget.id);
      load();
    } catch (err: any) {
      toast.error('تعذر تسجيل التحصيل', err?.message);
    } finally {
      setSaving(false);
    }
  };

  const exportRows = () => invoices.map((inv) => ({
    invoiceNumber: inv.invoiceNumber,
    date: inv.date,
    customer: inv.customerName || '',
    phone: inv.customerPhone || '',
    warehouse: inv.warehouseName || '',
    shippingCost: inv.shippingCost || 0,
    extraFees: inv.extraFees || 0,
    total: inv.totalAmount,
    ...(canViewDebts ? {
      paid: inv.paidAmount,
      remaining: inv.remainingAmount,
      status: paymentStatusLabel(inv.paymentStatus, copy.invoices),
    } : {}),
    ...(canViewReturns ? { returned: inv.returnedAmount || 0 } : {}),
    profit: inv.grossProfit,
    invoiceStatus: inv.invoiceStatus === 'VOID' ? copy.invoices.badgeVoid : copy.invoices.badgeCompleted,
    ...(operationalFieldService.getRecordValuesForExport('sales_invoices', [inv.id])[inv.id] || {}),
  }));

  const exportColumns = [
    { key: 'invoiceNumber', label: inv.exportColNumber },
    { key: 'date', label: inv.exportColDate },
    { key: 'customer', label: inv.exportColCustomer },
    { key: 'phone', label: inv.exportColPhone },
    { key: 'warehouse', label: inv.exportColWarehouse },
    { key: 'shippingCost', label: inv.exportColShipping },
    { key: 'extraFees', label: inv.exportColExtraFees },
    { key: 'total', label: inv.exportColTotal },
    ...(canViewDebts ? [
      { key: 'paid', label: inv.exportColPaid },
      { key: 'remaining', label: inv.exportColRemaining },
      { key: 'status', label: inv.exportColStatus },
    ] : []),
    ...(canViewReturns ? [{ key: 'returned', label: inv.exportColReturned }] : []),
    { key: 'profit', label: inv.exportColProfit },
    { key: 'invoiceStatus', label: inv.exportColInvoiceStatus },
    ...operationalFields.map((field) => ({ key: field.name, label: field.name })),
  ];

  const doExport = (_kind: 'excel' | 'pdf') => {
    const options = {
      title: inv.exportTitle,
      subtitle: salesTpl(inv.exportSubtitleTemplate, { count: invoices.length }),
      columns: exportColumns,
      rows: exportRows(),
      fileName: 'sales-invoices',
      permission: 'sales.export',
    };
    setDocPreview({
      title: inv.exportPreviewTitle,
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  const invoiceExcelOptions = (full: SalesInvoice & { items: SalesInvoiceItem[] }) => ({
    title: `${c.invoiceNoun} ${full.invoiceNumber}`,
    subtitle: `${full.customerName || `${c.customerSingular} نقدي`} • ${full.date} • ${full.warehouseName || ''}`,
    columns: [
      { key: 'idx', label: '#' },
      { key: 'product', label: 'الصنف' },
      { key: 'sku', label: 'الكود' },
      { key: 'qty', label: 'الكمية' },
      { key: 'boxes', label: 'الكراتين' },
      { key: 'price', label: 'سعر الوحدة' },
      { key: 'discount', label: 'الخصم' },
      { key: 'total', label: 'الإجمالي' },
    ],
    rows: full.items.map((item, idx) => ({
      idx: idx + 1,
      product: item.productName,
      sku: item.productSku || '',
      qty: formatProductQuantity(item.quantityM2, item),
      boxes: item.productType === 'GENERAL' ? '' : item.boxesCount,
      price: item.unitPrice,
      discount: item.discountAmount,
      total: item.totalPrice,
    })),
    fileName: `invoice-${full.invoiceNumber}`,
    permission: 'sales.export',
  });

  const shareInvoiceWhatsApp = (full: SalesInvoice & { items: SalesInvoiceItem[] }) => {
    const text =
      `${c.invoiceNoun} ${full.invoiceNumber}\n${c.dateLabel}: ${full.date}\n` +
      `${c.totalLabel}: ${fmt(full.totalAmount)}\nالمدفوع: ${fmt(full.paidAmount)}\n` +
      (full.remainingAmount > 0 ? `${inv.colRemaining}: ${fmt(full.remainingAmount)}\n` : '') +
      `شكراً لتعاملكم معنا.`;
    openWhatsAppChat(full.customerPhone || '', text);
  };

  const openInvoicePreview = (invoice: InvoiceRow) => {
    const full = salesService.getInvoiceById(invoice.id);
    if (!full) return;
    const excel = invoiceExcelOptions(full);
    setDocPreview({
      title: `${copy.invoices.actionPreview} ${full.invoiceNumber}`,
      subtitle: `${full.customerName || `${c.customerSingular} نقدي`} • ${full.date} • ${fmt(full.totalAmount)}`,
      fileName: `invoice-${full.invoiceNumber}`,
      html: printService.getInvoiceHtml(full),
      excel: () => exportToExcel(excel),
      whatsapp: full.customerPhone ? () => shareInvoiceWhatsApp(full) : undefined,
    });
  };

  const goToReturn = (invoiceId: string) => {
    navigate('/returns', { state: { invoiceId } });
  };

  return (
    <div className="erp-page">
      <PageHeader
        title={inv.pageTitle}
        description={`${inv.pageDescription} · ${businessProfileLabel}`}
        icon={<Receipt className="h-5 w-5" />}
        actions={
          <>
            {canExport && <ActivityGate element="export"><Button variant="secondary" size="sm" leadingIcon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => doExport('excel')}>جدول بيانات</Button></ActivityGate>}
            {canExport && <ActivityGate element="print"><Button variant="secondary" size="sm" leadingIcon={<FileDown className="h-4 w-4" />} onClick={() => doExport('pdf')}>مستند</Button></ActivityGate>}
            {canCreate && <ActivityGate element="pos-checkout"><Button variant="primary" leadingIcon={<Plus className="h-4 w-4" />} onClick={() => navigate('/pos')}>{newInvoiceLabel}</Button></ActivityGate>}
          </>
        }
      />

      <div className="erp-stat-grid">
        <StatCard label={inv.statCount} value={String(stats?.count ?? 0)} icon={<Receipt className="h-4 w-4" />} />
        <StatCard label={inv.statTotal} value={fmt(stats?.totalAmount ?? 0)} icon={<TrendingUp className="h-4 w-4" />} />
        {canViewDebts && <StatCard label={inv.statCollected} value={fmt(stats?.paidAmount ?? 0)} icon={<Wallet className="h-4 w-4" />} tone="success" />}
        {canViewDebts && <StatCard label={inv.statRemaining} value={fmt(stats?.remainingAmount ?? 0)} icon={<Banknote className="h-4 w-4" />} tone="warning" />}
        {canViewReturns && <StatCard label={inv.statReturns} value={fmt(stats?.returnedAmount ?? 0)} icon={<RotateCcw className="h-4 w-4" />} tone="danger" />}
        <StatCard label={inv.statProfit} value={fmt(stats?.grossProfit ?? 0)} icon={<Percent className="h-4 w-4" />} />
      </div>

      <FilterToolbar ariaLabel={inv.searchAria} className="space-y-3">
        <div className="flex flex-col xl:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cerami-muted)]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={inv.searchPlaceholder}
              aria-label={inv.searchAria}
              className="ui-input w-full pe-9"
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5">
              <CalendarDays className="h-3.5 w-3.5 text-[var(--cerami-muted)]" />
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="ui-input" aria-label={inv.dateFromAria} />
              <span className="text-[var(--cerami-muted)]">—</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="ui-input" aria-label={inv.dateToAria} />
            </div>
            <select value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value as any)} className="ui-input" aria-label={inv.paymentFilterAria}>
              <option value="ALL">{inv.paymentFilterAll}</option>
              <option value="PAID">{inv.paymentPaid}</option>
              <option value="PARTIAL">{inv.paymentPartial}</option>
              <option value="UNPAID">{inv.paymentUnpaid}</option>
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)} className="ui-input" aria-label={inv.statusFilterAria}>
              <option value="COMPLETED">{inv.statusCompletedOnly}</option>
              <option value="VOID">{inv.statusVoidOnly}</option>
              <option value="ALL">{inv.statusAll}</option>
            </select>
            <select value={customerFilter} onChange={(e) => setCustomerFilter(e.target.value)} className="ui-input max-w-[180px]" aria-label={inv.customerFilterAria}>
              <option value="">{inv.allCustomers}</option>
              {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <select value={warehouseFilter} onChange={(e) => setWarehouseFilter(e.target.value)} className="ui-input" aria-label={inv.warehouseFilterAria}>
              <option value="">{inv.allWarehouses}</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
            <Button variant="secondary" size="sm" iconOnly onClick={load} title={c.refreshTitle} aria-label={c.refreshTitle}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            </Button>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold text-[var(--cerami-muted)] ml-1">{inv.presetsLabel}</span>
          {([
            ['today', inv.presetToday],
            ['yesterday', inv.presetYesterday],
            ['week', inv.presetWeek],
            ['month', inv.presetMonth],
          ] as const).map(([key, label]) => (
            <button key={key} type="button" onClick={() => applyPreset(key)} className="erp-btn erp-btn--secondary erp-btn--sm">{label}</button>
          ))}
          <button type="button" onClick={() => applyPreset('clear')} className="erp-btn erp-btn--ghost erp-btn--sm">{inv.clearDates}</button>
          {(search || dateFrom || dateTo || customerFilter || warehouseFilter || paymentFilter !== 'ALL' || statusFilter !== 'COMPLETED') && (
            <button type="button" onClick={clearFilters} className="erp-btn erp-btn--danger erp-btn--sm inline-flex items-center gap-1">
              <XCircle className="h-3 w-3" /> {inv.clearFilters}
            </button>
          )}
        </div>
        <OperationalFieldsFilter fields={operationalFields} values={operationalFieldFilters} onChange={setOperationalFieldFilters} />
      </FilterToolbar>

      <DataTable<InvoiceRow>
        ariaLabel={inv.pageTitle}
        columns={[
          {
            key: 'invoiceNumber',
            header: inv.colNumber,
            className: 'font-mono font-bold text-[var(--cerami-primary-readable)]',
            render: (inv) => inv.invoiceNumber,
          },
          {
            key: 'customer',
            header: inv.colCustomer,
            render: (inv) => (
              <div>
                <div className="font-bold">{inv.customerName}</div>
                <div className="text-[10px] font-mono text-[var(--cerami-muted)]">{inv.customerPhone || '—'}</div>
              </div>
            ),
          },
          {
            key: 'warehouse',
            header: inv.colWarehouse,
            className: 'text-[var(--cerami-primary-readable)]',
            render: (inv) => inv.warehouseName,
          },
          {
            key: 'date',
            header: inv.colDate,
            className: 'font-mono text-[var(--cerami-muted)]',
            render: (inv) => inv.date,
          },
          {
            key: 'itemsCount',
            header: inv.colItems,
            render: (inv) => inv.itemsCount ?? inv.items?.length ?? 0,
          },
          {
            key: 'total',
            header: inv.colTotal,
            className: 'font-black',
            render: (inv) => fmt(inv.totalAmount),
          },
          ...(canViewDebts && !hideColPaid ? [
            {
              key: 'paid',
              header: inv.colPaid,
              className: 'font-bold text-[var(--cerami-success)]',
              render: (inv: InvoiceRow) => fmt(inv.paidAmount),
            },
          ] : []),
          ...(canViewDebts && !hideColRemaining ? [
            {
              key: 'remaining',
              header: inv.colRemaining,
              className: 'font-bold text-[var(--cerami-warning)]',
              render: (inv: InvoiceRow) => fmt(inv.remainingAmount),
            },
          ] : []),
          {
            key: 'status',
            header: inv.colStatus,
            render: (inv) => (
              <div className="space-y-1">
                <span className={`erp-badge ${
                  inv.invoiceStatus === 'VOID'
                    ? 'erp-badge--danger'
                    : canViewDebts && inv.paymentStatus === 'PAID'
                      ? 'erp-badge--success'
                      : canViewDebts && inv.paymentStatus === 'PARTIAL'
                        ? 'erp-badge--primary'
                        : canViewDebts
                          ? 'erp-badge--warning'
                          : ''
                }`}>
                  {inv.invoiceStatus === 'VOID' ? copy.invoices.badgeVoid : canViewDebts ? paymentStatusLabel(inv.paymentStatus, copy.invoices) : copy.invoices.badgeCompleted}
                </span>
                {canViewReturns && (inv.returnedAmount || 0) > 0 && (
                  <div className="text-[9px] text-[var(--cerami-danger)] font-bold">{salesTpl(copy.invoices.returnedTagTemplate, { amount: fmt(inv.returnedAmount || 0) })}</div>
                )}
              </div>
            ),
          },
          ...operationalFields.map((field) => ({
            key: `op-${field.id}`,
            header: field.name,
            render: (inv: InvoiceRow) => {
              const raw = operationalValuesByInvoice[inv.id]?.[field.id] || '';
              return field.values.find((option) => option.value === raw)?.label || raw || '—';
            },
          })),
          {
            key: 'actions',
            header: inv.colActions,
            align: 'center' as const,
            render: (inv) => (
              <div className="flex items-center justify-center gap-1">
                <Button variant="ghost" size="sm" iconOnly title={copy.invoices.actionPreview} aria-label={copy.invoices.actionPreview} onClick={() => openInvoicePreview(inv)}><Eye className="h-4 w-4" /></Button>
                <Button variant="ghost" size="sm" iconOnly title={copy.invoices.actionDetails} aria-label={copy.invoices.actionDetails} onClick={() => openDetails(inv)}><Info className="h-4 w-4" /></Button>
                <ActivityGate element="print"><Button variant="ghost" size="sm" iconOnly title={copy.invoices.actionPrintA4} aria-label={copy.invoices.actionPrintA4} onClick={() => {
                  const full = salesService.getInvoiceById(inv.id);
                  if (full) printService.printInvoice(full);
                }}><Printer className="h-4 w-4" /></Button></ActivityGate>
                <ActivityGate element="receipt-print"><Button variant="ghost" size="sm" iconOnly title={copy.invoices.actionPrintReceipt} aria-label={copy.invoices.actionPrintReceipt} onClick={() => {
                  const full = salesService.getInvoiceById(inv.id);
                  if (full) printService.printThermalReceipt(full);
                }}><Receipt className="h-4 w-4" /></Button></ActivityGate>
                {inv.invoiceStatus !== 'VOID' && inv.remainingAmount > 0 && canCollect && (
                  <ActivityGate element="collect-payment"><Button variant="ghost" size="sm" iconOnly title={copy.invoices.actionCollect} aria-label={copy.invoices.actionCollect} onClick={() => {
                    const full = salesService.getInvoiceById(inv.id);
                    if (full) openPayment(full);
                  }}><Wallet className="h-4 w-4" /></Button></ActivityGate>
                )}
                {inv.invoiceStatus !== 'VOID' && canRefund && (
                  <ActivityGate element="sales-return"><Button variant="ghost" size="sm" iconOnly title={copy.invoices.actionReturn} aria-label={copy.invoices.actionReturn} onClick={() => goToReturn(inv.id)}>
                    <RotateCcw className="h-4 w-4" />
                  </Button></ActivityGate>
                )}
              </div>
            ),
          },
        ]}
        rows={pageItems}
        rowKey={(inv) => inv.id}
        loading={loading}
        error={error}
        onRetry={load}
        emptyTitle={inv.emptyTitle}
        minWidth={1100}
        stickyHeader
        page={page}
        pageCount={totalPages}
        total={invoices.length}
        pageSize={PAGE_SIZE}
        onPageChange={setPage}
        rowClassName={(inv) => inv.invoiceStatus === 'VOID' ? 'opacity-60' : ''}
      />

      <SalesModals
        selected={selected}
        setSelected={setSelected}
        payments={payments}
        voidTarget={voidTarget}
        setVoidTarget={setVoidTarget}
        voidReason={voidReason}
        setVoidReason={setVoidReason}
        submitVoid={submitVoid}
        payTarget={payTarget}
        setPayTarget={setPayTarget}
        payAmount={payAmount}
        setPayAmount={setPayAmount}
        payType={payType}
        setPayType={setPayType}
        payBankAccountId={payBankAccountId}
        setPayBankAccountId={setPayBankAccountId}
        bankAccounts={bankAccounts}
        payNotes={payNotes}
        setPayNotes={setPayNotes}
        submitPayment={submitPayment}
        docPreview={docPreview}
        setDocPreview={setDocPreview}
        statement={statement}
        setStatement={setStatement}
        statementExportOptions={statementExportOptions}
        canViewDebts={canViewDebts}
        canViewReturns={canViewReturns}
        canViewCustomerStatement={canViewCustomerStatement}
        canRefund={canRefund}
        canCollect={canCollect}
        canVoid={canVoid}
        canExportCustomers={canExportCustomers}
        saving={saving}
        printInvoice={(invoice) => printService.printInvoice(invoice)}
        printThermalReceipt={(invoice) => printService.printThermalReceipt(invoice)}
        openInvoicePreview={openInvoicePreview}
        openStatement={openStatement}
        goToReturn={goToReturn}
        openPayment={openPayment}
        openVoid={openVoid}
        buildExportHtml={buildExportHtml}
        exportToExcel={exportToExcel}
        operationalFields={operationalFields}
        operationalFieldValues={selected ? operationalFieldService.getRecordValues('sales_invoices', selected.id) : {}}
        canUpdateOperationalFields={canUpdateInvoice}
        onSaveOperationalFields={async (values) => {
          if (!selected) return;
          await routeCall('operationalFields.setRecordValues', operationalFieldService, 'setRecordValues', ['sales_invoices', selected.id, values, 'update']);
          setOperationalValuesByInvoice((previous) => ({ ...previous, [selected.id]: values }));
        }}
      />
    </div>
  );
});
