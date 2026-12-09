import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';
import { localDateString } from '../../../utils/shared/date';
import { restaurantSettingsService } from './RestaurantSettingsService';

const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;
const month = () => localDateString().slice(0, 7);

export interface TipsSummary {
  totalTips: number;
  ordersCount: number;
  byWaiter: Array<{ waiterId: string | null; waiterName: string; tips: number; orders: number }>;
}

export interface TipEmployeeOption { id: string; name: string; hasLinkedUser: boolean }

export interface TipsDistributionInput {
  from: string; // YYYY-MM-DD
  to: string;   // YYYY-MM-DD
  branchId?: string | null;
  waitersPct: number;
  waiterEmployeeIds: string[];
  kitchenEmployeeIds: string[];
}

/**
 * عمولة النادل وتوزيع الإكراميات. تُسجَّل في جدول عمولات الموارد البشرية
 * (commissions، source_type = MANUAL، حالة PENDING) فتظهر في شاشة العمولات
 * وتُصرف مع الرواتب. التسجيل عند الفوترة best-effort ولا يُفشل الفاتورة.
 */
export class RestaurantWaiterPayService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  /** Called after a bill is committed. Never throws. */
  public accrueOnBill(input: {
    orderId: string; orderNumber: string; branchId: string; waiterUserId: string | null;
    shiftId?: string | null; invoiceId: string; netBase: number; tip: number; commissionPct: number; actorId: string;
  }): { commissionCreated: boolean; tipRecorded: boolean } {
    const result = { commissionCreated: false, tipRecorded: false };
    try {
      if (input.tip > 0) {
        this.db.run(
          `INSERT OR IGNORE INTO restaurant_order_tips (id, order_id, invoice_id, branch_id, waiter_id, shift_id, tip_minor)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [`tip_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.orderId, input.invoiceId, input.branchId,
            input.waiterUserId, input.shiftId ?? null, minor(input.tip)]
        );
        result.tipRecorded = true;
      }
      if (input.commissionPct > 0 && input.waiterUserId && input.netBase > 0) {
        const employee = this.db.query<{ id: string }>(
          `SELECT id FROM employees WHERE user_id = ? AND is_active = 1 LIMIT 1`, [input.waiterUserId]
        )[0];
        if (!employee) return result;
        const sourceId = `restaurant_invoice:${input.invoiceId}`;
        const exists = this.db.query<{ id: string }>(
          `SELECT id FROM commissions WHERE source_type = 'MANUAL' AND source_id = ? LIMIT 1`, [sourceId]
        )[0];
        if (exists) return result;
        const base = minor(input.netBase);
        const amount = Math.round((base * input.commissionPct) / 100);
        if (amount <= 0) return result;
        this.db.run(
          `INSERT INTO commissions (id, employee_id, source_type, source_id, period_month, branch_id,
             base_amount, percentage, commission_amount, status, notes, created_by)
           VALUES (?, ?, 'MANUAL', ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
          [`com_${uuidv4().substring(0, 8)}`, employee.id, sourceId, month(), input.branchId, base,
            input.commissionPct, amount, `عمولة نادل — طلب ${input.orderNumber}`, input.actorId]
        );
        result.commissionCreated = true;
      }
    } catch (error) {
      console.error(`Failed to accrue waiter pay for restaurant order ${input.orderId}`, error);
    }
    return result;
  }

  private requireManage() {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['restaurant.settings.manage', 'restaurant.manage']);
    return actor;
  }

  /** Undistributed tips between two dates (inclusive), grouped by waiter. */
  public getTipsSummary(from: string, to: string, branchId?: string | null): TipsSummary {
    const actor = this.requireManage();
    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const params: unknown[] = [from, to, ...scope.params];
    let branchClause = '';
    if (branchId) { branchClause = ' AND t.branch_id = ?'; params.push(branchId); }
    const rows = this.db.query<{ waiterId: string | null; waiterName: string | null; tips: number; orders: number }>(
      `SELECT t.waiter_id AS waiterId, u.full_name AS waiterName, SUM(t.tip_minor) AS tips, COUNT(*) AS orders
       FROM restaurant_order_tips t LEFT JOIN users u ON u.id = t.waiter_id
       WHERE t.distribution_id IS NULL AND date(t.created_at) BETWEEN ? AND ? AND ${scope.clause}${branchClause}
       GROUP BY t.waiter_id ORDER BY tips DESC`,
      params
    );
    const byWaiter = rows.map((r) => ({
      waiterId: r.waiterId, waiterName: r.waiterName ?? 'غير محدد', tips: major(r.tips), orders: Number(r.orders),
    }));
    return {
      totalTips: Math.round(byWaiter.reduce((s, r) => s + r.tips * 100, 0)) / 100,
      ordersCount: byWaiter.reduce((s, r) => s + r.orders, 0),
      byWaiter,
    };
  }

  public getEligibleEmployees(): TipEmployeeOption[] {
    const actor = this.requireManage();
    const scope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    return this.db.query<{ id: string; name: string; userId: string | null }>(
      `SELECT e.id, e.full_name AS name, e.user_id AS userId FROM employees e
       WHERE e.is_active = 1 AND ${scope.clause} ORDER BY e.full_name`,
      scope.params
    ).map((r) => ({ id: r.id, name: r.name, hasLinkedUser: !!r.userId }));
  }

  /**
   * Splits the undistributed tips of the range: `waitersPct` to the chosen waiters, the
   * rest to the chosen kitchen staff (equal shares, rounding remainder to the first person),
   * writes one pending HR commission per person and marks the tips as distributed.
   */
  public distributeTips(input: TipsDistributionInput): { distributionId: string; total: number; perWaiter: number; perKitchen: number; people: number } {
    const actor = this.requireManage();
    const pct = Number(input.waitersPct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) throw new Error('نسبة الصالة غير صالحة.');
    const waiters = [...new Set(input.waiterEmployeeIds)];
    const kitchen = [...new Set(input.kitchenEmployeeIds)].filter((id) => !waiters.includes(id));
    if (!waiters.length && pct > 0) throw new Error('اختر موظفًا واحدًا على الأقل لنصيب الصالة.');
    if (!kitchen.length && pct < 100) throw new Error('اختر موظفًا واحدًا على الأقل لنصيب المطبخ.');

    const scope = this.branchAccess.sqlScope('t.branch_id', undefined, actor);
    const params: unknown[] = [input.from, input.to, ...scope.params];
    let branchClause = '';
    if (input.branchId) { branchClause = ' AND t.branch_id = ?'; params.push(input.branchId); }
    const where = `t.distribution_id IS NULL AND date(t.created_at) BETWEEN ? AND ? AND ${scope.clause}${branchClause}`;
    const totalMinor = Number(this.db.query<{ s: number | null }>(
      `SELECT SUM(t.tip_minor) AS s FROM restaurant_order_tips t WHERE ${where}`, params
    )[0]?.s ?? 0);
    if (totalMinor <= 0) throw new Error('لا توجد إكراميات غير موزعة في هذه الفترة.');

    const branchId = input.branchId
      ?? this.db.query<{ b: string }>(`SELECT t.branch_id AS b FROM restaurant_order_tips t WHERE ${where} LIMIT 1`, params)[0]?.b
      ?? null;
    const waitersMinor = Math.round((totalMinor * pct) / 100);
    const kitchenMinor = totalMinor - waitersMinor;
    const distributionId = `tipd_${uuidv4().replace(/-/g, '').slice(0, 10)}`;

    const split = (amount: number, people: string[]) => {
      if (!people.length || amount <= 0) return [] as Array<[string, number]>;
      const each = Math.floor(amount / people.length);
      const rest = amount - each * people.length;
      return people.map((id, i): [string, number] => [id, each + (i === 0 ? rest : 0)]);
    };
    const shares = [...split(waitersMinor, waiters), ...split(kitchenMinor, kitchen)].filter(([, v]) => v > 0);

    this.db.executeTransaction((db) => {
      for (const [employeeId, amount] of shares) {
        db.run(
          `INSERT INTO commissions (id, employee_id, source_type, source_id, period_month, branch_id,
             base_amount, percentage, commission_amount, status, notes, created_by)
           VALUES (?, ?, 'MANUAL', ?, ?, ?, ?, 100, ?, 'PENDING', ?, ?)`,
          [`com_${uuidv4().substring(0, 8)}`, employeeId, `restaurant_tips:${distributionId}:${employeeId}`, month(), branchId,
            totalMinor, amount, `إكرامية موزعة ${input.from} → ${input.to}`, actor.id]
        );
      }
      db.run(
        `UPDATE restaurant_order_tips AS t SET distribution_id = ? WHERE ${where}`,
        [distributionId, ...params]
      );
    });

    const perWaiter = waiters.length ? major(Math.floor(waitersMinor / waiters.length)) : 0;
    const perKitchen = kitchen.length ? major(Math.floor(kitchenMinor / kitchen.length)) : 0;
    try {
      restaurantSettingsService.appendTipsDistribution({
        id: distributionId, at: new Date().toISOString(), shiftId: null, tipsTotal: major(totalMinor), waitersPct: pct,
        waitersCount: waiters.length, kitchenCount: kitchen.length,
        waitersShare: major(waitersMinor), kitchenShare: major(kitchenMinor), perWaiter, perKitchen,
      });
    } catch { /* history is informational */ }
    return { distributionId, total: major(totalMinor), perWaiter, perKitchen, people: shares.length };
  }
}
