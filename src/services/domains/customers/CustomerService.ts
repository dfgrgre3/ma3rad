import { assertRowVersion } from '../../shared/optimisticLock';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import type { Customer, CustomerPayment, PaymentType } from '../../../types';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { round2 } from '../finance/financials';
import { localDateString } from '../../../utils/shared/date';
import { paymentAccountCode, postLedgerEntry } from '../../../database/repositories/ledger';
import { MasterDataSyncService } from '../../../sync/MasterDataSyncService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';
import { getActiveBankAccount, updateBankBalance } from '../sales/paymentAccounts';
import { unscaleMoneyRow } from '../../../utils/money';

const CUSTOMER_MONEY_FIELDS = ['credit_limit','current_balance','total_purchases'] as const;
const CUSTOMER_PAYMENT_MONEY_FIELDS = ['amount'] as const;

export interface CustomerPageFilters {
  customerType?: Customer['customerType'];
  status?: 'ACTIVE' | 'INACTIVE';
  includeTaxNumber?: boolean;
}

function getExistingCustomerPayment(
  prior: CustomerPayment[],
  customerId: string,
  amount: number,
  paymentType: PaymentType,
  register: string,
  shiftId: string | undefined,
  notes: string,
  branchId: string,
  bankAccountId?: string,
): CustomerPayment | undefined {
  if (prior.some((row) => row.branchId !== branchId)) {
    throw new Error('The customer payment idempotency key was already used in another branch.');
  }
  if (!prior.length) return undefined;

  const existingPayment = prior[0];
  if (
    existingPayment.customerId !== customerId ||
    Number(existingPayment.amount) !== amount ||
    existingPayment.paymentType !== paymentType ||
    (existingPayment.registerId || 'cr_main') !== register ||
    (existingPayment.shiftId || null) !== (shiftId || null) ||
    ((existingPayment as any).bankAccountId || null) !== (bankAccountId || null) ||
    (existingPayment.notes || '') !== notes
  ) {
    throw new Error('The customer payment idempotency key was already used for a different request.');
  }
  return {
    id: existingPayment.id,
    receiptNumber: existingPayment.receiptNumber,
    customerId: existingPayment.customerId,
    branchId: existingPayment.branchId,
    amount: existingPayment.amount,
    paymentType: existingPayment.paymentType,
    date: existingPayment.date,
    registerId: existingPayment.registerId,
    shiftId: existingPayment.shiftId,
    notes: existingPayment.notes,
    performedBy: existingPayment.performedBy,
    createdAt: existingPayment.createdAt,
  };
}

