import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { RestaurantAuditIntegrityService } from './RestaurantAuditIntegrityService';
import { round2 } from './restaurantMoney';

export type LeakKind = 'CONSUMPTION_VARIANCE' | 'UNUSUAL_WASTE' | 'SUSPICIOUS_DISCOUNT' | 'SUSPICIOUS_RETURN' | 'MISSING_CONSUMPTION' | 'CASH_DIFFERENCE' | 'FREQUENT_CANCELLATIONS';
export type LeakSeverity = 'INFO' | 'WARNING' | 'CRITICAL';
export type LeakStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED' | 'DISMISSED';

export interface LeakThresholds {
  consumptionVariancePct: number;
  wasteValuePct: number;
  discountPct: number;
  returnAfterHours: number;
  minAlertAmount: number;
  cashDifferenceAmount: number;
  cancellationsPerUser: number;
}

export interface ProfitLeakAlert {
  id: string;
  alertNumber: string;
  branchId: string | null;
  kind: LeakKind;
  severity: LeakSeverity;
  title: string;
  details: string;
  referenceId: string | null;
  referenceType: string | null;
  theoreticalValue: number;
  actualValue: number;
  varianceValue: number;
  variancePct: number;
  thresholdValue: number;
  currencyAmount: number;
  status: LeakStatus;
  periodFrom: string | null;
  periodTo: string | null;
  auditId: string | null;
  createdAt: string;
}

export type LeakCaseEventType = 'ASSIGN' | 'NOTE' | 'EVIDENCE' | 'CLOSE_REQUEST' | 'CLOSE_APPROVED' | 'CLOSE_REJECTED';
export interface LeakCaseEvent {
  id: string;
  alertId: string;
  eventType: LeakCaseEventType;
  body: string | null;
  assigneeId: string | null;
  assigneeName: string | null;
  attachment: string | null;
  attachmentName: string | null;
  actorId: string;
  actorName: string | null;
  createdAt: string;
}
export interface LeakCase {
  alertId: string;
  assigneeId: string | null;
  assigneeName: string | null;
  /** A closure was requested and neither approved nor rejected yet. */
  closurePending: boolean;
  closureRequestedBy: string | null;
  events: LeakCaseEvent[];
}
const MAX_LEAK_ATTACHMENT_CHARS = 2_800_000;

export interface LeakDetectionResult {
  periodFrom: string | null;
  periodTo: string | null;
  scanned: number;
  created: number;
  thresholds: LeakThresholds;
}

export interface LeakSummary {
  openCount: number;
  criticalCount: number;
  estimatedLoss: number;
  byKind: Array<{ kind: LeakKind; count: number; value: number }>;
}

const KIND_LABEL: Record<LeakKind, string> = {
  CONSUMPTION_VARIANCE: 'انحراف استهلاك المكونات',
  UNUSUAL_WASTE: 'هالك غير معتاد',
  SUSPICIOUS_DISCOUNT: 'خصم مشبوه',
  SUSPICIOUS_RETURN: 'مرتجع مشبوه',
  MISSING_CONSUMPTION: 'خصم وصفة مفقود',
  CASH_DIFFERENCE: 'فرق صندوق',
  FREQUENT_CANCELLATIONS: 'إلغاءات متكررة',
};

const major = (value: number | null | undefined) => Number(value || 0) / 100;

/**
 * Detects profit leakage in a restaurant by comparing theoretical ingredient
 * consumption (recipe × sold quantity) with what was actually deducted from
 * stock, and by flagging unusual waste, discounts and returns.
 *
 * Every detection is recorded in the tamper-evident audit trail.
 */
