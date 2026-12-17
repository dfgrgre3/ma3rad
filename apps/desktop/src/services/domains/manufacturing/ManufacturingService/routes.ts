import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import { assertWorkCenterEligible } from './workCenters';
import type {
  CreateManufacturingRouteDTO,
  BomOperationInput,
  ManufacturingRoute,
  ManufacturingRouteOperation,
} from './types';

const routeId = () => `mroute_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const operationId = () => `mrop_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

export class ManufacturingRoutesModule {
  private readonly ctx: ManufacturingContext;

  constructor(ctx: ManufacturingContext) {
    this.ctx = ctx;
  }

  private loadOperations(id: string): ManufacturingRouteOperation[] {
    return this.ctx.db.query<ManufacturingRouteOperation>(
      `SELECT o.id, o.route_id AS routeId, o.work_center_id AS workCenterId,
              w.name AS workCenterName, o.sequence, o.minutes_per_unit AS minutesPerUnit,
              o.operation_name AS operationName, o.setup_minutes AS setupMinutes,
              o.labor_count AS laborCount, o.skill_required AS skillRequired,
              o.tools, o.safety_instructions AS safetyInstructions, o.qc_points AS qcPoints,
              o.instructions, o.machine_id AS machineId, m.name AS machineName,
              0 AS routingApproved, o.created_at AS createdAt
       FROM manufacturing_route_operations o
       LEFT JOIN work_centers w ON w.id = o.work_center_id
       LEFT JOIN work_centers m ON m.id = o.machine_id
       WHERE o.route_id = ?
       ORDER BY o.sequence, o.created_at`,
      [id]
    );
  }

  private loadRoute(id: string): ManufacturingRoute | null {
    const scope = this.ctx.branchAccess.sqlScope('r.branch_id');
    return this.ctx.db.query<ManufacturingRoute>(
      `SELECT r.id, r.family_id AS familyId, r.code, r.name, r.version, r.status,
              r.notes, r.created_by AS createdBy, r.created_at AS createdAt,
              r.updated_at AS updatedAt, COUNT(o.id) AS operationsCount
       FROM manufacturing_routes r
       LEFT JOIN manufacturing_route_operations o ON o.route_id = r.id
       WHERE r.id = ? AND ${scope.clause}
       GROUP BY r.id`,
      [id, ...scope.params]
    )[0] || null;
  }

  public getManufacturingRoutes(): ManufacturingRoute[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    const scope = this.ctx.branchAccess.sqlScope('r.branch_id', undefined, actor);
    return this.ctx.db.query<ManufacturingRoute>(
      `SELECT r.id, r.family_id AS familyId, r.code, r.name, r.version, r.status,
              r.notes, r.created_by AS createdBy, r.created_at AS createdAt,
              r.updated_at AS updatedAt, COUNT(o.id) AS operationsCount
       FROM manufacturing_routes r
       LEFT JOIN manufacturing_route_operations o ON o.route_id = r.id
       WHERE ${scope.clause}
       GROUP BY r.id
       ORDER BY r.name, r.family_id, r.version DESC`,
      scope.params
    );
  }

  public getManufacturingRoute(id: string): ManufacturingRoute & { operations: ManufacturingRouteOperation[] } {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.bom.view']);
    const route = this.loadRoute(id);
    if (!route) throw new Error('مسار التصنيع غير موجود.');
    return { ...route, operations: this.loadOperations(id) };
  }

