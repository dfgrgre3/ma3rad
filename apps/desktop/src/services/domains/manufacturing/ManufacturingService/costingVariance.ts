import { ManufacturingContext } from './context';
import { BomsModule } from './boms';
import { ProductionOrdersModule } from './productionOrders';
import { EnergyModule } from './energy';
import { CostingModule } from './costing';
import { v4 as uuidv4 } from 'uuid';

const round2 = (value: number) => Math.round(value * 100) / 100;
const num = (value: unknown) => Number(value) || 0;

export interface OrderVarianceDecomposition {
  orderId: string;
  orderNumber: string;
  productId: string;
  productName: string;
  quantity: number;
  actualCost: number;
  standardCost: number;
  totalVariance: number;
  materialPriceVariance: number;
  materialUsageVariance: number;
  laborRateVariance: number;
  laborEfficiencyVariance: number;
  overheadSpendingVariance: number;
  overheadEfficiencyVariance: number;
  energyVariance: number;
  /** Frozen-vs-current standard basis difference (0 when no frozen standard). */
  standardBasisAdjustment: number;
  /** Sum of all components — equals totalVariance after rounding. */
  decomposedTotal: number;
  /** Scrap cost shown separately (already inside actual cost, not an extra variance). */
  scrapQty: number;
  scrapCost: number;
  frozenVersion: number | null;
  /** Actual unit cost vs frozen standard unit cost. */
  frozenUnitCost: number | null;
  actualUnitCost: number;
  frozenUnitVariance: number | null;
}

export interface StandardCostLine {
  lineType: 'MATERIAL' | 'OPERATION';
  level: number;
  productId: string | null;
  workCenterId: string | null;
  name: string;
  qtyPerUnit: number;
  unitCost: number;
  cost: number;
  scrapAllowanceCost: number;
}

export interface StandardCostSnapshot {
  id: string;
  productId: string;
  productName: string;
  bomId: string | null;
  version: number;
  status: 'FROZEN' | 'SUPERSEDED';
  materialCost: number;
  laborCost: number;
  overheadCost: number;
  scrapAllowanceCost: number;
  totalCost: number;
  frozenAt: string | null;
  frozenBy: string | null;
  lines?: StandardCostLine[];
}

let schemaReady = false;

/**
 * Variance decomposition, multi-level standard-cost rollup and frozen
 * standard snapshots. Kept separate from costing.ts so scheduling code there
 * is untouched. Snapshot tables are created on first use (IF NOT EXISTS).
 */
export class CostingVarianceModule {
  private readonly ctx: ManufacturingContext;
  private readonly costing: CostingModule;

  constructor(ctx: ManufacturingContext = new ManufacturingContext()) {
    this.ctx = ctx;
    const boms = new BomsModule(ctx);
    const orders = new ProductionOrdersModule(ctx, boms);
    this.costing = new CostingModule(ctx, orders, new EnergyModule(ctx));
  }

  private ensureSchema(): void {
    if (schemaReady) return;
    this.ctx.db.run(`CREATE TABLE IF NOT EXISTS manufacturing_standard_costs (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      bom_id TEXT,
      version INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'FROZEN',
      material_cost REAL NOT NULL DEFAULT 0,
      labor_cost REAL NOT NULL DEFAULT 0,
      overhead_cost REAL NOT NULL DEFAULT 0,
      scrap_allowance_cost REAL NOT NULL DEFAULT 0,
      total_cost REAL NOT NULL DEFAULT 0,
      frozen_by TEXT,
      frozen_at TEXT DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(product_id, version)
    )`);
    this.ctx.db.run(`CREATE TABLE IF NOT EXISTS manufacturing_standard_cost_lines (
      id TEXT PRIMARY KEY,
      standard_cost_id TEXT NOT NULL,
      line_type TEXT NOT NULL,
      level INTEGER NOT NULL DEFAULT 1,
      product_id TEXT,
      work_center_id TEXT,
      name TEXT,
      qty_per_unit REAL NOT NULL DEFAULT 0,
      unit_cost REAL NOT NULL DEFAULT 0,
      overhead_unit_cost REAL NOT NULL DEFAULT 0,
      cost REAL NOT NULL DEFAULT 0,
      scrap_allowance_cost REAL NOT NULL DEFAULT 0,
      FOREIGN KEY (standard_cost_id) REFERENCES manufacturing_standard_costs(id) ON DELETE CASCADE
    )`);
    this.ctx.db.run('CREATE INDEX IF NOT EXISTS idx_mfg_std_cost_product ON manufacturing_standard_costs(product_id, version)');
    this.ctx.db.run('CREATE INDEX IF NOT EXISTS idx_mfg_std_cost_lines ON manufacturing_standard_cost_lines(standard_cost_id)');
    schemaReady = true;
  }

