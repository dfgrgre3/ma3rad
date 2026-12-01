import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';

/**
 * BI-03 — report designer.
 *
 * Users compose reports declaratively (source + dimensions + measures +
 * filters + sort). Nothing the user types is ever placed into SQL text: the
 * source registry below is the only origin of table/column expressions, user
 * values are always bound parameters, and every definition is re-validated
 * against the registry on save AND on every run. Row scope follows the same
 * branch scope as the underlying domain.
 *
 * Lifecycle: DRAFT -> (successful test run) -> PUBLISHED <-> SUSPENDED.
 * Editing a published report returns it to DRAFT and clears its test.
 */

export type FieldType = 'text' | 'number' | 'date';
export type Aggregate = 'SUM' | 'COUNT' | 'AVG' | 'MIN' | 'MAX';
export type FilterOp = '=' | '!=' | '>' | '>=' | '<' | '<=' | 'CONTAINS' | 'IN';
export type DesignStatus = 'DRAFT' | 'PUBLISHED' | 'SUSPENDED';
export type Schedule = 'NONE' | 'DAILY' | 'WEEKLY' | 'MONTHLY';

interface FieldDef { label: string; type: FieldType; expr: string }
interface SourceDef {
  label: string;
  permission: string;
  from: string;
  baseWhere: string;
  scopeExpr: string;
  fields: Record<string, FieldDef>;
}

const SOURCES: Record<string, SourceDef> = {
  sales_lines: {
    label: 'بنود المبيعات',
    permission: 'reports.sales.view',
    from: `sales_invoice_items i
           JOIN sales_invoices si ON si.id = i.invoice_id
           JOIN warehouses w ON w.id = si.warehouse_id
           LEFT JOIN customers c ON c.id = si.customer_id`,
    baseWhere: `si.invoice_status != 'VOID'`,
    scopeExpr: 'w.branch_id',
    fields: {
      date: { label: 'التاريخ', type: 'date', expr: 'si.date' },
      month: { label: 'الشهر', type: 'text', expr: 'substr(si.date, 1, 7)' },
      invoice: { label: 'رقم الفاتورة', type: 'text', expr: 'si.invoice_number' },
      customer: { label: 'العميل', type: 'text', expr: 'c.name' },
      product: { label: 'الصنف', type: 'text', expr: 'i.product_name' },
      sku: { label: 'كود الصنف', type: 'text', expr: 'i.product_sku' },
      warehouse: { label: 'المخزن', type: 'text', expr: 'w.name' },
      qty: { label: 'الكمية', type: 'number', expr: 'i.quantity_m2' },
      revenue: { label: 'الإيراد', type: 'number', expr: 'i.total_price / 100.0' },
      cost: { label: 'التكلفة', type: 'number', expr: 'i.total_cost / 100.0' },
      profit: { label: 'الربح', type: 'number', expr: 'i.profit / 100.0' },
    },
  },
  stock_balances: {
    label: 'أرصدة المخزون',
    permission: 'reports.inventory.view',
    from: `warehouse_stock ws
           JOIN products p ON p.id = ws.product_id
           JOIN warehouses w ON w.id = ws.warehouse_id`,
    baseWhere: '1 = 1',
    scopeExpr: 'w.branch_id',
    fields: {
      product: { label: 'الصنف', type: 'text', expr: 'p.name' },
      sku: { label: 'كود الصنف', type: 'text', expr: 'p.sku' },
      warehouse: { label: 'المخزن', type: 'text', expr: 'w.name' },
      onHand: { label: 'الرصيد', type: 'number', expr: 'ws.quantity_m2' },
      reserved: { label: 'المحجوز', type: 'number', expr: 'ws.reserved_m2' },
      available: { label: 'المتاح', type: 'number', expr: 'ws.quantity_m2 - ws.reserved_m2' },
    },
  },
  production_orders: {
    label: 'أوامر الإنتاج',
    permission: 'manufacturing.view',
    from: `production_orders po JOIN products p ON p.id = po.product_id`,
    baseWhere: '1 = 1',
    scopeExpr: 'po.branch_id',
    fields: {
      orderNumber: { label: 'رقم الأمر', type: 'text', expr: 'po.order_number' },
      product: { label: 'المنتج', type: 'text', expr: 'p.name' },
      status: { label: 'الحالة', type: 'text', expr: 'po.status' },
      priority: { label: 'الأولوية', type: 'text', expr: 'po.priority' },
      dueDate: { label: 'تاريخ الاستحقاق', type: 'date', expr: 'po.due_date' },
      month: { label: 'شهر الاستحقاق', type: 'text', expr: 'substr(COALESCE(po.due_date, po.created_at), 1, 7)' },
      quantity: { label: 'الكمية المخططة', type: 'number', expr: 'po.quantity' },
      produced: { label: 'الكمية المنتجة', type: 'number', expr: 'po.produced_qty' },
      remaining: { label: 'المتبقي', type: 'number', expr: 'po.quantity - po.produced_qty' },
    },
  },
  breakdowns: {
    label: 'بلاغات الأعطال',
    permission: 'operations.view',
    from: `cmms_breakdowns b LEFT JOIN cmms_assets a ON a.id = b.asset_id`,
    baseWhere: `b.status != 'CANCELLED'`,
    scopeExpr: 'b.branch_id',
    fields: {
      reportNumber: { label: 'رقم البلاغ', type: 'text', expr: 'b.report_number' },
      asset: { label: 'المعدة', type: 'text', expr: `COALESCE(a.name, 'غير محدد')` },
      faultType: { label: 'نوع العطل', type: 'text', expr: `COALESCE(NULLIF(TRIM(b.fault_type), ''), 'غير مصنف')` },
      severity: { label: 'الخطورة', type: 'text', expr: 'b.severity' },
      status: { label: 'الحالة', type: 'text', expr: 'b.status' },
      reportedAt: { label: 'تاريخ البلاغ', type: 'date', expr: 'substr(b.reported_at, 1, 10)' },
      month: { label: 'الشهر', type: 'text', expr: 'substr(b.reported_at, 1, 7)' },
    },
  },
};

