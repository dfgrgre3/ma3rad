import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { ProcurementService } from '../procurement/ProcurementService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';

export interface SupplierContractPrice { productId: string; productName: string; unitPrice: number }
export interface SupplierContract {
  id: string; supplierId: string; supplierName: string; title: string;
  startsAt: string | null; endsAt: string; paymentTerms: string | null; notes: string | null;
  status: 'ACTIVE' | 'CANCELLED'; daysLeft: number;
  state: 'EXPIRED' | 'EXPIRING_SOON' | 'EXPIRING' | 'ACTIVE' | 'CANCELLED';
  prices: SupplierContractPrice[];
}
export interface QuoteVsContractRow {
  productId: string; productName: string; supplierId: string; supplierName: string;
  quotedPrice: number; contractPrice: number | null; variancePct: number | null;
  verdict: 'BELOW_CONTRACT' | 'AT_CONTRACT' | 'ABOVE_CONTRACT' | 'NO_CONTRACT';
}

const round2 = (v: number) => Math.round(v * 100) / 100;

/**
 * Supplier price contracts: agreed unit prices per product with an expiry date,
 * expiry alerts, and a check of RFQ quotations against contract prices.
 * Contracts are company-wide (not branch scoped).
 */
export class RestaurantSupplierContractService {
  private db = DatabaseManager.getInstance();
  private audit = new RestaurantAuditIntegrityService();

