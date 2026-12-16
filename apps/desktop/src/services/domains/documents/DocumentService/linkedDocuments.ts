import { AuthService } from '../../auth/AuthService';
import { PermissionService } from '../../auth/PermissionService';
import { ModuleRegistryService } from '../../config/ModuleRegistryService';
import type { DocumentLinkOption, DocumentLinkType, EnterpriseDocument } from '../../../../types/documents';
import { MODULE_ID } from './validation';
import { mapDocument } from './mapping';
import { ContractOperations } from './contracts';

const LINK_TYPES: DocumentLinkType[] = [
  'CUSTOMER', 'SUPPLIER', 'SALES_INVOICE', 'PURCHASE_INVOICE',
  'SALES_ORDER', 'PURCHASE_ORDER', 'PRODUCTION_ORDER', 'QUOTATION', 'DELIVERY', 'GOODS_RECEIPT', 'PURCHASE_REQUEST', 'PRODUCT', 'EMPLOYEE', 'WORK_CENTER',
];

/** Document ↔ business-record linking (page 86 "ربط بمستند"). */
export abstract class DocumentLinkOperations extends ContractOperations {
  public static readonly LINK_TYPES = LINK_TYPES;

  /** Candidate records a document can be linked to, per link type. */
  public getLinkOptions(linkType: DocumentLinkType): DocumentLinkOption[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.documents.documents.view');
    ModuleRegistryService.assertModuleEnabled(MODULE_ID);
    switch (linkType) {
      case 'CUSTOMER':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, name AS label FROM customers WHERE is_active = 1 ORDER BY name LIMIT 500`
        );
      case 'SUPPLIER':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, name AS label FROM suppliers WHERE is_active = 1 ORDER BY name LIMIT 500`
        );
      case 'SALES_INVOICE':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, invoice_number || ' — ' || COALESCE(c.name, '') AS label
           FROM sales_invoices si LEFT JOIN customers c ON c.id = si.customer_id
           ORDER BY si.created_at DESC LIMIT 300`
        );
      case 'PURCHASE_INVOICE':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, invoice_number || ' — ' || COALESCE(s.name, '') AS label
           FROM purchase_invoices pi LEFT JOIN suppliers s ON s.id = pi.supplier_id
           ORDER BY pi.created_at DESC LIMIT 300`
        );
      case 'SALES_ORDER':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, order_number || ' — ' || COALESCE(c.name, '') AS label
           FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
           ORDER BY o.created_at DESC LIMIT 300`
        );
      case 'PURCHASE_ORDER':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, order_number || ' — ' || COALESCE(s.name, '') AS label
           FROM purchase_orders po LEFT JOIN suppliers s ON s.id = po.supplier_id
           ORDER BY po.created_at DESC LIMIT 300`
        );
      case 'PRODUCTION_ORDER':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, order_number || ' — ' || COALESCE(p.name, '') AS label
           FROM production_orders po LEFT JOIN products p ON p.id = po.product_id
           ORDER BY po.created_at DESC LIMIT 300`
        );
      case 'QUOTATION':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, quotation_number || ' — ' || COALESCE(customer_name, '') AS label
           FROM quotations
           ORDER BY created_at DESC LIMIT 300`
        );
      case 'DELIVERY':
        return this.db.query<DocumentLinkOption>(
          `SELECT dl.id, dl.delivery_number || ' — ' || COALESCE(c.name, '') AS label
           FROM deliveries dl JOIN customers c ON c.id = dl.customer_id
           ORDER BY dl.created_at DESC LIMIT 300`
        );
      case 'GOODS_RECEIPT':
        return this.db.query<DocumentLinkOption>(
          `SELECT g.id, g.grn_number || ' — ' || COALESCE(s.name, '') AS label
           FROM goods_receipt_notes g LEFT JOIN suppliers s ON s.id = g.supplier_id
           ORDER BY g.created_at DESC LIMIT 300`
        );
      case 'PURCHASE_REQUEST':
        return this.db.query<DocumentLinkOption>(
          `SELECT pr.id, pr.request_number || ' — ' || COALESCE(u.full_name, '') AS label
           FROM purchase_requests pr LEFT JOIN users u ON u.id = pr.requested_by
           ORDER BY pr.created_at DESC LIMIT 300`
        );
      case 'PRODUCT':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, name AS label FROM products WHERE is_active = 1 ORDER BY name LIMIT 500`
        );
      case 'EMPLOYEE':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, full_name AS label FROM employees WHERE is_active = 1 ORDER BY full_name LIMIT 500`
        );
      case 'WORK_CENTER':
        return this.db.query<DocumentLinkOption>(
          `SELECT id, name AS label FROM work_centers ORDER BY name LIMIT 300`
        );
      default:
        return [];
    }
  }

  /** Attach (or re-point) a document to a business record. */
  public linkDocument(documentId: string, linkType: DocumentLinkType, linkedId: string): EnterpriseDocument {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.documents.documents.update');
    ModuleRegistryService.assertModuleEnabled(MODULE_ID);
    if (!LINK_TYPES.includes(linkType)) throw new Error('نوع الربط غير مدعوم.');
    const document = this.getDocument(documentId);
    if (document.status === 'ARCHIVED') throw new Error('لا يمكن ربط مستند مؤرشف.');
    const option = this.getLinkOptions(linkType).find((o) => o.id === linkedId);
    if (!option) throw new Error('السجل المحدد للربط غير موجود.');

    this.db.executeTransaction((tx) => {
      tx.run(
        `UPDATE enterprise_documents SET linked_type = ?, linked_id = ?, linked_label = ?, updated_at = ? WHERE id = ?`,
        [linkType, linkedId, option.label, new Date().toISOString(), documentId]
      );
      this.recordEvent('DOCUMENT', documentId, 'LINKED', actor, {
        linkType, linkedId, linkedLabel: option.label,
      });
    });
    this.audit('ربط مستند بسجل', 'DOCUMENTS', documentId, actor,
      { linkedType: document.linkedType ?? null, linkedId: document.linkedId ?? null },
      { linkType, linkedId, linkedLabel: option.label });
    return this.getDocument(documentId);
  }

  public unlinkDocument(documentId: string): EnterpriseDocument {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.documents.documents.update');
    ModuleRegistryService.assertModuleEnabled(MODULE_ID);
    const document = this.getDocument(documentId);
    this.db.executeTransaction((tx) => {
      tx.run(
        `UPDATE enterprise_documents SET linked_type = NULL, linked_id = NULL, linked_label = NULL, updated_at = ? WHERE id = ?`,
        [new Date().toISOString(), documentId]
      );
      this.recordEvent('DOCUMENT', documentId, 'UNLINKED', actor, {
        previous: { linkType: document.linkedType ?? null, linkedId: document.linkedId ?? null },
      });
    });
    this.audit('إلغاء ربط مستند', 'DOCUMENTS', documentId, actor,
      { linkedType: document.linkedType ?? null, linkedId: document.linkedId ?? null }, null);
    return this.getDocument(documentId);
  }

  /** All documents attached to a business record (used by entity pages). */
  public getDocumentsForLink(linkType: DocumentLinkType, linkedId: string): EnterpriseDocument[] {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.documents.documents.view');
    ModuleRegistryService.assertModuleEnabled(MODULE_ID);
    const rows = this.db.query<any>(
      `SELECT d.* FROM enterprise_documents d
       WHERE d.linked_type = ? AND d.linked_id = ?
       ORDER BY d.updated_at DESC LIMIT 200`,
      [linkType, linkedId]
    );
    return rows.map(mapDocument);
  }
}
