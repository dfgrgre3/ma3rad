import { DatabaseManager } from '../../../database/repositories/databaseManager';
import type { SalesInvoice, SalesInvoiceItem, SalesReturn, SalesReturnItem, PaymentType, CustomerPayment } from '../../../types';
import { BranchAccessService } from '../auth/BranchAccessService';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import type { SalesContext } from './context';
import type { CreateSaleDTO, InvoiceFilters, InvoiceStats, ReturnableItem, ReturnRequestItem, ReturnDisposition, ReturnStats } from '../../../types/sales/serviceTypes';
import {
  fetchInvoiceById,
  fetchInvoiceByIdAsync,
  fetchInvoicePayments,
  fetchInvoicePaymentsAsync,
  fetchInvoiceStats,
  fetchInvoiceStatsAsync,
  fetchInvoicesFiltered,
  fetchInvoicesFilteredAsync,
} from './invoiceQueries';
import { createSalesInvoice } from './invoiceCreation';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { CashShiftPolicyService } from '../finance/CashShiftPolicyService';
import { SettingsService } from '../config/SettingsService';
import { resolveSaleUnits } from './unitResolution';
import { unscaleMoneyRow } from '../../../utils/money';
import { PRODUCT_PRICE_MONEY_FIELDS } from './invoiceCreation/itemPreparation';
import { isServiceProduct } from '../../../utils/products/productUnits';
import {
  deleteInvoicePaymentEntry,
  recordCustomerPaymentAllocationsEntry,
  recordInvoicePaymentComponentsEntry,
  recordInvoicePaymentEntry,
  type InvoicePaymentComponent,
} from './payments';
import { createSaleReturn } from './returns';
import { voidSalesInvoice } from './invoiceVoid';
import {
  fetchReturnableItems,
  fetchReturnById,
  fetchReturnByIdAsync,
  fetchReturnItems,
  fetchReturnItemsAsync,
  fetchReturns,
  fetchReturnsAsync,
  fetchReturnStats,
  fetchReturnStatsAsync,
  fetchTopReturnReasons,
  fetchTopReturnReasonsAsync,
} from './returnQueries';

export type { CreateSaleDTO, InvoiceFilters, InvoiceStats, ReturnableItem, ReturnRequestItem, ReturnDisposition, ReturnStats };

/** A business document linked to a sales invoice (detail-page related tab). */
export interface InvoiceRelatedDocument {
  kind: 'ORDER' | 'RETURN' | 'E_INVOICE';
  id: string;
  number: string;
  label: string;
  status: string | null;
}

