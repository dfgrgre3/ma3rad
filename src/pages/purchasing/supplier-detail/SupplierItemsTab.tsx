import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { supplierExtrasDomain } from '../../../services/domains/lan/routedDomains';
import { DataTable } from '../../../components/ui/DataTable';
import { Package, Plus, Trash2 } from 'lucide-react';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import type { SupplierItemRow } from '../../../types/purchasing/supplierDetailPage';
import { CeramicMath } from '../../../utils/products/ceramicMath';
import { useToast } from '../../../components/ui/Toast';

export interface SupplierItemsTabProps {
  supplierId: string;
  canUpdate: boolean;
}

export const SupplierItemsTab: React.FC<SupplierItemsTabProps> = ({ supplierId, canUpdate }) => {
  const toast = useToast();
  const service = useMemo(() => supplierExtrasDomain.create(), []);
  const [rows, setRows] = useState<SupplierItemRow[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ itemName: '', unit: '', supplyPrice: 0, leadTimeDays: 0, notes: '' });

  const load = useCallback(() => {
    try { setRows(service.getSupplierItems(supplierId)); }
    catch (e) { console.error(e); }
  }, [service, supplierId]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.itemName.trim()) return;
    try {
      await service.addSupplierItem({
        supplierId,
        itemName: form.itemName.trim(),
        unit: form.unit || undefined,
        supplyPrice: Number(form.supplyPrice) || 0,
        leadTimeDays: Number(form.leadTimeDays) || undefined,
        notes: form.notes || undefined,
      });
      setForm({ itemName: '', unit: '', supplyPrice: 0, leadTimeDays: 0, notes: '' });
      setShowForm(false);
      load();
      toast.success('تمت إضافة الصنف للمورد');
    } catch (err: any) { toast.error(err?.message || 'تعذر إضافة الصنف'); }
  };

  const remove = async (id: string) => {
    if (!confirm('حذف هذا الصنف من قائمة المورد؟')) return;
    try { await service.deleteSupplierItem(id); load(); toast.success('تم حذف الصنف'); }
    catch (err: any) { toast.error(err?.message || 'تعذر حذف الصنف'); }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-extrabold text-ink">الأصناف التي يوردها المورد</h3>
          <p className="text-xs text-muted mt-0.5">أسعار التوريد المتفق عليها ومدد التوريد لكل صنف</p>
        </div>
        {canUpdate && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> إضافة صنف
          </button>
        )}
      </div>

      {canUpdate && showForm && (
        <form onSubmit={add} className="bg-surface rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
          <div className="sm:col-span-2 lg:col-span-2">
            <label className="block text-xs font-bold text-ink mb-1">اسم الصنف *</label>
            <input value={form.itemName} onChange={(e) => setForm({ ...form, itemName: e.target.value })} required placeholder="مثال: بورسلين 60x60" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div>
            <label className="block text-xs font-bold text-ink mb-1">الوحدة</label>
            <input value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })} placeholder="م2 / قطعة" className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div>
            <label className="block text-xs font-bold text-ink mb-1">سعر التوريد (ج.م)</label>
            <input type="number" min="0" step="0.01" value={form.supplyPrice} onChange={(e) => setForm({ ...form, supplyPrice: Number(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div>
            <label className="block text-xs font-bold text-ink mb-1">مدة التوريد (أيام)</label>
            <input type="number" min="0" value={form.leadTimeDays} onChange={(e) => setForm({ ...form, leadTimeDays: Number(e.target.value) || 0 })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div className="sm:col-span-2 lg:col-span-5">
            <label className="block text-xs font-bold text-ink mb-1">ملاحظات</label>
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div className="sm:col-span-2 lg:col-span-5 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 bg-surface-sunken rounded-xl text-xs font-bold text-ink">إلغاء</button>
            <button type="submit" className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">حفظ الصنف</button>
          </div>
        </form>
      )}

      <div className="bg-surface rounded-xl border border-line overflow-hidden">
        {rows.length === 0 ? (
          <div className="text-center text-muted py-12 text-sm">لا توجد أصناف مسجلة لهذا المورد</div>
        ) : (
          <DataTable
            ariaLabel="الأصناف التي يوردها المورد"
            rows={rows}
            rowKey={(r) => String(r.id)}
            tableClassName="text-sm"
            columns={[
              { key: 'name', header: 'الصنف', render: (r) => <span className="flex items-center gap-2 font-bold text-ink"><Package className="h-4 w-4 text-primary" /> {r.item_name}</span> },
              { key: 'unit', header: 'الوحدة', render: (r) => <span className="text-ink-secondary">{r.unit || '—'}</span> },
              { key: 'price', header: 'سعر التوريد', render: (r) => <span className="font-black text-warning">{CeramicMath.formatCurrency(r.supply_price)}</span> },
              { key: 'lead', header: 'مدة التوريد', render: (r) => <span className="font-bold text-ink">{r.lead_time_days ? `${r.lead_time_days} يوم` : '—'}</span> },
              { key: 'notes', header: 'ملاحظات', render: (r) => <span className="text-xs text-muted">{r.notes || '—'}</span> },
              ...(canUpdate ? [{ key: 'del', header: 'حذف', render: (r: any) => <button onClick={() => remove(r.id)} className="rounded-lg p-1.5 text-muted hover:bg-danger-soft hover:text-danger"><Trash2 className="h-4 w-4" /></button> }] : []),
            ]}
          />
        )}
      </div>
    </div>
  );
};
