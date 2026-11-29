import type { DatabaseManager } from '../../../database/repositories/databaseManager';

export interface ApprovalRequestScope {
  companyId: string | null;
  siteId: string | null;
  projectId: string | null;
}

/**
 * يحسم company_id/site_id/project_id لطلب اعتماد انطلاقًا من المرجع
 * المرتبط (أو فرعه كخيار أخير). القيم NULL تعني «غير محدد» — لا تُخترع
 * شركة من فرع غير مربوط بشركة.
 */
export function resolveApprovalRequestScope(
  db: DatabaseManager,
  input: { referenceType?: string | null; referenceId?: string | null; branchId?: string | null }
): ApprovalRequestScope {
  const refType = input.referenceType?.toUpperCase();
  const refId = input.referenceId;

  if (refType && refId) {
    const direct = resolveFromReference(db, refType, refId);
    if (direct) return direct;
  }
  return resolveFromBranch(db, input.branchId ?? null);
}

function resolveFromReference(
  db: DatabaseManager,
  refType: string,
  refId: string
): ApprovalRequestScope | null {
  const pick = (row: any): ApprovalRequestScope | null =>
    row ? {
      companyId: row.companyId ?? row.company_id ?? null,
      siteId: row.siteId ?? row.site_id ?? null,
      projectId: row.projectId ?? row.project_id ?? null,
    } : null;

  switch (refType) {
    case 'PROJECT':
      return pick(db.query<any>(
        'SELECT company_id AS companyId, site_id AS siteId, NULL AS projectId FROM projects WHERE id = ?', [refId]
      )[0]);
    case 'PRODUCTION_ORDER':
    case 'MANUFACTURING_ORDER':
      return pick(db.query<any>(
        'SELECT company_id AS companyId, site_id AS siteId, project_id AS projectId FROM production_orders WHERE id = ?', [refId]
      )[0]);
    case 'SALES_INVOICE':
    case 'INVOICE':
      return pick(db.query<any>(
        `SELECT b.company_id AS companyId, NULL AS siteId, NULL AS projectId
         FROM sales_invoices si JOIN branches b ON b.id = si.branch_id
 WHERE si.id = ?`, [refId]
      )[0]) ?? fallbackCompanyViaBranch(db, 'sales_invoices', 'branch_id', refId);
    case 'PURCHASE_INVOICE':
    case 'PURCHASE':
      return pick(db.query<any>(
        `SELECT b.company_id AS companyId, NULL AS siteId, NULL AS projectId
         FROM purchase_invoices pi JOIN branches b ON b.id = pi.branch_id
 WHERE pi.id = ?`, [refId]
      )[0]) ?? fallbackCompanyViaBranch(db, 'purchase_invoices', 'branch_id', refId);
    case 'STOCK_ADJUSTMENT': {
      // reference_id قد يكون معرّف تسوية (طلبات المخزون) أو حركة مخزون
      // (طلبات الإنشاء اليدوية) — جرّب الاثنين قبل الرجوع للفرع.
      const adjustment = pick(db.query<any>(
        `SELECT b.company_id AS companyId, NULL AS siteId, NULL AS projectId
         FROM stock_adjustments sa JOIN warehouses w ON w.id = sa.warehouse_id
         LEFT JOIN branches b ON b.id = w.branch_id
 WHERE sa.id = ?`, [refId]
      )[0]);
      if (adjustment) return adjustment;
      const transaction = pick(db.query<any>(
        `SELECT b.company_id AS companyId, NULL AS siteId, NULL AS projectId
         FROM inventory_transactions it JOIN warehouses w ON w.id = it.warehouse_id
         LEFT JOIN branches b ON b.id = w.branch_id
 WHERE it.id = ?`, [refId]
      )[0]);
      return transaction;
    }
    case 'PURCHASE_REQUEST':
      return pick(db.query<any>(
        `SELECT b.company_id AS companyId, NULL AS siteId, NULL AS projectId
         FROM purchase_requests pr JOIN branches b ON b.id = pr.branch_id
 WHERE pr.id = ?`, [refId]
      )[0]);
    case 'CONTRACT':
      return pick(db.query<any>(
        'SELECT company_id AS companyId, NULL AS siteId, NULL AS projectId FROM enterprise_contracts WHERE id = ?', [refId]
      )[0]);
    case 'DOCUMENT':
      return pick(db.query<any>(
        'SELECT company_id AS companyId, NULL AS siteId, NULL AS projectId FROM enterprise_documents WHERE id = ?', [refId]
      )[0]);
    default:
      return null;
  }
}

function fallbackCompanyViaBranch(
  db: DatabaseManager,
  table: string,
  branchColumn: string,
  refId: string
): ApprovalRequestScope | null {
  const allowed = new Set(['sales_invoices', 'purchase_invoices']);
  if (!allowed.has(table)) return null;
  const row = db.query<any>(
    `SELECT b.company_id AS companyId FROM ${table} t JOIN branches b ON b.id = t.${branchColumn} WHERE t.id = ?`,
    [refId]
  )[0];
  return row ? { companyId: row.companyId ?? null, siteId: null, projectId: null } : null;
}

function resolveFromBranch(db: DatabaseManager, branchId: string | null): ApprovalRequestScope {
  if (!branchId) return { companyId: null, siteId: null, projectId: null };
  const row = db.query<{ companyId: string | null }>(
    'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId]
  )[0];
  return { companyId: row?.companyId ?? null, siteId: null, projectId: null };
}
