import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { MaterialIssueService } from '../inventory/MaterialIssueService';
import { ApprovalPolicyService } from '../approvals/ApprovalPolicyService';
import { OperationApprovalGate } from '../approvals/OperationApprovalGate';
import { round2 } from '@ceramisys/domain-restaurant';

export type WasteStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';

export type WasteCategory = 'SPOILAGE' | 'PREP' | 'EXPIRY' | 'KITCHEN_ERROR' | 'CUSTOMER_RETURN' | 'UNUSUAL' | 'SAMPLES' | 'OTHER';

export const WASTE_CATEGORY_LABEL: Record<WasteCategory, string> = {
  SPOILAGE: 'مواد تالفة',
  PREP: 'هالك أثناء التحضير',
  EXPIRY: 'انتهاء الصلاحية',
  KITCHEN_ERROR: 'أخطاء المطبخ',
  CUSTOMER_RETURN: 'مرتجعات العملاء',
  UNUSUAL: 'هالك غير معتاد',
  SAMPLES: 'عينات وتذوق',
  OTHER: 'أخرى',
};

/** Departments a waste record can be attributed to. */
export const WASTE_DEPARTMENTS = ['المطبخ', 'المخزن', 'الخدمة', 'الصالة', 'المشتريات', 'الإدارة'] as const;

/** Allowed approved-waste share of billed sales (%) before a branch alert fires. */
export const WASTE_MAX_PCT_OF_SALES = 3;

export interface WasteReason {
  id: string;
  name: string;
  category: WasteCategory;
  isActive: boolean;
  sortOrder: number;
}

export interface WasteRecord {
  id: string;
  wasteNumber: string;
  date: string;
  warehouseId: string;
  warehouseName: string;
  branchId: string | null;
  productId: string;
  productName: string;
  productSku: string | null;
  quantity: number;
  /** Audit unit snapshot from the product at save time (e.g. KG, PIECE). */
  unit: string | null;
  unitCost: number;
  totalValue: number;
  reasonId: string;
  reasonName: string;
  reasonCategory: WasteCategory;
  employeeId: string | null;
  employeeName: string | null;
  department: string | null;
  shiftId: string | null;
  lotId: string | null;
  lotNumber: string | null;
  recipeId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  branchName: string | null;
  createdById: string | null;
  notes: string | null;
  attachment: string | null;
  attachmentName: string | null;
  status: WasteStatus;
  issueId: string | null;
  rejectionReason: string | null;
  createdByName: string | null;
  approvedByName: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  createdAt: string;
}

export interface WasteInput {
  date?: string;
  warehouseId: string;
  productId: string;
  quantity: number;
  reasonId: string;
  employeeId?: string | null;
  employeeName?: string;
  department?: string | null;
  shiftId?: string | null;
  lotId?: string | null;
  notes?: string;
  attachment?: string | null;
  attachmentName?: string | null;
}

export interface WasteBranchRow {
  branchId: string;
  branchName: string;
  wasteValue: number;
  salesValue: number;
  wastePctOfSales: number;
}

export interface WasteAlert {
  branchId: string;
  branchName: string;
  wasteValue: number;
  salesValue: number;
  wastePctOfSales: number;
  thresholdPct: number;
  message: string;
}

export interface WasteReductionSuggestion {
  title: string;
  action: string;
  /** Waste value this suggestion addresses (major units), for sorting. */
  value: number;
}

export interface WasteFilters {
  status?: WasteStatus;
  reasonId?: string;
  warehouseId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}

export interface WasteSummary {
  approvedCount: number;
  approvedValue: number;
  pendingCount: number;
  pendingValue: number;
  draftCount: number;
  byReason: Array<{ reasonName: string; count: number; value: number }>;
  byItem: Array<{ productId: string; productName: string; count: number; quantity: number; value: number }>;
}

export interface WasteAnalytics {
  salesValue: number;
  wasteValue: number;
  /** Approved waste value as a percentage of billed sales in the same period. */
  wastePctOfSales: number;
  byCategory: Array<{ category: WasteCategory; label: string; count: number; value: number; pctOfWaste: number }>;
  /** Per ingredient: what the recipes say was consumed vs what actually left stock. */
  consumption: Array<{
    productId: string; productName: string; theoreticalQty: number; wasteQty: number; actualQty: number;
    varianceQty: number; variancePct: number; varianceValue: number;
  }>;
  unexplainedValue: number;
  byBranch: WasteBranchRow[];
  alerts: WasteAlert[];
}

const MAX_ATTACHMENT_CHARS = 3_000_000; // ≈2.2MB of binary as a data URL
const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;

/**
 * Restaurant waste (الهالك والتالف). A waste record is drafted, sent for approval and approved;
 * approval deducts the stock and posts the cost (Dr cost of goods 5201 / Cr inventory 1104)
 * through a system material issue, so the waste lands in operating cost.
 */
