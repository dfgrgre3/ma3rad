import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { buildSscc, isValidGtin } from '../../../utils/labels/gs1';
import type { User } from '../../../types/auth/identity';

/**
 * WMS-12 — packaging (load units) and label printing.
 *
 * A load unit is either a LEAF (product + quantity: a carton of tiles) or a
 * CONTAINER (children: a pallet of cartons). Each carries a GS1 SSCC-18.
 * Lifecycle: OPEN -> SEALED -> SHIPPED, or DISSOLVED (kept for traceability).
 * Labels print only for sealed units; every print after the first is a
 * reprint and requires a reason. Nothing here moves stock.
 */

export type UnitType = 'CARTON' | 'BOX' | 'BAG' | 'DRUM' | 'CRATE' | 'PALLET' | 'OTHER';
export type UnitStatus = 'OPEN' | 'SEALED' | 'SHIPPED' | 'DISSOLVED';
export type UnitSource = 'MANUAL' | 'PRODUCTION_ORDER' | 'PICK_LIST';

export const LABEL_FIELDS = [
  'product', 'sku', 'gtin', 'qty', 'lot', 'productionDate', 'expiryDate', 'weight', 'unitType',
  'warehouse', 'source', 'parent', 'createdAt', 'contents',
] as const;
export type LabelField = typeof LABEL_FIELDS[number];

export interface LoadUnit {
  id: string;
  code: string;
  sscc: string;
  unitType: UnitType;
  parentId: string | null;
  parentCode: string | null;
  productId: string | null;
  productName: string | null;
  productSku: string | null;
  /** Product barcode when it is a valid GTIN, otherwise null. */
  gtin: string | null;
  qty: number;
  lotRef: string | null;
  productionDate: string | null;
  expiryDate: string | null;
  netWeightKg: number;
  tareWeightKg: number;
  /** Own weights + all live descendants. */
  grossWeightKg: number;
  warehouseId: string;
  warehouseName: string | null;
  locationId: string | null;
  sourceType: UnitSource;
  sourceId: string | null;
  sourceRef: string | null;
  status: UnitStatus;
  sealedAt: string | null;
  notes: string | null;
  isContainer: boolean;
  childCount: number;
  printCount: number;
  createdAt: string;
}

export interface LoadUnitTree extends LoadUnit {
  children: LoadUnitTree[];
  ancestors: Array<{ id: string; code: string }>;
}

export interface LabelTemplate {
  id: string;
  code: string;
  version: number;
  name: string;
  labelType: 'LOAD_UNIT' | 'SHIPPING';
  widthMm: number;
  heightMm: number;
  fields: LabelField[];
  barcodeKind: 'SSCC' | 'UNIT_CODE';
  status: 'ACTIVE' | 'RETIRED';
}

export interface LabelPayload {
  unit: LoadUnitTree;
  template: LabelTemplate;
  /** Text to feed the Code128 encoder. */
  barcodeText: string;
  /** True when barcodeText is a GS1-128 element string (FNC1 lead-in). */
  gs1: boolean;
  humanReadable: string;
}

export interface PrintRecord {
  id: string;
  unitId: string;
  unitCode: string;
  templateCode: string;
  templateVersion: number;
  copies: number;
  printNo: number;
  isReprint: boolean;
  reason: string | null;
  printedBy: string | null;
  printedAt: string;
}

export interface CreateUnitInput {
  unitType: UnitType;
  warehouseId: string;
  productId?: string;
  qty?: number;
  lotRef?: string;
  productionDate?: string;
  expiryDate?: string;
  netWeightKg?: number;
  tareWeightKg?: number;
  locationId?: string;
  sourceType?: UnitSource;
  sourceId?: string;
  notes?: string;
}

const UNIT_TYPES: UnitType[] = ['CARTON', 'BOX', 'BAG', 'DRUM', 'CRATE', 'PALLET', 'OTHER'];
const DEFAULT_PREFIX = '0200000';
const PREFIX_KEY = 'gs1.company_prefix';
const MAX_DEPTH = 3;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EPS = 1e-6;
const round3 = (n: number) => Math.round(n * 1000) / 1000;

