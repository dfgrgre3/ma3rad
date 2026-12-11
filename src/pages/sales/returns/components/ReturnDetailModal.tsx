import React from 'react';
import { routeCall } from '../../../../services/domains/lan/LanClientService';
import { Printer, X } from 'lucide-react';
import { formatProductQuantity } from '../../../../utils/products/productUnits';
import { OperationalFieldsSummary } from '../../../../components/products/OperationalFieldsSummary';
import { OperationalFieldsRecordEditor } from '../../../../components/products/OperationalFieldsRecordEditor';
import { salesTpl } from '../../../../config/salesActivityCopy';
import { DataTable } from '../../../../components/ui/DataTable';
import type { ReturnsPageContext } from '../useReturnsPage';
import { fmt } from '../returnsHelpers';

import { ReturnModal } from './ReturnModal';
import { ReturnInfo } from './ReturnInfo';

interface Props {
  ctx: ReturnsPageContext;
}

export const ReturnDetailModal: React.FC<Props> = ({ ctx }) => {
  const { canRefund, detail, fieldService, lines, navigate, operationalFields, printService, recipeService, refundMethodLabel, ret, setDetail, setValuesByReturn, total } = ctx;
  return (
    <>
      {detail && (
        <ReturnModal onClose={() => setDetail(null)} wide>
          <div className="flex items-start justify-between mb-4">
            <div>
              <h3 className="text-base font-black text-ink">{salesTpl(ret.detailTitleTemplate, { number: detail.returnNumber })}</h3>
              <p className="text-[11px] text-muted mt-1">{ret.detailOriginalInvoiceLabel}: {detail.invoiceNumber || detail.originalInvoiceNumber} • {detail.date}</p>
            </div>
            <button onClick={() => setDetail(null)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
          </div>
          {(() => {
            const hint = recipeService.getInvoiceRestoreHint(detail.originalInvoiceId);
            if (!hint || hint.restorableLines === 0) return null;
            return (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-soft p-3 text-xs">
                <span>{salesTpl(ret.restoreOpenOrderTemplate, { lines: hint.restorableLines })}</span>
                <button onClick={() => navigate(`/restaurant/orders?order=${hint.orderId}`)} className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white">{salesTpl(ret.restoreBannerOpenTemplate, { number: hint.orderNumber ?? '' })}</button>
              </div>
            );
          })()}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 mb-4">
            <ReturnInfo label={ret.detailInfoCustomer} value={detail.customerName || '—'} />
            <ReturnInfo label={ret.detailInfoNet} value={fmt(detail.totalAmount)} />
            <ReturnInfo label={ret.detailInfoTax} value={detail.returnTaxAmount == null ? ret.taxUnrecordedLong : fmt(detail.returnTaxAmount)} />
            <ReturnInfo label={ret.detailInfoGross} value={detail.returnTaxAmount == null ? ret.grossUnknownLong : fmt(Number(detail.totalAmount) + Number(detail.returnTaxAmount))} />
            <ReturnInfo label={ret.detailInfoCashBalance} value={`${fmt(detail.refundedAmount)} / ${fmt(detail.remainingToBalance)}`} />
            <ReturnInfo label={ret.detailInfoRefundMethod} value={refundMethodLabel(detail.refundMethod)} />
          </div>
          {detail.reason && <div className="bg-danger-soft border border-danger-border rounded-xl p-3 text-[11px] text-danger mb-4"><b>{ret.detailReasonPrefix}:</b> {detail.reason}</div>}
          <div className="mb-4 space-y-2">
            <OperationalFieldsSummary fields={operationalFields} values={fieldService.getRecordValues('sales_returns', detail.id)} />
            <OperationalFieldsRecordEditor recordLabel={detail.returnNumber} fields={operationalFields} initialValues={fieldService.getRecordValues('sales_returns', detail.id)} canEdit={canRefund} onSave={async (values) => {
              await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['sales_returns', detail.id, values, 'update']);
              setValuesByReturn((previous) => ({ ...previous, [detail.id]: values }));
            }} />
          </div>
          <div className="border border-line rounded-xl overflow-x-auto mb-4">
            <DataTable
                          ariaLabel={ret.detailItemsAria}
                          rows={detail.items || []}
                          rowKey={(i) => i.id}
                          minWidth={520}
                          dense
                          columns={[
                            {
                              key: 'product', header: ret.colProduct,
                              render: (i) => (
                                <span className="font-bold text-ink">
                                  {i.productName}
                                  <div className="text-[9px] text-muted font-normal">{i.grade}</div>
                                </span>
                              ),
                            },
                            { key: 'qty', header: ret.colReturnQty, render: (i) => <span className="font-mono">{formatProductQuantity(Number(i.quantityM2), i)}</span> },
                            { key: 'boxes', header: ret.colBoxes, render: (i) => <span className="font-mono">{i.boxesCount}</span> },
                            { key: 'price', header: ret.colUnitPrice, render: (i) => <span className="font-mono">{fmt(i.unitPrice)}</span> },
                            { key: 'total', header: ret.colTotal, render: (i) => <span className="font-bold">{fmt(i.totalRefund)}</span> },
                          ]}
                        />

          </div>
          <div className="flex justify-end pt-3 border-t border-line">
            <button onClick={() => printService.printSalesReturn(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> {ret.detailPrintLabel}</button>
          </div>
        </ReturnModal>
      )}
    </>
  );
};
