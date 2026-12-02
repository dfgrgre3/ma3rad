import React from 'react';
import { ArrowLeftRight, Plus, X } from 'lucide-react';
import { getProductUnitLabel } from '../../../../utils/products/productUnits';
import { ProductPicker } from '../../../../components/products/ProductPicker';
import { Modal } from '../../../../components/ui/Modal';
import { resolveQuantityStep } from './helpers';
import type { CreateTransferModalProps } from '../../../../types/inventory/stockTransfers';

const inputClass = 'w-full px-3 py-2 bg-surface-muted border border-line rounded-xl text-xs font-bold focus:outline-none focus:ring-2 focus:ring-primary';

export const CreateTransferModal: React.FC<CreateTransferModalProps> = ({
  warehouses,
  allProducts,
  fromWhId,
  toWhId,
  onFromWhChange,
  onToWhChange,
  transferDate,
  onTransferDateChange,
  onSaveDraft,
  requestNotes,
  onRequestNotesChange,
  requestItems,
  onRequestItemsChange,
  onAddItemRow,
  onRemoveItemRow,
  onSubmit,
  onClose,
}) => (
  <Modal
    open
    onClose={onClose}
    title="طلب تحويل مخزني جديد"
    description="إنشاء طلب تحويل بين المخازن بانتظار الاعتماد"
    icon={<ArrowLeftRight className="h-4 w-4" />}
    size="lg"
  >
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label htmlFor="transfer-from-warehouse" className="block text-xs font-bold text-ink-secondary mb-1">من مخزن (المصدر)</label>
          <select
            id="transfer-from-warehouse"
            value={fromWhId}
            onChange={(e) => onFromWhChange(e.target.value)}
            className={inputClass}
            required
          >
            {warehouses.map(w => (
              <option key={w.id} value={w.id}>{w.name}{w.siteName ? ` — ${w.siteName}` : ''}</option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="transfer-to-warehouse" className="block text-xs font-bold text-ink-secondary mb-1">إلى مخزن (الوجهة)</label>
          <select
            id="transfer-to-warehouse"
            value={toWhId}
            onChange={(e) => onToWhChange(e.target.value)}
            className={inputClass}
            required
          >
            {warehouses.map(w => (
              <option key={w.id} value={w.id}>{w.name}{w.siteName ? ` — ${w.siteName}` : ''}</option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label htmlFor="transfer-date" className="block text-xs font-bold text-ink-secondary mb-1">تاريخ التحويل</label>
        <input
          id="transfer-date"
          type="date"
          value={transferDate}
          onChange={(e) => onTransferDateChange(e.target.value)}
          className={inputClass}
          required
        />
      </div>

      <div>
        <div className="flex items-center justify-between mb-2">
          <span className="text-xs font-bold text-ink">الأصناف المراد تحويلها</span>
          <button
            type="button"
            onClick={onAddItemRow}
            className="text-xs text-primary font-bold hover:underline flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" /> إضافة صنف
          </button>
        </div>

        <div className="space-y-2 max-h-56 overflow-y-auto border border-line rounded-xl p-3 bg-surface-muted/50">
          {requestItems.map((item, idx) => (
            <div key={idx} className="flex items-center gap-2 bg-surface p-2.5 rounded-xl border border-line">
              <label htmlFor={`transfer-product-${idx}`} className="sr-only">الصنف {idx + 1}</label>
              <ProductPicker
                id={`transfer-product-${idx}`}
                value={item.productId}
                selectedLabel={allProducts.find((product) => product.id === item.productId)?.name}
                ariaLabel={`استعراض أصناف التحويل للسطر ${idx + 1}`}
                onChange={(productId) => {
                  const next = [...requestItems];
                  next[idx].productId = productId;
                  onRequestItemsChange(next);
                }}
                className="flex-1"
              />

              <label htmlFor={`transfer-quantity-${idx}`} className="sr-only">الكمية {idx + 1}</label>
              <input
                id={`transfer-quantity-${idx}`}
                type="number"
                min="0.1"
                step={resolveQuantityStep(allProducts.find((entry) => entry.id === item.productId))}
                placeholder={`الكمية ${getProductUnitLabel(allProducts.find((entry) => entry.id === item.productId) || { productType: 'CERAMIC' })}`}
                value={item.quantityM2}
                onChange={(e) => {
                  const next = [...requestItems];
                  next[idx].quantityM2 = Number.parseFloat(e.target.value) || 0;
                  onRequestItemsChange(next);
                }}
                className="w-24 px-2 py-1.5 bg-surface-muted border border-line rounded-lg text-xs font-mono font-bold text-center"
                required
              />

              {requestItems.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveItemRow(idx)}
                  aria-label={`حذف الصنف ${idx + 1}`}
                  className="p-1 rounded text-danger hover:bg-danger-soft"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      <div>
        <label htmlFor="transfer-notes" className="block text-xs font-bold text-ink-secondary mb-1">ملاحظات التحويل</label>
        <textarea
          id="transfer-notes"
          rows={2}
          value={requestNotes}
          onChange={(e) => onRequestNotesChange(e.target.value)}
          placeholder="سبب التحويل أو بيانات السائق..."
          className={inputClass}
        />
      </div>

      <div className="pt-3 border-t border-line flex gap-2 justify-end">
        <button
          type="button"
          onClick={onClose}
          className="px-4 py-2 rounded-xl border border-line text-xs font-bold text-ink-secondary hover:bg-surface-muted"
        >
          إلغاء
        </button>
        <button
          type="button"
          onClick={onSaveDraft}
          className="px-4 py-2 rounded-xl border border-line text-xs font-bold text-ink-secondary hover:bg-surface-muted"
        >
          حفظ كمسودة
        </button>
        <button
          type="submit"
          className="px-5 py-2 rounded-xl bg-primary hover:bg-primary text-white text-xs font-black shadow-md shadow-primary/20"
        >
          إرسال الطلب للاعتماد
        </button>
      </div>
    </form>
  </Modal>
);
