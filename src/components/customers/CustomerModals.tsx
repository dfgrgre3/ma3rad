import React from 'react';
import type { Dispatch, SetStateAction } from 'react';
import type { Customer, PaymentType } from '../../types';
import type { BankAccount } from '../../types/finance';
import type { OperationalFieldDefinition } from '../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../products/OperationalFieldsForm';
import { Button } from '../ui/Button';
import { Modal } from '../ui/Modal';

export interface CustomerFormData {
  name: string;
  phone: string;
  phone2: string;
  email: string;
  contactPerson: string;
  website: string;
  nationalId: string;
  address: string;
  city: string;
  customerType: Customer['customerType'];
  creditLimit: number;
  paymentTermsDays: number;
  initialBalance: number;
  notes: string;
}

export interface CustomerPaymentFormData {
  amount: number;
  paymentType: PaymentType;
  bankAccountId: string;
  notes: string;
}

export const createEmptyCustomerFormData = (): CustomerFormData => ({
  name: '',
  phone: '',
  phone2: '',
  email: '',
  contactPerson: '',
  website: '',
  nationalId: '',
  address: '',
  city: 'القاهرة',
  customerType: 'RETAIL',
  creditLimit: 50000,
  paymentTermsDays: 0,
  initialBalance: 0,
  notes: '',
});

interface CustomerModalsProps {
  customerSingularLabel: string;
  customerTypes: Record<string, string>;
  customerTypeLabel: string;
  copy: {
    cancelLabel: string;
    saveLabel: string;
    customerSingular: string;
    phoneLabel: string;
  };
  fields: OperationalFieldDefinition[];
  operationalFieldValues: Record<string, string>;
  setOperationalFieldValues: Dispatch<SetStateAction<Record<string, string>>>;
  formData: CustomerFormData;
  setFormData: Dispatch<SetStateAction<CustomerFormData>>;
  isAddModalOpen: boolean;
  onCloseAdd: () => void;
  onSaveCustomer: (event: React.FormEvent) => void;
  isPaymentModalOpen: boolean;
  selectedCustomer: Customer | null;
  canCollect: boolean;
  paymentData: CustomerPaymentFormData;
  setPaymentData: Dispatch<SetStateAction<CustomerPaymentFormData>>;
  bankAccounts: BankAccount[];
  onClosePayment: () => void;
  onRecordPayment: (event: React.FormEvent) => void;
}

