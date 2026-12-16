import { routeCall } from '../../../services/domains/lan/LanClientService';
import React from 'react';
import { fmt } from '../../../types/sales/ordersPage';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { salesTpl } from '../../../config/salesActivityCopy';
import { COMMENT_DOC_TYPE } from './orderDetailHelpers';
import type { useOrderDetailBase } from './useOrderDetailBase';

export function useOrderDetailPart2(s: ReturnType<typeof useOrderDetailBase>) {
  const { commentDraft, commentsService, convertNotes, convertPaid, convertPaymentType, convertTarget, deliveryDateTarget, deliveryDateValue, documentService, editingBody, linkPick, manufacturingService, navigate, noteTarget, noteText, ord, order, refresh, service, setCommentDraft, setComments, setConvertTarget, setDeliveryDateTarget, setDeliveryDateValue, setDocPreview, setEditingBody, setEditingCommentId, setLinkPick, setLinkedDocs, setNoteTarget, setNoteText, setSaving, toast } = s;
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

  return {
    duplicateOrder,
    exportOrder,
    linkDocument,
    openDeliveryDateEdit,
    openNote,
    removeComment,
    saveCommentEdit,
    sendNeedsToProduction,
    submitComment,
    submitConvert,
    submitDeliveryDate,
    submitNote,
    unlinkDocument,
  };
}