  private readPerm() {
    return this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
  }

  // ── Standard cost rollup ────────────────────────────────────────────────

  /** Multi-level rollup of BOM materials (incl. waste allowance) + routing, per 1 unit. No write. */
  public rollupStandardCost(productId: string): Omit<StandardCostSnapshot, 'id' | 'version' | 'status' | 'frozenAt' | 'frozenBy'> & { lines: StandardCostLine[] } {
    this.readPerm();
    return this.computeRollup(productId);
  }

  private activeBom(productId: string): { id: string; name: string } | undefined {
    return this.ctx.db.query<{ id: string; name: string }>(
      `SELECT id, name FROM bills_of_materials
       WHERE product_id = ? AND status = 'ACTIVE'
       ORDER BY updated_at DESC, created_at DESC LIMIT 1`,
      [productId]
    )[0];
  }

  private computeRollup(productId: string) {
    const product = this.ctx.db.query<{ name: string }>('SELECT name FROM products WHERE id = ?', [productId])[0];
    if (!product) throw new Error('المنتج غير موجود.');
    const rootBom = this.activeBom(productId);
    if (!rootBom) throw new Error('لا توجد قائمة مواد (BOM) فعّالة لهذا المنتج.');
    const lines: StandardCostLine[] = [];

    const explode = (bomId: string, multiplier: number, level: number, trail: Set<string>) => {
      if (level > 10) throw new Error('عمق BOM يتجاوز الحد المسموح (احتمال دورة).');
      const items = this.ctx.db.query<any>(
        `SELECT i.component_product_id AS productId, i.quantity, COALESCE(i.waste_percent, 0) AS wastePercent,
                p.name AS name, p.cost_price AS costPrice
         FROM bom_items i LEFT JOIN products p ON p.id = i.component_product_id
         WHERE i.bom_id = ?`,
        [bomId]
      );
      for (const item of items) {
        const waste = num(item.wastePercent) / 100;
        const baseQty = num(item.quantity) * multiplier;
        const grossQty = baseQty * (1 + waste);
        const sub = !trail.has(item.productId) ? this.activeBom(item.productId) : undefined;
        if (sub) {
          // Intermediate: its cost is the sum of its own components/routing.
          const next = new Set(trail); next.add(item.productId);
          explode(sub.id, grossQty, level + 1, next);
          routing(sub.id, grossQty, level + 1);
        } else {
          const unit = num(item.costPrice) / 100;
          lines.push({
            lineType: 'MATERIAL', level, productId: item.productId, workCenterId: null,
            name: item.name || item.productId, qtyPerUnit: Math.round(grossQty * 1e6) / 1e6,
            unitCost: unit, cost: round2(grossQty * unit),
            scrapAllowanceCost: round2((grossQty - baseQty) * unit),
          });
        }
      }
    };
    const routing = (bomId: string, multiplier: number, level: number) => {
      const ops = this.ctx.db.query<any>(
        `SELECT o.work_center_id AS wcId, o.minutes_per_unit AS minutes, w.name AS name,
                w.cost_per_hour AS rate, w.overhead_per_hour AS oh
         FROM bom_operations o LEFT JOIN work_centers w ON w.id = o.work_center_id
         WHERE o.bom_id = ? ORDER BY o.sequence`,
        [bomId]
      );
      for (const op of ops) {
        const hours = num(op.minutes) * multiplier / 60;
        const rate = num(op.rate) / 100;
        const oh = num(op.oh) / 100;
        lines.push({
          lineType: 'OPERATION', level, productId: null, workCenterId: op.wcId,
          name: op.name || op.wcId, qtyPerUnit: Math.round(hours * 1e6) / 1e6,
          unitCost: rate, cost: round2(hours * rate), scrapAllowanceCost: round2(hours * oh),
        });
      }
    };
    explode(rootBom.id, 1, 1, new Set([productId]));
    routing(rootBom.id, 1, 1);

    const materialCost = round2(lines.filter((l) => l.lineType === 'MATERIAL').reduce((s, l) => s + l.cost, 0));
    const laborCost = round2(lines.filter((l) => l.lineType === 'OPERATION').reduce((s, l) => s + l.cost, 0));
    // For OPERATION lines scrapAllowanceCost temporarily carries overhead; split out.
    const overheadCost = round2(lines.filter((l) => l.lineType === 'OPERATION').reduce((s, l) => s + l.scrapAllowanceCost, 0));
    const scrapAllowanceCost = round2(lines.filter((l) => l.lineType === 'MATERIAL').reduce((s, l) => s + l.scrapAllowanceCost, 0));
    return {
      productId, productName: product.name, bomId: rootBom.id,
      materialCost, laborCost, overheadCost, scrapAllowanceCost,
      totalCost: round2(materialCost + laborCost + overheadCost),
      lines,
    };
  }