export const CustomerModals: React.FC<CustomerModalsProps> = ({
  customerSingularLabel,
  customerTypes,
  customerTypeLabel,
  copy,
  fields,
  operationalFieldValues,
  setOperationalFieldValues,
  formData,
  setFormData,
  isAddModalOpen,
  onCloseAdd,
  onSaveCustomer,
  isPaymentModalOpen,
  selectedCustomer,
  canCollect,
  paymentData,
  setPaymentData,
  bankAccounts,
  onClosePayment,
  onRecordPayment,
}) => (
  <>
    <Modal
      open={isAddModalOpen}
      onClose={onCloseAdd}
      title={`إضافة ${customerSingularLabel} جديد`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onCloseAdd}>{copy.cancelLabel}</Button>
          <Button variant="primary" type="submit" form="customer-form">{`${copy.saveLabel} ${copy.customerSingular}`}</Button>
        </>
      }
    >
      <form id="customer-form" onSubmit={onSaveCustomer} className="space-y-3 text-xs">
        <div>
          <label htmlFor="customer-name" className="font-bold block mb-1">اسم {customerSingularLabel} *</label>
          <input
            id="customer-name"
            type="text"
            required
            value={formData.name}
            onChange={(event) => setFormData({ ...formData, name: event.target.value })}
            className="ui-input w-full font-bold"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label htmlFor="customer-phone" className="font-bold block mb-1">{copy.phoneLabel} *</label>
            <input
              id="customer-phone"
              type="tel"
              required
              value={formData.phone}
              onChange={(event) => setFormData({ ...formData, phone: event.target.value })}
              className="ui-input w-full font-mono font-bold"
            />
          </div>
          <div>
            <label htmlFor="customer-type" className="font-bold block mb-1">{customerTypeLabel}</label>
            <select
              id="customer-type"
              value={formData.customerType}
              onChange={(event) => setFormData({ ...formData, customerType: event.target.value as CustomerFormData['customerType'] })}
              className="ui-input w-full font-bold"
            >
              {Object.entries(customerTypes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div>
            <label htmlFor="customer-email" className="font-bold block mb-1">البريد الإلكتروني</label>
            <input id="customer-email" type="email" value={formData.email} onChange={(event) => setFormData({ ...formData, email: event.target.value })} className="ui-input w-full" />
          </div>
          <div>
            <label htmlFor="customer-contact" className="font-bold block mb-1">جهة الاتصال</label>
            <input id="customer-contact" value={formData.contactPerson} onChange={(event) => setFormData({ ...formData, contactPerson: event.target.value })} className="ui-input w-full" />
          </div>
          <div>
            <label htmlFor="customer-website" className="font-bold block mb-1">الموقع الإلكتروني</label>
            <input id="customer-website" value={formData.website} onChange={(event) => setFormData({ ...formData, website: event.target.value })} className="ui-input w-full" />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <div>
            <label htmlFor="customer-credit-limit" className="font-bold block mb-1">الحد الائتماني (ج.م)</label>
            <input
              id="customer-credit-limit"
              type="number"
              value={formData.creditLimit}
              onChange={(event) => setFormData({ ...formData, creditLimit: Number.parseFloat(event.target.value) || 0 })}
              className="ui-input w-full font-bold"
            />
          </div>
          <div>
            <label htmlFor="customer-payment-terms" className="font-bold block mb-1">أجل السداد (أيام)</label>
            <input id="customer-payment-terms" type="number" min="0" value={formData.paymentTermsDays} onChange={(event) => setFormData({ ...formData, paymentTermsDays: Number.parseInt(event.target.value, 10) || 0 })} className="ui-input w-full font-bold" />
          </div>
          <div>
            <label htmlFor="customer-initial-balance" className="font-bold block mb-1">رصيد افتتاحي (إن وجد)</label>
            <input
              id="customer-initial-balance"
              type="number"
              value={formData.initialBalance}
              onChange={(event) => setFormData({ ...formData, initialBalance: Number.parseFloat(event.target.value) || 0 })}
              className="ui-input w-full font-bold"
            />
          </div>
        </div>

        <div>
          <label htmlFor="customer-address" className="font-bold block mb-1">العنوان</label>
          <input
            id="customer-address"
            type="text"
            value={formData.address}
            onChange={(event) => setFormData({ ...formData, address: event.target.value })}
            className="ui-input w-full"
          />
        </div>
        <OperationalFieldsForm
          fields={fields}
          values={operationalFieldValues}
          onChange={setOperationalFieldValues}
          title="بيانات إضافية"
        />
      </form>
    </Modal>

    <Modal
      open={isPaymentModalOpen && selectedCustomer !== null && canCollect}
      onClose={onClosePayment}
      title="سند قبض / تحصيل دفعة"
      description={selectedCustomer ? `${copy.customerSingular}: ${selectedCustomer.name}` : undefined}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={onClosePayment}>{copy.cancelLabel}</Button>
          <Button variant="primary" type="submit" form="payment-form">اعتماد السند</Button>
        </>
      }
    >
      <form id="payment-form" onSubmit={onRecordPayment} className="space-y-3 text-xs">
        <div>
          <label htmlFor="customer-payment-amount" className="font-bold block mb-1">المبلغ المحصل (ج.م) *</label>
          <input
            id="customer-payment-amount"
            type="number"
            required
            value={paymentData.amount}
            onChange={(event) => setPaymentData({ ...paymentData, amount: Number.parseFloat(event.target.value) || 0 })}
            className="ui-input w-full font-black text-sm text-[var(--cerami-success)]"
          />
        </div>

        <div>
          <label htmlFor="customer-payment-type" className="font-bold block mb-1">طريقة السداد</label>
          <select
            id="customer-payment-type"
            value={paymentData.paymentType}
            onChange={(event) => setPaymentData({ ...paymentData, paymentType: event.target.value as PaymentType })}
            className="ui-input w-full font-bold"
          >
            <option value="CASH">نقدي كاش (الخزينة)</option>
            <option value="CARD">بطاقة بنكية / فيزا</option>
            <option value="BANK_TRANSFER">تحويل بنكي / محفظة</option>
          </select>
        </div>

        {paymentData.paymentType === 'BANK_TRANSFER' && (
          <div>
            <label htmlFor="customer-payment-bank" className="font-bold block mb-1">الحساب البنكي المستلم *</label>
            <select id="customer-payment-bank" required value={paymentData.bankAccountId} onChange={(event) => setPaymentData({ ...paymentData, bankAccountId: event.target.value })} className="ui-input w-full font-bold">
              <option value="">اختر الحساب البنكي</option>
              {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.accountName} — {account.bankName}</option>)}
            </select>
            {bankAccounts.length === 0 && <p className="mt-1 text-[var(--cerami-danger)]">لا توجد حسابات بنكية متاحة بصلاحياتك.</p>}
          </div>
        )}

        <div>
          <label htmlFor="customer-payment-notes" className="font-bold block mb-1">البيان / الملاحظات</label>
          <input
            id="customer-payment-notes"
            type="text"
            value={paymentData.notes}
            onChange={(event) => setPaymentData({ ...paymentData, notes: event.target.value })}
            className="ui-input w-full"
          />
        </div>
      </form>
    </Modal>
  </>
);

export default CustomerModals;