export class SalesService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private context(): SalesContext {
    return {
      db: this.db,
      branchAccess: this.branchAccess,
      getInvoiceById: (id: string) => this.readInvoice(id),
    };
  }

  /** Internal invoice read used by mutations; public reads add `sales.view`. */
  private readInvoice(id: string): (SalesInvoice & { items: SalesInvoiceItem[] }) | null {
    return fetchInvoiceById(this.context(), id);
  }

  private requireSalesView(): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.sales.invoices.view');
  }

  // ─── Invoices ───────────────────────────────────────────────────────────────

  public getAllInvoices(search?: string, dateFrom?: string, dateTo?: string): SalesInvoice[] {
    this.requireSalesView();
    return this.getInvoicesFiltered({ search, dateFrom, dateTo }, false);
  }

  public async getAllInvoicesAsync(search?: string, dateFrom?: string, dateTo?: string): Promise<SalesInvoice[]> {
    this.requireSalesView();
    return this.getInvoicesFilteredAsync({ search, dateFrom, dateTo }, false);
  }

  public getInvoicesFiltered(
    filters: InvoiceFilters = {},
    includeVoid = true
  ): (SalesInvoice & { returnedAmount?: number; returnBalanceCredit?: number; itemsCount?: number })[] {
    this.requireSalesView();
    return fetchInvoicesFiltered(this.context(), filters, includeVoid);
  }

  public async getInvoicesFilteredAsync(
    filters: InvoiceFilters = {},
    includeVoid = true
  ): Promise<(SalesInvoice & { returnedAmount?: number; returnBalanceCredit?: number; itemsCount?: number })[]> {
    this.requireSalesView();
    return fetchInvoicesFilteredAsync(this.context(), filters, includeVoid);
  }

  public getStats(filters: InvoiceFilters = {}, includeVoid = true): InvoiceStats {
    this.requireSalesView();
    return fetchInvoiceStats(this.context(), filters, includeVoid);
  }

  public async getStatsAsync(filters: InvoiceFilters = {}, includeVoid = true): Promise<InvoiceStats> {
    this.requireSalesView();
    return fetchInvoiceStatsAsync(this.context(), filters, includeVoid);
  }

  public getInvoiceById(id: string): (SalesInvoice & { items: SalesInvoiceItem[] }) | null {
    this.requireSalesView();
    return this.readInvoice(id);
  }

  public async getInvoiceByIdAsync(id: string): Promise<(SalesInvoice & { items: SalesInvoiceItem[] }) | null> {
    this.requireSalesView();
    return fetchInvoiceByIdAsync(this.context(), id);
  }

  public async createSale(dto: CreateSaleDTO): Promise<SalesInvoice> {
    ModuleRegistryService.assertModuleEnabled('sales');
    // Durable async boundary: the invoice transaction itself stays sync
    // (nested savepoint when a caller already opened a durable one), but the
    // snapshot export + disk write run through the worker/flush instead of
    // freezing the caller on a synchronous full-database export.
    return this.db.executeDurableTransaction(async () => createSalesInvoice(this.context(), dto));
  }

  /** Collect a payment against an unpaid/partially-paid invoice (brief §68/§220). */
  public async recordInvoicePayment(
    invoiceId: string,
    amount: number,
    paymentType: PaymentType = 'CASH',
    registerId?: string,
    shiftId?: string,
    notes = '',
    idempotencyKey?: string,
    paymentDate?: string,
    bankAccountId?: string
  ): Promise<CustomerPayment> {
    ModuleRegistryService.assertModuleEnabled('sales');
    return this.db.executeDurableTransaction(async () =>
      recordInvoicePaymentEntry(this.context(), invoiceId, amount, paymentType, registerId, shiftId, notes, idempotencyKey, paymentDate, bankAccountId));
  }

  /** Record a mixed collection as separate tender receipts and ledger lines in one transaction. */
  public async recordInvoicePaymentComponents(
    invoiceId: string,
    components: InvoicePaymentComponent[],
    registerId?: string,
    shiftId?: string,
    notes = '',
    idempotencyKey?: string,
    paymentDate?: string,
  ): Promise<CustomerPayment[]> {
    ModuleRegistryService.assertModuleEnabled('sales');
    return this.db.executeDurableTransaction(async () =>
      recordInvoicePaymentComponentsEntry(
        this.context(), invoiceId, components, registerId, shiftId, notes, idempotencyKey, paymentDate
      ));
  }

  /** Record one receipt allocated across several open invoices in one transaction. */
  public async recordCustomerPaymentAllocations(
    customerId: string,
    allocations: Array<{ invoiceId: string; amount: number }>,
    paymentType: PaymentType = 'CASH',
    registerId?: string,
    date?: string,
    reference = '',
    notes = '',
    shiftId?: string,
    idempotencyKey?: string,
    bankAccountId?: string,
  ): Promise<{ groupId: string; total: number; receipts: string[] }> {
    ModuleRegistryService.assertModuleEnabled('sales');
    return this.db.executeDurableTransaction(async () =>
      recordCustomerPaymentAllocationsEntry(
        this.context(),
        customerId,
        allocations,
        paymentType,
        registerId,
        date,
        reference,
        notes,
        shiftId,
        idempotencyKey,
        bankAccountId,
      ));
  }

  public getInvoicePayments(invoiceId: string): CustomerPayment[] {
    this.requireSalesView();
    return fetchInvoicePayments(this.context(), invoiceId);
  }

  public async getInvoicePaymentsAsync(invoiceId: string): Promise<CustomerPayment[]> {
    this.requireSalesView();
    return fetchInvoicePaymentsAsync(this.context(), invoiceId);
  }

  public async deleteInvoicePayment(paymentId: string): Promise<void> {
    await this.db.executeDurableTransaction(async () => deleteInvoicePaymentEntry(this.context(), paymentId));
  }

  // ─── Returns ────────────────────────────────────────────────────────────────

  public async returnSale(
    invoiceId: string,
    returnItems: ReturnRequestItem[],
    refundCash = true,
    performedBy = 'usr_admin',
    options: {
      registerId?: string;
      shiftId?: string;
      refundMethod?: 'CASH' | 'CARD' | 'BANK_TRANSFER' | 'BALANCE';
      bankAccountId?: string;
      idempotencyKey?: string;
      approvalId?: string;
    } = {}
  ): Promise<SalesReturn> {
    ModuleRegistryService.assertModuleEnabled('sales');
    return this.db.executeDurableTransaction(async () =>
      createSaleReturn(this.context(), invoiceId, returnItems, refundCash, performedBy, options));
  }

  /**
   * Exchange (swap): return some items from an invoice (refunded to customer balance)
   * and sell new items in the same operation. The returned value becomes credit that
   * offsets the new purchase, so the customer's balance nets automatically.
   */
  public async exchangeSale(
    invoiceId: string,
    returnItems: ReturnRequestItem[],
    newItems: CreateSaleDTO['items'],
    performedBy = 'usr_admin',
    options: {
      warehouseId?: string;
      shiftId?: string;
      notes?: string;
      discountPercentage?: number;
      taxPercentage?: number;
    } = {}
  ): Promise<{ return: SalesReturn; invoice: SalesInvoice }> {
    ModuleRegistryService.assertModuleEnabled('sales');
    const ctx = this.context();
    const inv = await fetchInvoiceByIdAsync(ctx, invoiceId);
    if (!inv) throw new Error('الفاتورة الأصلية غير موجودة.');
    const warehouseId = options.warehouseId || inv.warehouseId;

    return this.db.executeDurableTransaction(async () => {
      // 1. Return selected items, refunding to customer balance (credit).
      const ret = createSaleReturn(ctx, invoiceId, returnItems, false, performedBy, {
        refundMethod: 'BALANCE',
        shiftId: options.shiftId,
      });

      // 2. Create a new sale for the replacement items on credit.
      const newInvoice = createSalesInvoice(ctx, {
        customerId: inv.customerId,
        warehouseId,
        shiftId: options.shiftId,
        items: newItems,
        paidAmount: 0,
        paymentType: 'CREDIT',
        discountPercentage: options.discountPercentage,
        taxPercentage: options.taxPercentage,
        notes: options.notes || `استبدال من فاتورة ${inv.invoiceNumber}`,
        performedBy,
      });

      return { return: ret, invoice: newInvoice };
    });
  }

  /** Void a completed sales invoice with full reversal (brief §67/§220). */
  public async voidInvoice(invoiceId: string, reason: string): Promise<SalesInvoice> {
    return this.db.executeDurableTransaction(async () => voidSalesInvoice(this.context(), invoiceId, reason));
  }

  public getReturns(search = '', dateFrom?: string, dateTo?: string): (SalesReturn & { customerName: string; invoiceNumber: string })[] {
    this.requireSalesView();
    return fetchReturns(this.context(), search, dateFrom, dateTo);
  }

  public async getReturnsAsync(search = '', dateFrom?: string, dateTo?: string): Promise<(SalesReturn & { customerName: string; invoiceNumber: string })[]> {
    this.requireSalesView();
    return fetchReturnsAsync(this.context(), search, dateFrom, dateTo);
  }

  public getReturnById(id: string): (SalesReturn & { items: SalesReturnItem[]; customerName?: string; invoiceNumber?: string }) | null {
    this.requireSalesView();
    return fetchReturnById(this.context(), id);
  }

  public async getReturnByIdAsync(id: string): Promise<(SalesReturn & { items: SalesReturnItem[]; customerName?: string; invoiceNumber?: string }) | null> {
    this.requireSalesView();
    return fetchReturnByIdAsync(this.context(), id);
  }

  public getReturnsStats(): ReturnStats {
    this.requireSalesView();
    return fetchReturnStats(this.context());
  }

  public async getReturnsStatsAsync(): Promise<ReturnStats> {
    this.requireSalesView();
    return fetchReturnStatsAsync(this.context());
  }

  public getTopReturnReasons(limit = 5): { reason: string; count: number; amount: number }[] {
    this.requireSalesView();
    return fetchTopReturnReasons(this.context(), limit);
  }

  public async getTopReturnReasonsAsync(limit = 5): Promise<{ reason: string; count: number; amount: number }[]> {
    this.requireSalesView();
    return fetchTopReturnReasonsAsync(this.context(), limit);
  }

  public getReturnItems(returnId: string): SalesReturnItem[] {
    this.requireSalesView();
    return fetchReturnItems(this.context(), returnId);
  }

  public async getReturnItemsAsync(returnId: string): Promise<SalesReturnItem[]> {
    this.requireSalesView();
    return fetchReturnItemsAsync(this.context(), returnId);
  }

  /** Remaining returnable quantity per product for an invoice, after prior returns. */
  public getReturnableItems(invoiceId: string): ReturnableItem[] {
    this.requireSalesView();
    return fetchReturnableItems(this.context(), invoiceId);
  }

  /** Audit trail for the invoice detail page history tab. */
  public getInvoiceAuditTrail(invoiceId: string): Array<{ id: string; action: string; userName: string | null; details: string | null; createdAt: string }> {
    this.requireSalesView();
    return this.db.query<any>(
      `SELECT id, action, user_name AS userName, new_values AS details, created_at AS createdAt
       FROM audit_logs WHERE module = 'SALES' AND record_id = ?
       ORDER BY created_at ASC, rowid ASC`,
      [invoiceId]
    ).map((r) => ({
      id: r.id,
      action: r.action,
      userName: r.userName ?? null,
      details: r.details ?? null,
      createdAt: r.createdAt,
    }));
  }

  /** Linked business documents: source sales order, returns, e-invoice. */
  public getInvoiceRelatedDocuments(invoiceId: string): InvoiceRelatedDocument[] {
    this.requireSalesView();
    const related: InvoiceRelatedDocument[] = [];

    const invoice = this.db.query<any>(
      `SELECT id, order_id AS orderId FROM sales_invoices WHERE id = ?`, [invoiceId]
    )[0];
    if (!invoice?.orderId) return this.collectInvoiceRelatedExtras(invoiceId, related);

    const order = this.db.query<any>(
      `SELECT id, order_number, status FROM orders WHERE id = ?`, [invoice.orderId]
    )[0];
    if (order) {
      related.push({
        kind: 'ORDER', id: order.id, number: order.order_number,
        label: `أمر البيع ${order.order_number}`, status: order.status ?? null,
      });
    }
    return this.collectInvoiceRelatedExtras(invoiceId, related);
  }

  private collectInvoiceRelatedExtras(invoiceId: string, related: InvoiceRelatedDocument[]): InvoiceRelatedDocument[] {
    for (const ret of this.db.query<any>(
      `SELECT id, return_number FROM sales_returns WHERE original_invoice_id = ? ORDER BY created_at`,
      [invoiceId]
    )) {
      related.push({
        kind: 'RETURN', id: ret.id, number: ret.return_number,
        label: `مرتجع مبيعات ${ret.return_number}`, status: null,
      });
    }
    return related;
  }
}
