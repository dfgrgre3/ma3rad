import React from 'react';
import type { FacilityContext } from '../useFacilityManagement';

interface Props {
  ctx: FacilityContext;
}

export const FacilityLinkedCosts: React.FC<Props> = ({ ctx }) => {
  const { activeTab, visible, workOrders } = ctx;
  return (
    <>
      {activeTab === 'maintenance' && workOrders.some((item) => item.expenseId || item.inventoryTransactionId) && <section className="border border-line bg-surface p-4">
        <h2 className="mb-3 font-bold text-ink">روابط المصروف والمخزون</h2>
        <div className="grid gap-2 md:grid-cols-2">{workOrders.filter((item) => (item.expenseId || item.inventoryTransactionId) && visible(`${item.title} ${item.workOrderNumber}`)).map((item) => <article key={item.id} className="border border-line p-3"><div className="font-bold text-ink">{item.workOrderNumber} · {item.title}</div><div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-success">{item.expenseId && <span>مصروف: {item.expenseDescription || item.expenseId}</span>}{item.inventoryTransactionId && <span>حركة صرف: {item.stockTransactionNumber || item.inventoryTransactionId}</span>}</div></article>)}</div>
      </section>}
    </>
  );
};
