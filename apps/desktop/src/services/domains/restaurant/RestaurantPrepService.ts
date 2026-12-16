import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { ManufacturingService } from '../manufacturing/ManufacturingService';

export type PrepStatus = 'PLANNED' | 'IN_PROGRESS' | 'PAUSED' | 'COMPLETED' | 'CANCELLED';

export interface PrepItem {
  productId: string;
  name: string;
  unit: string | null;
  itemClass: string;
  bomId: string | null;
  bomName: string | null;
  components: Array<{ productId: string; name: string; quantity: number; unit: string | null; wastePercent: number; unitCost: number }>;
  /** Cost of one unit of the prep item from its active recipe (components × waste). */
  unitCost: number;
  onHand: number;
}

export interface PrepBatch {
  id: string;
  branchId: string;
  orderId: string;
  orderNumber: string | null;
  productId: string;
  productName: string;
  unit: string | null;
  batchNo: string;
  plannedQty: number;
  producedQty: number;
  wasteQty: number;
  wasteReason: string | null;
  preparedBy: string | null;
  planDate: string;
  shelfLifeHours: number | null;
  producedAt: string | null;
  expiresAt: string | null;
  storageLocation: string | null;
  status: PrepStatus;
  labelPrintedAt: string | null;
  notes: string | null;
  /** Raw materials of the underlying production order (planned vs actually consumed). */
  materials: Array<{ productId?: string; productName: string; plannedQty: number; consumedQty: number }>;
  /** Stock of the prepared product after production (all branch warehouses). */
  availableAfter: number | null;
  bomId: string | null;
  bomVersion: string | null;
  storageTempC: number | null;
  storageTempAt: string | null;
  holdStatus: 'AVAILABLE' | 'HELD' | 'RECALLED';
  recallReason: string | null;
  recallAt: string | null;
  recalledBy: string | null;
  isExpired: boolean;
  isBlocked: boolean;
  /** Actual loss = planned − produced (includes logged waste + completion shortfall). */
  actualLossQty: number;
  actualLossPct: number;
  /** Σ consumed × product cost ; unit cost = batchCost / produced. */
  batchCost: number;
  actualUnitCost: number | null;
  materialLots: PrepMaterialLot[];
}

export interface PrepMaterialLot {
  materialProductId: string;
  materialProductName: string | null;
  lotNumber: string | null;
  expiryLotId: string | null;
  productionDate: string | null;
  expiryDate: string | null;
  warehouseId: string | null;
  allocatedQty: number;
}

export interface PrepPlanInput {
  productId: string;
  quantity: number;
  planDate?: string;
  preparedBy?: string;
  shelfLifeHours?: number | null;
  storageLocation?: string;
  notes?: string;
}

export interface PrepRecipeInput {
  productId: string;
  name?: string;
  items: Array<{ componentProductId: string; quantity: number; unit?: string; wastePercent?: number }>;
}

export interface PrepFilters { date?: string; status?: PrepStatus; search?: string }

export interface PrepSummary { planned: number; inProgress: number; completed: number; wasteQty: number; expiringSoon: number }

const num = (v: unknown) => Number(v) || 0;
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/**
 * Restaurant prep / daily production (التحضير المسبق والإنتاج اليومي).
 * Deliberately NOT a second production system: every batch is a manufacturing production order
 * (BOM → reserve → consume → receipt into stock with a lot record), so stock, costing and the
 * stock ledger stay in the inventory/manufacturing modules. This service only adds the kitchen
 * layer — batch number, shelf life/expiry, storage place, prep owner, logged waste and the label.
 */
