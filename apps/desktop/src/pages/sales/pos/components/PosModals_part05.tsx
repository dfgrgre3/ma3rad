import React from 'react';
import { Unlock } from 'lucide-react';
import type { CashRegister } from '../../../../types';
import { Field, Modal, inputCls } from './PosShared';
import { usePosActivityCopy } from '../../../../hooks/pages/sales/pos/usePosActivityCopy';

export const OpenShiftModal: React.FC<{
  registers: CashRegister[];
  registerId: string;
  openingBalance: number;
  onRegisterChange: (registerId: string) => void;
  onOpeningBalanceChange: (value: number) => void;
  onConfirm: () => void;
  onClose: () => void;
}> = ({ registers, registerId, openingBalance, onRegisterChange, onOpeningBalanceChange, onConfirm, onClose }) => {
  const copy = usePosActivityCopy();
  return (
  <Modal title={copy.openShiftTitle} icon={<Unlock className="w-5 h-5" />} onClose={onClose}>
    <div className="space-y-3">
      <Field label={copy.openShiftRegisterLabel} id="open-shift-register">
        <select value={registerId} onChange={(e) => onRegisterChange(e.target.value)} className={inputCls}>
          {registers.length === 0 ? (
            <option value="">{copy.openShiftNoRegisters}</option>
          ) : (
            registers.map((r) => (
              <option key={r.id} value={r.id}>{r.name}{r.branchName ? ` — ${r.branchName}` : ''}
              </option>
            ))
          )}
        </select>
      </Field>
      <Field label={copy.openShiftBalanceLabel} id="open-shift-opening-balance">
        <input type="number" value={openingBalance || ''} placeholder="0" onChange={(e) => onOpeningBalanceChange(Number.parseFloat(e.target.value) || 0)} className={inputCls} />
      </Field>
      <button
        onClick={onConfirm}
        disabled={!registerId || registers.length === 0}
        className="w-full py-2.5 bg-success hover:bg-success text-white font-bold rounded-xl text-sm flex items-center justify-center gap-2"
      >
        <Unlock className="w-4 h-4" /> {copy.openShiftConfirmLabel}
      </button>
    </div>
  </Modal>
  );
};
