import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';

// ── Accounts Payable (page 59) ───────────────────────────────────────────────
// Read-side aggregation over purchase_invoices / supplier_payments /
// purchase_returns / supplier_claims. Writes stay in the purchasing module
// (invoice posting, payments, returns) — this service exposes the AP view,
// aging and statements without duplicating write paths.

export interface PayableInvoice {
  id: string;
  invoiceNumber: string;
  supplierInvoiceNumber: string | null;
  supplierId: string;
  supplierName: string;
  date: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: string;
  matchingStatus: string | null;
  agingBucket: 'CURRENT' | 'D1_30' | 'D31_60' | 'D61_90' | 'D90_PLUS';
  daysOverdue: number;
}

export interface PayablePayment {
  id: string;
  receiptNumber: string;
  supplierId: string;
  supplierName: string;
  amount: number;
  paymentType: string;
  date: string;
  notes: string | null;
}

export interface SupplierBalance {
  supplierId: string;
  supplierName: string;
  invoiceCount: number;
  totalInvoiced: number;
  totalPaid: number;
  balance: number;
  overdueAmount: number;
  oldestDueDate: string | null;
}

export interface PayablesSummary {
  totalPayables: number;
  overduePayables: number;
  paidThisMonth: number;
  openInvoices: number;
  supplierCount: number;
  aging: { bucket: string; label: string; amount: number; count: number }[];
}

export class PayablesService {
  private db = DatabaseManager.getInstance();

  private actor() {
    return AuthService.requireAuth();
  }

  private num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  private static readonly AGING_LABELS: Record<string, string> = {
    CURRENT: 'غير مستحقة', D1_30: '1–30 يوم', D31_60: '31–60 يوم',
    D61_90: '61–90 يوم', D90_PLUS: 'أكثر من 90 يوم',
  };

  private agingOf(dueDate: string | null, invoiceDate: string): { bucket: PayableInvoice['agingBucket']; daysOverdue: number } {
    const ref = dueDate || invoiceDate;
    const today = new Date().toISOString().slice(0, 10);
    const days = Math.floor((new Date(today).getTime() - new Date(ref).getTime()) / 86400000);
    if (days <= 0) return { bucket: 'CURRENT', daysOverdue: 0 };
    if (days <= 30) return { bucket: 'D1_30', daysOverdue: days };
    if (days <= 60) return { bucket: 'D31_60', daysOverdue: days };
    if (days <= 90) return { bucket: 'D61_90', daysOverdue: days };
    return { bucket: 'D90_PLUS', daysOverdue: days };
  }

  public listPayableInvoices(filters?: { supplierId?: string; status?: string; overdueOnly?: boolean }): PayableInvoice[] {
    this.actor();
    const conds: string[] = [`COALESCE(pi.remaining_amount,0) > 0`];
    const params: any[] = [];
    if (filters?.supplierId) { conds.push(`pi.supplier_id = ?`); params.push(filters.supplierId); }
    if (filters?.status === 'PAID') conds.push(`1=0`);
    else if (filters?.status === 'PARTIAL') conds.push(`pi.payment_status = 'PARTIAL'`);
    else if (filters?.status === 'UNPAID') conds.push(`pi.payment_status IN ('UNPAID','PENDING') OR pi.payment_status IS NULL`);
    const rows = this.db.query<any>(`
      SELECT pi.id, pi.invoice_number, pi.supplier_invoice_number, pi.supplier_id,
        s.name AS supplier_name, pi.date, pi.due_date,
        pi.total_amount / 100.0 AS total_amount, pi.paid_amount / 100.0 AS paid_amount,
        pi.remaining_amount / 100.0 AS remaining_amount, pi.payment_status, pi.matching_status
      FROM purchase_invoices pi
      JOIN suppliers s ON s.id = pi.supplier_id
      WHERE ${conds.join(' AND ')}
      ORDER BY pi.due_date IS NULL, pi.due_date, pi.date DESC
      LIMIT 500`, params);
    let mapped = rows.map((r) => {
      const { bucket, daysOverdue } = this.agingOf(r.due_date, r.date);
      return {
        id: String(r.id), invoiceNumber: String(r.invoice_number),
        supplierInvoiceNumber: r.supplier_invoice_number ?? null,
        supplierId: String(r.supplier_id), supplierName: String(r.supplier_name ?? ''),
        date: String(r.date ?? ''), dueDate: r.due_date ?? null,
        totalAmount: this.num(r.total_amount), paidAmount: this.num(r.paid_amount),
        remainingAmount: this.num(r.remaining_amount),
        paymentStatus: String(r.payment_status ?? 'UNPAID'),
        matchingStatus: r.matching_status ?? null,
        agingBucket: bucket, daysOverdue,
      };
    });
    if (filters?.overdueOnly) mapped = mapped.filter((i) => i.daysOverdue > 0);
    return mapped;
  }

  public listSupplierPayments(filters?: { supplierId?: string; from?: string; to?: string }): PayablePayment[] {
    this.actor();
    const conds: string[] = ['1=1'];
    const params: any[] = [];
    if (filters?.supplierId) { conds.push(`sp.supplier_id = ?`); params.push(filters.supplierId); }
    if (filters?.from) { conds.push(`sp.date >= ?`); params.push(filters.from); }
    if (filters?.to) { conds.push(`sp.date <= ?`); params.push(filters.to); }
    return this.db.query<any>(`
      SELECT sp.id, sp.receipt_number, sp.supplier_id, s.name AS supplier_name,
        sp.amount / 100.0 AS amount, sp.payment_type, sp.date, sp.notes
      FROM supplier_payments sp JOIN suppliers s ON s.id = sp.supplier_id
      WHERE ${conds.join(' AND ')}
      ORDER BY sp.date DESC, sp.created_at DESC LIMIT 500`, params)
      .map((r) => ({
        id: String(r.id), receiptNumber: String(r.receipt_number),
        supplierId: String(r.supplier_id), supplierName: String(r.supplier_name ?? ''),
        amount: this.num(r.amount), paymentType: String(r.payment_type ?? ''),
        date: String(r.date ?? ''), notes: r.notes ?? null,
      }));
  }

