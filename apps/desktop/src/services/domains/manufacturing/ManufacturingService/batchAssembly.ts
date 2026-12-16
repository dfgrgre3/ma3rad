import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';

export interface BatchRecord {
  id: string;
  batchNumber: string;
  productionOrderId: string;
  productId: string;
  recipeId: string | null;
  status: 'IN_PROCESS' | 'PENDING_LAB' | 'PENDING_APPROVAL' | 'RELEASED' | 'REJECTED' | 'CANCELLED';
  expectedYield: number;
  actualYield: number;
  scrapQty: number;
  attributes: Record<string, unknown> | null;
  labNotes: string | null;
  readings: Array<{ id: string; phaseName: string; parameterName: string; numericValue: number | null; textValue: string | null; unit: string | null; measuredAt: string }>;
  genealogy: Array<{ id: string; componentProductId: string; componentBatchId: string | null; quantity: number; sourceReference: string | null }>;
}

export interface SerialAssembly {
  id: string;
  serialNumber: string;
  productId: string;
  productionOrderId: string | null;
  status: 'ACTIVE' | 'WARRANTY' | 'SCRAPPED' | 'RETURNED';
  configuration: Record<string, unknown> | null;
  producedAt: string | null;
  components: Array<{ id: string; componentProductId: string; componentSerialNumber: string | null; componentBatchId: string | null; quantity: number; stationName: string | null }>;
}

export interface ManufacturingRecipe {
  id: string;
  code: string;
  name: string;
  productId: string;
  version: string;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  notes: string | null;
  items: Array<{ id: string; componentProductId: string; quantity: number; tolerancePercent: number; sequence: number }>;
}

export class BatchAssemblyModule {
  constructor(private readonly ctx: ManufacturingContext) {}

  private requireBatchScope(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('b.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT b.* FROM manufacturing_batch_records b WHERE b.id = ? AND ${scope.clause}`,
      [id, ...scope.params],
    )[0];
    if (!row) throw new Error('سجل التشغيلة غير موجود أو خارج نطاق الفرع.');
    return row;
  }

  private requireSerialScope(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('s.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT s.* FROM manufacturing_serial_numbers s WHERE s.id = ? AND ${scope.clause}`,
      [id, ...scope.params],
    )[0];
    if (!row) throw new Error('الرقم التسلسلي غير موجود أو خارج نطاق الفرع.');
    return row;
  }

