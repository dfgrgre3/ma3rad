import { DatabaseManager } from '../../../database/repositories/databaseManager';
import type { CashRegister, CashShift, Expense, ExpenseCategory, PaymentType } from '../../../types';
import { v4 as uuidv4 } from 'uuid';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { localDateString } from '../../../utils/shared/date';
import { paymentAccountCode, postLedgerEntry, reverseLedgerEntry } from '../../../database/repositories/ledger';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { NotificationService } from '../notifications/NotificationService';
import { AppConfigService } from '../config/AppConfigService';
import { round2 } from './financials';
import { unscaleMoneyRow } from '../../../utils/money';

const EXPENSE_MONEY_FIELDS = ['amount'] as const;
const CASH_SHIFT_MONEY_FIELDS = ['opening_balance','expected_ending_cash','actual_ending_cash','cash_difference','total_sales_cash','total_sales_card','total_sales_transfer','total_customer_payments','total_supplier_payments','total_expenses','total_refunds','total_partner_inflows','total_partner_outflows','cash_in_total','cash_out_total'] as const;

export class CashierService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private static readonly AUTO_CLOSE_ENABLED_KEY = 'cashShiftAutoCloseEnabled';
  private static readonly AUTO_CLOSE_TIME_KEY = 'cashShiftAutoCloseTime';

  private buildRegistersQuery(actor: ReturnType<typeof AuthService.requireAuth>): { sql: string; params: any[] } {
    const scope = this.branchAccess.sqlScope('cr.branch_id', undefined, actor);
    return {
      sql: `
      SELECT cr.*, cr.branch_id AS branchId, b.name AS branchName
      FROM cash_registers cr
      JOIN branches b ON b.id = cr.branch_id
      WHERE cr.is_active = 1 AND ${scope.clause}
      ORDER BY cr.is_default DESC, b.name ASC, cr.name ASC`,
      params: scope.params,
    };
  }

  private mapRegisters(rows: any[]): CashRegister[] {
    return rows.map((row: any) => ({
      ...row,
      current_balance: Number(row.current_balance ?? 0) / 100,
      currentBalance: Number(row.current_balance ?? row.currentBalance ?? 0) / 100,
    }));
  }

  public getAllRegisters(): CashRegister[] {
    const actor = AuthService.requireAuth();
    const { sql, params } = this.buildRegistersQuery(actor);
    return this.mapRegisters(this.db.query(sql, params));
  }

  public async getAllRegistersAsync(): Promise<CashRegister[]> {
    const actor = AuthService.requireAuth();
    const { sql, params } = this.buildRegistersQuery(actor);
    return this.mapRegisters(await this.db.queryAsync(sql, params));
  }

  private buildActiveShiftQuery(userId: string | undefined, branchId: string | undefined, actor: ReturnType<typeof AuthService.requireAuth>): { sql: string; params: any[] } {
    const scope = this.branchAccess.sqlScope('cr.branch_id', undefined, actor);
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    let sql = `
      SELECT cs.*, cs.branch_id AS branchId, cr.name as registerName, u.full_name as userName
      FROM cash_shifts cs
      JOIN cash_registers cr ON cs.register_id = cr.id
      JOIN users u ON cs.user_id = u.id
      WHERE cs.status = 'OPEN' AND ${scope.clause}
    `;
    const params: any[] = [...scope.params];
    if (userId) {
      sql += ` AND cs.user_id = ?`;
      params.push(userId);
    }
    if (branchId) {
      sql += ` AND cr.branch_id = ?`;
      params.push(branchId);
    }
    sql += ` ORDER BY cs.opened_at DESC LIMIT 1`;
    return { sql, params };
  }

  public getActiveShift(userId?: string, branchId?: string): CashShift | null {
    const actor = AuthService.requireAuth();
    const { sql, params } = this.buildActiveShiftQuery(userId, branchId, actor);
    const rows = this.db.query<CashShift>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  public async getActiveShiftAsync(userId?: string, branchId?: string): Promise<CashShift | null> {
    const actor = AuthService.requireAuth();
    const { sql, params } = this.buildActiveShiftQuery(userId, branchId, actor);
    const rows = await this.db.queryAsync<CashShift>(sql, params);
    return rows.length > 0 ? rows[0] : null;
  }

  /** Recent cash shifts across registers the actor can access (money unscaled to major units). */
  private buildRecentShiftsQuery(limit: number): { sql: string; params: unknown[] } {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['cashier.view', 'cashier.shift', 'restaurant.view']);
    const scope = this.branchAccess.sqlScope('cr.branch_id', undefined, actor);
    const safeLimit = Math.min(Math.max(Math.trunc(Number(limit)) || 50, 1), 200);
    return {
      sql: `
      SELECT cs.*, cs.branch_id AS branchId, cr.name AS registerName, u.full_name AS userName
      FROM cash_shifts cs
      JOIN cash_registers cr ON cs.register_id = cr.id
      JOIN users u ON cs.user_id = u.id
      WHERE ${scope.clause}
      ORDER BY cs.opened_at DESC LIMIT ?
      `,
      params: [...scope.params, safeLimit],
    };
  }

  private mapRecentShifts(rows: CashShift[]): CashShift[] {
    return rows.map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS));
  }

  public getRecentShifts(limit = 50): CashShift[] {
    const { sql, params } = this.buildRecentShiftsQuery(limit);
    return this.mapRecentShifts(this.db.query<CashShift>(sql, params));
  }

  public async getRecentShiftsAsync(limit = 50): Promise<CashShift[]> {
    const { sql, params } = this.buildRecentShiftsQuery(limit);
    return this.mapRecentShifts(await this.db.queryAsync<CashShift>(sql, params));
  }

  public getLastClosedShift(registerId: string): CashShift | null {
    const actor = AuthService.requireAuth();
    this.branchAccess.requireRegisterAccess(registerId, actor);
    const rows = this.db.query<CashShift>(`
      SELECT cs.*, cs.branch_id AS branchId, cr.name as registerName, u.full_name as userName
      FROM cash_shifts cs
      JOIN cash_registers cr ON cs.register_id = cr.id
      JOIN users u ON cs.user_id = u.id
      WHERE cs.register_id = ? AND cs.status = 'CLOSED'
      ORDER BY cs.closed_at DESC LIMIT 1
    `, [registerId])
      .map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS));
    return rows[0] || null;
  }

  public async getLastClosedShiftAsync(registerId: string): Promise<CashShift | null> {
    const actor = AuthService.requireAuth();
    this.branchAccess.requireRegisterAccess(registerId, actor);
    const rows = (await this.db.queryAsync<CashShift>(`
      SELECT cs.*, cs.branch_id AS branchId, cr.name as registerName, u.full_name as userName
      FROM cash_shifts cs
      JOIN cash_registers cr ON cs.register_id = cr.id
      JOIN users u ON cs.user_id = u.id
      WHERE cs.register_id = ? AND cs.status = 'CLOSED'
      ORDER BY cs.closed_at DESC LIMIT 1
    `, [registerId]))
      .map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS));
    return rows[0] || null;
  }

  public getSuggestedOpeningBalance(registerId: string): number {
    this.branchAccess.requireRegisterAccess(registerId);
    const lastShift = this.getLastClosedShift(registerId);
    if (lastShift) {
      return Number(lastShift.actualEndingCash ?? lastShift.expectedEndingCash ?? 0);
    }
    const register = this.db.query<{ currentBalance: number }>(
      'SELECT current_balance / 100.0 AS currentBalance FROM cash_registers WHERE id = ?',
      [registerId]
    )[0];
    return Number(register?.currentBalance || 0);
  }

  public async getSuggestedOpeningBalanceAsync(registerId: string): Promise<number> {
    this.branchAccess.requireRegisterAccess(registerId);
    const lastShift = await this.getLastClosedShiftAsync(registerId);
    if (lastShift) {
      return Number(lastShift.actualEndingCash ?? lastShift.expectedEndingCash ?? 0);
    }
    const register = (await this.db.queryAsync<{ currentBalance: number }>(
      'SELECT current_balance / 100.0 AS currentBalance FROM cash_registers WHERE id = ?',
      [registerId]
    ))[0];
    return Number(register?.currentBalance || 0);
  }

  public getShiftAutoCloseSchedule(): { enabled: boolean; closeTime: string } {
    const rows = this.db.query<{ key: string; value: string }>(
      `SELECT key, value FROM system_settings WHERE key IN (?, ?)`,
      [CashierService.AUTO_CLOSE_ENABLED_KEY, CashierService.AUTO_CLOSE_TIME_KEY]
    );
    return this.mapShiftAutoCloseSchedule(rows);
  }

  public async getShiftAutoCloseScheduleAsync(): Promise<{ enabled: boolean; closeTime: string }> {
    const rows = await this.db.queryAsync<{ key: string; value: string }>(
      `SELECT key, value FROM system_settings WHERE key IN (?, ?)`,
      [CashierService.AUTO_CLOSE_ENABLED_KEY, CashierService.AUTO_CLOSE_TIME_KEY]
    );
    return this.mapShiftAutoCloseSchedule(rows);
  }

  private mapShiftAutoCloseSchedule(rows: Array<{ key: string; value: string }>): { enabled: boolean; closeTime: string } {
    const enabledValue = rows.find((row) => row.key === CashierService.AUTO_CLOSE_ENABLED_KEY)?.value;
    const timeValue = rows.find((row) => row.key === CashierService.AUTO_CLOSE_TIME_KEY)?.value;
    return {
      enabled: enabledValue !== '0',
      closeTime: /^\d{2}:\d{2}$/.test(timeValue || '')
        ? timeValue!
        : '23:59',
    };
  }

  public saveShiftAutoCloseSchedule(enabled: boolean, closeTime: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.cashier.cashier.manage');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(closeTime)) {
      throw new Error('أدخل وقت إغلاق صحيحًا بصيغة الساعة والدقيقة.');
    }
    const schedule = this.getShiftAutoCloseSchedule();
    this.db.executeTransaction((sqliteDb) => {
      sqliteDb.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
        CashierService.AUTO_CLOSE_ENABLED_KEY, enabled ? '1' : '0',
      ]);
      sqliteDb.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [
        CashierService.AUTO_CLOSE_TIME_KEY, closeTime,
      ]);
      sqliteDb.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, new_values)
         VALUES (?, ?, ?, 'تعديل جدول إغلاق الورديات', 'CASHIER', ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName,
          JSON.stringify({ before: schedule, after: { enabled, closeTime } })]
      );
    });
  }

  public async closeScheduledShifts(now = new Date()): Promise<CashShift[]> {
    const schedule = await this.getShiftAutoCloseScheduleAsync();
    if (!schedule.enabled) return [];
    const [hours, minutes] = schedule.closeTime.split(':').map(Number);
    const cutoff = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, minutes);
    if (now < cutoff) cutoff.setDate(cutoff.getDate() - 1);

    const shifts = (await this.db.queryAsync<CashShift>(`
      SELECT * FROM cash_shifts
      WHERE status = 'OPEN'
      ORDER BY opened_at ASC
    `)).map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS));
    const cutoffTimestamp = cutoff.getTime();
    const closed: CashShift[] = [];
    for (const shift of shifts.filter((s) => {
      const openedAtValue = String(s.openedAt).replace(' ', 'T');
      const openedAt = new Date(
        /(?:Z|[+-]\d{2}:\d{2})$/i.test(openedAtValue) ? openedAtValue : `${openedAtValue}Z`
      );
      return !Number.isNaN(openedAt.getTime()) && openedAt.getTime() <= cutoffTimestamp;
    })) {
      closed.push(await this.closeShiftInternal(
        shift.id,
        null,
        `إغلاق تلقائي حسب الجدول (${schedule.closeTime})`,
        shift.userId,
        true
      ));
    }
    if (closed.length) {
      try {
        const notifications = new NotificationService();
        for (const shift of closed) {
          notifications.createNotification(
            'SYSTEM',
            'إغلاق وردية تلقائي',
            `تم إغلاق وردية ${shift.shiftNumber} تلقائيًا حسب الجدول (${schedule.closeTime}).`,
            shift.userId || undefined,
            'CASH_SHIFT',
            shift.id
          );
        }
      } catch { /* notifications must never block the auto-close */ }
    }
    return closed;
  }

  public async openShift(
    registerId: string,
    userId: string,
    openingBalance: number,
    operationShiftId?: string | null
  ): Promise<CashShift> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.cashier.cashier.open_shift');
    const branchId = this.branchAccess.requireRegisterAccess(registerId, actor);
    if (actor.id !== userId && actor.role !== 'ADMIN') {
      PermissionService.require(actor, 'ui.cashier.cashier.manage');
    }
    const target = (await this.db.queryAsync<{ branchScope: string }>(
      'SELECT branch_scope AS branchScope FROM users WHERE id = ? AND is_active = 1',
      [userId]
    ))[0];
    if (!target) {
      throw new Error('المستخدم المحدد غير موجود أو غير نشط.');
    }
    const targetCanWorkBranch = target.branchScope === 'ALL' || Boolean((await this.db.queryAsync(
      'SELECT 1 FROM users_branches WHERE user_id = ? AND branch_id = ?',
      [userId, branchId]
    )).length);
    if (!targetCanWorkBranch) {
      throw new Error('المستخدم المحدد غير مخول للعمل على فرع الخزينة.');
    }
    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      throw new Error('الرصيد الافتتاحي يجب أن يكون رقمًا صحيحًا غير سالب.');
    }
    const existing = await this.getActiveShiftAsync(userId);
    if (existing) {
      throw new Error(`توجد وردية مفتوحة بالفعل للكاشير (${existing.shiftNumber}). يجب إغلاقها أولاً.`);
    }
    const linkedOperationShiftId = operationShiftId
      ? await this.validateOperationShiftLink(operationShiftId, branchId)
      : null;

    const shiftId = `shf_${uuidv4().substring(0, 8)}`;
    const shiftNumber = `SHF-${Date.now().toString().slice(-6)}`;

    return this.db.executeDurableTransaction(async (sqliteDb) => {
      sqliteDb.run(`
        INSERT INTO cash_shifts (
          id, shift_number, register_id, user_id, branch_id, opening_balance,
          expected_ending_cash, operation_shift_id, status
        ) VALUES (?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ?, 'OPEN')
      `, [shiftId, shiftNumber, registerId, userId, branchId, openingBalance, openingBalance,
        linkedOperationShiftId]);

      sqliteDb.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id)
        VALUES (?, ?, 'الكاشير', 'فتح وردية جديدة', 'CASHIER', ?)
      `, [`aud_${uuidv4().substring(0, 8)}`, userId, shiftId]);

      return this.getActiveShift(userId)!;
    });
  }

  private async validateOperationShiftLink(operationShiftId: string, branchId: string): Promise<string> {
    const operationShift = (await this.db.queryAsync<{ branchId: string; status: string }>(
      `SELECT branch_id AS branchId, status FROM operation_shifts WHERE id = ?`,
      [operationShiftId]
    ))[0];
    if (!operationShift) throw new Error('وردية التشغيل المحددة غير موجودة.');
    if (operationShift.branchId !== branchId) {
      throw new Error('وردية التشغيل لا تتبع نفس فرع الخزينة.');
    }
    if (operationShift.status !== 'OPEN') {
      throw new Error('لا يمكن ربط وردية الكاشير إلا بوردية تشغيل مفتوحة.');
    }
    return operationShiftId;
  }

  public getCashShiftsForOperationShift(operationShiftId: string): CashShift[] {
    const actor = AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('cs.branch_id', undefined, actor);
    return this.db.query<CashShift>(`
      SELECT cs.*, cs.branch_id AS branchId, cr.name AS registerName, u.full_name AS userName
      FROM cash_shifts cs
      JOIN cash_registers cr ON cr.id = cs.register_id
      JOIN users u ON u.id = cs.user_id
      WHERE cs.operation_shift_id = ? AND ${scope.clause}
      ORDER BY cs.opened_at
    `, [operationShiftId, ...scope.params]).map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS));
  }

  public getCashShiftSummaryForOperationShift(operationShiftId: string): {
    expected: number;
    actual: number;
    difference: number;
    openShifts: number;
    closedShifts: number;
  } {
    const shifts = this.getCashShiftsForOperationShift(operationShiftId);
    let expected = 0;
    let actual = 0;
    let difference = 0;
    let openShifts = 0;
    let closedShifts = 0;
    for (const shift of shifts) {
      if (shift.status === 'CLOSED') {
        expected += Number(shift.expectedEndingCash) || 0;
        actual += Number(shift.actualEndingCash) || 0;
        difference += Number(shift.cashDifference) || 0;
        closedShifts += 1;
      } else {
        expected += this.calculateExpectedEndingCash(shift);
        openShifts += 1;
      }
    }
    const round = (value: number) => Number(value.toFixed(2));
    return {
      expected: round(expected), actual: round(actual), difference: round(difference),
      openShifts, closedShifts,
    };
  }

  /**
   * Cashier change during a shift: close the previous drawer and open a fresh
   * drawer for the replacement cashier, keeping the same register and the same
   * operations shift link.
   */
  public async openReplacementShift(
    previousShiftId: string,
    nextUserId: string,
    openingBalance: number,
    closingNotes = 'تسليم وردية الكاشير إلى كاشير آخر'
  ): Promise<CashShift> {
    const actor = AuthService.requireAuth();
    const previous = (await this.db.queryAsync<CashShift & {
      userId: string; registerId: string; branchId: string; operationShiftId: string | null;
    }>(
      `SELECT * FROM cash_shifts WHERE id = ? AND status = 'OPEN'`,
      [previousShiftId]
    )).map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS))[0];
    if (!previous) throw new Error('وردية الكاشير السابقة غير موجودة أو مغلقة.');
    this.branchAccess.requireRegisterAccess(previous.registerId, actor);
    if (actor.id !== previous.userId && actor.id !== nextUserId && actor.role !== 'ADMIN') {
      PermissionService.require(actor, 'ui.cashier.cashier.manage');
    }
    if (previous.userId === nextUserId) {
      throw new Error('الكاشير البديل يجب أن يكون مستخدمًا مختلفًا.');
    }
    const next = (await this.db.queryAsync<{ branchScope: string; isActive: number }>(
      'SELECT branch_scope AS branchScope, is_active AS isActive FROM users WHERE id = ?',
      [nextUserId]
    ))[0];
    if (!next || !next.isActive) throw new Error('المستخدم البديل غير موجود أو غير نشط.');
    const canWorkBranch = next.branchScope === 'ALL' || Boolean((await this.db.queryAsync(
      'SELECT 1 FROM users_branches WHERE user_id = ? AND branch_id = ?',
      [nextUserId, previous.branchId]
    )).length);
    if (!canWorkBranch) throw new Error('المستخدم البديل غير مخول للعمل على فرع الخزينة.');
    if (await this.getActiveShiftAsync(nextUserId)) {
      throw new Error('المستخدم البديل لديه وردية كاشير مفتوحة بالفعل.');
    }
    if (!Number.isFinite(openingBalance) || openingBalance < 0) {
      throw new Error('الرصيد الافتتاحي يجب أن يكون رقمًا صحيحًا غير سالب.');
    }
    if (previous.operationShiftId) {
      await this.validateOperationShiftLink(previous.operationShiftId, previous.branchId);
    }

    await this.closeShift(previousShiftId, this.calculateExpectedEndingCash(previous), closingNotes, actor.id);
    return this.openShift(
      previous.registerId,
      nextUserId,
      openingBalance,
      previous.operationShiftId
    );
  }

  public async closeShift(
    shiftId: string,
    actualEndingCash: number | null,
    closingNotes = '',
    _performedBy = 'usr_admin',
    denominations?: Record<number, number> | null,
    managerName?: string,
    differenceReason?: string,
    approvalId?: string
  ): Promise<CashShift> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.cashier.cashier.close_shift');
    if (actualEndingCash !== null && (!Number.isFinite(actualEndingCash) || actualEndingCash < 0)) {
      throw new Error('المبلغ الفعلي يجب أن يكون رقمًا صحيحًا غير سالب.');
    }
    if (denominations !== undefined && denominations !== null) {
      for (const [face, count] of Object.entries(denominations)) {
        const faceValue = Number(face);
        const qty = Number(count);
        if (!Number.isFinite(faceValue) || faceValue <= 0 || !Number.isFinite(qty) || qty < 0) {
          throw new Error('عدّ فئات النقد غير صالح.');
        }
      }
    }
    const shift = (await this.db.queryAsync<{ userId: string; registerId: string }>(
      'SELECT user_id AS userId, register_id AS registerId FROM cash_shifts WHERE id = ? AND status = ?',
      [shiftId, 'OPEN']
    ))[0];
    if (!shift) throw new Error('الوردية غير موجودة أو مغلقة مسبقاً.');
    this.branchAccess.requireShiftAccess(shiftId, actor, shift.registerId);
    if (actor.id !== shift.userId && actor.role !== 'ADMIN' && actor.role !== 'SUPER_ADMIN') {
      PermissionService.require(actor, 'ui.cashier.cashier.manage');
    }
    const settlement = await this.resolveVarianceSettlement(shiftId, actualEndingCash, actor, approvalId?.trim() || null, differenceReason?.trim() || null);
    return this.closeShiftInternal(shiftId, actualEndingCash, closingNotes, actor.id, false, denominations ?? null, managerName?.trim() || null, differenceReason?.trim() || null, settlement);
  }

  /**
   * A non-zero cash difference can only be settled by (a) a user holding the independent
   * `approve_variance` permission, or (b) an approval request decided by a *different* user.
   * A free-text approval id is no longer accepted: it is validated against the approvals inbox.
   * Returns the reference stored on the shift (`direct:<userId>` or the consumed approval id).
   */
  private async resolveVarianceSettlement(
    shiftId: string,
    actualEndingCash: number | null,
    actor: ReturnType<typeof AuthService.requireAuth>,
    approvalId: string | null,
    reason: string | null
  ): Promise<string | null> {
    if (actualEndingCash === null) return null;
    const row = (await this.db.queryAsync<CashShift>(`SELECT * FROM cash_shifts WHERE id = ? AND status = 'OPEN'`, [shiftId]))
      .map((r) => unscaleMoneyRow(r, CASH_SHIFT_MONEY_FIELDS))[0];
    if (!row) throw new Error('الوردية غير موجودة أو مغلقة مسبقاً.');
    const diff = Number((actualEndingCash - this.calculateExpectedEndingCash(row)).toFixed(2));
    if (diff === 0) return null;
    if (!reason) throw new Error('سبب فرق الصندوق مطلوب لتسوية العجز أو الزيادة.');

    if (!approvalId && PermissionService.can(actor, 'ui.cashier.cashier.approve_variance')) {
      return `direct:${actor.id}`;
    }
    const gate = new OperationApprovalGate(this.db);
    const details = { shiftId, difference: diff };
    if (approvalId) {
      gate.assertApproved(approvalId, 'cashier.variance.settle', details);
      return approvalId;
    }
    const found = gate.findApproved('cashier.variance.settle', 'OTHER', details);
    if (found) return found;
    const requested = gate.requestApproval({
      operationCode: 'cashier.variance.settle',
      requestType: 'OTHER',
      title: `تسوية فرق صندوق وردية ${row.shiftNumber}: ${diff > 0 ? 'زيادة' : 'عجز'} ${Math.abs(diff)}`,
      description: reason,
      branchId: row.branchId,
      requestedValue: Math.abs(diff),
      details: { ...details, reason, dedupeKey: `variance:${shiftId}` },
    });
    return gate.throwRequested(requested);
  }

  /**
   * Spot count of an open drawer (جرد الصندوق): records the counted cash against the expected
   * balance in the audit trail without closing the shift or posting anything.
   */
  public async recordCashCount(shiftId: string, countedCash: number, notes = ''): Promise<{ expected: number; counted: number; difference: number }> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.cashier.cashier.manage');
    if (!Number.isFinite(countedCash) || countedCash < 0) throw new Error('المبلغ المعدود غير صالح.');
    const shift = (await this.db.queryAsync<CashShift>(`SELECT * FROM cash_shifts WHERE id = ? AND status = 'OPEN'`, [shiftId]))
      .map((r) => unscaleMoneyRow(r, CASH_SHIFT_MONEY_FIELDS))[0];
    if (!shift) throw new Error('الوردية غير موجودة أو مغلقة.');
    this.branchAccess.requireShiftAccess(shiftId, actor, shift.registerId);
    const expected = this.calculateExpectedEndingCash(shift);
    const difference = Number((countedCash - expected).toFixed(2));
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'جرد صندوق', 'CASHIER', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, shiftId, JSON.stringify({ expected, counted: round2(countedCash), difference, notes })]
      );
    });
    return { expected, counted: round2(countedCash), difference };
  }

  public getRestaurantCloseReconciliation(shiftId: string): {
    shiftId: string;
    openOrders: number;
    pendingRecipeDeductions: number;
    billedOrders: number;
    cashSalesRecorded: number;
    cashSalesPayments: number;
    cardSalesRecorded: number;
    cardSalesPayments: number;
    transferSalesRecorded: number;
    transferSalesPayments: number;
    ok: boolean;
    issues: string[];
  } {
    const actor = AuthService.requireAuth();
    const shift = (this.db.query<CashShift>(`
      SELECT cs.*, cs.branch_id AS branchId
      FROM cash_shifts cs
      WHERE cs.id = ?
    `, [shiftId]).map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS))[0]);
    if (!shift) throw new Error('الوردية غير موجودة.');
    this.branchAccess.requireShiftAccess(shiftId, actor, shift.registerId);

    const openOrders = Number(this.db.query<{ c: number }>(
      `SELECT COUNT(*) AS c FROM restaurant_orders
       WHERE branch_id = ? AND status = 'OPEN'`,
      [shift.branchId],
    )[0]?.c ?? 0);

    let pendingRecipeDeductions = 0;
    try {
      pendingRecipeDeductions = Number(this.db.query<{ c: number }>(`
        SELECT COUNT(*) AS c
        FROM restaurant_recipe_consumptions c
        JOIN warehouses w ON w.id = c.warehouse_id
        WHERE c.status = 'FAILED' AND w.branch_id = ? AND c.created_at >= ?
      `, [shift.branchId, shift.openedAt])[0]?.c ?? 0);
    } catch { /* restaurant tables are optional */ }

    const billed = this.db.query<{ count: number; total: number }>(`
      SELECT COUNT(*) AS count, COALESCE(SUM(COALESCE(total_amount, 0)) / 100.0, 0) AS total
      FROM sales_invoices
      WHERE shift_id = ? AND restaurant_order_id IS NOT NULL
    `, [shiftId])[0];

    const paymentTotals = this.db.query<{ method: string; amount: number }>(`
      SELECT sip.method AS method, COALESCE(SUM(sip.amount), 0) / 100.0 AS amount
      FROM sales_invoice_payments sip
      JOIN sales_invoices si ON si.id = sip.invoice_id
      WHERE si.shift_id = ? AND si.restaurant_order_id IS NOT NULL
      GROUP BY sip.method
    `, [shiftId]);
    const payment = (method: string) => paymentTotals
      .filter((row) => method === 'TRANSFER'
        ? row.method === 'BANK_TRANSFER' || row.method === 'CHEQUE'
        : row.method === method)
      .reduce((sum, row) => sum + Number(row.amount || 0), 0);

    const cashSalesPayments = round2(payment('CASH'));
    const cardSalesPayments = round2(payment('CARD'));
    const transferSalesPayments = round2(payment('TRANSFER'));
    const cashSalesRecorded = round2(Number(shift.totalSalesCash || 0));
    const cardSalesRecorded = round2(Number(shift.totalSalesCard || 0));
    const transferSalesRecorded = round2(Number(shift.totalSalesTransfer || 0));

    const issues: string[] = [];
    if (openOrders > 0) issues.push(`يوجد ${openOrders} طلب مطعم مفتوح`);
    if (pendingRecipeDeductions > 0) issues.push(`يوجد ${pendingRecipeDeductions} استهلاك وصفة فشل ولم يُسجل في المخزون`);
    if (Number((cashSalesRecorded - cashSalesPayments).toFixed(2)) !== 0) issues.push('مطابقة مبيعات النقد لا تتطابق مع دفعات الفواتير');
    if (Number((cardSalesRecorded - cardSalesPayments).toFixed(2)) !== 0) issues.push('مطابقة مبيعات البطاقة لا تتطابق مع دفعات الفواتير');
    if (Number((transferSalesRecorded - transferSalesPayments).toFixed(2)) !== 0) issues.push('مطابقة التحويلات لا تتطابق مع دفعات الفواتير');

    return {
      shiftId,
      openOrders,
      pendingRecipeDeductions,
      billedOrders: Number(billed?.count || 0),
      cashSalesRecorded,
      cashSalesPayments,
      cardSalesRecorded,
      cardSalesPayments,
      transferSalesRecorded,
      transferSalesPayments,
      ok: issues.length === 0,
      issues,
    };
  }

  private branchCostCenter(branchId?: string | null): string | undefined {
    if (!branchId) return undefined;
    try {
      return this.db.query<{ cc: string | null }>('SELECT cost_center_id AS cc FROM branches WHERE id = ?', [branchId])[0]?.cc ?? undefined;
    } catch { return undefined; }
  }

  /** GL account for an expense category (restaurant categories carry their own account). */
  private expenseAccountFor(category: string): { accountCode: string; requiresReceipt: boolean } {
    try {
      const row = this.db.query<{ code: string | null; receipt: number | null }>(
        'SELECT account_code AS code, requires_receipt AS receipt FROM expense_categories WHERE name = ?', [category]
      )[0];
      const code = row?.code;
      if (code && this.db.query('SELECT 1 FROM chart_of_accounts WHERE code = ? AND is_active = 1', [code]).length) {
        return { accountCode: code, requiresReceipt: !!row?.receipt };
      }
      return { accountCode: '5201', requiresReceipt: !!row?.receipt };
    } catch { return { accountCode: '5201', requiresReceipt: false }; }
  }

  private calculateExpectedEndingCash(shift: CashShift): number {
    return Number((
      shift.openingBalance +
      shift.totalSalesCash +
      shift.totalCustomerPayments -
      shift.totalSupplierPayments -
      shift.totalExpenses -
      shift.totalRefunds +
      Number(shift.totalPartnerInflows || 0) -
      Number(shift.totalPartnerOutflows || 0) +
      Number(shift.cashInTotal || 0) -
      Number(shift.cashOutTotal || 0)
    ).toFixed(2));
  }

  /** The signed-in user's open shift (throws when none) — used by flows that must move cash through a drawer. */
  public requireOwnOpenShift(): { id: string; registerId: string; branchId: string } {
    const actor = AuthService.requireAuth();
    const row = this.db.query<{ id: string; registerId: string; branchId: string }>(
      `SELECT id, register_id AS registerId, branch_id AS branchId FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' ORDER BY opened_at DESC LIMIT 1`,
      [actor.id]
    )[0];
    if (!row) throw new Error('افتح وردية نقدية أولًا — حركة العربون النقدي تُسجَّل على وردية الكاشير المفتوحة.');
    return row;
  }

  /**
   * Cash moved by a reservation deposit (IN on receipt, OUT on refund) is booked on the drawer of the actor's open
   * shift so it counts in the shift's expected cash. The ledger entry is posted by the caller (reservation flow).
   */
  public async recordReservationDepositMovement(direction: 'IN' | 'OUT', amount: number, notes: string, shiftId?: string): Promise<string> {
    const actor = AuthService.requireAuth();
    const shift = shiftId
      ? (await this.db.queryAsync<{ id: string; registerId: string; branchId: string }>(
        `SELECT id, register_id AS registerId, branch_id AS branchId FROM cash_shifts WHERE id = ? AND status = 'OPEN'`, [shiftId]))[0]
      : this.requireOwnOpenShift();
    if (!shift) throw new Error('الوردية غير موجودة أو مغلقة.');
    const id = `cm_${uuidv4().substring(0, 8)}`;
    const signed = direction === 'IN' ? 1 : -1;
    await this.db.executeDurableTransaction(async (db) => {
      db.run('UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?', [signed * amount, shift.registerId]);
      db.run(direction === 'IN'
        ? 'UPDATE cash_shifts SET cash_in_total = cash_in_total + ROUND(?*100) WHERE id = ?'
        : 'UPDATE cash_shifts SET cash_out_total = cash_out_total + ROUND(?*100) WHERE id = ?', [amount, shift.id]);
      db.run(
        `INSERT INTO cash_movements (id, shift_id, register_id, branch_id, direction, amount, notes, created_by, counter_kind)
         VALUES (?, ?, ?, ?, ?, ROUND(?*100), ?, ?, 'DEPOSIT')`,
        [id, shift.id, shift.registerId, shift.branchId, direction, amount, notes, actor.id]
      );
    });
    return id;
  }

  /** Cash deposit (IN) or withdrawal (OUT) recorded against an open shift's drawer. */
  public async recordCashMovement(
    shiftId: string,
    direction: 'IN' | 'OUT',
    amount: number,
    notes = '',
    counterKind: 'BANK' | 'SAFE' | 'OTHER' = 'OTHER'
  ): Promise<{ id: string; direction: 'IN' | 'OUT'; amount: number }> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.cashier.cashier.manage');
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('مبلغ الحركة النقدية غير صالح.');
    if (direction === 'OUT' && !notes.trim()) throw new Error('سبب السحب النقدي مطلوب.');
    const shift = (await this.db.queryAsync<{ registerId: string; branchId: string }>(
      `SELECT register_id AS registerId, branch_id AS branchId FROM cash_shifts WHERE id = ? AND status = 'OPEN'`,
      [shiftId]
    ))[0];
    if (!shift) throw new Error('الوردية غير موجودة أو مغلقة.');
    this.branchAccess.requireShiftAccess(shiftId, actor, shift.registerId);
    const id = `cm_${uuidv4().substring(0, 8)}`;
    const signed = direction === 'IN' ? 1 : -1;
    await this.db.executeDurableTransaction(async (db) => {
      db.run('UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?',
        [signed * amount, shift.registerId]);
      db.run(direction === 'IN'
        ? 'UPDATE cash_shifts SET cash_in_total = cash_in_total + ROUND(?*100) WHERE id = ?'
        : 'UPDATE cash_shifts SET cash_out_total = cash_out_total + ROUND(?*100) WHERE id = ?',
        [amount, shiftId]);
      db.run(
        `INSERT INTO cash_movements (id, shift_id, register_id, branch_id, direction, amount, notes, created_by, counter_kind)
         VALUES (?, ?, ?, ?, ?, ROUND(?*100), ?, ?, ?)`,
        [id, shiftId, shift.registerId, shift.branchId, direction, amount,
          notes.trim() || null, actor.id, counterKind]
      );
      // A bank deposit/withdrawal moves value between the drawer (1101) and the bank (1102).
      if (counterKind === 'BANK') {
        postLedgerEntry(db.getDatabase(), {
          date: localDateString(),
          description: `${direction === 'OUT' ? 'إيداع بنكي من الصندوق' : 'سحب من البنك إلى الصندوق'}${notes.trim() ? ` — ${notes.trim()}` : ''}`,
          referenceType: 'CASH_MOVEMENT', referenceId: id, createdBy: actor.id, branchId: shift.branchId,
          lines: direction === 'OUT'
            ? [{ accountCode: '1102', debit: amount, credit: 0 }, { accountCode: '1101', debit: 0, credit: amount }]
            : [{ accountCode: '1101', debit: amount, credit: 0 }, { accountCode: '1102', debit: 0, credit: amount }],
        });
      }
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, ?, 'CASHIER', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName,
          direction === 'IN' ? 'إيداع نقدي في الوردية' : 'سحب نقدي من الوردية',
          shiftId, JSON.stringify({ direction, amount, notes, counterKind })]
      );
    });
    return { id, direction, amount: round2(amount) };
  }

  private buildCashMovementsQuery(shiftId: string): { sql: string; params: unknown[] } {
    const actor = AuthService.requireAuth();
    const scope = this.branchAccess.sqlScope('cs.branch_id', undefined, actor);
    return {
      sql: `SELECT cm.id, cm.direction, cm.amount / 100.0 AS amount, cm.notes, cm.created_at AS createdAt,
              cm.counter_kind AS counterKind, u.full_name AS userName
       FROM cash_movements cm
       LEFT JOIN users u ON u.id = cm.created_by
       JOIN cash_shifts cs ON cs.id = cm.shift_id
       JOIN cash_registers cr ON cr.id = cs.register_id
       WHERE cm.shift_id = ? AND ${scope.clause}
       ORDER BY cm.created_at DESC`,
      params: [shiftId, ...scope.params],
    };
  }

  private mapCashMovements(rows: any[]): { id: string; direction: 'IN' | 'OUT'; amount: number; notes: string | null; createdAt: string; userName: string | null; counterKind: string | null }[] {
    return rows.map((row) => ({ ...row, amount: round2(Number(row.amount)) }));
  }

  public getCashMovements(shiftId: string): { id: string; direction: 'IN' | 'OUT'; amount: number; notes: string | null; createdAt: string; userName: string | null; counterKind: string | null }[] {
    const { sql, params } = this.buildCashMovementsQuery(shiftId);
    return this.mapCashMovements(this.db.query<any>(sql, params));
  }

  public async getCashMovementsAsync(shiftId: string): Promise<{ id: string; direction: 'IN' | 'OUT'; amount: number; notes: string | null; createdAt: string; userName: string | null; counterKind: string | null }[]> {
    const { sql, params } = this.buildCashMovementsQuery(shiftId);
    return this.mapCashMovements(await this.db.queryAsync<any>(sql, params));
  }

  private async closeShiftInternal(
    shiftId: string,
    actualEndingCash: number | null,
    closingNotes: string,
    performedBy: string,
    autoClosed: boolean,
    denominations: Record<number, number> | null = null,
    managerName: string | null = null,
    differenceReason?: string | null,
    approvalId?: string | null
  ): Promise<CashShift> {
    return this.db.executeDurableTransaction(async (sqliteDb) => {
      const shift = this.db.query<CashShift>(
        `SELECT * FROM cash_shifts WHERE id = ? AND status = 'OPEN'`,
        [shiftId]
      ).map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS))[0];
      if (!shift) throw new Error('الوردية غير موجودة أو مغلقة مسبقاً.');
      const expected = this.calculateExpectedEndingCash(shift);
      const diff = actualEndingCash === null
        ? null
        : Number((actualEndingCash - expected).toFixed(2));

      const restaurantReconciliation = this.getRestaurantCloseReconciliation(shiftId);
      if (!restaurantReconciliation.ok) {
        throw new Error(`تعذر إقفال الوردية بسبب مطابقة المطعم: ${restaurantReconciliation.issues.join('؛ ')}`);
      }

      // Blind close (actualEndingCash === null) skips the count entirely; any
      // non-blind close that still differs needs a settlement reference produced by
      // resolveVarianceSettlement (independent permission or an approval from another user).
      if (!autoClosed && diff !== null && diff !== 0 && !approvalId) {
        throw new Error('فرق مبلغ الوردية يجب أن يُعتمد من المدير قبل إغلاقها.');
      }

      sqliteDb.run(`
        UPDATE cash_shifts SET
          closed_at = CURRENT_TIMESTAMP,
          expected_ending_cash = ROUND(?*100),
          actual_ending_cash = ROUND(?*100),
          cash_difference = ROUND(?*100),
          status = 'CLOSED',
          closing_notes = ?,
          auto_closed = ?,
          denomination_counts = ?,
          manager_name = ?,
          difference_reason = ?,
          approval_id = ?
        WHERE id = ?
      `, [expected, actualEndingCash, diff, closingNotes, autoClosed ? 1 : 0,
        denominations ? JSON.stringify(denominations) : null, managerName, differenceReason ?? null, approvalId ?? null, shiftId]);

      // Settle the difference in the books: shortage → expense, overage → income (account 5292).
      if (diff !== null && diff !== 0) {
        if (approvalId && !approvalId.startsWith('direct:')) {
          new OperationApprovalGate(this.db).consume(approvalId, 'CASH_VARIANCE', shiftId, sqliteDb);
        }
        const amount = Math.abs(diff);
        postLedgerEntry(sqliteDb.getDatabase(), {
          date: localDateString(),
          description: `${diff < 0 ? 'عجز' : 'زيادة'} صندوق وردية ${shift.shiftNumber}`,
          referenceType: 'CASH_VARIANCE',
          referenceId: shiftId,
          createdBy: performedBy,
          branchId: shift.branchId ?? null,
          lines: diff < 0
            ? [{ accountCode: '5292', debit: amount, credit: 0, costCenterId: this.branchCostCenter(shift.branchId) }, { accountCode: '1101', debit: 0, credit: amount }]
            : [{ accountCode: '1101', debit: amount, credit: 0 }, { accountCode: '5292', debit: 0, credit: amount, costCenterId: this.branchCostCenter(shift.branchId) }],
        });
      }

      // Shift reconciliation: restaurant bills of this shift whose ingredient
      // deduction FAILED leave stock overstated; surface them in the close record.
      let pendingRecipeDeductions = 0;
      try {
        pendingRecipeDeductions = Number(this.db.query<{ c: number }>(
          `SELECT COUNT(*) AS c FROM restaurant_recipe_consumptions c
           JOIN warehouses w ON w.id = c.warehouse_id
           JOIN cash_registers cr ON cr.id = ? AND cr.branch_id = w.branch_id
           WHERE c.status = 'FAILED' AND c.created_at >= ?`,
          [shift.registerId, shift.openedAt]
        )[0]?.c ?? 0);
      } catch { /* restaurant tables not present */ }

      sqliteDb.run(`
        INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
        VALUES (?, ?, ?, ?, 'CASHIER', ?, ?)
      `, [
        `aud_${uuidv4().substring(0, 8)}`,
        performedBy,
        autoClosed ? 'النظام - إغلاق تلقائي' : 'الكاشير',
        autoClosed ? 'إغلاق وردية تلقائي' : 'إغلاق وردية الكاشير',
        shiftId,
        JSON.stringify({ expected, actualEndingCash, diff, autoClosed, pendingRecipeDeductions, varianceSettlement: approvalId ?? null, differenceReason: differenceReason ?? null }),
      ]);

      return this.db.query<CashShift>(`SELECT * FROM cash_shifts WHERE id = ?`, [shiftId]).map((row) => unscaleMoneyRow(row, CASH_SHIFT_MONEY_FIELDS))[0];
    });
  }

  public getExpenseCategories(): ExpenseCategory[] {
    return this.db.query<ExpenseCategory>(`SELECT * FROM expense_categories ORDER BY name ASC`);
  }

  public async getExpenseCategoriesAsync(): Promise<ExpenseCategory[]> {
    return this.db.queryAsync<ExpenseCategory>(`SELECT * FROM expense_categories ORDER BY name ASC`);
  }

  private buildExpensesQuery(dateFrom: string | undefined, dateTo: string | undefined, actor: ReturnType<typeof AuthService.requireAuth>): { sql: string; params: any[] } {
    const scope = this.branchAccess.sqlScope('e.branch_id', 'cr.branch_id', actor);
    let sql = `
      SELECT e.id, e.category, e.amount / 100.0 AS amount,
             e.register_id AS registerId, e.branch_id AS branchId, e.shift_id AS shiftId,
             e.payment_type AS paymentType, e.date, e.recipient, e.description,
             e.performed_by AS performedBy, e.created_at AS createdAt,
             u.full_name AS performedByName, e.expense_number AS expenseNumber, e.attachment, e.attachment_name AS attachmentName,
             e.account_code AS accountCode, e.cost_center_id AS costCenterId, e.approval_id AS approvalId,
             b.name AS branchName
      FROM expenses e
      LEFT JOIN users u ON e.performed_by = u.id
      LEFT JOIN cash_registers cr ON cr.id = e.register_id
      LEFT JOIN branches b ON b.id = e.branch_id
    `;
    const params: any[] = [];
    sql += ` WHERE ${scope.clause}`;
    params.push(...scope.params);

    if (dateFrom) {
      sql += ` AND e.date >= ?`;
      params.push(dateFrom);
    }
    if (dateTo) {
      sql += ` AND e.date <= ?`;
      params.push(dateTo);
    }

    sql += ` ORDER BY e.created_at DESC`;
    return { sql, params };
  }

  public getAllExpenses(dateFrom?: string, dateTo?: string): Expense[] {
    const actor = AuthService.requireAuth();
    const { sql, params } = this.buildExpensesQuery(dateFrom, dateTo, actor);
    return this.db.query<Expense>(sql, params);
  }

  public async getAllExpensesAsync(dateFrom?: string, dateTo?: string): Promise<Expense[]> {
    const actor = AuthService.requireAuth();
    const { sql, params } = this.buildExpensesQuery(dateFrom, dateTo, actor);
    return this.db.queryAsync<Expense>(sql, params);
  }

  public async addExpense(
    category: string,
    amount: number,
    description: string,
    registerId = 'cr_main',
    shiftId?: string,
    paymentType: PaymentType = 'CASH',
    recipient = '',
    performedBy = 'usr_admin',
    options: { approvalId?: string; attachment?: string | null; attachmentName?: string | null; costCenterId?: string | null; enforceReceipt?: boolean } = {}
  ): Promise<Expense> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.cashier.expenses.expense');
    if (amount <= 0) throw new Error('مبلغ المصروف يجب أن يكون أكبر من الصفر.');
    if (options.attachment && options.attachment.length > 3_000_000) throw new Error('المرفق كبير جدًا (الحد 2 ميجابايت).');
    const branchId = this.branchAccess.requireRegisterAccess(registerId, actor);
    const { accountCode: expenseAccount, requiresReceipt } = this.expenseAccountFor(category);
    if (options.enforceReceipt && requiresReceipt && !options.attachment) throw new Error(`تصنيف «${category}» يتطلب إرفاق مستند إثبات (فاتورة/إيصال).`);
    const costCenterId = options.costCenterId || this.branchCostCenter(branchId) || null;

    // ── Approval gate: سقف المصروف-policy.maxValue أو الحد اليومي للمصروفات ──
    const gate = new OperationApprovalGate(this.db);
    const { policy: expensePolicy, required: policyRequired } = gate.evaluate('finance.expense.create', amount);
    const today = localDateString();
    const dailyLimit = AppConfigService.getPolicyNumber('finance.dailyExpenseLimit', 0);
    let dailyExceeded = false;
    let spentToday: number | null = null;
    if (dailyLimit > 0) {
      spentToday = Number((await this.db.queryAsync<{ total: number }>(
        `SELECT COALESCE(SUM(amount), 0) / 100.0 AS total FROM expenses WHERE branch_id = ? AND date = ?`,
        [branchId, today]
      ))[0]?.total || 0);
      dailyExceeded = round2(spentToday + amount) > dailyLimit;
    }
    const approvalRequired = policyRequired || dailyExceeded;
    let resolvedApprovalId: string | null = null;
    if (approvalRequired) {
      const details = {
        category, amount, description, paymentType, registerId, branchId,
        dailySpent: spentToday,
        dailyLimit: dailyLimit > 0 ? dailyLimit : null,
        reasons: [...(policyRequired ? ['policy'] : []), ...(dailyExceeded ? ['daily_limit'] : [])],
      };
      resolvedApprovalId = options.approvalId
        ?? gate.findApproved('finance.expense.create', 'EXPENSE', { amount, category });
      if (options.approvalId) {
        gate.assertApproved(options.approvalId, 'finance.expense.create', { amount, category });
      }
      if (!resolvedApprovalId) {
        const approvalId = gate.requestApproval({
          operationCode: 'finance.expense.create',
          requestType: 'EXPENSE',
          title: `مصروف ${category} — ${amount} ج`,
          description: `${description}${recipient ? ` · المستفيد: ${recipient}` : ''}`,
          branchId,
          requestedValue: amount,
          details: { ...details, dedupeKey: `expense:${branchId}:${category}:${amount}:${today}`, policy: expensePolicy },
        });
        gate.throwRequested(approvalId);
      }
    }
    if (shiftId) {
      const shift = (await this.db.queryAsync<{ registerId: string; status: string }>(
        'SELECT register_id AS registerId, status FROM cash_shifts WHERE id = ? AND branch_id = ?',
        [shiftId, branchId]
      ))[0];
      if (!shift || shift.status !== 'OPEN' || shift.registerId !== registerId) {
        throw new Error('الوردية المحددة غير مفتوحة أو لا تتبع خزينة هذا الفرع.');
      }
    }

    const expId = `exp_${uuidv4().substring(0, 8)}`;

    return this.db.executeDurableTransaction(async (sqliteDb) => {
      // بُعدا المبلغ والنطاق داخل المعاملة — استهلاك اعتماد المبلغ ذرّي
      // مع قيد المصروف (فوق بوابة OperationApprovalGate القائمة).
      PermissionService.require(actor, 'ui.cashier.expenses.expense', undefined, {
        branchId,
        amount,
        operation: 'ui.cashier.expenses.expense',
      });
      // 1. Insert Expense
      sqliteDb.run(`
        INSERT INTO expenses (
          id, category, amount, register_id, shift_id, branch_id, payment_type, date, recipient, description, performed_by,
          expense_number, attachment, attachment_name, account_code, cost_center_id, approval_id
        ) VALUES (?, ?, ROUND(?*100), ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [expId, category, amount, registerId, shiftId || null, branchId, paymentType, today, recipient || null, description, actor.id,
        sqliteDb.nextNumber('EXP'), options.attachment ?? null, options.attachmentName ?? null, expenseAccount, costCenterId, resolvedApprovalId]);

      // 2. Deduct from Cash register if cash
      if (paymentType === 'CASH') {
        sqliteDb.run(`UPDATE cash_registers SET current_balance = current_balance - ROUND(?*100) WHERE id = ?`, [amount, registerId]);
      }
      postLedgerEntry(sqliteDb.getDatabase(), {
        date: today,
        description,
        referenceType: 'EXPENSE',
        referenceId: expId,
        createdBy: actor.id,
        branchId,
        lines: [
          { accountCode: expenseAccount, debit: amount, credit: 0, costCenterId: costCenterId ?? undefined },
          { accountCode: paymentAccountCode(paymentType), debit: 0, credit: amount },
        ],
      });
      sqliteDb.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
         VALUES (?, ?, ?, 'تسجيل مصروف', 'CASHIER', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, expId, JSON.stringify({ category, amount, description, paymentType })]
      );
      new BusinessRecordSyncService(sqliteDb).capture(sqliteDb, 'expense', expId, 'CREATE');

      // 3. Update shift if active
      if (shiftId) {
        sqliteDb.run(`UPDATE cash_shifts SET total_expenses = total_expenses + ROUND(?*100) WHERE id = ?`, [amount, shiftId]);
      }

      if (resolvedApprovalId) {
        gate.consume(resolvedApprovalId, 'EXPENSE', expId, sqliteDb);
      }

      return {
        id: expId,
        category,
        amount,
        registerId,
        branchId,
        shiftId,
        paymentType,
        date: today,
        recipient,
        description,
        performedBy,
        createdAt: new Date().toISOString()
      };
    });
  }

  public async updateExpense(
    id: string,
    patch: { category: string; amount: number; description: string; recipient?: string; paymentType: PaymentType; registerId?: string }
  ): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'cashier.expense.update');
    const scope = this.branchAccess.sqlScope('e.branch_id', 'cr.branch_id', actor);
    const current = (await this.db.queryAsync<any>(`
      SELECT e.*, e.branch_id AS branchId
      FROM expenses e LEFT JOIN cash_registers cr ON cr.id = e.register_id
      WHERE e.id = ? AND ${scope.clause}
    `, [id, ...scope.params])).map((row) => unscaleMoneyRow(row, EXPENSE_MONEY_FIELDS))[0];
    if (!current) throw new Error('المصروف غير موجود.');
    if (!patch.description.trim()) throw new Error('بيان المصروف مطلوب.');
    if (!patch.amount || patch.amount <= 0) throw new Error('أدخل مبلغًا صحيحًا أكبر من صفر.');

    const registerId = patch.registerId || current.register_id || 'cr_main';
    const branchId = this.branchAccess.requireRegisterAccess(registerId, actor, current.branchId);
    const updatedAccount = this.expenseAccountFor(patch.category).accountCode;
    await this.db.executeDurableTransaction(async (db) => {
      const ledgerDb = db.getDatabase();
      const currentPosting = ledgerDb.exec(`
        SELECT id FROM journal_entries
        WHERE ((reference_type = 'EXPENSE' AND reference_id = ?)
           OR (reference_type = 'EXPENSE_EDIT' AND reference_id LIKE ?))
          AND NOT EXISTS (
            SELECT 1 FROM journal_entries reversal
            WHERE reversal.reference_type = 'EXPENSE_REVERSAL'
              AND reversal.reference_id LIKE journal_entries.id || ':%'
          )
        ORDER BY created_at DESC, id DESC LIMIT 1
      `, [id, `${id}:%`])[0]?.values[0]?.[0];
      if (currentPosting) {
        reverseLedgerEntry(ledgerDb, String(currentPosting), {
          date: localDateString(), description: `Reverse expense ${current.description}`,
          referenceType: 'EXPENSE_REVERSAL', referenceId: `${currentPosting}:${uuidv4()}`, createdBy: actor.id,
        });
      }
      if (current.payment_type === 'CASH') {
        db.run('UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?', [current.amount, current.register_id]);
        if (current.shift_id) {
          db.run('UPDATE cash_shifts SET total_expenses = total_expenses - ROUND(?*100) WHERE id = ?', [current.amount, current.shift_id]);
        }
      }
      if (patch.paymentType === 'CASH') {
        db.run('UPDATE cash_registers SET current_balance = current_balance - ROUND(?*100) WHERE id = ?', [patch.amount, registerId]);
        if (current.shift_id) {
          db.run('UPDATE cash_shifts SET total_expenses = total_expenses + ROUND(?*100) WHERE id = ?', [patch.amount, current.shift_id]);
        }
      }
      db.run(
        `UPDATE expenses SET category = ?, amount = ROUND(?*100), description = ?, recipient = ?, payment_type = ?, register_id = ?, branch_id = ?, account_code = ?
         WHERE id = ?`,
        [patch.category, patch.amount, patch.description.trim(), patch.recipient || null, patch.paymentType, registerId, branchId, updatedAccount, id]
      );
      postLedgerEntry(ledgerDb, {
        date: localDateString(), description: patch.description.trim(),
        referenceType: 'EXPENSE_EDIT', referenceId: `${id}:${uuidv4()}`, createdBy: actor.id,
        branchId,
        lines: [
          { accountCode: updatedAccount, debit: patch.amount, credit: 0, costCenterId: current.cost_center_id ?? undefined },
          { accountCode: paymentAccountCode(patch.paymentType), debit: 0, credit: patch.amount },
        ],
      });
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
         VALUES (?, ?, ?, 'تعديل مصروف', 'CASHIER', ?, ?, ?)`,
        [
          `aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id,
          JSON.stringify({ amount: current.amount, category: current.category, description: current.description }),
          JSON.stringify({ amount: patch.amount, category: patch.category, description: patch.description }),
        ]
      );
      new BusinessRecordSyncService(db).capture(db, 'expense', id, 'UPDATE');
    });
  }

  public async deleteExpense(id: string): Promise<void> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'cashier.expense.delete');
    const scope = this.branchAccess.sqlScope('e.branch_id', 'cr.branch_id', actor);
    const expense = (await this.db.queryAsync<any>(`
      SELECT e.*, e.branch_id AS branchId
      FROM expenses e LEFT JOIN cash_registers cr ON cr.id = e.register_id
      WHERE e.id = ? AND ${scope.clause}
    `, [id, ...scope.params])).map((row) => unscaleMoneyRow(row, EXPENSE_MONEY_FIELDS))[0];
    if (!expense) throw new Error('المصروف غير موجود.');
    this.branchAccess.requireRegisterAccess(expense.register_id, actor, expense.branchId);

    await this.db.executeDurableTransaction(async (db) => {
      const ledgerDb = db.getDatabase();
      const currentPosting = ledgerDb.exec(`
        SELECT id FROM journal_entries
        WHERE ((reference_type = 'EXPENSE' AND reference_id = ?)
           OR (reference_type = 'EXPENSE_EDIT' AND reference_id LIKE ?))
          AND NOT EXISTS (
            SELECT 1 FROM journal_entries reversal
            WHERE reversal.reference_type = 'EXPENSE_REVERSAL'
              AND reversal.reference_id LIKE journal_entries.id || ':%'
          )
        ORDER BY created_at DESC, id DESC LIMIT 1
      `, [id, `${id}:%`])[0]?.values[0]?.[0];
      if (currentPosting) {
        reverseLedgerEntry(ledgerDb, String(currentPosting), {
          date: localDateString(), description: `Reverse deleted expense ${expense.description}`,
          referenceType: 'EXPENSE_REVERSAL', referenceId: `${currentPosting}:${uuidv4()}`, createdBy: actor.id,
        });
      }
      if (expense.payment_type === 'CASH') {
        db.run('UPDATE cash_registers SET current_balance = current_balance + ROUND(?*100) WHERE id = ?', [expense.amount, expense.register_id]);
        if (expense.shift_id) {
          db.run('UPDATE cash_shifts SET total_expenses = total_expenses - ROUND(?*100) WHERE id = ?', [expense.amount, expense.shift_id]);
        }
      }
      db.run('DELETE FROM expenses WHERE id = ?', [id]);
      new BusinessRecordSyncService(db).capture(db, 'expense', id, 'DELETE');
      db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values)
         VALUES (?, ?, ?, 'حذف مصروف', 'CASHIER', ?, ?)`,
        [
          `aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, id,
          JSON.stringify({ category: expense.category, amount: expense.amount, description: expense.description }),
        ]
      );
    });
  }
}
