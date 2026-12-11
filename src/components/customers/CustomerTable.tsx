import React from 'react';
import { Link } from 'react-router-dom';
import { FileText } from 'lucide-react';
import type { Customer } from '../../types';
import { matchesOperationalFieldFilters, type OperationalFieldFilters } from '../products/OperationalFieldsFilter';
import { CeramicMath } from '../../utils/products/ceramicMath';
import { DataTable } from '../ui/DataTable';
import { Button } from '../ui/Button';
import { ActivityGate } from '../ui/ActivityGate';

interface CustomerTableProps {
  customers: Customer[];
  customerFieldValues: Record<string, Record<string, string>>;
  customerFieldValuesById: Record<string, Record<string, string>>;
  fieldFilters: OperationalFieldFilters;
  selectedCustomer: Customer | null;
  customerTypes: Record<string, string>;
  labels: {
    customerPlural: string;
    customerSingular: string;
    phone: string;
    type: string;
    status: string;
  };
  canViewPurchases: boolean;
  canViewDebts: boolean;
  canViewStatement: boolean;
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onOpenStatement: (customer: Customer) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

const CustomerPagination: React.FC<{
  page: number;
  totalPages: number;
  totalItems: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}> = ({ page, totalPages, totalItems, pageSize, onPageChange, onPageSizeChange }) => (
  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--win-border)] px-4 py-3 text-xs">
    <span className="text-[var(--cerami-muted)]">عرض {Math.min((page - 1) * pageSize + 1, totalItems)}–{Math.min(page * pageSize, totalItems)} من {totalItems}</span>
    <div className="flex items-center gap-2">
      <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))} className="ui-input px-2 py-1 text-xs">
        <option value={25}>25</option><option value={50}>50</option><option value={100}>100</option>
      </select>
      <button disabled={page <= 1} onClick={() => onPageChange(page - 1)} className="erp-btn erp-btn--secondary erp-btn--sm">السابق</button>
      <span className="min-w-[70px] text-center font-bold">{page} / {totalPages}</span>
      <button disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} className="erp-btn erp-btn--secondary erp-btn--sm">التالي</button>
    </div>
  </div>
);

export const CustomerTable: React.FC<CustomerTableProps> = ({
  customers,
  customerFieldValues,
  customerFieldValuesById,
  fieldFilters,
  selectedCustomer,
  customerTypes,
  labels,
  canViewPurchases,
  canViewDebts,
  canViewStatement,
  page,
  totalPages,
  totalItems,
  pageSize,
  onOpenStatement,
  onPageChange,
  onPageSizeChange,
}) => (
  <div className="ui-table-scroll">
    <DataTable
      ariaLabel={labels.customerPlural}
      rows={customers.filter((customer) => matchesOperationalFieldFilters(customer.id, customerFieldValuesById, fieldFilters))}
      rowKey={(customer: any) => String(customer.id)}
      onRowClick={canViewStatement ? (customer: Customer) => onOpenStatement(customer) : undefined}
      rowClassName={(customer: Customer) => selectedCustomer?.id === customer.id ? 'bg-[var(--win-accent-soft)]' : ''}
      columns={[
        { key: 'code', header: `كود ${labels.customerSingular}`, render: (customer: any) => <span className="font-mono font-bold text-[var(--cerami-muted)]">{customer.code}</span> },
        {
          key: 'name', header: 'الاسم والبيانات',
          render: (customer: any) => (
            <span>
              <Link
                to={`/customers/${encodeURIComponent(customer.id)}`}
                onClick={(event) => event.stopPropagation()}
                className="font-bold hover:text-[var(--cerami-primary-readable)] hover:underline"
                aria-label={`فتح ملف العميل ${customer.name}`}
              >
                {customer.name}
              </Link>
              {customer.address && <span className="block text-[10px] text-[var(--cerami-muted)] font-normal">{customer.address}</span>}
              {Object.entries(customerFieldValues[customer.id] || {}).map(([label, value]) => (
                <span key={label} className="block text-[10px] font-normal text-[var(--cerami-text-secondary)]">{label}: {value}</span>
              ))}
            </span>
          ),
        },
        { key: 'phone', header: labels.phone, render: (customer: any) => <span className="font-mono">{customer.phone}</span> },
        {
          key: 'type', header: labels.type,
          render: (customer: any) => (
            <span className="erp-badge">
              {customerTypes[customer.customerType] || (customer.customerType === 'CONTRACTOR' ? 'مقاول / مهندس' : 'قطاعي / أفراد')}
            </span>
          ),
        },
        {
          key: 'status', header: labels.status,
          render: (customer: any) => (
            <span className={`erp-badge ${customer.isActive === 0 ? '' : 'erp-badge--success'}`}>
              {customer.isActive === 0 ? 'موقوف' : 'نشط'}
            </span>
          ),
        },
        ...(canViewPurchases ? [{
          key: 'purchases', header: 'إجمالي المشتريات',
          render: (customer: any) => <span className="font-bold">{CeramicMath.formatCurrency(customer.totalPurchases)}</span>,
        }] : []),
        ...(canViewDebts ? [{
          key: 'balance', header: 'الرصيد المستحق',
          render: (customer: any) => {
            const hasDebt = customer.currentBalance > 0;
            return <span className={`font-black text-sm ${hasDebt ? 'text-[var(--cerami-warning)]' : 'text-[var(--cerami-success)]'}`}>{CeramicMath.formatCurrency(customer.currentBalance)}</span>;
          },
        }] : []),
        ...(canViewStatement ? [{
          key: 'statement', header: 'كشف الحساب', align: 'center' as const,
          render: (customer: Customer) => (
            <ActivityGate element="statement">
              <Button
                variant="secondary"
                size="sm"
                iconOnly
                onClick={(event) => {
                  event.stopPropagation();
                  onOpenStatement(customer);
                }}
                aria-label="فتح كشف الحساب"
              >
                <FileText className="h-4 w-4" />
              </Button>
            </ActivityGate>
          ),
        }] : []),
      ]}
    />
    {totalItems > 0 && (
      <CustomerPagination
        page={page}
        totalPages={totalPages}
        totalItems={totalItems}
        pageSize={pageSize}
        onPageChange={onPageChange}
        onPageSizeChange={onPageSizeChange}
      />
    )}
  </div>
);

export default CustomerTable;
