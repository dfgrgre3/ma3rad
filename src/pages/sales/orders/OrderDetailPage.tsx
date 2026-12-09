import { routeCall } from '../../../services/domains/lan/LanClientService';
import { documentCommentsDomain, documentsDomain } from '../../../services/domains/lan/routedDomains';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Ban, CalendarClock, ChevronLeft, Copy, FileSpreadsheet, Factory, History, Loader2,
  MessageCircle, PackageCheck, Paperclip, Pause, Play, Printer, Receipt,
  ShieldCheck, StickyNote, Trash2,
} from 'lucide-react';
import {
  OrderService, Order, OrderStatus, OrderStatusEntry,
} from '../../../services/domains/sales/OrderService';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ApprovalService, type ApprovalRequest } from '../../../services/domains/approvals/ApprovalService';
import { DocumentCommentsService, type DocumentComment } from '../../../services/domains/documents/DocumentCommentsService';
import { DocumentService } from '../../../services/domains/documents/DocumentService';
import type { EnterpriseDocument } from '../../../types/documents';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { PrintService } from '../../../services/shared/PrintService';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { DocumentDetailShell, type DocumentShellAction } from '../../../components/documents/DocumentDetailShell';
import { StatusBadge } from '../../../config/statusColors';
import { DataTable } from '../../../components/ui/DataTable';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import { DeliveryModal } from './DeliveryModal';
import { ConvertInvoiceModal } from './ConvertInvoiceModal';
import { Info } from './ui';
import { getOrderActionLabels, getOrderStatusLabel, fmt } from '../../../types/sales/ordersPage';
import { summarizeOrderQuantity } from './helpers';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { openWhatsAppChat } from '../../../utils/shared/externalLinks';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { useToast } from '../../../components/ui/Toast';
import { useDocElements } from '../../../hooks/domains/config/useActivityUi';
import { isWorkflowActionAllowed } from '../../../config/activityDocumentSpec';
import { DOCUMENT_LINK_TYPE_LABEL } from '../../documents/documents/documentsShared_part01';
import type { OrderRelatedDocument } from '../../../services/domains/sales/OrderService/queries';
import type { PaymentType } from '../../../types';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';

const COMMENT_DOC_TYPE = 'SALES_ORDER';

const RELATED_KIND_META: Record<OrderRelatedDocument['kind'], { label: string; to?: string }> = {
  QUOTATION: { label: 'عرض السعر', to: '/quotations' },
  INVOICE: { label: 'الفاتورة', to: '/sales' },
  DELIVERY: { label: 'أمر التسليم', to: '/deliveries' },
  PRODUCTION_ORDER: { label: 'أمر الإنتاج', to: '/manufacturing' },
};

const APPROVAL_STATUS_LABEL: Record<string, string> = {
  PENDING: 'بانتظار القرار',
  APPROVED: 'معتمد',
  REJECTED: 'مرفوض',
  CANCELLED: 'ملغى',
  EXPIRED: 'منتهي',
};

/**
 * Order detail page (spec: صفحة تفاصيل المستند) — universal shell with
 * overview/items/attachments/approvals/related/history/comments tabs and
 * state-aware contextual actions.
 */
