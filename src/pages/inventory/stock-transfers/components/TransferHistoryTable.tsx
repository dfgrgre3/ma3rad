import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { ArrowUpRight, ArrowDownRight } from 'lucide-react';
import { formatProductQuantity } from '../../../../utils/products/productUnits';
import { fmt } from './helpers';
import type { TransferHistoryTableProps } from '../../../../types/inventory/stockTransfers';
import { useProductsActivityCopy } from '../../../../hooks/pages/products/useProductsActivityCopy';

export const TransferHistoryTable: React.FC<TransferHistoryTableProps> = ({ transfers }) => {
  const pc = useProductsActivityCopy();
  return (
  <div className="bg-surface rounded-2xl border border-line shadow-sm overflow-hidden">
    <div className="overflow-x-auto">
      <DataTable
        ariaLabel={pc.trfHistAria}
        rows={transfers}
        rowKey={(t: any) => String(t.transferNumber ?? t.id)}
        dense
        tableClassName="text-xs"
        columns={[
          { key: 'num', header: pc.trfColNum, render: (t: any) => <span className="font-mono font-bold text-ink">{t.transferNumber}</span> },
          { key: 'date', header: pc.trfColDate, render: (t: any) => <span className="font-mono text-muted">{t.transferDate?.slice(0, 10)}</span> },
          {
            key: 'product', header: pc.trfColProduct,
            render: (t: any) => (
              <span className="block">
                <span className="block font-bold text-ink">{t.productName}</span>
                <span className="block text-[10px] text-muted">{t.productSku}</span>
              </span>
            ),
          },
          {
            key: 'from', header: pc.trfColFromWh,
            render: (t: any) => (
              <span className="block">
                <span className="flex w-fit items-center gap-1 rounded-lg bg-danger-soft px-2 py-1 text-[10px] font-bold text-danger">
                  <ArrowUpRight className="h-3 w-3" />
                  {t.fromWarehouse}
                </span>
                {t.fromSiteName && <span className="mt-0.5 block text-[10px] text-muted">{t.fromSiteName}</span>}
              </span>
            ),
          },
          {
            key: 'to', header: pc.trfColToWh,
            render: (t: any) => (
              <span className="block">
                <span className="flex w-fit items-center gap-1 rounded-lg bg-success-soft px-2 py-1 text-[10px] font-bold text-success">
                  <ArrowDownRight className="h-3 w-3" />
                  {t.toWarehouse}
                </span>
                {t.toSiteName && <span className="mt-0.5 block text-[10px] text-muted">{t.toSiteName}</span>}
                {t.isInterSite && (
                  <span className="mt-0.5 inline-block rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">{pc.trfInterSiteTag}</span>
                )}
              </span>
            ),
          },
          { key: 'qty', header: pc.trfColQty, align: 'center', render: (t: any) => <span className="font-black text-primary">{formatProductQuantity(Number(t.quantityM2), t)}</span> },
          { key: 'boxes', header: pc.boxesLabel, align: 'center', render: (t: any) => <span className="font-bold text-ink">{t.productType === 'GENERAL' ? '—' : t.boxesCount}</span> },
          { key: 'cost', header: pc.trfColCost, align: 'center', render: (t: any) => <span className="font-mono font-black text-ink">{fmt(t.totalCost)} ج.م</span> },
          { key: 'by', header: pc.trfColBy, render: (t: any) => <span className="text-ink-secondary">{t.performedByName || pc.trfSystemFallback}</span> },
        ]}
        emptyTitle={pc.trfHistEmpty}
      />
    </div>
    </div>
  );
};