  public createManufacturingRoute(input: CreateManufacturingRouteDTO): ManufacturingRoute {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const code = input.code?.trim().toUpperCase();
    const name = input.name?.trim();
    if (!code) throw new Error('رمز المسار مطلوب.');
    if (!name) throw new Error('اسم المسار مطلوب.');
    if (this.ctx.db.query<{ id: string }>(
      'SELECT id FROM manufacturing_routes WHERE code = ? LIMIT 1',
      [code]
    )[0]) throw new Error('رمز مسار التصنيع مستخدم بالفعل.');

    const id = routeId();
    const now = new Date().toISOString();
    const branchId = this.ctx.branchAccess.getDefaultAccessibleBranchId(actor);
    const siteId = this.ctx.siteIdForBranch(branchId);
    const companyId = this.ctx.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId],
    )[0]?.companyId ?? null;
    this.ctx.db.run(
      `INSERT INTO manufacturing_routes
        (id, family_id, code, name, version, status, notes, branch_id, site_id, company_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, '1.0', 'DRAFT', ?, ?, ?, ?, ?, ?, ?)`,
      [id, id, code, name, input.notes?.trim() || null, branchId, siteId, companyId, actor.id, now, now]
    );
    this.ctx.audit('إنشاء مسار تصنيع', id, { code, version: '1.0' });
    return this.loadRoute(id)!;
  }

  public async createManufacturingRouteRevision(sourceId: string): Promise<ManufacturingRoute> {
    this.ctx.guardWrites();
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const source = this.loadRoute(sourceId);
    if (!source) throw new Error('مسار التصنيع غير موجود.');
    if (source.status === 'DRAFT') throw new Error('اعتمد الإصدار الحالي أو أرشفه قبل إنشاء إصدار جديد.');
    if (this.ctx.db.query<{ id: string }>(
      `SELECT id FROM manufacturing_routes WHERE family_id = ? AND status = 'DRAFT' LIMIT 1`,
      [source.familyId]
    )[0]) throw new Error('يوجد إصدار مسودة لهذا المسار بالفعل.');

    const versions = this.ctx.db.query<{ version: string }>(
      'SELECT version FROM manufacturing_routes WHERE family_id = ?',
      [source.familyId]
    ).map((row) => row.version);
    const latestParts = versions
      .map((version) => version.split('.').map(Number))
      .filter((parts) => parts.length > 0 && parts.every(Number.isFinite))
      .sort((a, b) => {
        const length = Math.max(a.length, b.length);
        for (let index = 0; index < length; index += 1) {
          const difference = (a[index] || 0) - (b[index] || 0);
          if (difference) return difference;
        }
        return 0;
      });
    const latestVersionParts = latestParts.length > 0 ? latestParts[latestParts.length - 1] : [1, 0];
    latestVersionParts[latestVersionParts.length - 1] = (latestVersionParts[latestVersionParts.length - 1] || 0) + 1;
    const version = latestVersionParts.join('.');
    const id = routeId();
    const now = new Date().toISOString();
    const operations = this.loadOperations(sourceId);
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run(
        `INSERT INTO manufacturing_routes
          (id, family_id, code, name, version, status, notes, branch_id, site_id, company_id, created_by, created_at, updated_at)
         SELECT ?, family_id, code, name, ?, 'DRAFT', notes, branch_id, site_id, company_id, ?, ?, ?
         FROM manufacturing_routes WHERE id = ?`,
        [id, version, actor.id, now, now, sourceId]
      );
      operations.forEach((op, index) => {
        this.insertOperation(db, id, {
          workCenterId: op.workCenterId,
          operationName: op.operationName || undefined,
          minutesPerUnit: Number(op.minutesPerUnit),
          setupMinutes: Number(op.setupMinutes || 0),
          laborCount: Number(op.laborCount || 0),
          skillRequired: op.skillRequired || undefined,
          tools: op.tools || undefined,
          safetyInstructions: op.safetyInstructions || undefined,
          qcPoints: op.qcPoints || undefined,
          instructions: op.instructions || undefined,
          machineId: op.machineId || undefined,
        }, index, now);
      });
    });
    this.ctx.audit('إنشاء إصدار مسار تصنيع', id, { familyId: source.familyId, version });
    return this.loadRoute(id)!;
  }

  private insertOperation(
    db: { run: (sql: string, params: any[]) => void; query: <T = any>(sql: string, params?: any[]) => T[] },
    id: string,
    operation: BomOperationInput,
    sequence: number,
    now: string
  ): void {
    const route = db.query<{ branchId: string | null }>(
      'SELECT branch_id AS branchId FROM manufacturing_routes WHERE id = ?', [id],
    )[0];
    if (!route) throw new Error('مسار التصنيع غير موجود.');
    if (!route.branchId) throw new Error('مسار التصنيع غير مرتبط بفرع صالح.');
    const actor = this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const workCenter = db.query<{ id: string; branchId: string | null }>(
      'SELECT id, branch_id AS branchId FROM work_centers WHERE id = ? AND is_active = 1',
      [operation.workCenterId]
    )[0];
    if (!workCenter) throw new Error('مركز العمل المحدد في المسار غير موجود أو غير نشط.');
    assertWorkCenterEligible(this.ctx, operation.workCenterId, { skillRequired: operation.skillRequired, operators: operation.laborCount });
    if (!workCenter.branchId) throw new Error('مركز العمل غير مرتبط بفرع صالح.');
    this.ctx.branchAccess.requireBranchAccess(workCenter.branchId, actor);
    if (workCenter.branchId !== route.branchId) throw new Error('مركز العمل لا يتبع نطاق مسار التصنيع.');
    const minutes = Number(operation.minutesPerUnit);
    const setup = Number(operation.setupMinutes || 0);
    if (!Number.isFinite(minutes) || minutes < 0) throw new Error('زمن العملية لكل وحدة يجب أن يكون رقماً غير سالب.');
    if (!Number.isFinite(setup) || setup < 0) throw new Error('زمن التجهيز يجب أن يكون رقماً غير سالب.');
    if (operation.machineId && !db.query<{ id: string; branchId: string | null }>(
      'SELECT id, branch_id AS branchId FROM work_centers WHERE id = ? AND is_active = 1',
      [operation.machineId]
    )[0]) throw new Error('الماكينة المحددة في المسار غير موجودة أو غير نشطة.');
    if (operation.machineId) {
      const machine = db.query<{ branchId: string | null }>(
        'SELECT branch_id AS branchId FROM work_centers WHERE id = ?', [operation.machineId],
      )[0];
      if (!machine?.branchId) throw new Error('الماكينة غير مرتبطة بفرع صالح.');
      this.ctx.branchAccess.requireBranchAccess(machine.branchId, actor);
      if (machine?.branchId !== route.branchId) throw new Error('الماكينة لا تتبع نطاق مسار التصنيع.');
    }

    db.run(
      `INSERT INTO manufacturing_route_operations
        (id, route_id, work_center_id, sequence, minutes_per_unit, operation_name,
         setup_minutes, labor_count, skill_required, tools, safety_instructions,
         qc_points, instructions, machine_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        operationId(), id, operation.workCenterId, sequence, minutes,
        operation.operationName?.trim() || null, setup,
        Math.max(0, Math.floor(Number(operation.laborCount) || 0)),
        operation.skillRequired?.trim() || null, operation.tools?.trim() || null,
        operation.safetyInstructions?.trim() || null, operation.qcPoints?.trim() || null,
        operation.instructions?.trim() || null, operation.machineId?.trim() || null, now,
      ]
    );
  }

  public async setManufacturingRouteOperations(id: string, operations: BomOperationInput[]): Promise<ManufacturingRouteOperation[]> {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const route = this.loadRoute(id);
    if (!route) throw new Error('مسار التصنيع غير موجود.');
    if (route.status !== 'DRAFT') throw new Error('لا يمكن تعديل عمليات إصدار مسار معتمد.');
    if (!Array.isArray(operations)) throw new Error('قائمة عمليات المسار غير صالحة.');
    const now = new Date().toISOString();
    await this.ctx.db.executeDurableTransaction(async (db) => {
      db.run('DELETE FROM manufacturing_route_operations WHERE route_id = ?', [id]);
      operations.forEach((operation, index) => this.insertOperation(db, id, operation, index, now));
      db.run('UPDATE manufacturing_routes SET updated_at = ? WHERE id = ?', [now, id]);
    });
    this.ctx.audit('تحديث عمليات مسار تصنيع', id, { operations: operations.length });
    return this.loadOperations(id);
  }

  public approveManufacturingRoute(id: string): ManufacturingRoute {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const route = this.loadRoute(id);
    if (!route) throw new Error('مسار التصنيع غير موجود.');
    if (route.status !== 'DRAFT') throw new Error('إصدار المسار ليس مسودة.');
    if (this.loadOperations(id).length === 0) throw new Error('أضف عملية واحدة على الأقل قبل اعتماد المسار.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE manufacturing_routes SET status = 'ACTIVE', updated_at = ? WHERE id = ? AND status = 'DRAFT'`,
      [now, id]
    );
    this.ctx.audit('اعتماد إصدار مسار تصنيع', id, { version: route.version });
    return this.loadRoute(id)!;
  }

  public archiveManufacturingRoute(id: string): ManufacturingRoute {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const route = this.loadRoute(id);
    if (!route) throw new Error('مسار التصنيع غير موجود.');
    if (route.status !== 'ACTIVE') throw new Error('يمكن أرشفة إصدار مسار معتمد فقط.');
    if (this.ctx.db.query<{ bomId: string }>(
      'SELECT bom_id AS bomId FROM manufacturing_bom_routes WHERE route_id = ? LIMIT 1',
      [id]
    )[0]) throw new Error('لا يمكن أرشفة إصدار مسار مرتبط بقائمة مواد.');
    this.ctx.db.run(
      `UPDATE manufacturing_routes SET status = 'ARCHIVED', updated_at = ? WHERE id = ?`,
      [new Date().toISOString(), id]
    );
    this.ctx.audit('أرشفة إصدار مسار تصنيع', id, { version: route.version });
    return this.loadRoute(id)!;
  }

  public assignManufacturingRouteToBom(bomId: string, routeId: string | null): void {
    this.ctx.guardWrites();
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.bom.manage']);
    const bom = this.ctx.db.query<{ id: string; productId: string; status: string }>(
      `SELECT id, product_id AS productId, status FROM bills_of_materials WHERE id = ?`,
      [bomId]
    )[0];
    if (!bom) throw new Error('قائمة المواد غير موجودة.');
    if (bom.status !== 'DRAFT') throw new Error('لا يمكن تغيير المسار المرتبط إلا على BOM مسودة.');
    if (!routeId) {
      this.ctx.db.run('DELETE FROM manufacturing_bom_routes WHERE bom_id = ?', [bomId]);
      this.ctx.audit('فصل مسار التصنيع عن BOM', bomId);
      return;
    }

    const route = routeId ? this.loadRoute(routeId) : null;
    if (!route || route.status !== 'ACTIVE') throw new Error('يجب اختيار إصدار مسار معتمد.');
    const now = new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO manufacturing_bom_routes (bom_id, route_id, created_at, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(bom_id) DO UPDATE SET route_id = excluded.route_id, updated_at = excluded.updated_at`,
      [bomId, routeId, now, now]
    );
    this.ctx.audit('ربط مسار تصنيع بـBOM', bomId, { routeId });
  }

  public loadActiveAssignedOperations(bomId: string): ManufacturingRouteOperation[] | null {
    const scope = this.ctx.branchAccess.sqlScope('r.branch_id');
    const route = this.ctx.db.query<{ id: string }>(
      `SELECT r.id
       FROM manufacturing_bom_routes a
       JOIN manufacturing_routes r ON r.id = a.route_id
       WHERE a.bom_id = ? AND r.status = 'ACTIVE' AND ${scope.clause}`,
      [bomId, ...scope.params]
    )[0];
    return route ? this.loadOperations(route.id) : null;
  }
}
