import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { CustomerService } from '../customers/CustomerService';
import { writeAuditLog } from '../security/auditWriter';
import type { Customer } from '../../../types';

const major = (v: number | null | undefined) => Number(v || 0) / 100;
const id = (p: string) => `${p}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

export type ContactChannel = 'CALL' | 'WHATSAPP' | 'SMS' | 'EMAIL' | 'VISIT';

export interface CrmCustomerRow {
  id: string; name: string; phone: string; email: string;
  ordersCount: number; totalSpent: number; avgInvoice: number;
  loyaltyPoints: number; lastOrderAt: string | null; isActive: boolean;
  marketingOptIn: boolean | null;
  firstOrderAt: string | null;
  avgVisitIntervalDays: number | null;
  daysSinceLastOrder: number | null;
  segment: 'VIP' | 'REGULAR' | 'NEW' | 'AT_RISK' | 'DORMANT';
  churnRisk: 'LOW' | 'MEDIUM' | 'HIGH';
}

/** Normalize a phone for duplicate detection (digits, drop leading country/trunk noise, keep last 10). */
export function normalizePhone(raw: string | null | undefined): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (!digits) return '';
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/** Segment + churn risk from recency/frequency/value (pure, testable). */
export function classifyCustomer(input: { ordersCount: number; totalSpent: number; daysSinceLastOrder: number | null; avgVisitIntervalDays: number | null }): { segment: CrmCustomerRow['segment']; churnRisk: CrmCustomerRow['churnRisk'] } {
  const { ordersCount, totalSpent, daysSinceLastOrder, avgVisitIntervalDays } = input;
  if (ordersCount <= 2) return { segment: 'NEW', churnRisk: 'LOW' };
  if (daysSinceLastOrder != null && daysSinceLastOrder > 90) return { segment: 'DORMANT', churnRisk: 'HIGH' };
  const expected = avgVisitIntervalDays && avgVisitIntervalDays > 0 ? avgVisitIntervalDays * 2 : 30;
  if (daysSinceLastOrder != null && daysSinceLastOrder > Math.max(expected, 30)) return { segment: 'AT_RISK', churnRisk: 'HIGH' };
  if (ordersCount >= 10 || totalSpent >= 5000) return { segment: 'VIP', churnRisk: 'LOW' };
  if (daysSinceLastOrder != null && daysSinceLastOrder > 14) return { segment: 'REGULAR', churnRisk: 'MEDIUM' };
  return { segment: 'REGULAR', churnRisk: 'LOW' };
}

export interface CrmDuplicateGroup { key: string; basis: 'phone' | 'email'; customers: Array<{ id: string; name: string; ordersCount: number; totalSpent: number }> }
export interface CrmOrderRow { id: string; orderNumber: string; serviceMode: string; status: string; total: number; createdAt: string; }
export interface CrmInvoiceRow { id: string; invoiceNumber: string; date: string; total: number; paymentStatus: string; }
export interface CrmFavoriteRow { name: string; quantity: number; }
export interface CrmContactRow { id: string; channel: ContactChannel; subject: string | null; message: string | null; createdAt: string; }
export interface CrmCouponUseRow { code: string; discount: number; orderId: string | null; createdAt: string; }
export interface CrmFeedbackRow {
  id: string; rating: number; comment: string | null; isComplaint: boolean; status: string; response: string | null;
  foodRating: number | null; serviceRating: number | null; speedRating: number | null; cleanlinessRating: number | null; createdAt: string;
}
export interface CrmProfile { allergies: string; foodPreferences: string; }
export interface CrmCustomerDetail {
  profile: CrmProfile; couponUses: CrmCouponUseRow[]; feedback: CrmFeedbackRow[]; avgInvoice: number; totalSpent: number;
  customer: Customer; orders: CrmOrderRow[]; invoices: CrmInvoiceRow[];
  favorites: CrmFavoriteRow[]; contacts: CrmContactRow[]; loyaltyPoints: number; loyaltyAccountId: string | null;
}
export interface LoyaltyReward { id: string; name: string; description: string | null; pointsCost: number; isActive: boolean; }
export interface LoyaltyTier { id: string; name: string; minPoints: number; earnMultiplier: number; isActive: boolean; }

const ORDER_TOTAL_SQL = `(
  COALESCE((SELECT SUM(i.quantity * (i.unit_price_minor - i.discount_minor
      + COALESCE((SELECT SUM(m.price_minor) FROM restaurant_order_item_modifiers m WHERE m.order_item_id = i.id), 0)))
    FROM restaurant_order_items i WHERE i.order_id = o.id AND i.kitchen_status <> 'VOID'), 0)
  - o.discount_minor + o.service_charge_minor + o.tax_minor + o.delivery_fee_minor)`;

export class RestaurantCrmService {
  private db = DatabaseManager.getInstance();
  private customers = new CustomerService();
  private branchAccess = new BranchAccessService();

  private require(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(actor: { id: string; fullName?: string }, action: string, recordId: string, values: object = {}) {
    writeAuditLog({
      userId: actor.id,
      userName: actor.fullName,
      action,
      module: 'RESTAURANT',
      recordId,
      newValues: JSON.stringify(values),
      source: 'RESTAURANT',
    });
  }

  /** Chain-wide CRM access only for ADMIN / branches.access_all (BranchAccessService returns null); otherwise current branch only. */
  private crmBranchScope(actor: ReturnType<typeof AuthService.requireAuth>, branchExpression: string, fallbackBranchExpression?: string) {
    if (this.branchAccess.getAccessibleBranchIds(actor) === null) return { clause: '1 = 1', params: [] as string[] };
    return this.branchAccess.sqlScope(branchExpression, fallbackBranchExpression, actor);
  }

  public getCustomers(search?: string, includeInactive = false): CrmCustomerRow[] {
    const actor = this.require('restaurant.view');
    const orderScope = this.crmBranchScope(actor, 'o.branch_id');
    const orderScope2 = this.crmBranchScope(actor, 'o2.branch_id');
    const loyaltyScope = this.crmBranchScope(actor, 'a2.branch_id');
    const pointsScope = this.crmBranchScope(actor, 'a.branch_id');
    const term = search?.trim();
    const params: unknown[] = [];
    let where = includeInactive ? '1=1' : 'COALESCE(c.is_active, 1) = 1';
    if (term) { where += ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)'; params.push(`%${term}%`, `%${term}%`, `%${term}%`); }
    const rows = this.db.query<any>(
      `SELECT c.id, c.name, c.phone, c.email, COALESCE(c.is_active, 1) AS active, c.marketing_opt_in AS marketingOptIn,
              COUNT(o.id) AS ordersCount,
              COALESCE(SUM(${ORDER_TOTAL_SQL}), 0) AS totalMinor,
              MAX(o.created_at) AS lastOrderAt, MIN(o.created_at) AS firstOrderAt,
              COALESCE((SELECT a.points_balance FROM restaurant_loyalty_accounts a WHERE a.customer_id = c.id AND ${pointsScope.clause} LIMIT 1), 0) AS points
       FROM customers c
       LEFT JOIN restaurant_orders o ON o.customer_id = c.id AND o.status = 'BILLED' AND ${orderScope.clause}
       WHERE ${where}
         AND (o.id IS NOT NULL
              OR EXISTS (SELECT 1 FROM restaurant_loyalty_accounts a2 WHERE a2.customer_id = c.id AND ${loyaltyScope.clause})
              OR EXISTS (SELECT 1 FROM restaurant_orders o2 WHERE o2.customer_id = c.id AND ${orderScope2.clause}))
       GROUP BY c.id ORDER BY totalMinor DESC, c.name LIMIT 500`,
      [...pointsScope.params, ...orderScope.params, ...params, ...loyaltyScope.params, ...orderScope2.params]
    );
    const datesBy = new Map<string, number[]>();
    try {
      const dateScope = this.crmBranchScope(actor, 'branch_id');
      for (const d of this.db.query<{ customerId: string; createdAt: string }>(`SELECT customer_id AS customerId, created_at AS createdAt FROM restaurant_orders WHERE status = 'BILLED' AND customer_id IS NOT NULL AND ${dateScope.clause} ORDER BY customer_id, created_at`, dateScope.params)) {
        const a = datesBy.get(d.customerId) ?? []; a.push(Date.parse(d.createdAt)); datesBy.set(d.customerId, a);
      }
    } catch { /* optional */ }
    const now = Date.now();
    return rows.map((r: any): CrmCustomerRow => {
      const total = major(r.totalMinor);
      const ordersCount = Number(r.ordersCount) || 0;
      const daysSinceLastOrder = r.lastOrderAt ? Math.max(0, Math.floor((now - Date.parse(r.lastOrderAt)) / 86400000)) : null;
      const dates = (datesBy.get(r.id) ?? []).filter((v) => Number.isFinite(v));
      let avgVisitIntervalDays: number | null = null;
      if (dates.length >= 2) {
        const spanDays = (dates[dates.length - 1] - dates[0]) / 86400000;
        avgVisitIntervalDays = Math.round((spanDays / (dates.length - 1)) * 10) / 10;
      }
      const cls = classifyCustomer({ ordersCount, totalSpent: total, daysSinceLastOrder, avgVisitIntervalDays });
      return {
        id: r.id, name: r.name, phone: r.phone ?? '', email: r.email ?? '',
        ordersCount, totalSpent: total,
        avgInvoice: ordersCount ? total / ordersCount : 0,
        loyaltyPoints: r.points, lastOrderAt: r.lastOrderAt, isActive: r.active === 1,
        marketingOptIn: r.marketingOptIn == null ? null : r.marketingOptIn === 1,
        firstOrderAt: r.firstOrderAt ?? null, avgVisitIntervalDays, daysSinceLastOrder,
        segment: cls.segment, churnRisk: cls.churnRisk,
      };
    });
  }

  public getCustomerDetail(customerId: string): CrmCustomerDetail {
    const actor = this.require('restaurant.view');
    const customer = this.customers.getCustomerById(customerId);
    if (!customer) throw new Error('العميل غير موجود.');
    const chainWide = this.branchAccess.getAccessibleBranchIds(actor) === null;
    const orderScope = this.crmBranchScope(actor, 'o.branch_id');
    if (!chainWide) {
      const loyaltyScope = this.crmBranchScope(actor, 'branch_id');
      const hasScopedActivity = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_orders WHERE customer_id = ? AND ${this.crmBranchScope(actor, 'branch_id').clause} LIMIT 1`,
        [customerId, ...this.crmBranchScope(actor, 'branch_id').params])[0]
        || this.db.query<{ id: string }>(`SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ? AND ${loyaltyScope.clause} LIMIT 1`, [customerId, ...loyaltyScope.params])[0];
      if (!hasScopedActivity) throw new Error('العميل غير موجود في الفرع الحالي.');
    }
    const orders = this.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, o.service_mode AS serviceMode, o.status, o.created_at AS createdAt,
              ${ORDER_TOTAL_SQL} AS totalMinor
       FROM restaurant_orders o WHERE o.customer_id = ? AND ${orderScope.clause} ORDER BY o.created_at DESC LIMIT 100`, [customerId, ...orderScope.params]
    ).map((r: any): CrmOrderRow => ({ id: r.id, orderNumber: r.orderNumber, serviceMode: r.serviceMode, status: r.status, createdAt: r.createdAt, total: major(r.totalMinor) }));
    const invoiceScope = this.crmBranchScope(actor, 's.branch_id', `(SELECT ro.branch_id FROM restaurant_orders ro WHERE ro.id = s.restaurant_order_id)`);
    const invoices = this.db.query<any>(
      `SELECT s.id, s.invoice_number AS invoiceNumber, s.date, s.total_amount AS totalMinor, s.payment_status AS paymentStatus
       FROM sales_invoices s WHERE s.customer_id = ? AND s.restaurant_order_id IS NOT NULL AND ${invoiceScope.clause}
       ORDER BY s.date DESC LIMIT 100`, [customerId, ...invoiceScope.params]
    ).map((r: any): CrmInvoiceRow => ({ id: r.id, invoiceNumber: r.invoiceNumber, date: r.date, paymentStatus: r.paymentStatus, total: major(r.totalMinor) }));
    const favorites = this.db.query<CrmFavoriteRow>(
      `SELECT p.name AS name, SUM(i.quantity) AS quantity
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE o.customer_id = ? AND o.status = 'BILLED' AND i.kitchen_status <> 'VOID' AND ${orderScope.clause}
       GROUP BY p.id ORDER BY quantity DESC LIMIT 8`, [customerId, ...orderScope.params]
    );
    const contacts = this.db.query<CrmContactRow>(
      `SELECT id, channel, subject, message, created_at AS createdAt
       FROM restaurant_customer_contacts WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100`, [customerId]
    );
    const loyaltyScope = this.crmBranchScope(actor, 'branch_id');
    const acc = this.db.query<{ id: string; points: number }>(
      `SELECT id, points_balance AS points FROM restaurant_loyalty_accounts WHERE customer_id = ? AND ${loyaltyScope.clause} LIMIT 1`, [customerId, ...loyaltyScope.params]
    )[0];
    const profileRow = this.db.query<{ allergies: string | null; foodPreferences: string | null }>(
      `SELECT allergies, food_preferences AS foodPreferences FROM restaurant_customer_profiles WHERE customer_id = ?`, [customerId]
    )[0];
    const couponOrderScope = this.crmBranchScope(actor, 'ro.branch_id');
    const couponUses = this.db.query<any>(
      `SELECT cp.code AS code, r.discount_minor AS discountMinor, r.order_id AS orderId, r.created_at AS createdAt
       FROM restaurant_coupon_redemptions r JOIN restaurant_coupons cp ON cp.id = r.coupon_id
       LEFT JOIN restaurant_orders ro ON ro.id = r.order_id
       WHERE r.customer_id = ? AND ${chainWide ? '1 = 1' : `ro.id IS NOT NULL AND ${couponOrderScope.clause}`} ORDER BY r.created_at DESC LIMIT 100`, [customerId, ...couponOrderScope.params]
    ).map((r: any): CrmCouponUseRow => ({ code: r.code, discount: major(r.discountMinor), orderId: r.orderId ?? null, createdAt: r.createdAt }));
    const feedbackScope = this.crmBranchScope(actor, 'branch_id', `(SELECT ro2.branch_id FROM restaurant_orders ro2 WHERE ro2.id = restaurant_feedback.order_id)`);
    const feedback = this.db.query<any>(
      `SELECT id, rating, comment, is_complaint AS isComplaint, COALESCE(status, 'OPEN') AS status, response,
              food_rating AS foodRating, service_rating AS serviceRating, speed_rating AS speedRating,
              cleanliness_rating AS cleanlinessRating, created_at AS createdAt
       FROM restaurant_feedback WHERE customer_id = ? AND ${feedbackScope.clause} ORDER BY created_at DESC LIMIT 100`, [customerId, ...feedbackScope.params]
    ).map((r: any): CrmFeedbackRow => ({ ...r, isComplaint: r.isComplaint === 1 }));
    const billed = orders.filter((o) => o.status === 'BILLED');
    const totalSpent = billed.reduce((s, o) => s + o.total, 0);
    return {
      customer, orders, invoices, favorites, contacts, loyaltyPoints: acc?.points ?? 0, loyaltyAccountId: acc?.id ?? null,
      profile: { allergies: profileRow?.allergies ?? '', foodPreferences: profileRow?.foodPreferences ?? '' },
      couponUses, feedback, totalSpent, avgInvoice: billed.length ? totalSpent / billed.length : 0,
    };
  }

  public async createCustomer(input: { name: string; phone: string; email?: string; address?: string; city?: string; notes?: string }): Promise<Customer> {
    const actor = this.require('restaurant.manage');
    const created = await this.customers.createCustomer({
      name: input.name, phone: input.phone, email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined, city: input.city?.trim() || undefined,
      notes: input.notes?.trim() || undefined, customerType: 'RETAIL', creditLimit: 0, isActive: 1,
    } as any);
    // Enrol in the restaurant loyalty programme so the customer appears in CRM immediately.
    this.db.run(
      `INSERT INTO restaurant_loyalty_accounts (id, customer_id, branch_id) VALUES (?, ?, ?)`,
      [id('rla'), created.id, this.branchAccess.getDefaultAccessibleBranchId(AuthService.requireAuth())]
    );
    this.audit(actor, 'إنشاء عميل في CRM المطعم', created.id, { name: created.name, phone: created.phone });
    return created;
  }

  public async updateCustomer(customerId: string, input: { name: string; phone: string; email?: string; address?: string; city?: string; notes?: string }): Promise<Customer> {
    const actor = this.require('restaurant.manage');
    if (!input.name.trim()) throw new Error('اسم العميل مطلوب.');
    if (!input.phone.trim()) throw new Error('رقم الهاتف مطلوب.');
    const updated = await this.customers.updateCustomer(customerId, {
      name: input.name.trim(), phone: input.phone.trim(), email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined, city: input.city?.trim() || undefined, notes: input.notes?.trim() || undefined,
    });
    this.audit(actor, 'تعديل بيانات عميل CRM', customerId, { name: input.name.trim(), phone: input.phone.trim() });
    return updated;
  }

  /** Hides a customer (soft delete) so history and invoices stay intact. */
  public async setCustomerActive(customerId: string, active: boolean): Promise<void> {
    this.require('restaurant.manage');
    await this.customers.updateCustomer(customerId, { isActive: active ? 1 : 0 });
  }

  /** الحساسية الغذائية المعلنة وتفضيلات الطعام (تُعرض للكاشير والمطبخ). */
  public saveCustomerProfile(customerId: string, input: { allergies?: string; foodPreferences?: string }): void {
    const actor = this.require('restaurant.manage');
    if (!this.customers.getCustomerById(customerId)) throw new Error('العميل غير موجود.');
    this.db.run(
      `INSERT INTO restaurant_customer_profiles (customer_id, allergies, food_preferences, updated_by, updated_at)
       VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(customer_id) DO UPDATE SET allergies = excluded.allergies, food_preferences = excluded.food_preferences,
         updated_by = excluded.updated_by, updated_at = CURRENT_TIMESTAMP`,
      [customerId, input.allergies?.trim() || null, input.foodPreferences?.trim() || null, actor.id]
    );
    this.audit(actor, 'تحديث ملف حساسية وتفضيلات عميل', customerId, {
      hasAllergies: !!input.allergies?.trim(),
      hasFoodPreferences: !!input.foodPreferences?.trim(),
    });
  }

  public logContact(customerId: string, channel: ContactChannel, subject: string, message: string): void {
    const actor = this.require('restaurant.manage');
    if (!subject.trim() && !message.trim()) throw new Error('أدخل موضوع أو نص الرسالة.');
    this.db.run(
      `INSERT INTO restaurant_customer_contacts (id, customer_id, channel, subject, message, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [id('rcc'), customerId, channel, subject.trim() || null, message.trim() || null, actor.id]
    );
    this.audit(actor, 'تسجيل نشاط تواصل عميل', customerId, { channel, subject: subject.trim() });
  }

  /** Duplicate detection by normalized phone or email across all customers. */
  public getDuplicateCustomers(): CrmDuplicateGroup[] {
    this.require('restaurant.view');
    const all = this.db.query<{ id: string; name: string; phone: string | null; email: string | null }>(`SELECT id, name, phone, email FROM customers WHERE COALESCE(is_active,1) = 1`);
    const byKey = new Map<string, CrmDuplicateGroup>();
    const add = (key: string, basis: 'phone' | 'email', c: any) => {
      if (!key) return;
      const g = byKey.get(`${basis}|${key}`) ?? { key, basis, customers: [] };
      g.customers.push(c); byKey.set(`${basis}|${key}`, g);
    };
    const stats = new Map(this.getCustomers().map((c) => [c.id, c]));
    for (const c of all) {
      const s = stats.get(c.id);
      if (!s) continue; // no scoped-branch activity for this actor: not in their CRM scope
      add(normalizePhone(c.phone), 'phone', { id: c.id, name: c.name, ordersCount: s?.ordersCount ?? 0, totalSpent: s?.totalSpent ?? 0 });
      const em = (c.email ?? '').trim().toLowerCase();
      if (em) add(em, 'email', { id: c.id, name: c.name, ordersCount: s?.ordersCount ?? 0, totalSpent: s?.totalSpent ?? 0 });
    }
    return [...byKey.values()].filter((g) => g.customers.length > 1);
  }

  /** Merge a duplicate customer into the primary: history, loyalty points and profile move; source is deactivated (never deleted). */
  public mergeCustomers(primaryId: string, duplicateId: string): void {
    const actor = this.require('restaurant.manage');
    if (new BranchAccessService().getAccessibleBranchIds(actor) !== null) {
      throw new Error('دمج العملاء الشامل يتطلب حسابًا بصلاحية على مستوى السلسلة.');
    }
    if (primaryId === duplicateId) throw new Error('اختر عميلين مختلفين للدمج.');
    const primary = this.customers.getCustomerById(primaryId);
    const dup = this.customers.getCustomerById(duplicateId);
    if (!primary || !dup) throw new Error('العميل غير موجود.');
    const move = (table: string, col = 'customer_id') => {
      try { this.db.run(`UPDATE ${table} SET ${col} = ? WHERE ${col} = ?`, [primaryId, duplicateId]); } catch { /* table/column optional */ }
    };
    this.db.executeTransaction((db) => {
      for (const t of ['restaurant_orders', 'sales_invoices', 'restaurant_customer_contacts', 'restaurant_feedback', 'restaurant_coupon_redemptions', 'restaurant_reservations']) move(t);
      // Loyalty: fold duplicate points into primary account (create if missing), drop duplicate account.
      try {
        const dupAcc = db.query<{ id: string; points: number }>(`SELECT id, points_balance AS points FROM restaurant_loyalty_accounts WHERE customer_id = ? LIMIT 1`, [duplicateId])[0];
        const priAcc = db.query<{ id: string }>(`SELECT id FROM restaurant_loyalty_accounts WHERE customer_id = ? LIMIT 1`, [primaryId])[0];
        if (dupAcc) {
          if (priAcc) db.run(`UPDATE restaurant_loyalty_accounts SET points_balance = points_balance + ? WHERE id = ?`, [Number(dupAcc.points) || 0, priAcc.id]);
          else db.run(`UPDATE restaurant_loyalty_accounts SET customer_id = ? WHERE id = ?`, [primaryId, dupAcc.id]);
          if (priAcc) db.run(`DELETE FROM restaurant_loyalty_accounts WHERE id = ?`, [dupAcc.id]);
        }
      } catch { /* loyalty optional */ }
      // Profiles: keep primary's, append duplicate allergies/preferences when primary empty.
      try {
        const dp = db.query<{ allergies: string | null; foodPreferences: string | null }>(`SELECT allergies, food_preferences AS foodPreferences FROM restaurant_customer_profiles WHERE customer_id = ?`, [duplicateId])[0];
        if (dp) db.run(`UPDATE restaurant_customer_profiles SET allergies = COALESCE(NULLIF((SELECT allergies FROM restaurant_customer_profiles WHERE customer_id = ?), ''), ?), food_preferences = COALESCE(NULLIF((SELECT food_preferences FROM restaurant_customer_profiles WHERE customer_id = ?), ''), ?) WHERE customer_id = ?`, [primaryId, dp.allergies, primaryId, dp.foodPreferences, primaryId]);
        db.run(`DELETE FROM restaurant_customer_profiles WHERE customer_id = ?`, [duplicateId]);
      } catch { /* profile optional */ }
      db.run(`UPDATE customers SET notes = TRIM(COALESCE(notes,'') || CASE WHEN COALESCE(notes,'') = '' THEN '' ELSE char(10) END || ?), updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [`دُمج من العميل المكرر ${dup.name} (${dup.id})`, primaryId]);
      db.run(`UPDATE customers SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [duplicateId]);
      db.run(`INSERT INTO restaurant_customer_merges (id, primary_customer_id, duplicate_customer_id, merged_by, notes) VALUES (?, ?, ?, ?, ?)`, [id('rcm'), primaryId, duplicateId, actor.id, `دُمج ${dup.name} في ${primary.name}`]);
    });
    this.audit(actor, 'دمج عميلين مكررّين في CRM', primaryId, { duplicateId, duplicateName: dup.name });
  }

  /** Marketing consent (opt-in/opt-out) with timestamp — campaigns only reach explicit opt-ins. */
  public setMarketingConsent(customerId: string, optIn: boolean): void {
    const actor = this.require('restaurant.manage'); void actor;
    if (!this.customers.getCustomerById(customerId)) throw new Error('العميل غير موجود.');
    this.db.run(`UPDATE customers SET marketing_opt_in = ?, marketing_opt_in_at = CURRENT_TIMESTAMP WHERE id = ?`, [optIn ? 1 : 0, customerId]);
  }

  /** Log a marketing campaign message to opted-in customers only; returns sent/skipped counts. */
  public logCampaign(customerIds: string[], channel: ContactChannel, subject: string, message: string): { sent: number; skippedNoConsent: number } {
    const actor = this.require('restaurant.manage');
    let sent = 0; let skippedNoConsent = 0;
    for (const cid of customerIds) {
      const c = this.db.query<{ opt: number | null }>(`SELECT marketing_opt_in AS opt FROM customers WHERE id = ?`, [cid])[0];
      if (!c || c.opt !== 1) { skippedNoConsent++; continue; }
      this.db.run(`INSERT INTO restaurant_customer_contacts (id, customer_id, channel, subject, message, created_by) VALUES (?, ?, ?, ?, ?, ?)`, [id('rcc'), cid, channel, subject.trim() || null, message.trim() || null, actor.id]);
      sent++;
    }
    return { sent, skippedNoConsent };
  }

  /** Segment counts + at-risk customers for marketing follow-up. */
  public getSegmentSummary(): { segments: Record<string, number>; atRisk: Array<{ id: string; name: string; segment: string; daysSinceLastOrder: number | null; totalSpent: number }> } {
    this.require('restaurant.view');
    const rows = this.getCustomers();
    const segments: Record<string, number> = {};
    for (const r of rows) segments[r.segment] = (segments[r.segment] ?? 0) + 1;
    return {
      segments,
      atRisk: rows.filter((r) => r.churnRisk === 'HIGH').map((r) => ({ id: r.id, name: r.name, segment: r.segment, daysSinceLastOrder: r.daysSinceLastOrder, totalSpent: r.totalSpent })),
    };
  }

  // ── Loyalty program: rewards & tiers ────────────────────────────────────

  public getRewards(): LoyaltyReward[] {
    this.require('restaurant.view');
    return this.db.query<any>(
      `SELECT id, name, description, points_cost AS pointsCost, is_active AS active FROM restaurant_loyalty_rewards ORDER BY points_cost`
    ).map((r: any) => ({ id: r.id, name: r.name, description: r.description, pointsCost: r.pointsCost, isActive: r.active === 1 }));
  }

  public saveReward(input: { id?: string; name: string; description?: string; pointsCost: number }): void {
    this.require('restaurant.loyalty.manage');
    if (!input.name.trim()) throw new Error('اسم المكافأة مطلوب.');
    if (!Number.isInteger(input.pointsCost) || input.pointsCost <= 0) throw new Error('تكلفة النقاط يجب أن تكون رقماً صحيحاً موجباً.');
    if (input.id) {
      this.db.run(`UPDATE restaurant_loyalty_rewards SET name = ?, description = ?, points_cost = ? WHERE id = ?`,
        [input.name.trim(), input.description?.trim() || null, input.pointsCost, input.id]);
    } else {
      this.db.run(`INSERT INTO restaurant_loyalty_rewards (id, name, description, points_cost) VALUES (?, ?, ?, ?)`,
        [id('rlw'), input.name.trim(), input.description?.trim() || null, input.pointsCost]);
    }
  }

  public setRewardActive(rewardId: string, active: boolean): void {
    this.require('restaurant.loyalty.manage');
    this.db.run(`UPDATE restaurant_loyalty_rewards SET is_active = ? WHERE id = ?`, [active ? 1 : 0, rewardId]);
  }

  public getTiers(): LoyaltyTier[] {
    this.require('restaurant.view');
    return this.db.query<any>(
      `SELECT id, name, min_points AS minPoints, earn_multiplier AS earnMultiplier, is_active AS active FROM restaurant_loyalty_tiers ORDER BY min_points`
    ).map((r: any) => ({ id: r.id, name: r.name, minPoints: r.minPoints, earnMultiplier: r.earnMultiplier, isActive: r.active === 1 }));
  }

  public saveTier(input: { id?: string; name: string; minPoints: number; earnMultiplier: number }): void {
    this.require('restaurant.loyalty.manage');
    if (!input.name.trim()) throw new Error('اسم المستوى مطلوب.');
    if (!Number.isInteger(input.minPoints) || input.minPoints < 0) throw new Error('الحد الأدنى للنقاط غير صالح.');
    if (!(input.earnMultiplier > 0)) throw new Error('معامل الكسب يجب أن يكون أكبر من صفر.');
    if (input.id) {
      this.db.run(`UPDATE restaurant_loyalty_tiers SET name = ?, min_points = ?, earn_multiplier = ? WHERE id = ?`,
        [input.name.trim(), input.minPoints, input.earnMultiplier, input.id]);
    } else {
      this.db.run(`INSERT INTO restaurant_loyalty_tiers (id, name, min_points, earn_multiplier) VALUES (?, ?, ?, ?)`,
        [id('rlt2'), input.name.trim(), input.minPoints, input.earnMultiplier]);
    }
  }

  public setTierActive(tierId: string, active: boolean): void {
    this.require('restaurant.loyalty.manage');
    this.db.run(`UPDATE restaurant_loyalty_tiers SET is_active = ? WHERE id = ?`, [active ? 1 : 0, tierId]);
  }
}
