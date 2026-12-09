import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { supplierExtrasDomain } from '../../../services/domains/lan/routedDomains';
import { DataTable } from '../../../components/ui/DataTable';
import { Star, Plus } from 'lucide-react';
import { SupplierService } from '../../../services/domains/suppliers/SupplierService';
import type { Supplier } from '../../../types';
import type { SupplierRatingEntry } from '../../../types/purchasing/supplierDetailPage';
import { useToast } from '../../../components/ui/Toast';

export interface SupplierRatingsTabProps {
  supplier: Supplier;
  canUpdate: boolean;
  canViewFinancials: boolean;
}

const Stars: React.FC<{ value: number }> = ({ value }) => (
  <span className="flex items-center gap-0.5" title={`${value} من 5`}>
    {[1, 2, 3, 4, 5].map((n) => (
      <Star key={n} className={`h-3.5 w-3.5 ${n <= Number(value) ? 'fill-warning text-warning' : 'text-muted'}`} />
    ))}
    <span className="ms-1 font-bold text-ink">{Number(value) || 0}/5</span>
  </span>
);

export const SupplierRatingsTab: React.FC<SupplierRatingsTabProps> = ({ supplier, canUpdate, canViewFinancials }) => {
  const toast = useToast();
  const service = useMemo(() => supplierExtrasDomain.create(), []);
  const [history, setHistory] = useState<SupplierRatingEntry[]>([]);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({
    qualityRating: supplier.ratingQuality ?? 0,
    deliveryRating: supplier.ratingDelivery ?? 0,
    notes: supplier.evaluationNotes || '',
  });

  const load = useCallback(() => {
    try { setHistory(service.getSupplierRatings(supplier.id)); }
    catch (e) { console.error(e); }
  }, [service, supplier.id]);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    setForm({
      qualityRating: supplier.ratingQuality ?? 0,
      deliveryRating: supplier.ratingDelivery ?? 0,
      notes: supplier.evaluationNotes || '',
    });
  }, [supplier.ratingQuality, supplier.ratingDelivery, supplier.evaluationNotes]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await service.recordSupplierRating(supplier.id, {
        qualityRating: Number(form.qualityRating),
        deliveryRating: Number(form.deliveryRating),
        notes: form.notes,
      });
      setShowForm(false);
      load();
      toast.success('تم تسجيل تقييم المورد بنجاح');
    } catch (err: any) { toast.error(err?.message || 'تعذر تسجيل التقييم'); }
  };

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-surface rounded-2xl border border-line p-5 shadow-sm">
          <span className="text-xs font-bold text-muted">تقييم الجودة الحالي</span>
          <div className="mt-2"><Stars value={supplier.ratingQuality ?? 0} /></div>
        </div>
        <div className="bg-surface rounded-2xl border border-line p-5 shadow-sm">
          <span className="text-xs font-bold text-muted">تقييم الالتزام بمواعيد التسليم</span>
          <div className="mt-2"><Stars value={supplier.ratingDelivery ?? 0} /></div>
        </div>
      </div>

      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-sm font-extrabold text-ink">سجل التقييمات</h3>
          <p className="text-xs text-muted mt-0.5">تتبع تقييمات الجودة والالتزام بالتسليم عبر الوقت</p>
        </div>
        {canUpdate && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="flex items-center gap-2 px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold"
          >
            <Plus className="w-4 h-4" /> تسجيل تقييم
          </button>
        )}
      </div>

      {canUpdate && showForm && (
        <form onSubmit={submit} className="bg-surface rounded-xl border border-line p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
          <div>
            <label className="block text-xs font-bold text-ink mb-1">تقييم الجودة (1-5)</label>
            <input type="number" min="0" max="5" value={form.qualityRating} onChange={(e) => setForm({ ...form, qualityRating: Number(e.target.value) })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div>
            <label className="block text-xs font-bold text-ink mb-1">تقييم الالتزام بالتسليم (1-5)</label>
            <input type="number" min="0" max="5" value={form.deliveryRating} onChange={(e) => setForm({ ...form, deliveryRating: Number(e.target.value) })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-xs font-bold text-ink mb-1">ملاحظات التقييم</label>
            <textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
          </div>
          <div className="sm:col-span-2 flex justify-end gap-2">
            <button type="button" onClick={() => setShowForm(false)} className="px-4 py-2 bg-surface-sunken rounded-xl text-xs font-bold text-ink">إلغاء</button>
            <button type="submit" className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">حفظ التقييم</button>
          </div>
        </form>
      )}

      <div className="bg-surface rounded-xl border border-line overflow-hidden">
        {!canViewFinancials ? (
          <div className="text-center text-muted py-12 text-sm">سجل التقييمات متاح للمستخدمين المصرح لهم بالاطلاع المالي</div>
        ) : history.length === 0 ? (
          <div className="text-center text-muted py-12 text-sm">لا توجد تقييمات مسجلة بعد لهذا المورد</div>
        ) : (
          <DataTable
            ariaLabel="سجل تقييمات المورد"
            rows={history}
            rowKey={(r) => String(r.id)}
            tableClassName="text-sm"
            columns={[
              { key: 'date', header: 'التاريخ', render: (r) => <span className="font-mono text-xs text-muted">{r.date ? new Date(r.date).toLocaleDateString('ar-EG') : '—'}</span> },
              { key: 'quality', header: 'تقييم الجودة', render: (r) => <Stars value={r.qualityRating} /> },
              { key: 'delivery', header: 'تقييم الالتزام بالتسليم', render: (r) => <Stars value={r.deliveryRating} /> },
              { key: 'notes', header: 'الملاحظات', render: (r) => <span className="text-xs text-muted">{r.notes || '—'}</span> },
              { key: 'by', header: 'سجل بواسطة', render: (r) => <span className="text-xs text-ink-secondary">{r.recordedBy || '—'}</span> },
            ]}
          />
        )}
      </div>
    </div>
  );
};
