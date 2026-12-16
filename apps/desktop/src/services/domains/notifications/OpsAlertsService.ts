import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { NotificationService } from './NotificationService';
import { localDateString, addLocalDays } from '../../../utils/shared/date';
import type { NotificationType } from '../../../types/notifications';

/**
 * Page 84 — operational alert routing.
 * Scans manufacturing / quality / maintenance / finance events and creates
 * targeted notifications for the responsible roles (deduplicated per
 * reference while unread). Complements checkLowStockAlerts (min stock),
 * overdue-invoice and HrAlertsService which already run on schedule.
 */
export class OpsAlertsService {
  private db = DatabaseManager.getInstance();
  private notifications = new NotificationService();

  private roleUsers = new Map<string, string[]>();

  public runOpsAlerts(): { created: number; details: string[] } {
    const details: string[] = [];
    let created = 0;

    const checks: Array<{ label: string; run: () => number }> = [
      { label: 'اعتماد أوامر الشراء', run: () => this.checkPoApprovals() },
      { label: 'مخزون تحت فحص الجودة', run: () => this.checkQcHolds() },
      { label: 'نقص خامات أوامر الإنتاج', run: () => this.checkMaterialShortages() },
      { label: 'ماكينات متوقفة', run: () => this.checkMachineDown() },
      { label: 'فحوصات جودة مطلوبة', run: () => this.checkQcRequired() },
      { label: 'أوامر إنتاج متأخرة', run: () => this.checkLateOrders() },
      { label: 'فواتير مستحقة', run: () => this.checkInvoicesDue() },
      { label: 'عملاء تجاوزوا الحد الائتماني', run: () => this.checkCreditLimits() },
      { label: 'صيانة وقائية مستحقة', run: () => this.checkMaintenanceDue() },
    ];

    for (const check of checks) {
      try {
        const count = check.run();
        if (count > 0) {
          created += count;
          details.push(`${check.label}: ${count}`);
        }
      } catch (error) {
        console.warn(`Ops alert check failed [${check.label}]:`, error);
      }
    }

    return { created, details };
  }

  // ── recipients ────────────────────────────────────────────────────────────

  private usersForRoles(roles: string[]): string[] {
    const key = [...roles].sort().join(',');
    const cached = this.roleUsers.get(key);
    if (cached) return cached;
    const placeholders = roles.map(() => '?').join(',');
    const rows = this.db.query<{ id: string }>(
      `SELECT id FROM users WHERE is_active = 1 AND (role IN (${placeholders}) OR role = 'SUPER_ADMIN')`,
      roles
    );
    const ids = rows.map((r) => r.id);
    this.roleUsers.set(key, ids);
    return ids;
  }

  private notifyOpsOnce(
    type: NotificationType,
    title: string,
    message: string,
    referenceType: string,
    referenceId: string,
    roles: string[]
  ): number {
    const recipients = this.usersForRoles(roles);
    if (recipients.length === 0) return 0;
    let created = 0;
    for (const userId of recipients) {
      const existing = this.db.query<{ id: string }>(
        `SELECT id FROM notifications
         WHERE type = ? AND reference_type = ? AND reference_id = ? AND user_id = ? AND is_read = 0
           AND resolved_at IS NULL`,
        [type, referenceType, referenceId, userId]
      );
      if (existing.length === 0) {
        this.notifications.createNotification(type, title, message, userId, referenceType, referenceId);
        created += 1;
      }
    }
    return created;
  }

  // ── checks ────────────────────────────────────────────────────────────────

  /** أمر شراء يحتاج اعتماد → مدير المشتريات/الإدارة */
  private checkPoApprovals(): number {
    const rows = this.db.query<any>(`
      SELECT id, request_number AS requestNumber, title, requested_value AS requestedValue
      FROM approval_requests
      WHERE status = 'PENDING' AND request_type = 'PURCHASE_ORDER'
      ORDER BY created_at ASC LIMIT 50
    `);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_PO_APPROVAL',
        'أمر شراء يحتاج اعتماد',
        `${row.requestNumber}: ${row.title}${row.requestedValue ? ` — القيمة ${Number(row.requestedValue).toFixed(2)} ج.م` : ''}`,
        'APPROVAL_REQUEST',
        row.id,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }

