import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { PurchaseRequestService } from '../../../services/domains/purchases/PurchaseRequestService';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { OperationsService } from '../../../services/domains/operations/OperationsService';
import type { PurchaseRequest } from '../../../services/domains/purchases/PurchaseRequestService';
import type { Supplier } from '../../../types';
import { usePurchasingActivityCopy, purchasingTpl } from '../../../config/purchasingActivityCopy';

interface Props {
  request: PurchaseRequest;
  onClose: () => void;
  /** Called with the chosen supplier/warehouse; should throw to keep the modal open. */
  onConfirm: (input: { supplierId: string; warehouseId?: string }) => void;
}

/** Asks for the supplier (and the receiving warehouse when the request has none) before creating the PO. */
export const ConvertToOrderModal: React.FC<Props> = ({ request, onClose, onConfirm }) => {
  const p = usePurchasingActivityCopy();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [warehouses, setWarehouses] = useState<Array<{ id: string; name: string }>>([]);
  const [supplierId, setSupplierId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    try {
      setSuppliers(new SupplierService().getAllSuppliers());
      setWarehouses(new OperationsService().getWarehouses().map((w) => ({ id: w.id, name: w.name })));
      // Preselect the supplier most often suggested on the request lines (restaurant auto-requests).
      try {
        const tally = new Map<string, number>();
        for (const it of new PurchaseRequestService().getItems(request.id)) {
          if (it.suggested_supplier_id) tally.set(it.suggested_supplier_id, (tally.get(it.suggested_supplier_id) ?? 0) + 1);
        }
        const top = [...tally.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
        if (top) setSupplierId(top);
      } catch { /* suggestion is optional */ }
    } catch (e: any) {
      setError(e?.message || p.convErrorLoad);
    }
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) { setError(p.convErrorPickSupplier); return; }
    if (!request.warehouseId && !warehouseId) { setError(p.convErrorPickWarehouse); return; }
    setSaving(true);
    try {
      onConfirm({ supplierId, warehouseId: warehouseId || undefined });
    } catch (err: any) {
      setError(err?.message || p.convErrorCreate);
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <form onSubmit={submit} className="bg-surface rounded-2xl border border-line shadow-2xl max-w-md w-full p-6 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold">{purchasingTpl(p.convTitleTemplate, { number: request.requestNumber })}</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
        </div>
        <div>
          <label className="font-bold text-ink block mb-1">{p.convSupplierLabel}</label>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
            <option value="">{p.convSupplierNone}</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {!request.warehouseId && (
          <div>
            <label className="font-bold text-ink block mb-1">{p.convWarehouseLabel}</label>
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
              <option value="">{p.convWarehouseNone}</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
        )}
        <p className="text-muted">{p.convDesc}</p>
        {error && <p className="text-danger font-bold">{error}</p>}
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <button type="button" onClick={onClose} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">{p.convCancelLabel}</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-success text-white font-bold rounded-xl flex items-center gap-2">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {p.convSubmitLabel}
          </button>
        </div>
      </form>
    </div>
  );
};
