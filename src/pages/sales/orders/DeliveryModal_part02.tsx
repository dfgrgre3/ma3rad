import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { X, PackageCheck, Loader2 } from 'lucide-react';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { Modal } from './ui';
import { summarizeOrderQuantity } from './helpers';
import type { DeliveryModalProps } from './DeliveryModal_part01';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';

export const DeliveryModal: React.FC<DeliveryModalProps> = ({
  target: deliveryTarget, lines: deliveryLines, setLines: setDeliveryLines,
  note: deliveryNote, setNote: setDeliveryNote, saving, batchSummaryItems: detailItems,
  onClose, onSubmit,
}) => {
  const ord = useSalesActivityCopy().orders;
  const c = useSalesActivityCopy().common;
  return (
  <Modal onClose={onClose} wide>
    <form onSubmit={onSubmit} className="space-y-3 text-xs">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-black text-ink flex items-center gap-2">
          <PackageCheck className="w-5 h-5 text-primary" /> {salesTpl(ord.deliveryTitleTemplate, { number: deliveryTarget.orderNumber })}
        </h3>
        <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
      </div>
      <div className="bg-accent-soft border border-accent-border rounded-xl p-3 text-[11px] text-primary">
        {ord.deliveryHint}
      </div>
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
        ariaLabel={ord.deliveryItemsAria}
        rows={deliveryTarget.items || []}
        rowKey={(item: any) => String(item.id)}
        dense
        minWidth={620}
        tableClassName="text-[11px]"
        rowClassName={(item: any) => Number(item.deliveredM2 || 0) >= Number(item.quantityM2) ? 'opacity-50' : ''}
        columns={[
          {
            key: 'product', header: ord.colProduct,
            render: (item: any) => (
              <span className="font-bold text-ink">
                {item.productName}
                <div className="text-[9px] font-normal text-muted">{item.size} • {item.grade}</div>
              </span>
            ),
          },
          { key: 'req', header: ord.deliveryColRequired, render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
          { key: 'delivered', header: ord.deliveryColDeliveredBefore, render: (item: any) => <span className="font-mono text-success">{Number(item.deliveredM2 || 0).toFixed(2)}</span> },
          {
            key: 'remaining', header: ord.deliveryColRemaining,
            render: (item: any) => {
              const remaining = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
              return <span className="font-mono text-warning">{remaining.toFixed(2)}</span>;
            },
          },
          {
            key: 'now', header: ord.deliveryColNow, width: 128,
            render: (item: any) => {
              const delivered = Number(item.deliveredM2 || 0);
              const remaining = Math.max(0, Number(item.quantityM2) - delivered);
              return (
                <input
                  type="number" min={0} max={remaining} step="0.01" disabled={remaining <= 0}
                  value={deliveryLines[item.id] ?? ''}
                  onChange={(e) => setDeliveryLines((prev) => ({
                    ...prev,
                    [item.id]: Math.min(remaining, Number(e.target.value) || 0),
                  }))}
                  className="w-full rounded-lg border border-line bg-surface-muted px-2 py-1.5 font-mono disabled:bg-surface-sunken"
                />
              );
            },
          },
        ]}
      />
      </div>
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => {
            const all: Record<string, number> = {};
            (deliveryTarget.items || []).forEach((item) => {
              all[item.id] = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
            });
            setDeliveryLines(all);
          }}
          className="text-[11px] font-bold text-primary hover:text-primary"
        >
          {ord.deliveryDeliverAll}
        </button>
        <span className="text-[11px] font-bold text-muted">
          {ord.deliveryBatchTotal}: {summarizeOrderQuantity(
            (detailItems || []).map((item) => ({ ...item, deliveredM2: Number(deliveryLines[item.id]) || 0 })),
            'deliveredM2'
          )}
        </span>
      </div>
      <div>
        <label className="font-bold text-ink block mb-1">{ord.deliveryNotesLabel}</label>
        <input value={deliveryNote} onChange={(e) => setDeliveryNote(e.target.value)} placeholder={ord.deliveryNotesPlaceholder} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" />
      </div>
      <div className="flex justify-end gap-2 pt-3 border-t border-line">
        <button type="button" onClick={onClose} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">{c.cancelLabel}</button>
        <button type="submit" disabled={saving} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl flex items-center gap-2">
          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {ord.deliverySaveLabel}
        </button>
      </div>
    </form>
  </Modal>
  );
};