  /** خامة تحت فحص الجودة → قسم الجودة */
  private checkQcHolds(): number {
    const rows = this.db.query<any>(`
      SELECT h.id, h.reason, p.name AS productName, b.batch_number AS batchNumber
      FROM qms_batch_holds h
      LEFT JOIN products p ON p.id = h.product_id
      LEFT JOIN product_batches b ON b.id = h.batch_id
      WHERE h.status = 'HELD'
      ORDER BY h.created_at ASC LIMIT 50
    `);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_QC_HOLD',
        'خامة تحت فحص الجودة',
        `الصنف "${row.productName || '—'}"${row.batchNumber ? ` (تشغيلة ${row.batchNumber})` : ''} محجوز: ${row.reason || 'قيد الفحص'}`,
        'QMS_BATCH_HOLD',
        row.id,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }

  /** أمر إنتاج به نقص خامات → مدير الإنتاج */
  private checkMaterialShortages(): number {
    const rows = this.db.query<any>(`
      SELECT m.order_id AS orderId, o.order_number AS orderNumber, p.name AS componentName,
             (m.planned_qty - m.consumed_qty) AS requiredQty,
             COALESCE(ws.quantity_m2, 0) AS onHandQty,
             COALESCE(ws.reserved_m2, 0) AS reservedQty,
             COALESCE(m.reserved_qty, 0) AS ownReservedQty
      FROM production_order_materials m
      JOIN production_orders o ON o.id = m.order_id
      JOIN products p ON p.id = m.product_id
      LEFT JOIN warehouse_stock ws
        ON ws.warehouse_id = o.warehouse_id AND ws.product_id = m.product_id
      WHERE o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
        AND (m.planned_qty - m.consumed_qty) > 0
    `);
    const shortages = rows
      .map((row) => {
        const requiredQty = Number(row.requiredQty) || 0;
        const onHand = Number(row.onHandQty) || 0;
        const reservedTotal = Number(row.reservedQty) || 0;
        const ownReserved = Number(row.ownReservedQty) || 0;
        const availableQty = Math.max(0, onHand - reservedTotal) + ownReserved;
        return { ...row, deficitQty: requiredQty - availableQty };
      })
      .filter((row) => row.deficitQty > 0.0001);
    if (shortages.length === 0) return 0;

    const byOrder = new Map<string, { orderNumber: string; items: string[] }>();
    for (const s of shortages.slice(0, 200)) {
      const entry = byOrder.get(s.orderId) || { orderNumber: s.orderNumber, items: [] as string[] };
      entry.items.push(`${s.componentName} (عجز ${Number(s.deficitQty).toFixed(2)})`);
      byOrder.set(s.orderId, entry);
    }
    let created = 0;
    for (const [orderId, entry] of byOrder) {
      const preview = entry.items.slice(0, 3).join('، ') + (entry.items.length > 3 ? '…' : '');
      created += this.notifyOpsOnce(
        'OPS_MATERIAL_SHORTAGE',
        'أمر إنتاج به نقص خامات',
        `الأمر ${entry.orderNumber} ينقصه: ${preview}`,
        'PRODUCTION_ORDER',
        orderId,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }

  /** ماكينة متوقفة → الصيانة والإنتاج */
  private checkMachineDown(): number {
    const rows = this.db.query<any>(`
      SELECT b.id, b.report_number AS reportNumber, b.severity, b.description,
             wc.name AS machineName, a.name AS assetName
      FROM cmms_breakdowns b
      LEFT JOIN work_centers wc ON wc.id = b.work_center_id
      LEFT JOIN cmms_assets a ON a.id = b.asset_id
      WHERE b.status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS')
      ORDER BY CASE b.severity WHEN 'CRITICAL' THEN 0 WHEN 'HIGH' THEN 1 ELSE 2 END, b.reported_at ASC
      LIMIT 50
    `);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_MACHINE_DOWN',
        'ماكينة متوقفة',
        `بلاغ ${row.reportNumber}: ${row.machineName || row.assetName || 'معدة'} — ${row.description || ''} (خطورة ${row.severity})`,
        'CMMS_BREAKDOWN',
        row.id,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }

  /** فحص جودة مطلوب → مفتش الجودة */
  private checkQcRequired(): number {
    const rows = this.db.query<any>(`
      SELECT i.id, i.code, s.name AS supplierName, i.created_at AS createdAt
      FROM qms_incoming_inspections i
      LEFT JOIN suppliers s ON s.id = i.supplier_id
      WHERE i.status = 'IN_PROGRESS' AND i.decision = 'PENDING'
      ORDER BY i.created_at ASC LIMIT 50
    `);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_QC_REQUIRED',
        'فحص جودة مطلوب',
        `فحص استلام ${row.code}${row.supplierName ? ` من المورد ${row.supplierName}` : ''} بانتظار قرار الجودة`,
        'QMS_INSPECTION',
        row.id,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }

  /** أمر إنتاج متأخر → مدير الإنتاج */
  private checkLateOrders(): number {
    const today = localDateString();
    const rows = this.db.query<any>(`
      SELECT id, order_number AS orderNumber, due_date AS dueDate, status
      FROM production_orders
      WHERE status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
        AND due_date IS NOT NULL AND due_date < ?
      ORDER BY due_date ASC LIMIT 50
    `, [today]);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_ORDER_LATE',
        'أمر إنتاج متأخر',
        `الأمر ${row.orderNumber} كان موعده ${row.dueDate} وما زال ${row.status}`,
        'PRODUCTION_ORDER',
        row.id,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }

  /** فاتورة مستحقة خلال 3 أيام → المحاسبة */
  private checkInvoicesDue(): number {
    const today = localDateString();
    const horizon = localDateString(addLocalDays(new Date(), 3));
    const rows = this.db.query<any>(`
      SELECT si.id, si.invoice_number AS invoiceNumber, si.due_date AS dueDate,
             si.remaining_amount / 100.0 AS remaining, c.name AS customerName
      FROM sales_invoices si JOIN customers c ON c.id = si.customer_id
      WHERE si.invoice_status != 'VOID' AND si.remaining_amount > 1
        AND si.due_date IS NOT NULL AND si.due_date <= ?
      ORDER BY si.due_date ASC LIMIT 100
    `, [horizon]);
    let created = 0;
    for (const row of rows) {
      const overdue = row.dueDate < today;
      created += this.notifyOpsOnce(
        'OPS_INVOICE_DUE',
        overdue ? 'فاتورة متأخرة السداد' : 'فاتورة مستحقة قريبًا',
        `الفاتورة ${row.invoiceNumber} للعميل ${row.customerName} بمبلغ ${Number(row.remaining).toFixed(2)} ج.م — الاستحقاق ${row.dueDate}`,
        'SALES_INVOICE',
        row.id,
        ['ACCOUNTANT', 'ADMIN']
      );
    }
    return created;
  }

  /** عميل تجاوز حد الائتمان → المبيعات والمالية */
  private checkCreditLimits(): number {
    const rows = this.db.query<any>(`
      SELECT id, name, credit_limit / 100.0 AS creditLimit, current_balance / 100.0 AS currentBalance
      FROM customers
      WHERE credit_limit > 0 AND current_balance > credit_limit AND is_active = 1
      ORDER BY (current_balance - credit_limit) DESC LIMIT 50
    `);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_CREDIT_LIMIT',
        'عميل تجاوز حد الائتمان',
        `العميل ${row.name}: رصيد ${Number(row.currentBalance).toFixed(2)} ج.م يتجاوز الحد الائتماني ${Number(row.creditLimit).toFixed(2)} ج.م`,
        'CUSTOMER',
        row.id,
        ['SALES', 'ACCOUNTANT', 'ADMIN']
      );
    }
    return created;
  }

