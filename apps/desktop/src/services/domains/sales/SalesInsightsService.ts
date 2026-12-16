import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';

/**
 * Sales insight queries for the sales hub pages (credit-control aging and
 * rep performance). All access is enforced here at the service layer —
 * pages must not query these tables directly.
 */

export interface CustomerAgingRow {
  customerId: string;
  customerName: string;
  phone: string;
  creditLimit: number;
  totalOutstanding: number;
  bucket0_30: number;
  bucket31_60: number;
  bucket61_90: number;
  bucket90Plus: number;
  openInvoices: number;
}

export interface RepPerformanceRaw {
  repId: string;
  repName: string;
  monthlyTarget: number;
  invoiceCount: number;
  salesTotal: number;
  collectedTotal: number;
  quotationsTotal: number;
  quotationsConverted: number;
}

export class SalesInsightsService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requireSalesView() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'sales.view', '/sales');
    return actor;
  }

  /** Aging buckets of open receivables per customer, branch-scoped. */
  public getCreditAging(): CustomerAgingRow[] {
    this.requireSalesView();
    const scope = this.branchAccess.sqlScope(
      'si.branch_id',
      '(SELECT w.branch_id FROM warehouses w WHERE w.id = si.warehouse_id)',
    );
    const rows = this.db.query<any>(`
      SELECT
        c.id AS customer_id,
        COALESCE(c.name, 'عميل نقدي') AS customer_name,
        COALESCE(c.phone, '') AS phone,
        COALESCE(c.credit_limit, 0) AS credit_limit,
        COUNT(si.id) AS open_invoices,
        COALESCE(SUM(MAX(0, si.total_amount - COALESCE(si.paid_amount, 0))), 0) AS total_outstanding,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(COALESCE(si.due_date, si.created_at)) <= 30
          THEN MAX(0, si.total_amount - COALESCE(si.paid_amount, 0)) ELSE 0 END), 0) AS b_0_30,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(COALESCE(si.due_date, si.created_at)) BETWEEN 31 AND 60
          THEN MAX(0, si.total_amount - COALESCE(si.paid_amount, 0)) ELSE 0 END), 0) AS b_31_60,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(COALESCE(si.due_date, si.created_at)) BETWEEN 61 AND 90
          THEN MAX(0, si.total_amount - COALESCE(si.paid_amount, 0)) ELSE 0 END), 0) AS b_61_90,
        COALESCE(SUM(CASE WHEN julianday('now') - julianday(COALESCE(si.due_date, si.created_at)) > 90
          THEN MAX(0, si.total_amount - COALESCE(si.paid_amount, 0)) ELSE 0 END), 0) AS b_90_plus
      FROM sales_invoices si
      JOIN customers c ON c.id = si.customer_id
      WHERE si.status != 'CANCELLED'
        AND (si.total_amount - COALESCE(si.paid_amount, 0)) > 0.01
        AND ${scope.clause}
      GROUP BY c.id, c.name, c.phone, c.credit_limit
      ORDER BY total_outstanding DESC
    `, scope.params);
    return rows.map((r: any) => ({
      customerId: String(r.customer_id ?? r.customerId),
      customerName: r.customer_name ?? r.customerName,
      phone: r.phone || '—',
      creditLimit: Number(r.credit_limit ?? r.creditLimit ?? 0),
      openInvoices: Number(r.open_invoices ?? r.openInvoices ?? 0),
      totalOutstanding: Number(r.total_outstanding ?? r.totalOutstanding ?? 0),
      bucket0_30: Number(r.b_0_30 ?? r.bucket0_30 ?? 0),
      bucket31_60: Number(r.b_31_60 ?? r.bucket31_60 ?? 0),
      bucket61_90: Number(r.b_61_90 ?? r.bucket61_90 ?? 0),
      bucket90Plus: Number(r.b_90_plus ?? r.bucket90Plus ?? 0),
    }));
  }

  /** Per-rep sales totals + quotation conversion for [dateFrom, dateTo], branch-scoped. */
  public getSalesRepPerformance(dateFrom: string, dateTo: string): RepPerformanceRaw[] {
    this.requireSalesView();
    const scope = this.branchAccess.sqlScope(
      'si.branch_id',
      '(SELECT w.branch_id FROM warehouses w WHERE w.id = si.warehouse_id)',
    );
    const salesRows = this.db.query<any>(`
      SELECT
        COALESCE(si.salesperson_id, si.created_by, 'unassigned') AS rep_id,
        COALESCE(e.full_name, u.full_name, u.username, 'غير محدد') AS rep_name,
        COALESCE(e.monthly_sales_target, 0) AS monthly_target,
        COUNT(si.id) AS invoice_count,
        COALESCE(SUM(si.total_amount), 0) AS sales_total,
        COALESCE(SUM(si.paid_amount), 0) AS collected_total
      FROM sales_invoices si
      LEFT JOIN employees e ON e.id = si.salesperson_id
      LEFT JOIN users u ON u.id = COALESCE(si.salesperson_id, si.created_by)
      WHERE si.status != 'CANCELLED'
        AND date(si.created_at) BETWEEN ? AND ?
        AND ${scope.clause}
      GROUP BY rep_id, rep_name, monthly_target
      ORDER BY sales_total DESC
    `, [dateFrom, dateTo, ...scope.params]);

    const quoteMap = new Map<string, { total: number; converted: number }>();
    try {
      const qRows = this.db.query<any>(
        `SELECT
          COALESCE(created_by, 'unassigned') AS rep_id,
          COUNT(*) AS total_q,
          SUM(CASE WHEN status IN ('CONVERTED', 'ACCEPTED') THEN 1 ELSE 0 END) AS converted_q
        FROM quotations
        WHERE date(created_at) BETWEEN ? AND ?
        GROUP BY rep_id`,
        [dateFrom, dateTo],
      );
      for (const q of qRows) {
        quoteMap.set(String(q.rep_id ?? q.repId), {
          total: Number(q.total_q ?? q.totalQ ?? 0),
          converted: Number(q.converted_q ?? q.convertedQ ?? 0),
        });
      }
    } catch {
      // quotations table may not exist in minimal setups
    }

    return salesRows.map((r: any) => {
      const repId = String(r.rep_id ?? r.repId);
      const q = quoteMap.get(repId) ?? { total: 0, converted: 0 };
      return {
        repId,
        repName: r.rep_name ?? r.repName ?? 'غير محدد',
        monthlyTarget: Number(r.monthly_target ?? r.monthlyTarget ?? 0),
        invoiceCount: Number(r.invoice_count ?? r.invoiceCount ?? 0),
        salesTotal: Number(r.sales_total ?? r.salesTotal ?? 0),
        collectedTotal: Number(r.collected_total ?? r.collectedTotal ?? 0),
        quotationsTotal: q.total,
        quotationsConverted: q.converted,
      };
    });
  }
}

export const salesInsightsService = new SalesInsightsService();
