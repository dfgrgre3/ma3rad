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
import { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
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
  const manufacturingService = useMemo(() => new ManufacturingService(), []);
  const approvalService = useMemo(() => new ApprovalService(), []);
  const commentsService = useMemo(() => new DocumentCommentsService(), []);
  const documentService = useMemo(() => new DocumentService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const operationalFieldService = useMemo(() => new OperationalFieldService(), []);
  const doc = useDocElements('/doc/sales_order');
  const docVisible = (key: string) => doc[key]?.visible !== false;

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
        setError('الطلب غير موجود أو لا تملك صلاحية عرضه.');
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
      setError(err?.message || 'تعذر تحميل الطلب.');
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
    const text =
      `مرحباً ${order.customerName || ''}\nطلبكم رقم ${order.orderNumber} بتاريخ ${order.date}\n` +
      `الإجمالي: ${fmt(order.totalAmount)}\n` +
      (order.expectedDeliveryDate ? `موعد التسليم المتوقع: ${order.expectedDeliveryDate}\n` : '') +
      `شكراً لتعاملكم معنا.`;
    openWhatsAppChat(order.customerPhone || '', text);
  };

  const advance = () => {
    if (!order) return;
    const next: Partial<Record<OrderStatus, OrderStatus>> = {
      PENDING: 'CONFIRMED', CONFIRMED: 'PROCESSING',
    };
    const target = next[order.status];
    if (!target) return;
    try { service.updateStatus(order.id, target); refresh(); toast.success('تم تحديث حالة الطلب.'); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const setStatus = (status: OrderStatus) => {
    if (!order) return;
    try { service.updateStatus(order.id, status); refresh(); toast.success('تم تحديث حالة الطلب.'); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const cancelOrder = () => {
    if (!order) return;
    try { service.cancelOrder(order.id); refresh(); toast.success('تم إلغاء الطلب وتحرير الكميات المحجوزة.'); }
    catch (e: any) { toast.warning(e?.message); }
  };

  const removeCancelled = () => {
    if (!order) return;
    try { service.deleteCancelledOrder(order.id); navigate('/orders'); toast.success('تم حذف الطلب الملغي نهائياً.'); }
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

  const submitDelivery = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryTarget) return;
    const lines = Object.entries(deliveryLines)
      .map(([itemId, quantityM2]) => ({ itemId, quantityM2: Number(quantityM2) || 0 }))
      .filter((line) => line.quantityM2 > 0);
    if (lines.length === 0) return toast.warning('أدخل كمية تسليم أكبر من صفر لبند واحد على الأقل.');
    setSaving(true);
    try {
      service.recordDelivery(deliveryTarget.id, lines, deliveryNote || undefined);
      setDeliveryTarget(null);
      refresh();
      toast.success('تم تسجيل التسليم وتحديث حالة الطلب بنجاح.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تسجيل التسليم.');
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

  const submitConvert = (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertTarget) return;
    setSaving(true);
    try {
      const invoice = service.convertToInvoice(convertTarget.id, {
        paymentType: convertPaymentType,
        paidAmount: Number(convertPaid) || 0,
        notes: convertNotes || undefined,
      });
      setConvertTarget(null);
      refresh();
      toast.success(`تم إصدار الفاتورة ${invoice.invoiceNumber} بنجاح وإتمام الطلب.`);
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إصدار الفاتورة.');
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

  const submitDeliveryDate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!deliveryDateTarget) return;
    setSaving(true);
    try {
      service.updateExpectedDeliveryDate(deliveryDateTarget.id, deliveryDateValue || null);
      setDeliveryDateTarget(null);
      refresh();
      toast.success('تم تحديث موعد التسليم المتوقع.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تحديث موعد التسليم.');
    } finally {
      setSaving(false);
    }
  };

  const openNote = () => {
    if (!order) return;
    setNoteTarget(service.getOrder(order.id) || order);
    setNoteText('');
  };

  const submitNote = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteTarget) return;
    setSaving(true);
    try {
      service.addOrderNote(noteTarget.id, noteText);
      setNoteTarget(null);
      refresh();
      toast.success('تمت إضافة الملاحظة إلى سجل الطلب.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إضافة الملاحظة.');
    } finally {
      setSaving(false);
    }
  };

  const duplicateOrder = () => {
    if (!order) return;
    try {
      const copy = service.duplicateOrder(order.id);
      toast.success('تم إنشاء نسخة من الطلب.', copy.orderNumber);
      navigate(`/orders/${copy.id}`);
    } catch (e: any) {
      toast.warning(e?.message || 'تعذر نسخ الطلب.');
    }
  };

  const sendNeedsToProduction = () => {
    if (!order) return;
    const full = service.getOrder(order.id) || order;
    let created = 0, skipped = 0, failed = 0;
    const errors: string[] = [];
    for (const item of full.items || []) {
      try {
        manufacturingService.createProductionOrderFromSalesItem(item.id, {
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
    if (created > 0) toast.success(`تم إنشاء ${created} أمر إنتاج من احتياجات الطلب.`);
    if (skipped > 0) toast.warning(`${skipped} بند له أمر إنتاج قائم أو بلا قائمة مواد (BOM) — لم يُنشأ جديد.`);
    if (failed > 0) toast.error(errors.slice(0, 3).join(' | ') || 'تعذر إرسال بعض البنود للتخطيط.');
    if (created === 0 && skipped === 0 && failed === 0) toast.warning('لا توجد بنود في الطلب.');
  };

  const submitComment = () => {
    if (!order || !commentDraft.trim()) return;
    try {
      commentsService.add(COMMENT_DOC_TYPE, order.id, commentDraft);
      setCommentDraft('');
      setComments(commentsService.list(COMMENT_DOC_TYPE, order.id));
      toast.success('تمت إضافة التعليق.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إضافة التعليق.');
    }
  };

  const saveCommentEdit = (commentId: string) => {
    try {
      commentsService.edit(commentId, editingBody);
      setEditingCommentId(null);
      setEditingBody('');
      setComments(commentsService.list(COMMENT_DOC_TYPE, order!.id));
    } catch (err: any) {
      toast.error(err?.message || 'تعذر تعديل التعليق.');
    }
  };

  const removeComment = (commentId: string) => {
    if (!window.confirm('حذف هذا التعليق؟')) return;
    try {
      commentsService.remove(commentId);
      setComments(commentsService.list(COMMENT_DOC_TYPE, order!.id));
    } catch (err: any) {
      toast.error(err?.message || 'تعذر حذف التعليق.');
    }
  };

  const linkDocument = () => {
    if (!order || !linkPick) return;
    try {
      documentService.linkDocument(linkPick, 'SALES_ORDER', order.id);
      setLinkPick('');
      setLinkedDocs(documentService.getDocumentsForLink('SALES_ORDER', order.id));
      toast.success('تم ربط المستند بالطلب.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر ربط المستند.');
    }
  };

  const unlinkDocument = (docId: string) => {
    try {
      documentService.unlinkDocument(docId);
      setLinkedDocs(documentService.getDocumentsForLink('SALES_ORDER', order!.id));
      toast.success('تم إلغاء ربط المستند.');
    } catch (err: any) {
      toast.error(err?.message || 'تعذر إلغاء الربط.');
    }
  };

  const exportOrder = () => {
    if (!order) return;
    const options = {
      title: `طلب بيع ${order.orderNumber}`,
      subtitle: `العميل: ${order.customerName || '—'} — التاريخ: ${order.date}`,
      columns: [
        { key: 'product', label: 'الصنف' },
        { key: 'qty', label: 'الكمية' },
        { key: 'delivered', label: 'المسلّم' },
        { key: 'price', label: 'السعر' },
        { key: 'disc', label: 'الخصم' },
        { key: 'total', label: 'الإجمالي' },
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
      title: `معاينة الطلب ${order.orderNumber}`,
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
        id: 'print', label: 'طباعة', icon: Printer, tone: 'neutral',
        visible: docVisible('print'), onClick: printOrder,
      },
      {
        id: 'export', label: 'تصدير', icon: FileSpreadsheet, tone: 'neutral',
        visible: PermissionService.can(user, 'orders.export'), onClick: exportOrder,
      },
      {
        id: 'whatsapp', label: 'واتساب', icon: MessageCircle, tone: 'success',
        visible: docVisible('share'), onClick: shareOnWhatsApp,
      },
      {
        id: 'delivery', label: 'تسجيل تسليم', icon: PackageCheck, tone: 'primary',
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
        id: 'hold', label: 'تعليق مؤقت', icon: Pause, tone: 'warning',
        visible: canApprove && docVisible('hold') && ['CONFIRMED', 'PROCESSING'].includes(s),
        onClick: () => setStatus('ON_HOLD'),
      },
      {
        id: 'resume-confirmed', label: 'استئناف: تأكيد', icon: Play, tone: 'neutral',
        visible: canApprove && docVisible('hold') && s === 'ON_HOLD',
        onClick: () => setStatus('CONFIRMED'),
      },
      {
        id: 'resume-processing', label: 'استئناف: تجهيز', icon: Play, tone: 'primary',
        visible: canApprove && docVisible('hold') && s === 'ON_HOLD',
        onClick: () => setStatus('PROCESSING'),
      },
      {
        id: 'ready', label: 'تحديد كجاهز', icon: PackageCheck, tone: 'primary',
        visible: canApprove && docVisible('ready') && s === 'PROCESSING',
        onClick: () => setStatus('READY'),
      },
      {
        id: 'unready', label: 'إعادة للتجهيز', icon: ChevronLeft, tone: 'neutral',
        visible: canApprove && docVisible('ready') && s === 'READY',
        onClick: () => setStatus('PROCESSING'),
      },
      {
        id: 'reschedule', label: 'تحديث موعد التسليم', icon: CalendarClock, tone: 'neutral',
        visible: canReschedule && docVisible('delivery') && !['COMPLETED', 'CANCELLED'].includes(s),
        onClick: openDeliveryDateEdit,
      },
      {
        id: 'note', label: 'إضافة ملاحظة', icon: StickyNote, tone: 'neutral',
        visible: canUpdate && !!openNote, onClick: openNote,
      },
      {
        id: 'duplicate', label: 'نسخ الطلب', icon: Copy, tone: 'neutral',
        visible: canCreate && !['CANCELLED'].includes(s),
        onClick: duplicateOrder,
      },
      {
        id: 'production', label: 'إرسال لاحتياجات الإنتاج', icon: Factory, tone: 'primary',
        visible: canSendToProduction && !['CANCELLED', 'COMPLETED'].includes(s),
        onClick: sendNeedsToProduction,
      },
      {
        id: 'convert', label: 'إصدار فاتورة وإتمام', icon: Receipt, tone: 'success',
        visible: docVisible('convert-to-invoice')
          && isWorkflowActionAllowed('/doc/sales_order', 'convert-to-invoice', s)
          && ['PENDING', 'CONFIRMED', 'PROCESSING', 'PARTIAL', 'READY'].includes(s)
          && order.billingStatus !== 'INVOICED',
        onClick: openConvert,
      },
      {
        id: 'cancel', label: 'إلغاء الطلب', icon: Ban, tone: 'danger',
        visible: canApprove && docVisible('cancel') && !['COMPLETED', 'CANCELLED'].includes(s),
        confirmMessage: `إلغاء الطلب ${order.orderNumber}؟ سيتم تحرير الكميات المحجوزة من المخزن.`,
        onClick: cancelOrder,
      },
      {
        id: 'delete', label: 'حذف الطلب الملغي', icon: Trash2, tone: 'danger',
        visible: canDelete && s === 'CANCELLED',
        confirmMessage: `حذف الطلب الملغي ${order.orderNumber} نهائياً؟`,
        onClick: removeCancelled,
      },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order, canUpdate, canApprove, canDelete, canSendToProduction, canReschedule, doc, user]);

  /* ---------------- Tabs ---------------- */

  const itemsColumns = [
    {
      key: 'product', header: 'الصنف',
      render: (item: any) => (
        <span className="font-bold text-ink">
          {item.productName}
          <div className="text-[9px] font-normal text-muted">{item.size} • {item.grade}</div>
        </span>
      ),
    },
    { key: 'qty', header: 'الكمية', render: (item: any) => <span className="font-mono">{formatProductQuantity(Number(item.quantityM2), item)}</span> },
    {
      key: 'delivered', header: 'المسلّم',
      render: (item: any) => {
        const remaining = Math.max(0, Number(item.quantityM2) - Number(item.deliveredM2 || 0));
        return (
          <span className="font-mono">
            <span className={remaining <= 0 ? 'font-bold text-success' : 'text-primary'}>
              {formatProductQuantity(Number(item.deliveredM2 || 0), item)}
            </span>
            {remaining > 0 && <div className="text-[9px] text-muted">متبقي {remaining.toFixed(2)}</div>}
          </span>
        );
      },
    },
    { key: 'boxes', header: 'الكراتين', render: (item: any) => <span className="font-mono">{item.boxesCount}</span> },
    { key: 'price', header: 'السعر', render: (item: any) => <span className="font-mono">{fmt(item.unitPrice)}</span> },
    { key: 'disc', header: 'الخصم', render: (item: any) => <span className="font-mono text-danger">{item.discountAmount ? `-${fmt(item.discountAmount)}` : '—'}</span> },
    { key: 'total', header: 'الإجمالي', render: (item: any) => <span className="font-bold">{fmt(item.totalPrice)}</span> },
  ];

  const overviewTab = order ? (
    <div className="space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="العميل" value={order.customerName || '—'} sub={order.customerPhone || ''} />
        <Info label="التسليم المتوقع" value={order.expectedDeliveryDate || '—'} sub={order.invoiceNumber ? `الفاتورة: ${order.invoiceNumber}` : 'لم تُصدر فاتورة'} />
        <Info
          label="نسبة التسليم"
          value={`${Number(order.totalM2 || 0) > 0 ? Math.round((Number(order.deliveredM2 || 0) / Number(order.totalM2 || 1)) * 100) : 0}%`}
          sub={`${summarizeOrderQuantity(order.items || [], 'deliveredM2')} من ${summarizeOrderQuantity(order.items || [], 'quantityM2')}`}
        />
        <Info label="القيمة" value={fmt(order.totalAmount)} sub={`${order.items?.length || 0} بند`} />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <Info label="المحصل" value={fmt(order.paidAmount)} sub={order.financialStatus === 'PAID' ? 'مسدد بالكامل' : order.financialStatus === 'PARTIAL' ? 'تحصيل جزئي' : 'لم يتم التحصيل'} />
        <Info label="المتبقي" value={fmt(order.remainingAmount)} sub={order.financialStatus === 'PAID' ? 'الرصيد مسدد' : 'مستحق على العميل'} />
        <Info label="حالة العملية" value={order.deliveryStatus === 'DELIVERED' ? 'التسليم كامل' : order.deliveryStatus === 'PARTIAL' ? 'تسليم جزئي' : 'لم يبدأ التسليم'} sub={order.billingStatus === 'INVOICED' ? `تمت الفوترة (${order.invoiceNumber || ''})` : 'لم تصدر فاتورة'} />
      </div>
      <div className="border border-line rounded-xl overflow-x-auto">
        <DataTable
          ariaLabel="بنود الطلب"
          rows={order.items || []}
          rowKey={(item: any) => String(item.id)}
          dense
          minWidth={700}
          tableClassName="text-[11px]"
          columns={itemsColumns}
        />
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <Info label="الإجمالي الفرعي" value={fmt(order.subtotal)} />
        <Info label="الخصم" value={fmt(order.discountAmount)} />
        <Info label="الضريبة" value={fmt(order.taxAmount)} />
        <Info label="الشحن" value={fmt(order.shippingCost)} />
      </div>
      {(order.notes || order.deliveryNotes) && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {order.notes && <Info label="ملاحظات الطلب" value={order.notes} />}
          {order.deliveryNotes && <Info label="ملاحظات التسليم" value={order.deliveryNotes} />}
        </div>
      )}
      <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} />
    </div>
  ) : null;

  const attachmentsTab = (
    <div className="space-y-3">
      {canLinkDocs && (
        <div className="flex items-center gap-2">
          <select
            value={linkPick}
            onChange={(e) => setLinkPick(e.target.value)}
            className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
          >
            <option value="">— اختر مستنداً موجوداً لربطه —</option>
            {linkableDocs.map((d) => (
              <option key={d.id} value={d.id}>{d.documentNumber} — {d.title}</option>
            ))}
          </select>
          <button
            onClick={linkDocument}
            disabled={!linkPick}
            className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold disabled:opacity-50"
          >
            ربط
          </button>
        </div>
      )}
      {linkedDocs.length === 0 ? (
        <div className="py-10 text-center text-muted text-xs">
          لا توجد مرفقات مرتبطة — ارفع المستند من صفحة <button className="text-primary font-bold underline" onClick={() => navigate('/documents')}>المستندات</button> ثم اربطه بنوع «أمر بيع».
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
                إلغاء الربط
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const approvalsTab = approvals === null ? (
    <div className="py-10 text-center text-muted text-xs">لا تملك صلاحية عرض طلبات الاعتماد.</div>
  ) : approvals.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا توجد طلبات اعتماد مرتبطة بهذا الطلب.</div>
  ) : (
    <div className="space-y-2">
      {approvals.map((a) => (
        <div key={a.id} className="bg-surface border border-line rounded-xl px-4 py-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-xs font-black text-ink">{a.requestNumber} — {a.title}</div>
              <div className="text-[10px] text-muted mt-0.5">
                {a.requestedByName || '—'} • {a.createdAt}
                {a.requestedValue != null && ` • قيمة ${fmt(a.requestedValue)}`}
              </div>
            </div>
            <span className="text-[11px] font-bold text-primary shrink-0">{APPROVAL_STATUS_LABEL[a.status] || a.status}</span>
          </div>
          {a.decisionNotes && <div className="text-[10px] text-muted mt-1">ملاحظة القرار: {a.decisionNotes}</div>}
        </div>
      ))}
    </div>
  );

  const relatedTab = related.length === 0 ? (
    <div className="py-10 text-center text-muted text-xs">لا توجد مستندات مرتبطة بعد.</div>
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
              <div className="text-[10px] text-muted mt-0.5">{meta.label}{docItem.date ? ` • ${docItem.date}` : ''}</div>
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
    <div className="py-10 text-center text-muted text-xs">لا يوجد سجل حالات بعد.</div>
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
              {entry.createdByName || 'النظام'}{entry.note ? ` — ${entry.note}` : ''}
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
          placeholder="اكتب تعليقاً على هذا الطلب..."
          className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs"
        />
        <button
          onClick={submitComment}
          disabled={!commentDraft.trim()}
          className="px-4 py-2 bg-primary hover:bg-primary text-white rounded-xl text-xs font-bold self-end disabled:opacity-50"
        >
          إضافة
        </button>
      </div>
      {comments.length === 0 ? (
        <div className="py-8 text-center text-muted text-xs">لا توجد تعليقات بعد.</div>
      ) : (
        <div className="space-y-2">
          {comments.map((c) => {
            const isOwn = c.userId === user?.id;
            const canEdit = isOwn || PermissionService.can(user, 'documents.manage');
            return (
              <div key={c.id} className="bg-surface border border-line rounded-xl px-4 py-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[11px] font-black text-ink">{c.userName || 'مستخدم'}</div>
                  <div className="flex items-center gap-2">
                    <span className="text-[10px] text-muted font-mono">{c.createdAt}{c.editedAt ? ' (معدّل)' : ''}</span>
                    {canEdit && editingCommentId !== c.id && (
                      <>
                        <button onClick={() => { setEditingCommentId(c.id); setEditingBody(c.body); }} className="text-[10px] text-primary font-bold">تعديل</button>
                        <button onClick={() => removeComment(c.id)} className="text-[10px] text-danger font-bold">حذف</button>
                      </>
                    )}
                  </div>
                </div>
                {editingCommentId === c.id ? (
                  <div className="mt-2 flex gap-2">
                    <textarea value={editingBody} onChange={(e) => setEditingBody(e.target.value)} rows={2} className="flex-1 px-3 py-2 bg-surface-muted rounded-xl border border-line text-xs" />
                    <button onClick={() => saveCommentEdit(c.id)} className="px-3 py-1.5 bg-primary text-white rounded-lg text-[11px] font-bold self-end">حفظ</button>
                    <button onClick={() => setEditingCommentId(null)} className="px-3 py-1.5 bg-surface-sunken text-ink rounded-lg text-[11px] font-bold self-end">إلغاء</button>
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
        <div className="text-sm font-bold text-muted">{error || 'الطلب غير موجود.'}</div>
        <button onClick={() => navigate('/orders')} className="px-4 py-2 bg-primary text-white rounded-xl text-xs font-bold">العودة للطلبات</button>
      </div>
    );
  }

  const statusLabel = order ? getOrderStatusLabel(order.status).label : undefined;

  return (
    <>
      <DocumentDetailShell
        title={order ? `طلب ${order.orderNumber}` : 'طلب بيع'}
        subtitle={order ? `${order.date} • ${order.warehouseName || ''} • ${order.items?.length || 0} بند` : undefined}
        status={status}
        statusLabel={statusLabel}
        actions={actions}
        onBack={() => navigate('/orders')}
        backLabel="الطلبات"
        loading={loading}
        error={error}
        headerExtra={order ? <OperationalFieldsSummary fields={operationalFields} values={operationalFieldValues} /> : undefined}
        tabs={[
          { key: 'overview', label: 'نظرة عامة', icon: PackageCheck, content: overviewTab },
          { key: 'attachments', label: 'المرفقات', icon: Paperclip, badge: linkedDocs.length ? <span className="text-[9px] bg-primary/10 text-primary px-1.5 rounded-full">{linkedDocs.length}</span> : undefined, content: attachmentsTab },
          { key: 'approvals', label: 'الموافقات', icon: ShieldCheck, badge: approvals?.length ? <span className="text-[9px] bg-warning-soft text-warning px-1.5 rounded-full">{approvals.length}</span> : undefined, content: approvalsTab },
          { key: 'related', label: 'المستندات المرتبطة', icon: Receipt, badge: related.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{related.length}</span> : undefined, content: relatedTab },
          { key: 'history', label: 'سجل الحركة', icon: History, badge: history.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{history.length}</span> : undefined, content: historyTab },
          { key: 'comments', label: 'التعليقات', icon: StickyNote, badge: comments.length ? <span className="text-[9px] bg-surface-sunken text-muted px-1.5 rounded-full">{comments.length}</span> : undefined, content: commentsTab },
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
            <h3 className="text-base font-black text-ink mb-1">تحديث موعد التسليم — {deliveryDateTarget.orderNumber}</h3>
            <p className="text-[11px] text-muted mb-4">العميل: {deliveryDateTarget.customerName || '—'}</p>
            <label className="font-bold text-ink block mb-1 text-xs">موعد التسليم المتوقع</label>
            <input type="date" value={deliveryDateValue} onChange={(e) => setDeliveryDateValue(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line mb-4" />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setDeliveryDateTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">إلغاء</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} حفظ الموعد</button>
            </div>
          </div>
        </form>
      )}

      {/* Order note */}
      {noteTarget && (
        <form onSubmit={submitNote} className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) setNoteTarget(null); }}>
          <div className="bg-surface rounded-2xl border border-line shadow-2xl w-full max-w-md p-6">
            <h3 className="text-base font-black text-ink mb-1">إضافة ملاحظة — {noteTarget.orderNumber}</h3>
            <p className="text-[11px] text-muted mb-4">تُسجَّل الملاحظة في سجل حالات الطلب.</p>
            <textarea rows={3} value={noteText} onChange={(e) => setNoteText(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line mb-4 text-xs" placeholder="مثال: العميل طلب تأخير التسليم أسبوعاً..." />
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setNoteTarget(null)} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl text-xs">إلغاء</button>
              <button type="submit" disabled={saving || !noteText.trim()} className="px-5 py-2 bg-primary hover:bg-primary text-white font-bold rounded-xl text-xs flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} حفظ الملاحظة</button>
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