export class RestaurantPrepService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private mfg = new ManufacturingService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(actor: { id: string; fullName: string }, action: string, recordId: string, values: object | null) {
    writeAuditLog({
      userId: actor.id, userName: actor.fullName, action, module: 'RESTAURANT', recordId,
      newValues: values ? JSON.stringify(values) : undefined, source: 'RESTAURANT',
    });
  }

  private branchWarehouseIds(branchId: string): string[] {
    return this.db.query<{ id: string }>(`SELECT id FROM warehouses WHERE branch_id = ? AND is_active = 1`, [branchId]).map((w) => w.id);
  }

  private stockOf(productId: string, branchId: string): number {
    const ids = this.branchWarehouseIds(branchId);
    if (!ids.length) return 0;
    return num(this.db.query<{ q: number }>(
      `SELECT COALESCE(SUM(quantity_m2), 0) AS q FROM warehouse_stock WHERE product_id = ? AND warehouse_id IN (${ids.map(() => '?').join(',')})`,
      [productId, ...ids],
    )[0]?.q);
  }

  // ── Prep items & their recipe ─────────────────────────────────────────────

  /** Semi-finished items (or every product when `includeAll`) with their active prep recipe, cost and stock. */
  public getPrepItems(includeAll = false): PrepItem[] {
    const actor = this.requirePermission('restaurant.view');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const products = this.db.query<any>(
      `SELECT id, name, base_unit AS unit, item_class AS itemClass FROM products
       WHERE is_active = 1 ${includeAll ? '' : `AND item_class = 'SEMI_FINISHED'`} ORDER BY name LIMIT 1000`,
    );
    return products.map((p) => {
      const bom = this.mfg.runKitchenLink(() =>
        this.mfg.getBoms(p.id)
      ).find((b) => b.status === 'ACTIVE') ?? null;
      const components = (bom?.items ?? []).map((i: any) => {
        const cost = this.db.query<{ c: number }>(`SELECT COALESCE(cost_price, 0) AS c FROM products WHERE id = ?`, [i.componentProductId])[0];
        return {
          productId: i.componentProductId as string, name: (i.componentName ?? i.productName ?? '') as string,
          quantity: num(i.quantity), unit: (i.unit ?? null) as string | null, wastePercent: num(i.wastePercent),
          unitCost: num(cost?.c) / 100,
        };
      });
      const unitCost = r4(components.reduce((s, c) => s + c.quantity * (1 + c.wastePercent / 100) * c.unitCost, 0));
      return {
        productId: p.id, name: p.name, unit: p.unit ?? null, itemClass: p.itemClass ?? 'FINISHED',
        bomId: bom?.id ?? null, bomName: bom?.name ?? null, components, unitCost, onHand: this.stockOf(p.id, branchId),
      };
    });
  }

  /** Creates (or replaces) the prep recipe: archives the active BOM, creates the new one and activates it. */
  public async savePrepRecipe(input: PrepRecipeInput): Promise<{ bomId: string }> {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!input.productId) throw new Error('اختر الصنف نصف المصنّع.');
    const items = (input.items ?? []).filter((i) => i.componentProductId);
    if (!items.length) throw new Error('الوصفة بلا مكونات مخزنية — أضف مكونًا واحدًا على الأقل.');
    if (items.some((i) => i.componentProductId === input.productId)) throw new Error('لا يمكن أن يكون الصنف مكونًا لنفسه.');
    if (items.some((i) => !(num(i.quantity) > 0))) throw new Error('كمية كل مكون يجب أن تكون أكبر من صفر.');
    if (new Set(items.map((i) => i.componentProductId)).size !== items.length) throw new Error('مكون مكرر في الوصفة.');
    const product = (await this.db.queryAsync<{ name: string }>(`SELECT name FROM products WHERE id = ?`, [input.productId]))[0];
    if (!product) throw new Error('الصنف غير موجود.');
    const existing = this.mfg.runKitchenLink(() =>
      this.mfg.getBoms(input.productId)
    ).find((b) => b.status === 'ACTIVE');
    const running = (await this.db.queryAsync<{ n: number }>(
      `SELECT COUNT(*) AS n FROM restaurant_prep_batches WHERE product_id = ? AND status IN ('PLANNED','IN_PROGRESS','PAUSED')`, [input.productId],
    ))[0];
    if (num(running?.n) > 0) throw new Error('توجد دفعات تحضير مفتوحة لهذا الصنف — أكملها أو ألغها قبل تعديل الوصفة.');
    let bomId = '';
    await this.db.executeDurableTransaction(async () => {
      await this.mfg.runKitchenLinkAsync(async () => {
        if (existing) this.mfg.archiveBom(existing.id);
        const bom = await this.mfg.createBom({
          productId: input.productId,
          name: input.name?.trim() || `وصفة تحضير ${product.name}`,
          version: existing ? String((Number(existing.version) || 1) + 1) : '1',
          items: items.map((i) => ({ componentProductId: i.componentProductId, quantity: num(i.quantity), unit: i.unit || undefined, wastePercent: num(i.wastePercent) })),
        });
        this.mfg.activateBom(bom.id);
        bomId = bom.id;
      });
    });
    this.audit(actor, 'حفظ وصفة تحضير', input.productId, { bomId, components: items.length });
    return { bomId };
  }

  // ── Batches ───────────────────────────────────────────────────────────────

  private mapBatch(row: any): PrepBatch {
    let materials: PrepBatch['materials'] = [];
    let orderNumber: string | null = null;
    try {
      const o = this.mfg.runKitchenLink(() => this.mfg.getProductionOrder(row.orderId));
      orderNumber = o.orderNumber;
      materials = o.materials.map((m) => ({ productId: m.productId ?? undefined, productName: m.productName ?? '', plannedQty: num(m.plannedQty), consumedQty: num(m.consumedQty) }));
    } catch { /* manufacturing view permission may be missing — the batch still lists */ }
    let materialLots: PrepMaterialLot[] = [];
    try {
      materialLots = this.db.query<any>(`SELECT material_product_id AS materialProductId, material_product_name AS materialProductName, lot_number AS lotNumber, expiry_lot_id AS expiryLotId, production_date AS productionDate, expiry_date AS expiryDate, warehouse_id AS warehouseId, allocated_qty AS allocatedQty FROM restaurant_prep_batch_material_lots WHERE batch_id = ? ORDER BY expiry_date IS NULL, expiry_date ASC`, [row.id]);
    } catch { /* pre-438 db */ }
    const batchCost = r4(materials.reduce((s, m) => {
      const c = m.productId ? num(this.db.query<{ c: number }>(`SELECT COALESCE(cost_price,0) AS c FROM products WHERE id = ?`, [m.productId])[0]?.c) / 100 : 0;
      return s + m.consumedQty * c;
    }, 0));
    const isExpired = row.status === 'COMPLETED' && row.expiresAt != null && Date.parse(row.expiresAt) < Date.now();
    const holdStatus = (row.holdStatus ?? 'AVAILABLE') as PrepBatch['holdStatus'];
    const actualLossQty = row.status === 'COMPLETED' ? r4(Math.max(0, num(row.plannedQty) - num(row.producedQty))) : num(row.wasteQty);
    return {
      ...row,
      orderNumber,
      materials,
      materialLots,
      holdStatus,
      isExpired,
      isBlocked: isExpired || holdStatus !== 'AVAILABLE' || row.status === 'CANCELLED',
      actualLossQty,
      actualLossPct: num(row.plannedQty) > 0 ? r4((actualLossQty / num(row.plannedQty)) * 100) : 0,
      batchCost,
      actualUnitCost: num(row.producedQty) > 0 ? r4(batchCost / num(row.producedQty)) : null,
      availableAfter: row.status === 'COMPLETED' ? this.stockOf(row.productId, row.branchId) : null,
    } as PrepBatch;
  }

  public getBatches(filters: PrepFilters = {}): PrepBatch[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.sqlScope('b.branch_id', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (filters.date) { clauses.push('b.plan_date = ?'); params.push(filters.date); }
    if (filters.status) { clauses.push('b.status = ?'); params.push(filters.status); }
    if (filters.search) { clauses.push('(p.name LIKE ? OR b.batch_no LIKE ?)'); params.push(`%${filters.search}%`, `%${filters.search}%`); }
    return this.db.query<any>(
      `SELECT b.id, b.branch_id AS branchId, b.production_order_id AS orderId, b.product_id AS productId, p.name AS productName,
              p.base_unit AS unit, b.batch_no AS batchNo, b.planned_qty AS plannedQty, b.produced_qty AS producedQty,
              b.waste_qty AS wasteQty, b.waste_reason AS wasteReason, b.prepared_by AS preparedBy, b.plan_date AS planDate,
              b.shelf_life_hours AS shelfLifeHours, b.produced_at AS producedAt, b.expires_at AS expiresAt,
              b.storage_location AS storageLocation, b.status, b.label_printed_at AS labelPrintedAt, b.notes,
              b.bom_id AS bomId, b.bom_version AS bomVersion, b.storage_temp_c AS storageTempC, b.storage_temp_at AS storageTempAt,
              COALESCE(b.hold_status,'AVAILABLE') AS holdStatus, b.recall_reason AS recallReason, b.recall_at AS recallAt, b.recalled_by AS recalledBy
       FROM restaurant_prep_batches b JOIN products p ON p.id = b.product_id
       WHERE ${clauses.join(' AND ')} ORDER BY b.plan_date DESC, b.created_at DESC LIMIT 300`,
      params,
    ).map((r) => this.mapBatch(r));
  }

  public getSummary(date?: string): PrepSummary {
    const rows = this.getBatches({ date });
    const soon = Date.now() + 24 * 3600 * 1000;
    return {
      planned: rows.filter((r) => r.status === 'PLANNED').length,
      inProgress: rows.filter((r) => r.status === 'IN_PROGRESS' || r.status === 'PAUSED').length,
      completed: rows.filter((r) => r.status === 'COMPLETED').length,
      wasteQty: r4(rows.reduce((s, r) => s + r.wasteQty, 0)),
      expiringSoon: this.getBatches().filter((r) => r.status === 'COMPLETED' && r.expiresAt && Date.parse(r.expiresAt) <= soon).length,
    };
  }

  private getRow(id: string): any {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    const row = this.db.query<any>(`SELECT * FROM restaurant_prep_batches WHERE id = ?`, [id])[0];
    if (!row) throw new Error('دفعة التحضير غير موجودة.');
    this.branchAccess.requireBranchAccess(row.branch_id, actor);
    return { row, actor };
  }

  /** أمر تحضير: creates the production order from the item's active recipe and releases it (reserving the raw materials). */
  public async createPlan(input: PrepPlanInput): Promise<PrepBatch> {
    const actor = this.requirePermission('restaurant.kitchen.manage');
    if (!input.productId) throw new Error('اختر الصنف المطلوب تحضيره.');
    const qty = num(input.quantity);
    if (!(qty > 0)) throw new Error('الكمية المطلوبة يجب أن تكون أكبر من صفر.');
    const shelf = input.shelfLifeHours == null || input.shelfLifeHours === ('' as unknown) ? null : num(input.shelfLifeHours);
    if (shelf != null && !(shelf > 0)) throw new Error('مدة الصلاحية بالساعات يجب أن تكون أكبر من صفر.');
    const bom = this.mfg.runKitchenLink(() =>
      this.mfg.getBoms(input.productId)
    ).find((b) => b.status === 'ACTIVE');
    if (!bom || !bom.items.length) throw new Error('لا توجد وصفة تحضير مفعّلة لهذا الصنف — أنشئها أولًا.');
    const branchId = this.branchAccess.getDefaultAccessibleBranchId(actor);
    const planDate = input.planDate || localDateString();
    const id = `pb_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    let batchNo = '';
    await this.db.executeDurableTransaction(async (db) => {
      const released = await this.mfg.runKitchenLinkAsync(async () => {
        const order = await this.mfg.createProductionOrder({
          productId: input.productId, bomId: bom.id, quantity: qty, branchId,
          startDate: planDate, notes: input.notes ? `تحضير مطعم: ${input.notes}` : 'تحضير مطعم',
        });
        try {
          return await this.mfg.releaseOrder(order.id);
        } catch (error) {
          try { await this.mfg.cancelOrder(order.id, 'تعذر إصدار أمر التحضير'); } catch { /* preserve release error */ }
          throw error;
        }
      });
      const prefix = `PRP-${planDate.replace(/-/g, '')}-`;
      const maxSeq = Math.max(0, ...db.query<{ batchNo: string }>(`SELECT batch_no AS batchNo FROM restaurant_prep_batches WHERE batch_no LIKE ? AND branch_id = ?`, [`${prefix}%`, branchId]).map((r) => Number(String(r.batchNo).slice(prefix.length)) || 0));
      batchNo = `${prefix}${String(maxSeq + 1).padStart(3, '0')}`;
      if (db.query<{ n: number }>(`SELECT COUNT(*) AS n FROM restaurant_prep_batches WHERE batch_no = ?`, [batchNo])[0]?.n) batchNo = `${batchNo}-${uuidv4().replace(/-/g, '').slice(0, 4).toUpperCase()}`;
      db.run(
        `INSERT INTO restaurant_prep_batches (id, branch_id, production_order_id, product_id, batch_no, planned_qty, prepared_by, plan_date,
                                              shelf_life_hours, storage_location, status, notes, created_by, bom_id, bom_version)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'PLANNED', ?, ?, ?, ?)`,
        [id, branchId, released.id, input.productId, batchNo, qty, input.preparedBy?.trim() || null, planDate, shelf,
         input.storageLocation?.trim() || null, input.notes?.trim() || null, actor.id, bom.id, String((bom as any).version ?? '1')],
      );
      // FEFO snapshot of raw-material expiry lots (oldest expiry first, non-expired, not quarantined).
      const whIds = this.branchWarehouseIds(branchId);
      for (const item of (bom.items ?? []) as any[]) {
        const need = r4(qty * num(item.quantity) * (1 + num(item.wastePercent) / 100));
        if (!(need > 0)) continue;
        let left = need;
        try {
          const lots = db.query<any>(`SELECT id, lot_number AS lotNumber, expiry_date AS expiryDate, received_date AS receivedDate, warehouse_id AS warehouseId, quantity_remaining AS qtyRemaining FROM product_expiry_lots WHERE product_id = ? AND quantity_remaining > 0 AND expiry_date >= ? AND id NOT IN (SELECT lot_id FROM restaurant_lot_quarantine WHERE status IN ('HELD','DISPOSAL_PENDING')) ${whIds.length ? `AND (warehouse_id IS NULL OR warehouse_id IN (${whIds.map(() => '?').join(',')}))` : ''} ORDER BY expiry_date ASC, received_date ASC`, [item.componentProductId, localDateString(), ...whIds]);
          for (const lot of lots) {
            if (left <= 0) break;
            const take = r4(Math.min(left, num(lot.qtyRemaining)));
            if (take <= 0) continue;
            db.run(`INSERT INTO restaurant_prep_batch_material_lots (id, batch_id, material_product_id, material_product_name, expiry_lot_id, lot_number, production_date, expiry_date, warehouse_id, allocated_qty) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
              [`pbml_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, item.componentProductId, item.componentName ?? item.productName ?? null, lot.id, lot.lotNumber ?? null, lot.receivedDate ?? null, lot.expiryDate ?? null, lot.warehouseId ?? null, take]);
            left = r4(left - take);
          }
        } catch { /* expiry lots table may be absent in minimal dbs */ }
        if (left > 0) db.run(`INSERT INTO restaurant_prep_batch_material_lots (id, batch_id, material_product_id, material_product_name, allocated_qty) VALUES (?, ?, ?, ?, ?)`, [`pbml_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, item.componentProductId, item.componentName ?? item.productName ?? null, left]);
      }
    });
    this.audit(actor, 'أمر تحضير', id, { batchNo, productId: input.productId, quantity: qty });
    return this.getBatches().find((b) => b.id === id)!;
  }

  public start(id: string): PrepBatch {
    const { row, actor } = this.getRow(id);
    if ((row.hold_status ?? 'AVAILABLE') !== 'AVAILABLE') throw new Error('الدفعة محجوزة أو مسترجعة ولا يمكن بدؤها.');
    if (row.status !== 'PLANNED' && row.status !== 'PAUSED') throw new Error('يمكن بدء الدفعات المخططة أو استئناف الموقوفة فقط.');
    this.db.executeTransaction((db) => {
      if (row.status === 'PLANNED') this.mfg.runKitchenLink(() => this.mfg.startOrder(row.production_order_id));
      db.run(`UPDATE restaurant_prep_batches SET status = 'IN_PROGRESS', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    });
    this.audit(actor, 'بدء تحضير', id, { batchNo: row.batch_no });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** إيقاف: pauses a running batch (the production order stays started; start again to resume). */
  public stop(id: string, reason?: string): PrepBatch {
    const { row, actor } = this.getRow(id);
    if (row.status !== 'IN_PROGRESS') throw new Error('يمكن إيقاف الدفعات الجارية فقط.');
    this.db.run(
      `UPDATE restaurant_prep_batches SET status = 'PAUSED', notes = COALESCE(notes || char(10), '') || ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [`إيقاف مؤقت${reason ? `: ${reason}` : ''}`, id],
    );
    this.audit(actor, 'إيقاف تحضير', id, { batchNo: row.batch_no, reason: reason ?? null });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** تسجيل فاقد: accumulates waste logged during prep; it is received as rejected output on completion. */
  public recordWaste(id: string, quantity: number, reason: string): PrepBatch {
    const { row, actor } = this.getRow(id);
    if (row.status !== 'IN_PROGRESS' && row.status !== 'PAUSED') throw new Error('يُسجَّل الفاقد أثناء التحضير فقط.');
    const q = num(quantity);
    if (!(q > 0)) throw new Error('كمية الفاقد يجب أن تكون أكبر من صفر.');
    if (!reason?.trim()) throw new Error('سبب الفاقد مطلوب.');
    if (num(row.waste_qty) + q > num(row.planned_qty) + 1e-9) throw new Error('الفاقد يتجاوز الكمية المخططة للدفعة.');
    this.db.run(
      `UPDATE restaurant_prep_batches SET waste_qty = waste_qty + ?, waste_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [q, reason.trim(), id],
    );
    this.audit(actor, 'فاقد تحضير', id, { batchNo: row.batch_no, quantity: q, reason: reason.trim() });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** إكمال: consumes the raw materials and receives the good output into stock (with a lot record). */
  public async complete(id: string, producedQty?: number, storageLocation?: string): Promise<PrepBatch> {
    const { row, actor } = this.getRow(id);
    if (row.status !== 'IN_PROGRESS') throw new Error('يمكن إكمال الدفعات الجارية فقط.');
    if ((row.hold_status ?? 'AVAILABLE') !== 'AVAILABLE') throw new Error('الدفعة محجوزة أو مسترجعة ولا يمكن إكمالها.');
    const waste = num(row.waste_qty);
    const good = producedQty == null ? num(row.planned_qty) - waste : num(producedQty);
    if (!(good > 0)) throw new Error('الكمية المنتجة السليمة يجب أن تكون أكبر من صفر.');
    if (good + waste > num(row.planned_qty) + 1e-9) throw new Error('المنتج السليم + الفاقد المسجل يتجاوز الكمية المخططة — راجع الكميات.');
    const settledWaste = r4(Math.max(waste, num(row.planned_qty) - good));
    await this.db.executeDurableTransaction(async (db) => {
      await this.mfg.runKitchenLinkAsync(() => this.mfg.completeOrder(
        row.production_order_id, good, waste > 0 ? { rejectedQuantity: waste, notes: row.waste_reason ?? undefined } : undefined,
      ));
      const now = new Date();
      const expires = row.shelf_life_hours ? new Date(now.getTime() + num(row.shelf_life_hours) * 3600 * 1000).toISOString() : null;
      db.run(
        `UPDATE restaurant_prep_batches SET status = 'COMPLETED', produced_qty = ?, waste_qty = ?, produced_at = ?, expires_at = ?,
                storage_location = COALESCE(?, storage_location), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [good, settledWaste, now.toISOString(), expires, storageLocation?.trim() || null, id],
      );
    });
    this.audit(actor, 'إكمال تحضير', id, { batchNo: row.batch_no, produced: good, waste });
    return this.getBatches().find((b) => b.id === id)!;
  }

  public async cancel(id: string, reason?: string): Promise<PrepBatch> {
    const { row, actor } = this.getRow(id);
    if (row.status === 'COMPLETED' || row.status === 'CANCELLED') throw new Error('لا يمكن إلغاء دفعة مكتملة أو ملغاة.');
    await this.db.executeDurableTransaction(async (db) => {
      await this.mfg.runKitchenLinkAsync(() => this.mfg.cancelOrder(row.production_order_id, reason || 'إلغاء دفعة تحضير'));
      db.run(`UPDATE restaurant_prep_batches SET status = 'CANCELLED', updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
    });
    this.audit(actor, 'إلغاء تحضير', id, { batchNo: row.batch_no, reason: reason ?? null });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** نقل لمكان التخزين: updates where the finished batch is kept (the stock itself is already in the order's warehouse). */
  public setStorageLocation(id: string, location: string): PrepBatch {
    const { row, actor } = this.getRow(id);
    if (row.status === 'CANCELLED') throw new Error('الدفعة ملغاة.');
    if (!location?.trim()) throw new Error('مكان التخزين مطلوب.');
    this.db.run(`UPDATE restaurant_prep_batches SET storage_location = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [location.trim(), id]);
    this.audit(actor, 'مكان تخزين تحضير', id, { batchNo: row.batch_no, location: location.trim() });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** درجة حرارة التخزين الحالية للدفعة. */
  public recordStorageTemp(id: string, tempC: number): PrepBatch {
    const { row, actor } = this.getRow(id);
    if (row.status === 'CANCELLED') throw new Error('الدفعة ملغاة.');
    if (!Number.isFinite(tempC) || tempC < -50 || tempC > 60) throw new Error('درجة الحرارة غير منطقية.');
    this.db.run(`UPDATE restaurant_prep_batches SET storage_temp_c = ?, storage_temp_at = CURRENT_TIMESTAMP, storage_temp_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [tempC, actor.fullName, id]);
    this.audit(actor, 'حرارة تخزين تحضير', id, { batchNo: row.batch_no, tempC });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** حجز/فك حجز: المحجوزة لا تُستخدم ولا تُكمل. */
  public setHold(id: string, held: boolean): PrepBatch {
    const { row, actor } = this.getRow(id);
    if ((row.hold_status ?? 'AVAILABLE') === 'RECALLED') throw new Error('الدفعة مسترجعة (Recall) ولا يمكن فك حجزها.');
    this.db.run(`UPDATE restaurant_prep_batches SET hold_status = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [held ? 'HELD' : 'AVAILABLE', id]);
    this.audit(actor, held ? 'حجز دفعة تحضير' : 'فك حجز دفعة تحضير', id, { batchNo: row.batch_no });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** استرجاع غذائي Recall: يمنع الاستخدام نهائيًا ويوثّق السبب والمنفذ. */
  public recall(id: string, reason: string): PrepBatch {
    const { row, actor } = this.getRow(id);
    if (row.status === 'CANCELLED') throw new Error('الدفعة ملغاة.');
    if (!reason?.trim()) throw new Error('سبب الاسترجاع مطلوب.');
    this.db.run(`UPDATE restaurant_prep_batches SET hold_status = 'RECALLED', recall_reason = ?, recall_at = CURRENT_TIMESTAMP, recalled_by = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [reason.trim(), actor.fullName, id]);
    this.audit(actor, 'استرجاع دفعة تحضير Recall', id, { batchNo: row.batch_no, reason: reason.trim() });
    return this.getBatches().find((b) => b.id === id)!;
  }

  /** منع استخدام دفعة منتهية/محجوزة/مسترجعة — بوابة استخدام لأي مستهلك آخر (POS/وصفات). */
  public assertUsable(batchNoOrId: string): PrepBatch {
    const b = this.getBatches({ search: batchNoOrId }).find((x) => x.id === batchNoOrId || x.batchNo === batchNoOrId) ?? this.getBatches().find((x) => x.id === batchNoOrId || x.batchNo === batchNoOrId);
    if (!b) throw new Error('دفعة التحضير غير موجودة.');
    if (b.status !== 'COMPLETED') throw new Error('الدفعة غير مكتملة وغير قابلة للاستخدام.');
    if (b.holdStatus === 'RECALLED') throw new Error(`دفعة مسترجعة (Recall): ${b.recallReason ?? ''}`);
    if (b.holdStatus === 'HELD') throw new Error('الدفعة محجوزة ولا يمكن استخدامها.');
    if (b.isExpired) throw new Error('الدفعة منتهية الصلاحية ولا يمكن استخدامها.');
    return b;
  }

  /** تتبع كامل: من الخام (FEFO lots) والوصفة حتى المنتج والهالك والتكلفة. */
  public getTraceability(batchNoOrId: string): PrepBatch {
    const b = this.getBatches().find((x) => x.id === batchNoOrId || x.batchNo === batchNoOrId);
    if (!b) throw new Error('دفعة التحضير غير موجودة.');
    return b;
  }

  public markLabelPrinted(id: string): void {
    const { row } = this.getRow(id);
    if (row.status !== 'COMPLETED') throw new Error('بطاقة الصلاحية تُطبع للدفعات المكتملة فقط.');
    this.db.run(`UPDATE restaurant_prep_batches SET label_printed_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]);
  }
}