  public getSupplierBalances(): SupplierBalance[] {
    this.actor();
    const invoices = this.db.query<any>(`
      SELECT pi.supplier_id, s.name AS supplier_name,
        COUNT(*) AS cnt,
        SUM(pi.total_amount) / 100.0 AS invoiced,
        SUM(pi.paid_amount) / 100.0 AS paid,
        SUM(pi.remaining_amount) / 100.0 AS balance,
        MIN(CASE WHEN COALESCE(pi.remaining_amount,0) > 0 THEN COALESCE(pi.due_date, pi.date) END) AS oldest_due
      FROM purchase_invoices pi JOIN suppliers s ON s.id = pi.supplier_id
      WHERE COALESCE(pi.remaining_amount,0) > 0
      GROUP BY pi.supplier_id, s.name
      ORDER BY balance DESC`, []);
    const today = new Date().toISOString().slice(0, 10);
    return invoices.map((r) => {
      const oldest = r.oldest_due ? String(r.oldest_due).slice(0, 10) : null;
      const overdue = oldest && oldest < today;
      // overdue amount approximated: full balance counts as overdue if oldest due passed
      return {
        supplierId: String(r.supplier_id), supplierName: String(r.supplier_name ?? ''),
        invoiceCount: this.num(r.cnt), totalInvoiced: this.num(r.invoiced),
        totalPaid: this.num(r.paid), balance: this.num(r.balance),
        overdueAmount: overdue ? this.num(r.balance) : 0,
        oldestDueDate: oldest,
      };
    });
  }

  public getPayablesSummary(): PayablesSummary {
    this.actor();
    const invoices = this.listPayableInvoices();
    const monthStart = new Date().toISOString().slice(0, 8) + '01';
    const payments = this.db.query<any>(`
      SELECT COALESCE(SUM(amount),0) / 100.0 AS paid FROM supplier_payments WHERE date >= ?`, [monthStart])[0];
    const aging = (Object.keys(PayablesService.AGING_LABELS) as PayableInvoice['agingBucket'][]).map((b) => {
      const rows = invoices.filter((i) => i.agingBucket === b);
      return {
        bucket: b, label: PayablesService.AGING_LABELS[b],
        amount: rows.reduce((s, i) => s + i.remainingAmount, 0),
        count: rows.length,
      };
    });
    const suppliers = new Set(invoices.map((i) => i.supplierId));
    return {
      totalPayables: invoices.reduce((s, i) => s + i.remainingAmount, 0),
      overduePayables: invoices.filter((i) => i.daysOverdue > 0).reduce((s, i) => s + i.remainingAmount, 0),
      paidThisMonth: this.num(payments?.paid),
      openInvoices: invoices.length,
      supplierCount: suppliers.size,
      aging,
    };
  }

  /** Supplier statement: invoices + payments in a period for one supplier. */
  public getSupplierStatement(supplierId: string): {
    supplierName: string;
    openingBalance: number;
    invoices: PayableInvoice[];
    payments: PayablePayment[];
    closingBalance: number;
  } {
    this.actor();
    const sup = this.db.query<any>(`SELECT name FROM suppliers WHERE id = ?`, [supplierId])[0];
    const invoices = this.listPayableInvoices({ supplierId });
    const payments = this.listSupplierPayments({ supplierId });
    const invoiced = this.db.query<any>(`
      SELECT COALESCE(SUM(total_amount),0) / 100.0 AS t,
             COALESCE(SUM(paid_amount),0) / 100.0 AS p
      FROM purchase_invoices WHERE supplier_id = ?`, [supplierId])[0];
    const totalInvoiced = this.num(invoiced?.t);
    const totalPaid = this.num(invoiced?.p);
    return {
      supplierName: String(sup?.name ?? ''),
      openingBalance: 0,
      invoices, payments,
      closingBalance: totalInvoiced - totalPaid,
    };
  }

  /** Purchase orders issued but not fully received yet: spending that will become payables. */
  public getOpenCommitments(): { orderCount: number; totalAmount: number; overdueDeliveries: number } {
    this.actor();
    try {
      const row = this.db.query<{ c: number; t: number; late: number }>(`
        SELECT COUNT(*) AS c, COALESCE(SUM(total_amount), 0) / 100.0 AS t,
               COALESCE(SUM(CASE WHEN expected_date IS NOT NULL AND expected_date < date('now','localtime') THEN 1 ELSE 0 END), 0) AS late
        FROM purchase_orders WHERE status IN ('SENT','CONFIRMED','PARTIAL')
      `)[0];
      return { orderCount: Number(row?.c || 0), totalAmount: Number(row?.t || 0), overdueDeliveries: Number(row?.late || 0) };
    } catch {
      return { orderCount: 0, totalAmount: 0, overdueDeliveries: 0 };
    }
  }

  public listSuppliers(): { id: string; name: string }[] {
    this.actor();
    return this.db.query<any>(`SELECT id, name FROM suppliers ORDER BY name LIMIT 500`)
      .map((r) => ({ id: String(r.id), name: String(r.name ?? '') }));
  }
}
