import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { localDateString } from '../../../utils/shared/date';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { MaterialIssueService } from '../inventory/MaterialIssueService';

export type WasteStatus = 'DRAFT' | 'PENDING' | 'APPROVED' | 'REJECTED';

export interface WasteReason {
  id: string;
  name: string;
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
  unitCost: number;
  totalValue: number;
  reasonId: string;
  reasonName: string;
  employeeName: string | null;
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
  employeeName?: string;
  notes?: string;
  attachment?: string | null;
  attachmentName?: string | null;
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
}

const MAX_ATTACHMENT_CHARS = 3_000_000; // ≈2.2MB of binary as a data URL
const minor = (value: number) => Math.round(value * 100);
const major = (value: number | null | undefined) => Number(value || 0) / 100;
const round2 = (value: number) => Math.round(value * 100) / 100;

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

  private audit(actor: { id: string; fullName: string }, action: string, recordId: string, values: object): void {
    try {
      this.db.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, ?, 'RESTAURANT', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, action, recordId, JSON.stringify(values)]
      );
    } catch { /* audit is best-effort */ }
  }

  // ── Reasons ─────────────────────────────────────────────────────────────

  public getReasons(includeInactive = false): WasteReason[] {
    this.requirePermission('restaurant.view');
    return this.db.query<any>(
      `SELECT id, name, is_active AS isActive, sort_order AS sortOrder FROM restaurant_waste_reasons
       ${includeInactive ? '' : 'WHERE is_active = 1'} ORDER BY sort_order, name`
    ).map((r) => ({ id: r.id, name: r.name, isActive: r.isActive === 1, sortOrder: r.sortOrder }));
  }

  public addReason(name: string): WasteReason {
    const actor = this.requirePermission('restaurant.waste.manage');
    const clean = name.trim();
    if (!clean) throw new Error('اكتب اسم السبب.');
    const existing = this.db.query<{ id: string; isActive: number }>(
      `SELECT id, is_active AS isActive FROM restaurant_waste_reasons WHERE name = ?`, [clean]
    )[0];
    if (existing) {
      if (existing.isActive === 1) throw new Error('السبب موجود بالفعل.');
      this.db.run(`UPDATE restaurant_waste_reasons SET is_active = 1 WHERE id = ?`, [existing.id]);
      return this.getReasons(true).find((r) => r.id === existing.id)!;
    }
    const id = `rwr_${uuidv4().replace(/-/g, '').slice(0, 10)}`;
    const next = this.db.query<{ n: number }>(`SELECT COALESCE(MAX(sort_order), 0) + 1 AS n FROM restaurant_waste_reasons`)[0]?.n ?? 1;
    this.db.run(`INSERT INTO restaurant_waste_reasons (id, name, sort_order) VALUES (?, ?, ?)`, [id, clean, next]);
    this.audit(actor, 'إضافة سبب هالك', id, { name: clean });
    return { id, name: clean, isActive: true, sortOrder: next };
  }

  public setReasonActive(id: string, isActive: boolean): void {
    const actor = this.requirePermission('restaurant.waste.manage');
    this.db.run(`UPDATE restaurant_waste_reasons SET is_active = ? WHERE id = ?`, [isActive ? 1 : 0, id]);
    this.audit(actor, isActive ? 'تفعيل سبب هالك' : 'إيقاف سبب هالك', id, {});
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
              r.branch_id AS branchId, r.product_id AS productId, p.name AS productName, p.sku AS productSku,
              r.quantity, r.unit_cost AS unitCost, r.total_value AS totalValue, r.reason_id AS reasonId,
              r.reason_name AS reasonName, r.employee_name AS employeeName, r.notes, r.attachment,
              r.attachment_name AS attachmentName, r.status, r.issue_id AS issueId,
              r.rejection_reason AS rejectionReason, cu.full_name AS createdByName, au.full_name AS approvedByName,
              r.submitted_at AS submittedAt, r.approved_at AS approvedAt, r.created_at AS createdAt
       FROM restaurant_waste_records r
       JOIN warehouses w ON w.id = r.warehouse_id
       JOIN products p ON p.id = r.product_id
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
    const summary: WasteSummary = { approvedCount: 0, approvedValue: 0, pendingCount: 0, pendingValue: 0, draftCount: 0, byReason: [] };
    const byReason = new Map<string, { count: number; value: number }>();
    for (const r of rows) {
      if (r.status === 'APPROVED') {
        summary.approvedCount += 1;
        summary.approvedValue += r.totalValue;
        const cur = byReason.get(r.reasonName) ?? { count: 0, value: 0 };
        byReason.set(r.reasonName, { count: cur.count + 1, value: cur.value + r.totalValue });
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
    return summary;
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
    const product = this.db.query<{ id: string; cost: number }>(
      `SELECT id, cost_price AS cost FROM products WHERE id = ?`, [input.productId]
    )[0];
    if (!product) throw new Error('الصنف غير موجود.');
    if (input.attachment && input.attachment.length > MAX_ATTACHMENT_CHARS) throw new Error('المرفق كبير جدًا (الحد 2 ميجابايت).');
    const wh = this.db.query<{ branchId: string | null }>(`SELECT branch_id AS branchId FROM warehouses WHERE id = ?`, [input.warehouseId])[0];
    return { reason, unitCostMinor: Number(product.cost || 0), branchId: wh?.branchId ?? null };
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

  /** Create a DRAFT, or update an existing DRAFT/REJECTED record when `id` is given. */
  public saveDraft(input: WasteInput, id?: string): WasteRecord {
    const actor = this.requirePermission('restaurant.waste.manage');
    const { reason, unitCostMinor, branchId } = this.validate(input, actor);
    const totalMinor = minor(input.quantity * major(unitCostMinor));
    const date = input.date || localDateString();
    const employee = input.employeeName?.trim() || actor.fullName;

    if (id) {
      const existing = this.getRecord(id);
      if (existing.status !== 'DRAFT' && existing.status !== 'REJECTED') throw new Error('لا يمكن تعديل عملية قيد الاعتماد أو معتمدة.');
      this.db.run(
        `UPDATE restaurant_waste_records SET date = ?, warehouse_id = ?, branch_id = ?, product_id = ?, quantity = ?,
           unit_cost = ?, total_value = ?, reason_id = ?, reason_name = ?, employee_name = ?, notes = ?,
           attachment = ?, attachment_name = ?, status = 'DRAFT', rejection_reason = NULL, updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [date, input.warehouseId, branchId, input.productId, input.quantity, unitCostMinor, totalMinor, reason.id, reason.name,
          employee, input.notes?.trim() || null, input.attachment ?? null, input.attachmentName ?? null, id]
      );
      this.audit(actor, 'تعديل مسودة هالك', id, { quantity: input.quantity });
      return this.getRecord(id);
    }

    const newId = `rw_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.executeTransaction((tx) => {
      const wasteNumber = tx.nextNumber('WST');
      tx.run(
        `INSERT INTO restaurant_waste_records (id, waste_number, date, warehouse_id, branch_id, product_id, quantity, unit_cost,
           total_value, reason_id, reason_name, employee_name, notes, attachment, attachment_name, status, created_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
        [newId, wasteNumber, date, input.warehouseId, branchId, input.productId, input.quantity, unitCostMinor, totalMinor,
          reason.id, reason.name, employee, input.notes?.trim() || null, input.attachment ?? null, input.attachmentName ?? null, actor.id]
      );
    });
    this.audit(actor, 'تسجيل مسودة هالك', newId, { quantity: input.quantity, productId: input.productId });
    return this.getRecord(newId);
  }

  public submitForApproval(id: string): WasteRecord {
    const actor = this.requirePermission('restaurant.waste.manage');
    const record = this.getRecord(id);
    if (record.status !== 'DRAFT' && record.status !== 'REJECTED') throw new Error('العملية ليست مسودة.');
    this.db.run(
      `UPDATE restaurant_waste_records SET status = 'PENDING', submitted_at = CURRENT_TIMESTAMP, rejection_reason = NULL,
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`, [id]
    );
    this.audit(actor, 'إرسال هالك للموافقة', id, { wasteNumber: record.wasteNumber });
    return this.getRecord(id);
  }

  /** Approve: deduct stock + post cost atomically via a system material issue, then freeze the cost on the record. */
  public approve(id: string): WasteRecord {
    const actor = this.requirePermission('restaurant.waste.approve');
    const record = this.getRecord(id);
    if (record.status !== 'PENDING' && record.status !== 'DRAFT') throw new Error('لا يمكن اعتماد هذه العملية في حالتها الحالية.');
    this.branchAccess.requireWarehouseAuthorization(record.warehouseId, actor);

    const issue = new MaterialIssueService().postSystemIssue({
      requestorType: 'SALES',
      requestorId: record.id,
      requestorName: `هالك مطعم ${record.wasteNumber}`,
      warehouseId: record.warehouseId,
      items: [{ productId: record.productId, quantity: record.quantity, notes: record.reasonName }],
      notes: `هالك مطعم ${record.wasteNumber} — ${record.reasonName}`,
    });
    const unitCost = issue.items[0]?.unitCost ?? record.unitCost;
    const total = issue.totalValue || round2(unitCost * record.quantity);
    this.db.run(
      `UPDATE restaurant_waste_records SET status = 'APPROVED', issue_id = ?, unit_cost = ?, total_value = ?, approved_by = ?,
         approved_at = CURRENT_TIMESTAMP, updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [issue.id, minor(unitCost), minor(total), actor.id, id]
    );
    this.audit(actor, 'اعتماد هالك وخصم المخزون', id, { wasteNumber: record.wasteNumber, issue: issue.issueNumber, value: total });
    return this.getRecord(id);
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
    this.audit(actor, 'رفض هالك', id, { wasteNumber: record.wasteNumber, reason: reason.trim() });
    return this.getRecord(id);
  }

  public deleteDraft(id: string): void {
    const actor = this.requirePermission('restaurant.waste.manage');
    const record = this.getRecord(id);
    if (record.status !== 'DRAFT' && record.status !== 'REJECTED') throw new Error('يمكن حذف المسودات والمرفوضة فقط.');
    this.db.run(`DELETE FROM restaurant_waste_records WHERE id = ?`, [id]);
    this.audit(actor, 'حذف مسودة هالك', id, { wasteNumber: record.wasteNumber });
  }
}
