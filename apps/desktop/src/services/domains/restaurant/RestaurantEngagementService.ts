import { v4 as uuidv4 } from 'uuid';
import { localDateString } from '../../../utils/shared/date';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import type { RestaurantComplaintCategory, RestaurantComplaintStatus, RestaurantCompensationType, RestaurantRecoveryStats, RestaurantCoupon, RestaurantFeedback, RestaurantLoyaltyAccount, RestaurantLoyaltyTransaction } from './types';
import { round2 } from '@ceramisys/domain-restaurant';

const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;

export interface RestaurantPersonalizedOffer {
  id: string;
  code: string;
  customerId: string;
  productId: string;
  productName: string;
  discountPct: number;
  expiresAt: string;
  status: 'OFFERED' | 'REDEEMED' | 'EXPIRED' | 'CANCELLED';
  createdAt: string;
}

export interface RestaurantOfferCandidate {
  productId: string;
  productName: string;
  quantity: number;
  orders: number;
}

export class RestaurantEngagementService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private audit = new RestaurantAuditIntegrityService();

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

  private async getOrCreateAccount(customerId: string, branchId: string | null, actorId: string): Promise<string> {
    const existing = (await this.db.queryAsync<{ id: string }>(
      `SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
    ))[0];
    if (existing) return existing.id;
    const id = `rla_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    await this.db.runAsync(
      `INSERT INTO restaurant_loyalty_accounts (id, customer_id, branch_id) VALUES (?, ?, ?)`,
      [id, customerId, branchId]
    );
    void actorId;
    return id;
  }

  /** Large manual adjustments (>=5000 pts) go through the approvals gate when policy requires it. */
  public static readonly LARGE_ADJUST_THRESHOLD = 5000;

  public async adjustPoints(customerId: string, points: number, type: 'EARN' | 'REDEEM' | 'ADJUST', notes?: string, approvalId?: string): Promise<RestaurantLoyaltyAccount> {
    const actor = this.requirePermission('restaurant.loyalty.manage');
    if (!Number.isInteger(points) || points === 0) throw new Error('النقاط يجب أن تكون رقماً صحيحاً غير صفري.');
    if (type === 'ADJUST' && Math.abs(points) >= RestaurantEngagementService.LARGE_ADJUST_THRESHOLD) {
      if (!notes?.trim()) throw new Error('سبب التعديل اليدوي الكبير مطلوب.');
      const gate = new OperationApprovalGate(this.db);
      const ev = gate.evaluate('restaurant.loyalty.adjust', Math.abs(points));
      if (ev.required) {
        const details = { customerId, points, reason: notes.trim() };
        if (approvalId?.trim()) gate.assertApproved(approvalId.trim(), 'restaurant.loyalty.adjust', details);
        else {
          const found = gate.findApproved('restaurant.loyalty.adjust', 'OTHER', details);
          if (!found) {
            const req = gate.requestApproval({ operationCode: 'restaurant.loyalty.adjust', requestType: 'OTHER', title: `تعديل يدوي كبير لنقاط الولاء: ${points}`, description: notes.trim(), requestedValue: Math.abs(points), details: { ...details, dedupeKey: `loyalty-adjust:${customerId}:${points}` } });
            gate.throwRequested(req);
          }
          approvalId = found ?? undefined;
        }
      }
    }
    const customer = (await this.db.queryAsync<{ id: string }>(
      `SELECT id FROM customers WHERE id = ?`, [customerId]
    ))[0];
    if (!customer) throw new Error('العميل غير موجود.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const accountId = await this.getOrCreateAccount(customerId, branchId, actor.id);
    const account = (await this.db.queryAsync<{ pointsBalance: number; isFrozen: number }>(
      `SELECT points_balance AS pointsBalance, is_frozen AS isFrozen FROM restaurant_loyalty_accounts WHERE id = ?`,
      [accountId]
    ))[0];
    if (account.isFrozen === 1 && type !== 'ADJUST') throw new Error('حساب الولاء مجمد.');
    const next = account.pointsBalance + (type === 'REDEEM' ? -Math.abs(points) : points);
    if (next < 0) throw new Error('رصيد النقاط لا يكفي.');
    await this.db.executeDurableTransaction(async (db) => {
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

  public async setLoyaltyFrozen(customerId: string, isFrozen: boolean): Promise<void> {
    this.requirePermission('restaurant.loyalty.manage');
    const account = (await this.db.queryAsync<{ id: string }>(
      `SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
    ))[0];
    if (!account) throw new Error('حساب الولاء غير موجود.');
    await this.db.runAsync(
      `UPDATE restaurant_loyalty_accounts SET is_frozen = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [isFrozen ? 1 : 0, account.id]
    );
  }

  /**
   * Expires the balance of accounts with no loyalty activity for `days` days.
   * Writes an ADJUST transaction per account so the ledger stays auditable.
   * Returns the number of accounts and total points expired.
   */
  public async expireInactivePoints(days: number): Promise<{ accounts: number; points: number }> {
    const actor = this.requirePermission('restaurant.loyalty.manage');
    if (!Number.isInteger(days) || days <= 0) throw new Error('عدد أيام الصلاحية غير صالح.');
    const scope = this.branchAccess.sqlScope('a.branch_id', undefined, actor);
    const stale = await this.db.queryAsync<{ id: string; points: number }>(
      `SELECT a.id, a.points_balance AS points
       FROM restaurant_loyalty_accounts a
       WHERE ${scope.clause} AND a.points_balance > 0 AND a.is_frozen = 0
         AND COALESCE((SELECT MAX(t.created_at) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id), a.updated_at)
             < datetime('now', ?)`,
      [...scope.params, `-${days} days`]
    );
    if (!stale.length) return { accounts: 0, points: 0 };
    await this.db.executeDurableTransaction(async (db) => {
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

  /** Accounts whose points will expire within `withinDays` (no activity) — for pre-expiry notification. */
  public getExpiringSoon(expiryDays: number, withinDays = 7): Array<{ customerId: string; customerName: string; points: number; lastActivityAt: string | null; expiresAt: string | null }> {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('a.branch_id', undefined, actor);
    const rows = this.db.query<any>(`SELECT a.customer_id AS customerId, c.name AS customerName, a.points_balance AS points,
        COALESCE((SELECT MAX(t.created_at) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id), a.updated_at) AS lastActivityAt
      FROM restaurant_loyalty_accounts a JOIN customers c ON c.id = a.customer_id
      WHERE ${scope.clause} AND a.points_balance > 0 AND a.is_frozen = 0
        AND COALESCE((SELECT MAX(t.created_at) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id), a.updated_at) <= datetime('now', ?)
        AND COALESCE((SELECT MAX(t.created_at) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id), a.updated_at) > datetime('now', ?)`,
      [...scope.params, `-${Math.max(0, expiryDays - withinDays)} days`, `-${expiryDays} days`]);
    return rows.map((r: any) => {
      const last = r.lastActivityAt ? new Date(String(r.lastActivityAt).replace(' ', 'T') + (String(r.lastActivityAt).includes('T') ? '' : 'Z')) : null;
      return { customerId: r.customerId, customerName: r.customerName, points: Number(r.points) || 0, lastActivityAt: r.lastActivityAt ?? null, expiresAt: last && Number.isFinite(last.getTime()) ? new Date(last.getTime() + expiryDays * 86400000).toISOString() : null };
    });
  }

  /** Tamper check: account balance must equal the sum of its ledger transactions. */
  public getIntegrityReport(): { checked: number; mismatches: Array<{ accountId: string; customerId: string; balance: number; ledgerSum: number; difference: number }> } {
    this.requirePermission('restaurant.view');
    const rows = this.db.query<any>(`SELECT a.id AS accountId, a.customer_id AS customerId, a.points_balance AS balance,
        COALESCE((SELECT SUM(points) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id AND t.type = 'EARN'), 0) AS earned,
        COALESCE((SELECT SUM(CASE WHEN t.type = 'REDEEM' THEN -ABS(t.points) ELSE t.points END) FROM restaurant_loyalty_transactions t WHERE t.account_id = a.id AND t.type != 'EARN'), 0) AS redeemAdjust
      FROM restaurant_loyalty_accounts a`);
    const mismatches = rows.map((r: any) => {
      const ledgerSum = Number(r.earned || 0) + Number(r.redeemAdjust || 0);
      return { accountId: r.accountId, customerId: r.customerId, balance: Number(r.balance) || 0, ledgerSum, difference: Number(r.balance) - ledgerSum };
    }).filter((m: any) => m.difference !== 0);
    return { checked: rows.length, mismatches };
  }

  /** Program economics: outstanding liability (points × redeem value), issued/redeemed/expired this year, cost vs loyalty revenue. */
  public getProgramEconomics(redeemValue: number): { outstandingPoints: number; liability: number; earnedPoints: number; redeemedPoints: number; redeemedValue: number; expiredPoints: number; loyaltyRevenue: number; costPctOfLoyaltyRevenue: number | null } {
    this.requirePermission('restaurant.view');
    const outstanding = Number(this.db.query<{ v: number }>(`SELECT COALESCE(SUM(points_balance),0) AS v FROM restaurant_loyalty_accounts WHERE is_frozen = 0`)[0]?.v ?? 0);
    const earn = this.db.query<{ earned: number; redeemed: number }>(`SELECT COALESCE(SUM(CASE WHEN type='EARN' THEN points ELSE 0 END),0) AS earned, COALESCE(SUM(CASE WHEN type='REDEEM' THEN -points ELSE 0 END),0) AS redeemed FROM restaurant_loyalty_transactions`)[0];
    const expired = Number(this.db.query<{ v: number }>(`SELECT COALESCE(SUM(-points),0) AS v FROM restaurant_loyalty_transactions WHERE type = 'ADJUST' AND notes LIKE '%انتهاء صلاحية%'`)[0]?.v ?? 0);
    const rev = this.db.query<{ v: number }>(`SELECT COALESCE(SUM(o.total_amount),0) AS v FROM sales_invoices o WHERE o.restaurant_order_id IS NOT NULL AND o.customer_id IN (SELECT customer_id FROM restaurant_loyalty_accounts)`)[0];
    const loyaltyRevenue = major(rev?.v);
    const redeemedValue = Math.round(Number(earn?.redeemed ?? 0) * redeemValue * 100) / 100;
    return {
      outstandingPoints: outstanding,
      liability: Math.round(outstanding * redeemValue * 100) / 100,
      earnedPoints: Number(earn?.earned ?? 0), redeemedPoints: Number(earn?.redeemed ?? 0),
      redeemedValue, expiredPoints: expired, loyaltyRevenue,
      costPctOfLoyaltyRevenue: loyaltyRevenue > 0 ? Math.round((redeemedValue / loyaltyRevenue) * 10000) / 100 : null,
    };
  }

  /** Customers whose birthday falls within the next `daysAhead` days (for birthday offers). */
  public getBirthdayCustomers(daysAhead = 7): Array<{ customerId: string; name: string; phone: string | null; birthday: string; inDays: number }> {
    this.requirePermission('restaurant.view');
    const rows = this.db.query<{ id: string; name: string; phone: string | null; birthDate: string }>(`SELECT id, name, phone, birth_date AS birthDate FROM customers WHERE birth_date IS NOT NULL AND birth_date != ''`);
    const today = new Date(); const out: Array<{ customerId: string; name: string; phone: string | null; birthday: string; inDays: number }> = [];
    for (const r of rows) {
      const parts = String(r.birthDate).split('-').map(Number);
      if (parts.length < 3 || parts.some((n) => !Number.isFinite(n))) continue;
      let next = new Date(today.getFullYear(), parts[1] - 1, parts[2]);
      if (next.getTime() < new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) next = new Date(today.getFullYear() + 1, parts[1] - 1, parts[2]);
      const inDays = Math.round((next.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86400000);
      if (inDays <= daysAhead) out.push({ customerId: r.id, name: r.name, phone: r.phone ?? null, birthday: r.birthDate, inDays });
    }
    return out.sort((a, b) => a.inDays - b.inDays);
  }

  /** Most valuable (revenue) and most engaged (redeemed value) loyalty customers. */
  public getTopCustomers(limit = 10): { byValue: Array<{ customerId: string; name: string; points: number }>; byRedemption: Array<{ customerId: string; name: string; redeemedPoints: number }> } {
    this.requirePermission('restaurant.view');
    const byValue = this.getLoyaltyAccounts().slice(0, limit).map((a) => ({ customerId: a.customerId, name: a.customerName, points: a.pointsBalance }));
    const byRedemption = this.db.query<any>(`SELECT a.customer_id AS customerId, c.name AS name, SUM(-t.points) AS redeemedPoints FROM restaurant_loyalty_transactions t JOIN restaurant_loyalty_accounts a ON a.id = t.account_id JOIN customers c ON c.id = a.customer_id WHERE t.type = 'REDEEM' GROUP BY a.customer_id ORDER BY redeemedPoints DESC LIMIT ?`, [limit])
      .map((r: any) => ({ customerId: r.customerId, name: r.name, redeemedPoints: Number(r.redeemedPoints) || 0 }));
    return { byValue, byRedemption };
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
  public async redeemReward(customerId: string, rewardId: string): Promise<RestaurantLoyaltyAccount> {
    const reward = (await this.db.queryAsync<{ name: string; cost: number; active: number }>(
      `SELECT name, points_cost AS cost, is_active AS active FROM restaurant_loyalty_rewards WHERE id = ?`, [rewardId]
    ))[0];
    if (!reward) throw new Error('المكافأة غير موجودة.');
    if (reward.active !== 1) throw new Error('المكافأة موقوفة.');
    return await this.adjustPoints(customerId, reward.cost, 'REDEEM', `استبدال مكافأة: ${reward.name}`);
  }

  /** Called after billing: earns points on eligible items only (excl. tax/service/delivery), tier multiplier applied. */
  public async earnForOrder(customerId: string, orderId: string, orderTotal: number, pointsPerCurrency = 1): Promise<void> {
    if (orderTotal <= 0 || pointsPerCurrency <= 0) return;
    let eligibleTotal = orderTotal;
    try {
      const items = await this.db.queryAsync<{ minor: number }>(`SELECT COALESCE(SUM(i.quantity * (i.unit_price_minor - i.discount_minor + COALESCE((SELECT SUM(m.price_minor) FROM restaurant_order_item_modifiers m WHERE m.order_item_id = i.id), 0))), 0) AS minor FROM restaurant_order_items i WHERE i.order_id = ? AND i.kitchen_status <> 'VOID'`, [orderId]);
      const minorVal = Number(items[0]?.minor ?? 0);
      if (minorVal > 0) eligibleTotal = minorVal / 100;
    } catch { /* fall back to caller total */ }
    if (eligibleTotal <= 0) return;
    const basePoints = Math.floor(eligibleTotal * pointsPerCurrency);
    if (basePoints <= 0) return;
    const branchId = (await this.db.queryAsync<{ branchId: string }>(
      `SELECT branch_id AS branchId FROM restaurant_orders WHERE id = ?`, [orderId]
    ))[0]?.branchId ?? null;
    const accountId = await this.getOrCreateAccount(customerId, branchId, 'system');
    const account = (await this.db.queryAsync<{ pointsBalance: number; isFrozen: number }>(
      `SELECT points_balance AS pointsBalance, is_frozen AS isFrozen FROM restaurant_loyalty_accounts WHERE id = ?`,
      [accountId]
    ))[0];
    if (account.isFrozen === 1) return;
    const multiplier = this.tierMultiplier(account.pointsBalance);
    const points = Math.floor(basePoints * multiplier);
    if (points <= 0) return;
    const next = account.pointsBalance + points;
    await this.db.executeDurableTransaction(async (db) => {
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

  public getPersonalizedOfferCandidates(customerId: string): RestaurantOfferCandidate[] {
    const actor = this.requirePermission('restaurant.loyalty.manage');
    if (!this.getLoyaltyAccounts().some((account) => account.customerId === customerId)) {
      throw new Error('العميل غير موجود أو خارج نطاق الفروع المسموح بها.');
    }
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT i.product_id AS productId, p.name AS productName,
              SUM(i.quantity) AS quantity, COUNT(DISTINCT o.id) AS orders
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       JOIN restaurant_menu_items m ON m.product_id = i.product_id AND m.is_available = 1
       WHERE o.customer_id = ? AND o.status = 'BILLED' AND i.kitchen_status <> 'VOID'
         AND ${scope.clause}
       GROUP BY i.product_id, p.name
       ORDER BY quantity DESC, orders DESC LIMIT 5`,
      [customerId, ...scope.params]
    ).map((row): RestaurantOfferCandidate => ({
      productId: row.productId,
      productName: row.productName,
      quantity: Number(row.quantity) || 0,
      orders: Number(row.orders) || 0,
    }));
  }

  public getPersonalizedOffers(customerId: string): RestaurantPersonalizedOffer[] {
    this.requirePermission('restaurant.loyalty.manage');
    if (!this.getLoyaltyAccounts().some((account) => account.customerId === customerId)) {
      throw new Error('العميل غير موجود أو خارج نطاق الفروع المسموح بها.');
    }
    return this.db.query<any>(
      `SELECT o.id, o.code, o.customer_id AS customerId, o.product_id AS productId,
              p.name AS productName, o.discount_pct AS discountPct, o.expires_at AS expiresAt,
              CASE WHEN o.status = 'OFFERED' AND datetime(o.expires_at) <= datetime('now')
                   THEN 'EXPIRED' ELSE o.status END AS status,
              o.created_at AS createdAt
       FROM restaurant_loyalty_personalized_offers o
       JOIN products p ON p.id = o.product_id
       WHERE o.customer_id = ?
       ORDER BY o.created_at DESC LIMIT 50`,
      [customerId]
    );
  }

  public createPersonalizedOffer(input: {
    customerId: string;
    productId: string;
    discountPct: number;
    expiresAt: string;
  }): RestaurantPersonalizedOffer {
    const actor = this.requirePermission('restaurant.loyalty.manage');
    if (!Number.isFinite(input.discountPct) || input.discountPct <= 0 || input.discountPct > 100) {
      throw new Error('نسبة الخصم يجب أن تكون أكبر من صفر ولا تتجاوز 100%.');
    }
    if (!Number.isFinite(Date.parse(input.expiresAt)) || Date.parse(input.expiresAt) <= Date.now()) {
      throw new Error('يجب أن يكون تاريخ انتهاء العرض في المستقبل.');
    }
    if (!this.getPersonalizedOfferCandidates(input.customerId).some((item) => item.productId === input.productId)) {
      throw new Error('الصنف غير موجود ضمن مشتريات العميل المؤهلة لعروضه الشخصية.');
    }
    const offerId = `rlo_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = `LOY-${uuidv4().replace(/-/g, '').slice(0, 8).toUpperCase()}`;
    this.db.run(
      `INSERT INTO restaurant_loyalty_personalized_offers
         (id, code, customer_id, product_id, discount_pct, expires_at, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [offerId, code, input.customerId, input.productId, input.discountPct, input.expiresAt, actor.id]
    );
    const offer = this.getPersonalizedOffers(input.customerId).find((item) => item.id === offerId);
    if (!offer) throw new Error('تم إنشاء العرض لكن تعذر تحميله.');
    this.audit.record({
      actor,
      action: 'إنشاء عرض ولاء شخصي',
      recordId: offerId,
      newValues: {
        code, customerId: input.customerId, productId: input.productId,
        discountPct: input.discountPct, expiresAt: input.expiresAt,
      },
    });
    return offer;
  }

  // ── Loyalty redemption at the till ──────────────────────────────────────

  /** Current balance for a customer (0 when not enrolled). */
  public getLoyaltyBalance(customerId: string): number {
    const actor = this.requirePermission('restaurant.view');
    void actor;
    return Number(this.db.query<{ points: number }>(
      `SELECT points_balance AS points FROM restaurant_loyalty_accounts WHERE customer_id = ?`,
      [customerId]
    )[0]?.points ?? 0);
  }

  /**
   * Value of `points` in major currency units according to the configured
   * redemption rate. Returns 0 for non-positive input.
   */
  public pointsValue(points: number, redeemValue: number): number {
    if (!Number.isFinite(points) || points <= 0 || !Number.isFinite(redeemValue) || redeemValue <= 0) return 0;
    return round2(Math.floor(points) * redeemValue);
  }

  /**
   * Spends loyalty points on an order and records a REDEEM ledger entry tied to
   * the order. Returns the monetary value actually redeemed.
   */
  public async redeemPointsForOrder(customerId: string, points: number, orderId: string, redeemValue: number): Promise<number> {
    const actor = this.requirePermission('restaurant.orders.update');
    if (!Number.isInteger(points) || points <= 0) throw new Error('عدد النقاط غير صالح.');
    const account = (await this.db.queryAsync<{ id: string; pointsBalance: number; isFrozen: number }>(
      `SELECT id, points_balance AS pointsBalance, is_frozen AS isFrozen
       FROM restaurant_loyalty_accounts WHERE customer_id = ?`,
      [customerId]
    ))[0];
    if (!account) throw new Error('العميل غير مسجل في برنامج الولاء.');
    if (account.isFrozen === 1) throw new Error('حساب الولاء مجمد.');
    if (points > account.pointsBalance) throw new Error('رصيد النقاط لا يكفي.');
    const value = this.pointsValue(points, redeemValue);
    if (value <= 0) throw new Error('قيمة استبدال النقاط غير مضبوطة.');
    const next = account.pointsBalance - points;
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE restaurant_loyalty_accounts SET points_balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [next, account.id]
      );
      db.run(
        `INSERT INTO restaurant_loyalty_transactions (id, account_id, order_id, points, type, balance_after, notes, created_by)
         VALUES (?, ?, ?, ?, 'REDEEM', ?, ?, ?)`,
        [`rlt_${uuidv4().replace(/-/g, '').slice(0, 12)}`, account.id, orderId, -points, next,
          `استبدال ${points} نقطة بقيمة ${value}`, actor.id]
      );
    });
    return value;
  }

  /** Gives back points redeemed for a bill that failed before its invoice was created (booked as an ADJUST). */
  public async refundRedemption(customerId: string, points: number, orderId: string): Promise<void> {
    const actor = this.requirePermission('restaurant.orders.update');
    if (!Number.isInteger(points) || points <= 0) return;
    const account = (await this.db.queryAsync<{ id: string; pointsBalance: number }>(
      `SELECT id, points_balance AS pointsBalance FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [customerId]
    ))[0];
    if (!account) return;
    const next = Number(account.pointsBalance) + points;
    await this.db.executeDurableTransaction(async (db) => {
      db.run(`UPDATE restaurant_loyalty_accounts SET points_balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [next, account.id]);
      db.run(
        `INSERT INTO restaurant_loyalty_transactions (id, account_id, order_id, points, type, balance_after, notes, created_by)
         VALUES (?, ?, ?, ?, 'ADJUST', ?, ?, ?)`,
        [`rlt_${uuidv4().replace(/-/g, '').slice(0, 12)}`, account.id, orderId, points, next, 'إرجاع نقاط — تعذّرت الفوترة', actor.id]
      );
    });
  }

  /** Reverses EARN and REDEEM movements of a voided/refunded order (best effort). */
  public async restorePointsForOrder(orderId: string): Promise<void> {
    const actor = this.requirePermission('restaurant.orders.update');
    const rows = await this.db.queryAsync<{ id: string; accountId: string; points: number; type: string }>(
      `SELECT id, account_id AS accountId, points, type
       FROM restaurant_loyalty_transactions WHERE order_id = ? AND type IN ('EARN','REDEEM')`,
      [orderId]
    );
    if (!rows.length) return;
    await this.db.executeDurableTransaction(async (db) => {
      for (const tx of rows) {
        const reversal = tx.type === 'EARN' ? -Math.abs(tx.points) : Math.abs(tx.points);
        const account = db.query<{ points: number }>(
          `SELECT points_balance AS points FROM restaurant_loyalty_accounts WHERE id = ?`, [tx.accountId]
        )[0];
        if (!account) continue;
        const next = Math.max(0, Number(account.points) + reversal);
        db.run(
          `UPDATE restaurant_loyalty_accounts SET points_balance = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
          [next, tx.accountId]
        );
        db.run(
          `INSERT INTO restaurant_loyalty_transactions (id, account_id, order_id, points, type, balance_after, notes, created_by)
           VALUES (?, ?, ?, ?, 'ADJUST', ?, ?, ?)`,
          [`rlt_${uuidv4().replace(/-/g, '').slice(0, 12)}`, tx.accountId, orderId, reversal, next,
            `عكس حركة ولاء عند إلغاء/استرجاع الطلب`, actor.id]
        );
      }
    });
  }

  // ── Coupons ─────────────────────────────────────────────────────────────

  private couponMaps(couponIds: string[]): { items: Map<string, string[]>; categories: Map<string, string[]> } {
    const items = new Map<string, string[]>();
    const categories = new Map<string, string[]>();
    if (!couponIds.length) return { items, categories };
    const placeholders = couponIds.map(() => '?').join(',');
    for (const row of this.db.query<{ couponId: string; menuItemId: string }>(
      `SELECT coupon_id AS couponId, menu_item_id AS menuItemId FROM restaurant_coupon_items
       WHERE coupon_id IN (${placeholders})`,
      couponIds
    )) {
      items.set(row.couponId, [...(items.get(row.couponId) ?? []), row.menuItemId]);
    }
    for (const row of this.db.query<{ couponId: string; categoryId: string }>(
      `SELECT coupon_id AS couponId, menu_category_id AS categoryId FROM restaurant_coupon_categories
       WHERE coupon_id IN (${placeholders})`,
      couponIds
    )) {
      categories.set(row.couponId, [...(categories.get(row.couponId) ?? []), row.categoryId]);
    }
    return { items, categories };
  }

  public getCoupons(): RestaurantCoupon[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('cp.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT cp.id, cp.code, cp.branch_id AS branchId, b.name AS branchName,
              cp.type, cp.percent_value AS percentValue, cp.value_minor AS valueMinor,
              cp.min_order_minor AS minOrderMinor, cp.max_discount_minor AS maxDiscountMinor,
              cp.max_uses AS maxUses, cp.used_count AS usedCount,
              cp.applies_to AS appliesTo, cp.channel, cp.audience, cp.stackable AS stackableFlag,
              cp.per_customer_limit AS perCustomerLimit, cp.buy_qty AS buyQty,
              cp.get_qty AS getQty, cp.get_percent AS getPercent,
              cp.budget_minor AS budgetMinor, COALESCE(cp.priority, 0) AS priority, cp.campaign_name AS campaignName,
              cp.required_tier_id AS requiredTierId,
              cp.starts_at AS startsAt, cp.ends_at AS endsAt, cp.is_active AS isActiveFlag
       FROM restaurant_coupons cp
       LEFT JOIN branches b ON b.id = cp.branch_id
       WHERE (cp.branch_id IS NULL OR ${scope.clause})
       ORDER BY cp.code`,
      scope.params
    );
    const maps = this.couponMaps(rows.map((r) => r.id));
    const stats = new Map<string, { count: number; cost: number }>();
    if (rows.length) {
      const placeholders = rows.map(() => '?').join(',');
      for (const row of this.db.query<{ couponId: string; count: number; cost: number }>(
        `SELECT coupon_id AS couponId, COUNT(*) AS count, COALESCE(SUM(discount_minor), 0) AS cost
         FROM restaurant_coupon_redemptions WHERE coupon_id IN (${placeholders}) GROUP BY coupon_id`,
        rows.map((r) => r.id)
      )) {
        stats.set(row.couponId, { count: Number(row.count), cost: major(row.cost) });
      }
    }
    return rows.map((row: any) => ({
      id: row.id, code: row.code, branchId: row.branchId, branchName: row.branchName,
      type: row.type, percentValue: row.percentValue, value: major(row.valueMinor),
      minOrder: major(row.minOrderMinor), maxUses: row.maxUses, usedCount: row.usedCount,
      startsAt: row.startsAt, endsAt: row.endsAt, isActive: row.isActiveFlag === 1,
      maxDiscount: row.maxDiscountMinor == null ? null : major(row.maxDiscountMinor),
      appliesTo: row.appliesTo === 'ITEMS' || row.appliesTo === 'CATEGORIES' ? row.appliesTo : 'ALL',
      channel: row.channel ?? 'ALL', audience: row.audience ?? 'ALL',
      stackable: row.stackableFlag === 1,
      perCustomerLimit: row.perCustomerLimit == null ? null : Number(row.perCustomerLimit),
      buyQty: row.buyQty == null ? null : Number(row.buyQty),
      getQty: row.getQty == null ? null : Number(row.getQty),
      getPercent: row.getPercent == null ? null : Number(row.getPercent),
      requiredTierId: row.requiredTierId ?? null,
      menuItemIds: maps.items.get(row.id) ?? [],
      categoryIds: maps.categories.get(row.id) ?? [],
      redemptionCount: stats.get(row.id)?.count ?? 0,
      discountCost: stats.get(row.id)?.cost ?? 0,
      budget: row.budgetMinor == null ? null : major(row.budgetMinor),
      priority: Number(row.priority ?? 0),
      campaignName: row.campaignName ?? null,
    }));
  }

  public async saveCoupon(input: {
    id?: string; code: string; type?: 'PERCENT' | 'FIXED'; percentValue?: number;
    value?: number; minOrder?: number; maxUses?: number | null;
    startsAt?: string; endsAt?: string; isActive?: boolean; branchId?: string | null;
    maxDiscount?: number | null; appliesTo?: 'ALL' | 'ITEMS' | 'CATEGORIES';
    channel?: 'ALL' | 'POS' | 'QR' | 'DELIVERY'; audience?: 'ALL' | 'NEW' | 'EXISTING';
    stackable?: boolean; perCustomerLimit?: number | null;
    buyQty?: number | null; getQty?: number | null; getPercent?: number | null;
    requiredTierId?: string | null;
    budget?: number | null; priority?: number; campaignName?: string | null;
    menuItemIds?: string[]; categoryIds?: string[];
  }): Promise<RestaurantCoupon> {
    const actor = this.requirePermission('restaurant.coupons.manage');
    const code = input.code.trim().toUpperCase();
    if (!code) throw new Error('كود الكوبون مطلوب.');
    const type = input.type ?? 'PERCENT';
    const appliesTo = input.appliesTo ?? 'ALL';
    if (type === 'PERCENT' && input.percentValue != null && (input.percentValue <= 0 || input.percentValue > 100)) {
      throw new Error('نسبة الخصم يجب أن تكون بين 1 و100.');
    }
    if (type === 'FIXED' && (input.value ?? 0) <= 0) throw new Error('قيمة الخصم يجب أن تكون أكبر من صفر.');
    if (input.maxDiscount != null && input.maxDiscount < 0) throw new Error('الحد الأقصى للخصم غير صالح.');
    if (appliesTo !== 'ALL' && !(input.menuItemIds?.length || input.categoryIds?.length)) {
      throw new Error('حدد الأصناف أو الفئات التي ينطبق عليها الكوبون.');
    }
    const branchId = input.branchId === undefined
      ? this.branchAccess.getDefaultAccessibleBranchId(actor)
      : input.branchId;
    if (branchId) this.branchAccess.requireBranchAccess(branchId, actor);
    const now = new Date().toISOString();
    const id = input.id ?? `rcp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    await this.db.executeDurableTransaction(async (db) => {
      if (input.id) {
        const existing = db.query<{ id: string }>(
          `SELECT id FROM restaurant_coupons WHERE id = ?`, [input.id]
        )[0];
        if (!existing) throw new Error('الكوبون غير موجود.');
        db.run(
          `UPDATE restaurant_coupons SET code = ?, branch_id = ?, type = ?, percent_value = ?, value_minor = ?,
             min_order_minor = ?, max_uses = ?, starts_at = ?, ends_at = ?, is_active = ?,
             max_discount_minor = ?, applies_to = ?, channel = ?, audience = ?, stackable = ?,
             per_customer_limit = ?, buy_qty = ?, get_qty = ?, get_percent = ?, required_tier_id = ?,
             budget_minor = ?, priority = ?, campaign_name = ?, updated_at = ?
           WHERE id = ?`,
          [code, branchId, type, input.percentValue ?? null, minor(input.value ?? 0),
            minor(input.minOrder ?? 0), input.maxUses ?? null, input.startsAt || null,
            input.endsAt || null, input.isActive === false ? 0 : 1,
            input.maxDiscount == null ? null : minor(input.maxDiscount),
            appliesTo, input.channel ?? 'ALL', input.audience ?? 'ALL', input.stackable ? 1 : 0,
            input.perCustomerLimit ?? null, input.buyQty ?? null, input.getQty ?? null,
            input.getPercent ?? null, input.requiredTierId || null,
            input.budget == null ? null : minor(Math.max(0, Number(input.budget))), Math.round(Number(input.priority ?? 0)), input.campaignName?.trim() || null, now, input.id]
        );
      } else {
        db.run(
          `INSERT INTO restaurant_coupons
            (id, code, branch_id, type, percent_value, value_minor, min_order_minor, max_uses,
             starts_at, ends_at, max_discount_minor, applies_to, channel, audience, stackable,
             per_customer_limit, buy_qty, get_qty, get_percent, required_tier_id, budget_minor, priority, campaign_name)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, code, branchId, type, input.percentValue ?? null, minor(input.value ?? 0),
            minor(input.minOrder ?? 0), input.maxUses ?? null, input.startsAt || null, input.endsAt || null,
            input.maxDiscount == null ? null : minor(input.maxDiscount), appliesTo,
            input.channel ?? 'ALL', input.audience ?? 'ALL', input.stackable ? 1 : 0,
            input.perCustomerLimit ?? null, input.buyQty ?? null, input.getQty ?? null, input.getPercent ?? null, input.requiredTierId || null,
            input.budget == null ? null : minor(Math.max(0, Number(input.budget))), Math.round(Number(input.priority ?? 0)), input.campaignName?.trim() || null]
        );
      }
      db.run(`DELETE FROM restaurant_coupon_items WHERE coupon_id = ?`, [id]);
      for (const menuItemId of input.menuItemIds ?? []) {
        db.run(`INSERT OR IGNORE INTO restaurant_coupon_items (coupon_id, menu_item_id) VALUES (?, ?)`, [id, menuItemId]);
      }
      db.run(`DELETE FROM restaurant_coupon_categories WHERE coupon_id = ?`, [id]);
      for (const categoryId of input.categoryIds ?? []) {
        db.run(`INSERT OR IGNORE INTO restaurant_coupon_categories (coupon_id, menu_category_id) VALUES (?, ?)`, [id, categoryId]);
      }
    });
    return this.getCoupons().find((c) => c.id === id)!;
  }

  public async deleteCoupon(id: string): Promise<void> {
    this.requirePermission('restaurant.coupons.manage');
    await this.db.executeDurableTransaction(async (db) => {
      db.run(`DELETE FROM restaurant_coupon_items WHERE coupon_id = ?`, [id]);
      db.run(`DELETE FROM restaurant_coupon_categories WHERE coupon_id = ?`, [id]);
      db.run(`DELETE FROM restaurant_coupons WHERE id = ?`, [id]);
    });
  }

  /**
   * Validate a coupon against an order total; returns discount in major units or throws.
   * The optional context enables item/category scoping, channel/sales-channel
   * restrictions, new/existing customer offers, per-customer limits and BOGO.
   */
  public async validateCoupon(
    code: string,
    orderTotal: number,
    branchId?: string,
    context: {
      channel?: 'POS' | 'QR' | 'DELIVERY';
      customerId?: string;
      items?: Array<{ productId?: string | null; menuItemId?: string | null; categoryId?: string | null; unitPrice: number; quantity: number }>;
    } = {},
  ): Promise<{ couponId: string; discount: number }> {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'restaurant.view');
    const personal = (await this.db.queryAsync<any>(
      `SELECT id, customer_id AS customerId, product_id AS productId, discount_pct AS discountPct,
              expires_at AS expiresAt, status
       FROM restaurant_loyalty_personalized_offers WHERE code = ?`,
      [code.trim().toUpperCase()]
    ))[0];
    if (personal) {
      if (personal.status !== 'OFFERED' || Date.parse(personal.expiresAt) <= Date.now()) {
        throw new Error('العرض الشخصي منتهي أو سبق استخدامه.');
      }
      if (!context.customerId || context.customerId !== personal.customerId) {
        throw new Error('هذا العرض مرتبط بحساب عميل آخر.');
      }
      const eligibleItems = (context.items ?? []).filter((item) => item.productId === personal.productId);
      if (!eligibleItems.length) throw new Error('العرض لا ينطبق على أصناف هذا الطلب.');
      const eligible = Math.min(orderTotal, round2(eligibleItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0)));
      const discount = round2(eligible * Number(personal.discountPct) / 100);
      if (discount <= 0) throw new Error('قيمة العرض الشخصي غير صالحة.');
      return { couponId: personal.id, discount };
    }

    const row = (await this.db.queryAsync<any>(
      `SELECT cp.id, cp.type, cp.percent_value AS percentValue, cp.value_minor AS valueMinor,
              cp.min_order_minor AS minOrderMinor, cp.max_uses AS maxUses, cp.used_count AS usedCount,
              cp.max_discount_minor AS maxDiscountMinor, cp.applies_to AS appliesTo,
              cp.channel, cp.audience, cp.per_customer_limit AS perCustomerLimit,
              cp.buy_qty AS buyQty, cp.get_qty AS getQty, cp.get_percent AS getPercent,
              cp.starts_at AS startsAt, cp.ends_at AS endsAt, cp.is_active AS isActiveFlag,
              cp.branch_id AS branchId, cp.required_tier_id AS requiredTierId, cp.budget_minor AS budgetMinor, COALESCE(cp.priority, 0) AS priority, cp.stackable AS stackableFlag
       FROM restaurant_coupons cp WHERE cp.code = ?`,
      [code.trim().toUpperCase()]
    ))[0];
    if (!row || row.isActiveFlag !== 1) throw new Error('الكوبون غير صالح.');
    if (row.branchId && row.branchId !== branchId) throw new Error('الكوبون غير صالح لهذا الفرع.');
    if (row.channel && row.channel !== 'ALL' && context.channel && row.channel !== context.channel) {
      throw new Error('الكوبون غير صالح لقناة الطلب هذه.');
    }
    const today = localDateString();
    if (row.startsAt && row.startsAt > today) throw new Error('الكوبون لم يبدأ بعد.');
    if (row.endsAt && row.endsAt < today) throw new Error('الكوبون منتهي الصلاحية.');
    if (row.maxUses != null && row.usedCount >= row.maxUses) throw new Error('الكوبون استُنفد.');
    if (orderTotal < major(row.minOrderMinor)) throw new Error('إجمالي الطلب أقل من الحد الأدنى للكوبون.');

    if (row.audience && row.audience !== 'ALL') {
      if (!context.customerId) throw new Error('هذا العرض مخصص لعملاء محددين — اختر العميل أولاً.');
      const prior = (await this.db.queryAsync<{ c: number }>(
        `SELECT COUNT(*) AS c FROM restaurant_orders
         WHERE customer_id = ? AND status = 'BILLED'`, [context.customerId]
      ))[0]?.c ?? 0;
      if (row.audience === 'NEW' && prior > 0) throw new Error('هذا العرض للعملاء الجدد فقط.');
      if (row.audience === 'EXISTING' && prior === 0) throw new Error('هذا العرض للعملاء الحاليين فقط.');
    }
    if (row.requiredTierId) {
      if (!context.customerId) throw new Error('هذا العرض مخصص لمستوى ولاء محدد — اختر العميل أولاً.');
      const tier = (await this.db.queryAsync<{ name: string; minPoints: number }>(
        `SELECT name, min_points AS minPoints FROM restaurant_loyalty_tiers WHERE id = ? AND is_active = 1`, [row.requiredTierId]
      ))[0];
      if (!tier) throw new Error('مستوى الولاء المرتبط بالعرض غير متاح.');
      const pts = (await this.db.queryAsync<{ p: number }>(
        `SELECT points_balance AS p FROM restaurant_loyalty_accounts WHERE customer_id = ?`, [context.customerId]
      ))[0]?.p ?? 0;
      if (pts < tier.minPoints) throw new Error(`هذا العرض لعملاء مستوى "${tier.name}" فأعلى.`);
    }
    if (row.perCustomerLimit != null && context.customerId) {
      const used = (await this.db.queryAsync<{ c: number }>(
        `SELECT COUNT(*) AS c FROM restaurant_coupon_redemptions WHERE coupon_id = ? AND customer_id = ?`,
        [row.id, context.customerId]
      ))[0]?.c ?? 0;
      if (used >= Number(row.perCustomerLimit)) throw new Error('تم استهلاك حد استخدام هذا الكوبون لهذا العميل.');
    }

    // Determine the base amount the coupon applies to.
    let eligible = orderTotal;
    const scopedItemIds = new Set((await this.db.queryAsync<{ id: string }>(
      `SELECT menu_item_id AS id FROM restaurant_coupon_items WHERE coupon_id = ?`, [row.id]
    )).map((r) => r.id));
    const scopedCategoryIds = new Set((await this.db.queryAsync<{ id: string }>(
      `SELECT menu_category_id AS id FROM restaurant_coupon_categories WHERE coupon_id = ?`, [row.id]
    )).map((r) => r.id));
    const categoryByMenuItem = new Map<string, string>();
    if (row.appliesTo === 'CATEGORIES' && context.items?.length) {
      const menuItemIds = [...new Set(context.items.map((item) => item.menuItemId).filter((id): id is string => Boolean(id)))];
      if (menuItemIds.length) {
        (await this.db.queryAsync<{ menuItemId: string; categoryId: string }>(
          `SELECT id AS menuItemId, menu_category_id AS categoryId
           FROM restaurant_menu_items WHERE id IN (${menuItemIds.map(() => '?').join(',')})`,
          menuItemIds
        )).forEach((item) => categoryByMenuItem.set(item.menuItemId, item.categoryId));
      }
    }
    const matchesScope = (item: NonNullable<typeof context.items>[number]) =>
      (item.menuItemId && scopedItemIds.has(item.menuItemId))
      || ((item.categoryId ?? (item.menuItemId ? categoryByMenuItem.get(item.menuItemId) : undefined))
        && scopedCategoryIds.has(item.categoryId ?? categoryByMenuItem.get(item.menuItemId!)!));
    if (row.appliesTo !== 'ALL') {
      if (!context.items?.length) throw new Error('هذا الكوبون ينطبق على أصناف محددة ولا يمكن حسابه على إجمالي الطلب.');
      const matching = context.items.filter(matchesScope);
      if (!matching.length) throw new Error('لا توجد أصناف في الطلب ينطبق عليها هذا الكوبون.');
      eligible = round2(matching.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0));
    }

    let discount = row.type === 'PERCENT'
      ? round2(eligible * (row.percentValue ?? 0) / 100)
      : Math.min(major(row.valueMinor), eligible);

    // Buy-X-get-Y: within the eligible items, every completed group of (buy+get)
    // units makes the cheapest `get` units free at get_percent (default 100%).
    const buyQty = Number(row.buyQty ?? 0);
    const getQty = Number(row.getQty ?? 0);
    if (buyQty > 0 && getQty > 0 && context.items?.length) {
      const scoped = row.appliesTo === 'ALL' ? context.items : context.items.filter((item) =>
        matchesScope(item)
      );
      const units: number[] = [];
      for (const item of scoped) {
        const qty = Math.max(0, Math.floor(item.quantity));
        for (let i = 0; i < qty; i += 1) units.push(item.unitPrice);
      }
      if (units.length >= buyQty + getQty) {
        units.sort((a, b) => a - b);
        const groups = Math.floor(units.length / (buyQty + getQty));
        const freeUnits = groups * getQty;
        const pct = row.getPercent == null ? 100 : Number(row.getPercent);
        discount = round2(units.slice(0, freeUnits).reduce((s, p) => s + p, 0) * (pct / 100));
      } else {
        throw new Error(`هذا العرض يتطلب ${buyQty + getQty} وحدات على الأقل من الأصناف المشمولة.`);
      }
    }

    if (row.maxDiscountMinor != null) discount = Math.min(discount, major(row.maxDiscountMinor));
    discount = Math.min(discount, eligible, orderTotal);
    if (discount <= 0) throw new Error('الكوبون لا يمنح أي خصم على هذا الطلب.');
    if (row.budgetMinor != null && Number(row.budgetMinor) > 0) {
      const usedMinor = Number((await this.db.queryAsync<{ v: number }>(`SELECT COALESCE(SUM(discount_minor),0) AS v FROM restaurant_coupon_redemptions WHERE coupon_id = ?`, [row.id]))[0]?.v ?? 0);
      if (usedMinor + discount * 100 > Number(row.budgetMinor)) throw new Error('استُنفدت ميزانية هذه الحملة.');
    }
    return { couponId: row.id, discount: round2(discount) };
  }

  /** Stacked validation: non-stackable coupons never combine — highest priority wins alone; stackable ones apply in priority order. */
  public async validateCouponStack(codes: string[], orderTotal: number, branchId?: string, context: Parameters<RestaurantEngagementService['validateCoupon']>[3] = {}): Promise<{ applied: Array<{ code: string; couponId: string; discount: number }>; totalDiscount: number }> {
    AuthService.requireAuth(); PermissionService.require(AuthService.requireAuth(), 'restaurant.view');
    const unique = [...new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean))];
    if (!unique.length) return { applied: [], totalDiscount: 0 };
    const meta = new Map<string, { priority: number; stackable: boolean }>();
    for (const code of unique) {
      const r = this.db.query<{ priority: number; stackable: number }>(`SELECT COALESCE(priority,0) AS priority, stackable FROM restaurant_coupons WHERE code = ?`, [code])[0];
      meta.set(code, { priority: Number(r?.priority ?? 0), stackable: r ? r.stackable === 1 : true });
    }
    const sorted = [...unique].sort((a, b) => (meta.get(b)?.priority ?? 0) - (meta.get(a)?.priority ?? 0));
    const hasNonStackable = sorted.some((c) => !(meta.get(c)?.stackable ?? true));
    const toApply = hasNonStackable ? [sorted[0]] : sorted;
    const applied: Array<{ code: string; couponId: string; discount: number }> = [];
    let remaining = orderTotal;
    for (const code of toApply) {
      const r = await this.validateCoupon(code, remaining, branchId, context);
      const d = round2(Math.min(r.discount, remaining));
      if (d > 0) { applied.push({ code, couponId: r.couponId, discount: d }); remaining = round2(remaining - d); }
    }
    return { applied, totalDiscount: round2(applied.reduce((s, a) => s + a.discount, 0)) };
  }

  /** Abuse heuristics: heavy same-day customer use and bursty coupon velocity. */
  public getAbuseReport(): Array<{ kind: string; subject: string; count: number; detail: string }> {
    this.requirePermission('restaurant.view');
    const out: Array<{ kind: string; subject: string; count: number; detail: string }> = [];
    for (const r of this.db.query<any>(`SELECT customer_id AS customerId, COUNT(*) AS n FROM restaurant_coupon_redemptions WHERE customer_id IS NOT NULL AND date(created_at) = date('now') GROUP BY customer_id HAVING n >= 5 ORDER BY n DESC LIMIT 20`)) {
      const name = this.db.query<{ name: string }>(`SELECT name FROM customers WHERE id = ?`, [r.customerId])[0]?.name ?? r.customerId;
      out.push({ kind: 'عميل', subject: `${name} (${r.customerId})`, count: Number(r.n), detail: 'استخدامات اليوم' });
    }
    for (const r of this.db.query<any>(`SELECT cp.code AS code, COUNT(*) AS n FROM restaurant_coupon_redemptions r JOIN restaurant_coupons cp ON cp.id = r.coupon_id WHERE r.created_at >= datetime('now','-1 hour') GROUP BY r.coupon_id HAVING n >= 20 ORDER BY n DESC LIMIT 20`)) {
      out.push({ kind: 'كوبون', subject: r.code, count: Number(r.n), detail: 'استخدامات آخر ساعة' });
    }
    return out;
  }

  /** Incremental impact: revenue & basket lift for orders that used this coupon vs the overall average. */
  public getCouponImpact(couponId: string): { redemptions: number; discountCost: number; revenueWithCoupon: number; avgTicketWith: number | null; overallAvgTicket: number | null; liftPct: number | null } {
    this.requirePermission('restaurant.view');
    const row = this.db.query<any>(`SELECT COUNT(*) AS redemptions, COALESCE(SUM(r.discount_minor),0) AS costMinor,
        COALESCE(SUM(oi.total_minor),0) AS revenueMinor
      FROM restaurant_coupon_redemptions r LEFT JOIN (SELECT o.id AS oid, COALESCE(SUM(i.quantity * i.unit_price_minor),0) AS total_minor FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id = o.id WHERE o.status='BILLED' AND i.kitchen_status <> 'VOID' GROUP BY o.id) oi ON oi.oid = r.order_id
      WHERE r.coupon_id = ?`, [couponId])[0];
    const overall = this.db.query<{ v: number }>(`SELECT COALESCE(AVG(total_minor),0) AS v FROM (SELECT COALESCE(SUM(i.quantity * i.unit_price_minor),0) AS total_minor FROM restaurant_orders o JOIN restaurant_order_items i ON i.order_id = o.id WHERE o.status='BILLED' AND i.kitchen_status <> 'VOID' GROUP BY o.id)`)[0];
    const redemptions = Number(row?.redemptions ?? 0);
    const revenueWithCoupon = major(row?.revenueMinor);
    const avgWith = redemptions ? Math.round((revenueWithCoupon / redemptions) * 100) / 100 : null;
    const overallAvg = major(overall?.v);
    return { redemptions, discountCost: major(row?.costMinor), revenueWithCoupon, avgTicketWith: avgWith, overallAvgTicket: overallAvg || null, liftPct: avgWith != null && overallAvg > 0 ? Math.round(((avgWith - overallAvg) / overallAvg) * 10000) / 100 : null };
  }

  public async redeemCoupon(
    couponId: string,
    orderId: string,
    discountMinor: number,
    context: { customerId?: string; channel?: string } = {},
  ): Promise<void> {
    const personal = (await this.db.queryAsync<{ id: string; customerId: string; status: string }>(
      `SELECT id, customer_id AS customerId, status
       FROM restaurant_loyalty_personalized_offers WHERE id = ?`,
      [couponId]
    ))[0];
    if (personal) {
      if (personal.status !== 'OFFERED' || !context.customerId || context.customerId !== personal.customerId) {
        throw new Error('لا يمكن استهلاك العرض الشخصي في هذه الحالة.');
      }
      const actor = AuthService.requireAuth();
      PermissionService.require(actor, 'restaurant.orders.update');
      await this.db.runAsync(
        `UPDATE restaurant_loyalty_personalized_offers SET status = 'REDEEMED', redeemed_order_id = ?,
           updated_at = CURRENT_TIMESTAMP WHERE id = ? AND status = 'OFFERED'`,
        [orderId, couponId]
      );
      const redeemed = (await this.db.queryAsync<{ status: string; orderId: string | null }>(
        `SELECT status, redeemed_order_id AS orderId
         FROM restaurant_loyalty_personalized_offers WHERE id = ?`,
        [couponId]
      ))[0];
      if (redeemed?.status !== 'REDEEMED' || redeemed.orderId !== orderId) {
        throw new Error('تعذر تسجيل استهلاك العرض الشخصي للطلب.');
      }
      this.audit.record({
        actor,
        action: 'استرداد عرض ولاء شخصي',
        recordId: couponId,
        oldValues: { status: 'OFFERED' },
        newValues: { status: 'REDEEMED', orderId, customerId: personal.customerId, discountMinor },
      });
      return;
    }
    await this.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE restaurant_coupons SET used_count = used_count + 1, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [couponId]
      );
      db.run(
        `INSERT INTO restaurant_coupon_redemptions (id, coupon_id, order_id, customer_id, channel, discount_minor)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [`rcr_${uuidv4().replace(/-/g, '').slice(0, 12)}`, couponId, orderId,
          context.customerId ?? null, context.channel ?? null, discountMinor]
      );
      // Auto-stop at use limit or campaign budget exhaustion.
      try {
        const c = db.query<{ usedCount: number; maxUses: number | null; budgetMinor: number | null }>(`SELECT used_count AS usedCount, max_uses AS maxUses, budget_minor AS budgetMinor FROM restaurant_coupons WHERE id = ?`, [couponId])[0];
        const usedMinor = Number(db.query<{ v: number }>(`SELECT COALESCE(SUM(discount_minor),0) AS v FROM restaurant_coupon_redemptions WHERE coupon_id = ?`, [couponId])[0]?.v ?? 0);
        if (c && ((c.maxUses != null && c.usedCount >= c.maxUses) || (c.budgetMinor != null && usedMinor >= c.budgetMinor))) {
          db.run(`UPDATE restaurant_coupons SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [couponId]);
        }
      } catch { /* budget columns optional pre-451 */ }
    });
  }

  // ── Feedback ────────────────────────────────────────────────────────────

  /** موظفو الفرع للربط بالشكاوى (المسؤول عن المعالجة / الموظف المعني). */
  public getComplaintStaff(): Array<{ id: string; name: string }> {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('e.branch_id', undefined, actor);
    return this.db.query<{ id: string; name: string }>(
      `SELECT e.id AS id, e.full_name AS name FROM employees e WHERE e.is_active = 1 AND ${scope.clause} ORDER BY e.full_name`,
      scope.params
    );
  }

  /** SLA hours by severity (pure, testable). */
  public static slaHoursFor(severity: string): number {
    return severity === 'CRITICAL' ? 4 : severity === 'HIGH' ? 24 : severity === 'LOW' ? 72 : 48;
  }
  public static defaultSeverity(rating: number, isComplaint: boolean): string {
    if (!isComplaint) return 'LOW';
    return rating <= 1 ? 'CRITICAL' : rating === 2 ? 'HIGH' : 'MEDIUM';
  }

  public getFeedback(): RestaurantFeedback[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('f.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT f.id, f.branch_id AS branchId, f.order_id AS orderId,
              o.order_number AS orderNumber, f.customer_name AS customerName,
              f.rating, f.comment, f.is_complaint AS isComplaintFlag,
              f.response, f.responded_at AS respondedAt, f.created_at AS createdAt,
              f.category, COALESCE(f.status, 'OPEN') AS status, f.customer_id AS customerId,
              f.compensation_type AS compensationType, f.compensation_value AS compensationValue,
              f.compensation_note AS compensationNote, f.resolved_at AS resolvedAt,
              f.follow_up_rating AS followUpRating,
              f.food_rating AS foodRating, f.service_rating AS serviceRating, f.speed_rating AS speedRating,
              f.cleanliness_rating AS cleanlinessRating, f.assigned_to AS assignedTo, f.employee_id AS employeeId,
              COALESCE(f.priority, 'MEDIUM') AS priority, COALESCE(f.severity, 'MEDIUM') AS severity, f.sla_due_at AS slaDueAt,
              f.escalated_at AS escalatedAt, f.root_cause AS rootCause, COALESCE(f.source_channel, 'POS') AS sourceChannel
       FROM restaurant_feedback f
       LEFT JOIN restaurant_orders o ON o.id = f.order_id
       WHERE (f.branch_id IS NULL OR ${scope.clause})
       ORDER BY f.created_at DESC LIMIT 300`,
      scope.params
    ).map((row: any) => ({
      ...row, isComplaint: row.isComplaintFlag === 1,
      slaBreached: row.isComplaintFlag === 1 && row.slaDueAt != null && !['RESOLVED', 'CLOSED'].includes(row.status) && Date.parse(String(row.slaDueAt).replace(' ', 'T')) < Date.now(),
    }));
  }

  public saveFeedback(input: {
    id?: string; orderId?: string; customerName?: string; rating: number;
    comment?: string; isComplaint?: boolean; branchId?: string;
    category?: RestaurantComplaintCategory; customerId?: string;
    foodRating?: number; serviceRating?: number; speedRating?: number; cleanlinessRating?: number;
    assignedTo?: string; employeeId?: string;
    priority?: string; severity?: string; sourceChannel?: string;
  }): RestaurantFeedback {
    const actor = this.requirePermission('restaurant.feedback.manage');
    if (!Number.isInteger(input.rating) || input.rating < 1 || input.rating > 5) {
      throw new Error('التقييم يجب أن يكون بين 1 و 5.');
    }
    for (const v of [input.foodRating, input.serviceRating, input.speedRating, input.cleanlinessRating]) {
      if (v != null && (!Number.isInteger(v) || v < 1 || v > 5)) throw new Error('التقييمات التفصيلية يجب أن تكون بين 1 و 5.');
    }
    const sub = [input.foodRating ?? null, input.serviceRating ?? null, input.speedRating ?? null, input.cleanlinessRating ?? null];
    const branchId = input.branchId
      ?? this.db.query<{ branchId: string }>(
        `SELECT branch_id AS branchId FROM restaurant_orders WHERE id = ?`, [input.orderId ?? '']
      )[0]?.branchId
      ?? this.branchAccess.getDefaultAccessibleBranchId(actor);
    const id = input.id ?? `rfb_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    if (input.id) {
      this.db.run(
        `UPDATE restaurant_feedback SET rating = ?, comment = ?, is_complaint = ?, customer_name = ?,
           food_rating = ?, service_rating = ?, speed_rating = ?, cleanliness_rating = ? WHERE id = ?`,
        [input.rating, input.comment?.trim() || null, input.isComplaint ? 1 : 0,
          input.customerName?.trim() || null, ...sub, input.id]
      );
    } else {
      const severity = (input.severity ?? RestaurantEngagementService.defaultSeverity(input.rating, !!input.isComplaint)).toUpperCase();
      const priority = (input.priority ?? severity).toUpperCase();
      const slaDueAt = input.isComplaint ? new Date(Date.now() + RestaurantEngagementService.slaHoursFor(severity) * 3600000).toISOString() : null;
      this.db.run(
        `INSERT INTO restaurant_feedback (id, branch_id, order_id, customer_name, rating, comment, is_complaint, category, customer_id,
           food_rating, service_rating, speed_rating, cleanliness_rating, assigned_to, employee_id, priority, severity, sla_due_at, source_channel)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, branchId, input.orderId || null, input.customerName?.trim() || null,
          input.rating, input.comment?.trim() || null, input.isComplaint ? 1 : 0,
          input.category ?? null, this.resolveCustomerId(input.customerId, input.orderId), ...sub,
          input.assignedTo?.trim() || null, input.employeeId?.trim() || null, priority, severity, slaDueAt, input.sourceChannel ?? 'POS']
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

  // ── Complaint recovery ─────────────────────────────────────────────────

  /** Identified customer only: the shared cash / QR guest accounts are never rewarded. */
  private resolveCustomerId(explicit?: string, orderId?: string): string | null {
    const id = explicit
      ?? this.db.query<{ c: string }>(`SELECT customer_id AS c FROM restaurant_orders WHERE id = ?`, [orderId ?? ''])[0]?.c;
    if (!id) return null;
    const customer = this.db.query<{ code: string }>(`SELECT code FROM customers WHERE id = ?`, [id])[0];
    if (!customer || id === 'cust_cash' || customer.code === 'QR-GUEST') return null;
    return id;
  }

  private requireComplaint(id: string) {
    const row = this.db.query<any>(
      `SELECT id, is_complaint AS isComplaint, COALESCE(status, 'OPEN') AS status, customer_id AS customerId,
              compensation_type AS compensationType, branch_id AS branchId, root_cause AS rootCause, follow_up_rating AS followUpRating
         FROM restaurant_feedback WHERE id = ?`, [id]
    )[0];
    if (!row) throw new Error('التقييم غير موجود.');
    if (row.isComplaint !== 1) throw new Error('هذا التقييم غير مسجل كشكوى.');
    return row;
  }

  public updateComplaint(id: string, input: { status?: RestaurantComplaintStatus; category?: RestaurantComplaintCategory; assignedTo?: string; employeeId?: string; rootCause?: string; priority?: string; severity?: string }): void {
    const actor = this.requirePermission('restaurant.feedback.manage');
    const row = this.requireComplaint(id);
    if (input.rootCause !== undefined) {
      this.db.run(`UPDATE restaurant_feedback SET root_cause = ? WHERE id = ?`, [input.rootCause.trim() || null, id]);
      row.rootCause = input.rootCause.trim() || null;
    }
    if (input.priority) this.db.run(`UPDATE restaurant_feedback SET priority = ? WHERE id = ?`, [input.priority.toUpperCase(), id]);
    if (input.severity) {
      const sev = input.severity.toUpperCase();
      this.db.run(`UPDATE restaurant_feedback SET severity = ?, sla_due_at = COALESCE(sla_due_at, datetime('now', ?)) WHERE id = ?`, [sev, `+${RestaurantEngagementService.slaHoursFor(sev)} hours`, id]);
    }
    if (input.status) {
      // A complaint does not end with a reply: closing requires a documented root cause,
      // and CLOSED additionally requires measured post-recovery satisfaction.
      if ((input.status === 'RESOLVED' || input.status === 'CLOSED') && !(row.rootCause ?? input.rootCause)?.trim()) {
        throw new Error('لا إغلاق دون توثيق سبب الجذر وإجراء المعالجة (rootCause).');
      }
      if (input.status === 'CLOSED' && row.followUpRating == null) {
        throw new Error('لا إغلاق نهائي قبل قياس رضا العميل بعد المعالجة (follow_up).');
      }
      const closing = input.status === 'RESOLVED' || input.status === 'CLOSED';
      this.db.run(
        `UPDATE restaurant_feedback SET status = ?, resolved_at = ${closing ? 'COALESCE(resolved_at, CURRENT_TIMESTAMP)' : 'NULL'},
                resolved_by = ${closing ? '?' : 'NULL'} WHERE id = ?`,
        closing ? [input.status, actor.id, id] : [input.status, id]
      );
      this.audit.record({ actor, action: 'تغيير حالة شكوى عميل', recordId: id,
        oldValues: { status: row.status } as unknown as object, newValues: { status: input.status } as unknown as object });
    }
    if (input.category) this.db.run(`UPDATE restaurant_feedback SET category = ? WHERE id = ?`, [input.category, id]);
    if (input.assignedTo !== undefined) {
      this.db.run(`UPDATE restaurant_feedback SET assigned_to = ? WHERE id = ?`, [input.assignedTo.trim() || null, id]);
      this.audit.record({ actor, action: 'تعيين مسؤول لشكوى عميل', recordId: id, newValues: { assignedTo: input.assignedTo } as unknown as object });
    }
    if (input.employeeId !== undefined) this.db.run(`UPDATE restaurant_feedback SET employee_id = ? WHERE id = ?`, [input.employeeId.trim() || null, id]);
  }

  /** One compensation per complaint; points and coupons are issued, refunds / free items are recorded. */
  public async grantCompensation(id: string, input: { type: RestaurantCompensationType; value: number; note?: string; approvalId?: string }): Promise<string | null> {
    const actor = this.requirePermission('restaurant.feedback.manage');
    const row = this.requireComplaint(id);
    if (input.value >= 500) {
      const gate = new OperationApprovalGate(this.db);
      const ev = gate.evaluate('restaurant.complaint.compensation', input.value);
      if (ev.required) {
        const details = { complaintId: id, type: input.type, value: input.value };
        if (input.approvalId?.trim()) gate.assertApproved(input.approvalId.trim(), 'restaurant.complaint.compensation', details);
        else {
          const found = gate.findApproved('restaurant.complaint.compensation', 'OTHER', details);
          if (!found) {
            const req = gate.requestApproval({ operationCode: 'restaurant.complaint.compensation', requestType: 'OTHER', title: `اعتماد تعويض شكوى ${id}: ${input.value}`, description: input.note?.trim() || undefined, requestedValue: input.value, details: { ...details, dedupeKey: `complaint-comp:${id}` } });
            gate.throwRequested(req);
          }
        }
      }
    }
    if (row.compensationType) throw new Error('تم صرف تعويض لهذه الشكوى مسبقاً.');
    if (row.status === 'CLOSED') throw new Error('الشكوى مغلقة.');
    if (!Number.isFinite(input.value) || input.value <= 0) throw new Error('قيمة التعويض يجب أن تكون أكبر من صفر.');
    let note = input.note?.trim() || '';
    if (input.type === 'POINTS') {
      if (!row.customerId) throw new Error('لا يمكن منح نقاط: الشكوى غير مرتبطة بعميل محدد.');
      await this.adjustPoints(row.customerId, Math.round(input.value), 'ADJUST', `تعويض شكوى ${id}`);
    } else if (input.type === 'COUPON') {
      const code = `SORRY-${id.replace(/^rfb_/, '').slice(0, 8).toUpperCase()}`;
      const ends = new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10);
      this.saveCoupon({ code, type: 'FIXED', value: input.value, maxUses: 1, endsAt: ends,
        perCustomerLimit: 1, branchId: row.branchId ?? null });
      note = `${note} كوبون ${code}`.trim();
    }
    this.db.run(
      `UPDATE restaurant_feedback SET compensation_type = ?, compensation_value = ?, compensation_note = ?,
              status = CASE WHEN status = 'OPEN' THEN 'IN_PROGRESS' ELSE status END WHERE id = ?`,
      [input.type, input.value, note || null, id]
    );
    this.audit.record({ actor, action: 'صرف تعويض لشكوى عميل', recordId: id,
      newValues: { type: input.type, value: input.value, note } as unknown as object });
    return input.type === 'COUPON' ? note : null;
  }

  /** Customer's rating after the recovery attempt; drives the recovery rate. */
  public recordFollowUp(id: string, rating: number): void {
    this.requirePermission('restaurant.feedback.manage');
    this.requireComplaint(id);
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw new Error('التقييم يجب أن يكون بين 1 و 5.');
    this.db.run(`UPDATE restaurant_feedback SET follow_up_rating = ? WHERE id = ?`, [rating, id]);
  }

  /** Escalate every SLA-breached open complaint once (priority ↑, stamp, audit). Returns count. */
  public escalateBreaching(): number {
    const actor = this.requirePermission('restaurant.feedback.manage');
    const breached = this.getFeedback().filter((f) => f.isComplaint && f.slaBreached && !f.escalatedAt);
    for (const f of breached) {
      const next = f.priority === 'CRITICAL' ? 'CRITICAL' : f.priority === 'HIGH' ? 'CRITICAL' : 'HIGH';
      this.db.run(`UPDATE restaurant_feedback SET priority = ?, escalated_at = CURRENT_TIMESTAMP WHERE id = ?`, [next, f.id]);
      this.audit.record({ actor, action: 'تصعيد شكوى لتجاوز SLA', recordId: f.id, oldValues: { priority: f.priority } as unknown as object, newValues: { priority: next, slaDueAt: f.slaDueAt } as unknown as object });
    }
    return breached.length;
  }

  /** Recurring-cause & linkage analytics: by category, branch, employee, item (via orders) and source channel. */
  public getFeedbackAnalytics(): {
    byCategory: Array<{ key: string; count: number }>; byBranch: Array<{ key: string; count: number }>;
    byEmployee: Array<{ key: string; count: number }>; byChannel: Array<{ key: string; count: number }>;
    byItem: Array<{ key: string; count: number }>; slaBreached: number; avgRatings: { food: number | null; service: number | null; speed: number | null; cleanliness: number | null };
  } {
    this.requirePermission('restaurant.view');
    const all = this.getFeedback();
    const group = (fn: (f: RestaurantFeedback) => string) => {
      const m = new Map<string, number>();
      for (const f of all) { const k = fn(f) || '—'; m.set(k, (m.get(k) ?? 0) + 1); }
      return [...m.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
    };
    const avg = (k: 'foodRating' | 'serviceRating' | 'speedRating' | 'cleanlinessRating') => {
      const vals = all.map((f) => f[k]).filter((v): v is number => typeof v === 'number' && v > 0);
      return vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null;
    };
    let byItem: Array<{ key: string; count: number }> = [];
    try {
      byItem = this.db.query<any>(`SELECT p.name AS key, COUNT(*) AS count FROM restaurant_feedback f JOIN restaurant_orders o ON o.id = f.order_id JOIN restaurant_order_items i ON i.order_id = o.id JOIN products p ON p.id = i.product_id WHERE f.is_complaint = 1 GROUP BY p.id ORDER BY count DESC LIMIT 15`)
        .map((r: any) => ({ key: r.key, count: Number(r.count) || 0 }));
    } catch { /* optional */ }
    return {
      byCategory: group((f) => f.category ?? 'UNSPECIFIED'),
      byBranch: group((f) => f.branchId ?? '—'),
      byEmployee: group((f) => f.employeeId ?? f.assignedTo ?? 'غير مُسندة'),
      byChannel: group((f) => f.sourceChannel),
      byItem,
      slaBreached: all.filter((f) => f.slaBreached).length,
      avgRatings: { food: avg('foodRating'), service: avg('serviceRating'), speed: avg('speedRating'), cleanliness: avg('cleanlinessRating') },
    };
  }

  public getRecoveryStats(): RestaurantRecoveryStats {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('f.branch_id', undefined, actor);
    const rows = this.db.query<any>(
      `SELECT COALESCE(f.status, 'OPEN') AS status, f.category, f.follow_up_rating AS fu,
              f.rating, (julianday(f.resolved_at) - julianday(f.created_at)) * 24 AS hrs
         FROM restaurant_feedback f WHERE f.is_complaint = 1 AND (f.branch_id IS NULL OR ${scope.clause})`,
      scope.params
    );
    const resolved = rows.filter((r) => r.status === 'RESOLVED' || r.status === 'CLOSED');
    const hours = resolved.map((r) => Number(r.hrs)).filter((h) => Number.isFinite(h) && h >= 0);
    const withFu = rows.filter((r) => r.fu != null);
    const recovered = withFu.filter((r) => Number(r.fu) >= 4 || Number(r.fu) > Number(r.rating)).length;
    const cats = new Map<string, number>();
    for (const r of rows) cats.set(r.category ?? 'UNSPECIFIED', (cats.get(r.category ?? 'UNSPECIFIED') ?? 0) + 1);
    const round = (v: number) => Math.round(v * 10) / 10;
    return {
      open: rows.length - resolved.length, resolved: resolved.length,
      avgResolutionHours: hours.length ? round(hours.reduce((a, b) => a + b, 0) / hours.length) : 0,
      followUps: withFu.length, recoveredPct: withFu.length ? round((recovered / withFu.length) * 100) : 0,
      byCategory: [...cats.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count),
    };
  }
}
