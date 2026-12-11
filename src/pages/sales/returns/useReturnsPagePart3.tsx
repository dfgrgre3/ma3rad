import React from 'react';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { salesTpl } from '../../../config/salesActivityCopy';
import { fmt } from './returnsHelpers';
import type { useReturnsPageBase } from './useReturnsPageBase';
import type { useReturnsPagePart2 } from './useReturnsPagePart2';

export function useReturnsPagePart3(s: ReturnType<typeof useReturnsPageBase> & ReturnType<typeof useReturnsPagePart2>) {
  const { operationalFields, fieldService, refundMethod, refundMethodLabel, ret, returns, setDocPreview, stats } = s;
  const doExport = (_kind: 'excel' | 'pdf') => {
    const options = {
      title: ret.exportTitle,
      subtitle: salesTpl(ret.exportSubtitleTemplate, { count: returns.length, net: fmt(stats?.totalAmount ?? 0), tax: fmt(stats?.taxAmount ?? 0), gross: fmt(stats?.grossAmount ?? 0), unrecorded: stats?.returnsWithoutRecordedTax ?? 0 }),
      columns: [
        { key: 'returnNumber', label: ret.colNumber },
        { key: 'invoiceNumber', label: ret.colInvoice },
        { key: 'customerName', label: ret.colCustomer },
        { key: 'date', label: ret.colDate },
        { key: 'reason', label: ret.colReason },
        { key: 'totalAmount', label: ret.colNet },
        { key: 'returnTaxAmount', label: ret.colTax },
        { key: 'grossAmount', label: ret.colGross },
        { key: 'refundedAmount', label: ret.colRefund },
        { key: 'remainingToBalance', label: ret.balanceLabel },
        { key: 'refundMethod', label: ret.refundMethodLabel },
        ...operationalFields.map((field) => ({ key: field.name, label: field.name })),
      ],
      rows: returns.map((r) => ({
        returnNumber: r.returnNumber, invoiceNumber: r.invoiceNumber || r.originalInvoiceNumber,
        customerName: r.customerName, date: r.date, reason: r.reason,
        totalAmount: r.totalAmount, returnTaxAmount: r.returnTaxAmount ?? null,
        grossAmount: r.returnTaxAmount == null ? null : Number(r.totalAmount) + Number(r.returnTaxAmount),
        refundedAmount: r.refundedAmount, remainingToBalance: r.remainingToBalance,
        refundMethod: refundMethodLabel(r.refundMethod),
        ...(fieldService.getRecordValuesForExport('sales_returns', [r.id])[r.id] || {}),
      })),
      fileName: 'sales-returns',
      permission: 'returns.export',
    };
    setDocPreview({
      title: ret.exportPreviewTitle,
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  return {
    doExport,
  };
}