export class RestaurantWasteService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  private audit(
    actor: { id: string; fullName: string },
    action: string,
    recordId: string,
    oldValues: object | null,
    newValues: object | null,
  ): void {
    writeAuditLog({
      userId: actor.id,
      userName: actor.fullName,
      action,
      module: 'RESTAURANT',
      recordId,
      oldValues: oldValues ? JSON.stringify(oldValues) : undefined,
      newValues: newValues ? JSON.stringify(newValues) : undefined,
      source: 'RESTAURANT',
    });
  }

  private wasteAuditSnapshot(record: WasteRecord): object {
    return {
      wasteNumber: record.wasteNumber,
      date: record.date,
      warehouseId: record.warehouseId,
      branchId: record.branchId,
      productId: record.productId,
      quantity: record.quantity,
      unitCost: record.unitCost,
      totalValue: record.totalValue,
      reasonId: record.reasonId,
      unit: record.unit,
      employeeId: record.employeeId,
      employeeName: record.employeeName,
      department: record.department,
      shiftId: record.shiftId,
      lotId: record.lotId,
      recipeId: record.recipeId,
      supplierId: record.supplierId,
      supplierName: record.supplierName,
      notes: record.notes,
      attachmentName: record.attachmentName,
      status: record.status,
      issueId: record.issueId,
      rejectionReason: record.rejectionReason,
    };
  }

  // ── Reasons ─────────────────────────────────────────────────────────────

  public getReasons(includeInactive = false): WasteReason[] {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(
      `SELECT id, name, category, is_active AS isActive, sort_order AS sortOrder FROM restaurant_waste_reasons
       ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY sort_order, name`
    ).map((r) => ({ id: r.id, name: r.name, category: (r.category || 'OTHER') as WasteCategory, isActive: r.isActive === 1, sortOrder: r.sortOrder }));
  }

  public addReason(name: string, category: WasteCategory = 'OTHER'): WasteReason {
    const actor = this.requirePermission('restaurant.waste.manage');
    const clean = name.trim();
    if (!clean) throw new Error('اكتب اسم السبب.');
    if (!(category in WASTE_CATEGORY_LABEL)) throw new Error('نوع الهالك غير صالح.');
    const existing = this.db.query<{ id: string; isActive: number }>(
      `SELECT id, is_active AS isActive FROM restaurant_waste_reasons WHERE name = ?`, [clean]
    )[0];
    if (existing) {
      if (existing.isActive === 1) throw new Error('السبب موجود بالفعل.');
      this.db.run(`UPDATE restaurant_waste_reasons SET is_active = 1, category = ? WHERE id = ?`, [category, existing.id]);
      return this.getReasons(true).find((r) => r.id === existing.id)!;
    }
    const id = `rwr_${uuidv4().replace(/-/g, '').slice(0, 10)}`;
    const next = this.db.query<{ n: number }>(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM restaurant_waste_reasons`)[0]?.n ?? 1;
    this.db.run(`INSERT INTO restaurant_waste_reasons (id, name, category, sort_order) VALUES (?, ?, ?, ?)`, [id, clean, category, next]);
    this.audit(actor, 'إضافة سبب هالك', id, null, { name: clean, category } as unknown as WasteRecord);
    return { id, name: clean, category, isActive: true, sortOrder: next };
  }

  public setReasonActive(id: string, isActive: boolean): void {
    const actor = this.requirePermission('restaurant.waste.manage');
    const before = this.db.query<{ id: string; name: string; isActive: number }>(
      `SELECT id, name, is_active AS isActive FROM restaurant_waste_reasons WHERE id = ?`, [id]
    )[0];
    if (!before) throw new Error('سبب الهالك غير موجود.');
    this.db.run(`UPDATE restaurant_waste_reasons SET is_active = ? WHERE id = ?`, [isActive ? 1 : 0, id]);
    this.audit(actor, isActive ? 'تفعيل سبب هالك' : 'إيقاف سبب هالك', id, before, { ...before, isActive: isActive ? 1 : 0 } as unknown as WasteRecord);
  }

  public setReasonCategory(id: string, category: WasteCategory): void {
    const actor = this.requirePermission('restaurant.waste.manage');
    if (!(category in WASTE_CATEGORY_LABEL)) throw new Error('نوع الهالك غير صالح.');
    const before = this.db.query<{ id: string; name: string; category: string }>(
      `SELECT id, name, category FROM restaurant_waste_reasons WHERE id = ?`, [id]
    )[0];
    if (!before) throw new Error('سبب الهالك غير موجود.');
    this.db.run(`UPDATE restaurant_waste_reasons SET category = ? WHERE id = ?`, [category, id]);
    this.audit(actor, 'تغيير نوع سبب هالك', id, before, { ...before, category } as unknown as WasteRecord);
  }

  // ── Records ─────────────────────────────────────────────────────────────

  public getRecords(filters: WasteFilters = {}): WasteRecord[] {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const clauses = [scope.clause];
    const params: unknown[] = [...scope.params];
    if (filters.status) { clauses.push('r.status = ?'); params.push(filters.status); }
    if (filters.reasonId) { clauses.push('r.reason_id = ?'); params.push(filters.reasonId); }
    if (filters.warehouseId) { clauses.push('r.warehouse_id = ?'); params.push(filters.warehouseId); }
    if (filters.dateFrom) { clauses.push('r.date >= ?'); params.push(filters.dateFrom); }
    if (filters.dateTo) { clauses.push('r.date <= ?'); params.push(filters.dateTo); }
    if (filters.search?.trim()) {
      clauses.push('(r.waste_number LIKE ? OR p.name LIKE ? OR r.employee_name LIKE ?)');
      const like = `%${filters.search.trim()}%`;
      params.push(like, like, like);
    }
    return this.db.query<any>(
      `SELECT r.id, r.waste_number AS wasteNumber, r.date, r.warehouse_id AS warehouseId, w.name AS warehouseName,
              r.branch_id AS branchId, b.name AS branchName, r.product_id AS productId, p.name AS productName, p.sku AS productSku,
              r.quantity, r.unit, r.unit_cost AS unitCost, r.total_value AS totalValue, r.reason_id AS reasonId,
              r.reason_name AS reasonName, COALESCE(rr.category, 'OTHER') AS reasonCategory,
              r.employee_id AS employeeId, r.employee_name AS employeeName, r.department, r.shift_id AS shiftId,
              r.lot_id AS lotId, lot.lot_number AS lotNumber, r.recipe_id AS recipeId,
              r.supplier_id AS supplierId, r.supplier_name AS supplierName, r.notes, r.attachment,
              r.attachment_name AS attachmentName, r.status, r.issue_id AS issueId,
              r.rejection_reason AS rejectionReason, r.created_by AS createdById,
              cu.full_name AS createdByName, au.full_name AS approvedByName,
              r.submitted_at AS submittedAt, r.approved_at AS approvedAt, r.created_at AS createdAt
       FROM restaurant_waste_records r
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN products p ON p.id = r.product_id
       LEFT JOIN branches b ON b.id = r.branch_id
       LEFT JOIN product_expiry_lots lot ON lot.id = r.lot_id
       LEFT JOIN restaurant_waste_reasons rr ON rr.id = r.reason_id
       LEFT JOIN users cu ON cu.id = r.created_by
       LEFT JOIN users au ON au.id = r.approved_by
       WHERE ${clauses.join(' AND ')}
       ORDER BY r.date DESC, r.created_at DESC LIMIT 500`,
      params
    ).map((r: any): WasteRecord => ({
      ...r, unitCost: major(r.unitCost), totalValue: major(r.totalValue),
    }));
  }

  public getSummary(filters: WasteFilters = {}): WasteSummary {
    const rows = this.getRecords(filters);
    const summary: WasteSummary = { approvedCount: 0, approvedValue: 0, pendingCount: 0, pendingValue: 0, draftCount: 0, byReason: [], byItem: [] };
    const byReason = new Map<string, { count: number; value: number }>();
    const byItem = new Map<string, { productId: string; productName: string; count: number; quantity: number; value: number }>();
    for (const r of rows) {
      if (r.status === 'APPROVED') {
        summary.approvedCount += 1;
        summary.approvedValue += r.totalValue;
        const cur = byReason.get(r.reasonName) ?? { count: 0, value: 0 };
        byReason.set(r.reasonName, { count: cur.count + 1, value: cur.value + r.totalValue });
        const item = byItem.get(r.productId) ?? { productId: r.productId, productName: r.productName, count: 0, quantity: 0, value: 0 };
        item.count += 1; item.quantity += r.quantity; item.value += r.totalValue;
        byItem.set(r.productId, item);
      } else if (r.status === 'PENDING') {
        summary.pendingCount += 1;
        summary.pendingValue += r.totalValue;
      } else if (r.status === 'DRAFT') {
        summary.draftCount += 1;
      }
    }
    summary.approvedValue = round2(summary.approvedValue);
    summary.pendingValue = round2(summary.pendingValue);
    summary.byReason = [...byReason.entries()]
      .map(([reasonName, v]) => ({ reasonName, count: v.count, value: round2(v.value) }))
      .sort((a, b) => b.value - a.value);
    summary.byItem = [...byItem.values()]
      .map((v) => ({ ...v, quantity: round2(v.quantity), value: round2(v.value) }))
      .sort((a, b) => b.value - a.value)
      .slice(0, 10);
    return summary;
  }

  /**
   * Waste analysis for a period: waste as % of billed sales, waste by cause category, and per-ingredient
   * comparison of recipe (theoretical) consumption with the stock that actually left the warehouses.
   * Unexplained = actual − theoretical − approved waste (shrinkage, over-portioning, missing bills).
   */
  public getAnalytics(filters: { dateFrom?: string; dateTo?: string; warehouseId?: string } = {}): WasteAnalytics {
    const actor = this.requirePermission('restaurant.view');
    const scope = this.branchAccess.warehouseBranchScope('w', undefined, actor);
    const from = filters.dateFrom || '0000-01-01';
    const to = filters.dateTo || '9999-12-31';
    const whClause = filters.warehouseId ? 'AND w.id = ?' : '';
    const whParams = filters.warehouseId ? [filters.warehouseId] : [];

    const waste = this.getRecords({ status: 'APPROVED', dateFrom: filters.dateFrom, dateTo: filters.dateTo, warehouseId: filters.warehouseId });
    const wasteValue = round2(waste.reduce((sum, r) => sum + r.totalValue, 0));

    const salesRow = this.db.query<{ total: number }>(
      `SELECT COALESCE(SUM(oi.quantity * oi.unit_price_minor - oi.discount_minor), 0) AS total
       FROM restaurant_order_items oi
       JOIN restaurant_orders o ON o.id = oi.order_id
       JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.status = 'BILLED' AND oi.kitchen_status != 'VOID' AND date(o.created_at) BETWEEN ? AND ?
         AND ${scope.clause} ${whClause}`,
      [from, to, ...scope.params, ...whParams]
    )[0];
    const salesValue = round2(major(salesRow?.total));

    const catMap = new Map<WasteCategory, { count: number; value: number }>();
    for (const r of waste) {
      const cur = catMap.get(r.reasonCategory) ?? { count: 0, value: 0 };
      catMap.set(r.reasonCategory, { count: cur.count + 1, value: cur.value + r.totalValue });
    }
    const byCategory = [...catMap.entries()].map(([category, v]) => ({
      category, label: WASTE_CATEGORY_LABEL[category] ?? category, count: v.count, value: round2(v.value),
      pctOfWaste: wasteValue > 0 ? round2((v.value / wasteValue) * 100) : 0,
    })).sort((a, b) => b.value - a.value);

    const theoretical = new Map<string, { name: string; qty: number }>();
    const consumptions = this.db.query<{ linesJson: string }>(
      `SELECT c.lines_json AS linesJson FROM restaurant_recipe_consumptions c
       JOIN warehouses w ON w.id = c.warehouse_id
       WHERE c.status = 'DONE' AND date(c.created_at) BETWEEN ? AND ? AND ${scope.clause} ${whClause}`,
      [from, to, ...scope.params, ...whParams]
    );
    for (const c of consumptions) {
      let lines: Array<{ productId: string; productName: string; quantity: number }> = [];
      try { lines = JSON.parse(c.linesJson); } catch { continue; }
      for (const l of lines) {
        const cur = theoretical.get(l.productId) ?? { name: l.productName, qty: 0 };
        cur.qty += Number(l.quantity) || 0;
        theoretical.set(l.productId, cur);
      }
    }

    const wasteQty = new Map<string, number>();
    for (const r of waste) wasteQty.set(r.productId, (wasteQty.get(r.productId) ?? 0) + r.quantity);

    const actualRows = this.db.query<{ productId: string; productName: string; qty: number; cost: number }>(
      `SELECT it.product_id AS productId, p.name AS productName, -SUM(it.quantity_m2) AS qty, p.cost_price AS cost
       FROM inventory_transactions it
       JOIN warehouses w ON w.id = it.warehouse_id
       JOIN products p ON p.id = it.product_id
       WHERE it.quantity_m2 < 0 AND COALESCE(it.reference_type, '') IN ('MATERIAL_ISSUE')
         AND date(it.created_at) BETWEEN ? AND ? AND ${scope.clause} ${whClause}
         AND it.product_id IN (SELECT DISTINCT ri.product_id FROM restaurant_recipe_items ri)
       GROUP BY it.product_id`,
      [from, to, ...scope.params, ...whParams]
    );
    const actual = new Map(actualRows.map((r) => [r.productId, r]));
    const ids = new Set<string>([...theoretical.keys(), ...actual.keys()]);
    const consumption: WasteAnalytics['consumption'] = [];
    let unexplainedValue = 0;
    for (const id of ids) {
      const t = theoretical.get(id);
      const a = actual.get(id);
      const theoreticalQty = round2(t?.qty ?? 0);
      const wQty = round2(wasteQty.get(id) ?? 0);
      const actualQty = round2(a?.qty ?? 0);
      const varianceQty = round2(actualQty - theoreticalQty - wQty);
      const unitCost = major(a?.cost ?? 0);
      const varianceValue = round2(varianceQty * unitCost);
      unexplainedValue += varianceValue;
      consumption.push({
        productId: id, productName: t?.name ?? a?.productName ?? id, theoreticalQty, wasteQty: wQty, actualQty, varianceQty,
        variancePct: theoreticalQty > 0 ? round2((varianceQty / theoreticalQty) * 100) : 0, varianceValue,
      });
    }
    consumption.sort((x, y) => Math.abs(y.varianceValue) - Math.abs(x.varianceValue));

    // Per-branch comparison + threshold alerts (approved waste as % of that branch's billed sales).
    const branchNames = new Map<string, string>(
      this.db.query<{ id: string; name: string }>(`SELECT id, name FROM branches`).map((b) => [b.id, b.name]),
    );
    const wasteByBranch = new Map<string, number>();
    for (const r of waste) {
      const key = r.branchId ?? 'unassigned';
      wasteByBranch.set(key, (wasteByBranch.get(key) ?? 0) + r.totalValue);
    }
    const salesByBranch = new Map<string, number>();
    for (const row of this.db.query<{ branchId: string | null; total: number }>(
      `SELECT o.branch_id AS branchId, COALESCE(SUM(oi.quantity * oi.unit_price_minor - oi.discount_minor), 0) AS total
       FROM restaurant_order_items oi
       JOIN restaurant_orders o ON o.id = oi.order_id
       JOIN warehouses w ON w.id = o.warehouse_id
       WHERE o.status = 'BILLED' AND oi.kitchen_status != 'VOID' AND date(o.created_at) BETWEEN ? AND ?
         AND ${scope.clause} ${whClause}
       GROUP BY o.branch_id`,
      [from, to, ...scope.params, ...whParams],
    )) {
      salesByBranch.set(row.branchId ?? 'unassigned', major(row.total));
    }
    const byBranch: WasteBranchRow[] = [...new Set([...wasteByBranch.keys(), ...salesByBranch.keys()])]
      .map((branchId) => {
        const wv = round2(wasteByBranch.get(branchId) ?? 0);
        const sv = round2(salesByBranch.get(branchId) ?? 0);
        return {
          branchId, branchName: branchNames.get(branchId) ?? (branchId === 'unassigned' ? 'غير مُسنَد' : branchId),
          wasteValue: wv, salesValue: sv, wastePctOfSales: sv > 0 ? round2((wv / sv) * 100) : 0,
        };
      })
      .sort((a, b) => b.wastePctOfSales - a.wastePctOfSales);
    const alerts: WasteAlert[] = byBranch
      .filter((b) => b.salesValue > 0 && b.wastePctOfSales > WASTE_MAX_PCT_OF_SALES)
      .map((b) => ({
        ...b, thresholdPct: WASTE_MAX_PCT_OF_SALES,
        message: `هالك فرع «${b.branchName}» بلغ ${b.wastePctOfSales}% من المبيعات متجاوزًا الحد المسموح ${WASTE_MAX_PCT_OF_SALES}% (هالك ${b.wasteValue} من مبيعات ${b.salesValue}).`,
      }));

    return {
      salesValue, wasteValue,
      wastePctOfSales: salesValue > 0 ? round2((wasteValue / salesValue) * 100) : 0,
      byCategory, consumption, unexplainedValue: round2(unexplainedValue),
      byBranch, alerts,
    };
  }

  private getRecord(id: string): WasteRecord {
    const record = this.getRecords().find((r) => r.id === id);
    if (!record) throw new Error('عملية الهالك غير موجودة.');
    return record;
  }

  private validate(input: WasteInput, actor: NonNullable<ReturnType<typeof AuthService.requireAuth>>) {
    if (!input.warehouseId) throw new Error('اختر المخزن.');
    if (!input.productId) throw new Error('اختر الصنف.');
    if (!Number.isFinite(input.quantity) || input.quantity <= 0) throw new Error('الكمية يجب أن تكون أكبر من صفر.');
    this.branchAccess.requireWarehouseAuthorization(input.warehouseId, actor);
    const reason = this.db.query<{ id: string; name: string }>(
      `SELECT id, name FROM restaurant_waste_reasons WHERE id = ? AND is_active = 1`, [input.reasonId]
    )[0];
    if (!reason) throw new Error('اختر سبب الهالك.');
    const product = this.db.query<{ id: string; cost: number; unit: string | null }>(
      `SELECT id, cost_price AS cost, COALESCE(NULLIF(sell_unit, ''), base_unit) AS unit
       FROM products WHERE id = ?`, [input.productId]
    )[0];
    if (!product) throw new Error('الصنف غير موجود.');
    if (input.attachment && input.attachment.length > MAX_ATTACHMENT_CHARS) throw new Error('المرفق كبير جدًا (الحد 2 ميجابايت).');
    const wh = this.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM warehouses WHERE id = ?`, [input.warehouseId])[0];

    // Responsible employee: a linked user wins over the free-text name.
    let employeeId: string | null = null;
    let employeeName = input.employeeName?.trim() || actor.fullName;
    if (input.employeeId) {
      const emp = this.db.query<{ id: string; fullName: string }>(
        `SELECT id, full_name AS fullName FROM users WHERE id = ? AND is_active = 1`, [input.employeeId]
      )[0];
      if (!emp) throw new Error('الموظف المحدد غير موجود أو غير مفعّل.');
      employeeId = emp.id;
      employeeName = emp.fullName;
    }
    const department = input.department?.trim() || null;
    if (department && !(WASTE_DEPARTMENTS as readonly string[]).includes(department)) {
      throw new Error(`القسم يجب أن يكون أحد: ${WASTE_DEPARTMENTS.join('، ')}.`);
    }
    const shiftId = input.shiftId?.trim() || null;

    // Stock lot linkage: the lot must belong to this product/warehouse with balance left.
    let lotId: string | null = null;
    let lotNumber: string | null = null;
    let lotSupplierId: string | null = null;
    if (input.lotId) {
      const lot = this.db.query<{ id: string; lotNumber: string | null; supplierId: string | null; remaining: number }>(
        `SELECT id, lot_number AS lotNumber, supplier_id AS supplierId, quantity_remaining AS remaining
         FROM product_expiry_lots
         WHERE id = ? AND product_id = ? AND (warehouse_id = ? OR warehouse_id IS NULL)`,
        [input.lotId, input.productId, input.warehouseId],
      )[0];
      if (!lot) throw new Error('الدفعة المحددة لا تخص هذا الصنف أو المخزن.');
      if (!(Number(lot.remaining) > 0)) throw new Error('رصيد الدفعة المحددة مستهلك بالكامل.');
      lotId = lot.id;
      lotNumber = lot.lotNumber;
      lotSupplierId = lot.supplierId;
    }

    // Recipe linkage: the latest recipe that consumes this product as an ingredient.
    const recipe = this.db.query<{ recipeId: string }>(
      `SELECT ri.recipe_id AS recipeId
       FROM restaurant_recipe_items ri
       JOIN restaurant_recipes r ON r.id = ri.recipe_id
       WHERE ri.product_id = ?
       ORDER BY r.updated_at DESC LIMIT 1`,
      [input.productId],
    )[0];

    // Supplier linkage: the linked lot's supplier, falling back to the latest received batch's supplier.
    const batchSupplier = lotSupplierId ?? this.db.query<{ supplierId: string | null }>(
      `SELECT supplier_id AS supplierId FROM product_batches
       WHERE product_id = ? AND supplier_id IS NOT NULL
       ORDER BY received_date DESC, created_at DESC LIMIT 1`,
      [input.productId],
    )[0]?.supplierId ?? null;
    const supplierId = batchSupplier;
    let supplierName: string | null = null;
    if (supplierId) {
      supplierName = this.db.query<{ name: string }>(`SELECT name FROM suppliers WHERE id = ?`, [supplierId])[0]?.name ?? null;
    }

    return {
      reason,
      unitCostMinor: Number(product.cost || 0),
      branchId: wh?.branchId ?? null,
      unit: product.unit || null,
      employeeId, employeeName, department, shiftId,
      lotId, lotNumber, recipeId: recipe?.recipeId ?? null,
      supplierId, supplierName,
    };
  }

  /** Stock on hand (net of reservations) of a product in a warehouse — shown in the form as a hint. */
  public getAvailableQuantity(warehouseId: string, productId: string): number {
    this.requirePermission('restaurant.view');
    const row = this.db.query<{ available: number }>(
      `SELECT quantity_m2 - COALESCE(reserved_m2, 0) AS available FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?`,
      [warehouseId, productId]
    )[0];
    return Number(row?.available ?? 0);
  }

  /** Stock lots with balance left for a product in a warehouse (for the waste form's lot picker). */
  public getProductLots(warehouseId: string, productId: string): Array<{ id: string; lotNumber: string | null; expiryDate: string; remaining: number; supplierId: string | null; supplierName: string | null }> {
    this.requirePermission('restaurant.view');
    if (!warehouseId || !productId) return [];
    return this.db.query<any>(
      `SELECT l.id, l.lot_number AS lotNumber, l.expiry_date AS expiryDate, l.quantity_remaining AS remaining,
              l.supplier_id AS supplierId, s.name AS supplierName
       FROM product_expiry_lots l
       LEFT JOIN suppliers s ON s.id = l.supplier_id
       WHERE l.product_id = ? AND (l.warehouse_id = ? OR l.warehouse_id IS NULL) AND l.quantity_remaining > 0
       ORDER BY l.expiry_date ASC LIMIT 50`,
      [productId, warehouseId],
    ).map((l: any) => ({ ...l, remaining: Number(l.remaining) }));
  }

  /** Active users who can be recorded as the responsible employee on a waste record. */
  public getEmployees(): Array<{ id: string; name: string }> {
    this.requirePermission('restaurant.view');
    return this.db.query<{ id: string; name: string }>(
      `SELECT id, full_name AS name FROM users WHERE is_active = 1 ORDER BY full_name LIMIT 300`,
    );
  }

  /** Operation shifts (today or currently open) a waste record can be attributed to. */
  public getShifts(): Array<{ id: string; label: string }> {
    const actor = this.requirePermission('restaurant.view');
    try {
      const scope = this.branchAccess.sqlScope('os.branch_id', undefined, actor);
      return this.db.query<any>(
        `SELECT os.id, os.business_date AS businessDate, os.status, sd.name AS definitionName
         FROM operation_shifts os
         LEFT JOIN operation_shift_definitions sd ON sd.id = os.definition_id
         WHERE ${scope.clause} AND (date(os.business_date) = date('now') OR os.status = 'OPEN')
         ORDER BY os.business_date DESC LIMIT 20`,
        scope.params,
      ).map((r: any) => ({
        id: r.id,
        label: `${r.definitionName ?? 'وردية'} — ${String(r.businessDate ?? '').slice(0, 10)} (${r.status ?? ''})`,
      }));
    } catch { return []; }
  }

  /**
   * Rule-based reduction actions derived from the period's approved waste:
   * dominant cause categories, the largest unexplained consumption variance,
   * and employees with repeatedly approved waste.
   */
  public getReductionSuggestions(filters: { dateFrom?: string; dateTo?: string; warehouseId?: string } = {}): WasteReductionSuggestion[] {
    this.requirePermission('restaurant.view');
    const analytics = this.getAnalytics(filters);
    const suggestions: WasteReductionSuggestion[] = [];
    const CATEGORY_ACTIONS: Partial<Record<WasteCategory, { title: string; action: string }>> = {
      EXPIRY: { title: 'تقليل هالك انتهاء الصلاحية', action: 'فعّل الصرف FEFO، راجع تواريخ الصلاحية أسبوعياً وخفّض كميات الطلب من الأصناف بطيئة الحركة.' },
      SPOILAGE: { title: 'تقليل التلف أثناء التخزين', action: 'راجع درجات حرارة التخزين وسلسلة التبريد وترتيب التخزين وافصل التالف مبكراً في منطقة الحجر.' },
      PREP: { title: 'تقليل هالك التحضير', action: 'عاير حصص الوصفات بالجرامات وراجع تقطيع وتجهيز التحضير اليومي (mise en place) قبل الذروة.' },
      KITCHEN_ERROR: { title: 'تقليل أخطاء المطبخ', action: 'راجع ترتيب محطات العمل وكروت الطلبات، ودرب الموظفين المتكرر خطؤهم على وصفات الأصناف الأكثر هالكاً.' },
      CUSTOMER_RETURN: { title: 'تقليل مرتجعات العملاء', action: 'أكّد الطلبات الخاصة قبل التحضير وراجع سياسة الإلغاء بعد بدء التحضير مع الكاشير والموزعين.' },
      SAMPLES: { title: 'ضبط هالك العينات والتذوق', action: 'حدّد سقف عينات شهري باعتماد مسبق وسجّل كل عينة بسببها حتى لا تتحول إلى قناة هالك غير مراقبة.' },
      UNUSUAL: { title: 'التحقيق في الهالك غير المعتاد', action: 'راجع كل عملية هالك غير معتاد مع مسؤول الوردية ووثّق سببها الجذري قبل اعتمادها.' },
      OTHER: { title: 'تصنيف أسباب أخرى', action: 'أعد تصنيف أسباب «أخرى» إلى أسباب معيارية أدق حتى يمكن قياس مصدر الفاقد وعلاجه.' },
    };
    for (const c of analytics.byCategory) {
      if (analytics.wasteValue <= 0 || (c.value / analytics.wasteValue) * 100 < 20) continue;
      const rule = CATEGORY_ACTIONS[c.category];
      if (rule) suggestions.push({ ...rule, value: c.value });
    }
    const worst = analytics.consumption.find((x) => x.varianceQty > 0 && x.variancePct > 10);
    if (worst) {
      suggestions.push({
        title: `التحقيق في انحراف استهلاك «${worst.productName}»`,
        action: `الفرق غير المفسّر ${worst.varianceQty} (${worst.variancePct}%) بقيمة ${worst.varianceValue}: راجع معايرة الحصص والجرد والهالك المسجل لهذا الصنف.`,
        value: Math.abs(worst.varianceValue),
      });
    }
    const approved = this.getRecords({ status: 'APPROVED', dateFrom: filters.dateFrom, dateTo: filters.dateTo, warehouseId: filters.warehouseId });
    const empCounts = new Map<string, number>();
    const empValues = new Map<string, number>();
    for (const r of approved) {
      if (!r.employeeName) continue;
      empCounts.set(r.employeeName, (empCounts.get(r.employeeName) ?? 0) + 1);
      empValues.set(r.employeeName, (empValues.get(r.employeeName) ?? 0) + r.totalValue);
    }
    for (const [name, count] of empCounts) {
      if (count >= 3) {
        suggestions.push({
          title: `مراجعة هالك متكرر للموظف ${name}`,
          action: `${count} عمليات هالك معتمدة في الفترة بقيمة ${round2(empValues.get(name) ?? 0)}: راجع التدريب على التحضير والتخزين مع مسؤول الوردية.`,
          value: round2(empValues.get(name) ?? 0),
        });
      }
    }
    return suggestions.sort((a, b) => b.value - a.value).slice(0, 8);
  }

  /** Create a DRAFT, or update an existing DRAFT/REJECTED record when `id` is given. */
  public saveDraft(input: WasteInput, id?: string): WasteRecord {
    const actor = this.requirePermission('restaurant.waste.manage');
    const v = this.validate(input, actor);
    const { reason, unitCostMinor, branchId } = v;
    const totalMinor = minor(input.quantity * major(unitCostMinor));
    const date = input.date || localDateString();
    const employee = v.employeeName;

    if (id) {
      const existing = this.getRecord(id);
      if (existing.status !== 'DRAFT' && existing.status !== 'REJECTED') throw new Error('لا يمكن تعديل عملية قيد الاعتماد أو معتمدة.');
      this.db.run(
        `UPDATE restaurant_waste_records SET date = ?, warehouse_id = ?, branch_id = ?, product_id = ?, quantity = ?, unit = ?,
           unit_cost = ?, total_value = ?, reason_id = ?, reason_name = ?, employee_id = ?, employee_name = ?, department = ?,
           shift_id = ?, lot_id = ?, recipe_id = ?, supplier_id = ?, supplier_name = ?, notes = ?,
           attachment = ?, attachment_name = ?, status = 'DRAFT', rejection_reason = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [date, input.warehouseId, branchId, input.productId, input.quantity, v.unit, unitCostMinor, totalMinor, reason.id, reason.name,
          v.employeeId, employee, v.department, v.shiftId, v.lotId, v.recipeId, v.supplierId, v.supplierName,
          input.notes?.trim() || null, input.attachment ?? null, input.attachmentName ?? null, id]
      );
      const updated = this.getRecord(id);
      this.audit(actor, 'تعديل مسودة هالك', id, this.wasteAuditSnapshot(existing), this.wasteAuditSnapshot(updated));
      return updated;
    }

    const newId = `rw_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((tx) => {
      const wasteNumber = tx.nextNumber('WST');
      tx.run(
        `INSERT INTO restaurant_waste_records (id, waste_number, date, warehouse_id, branch_id, product_id, quantity, unit, unit_cost,
           total_value, reason_id, reason_name, employee_id, employee_name, department, shift_id, lot_id, recipe_id,
           supplier_id, supplier_name, notes, attachment, attachment_name, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
        [newId, wasteNumber, date, input.warehouseId, branchId, input.productId, input.quantity, v.unit, unitCostMinor, totalMinor,
          reason.id, reason.name, v.employeeId, employee, v.department, v.shiftId, v.lotId, v.recipeId, v.supplierId, v.supplierName,
          input.notes?.trim() || null, input.attachment ?? null, input.attachmentName ?? null, actor.id]
      );
    });
    const created = this.getRecord(newId);
    this.audit(actor, 'تسجيل مسودة هالك', newId, null, this.wasteAuditSnapshot(created));
    return created;
  }

  public submitForApproval(id: string): WasteRecord {
    const actor = this.requirePermission('restaurant.waste.manage');
    const record = this.getRecord(id);
    if (record.status !== 'DRAFT' && record.status !== 'REJECTED') throw new Error('العملية ليست مسودة.');
    this.db.run(
      `UPDATE restaurant_waste_records SET status = 'PENDING', submitted_at = CURRENT_TIMESTAMP, rejection_reason = NULL,
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]
    );
    const submitted = this.getRecord(id);
    this.audit(actor, 'إرسال هالك للموافقة', id, this.wasteAuditSnapshot(record), this.wasteAuditSnapshot(submitted));
    return submitted;
  }

  /**
   * Approve: deduct stock + post cost atomically via a system material issue, then freeze the cost on the record.
   * Value/type gating: when the `restaurant.waste.approve` policy requires approval
   * (APPROVAL mode, or total value above maxValue) — or the waste is of the UNUSUAL
   * type — a separate approval request must be approved first and consumed here.
   * Segregation: when a policy row disables self-approval, the record's creator
   * can never approve it (even an admin), regardless of value.
   */
  public async approve(id: string, approvalId?: string): Promise<WasteRecord> {
    const actor = this.requirePermission('restaurant.waste.approve');
    const record = this.getRecord(id);
    if (record.status !== 'PENDING' && record.status !== 'DRAFT') throw new Error('لا يمكن اعتماد هذه العملية في حالتها الحالية.');
    this.branchAccess.requireWarehouseAuthorization(record.warehouseId, actor);

    const policyRow = this.db.query<{ allowSelf: number }>(
      `SELECT allow_self_approval AS allowSelf FROM approval_policies WHERE operation_code = 'restaurant.waste.approve'`,
    )[0];
    if (policyRow && Number(policyRow.allowSelf) === 0 && record.createdById && record.createdById === actor.id) {
      throw new Error('لا يمكنك اعتماد عملية هالك أنشأتها بنفسك — فصل المهام مطلوب في سياسة الاعتماد.');
    }

    let consumedApproval: string | null = null;
    const gate = new OperationApprovalGate(this.db);
    const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN';
    if (!isAdmin) {
      const policy = new ApprovalPolicyService().getPolicy('restaurant.waste.approve');
      const { required } = gate.evaluate('restaurant.waste.approve', record.totalValue);
      const needsApproval = required || record.reasonCategory === 'UNUSUAL';
      if (needsApproval) {
        const matchDetails = { wasteId: id };
        if (approvalId) {
          gate.assertApproved(approvalId, 'restaurant.waste.approve', matchDetails);
          consumedApproval = approvalId;
        } else {
          const found = gate.findApproved('restaurant.waste.approve', 'OTHER', matchDetails);
          if (found) consumedApproval = found;
          else {
            const requestedId = gate.requestApproval({
              operationCode: 'restaurant.waste.approve', requestType: 'OTHER',
              title: `اعتماد هالك ${record.wasteNumber}`, branchId: record.branchId ?? undefined,
              requestedValue: record.totalValue,
              details: { ...matchDetails, dedupeKey: `restaurant-waste:${id}`, policy },
            });
            gate.throwRequested(requestedId);
          }
        }
      }
    }
    if (consumedApproval) gate.consume(consumedApproval, 'RESTAURANT_WASTE', id, this.db);

    // A lot disposal (restaurant stock control) writes the lot off only through this approved stock movement.
    const disposal = (await this.db.queryAsync<{ id: string; lotId: string; quantity: number }>(
      `SELECT id, lot_id AS lotId, quantity FROM restaurant_lot_quarantine WHERE waste_id = ? AND status = 'DISPOSAL_PENDING'`, [id]
    ))[0];
    const lotSnapshot = disposal || record.lotId
      ? await this.db.queryAsync<{ id: string; remaining: number }>(
        `SELECT id, quantity_remaining AS remaining FROM product_expiry_lots WHERE product_id = ? AND (warehouse_id = ? OR warehouse_id IS NULL)`,
        [record.productId, record.warehouseId])
      : [];

    const issue = await new MaterialIssueService().postSystemIssue({
      requestorType: 'SALES',
      requestorId: record.id,
      requestorName: `هالك مطعم ${record.wasteNumber}`,
      warehouseId: record.warehouseId,
      items: [{ productId: record.productId, quantity: record.quantity, notes: record.reasonName }],
      notes: `هالك مطعم ${record.wasteNumber} — ${record.reasonName}`,
    });
    if (disposal) {
      // The issue's FEFO hook may have drawn from other lots: restore them, then write off exactly the disposed lot.
      for (const l of lotSnapshot) await this.db.runAsync(`UPDATE product_expiry_lots SET quantity_remaining = ? WHERE id = ?`, [l.remaining, l.id]);
      await this.db.runAsync(`UPDATE product_expiry_lots SET quantity_remaining = MAX(0, quantity_remaining - ?) WHERE id = ?`, [disposal.quantity, disposal.lotId]);
      await this.db.runAsync(`UPDATE restaurant_lot_quarantine SET status = 'DISPOSED', resolved_at = CURRENT_TIMESTAMP WHERE id = ?`, [disposal.id]);
    } else if (record.lotId) {
      // A manually linked lot: undo the issue's FEFO draw, then write off exactly the recorded quantity from that lot (no double deduction).
      for (const l of lotSnapshot) await this.db.runAsync(`UPDATE product_expiry_lots SET quantity_remaining = ? WHERE id = ?`, [l.remaining, l.id]);
      await this.db.runAsync(`UPDATE product_expiry_lots SET quantity_remaining = MAX(0, quantity_remaining - ?) WHERE id = ?`, [record.quantity, record.lotId]);
    }
    const unitCost = issue.items[0]?.unitCost ?? record.unitCost;
    const total = issue.totalValue || round2(unitCost * record.quantity);
    await this.db.runAsync(
      `UPDATE restaurant_waste_records SET status = 'APPROVED', issue_id = ?, unit_cost = ?, total_value = ?, approved_by = ?,
         approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [issue.id, minor(unitCost), minor(total), actor.id, id]
    );
    const approved = this.getRecord(id);
    this.audit(actor, 'اعتماد هالك وخصم المخزون', id, this.wasteAuditSnapshot(record), this.wasteAuditSnapshot(approved));
    return approved;
  }

  public reject(id: string, reason: string): WasteRecord {
    const actor = this.requirePermission('restaurant.waste.approve');
    const record = this.getRecord(id);
    if (record.status !== 'PENDING') throw new Error('الرفض متاح للعمليات المرسلة للموافقة فقط.');
    if (!reason.trim()) throw new Error('اكتب سبب الرفض.');
    this.db.run(
      `UPDATE restaurant_waste_records SET status = 'REJECTED', rejection_reason = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [reason.trim(), id]
    );
    this.db.run(`UPDATE restaurant_lot_quarantine SET status = 'HELD', waste_id = NULL WHERE waste_id = ? AND status = 'DISPOSAL_PENDING'`, [id]);
    this.audit(actor, 'رفض هالك', id, this.wasteAuditSnapshot(record), this.wasteAuditSnapshot(this.getRecord(id)));
    return this.getRecord(id);
  }

  public deleteDraft(id: string): void {
    const actor = this.requirePermission('restaurant.waste.manage');
    const record = this.getRecord(id);
    if (record.status !== 'DRAFT' && record.status !== 'REJECTED') throw new Error('يمكن حذف المسودات والمرفوضة فقط.');
    this.db.run(`DELETE FROM restaurant_waste_records WHERE id = ?`, [id]);
    this.audit(actor, 'حذف مسودة هالك', id, this.wasteAuditSnapshot(record), null);
  }
}
