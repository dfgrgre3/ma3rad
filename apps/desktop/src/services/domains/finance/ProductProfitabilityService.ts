import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';

export interface ProductProfitRow {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  revenue: number;
  cost: number;
  grossProfit: number;
  marginPercent: number | null;
}

export interface PriceMarginRow {
  productId: string;
  productName: string;
  sku: string;
  costPrice: number;
  sellingPrice: number;
  marginPercent: number | null;
}

export interface ProfitabilityReport {
  from: string;
  to: string;
  totals: { revenue: number; cost: number; grossProfit: number; marginPercent: number | null; quantity: number };
  products: ProductProfitRow[];
  /** Active products whose list price leaves a thin or negative margin. */
  thinMargins: PriceMarginRow[];
}

/**
 * Trade profitability (retail / showroom / services): realised margin per
 * product from posted sales lines, plus list-price margin alerts. The
 * production-cost view for factories lives in ManufacturingService.
 */
export class ProductProfitabilityService {
  private db = DatabaseManager.getInstance();

  public getReport(from: string, to: string, thinMarginThreshold = 10): ProfitabilityReport {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'finance.view');

    const products = this.db.query<any>(`
      SELECT p.id AS productId, p.name AS productName, p.sku AS sku,
             COALESCE(SUM(i.quantity_m2), 0) AS quantity,
             COALESCE(SUM(i.total_price), 0) / 100.0 AS revenue,
             COALESCE(SUM(i.total_cost), 0) / 100.0 AS cost
      FROM sales_invoice_items i
      JOIN sales_invoices si ON si.id = i.invoice_id
      JOIN products p ON p.id = i.product_id
      WHERE si.invoice_status <> 'VOID' AND si.date >= ? AND si.date <= ?
      GROUP BY p.id, p.name, p.sku
      ORDER BY revenue DESC
    `, [from, to]).map((r): ProductProfitRow => {
      const revenue = Number(r.revenue || 0);
      const cost = Number(r.cost || 0);
      return {
        productId: r.productId, productName: r.productName, sku: r.sku,
        quantity: Number(r.quantity || 0), revenue, cost,
        grossProfit: revenue - cost,
        marginPercent: revenue > 0 ? ((revenue - cost) / revenue) * 100 : null,
      };
    });

    const revenue = products.reduce((s, p) => s + p.revenue, 0);
    const cost = products.reduce((s, p) => s + p.cost, 0);

    const thinMargins = this.db.query<any>(`
      SELECT id AS productId, name AS productName, sku,
             cost_price / 100.0 AS costPrice, selling_price_m2 / 100.0 AS sellingPrice
      FROM products
      WHERE is_active = 1 AND selling_price_m2 > 0 AND cost_price > 0
        AND (selling_price_m2 - cost_price) * 100.0 / selling_price_m2 < ?
      ORDER BY (selling_price_m2 - cost_price) * 1.0 / selling_price_m2 ASC
      LIMIT 25
    `, [thinMarginThreshold]).map((r): PriceMarginRow => ({
      productId: r.productId, productName: r.productName, sku: r.sku,
      costPrice: Number(r.costPrice), sellingPrice: Number(r.sellingPrice),
      marginPercent: Number(r.sellingPrice) > 0 ? ((Number(r.sellingPrice) - Number(r.costPrice)) / Number(r.sellingPrice)) * 100 : null,
    }));

    return {
      from, to,
      totals: {
        revenue, cost, grossProfit: revenue - cost,
        marginPercent: revenue > 0 ? ((revenue - cost) / revenue) * 100 : null,
        quantity: products.reduce((s, p) => s + p.quantity, 0),
      },
      products,
      thinMargins,
    };
  }
}
