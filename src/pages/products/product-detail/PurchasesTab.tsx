import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { Product } from '../../../types';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { money } from './format';
import { PurchaseRow } from '../../../types/products/productDetailPage';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';

interface PurchasesTabProps {
  product: Product;
  purchases: PurchaseRow[];
}

export const PurchasesTab: React.FC<PurchasesTabProps> = ({ product, purchases }) => {
  const pc = useProductsActivityCopy();
  return (
    <div className="bg-surface rounded-xl border border-line overflow-hidden">
      <div className="p-4 border-b border-line"><h3 className="text-sm font-bold text-ink">{pc.purchasesTabTitle}</h3></div>
      {purchases.length === 0 ? <div className="text-center text-muted py-12 text-sm">{pc.purchasesEmpty}</div> : (
        <DataTable
          ariaLabel="مشتريات المنتج"
          rows={purchases.map((r: any, i: number) => ({ ...r, __i: i }))}
          rowKey={(r: any) => String(r.__i)}
          tableClassName="text-sm"
          rowClassName={() => 'transition hover:bg-surface-muted/70'}
          columns={[
            { key: 'date', header: pc.colDate, render: (r: any) => <span className="text-muted">{r.date}</span> },
            { key: 'supplier', header: pc.colSupplier, render: (r: any) => <span className="font-medium text-ink">{r.supplier}</span> },
            { key: 'qty', header: `الكمية (${getProductUnitLabel(product)})`, render: (r: any) => <span className="text-ink">{formatProductQuantity(r.qty, product)}</span> },
            { key: 'cost', header: pc.colCost, render: (r: any) => <span className="font-bold text-danger">{money(r.cost)}</span> },
          ]}
        />
      )}
    </div>
  );
};