export class CustomerService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private sync = new MasterDataSyncService(this.db);

  private buildCustomerListQuery(search?: string): { sql: string; params: any[] } {
    const scope = this.branchAccess.companyScope('company_id');
    let sql = `SELECT * FROM customers WHERE ${scope.clause} AND id <> 'cust_cash'`;
    const params: any[] = [...scope.params];

    if (search && search.trim()) {
      sql += ` AND (name LIKE ? OR phone LIKE ? OR phone2 LIKE ? OR code LIKE ?)`;
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
    }

    sql += ` ORDER BY name ASC`;
    return { sql, params };
  }

  public getAllCustomers(search?: string): Customer[] {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const { sql, params } = this.buildCustomerListQuery(search);
    return this.db.query<Customer>(sql, params)
      .map((row) => unscaleMoneyRow(row, CUSTOMER_MONEY_FIELDS));
  }

  public getCustomerOptions(): Array<{ id: string; name: string; phone: string | null }> {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const scope = this.branchAccess.companyScope('company_id');
    return this.db.query<{ id: string; name: string; phone: string | null }>(
      `SELECT id, name, phone
       FROM customers
       WHERE ${scope.clause} AND id <> 'cust_cash'
       ORDER BY name ASC`,
      scope.params,
    );
  }

  public async getAllCustomersAsync(search?: string): Promise<Customer[]> {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const { sql, params } = this.buildCustomerListQuery(search);
    const rows = await this.db.queryAsync<Customer>(sql, params);
    return rows.map((row) => unscaleMoneyRow(row, CUSTOMER_MONEY_FIELDS));
  }

  private buildCustomersPageWhere(
    search: string,
    fieldFilters: Record<string, string>,
    filters: CustomerPageFilters,
  ): { where: string; params: any[] } {
    const scope = this.branchAccess.companyScope('company_id');
    const params: any[] = [...scope.params];
    let where = ` WHERE ${scope.clause} AND id <> 'cust_cash'`;
    if (search.trim()) {
      where += filters.includeTaxNumber
        ? ' AND (name LIKE ? OR phone LIKE ? OR phone2 LIKE ? OR code LIKE ? OR tax_number LIKE ?)'
        : ' AND (name LIKE ? OR phone LIKE ? OR phone2 LIKE ? OR code LIKE ?)';
      const term = `%${search.trim()}%`;
      params.push(term, term, term, term);
      if (filters.includeTaxNumber) params.push(term);
    }
    if (filters.customerType) {
      where += ' AND customer_type = ?';
      params.push(filters.customerType);
    }
    if (filters.status) {
      where += ' AND is_active = ?';
      params.push(filters.status === 'ACTIVE' ? 1 : 0);
    }
    Object.entries(fieldFilters).forEach(([fieldId, value]) => {
      if (!value) return;
      where += ` AND EXISTS (
        SELECT 1 FROM operational_field_values opfv
        WHERE opfv.entity_type = 'customers' AND opfv.record_id = customers.id
          AND opfv.field_id = ? AND opfv.value LIKE ?
      )`;
      params.push(fieldId, `%${value}%`);
    });
    return { where, params };
  }

  private async queryCustomersPageAsync(
    where: string,
    params: any[],
    page: number,
    pageSize: number,
  ) {
    const safePageSize = Math.min(Math.max(Math.floor(pageSize) || 25, 1), 100);
    const countRows = await this.db.queryAsync<{ total_items: number }>(
      `SELECT COUNT(*) as total_items FROM customers${where}`, params,
    );
    const totalItems = Number(countRows[0]?.total_items ?? (countRows[0] as any)?.totalItems ?? 0);
    const totalPages = Math.max(1, Math.ceil(totalItems / safePageSize));
    const safePage = Math.min(Math.max(Math.floor(page) || 1, 1), totalPages);
    const items = await this.db.queryAsync<Customer>(
      `SELECT * FROM customers${where} ORDER BY name ASC LIMIT ? OFFSET ?`,
      [...params, safePageSize, (safePage - 1) * safePageSize],
    );
    return { items, page: safePage, pageSize: safePageSize, totalItems, totalPages };
  }

  public getCustomersPage(
    search = '',
    page = 1,
    pageSize = 25,
    fieldFilters: Record<string, string> = {},
    filters: CustomerPageFilters = {},
  ) {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const { where, params } = this.buildCustomersPageWhere(search, fieldFilters, filters);
    const pageResult = this.db.queryPage<Customer>(
      `SELECT * FROM customers${where} ORDER BY name ASC`,
      `SELECT COUNT(*) as total_items FROM customers${where}`,
      params, page, pageSize,
    );
    pageResult.items = pageResult.items.map((row) => unscaleMoneyRow(row, CUSTOMER_MONEY_FIELDS));
    return pageResult;
  }

  public async getCustomersPageAsync(
    search = '',
    page = 1,
    pageSize = 25,
    fieldFilters: Record<string, string> = {},
    filters: CustomerPageFilters = {},
  ) {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const { where, params } = this.buildCustomersPageWhere(search, fieldFilters, filters);
    const pageResult = await this.queryCustomersPageAsync(where, params, page, pageSize);
    pageResult.items = pageResult.items.map((row) => unscaleMoneyRow(row, CUSTOMER_MONEY_FIELDS));
    return pageResult;
  }

  public getCustomerById(id: string): Customer | null {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    return this.findCustomerById(id);
  }

  public async getCustomerByIdAsync(id: string): Promise<Customer | null> {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const scope = this.branchAccess.companyScope('company_id');
    const rows = await this.db.queryAsync<Customer>(
      `SELECT * FROM customers WHERE id = ? AND ${scope.clause}`, [id, ...scope.params],
    );
    return rows.length > 0 ? unscaleMoneyRow(rows[0], CUSTOMER_MONEY_FIELDS) : null;
  }

  public getCustomerByPhone(phone: string): Customer | null {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const normalizedPhone = phone.trim().replace(/\s+/g, '');
    if (!normalizedPhone) return null;
    const scope = this.branchAccess.companyScope('company_id');
    return this.db.query<Customer>(
      `SELECT * FROM customers
       WHERE ${scope.clause}
         AND (REPLACE(phone, ' ', '') = ? OR REPLACE(COALESCE(phone2, ''), ' ', '') = ?)
       LIMIT 1`,
      [...scope.params, normalizedPhone, normalizedPhone],
    ).map((row) => unscaleMoneyRow(row, CUSTOMER_MONEY_FIELDS))[0] ?? null;
  }

  public async getCustomerByPhoneAsync(phone: string): Promise<Customer | null> {
    PermissionService.require(AuthService.requireAuth(), 'ui.customers.list.view');
    const normalizedPhone = phone.trim().replace(/\s+/g, '');
    if (!normalizedPhone) return null;
    const scope = this.branchAccess.companyScope('company_id');
    const rows = await this.db.queryAsync<Customer>(
      `SELECT * FROM customers
       WHERE ${scope.clause}
         AND (REPLACE(phone, ' ', '') = ? OR REPLACE(COALESCE(phone2, ''), ' ', '') = ?)
       LIMIT 1`,
      [...scope.params, normalizedPhone, normalizedPhone],
    );
    return rows.length > 0 ? unscaleMoneyRow(rows[0], CUSTOMER_MONEY_FIELDS) : null;
  }

  private findCustomerById(id: string): Customer | null {
    const scope = this.branchAccess.companyScope('company_id');
    const rows = this.db.query<Customer>(`SELECT * FROM customers WHERE id = ? AND ${scope.clause}`, [id, ...scope.params]);
    return rows.length > 0 ? unscaleMoneyRow(rows[0], CUSTOMER_MONEY_FIELDS) : null;
  }

  /** Async twin of findCustomerById for pre-transaction reads inside async mutations. */
  private async findCustomerByIdAsync(id: string): Promise<Customer | null> {
    const scope = this.branchAccess.companyScope('company_id');
    const rows = await this.db.queryAsync<Customer>(`SELECT * FROM customers WHERE id = ? AND ${scope.clause}`, [id, ...scope.params]);
    return rows.length > 0 ? unscaleMoneyRow(rows[0], CUSTOMER_MONEY_FIELDS) : null;
  }

  public async createCustomer(customer: Omit<Customer, 'id' | 'code' | 'createdAt' | 'updatedAt' | 'totalPurchases' | 'currentBalance'> & { code?: string; initialBalance?: number }, _performedBy = 'usr_admin'): Promise<Customer> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.customers.list.create');
    const cleanName = String(customer.name || '').trim();
    if (!cleanName) throw new Error('اسم العميل مطلوب.');
    customer.name = cleanName;
    if (!String(customer.phone || '').trim()) throw new Error('رقم هاتف العميل مطلوب.');
    const existing = this.db.query('SELECT id FROM customers WHERE name = ?', [cleanName]);
    if (existing.length > 0) throw new Error('اسم العميل مسجل مسبقاً.');
    const id = `cust_${uuidv4().substring(0, 8)}`;
    const requestedCode = customer.code?.trim();

    return await this.db.executeDurableTransaction(async (sqliteDb) => {
      let code = requestedCode;
      if (!code) {
        do {
          code = sqliteDb.nextNumber('CUST');
        } while (sqliteDb.query('SELECT id FROM customers WHERE code = ?', [code]).length > 0);
      }

      sqliteDb.run(`
        INSERT INTO customers (
          id, code, name, phone, phone2, email, contact_person, website, national_id, address, city,
          customer_type, credit_limit, payment_terms_days, current_balance, total_purchases, notes, company_id, branch_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ?, ROUND(?*100), 0, ?, ?, ?)
      `, [
        id, code, customer.name, customer.phone, customer.phone2 || null,
        customer.email || null, customer.contactPerson || null, customer.website || null,
        customer.nationalId || null, customer.address || null, customer.city || null,
        customer.customerType || 'RETAIL', customer.creditLimit || 0, customer.paymentTermsDays || 0, customer.initialBalance || 0,
        customer.notes || null,
        sqliteDb.query<{ companyId: string | null }>(
          `SELECT company_id AS companyId FROM branches WHERE id = ?`,
          [this.branchAccess.getCurrentBranchId(actor)]
        )[0]?.companyId ?? (this.branchAccess.getAccessibleCompanyIds(actor) || ['cmp_main'])[0],
        this.branchAccess.getCurrentBranchId(actor)
      ]);
      this.sync.capture(sqliteDb, 'customer', id, 'CREATE');

      sqliteDb.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, 'المدير', 'إضافة عميل جديد', 'CUSTOMERS', ?, ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, actor.id, id, JSON.stringify(customer)]);

      return this.findCustomerById(id)!;
    });
  }

  public async deleteCustomer(id: string): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.customers.list.delete');
    const existing = this.getCustomerById(id);
    if (!existing) throw new Error('العميل غير موجود.');
    const balance = Number(existing.currentBalance || 0);
    if (Math.abs(balance) > 1e-6) throw new Error('لا يمكن حذف عميل لديه رصيد.');
    const invoices = this.db.query<{ c: number }>('SELECT COUNT(*) AS c FROM sales_invoices WHERE customer_id = ?', [id])[0]?.c ?? 0;
    if (invoices > 0) throw new Error('لا يمكن حذف عميل لديه فواتير. يمكن إيقاف استخدامه بدلًا من الحذف.');
    await this.db.executeDurableTransaction(async (db) => {
      db.run('DELETE FROM customers WHERE id = ?', [id]);
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
         VALUES (?, ?, ?, 'حذف عميل', 'CUSTOMERS', ?, ?, NULL)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id, JSON.stringify(existing)]
      );
    });
  }

  public async updateCustomer(id: string, updates: Partial<Customer> & { expectedVersion?: number }): Promise<Customer> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.customers.list.update');
    const existing = await this.findCustomerByIdAsync(id);
    if (!existing) throw new Error('العميل غير موجود.');
    assertRowVersion(this.db, 'customers', id, updates.expectedVersion);

    if (updates.name !== undefined) {
      const cleanName = String(updates.name || '').trim();
      if (!cleanName) throw new Error('اسم العميل مطلوب.');
      updates.name = cleanName;
      if (cleanName !== existing.name) {
        const dup = this.db.query('SELECT id FROM customers WHERE name = ? AND id != ?', [cleanName, id]);
        if (dup.length > 0) throw new Error('اسم العميل مسجل مسبقاً.');
      }
    }
    if (updates.phone !== undefined && !String(updates.phone || '').trim()) {
      throw new Error('رقم هاتف العميل مطلوب.');
    }

    const sql = `
      UPDATE customers SET
        name = COALESCE(?, name),
        phone = COALESCE(?, phone),
        phone2 = COALESCE(?, phone2),
        email = COALESCE(?, email),
        contact_person = COALESCE(?, contact_person),
        website = COALESCE(?, website),
        national_id = COALESCE(?, national_id),
        address = COALESCE(?, address),
        city = COALESCE(?, city),
        customer_type = COALESCE(?, customer_type),
        is_active = COALESCE(?, is_active),
        credit_limit = COALESCE(ROUND(?*100), credit_limit),
        payment_terms_days = COALESCE(?, payment_terms_days),
        notes = COALESCE(?, notes),
        updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `;

    return await this.db.executeDurableTransaction(async (sqliteDb) => {
      sqliteDb.run(sql, [
        updates.name ?? null, updates.phone ?? null, updates.phone2 ?? null,
        updates.email ?? null, updates.contactPerson ?? null, updates.website ?? null,
        updates.nationalId ?? null,
        updates.address ?? null, updates.city ?? null, updates.customerType ?? null, updates.isActive ?? null,
        updates.creditLimit ?? null, updates.paymentTermsDays ?? null,
        updates.notes ?? null, id
      ]);
      this.sync.capture(sqliteDb, 'customer', id, 'UPDATE');

      sqliteDb.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
        VALUES (?, ?, ?, 'تعديل بيانات عميل', 'CUSTOMERS', ?, ?, ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id, JSON.stringify(existing), JSON.stringify(updates)]);

      return this.findCustomerById(id)!;
    });
  }

  public async recordPayment(
    customerId: string,
    amount: number,
    paymentType: PaymentType = 'CASH',
    registerId?: string,
    shiftId?: string,
    notes = '',
    _performedBy = 'usr_admin',
    paymentDate?: string,
    idempotencyKey?: string,
    bankAccountId?: string
  ): Promise<CustomerPayment> {
    if (amount <= 0) throw new Error('يجب أن يكون مبلغ السند أكبر من الصفر.');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.customers.detail.payment');

    const cust = await this.findCustomerByIdAsync(customerId);
    if (!cust) throw new Error('العميل غير موجود.');
    const register = registerId || 'cr_main';
    const branchId = this.branchAccess.requireRegisterAccess(register, actor);
    if (shiftId) {
      const shift = this.branchAccess.requireShiftAccess(shiftId, actor, register);
      if (shift.status !== 'OPEN') throw new Error('الوردية المحددة مغلقة.');
    }
    const paymentId = `cpay_${uuidv4().substring(0, 8)}`;
    const today = paymentDate || localDateString();

    return this.db.executeDurableTransaction(async (sqliteDb) => {
      const prior = idempotencyKey
        ? sqliteDb.query<CustomerPayment>(`SELECT * FROM customer_payments WHERE payment_group_id=?`, [idempotencyKey])
        .map((row) => unscaleMoneyRow(row, CUSTOMER_PAYMENT_MONEY_FIELDS))
        : [];
      const existingPayment = getExistingCustomerPayment(prior, customerId, amount, paymentType, register, shiftId, notes, branchId, bankAccountId);
      if (existingPayment) return existingPayment;

      // بُعدا المبلغ والنطاق داخل المعاملة: استهلاك اعتماد المبلغ
      // يكون ذرّيًا مع أثر السند — فشل العملية لا يحرق الاعتماد،
      // وإعادة التشغيل idempotent تتجاوز الفحص بعد وجود السند.
      PermissionService.require(actor, 'ui.customers.detail.payment', undefined, {
        branchId,
        amount,
        operation: 'ui.customers.detail.payment',
      });

      const receiptNumber = sqliteDb.nextNumber('REC');
      // 1. Record customer payment receipt
      sqliteDb.run(`
        INSERT INTO customer_payments (
          id, receipt_number, customer_id, amount, payment_group_id, payment_type, date, register_id, shift_id, branch_id, notes, performed_by, bank_account_id
        ) VALUES (?, ?, ?, ROUND(?*100), ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [paymentId, receiptNumber, customerId, amount, idempotencyKey || null, paymentType, today, register, shiftId || null, branchId, notes, actor.id, bankAccountId || null]);
      let unapplied = round2(amount);
      const affectedInvoiceIds: string[] = [];
      const openInvoices = sqliteDb.query<any>(`SELECT id,paid_amount / 100.0 AS paid_amount,remaining_amount / 100.0 AS remaining_amount,total_amount / 100.0 AS total_amount FROM sales_invoices WHERE customer_id=? AND branch_id=? AND invoice_status!='VOID' AND date<=? AND remaining_amount>1 ORDER BY date,created_at,id`, [customerId, branchId, today]);
      for (const invoice of openInvoices) {
        if (unapplied <= 0.009) break;
        const allocated = round2(Math.min(unapplied, Number(invoice.remainingAmount)));
        if (allocated <= 0) continue;
        sqliteDb.run(`INSERT INTO customer_payment_allocations (id,payment_id,sales_invoice_id,amount) VALUES (?,?,?,ROUND(?*100))`,
          [`cpa_${uuidv4().substring(0, 8)}`, paymentId, invoice.id, allocated]);
        const paidAmount = round2(Number(invoice.paidAmount) + allocated);
        const remainingAmount = round2(Math.max(0, Number(invoice.remainingAmount) - allocated));
        sqliteDb.run(`UPDATE sales_invoices SET paid_amount=ROUND(?*100),remaining_amount=ROUND(?*100),payment_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
          [paidAmount, remainingAmount, remainingAmount <= 0 ? 'PAID' : paidAmount > 0 ? 'PARTIAL' : 'UNPAID', invoice.id]);
        affectedInvoiceIds.push(invoice.id);
        unapplied = round2(unapplied - allocated);
      }
      // 2. Reduce customer debt balance
      sqliteDb.run(`
        UPDATE customers SET current_balance = current_balance - ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?
      `, [amount, customerId]);

      // 3. Update cash register balance if cash
      if (paymentType === 'CASH') {
        sqliteDb.run(`
          UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?
        `, [amount, register]);
      }
      const bank = paymentType === 'BANK_TRANSFER' ? getActiveBankAccount(sqliteDb, bankAccountId) : null;
      if (bank) updateBankBalance(sqliteDb, bank.id, amount);
      postLedgerEntry(sqliteDb.getDatabase(), {
        date: today,
        description: `Customer receipt ${receiptNumber}`,
        referenceType: 'CUSTOMER_PAYMENT',
        referenceId: paymentId,
        createdBy: actor.id,
        lines: [
          { accountCode: bank?.glAccountCode || paymentAccountCode(paymentType), debit: amount, credit: 0 },
          { accountCode: '1103', debit: 0, credit: amount },
        ],
      });

      // 4. If active shift, update shift total
      if (shiftId) {
        sqliteDb.run(`
          UPDATE cash_shifts SET total_customer_payments = total_customer_payments + ROUND(?*100) WHERE id = ?
        `, [amount, shiftId]);
      }
      const businessRecords = new BusinessRecordSyncService(sqliteDb);
      businessRecords.capture(sqliteDb, 'customer_payment', paymentId, 'CREATE');
      for (const invoiceId of affectedInvoiceIds) {
        businessRecords.capture(sqliteDb, 'sales_invoice', invoiceId, 'UPDATE');
      }

      return {
        id: paymentId,
        receiptNumber,
        customerId,
        branchId,
        amount,
        paymentType,
        date: today,
        registerId: register,
        shiftId,
        notes,
        performedBy: actor.id,
        createdAt: new Date().toISOString()
      };
    });
  }

  public async deletePayment(paymentId: string): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'customers.payment.reverse');
    const payment = (await this.db.queryAsync<any>(
      `SELECT id, receipt_number, customer_id, invoice_id, amount / 100.0 AS amount, payment_type, register_id, shift_id, branch_id, bank_account_id AS bankAccountId
       FROM customer_payments WHERE id = ?`,
      [paymentId]
    ))[0];
    if (!payment) throw new Error('سند القبض غير موجود.');
    const linkedOrderDeposit = (await this.db.queryAsync<{ id: string }>(
      'SELECT id FROM order_deposits WHERE receipt_id = ? LIMIT 1', [paymentId]
    ))[0];
    if (linkedOrderDeposit) throw new Error('This receipt is an order deposit. Use the refund action on the orders and deposits screen.');
    this.branchAccess.requireBranchAccess(payment.branchId, actor);
    if (payment.registerId) this.branchAccess.requireRegisterAccess(payment.registerId, actor, payment.branchId);
    if (payment.invoiceId) throw new Error('سند مرتبط بفاتورة بيع. اعكسه من تفاصيل الفاتورة.');

    const installment = (await this.db.queryAsync<{ count: number }>(
      'SELECT COUNT(*) AS count FROM installments WHERE payment_id = ?',
      [paymentId]
    ))[0]?.count ?? 0;
    if (installment > 0) {
      throw new Error('السند مرتبط بقسط. ألغِ سداد القسط من صفحة الأقساط أولًا.');
    }

    const downPaymentPlan = (await this.db.queryAsync<{ count: number }>(
      `SELECT COUNT(*) AS count FROM installment_plans WHERE down_payment_payment_id=? AND status!='CANCELLED'`, [paymentId]
    ))[0]?.count ?? 0;
    if (downPaymentPlan) throw new Error('This receipt is the down payment for an installment plan. Cancel the plan from the installments screen first.');

    const amount = round2(payment.amount);
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE customers SET current_balance = current_balance + ROUND(?*100), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [amount, payment.customerId]
      );
      if (payment.paymentType === 'CASH') {
        db.run(`UPDATE cash_registers SET current_balance = current_balance - ROUND(?*100) WHERE id = ?`, [amount, payment.registerId || 'cr_main']);
      }
      const bank = payment.paymentType === 'BANK_TRANSFER' && payment.bankAccountId
        ? db.query<{ glAccountCode: string }>(`SELECT coa.code AS glAccountCode FROM bank_accounts ba JOIN chart_of_accounts coa ON coa.id = ba.gl_account_id WHERE ba.id = ?`, [payment.bankAccountId])[0]
        : null;
      if (payment.paymentType === 'BANK_TRANSFER' && payment.bankAccountId) {
        db.run('UPDATE bank_accounts SET current_balance = current_balance - ROUND(?*100) WHERE id = ?', [amount, payment.bankAccountId]);
      }
      if (payment.shiftId) {
        db.run(`UPDATE cash_shifts SET total_customer_payments = total_customer_payments - ROUND(?*100) WHERE id = ?`, [amount, payment.shiftId]);
      }
      postLedgerEntry(db.getDatabase(), {
        date: localDateString(),
        description: `Reverse customer receipt ${payment.receiptNumber}`,
        referenceType: 'CUSTOMER_PAYMENT_VOID',
        referenceId: paymentId,
        createdBy: actor.id,
        lines: [
          { accountCode: '1103', debit: amount, credit: 0 },
          { accountCode: bank?.glAccountCode || paymentAccountCode(payment.paymentType), debit: 0, credit: amount },
        ],
      });
      const allocations = db.query<any>(`SELECT sales_invoice_id,amount / 100.0 AS amount FROM customer_payment_allocations WHERE payment_id=?`, [paymentId]);
      const affectedInvoiceIds: string[] = [];
      for (const allocation of allocations) {
        const invoice = db.query<any>('SELECT id,paid_amount / 100.0 AS paid_amount,total_amount / 100.0 AS total_amount,remaining_amount / 100.0 AS remaining_amount FROM sales_invoices WHERE id=?', [allocation.salesInvoiceId])[0];
        if (!invoice) continue;
        const paid = round2(Math.max(0, Number(invoice.paidAmount) - Number(allocation.amount)));
        const remaining = round2(Math.min(Number(invoice.totalAmount), Number(invoice.remainingAmount) + Number(allocation.amount)));
        db.run(`UPDATE sales_invoices SET paid_amount=ROUND(?*100),remaining_amount=ROUND(?*100),payment_status=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
          [paid, remaining, remaining <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID', invoice.id]);
        affectedInvoiceIds.push(invoice.id);
      }
      db.run('DELETE FROM customer_payments WHERE id = ?', [paymentId]);
      const businessRecords = new BusinessRecordSyncService(db);
      businessRecords.capture(db, 'customer_payment', paymentId, 'DELETE');
      for (const invoiceId of affectedInvoiceIds) {
        businessRecords.capture(db, 'sales_invoice', invoiceId, 'UPDATE');
      }
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values)
         VALUES (?, ?, ?, 'حذف سند تحصيل', 'CUSTOMERS', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, payment.customerId, JSON.stringify({
          receiptNumber: payment.receiptNumber, amount,
        })]
      );
    });
  }

  public getCustomerStatement(customerId: string): {
    customer: Customer;
    transactions: {
      id: string;
      date: string;
      type: 'INVOICE' | 'PAYMENT' | 'RETURN';
      docNumber: string;
      description: string;
      debit: number; // مدين (عليه)
      credit: number; // دائن (له/سدد)
      balanceAfter: number;
    }[];
  } {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.sales.invoices.view');
    PermissionService.require(actor, 'ui.finance.receivables.view');

    const cust = this.getCustomerById(customerId);
    if (!cust) throw new Error('العميل غير موجود.');

    const invoiceScope = this.branchAccess.sqlScope(
      'si.branch_id',
      '(SELECT w.branch_id FROM warehouses w WHERE w.id = si.warehouse_id)',
      actor
    );
    const invoiceCompanyScope = this.branchAccess.companyScope('si.company_id', actor);
    const paymentScope = this.branchAccess.sqlScope(
      'cp.branch_id',
      '(SELECT cr.branch_id FROM cash_registers cr WHERE cr.id = cp.register_id)',
      actor
    );
    const returnScope = this.branchAccess.sqlScope(
      '(SELECT si.branch_id FROM sales_invoices si WHERE si.id = sr.original_invoice_id)',
      '(SELECT w.branch_id FROM warehouses w WHERE w.id = sr.warehouse_id)',
      actor
    );

    const invoices = this.db.query<any>(`
      SELECT si.id, si.date, si.invoice_number as docNumber, si.total_amount / 100.0 as debit, si.paid_amount / 100.0 as paid_amount, si.created_at
      FROM sales_invoices si
      WHERE si.customer_id = ? AND si.invoice_status != 'VOID'
        AND ${invoiceScope.clause} AND ${invoiceCompanyScope.clause}
    `, [customerId, ...invoiceScope.params, ...invoiceCompanyScope.params]);

    const payments = this.db.query<any>(`
      SELECT cp.id, cp.date, cp.receipt_number as docNumber, cp.amount / 100.0 as credit, cp.created_at, cp.notes
      FROM customer_payments cp
      WHERE cp.customer_id = ? AND ${paymentScope.clause}
    `, [customerId, ...paymentScope.params]);

    const returns = PermissionService.can(actor, 'returns.view') ? this.db.query<any>(`
      SELECT sr.id, sr.date, sr.return_number as docNumber,
        sr.remaining_to_balance / 100.0 AS credit, sr.created_at, sr.reason
      FROM sales_returns sr
      WHERE sr.customer_id = ? AND ${returnScope.clause}
    `, [customerId, ...returnScope.params]) : [];

    // Aggregate and sort chronologically
    const allRecords: any[] = [
      ...invoices.map(i => ({
        id: i.id,
        date: i.date,
        type: 'INVOICE' as const,
        docNumber: i.docNumber,
        description: `فاتورة مبيعات رقم ${i.docNumber}`,
        debit: i.debit,
        credit: 0,
        createdAt: i.createdAt
      })),
      ...payments.map(p => ({
        id: p.id,
        date: p.date,
        type: 'PAYMENT' as const,
        docNumber: p.docNumber,
        description: `سند قبض / تحصيل دفعة (${p.notes || 'سداد نقدي'})`,
        debit: 0,
        credit: p.credit,
        createdAt: p.createdAt
      })),
      ...returns.map(r => ({
        id: r.id,
        date: r.date,
        type: 'RETURN' as const,
        docNumber: r.docNumber,
        description: `مرتجع مبيعات رقم ${r.docNumber} (${r.reason || ''})`,
        debit: 0,
        credit: r.credit,
        createdAt: r.createdAt
      }))
    ];

    allRecords.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

    let runningBalance = 0;
    const finalStatement = allRecords.map(item => {
      runningBalance += (item.debit - item.credit);
      return {
        ...item,
        balanceAfter: Number(runningBalance.toFixed(2))
      };
    });

    return {
      customer: cust,
      transactions: finalStatement
    };
  }
}
