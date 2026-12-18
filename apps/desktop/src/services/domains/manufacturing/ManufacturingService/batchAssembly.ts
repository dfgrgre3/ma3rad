import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';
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
  holdAt?: string | null;
  holdReleasedAt?: string | null;
  holdReason?: string | null;
  reworkFlag?: boolean;
  reworkNotes?: string | null;
  readings: Array<{ id: string; phaseName: string; parameterName: string; numericValue: number | null; textValue: string | null; unit: string | null; measuredAt: string }>;
  genealogy: Array<{ id: string; componentProductId: string; componentBatchId: string | null; quantity: number; sourceReference: string | null }>;
  deviations: BatchDeviation[];
}

/** A parameter reading that violated the recipe spec, awaiting signed resolution. */
export interface BatchDeviation {
  id: string;
  batchId: string;
  readingId: string | null;
  phaseName: string;
  parameterName: string;
  expectedMin: number | null;
  expectedMax: number | null;
  unit: string | null;
  actualValue: number | null;
  actualText: string | null;
  reason: string;
  status: 'OPEN' | 'ACCEPTED' | 'REJECTED';
  resolvedBy: string | null;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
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

/** One bounded process parameter of a recipe phase (release gate limits). */
export interface RecipeParameterSpec {
  id?: string;
  phaseName: string;
  parameterName: string;
  minValue: number | null;
  maxValue: number | null;
  unit: string | null;
  required: boolean;
  sequence?: number;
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
  /** Process-parameter limits; batch RELEASE is blocked on violation/missing required readings. */
  parameters: RecipeParameterSpec[];
}

export class BatchAssemblyModule {
  constructor(private readonly ctx: ManufacturingContext) {}

