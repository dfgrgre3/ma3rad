import React from 'react';
import { UserPlus } from 'lucide-react';
import type { Customer } from '../../../../types';
import { Field, Modal, inputCls } from './PosShared';
import { usePosActivityCopy } from '../../../../hooks/pages/sales/pos/usePosActivityCopy';

const CUSTOMER_TYPE_ORDER: Customer['customerType'][] = ['RETAIL', 'WHOLESALE', 'CONTRACTOR', 'ENGINEER'];
const CUSTOMER_TYPE_FALLBACK: Record<Customer['customerType'], string> = {
  RETAIL: 'قطاعي', WHOLESALE: 'جملة', CONTRACTOR: 'مقاول', ENGINEER: 'مهندس',
};

export const NewCustomerModal: React.FC<{
  name: string;
  phone: string;
  type: Customer['customerType'];
  creditLimit: number;
  error: string;
  onNameChange: (value: string) => void;
  onPhoneChange: (value: string) => void;
  onTypeChange: (value: Customer['customerType']) => void;
  onCreditLimitChange: (value: number) => void;
  onSave: () => void;
  onClose: () => void;
}> = ({ name, phone, type, creditLimit, error, onNameChange, onPhoneChange, onTypeChange, onCreditLimitChange, onSave, onClose }) => {
  const copy = usePosActivityCopy();
  const typeLabel = (t: Customer['customerType']) => copy.customerTypeLabels?.[t] ?? CUSTOMER_TYPE_FALLBACK[t];
  return (
  <Modal title={copy.newCustomerTitle} icon={<UserPlus className="w-5 h-5" />} onClose={onClose}>
    <div className="space-y-3">
      <Field label={copy.newCustomerNameLabel} id="new-customer-name">
        <input value={name} onChange={(e) => onNameChange(e.target.value)} placeholder={copy.newCustomerNamePlaceholder} className={inputCls} />
      </Field>
      <Field label={copy.newCustomerPhoneLabel} id="new-customer-phone">
        <input value={phone} onChange={(e) => onPhoneChange(e.target.value)} placeholder="01xxxxxxxxx" className={inputCls} />
      </Field>
      {error && <div className="rounded-lg bg-warning-soft border border-warning-border p-2 text-xs text-warning">{error}</div>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <Field label={copy.newCustomerTypeLabel} id="new-customer-type">
          <select value={type} onChange={(e) => onTypeChange(e.target.value as Customer['customerType'])} className={inputCls}>
            {CUSTOMER_TYPE_ORDER.map((t) => <option key={t} value={t}>{typeLabel(t)}</option>)}
          </select>
        </Field>
        <Field label={copy.newCustomerCreditLabel} id="new-customer-credit-limit">
          <input type="number" value={creditLimit || ''} placeholder="0" onChange={(e) => onCreditLimitChange(Number.parseFloat(e.target.value) || 0)} className={inputCls} />
        </Field>
      </div>
      <button
        onClick={onSave}
        className="w-full py-2.5 bg-success hover:bg-success text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2"
      >
        <UserPlus className="w-4 h-4" /> {copy.newCustomerSaveLabel}
      </button>
    </div>
  </Modal>
  );
};
