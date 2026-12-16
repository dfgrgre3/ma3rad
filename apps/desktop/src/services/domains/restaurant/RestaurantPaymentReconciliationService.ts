import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { round2 } from '@ceramisys/domain-restaurant';

export interface ElectronicTenderRow {
  method: string;
  payments: number;
  total: number;
}

export interface PaymentAnomaly {
  kind: 'MISSING_REFERENCE' | 'DUPLICATE_REFERENCE' | 'GATEWAY_UNMATCHED' | 'GATEWAY_FAILED';
  label: string;
  detail: string;
  amount: number;
  reference: string | null;
  invoiceNumber: string | null;
}

export interface PaymentReconciliationReport {
  range: { from: string | null; to: string | null };
  scope: { level: 'BRANCH' | 'COMPANY'; branchId: string | null };
  /** POS in-store electronic tenders (CARD/WALLET/BANK_TRANSFER) on restaurant invoices (major units). */
  electronicByMethod: ElectronicTenderRow[];
  electronicTotal: number;
  electronicCount: number;
  /** QR gateway transactions in the period (major units). */
  gateway: { succeeded: number; succeededAmount: number; failed: number; pending: number };
  /** Bank settlement batches recorded in the period (major units, company-wide — settlements have no branch). */
  settlements: { batches: number; gross: number; commission: number; tax: number; net: number };
  /** Electronic POS total minus settlement gross (settlements lag collects, so this is informational). */
  settlementVariance: number;
  anomalies: PaymentAnomaly[];
}

/**
 * Reconciles restaurant electronic collections across three sources:
 * POS tenders recorded on invoices (with terminal references), QR gateway
 * transactions, and bank settlement batches. Read-only; anomalies are
 * missing references, reused references, and gateway successes that never
 * landed on an invoice payment.
 */
