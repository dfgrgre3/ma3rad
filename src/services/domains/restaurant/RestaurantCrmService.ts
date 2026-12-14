import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { CustomerService } from '../customers/CustomerService';
import type { Customer } from '../../../types';

const major = (v: number | null | undefined) => Number(v || 0) / 100;
const id = (p: string) => `${p}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

export type ContactChannel = 'CALL' | 'WHATSAPP' | 'SMS' | 'EMAIL' | 'VISIT';

export interface CrmCustomerRow {
  id: string; name: string; phone: string; email: string;
  ordersCount: number; totalSpent: number; avgInvoice: number;
  loyaltyPoints: number; lastOrderAt: string | null; isActive: boolean;
}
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

  public getCustomers(search?: string, includeInactive = false): CrmCustomerRow[] {
    this.require('restaurant.view');
    const term = search?.trim();
    const params: unknown[] = [];
    let where = includeInactive ? '1=1' : 'COALESCE(c.is_active, 1) = 1';
    if (term) { where += ' AND (c.name LIKE ? OR c.phone LIKE ? OR c.email LIKE ?)'; params.push(`%${term}%`, `%${term}%`, `%${term}%`); }
    const rows = this.db.query<any>(
      `SELECT c.id, c.name, c.phone, c.email, COALESCE(c.is_active, 1) AS active,
              COUNT(o.id) AS ordersCount,
              COALESCE(SUM(${ORDER_TOTAL_SQL}), 0) AS totalMinor,
              MAX(o.created_at) AS lastOrderAt,
              COALESCE((SELECT a.points_balance FROM restaurant_loyalty_accounts a WHERE a.customer_id = c.id LIMIT 1), 0) AS points
       FROM customers c
       LEFT JOIN restaurant_orders o ON o.customer_id = c.id AND o.status = 'BILLED'
       WHERE ${where}
         AND (o.id IS NOT NULL
              OR EXISTS (SELECT 1 FROM restaurant_loyalty_accounts a2 WHERE a2.customer_id = c.id)
              OR EXISTS (SELECT 1 FROM restaurant_orders o2 WHERE o2.customer_id = c.id))
       GROUP BY c.id ORDER BY totalMinor DESC, c.name LIMIT 500`,
      params
    );
    return rows.map((r: any): CrmCustomerRow => {
      const total = major(r.totalMinor);
      return {
        id: r.id, name: r.name, phone: r.phone ?? '', email: r.email ?? '',
        ordersCount: r.ordersCount, totalSpent: total,
        avgInvoice: r.ordersCount ? total / r.ordersCount : 0,
        loyaltyPoints: r.points, lastOrderAt: r.lastOrderAt, isActive: r.active === 1,
      };
    });
  }

  public getCustomerDetail(customerId: string): CrmCustomerDetail {
    this.require('restaurant.view');
    const customer = this.customers.getCustomerById(customerId);
    if (!customer) throw new Error('العميل غير موجود.');
    const orders = this.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, o.service_mode AS serviceMode, o.status, o.created_at AS createdAt,
              ${ORDER_TOTAL_SQL} AS totalMinor
       FROM restaurant_orders o WHERE o.customer_id = ? ORDER BY o.created_at DESC LIMIT 100`, [customerId]
    ).map((r: any): CrmOrderRow => ({ id: r.id, orderNumber: r.orderNumber, serviceMode: r.serviceMode, status: r.status, createdAt: r.createdAt, total: major(r.totalMinor) }));
    const invoices = this.db.query<any>(
      `SELECT s.id, s.invoice_number AS invoiceNumber, s.date, s.total_amount AS totalMinor, s.payment_status AS paymentStatus
       FROM sales_invoices s WHERE s.customer_id = ? AND s.restaurant_order_id IS NOT NULL
       ORDER BY s.date DESC LIMIT 100`, [customerId]
    ).map((r: any): CrmInvoiceRow => ({ id: r.id, invoiceNumber: r.invoiceNumber, date: r.date, paymentStatus: r.paymentStatus, total: major(r.totalMinor) }));
    const favorites = this.db.query<CrmFavoriteRow>(
      `SELECT p.name AS name, SUM(i.quantity) AS quantity
       FROM restaurant_order_items i
       JOIN restaurant_orders o ON o.id = i.order_id
       JOIN products p ON p.id = i.product_id
       WHERE o.customer_id = ? AND o.status = 'BILLED' AND i.kitchen_status <> 'VOID'
       GROUP BY p.id ORDER BY quantity DESC LIMIT 8`, [customerId]
    );
    const contacts = this.db.query<CrmContactRow>(
      `SELECT id, channel, subject, message, created_at AS createdAt
       FROM restaurant_customer_contacts WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100`, [customerId]
    );
    const acc = this.db.query<{ id: string; points: number }>(
      `SELECT id, points_balance AS points FROM restaurant_loyalty_accounts WHERE customer_id = ? LIMIT 1`, [customerId]
    )[0];
    const profileRow = this.db.query<{ allergies: string | null; foodPreferences: string | null }>(
      `SELECT allergies, food_preferences AS foodPreferences FROM restaurant_customer_profiles WHERE customer_id = ?`, [customerId]
    )[0];
    const couponUses = this.db.query<any>(
      `SELECT cp.code AS code, r.discount_minor AS discountMinor, r.order_id AS orderId, r.created_at AS createdAt
       FROM restaurant_coupon_redemptions r JOIN restaurant_coupons cp ON cp.id = r.coupon_id
       WHERE r.customer_id = ? ORDER BY r.created_at DESC LIMIT 100`, [customerId]
    ).map((r: any): CrmCouponUseRow => ({ code: r.code, discount: major(r.discountMinor), orderId: r.orderId ?? null, createdAt: r.createdAt }));
    const feedback = this.db.query<any>(
      `SELECT id, rating, comment, is_complaint AS isComplaint, COALESCE(status, 'OPEN') AS status, response,
              food_rating AS foodRating, service_rating AS serviceRating, speed_rating AS speedRating,
              cleanliness_rating AS cleanlinessRating, created_at AS createdAt
       FROM restaurant_feedback WHERE customer_id = ? ORDER BY created_at DESC LIMIT 100`, [customerId]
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
    this.require('restaurant.manage');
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
    return created;
  }

  public async updateCustomer(customerId: string, input: { name: string; phone: string; email?: string; address?: string; city?: string; notes?: string }): Promise<Customer> {
    this.require('restaurant.manage');
    if (!input.name.trim()) throw new Error('اسم العميل مطلوب.');
    if (!input.phone.trim()) throw new Error('رقم الهاتف مطلوب.');
    return await this.customers.updateCustomer(customerId, {
      name: input.name.trim(), phone: input.phone.trim(), email: input.email?.trim() || undefined,
      address: input.address?.trim() || undefined, city: input.city?.trim() || undefined, notes: input.notes?.trim() || undefined,
    });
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
  }

  public logContact(customerId: string, channel: ContactChannel, subject: string, message: string): void {
    const actor = this.require('restaurant.manage');
    if (!subject.trim() && !message.trim()) throw new Error('أدخل موضوع أو نص الرسالة.');
    this.db.run(
      `INSERT INTO restaurant_customer_contacts (id, customer_id, channel, subject, message, created_by) VALUES (?, ?, ?, ?, ?, ?)`,
      [id('rcc'), customerId, channel, subject.trim() || null, message.trim() || null, actor.id]
    );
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
