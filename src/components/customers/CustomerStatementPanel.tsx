import React from 'react';
import { Link } from 'react-router-dom';
import { DollarSign, Trash2, Users } from 'lucide-react';
import type { Customer } from '../../types';
import type { OperationalFieldDefinition } from '../../services/domains/products/OperationalFieldService';
import { CeramicMath } from '../../utils/products/ceramicMath';
import { OperationalFieldsForm } from '../products/OperationalFieldsForm';
import { ActivityGate } from '../ui/ActivityGate';
import { Button } from '../ui/Button';
import { Card } from '../ui/Card';

interface CustomerStatementPanelProps {
  customer: Customer | null;
  statement: any | null;
  operationalFields: OperationalFieldDefinition[];
  operationalFieldValues: Record<string, string>;
  labels: {
    customerSingular: string;
    quotationNoun: string;
    orderNoun: string;
  };
  canCollect: boolean;
  canUpdate: boolean;
  canDelete: boolean;
  onCollectPayment: () => void;
  onToggleStatus: (customer: Customer) => void;
  onDelete: (customer: Customer) => void;
}

export const CustomerStatementPanel: React.FC<CustomerStatementPanelProps> = ({
  customer,
  statement,
  operationalFields,
  operationalFieldValues,
  labels,
  canCollect,
  canUpdate,
  canDelete,
  onCollectPayment,
  onToggleStatus,
  onDelete,
}) => (
  <Card className="flex flex-col justify-between">
    {customer && statement ? (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--win-border)] pb-3">
          <div>
            <h3 className="font-extrabold text-sm">{customer.name}</h3>
            <p className="text-[11px] font-mono text-[var(--cerami-muted)]">{customer.phone}</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            {canCollect && <ActivityGate element="collect-payment"><Button
              variant="success"
              size="sm"
              leadingIcon={<DollarSign className="h-4 w-4" />}
              onClick={onCollectPayment}
            >
              سند قبض / تحصيل
            </Button></ActivityGate>}
            <Link to={`/quotations?customerId=${encodeURIComponent(customer.id)}`} className="erp-btn erp-btn--secondary erp-btn--sm">{`إنشاء ${labels.quotationNoun}`}</Link>
            <Link to={`/orders?customerId=${encodeURIComponent(customer.id)}`} className="erp-btn erp-btn--secondary erp-btn--sm">{`إنشاء ${labels.orderNoun}`}</Link>
            <Link to={`/customers/${encodeURIComponent(customer.id)}`} className="erp-btn erp-btn--secondary erp-btn--sm">كشف الحساب وسجل الشراء</Link>
            {canUpdate && <Button
              variant="secondary"
              size="sm"
              onClick={() => onToggleStatus(customer)}
            >
              {customer.isActive === 0 ? `تفعيل ${labels.customerSingular}` : 'تعليق التعامل'}
            </Button>}
            {canDelete && <Button
              variant="danger"
              size="sm"
              leadingIcon={<Trash2 className="h-4 w-4" />}
              onClick={() => onDelete(customer)}
            >
              حذف
            </Button>}
          </div>
        </div>

        <div className="rounded-[var(--ui-radius-sm)] bg-[var(--cerami-surface-muted)] p-3 space-y-1.5 text-xs">
          <div className="flex justify-between">
            <span className="text-[var(--cerami-muted)]">الرصيد الحالي المستحق:</span>
            <span className="font-black text-sm text-[var(--cerami-warning)]">
              {CeramicMath.formatCurrency(customer.currentBalance)}
            </span>
          </div>
          <OperationalFieldsForm
            fields={operationalFields}
            values={operationalFieldValues}
            onChange={() => undefined}
            title="الحقول الإضافية"
            readOnly
          />
          <div className="flex justify-between">
            <span className="text-[var(--cerami-muted)]">الحد الائتماني المسموح:</span>
            <span className="font-bold">{CeramicMath.formatCurrency(customer.creditLimit)}</span>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-bold text-[var(--cerami-muted)]">سجل حركات كشف الحساب:</div>
          <div className="max-h-80 overflow-y-auto space-y-2 pe-1">
            {statement.transactions.length === 0 ? (
              <div className="text-center py-6 text-xs text-[var(--cerami-muted)]">لا توجد حركات مسجلة</div>
            ) : (
              statement.transactions.map((transaction: any) => (
                <div key={transaction.id} className="p-2.5 rounded-[var(--ui-radius-sm)] border border-[var(--win-border)] bg-[var(--cerami-surface-muted)] text-[11px] space-y-1">
                  <div className="flex justify-between font-bold">
                    <span>{transaction.description}</span>
                    <span className="font-mono text-[var(--cerami-muted)]">{transaction.date}</span>
                  </div>
                  <div className="flex justify-between items-center text-xs">
                    <span className={transaction.debit > 0 ? 'text-[var(--cerami-danger)] font-bold' : 'text-[var(--cerami-success)] font-bold'}>
                      {transaction.debit > 0 ? `+${CeramicMath.formatCurrency(transaction.debit)} (مدين)` : `-${CeramicMath.formatCurrency(transaction.credit)} (سداد)`}
                    </span>
                    <span className="text-[10px] text-[var(--cerami-muted)]">
                      الرصيد بعدها: {CeramicMath.formatCurrency(transaction.balanceAfter)}
                    </span>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    ) : (
      <div className="h-full flex flex-col items-center justify-center text-center text-[var(--cerami-muted)] py-12">
        <Users className="h-12 w-12 mb-2 opacity-30" />
        <p className="text-xs font-bold">اختر عميلاً لعرض كشف حسابه</p>
      </div>
    )}
  </Card>
);

export default CustomerStatementPanel;
