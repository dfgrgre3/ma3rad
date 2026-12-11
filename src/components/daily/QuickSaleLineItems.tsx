import React from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Product } from '../../types';
import { getProductUnitLabel } from '../../utils/products/productUnits';
import { ProductPicker } from '../products/ProductPicker';
import { fmt, input, label } from './DailyModalUtils';
import { round2 } from '../../services/domains/finance/financials';

export interface SaleLine {
  productId: string;
  quantityM2: string;
  unitPrice: string;
}

export interface WarehouseProductStock {
  quantityM2: number;
  reservedM2: number;
}

interface QuickSaleLineItemsProps {
  lines: SaleLine[];
  products: Product[];
  warehouseId: string;
  stockError: string;
  listsError?: string;
  labelText: (id: string, fallback: string) => string;
  stockAfterSale: (productId: string) => { available: number; remaining: number };
  onAddLine: () => void;
  onRemoveLine: (index: number) => void;
  onUpdateLine: (index: number, patch: Partial<SaleLine>) => void;
  onChooseProduct: (index: number, productId: string) => void;
}

export const QuickSaleLineItems: React.FC<QuickSaleLineItemsProps> = ({
  lines,
  products,
  warehouseId,
  stockError,
  listsError,
  labelText,
  stockAfterSale,
  onAddLine,
  onRemoveLine,
  onUpdateLine,
  onChooseProduct,
}) => (
  <div className="rounded-xl border border-line overflow-hidden">
    <div className="px-3 py-2 bg-surface-muted flex items-center justify-between">
      <span className="text-xs font-bold text-ink">{labelText('qs-items', 'الأصناف')}</span>
      <button type="button" onClick={onAddLine} className="flex items-center gap-1 text-[11px] font-bold text-primary">
        <Plus className="w-3.5 h-3.5" /> إضافة صنف
      </button>
    </div>
    <div className="divide-y divide-line-strong">
      {lines.map((line, index) => {
        const product = products.find((item) => item.id === line.productId);
        const unit = product ? getProductUnitLabel(product) : 'م²';
        const stock = product ? stockAfterSale(product.id) : null;
        const productId = `sale-product-${index}`;
        const quantityId = `sale-qty-${index}`;
        const priceId = `sale-price-${index}`;
        return (
          <div key={index} className="p-3 grid grid-cols-1 sm:grid-cols-12 gap-2 items-end">
            <div className="sm:col-span-4">
              <label htmlFor={productId} className={label}>{labelText('qs-item', 'الصنف')}</label>
              {products.length > 0 ? (
                <ProductPicker
                  id={productId}
                  value={line.productId}
                  selectedLabel={product?.name}
                  ariaLabel={`استعراض أصناف السطر ${index + 1}`}
                  onChange={(id) => onChooseProduct(index, id)}
                  disabled={Boolean(listsError)}
                />
              ) : (
                <div className="rounded-lg border border-dashed border-warning bg-warning-soft px-3 py-2 text-xs text-warning" role="status">
                  لا توجد أصناف نشطة متاحة. أضف صنفًا أو أعد تفعيله قبل تسجيل البيع.
                </div>
              )}
              {product && warehouseId && (
                <p className="mt-1 text-[11px] text-muted" aria-live="polite">
                  {stockError ? 'الرصيد غير متاح حاليًا' : (
                    <>المتاح: {fmt(stock?.available || 0)} {unit} · المتبقي بعد البيع: <span className={stock && stock.remaining < 0 ? 'font-bold text-danger' : ''}>{fmt(stock?.remaining || 0)} {unit}</span></>
                  )}
                </p>
              )}
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={quantityId} className={label}>الكمية {unit}</label>
              <input id={quantityId} type="number" min="0" step="0.01" value={line.quantityM2} onChange={(event) => onUpdateLine(index, { quantityM2: event.target.value })} className={input} disabled={products.length === 0 || Boolean(listsError)} />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor={priceId} className={label}>سعر {unit}</label>
              <input id={priceId} type="number" min="0" step="0.01" value={line.unitPrice} onChange={(event) => onUpdateLine(index, { unitPrice: event.target.value })} className={input} disabled={products.length === 0 || Boolean(listsError)} />
            </div>
            <div className="sm:col-span-1 pb-2 text-xs font-bold text-ink-secondary" aria-label={`إجمالي السطر ${index + 1}`}>
              <span className="block text-[10px] font-medium text-muted">المجموع</span>
              {fmt(round2((Number(line.quantityM2) || 0) * (Number(line.unitPrice) || 0)))}
            </div>
            <div className="sm:col-span-1 pb-1">
              <button type="button" aria-label="حذف الصنف" onClick={() => onRemoveLine(index)} className="p-2 text-danger hover:bg-danger-soft rounded-lg">
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  </div>
);

export default QuickSaleLineItems;
