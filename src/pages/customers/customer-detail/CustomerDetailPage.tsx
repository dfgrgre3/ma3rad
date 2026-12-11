import { pricingDomain } from '../../../services/domains/lan/routedDomains';
import React, { useEffect, useState, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import {
  Users, ShoppingCart, FileText, Package2, ClipboardList, CreditCard,
  RotateCcw as RotateCcl, Banknote, Boxes, Activity,
  Clock, Phone, MapPin, AlertTriangle, Loader2, Tag, Plus, Trash2,
} from 'lucide-react';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { CustomerService } from '../../../services/domains/customers/CustomerService';
import { CustomerSupplyService, type CustomerSupplyRequest } from '../../../services/domains/customers/CustomerSupplyService';
import { PricingService } from '../../../services/domains/sales/PricingService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import { format, isValid } from 'date-fns';
import { Customer } from '../../../types';
import { useBusinessProfileMeta, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { useActivityPathHidden } from '../../../hooks/domains/config/useActivityUi';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { CustomerRelationsPanel } from './CustomerRelationsPanel';
import { DataTable as UiDataTable } from '../../../components/ui/DataTable';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { usePosActivityCopy } from '../../../hooks/pages/sales/pos/usePosActivityCopy';

type Tab = 'overview' | 'sales' | 'quotations' | 'orders' | 'needs' | 'payments' | 'returns' | 'debts' | 'projects' | 'activities' | 'timeline' | 'prices' | 'relations';

type CustomerDetailRow = {
  id?: string;
  n1?: string;
  date?: string | null;
  amount?: number | null;
  returnTaxAmount?: number | null;
  paid?: number | null;
  remaining?: number | null;
  status?: string | null;
  extra?: string | null;
  kind?: string | null;
  notes?: string | null;
  name?: string | null;
  scheduledAt?: string | null;
  completedAt?: string | null;
  assignedTo?: string | null;
  createdBy?: string | null;
};

const TABS: { id: Tab; label: string; icon: React.ElementType }[] = [
  { id: 'overview', label: 'نظرة عامة', icon: Users },
  { id: 'sales', label: 'المبيعات', icon: ShoppingCart },
  { id: 'quotations', label: 'عروض الأسعار', icon: FileText },
  { id: 'orders', label: 'الطلبات', icon: Package2 },
  { id: 'needs', label: 'الاحتياجات والمنتجات المطلوبة', icon: ClipboardList },
  { id: 'payments', label: 'المدفوعات', icon: CreditCard },
  { id: 'returns', label: 'المرتجعات', icon: RotateCcl },
  { id: 'debts', label: 'الديون', icon: Banknote },
  { id: 'projects', label: 'المشاريع', icon: Boxes },
  { id: 'activities', label: 'الأنشطة', icon: Activity },
  { id: 'timeline', label: 'الجدول الزمني', icon: Clock },
  { id: 'prices', label: 'أسعار خاصة', icon: Tag },
  { id: 'relations', label: 'جهات الاتصال والشكاوى', icon: Phone },
];

const TAB_PERMISSIONS: Partial<Record<Tab, string>> = {
  sales: 'sales.view',
  quotations: 'quotations.view',
  orders: 'orders.view',
  needs: 'sales.view',
  payments: 'finance.debts.view',
  returns: 'returns.view',
  debts: 'finance.debts.view',
  projects: 'projects.view',
  activities: 'crm.view',
  timeline: 'audit.view',
  prices: 'pricing.view',
};

const PAY_STATUS: Record<string, string> = { PAID: 'bg-success-soft text-success', PARTIAL: 'bg-warning-soft text-warning', UNPAID: 'bg-danger-soft text-danger' };

const DataTable: React.FC<{ headers: string[]; rows: React.ReactNode[][]; empty: string }> = ({ headers, rows, empty }) => {
  const hasActions = (rows[0]?.length ?? 0) > headers.length;
  const allHeaders = hasActions ? [...headers, 'إجراء'] : headers;
  const body = rows.map((cells, i) => ({ __cells: cells, __i: i }));
  return (
    <UiDataTable
      ariaLabel={headers.join(' ')}
      rows={body}
      rowKey={(r) => String(r.__i)}
      minWidth={520}
      columns={[
        ...allHeaders.map((h, j) => ({
          key: `c${j}`,
          header: h,
          render: (r: { __cells: React.ReactNode[] }) => r.__cells[j] ?? null,
        })),
      ]}
      emptyTitle={empty}
    />
  );
};

export const CustomerDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const can = usePermission();
  const customersLabel = useBusinessTerm('entities.customers.plural');
  const customerSingularLabel = useBusinessTerm('entities.customers.singular');
  const productsLabel = useBusinessTerm('entities.products.plural');
  const productSingularLabel = useBusinessTerm('entities.products.singular');
  const projectsLabel = useBusinessTerm('entities.projects.plural');
  const salesLabel = useBusinessTerm('modules.sales');
  const { label: businessProfileLabel } = useBusinessProfileMeta();
  const importedProductsHidden = useActivityPathHidden('/customers/imported-products');
  const [tab, setTab] = useState<Tab>('overview');
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [lists, setLists] = useState<Record<string, CustomerDetailRow[]>>({});
  const [supplyRequests, setSupplyRequests] = useState<CustomerSupplyRequest[]>([]);
  const [supplyRequestsError, setSupplyRequestsError] = useState<string | null>(null);
  const [pricingError, setPricingError] = useState<string | null>(null);
  const [overrides, setOverrides] = useState<Array<{ id: string; productId: string; productName: string; priceM2: number; validFrom?: string | null; validTo?: string | null }>>([]);
  const [products, setProducts] = useState<ReturnType<ProductService['getProductOptions']>>([]);
  const [overrideForm, setOverrideForm] = useState({ productId: '', priceM2: '', validFrom: '', validTo: '' });
  const [savingOverride, setSavingOverride] = useState(false);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const toast = useToast();
  const copy = useSalesActivityCopy();
  const c = copy.common;
  const posCopy = usePosActivityCopy();
  const customerTypes = posCopy.customerTypeLabels || {};
  const payLabel = (status?: string | null) => {
    if (status === 'PAID') return copy.invoices.paymentPaid;
    if (status === 'PARTIAL') return copy.invoices.paymentPartial;
    if (status === 'UNPAID') return copy.invoices.paymentUnpaid;
    return status || '';
  };
  const tabLabel = (t: Tab): string => {
    switch (t) {
      case 'sales': return salesLabel;
      case 'quotations': return `سجل ${c.quotationNoun}`;
      case 'orders': return `سجل ${c.orderNoun}`;
      case 'returns': return `سجل ${c.returnNoun}`;
      case 'projects': return projectsLabel;
      default: return TABS.find((x) => x.id === t)?.label || t;
    }
  };

  const reloadOverrides = useCallback((customerId: string) => {
    if (!can('pricing.view')) {
      setOverrides([]);
      setPricingError(null);
      return;
    }
    try {
      setOverrides(new PricingService().getCustomerOverrides(customerId));
      setPricingError(null);
    } catch (error) {
      console.error(error);
      setOverrides([]);
      setPricingError(error instanceof Error ? error.message : 'تعذر تحميل الأسعار الخاصة');
    }
  }, [can, setOverrides, setPricingError]);

  useEffect(() => {
    if (!id) return;
    reloadOverrides(id);
    if (can('pricing.update') && can('products.view')) {
      try {
        setProducts(new ProductService().getProductOptions());
      } catch (error) {
        console.error(error);
        setProducts([]);
        setPricingError(error instanceof Error ? error.message : 'تعذر تحميل المنتجات');
      }
    } else {
      setProducts([]);
    }
  }, [id, can, reloadOverrides]);

  useEffect(() => {
    if (!id) {
      setCustomer(null);
      setLists({});
      setSupplyRequests([]);
      setSupplyRequestsError(null);
      setLoadError('معرّف العميل غير صالح');
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setLoadError(null);
    setCustomer(null);
    setLists({});
    setSupplyRequests([]);
    setSupplyRequestsError(null);
    try {
      const db = DatabaseManager.getInstance();
      const branchAccess = new BranchAccessService();
      // Customer master data is shared, but every transactional row shown here must
      // stay inside the branches the current user is allowed to see.
      const invoiceScope = branchAccess.sqlScope(
        'si.branch_id',
        '(SELECT w.branch_id FROM warehouses w WHERE w.id = si.warehouse_id)'
      );
      const paymentScope = branchAccess.sqlScope(
        'cp.branch_id',
        '(SELECT cr.branch_id FROM cash_registers cr WHERE cr.id = cp.register_id)'
      );
      const orderScope = branchAccess.sqlScope(
        'o.branch_id',
        '(SELECT w.branch_id FROM warehouses w WHERE w.id = o.warehouse_id)'
      );
      const quotationScope = branchAccess.sqlScope(
        '(SELECT w.branch_id FROM warehouses w WHERE w.id = q.warehouse_id)'
      );
      const quotationClause = `(q.warehouse_id IS NULL OR ${quotationScope.clause})`;
      const projectScope = branchAccess.sqlScope('pr.branch_id');
      const projectClause = `(pr.branch_id IS NULL OR ${projectScope.clause})`;
      setCustomer(new CustomerService().getCustomerById(id));
      const fieldService = new OperationalFieldService();
      setOperationalFields(fieldService.getDefinitions('customers'));
      setOperationalFieldValues(fieldService.getRecordValues('customers', id));
      const availableLists: Record<string, CustomerDetailRow[]> = {};
      if (can('sales.view')) {
        try {
          setSupplyRequests(new CustomerSupplyService().getOpenRequests({ customerId: id }));
        } catch (error) {
          console.error(error);
          setSupplyRequestsError(error instanceof Error ? error.message : 'تعذر تحميل احتياجات العميل');
        }
      }
      if (can('sales.view')) {
        const debtColumns = can('finance.debts.view')
          ? 'si.paid_amount AS paid, si.remaining_amount AS remaining, si.payment_status AS status'
          : 'NULL AS paid, NULL AS remaining, NULL AS status';
        availableLists.sales = db.query<CustomerDetailRow>(`SELECT si.id, si.invoice_number AS n1, si.date, si.total_amount AS amount,
          ${debtColumns}
          FROM sales_invoices si
          WHERE si.customer_id = ? AND si.invoice_status != 'VOID' AND ${invoiceScope.clause}
          ORDER BY si.date DESC LIMIT 100`, [id, ...invoiceScope.params]);
      }
      if (can('quotations.view')) availableLists.quotations = db.query<CustomerDetailRow>(`SELECT q.quotation_number AS n1, q.date, q.total_amount / 100.0 AS amount, q.status,
          q.valid_until AS extra FROM quotations q
          WHERE q.customer_id = ? AND ${quotationClause} ORDER BY q.date DESC`, [id, ...quotationScope.params]);
      if (can('orders.view')) availableLists.orders = db.query<CustomerDetailRow>(`SELECT o.order_number AS n1, o.date, o.total_amount / 100.0 AS amount, o.status,
          o.expected_delivery_date AS extra FROM orders o
          WHERE o.customer_id = ? AND ${orderScope.clause} ORDER BY o.date DESC`, [id, ...orderScope.params]);
      if (can('finance.debts.view')) availableLists.payments = db.query<CustomerDetailRow>(`SELECT cp.receipt_number AS n1, cp.date, cp.amount / 100.0 AS amount, cp.payment_type AS kind,
          COALESCE(cp.notes, '') AS notes FROM customer_payments cp
          WHERE cp.customer_id = ? AND ${paymentScope.clause} ORDER BY cp.date DESC`, [id, ...paymentScope.params]);
      if (can('returns.view')) availableLists.returns = db.query<CustomerDetailRow>(`SELECT sr.return_number AS n1, sr.date,
          sr.total_amount / 100.0 AS amount, sr.return_tax_amount / 100.0 AS returnTaxAmount, sr.reason AS notes
          FROM sales_returns sr
          LEFT JOIN sales_invoices si ON si.id = sr.original_invoice_id
          WHERE sr.customer_id = ? AND ${invoiceScope.clause} ORDER BY sr.date DESC`, [id, ...invoiceScope.params]);
      if (can('projects.view')) availableLists.projects = db.query<CustomerDetailRow>(`SELECT pr.code AS n1, pr.name, pr.contract_value / 100.0 AS amount, pr.status
          FROM projects pr WHERE pr.customer_id = ? AND ${projectClause}
          ORDER BY pr.created_at DESC`, [id, ...projectScope.params]);
      if (can('crm.view')) availableLists.activities = db.query<CustomerDetailRow>(`SELECT activity.subject AS n1, activity.activity_type AS kind,
          activity.status, activity.created_at AS date, COALESCE(activity.body, '') AS notes, activity.outcome AS extra,
          activity.scheduled_at AS scheduledAt, activity.completed_at AS completedAt,
          COALESCE(assignee.full_name, activity.assigned_to) AS assignedTo,
          COALESCE(creator.full_name, activity.created_by) AS createdBy
          FROM crm_activities activity
          LEFT JOIN users assignee ON assignee.id = activity.assigned_to
          LEFT JOIN users creator ON creator.id = activity.created_by
          WHERE activity.customer_id = ? ORDER BY activity.created_at DESC`, [id]);
      if (can('finance.debts.view')) availableLists.debts = db.query<CustomerDetailRow>(`SELECT si.invoice_number AS n1, si.date, si.total_amount AS amount,
          si.paid_amount AS paid, si.remaining_amount AS remaining, si.payment_status AS status
          FROM sales_invoices si
          WHERE si.customer_id = ? AND si.remaining_amount > 0.009 AND ${invoiceScope.clause}
          ORDER BY si.date`, [id, ...invoiceScope.params]);
      if (can('audit.view')) availableLists.timeline = db.query<CustomerDetailRow>(`SELECT action AS n1, module AS kind, created_at AS date, '' AS notes
          FROM audit_logs WHERE module = 'CUSTOMERS' AND (record_id = ? OR new_values LIKE ?)
          ORDER BY created_at DESC LIMIT 100`, [id, `%${id}%`]);
      setLists(availableLists);
    } catch (error) {
      console.error(error);
      if (active) {
        setCustomer(null);
        setLists({});
        setLoadError(error instanceof Error ? error.message : 'تعذر تحميل بيانات العميل');
      }
    } finally {
      if (active) setLoading(false);
    }
    return () => { active = false; };
  }, [id, can, reloadKey]);

  useEffect(() => {
    if (tab !== 'overview' && TAB_PERMISSIONS[tab] && !can(TAB_PERMISSIONS[tab]!)) setTab('overview');
  }, [tab, can]);

  const fmt = (n: number | null | undefined) => {
    const value = Number(n);
    return `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number.isFinite(value) ? value : 0)} ج`;
  };
  const date = (v?: string | null) => {
    if (!v) return '—';
    const parsed = new Date(v);
    return isValid(parsed) ? format(parsed, 'dd/MM/yyyy') : '—';
  };

  if (loading) return <div role="status" aria-label="جارٍ تحميل بيانات العميل" className="flex items-center justify-center h-full bg-surface-muted"><Loader2 className="w-8 h-8 animate-spin text-primary" /></div>;
  if (loadError) return (
    <div role="alert" className="flex flex-col items-center justify-center h-full bg-surface-muted gap-4 p-6 text-center">
      <AlertTriangle className="w-10 h-10 text-danger" />
      <p className="text-ink">{loadError}</p>
      <div className="flex items-center gap-2">
        <button onClick={() => setReloadKey((key) => key + 1)} className="px-4 py-2 bg-primary text-white rounded-lg text-sm">إعادة المحاولة</button>
        <button onClick={() => navigate('/customers')} className="px-4 py-2 bg-surface border border-line text-ink rounded-lg text-sm">رجوع</button>
      </div>
    </div>
  );
  if (!customer) return (
    <div className="flex flex-col items-center justify-center h-full bg-surface-muted gap-4">
      <AlertTriangle className="w-10 h-10 text-warning" />
      <p className="text-ink">{customerSingularLabel} غير موجود</p>
      <button onClick={() => navigate('/customers')} className="px-4 py-2 bg-primary text-white rounded-lg text-sm">رجوع</button>
    </div>
  );

  const L = (k: string): CustomerDetailRow[] => lists[k] || [];

  const saveOverride = async () => {
    if (!can('pricing.update')) return;
    if (!id) return;
    const priceM2 = Number(overrideForm.priceM2);
    if (!overrideForm.productId) { toast.error('اختر المنتج أولًا'); return; }
    if (!Number.isFinite(priceM2) || priceM2 <= 0) { toast.error('أدخل سعرًا صحيحًا أكبر من صفر'); return; }
    if (overrideForm.validFrom && overrideForm.validTo && overrideForm.validFrom > overrideForm.validTo) {
      toast.error('تاريخ بداية الصلاحية يجب أن يسبق تاريخ نهايتها');
      return;
    }
    setSavingOverride(true);
    try {
      await pricingDomain.create().setCustomerOverride({
        customerId: id,
        productId: overrideForm.productId,
        priceM2,
        validFrom: overrideForm.validFrom || undefined,
        validTo: overrideForm.validTo || undefined,
      });
      setOverrideForm({ productId: '', priceM2: '', validFrom: '', validTo: '' });
      reloadOverrides(id);
      toast.success('تم حفظ السعر الخاص للعميل');
    } catch (e: any) {
      toast.error(e?.message || 'تعذر حفظ السعر الخاص');
    } finally {
      setSavingOverride(false);
    }
  };

  const removeOverride = async (productId: string) => {
    if (!can('pricing.update')) return;
    if (!id) return;
    if (!window.confirm('هل تريد حذف السعر الخاص لهذا المنتج؟')) return;
    try {
      await pricingDomain.create().deleteCustomerOverride(id, productId);
      reloadOverrides(id);
      toast.success('تم حذف السعر الخاص');
    } catch (e: any) {
      toast.error(e?.message || 'تعذر حذف السعر الخاص');
    }
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface border-b border-line px-6 py-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-4">
            <div className="w-14 h-14 rounded-xl bg-primary/10 border border-primary/20 flex items-center justify-center">
              <span className="text-xl font-black text-primary">{customer.name?.trim().charAt(0) || '؟'}</span>
            </div>
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="text-[10px] px-2 py-0.5 rounded-full font-bold bg-surface-sunken text-muted">{customerTypes[customer.customerType] || customer.customerType}</span>
                {can('finance.debts.view') && customer.currentBalance > 0 && <span className="text-[10px] px-2 py-0.5 rounded-full bg-danger-soft text-danger font-bold">مديون {fmt(customer.currentBalance)}</span>}
              </div>
              <h1 className="text-lg font-black text-ink">{customer.name}</h1>
              <div className="mt-1 text-[11px] font-bold text-primary">{customersLabel} · {businessProfileLabel}</div>
              <div className="flex items-center gap-3 text-xs text-muted mt-0.5">
                <span className="font-mono">{customer.code}</span>
                {customer.phone && <a href={`tel:${customer.phone}`} className="flex items-center gap-1 hover:text-primary"><Phone className="w-3 h-3" />{customer.phone}</a>}
                {customer.address && <span className="flex items-center gap-1"><MapPin className="w-3 h-3" />{customer.address}</span>}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {[
              { label: 'إجمالي المشتريات', value: fmt(customer.totalPurchases), color: 'text-primary' },
              { label: 'الرصيد المستحق', value: fmt(customer.currentBalance), color: customer.currentBalance > 0 ? 'text-danger' : 'text-success' },
              ].filter((s) => s.label === 'إجمالي المشتريات' ? can('sales.view') : can('finance.debts.view')).map((s) => (
              <div key={s.label} className="text-center px-4 py-2 bg-surface-sunken rounded-xl">
                <div className={`text-base font-black ${s.color}`}>{s.value}</div>
                <div className="text-[10px] text-muted">{s.label}</div>
              </div>
            ))}
          </div>
        </div>

        <div className="flex gap-1 mt-4 overflow-x-auto">
          {TABS.filter((t) => !TAB_PERMISSIONS[t.id] || can(TAB_PERMISSIONS[t.id]!)).map((t) => {
            const Icon = t.icon;
            const label = tabLabel(t.id);
            return (
              <button key={t.id} onClick={() => setTab(t.id)} className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-all ${tab === t.id ? 'bg-primary text-white' : 'text-muted hover:bg-surface-sunken hover:text-ink'}`}>
                <Icon className="w-3.5 h-3.5" />{label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'overview' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-surface rounded-xl border border-line p-5">
              <h3 className="text-sm font-bold text-ink mb-4">البيانات الأساسية</h3>
              <dl className="space-y-3">
                {[
                  { label: 'الاسم', value: customer.name },
                  { label: 'كود الحساب', value: customer.code },
                  { label: posCopy.customerTypeFilterLabel || 'نوع العميل', value: customerTypes[customer.customerType] || customer.customerType },
                  { label: c.phoneLabel, value: customer.phone },
                  { label: 'هاتف إضافي', value: customer.phone2 },
                  { label: 'العنوان', value: customer.address },
                  { label: 'المدينة', value: customer.city },
                  { label: 'الرقم القومي', value: customer.nationalId },
                  ...(can('finance.debts.view') ? [{ label: 'حد الائتمان', value: customer.creditLimit ? fmt(customer.creditLimit) : 'غير محدد' }] : []),
                  { label: 'مدة السداد بالأيام', value: customer.paymentTermsDays ?? 0 },
                  { label: 'تاريخ التسجيل', value: date(customer.createdAt) },
                  { label: 'آخر تحديث للبيانات', value: date(customer.updatedAt) },
                  { label: 'ملاحظات', value: customer.notes },
                ].filter((r) => r.value).map((row) => (
                  <div key={row.label} className="flex justify-between py-1.5 border-b border-line last:border-0">
                    <dt className="text-xs text-muted">{row.label}</dt>
                    <dd className="text-sm font-semibold text-ink text-left">{row.value}</dd>
                  </div>
                ))}
              </dl>
            </div>
            {(can('sales.view') || can('finance.debts.view')) && <div className="bg-surface rounded-xl border border-line p-5">
              <h3 className="text-sm font-bold text-ink mb-4">ملخص الحساب</h3>
              <div className="space-y-3">
                {[
                  ...(can('sales.view') ? [
                    { label: 'إجمالي المشتريات', value: fmt(customer.totalPurchases), color: 'text-primary' },
                    { label: copy.invoices.statCount, value: String(L('sales').length), color: 'text-ink' },
                  ] : []),
                  ...(can('finance.debts.view') ? [
                    { label: 'الرصيد الحالي', value: fmt(customer.currentBalance), color: customer.currentBalance > 0 ? 'text-danger' : 'text-success' },
                    { label: 'حد الائتمان', value: customer.creditLimit ? fmt(customer.creditLimit) : 'غير محدد', color: 'text-primary' },
                  ] : []),
                ].map((row) => (
                  <div key={row.label} className="flex items-center justify-between p-3 bg-surface-muted rounded-lg">
                    <span className="text-xs text-muted">{row.label}</span>
                    <span className={`text-sm font-black ${row.color}`}>{row.value}</span>
                  </div>
                ))}
              </div>
            </div>}
            <div className="bg-surface rounded-xl border border-line p-5 md:col-span-2">
              <h3 className="text-sm font-bold text-ink mb-2">حساب الدخول وكلمة المرور</h3>
              <p className="text-xs leading-6 text-ink-secondary">
                هذا سجل عميل وبيانات تعاملات، وليس حساب مستخدم للبرنامج. لا يخزّن النظام اسم دخول أو كلمة مرور مرتبطة بهذا العميل، لذلك لا توجد كلمة مرور لعرضها أو استعادتها.
              </p>
            </div>
            <OperationalFieldsForm
              fields={operationalFields}
              values={operationalFieldValues}
              onChange={() => undefined}
              title="الحقول الإضافية"
              readOnly
            />
          </div>
        )}

        {tab === 'sales' && can('sales.view') && (
          <DataTable
            headers={[
              `رقم ${c.invoiceNoun}`,
              c.dateLabel,
              c.totalLabel,
              ...(can('finance.debts.view') ? ['المدفوع', 'المتبقي', c.statusLabel] : []),
              `متابعة ${productsLabel}`,
            ]}
            empty={copy.invoices.emptyTitle}
            rows={L('sales').map((r) => [
              <span className="font-mono text-primary">{r.n1}</span>,
              date(r.date),
              <b>{fmt(r.amount)}</b>,
              ...(can('finance.debts.view') ? [
                <span className="text-success">{fmt(r.paid)}</span>,
                <span className="text-danger">{Number(r.remaining) > 0 ? fmt(r.remaining) : '—'}</span>,
                <span className={`text-[10px] px-2 py-1 rounded-full font-bold ${PAY_STATUS[r.status || ''] || 'bg-surface-sunken text-ink-secondary'}`}>{payLabel(r.status) || r.status}</span>,
              ] : []),
              ...(importedProductsHidden ? [] : [<button key="imp" onClick={() => r.id && navigate(`/customers/${id}/imported-products?invoiceId=${encodeURIComponent(r.id)}`)} disabled={!r.id} className="px-2.5 py-1.5 rounded-lg bg-success-soft text-success hover:bg-success-soft text-[11px] font-bold whitespace-nowrap disabled:opacity-50">متابعة {productsLabel} الخارجية</button>]),
            ])}
          />
        )}

        {tab === 'quotations' && can('quotations.view') && (
          <DataTable headers={[`رقم ${c.quotationNoun}`, c.dateLabel, c.totalLabel, 'صالح حتى', c.statusLabel]} empty={copy.quotations.emptyTitle}
            rows={L('quotations').map((r) => [<span className="font-mono text-primary">{r.n1}</span>, date(r.date), <b>{fmt(r.amount)}</b>, date(r.extra), r.status])} />
        )}

        {tab === 'orders' && can('orders.view') && (
          <DataTable headers={[`رقم ${c.orderNoun}`, c.dateLabel, c.totalLabel, 'التسليم المتوقع', c.statusLabel]} empty={copy.orders.emptyTitle}
            rows={L('orders').map((r) => [<span className="font-mono text-primary">{r.n1}</span>, date(r.date), <b>{fmt(r.amount)}</b>, date(r.extra), r.status])} />
        )}

        {tab === 'needs' && can('sales.view') && (
          <div className="space-y-4">
            {supplyRequestsError && <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger">{supplyRequestsError}</div>}
            {supplyRequests.length === 0 && !supplyRequestsError ? (
              <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">لا توجد منتجات أو احتياجات توريد مسجلة لهذا العميل.</div>
            ) : supplyRequests.map((request) => (
              <section key={request.id} className="overflow-hidden rounded-xl border border-line bg-surface">
                <header className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
                  <div>
                    <h3 className="text-sm font-bold text-ink">طلب {request.invoiceNumber || request.id}</h3>
                    <p className="mt-1 text-xs text-muted">
                      {date(request.createdAt)} · التسليم المتوقع: {date(request.expectedDeliveryDate)}
                      {request.warehouseName ? ` · ${request.warehouseName}` : ''}
                    </p>
                  </div>
                  <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
                    request.status === 'READY' ? 'bg-success-soft text-success' :
                    request.status === 'PARTIAL' ? 'bg-warning-soft text-warning' : 'bg-accent-soft text-primary'
                  }`}>
                    {request.status === 'READY' ? 'متوفر بالكامل' : request.status === 'PARTIAL' ? 'متوفر جزئيًا' : 'قيد التوريد'}
                  </span>
                </header>
                <DataTable
                  headers={[`${productSingularLabel} المطلوب`, 'المقاس', 'الكمية المطلوبة', 'المتوفر', 'المتبقي', 'سعر الوحدة', 'الإجمالي', 'الحالة']}
                  empty="لا توجد منتجات ضمن هذا الطلب"
                  rows={request.items.map((item) => [
                    <div className="font-semibold">{item.productName}<div className="text-[10px] text-muted">{item.productSku || ''}</div></div>,
                    item.size || '—',
                    `${item.quantityRequested} ${item.unit}`,
                    `${item.quantityReceived} ${item.unit}`,
                    `${item.quantityRemaining} ${item.unit}`,
                    fmt(item.unitPrice),
                    fmt(item.totalPrice),
                    item.status === 'READY' ? 'متوفر' : item.status === 'PARTIAL' ? 'جزئي' : 'مطلوب',
                  ])}
                />
                {request.notes && <p className="border-t border-line px-4 py-3 text-xs text-ink-secondary">ملاحظات الطلب: {request.notes}</p>}
              </section>
            ))}
          </div>
        )}

        {tab === 'payments' && can('finance.debts.view') && (
          <DataTable headers={['رقم الإيصال', c.dateLabel, 'المبلغ', 'طريقة الدفع', 'ملاحظات']} empty="لا توجد مدفوعات"
            rows={L('payments').map((r) => [<span className="font-mono text-primary">{r.n1}</span>, date(r.date), <b className="text-success">{fmt(r.amount)}</b>, r.kind, r.notes || '—'])} />
        )}

        {tab === 'returns' && can('returns.view') && (
          <DataTable headers={[`رقم ${c.returnNoun}`, c.dateLabel, 'صافي قبل الضريبة', 'الضريبة', 'الإجمالي شامل الضريبة', c.reasonLabel]} empty={copy.returns.emptyTitle}
            rows={L('returns').map((r) => [
              <span className="font-mono text-danger">{r.n1}</span>, date(r.date),
              <b className="text-danger">{fmt(r.amount)}</b>,
              r.returnTaxAmount == null ? 'غير مسجلة' : fmt(r.returnTaxAmount),
              r.returnTaxAmount == null ? 'غير معلوم' : fmt(Number(r.amount || 0) + Number(r.returnTaxAmount)),
              r.notes,
            ])} />
        )}

        {tab === 'debts' && can('finance.debts.view') && (
          <DataTable headers={[`رقم ${c.invoiceNoun}`, c.dateLabel, c.totalLabel, 'المدفوع', 'المتبقي', c.statusLabel]} empty="لا توجد مديونيات"
            rows={L('debts').map((r) => [<span className="font-mono">{r.n1}</span>, date(r.date), fmt(r.amount), fmt(r.paid), <b className="text-danger">{fmt(r.remaining)}</b>, payLabel(r.status) || r.status])} />
        )}

        {tab === 'projects' && can('projects.view') && (
          <DataTable headers={['كود المشروع', 'اسم المشروع', 'القيمة', 'الحالة']} empty="لا توجد مشاريع"
            rows={L('projects').map((r) => [<span className="font-mono text-primary">{r.n1}</span>, r.name, <b>{fmt(r.amount)}</b>, r.status])} />
        )}

        {tab === 'activities' && can('crm.view') && (
          <DataTable headers={['الموضوع', 'النوع', 'الحالة', 'التاريخ', 'تفاصيل التفاعل', 'النتيجة', 'المسؤول', 'موعد المتابعة', 'تاريخ الإكمال']} empty="لا توجد أنشطة"
            rows={L('activities').map((r) => [r.n1, r.kind, r.status, date(r.date), r.notes || '—', r.extra || '—', r.assignedTo || r.createdBy || '—', date(r.scheduledAt), date(r.completedAt)])} />
        )}

        {tab === 'timeline' && can('audit.view') && (
          <DataTable headers={['الحدث', 'الوحدة', 'التاريخ']} empty="لا يوجد نشاط مسجل"
            rows={L('timeline').map((r) => [r.n1, r.kind, r.date ? new Date(r.date).toLocaleString('ar-EG') : '—'])} />
        )}

        {tab === 'relations' && id && <CustomerRelationsPanel customerId={id} canEdit={can('customers.update')} />}
        {tab === 'prices' && can('pricing.view') && (
          <div className="space-y-5">
            {pricingError && <div role="alert" className="rounded-xl border border-danger-border bg-danger-soft px-4 py-3 text-sm text-danger">{pricingError}</div>}
            {can('pricing.update') && can('products.view') && <div className="bg-surface rounded-xl border border-line p-5">
              <div className="flex items-center gap-2 mb-1">
                <Tag className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-ink">سعر خاص لـ {customerSingularLabel}</h3>
              </div>
              <p className="text-xs text-muted mb-4">
                يتجاوز هذا السعر قوائم الأسعار والعروض الترويجية عند البيع من نقطة البيع لهذا السجل.
              </p>
              <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
                <div className="md:col-span-2">
                  <label htmlFor="customer-override-product" className="block text-[11px] font-semibold text-ink-secondary mb-1">{productSingularLabel}</label>
                  <ProductPicker
                    id="customer-override-product"
                    value={overrideForm.productId}
                    selectedLabel={products.find((product) => product.id === overrideForm.productId)?.name}
                    placeholder={`اختر ${productSingularLabel}`}
                    ariaLabel={`استعراض ${productSingularLabel}`}
                    onChange={(productId) => setOverrideForm((f) => ({ ...f, productId }))}
                  />
                </div>
                <div>
                  <label htmlFor="customer-override-price" className="block text-[11px] font-semibold text-ink-secondary mb-1">السعر / م²</label>
                  <input
                    id="customer-override-price"
                    type="number" min="0.01" step="0.01"
                    value={overrideForm.priceM2}
                    onChange={(e) => setOverrideForm((f) => ({ ...f, priceM2: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-line-strong rounded-lg focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label htmlFor="customer-override-valid-from" className="block text-[11px] font-semibold text-ink-secondary mb-1">ساري من</label>
                  <input
                    id="customer-override-valid-from"
                    type="date"
                    value={overrideForm.validFrom}
                    onChange={(e) => setOverrideForm((f) => ({ ...f, validFrom: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-line-strong rounded-lg focus:ring-2 focus:ring-primary"
                  />
                </div>
                <div>
                  <label htmlFor="customer-override-valid-to" className="block text-[11px] font-semibold text-ink-secondary mb-1">ساري حتى</label>
                  <input
                    id="customer-override-valid-to"
                    type="date"
                    value={overrideForm.validTo}
                    onChange={(e) => setOverrideForm((f) => ({ ...f, validTo: e.target.value }))}
                    className="w-full px-3 py-2 text-sm border border-line-strong rounded-lg focus:ring-2 focus:ring-primary"
                  />
                </div>
              </div>
              <div className="flex justify-end mt-3">
                <button
                  onClick={saveOverride}
                  disabled={savingOverride}
                  className="flex items-center gap-2 px-4 py-2 bg-primary text-white rounded-lg text-sm font-semibold hover:bg-primary disabled:opacity-60"
                >
                  {savingOverride ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
                  حفظ السعر
                </button>
              </div>
            </div>}

            <DataTable
              headers={[productSingularLabel, 'السعر / م²', 'ساري من', 'ساري حتى', ...(can('pricing.update') ? [''] : [])]}
              rows={overrides.map((row) => [
                <span key="n" className="font-semibold text-ink">{row.productName}</span>,
                <span key="p" className="font-black text-primary">{fmt(row.priceM2)}</span>,
                <span key="f" className="text-muted">{row.validFrom ? date(row.validFrom) : '—'}</span>,
                <span key="t" className="text-muted">{row.validTo ? date(row.validTo) : '—'}</span>,
                ...(can('pricing.update') ? [(
                  <button
                    key="d"
                    onClick={() => removeOverride(row.productId)}
                    className="p-1.5 rounded-lg text-danger hover:bg-danger-soft"
                    title="حذف السعر الخاص"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )] : []),
              ])}
              empty="لا توجد أسعار خاصة لهذا السجل"
            />
          </div>
        )}
      </div>
    </div>
  );
};
