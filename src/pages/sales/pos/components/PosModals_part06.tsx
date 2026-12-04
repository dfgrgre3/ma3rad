import React from 'react';
import { Lock, Printer } from 'lucide-react';
import type { CashShift } from '../../../../types';
import { CeramicMath } from '../../../../utils/products/ceramicMath';
import { Field, Modal, inputCls } from './PosShared';
import { usePosActivityCopy } from '../../../../hooks/pages/sales/pos/usePosActivityCopy';

export const CloseShiftModal: React.FC<{
  shift: CashShift;
  expectedClosingCash: number;
  actualClosingCash: number;
  notes: string;
  hideExpected?: boolean;
  onActualClosingCashChange: (value: number) => void;
  onNotesChange: (value: string) => void;
  onConfirm: () => void;
  onClose: () => void;
  onPrintZReport?: () => void;
}> = ({
  shift,
  expectedClosingCash,
  actualClosingCash,
  notes,
  hideExpected,
  onActualClosingCashChange,
  onNotesChange,
  onConfirm,
  onClose,
  onPrintZReport,
}) => {
  const copy = usePosActivityCopy();
  const cashDifference = Number((actualClosingCash - expectedClosingCash).toFixed(2));
  const cashDifferenceTone = cashDifference === 0 ? 'text-success' : cashDifference > 0 ? 'text-primary' : 'text-danger';

  return (
    <Modal title={copy.closeShiftTitle} icon={<Lock className="w-5 h-5" />} onClose={onClose}>
      <div className="space-y-4">
        <div className="rounded-2xl border border-line bg-surface-muted p-4 space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted">{copy.closeShiftNumberLabel}</span><strong>{shift.shiftNumber}</strong></div>
          <div className="flex justify-between"><span className="text-muted">{copy.closeShiftOpeningLabel}</span><strong>{CeramicMath.formatCurrency(shift.openingBalance)}</strong></div>
          <div className="flex justify-between"><span className="text-muted">{copy.closeShiftCashSalesLabel}</span><strong>{CeramicMath.formatCurrency(shift.totalSalesCash)}</strong></div>
          <div className="flex justify-between"><span className="text-muted">{copy.closeShiftCollectionsLabel}</span><strong>{CeramicMath.formatCurrency(shift.totalCustomerPayments)}</strong></div>
          <div className="flex justify-between"><span className="text-muted">{copy.closeShiftExpensesLabel}</span><strong>{CeramicMath.formatCurrency((shift.totalExpenses || 0) + (shift.totalRefunds || 0))}</strong></div>
          <div className="flex justify-between border-t border-line pt-2 text-base"><span className="font-bold">{copy.closeShiftExpectedLabel}</span><strong className="text-success">{hideExpected ? '—' : CeramicMath.formatCurrency(expectedClosingCash)}</strong></div>
        </div>
        <Field label={copy.closeShiftActualLabel} id="close-shift-actual-cash">
          <input
            type="number"
            min="0"
            step="0.01"
            value={actualClosingCash || ''}
            onChange={(e) => onActualClosingCashChange(Number.parseFloat(e.target.value) || 0)}
            placeholder="0"
            className={inputCls}
          />
        </Field>
        {!hideExpected && <div className={`rounded-xl px-3 py-2 text-sm font-bold ${cashDifferenceTone} bg-success-soft`}>{copy.closeShiftDiffLabel} {CeramicMath.formatCurrency(cashDifference)}</div>}
        <Field label={copy.closeShiftNotesLabel} id="close-shift-notes">
          <textarea rows={2} value={notes} onChange={(e) => onNotesChange(e.target.value)} placeholder={copy.closeShiftNotesPlaceholder} className={inputCls} />
        </Field>
        <button onClick={onConfirm} className="w-full py-3 bg-danger hover:bg-danger text-white font-bold rounded-xl">{copy.closeShiftConfirmLabel}</button>
        {onPrintZReport && (
          <button onClick={onPrintZReport} className="w-full py-2.5 bg-surface-sunken hover:bg-surface-sunken text-ink font-bold rounded-xl text-xs flex items-center justify-center gap-1.5">
            <Printer className="w-4 h-4" /> {copy.zReportLabel}
          </button>
        )}
      </div>
    </Modal>
  );
};
