import { routeCall } from '../../services/domains/lan/LanClientService';
import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { 
  Users, Plus, Search,
} from 'lucide-react';
import { CustomerService } from '../../services/domains/customers/CustomerService';
import { AuthService } from '../../services/domains/auth/AuthService';
import { Customer } from '../../types';
import { PageHeader } from '../ui/PageHeader';
import { FilterToolbar } from '../ui/FilterToolbar';
import { useToast } from '../ui/Toast';
import { useBusinessProfileMeta, useBusinessTerm, useActivityPageCopy } from '../../hooks/domains/config/useBusinessTerm';
import { useSalesActivityCopy } from '../../hooks/pages/sales/useSalesActivityCopy';
import { usePosActivityCopy } from '../../hooks/pages/sales/pos/usePosActivityCopy';
import { useIdempotencyKey } from '../../hooks/shared/useIdempotencyKey';
import { usePermission } from '../../hooks/domains/auth/usePermission';
import { ConfiguredActionButton } from '../config/ConfiguredActionButton';
import { ActivityGate } from '../ui/ActivityGate';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../services/domains/products/OperationalFieldService';
import { logger } from '../../utils/logger';
import { OperationalFieldsFilter, type OperationalFieldFilters } from '../products/OperationalFieldsFilter';
import { FinanceEnterpriseService } from '../../services/domains/finance/FinanceEnterpriseService';
import type { BankAccount } from '../../types/finance';
import { CustomerTable } from './CustomerTable';
import { CustomerStatementPanel } from './CustomerStatementPanel';
import { CustomerModals, createEmptyCustomerFormData, type CustomerFormData, type CustomerPaymentFormData } from './CustomerModals';

