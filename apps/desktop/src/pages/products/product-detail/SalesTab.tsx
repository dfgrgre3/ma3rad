import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { Product } from '../../../types';
import { formatProductQuantity, getProductUnitLabel } from '../../../utils/products/productUnits';
import { money } from './format';
import { SalesRow } from '../../../types/products/productDetailPage';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';

interface SalesTabProps {
  product: Product;
  sales: SalesRow[];
}

export const SalesTab: React.FC<SalesTabProps> = ({ product, sales }) => {
  const pc = useProductsActivityCopy();
  return (
    <div className="bg-surface rounded-xl border border-line overflow-hidden">
      <div className="p-4 border-b border-line"><h3 className="text-sm font-bold text-ink">{pc.salesTabTitle}</h3></div>
      {sales.length === 0 ? <div className="text-center text-muted py-12 text-sm">{pc.salesEmpty}</div> : (
        <DataTable
          ariaLabel="مبيعات المنتج"
          rows={sales.map((r: any, i: number) => ({ ...r, __i: i }))}
          rowKey={(r: any) => String(r.__i)}
          tableClassName="text-sm"
          rowClassName={() => 'transition hover:bg-surface-muted/70'}
          columns={[
            { key: 'date', header: pc.colDate, render: (r: any) => <span className="text-muted">{r.date}</span> },
            { key: 'customer', header: pc.colCustomer, render: (r: any) => <span className="font-medium text-ink">{r.customer}</span> },
            { key: 'qty', header: `الكمية (${getProductUnitLabel(product)})`, render: (r: any) => <span className="text-ink">{formatProductQuantity(r.qty, product)}</span> },
            { key: 'price', header: pc.colTotal, render: (r: any) => <span className="font-bold text-primary">{money(r.price)}</span> },
          ]}
        />
      )}
    </div>
  );
};
