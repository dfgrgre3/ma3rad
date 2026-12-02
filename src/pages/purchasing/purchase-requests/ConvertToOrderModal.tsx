import React, { useEffect, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import { OperationsService } from '../../../services/domains/operations/OperationsService';
import type { PurchaseRequest } from '../../../services/domains/purchases/PurchaseRequestService';
import type { Supplier } from '../../../types';

interface Props {
  request: PurchaseRequest;
  onClose: () => void;
  /** Called with the chosen supplier/warehouse; should throw to keep the modal open. */
  onConfirm: (input: { supplierId: string; warehouseId?: string }) => void;
}

/** Asks for the supplier (and the receiving warehouse when the request has none) before creating the PO. */
export const ConvertToOrderModal: React.FC<Props> = ({ request, onClose, onConfirm }) => {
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
    } catch (e: any) {
      setError(e?.message || 'تعذر تحميل الموردين.');
    }
  }, []);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!supplierId) { setError('اختر المورد.'); return; }
    if (!request.warehouseId && !warehouseId) { setError('اختر المخزن المستلم.'); return; }
    setSaving(true);
    try {
      onConfirm({ supplierId, warehouseId: warehouseId || undefined });
    } catch (err: any) {
      setError(err?.message || 'تعذر إنشاء أمر الشراء.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <form onSubmit={submit} className="bg-surface rounded-2xl border border-line shadow-2xl max-w-md w-full p-6 space-y-3 text-xs">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-extrabold">تحويل الطلب {request.requestNumber} إلى أمر شراء</h3>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
        </div>
        <div>
          <label className="font-bold text-ink block mb-1">المورد *</label>
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
            <option value="">— اختر المورد —</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {!request.warehouseId && (
          <div>
            <label className="font-bold text-ink block mb-1">المخزن المستلم *</label>
            <select value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
              <option value="">— اختر المخزن —</option>
              {warehouses.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
            </select>
          </div>
        )}
        <p className="text-muted">يُنشأ أمر شراء بحالة مسودة بنفس الأصناف والكميات والتكلفة التقديرية، ويمكنك تعديله قبل إرساله للمورد.</p>
        {error && <p className="text-danger font-bold">{error}</p>}
        <div className="flex justify-end gap-2 pt-3 border-t border-line">
          <button type="button" onClick={onClose} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">إلغاء</button>
          <button type="submit" disabled={saving} className="px-5 py-2 bg-success text-white font-bold rounded-xl flex items-center gap-2">
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} إنشاء أمر الشراء
          </button>
        </div>
      </form>
    </div>
  );
};
