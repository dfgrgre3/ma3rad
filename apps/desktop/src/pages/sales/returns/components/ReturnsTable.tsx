import React from 'react';
import { Calendar, Printer, Loader2, Eye, ChevronLeft, ChevronRight } from 'lucide-react';
import { HistoricalReturnReconciliationPanel } from '../HistoricalReturnReconciliationPanel';
import { salesTpl } from '../../../../config/salesActivityCopy';
import { DataTable } from '../../../../components/ui/DataTable';
import type { ReturnsPageContext } from '../useReturnsPage';
import { fmt, PAGE_SIZE } from '../returnsHelpers';

import { Btn } from './Btn';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnsTable: React.FC<Props> = ({ ctx }) => {
  const { operationalFields, canApproveReturn, error, loading, page, pageItems, printService, refundMethodLabel, ret, returns, service, setDetail, setPage, showHistoricalReconciliation, total, totalPages, valuesByReturn } = ctx;
  return (
    <>
      <div className="flex-1 overflow-y-auto p-4">
        {showHistoricalReconciliation && canApproveReturn && <HistoricalReturnReconciliationPanel />}
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? <div className="py-16 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-danger" /></div> : (
          <>
            <div className="bg-surface border border-line rounded-2xl overflow-x-auto shadow-sm">
              <DataTable
                            ariaLabel={ret.exportTitle}
                            rows={pageItems}
                            rowKey={(r) => r.id}
                            minWidth={820}
                            columns={[
                              { key: 'num', header: ret.colNumber, render: (r) => <span className="font-mono font-bold text-danger">{r.returnNumber}</span> },
                              { key: 'invoice', header: ret.colInvoice, render: (r) => <span className="font-mono text-ink">{r.invoiceNumber || r.originalInvoiceNumber}</span> },
                              { key: 'customer', header: ret.colCustomer, render: (r) => <span className="font-bold text-ink">{r.customerName}</span> },
                              { key: 'date', header: ret.colDate, render: (r) => <span className="inline-flex items-center gap-1 text-ink-secondary"><Calendar className="w-3 h-3" />{r.date || '—'}</span> },
                              { key: 'reason', header: ret.colReason, render: (r) => <span className="text-muted max-w-[200px] truncate block">{r.reason}</span> },
                              { key: 'net', header: ret.colNet, render: (r) => <span className="font-black text-danger">{fmt(r.totalAmount)}</span> },
                              { key: 'tax', header: ret.colTax, render: (r) => <span className="text-warning">{r.returnTaxAmount == null ? ret.taxUnrecorded : fmt(r.returnTaxAmount)}</span> },
                              { key: 'gross', header: ret.colGross, render: (r) => <span className="font-bold text-danger">{r.returnTaxAmount == null ? ret.grossUnknown : fmt(Number(r.totalAmount) + Number(r.returnTaxAmount))}</span> },
                              {
                                key: 'refund', header: ret.colRefund,
                                render: (r) => (
                                  <div className="text-[10px] text-muted">
                                    <div>{ret.cashLabel}: {fmt(r.refundedAmount)}</div>
                                    <div>{ret.balanceLabel}: {fmt(r.remainingToBalance)}</div>
                                    <div className="text-[9px] font-bold text-primary mt-0.5">{refundMethodLabel(r.refundMethod)}</div>
                                  </div>
                                ),
                              },
                              ...operationalFields.map((field) => ({
                                key: `op-${field.id}`, header: field.name,
                                render: (r: (typeof pageItems)[number]) => {
                                  const raw = valuesByReturn[r.id]?.[field.id] || '';
                                  return <span className="text-ink-secondary">{field.values.find((option) => option.value === raw)?.label || raw || '—'}</span>;
                                },
                              })),
                              {
                                key: 'actions', header: ret.colActions, align: 'end',
                                render: (r) => (
                                  <div className="flex items-center gap-1 justify-end">
                                    <Btn onClick={() => setDetail(service.getReturnById(r.id))} tone="slate"><Eye className="w-3.5 h-3.5" /> {ret.actionDetails}</Btn>
                                    <Btn onClick={() => printService.printSalesReturn(service.getReturnById(r.id))} tone="slate"><Printer className="w-3.5 h-3.5" /></Btn>
                                  </div>
                                ),
                              },
                            ]}
                            emptyTitle={ret.emptyTitle}
                          />

            </div>

            {returns.length > PAGE_SIZE && (
              <div className="flex items-center justify-between mt-4 text-xs text-muted">
                <span>{salesTpl(ret.paginationTemplate, { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, returns.length), total: returns.length })}</span>
                <div className="flex items-center gap-1">
                  <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
                  <span className="px-3 font-bold">{page} / {totalPages}</span>
                  <button disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
};
