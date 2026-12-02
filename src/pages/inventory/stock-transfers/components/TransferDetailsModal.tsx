import React from 'react';
import { ClipboardList, PackageCheck, Boxes } from 'lucide-react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Modal } from '../../../../components/ui/Modal';
import { fmt } from './helpers';
import { printTransfer } from './printTransfer';
import { TransferStatusBadge } from './TransferStatusBadge';
import type { TransferDetailsModalProps } from '../../../../types/inventory/stockTransfers';

export const TransferDetailsModal: React.FC<TransferDetailsModalProps> = ({
  transfer, items, receipts = [], batchAllocations = [], onClose,
}) => (
  <Modal
    open
    onClose={onClose}
    title={`تفاصيل أمر التحويل (${transfer.transferNumber})`}
    icon={<ClipboardList className="h-4 w-4" />}
    size="lg"
    footer={
      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => printTransfer(transfer, items)}
          className="erp-btn erp-btn--sm"
        >
          طباعة التحويل
        </button>
        <button
          type="button"
          onClick={onClose}
          className="erp-btn erp-btn--sm"
        >
          إغلاق
        </button>
      </div>
    }
  >
    <div className="space-y-3">
      <div className="bg-surface-muted p-3 rounded-xl text-xs space-y-1">
        <div>الحالة: <TransferStatusBadge status={transfer.status} /></div>
        <div>
          المصدر: {transfer.fromWarehouseName}{transfer.fromSiteName ? ` (${transfer.fromSiteName})` : ''}
          {' ← '}الوجهة: {transfer.toWarehouseName}{transfer.toSiteName ? ` (${transfer.toSiteName})` : ''}
          {transfer.isInterSite && <span className="mr-1 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-bold text-primary">بين المصانع</span>}
        </div>
        <div>المنشئ: {transfer.createdByName || 'النظام'} ({transfer.date})</div>
        {transfer.approvedByName && <div>المعتمد: {transfer.approvedByName} ({transfer.approvedAt})</div>}
        {transfer.dispatchedByName && <div>المسؤول عن الإرسال: {transfer.dispatchedByName} ({transfer.dispatchedAt})</div>}
        {transfer.receivedByName && <div>المستلم: {transfer.receivedByName} ({transfer.receivedAt})</div>}
        {transfer.rejectionReason && <div className="text-danger font-bold">سبب الرفض: {transfer.rejectionReason}</div>}
      </div>

      <div className="max-h-56 overflow-y-auto rounded-xl border border-line">
        <DataTable
          ariaLabel="أصناف أمر التحويل"
          rows={items}
          rowKey={(i: any) => String(i.id)}
          dense
          tableClassName="text-xs"
          columns={[
            { key: 'name', header: 'الصنف', render: (i: any) => <span className="font-bold">{i.productName}</span> },
            { key: 'req', header: 'المطلوب', align: 'center', render: (i: any) => <span className="font-mono">{fmt(i.quantityM2)}</span> },
            { key: 'ship', header: 'المشحون', align: 'center', render: (i: any) => <span className="font-mono">{fmt(i.shippedM2)}</span> },
            { key: 'recv', header: 'المستلم', align: 'center', render: (i: any) => <span className="font-mono font-bold text-success">{fmt(i.receivedM2)}</span> },
            { key: 'lost', header: 'الفقد', align: 'center', render: (i: any) => <span className="font-mono text-danger">{fmt(i.lostM2 + i.damagedM2)}</span> },
          ]}
        />
      </div>

      {receipts.length > 0 && (
        <div className="rounded-xl border border-line">
          <div className="flex items-center gap-1.5 border-b border-line bg-surface-muted px-3 py-2 text-xs font-black text-ink">
            <PackageCheck className="h-3.5 w-3.5 text-success" />
            سندات الاستلام ({receipts.length})
          </div>
          <div className="max-h-40 overflow-y-auto">
            <DataTable
              ariaLabel="سندات استلام التحويل"
              rows={receipts}
              rowKey={(r: any) => String(r.receiptNumber)}
              dense
              tableClassName="text-xs"
              columns={[
                { key: 'num', header: 'السند', render: (r: any) => <span className="font-mono font-bold">{r.receiptNumber}</span> },
                { key: 'at', header: 'التاريخ', render: (r: any) => <span className="text-muted">{r.receivedAt}</span> },
                { key: 'by', header: 'المستلم', render: (r: any) => <span>{r.receivedByName || '—'}</span> },
                { key: 'recv', header: 'المستلم فعليًا', align: 'center', render: (r: any) => <span className="font-mono font-bold text-success">{fmt(r.totalReceivedM2)}</span> },
                { key: 'lost', header: 'المفقود', align: 'center', render: (r: any) => <span className="font-mono text-danger">{fmt(r.totalLostM2)}</span> },
                { key: 'notes', header: 'ملاحظات', render: (r: any) => <span className="text-muted">{r.notes || '—'}</span> },
              ]}
            />
          </div>
        </div>
      )}

      {batchAllocations.length > 0 && (
        <div className="rounded-xl border border-line">
          <div className="flex items-center gap-1.5 border-b border-line bg-surface-muted px-3 py-2 text-xs font-black text-ink">
            <Boxes className="h-3.5 w-3.5 text-primary" />
            تخصيصات التشغيلة/الدرجة ({batchAllocations.length})
          </div>
          <div className="max-h-40 overflow-y-auto">
            <DataTable
              ariaLabel="تخصيصات دفعات التحويل"
              rows={batchAllocations}
              rowKey={(b: any) => String(b.id)}
              dense
              tableClassName="text-xs"
              columns={[
                { key: 'batch', header: 'رقم التشغيلة', render: (b: any) => <span className="font-mono font-bold">{b.batchNumber}</span> },
                { key: 'product', header: 'الصنف', render: (b: any) => <span>{b.productName}</span> },
                { key: 'tone', header: 'الدرجه/العيار', render: (b: any) => <span className="text-muted">{[b.toneShade, b.caliber, b.grade].filter(Boolean).join(' / ') || '—'}</span> },
                { key: 'qty', header: 'الكمية', align: 'center', render: (b: any) => <span className="font-mono">{fmt(b.quantityM2)}</span> },
                { key: 'recv', header: 'المستلم', align: 'center', render: (b: any) => <span className="font-mono font-bold text-success">{fmt(b.receivedM2)}</span> },
                { key: 'lost', header: 'المفقود', align: 'center', render: (b: any) => <span className="font-mono text-danger">{fmt(b.lostM2 + b.revertedM2)}</span> },
              ]}
            />
          </div>
        </div>
      )}
    </div>
  </Modal>
);
