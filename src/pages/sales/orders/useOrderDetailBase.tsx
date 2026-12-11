import { routeCall } from '../../../services/domains/lan/LanClientService';
import { documentCommentsDomain, documentsDomain } from '../../../services/domains/lan/routedDomains';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { OrderService, Order, OrderStatus, OrderStatusEntry } from '../../../services/domains/sales/OrderService';
import { createRoutedManufacturingService } from '../../../services/domains/manufacturing/manufacturingLanOps';
import { ApprovalService, type ApprovalRequest } from '../../../services/domains/approvals/ApprovalService';
import { type DocumentComment } from '../../../services/domains/documents/DocumentCommentsService';
import type { EnterpriseDocument } from '../../../types/documents';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { PrintService } from '../../../services/shared/PrintService';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { fmt } from '../../../types/sales/ordersPage';
import { openWhatsAppChat } from '../../../utils/shared/externalLinks';
import { useToast } from '../../../components/ui/Toast';
import { useDocElements } from '../../../hooks/domains/config/useActivityUi';
import type { OrderRelatedDocument } from '../../../services/domains/sales/OrderService/queries';
import type { PaymentType } from '../../../types';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';
import { COMMENT_DOC_TYPE } from './orderDetailHelpers';

export function useOrderDetailBase() {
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

  return {
    advance,
    approvalService,
    approvals,
    canApprove,
    canCreate,
    canDelete,
    canLinkDocs,
    canReschedule,
    canSendToProduction,
    canUpdate,
    cancelOrder,
    commentDraft,
    comments,
    commentsService,
    convertNotes,
    convertPaid,
    convertPaymentType,
    convertTarget,
    copy,
    deliveryDateTarget,
    deliveryDateValue,
    deliveryLines,
    deliveryNote,
    deliveryTarget,
    doc,
    docPreview,
    docVisible,
    documentService,
    editingBody,
    editingCommentId,
    error,
    history,
    id,
    linkPick,
    linkableDocs,
    linkedDocs,
    load,
    loading,
    manufacturingService,
    navigate,
    noteTarget,
    noteText,
    openConvert,
    openDelivery,
    operationalFieldService,
    operationalFieldValues,
    operationalFields,
    ord,
    order,
    printOrder,
    printService,
    refresh,
    related,
    removeCancelled,
    saving,
    service,
    setApprovals,
    setCommentDraft,
    setComments,
    setConvertNotes,
    setConvertPaid,
    setConvertPaymentType,
    setConvertTarget,
    setDeliveryDateTarget,
    setDeliveryDateValue,
    setDeliveryLines,
    setDeliveryNote,
    setDeliveryTarget,
    setDocPreview,
    setEditingBody,
    setEditingCommentId,
    setError,
    setHistory,
    setLinkPick,
    setLinkableDocs,
    setLinkedDocs,
    setLoading,
    setNoteTarget,
    setNoteText,
    setOperationalFieldValues,
    setOperationalFields,
    setOrder,
    setRelated,
    setSaving,
    setStatus,
    shareOnWhatsApp,
    submitDelivery,
    toast,
    user,
  };
}