export class PackagingService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  // ── permissions ────────────────────────────────────────────────────────────

  private viewActor(): User {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'inventory.view');
    return actor;
  }

  private anyOf(codes: string[]): User {
    const actor = AuthService.requireAuth();
    const ok = codes.some((c) => { try { PermissionService.require(actor, c); return true; } catch { return false; } });
    if (!ok) throw new Error(`ليس لديك صلاحية تنفيذ هذا الإجراء (${codes.join(' / ')}).`);
    return actor;
  }

  private manageActor(): User {
    return this.anyOf(['inventory.issue', 'manufacturing.orders.execute']);
  }

  private adminActor(): User {
    return this.anyOf(['inventory.adjust', 'manufacturing.manage']);
  }

  private audit(action: string, recordId: string, values?: unknown) {
    const actor = AuthService.requireAuth();
    this.db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values)
       VALUES (?, ?, ?, ?, 'INVENTORY', ?, ?)`,
      [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, action, recordId,
       values === undefined ? null : JSON.stringify(values)]);
  }

  // ── settings (SSCC prefix) ─────────────────────────────────────────────────

  public getSettings(): { companyPrefix: string; isDefaultPrefix: boolean } {
    this.viewActor();
    const row = this.db.query<any>(`SELECT value FROM system_settings WHERE key = ?`, [PREFIX_KEY])[0];
    const prefix = row?.value && /^\d{7,10}$/.test(row.value) ? String(row.value) : DEFAULT_PREFIX;
    return { companyPrefix: prefix, isDefaultPrefix: prefix === DEFAULT_PREFIX };
  }

  /** Set the GS1 company prefix used for NEW SSCCs; existing units keep theirs. */
  public setCompanyPrefix(prefix: string): { companyPrefix: string; isDefaultPrefix: boolean } {
    this.adminActor();
    if (!/^\d{7,10}$/.test(prefix || '')) throw new Error('بادئة GS1 يجب أن تكون 7 إلى 10 أرقام.');
    this.db.run(`INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)`, [PREFIX_KEY, prefix]);
    this.audit('GS1_PREFIX_CHANGED', PREFIX_KEY, { prefix });
    return this.getSettings();
  }

  // ── templates ──────────────────────────────────────────────────────────────

  private mapTemplate(r: any): LabelTemplate {
    return {
      id: r.id, code: r.code, version: r.version, name: r.name, labelType: r.label_type,
      widthMm: r.width_mm, heightMm: r.height_mm, fields: JSON.parse(r.fields_json),
      barcodeKind: r.barcode_kind, status: r.status,
    };
  }

  private validateTemplate(input: { widthMm: number; heightMm: number; fields: string[]; barcodeKind: string }) {
    const w = Math.floor(Number(input.widthMm)); const h = Math.floor(Number(input.heightMm));
    if (!(w >= 20 && w <= 300) || !(h >= 20 && h <= 400)) throw new Error('أبعاد الملصق خارج النطاق (20–300 × 20–400 مم).');
    const fields = [...new Set(input.fields || [])];
    if (fields.length === 0) throw new Error('اختر حقلًا واحدًا على الأقل.');
    for (const f of fields) if (!(LABEL_FIELDS as readonly string[]).includes(f)) throw new Error(`حقل ملصق غير معتمد: ${f}`);
    if (!['SSCC', 'UNIT_CODE'].includes(input.barcodeKind)) throw new Error('نوع الباركود غير معتمد.');
    return { w, h, fields };
  }

  /** Create default templates the first time the module is used. */
  public ensureDefaultTemplates(): void {
    const n = Number(this.db.query<any>(`SELECT COUNT(*) AS n FROM label_templates`)[0]?.n) || 0;
    if (n > 0) return;
    this.adminActor();
    const all: LabelField[] = ['product', 'sku', 'gtin', 'qty', 'lot', 'productionDate', 'expiryDate', 'weight', 'unitType', 'warehouse', 'contents'];
    this.createTemplate({ code: 'LU-100x150', name: 'ملصق وحدة تحميل كامل', labelType: 'LOAD_UNIT', widthMm: 100, heightMm: 150, fields: all, barcodeKind: 'SSCC' });
    this.createTemplate({ code: 'LU-60x40', name: 'ملصق مختصر', labelType: 'LOAD_UNIT', widthMm: 60, heightMm: 40, fields: ['product', 'qty', 'lot'], barcodeKind: 'UNIT_CODE' });
  }

  public getTemplates(includeRetired = false): LabelTemplate[] {
    this.viewActor();
    return this.db.query<any>(
      `SELECT * FROM label_templates ${includeRetired ? '' : `WHERE status = 'ACTIVE'`} ORDER BY code, version DESC`)
      .map((r) => this.mapTemplate(r));
  }

  public createTemplate(input: { code: string; name: string; labelType?: 'LOAD_UNIT' | 'SHIPPING'; widthMm: number; heightMm: number; fields: string[]; barcodeKind?: 'SSCC' | 'UNIT_CODE' }): LabelTemplate {
    const actor = this.adminActor();
    const code = input.code?.trim().toUpperCase();
    if (!code || !/^[A-Z0-9._-]{2,30}$/.test(code)) throw new Error('كود القالب: حروف/أرقام لاتينية (2–30).');
    if (!input.name?.trim()) throw new Error('اسم القالب مطلوب.');
    if (this.db.query<any>(`SELECT 1 FROM label_templates WHERE code = ?`, [code])[0]) throw new Error('كود القالب مستخدم؛ أنشئ إصدارًا جديدًا منه.');
    const { w, h, fields } = this.validateTemplate({ ...input, barcodeKind: input.barcodeKind || 'SSCC' });
    const id = `lbt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO label_templates (id, code, version, name, label_type, width_mm, height_mm, fields_json, barcode_kind, status, created_by)
       VALUES (?, ?, 1, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [id, code, input.name.trim(), input.labelType || 'LOAD_UNIT', w, h, JSON.stringify(fields), input.barcodeKind || 'SSCC', actor.id]);
    return this.mapTemplate(this.db.query<any>(`SELECT * FROM label_templates WHERE id = ?`, [id])[0]);
  }

  /** New ACTIVE version; the previous one is RETIRED but stays referenced by past prints. */
  public newTemplateVersion(templateId: string, patch: { name?: string; widthMm?: number; heightMm?: number; fields?: string[]; barcodeKind?: 'SSCC' | 'UNIT_CODE' }): LabelTemplate {
    const actor = this.adminActor();
    const cur = this.db.query<any>(`SELECT * FROM label_templates WHERE id = ?`, [templateId])[0];
    if (!cur) throw new Error('القالب غير موجود.');
    if (cur.status !== 'ACTIVE') throw new Error('يمكن إنشاء إصدار جديد من الإصدار الفعّال فقط.');
    const next = {
      name: patch.name?.trim() || cur.name,
      widthMm: patch.widthMm ?? cur.width_mm, heightMm: patch.heightMm ?? cur.height_mm,
      fields: patch.fields ?? JSON.parse(cur.fields_json), barcodeKind: patch.barcodeKind ?? cur.barcode_kind,
    };
    const { w, h, fields } = this.validateTemplate(next);
    const version = (Number(this.db.query<any>(`SELECT MAX(version) AS v FROM label_templates WHERE code = ?`, [cur.code])[0]?.v) || 0) + 1;
    const id = `lbt_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(`UPDATE label_templates SET status = 'RETIRED' WHERE code = ? AND status = 'ACTIVE'`, [cur.code]);
    this.db.run(
      `INSERT INTO label_templates (id, code, version, name, label_type, width_mm, height_mm, fields_json, barcode_kind, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?)`,
      [id, cur.code, version, next.name, cur.label_type, w, h, JSON.stringify(fields), next.barcodeKind, actor.id]);
    this.audit('LABEL_TEMPLATE_VERSION', id, { code: cur.code, version });
    return this.mapTemplate(this.db.query<any>(`SELECT * FROM label_templates WHERE id = ?`, [id])[0]);
  }

  // ── units: reads ───────────────────────────────────────────────────────────

  private unitSelect(): string {
    return `SELECT u.*, p.name AS productName, p.sku AS productSku, p.barcode AS productBarcode,
              w.name AS warehouseName, par.code AS parentCode,
              (SELECT COUNT(*) FROM load_units c WHERE c.parent_id = u.id AND c.status != 'DISSOLVED') AS childCount,
              (SELECT COUNT(*) FROM label_prints lp WHERE lp.unit_id = u.id) AS printCount,
              CASE u.source_type
                WHEN 'PRODUCTION_ORDER' THEN (SELECT order_number FROM production_orders WHERE id = u.source_id)
                WHEN 'PICK_LIST' THEN (SELECT code FROM pick_lists WHERE id = u.source_id)
                ELSE NULL END AS sourceRef
            FROM load_units u
            LEFT JOIN products p ON p.id = u.product_id
            JOIN warehouses w ON w.id = u.warehouse_id
            LEFT JOIN load_units par ON par.id = u.parent_id`;
  }

  private grossWeight(id: string, depth = 0): number {
    const row = this.db.query<any>(`SELECT net_weight_kg AS n, tare_weight_kg AS t FROM load_units WHERE id = ?`, [id])[0];
    if (!row) return 0;
    let total = (Number(row.n) || 0) + (Number(row.t) || 0);
    if (depth < MAX_DEPTH + 1) {
      for (const c of this.db.query<any>(`SELECT id FROM load_units WHERE parent_id = ? AND status != 'DISSOLVED'`, [id])) {
        total += this.grossWeight(c.id, depth + 1);
      }
    }
    return round3(total);
  }

  private mapUnit(r: any): LoadUnit {
    const childCount = Number(r.childCount) || 0;
    const gtinCandidate = r.productBarcode ? String(r.productBarcode) : null;
    return {
      id: r.id, code: r.code, sscc: r.sscc, unitType: r.unit_type, parentId: r.parent_id ?? null,
      parentCode: r.parentCode ?? null, productId: r.product_id ?? null, productName: r.productName ?? null,
      productSku: r.productSku ?? null, gtin: isValidGtin(gtinCandidate) ? gtinCandidate : null,
      qty: Number(r.qty) || 0, lotRef: r.lot_ref ?? null, productionDate: r.production_date ?? null,
      expiryDate: r.expiry_date ?? null, netWeightKg: Number(r.net_weight_kg) || 0,
      tareWeightKg: Number(r.tare_weight_kg) || 0, grossWeightKg: this.grossWeight(r.id),
      warehouseId: r.warehouse_id, warehouseName: r.warehouseName ?? null, locationId: r.location_id ?? null,
      sourceType: r.source_type, sourceId: r.source_id ?? null, sourceRef: r.sourceRef ?? null,
      status: r.status, sealedAt: r.sealed_at ?? null, notes: r.notes ?? null,
      isContainer: childCount > 0, childCount, printCount: Number(r.printCount) || 0, createdAt: r.created_at,
    };
  }

  public getUnits(filter: { status?: UnitStatus; search?: string } = {}): LoadUnit[] {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const where = [scope.clause];
    const params: Array<string | number> = [...scope.params];
    if (filter.status) { where.push('u.status = ?'); params.push(filter.status); }
    if (filter.search?.trim()) {
      where.push(`(u.code LIKE ? OR u.sscc LIKE ? OR u.lot_ref LIKE ? OR p.name LIKE ?)`);
      const q = `%${filter.search.trim()}%`;
      params.push(q, q, q, q);
    }
    return this.db.query<any>(
      `${this.unitSelect()} WHERE ${where.join(' AND ')} ORDER BY u.created_at DESC, u.rowid DESC LIMIT 300`, params)
      .map((r) => this.mapUnit(r));
  }

  private rawUnit(id: string): any {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const row = this.db.query<any>(`${this.unitSelect()} WHERE u.id = ? AND ${scope.clause}`, [id, ...scope.params])[0];
    if (!row) throw new Error('وحدة التحميل غير موجودة أو خارج نطاق صلاحياتك.');
    return row;
  }

  public getUnit(id: string): LoadUnitTree {
    const row = this.rawUnit(id);
    const build = (r: any, depth: number): LoadUnitTree => {
      const children = depth >= MAX_DEPTH + 1 ? [] : this.db.query<any>(
        `${this.unitSelect()} WHERE u.parent_id = ? AND u.status != 'DISSOLVED' ORDER BY u.created_at, u.rowid`, [r.id])
        .map((c) => build(c, depth + 1));
      return { ...this.mapUnit(r), children, ancestors: [] };
    };
    const tree = build(row, 0);
    const ancestors: Array<{ id: string; code: string }> = [];
    let parentId = row.parent_id as string | null;
    while (parentId && ancestors.length < MAX_DEPTH + 1) {
      const p = this.db.query<any>(`SELECT id, code, parent_id FROM load_units WHERE id = ?`, [parentId])[0];
      if (!p) break;
      ancestors.unshift({ id: p.id, code: p.code });
      parentId = p.parent_id;
    }
    tree.ancestors = ancestors;
    return tree;
  }

  // ── units: writes ──────────────────────────────────────────────────────────

  private checkDates(production?: string | null, expiry?: string | null) {
    if (production && !DATE_RE.test(production)) throw new Error('تاريخ الإنتاج غير صالح.');
    if (expiry && !DATE_RE.test(expiry)) throw new Error('تاريخ الانتهاء غير صالح.');
    if (production && expiry && expiry < production) throw new Error('تاريخ الانتهاء قبل تاريخ الإنتاج.');
  }

  /** Quantity already packed from a source (live units), optionally excluding one unit. */
  private packedFromSource(sourceType: UnitSource, sourceId: string, productId: string, excludeId?: string): number {
    return Number(this.db.query<any>(
      `SELECT COALESCE(SUM(qty), 0) AS q FROM load_units
       WHERE source_type = ? AND source_id = ? AND product_id = ? AND status != 'DISSOLVED' ${excludeId ? 'AND id != ?' : ''}`,
      [sourceType, sourceId, productId, ...(excludeId ? [excludeId] : [])])[0]?.q) || 0;
  }

  private assertSourceCap(sourceType: UnitSource, sourceId: string | null, warehouseId: string, productId: string | null, qty: number, excludeId?: string) {
    if (sourceType === 'MANUAL') return;
    if (!sourceId) throw new Error('حدد مرجع المصدر.');
    if (!productId || qty <= 0) throw new Error('الوحدة المرتبطة بمصدر تتطلب صنفًا وكمية.');
    if (sourceType === 'PRODUCTION_ORDER') {
      const o = this.db.query<any>(`SELECT product_id, produced_qty, status FROM production_orders WHERE id = ?`, [sourceId])[0];
      if (!o) throw new Error('أمر الإنتاج غير موجود.');
      if (o.status === 'CANCELLED') throw new Error('أمر الإنتاج ملغى.');
      if (o.product_id !== productId) throw new Error('الصنف لا يطابق منتج أمر الإنتاج.');
      const room = (Number(o.produced_qty) || 0) - this.packedFromSource(sourceType, sourceId, productId, excludeId);
      if (qty > room + EPS) throw new Error(`الكمية تتجاوز المنتَج غير المعبأ من الأمر (المتاح ${round3(Math.max(0, room))}).`);
    } else {
      const pl = this.db.query<any>(`SELECT warehouse_id, status FROM pick_lists WHERE id = ?`, [sourceId])[0];
      if (!pl) throw new Error('قائمة الالتقاط غير موجودة.');
      if (pl.status === 'CANCELLED') throw new Error('قائمة الالتقاط ملغاة.');
      if (pl.warehouse_id !== warehouseId) throw new Error('مخزن الوحدة يختلف عن مخزن قائمة الالتقاط.');
      const picked = Number(this.db.query<any>(
        `SELECT COALESCE(SUM(qty_picked), 0) AS q FROM pick_list_lines WHERE pick_list_id = ? AND product_id = ?`, [sourceId, productId])[0]?.q) || 0;
      if (picked <= 0) throw new Error('لا توجد كمية ملتقطة من هذا الصنف في القائمة.');
      const room = picked - this.packedFromSource(sourceType, sourceId, productId, excludeId);
      if (qty > room + EPS) throw new Error(`الكمية تتجاوز الملتقط غير المعبأ (المتاح ${round3(Math.max(0, room))}).`);
    }
  }

  public createUnit(input: CreateUnitInput): LoadUnitTree {
    const actor = this.manageActor();
    if (!UNIT_TYPES.includes(input.unitType)) throw new Error('نوع العبوة غير صالح.');
    this.branchAccess.requireWarehouseAccess(input.warehouseId, actor);
    const qty = round3(Number(input.qty ?? 0));
    if (!Number.isFinite(qty) || qty < 0) throw new Error('الكمية غير صالحة.');
    if (input.productId) {
      if (!this.db.query<any>(`SELECT 1 FROM products WHERE id = ?`, [input.productId])[0]) throw new Error('الصنف غير موجود.');
      if (qty <= 0) throw new Error('الوحدة التي تحمل صنفًا تتطلب كمية أكبر من صفر.');
    } else if (qty > 0) {
      throw new Error('حدد الصنف عند إدخال كمية.');
    }
    const net = Number(input.netWeightKg ?? 0); const tare = Number(input.tareWeightKg ?? 0);
    if (!Number.isFinite(net) || net < 0 || !Number.isFinite(tare) || tare < 0) throw new Error('الأوزان غير صالحة.');
    this.checkDates(input.productionDate, input.expiryDate);
    if (input.locationId) {
      const loc = this.db.query<any>(`SELECT warehouse_id FROM warehouse_locations WHERE id = ?`, [input.locationId])[0];
      if (!loc || loc.warehouse_id !== input.warehouseId) throw new Error('الموقع لا يتبع المخزن المحدد.');
    }
    const sourceType = input.sourceType || 'MANUAL';
    this.assertSourceCap(sourceType, input.sourceId || null, input.warehouseId, input.productId || null, qty);

    const prefix = this.getSettings().companyPrefix;
    const serial = (Number(this.db.query<any>(`SELECT MAX(serial_no) AS s FROM load_units WHERE sscc_prefix = ?`, [prefix])[0]?.s) || 0) + 1;
    const sscc = buildSscc(0, prefix, serial);
    const count = Number(this.db.query<any>(`SELECT COUNT(*) AS n FROM load_units`)[0]?.n) || 0;
    const id = `lu_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO load_units (id, code, sscc, sscc_prefix, serial_no, unit_type, product_id, qty, lot_ref, production_date, expiry_date,
         net_weight_kg, tare_weight_kg, warehouse_id, location_id, source_type, source_id, status, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?, ?)`,
      [id, `LU-${String(count + 1).padStart(6, '0')}`, sscc, prefix, serial, input.unitType, input.productId || null, qty,
       input.lotRef?.trim() || null, input.productionDate || null, input.expiryDate || null, net, tare, input.warehouseId,
       input.locationId || null, sourceType, input.sourceId || null, input.notes?.trim() || null, actor.id, now, now]);
    this.audit('LOAD_UNIT_CREATED', id, { sscc, sourceType, sourceId: input.sourceId || null });
    return this.getUnit(id);
  }

  private mustOpen(id: string): any {
    const u = this.rawUnit(id);
    if (u.status !== 'OPEN') throw new Error('يمكن تعديل الوحدات المفتوحة فقط (أعد فتح الوحدة المختومة بسبب).');
    return u;
  }

  public updateUnit(id: string, patch: Partial<Pick<CreateUnitInput, 'qty' | 'lotRef' | 'productionDate' | 'expiryDate' | 'netWeightKg' | 'tareWeightKg' | 'locationId' | 'notes'>>): LoadUnitTree {
    this.manageActor();
    const u = this.mustOpen(id);
    const qty = patch.qty === undefined ? Number(u.qty) : round3(Number(patch.qty));
    if (!Number.isFinite(qty) || qty < 0) throw new Error('الكمية غير صالحة.');
    if (Number(u.childCount) > 0 && qty > 0) throw new Error('الوحدة الحاوية لا تحمل كمية مباشرة.');
    if (u.product_id && qty <= 0) throw new Error('كمية الوحدة يجب أن تكون أكبر من صفر.');
    const production = patch.productionDate === undefined ? u.production_date : (patch.productionDate || null);
    const expiry = patch.expiryDate === undefined ? u.expiry_date : (patch.expiryDate || null);
    this.checkDates(production, expiry);
    const net = patch.netWeightKg === undefined ? Number(u.net_weight_kg) : Number(patch.netWeightKg);
    const tare = patch.tareWeightKg === undefined ? Number(u.tare_weight_kg) : Number(patch.tareWeightKg);
    if (!Number.isFinite(net) || net < 0 || !Number.isFinite(tare) || tare < 0) throw new Error('الأوزان غير صالحة.');
    if (patch.locationId) {
      const loc = this.db.query<any>(`SELECT warehouse_id FROM warehouse_locations WHERE id = ?`, [patch.locationId])[0];
      if (!loc || loc.warehouse_id !== u.warehouse_id) throw new Error('الموقع لا يتبع مخزن الوحدة.');
    }
    this.assertSourceCap(u.source_type, u.source_id, u.warehouse_id, u.product_id, qty, id);
    this.db.run(
      `UPDATE load_units SET qty = ?, lot_ref = ?, production_date = ?, expiry_date = ?, net_weight_kg = ?, tare_weight_kg = ?,
         location_id = ?, notes = ?, updated_at = datetime('now') WHERE id = ?`,
      [qty, patch.lotRef === undefined ? u.lot_ref : (patch.lotRef?.trim() || null), production, expiry, net, tare,
       patch.locationId === undefined ? u.location_id : (patch.locationId || null),
       patch.notes === undefined ? u.notes : (patch.notes?.trim() || null), id]);
    return this.getUnit(id);
  }

  public seal(id: string): LoadUnitTree {
    this.manageActor();
    const u = this.mustOpen(id);
    const kids = this.db.query<any>(`SELECT status FROM load_units WHERE parent_id = ? AND status != 'DISSOLVED'`, [id]);
    if (kids.length > 0) {
      if (kids.some((k) => k.status !== 'SEALED')) throw new Error('اختم كل الوحدات الداخلة قبل ختم الحاوية.');
    } else if (!u.product_id || Number(u.qty) <= 0) {
      throw new Error('لا يمكن ختم وحدة فارغة؛ أضف صنفًا وكمية أو وحدات داخلة.');
    }
    this.db.run(`UPDATE load_units SET status = 'SEALED', sealed_at = ?, updated_at = datetime('now') WHERE id = ?`, [new Date().toISOString(), id]);
    this.audit('LOAD_UNIT_SEALED', id);
    return this.getUnit(id);
  }

  /** Re-open a sealed unit for correction. Later prints will be reprints. */
  public reopen(id: string, reason: string): LoadUnitTree {
    this.manageActor();
    if (!reason?.trim()) throw new Error('سبب إعادة الفتح مطلوب.');
    const u = this.rawUnit(id);
    if (u.status !== 'SEALED') throw new Error('الوحدة غير مختومة.');
    if (u.parent_id) {
      const p = this.db.query<any>(`SELECT status FROM load_units WHERE id = ?`, [u.parent_id])[0];
      if (p?.status !== 'OPEN') throw new Error('أعد فتح الحاوية الأم أولًا.');
    }
    this.db.run(`UPDATE load_units SET status = 'OPEN', sealed_at = NULL, updated_at = datetime('now') WHERE id = ?`, [id]);
    this.audit('LOAD_UNIT_REOPENED', id, { reason: reason.trim() });
    return this.getUnit(id);
  }

  /** Aggregate: put a SEALED, parentless unit into an OPEN container. */
  public pack(childId: string, parentId: string): LoadUnitTree {
    this.manageActor();
    if (childId === parentId) throw new Error('لا يمكن تعبئة الوحدة داخل نفسها.');
    const child = this.rawUnit(childId);
    const parent = this.rawUnit(parentId);
    if (child.status !== 'SEALED') throw new Error('اختم الوحدة الداخلة قبل تجميعها.');
    if (child.parent_id) throw new Error('الوحدة داخل حاوية بالفعل؛ فككها أولًا.');
    if (parent.status !== 'OPEN') throw new Error('الحاوية يجب أن تكون مفتوحة.');
    if (parent.warehouse_id !== child.warehouse_id) throw new Error('الوحدتان في مخزنين مختلفين.');
    if (parent.product_id || Number(parent.qty) > 0) throw new Error('هذه وحدة تحمل صنفًا مباشرة وليست حاوية.');
    // Cycle + depth guard: walking up from the parent must not reach the child.
    let depth = 1; let cursor = parent.parent_id as string | null;
    while (cursor) {
      if (cursor === childId) throw new Error('تجميع دائري غير مسموح.');
      depth += 1;
      cursor = this.db.query<any>(`SELECT parent_id FROM load_units WHERE id = ?`, [cursor])[0]?.parent_id ?? null;
    }
    const childDepth = this.treeDepth(childId);
    if (depth + childDepth > MAX_DEPTH) throw new Error(`أقصى عمق تعبئة ${MAX_DEPTH} مستويات.`);
    this.db.run(`UPDATE load_units SET parent_id = ?, updated_at = datetime('now') WHERE id = ?`, [parentId, childId]);
    this.audit('LOAD_UNIT_PACKED', childId, { parentId });
    return this.getUnit(parentId);
  }

  private treeDepth(id: string, level = 1): number {
    const kids = this.db.query<any>(`SELECT id FROM load_units WHERE parent_id = ? AND status != 'DISSOLVED'`, [id]);
    if (kids.length === 0 || level > MAX_DEPTH) return level;
    return Math.max(...kids.map((k) => this.treeDepth(k.id, level + 1)));
  }

  /** Disaggregate: take a unit out of its (OPEN) container. */
  public unpack(childId: string): LoadUnitTree {
    this.manageActor();
    const child = this.rawUnit(childId);
    if (!child.parent_id) throw new Error('الوحدة ليست داخل حاوية.');
    const parent = this.db.query<any>(`SELECT status FROM load_units WHERE id = ?`, [child.parent_id])[0];
    if (parent?.status !== 'OPEN') throw new Error('أعد فتح الحاوية (مع سبب) قبل التفكيك.');
    this.db.run(`UPDATE load_units SET parent_id = NULL, updated_at = datetime('now') WHERE id = ?`, [childId]);
    this.audit('LOAD_UNIT_UNPACKED', childId, { parentId: child.parent_id });
    return this.getUnit(childId);
  }

  /** Cancel a unit (its labels become void). Children are released, not deleted. */
  public dissolve(id: string, reason: string): LoadUnitTree {
    this.manageActor();
    if (!reason?.trim()) throw new Error('سبب الإلغاء مطلوب.');
    const u = this.rawUnit(id);
    if (u.status === 'SHIPPED') throw new Error('لا يمكن إلغاء وحدة مشحونة.');
    if (u.status === 'DISSOLVED') throw new Error('الوحدة ملغاة بالفعل.');
    if (u.parent_id) throw new Error('فكك الوحدة من حاويتها أولًا.');
    this.db.run(`UPDATE load_units SET parent_id = NULL, updated_at = datetime('now') WHERE parent_id = ?`, [id]);
    this.db.run(
      `UPDATE load_units SET status = 'DISSOLVED', sealed_at = NULL, notes = TRIM(COALESCE(notes, '') || ' | إلغاء: ' || ?),
         updated_at = datetime('now') WHERE id = ?`, [reason.trim(), id]);
    this.audit('LOAD_UNIT_DISSOLVED', id, { reason: reason.trim() });
    return this.getUnit(id);
  }

  /** Mark a sealed top-level unit (and everything inside) as shipped. */
  public ship(id: string): LoadUnitTree {
    this.manageActor();
    const u = this.rawUnit(id);
    if (u.status !== 'SEALED') throw new Error('الشحن للوحدات المختومة فقط.');
    if (u.parent_id) throw new Error('اشحن الحاوية الأم الأعلى.');
    const ship = (unitId: string) => {
      this.db.run(`UPDATE load_units SET status = 'SHIPPED', updated_at = datetime('now') WHERE id = ? AND status = 'SEALED'`, [unitId]);
      for (const c of this.db.query<any>(`SELECT id FROM load_units WHERE parent_id = ? AND status = 'SEALED'`, [unitId])) ship(c.id);
    };
    ship(id);
    this.audit('LOAD_UNIT_SHIPPED', id);
    return this.getUnit(id);
  }

  // ── labels ─────────────────────────────────────────────────────────────────

  public getLabel(unitId: string, templateId?: string): LabelPayload {
    const unit = this.getUnit(unitId);
    if (unit.status === 'DISSOLVED') throw new Error('الوحدة ملغاة؛ لا يوجد ملصق صالح.');
    const t = templateId
      ? this.db.query<any>(`SELECT * FROM label_templates WHERE id = ?`, [templateId])[0]
      : this.db.query<any>(`SELECT * FROM label_templates WHERE status = 'ACTIVE' AND label_type = 'LOAD_UNIT' ORDER BY code LIMIT 1`)[0];
    if (!t) throw new Error('لا يوجد قالب ملصق فعّال.');
    const template = this.mapTemplate(t);
    const gs1 = template.barcodeKind === 'SSCC';
    return {
      unit, template, gs1,
      barcodeText: gs1 ? `00${unit.sscc}` : unit.code,
      humanReadable: gs1 ? `(00) ${unit.sscc}` : unit.code,
    };
  }

  /** Log a print. The first print is free; later ones are reprints and need a reason. */
  public recordPrint(unitId: string, input: { templateId?: string; copies?: number; reason?: string }): { label: LabelPayload; print: PrintRecord } {
    const actor = this.manageActor();
    const unit = this.rawUnit(unitId);
    if (unit.status === 'DISSOLVED') throw new Error('الوحدة ملغاة؛ لا يمكن طباعة ملصق.');
    if (unit.status === 'OPEN') throw new Error('اختم الوحدة قبل طباعة الملصق.');
    const label = this.getLabel(unitId, input.templateId);
    if (label.template.status !== 'ACTIVE') throw new Error('القالب المختار مُحال للأرشيف؛ استخدم الإصدار الفعّال.');
    const copies = Math.floor(Number(input.copies ?? 1));
    if (!Number.isFinite(copies) || copies < 1 || copies > 100) throw new Error('عدد النسخ بين 1 و100.');
    const prior = Number(this.db.query<any>(`SELECT COUNT(*) AS n FROM label_prints WHERE unit_id = ?`, [unitId])[0]?.n) || 0;
    const reprint = prior > 0;
    const reason = input.reason?.trim() || '';
    if (reprint && reason.length < 3) throw new Error('إعادة الطباعة تتطلب سببًا (3 أحرف على الأقل).');
    const id = `lbp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO label_prints (id, unit_id, template_id, template_version, copies, print_no, is_reprint, reason, printed_by, printed_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, unitId, label.template.id, label.template.version, copies, prior + 1, reprint ? 1 : 0, reprint ? reason : null, actor.id, now]);
    this.audit(reprint ? 'LABEL_REPRINTED' : 'LABEL_PRINTED', unitId, { printNo: prior + 1, reason: reprint ? reason : null });
    return { label, print: this.getPrintLog(unitId).find((p) => p.id === id)! };
  }

  public getPrintLog(unitId?: string): PrintRecord[] {
    const actor = this.viewActor();
    const scope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    return this.db.query<any>(
      `SELECT lp.*, u.code AS unitCode, t.code AS templateCode, usr.full_name AS userName
       FROM label_prints lp
       JOIN load_units u ON u.id = lp.unit_id
       JOIN warehouses w ON w.id = u.warehouse_id
       JOIN label_templates t ON t.id = lp.template_id
       LEFT JOIN users usr ON usr.id = lp.printed_by
       WHERE ${scope.clause} ${unitId ? 'AND lp.unit_id = ?' : ''}
       ORDER BY lp.printed_at DESC, lp.rowid DESC LIMIT 200`, [...scope.params, ...(unitId ? [unitId] : [])])
      .map((r) => ({
        id: r.id, unitId: r.unit_id, unitCode: r.unitCode, templateCode: r.templateCode, templateVersion: r.template_version,
        copies: r.copies, printNo: r.print_no, isReprint: Number(r.is_reprint) === 1, reason: r.reason ?? null,
        printedBy: r.userName ?? r.printed_by ?? null, printedAt: r.printed_at,
      }));
  }
}