const AGGS: Aggregate[] = ['SUM', 'COUNT', 'AVG', 'MIN', 'MAX'];
const OPS_BY_TYPE: Record<FieldType, FilterOp[]> = {
  text: ['=', '!=', 'CONTAINS', 'IN'],
  number: ['=', '!=', '>', '>=', '<', '<='],
  date: ['=', '>=', '<='],
};
const MAX_DIMS = 4;
const MAX_MEASURES = 6;
const MAX_FILTERS = 8;
const MAX_LIMIT = 5000;
const DEFAULT_LIMIT = 1000;

export interface ReportDefinition {
  source: string;
  dimensions: string[];
  measures: Array<{ field: string; agg: Aggregate }>;
  filters: Array<{ field: string; op: FilterOp; value: string | number | Array<string | number> }>;
  sort?: { key: string; dir: 'ASC' | 'DESC' };
  limit?: number;
}

export interface ReportColumn { key: string; label: string; type: FieldType }
export interface ReportResult { columns: ReportColumn[]; rows: Array<Record<string, string | number | null>>; truncated: boolean; durationMs: number }

export interface ReportDesign {
  id: string;
  name: string;
  description: string | null;
  source: string;
  sourceLabel: string;
  definition: ReportDefinition;
  status: DesignStatus;
  testedAt: string | null;
  schedule: Schedule;
  nextRunAt: string | null;
  ownerId: string;
  ownerName: string | null;
  isMine: boolean;
  lastRun: { status: 'OK' | 'ERROR'; runAt: string; rowCount: number; error: string | null } | null;
  updatedAt: string;
}

export interface SourceCatalogEntry {
  key: string; label: string; allowed: boolean;
  fields: Array<{ key: string; label: string; type: FieldType }>;
}

const measureKey = (m: { field: string; agg: Aggregate }) => `${m.agg.toLowerCase()}_${m.field}`;