  /** موعد صيانة وقائية قريب → الصيانة */
  private checkMaintenanceDue(): number {
    const today = localDateString();
    const horizon = localDateString(addLocalDays(new Date(), 7));
    const rows = this.db.query<any>(`
      SELECT p.id, p.name, p.next_due_date AS nextDueDate, a.name AS assetName, wc.name AS machineName
      FROM cmms_pm_plans p
      LEFT JOIN cmms_assets a ON a.id = p.asset_id
      LEFT JOIN work_centers wc ON wc.id = p.work_center_id
      WHERE p.status = 'ACTIVE' AND p.next_due_date IS NOT NULL AND p.next_due_date <= ?
      ORDER BY p.next_due_date ASC LIMIT 50
    `, [horizon]);
    let created = 0;
    for (const row of rows) {
      created += this.notifyOpsOnce(
        'OPS_MAINTENANCE_DUE',
        row.nextDueDate < today ? 'صيانة وقائية متأخرة' : 'موعد صيانة قريب',
        `الخطة "${row.name}" (${row.assetName || row.machineName || 'معدة'}) — الاستحقاق ${row.nextDueDate}`,
        'CMMS_PM_PLAN',
        row.id,
        ['ADMIN', 'MANAGER']
      );
    }
    return created;
  }
}