  /** Roll up and persist a new frozen version; the previous one becomes SUPERSEDED. */
  public freezeStandardCost(productId: string): StandardCostSnapshot {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.boms.manage']);
    this.ensureSchema();
    const roll = this.computeRollup(productId);
    const last = this.ctx.db.query<{ v: number }>(
      'SELECT COALESCE(MAX(version), 0) AS v FROM manufacturing_standard_costs WHERE product_id = ?', [productId]
    )[0];
    const version = num(last?.v) + 1;
    const id = `std_${uuidv4().substring(0, 12)}`;
    this.ctx.db.run(`UPDATE manufacturing_standard_costs SET status = 'SUPERSEDED' WHERE product_id = ? AND status = 'FROZEN'`, [productId]);
    this.ctx.db.run(
      `INSERT INTO manufacturing_standard_costs
        (id, product_id, bom_id, version, status, material_cost, labor_cost, overhead_cost, scrap_allowance_cost, total_cost, frozen_by)
       VALUES (?, ?, ?, ?, 'FROZEN', ?, ?, ?, ?, ?, ?)`,
      [id, productId, roll.bomId, version, roll.materialCost, roll.laborCost, roll.overheadCost, roll.scrapAllowanceCost, roll.totalCost, actor.id]
    );
    for (const l of roll.lines) {
      const isOp = l.lineType === 'OPERATION';
      this.ctx.db.run(
        `INSERT INTO manufacturing_standard_cost_lines
          (id, standard_cost_id, line_type, level, product_id, work_center_id, name, qty_per_unit, unit_cost, overhead_unit_cost, cost, scrap_allowance_cost)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [`stl_${uuidv4().substring(0, 12)}`, id, l.lineType, l.level, l.productId, l.workCenterId, l.name,
          l.qtyPerUnit, l.unitCost,
          // operation overhead rate/hour = overhead cost / hours
          isOp && l.qtyPerUnit > 0 ? l.scrapAllowanceCost / l.qtyPerUnit : 0,
          l.cost, isOp ? 0 : l.scrapAllowanceCost]
      );
    }
    this.ctx.audit('تجميد التكلفة المعيارية', id, { productId, version, totalCost: roll.totalCost });
    return this.getFrozenStandard(productId)!;
  }

  public getFrozenStandard(productId: string, withLines = false): StandardCostSnapshot | null {
    this.readPerm();
    this.ensureSchema();
    const row = this.ctx.db.query<any>(
      `SELECT s.id, s.product_id AS productId, p.name AS productName, s.bom_id AS bomId, s.version, s.status,
              s.material_cost AS materialCost, s.labor_cost AS laborCost, s.overhead_cost AS overheadCost,
              s.scrap_allowance_cost AS scrapAllowanceCost, s.total_cost AS totalCost,
              s.frozen_at AS frozenAt, s.frozen_by AS frozenBy
       FROM manufacturing_standard_costs s LEFT JOIN products p ON p.id = s.product_id
       WHERE s.product_id = ? AND s.status = 'FROZEN' ORDER BY s.version DESC LIMIT 1`,
      [productId]
    )[0];
    if (!row) return null;
    if (withLines) {
      row.lines = this.ctx.db.query<StandardCostLine>(
        `SELECT line_type AS lineType, level, product_id AS productId, work_center_id AS workCenterId, name,
                qty_per_unit AS qtyPerUnit, unit_cost AS unitCost, cost, scrap_allowance_cost AS scrapAllowanceCost
         FROM manufacturing_standard_cost_lines WHERE standard_cost_id = ?`,
        [row.id]
      );
    }
    return row as StandardCostSnapshot;
  }

  /** All frozen versions (latest first) for the history table. */
  public listStandardCosts(): StandardCostSnapshot[] {
    this.readPerm();
    this.ensureSchema();
    return this.ctx.db.query<StandardCostSnapshot>(
      `SELECT s.id, s.product_id AS productId, p.name AS productName, s.bom_id AS bomId, s.version, s.status,
              s.material_cost AS materialCost, s.labor_cost AS laborCost, s.overhead_cost AS overheadCost,
              s.scrap_allowance_cost AS scrapAllowanceCost, s.total_cost AS totalCost,
              s.frozen_at AS frozenAt, s.frozen_by AS frozenBy
       FROM manufacturing_standard_costs s LEFT JOIN products p ON p.id = s.product_id
       ORDER BY s.frozen_at DESC, s.version DESC LIMIT 200`
    );
  }

  // ── Variance decomposition ──────────────────────────────────────────────

  public getVarianceDecomposition(siteId?: string): OrderVarianceDecomposition[] {
    this.readPerm();
    this.ensureSchema();
    const report = this.costing.getProductionCostReport(siteId);
    return report.orders.map((cost) => this.decompose(cost));
  }

  private decompose(cost: any): OrderVarianceDecomposition {
    const frozen = this.getFrozenStandard(cost.productId, true);
    const frozenMat = new Map<string, number>();
    const frozenOp = new Map<string, { rate: number; oh: number }>();
    for (const l of frozen?.lines ?? []) {
      if (l.lineType === 'MATERIAL' && l.productId && l.level === 1) frozenMat.set(l.productId, l.unitCost);
      if (l.lineType === 'OPERATION' && l.workCenterId) {
        frozenOp.set(l.workCenterId, { rate: l.unitCost, oh: 0 });
      }
    }
    // Operation overhead rate is stored in overhead_unit_cost; reload it.
    if (frozen) {
      const ohRows = this.ctx.db.query<{ wc: string; oh: number }>(
        `SELECT work_center_id AS wc, overhead_unit_cost AS oh FROM manufacturing_standard_cost_lines
         WHERE standard_cost_id = ? AND line_type = 'OPERATION'`, [frozen.id]
      );
      for (const r of ohRows) {
        const cur = frozenOp.get(r.wc);
        if (cur) cur.oh = num(r.oh);
      }
    }

    // Material: per component actual cost (issued transactions) vs planned.
    const txRows = this.ctx.db.query<{ productId: string; cost: number }>(
      `SELECT product_id AS productId,
              COALESCE(SUM(CASE WHEN type = 'ADJUSTMENT_SUB' THEN total_cost ELSE -total_cost END), 0) / 100.0 AS cost
       FROM inventory_transactions
       WHERE reference_id = ? AND ((reference_type = 'PRODUCTION_ORDER' AND type = 'ADJUSTMENT_SUB')
         OR reference_type = 'PRODUCTION_MATERIAL_RETURN')
       GROUP BY product_id`, [cost.orderId]
    );
    const txCost = new Map(txRows.map((r) => [r.productId, num(r.cost)]));
    const txTotal = [...txCost.values()].reduce((s, v) => s + v, 0);
    const mats = this.ctx.db.query<any>(
      `SELECT m.product_id AS productId, m.planned_qty AS plannedQty, m.consumed_qty AS consumedQty, pr.cost_price AS costPrice
       FROM production_order_materials m JOIN products pr ON pr.id = m.product_id WHERE m.order_id = ?`,
      [cost.orderId]
    );
    let priceVar = 0, usageVar = 0, componentActual = 0;
    for (const m of mats) {
      const cur = num(m.costPrice) / 100;
      const std = frozenMat.get(m.productId) ?? cur;
      const actualQty = num(m.consumedQty);
      const actual = txTotal > 0 ? (txCost.get(m.productId) ?? 0) : actualQty * cur;
      componentActual += actual;
      priceVar += actual - actualQty * std;
      usageVar += (actualQty - num(m.plannedQty)) * std;
    }
    priceVar += num(cost.materialCost) - componentActual; // unmatched residual → price

    // Labor & overhead (machine-hour absorption by work center rates).
    const ops = this.ctx.db.query<any>(
      `SELECT op.work_center_id AS wcId, op.actual_minutes AS actualMinutes, op.planned_minutes AS plannedMinutes,
              wc.cost_per_hour AS rate, wc.overhead_per_hour AS oh
       FROM production_order_operations op JOIN work_centers wc ON wc.id = op.work_center_id
       WHERE op.order_id = ?`, [cost.orderId]
    );
    let laborRate = 0, laborEff = 0, ohRate = 0, ohEff = 0;
    for (const op of ops) {
      const aH = num(op.actualMinutes) / 60, pH = num(op.plannedMinutes) / 60;
      const curRate = num(op.rate) / 100, curOh = num(op.oh) / 100;
      const f = frozenOp.get(op.wcId);
      const sRate = f ? f.rate : curRate, sOh = f ? f.oh : curOh;
      laborRate += (curRate - sRate) * aH; laborEff += (aH - pH) * sRate;
      ohRate += (curOh - sOh) * aH; ohEff += (aH - pH) * sOh;
    }

    const energy = num(cost.energyCost);
    const total = num(cost.costVariance);
    const parts = [priceVar, usageVar, laborRate, laborEff, ohRate, ohEff, energy].map(round2);
    const basis = round2(total - parts.reduce((s, v) => s + v, 0));

    const scrap = this.ctx.db.query<{ qty: number }>(
      `SELECT COALESCE(SUM(disposition_qty), 0) AS qty FROM manufacturing_quality_checks
       WHERE production_order_id = ? AND disposition = 'SCRAP'`, [cost.orderId]
    )[0];
    const scrapQty = num(scrap?.qty);
    const quantity = num(cost.quantity);
    const unitCost = quantity > 0 ? num(cost.totalCost) / quantity : 0;
    const frozenUnit = frozen ? frozen.totalCost : null;
    return {
      orderId: cost.orderId, orderNumber: cost.orderNumber, productId: cost.productId, productName: cost.productName,
      quantity, actualCost: round2(num(cost.totalCost)), standardCost: round2(num(cost.standardCost)), totalVariance: round2(total),
      materialPriceVariance: parts[0], materialUsageVariance: parts[1],
      laborRateVariance: parts[2], laborEfficiencyVariance: parts[3],
      overheadSpendingVariance: parts[4], overheadEfficiencyVariance: parts[5],
      energyVariance: parts[6], standardBasisAdjustment: basis,
      decomposedTotal: round2(parts.reduce((s, v) => s + v, 0) + basis),
      scrapQty, scrapCost: round2(scrapQty * unitCost),
      frozenVersion: frozen?.version ?? null,
      frozenUnitCost: frozenUnit == null ? null : round2(frozenUnit),
      actualUnitCost: round2(unitCost),
      frozenUnitVariance: frozenUnit == null ? null : round2(unitCost - frozenUnit),
    };
  }
}
