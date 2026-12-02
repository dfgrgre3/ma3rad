import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import type { RestaurantCoupon, RestaurantFeedback, RestaurantLoyaltyAccount, RestaurantLoyaltyTransaction } from './types';

const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;
const round2 = (value: number) => Math.round(value * 100) / 100;

export class RestaurantEngagementService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  // ── Loyalty ─────────────────────────────────────────────────────────────

  public getLoyaltyAccounts(search?: string): RestaurantLoyaltyAccount[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('a.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (search) {
      clauses.push('(c.name LIKE ? OR c.phone LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    return this.db.query<any>(
      `SELECT a.id, a.customer_id AS customerId, c.name AS customerName, c.phone AS customerPhone,
              a.points_balance AS pointsBalance, a.is_frozen AS isFrozenFlag
       FROM restaurant_loyalty_accounts a
       JOIN customers c ON c.id = a.customer_id
       WHERE ${clauses.join(' AND ')}
       ORDER BY a.points_balance DESC LIMIT 300`,
      params
    ).map((row: any) => ({
      id: row.id, customerId: row.customerId, customerName: row.customerName,
      customerPhone: row.customerPhone, pointsBalance: row.pointsBalance,
      isFrozen: row.isFrozenFlag === 1,
    }));
  }

  public getLoyaltyAccount(customerId: string): RestaurantLoyaltyAccount | null {
    return this.getLoyaltyAccounts().find((a) => a.customerId === customerId) ?? null;
  }

  public getLoyaltyTransactions(accountId: string): RestaurantLoyaltyTransaction[] {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(
      `SELECT t.id, t.account_id AS accountId, t.order_id AS orderId, t.points,
              t.type, t.balance_after AS balanceAfter, t.notes, t.created_at AS createdAt
       FROM restaurant_loyalty_transactions t
       WHERE t.account_id = ?
       ORDER BY t.created_at DESC LIMIT 200`,
      [accountId]
    ).map((row: any) => ({ ...row, balanceAfter: row.balanceAfter }));
  }

  private getOrCreateAccount(customerId: string, branchId: string | null, actorId: string): string {
    const existing = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
    )[0];
    if (existing) return existing.id;
    const id = `rla_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO restaurant_loyalty_accounts (id, customer_id, branch_id) VALUES (?, ?, ?)`,
      [id, customerId, branchId]
    );
    void actorId;
    return id;
  }

  public adjustPoints(customerId: string, points: number, type: 'EARN' | 'REDEEM' | 'ADJUST', notes?: string): RestaurantLoyaltyAccount {
    const actor = this.requirePermission('restaurant.loyalty.manage');
    if (!Number.isInteger(points) || points === 0) throw new Error('النقاط يجب أن تكون رقماً صحيحاً غير صفري.');
    const customer = this.db.query<{ id: string }>(
      `SELECT id FROM customers WHERE id = ?`, [customerId]
    )[0];
    if (!customer) throw new Error('العميل غير موجود.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const accountId = this.getOrCreateAccount(customerId, branchId, actor.id);
    const account = this.db.query<{ pointsBalance: number; isFrozen: number }>(
      `SELECT points_balance AS pointsBalance, is_frozen AS isFrozen FROM restaurant_loyalty_accounts WHERE id = ?`,
      [accountId]
    )[0];
    if (account.isFrozen === 1 && type !== 'ADJUST') throw new Error('حساب الولاء مجمد.');
    const next = account.pointsBalance + (type === 'REDEEM' ? -Math.abs(points) : points);
    if (next < 0) throw new Error('رصيد النقاط لا يكفي.');
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_loyalty_accounts SET points_balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [next, accountId]
      );
      db.run(
        `INSERT INTO restaurant_loyalty_transactions (id, account_id, points, type, balance_after, notes, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [`rlt_${uuidv4().replace(/-/g, '').slice(0, 12)}`, accountId, points, type, next,
          notes?.trim() || null, actor.id]
      );
    });
    return this.getLoyaltyAccounts().find((a) => a.customerId === customerId)!;
  }

  public setLoyaltyFrozen(customerId: string, isFrozen: boolean): void {
    this.requirePermission('restaurant.loyalty.manage');
    const account = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
    )[0];
    if (!account) throw new Error('حساب الولاء غير موجود.');
    this.db.run(
      `UPDATE restaurant_loyalty_accounts SET is_frozen = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isFrozen ? 1 : 0, account.id]
    );
  }

  /**
   * Expires the balance of accounts with no loyalty activity for `days` days.
   * Writes an ADJUST transaction per account so the ledger stays auditable.
   * Returns the number of accounts and total points expired.
   */
  public expireInactivePoints(days: number): { accounts: number; points: number } {
    const actor = this.requirePermission('restaurant.loyalty.manage');
    if (!Number.isInteger(days) || days <= 0) throw new Error('عدد أيام الصلاحية غير صالح.');
    const scope = this.branchAccess.sqlScope('a.branch_id', undefined, actor);
    const stale = this.db.query<{ id: string; points: number }>(
      `SELECT a.id, a.points_balance AS points
       FROM restaurant_loyalty_accounts a
       WHERE ${scope.clause} AND a.points_balance > 0 AND a.is_frozen = 0
         AND COALESCE((SELECT MAX(t.created_at) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id), a.updated_at)
             < datetime('now', ?)`,
      [...scope.params, `-${days} days`]
    );
    if (!stale.length) return { accounts: 0, points: 0 };
    this.db.executeTransaction((db) => {
      for (const acc of stale) {
        db.run(
          `UPDATE restaurant_loyalty_accounts SET points_balance = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [acc.id]
        );
        db.run(
          `INSERT INTO restaurant_loyalty_transactions (id, account_id, points, type, balance_after, notes, created_by)
           VALUES (?, ?, ?, 'ADJUST', 0, ?, ?)`,
          [`rlt_${uuidv4().replace(/-/g, '').slice(0, 12)}`, acc.id, -acc.points,
            `انتهاء صلاحية النقاط بعد ${days} يوم دون نشاط`, actor.id]
        );
      }
    });
    return { accounts: stale.length, points: stale.reduce((s, a) => s + a.points, 0) };
  }

  /** Earn multiplier of the highest active custom tier the balance qualifies for (1 when none). */
  public tierMultiplier(balance: number): number {
    const row = this.db.query<{ m: number }>(
      `SELECT earn_multiplier AS m FROM restaurant_loyalty_tiers
       WHERE is_active = 1 AND min_points <= ? ORDER BY min_points DESC LIMIT 1`, [balance]
    )[0];
    return row?.m && row.m > 0 ? row.m : 1;
  }

  /** Spends points on a configured reward; recorded in the ledger as a REDEEM. */
  public redeemReward(customerId: string, rewardId: string): RestaurantLoyaltyAccount {
    const reward = this.db.query<{ name: string; cost: number; active: number }>(
      `SELECT name, points_cost AS cost, is_active AS active FROM restaurant_loyalty_rewards WHERE id = ?`, [rewardId]
    )[0];
    if (!reward) throw new Error('المكافأة غير موجودة.');
    if (reward.active !== 1) throw new Error('المكافأة موقوفة.');
    return this.adjustPoints(customerId, reward.cost, 'REDEEM', `استبدال مكافأة: ${reward.name}`);
  }

  /** Called after billing: earns points (1 point per `pointsPerCurrency` spent). */
  public earnForOrder(customerId: string, orderId: string, orderTotal: number, pointsPerCurrency = 1): void {
    if (orderTotal <= 0 || pointsPerCurrency <= 0) return;
    const basePoints = Math.floor(orderTotal * pointsPerCurrency);
    if (basePoints <= 0) return;
    const branchId = this.db.query<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_orders WHERE id = ?`, [orderId]
    )[0]?.branchId ?? null;
    const accountId = this.getOrCreateAccount(customerId, branchId, 'system');
    const account = this.db.query<{ pointsBalance: number; isFrozen: number }>(
      `SELECT points_balance AS pointsBalance, is_frozen AS isFrozen FROM restaurant_loyalty_accounts WHERE id = ?`,
      [accountId]
    )[0];
    if (account.isFrozen === 1) return;
    const multiplier = this.tierMultiplier(account.pointsBalance);
    const points = Math.floor(basePoints * multiplier);
    if (points <= 0) return;
    const next = account.pointsBalance + points;
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_loyalty_accounts SET points_balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [next, accountId]
      );
      db.run(
        `INSERT INTO restaurant_loyalty_transactions (id, account_id, order_id, points, type, balance_after, notes)
         VALUES (?, ?, ?, ?, 'EARN', ?, ?)`,
        [`rlt_${uuidv4().replace(/-/g, '').slice(0, 12)}`, accountId, orderId, points, next,
          multiplier !== 1 ? `نقاط طلب ${orderId} (×${multiplier})` : `نقاط طلب ${orderId}`]
      );
    });
  }

  // ── Coupons ─────────────────────────────────────────────────────────────

  public getCoupons(): RestaurantCoupon[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('cp.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT cp.id, cp.code, cp.branch_id AS branchId, cp.type, cp.percent_value AS percentValue,
              cp.value_minor AS valueMinor, cp.min_order_minor AS minOrderMinor,
              cp.max_uses AS maxUses, cp.used_count AS usedCount,
              cp.starts_at AS startsAt, cp.ends_at AS endsAt, cp.is_active AS isActiveFlag
       FROM restaurant_coupons cp
       WHERE (cp.branch_id IS NULL OR ${scope.clause})
       ORDER BY cp.code`,
      scope.params
    ).map((row: any) => ({
      id: row.id, code: row.code, branchId: row.branchId, type: row.type,
      percentValue: row.percentValue, value: major(row.valueMinor),
      minOrder: major(row.minOrderMinor), maxUses: row.maxUses, usedCount: row.usedCount,
      startsAt: row.startsAt, endsAt: row.endsAt, isActive: row.isActiveFlag === 1,
    }));
  }

  public saveCoupon(input: {
    id?: string; code: string; type?: 'PERCENT' | 'FIXED'; percentValue?: number;
    value?: number; minOrder?: number; maxUses?: number | null;
    startsAt?: string; endsAt?: string; isActive?: boolean; branchId?: string | null;
  }): RestaurantCoupon {
    const actor = this.requirePermission('restaurant.coupons.manage');
    const code = input.code.trim().toUpperCase();
    if (!code) throw new Error('كود الكوبون مطلوب.');
    const type = input.type ?? 'PERCENT';
    const branchId = input.branchId === undefined
      ? this.branchAccess.getDefaultAccessibleBranchId(actor)
      : input.branchId;
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    const now = new Date().toISOString();
    let resultId = input.id;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_coupons SET code = ?, type = ?, percent_value = ?, value_minor = ?,
           min_order_minor = ?, max_uses = ?, starts_at = ?, ends_at = ?, is_active = ?, updated_at = ?
         WHERE id = ?`,
        [code, type, input.percentValue ?? null, minor(input.value ?? 0),
          minor(input.minOrder ?? 0), input.maxUses ?? null, input.startsAt || null,
          input.endsAt || null, input.isActive === false ? 0 : 1, now, input.id]
      );
    } else {
      const id = `rcp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      this.db.run(
        `INSERT INTO restaurant_coupons
          (id, code, branch_id, type, percent_value, value_minor, min_order_minor, max_uses, starts_at, ends_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, code, branchId, type, input.percentValue ?? null, minor(input.value ?? 0),
          minor(input.minOrder ?? 0), input.maxUses ?? null, input.startsAt || null, input.endsAt || null]
      );
      resultId = id;
    }
    return this.getCoupons().find((c) => c.id === resultId)!;
  }

  public deleteCoupon(id: string): void {
    this.requirePermission('restaurant.coupons.manage');
    this.db.run(`DELETE FROM restaurant_coupons WHERE id = ?`, [id]);
  }

  /** Validate a coupon against an order total; returns discount in major units or throws. */
  public validateCoupon(code: string, orderTotal: number, branchId?: string): { couponId: string; discount: number } {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.view');
    const row = this.db.query<any>(
      `SELECT cp.id, cp.type, cp.percent_value AS percentValue, cp.value_minor AS valueMinor,
              cp.min_order_minor AS minOrderMinor, cp.max_uses AS maxUses, cp.used_count AS usedCount,
              cp.starts_at AS startsAt, cp.ends_at AS endsAt, cp.is_active AS isActiveFlag,
              cp.branch_id AS branchId
       FROM restaurant_coupons cp WHERE cp.code = ?`,
      [code.trim().toUpperCase()]
    )[0];
    if (!row || row.isActiveFlag !== 1) throw new Error('الكوبون غير صالح.');
    if (row.branchId && branchId && row.branchId !== branchId) throw new Error('الكوبون غير صالح لهذا الفرع.');
    const today = new Date().toISOString().slice(0, 10);
    if (row.startsAt && row.startsAt > today) throw new Error('الكوبون لم يبدأ بعد.');
    if (row.endsAt && row.endsAt < today) throw new Error('الكوبون منتهي الصلاحية.');
    if (row.maxUses != null && row.usedCount >= row.maxUses) throw new Error('الكوبون استُنفد.');
    if (orderTotal < major(row.minOrderMinor)) throw new Error('إجمالي الطلب أقل من الحد الأدنى للكوبون.');
    const discount = row.type === 'PERCENT'
      ? round2(orderTotal * (row.percentValue ?? 0) / 100)
      : Math.min(major(row.valueMinor), orderTotal);
    return { couponId: row.id, discount: Math.max(0, discount) };
  }

  public redeemCoupon(couponId: string, orderId: string, discountMinor: number): void {
    this.db.executeTransaction((db) => {
      db.run(
        `UPDATE restaurant_coupons SET used_count = used_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [couponId]
      );
      db.run(
        `INSERT INTO restaurant_coupon_redemptions (id, coupon_id, order_id, discount_minor)
         VALUES (?, ?, ?, ?)`,
        [`rcr_${uuidv4().replace(/-/g, '').slice(0, 12)}`, couponId, orderId, discountMinor]
      );
    });
  }

  // ── Feedback ────────────────────────────────────────────────────────────

  public getFeedback(): RestaurantFeedback[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('f.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT f.id, f.branch_id AS branchId, f.order_id AS orderId,
              o.order_number AS orderNumber, f.customer_name AS customerName,
              f.rating, f.comment, f.is_complaint AS isComplaintFlag,
              f.response, f.responded_at AS respondedAt, f.created_at AS createdAt
       FROM restaurant_feedback f
       LEFT JOIN restaurant_orders o ON o.id = f.order_id
       WHERE (f.branch_id IS NULL OR ${scope.clause})
       ORDER BY f.created_at DESC LIMIT 300`,
      scope.params
    ).map((row: any) => ({
      ...row, isComplaint: row.isComplaintFlag === 1,
    }));
  }

  public saveFeedback(input: {
    id?: string; orderId?: string; customerName?: string; rating: number;
    comment?: string; isComplaint?: boolean; branchId?: string;
  }): RestaurantFeedback {
    const actor = this.requirePermission('restaurant.feedback.manage');
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new Error('التقييم يجب أن يكون بين 1 و 5.');
    }
    const branchId = input.branchId
      ?? this.db.query<{ branchId: string }>(
        `SELECT branch_id AS branchId FROM restaurant_orders WHERE id = ?`, [input.orderId ?? '']
      )[0]?.branchId
      ?? this.branchAccess.getDefaultAccessibleBranchId(actor);
    const id = input.id ?? `rfb_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_feedback SET rating = ?, comment = ?, is_complaint = ?, customer_name = ? WHERE id = ?`,
        [input.rating, input.comment?.trim() || null, input.isComplaint ? 1 : 0,
          input.customerName?.trim() || null, input.id]
      );
    } else {
      this.db.run(
        `INSERT INTO restaurant_feedback (id, branch_id, order_id, customer_name, rating, comment, is_complaint)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, input.orderId || null, input.customerName?.trim() || null,
          input.rating, input.comment?.trim() || null, input.isComplaint ? 1 : 0]
      );
    }
    return this.getFeedback().find((f) => f.id === id)!;
  }

  public respondToFeedback(id: string, response: string): void {
    this.requirePermission('restaurant.feedback.manage');
    const row = this.db.query<{ id: string }>(
      `SELECT id FROM restaurant_feedback WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('التقييم غير موجود.');
    this.db.run(
      `UPDATE restaurant_feedback SET response = ?, responded_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [response.trim(), id]
    );
  }
}