export class RestaurantProfitLeakService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private audit = new RestaurantAuditIntegrityService();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  public getThresholds(): LeakThresholds {
    this.requirePermission('restaurant.leaks.view');
    const row = this.db.query<any>(
      `SELECT consumption_variance_pct AS consumptionVariancePct, waste_value_pct AS wasteValuePct,
              discount_pct AS discountPct, return_after_hours AS returnAfterHours,
              min_alert_amount AS minAlertAmount,
              cash_difference_amount AS cashDifferenceAmount, cancellations_per_user AS cancellationsPerUser
       FROM restaurant_profit_leak_settings WHERE id = 'rpls_default'`
    )[0];
    return {
      consumptionVariancePct: Number(row?.consumptionVariancePct ?? 10),
      wasteValuePct: Number(row?.wasteValuePct ?? 3),
      discountPct: Number(row?.discountPct ?? 20),
      returnAfterHours: Number(row?.returnAfterHours ?? 48),
      minAlertAmount: Number(row?.minAlertAmount ?? 0),
      cashDifferenceAmount: Number(row?.cashDifferenceAmount ?? 50),
      cancellationsPerUser: Number(row?.cancellationsPerUser ?? 5),
    };
  }

  public setThresholds(input: Partial<LeakThresholds>): LeakThresholds {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const current = this.getThresholds();
    const next: LeakThresholds = {
      consumptionVariancePct: Number.isFinite(input.consumptionVariancePct) ? Math.max(0, input.consumptionVariancePct!) : current.consumptionVariancePct,
      wasteValuePct: Number.isFinite(input.wasteValuePct) ? Math.max(0, input.wasteValuePct!) : current.wasteValuePct,
      discountPct: Number.isFinite(input.discountPct) ? Math.max(0, input.discountPct!) : current.discountPct,
      returnAfterHours: Number.isFinite(input.returnAfterHours) ? Math.max(0, input.returnAfterHours!) : current.returnAfterHours,
      minAlertAmount: Number.isFinite(input.minAlertAmount) ? Math.max(0, input.minAlertAmount!) : current.minAlertAmount,
      cashDifferenceAmount: Number.isFinite(input.cashDifferenceAmount) ? Math.max(0, input.cashDifferenceAmount!) : current.cashDifferenceAmount,
      cancellationsPerUser: Number.isFinite(input.cancellationsPerUser) ? Math.max(1, input.cancellationsPerUser!) : current.cancellationsPerUser,
    };
    this.db.run(
      `UPDATE restaurant_profit_leak_settings SET consumption_variance_pct = ?, waste_value_pct = ?,
         discount_pct = ?, return_after_hours = ?, min_alert_amount = ?,
         cash_difference_amount = ?, cancellations_per_user = ?, updated_by = ?, updated_at = CURRENT_TIMESTAMP
       WHERE id = 'rpls_default'`,
      [next.consumptionVariancePct, next.wasteValuePct, next.discountPct, next.returnAfterHours, next.minAlertAmount, next.cashDifferenceAmount, next.cancellationsPerUser, actor.id]
    );
    this.audit.record({
      actor, action: 'تعديل عتبات كشف تسريب الأرباح', recordId: 'rpls_default',
      oldValues: current as unknown as object, newValues: next as unknown as object,
    });
    return next;
  }

  /**
   * Runs all detectors for a date range. Re-running the same range does not
   * duplicate alerts (one alert per kind + reference + period).
   */
  public runDetection(dateFrom?: string, dateTo?: string): LeakDetectionResult {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const thresholds = this.getThresholds();
    const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
    let created = 0;
    let scanned = 0;
    const periodFrom = dateFrom ?? null;
    const periodTo = dateTo ?? null;

    const push = (input: {
      kind: LeakKind; severity: LeakSeverity; title: string; details: string;
      referenceId: string | null; referenceType: string | null; branchId: string | null;
      theoreticalValue?: number; actualValue?: number; thresholdValue?: number; currencyAmount?: number;
    }) => {
      const theoreticalValue = round2(input.theoreticalValue ?? 0);
      const actualValue = round2(input.actualValue ?? 0);
      const varianceValue = round2(actualValue - theoreticalValue);
      const variancePct = theoreticalValue > 0 ? round2((varianceValue / theoreticalValue) * 100) : 0;
      const currencyAmount = round2(Math.abs(input.currencyAmount ?? 0));
      if (currencyAmount < thresholds.minAlertAmount) return;
      const referenceId = input.referenceId ?? 'period';
      const existing = this.db.query<{ id: string }>(
        `SELECT id FROM restaurant_profit_leak_alerts
         WHERE kind = ? AND reference_id = ? AND COALESCE(detection_period_from, '') = ? AND COALESCE(detection_period_to, '') = ?`,
        [input.kind, referenceId, periodFrom ?? '', periodTo ?? '']
      )[0];
      if (existing) return;

      const id = `rpl_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
      const alertNumber = `RPL-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${id.slice(-6).toUpperCase()}`;
      this.db.run(
        `INSERT INTO restaurant_profit_leak_alerts
           (id, alert_number, branch_id, kind, severity, title, details, reference_id, reference_type,
            theoretical_value, actual_value, variance_value, variance_pct, threshold_value, currency_amount,
            status, detection_period_from, detection_period_to, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
        [id, alertNumber, input.branchId, input.kind, input.severity, input.title, input.details,
         referenceId, input.referenceType, theoreticalValue, actualValue, varianceValue, variancePct,
         round2(input.thresholdValue ?? 0), currencyAmount, periodFrom, periodTo, new Date().toISOString()]
      );
      this.audit.record({
        actor,
        action: `كشف تسريب أرباح: ${KIND_LABEL[input.kind]}`,
        recordId: id,
        newValues: { kind: input.kind, title: input.title, variancePct, currencyAmount, periodFrom, periodTo } as unknown as object,
        reason: input.details,
      });
      created += 1;
    };

    // ── 1. Consumption variance: theoretical (recipe lines) vs actual stock issue ──
    const consumptionRows = this.db.query<any>(
      `SELECT c.id, c.order_id AS orderId, c.order_number AS orderNumber, c.issue_id AS issueId,
              c.lines_json AS linesJson, c.warehouse_id AS warehouseId,
              o.branch_id AS branchId, o.created_at AS createdAt
       FROM restaurant_recipe_consumptions c
       JOIN restaurant_orders o ON o.id = c.order_id
       WHERE c.status = 'DONE' AND c.issue_id IS NOT NULL AND ${scope.clause}
         ${dateFrom ? 'AND date(o.created_at) >= date(?)' : ''}
         ${dateTo ? 'AND date(o.created_at) <= date(?)' : ''}`,
      [...scope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    for (const row of consumptionRows) {
      scanned += 1;
      const theoreticalByProduct = new Map<string, number>();
      try {
        const lines = JSON.parse(row.linesJson || '[]') as Array<{ productId: string; quantity: number }>;
        for (const line of lines) {
          if (!line.productId || !Number.isFinite(Number(line.quantity))) continue;
          theoreticalByProduct.set(
            line.productId,
            (theoreticalByProduct.get(line.productId) ?? 0) + Math.max(0, Number(line.quantity))
          );
        }
      } catch (error) {
        console.error(`Invalid recipe consumption lines for ${row.id}`, error);
        continue;
      }
      const actualRows = this.db.query<{ productId: string; quantity: number; unitCost: number; productName: string; baseUnit: string }>(
        `SELECT m.product_id AS productId, COALESCE(SUM(m.quantity_m2), 0) AS quantity,
                COALESCE(AVG(m.unit_cost), 0) AS unitCost, p.name AS productName,
                COALESCE(p.base_unit, '') AS baseUnit
         FROM material_issue_items m
         LEFT JOIN products p ON p.id = m.product_id
         WHERE m.issue_id = ?
         GROUP BY m.product_id, p.name, p.base_unit`,
        [row.issueId]
      );
      const actualByProduct = new Map(actualRows.map((item) => [item.productId, item]));
      const productIds = new Set([...theoreticalByProduct.keys(), ...actualByProduct.keys()]);
      for (const productId of productIds) {
        const theoretical = theoreticalByProduct.get(productId) ?? 0;
        const actual = actualByProduct.get(productId);
        const actualValue = Number(actual?.quantity) || 0;
        if (theoretical <= 0 && actualValue <= 0) continue;
        const variancePct = theoretical > 0 ? ((actualValue - theoretical) / theoretical) * 100 : 100;
        if (theoretical > 0 && Math.abs(variancePct) < thresholds.consumptionVariancePct) continue;
        const unitCost = Number(actual?.unitCost) || 0;
        push({
          kind: 'CONSUMPTION_VARIANCE',
          severity: Math.abs(variancePct) >= thresholds.consumptionVariancePct * 2 ? 'CRITICAL' : 'WARNING',
          title: `انحراف استهلاك ${actual?.productName ?? productId} في طلب ${row.orderNumber}`,
          details: `النظري ${round2(theoretical)} ${actual?.baseUnit ?? ''} مقابل الفعلي ${round2(actualValue)} ${actual?.baseUnit ?? ''} — انحراف ${round2(variancePct)}%`,
          referenceId: `${row.id}:${productId}`, referenceType: 'recipe_consumption', branchId: row.branchId,
          theoreticalValue: theoretical, actualValue, thresholdValue: thresholds.consumptionVariancePct,
          currencyAmount: Math.abs(actualValue - theoretical) * major(unitCost),
        });
      }
    }

    // ── 2. Unusual waste: approved waste value as % of billed sales ──
    const wasteScope = this.branchAccess.sqlScope('w.branch_id', undefined, actor);
    const wasteRows = this.db.query<any>(
      `SELECT w.branch_id AS branchId, COALESCE(SUM(w.total_value), 0) AS valueMinor
       FROM restaurant_waste_records w
       WHERE w.status = 'APPROVED' AND ${wasteScope.clause}
         ${dateFrom ? 'AND w.date >= date(?)' : ''}
         ${dateTo ? 'AND w.date <= date(?)' : ''}
       GROUP BY w.branch_id`,
      [...wasteScope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    const wasteByBranch = new Map<string, number>(
      wasteRows.map((r) => [String(r.branchId ?? ''), major(r.valueMinor)])
    );
    const salesRows = this.db.query<any>(
      `SELECT o.branch_id AS branchId, COALESCE(SUM(si.total_amount), 0) AS total
       FROM sales_invoices si JOIN restaurant_orders o ON o.id = si.restaurant_order_id
       WHERE ${scope.clause} ${dateFrom ? 'AND date(o.created_at) >= date(?)' : ''} ${dateTo ? 'AND date(o.created_at) <= date(?)' : ''}
       GROUP BY o.branch_id`,
      [...scope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    const salesByBranch = new Map<string, number>(
      salesRows.map((r) => [String(r.branchId ?? ''), major(r.total)])
    );
    for (const branchId of new Set([...wasteByBranch.keys(), ...salesByBranch.keys()])) {
      const wasteValue = wasteByBranch.get(branchId) ?? 0;
      const salesValue = salesByBranch.get(branchId) ?? 0;
      const wastePct = salesValue > 0 ? (wasteValue / salesValue) * 100 : 0;
      if (wastePct < thresholds.wasteValuePct) continue;
      push({
        kind: 'UNUSUAL_WASTE',
        severity: wastePct >= thresholds.wasteValuePct * 2 ? 'CRITICAL' : 'WARNING',
        title: `هالك غير معتاد في الفترة${branchId ? ` — ${branchId}` : ''}`,
        details: `قيمة الهالك ${round2(wasteValue)} تمثل ${round2(wastePct)}% من المبيعات (الحد ${thresholds.wasteValuePct}%)`,
        referenceId: `period:${branchId || 'unassigned'}`, referenceType: 'period', branchId: branchId || null,
        actualValue: wasteValue, thresholdValue: thresholds.wasteValuePct, currencyAmount: wasteValue,
      });
    }

    // ── 3. Suspicious discounts ──
    const discountRows = this.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, o.branch_id AS branchId,
              o.discount_minor AS discountMinor,
              (SELECT COALESCE(SUM(ii.quantity * ii.unit_price_minor), 0)
               FROM restaurant_order_items ii WHERE ii.order_id = o.id AND ii.kitchen_status != 'VOID') AS grossMinor
       FROM restaurant_orders o
       WHERE o.status = 'BILLED' AND o.discount_minor > 0 AND ${scope.clause}
         ${dateFrom ? 'AND date(o.created_at) >= date(?)' : ''}
         ${dateTo ? 'AND date(o.created_at) <= date(?)' : ''}`,
      [...scope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    for (const row of discountRows) {
      scanned += 1;
      const gross = major(row.grossMinor);
      const discount = major(row.discountMinor);
      const discountPct = gross > 0 ? (discount / gross) * 100 : 0;
      if (discountPct >= thresholds.discountPct) {
        push({
          kind: 'SUSPICIOUS_DISCOUNT',
          severity: discountPct >= thresholds.discountPct * 2 ? 'CRITICAL' : 'WARNING',
          title: `خصم مرتفع في طلب ${row.orderNumber}`,
          details: `الخصم ${round2(discount)} يمثل ${round2(discountPct)}% من قيمة الطلب`,
          referenceId: row.id, referenceType: 'restaurant_order', branchId: row.branchId,
          theoreticalValue: gross, actualValue: discount, thresholdValue: thresholds.discountPct, currencyAmount: discount,
        });
      }
    }

    // ── 4. Suspicious returns (returned long after billing) ──
    const returnRows = this.db.query<any>(
      `SELECT sr.id, sr.original_invoice_id AS invoiceId, sr.date AS returnDate,
              si.restaurant_order_id AS orderId, o.order_number AS orderNumber, o.branch_id AS branchId,
              si.created_at AS invoiceDate, sr.total_amount AS refundMinor
       FROM sales_returns sr
       JOIN sales_invoices si ON si.id = sr.original_invoice_id
       JOIN restaurant_orders o ON o.id = si.restaurant_order_id
       WHERE ${scope.clause}
         ${dateFrom ? 'AND date(si.created_at) >= date(?)' : ''}
         ${dateTo ? 'AND date(si.created_at) <= date(?)' : ''}`,
      [...scope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    for (const row of returnRows) {
      scanned += 1;
      const hours = (new Date(row.returnDate).getTime() - new Date(row.invoiceDate).getTime()) / 3600000;
      if (hours >= thresholds.returnAfterHours) {
        push({
          kind: 'SUSPICIOUS_RETURN',
          severity: hours >= thresholds.returnAfterHours * 2 ? 'CRITICAL' : 'WARNING',
          title: `مرتجع متأخر لطلب ${row.orderNumber}`,
          details: `المرتجع بعد ${round2(hours)} ساعة من الفاتورة (الحد ${thresholds.returnAfterHours} ساعة)`,
          referenceId: row.id, referenceType: 'sales_return', branchId: row.branchId,
          actualValue: round2(hours), thresholdValue: thresholds.returnAfterHours, currencyAmount: major(row.refundMinor),
        });
      }
    }

    // ── 5. Missing recipe consumption on billed orders with recipe items ──
    const missingRows = this.db.query<any>(
      `SELECT o.id, o.order_number AS orderNumber, o.branch_id AS branchId,
              (SELECT COUNT(*) FROM restaurant_order_items i
               WHERE i.order_id = o.id AND i.kitchen_status != 'VOID'
                 AND i.product_id IN (
                   SELECT mi.product_id FROM restaurant_recipes r
                   JOIN restaurant_menu_items mi ON mi.id = r.menu_item_id
                   WHERE r.is_active = 1 AND r.deduct_stock = 1
                 )) AS recipeItems
       FROM restaurant_orders o
       WHERE o.status = 'BILLED' AND ${scope.clause}
         ${dateFrom ? 'AND date(o.created_at) >= date(?)' : ''}
         ${dateTo ? 'AND date(o.created_at) <= date(?)' : ''}
         AND NOT EXISTS (SELECT 1 FROM restaurant_recipe_consumptions c WHERE c.order_id = o.id)`,
      [...scope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    for (const row of missingRows) {
      if (Number(row.recipeItems) <= 0) continue;
      scanned += 1;
      push({
        kind: 'MISSING_CONSUMPTION',
        severity: 'WARNING',
        title: `لم يُخصم مكونات الوصفة لطلب ${row.orderNumber}`,
        details: `الطلب يحتوي ${row.recipeItems} أصناف بوصفات تخصم من المخزون دون سجل خصم`,
        referenceId: row.id, referenceType: 'restaurant_order', branchId: row.branchId,
        currencyAmount: 0,
      });
    }

    // ── 6. Cash-register differences on closed shifts (shortage / overage) ──
    const shiftScope = this.branchAccess.sqlScope('r.branch_id', undefined, actor);
    const shiftRows = this.db.query<any>(
      `SELECT s.id, s.shift_number AS shiftNumber, s.cash_difference AS diffMinor, s.difference_reason AS reason,
              s.expected_ending_cash AS expectedMinor, s.actual_ending_cash AS actualMinor,
              r.branch_id AS branchId, u.full_name AS userName
       FROM cash_shifts s
       JOIN cash_registers r ON r.id = s.register_id
       LEFT JOIN users u ON u.id = s.user_id
       WHERE s.status = 'CLOSED' AND s.cash_difference != 0 AND ${shiftScope.clause}
         ${dateFrom ? 'AND date(s.closed_at) >= date(?)' : ''}
         ${dateTo ? 'AND date(s.closed_at) <= date(?)' : ''}`,
      [...shiftScope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    for (const row of shiftRows) {
      scanned += 1;
      const diff = major(row.diffMinor);
      if (Math.abs(diff) < thresholds.cashDifferenceAmount) continue;
      push({
        kind: 'CASH_DIFFERENCE',
        severity: Math.abs(diff) >= thresholds.cashDifferenceAmount * 4 ? 'CRITICAL' : 'WARNING',
        title: `${diff < 0 ? 'عجز' : 'زيادة'} في صندوق الوردية ${row.shiftNumber}`,
        details: `المتوقع ${round2(major(row.expectedMinor))} مقابل الفعلي ${round2(major(row.actualMinor))} — الفرق ${round2(diff)}${row.userName ? ` (الكاشير: ${row.userName})` : ''}${row.reason ? ` — السبب: ${row.reason}` : ' — بدون سبب مسجل'}`,
        referenceId: row.id, referenceType: 'cash_shift', branchId: row.branchId,
        theoreticalValue: major(row.expectedMinor), actualValue: major(row.actualMinor),
        thresholdValue: thresholds.cashDifferenceAmount, currencyAmount: diff,
      });
    }

    // ── 7. Frequent cancellations per employee in the period ──
    const cancelRows = this.db.query<any>(
      `SELECT o.branch_id AS branchId, o.created_by AS userId, u.full_name AS userName,
              COUNT(*) AS cnt,
              COALESCE(SUM((SELECT SUM(ii.quantity * ii.unit_price_minor) FROM restaurant_order_items ii WHERE ii.order_id = o.id)), 0) AS valueMinor
       FROM restaurant_orders o
       LEFT JOIN users u ON u.id = o.created_by
       WHERE o.status = 'CANCELLED' AND ${scope.clause}
         ${dateFrom ? 'AND date(o.created_at) >= date(?)' : ''}
         ${dateTo ? 'AND date(o.created_at) <= date(?)' : ''}
       GROUP BY o.branch_id, o.created_by`,
      [...scope.params, ...(dateFrom ? [dateFrom] : []), ...(dateTo ? [dateTo] : [])]
    );
    for (const row of cancelRows) {
      scanned += 1;
      const count = Number(row.cnt) || 0;
      if (count < thresholds.cancellationsPerUser) continue;
      push({
        kind: 'FREQUENT_CANCELLATIONS',
        severity: count >= thresholds.cancellationsPerUser * 2 ? 'CRITICAL' : 'WARNING',
        title: `إلغاءات متكررة — ${row.userName ?? row.userId ?? 'غير محدد'}`,
        details: `${count} طلب ملغي في الفترة (الحد ${thresholds.cancellationsPerUser}) بقيمة إجمالية ${round2(major(row.valueMinor))}`,
        referenceId: `cancel:${row.branchId || 'unassigned'}:${row.userId ?? 'none'}`, referenceType: 'user_cancellations',
        branchId: row.branchId ?? null,
        actualValue: count, thresholdValue: thresholds.cancellationsPerUser, currencyAmount: major(row.valueMinor),
      });
    }

    return { periodFrom, periodTo, scanned, created, thresholds };
  }

  public getAlerts(filters: { kind?: LeakKind; status?: LeakStatus; dateFrom?: string; dateTo?: string; search?: string; limit?: number } = {}): ProfitLeakAlert[] {
    this.requirePermission('restaurant.leaks.view');
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filters.kind) { clauses.push('kind = ?'); params.push(filters.kind); }
    if (filters.status) { clauses.push('status = ?'); params.push(filters.status); }
    if (filters.search) {
      clauses.push('(title LIKE ? OR details LIKE ? OR alert_number LIKE ?)');
      params.push(`%${filters.search}%`, `%${filters.search}%`, `%${filters.search}%`);
    }
    if (filters.dateFrom) { clauses.push('date(created_at) >= date(?)'); params.push(filters.dateFrom); }
    if (filters.dateTo) { clauses.push('date(created_at) <= date(?)'); params.push(filters.dateTo); }
    const limit = Math.min(Math.max(Number(filters.limit) || 300, 1), 1000);
    return this.db.query<any>(
      `SELECT id, alert_number AS alertNumber, branch_id AS branchId, kind, severity, title, details,
              reference_id AS referenceId, reference_type AS referenceType,
              theoretical_value AS theoreticalValue, actual_value AS actualValue,
              variance_value AS varianceValue, variance_pct AS variancePct,
              threshold_value AS thresholdValue, currency_amount AS currencyAmount,
              status, detection_period_from AS periodFrom, detection_period_to AS periodTo,
              audit_id AS auditId, created_at AS createdAt
       FROM restaurant_profit_leak_alerts
       ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
       ORDER BY CASE severity WHEN 'CRITICAL' THEN 0 WHEN 'WARNING' THEN 1 ELSE 2 END, created_at DESC LIMIT ?`,
      [...params, limit]
    );
  }

  public getSummary(dateFrom?: string, dateTo?: string): LeakSummary {
    this.requirePermission('restaurant.leaks.view');
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (dateFrom) { clauses.push('date(created_at) >= date(?)'); params.push(dateFrom); }
    if (dateTo) { clauses.push('date(created_at) <= date(?)'); params.push(dateTo); }
    const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
    const rows = this.db.query<any>(`SELECT kind, status, severity, currency_amount AS value FROM restaurant_profit_leak_alerts ${where}`, params);
    const byKind = new Map<LeakKind, { count: number; value: number }>();
    for (const row of rows) {
      const entry = byKind.get(row.kind as LeakKind) ?? { count: 0, value: 0 };
      entry.count += 1;
      entry.value += Number(row.value) || 0;
      byKind.set(row.kind as LeakKind, entry);
    }
    return {
      openCount: rows.filter((r) => r.status === 'OPEN').length,
      criticalCount: rows.filter((r) => r.severity === 'CRITICAL' && r.status !== 'RESOLVED' && r.status !== 'DISMISSED').length,
      estimatedLoss: round2(rows.filter((r) => r.status !== 'DISMISSED').reduce((sum, r) => sum + (Number(r.value) || 0), 0)),
      byKind: [...byKind.entries()].map(([kind, value]) => ({ kind, count: value.count, value: round2(value.value) })),
    };
  }

  public updateStatus(id: string, status: LeakStatus, notes?: string): ProfitLeakAlert {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const before = this.getAlerts({ limit: 1000 }).find((a) => a.id === id);
    if (!before) throw new Error('التنبيه غير موجود.');
    this.db.run(
      `UPDATE restaurant_profit_leak_alerts SET status = ?, resolution_notes = ?, resolved_by = ?, resolved_at = CURRENT_TIMESTAMP WHERE id = ?`,
      [status, notes?.trim() || null, actor.id, id]
    );
    this.audit.record({
      actor, action: 'تغيير حالة تنبيه تسريب الأرباح', recordId: id,
      oldValues: { status: before.status } as unknown as object,
      newValues: { status, notes: notes?.trim() || null } as unknown as object,
    });
    return this.getAlerts({ limit: 1000 }).find((a) => a.id === id)!;
  }

  // ── Case file: assignment, notes, evidence, closure with approval ──

  private requireOpenAlert(id: string): ProfitLeakAlert {
    const alert = this.getAlerts({ limit: 1000 }).find((a) => a.id === id);
    if (!alert) throw new Error('التنبيه غير موجود.');
    if (alert.branchId) this.branchAccess.requireBranchAccess(alert.branchId, AuthService.requireAuth());
    return alert;
  }

  private addEvent(alertId: string, type: LeakCaseEventType, actorId: string, extra: { body?: string | null; assigneeId?: string | null; attachment?: string | null; attachmentName?: string | null } = {}): void {
    if (extra.attachment && extra.attachment.length > MAX_LEAK_ATTACHMENT_CHARS) throw new Error('المرفق كبير جدًا (الحد 2 ميجابايت).');
    this.db.run(
      `INSERT INTO restaurant_profit_leak_case_events (id, alert_id, event_type, body, assignee_id, attachment, attachment_name, actor_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [`rlc_${uuidv4().replace(/-/g, '').slice(0, 12)}`, alertId, type, extra.body?.trim() || null, extra.assigneeId ?? null,
        extra.attachment ?? null, extra.attachmentName ?? null, actorId]
    );
  }

  public getCase(alertId: string): LeakCase {
    this.requirePermission('restaurant.leaks.view');
    this.requireOpenAlert(alertId);
    const events: LeakCaseEvent[] = this.db.query<any>(
      `SELECT e.id, e.alert_id AS alertId, e.event_type AS eventType, e.body, e.assignee_id AS assigneeId, a.full_name AS assigneeName,
              e.attachment, e.attachment_name AS attachmentName, e.actor_id AS actorId, u.full_name AS actorName, e.created_at AS createdAt
       FROM restaurant_profit_leak_case_events e
       LEFT JOIN users u ON u.id = e.actor_id LEFT JOIN users a ON a.id = e.assignee_id
       WHERE e.alert_id = ? ORDER BY e.created_at, e.rowid`, [alertId]);
    const lastAssign = [...events].reverse().find((e) => e.eventType === 'ASSIGN');
    const lastClosure = [...events].reverse().find((e) => e.eventType === 'CLOSE_REQUEST' || e.eventType === 'CLOSE_APPROVED' || e.eventType === 'CLOSE_REJECTED');
    return {
      alertId,
      assigneeId: lastAssign?.assigneeId ?? null, assigneeName: lastAssign?.assigneeName ?? null,
      closurePending: lastClosure?.eventType === 'CLOSE_REQUEST',
      closureRequestedBy: lastClosure?.eventType === 'CLOSE_REQUEST' ? lastClosure.actorId : null,
      events,
    };
  }

  public getAssignableUsers(): Array<{ id: string; fullName: string }> {
    this.requirePermission('restaurant.leaks.view');
    return this.db.query<{ id: string; fullName: string }>(`SELECT id, full_name AS fullName FROM users WHERE is_active = 1 ORDER BY full_name`);
  }

  public assign(alertId: string, userId: string): void {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const alert = this.requireOpenAlert(alertId);
    if (alert.status === 'RESOLVED' || alert.status === 'DISMISSED') throw new Error('الحالة مغلقة.');
    const user = this.db.query<{ id: string; fullName: string }>(`SELECT id, full_name AS fullName FROM users WHERE id = ? AND is_active = 1`, [userId])[0];
    if (!user) throw new Error('المستخدم غير موجود أو غير نشط.');
    this.addEvent(alertId, 'ASSIGN', actor.id, { assigneeId: user.id });
    if (alert.status === 'OPEN') this.db.run(`UPDATE restaurant_profit_leak_alerts SET status = 'ACKNOWLEDGED' WHERE id = ?`, [alertId]);
    this.audit.record({ actor, action: 'تعيين مسؤول لتنبيه تسريب', recordId: alertId, newValues: { assigneeId: user.id, assignee: user.fullName } });
  }

  /** Adds an investigation note, optionally with an evidence attachment. */
  public addNote(alertId: string, body: string, attachment?: { data: string; name: string } | null): void {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const alert = this.requireOpenAlert(alertId);
    if (alert.status === 'RESOLVED' || alert.status === 'DISMISSED') throw new Error('الحالة مغلقة.');
    if (!body?.trim() && !attachment) throw new Error('اكتب ملاحظة أو أرفق دليلًا.');
    this.addEvent(alertId, attachment ? 'EVIDENCE' : 'NOTE', actor.id, { body, attachment: attachment?.data ?? null, attachmentName: attachment?.name ?? null });
    this.audit.record({ actor, action: attachment ? 'إرفاق دليل لتنبيه تسريب' : 'ملاحظة تحقيق لتنبيه تسريب', recordId: alertId, newValues: { attachmentName: attachment?.name ?? null } });
  }

  /** Investigator asks to close the case; someone else must approve. */
  public requestClosure(alertId: string, findings: string): void {
    const actor = this.requirePermission('restaurant.leaks.manage');
    const alert = this.requireOpenAlert(alertId);
    if (alert.status === 'RESOLVED' || alert.status === 'DISMISSED') throw new Error('الحالة مغلقة.');
    if (!findings?.trim()) throw new Error('اكتب نتيجة التحقيق قبل طلب الإغلاق.');
    if (this.getCase(alertId).closurePending) throw new Error('يوجد طلب إغلاق بانتظار الاعتماد.');
    this.addEvent(alertId, 'CLOSE_REQUEST', actor.id, { body: findings });
    this.audit.record({ actor, action: 'طلب إغلاق تنبيه تسريب', recordId: alertId, newValues: { findings: findings.trim() } });
  }

  /** Approver (not the requester, unless admin) closes or sends the case back. */
  public decideClosure(alertId: string, approve: boolean, note?: string): ProfitLeakAlert {
    const actor = this.requirePermission('restaurant.leaks.manage');
    this.requireOpenAlert(alertId);
    const c = this.getCase(alertId);
    if (!c.closurePending) throw new Error('لا يوجد طلب إغلاق معلّق.');
    const isAdmin = actor.role === 'ADMIN' || actor.role === 'SUPER_ADMIN';
    if (c.closureRequestedBy === actor.id && !isAdmin) throw new Error('لا يمكنك اعتماد طلب إغلاق قدّمته بنفسك.');
    if (!approve) {
      if (!note?.trim()) throw new Error('اكتب سبب الرفض.');
      this.addEvent(alertId, 'CLOSE_REJECTED', actor.id, { body: note });
      this.audit.record({ actor, action: 'رفض إغلاق تنبيه تسريب', recordId: alertId, newValues: { note: note.trim() } });
      return this.requireOpenAlert(alertId);
    }
    const request = [...c.events].reverse().find((e) => e.eventType === 'CLOSE_REQUEST');
    this.addEvent(alertId, 'CLOSE_APPROVED', actor.id, { body: note });
    return this.updateStatus(alertId, 'RESOLVED', request?.body ?? note);
  }
}