  /**
   * Records an electronic signature for a regulated manufacturing decision.
   *
   * Compliance contract (strengthened in migration 490):
   *  - Re-authentication by password is mandatory for RELEASE / deviation
   *    acceptance decisions. It may only be relaxed by the explicit
   *    `manufacturing_esignature_password_optional` setting for legacy
   *    deployments; the old `manufacturing_esignature_required` flag is
   *    honoured as a stricter override. A CONFIRM row is never accepted for a
   *    decision that demands re-authentication.
   *  - `content_hash` is a SHA-256 digest of a canonical signed string that
   *    includes the entity, meaning, content, actor, timestamp and the hash of
   *    the previous signature for the same entity. This makes the row
   *    independently verifiable and tamper-evident (chained), unlike the old
   *    32-bit FNV-1a value.
   *
   * The exact signed string is stored in `signed_content` so a verifier can
   * recompute the digest without access to the original business payload.
   */
  private signDecision(
    db: { run: (sql: string, params?: unknown[]) => void; query: <T = any>(sql: string, params?: unknown[]) => T[] },
    input: { actorId: string; actorName: string; meaning: string; entityType: string; entityId: string; password?: string; content?: string; decision?: 'RELEASED' | 'ACCEPTED' | 'REJECTED' },
  ): void {
    const password = input.password?.trim();
    const setting = (key: string): string | undefined => {
      try {
        return this.ctx.db.query<{ value: string }>(
          'SELECT value FROM system_settings WHERE key = ?', [key],
        )[0]?.value;
      } catch { return undefined; }
    };
    const stricter = setting('manufacturing_esignature_required') === '1';
    // RELEASE and deviation ACCEPTANCE are high-risk regulated decisions: they
    // always require fresh authentication, even when a legacy deployment opts
    // out for ordinary decisions. The stricter global flag still wins.
    const highRisk = input.decision === 'RELEASED' || input.decision === 'ACCEPTED';
    const optional = !highRisk && setting('manufacturing_esignature_password_optional') === '1' && !stricter;
    const requiresPassword = !optional;
    if (!password && requiresPassword) {
      throw new Error('التوقيع الإلكتروني مطلوب لهذا القرار — أدخل كلمة المرور لإعادة المصادقة.');
    }
    let method: 'PASSWORD' | 'CONFIRM' = 'CONFIRM';
    if (password) {
      const hash = this.ctx.db.query<{ hash: string }>('SELECT password_hash AS hash FROM users WHERE id = ?', [input.actorId])[0]?.hash;
      if (!hash || !bcrypt.compareSync(password, hash)) throw new Error('كلمة المرور غير صحيحة — لم يُسجَّل التوقيع.');
      method = 'PASSWORD';
    }
    const signedAt = new Date().toISOString();
    const previous = db.query<{ content_hash: string | null }>(
      `SELECT content_hash FROM manufacturing_esignatures
       WHERE entity_type = ? AND entity_id = ? ORDER BY signed_at DESC, id DESC LIMIT 1`,
      [input.entityType, input.entityId],
    )[0]?.content_hash ?? null;
    // Canonical content: every field that affects the decision's meaning is
    // included, plus the prior chain link. JSON encoding avoids ambiguity from
    // ':' appearing inside free-text notes.
    const signedContent = JSON.stringify({
      entityType: input.entityType,
      entityId: input.entityId,
      meaning: input.meaning,
      content: input.content ?? '',
      actorId: input.actorId,
      actorName: input.actorName,
      method,
      signedAt,
      previousHash: previous,
    });
    const contentHash = createHash('sha256').update(signedContent, 'utf8').digest('hex');
    db.run(
      `INSERT INTO manufacturing_esignatures
         (id, user_id, user_name, meaning, entity_type, entity_id, method, content_hash, signed_at, hash_algorithm, previous_hash, signed_content)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`esig_${uuidv4().replace(/-/g, '').slice(0, 12)}`, input.actorId, input.actorName, input.meaning,
        input.entityType, input.entityId, method, contentHash, signedAt, 'SHA-256', previous, signedContent],
    );
  }

  private requireBatchScope(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {    const scope = this.ctx.branchAccess.sqlScope('b.branch_id', undefined, actor);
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

  /** Validate + normalise recipe parameter specs (bounds must be ordered, names unique per phase). */
  private normalizeRecipeParameters(
    parameters?: Array<Omit<RecipeParameterSpec, 'id' | 'sequence'>>,
  ): Array<Omit<RecipeParameterSpec, 'id' | 'sequence'>> {
    if (!parameters) return [];
    const seen = new Set<string>();
    return parameters.map((spec) => {
      const phaseName = spec.phaseName?.trim() || '';
      const parameterName = spec.parameterName?.trim() || '';
      if (!phaseName || !parameterName) throw new Error('مواصفة معلمة الوصفة تتطلب اسم المرحلة واسم المعلمة.');
      const key = `${phaseName}::${parameterName}`;
      if (seen.has(key)) throw new Error(`مواصفة معلمة مكررة للمرحلة «${phaseName}» والمعلمة «${parameterName}».`);
      seen.add(key);
      const minValue = spec.minValue == null ? null : Number(spec.minValue);
      const maxValue = spec.maxValue == null ? null : Number(spec.maxValue);
      if ((minValue != null && !Number.isFinite(minValue)) || (maxValue != null && !Number.isFinite(maxValue))) {
        throw new Error(`حدود معلمة الوصفة «${parameterName}» غير صالحة.`);
      }
      if (minValue != null && maxValue != null && maxValue < minValue) {
        throw new Error(`الحد الأقصى لمعلمة الوصفة «${parameterName}» أقل من الحد الأدنى.`);
      }
      return {
        phaseName,
        parameterName,
        minValue,
        maxValue,
        unit: spec.unit?.trim() || null,
        required: spec.required !== false,
      };
    });
  }

  private insertRecipeParameters(
    db: { run: (sql: string, params?: unknown[]) => void },
    recipeId: string,
    parameters: Array<Omit<RecipeParameterSpec, 'id' | 'sequence'>>,
  ): void {
    for (const [index, spec] of parameters.entries()) {
      db.run(
        `INSERT INTO manufacturing_recipe_parameters
         (id,recipe_id,phase_name,parameter_name,min_value,max_value,unit,is_required,sequence)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [`rparam_${uuidv4().replace(/-/g, '').slice(0, 12)}`, recipeId, spec.phaseName, spec.parameterName,
         spec.minValue, spec.maxValue, spec.unit, spec.required ? 1 : 0, index],
      );
    }
  }