export class RestaurantPaymentReconciliationService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  public getReport(
    dateFrom?: string,
    dateTo?: string,
    scopeLevel: 'BRANCH' | 'COMPANY' = 'BRANCH',
    branchId?: string,
  ): PaymentReconciliationReport {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.reports.view');
    let scopeBranchId: string | null = null;
    let scope;
    if (scopeLevel === 'COMPANY') {
      scope = this.branchAccess.sqlScope('si.branch_id', undefined, actor, true);
    } else {
      scopeBranchId = branchId || this.branchAccess.getCurrentBranchId(actor);
      this.branchAccess.requireBranchAuthorization(scopeBranchId, actor);
      scope = { clause: 'si.branch_id = ?', params: [scopeBranchId] };
    }
    const params: unknown[] = [...scope.params];
    const clauses = [`si.restaurant_order_id IS NOT NULL`, `si.invoice_status != 'VOID'`, scope.clause];
    if (dateFrom) { clauses.push('date(si.date) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(si.date) <= date(?)'); params.push(dateTo); }
    const electronic = [`p.method IN ('CARD','WALLET','BANK_TRANSFER')`, ...clauses];

    const byMethod = this.db.query<any>(
      `SELECT p.method AS method, COUNT(*) AS payments, COALESCE(SUM(p.amount), 0) AS total
       FROM sales_invoice_payments p
       JOIN sales_invoices si ON si.id = p.invoice_id
       WHERE ${electronic.join(' AND ')}
       GROUP BY p.method ORDER BY total DESC`,
      params,
    ).map((r: any) => ({ method: r.method, payments: r.payments ?? 0, total: round2(Number(r.total) || 0) }));
    const electronicTotal = round2(byMethod.reduce((s, r) => s + r.total, 0));
    const electronicCount = byMethod.reduce((s, r) => s + r.payments, 0);

    const anomalies: PaymentAnomaly[] = [];

    // Electronic tenders recorded without any provider reference.
    for (const r of this.db.query<any>(
      `SELECT si.invoice_number AS invoiceNumber, p.method AS method, p.amount AS amount
       FROM sales_invoice_payments p JOIN sales_invoices si ON si.id = p.invoice_id
       WHERE ${electronic.join(' AND ')} AND (p.reference IS NULL OR TRIM(p.reference) = '')
       ORDER BY si.date DESC LIMIT 10`,
      params,
    )) {
      anomalies.push({
        kind: 'MISSING_REFERENCE', label: `دفع إلكتروني بلا مرجع (${r.method})`,
        detail: `فاتورة ${r.invoiceNumber}`, amount: round2(Number(r.amount) || 0), reference: null, invoiceNumber: r.invoiceNumber ?? null,
      });
    }

    // The same provider reference charged on more than one invoice (legacy rows;
    // billing now refuses duplicates, so any hit here is historic or imported).
    const duplicateClauses = [
      `si.restaurant_order_id IS NOT NULL`,
      `si.invoice_status != 'VOID'`,
      scope.clause,
      `p.method IN ('CARD','WALLET','BANK_TRANSFER')`,
      `p.reference IS NOT NULL`,
      `TRIM(p.reference) != ''`,
    ];
    const duplicateParams = [...scope.params];
    if (dateFrom) { duplicateClauses.push('date(si.date) >= date(?)'); duplicateParams.push(dateFrom); }
    if (dateTo) { duplicateClauses.push('date(si.date) <= date(?)'); duplicateParams.push(dateTo); }
    for (const r of this.db.query<any>(
      `SELECT p.reference AS reference, COUNT(*) AS n, COALESCE(SUM(p.amount), 0) AS total
       FROM sales_invoice_payments p
       JOIN sales_invoices si ON si.id = p.invoice_id
       WHERE ${duplicateClauses.join(' AND ')}
       GROUP BY p.reference HAVING n > 1 ORDER BY total DESC LIMIT 10`,
      duplicateParams,
    )) {
      anomalies.push({
        kind: 'DUPLICATE_REFERENCE', label: 'مرجع دفع مكرر على أكثر من فاتورة',
        detail: `${r.n} تحصيلات بنفس المرجع`, amount: round2(Number(r.total) || 0), reference: r.reference, invoiceNumber: null,
      });
    }

    // QR gateway outcomes in the period (branch-scoped via their order).
    const gscope = scopeLevel === 'COMPANY'
      ? this.branchAccess.sqlScope('o.branch_id', undefined, actor, true)
      : { clause: 'o.branch_id = ?', params: [scopeBranchId!] };
    const gclauses = [gscope.clause];
    const gparams: unknown[] = [...gscope.params];
    if (dateFrom) { gclauses.push('date(t.created_at) >= date(?)'); gparams.push(dateFrom); }
    if (dateTo) { gclauses.push('date(t.created_at) <= date(?)'); gparams.push(dateTo); }
    const grow = this.db.query<any>(
      `SELECT
         SUM(CASE WHEN t.status = 'SUCCEEDED' THEN 1 ELSE 0 END) AS succeeded,
         COALESCE(SUM(CASE WHEN t.status = 'SUCCEEDED' THEN t.amount ELSE 0 END), 0) AS succeededMinor,
         SUM(CASE WHEN t.status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
         SUM(CASE WHEN t.status IN ('PENDING','PROCESSING') THEN 1 ELSE 0 END) AS pending
       FROM restaurant_payment_transactions t
       JOIN restaurant_orders o ON o.id = t.order_id
       WHERE ${gclauses.join(' AND ')}`,
      gparams,
    )[0] ?? {};
    const gateway = {
      succeeded: grow.succeeded ?? 0,
      succeededAmount: round2((Number(grow.succeededMinor) || 0) / 100),
      failed: grow.failed ?? 0,
      pending: grow.pending ?? 0,
    };

    // Gateway successes whose reference never reached an invoice payment row.
    for (const r of this.db.query<any>(
      `SELECT t.order_number AS orderNumber, t.gateway_reference AS reference, t.amount AS amountMinor, t.status AS status
       FROM restaurant_payment_transactions t
       JOIN restaurant_orders o ON o.id = t.order_id
       WHERE ${gclauses.join(' AND ')}
         AND (t.status = 'SUCCEEDED' AND (t.gateway_reference IS NULL OR TRIM(t.gateway_reference) = ''
           OR NOT EXISTS (SELECT 1 FROM sales_invoice_payments p WHERE p.reference = t.gateway_reference))
           OR t.status = 'FAILED')
       ORDER BY t.created_at DESC LIMIT 10`,
      gparams,
    )) {
      anomalies.push({
        kind: r.status === 'FAILED' ? 'GATEWAY_FAILED' : 'GATEWAY_UNMATCHED',
        label: r.status === 'FAILED' ? 'عملية بوابة فاشلة' : 'نجاح بوابة لم يُطابَق على فاتورة',
        detail: `طلب ${r.orderNumber}`, amount: round2((Number(r.amountMinor) || 0) / 100),
        reference: r.reference ?? null, invoiceNumber: null,
      });
    }

    const sscope = scopeLevel === 'COMPANY'
      ? this.branchAccess.sqlScope('ba.branch_id', undefined, actor, true)
      : { clause: 'ba.branch_id = ?', params: [scopeBranchId!] };
    const sclauses: string[] = [sscope.clause];
    const sparams: unknown[] = [...sscope.params];
    if (dateFrom) { sclauses.push('date(s.settlement_date) >= date(?)'); sparams.push(dateFrom); }
    if (dateTo) { sclauses.push('date(s.settlement_date) <= date(?)'); sparams.push(dateTo); }
    const srow = this.db.query<any>(
      `SELECT COUNT(*) AS batches, COALESCE(SUM(s.gross_amount), 0) AS gross,
              COALESCE(SUM(s.commission_amount), 0) AS commission, COALESCE(SUM(s.tax_deduction), 0) AS tax,
              COALESCE(SUM(s.net_amount), 0) AS net
       FROM payment_gateway_settlements s
       JOIN bank_accounts ba ON ba.id = s.bank_account_id
       WHERE ${sclauses.join(' AND ')}`,
      sparams,
    )[0] ?? {};
    const settlements = {
      batches: srow.batches ?? 0,
      gross: round2(Number(srow.gross) || 0),
      commission: round2(Number(srow.commission) || 0),
      tax: round2(Number(srow.tax) || 0),
      net: round2(Number(srow.net) || 0),
    };

    return {
      range: { from: dateFrom ?? null, to: dateTo ?? null },
      scope: { level: scopeLevel, branchId: scopeBranchId },
      electronicByMethod: byMethod,
      electronicTotal,
      electronicCount,
      gateway,
      settlements,
      settlementVariance: round2(electronicTotal - settlements.gross),
      anomalies,
    };
  }
}