export const CustomersView: React.FC = React.memo(() => {
  const paymentIdempotency = useIdempotencyKey();
  const customersLabel = useBusinessTerm('entities.customers.plural');
  const customerSingularLabel = useBusinessTerm('entities.customers.singular');
  const { label: businessProfileLabel } = useBusinessProfileMeta();
  const pageCopy = useActivityPageCopy('customers');
  const copy = useSalesActivityCopy();
  const c = copy.common;
  const posCopy = usePosActivityCopy();
  const customerTypes = posCopy.customerTypeLabels || {
    RETAIL: 'أفراد / قطاعي', CONTRACTOR: 'مقاول / مهندس ديكور', WHOLESALE: 'تاجر جملة', ENGINEER: 'مهندس',
  };
  const can = usePermission();
  const canCreate = can('customers.create');
  const canUpdate = can('customers.update');
  const canCollect = can('customers.payment');
  const canDelete = can('customers.delete');
  const canViewPurchases = can('sales.view');
  const canViewDebts = can('finance.debts.view');
  const canViewStatement = canViewPurchases && canViewDebts;
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [customerFieldValues, setCustomerFieldValues] = useState<Record<string, Record<string, string>>>({});
  const [customerFieldValuesById, setCustomerFieldValuesById] = useState<Record<string, Record<string, string>>>({});
  const [fieldFilters, setFieldFilters] = useState<OperationalFieldFilters>({});
  const [search, setSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [statement, setStatement] = useState<any | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [totalPages, setTotalPages] = useState(1);
  const [totalItems, setTotalItems] = useState(0);

  // Modal State
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);

  const [formData, setFormData] = useState<CustomerFormData>(createEmptyCustomerFormData);

  const [paymentData, setPaymentData] = useState<CustomerPaymentFormData>({
    amount: 1000,
    paymentType: 'CASH',
    bankAccountId: '',
    notes: 'تحصيل دفعة نقدية'
  });

  const customerService = useMemo(() => new CustomerService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const financeEnterpriseService = useMemo(() => new FinanceEnterpriseService(), []);
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const toast = useToast();

  useEffect(() => {
    try { setBankAccounts(financeEnterpriseService.getBankAccounts().filter((account) => account.isActive)); }
    catch { setBankAccounts([]); }
  }, [financeEnterpriseService]);

  const loadCustomers = useCallback(async () => {
    try {
      const result = await customerService.getCustomersPageAsync(search, page, pageSize, fieldFilters);
      setCustomers(result.items);
      setOperationalFields(operationalFieldService.getDefinitions('customers'));
      setCustomerFieldValues(operationalFieldService.getRecordValuesForExport(
        'customers', result.items.map((customer) => customer.id),
      ));
      setCustomerFieldValuesById(operationalFieldService.getRecordValuesForRecords(
        'customers', result.items.map((customer) => customer.id),
      ));
      setPage(result.page);
      setTotalPages(result.totalPages);
      setTotalItems(result.totalItems);
    } catch (e) {
      logger.error('فشل في تحميل العملاء:', e instanceof Error ? e : new Error(String(e)));
    }
  }, [search, page, pageSize, fieldFilters, customerService, operationalFieldService]);
  const handleDeleteCustomer = async (customer: any) => {
    if (!window.confirm(`حذف العميل "${customer.name}"؟`)) return;
    try { await routeCall('customers.deleteCustomer', customerService, 'deleteCustomer', [customer.id]); loadCustomers(); }
    catch (e: any) { toast.error('تعذر حذف العميل', e?.message); }
  };
  const handleToggleCustomerStatus = async (customer: Customer) => {
    const isActivating = customer.isActive === 0;
    if (!window.confirm(`${isActivating ? 'تفعيل' : 'إيقاف'} العميل "${customer.name}"؟`)) return;
    try {
      const updatedCustomer = await routeCall('customers.updateCustomer', customerService, 'updateCustomer', [customer.id, { isActive: isActivating ? 1 : 0 }]);
      setSelectedCustomer(updatedCustomer);
      loadCustomers();
    } catch (error: any) {
      toast.error('تعذر تحديث حالة العميل', error?.message);
    }
  };


  useEffect(() => {
    loadCustomers();
  }, [loadCustomers, search, page, pageSize, fieldFilters]);

  useEffect(() => { setPage(1); }, [search, fieldFilters]);

  const handleOpenStatement = (cust: Customer) => {
    if (!canViewStatement) return;
    setSelectedCustomer(cust);
    setOperationalFieldValues(operationalFieldService.getRecordValues('customers', cust.id));
    const stmt = customerService.getCustomerStatement(cust.id);
    setStatement(stmt);
  };

  const handleSaveCustomer = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      operationalFieldService.validateRecordValues('customers', operationalFieldValues, 'create');
      const customer = await routeCall('customers.createCustomer', customerService, 'createCustomer', [{
        name: formData.name,
        phone: formData.phone,
        phone2: formData.phone2,
        email: formData.email || undefined,
        contactPerson: formData.contactPerson || undefined,
        website: formData.website || undefined,
        nationalId: formData.nationalId,
        address: formData.address,
        city: formData.city,
        customerType: formData.customerType,
        creditLimit: formData.creditLimit,
        paymentTermsDays: formData.paymentTermsDays,
        initialBalance: formData.initialBalance,
        notes: formData.notes
      }]);
      await routeCall('operationalFields.setRecordValues', operationalFieldService, 'setRecordValues', ['customers', customer.id, operationalFieldValues, 'create']);
      setIsAddModalOpen(false);
      setOperationalFieldValues({});
      loadCustomers();
    } catch (err: any) {
      toast.error('تعذر حفظ البيانات', err?.message || String(err));
    }
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomer) return;
    try {
      await routeCall('customers.recordPayment', customerService, 'recordPayment', [selectedCustomer.id, paymentData.amount, paymentData.paymentType, 'cr_main', undefined, paymentData.notes, AuthService.getCurrentUser()?.id || 'usr_admin', undefined, paymentIdempotency.getKey(), paymentData.bankAccountId || undefined]);
      paymentIdempotency.resetKey();
      setIsPaymentModalOpen(false);
      loadCustomers();
      if (canViewStatement) {
        handleOpenStatement(customerService.getCustomerById(selectedCustomer.id)!);
      } else {
        setSelectedCustomer(null);
        setStatement(null);
      }
      toast.success('تم تسجيل سند القبض', 'تم تحصيل الدفعة بنجاح.');
    } catch (err: any) {
      toast.error('تعذر تسجيل الدفعة', err?.message || String(err));
    }
  };

  return (
    <div className="erp-page">
      <PageHeader
        title={pageCopy?.title ? pageCopy.title : `إدارة ${customersLabel}`}
        description={pageCopy?.description || `متابعة مديونيات العملاء، تحصيل الدفعات، وكشوف الحساب التفصيلية · ${businessProfileLabel}`}
        icon={<Users className="h-5 w-5" />}
        actions={
          <ActivityGate element="new-customer">
          <ConfiguredActionButton
            actionId="customers.create"
            fallbackLabel={`إضافة ${customerSingularLabel} جديد`}
            icon={<Plus className="h-4 w-4" />}
            className="erp-btn erp-btn--primary"
            onClick={() => {
              setFormData(createEmptyCustomerFormData());
              setOperationalFieldValues({});
              setIsAddModalOpen(true);
            }}
          />
          </ActivityGate>
        }
      />

      <FilterToolbar ariaLabel={`بحث ${c.customerPlural}`} className="flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[240px]">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--cerami-muted)]" />
          <label htmlFor="customer-search" className="sr-only">بحث بالاسم، رقم الهاتف، أو كود العميل</label>
          <input
            id="customer-search"
            type="text"
            placeholder={`بحث بالاسم، ${c.phoneLabel}، أو كود ${c.customerSingular}...`}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="ui-input w-full pe-9"
          />
        </div>
        <OperationalFieldsFilter fields={operationalFields} values={fieldFilters} onChange={setFieldFilters} />
      </FilterToolbar>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2">
          <CustomerTable
            customers={customers}
            customerFieldValues={customerFieldValues}
            customerFieldValuesById={customerFieldValuesById}
            fieldFilters={fieldFilters}
            selectedCustomer={selectedCustomer}
            customerTypes={customerTypes}
            labels={{
              customerPlural: c.customerPlural,
              customerSingular: c.customerSingular,
              phone: c.phoneLabel,
              type: posCopy.customerTypeFilterLabel || 'النوع',
              status: c.statusLabel,
            }}
            canViewPurchases={canViewPurchases}
            canViewDebts={canViewDebts}
            canViewStatement={canViewStatement}
            page={page}
            totalPages={totalPages}
            totalItems={totalItems}
            pageSize={pageSize}
            onOpenStatement={handleOpenStatement}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        </div>

        <CustomerStatementPanel
          customer={selectedCustomer}
          statement={statement}
          operationalFields={operationalFields}
          operationalFieldValues={operationalFieldValues}
          labels={{
            customerSingular: c.customerSingular,
            quotationNoun: c.quotationNoun,
            orderNoun: c.orderNoun,
          }}
          canCollect={canCollect}
          canUpdate={canUpdate}
          canDelete={canDelete}
          onCollectPayment={() => setIsPaymentModalOpen(true)}
          onToggleStatus={handleToggleCustomerStatus}
          onDelete={handleDeleteCustomer}
        />
      </div>

      <CustomerModals
        customerSingularLabel={customerSingularLabel}
        customerTypes={customerTypes}
        customerTypeLabel={posCopy.customerTypeFilterLabel || 'نوع العميل'}
        copy={c}
        fields={operationalFields}
        operationalFieldValues={operationalFieldValues}
        setOperationalFieldValues={setOperationalFieldValues}
        formData={formData}
        setFormData={setFormData}
        isAddModalOpen={isAddModalOpen && canCreate}
        onCloseAdd={() => setIsAddModalOpen(false)}
        onSaveCustomer={handleSaveCustomer}
        isPaymentModalOpen={isPaymentModalOpen}
        selectedCustomer={selectedCustomer}
        canCollect={canCollect}
        paymentData={paymentData}
        setPaymentData={setPaymentData}
        bankAccounts={bankAccounts}
        onClosePayment={() => setIsPaymentModalOpen(false)}
        onRecordPayment={handleRecordPayment}
      />
    </div>
  );
});
