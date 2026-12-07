import React from 'react';
import { Receipt, AlertTriangle, Loader2 } from 'lucide-react';
import { Order } from '../../../services/domains/sales/OrderService';
import { PaymentType } from '../../../types';
import { Modal } from './ui';
import { fmt } from '../../../types/sales/ordersPage';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';

interface ConvertInvoiceModalProps {
  target: Order;
  paymentType: PaymentType;
  setPaymentType: (value: PaymentType) => void;
  paid: string;
  setPaid: (value: string) => void;
  notes: string;
  setNotes: (value: string) => void;
  saving: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}

export const ConvertInvoiceModal: React.FC<ConvertInvoiceModalProps> = ({
  target: convertTarget, paymentType: convertPaymentType, setPaymentType: setConvertPaymentType,
  paid: convertPaid, setPaid: setConvertPaid, notes: convertNotes, setNotes: setConvertNotes,
  saving, onClose, onSubmit,
}) => {
  const ord = useSalesActivityCopy().orders;
  const c = useSalesActivityCopy().common;
  return (
  <Modal onClose={onClose}>
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="flex items-center gap-2 text-success"><Receipt className="w-5 h-5" /><h3 className="text-base font-black">{salesTpl(ord.convertTitleTemplate, { number: convertTarget.orderNumber })}</h3></div>
      <div className="bg-surface-muted border border-line rounded-xl p-3 text-xs flex items-center justify-between">
        <span className="text-muted">{ord.convertOrderValue}</span><span className="font-black text-success">{fmt(convertTarget.totalAmount)}</span>
      </div>
      <div className="rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-warning">
        {ord.convertDepositTemplate.split('{amount}')[0]}<strong>{fmt(convertTarget.paidAmount)}</strong>{ord.convertDepositTemplate.split('{amount}')[1]}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-bold text-ink mb-1">{ord.convertPayLabel}</label>
          <select value={convertPaymentType} onChange={(e) => setConvertPaymentType(e.target.value as PaymentType)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold">
            <option value="CREDIT">{ord.payCreditFull}</option>
            <option value="CASH">{ord.payCashFull}</option>
            <option value="CARD">{ord.payCard}</option>
            <option value="BANK_TRANSFER">{ord.payBank}</option>
          </select>
        </div>
        <div>
          <label className="block text-xs font-bold text-ink mb-1">{ord.convertNewPaymentLabel}</label>
          <input type="number" min={0} step="0.01" value={convertPaid} onChange={(e) => setConvertPaid(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-mono" />
        </div>
      </div>
      <div>
        <label className="block text-xs font-bold text-ink mb-1">{ord.convertNotesLabel}</label>
        <input value={convertNotes} onChange={(e) => setConvertNotes(e.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs" placeholder={ord.convertNotesPlaceholder} />
      </div>
      <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning flex items-start gap-2"><AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> {ord.convertWarning}</div>
      <div className="flex justify-end gap-2 pt-2">
        <button type="button" onClick={onClose} className="px-4 py-2 bg-surface-sunken text-ink rounded-xl text-xs font-bold">{c.cancelLabel}</button>
        <button type="submit" disabled={saving} className="px-4 py-2 bg-success hover:bg-success text-white rounded-xl text-xs font-bold flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {ord.convertSubmitLabel}</button>
      </div>
    </form>
  </Modal>
  );
};