  private requireRecipeScope(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT r.* FROM manufacturing_recipes r WHERE r.id = ? AND ${scope.clause}`,
      [id, ...scope.params],
    )[0];
    if (!row) throw new Error('وصفة التصنيع غير موجودة أو خارج نطاق الفرع.');
    return row;
  }

  public async createRecipe(input: {
    code: string;
    name: string;
    productId: string;
    version?: string;
    notes?: string;
    items?: Array<{ componentProductId: string; quantity: number; tolerancePercent?: number }>;
  }): Promise<ManufacturingRecipe> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const code = input.code.trim();
    const name = input.name.trim();
    if (!code || !name) throw new Error('رمز واسم الوصفة مطلوبان.');
    if (this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_recipes WHERE code = ?', [code])[0]) {
      throw new Error('رمز الوصفة مستخدم بالفعل.');
    }
    const id = `recipe_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    const branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    const siteId = this.ctx.siteIdForBranch(branchId);
    const companyId = this.ctx.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId],
    )[0]?.companyId ?? null;
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_recipes
         (id,code,name,product_id,version,status,notes,branch_id,site_id,company_id,created_by,created_at,updated_at)
         VALUES (?,?,?,?,?,'DRAFT',?,?,?,?,?,?,?)`,
        [id, code, name, input.productId, input.version?.trim() || '1.0', input.notes?.trim() || null,
         branchId, siteId, companyId, actor.id, now, now],
      );
      for (const [index, item] of (input.items || []).entries()) {
        const quantity = Number(item.quantity);
        if (!Number.isFinite(quantity) || quantity < 0) throw new Error('كمية بند الوصفة غير صالحة.');
        db.run(
          `INSERT INTO manufacturing_recipe_items
           (id,recipe_id,component_product_id,quantity,tolerance_percent,sequence)
           VALUES (?,?,?,?,?,?)`,
          [`ritem_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, item.componentProductId, quantity,
           Number(item.tolerancePercent || 0), index],
        );
      }
      this.ctx.audit('إنشاء وصفة تصنيع', id, { code, productId: input.productId });
    });
    return this.getRecipe(id)!;
  }

  public async updateRecipe(id: string, input: {
    name: string;
    productId: string;
    version?: string;
    notes?: string;
    items?: Array<{ componentProductId: string; quantity: number; tolerancePercent?: number }>;
  }): Promise<ManufacturingRecipe> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const row = this.requireRecipeScope(id, actor);
    const name = input.name.trim();
    if (!name) throw new Error('اسم الوصفة مطلوب.');
    const product = this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [input.productId])[0];
    if (!product) throw new Error('المنتج غير موجود.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE manufacturing_recipes
         SET name=?, product_id=?, version=?, notes=?, updated_at=?
         WHERE id=?`,
        [name, input.productId, input.version?.trim() || '1.0', input.notes?.trim() || null, new Date().toISOString(), id],
      );
      db.run('DELETE FROM manufacturing_recipe_items WHERE recipe_id = ?', [id]);
      for (const [index, item] of (input.items || []).entries()) {
        const quantity = Number(item.quantity);
        if (!Number.isFinite(quantity) || quantity < 0) throw new Error('كمية بند الوصفة غير صالحة.');
        db.run(
          `INSERT INTO manufacturing_recipe_items
           (id,recipe_id,component_product_id,quantity,tolerance_percent,sequence)
           VALUES (?,?,?,?,?,?)`,
          [`ritem_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, item.componentProductId,
           quantity, Number(item.tolerancePercent || 0), index],
        );
      }
      this.ctx.audit('تعديل وصفة تصنيع', id, { name, productId: input.productId });
    });
    return this.getRecipe(id)!;
  }

  public getRecipes(productId?: string): ManufacturingRecipe[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const where = productId ? ` WHERE ${scope.clause} AND r.product_id = ?` : ` WHERE ${scope.clause}`;
    const params = productId ? [...scope.params, productId] : [...scope.params];
    return this.ctx.db.query<any>(
      `SELECT r.* FROM manufacturing_recipes r${where} ORDER BY r.updated_at DESC`,
      params,
    ).map((row) => this.mapRecipe(row));
  }

  public getRecipe(id: string): ManufacturingRecipe | null {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view', 'manufacturing.quality.view']);
    const row = this.requireRecipeScope(id, actor);
    return this.mapRecipe(row);
  }

  public async activateRecipe(id: string): Promise<ManufacturingRecipe> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const row = this.requireRecipeScope(id, actor);
    if (row.status !== 'DRAFT') throw new Error('لا يمكن تفعيل وصفة إلا من حالة المسودة.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE manufacturing_recipes SET status='ACTIVE', updated_at=? WHERE id=?`,
        [new Date().toISOString(), id],
      );
      this.ctx.audit('تفعيل وصفة تصنيع', id, {});
    });
    return this.getRecipe(id)!;
  }

  public getBatchRecords(productionOrderId?: string, limit = 300): BatchRecord[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('b.branch_id', undefined, actor);
    const safeLimit = Math.min(Math.max(Math.floor(limit) || 300, 1), 1000);
    const where = productionOrderId ? ` WHERE ${scope.clause} AND production_order_id = ?` : ` WHERE ${scope.clause}`;
    const params: unknown[] = productionOrderId
      ? [...scope.params, productionOrderId, safeLimit]
      : [...scope.params, safeLimit];
    return this.ctx.db.query<any>(
      `SELECT b.* FROM manufacturing_batch_records b${where} ORDER BY b.created_at DESC LIMIT ?`,
      params,
    ).map((row) => this.mapBatch(row));
  }

  public getSerialAssemblies(productionOrderId?: string, limit = 300): SerialAssembly[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const scope = this.ctx.branchAccess.sqlScope('s.branch_id', undefined, actor);
    const safeLimit = Math.min(Math.max(Math.floor(limit) || 300, 1), 1000);
    const where = productionOrderId ? ` WHERE ${scope.clause} AND production_order_id = ?` : ` WHERE ${scope.clause}`;
    const params: unknown[] = productionOrderId
      ? [...scope.params, productionOrderId, safeLimit]
      : [...scope.params, safeLimit];
    return this.ctx.db.query<any>(
      `SELECT s.* FROM manufacturing_serial_numbers s${where} ORDER BY s.created_at DESC LIMIT ?`,
      params,
    ).map((row) => this.mapSerial(row));
  }

  public async createBatchRecord(input: {
    batchNumber: string;
    productionOrderId: string;
    productId: string;
    recipeId?: string;
    expectedYield?: number;
    attributes?: Record<string, unknown>;
  }): Promise<BatchRecord> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const batchNumber = input.batchNumber.trim();
    if (!batchNumber) throw new Error('رقم التشغيلة مطلوب.');
    const order = this.ctx.db.query<{
      id: string; productId: string; branchId: string | null; siteId: string | null; companyId: string | null;
    }>(
      `SELECT id, product_id AS productId, branch_id AS branchId, site_id AS siteId, company_id AS companyId
       FROM production_orders WHERE id = ?`, [input.productionOrderId],
    )[0];
    if (!order) throw new Error('أمر الإنتاج غير موجود.');
    if (!order.branchId) throw new Error('أمر الإنتاج غير مرتبط بفرع صالح.');
    this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
    if (order.productId !== input.productId) throw new Error('المنتج لا يطابق المنتج المحدد في أمر الإنتاج.');
    const product = this.ctx.db.query<{ id: string }>('SELECT id FROM products WHERE id = ?', [input.productId])[0];
    if (!product) throw new Error('المنتج غير موجود.');
    const duplicate = this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_batch_records WHERE batch_number = ?', [batchNumber])[0];
    if (duplicate) throw new Error('رقم التشغيلة مستخدم بالفعل.');

    const id = `batch_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_batch_records
         (id,batch_number,production_order_id,product_id,recipe_id,status,expected_yield,actual_yield,scrap_qty,attributes_json,branch_id,site_id,company_id,created_by,created_at,updated_at)
         VALUES (?,?,?,?,?, 'IN_PROCESS', ?,0,0,?,?,?,?,?,?,?)`,
        [id, batchNumber, input.productionOrderId, input.productId, input.recipeId || null,
         Number(input.expectedYield) || 0, input.attributes ? JSON.stringify(input.attributes) : null,
         order.branchId, order.siteId, order.companyId, actor.id, now, now],
      );
      this.ctx.audit('إنشاء سجل تشغيلة تصنيع', id, { batchNumber, productionOrderId: input.productionOrderId });
    });
    return this.getBatchRecord(id)!;
  }

  public getBatchRecord(id: string): BatchRecord | null {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.quality.manage']);
    const row = this.requireBatchScope(id, actor);
    return this.mapBatch(row);
  }

  public async recordBatchReading(input: {
    batchId: string;
    phaseName: string;
    parameterName: string;
    numericValue?: number;
    textValue?: string;
    unit?: string;
    measuredAt?: string;
  }): Promise<void> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    this.requireBatchScope(input.batchId, actor);
    if (!input.phaseName.trim() || !input.parameterName.trim()) throw new Error('اسم المرحلة وقراءة المعلمة مطلوبان.');
    const numeric = input.numericValue == null ? null : Number(input.numericValue);
    if (numeric != null && !Number.isFinite(numeric)) throw new Error('قيمة القراءة غير صالحة.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_batch_readings
         (id,batch_id,phase_name,parameter_name,numeric_value,text_value,unit,measured_at,operator_id)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [`breading_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.batchId, input.phaseName.trim(), input.parameterName.trim(),
         numeric, input.textValue?.trim() || null, input.unit?.trim() || null, input.measuredAt || new Date().toISOString(), actor.id],
      );
    });
  }

  public async addBatchGenealogy(input: {
    batchId: string;
    componentProductId: string;
    componentBatchId?: string;
    quantity: number;
    sourceReference?: string;
  }): Promise<void> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    this.requireBatchScope(input.batchId, actor);
    const quantity = Number(input.quantity);
    if (!Number.isFinite(quantity) || quantity < 0) throw new Error('كمية التتبع غير صالحة.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_batch_genealogy
         (id,batch_id,component_product_id,component_batch_id,quantity,source_reference)
         VALUES (?,?,?,?,?,?)`,
        [`bgen_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.batchId, input.componentProductId,
         input.componentBatchId || null, quantity, input.sourceReference?.trim() || null],
      );
    });
  }

  public async closeBatchRecord(id: string, input: {
    status: 'PENDING_LAB' | 'PENDING_APPROVAL' | 'RELEASED' | 'REJECTED';
    actualYield: number;
    scrapQty?: number;
    labNotes?: string;
  }): Promise<BatchRecord> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    this.requireBatchScope(id, actor);
    if (!['PENDING_LAB', 'PENDING_APPROVAL', 'RELEASED', 'REJECTED'].includes(input.status)) {
      throw new Error('حالة التشغيلة غير صالحة.');
    }
    const actual = Number(input.actualYield);
    const scrap = Number(input.scrapQty || 0);
    if (!Number.isFinite(actual) || actual < 0 || !Number.isFinite(scrap) || scrap < 0) throw new Error('كمية مردود التشغيلة غير صالحة.');
    const approvedAt = input.status === 'RELEASED' ? new Date().toISOString() : null;
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE manufacturing_batch_records
         SET status=?, actual_yield=?, scrap_qty=?, lab_notes=?, approved_by=?, approved_at=?, updated_at=?
         WHERE id=?`,
        [input.status, actual, scrap, input.labNotes?.trim() || null,
         input.status === 'RELEASED' ? actor.id : null, approvedAt, new Date().toISOString(), id],
      );
      this.ctx.audit('تحديث سجل التشغيلة', id, { status: input.status, actualYield: actual, scrapQty: scrap });
    });
    return this.getBatchRecord(id)!;
  }

  public async createSerialNumber(input: {
    serialNumber: string;
    productId: string;
    productionOrderId?: string;
    configuration?: Record<string, unknown>;
  }): Promise<SerialAssembly> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    let branchId: string;
    let siteId: string | null;
    let companyId: string | null;
    if (input.productionOrderId) {
      const order = this.ctx.db.query<{
        id: string; productId: string; branchId: string | null; siteId: string | null; companyId: string | null;
      }>(
        `SELECT id, product_id AS productId, branch_id AS branchId, site_id AS siteId, company_id AS companyId
         FROM production_orders WHERE id = ?`, [input.productionOrderId],
      )[0];
      if (!order) throw new Error('أمر الإنتاج غير موجود.');
      if (!order.branchId) throw new Error('أمر الإنتاج غير مرتبط بفرع صالح.');
      this.ctx.branchAccess.requireBranchAccess(order.branchId, actor);
      if (order.productId !== input.productId) throw new Error('المنتج لا يطابق المنتج المحدد في أمر الإنتاج.');
      branchId = order.branchId;
      siteId = order.siteId;
      companyId = order.companyId;
    } else {
      branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
      siteId = this.ctx.siteIdForBranch(branchId);
      companyId = this.ctx.db.query<{ companyId: string | null }>(
        'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId],
      )[0]?.companyId ?? null;
    }
    const serialNumber = input.serialNumber.trim();
    if (!serialNumber) throw new Error('الرقم التسلسلي مطلوب.');
    if (this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_serial_numbers WHERE serial_number = ?', [serialNumber])[0]) {
      throw new Error('الرقم التسلسلي مستخدم بالفعل.');
    }
    const id = `serial_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_serial_numbers
         (id,serial_number,product_id,production_order_id,status,configuration_json,branch_id,site_id,company_id,produced_at)
         VALUES (?,?,?,?, 'ACTIVE',?,?,?,?,?)`,
        [id, serialNumber, input.productId, input.productionOrderId || null,
         input.configuration ? JSON.stringify(input.configuration) : null, branchId, siteId, companyId, now],
      );
      this.ctx.audit('تسجيل رقم تسلسلي للمنتج', id, { serialNumber, productionOrderId: input.productionOrderId });
    });
    return this.getSerialAssembly(id)!;
  }

  public async registerAssemblyComponent(input: {
    serialId: string;
    componentProductId: string;
    componentSerialNumber?: string;
    componentBatchId?: string;
    quantity?: number;
    stationName?: string;
    operationId?: string;
  }): Promise<void> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute']);
    this.requireSerialScope(input.serialId, actor);
    const quantity = Number(input.quantity ?? 1);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error('كمية المكون غير صالحة.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_assembly_components
         (id,serial_id,component_product_id,component_serial_number,component_batch_id,quantity,station_name,operation_id,installed_by)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [`asm_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.serialId, input.componentProductId,
         input.componentSerialNumber || null, input.componentBatchId || null, quantity,
         input.stationName?.trim() || null, input.operationId || null, actor?.id || null],
      );
    });
  }

  public getSerialAssembly(id: string): SerialAssembly | null {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.quality.view']);
    const row = this.requireSerialScope(id, actor);
    const components = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_assembly_components WHERE serial_id = ? ORDER BY installed_at',
      [id],
    );
    return {
      id: row.id,
      serialNumber: row.serial_number,
      productId: row.product_id,
      productionOrderId: row.production_order_id,
      status: row.status,
      configuration: row.configuration_json ? JSON.parse(row.configuration_json) : null,
      producedAt: row.produced_at,
      components: components.map((component) => ({
        id: component.id,
        componentProductId: component.component_product_id,
        componentSerialNumber: component.component_serial_number,
        componentBatchId: component.component_batch_id,
        quantity: Number(component.quantity) || 0,
        stationName: component.station_name,
      })),
    };
  }

  private mapBatch(row: any): BatchRecord {
    let attributes: Record<string, unknown> | null = null;
    try { attributes = row.attributes_json ? JSON.parse(row.attributes_json) : null; } catch { attributes = null; }
    const readings = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_batch_readings WHERE batch_id = ? ORDER BY measured_at, created_at',
      [row.id],
    ).map((reading) => ({
      id: reading.id,
      phaseName: reading.phase_name,
      parameterName: reading.parameter_name,
      numericValue: reading.numeric_value == null ? null : Number(reading.numeric_value),
      textValue: reading.text_value,
      unit: reading.unit,
      measuredAt: reading.measured_at,
    }));
    const genealogy = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_batch_genealogy WHERE batch_id = ? ORDER BY created_at',
      [row.id],
    ).map((item) => ({
      id: item.id,
      componentProductId: item.component_product_id,
      componentBatchId: item.component_batch_id,
      quantity: Number(item.quantity) || 0,
      sourceReference: item.source_reference,
    }));
    return {
      id: row.id,
      batchNumber: row.batch_number,
      productionOrderId: row.production_order_id,
      productId: row.product_id,
      recipeId: row.recipe_id,
      status: row.status,
      expectedYield: Number(row.expected_yield) || 0,
      actualYield: Number(row.actual_yield) || 0,
      scrapQty: Number(row.scrap_qty) || 0,
      attributes,
      labNotes: row.lab_notes,
      readings,
      genealogy,
    };
  }

  private mapRecipe(row: any): ManufacturingRecipe {
    const items = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_recipe_items WHERE recipe_id = ? ORDER BY sequence',
      [row.id],
    );
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      productId: row.product_id,
      version: row.version,
      status: row.status,
      notes: row.notes,
      items: items.map((item) => ({
        id: item.id,
        componentProductId: item.component_product_id,
        quantity: Number(item.quantity) || 0,
        tolerancePercent: Number(item.tolerance_percent) || 0,
        sequence: Number(item.sequence) || 0,
      })),
    };
  }

  private mapSerial(row: any): SerialAssembly {
    let configuration: Record<string, unknown> | null = null;
    try { configuration = row.configuration_json ? JSON.parse(row.configuration_json) : null; } catch { configuration = null; }
    const components = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_assembly_components WHERE serial_id = ? ORDER BY installed_at',
      [row.id],
    );
    return {
      id: row.id,
      serialNumber: row.serial_number,
      productId: row.product_id,
      productionOrderId: row.production_order_id,
      status: row.status,
      configuration,
      producedAt: row.produced_at,
      components: components.map((component) => ({
        id: component.id,
        componentProductId: component.component_product_id,
        componentSerialNumber: component.component_serial_number,
        componentBatchId: component.component_batch_id,
        quantity: Number(component.quantity) || 0,
        stationName: component.station_name,
      })),
    };
  }
}
