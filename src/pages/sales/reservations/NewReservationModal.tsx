import React from 'react';
import { BookmarkPlus, X } from 'lucide-react';
import type { Product } from '../../../types';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import type { NewReservationForm, ReservationAvailability, WarehouseOption } from '../../../types/sales/reservationsPage';
import { ProductPicker } from '../../../components/products/ProductPicker';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';

interface NewReservationModalProps {
  form: NewReservationForm;
  onFormChange: (form: NewReservationForm) => void;
  products: Product[];
  warehouses: WarehouseOption[];
  availability: ReservationAvailability | null;
  onSubmit: (e: React.FormEvent) => void;
  onClose: () => void;
}

export const NewReservationModal: React.FC<NewReservationModalProps> = ({
  form,
  onFormChange,
  products,
  warehouses,
  availability,
  onSubmit,
  onClose,
}) => {
  const copy = useSalesActivityCopy();
  const c = copy.common;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-surface rounded-2xl border border-line w-full max-w-lg p-6 shadow-2xl animate-in fade-in zoom-in-95">
        <div className="flex justify-between items-center pb-4 border-b border-line ">
          <h3 className="text-lg font-black text-ink dark:text-white flex items-center gap-2">
            <BookmarkPlus className="w-5 h-5 text-primary" />
            {`حجز كمية ${c.itemsNoun} ${c.warehouseNoun}`}
          </h3>
          <button
            onClick={onClose}
            className="p-1 text-muted hover:text-ink-secondary dark:hover:text-muted rounded-lg"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={onSubmit} className="space-y-4 mt-4">
          <div>
            <label className="block text-xs font-bold text-ink mb-1">
              اختر {c.itemsNoun} *
            </label>
            <ProductPicker
              value={form.productId}
              required
              selectedLabel={products.find((product) => product.id === form.productId)?.name}
              ariaLabel={`استعراض ${c.itemsNoun} الحجز`}
              onChange={(productId) => onFormChange({ ...form, productId })}
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-ink mb-1">
              {c.warehouseNoun} *
            </label>
            <select
              required
              value={form.warehouseId}
              onChange={(e) => onFormChange({ ...form, warehouseId: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-surface border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
            >
              <option value="">-- اختر {c.warehouseNoun} --</option>
              {warehouses.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
            </select>
          </div>

          {/* Live Availability Indicator */}
          {availability && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 bg-surface-muted dark:bg-primary/50 rounded-xl text-center text-xs">
              <div>
                <span className="text-muted block">الرصيد الفعلي:</span>
                <span className="font-bold text-ink ">{formatProductQuantity(availability.onHand, products.find((product) => product.id === form.productId) || {})}</span>
              </div>
              <div>
                <span className="text-muted block">المحجوز حالياً:</span>
                <span className="font-bold text-warning">{formatProductQuantity(availability.reserved, products.find((product) => product.id === form.productId) || {})}</span>
              </div>
              <div>
                <span className="text-muted block">{`المتاح للحجز`}:</span>
                <span className="font-bold text-success">{formatProductQuantity(availability.available, products.find((product) => product.id === form.productId) || {})}</span>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink mb-1">
                {`الكمية المطلوبة (${products.find((product) => product.id === form.productId) ? getProductUnitLabel(products.find((product) => product.id === form.productId)!) : `بوحدة ${c.itemsNoun}`})`} *
              </label>
              <input
                type="number"
                step="0.01"
                required
                placeholder="0.00"
                value={form.quantityM2}
                onChange={(e) => onFormChange({ ...form, quantityM2: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-surface border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary font-bold"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-ink mb-1">
                تاريخ انتهاء الحجز
              </label>
              <input
                type="date"
                value={form.expiresAt}
                onChange={(e) => onFormChange({ ...form, expiresAt: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-surface border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-ink mb-1">
                نوع المرجع
              </label>
              <select
                value={form.referenceType}
                onChange={(e) => onFormChange({ ...form, referenceType: e.target.value as NewReservationForm['referenceType'] })}
                className="w-full px-3 py-2 text-sm bg-surface border border-line-strong rounded-xl"
              >
                <option value="MANUAL">حجز يدوي مباشر</option>
                <option value="ORDER">{`مرتبط بـ${c.orderNoun}`}</option>
                <option value="QUOTATION">{`مرتبط بـ${c.quotationNoun}`}</option>
                <option value="PROJECT">مرتبط بمشروع</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-ink mb-1">
                رقم أو كود المرجع
              </label>
              <input
                type="text"
                placeholder="مثال: ORD-1025"
                value={form.referenceId}
                onChange={(e) => onFormChange({ ...form, referenceId: e.target.value })}
                className="w-full px-3 py-2 text-sm bg-surface border border-line-strong rounded-xl"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-ink mb-1">
              ملاحظات الحجز
            </label>
            <textarea
              rows={2}
              placeholder="سبب الحجز أو اسم العميل أو الملاحظات..."
              value={form.notes}
              onChange={(e) => onFormChange({ ...form, notes: e.target.value })}
              className="w-full px-3 py-2 text-sm bg-surface border border-line-strong rounded-xl focus:outline-none focus:ring-2 focus:ring-primary"
            />
          </div>

          <div className="flex gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="flex-1 py-2.5 text-xs font-bold text-ink-secondary bg-surface-sunken hover:bg-surface-sunken dark:hover:bg-primary rounded-xl transition"
            >
              {c.cancelLabel}
            </button>
            <button
              type="submit"
              className="flex-1 py-2.5 text-xs font-bold text-white bg-primary hover:bg-primary rounded-xl shadow transition flex items-center justify-center gap-1.5"
            >
              <BookmarkPlus className="w-4 h-4" />
              تأكيد حجز الكمية
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
