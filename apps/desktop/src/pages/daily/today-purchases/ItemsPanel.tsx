import React from 'react';
import { DataTable } from '../../../components/ui/DataTable';
import { Package } from 'lucide-react';
import type { DailyPurchaseItemRow } from '../../../services/domains/operations/DailyOperationsService';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { sumItemQuantityByUnit } from './helpers';
import { ShareBar } from './primitives';
import { useActivityElementHidden } from '../../../hooks/domains/config/useActivityUi';
import type { NumberFormatter } from '../../../types/dashboard/todayPurchases';
import { usePurchaseLabels } from './usePurchaseLabels';

export interface ItemsPanelProps {
  items: DailyPurchaseItemRow[];
  onDetails: (id: string) => void;
  fmt: NumberFormatter;
  plain: NumberFormatter;
}

export const ItemsPanel: React.FC<ItemsPanelProps> = ({ items, onDetails, fmt, plain }) => {
  const detailsHidden = useActivityElementHidden('details', '/daily/purchases');
  const { L, tpl } = usePurchaseLabels();
  return (
  <div role="tabpanel" aria-label={L('items-aria', 'أصناف التوريد')}>
    {items.length === 0 ? (
      <div className="flex flex-col items-center px-4 py-14 text-center">
        <Package className="h-6 w-6 text-muted" />
        <p className="mt-3 text-sm font-bold text-ink ">{L('items-empty', 'لا توجد أصناف مطابقة')}</p>
        <p className="mt-1 text-xs text-muted ">{L('items-empty-hint', 'جرّب تعديل البحث أو الفلاتر، أو سجّل فاتورة توريد جديدة.')}</p>
      </div>
    ) : (
      <>
        <div className="flex flex-wrap items-center gap-3 border-b border-line px-4 py-2 text-[11px] ">
          <span className="font-bold text-ink ">{tpl('items-lines', '{count} سطر صنف', { count: plain(items.length) })}</span>
          <span className="text-muted">·</span>
          <span className="text-muted ">{sumItemQuantityByUnit(items).map(([unit, quantity]) => `${plain(quantity)} ${unit}`).join('، ') || '0'}</span>
          <span className="text-muted">·</span>
          <span className="text-muted ">{fmt(items.reduce((sum, item) => sum + (Number(item.totalCost) || 0), 0))}</span>
          <span className="text-muted">·</span>
          <span className="text-muted ">{tpl('items-cartons', '{count} كرتونة', { count: plain(items.reduce((sum, item) => sum + (Number(item.boxesCount) || 0), 0)) })}</span>
        </div>
        <div className="overflow-x-auto">
          <DataTable
            ariaLabel={L('items-aria', 'أصناف التوريد')}
            rows={items}
            rowKey={(item: any) => String(item.id)}
            minWidth={860}
            dense
            tableClassName="text-xs"
            columns={[
              {
                key: 'product', header: 'الصنف',
                render: (item: any) => (
                  <span>
                    <span className="block font-semibold text-ink ">{item.productName}</span>
                    <span className="block text-[10px] text-muted ">{item.grade}</span>
                  </span>
                ),
              },
              { key: 'sku', header: 'الكود', render: (item: any) => <span className="whitespace-nowrap font-mono text-[11px] text-muted ">{item.sku || '—'}</span> },
              {
                key: 'invoice', header: L('col-invoice', 'الفاتورة'),
                render: (item: any) => (
                  detailsHidden ? (
                    <span className="whitespace-nowrap font-mono font-bold text-warning ">
                      {item.invoiceNumber}
                    </span>
                  ) : (
                    <button type="button" onClick={() => onDetails(item.purchaseId)} className="whitespace-nowrap font-mono font-bold text-warning hover:underline ">
                      {item.invoiceNumber}
                    </button>
                  )
                ),
              },
              { key: 'supplier', header: L('col-supplier', 'المورد'), render: (item: any) => <span className="text-ink-secondary ">{item.supplierName || '—'}</span> },
              { key: 'qty', header: 'الكمية', render: (item: any) => <span className="whitespace-nowrap tabular-nums text-ink ">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
              { key: 'boxes', header: 'الكراتين', render: (item: any) => <span className="whitespace-nowrap tabular-nums text-ink-secondary ">{plain(item.boxesCount)}</span> },
              { key: 'unitCost', header: 'تكلفة الوحدة', render: (item: any) => <span className="whitespace-nowrap tabular-nums text-ink-secondary ">{fmt(item.unitCost)}</span> },
              { key: 'total', header: 'الإجمالي', render: (item: any) => <span className="whitespace-nowrap font-bold tabular-nums text-ink ">{fmt(item.totalCost)}</span> },
              {
                key: 'share', header: 'النسبة',
                render: (item: any) => {
                  const grand = items.reduce((sum, entry) => sum + (Number(entry.totalCost) || 0), 0);
                  const share = grand > 0 ? (Number(item.totalCost) / grand) * 100 : 0;
                  return <ShareBar share={share} />;
                },
              },
            ]}
          />
        </div>
      </>
    )}
  </div>
  );
};