  private require(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public getSuppliers(): { id: string; name: string }[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, name FROM suppliers ORDER BY name`);
  }

  public getProducts(): { id: string; name: string }[] {
    this.require('suppliers.view');
    return this.db.query<any>(`SELECT id, name FROM products WHERE is_active = 1 ORDER BY name LIMIT 2000`);
  }

  public getContracts(): SupplierContract[] {
    this.require('suppliers.view');
    const rows = this.db.query<any>(
      `SELECT c.id, c.supplier_id AS supplierId, COALESCE(s.name, c.supplier_id) AS supplierName, c.title,
              c.starts_at AS startsAt, c.ends_at AS endsAt, c.payment_terms AS paymentTerms, c.notes, c.status,
              CAST(julianday(c.ends_at) - julianday(date('now')) AS INTEGER) AS daysLeft
         FROM restaurant_supplier_contracts c LEFT JOIN suppliers s ON s.id = c.supplier_id
        ORDER BY c.status, c.ends_at`
    );
    return rows.map((r): SupplierContract => ({
      ...r,
      state: r.status === 'CANCELLED' ? 'CANCELLED' : r.daysLeft < 0 ? 'EXPIRED' : r.daysLeft <= 7 ? 'EXPIRING_SOON' : r.daysLeft <= 30 ? 'EXPIRING' : 'ACTIVE',
      prices: this.db.query<any>(
        `SELECT cp.product_id AS productId, COALESCE(p.name, cp.product_id) AS productName, cp.unit_price_minor / 100.0 AS unitPrice
           FROM restaurant_supplier_contract_prices cp LEFT JOIN products p ON p.id = cp.product_id
          WHERE cp.contract_id = ? ORDER BY productName`, [r.id]),
    }));
  }

  /** Active contracts that are expired or end within `days` days. */
  public getExpiring(days = 30): SupplierContract[] {
    return this.getContracts().filter((c) => c.status === 'ACTIVE' && c.daysLeft <= days);
  }

  public saveContract(input: {
    id?: string; supplierId: string; title: string; startsAt?: string; endsAt: string;
    paymentTerms?: string; notes?: string; prices: { productId: string; unitPrice: number }[];
  }): string {
    const actor = this.require('purchases.update');
    if (!input.supplierId || !input.title.trim()) throw new Error('المورد وعنوان العقد مطلوبان.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.endsAt)) throw new Error('تاريخ انتهاء العقد مطلوب.');
    if (input.startsAt && input.startsAt > input.endsAt) throw new Error('تاريخ البداية بعد تاريخ الانتهاء.');
    if (!this.db.query(`SELECT id FROM suppliers WHERE id = ?`, [input.supplierId]).length) throw new Error('المورد غير موجود.');
    const seen = new Set<string>();
    for (const p of input.prices) {
      if (!Number.isFinite(p.unitPrice) || p.unitPrice < 0) throw new Error('سعر الصنف غير صالح.');
      if (seen.has(p.productId)) throw new Error('صنف مكرر في العقد.');
      seen.add(p.productId);
    }
    const id = input.id ?? `rsc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((tx: any) => {
      if (input.id) {
        tx.run(`UPDATE restaurant_supplier_contracts SET supplier_id=?, title=?, starts_at=?, ends_at=?, payment_terms=?, notes=?, updated_at=CURRENT_TIMESTAMP WHERE id=?`,
          [input.supplierId, input.title.trim(), input.startsAt || null, input.endsAt, input.paymentTerms || null, input.notes || null, id]);
        tx.run(`DELETE FROM restaurant_supplier_contract_prices WHERE contract_id = ?`, [id]);
      } else {
        tx.run(`INSERT INTO restaurant_supplier_contracts (id, supplier_id, title, starts_at, ends_at, payment_terms, notes, created_by) VALUES (?,?,?,?,?,?,?,?)`,
          [id, input.supplierId, input.title.trim(), input.startsAt || null, input.endsAt, input.paymentTerms || null, input.notes || null, actor.id]);
      }
      for (const p of input.prices) {
        tx.run(`INSERT INTO restaurant_supplier_contract_prices (id, contract_id, product_id, unit_price_minor) VALUES (?,?,?,ROUND(?*100))`,
          [uuidv4(), id, p.productId, p.unitPrice]);
      }
    });
    this.audit.record({ actor, action: input.id ? 'تعديل عقد مورد' : 'إنشاء عقد مورد', recordId: id,
      newValues: { supplierId: input.supplierId, endsAt: input.endsAt, items: input.prices.length } as unknown as object });
    return id;
  }

  public cancelContract(id: string): void {
    const actor = this.require('purchases.update');
    this.db.run(`UPDATE restaurant_supplier_contracts SET status='CANCELLED', updated_at=CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    this.audit.record({ actor, action: 'إلغاء عقد مورد', recordId: id });
  }

  /** Compares each quotation line of an RFQ with the quoting supplier's active contract price. */
  public compareRfqWithContracts(rfqId: string): QuoteVsContractRow[] {
    this.require('suppliers.view');
    const rfq = new ProcurementService().getRfqById(rfqId);
    if (!rfq) throw new Error('طلب عروض الأسعار غير موجود.');
    const names = new Map<string, string>();
    for (const p of this.db.query<any>(`SELECT id, name FROM products`)) names.set(p.id, p.name);
    const rows: QuoteVsContractRow[] = [];
    for (const q of rfq.quotations ?? []) {
      for (const it of q.items ?? []) {
        const c = this.db.query<any>(
          `SELECT cp.unit_price_minor / 100.0 AS price
             FROM restaurant_supplier_contract_prices cp
             JOIN restaurant_supplier_contracts c ON c.id = cp.contract_id
            WHERE c.supplier_id = ? AND cp.product_id = ? AND c.status = 'ACTIVE' AND c.ends_at >= date('now')
              AND (c.starts_at IS NULL OR c.starts_at <= date('now'))
            ORDER BY c.ends_at DESC LIMIT 1`, [q.supplierId, it.productId])[0];
        const contractPrice = c ? Number(c.price) : null;
        const quoted = Number(it.unitCost);
        const variancePct = contractPrice && contractPrice > 0 ? round2(((quoted - contractPrice) / contractPrice) * 100) : null;
        rows.push({
          productId: it.productId, productName: names.get(it.productId) ?? it.productId,
          supplierId: q.supplierId, supplierName: q.supplierName || q.supplierId,
          quotedPrice: round2(quoted), contractPrice, variancePct,
          verdict: contractPrice === null ? 'NO_CONTRACT' : quoted > contractPrice + 0.0001 ? 'ABOVE_CONTRACT' : quoted < contractPrice - 0.0001 ? 'BELOW_CONTRACT' : 'AT_CONTRACT',
        });
      }
    }
    return rows.sort((a, b) => (b.variancePct ?? -Infinity) - (a.variancePct ?? -Infinity));
  }

  public getRfqs(): { id: string; rfqNumber: string; status: string }[] {
    this.require('suppliers.view');
    return new ProcurementService().getAllRfqs().map((r) => ({ id: r.id, rfqNumber: r.rfqNumber, status: r.status }));
  }
}
