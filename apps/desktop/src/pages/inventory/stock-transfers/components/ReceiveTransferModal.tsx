import React from 'react';
import { PackageCheck } from 'lucide-react';
import { formatProductQuantity, getProductUnitLabel } from '../../../../utils/products/productUnits';
import { Modal } from '../../../../components/ui/Modal';
import type { ReceiveTransferModalProps } from '../../../../types/inventory/stockTransfers';
import { useProductsActivityCopy } from '../../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../../config/productsActivityCopy';

export const ReceiveTransferModal: React.FC<ReceiveTransferModalProps> = ({
  transfer,
  items,
  receiptInputs,
  onReceiptInputsChange,
  onSubmit,
  onClose,
}) => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  return (
  <Modal
    open
    onClose={onClose}
    title={tpl(pc.trfReceiveTitleTemplate, { number: transfer.transferNumber })}
    description={tpl(pc.trfReceiveDescTemplate, { from: transfer.fromWarehouseName, to: transfer.toWarehouseName })}
    icon={<PackageCheck className="h-4 w-4" />}
    size="xl"
  >
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-3">
        {items.map((item) => {
          const input = receiptInputs[item.id] || { receivedM2: 0, lostM2: 0, damagedM2: 0, notes: '' };
          return (
            <div key={item.id} className="p-3 bg-surface-muted rounded-2xl border border-line">
              <div className="flex justify-between items-center mb-2">
                <span className="font-black text-ink text-xs">{item.productName} ({item.sku})</span>
                <span className="font-mono text-xs text-muted font-bold">
                  {tpl(pc.trfShippedLabel, { value: formatProductQuantity(Number(item.shippedM2 || item.quantityM2), item) })}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div>
                  <label className="block text-[10px] font-bold text-success mb-1">{tpl(pc.trfReceivedValidLabel, { unit: getProductUnitLabel(item) })}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={input.receivedM2}
                    onChange={(e) => {
                      onReceiptInputsChange({
                        ...receiptInputs,
                        [item.id]: { ...input, receivedM2: Number.parseFloat(e.target.value) || 0 }
                      });
                    }}
                    className="w-full px-2 py-1.5 bg-surface border border-line rounded-lg text-xs font-mono font-bold text-center"
                    required
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-danger mb-1">{tpl(pc.trfLostInputLabel, { unit: getProductUnitLabel(item) })}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={input.lostM2}
                    onChange={(e) => {
                      onReceiptInputsChange({
                        ...receiptInputs,
                        [item.id]: { ...input, lostM2: Number.parseFloat(e.target.value) || 0 }
                      });
                    }}
                    className="w-full px-2 py-1.5 bg-surface border border-line rounded-lg text-xs font-mono font-bold text-center"
                  />
                </div>

                <div>
                  <label className="block text-[10px] font-bold text-warning mb-1">{tpl(pc.trfDamagedInputLabel, { unit: getProductUnitLabel(item) })}</label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={input.damagedM2}
                    onChange={(e) => {
                      onReceiptInputsChange({
                        ...receiptInputs,
                        [item.id]: { ...input, damagedM2: Number.parseFloat(e.target.value) || 0 }
                      });
                    }}
                    className="w-full px-2 py-1.5 bg-surface border border-line rounded-lg text-xs font-mono font-bold text-center"
                  />
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <div className="pt-3 border-t border-line flex gap-2 justify-end">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl border border-line text-xs font-bold text-ink-secondary hover:bg-surface-muted"
        >
          {pc.cancelLabel}
        </button>
        <button
          type="submit"
          className="px-5 py-2 rounded-xl bg-success hover:bg-success text-white text-xs font-black shadow-md shadow-success/20"
        >
          {pc.trfConfirmReceive}
        </button>
      </div>
    </form>
  </Modal>
  );
};
