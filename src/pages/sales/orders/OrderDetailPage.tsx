import { History, Loader2, PackageCheck, Paperclip, Receipt, ShieldCheck, StickyNote } from 'lucide-react';
import { Order } from '../../../services/domains/sales/OrderService';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { DocumentDetailShell } from '../../../components/documents/DocumentDetailShell';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import { DeliveryModal } from './DeliveryModal';
import { ConvertInvoiceModal } from './ConvertInvoiceModal';
import { getOrderStatusLabel } from '../../../types/sales/ordersPage';
import { salesTpl } from '../../../config/salesActivityCopy';
import { useOrderDetail } from './useOrderDetail';
import { OverviewTab } from './orderDetail/OverviewTab';
import { AttachmentsTab } from './orderDetail/AttachmentsTab';
import { ApprovalsTab } from './orderDetail/ApprovalsTab';
import { RelatedTab } from './orderDetail/RelatedTab';
import { HistoryTab } from './orderDetail/HistoryTab';
import { CommentsTab } from './orderDetail/CommentsTab';

export const OrderDetailPage: React.FC = () => {
  const ctx = useOrderDetail();
  const { actions, approvals, comments, convertNotes, convertPaid, convertPaymentType, convertTarget, copy, deliveryDateTarget, deliveryDateValue, deliveryLines, deliveryNote, deliveryTarget, docPreview, error, history, linkedDocs, loading, navigate, noteTarget, noteText, operationalFieldValues, operationalFields, ord, order, related, saving, setConvertNotes, setConvertPaid, setConvertPaymentType, setConvertTarget, setDeliveryDateTarget, setDeliveryDateValue, setDeliveryLines, setDeliveryNote, setDeliveryTarget, setDocPreview, setNoteTarget, setNoteText, status, submitConvert, submitDelivery, submitDeliveryDate, submitNote } = ctx;

  if (!order && !loading) {
    return (
      <div className="h-full flex flex-col items-center justify-center bg-surface-muted gap-3">
        <div className="text-sm font-bold text-muted">{error || ord.errorNotFound}</div>
        <button onClick={() => navigate('/orders')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">{ord.backToOrders}</button>
      </div>
    );
  }

  const statusLabel = order ? getOrderStatusLabel(order.status).label : undefined;

  return (
    <>
      <DocumentDetailShell
        title={order ? salesTpl(ord.pageTitleDoc, { number: order.orderNumber }) : ord.pageTitleDocGeneric}
        subtitle={order ? `${order.date} • ${order.warehouseName || ''} • ${salesTpl(ord.infoLinesCountTemplate, { count: order.items?.length || 0 })}` : undefined}
        status={status}
        statusLabel={statusLabel}
        actions={actions}
        onBack={() => navigate('/orders')}
        backLabel={ord.backToOrdersShort}
        loading={loading}
        error={error}
        headerExtra={order ? <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} /> : undefined}
        tabs={[
          { key: 'overview', label: ord.tabOverview, icon: PackageCheck, content: <OverviewTab ctx={ctx} /> },
          { key: 'attachments', label: ord.tabAttachments, icon: Paperclip, badge: linkedDocs.length ? <span className="text-[9px] bg-primary/10 text-primary px-1.5 rounded-full">{linkedDocs.length}</span> : undefined, content: <AttachmentsTab ctx={ctx} /> },
          { key: 'approvals', label: ord.tabApprovals, icon: ShieldCheck, badge: approvals?.length ? <span className="text-[9px] bg-warning-soft text-warning px-1.5 rounded-full">{approvals.length}</span> : undefined, content: <ApprovalsTab ctx={ctx} /> },
          { key: 'related', label: ord.tabRelated, icon: Receipt, badge: related.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{related.length}</span> : undefined, content: <RelatedTab ctx={ctx} /> },
          { key: 'history', label: ord.tabHistory, icon: History, badge: history.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{history.length}</span> : undefined, content: <HistoryTab ctx={ctx} /> },
          { key: 'comments', label: ord.tabComments, icon: StickyNote, badge: comments.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{comments.length}</span> : undefined, content: <CommentsTab ctx={ctx} /> },
        ]}
      />

      {/* Delivery modal */}
      {deliveryTarget && (
        <DeliveryModal
          target={deliveryTarget}
          lines={deliveryLines}
          setLines={setDeliveryLines}
          note={deliveryNote}
          setNote={setDeliveryNote}
          saving={saving}
          batchSummaryItems={order?.items}
          onClose={() => setDeliveryTarget(null)}
          onSubmit={submitDelivery}
        />
      )}

      {/* Convert modal */}
      {convertTarget && (
        <ConvertInvoiceModal
          target={convertTarget}
          paymentType={convertPaymentType}
          setPaymentType={setConvertPaymentType}
          paid={convertPaid}
          setPaid={setConvertPaid}
          notes={convertNotes}
          setNotes={setConvertNotes}
          saving={saving}
          onClose={() => setConvertTarget(null)}
          onSubmit={submitConvert}
        />
      )}

      {/* Delivery date edit */}
      {deliveryDateTarget && (
        <form onSubmit={submitDeliveryDate} className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setDeliveryDateTarget(null); }}>
          <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-black text-ink mb-1">{salesTpl(ord.deliveryDateTitleTemplate, { orderNumber: deliveryDateTarget.orderNumber })}</h3>
            <p className="text-[11px] text-muted mb-4">{ord.infoCustomer}: {deliveryDateTarget.customerName || '—'}</p>
            <label className="font-bold text-ink block mb-1 text-xs">{ord.deliveryDateLabel}</label>
            <input type="date" value={deliveryDateValue} onChange={(e) => setDeliveryDateValue(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line mb-4" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeliveryDateTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">{copy.common.cancelLabel}</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {ord.saveDateLabel}</button>
            </div>
          </div>
        </form>
      )}

      {/* Order note */}
      {noteTarget && (
        <form onSubmit={submitNote} className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setNoteTarget(null); }}>
          <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-black text-ink mb-1">{salesTpl(ord.noteTitleTemplate, { orderNumber: noteTarget.orderNumber })}</h3>
            <p className="text-[11px] text-muted mb-4">{ord.noteHint}</p>
            <textarea rows={3} value={noteText} onChange={(e) => setNoteText(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line mb-4 text-xs" placeholder={ord.notePlaceholder} />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoteTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">{copy.common.cancelLabel}</button>
              <button type="submit" disabled={saving || !noteText.trim()} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} {ord.saveNoteLabel}</button>
            </div>
          </div>
        </form>
      )}

      {docPreview && (
        <DocumentPreviewModal
          title={docPreview.title}
          subtitle={docPreview.subtitle}
          fileName={docPreview.fileName}
          html={docPreview.html}
          onClose={() => setDocPreview(null)}
          onDownloadExcel={docPreview.excel}
        />
      )}
    </>
  );
};

export default OrderDetailPage;

