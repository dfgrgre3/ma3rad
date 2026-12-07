import React from 'react';
import { Product } from '../../../types';
import { getProductUnitLabel } from '../../../utils/products/productUnits';
import { SURFACE_LABELS } from './constants';
import { money } from './format';
import { ITEM_CLASS_LABELS, VALUATION_METHOD_LABELS } from '../../../components/products/ProductsView/itemsMasterConstants';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';

interface OverviewTabProps {
  product: Product;
  margin: number | null;
  canViewCosts: boolean;
  canViewPricing: boolean;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({ product, margin, canViewCosts, canViewPricing }) => {
  const pc = useProductsActivityCopy();
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
      <div className="bg-surface rounded-xl border border-line p-5">
        <h3 className="text-sm font-bold text-ink mb-4">{pc.overviewBasicTitle}</h3>
        <dl className="space-y-3">
          {[
            { label: 'المقاس', value: product.size },
            { label: 'السمكة', value: product.thickness ? `${product.thickness} سم` : '' },
            { label: 'اللون', value: product.color },
            { label: 'التشطيب', value: product.finish },
            { label: 'مكان الاستخدام', value: SURFACE_LABELS[product.surfaceLocation || ''] || product.surfaceLocation },
            ...(product.productType === 'GENERAL'
              ? [{ label: 'وحدة الصنف', value: getProductUnitLabel(product) }]
              : [{ label: 'عدد القطع بالكرتونة', value: product.piecesPerBox }, { label: 'م²/كرتونة', value: product.metersPerBox }]),
            { label: 'وزن الكرتونة', value: product.weightPerBox ? `${product.weightPerBox} كجم` : '' },
          ].filter((r) => r.value).map((row) => (
            <div key={row.label} className="flex items-center justify-between py-1.5 border-b border-line last:border-0">
              <dt className="text-xs text-muted">{row.label}</dt>
              <dd className="text-sm font-semibold text-ink">{String(row.value)}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="bg-surface rounded-xl border border-line p-5">
        <h3 className="text-sm font-bold text-ink mb-4">{pc.overviewItemsTitle}</h3>
        <dl className="space-y-3">
          {[
            { label: 'كود الصنف (SKU)', value: product.sku },
            { label: 'الاسم الإنجليزي', value: product.nameEn },
            { label: 'نوع الصنف', value: product.itemClass ? ITEM_CLASS_LABELS[product.itemClass] : '' },
            { label: 'رمز QR', value: product.qrCode },
            { label: 'طريقة تقييم المخزون', value: product.valuationMethod ? VALUATION_METHOD_LABELS[product.valuationMethod] : '' },
            { label: 'نقطة إعادة الطلب', value: product.reorderPoint },
            { label: 'مدة التوريد (يوم)', value: product.leadTimeDays },
            { label: 'يحتاج تشغيلة (Lot)', value: product.trackLot ? 'نعم' : '' },
            { label: 'يحتاج رقم تسلسلي', value: product.trackSerials ? 'نعم' : '' },
            { label: 'تاريخ الصلاحية', value: product.expiryDate },
            { label: 'مدة التخزين (يوم)', value: product.storageDurationDays },
            { label: 'وحدات بديلة', value: product.altUnits?.length ? product.altUnits.map((a) => `${a.unit} (×${a.factor})`).join('، ') : '' },
          ].filter((r) => r.value !== undefined && r.value !== null && r.value !== '').map((row) => (
            <div key={row.label} className="flex items-center justify-between py-1.5 border-b border-line last:border-0">
              <dt className="text-xs text-muted">{row.label}</dt>
              <dd className="text-sm font-semibold text-ink" dir={row.label === 'رمز QR' || row.label === 'الاسم الإنجليزي' ? 'ltr' : undefined}>{String(row.value)}</dd>
            </div>
          ))}
        </dl>
      </div>
      {(canViewCosts || canViewPricing) && <div className="bg-surface rounded-xl border border-line p-5">
        <h3 className="text-sm font-bold text-ink mb-4">{pc.overviewPricingTitle}</h3>
        <div className="space-y-3">
          {[
            ...(canViewCosts ? [{ label: 'سعر التكلفة', value: product.costPrice, color: 'text-danger' }] : []),
            ...(canViewPricing ? [{ label: `سعر البيع (${getProductUnitLabel(product)})`, value: product.sellingPriceM2, color: 'text-primary' }] : []),
            ...(canViewPricing && product.productType !== 'GENERAL' ? [
              { label: 'سعر البيع (كرتونة)', value: product.sellingPriceBox, color: 'text-primary' },
              { label: 'سعر الجملة (م²)', value: product.wholesalePriceM2, color: 'text-primary' },
              { label: 'أقل سعر بيع (م²)', value: product.minSellingPriceM2, color: 'text-warning' },
            ] : []),
          ].map((row) => (
            <div key={row.label} className="flex items-center justify-between p-3 bg-surface-muted rounded-lg">
              <span className="text-xs text-muted">{row.label}</span>
              <span className={`text-sm font-black ${row.color}`}>{money(row.value)}</span>
            </div>
          ))}
          {canViewCosts && canViewPricing && <div className="p-3 bg-success-soft rounded-lg border border-success-border flex justify-between">
            <span className="text-xs text-ink">هامش الربح</span>
            <span className="text-sm font-black text-success">{margin === null ? '—' : `${margin.toFixed(1)}%`}</span>
          </div>}
        </div>
      </div>}
    </div>
  );
};
