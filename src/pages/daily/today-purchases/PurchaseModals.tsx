import React from 'react';
import {
  PaymentModal, QuickPurchaseModal, VoidModal, type PaymentTarget,
} from '../../../components/daily/DailyModals';
import type { PurchaseVoidTarget } from '../../../types/dashboard/todayPurchases';

export interface PurchaseModalsProps {
  quickOpen: boolean;
  onCloseQuickOpen: () => void;
  paymentTarget: PaymentTarget | null;
  onClosePayment: () => void;
  voidTarget: PurchaseVoidTarget | null;
  onCloseVoid: () => void;
  onSaved: () => void;
}

export const PurchaseModals: React.FC<PurchaseModalsProps> = ({
  quickOpen, onCloseQuickOpen,
  paymentTarget, onClosePayment,
  voidTarget, onCloseVoid, onSaved,
}) => (
  <>
    {quickOpen && <QuickPurchaseModal onClose={onCloseQuickOpen} onSaved={onSaved} />}
    {paymentTarget && <PaymentModal target={paymentTarget} onClose={onClosePayment} onSaved={onSaved} />}
    {voidTarget && <VoidModal target={voidTarget} onClose={onCloseVoid} onDeleted={onSaved} />}
  </>
);