  public async createRecipe(input: {
    code: string;
    name: string;
    productId: string;
    version?: string;
    notes?: string;
    items?: Array<{ componentProductId: string; quantity: number; tolerancePercent?: number }>;
    parameters?: Array<Omit<RecipeParameterSpec, 'id' | 'sequence'>>;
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
      this.insertRecipeParameters(db, id, this.normalizeRecipeParameters(input.parameters));
      this.ctx.audit('إنشاء وصفة تصنيع', id, { code, productId: input.productId, parameters: input.parameters?.length ?? 0 });
    });
    return this.getRecipe(id)!;
  }

  public async updateRecipe(id: string, input: {
    name: string;
    productId: string;
    version?: string;
    notes?: string;
    items?: Array<{ componentProductId: string; quantity: number; tolerancePercent?: number }>;
    /** When provided (even empty), replaces the recipe parameter specs. */
    parameters?: Array<Omit<RecipeParameterSpec, 'id' | 'sequence'>>;
  }): Promise<ManufacturingRecipe> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    this.requireRecipeScope(id, actor);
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
      if (input.parameters !== undefined) {
        db.run('DELETE FROM manufacturing_recipe_parameters WHERE recipe_id = ?', [id]);
        this.insertRecipeParameters(db, id, this.normalizeRecipeParameters(input.parameters));
      }
      this.ctx.audit('تعديل وصفة تصنيع', id, { name, productId: input.productId, parameters: input.parameters?.length });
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
    /** Machine/asset the reading came from (identity of the measuring equipment). */
    machineRef?: string;
  }): Promise<void> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const batchRow = this.requireBatchScope(input.batchId, actor);
    if (!input.phaseName.trim() || !input.parameterName.trim()) throw new Error('اسم المرحلة وقراءة المعلمة مطلوبان.');
    const numeric = input.numericValue == null ? null : Number(input.numericValue);
    if (numeric != null && !Number.isFinite(numeric)) throw new Error('قيمة القراءة غير صالحة.');
    const reading = {
      id: `breading_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
      phase_name: input.phaseName.trim(),
      parameter_name: input.parameterName.trim(),
      numeric_value: numeric,
      text_value: input.textValue?.trim() || null,
      unit: input.unit?.trim() || null,
    };
    const specs = this.recipeSpecsFor(batchRow);
    const sequenceError = this.checkPhaseSequence(input.batchId, specs, reading);
    if (sequenceError) throw new Error(sequenceError);
    const findings = this.evaluateReading(specs, reading);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_batch_readings
         (id,batch_id,phase_name,parameter_name,numeric_value,text_value,unit,measured_at,operator_id,machine_ref)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [reading.id, input.batchId, reading.phase_name, reading.parameter_name,
         numeric, reading.text_value, reading.unit, input.measuredAt || new Date().toISOString(), actor.id,
         input.machineRef?.trim() || null],
      );
      // Each violated spec opens a deviation: the reading is kept as evidence,
      // and the release gate stays blocked until it is signed off.
      for (const finding of findings) {
        const deviationId = `bdev_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
        db.run(
          `INSERT INTO manufacturing_batch_deviations
           (id,batch_id,reading_id,phase_name,parameter_name,expected_min,expected_max,unit,actual_value,actual_text,reason,status)
           VALUES (?,?,?,?,?,?,?,?,?,?,?, 'OPEN')`,
          [deviationId, input.batchId, reading.id, reading.phase_name, reading.parameter_name,
           finding.spec.min_value ?? null, finding.spec.max_value ?? null, finding.spec.unit ?? null,
           numeric, reading.text_value, finding.reason],
        );
      }
      if (findings.length) {
        // Critical limit exceeded: hold the batch so no material is added until
        // every deviation is signed off (EBR stop rule).
        db.run(
          `UPDATE manufacturing_batch_records
           SET hold_reason = COALESCE(hold_reason, ?), hold_at = COALESCE(hold_at, ?), updated_at = ?
           WHERE id = ?`,
          [findings.map((f) => f.reason).join('؛ ').slice(0, 500), new Date().toISOString(), new Date().toISOString(), input.batchId],
        );
        this.ctx.audit('تسجيل انحراف قراءة تشغيلة', reading.id, {
          batchId: input.batchId, parameter: reading.parameter_name, reasons: findings.map((f) => f.reason),
        });
      }
    });
  }

  /** Recipe parameter specs of the batch's recipe (empty when none is linked). */
  private recipeSpecsFor(batchRow: any): any[] {
    const recipeId = batchRow.recipe_id ?? batchRow.recipeId ?? null;
    if (!recipeId) return [];
    return this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_recipe_parameters WHERE recipe_id = ? ORDER BY sequence',
      [recipeId],
    );
  }

  /**
   * Phase sequencing: a reading may not be recorded before every REQUIRED
   * parameter of an earlier recipe step has at least one reading. This keeps
   * the electronic batch record in process order (e.g. no packing-phase
   * reading before the mixing-phase temperature was captured).
   */
  private checkPhaseSequence(
    batchId: string,
    specs: any[],
    reading: { phase_name: string; parameter_name: string },
  ): string | null {
    const target = specs.find(
      (spec) => String(spec.phase_name).trim() === reading.phase_name
        && String(spec.parameter_name).trim() === reading.parameter_name,
    );
    if (!target) return null;
    const earlierRequired = specs.filter(
      (spec) => Number(spec.sequence) < Number(target.sequence) && Number(spec.is_required) === 1,
    );
    if (!earlierRequired.length) return null;
    const existing = this.ctx.db.query<any>(
      'SELECT phase_name AS phaseName, parameter_name AS parameterName FROM manufacturing_batch_readings WHERE batch_id = ?',
      [batchId],
    );
    const recorded = (spec: any) => existing.some(
      (row) => String(row.phaseName).trim() === String(spec.phase_name).trim()
        && String(row.parameterName).trim() === String(spec.parameter_name).trim(),
    );
    const missing = earlierRequired.find((spec) => !recorded(spec));
    return missing
      ? `لا يمكن تسجيل «${target.phase_name}/${target.parameter_name}» قبل القراءة المطلوبة «${missing.phase_name}/${missing.parameter_name}».`
      : null;
  }

  /** Spec violations of one reading: unit mismatch, text for bounded specs, out-of-range values. */
  private evaluateReading(
    specs: any[],
    reading: { id?: string; phase_name: string; parameter_name: string; numeric_value: number | null; text_value: string | null; unit: string | null },
  ): Array<{ spec: any; reason: string }> {
    const findings: Array<{ spec: any; reason: string }> = [];
    for (const spec of specs) {
      if (String(spec.phase_name).trim() !== String(reading.phase_name).trim()) continue;
      if (String(spec.parameter_name).trim() !== String(reading.parameter_name).trim()) continue;
      const label = `المرحلة «${spec.phase_name}» / المعلمة «${spec.parameter_name}»`;
      if (spec.unit && reading.unit && String(reading.unit).trim().toLowerCase() !== String(spec.unit).trim().toLowerCase()) {
        findings.push({ spec, reason: `${label}: وحدة القراءة «${reading.unit}» لا تطابق وحدة الوصفة «${spec.unit}»` });
        continue;
      }
      const bounded = spec.min_value != null || spec.max_value != null;
      if (!bounded) continue;
      if (reading.numeric_value == null) {
        findings.push({ spec, reason: `${label}: قراءة نصية لمعلمة لها حدود رقمية في الوصفة` });
        continue;
      }
      const value = Number(reading.numeric_value);
      if (spec.min_value != null && value < Number(spec.min_value)) {
        findings.push({ spec, reason: `${label}: القيمة ${value} أقل من الحد الأدنى ${spec.min_value}${spec.unit ? ` ${spec.unit}` : ''}` });
      }
      if (spec.max_value != null && value > Number(spec.max_value)) {
        findings.push({ spec, reason: `${label}: القيمة ${value} أعلى من الحد الأقصى ${spec.max_value}${spec.unit ? ` ${spec.unit}` : ''}` });
      }
    }
    return findings;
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
    const batch = this.requireBatchScope(input.batchId, actor);
    if (batch.hold_at && !batch.hold_released_at) {
      throw new Error('الدفعة موقوفة بسبب انحراف عن حدود الوصفة — اعتمد الانحرافات (توقيع) أولًا قبل إضافة مواد.');
    }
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
    reworkFlag?: boolean;
    reworkNotes?: string;
    /** Password for the release e-signature (verified against the user's hash). */
    signaturePassword?: string;
  }): Promise<BatchRecord> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.quality.manage']);
    const batchRow = this.requireBatchScope(id, actor);
    if (!['PENDING_LAB', 'PENDING_APPROVAL', 'RELEASED', 'REJECTED'].includes(input.status)) {
      throw new Error('حالة التشغيلة غير صالحة.');
    }
    // Electronic batch-record release gate: a RELEASED batch must satisfy its
    // recipe parameter specs — every required (phase, parameter) reading must
    // exist and every numeric reading must lie inside [min, max]. Readings are
    // still recorded freely while in process (evidence/deviation trail); the
    // gate only blocks the release transition.
    if (input.status === 'RELEASED') {
      this.ctx.requireAny(['manufacturing.batch.release']);
      this.assertBatchReleaseGate(batchRow);
    }
    const actual = Number(input.actualYield);
    const scrap = Number(input.scrapQty || 0);
    if (!Number.isFinite(actual) || actual < 0 || !Number.isFinite(scrap) || scrap < 0) throw new Error('كمية مردود التشغيلة غير صالحة.');
    const approvedAt = input.status === 'RELEASED' ? new Date().toISOString() : null;
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE manufacturing_batch_records
         SET status=?, actual_yield=?, scrap_qty=?, lab_notes=?, approved_by=?, approved_at=?, updated_at=?,
             rework_flag = COALESCE(?, rework_flag), rework_notes = COALESCE(?, rework_notes),
             hold_released_at = CASE WHEN ? = 'RELEASED' THEN COALESCE(hold_released_at, ?) ELSE hold_released_at END
         WHERE id=?`,
        [input.status, actual, scrap, input.labNotes?.trim() || null,
         input.status === 'RELEASED' ? actor.id : null, approvedAt, new Date().toISOString(),
         input.reworkFlag === undefined ? null : (input.reworkFlag ? 1 : 0), input.reworkNotes?.trim() || null,
         input.status, approvedAt, id],
      );
      if (input.status === 'RELEASED') {
        this.signDecision(db, {
          actorId: actor.id, actorName: actor.fullName, meaning: 'إفراج عن تشغيلة',
          entityType: 'BATCH_RECORD', entityId: id, password: input.signaturePassword,
          content: `${actual}:${scrap}`, decision: 'RELEASED',
        });
      }
      this.ctx.audit('تحديث سجل التشغيلة', id, { status: input.status, actualYield: actual, scrapQty: scrap });
    });
    return this.getBatchRecord(id)!;
  }

  /**
   * Throws when the batch may not be released: missing required recipe
   * parameter readings, unit mismatches, non-numeric readings for bounded
   * parameters, or numeric readings outside the recipe [min, max] limits.
   * Batches without a recipe (or a recipe without parameter specs) are
   * unconstrained, preserving the previous behaviour.
   */
  private assertBatchReleaseGate(batchRow: any): void {
    const specs = this.recipeSpecsFor(batchRow);
    if (!specs.length) return;
    const readings = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_batch_readings WHERE batch_id = ? ORDER BY measured_at, created_at',
      [batchRow.id],
    );
    const deviations = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_batch_deviations WHERE batch_id = ? ORDER BY created_at, id',
      [batchRow.id],
    );
    const byReading = new Map<string, any[]>();
    for (const deviation of deviations) {
      if (!deviation.reading_id) continue;
      byReading.set(deviation.reading_id, [...(byReading.get(deviation.reading_id) || []), deviation]);
    }
    const violations: string[] = [];
    for (const spec of specs) {
      const label = `المرحلة «${spec.phase_name}» / المعلمة «${spec.parameter_name}»`;
      const matching = readings.filter(
        (r) => String(r.phase_name).trim() === String(spec.phase_name).trim()
          && String(r.parameter_name).trim() === String(spec.parameter_name).trim(),
      );
      if (!matching.length) {
        // A missing required reading cannot be waived: there is nothing to sign off.
        if (Number(spec.is_required) === 1) violations.push(`${label}: قراءة مطلوبة غير مسجلة`);
        continue;
      }
      for (const reading of matching) {
        const readingDeviations = byReading.get(reading.id) || [];
        const open = readingDeviations.find((d) => d.status === 'OPEN');
        if (open) {
          violations.push(`${label}: انحراف مفتوح بانتظار الاعتماد — ${open.reason}`);
          continue;
        }
        // An ACCEPTED deviation is the signed waiver for this reading.
        if (readingDeviations.some((d) => d.status === 'ACCEPTED')) continue;
        for (const finding of this.evaluateReading([spec], reading)) violations.push(finding.reason);
      }
    }
    for (const deviation of deviations) {
      if (!deviation.reading_id && deviation.status === 'OPEN') {
        violations.push(`المرحلة «${deviation.phase_name}» / المعلمة «${deviation.parameter_name}»: انحراف مفتوح بانتظار الاعتماد — ${deviation.reason}`);
      }
    }
    if (violations.length) {
      throw new Error(`لا يمكن إفراج التشغيلة — انحراف عن حدود وصفة التصنيع: ${violations.join('؛ ')}`);
    }
  }

  /** Deviations of one batch, newest last. */
  public getBatchDeviations(batchId: string): BatchDeviation[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.quality.manage']);
    this.requireBatchScope(batchId, actor);
    return this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_batch_deviations WHERE batch_id = ? ORDER BY created_at, id',
      [batchId],
    ).map((row) => this.mapDeviation(row));
  }

  /**
   * Signs off a deviation: ACCEPTED waives the blocked reading (documented
   * justification = e-signature, audited), REJECTED keeps the batch blocked.
   */
  public async resolveBatchDeviation(id: string, input: { status: 'ACCEPTED' | 'REJECTED'; note: string; signaturePassword?: string }): Promise<void> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.batch.release', 'manufacturing.quality.manage']);
    if (input.status !== 'ACCEPTED' && input.status !== 'REJECTED') throw new Error('قرار الانحراف غير صالح.');
    const note = input.note?.trim();
    if (!note) throw new Error('مبرر قرار الانحراف (التوقيع) مطلوب.');
    const scope = this.ctx.branchAccess.sqlScope('b.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT d.* FROM manufacturing_batch_deviations d
       JOIN manufacturing_batch_records b ON b.id = d.batch_id
       WHERE d.id = ? AND ${scope.clause}`,
      [id, ...scope.params],
    )[0];
    if (!row) throw new Error('الانحراف غير موجود أو خارج نطاق الفرع.');
    if (row.status !== 'OPEN') throw new Error('تم معالجة الانحراف بالفعل.');
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `UPDATE manufacturing_batch_deviations
         SET status=?, resolved_by=?, resolved_at=?, resolution_note=?
         WHERE id=? AND status='OPEN'`,
        [input.status, actor.id, new Date().toISOString(), note, id],
      );
      this.signDecision(db, {
        actorId: actor.id, actorName: actor.fullName,
        meaning: input.status === 'ACCEPTED' ? 'اعتماد انحراف تشغيلة' : 'رفض انحراف تشغيلة',
        entityType: 'BATCH_DEVIATION', entityId: id, password: input.signaturePassword, content: note,
        decision: input.status,
      });
      this.ctx.audit(
        input.status === 'ACCEPTED' ? 'اعتماد انحراف تشغيلة' : 'رفض انحراف تشغيلة',
        id,
        { batchId: row.batch_id, parameter: row.parameter_name, note },
      );
      // Releasing the hold only when nothing is left open for the batch.
      const open = db.query<{ n: number }>(
        `SELECT COUNT(*) AS n FROM manufacturing_batch_deviations WHERE batch_id = ? AND status = 'OPEN'`, [row.batch_id],
      )[0];
      if (Number(open?.n) === 0) {
        db.run(
          `UPDATE manufacturing_batch_records
           SET hold_released_at = COALESCE(hold_released_at, ?), updated_at = ?
           WHERE id = ? AND hold_at IS NOT NULL`,
          [new Date().toISOString(), new Date().toISOString(), row.batch_id],
        );
      }
    });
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
    const deviations = this.ctx.db.query<any>(
      'SELECT * FROM manufacturing_batch_deviations WHERE batch_id = ? ORDER BY created_at, id',
      [row.id],
    ).map((deviation) => this.mapDeviation(deviation));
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
      holdAt: row.hold_at ?? null,
      holdReleasedAt: row.hold_released_at ?? null,
      holdReason: row.hold_reason ?? null,
      reworkFlag: Number(row.rework_flag) === 1,
      reworkNotes: row.rework_notes ?? null,
      readings,
      genealogy,
      deviations,
    };
  }

  // ── EBR completion: reconciliation, certificate, audit trail ─────────────

  /** Material reconciliation at close: recipe requirement vs genealogy consumption. */
  public getBatchMaterialReconciliation(batchId: string): Array<{
    componentProductId: string; productName: string | null;
    requiredQty: number; consumedQty: number; varianceQty: number; variancePercent: number | null;
  }> {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.quality.manage']);
    const batch = this.requireBatchScope(batchId, actor);
    const record = this.getBatchRecord(batchId);
    if (!record) throw new Error('سجل التشغيلة غير موجود.');
    const yieldFactor = record.actualYield > 0 ? record.actualYield : 1;
    const recipeItems = batch.recipe_id
      ? this.ctx.db.query<any>('SELECT * FROM manufacturing_recipe_items WHERE recipe_id = ?', [batch.recipe_id])
      : [];
    const consumed = new Map<string, number>();
    for (const item of record.genealogy) {
      consumed.set(item.componentProductId, (consumed.get(item.componentProductId) ?? 0) + item.quantity);
    }
    const productIds = new Set<string>([...recipeItems.map((i) => i.component_product_id), ...consumed.keys()]);
    return [...productIds].map((productId) => {
      const required = recipeItems.filter((i) => i.component_product_id === productId)
        .reduce((sum, i) => sum + (Number(i.quantity) || 0), 0) * yieldFactor;
      const used = consumed.get(productId) ?? 0;
      const variance = Math.round((used - required) * 10000) / 10000;
      const productName = this.ctx.db.query<{ name: string }>('SELECT name FROM products WHERE id = ?', [productId])[0]?.name ?? null;
      return {
        componentProductId: productId, productName,
        requiredQty: Math.round(required * 10000) / 10000,
        consumedQty: Math.round(used * 10000) / 10000,
        varianceQty: variance,
        variancePercent: required > 0 ? Math.round((variance / required) * 10000) / 100 : null,
      };
    }).sort((a, b) => Math.abs(b.varianceQty) - Math.abs(a.varianceQty));
  }

  /** Release certificate for a RELEASED batch, tied to the audit chain. */
  public getBatchCertificate(batchId: string): {
    certificateNumber: string; batchNumber: string; productId: string; productName: string | null;
    productionOrderId: string; recipeId: string | null;
    expectedYield: number; actualYield: number; yieldPercent: number | null; scrapQty: number;
    approvedBy: string | null; approvedByName: string | null; approvedAt: string | null;
    deviations: number; acceptedDeviations: number; auditHeadHash: string | null;
  } {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.quality.manage']);
    const batch = this.requireBatchScope(batchId, actor);
    if (String(batch.status) !== 'RELEASED') throw new Error('لا تصدر الشهادة إلا لدفعة مُفرج عنها (RELEASED).');
    const record = this.getBatchRecord(batchId)!;
    const productName = this.ctx.db.query<{ name: string }>('SELECT name FROM products WHERE id = ?', [batch.product_id])[0]?.name ?? null;
    const approvedByName = batch.approved_by
      ? this.ctx.db.query<{ name: string }>('SELECT full_name AS name FROM users WHERE id = ?', [batch.approved_by])[0]?.name ?? null
      : null;
    let auditHeadHash: string | null = null;
    try { auditHeadHash = this.ctx.db.query<any>('SELECT record_hash AS hash FROM audit_logs ORDER BY rowid DESC LIMIT 1')[0]?.hash ?? null; } catch { auditHeadHash = null; }
    const yieldBase = record.expectedYield;
    return {
      certificateNumber: `CERT-${batch.batch_number}-${String(batch.approved_at ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10)}`,
      batchNumber: batch.batch_number, productId: batch.product_id, productName,
      productionOrderId: batch.production_order_id, recipeId: batch.recipe_id,
      expectedYield: record.expectedYield, actualYield: record.actualYield,
      yieldPercent: yieldBase > 0 ? Math.round((record.actualYield / yieldBase) * 10000) / 100 : null,
      scrapQty: record.scrapQty,
      approvedBy: batch.approved_by ?? null, approvedByName, approvedAt: batch.approved_at ?? null,
      deviations: record.deviations.length,
      acceptedDeviations: record.deviations.filter((d) => d.status === 'ACCEPTED').length,
      auditHeadHash,
    };
  }

  /** Full electronic audit trail of a batch (record + readings + deviations). */
  public getBatchAuditTrail(batchId: string): Array<{
    id: string; action: string; userName: string | null; createdAt: string; newValues: string | null;
    oldValues: string | null; reason: string | null; source: string; status: string;
    approvalReference: string | null; siteId: string | null; entityType: string | null;
  }> {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.quality.view', 'manufacturing.quality.manage']);
    this.requireBatchScope(batchId, actor);
    const ids = [batchId];
    try {
      ids.push(...this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_batch_deviations WHERE batch_id = ?', [batchId]).map((r) => r.id));
      ids.push(...this.ctx.db.query<{ id: string }>('SELECT id FROM manufacturing_batch_readings WHERE batch_id = ?', [batchId]).map((r) => r.id));
    } catch { /* optional */ }
    return this.ctx.db.query<any>(
      `SELECT id, action, user_name AS userName, created_at AS createdAt, new_values AS newValues,
              old_values AS oldValues, reason, COALESCE(source, 'APP') AS source,
              COALESCE(status, 'SUCCESS') AS status, approval_reference AS approvalReference,
              site_id AS siteId, entity_type AS entityType
       FROM audit_logs WHERE record_id IN (${ids.map(() => '?').join(', ')})
       ORDER BY created_at DESC LIMIT 300`,
      ids,
    );
  }

  private mapDeviation(row: any): BatchDeviation {
    return {
      id: row.id,
      batchId: row.batch_id,
      readingId: row.reading_id ?? null,
      phaseName: row.phase_name,
      parameterName: row.parameter_name,
      expectedMin: row.expected_min == null ? null : Number(row.expected_min),
      expectedMax: row.expected_max == null ? null : Number(row.expected_max),
      unit: row.unit ?? null,
      actualValue: row.actual_value == null ? null : Number(row.actual_value),
      actualText: row.actual_text ?? null,
      reason: row.reason,
      status: row.status,
      resolvedBy: row.resolved_by ?? null,
      resolvedAt: row.resolved_at ?? null,
      resolutionNote: row.resolution_note ?? null,
      createdAt: row.created_at,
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
      parameters: this.ctx.db.query<any>(
        'SELECT * FROM manufacturing_recipe_parameters WHERE recipe_id = ? ORDER BY sequence, phase_name, parameter_name',
        [row.id],
      ).map((spec) => ({
        id: spec.id,
        phaseName: spec.phase_name,
        parameterName: spec.parameter_name,
        minValue: spec.min_value == null ? null : Number(spec.min_value),
        maxValue: spec.max_value == null ? null : Number(spec.max_value),
        unit: spec.unit ?? null,
        required: Number(spec.is_required) === 1,
        sequence: Number(spec.sequence) || 0,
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