export const OrderDetailPage: React.FC = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const toast = useToast();
  const service = useMemo(() => new OrderService(), []);
  const manufacturingService = useMemo(() => createRoutedManufacturingService(), []);
  const approvalService = useMemo(() => new ApprovalService(), []);
  const commentsService = useMemo(() => documentCommentsDomain.create(), []);
  const documentService = useMemo(() => documentsDomain.create(), []);
  const printService = useMemo(() => new PrintService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const doc = useDocElements('/doc/sales_order');
  const docVisible = (key: string) => doc[key]?.visible !== false;
  const copy = useSalesActivityCopy();
  const ord = copy.orders;

  const user = AuthService.getCurrentUser();
  const canUpdate = PermissionService.can(user, 'ui.orders.orders.update');
  const canCreate = PermissionService.can(user, 'ui.orders.orders.create');
  const canApprove = PermissionService.can(user, 'ui.orders.orders.approve');
  const canDelete = PermissionService.can(user, 'ui.orders.orders.delete');
  const canSendToProduction = PermissionService.can(user, 'manufacturing.orders.create')
    || PermissionService.can(user, 'manufacturing.manage');
  const canReschedule = PermissionService.can(user, 'orders.reschedule');
  const canLinkDocs = PermissionService.can(user, 'ui.documents.documents.update');

  const [order, setOrder] = useState<Order | null>(null);
  const [history, setHistory] = useState<OrderStatusEntry[]>([]);
  const [related, setRelated] = useState<OrderRelatedDocument[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRequest[] | null>(null);
  const [comments, setComments] = useState<DocumentComment[]>([]);
  const [linkedDocs, setLinkedDocs] = useState<EnterpriseDocument[]>([]);
  const [linkableDocs, setLinkableDocs] = useState<EnterpriseDocument[]>([]);
  const [linkPick, setLinkPick] = useState('');
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [commentDraft, setCommentDraft] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingBody, setEditingBody] = useState('');

  // Action modals (same components the list page uses)
  const [deliveryTarget, setDeliveryTarget] = useState<Order | null>(null);
  const [deliveryLines, setDeliveryLines] = useState<Record<string, number>>({});
  const [deliveryNote, setDeliveryNote] = useState('');
  const [convertTarget, setConvertTarget] = useState<Order | null>(null);
  const [convertPaymentType, setConvertPaymentType] = useState<PaymentType>('CREDIT');
  const [convertPaid, setConvertPaid] = useState('0');
  const [convertNotes, setConvertNotes] = useState('');
  const [deliveryDateTarget, setDeliveryDateTarget] = useState<Order | null>(null);
  const [deliveryDateValue, setDeliveryDateValue] = useState('');
  const [noteTarget, setNoteTarget] = useState<Order | null>(null);
  const [noteText, setNoteText] = useState('');
  const [docPreview, setDocPreview] = useState<{
    title: string; subtitle: string; fileName: string; html: string; excel: () => void;
  } | null>(null);

  const load = useCallback(() => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const full = service.getOrder(id);
      if (!full) {
        setOrder(null);
        setError(ord.errorNotFound);
      } else {
        setOrder(full);
        setHistory(service.getStatusHistory(id));
        setRelated(service.getRelatedDocuments(id));
        setOperationalFieldValues(operationalFieldService.getRecordValues('orders', id));
      }
      try {
        setComments(commentsService.list(COMMENT_DOC_TYPE, id));
      } catch { setComments([]); }
      try {
        setLinkedDocs(documentService.getDocumentsForLink('SALES_ORDER', id));
        const all = documentService.getDocuments({}).documents.filter(
          (d) => d.linkedType !== 'SALES_ORDER' || d.linkedId !== id
        );
        setLinkableDocs(all.slice(0, 100));
      } catch { setLinkedDocs([]); setLinkableDocs([]); }
      try {
        setApprovals(approvalService.getRequestsForRecord(id));
      } catch {
        setApprovals(null); // user lacks approvals inbox permission — hide tab content gracefully
      }
    } catch (err: any) {
      setError(err?.message || ord.loadError);
    } finally {
      setLoading(false);
    }
  }, [id, service, commentsService, documentService, approvalService, operationalFieldService]);

  useEffect(() => {
    setOperationalFields(operationalFieldService.getDefinitions('orders'));
  }, [operationalFieldService]);

  useEffect(() => { load(); }, [load]);

  /* ---------------- Actions ---------------- */

  const refresh = () => { load(); };

  const printOrder = () => {
    const full = order && service.getOrder(order.id);
    if (full) printService.printOrder(full);
  };

  const shareOnWhatsApp = () => {
    if (!order) return;
    const text = salesTpl(ord.whatsappTextTemplate, {
      customer: order.customerName || '',
      number: order.orderNumber,
      date: order.date,
      total: fmt(order.totalAmount),
      delivery: order.expectedDeliveryDate ? `موعد التسليم المتوقع: ${order.expectedDeliveryDate}\n` : '',
    });
    openWhatsAppChat(order.customerPhone || '', text);
  };

  const advance = async () => {
    if (!order) return;
    const next: Partial<Record<OrderStatus, OrderStatus>> = {
      PENDING: 'CONFIRMED', CONFIRMED: 'PROCESSING',
    };
    const target = next[order.status];
    if (!target) return;
    try { await routeCall('orders.updateStatus', service, 'updateStatus', [order.id, target]); refresh(); toast.success(ord.toastStatusUpdated); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const setStatus = async (status: OrderStatus) => {
    if (!order) return;
    try { await routeCall('orders.updateStatus', service, 'updateStatus', [order.id, status]); refresh(); toast.success(ord.toastStatusUpdated); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const cancelOrder = async () => {
    if (!order) return;
    try { await routeCall('orders.cancelOrder', service, 'cancelOrder', [order.id]); refresh(); toast.success(ord.toastCancelledSuccess); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const removeCancelled = async () => {
    if (!order) return;
    try { await routeCall('orders.deleteCancelledOrder', service, 'deleteCancelledOrder', [order.id]); navigate('/orders'); toast.success(ord.toastDeletedCancelled); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const openDelivery = () => {
    if (!order) return;
    const full = service.getOrder(order.id) || order;
    const init: Record<string, number> = {};
    (full.items || []).forEach((item) => {
      init[item.id] = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
    });
    setDeliveryTarget(full);
    setDeliveryLines(init);
    setDeliveryNote('');
  };

  const submitDelivery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryTarget) return;
    const lines = Object.entries(deliveryLines)
      .map(([itemId, quantityM2]) => ({ itemId, quantityM2: Number(quantityM2) || 0 }))
      .filter((line) => line.quantityM2 > 0);
    if (lines.length === 0) return toast.warning(ord.toastDeliveryQty);
    setSaving(true);
    try {
      await routeCall('orders.recordDelivery', service, 'recordDelivery', [deliveryTarget.id, lines, deliveryNote || undefined]);
      setDeliveryTarget(null);
      refresh();
      toast.success(ord.toastDeliverySaved);
    } catch (err: any) {
      toast.error(err?.message || ord.toastDeliveryError);
    } finally {
      setSaving(false);
    }
  };

  const openConvert = () => {
    if (!order) return;
    setConvertTarget(service.getOrder(order.id) || order);
    setConvertPaymentType('CREDIT');
    setConvertPaid('0');
    setConvertNotes('');
  };

  const submitConvert = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget) return;
    setSaving(true);
    try {
      const invoice = await routeCall('orders.convertToInvoice', service, 'convertToInvoice', [convertTarget.id, {
        paymentType: convertPaymentType,
        paidAmount: Number(convertPaid) || 0,
        notes: convertNotes || undefined,
      }]);
      setConvertTarget(null);
      refresh();
      toast.success(salesTpl(ord.toastInvoiceIssuedTemplate, { number: invoice.invoiceNumber }));
    } catch (err: any) {
      toast.error(err?.message || ord.toastInvoiceError);
    } finally {
      setSaving(false);
    }
  };

  const openDeliveryDateEdit = () => {
    if (!order) return;
    const full = service.getOrder(order.id) || order;
    setDeliveryDateTarget(full);
    setDeliveryDateValue(full.expectedDeliveryDate || '');
  };

  const submitDeliveryDate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryDateTarget) return;
    setSaving(true);
    try {
      await routeCall('orders.updateExpectedDeliveryDate', service, 'updateExpectedDeliveryDate', [deliveryDateTarget.id, deliveryDateValue || null]);
      setDeliveryDateTarget(null);
      refresh();
      toast.success(ord.toastDeliveryDateSaved);
    } catch (err: any) {
      toast.error(err?.message || ord.toastDeliveryDateError);
    } finally {
      setSaving(false);
    }
  };

  const openNote = () => {
    if (!order) return;
    setNoteTarget(service.getOrder(order.id) || order);
    setNoteText('');
  };

  const submitNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTarget) return;
    setSaving(true);
    try {
      await routeCall('orders.addOrderNote', service, 'addOrderNote', [noteTarget.id, noteText]);
      setNoteTarget(null);
      refresh();
      toast.success(ord.toastNoteSaved);
    } catch (err: any) {
      toast.error(err?.message || ord.toastNoteError);
    } finally {
      setSaving(false);
    }
  };

  const duplicateOrder = async () => {
    if (!order) return;
    try {
      const copyOrder = await routeCall('orders.duplicateOrder', service, 'duplicateOrder', [order.id]);
      toast.success(salesTpl(ord.toastDuplicatedTemplate, { number: copyOrder.orderNumber }));
      navigate(`/orders/${copyOrder.id}`);
    } catch (e: any) {
      toast.warning(e?.message || ord.toastDuplicateError);
    }
  };

  const sendNeedsToProduction = async () => {
    if (!order) return;
    const full = service.getOrder(order.id) || order;
    let created = 0, skipped = 0, failed = 0;
    const errors: string[] = [];
    for (const item of full.items || []) {
      try {
        await manufacturingService.createProductionOrderFromSalesItem(item.id, {
          dueDate: full.expectedDeliveryDate || undefined,
        });
        created += 1;
      } catch (err: any) {
        const message = err?.message || '';
        if (message.includes('بالفعل') || message.includes('قائمة مواد') || message.includes('BOM')) skipped += 1;
        else { failed += 1; errors.push(`${item.productName}: ${message}`); }
      }
    }
    refresh();
    if (created > 0) toast.success(salesTpl(ord.toastProductionCreatedTemplate, { count: created }));
    if (skipped > 0) toast.warning(salesTpl(ord.toastProductionSkippedTemplate, { count: skipped }));
    if (failed > 0) toast.error(errors.slice(0, 3).join(' | ') || ord.toastProductionFailed);
    if (created === 0 && skipped === 0 && failed === 0) toast.warning(ord.toastNoLines);
  };

  const submitComment = async () => {
    if (!order || !commentDraft.trim()) return;
    try {
      await commentsService.add(COMMENT_DOC_TYPE, order.id, commentDraft);
      setCommentDraft('');
      setComments(commentsService.list(COMMENT_DOC_TYPE, order.id));
      toast.success(ord.toastCommentAdded);
    } catch (err: any) {
      toast.error(err?.message || ord.toastCommentEditError);
    }
  };

  const saveCommentEdit = async (commentId: string) => {
    try {
      await commentsService.edit(commentId, editingBody);
      setEditingCommentId(null);
      setEditingBody('');
      setComments(commentsService.list(COMMENT_DOC_TYPE, order!.id));
    } catch (err: any) {
      toast.error(err?.message || ord.toastCommentEditError);
    }
  };

  const removeComment = async (commentId: string) => {
    if (!window.confirm(ord.commentDeleteConfirm)) return;
    try {
      await commentsService.remove(commentId);
      setComments(commentsService.list(COMMENT_DOC_TYPE, order!.id));
    } catch (err: any) {
      toast.error(err?.message || ord.toastCommentDeleteError);
    }
  };

  const linkDocument = async () => {
    if (!order || !linkPick) return;
    try {
      await documentService.linkDocument(linkPick, 'SALES_ORDER', order.id);
      setLinkPick('');
      setLinkedDocs(documentService.getDocumentsForLink('SALES_ORDER', order.id));
      toast.success(ord.toastLinkDocSuccess);
    } catch (err: any) {
      toast.error(err?.message || ord.toastLinkDocError);
    }
  };

  const unlinkDocument = async (docId: string) => {
    try {
      await documentService.unlinkDocument(docId);
      setLinkedDocs(documentService.getDocumentsForLink('SALES_ORDER', order!.id));
      toast.success(ord.toastUnlinkDocSuccess);
    } catch (err: any) {
      toast.error(err?.message || ord.toastUnlinkDocError);
    }
  };

  const exportOrder = () => {
    if (!order) return;
    const options = {
      title: salesTpl(ord.exportSingleTitleTemplate, { number: order.orderNumber }),
      subtitle: salesTpl(ord.exportSingleSubtitleTemplate, { customer: order.customerName || '—', date: order.date }),
      columns: [
        { key: 'product', label: ord.exportColProduct },
        { key: 'qty', label: ord.exportColQty },
        { key: 'delivered', label: ord.exportColDelivered },
        { key: 'price', label: ord.exportColPrice },
        { key: 'disc', label: ord.exportColDisc },
        { key: 'total', label: ord.exportColTotal },
      ],
      rows: (order.items || []).map((item) => ({
        product: item.productName,
        qty: formatProductQuantity(Number(item.quantityM2), item),
        delivered: formatProductQuantity(Number(item.deliveredM2 || 0), item),
        price: fmt(item.unitPrice),
        disc: item.discountAmount ? `-${fmt(item.discountAmount)}` : '—',
        total: fmt(item.totalPrice),
      })),
      fileName: `order-${order.orderNumber}`,
      permission: 'orders.export',
    };
    setDocPreview({
      title: salesTpl(ord.exportPreviewTemplate, { number: order.orderNumber }),
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  /* ---------------- Contextual actions (state + permission aware) ---------------- */

  const status = order?.status;
  const actions: DocumentShellAction[] = useMemo(() => {
    if (!order) return [];
    const s = order.status;
    return [
      {
        id: 'print', label: ord.actPrintDoc, icon: Printer, tone: 'neutral',
        visible: docVisible('print'), onClick: printOrder,
      },
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: PermissionService.can(user, 'orders.export'), onClick: exportOrder,
      },
      {
        id: 'whatsapp', label: ord.actShareDoc, icon: MessageCircle, tone: 'success',
        visible: docVisible('share'), onClick: shareOnWhatsApp,
      },
      {
        id: 'delivery', label: ord.actDeliverDoc, icon: PackageCheck, tone: 'primary',
        visible: canUpdate && docVisible('delivery') && ['CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(s),
        onClick: openDelivery,
      },
      {
        id: 'advance', label: s === 'PENDING' ? getOrderActionLabels().confirm : getOrderActionLabels().start,
        icon: ChevronLeft, tone: 'primary',
        visible: canApprove && docVisible('advance') && ['PENDING', 'CONFIRMED'].includes(s),
        onClick: advance,
      },
      {
        id: 'hold', label: ord.actHold, icon: Pause, tone: 'warning',
        visible: canApprove && docVisible('hold') && ['CONFIRMED', 'PROCESSING'].includes(s),
        onClick: () => setStatus('ON_HOLD'),
      },
      {
        id: 'resume-confirmed', label: ord.actResumeConfirmed, icon: Play, tone: 'neutral',
        visible: canApprove && docVisible('hold') && s === 'ON_HOLD',
        onClick: () => setStatus('CONFIRMED'),
      },
      {
        id: 'resume-processing', label: ord.actResumeProcessing, icon: Play, tone: 'primary',
        visible: canApprove && docVisible('hold') && s === 'ON_HOLD',
        onClick: () => setStatus('PROCESSING'),
      },
      {
        id: 'ready', label: ord.actReady, icon: PackageCheck, tone: 'primary',
        visible: canApprove && docVisible('ready') && s === 'PROCESSING',
        onClick: () => setStatus('READY'),
      },
      {
        id: 'unready', label: ord.actUnready, icon: ChevronLeft, tone: 'neutral',
        visible: canApprove && docVisible('ready') && s === 'READY',
        onClick: () => setStatus('PROCESSING'),
      },
      {
        id: 'reschedule', label: ord.actReschedule, icon: CalendarClock, tone: 'neutral',
        visible: canReschedule && docVisible('delivery') && !['COMPLETED', 'CANCELLED'].includes(s),
        onClick: openDeliveryDateEdit,
      },
      {
        id: 'note', label: ord.actNote, icon: StickyNote, tone: 'neutral',
        visible: canUpdate && !!openNote, onClick: openNote,
      },
      {
        id: 'duplicate', label: ord.actDuplicate, icon: Copy, tone: 'neutral',
        visible: canCreate && !['CANCELLED'].includes(s),
        onClick: duplicateOrder,
      },
      {
        id: 'production', label: ord.actProduction, icon: Factory, tone: 'primary',
        visible: canSendToProduction && !['CANCELLED', 'COMPLETED'].includes(s),
        onClick: sendNeedsToProduction,
      },
      {
        id: 'convert', label: ord.actConvertDoc, icon: Receipt, tone: 'success',
        visible: docVisible('convert-to-invoice')
          && isWorkflowActionAllowed('/doc/sales_order', 'convert-to-invoice', s)
          && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(s)
          && order.billingStatus !== 'INVOICED',
        onClick: openConvert,
      },
      {
        id: 'cancel', label: ord.actCancelOrder, icon: Ban, tone: 'danger',
        visible: canApprove && docVisible('cancel') && !['COMPLETED', 'CANCELLED'].includes(s),
        confirmMessage: salesTpl(ord.cancelConfirmTemplate, { number: order.orderNumber }),
        onClick: cancelOrder,
      },
      {
        id: 'delete', label: ord.actDeleteCancelled, icon: Trash2, tone: 'danger',
        visible: canDelete && s === 'CANCELLED',
        confirmMessage: salesTpl(ord.deleteCancelledConfirmTemplate, { number: order.orderNumber }),
        onClick: removeCancelled,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, canUpdate, canApprove, canDelete, canSendToProduction, canReschedule, doc, user]);

  /* ---------------- Tabs ---------------- */

  const itemsColumns = [
    {
      key: 'product', header: ord.colProduct,
      render: (item: any) => (
        <span className="font-bold text-ink">
          {item.productName}
          <div className="text-[9px] font-normal text-muted">{item.size} • {item.grade}</div>
        </span>
      ),
    },
    { key: 'qty', header: ord.colQty, render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
    {
      key: 'delivered', header: ord.colDelivered,
      render: (item: any) => {
        const remaining = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
        return (
          <span className="font-mono">
            <span className={remaining <= 0 ? 'font-bold text-success' : 'text-primary'}>
              {formatProductQuantity(Number(item.deliveredM2 || 0), item)}
            </span>
            {remaining > 0 && <div className="text-[9px] text-muted">{salesTpl(ord.colRemainingShortTemplate, { qty: remaining.toFixed(2) })}</div>}
          </span>
        );
      },
    },
    { key: 'boxes', header: ord.colBoxes, render: (item: any) => <span className="font-mono">{item.boxesCount}</span> },
    { key: 'price', header: ord.colPrice, render: (item: any) => <span className="font-mono">{fmt(item.unitPrice)}</span> },
    { key: 'disc', header: ord.colDiscount, render: (item: any) => <span className="font-mono text-danger">{item.discountAmount ? `-${fmt(item.discountAmount)}` : '—'}</span> },
    { key: 'total', header: ord.colTotal, render: (item: any) => <span className="font-bold">{fmt(item.totalPrice)}</span> },
  ];

  const overviewTab = order ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={ord.infoCustomer} value={order.customerName || '—'} sub={order.customerPhone || ''} />
        <Info label={ord.infoExpectedDelivery} value={order.expectedDeliveryDate || '—'} sub={order.invoiceNumber ? salesTpl(ord.infoInvoiceSubTemplate, { number: order.invoiceNumber }) : ord.infoNoInvoice} />
        <Info
          label={ord.infoDeliveryPct}
          value={`${Number(order.totalM2 || 0) > 0 ? Math.round((Number(order.deliveredM2 || 0) / Number(order.totalM2 || 1)) * 100) : 0}%`}
          sub={`${summarizeOrderQuantity(order.items || [], 'deliveredM2')} من ${summarizeOrderQuantity(order.items || [], 'quantityM2')}`}
        />
        <Info label={ord.infoValue} value={fmt(order.totalAmount)} sub={salesTpl(ord.infoLinesCountTemplate, { count: order.items?.length || 0 })} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Info label={ord.infoCollected} value={fmt(order.paidAmount)} sub={order.financialStatus === 'PAID' ? ord.finPaidFull : order.financialStatus === 'PARTIAL' ? ord.finPartial : ord.finNone} />
        <Info label={ord.infoRemaining} value={fmt(order.remainingAmount)} sub={order.financialStatus === 'PAID' ? ord.finBalancePaid : ord.finOwed} />
        <Info label={ord.infoOpsStatus} value={order.deliveryStatus === 'DELIVERED' ? ord.opsDeliveredFull : order.deliveryStatus === 'PARTIAL' ? ord.opsDeliveredPartial : ord.opsNotStarted} sub={order.billingStatus === 'INVOICED' ? salesTpl(ord.opsInvoicedTemplate, { number: order.invoiceNumber || '' }) : ord.opsNotInvoiced} />
      </div>
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
          ariaLabel={ord.detailItemsAria}
          rows={order.items || []}
          rowKey={(item: any) => String(item.id)}
          dense
          minWidth={700}
          tableClassName="text-[11px]"
          columns={itemsColumns}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label={ord.infoSubtotal} value={fmt(order.subtotal)} />
        <Info label={ord.colDiscount} value={fmt(order.discountAmount)} />
        <Info label={ord.infoTax} value={fmt(order.taxAmount)} />
        <Info label={ord.infoShipping} value={fmt(order.shippingCost)} />
      </div>
      {(order.notes || order.deliveryNotes) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {order.notes && <Info label={ord.infoOrderNotes} value={order.notes} />}
          {order.deliveryNotes && <Info label={ord.infoDeliveryNotes} value={order.deliveryNotes} />}
        </div>
      )}
      <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
    </div>
  ) : null;

  const relatedKindLabel = (kind: OrderRelatedDocument['kind']): string =>
    kind === 'QUOTATION' ? ord.relatedKindQuotation
      : kind === 'INVOICE' ? ord.relatedKindInvoice
      : kind === 'DELIVERY' ? ord.relatedKindDelivery
      : ord.relatedKindProduction;

  const attachmentsTab = (
    <div className="space-y-3">
      {canLinkDocs && (
        <div className="flex items-center gap-2">
          <select
            value={linkPick}
            onChange={(e) => setLinkPick(e.target.value)}
            className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
          >
            <option value="">{ord.linkDocPlaceholder}</option>
            {linkableDocs.map((d) => (
              <option key={d.id} value={d.id}>{d.documentNumber} — {d.title}</option>
            ))}
          </select>
          <button
            onClick={linkDocument}
            disabled={!linkPick}
            className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-50"
          >
            {ord.linkDocButton}
          </button>
        </div>
      )}
      {linkedDocs.length === 0 ? (
        <div className="py-10 text-center text-muted text-xs">
          {salesTpl(ord.attachmentsEmptyTemplate, { kind: ord.pageTitleDocGeneric })}{' '}
          <button className="text-primary font-bold underline" onClick={() => navigate('/documents')}>المستندات</button>
        </div>
      ) : (
        <div className="space-y-2">
          {linkedDocs.map((d) => (
            <div key={d.id} className="flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3">
              <div className="min-w-0">
                <div className="text-xs font-black text-ink truncate">{d.documentNumber} — {d.title}</div>
                <div className="text-[10px] text-muted mt-0.5">
                  {DOCUMENT_LINK_TYPE_LABEL[d.linkedType || ''] || d.category} • إصدار {d.currentVersion} • {d.status}
                  {d.expiresAt ? ` • ينتهي ${d.expiresAt}` : ''}
                </div>
              </div>
              <button
                onClick={() => unlinkDocument(d.id)}
                className="px-3 py-1.5 rounded-lg bg-danger-soft text-danger border border-danger-border text-[11px] font-bold shrink-0"
              >
                {ord.unlinkDocButton}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const approvalsTab = approvals === null ? (
    <div className="py-10 text-center text-muted text-xs">{ord.approvalsDenied}</div>
  ) : approvals.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{ord.approvalsEmpty}</div>
  ) : (
    <div className="space-y-2">
      {approvals.map((a) => (
        <div key={a.id} className="bg-surface border border-line rounded-xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{a.requestNumber} — {a.title}</div>
              <div className="text-[10px] text-muted mt-0.5">
                {a.requestedByName || '—'} • {a.createdAt}
                {a.requestedValue != null && ` • ${salesTpl(ord.approvalValueTemplate, { amount: fmt(a.requestedValue) })}`}
              </div>
            </div>
            <span className="text-[11px] font-bold text-primary shrink-0">{APPROVAL_STATUS_LABEL[a.status] || a.status}</span>
          </div>
          {a.decisionNotes && <div className="text-[10px] text-muted mt-1">{ord.approvalNotePrefix}: {a.decisionNotes}</div>}
        </div>
      ))}
    </div>
  );

  const relatedTab = related.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{ord.relatedEmpty}</div>
  ) : (
    <div className="space-y-2">
      {related.map((docItem) => {
        const meta = RELATED_KIND_META[docItem.kind];
        return (
          <button
            key={`${docItem.kind}-${docItem.id}`}
            onClick={() => meta.to && navigate(meta.to)}
            className="w-full flex items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3 text-right hover:border-primary/40 transition"
          >
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{docItem.label}</div>
              <div className="text-[10px] text-muted mt-0.5">{relatedKindLabel(docItem.kind)}{docItem.date ? ` • ${docItem.date}` : ''}</div>
            </div>
            {docItem.status && (
              <StatusBadge
                status={docItem.status}
                label={(() => {
                  try {
                    const label = getOrderStatusLabel(docItem.status as OrderStatus)?.label;
                    return label || docItem.status;
                  } catch {
                    return docItem.status;
                  }
                })()}
              />
            )}
          </button>
        );
      })}
    </div>
  );

  const historyTab = history.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">{ord.historyEmpty}</div>
  ) : (
    <div className="relative pr-6 space-y-4">
      <div className="absolute right-[7px] top-1 bottom-1 w-px bg-line" />
      {history.map((entry) => (
        <div key={entry.id} className="relative">
          <span className="absolute -right-[21px] top-1.5 w-3 h-3 rounded-full bg-primary border-2 border-surface" />
          <div className="bg-surface border border-line rounded-xl px-4 py-3">
            <div className="flex items-center justify-between gap-3">
              <div className="text-xs font-black text-ink">
                {entry.fromStatus ? `${getOrderStatusLabel(entry.fromStatus).label} ← ` : ''}{getOrderStatusLabel(entry.toStatus).label}
              </div>
              <div className="text-[10px] text-muted font-mono">{entry.createdAt}</div>
            </div>
            <div className="text-[10px] text-muted mt-1">
              {entry.createdByName || ord.systemUser}{entry.note ? ` — ${entry.note}` : ''}
            </div>
          </div>
        </div>
      ))}
    </div>
  );

  const commentsTab = (
    <div className="space-y-3">
      <div className="flex gap-2">
        <textarea
          value={commentDraft}
          onChange={(e) => setCommentDraft(e.target.value)}
          rows={2}
          placeholder={ord.commentPlaceholder}
          className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
        />
        <button
          onClick={submitComment}
          disabled={!commentDraft.trim()}
          className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold self-end disabled:opacity-50"
        >
          {ord.commentAddButton}
        </button>
      </div>
      {comments.length === 0 ? (
        <div className="py-8 text-center text-muted text-xs">{ord.commentsEmpty}</div>
      ) : (
        <div className="space-y-2">
          {comments.map((c) => {
            const isOwn = c.userId === user?.id;
            const canEdit = isOwn || PermissionService.can(user, 'documents.manage');
            return (
              <div key={c.id} className="bg-surface border border-line rounded-xl px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-black text-ink">{c.userName || ord.commentUserFallback}</div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-muted font-mono">{c.createdAt}{c.editedAt ? ` ${ord.commentEditedSuffix}` : ''}</span>
                    {canEdit && editingCommentId !== c.id && (
                      <>
                        <button onClick={() => { setEditingCommentId(c.id); setEditingBody(c.body); }} className="text-[10px] text-primary font-bold">{ord.commentEditButton}</button>
                        <button onClick={() => removeComment(c.id)} className="text-[10px] text-danger font-bold">{ord.commentDeleteButton}</button>
                      </>
                    )}
                  </div>
                </div>
                {editingCommentId === c.id ? (
                  <div className="mt-2 flex gap-2">
                    <textarea value={editingBody} onChange={(e) => setEditingBody(e.target.value)} rows={2} className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
                    <button onClick={() => saveCommentEdit(c.id)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-[11px] font-bold self-end">{ord.commentSaveButton}</button>
                    <button onClick={() => setEditingCommentId(null)} className="px-3 py-1.5 bg-surface-sunken text-ink rounded-lg text-[11px] font-bold self-end">{ord.commentCancelButton}</button>
                  </div>
                ) : (
                  <div className="text-xs text-ink mt-1 whitespace-pre-wrap">{c.body}</div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  /* ---------------- Render ---------------- */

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
          { key: 'overview', label: ord.tabOverview, icon: PackageCheck, content: overviewTab },
          { key: 'attachments', label: ord.tabAttachments, icon: Paperclip, badge: linkedDocs.length ? <span className="text-[9px] bg-primary/10 text-primary px-1.5 rounded-full">{linkedDocs.length}</span> : undefined, content: attachmentsTab },
          { key: 'approvals', label: ord.tabApprovals, icon: ShieldCheck, badge: approvals?.length ? <span className="text-[9px] bg-warning-soft text-warning px-1.5 rounded-full">{approvals.length}</span> : undefined, content: approvalsTab },
          { key: 'related', label: ord.tabRelated, icon: Receipt, badge: related.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{related.length}</span> : undefined, content: relatedTab },
          { key: 'history', label: ord.tabHistory, icon: History, badge: history.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{history.length}</span> : undefined, content: historyTab },
          { key: 'comments', label: ord.tabComments, icon: StickyNote, badge: comments.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{comments.length}</span> : undefined, content: commentsTab },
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