export class ReportDesignerService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private actor() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'reports.custom.view');
    return actor;
  }

  private can(permission: string): boolean {
    try { PermissionService.require(AuthService.requireAuth(), permission); return true; } catch { return false; }
  }

  /** Sources and fields offered by the designer (allowed = user holds the source permission). */
  public getCatalog(): SourceCatalogEntry[] {
    this.actor();
    return Object.entries(SOURCES).map(([key, s]) => ({
      key, label: s.label, allowed: this.can(s.permission),
      fields: Object.entries(s.fields).map(([fk, f]) => ({ key: fk, label: f.label, type: f.type })),
    }));
  }

  private requireSource(key: string): SourceDef {
    const s = SOURCES[key];
    if (!s) throw new Error('مصدر البيانات غير معتمد.');
    if (!this.can(s.permission)) throw new Error('ليس لديك صلاحية على مصدر البيانات هذا.');
    return s;
  }

  /** Strict validation against the registry; returns a normalized copy. */
  public validate(def: ReportDefinition): ReportDefinition {
    const src = this.requireSource(def?.source);
    const dimensions = [...new Set(def.dimensions || [])];
    const measures = def.measures || [];
    const filters = def.filters || [];
    if (dimensions.length > MAX_DIMS) throw new Error(`الحد الأقصى ${MAX_DIMS} أبعاد.`);
    if (measures.length > MAX_MEASURES) throw new Error(`الحد الأقصى ${MAX_MEASURES} مقاييس.`);
    if (filters.length > MAX_FILTERS) throw new Error(`الحد الأقصى ${MAX_FILTERS} شروط.`);
    if (dimensions.length === 0 && measures.length === 0) throw new Error('اختر حقلًا واحدًا على الأقل.');
    for (const d of dimensions) if (!src.fields[d]) throw new Error(`حقل غير معتمد: ${d}`);
    const seen = new Set<string>();
    for (const m of measures) {
      const f = src.fields[m.field];
      if (!f) throw new Error(`حقل غير معتمد: ${m.field}`);
      if (!AGGS.includes(m.agg)) throw new Error('دالة تجميع غير معتمدة.');
      if (m.agg !== 'COUNT' && f.type !== 'number') throw new Error(`الدالة ${m.agg} تتطلب حقلًا رقميًا (${f.label}).`);
      const k = measureKey(m);
      if (seen.has(k)) throw new Error('مقياس مكرر.');
      seen.add(k);
    }
    const normFilters = filters.map((flt) => {
      const f = src.fields[flt.field];
      if (!f) throw new Error(`حقل غير معتمد: ${flt.field}`);
      if (!OPS_BY_TYPE[f.type].includes(flt.op)) throw new Error(`العملية ${flt.op} غير مسموحة على ${f.label}.`);
      const check = (v: unknown): string | number => {
        if (f.type === 'number') {
          const n = Number(v);
          if (v === '' || v === null || !Number.isFinite(n)) throw new Error(`قيمة رقمية غير صالحة في ${f.label}.`);
          return n;
        }
        const s = String(v ?? '');
        if (f.type === 'date' && !/^\d{4}-\d{2}-\d{2}$/.test(s)) throw new Error(`تاريخ غير صالح في ${f.label}.`);
        if (s.length === 0 || s.length > 100) throw new Error(`قيمة غير صالحة في ${f.label}.`);
        return s;
      };
      if (flt.op === 'IN') {
        const arr = Array.isArray(flt.value) ? flt.value : String(flt.value).split(',').map((x) => x.trim()).filter(Boolean);
        if (arr.length === 0 || arr.length > 20) throw new Error('قائمة IN بين 1 و20 قيمة.');
        return { field: flt.field, op: flt.op, value: arr.map(check) };
      }
      return { field: flt.field, op: flt.op, value: check(Array.isArray(flt.value) ? flt.value[0] : flt.value) };
    });
    const sortKeys = new Set<string>([...dimensions, ...measures.map(measureKey)]);
    if (def.sort && !sortKeys.has(def.sort.key)) throw new Error('حقل الفرز يجب أن يكون ضمن المخرجات.');
    const limit = Math.floor(Number(def.limit ?? DEFAULT_LIMIT));
    if (!Number.isFinite(limit) || limit < 1 || limit > MAX_LIMIT) throw new Error(`الحد بين 1 و${MAX_LIMIT} صفًا.`);
    return {
      source: def.source, dimensions, measures: measures.map((m) => ({ field: m.field, agg: m.agg })),
      filters: normFilters,
      sort: def.sort ? { key: def.sort.key, dir: def.sort.dir === 'DESC' ? 'DESC' : 'ASC' } : undefined, limit,
    };
  }

  /** Execute a (validated) definition under the caller's branch scope. */
  public execute(rawDef: ReportDefinition, opts: { limit?: number } = {}): ReportResult {
    const actor = this.actor();
    const def = this.validate(rawDef);
    const src = SOURCES[def.source];
    const started = Date.now();
    const scope = this.branchAccess.sqlScope(src.scopeExpr, undefined, actor);
    const params: Array<string | number> = [];
    const where: string[] = [src.baseWhere, scope.clause];
    params.push(...scope.params);
    for (const flt of def.filters) {
      const expr = src.fields[flt.field].expr;
      if (flt.op === 'IN') {
        const arr = flt.value as Array<string | number>;
        where.push(`${expr} IN (${arr.map(() => '?').join(',')})`);
        params.push(...arr);
      } else if (flt.op === 'CONTAINS') {
        where.push(`${expr} LIKE ? ESCAPE '\\'`);
        params.push(`%${String(flt.value).replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`);
      } else {
        where.push(`${expr} ${flt.op} ?`);
        params.push(flt.value as string | number);
      }
    }
    const aggregated = def.measures.length > 0;
    const selects: string[] = def.dimensions.map((d) => `${src.fields[d].expr} AS "${d}"`);
    for (const m of def.measures) {
      const expr = m.agg === 'COUNT' ? `COUNT(${src.fields[m.field].expr})` : `${m.agg}(${src.fields[m.field].expr})`;
      selects.push(`${expr} AS "${measureKey(m)}"`);
    }
    const limit = Math.min(def.limit ?? DEFAULT_LIMIT, opts.limit ?? MAX_LIMIT);
    const outputKeys = [...def.dimensions, ...def.measures.map(measureKey)];
    const pos = (key: string) => outputKeys.indexOf(key) + 1;
    const sql = `SELECT ${selects.join(', ')} FROM ${src.from} WHERE ${where.join(' AND ')}`
      + (aggregated && def.dimensions.length ? ` GROUP BY ${def.dimensions.map((d) => pos(d)).join(', ')}` : '')
      + (def.sort ? ` ORDER BY ${pos(def.sort.key)} ${def.sort.dir}` : (def.dimensions.length ? ` ORDER BY 1 ASC` : ''))
      + ` LIMIT ${limit + 1}`;
    const raw = this.db.query<any>(sql, params);
    const truncated = raw.length > limit;
    const rows = raw.slice(0, limit).map((r) => {
      const o: Record<string, string | number | null> = {};
      for (const k of Object.keys(r)) {
        const v = r[k];
        o[k] = typeof v === 'number' ? Math.round(v * 1000) / 1000 : (v ?? null);
      }
      return o;
    });
    const columns: ReportColumn[] = [
      ...def.dimensions.map((d) => ({ key: d, label: src.fields[d].label, type: src.fields[d].type })),
      ...def.measures.map((m) => ({
        key: measureKey(m), label: `${src.fields[m.field].label} (${m.agg})`, type: 'number' as FieldType,
      })),
    ];
    return { columns, rows, truncated, durationMs: Date.now() - started };
  }

  // ── Persistence ────────────────────────────────────────────────────────────

  private mapDesign(r: any, userId: string): ReportDesign {
    const last = this.db.query<any>(
      `SELECT status, run_at, row_count, error FROM report_runs WHERE design_id = ? ORDER BY run_at DESC, rowid DESC LIMIT 1`, [r.id])[0];
    return {
      id: r.id, name: r.name, description: r.description ?? null, source: r.source,
      sourceLabel: SOURCES[r.source]?.label || r.source, definition: JSON.parse(r.definition_json),
      status: r.status, testedAt: r.tested_at ?? null, schedule: r.schedule, nextRunAt: r.next_run_at ?? null,
      ownerId: r.owner_id, ownerName: r.owner_name ?? null, isMine: r.owner_id === userId,
      lastRun: last ? { status: last.status, runAt: last.run_at, rowCount: last.row_count, error: last.error ?? null } : null,
      updatedAt: r.updated_at,
    };
  }

  /** My reports plus other users' PUBLISHED reports on sources I may read. */
  public getDesigns(): ReportDesign[] {
    const actor = this.actor();
    return this.db.query<any>(
      `SELECT * FROM report_designs WHERE owner_id = ? OR status = 'PUBLISHED' ORDER BY updated_at DESC, rowid DESC LIMIT 200`, [actor.id])
      .filter((r) => r.owner_id === actor.id || (SOURCES[r.source] && this.can(SOURCES[r.source].permission)))
      .map((r) => this.mapDesign(r, actor.id));
  }

  public getDesign(id: string): ReportDesign | null {
    return this.getDesigns().find((d) => d.id === id) || null;
  }

  private mustOwn(id: string) {
    const actor = this.actor();
    const row = this.db.query<any>(`SELECT * FROM report_designs WHERE id = ?`, [id])[0];
    if (!row) throw new Error('التقرير غير موجود.');
    if (row.owner_id !== actor.id) throw new Error('يمكن لمالك التقرير فقط تعديله.');
    return { actor, row };
  }

  public save(input: { id?: string; name: string; description?: string; definition: ReportDefinition }): ReportDesign {
    const actor = this.actor();
    if (!input.name?.trim()) throw new Error('اسم التقرير مطلوب.');
    const def = this.validate(input.definition);
    const json = JSON.stringify(def);
    const now = new Date().toISOString();
    if (input.id) {
      const { row } = this.mustOwn(input.id);
      const changed = row.definition_json !== json;
      this.db.run(
        `UPDATE report_designs SET name = ?, description = ?, source = ?, definition_json = ?,
           status = CASE WHEN ? = 1 THEN 'DRAFT' ELSE status END,
           tested_at = CASE WHEN ? = 1 THEN NULL ELSE tested_at END,
           schedule = CASE WHEN ? = 1 THEN 'NONE' ELSE schedule END,
           next_run_at = CASE WHEN ? = 1 THEN NULL ELSE next_run_at END, updated_at = ? WHERE id = ?`,
        [input.name.trim(), input.description?.trim() || null, def.source, json,
         changed ? 1 : 0, changed ? 1 : 0, changed ? 1 : 0, changed ? 1 : 0, now, input.id]);
      return this.getDesign(input.id)!;
    }
    const id = `rdg_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO report_designs (id, name, description, source, definition_json, owner_id, owner_name, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.name.trim(), input.description?.trim() || null, def.source, json, actor.id,
       actor.fullName || actor.username, now, now]);
    return this.getDesign(id)!;
  }

  private logRun(designId: string, userId: string, trigger: 'MANUAL' | 'TEST' | 'SCHEDULE', res: ReportResult | null, error?: string) {
    this.db.run(
      `INSERT INTO report_runs (id, design_id, run_by, trigger, status, row_count, duration_ms, error, run_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`rrn_${uuidv4().replace(/-/g, '').slice(0, 12)}`, designId, userId, trigger, error ? 'ERROR' : 'OK',
       res?.rows.length ?? 0, res?.durationMs ?? 0, error || null, new Date().toISOString()]);
  }

  /** Owner test run (max 50 rows); a successful test is required to publish. */
  public test(id: string): ReportResult {
    const { actor, row } = this.mustOwn(id);
    try {
      const res = this.execute(JSON.parse(row.definition_json), { limit: 50 });
      this.db.run(`UPDATE report_designs SET tested_at = ? WHERE id = ?`, [new Date().toISOString(), id]);
      this.logRun(id, actor.id, 'TEST', res);
      return res;
    } catch (e: any) {
      this.logRun(id, actor.id, 'TEST', null, e?.message || 'خطأ');
      throw e;
    }
  }

  /** Run a saved report (owner for any status; others only when PUBLISHED). */
  public run(id: string): ReportResult {
    const actor = this.actor();
    const row = this.db.query<any>(`SELECT * FROM report_designs WHERE id = ?`, [id])[0];
    if (!row) throw new Error('التقرير غير موجود.');
    if (row.owner_id !== actor.id && row.status !== 'PUBLISHED') throw new Error('التقرير غير منشور.');
    if (row.status === 'SUSPENDED') throw new Error('التقرير موقوف.');
    try {
      const res = this.execute(JSON.parse(row.definition_json));
      this.logRun(id, actor.id, 'MANUAL', res);
      return res;
    } catch (e: any) {
      this.logRun(id, actor.id, 'MANUAL', null, e?.message || 'خطأ');
      throw e;
    }
  }

  public publish(id: string): ReportDesign {
    const { row } = this.mustOwn(id);
    if (row.status === 'PUBLISHED') throw new Error('التقرير منشور بالفعل.');
    if (!row.tested_at) throw new Error('نفّذ اختبار التقرير بنجاح قبل النشر.');
    this.db.run(`UPDATE report_designs SET status = 'PUBLISHED', updated_at = datetime('now') WHERE id = ?`, [id]);
    return this.getDesign(id)!;
  }

  public suspend(id: string): ReportDesign {
    this.mustOwn(id);
    this.db.run(`UPDATE report_designs SET status = 'SUSPENDED', next_run_at = NULL, updated_at = datetime('now') WHERE id = ?`, [id]);
    return this.getDesign(id)!;
  }

  public remove(id: string): void {
    this.mustOwn(id);
    this.db.run(`DELETE FROM report_designs WHERE id = ?`, [id]);
  }

  private nextRun(schedule: Schedule, from = new Date()): string | null {
    if (schedule === 'NONE') return null;
    const d = new Date(from.getTime());
    if (schedule === 'DAILY') d.setUTCDate(d.getUTCDate() + 1);
    else if (schedule === 'WEEKLY') d.setUTCDate(d.getUTCDate() + 7);
    else d.setUTCMonth(d.getUTCMonth() + 1);
    return d.toISOString();
  }

  /** Scheduled health runs: validated + executed and logged; output is not stored. */
  public setSchedule(id: string, schedule: Schedule): ReportDesign {
    const { row } = this.mustOwn(id);
    if (!['NONE', 'DAILY', 'WEEKLY', 'MONTHLY'].includes(schedule)) throw new Error('جدولة غير صالحة.');
    if (schedule !== 'NONE' && row.status !== 'PUBLISHED') throw new Error('الجدولة للتقارير المنشورة فقط.');
    this.db.run(`UPDATE report_designs SET schedule = ?, next_run_at = ? WHERE id = ?`, [schedule, this.nextRun(schedule), id]);
    return this.getDesign(id)!;
  }

  /** Run own overdue scheduled reports (called when the designer opens). */
  public runDueSchedules(): number {
    const actor = this.actor();
    const now = new Date().toISOString();
    const due = this.db.query<any>(
      `SELECT id, schedule, definition_json FROM report_designs
       WHERE owner_id = ? AND status = 'PUBLISHED' AND schedule != 'NONE' AND next_run_at IS NOT NULL AND next_run_at <= ?`,
      [actor.id, now]);
    for (const d of due) {
      try {
        this.logRun(d.id, actor.id, 'SCHEDULE', this.execute(JSON.parse(d.definition_json)));
      } catch (e: any) {
        this.logRun(d.id, actor.id, 'SCHEDULE', null, e?.message || 'خطأ');
      }
      this.db.run(`UPDATE report_designs SET next_run_at = ? WHERE id = ?`, [this.nextRun(d.schedule), d.id]);
    }
    return due.length;
  }

  public getRuns(designId: string, limit = 20): Array<{ trigger: string; status: string; rowCount: number; durationMs: number; error: string | null; runAt: string }> {
    this.actor();
    if (!this.getDesign(designId)) throw new Error('التقرير غير موجود.');
    return this.db.query<any>(
      `SELECT trigger, status, row_count, duration_ms, error, run_at FROM report_runs WHERE design_id = ? ORDER BY run_at DESC, rowid DESC LIMIT ?`,
      [designId, limit]).map((r) => ({
      trigger: r.trigger, status: r.status, rowCount: r.row_count, durationMs: r.duration_ms, error: r.error ?? null, runAt: r.run_at,
    }));
  }

  /** CSV (UTF-8 BOM) of a saved report; needs reports.export. Cells that look like formulas are neutralised. */
  public exportCsv(id: string): string {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'reports.export');
    const res = this.run(id);
    const esc = (v: string | number | null) => {
      let s = v === null || v === undefined ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = [res.columns.map((c) => esc(c.label)).join(',')];
    for (const r of res.rows) lines.push(res.columns.map((c) => esc(r[c.key])).join(','));
    return '﻿' + lines.join('\r\n');
  }
}
