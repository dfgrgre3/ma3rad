import React from 'react';
import { X, Save, Loader2 } from 'lucide-react';
import { Product } from '../../../types';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { ProductEditForm } from '../../../types/products/productDetailPage';
import { useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { ITEM_CLASSES, INVENTORY_VALUATION_METHODS } from '../../../components/products/ProductsView/itemsMasterConstants';
import type { ItemClass, InventoryValuationMethod } from '../../../types';

interface ProductEditModalProps {
  product: Product;
  form: ProductEditForm;
  saving: boolean;
  canUpdatePricing: boolean;
  onChange: React.Dispatch<React.SetStateAction<ProductEditForm | null>>;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const ProductEditModal: React.FC<ProductEditModalProps> = ({ product, form, saving, canUpdatePricing, onChange, onSubmit, onClose }) => {
  const productSingularLabel = useBusinessTerm('entities.products.singular');

  return (
    <div className="fixed inset-0 bg-primary/40 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-surface rounded-2xl border border-line shadow-2xl max-w-lg w-full p-6 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-base font-extrabold text-ink">تعديل {productSingularLabel}</h3>
          <button onClick={onClose} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
        </div>
        <form onSubmit={onSubmit} className="space-y-3 text-xs">
          <div><label className="font-bold text-ink block mb-1">اسم {productSingularLabel} *</label><input required value={form.name} onChange={(e) => onChange({ ...form, name: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-semibold" /></div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <div><label className="font-bold text-ink block mb-1">المقاس</label><input value={form.size} onChange={(e) => onChange({ ...form, size: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" /></div>
            <div><label className="font-bold text-ink block mb-1">اللون</label><input value={form.color} onChange={(e) => onChange({ ...form, color: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" /></div>
            <div><label className="font-bold text-ink block mb-1">التشطيب</label><input value={form.finish} onChange={(e) => onChange({ ...form, finish: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" /></div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {product.productType !== 'GENERAL' && <>
              <div><label className="font-bold text-ink block mb-1">عدد القطع / كرتونة</label><input type="number" min={1} step="1" value={form.piecesPerBox} onChange={(e) => onChange({ ...form, piecesPerBox: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              <div><label className="font-bold text-ink block mb-1">م² / كرتونة</label><input type="number" min={0} step="0.001" value={form.metersPerBox} onChange={(e) => onChange({ ...form, metersPerBox: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
            </>}
            {canUpdatePricing && <>
              <div><label className="font-bold text-ink block mb-1">سعر التكلفة</label><input type="number" min={0} step="0.01" value={form.costPrice} onChange={(e) => onChange({ ...form, costPrice: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              <div><label className="font-bold text-ink block mb-1">سعر البيع ({getProductUnitLabel(product)})</label><input type="number" min={0} step="0.01" value={form.sellingPriceM2} onChange={(e) => onChange({ ...form, sellingPriceM2: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
            </>}
            {canUpdatePricing && product.productType !== 'GENERAL' && <>
              <div><label className="font-bold text-ink block mb-1">سعر البيع (كرتونة)</label><input type="number" min={0} step="0.01" value={form.sellingPriceBox} onChange={(e) => onChange({ ...form, sellingPriceBox: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              <div><label className="font-bold text-ink block mb-1">سعر الجملة (م²)</label><input type="number" min={0} step="0.01" value={form.wholesalePriceM2} onChange={(e) => onChange({ ...form, wholesalePriceM2: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              <div><label className="font-bold text-ink block mb-1">أقل سعر بيع (م²)</label><input type="number" min={0} step="0.01" value={form.minSellingPriceM2} onChange={(e) => onChange({ ...form, minSellingPriceM2: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
            </>}
            <div><label className="font-bold text-ink block mb-1">حد الطلب الأدنى</label><input type="number" min={0} step="0.01" value={form.minStockLevel} onChange={(e) => onChange({ ...form, minStockLevel: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
            <div><label className="font-bold text-ink block mb-1">أقصى مخزون</label><input type="number" min={0} step="0.01" value={form.maxStockLevel} onChange={(e) => onChange({ ...form, maxStockLevel: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
          </div>
          <label className="flex items-center gap-2 text-ink font-bold bg-surface-muted border border-line rounded-xl px-3 py-2 cursor-pointer">
            <input type="checkbox" checked={form.isActive} onChange={(e) => onChange({ ...form, isActive: e.target.checked })} className="w-4 h-4 accent-primary" /> {productSingularLabel} نشط
          </label>
          <label className="flex items-center gap-2 text-ink font-bold bg-surface-muted border border-line rounded-xl px-3 py-2 cursor-pointer">
            <input type="checkbox" checked={form.trackSerials} onChange={(e) => onChange({ ...form, trackSerials: e.target.checked })} className="w-4 h-4 accent-primary" />
            تتبع بالأرقام التسلسلية / IMEI — يجب تحديد رقم تسلسلي لكل وحدة عند البيع
          </label>

          <div className="pt-3 border-t border-line space-y-2">
            <div className="text-xs font-extrabold text-primary">بيانات الصنف المتكاملة (Items Master)</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><label className="font-bold text-ink block mb-1">الاسم الإنجليزي</label><input dir="ltr" value={form.nameEn} onChange={(e) => onChange({ ...form, nameEn: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" /></div>
              <div><label className="font-bold text-ink block mb-1">نوع الصنف</label><select value={form.itemClass} onChange={(e) => onChange({ ...form, itemClass: e.target.value as ItemClass | '' })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold"><option value="">— اختر —</option>{ITEM_CLASSES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}</select></div>
              <div><label className="font-bold text-ink block mb-1">نقطة إعادة الطلب</label><input type="number" min={0} step="0.01" value={form.reorderPoint} onChange={(e) => onChange({ ...form, reorderPoint: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              <div><label className="font-bold text-ink block mb-1">مدة التوريد (يوم)</label><input type="number" min={0} step="1" value={form.leadTimeDays} onChange={(e) => onChange({ ...form, leadTimeDays: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
              <div><label className="font-bold text-ink block mb-1">طريقة تقييم المخزون</label><select value={form.valuationMethod} onChange={(e) => onChange({ ...form, valuationMethod: e.target.value as InventoryValuationMethod })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">{INVENTORY_VALUATION_METHODS.map((m) => <option key={m.value} value={m.value}>{m.label}</option>)}</select></div>
              <div><label className="font-bold text-ink block mb-1">تاريخ الصلاحية</label><input type="date" value={form.expiryDate} onChange={(e) => onChange({ ...form, expiryDate: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line" /></div>
              <div><label className="font-bold text-ink block mb-1">مدة التخزين (يوم)</label><input type="number" min={0} step="1" value={form.storageDurationDays} onChange={(e) => onChange({ ...form, storageDurationDays: e.target.value })} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-mono" /></div>
            </div>
            <label className="flex items-center gap-2 text-ink font-bold bg-warning-soft border border-warning-border rounded-xl px-3 py-2 cursor-pointer">
              <input type="checkbox" checked={form.trackLot} onChange={(e) => onChange({ ...form, trackLot: e.target.checked })} className="w-4 h-4 accent-primary" /> يحتاج رقم تشغيلة (Lot)
            </label>
          </div>
          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button type="button" onClick={onClose} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">إلغاء</button>
            <button type="submit" disabled={saving} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl flex items-center gap-2">{saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} حفظ</button>
          </div>
        </form>
      </div>
    </div>
  );
};
