import { ReportCenterContext } from './context';
import type { ReportParams, ReportResult } from './types';
import { num, fmtMoney } from './helpers';
import { runManufacturingIntegrityChecks } from '../../manufacturing/ManufacturingService/integrity';

type Constructor<T = object> = new (...args: any[]) => T;

/**
 * Manufacturing reports: production orders with incurred cost, WIP snapshot
 * and quality yield. All queries are branch scoped like every other report.
 */
export function ManufacturingReports<TBase extends Constructor<ReportCenterContext>>(Base: TBase) {
  return class ManufacturingReports extends Base {
    /**
     * الفلاتر المشتركة لتقارير التصنيع على مستوى أمر الإنتاج:
     * المصنع، المنتج، الخط، الوردية ومركز العمل. القيم الفارغة تُتجاهل.
     */
    private mfgOrderAdditions(params: ReportParams, alias: string): Array<{ predicate: string; values: any[] }> {
      return [
        { predicate: `${alias}.site_id = ?`, values: [params.siteId] },
        { predicate: `${alias}.product_id = ?`, values: [params.productId] },
        {
          predicate: `EXISTS (SELECT 1 FROM operation_shifts fos
                     JOIN attendance_shifts fsh ON fsh.id = fos.definition_id
                     WHERE fos.id = ${alias}.operation_shift_id AND fsh.name = ?)`,
          values: [params.shift],
        },
        {
          predicate: `EXISTS (SELECT 1 FROM production_order_operations fop
                     JOIN work_centers fwc ON fwc.id = fop.work_center_id
                     WHERE fop.order_id = ${alias}.id AND fwc.production_line_id = ?)`,
          values: [params.lineId],
        },
        {
          predicate: `EXISTS (SELECT 1 FROM production_order_operations fop
                     WHERE fop.order_id = ${alias}.id AND fop.work_center_id = ?)`,
          values: [params.workCenterId],
        },
      ];
    }

    /** مفتاح تخزين مؤقت يشمل كل فلاتر التصنيع حتى لا تختلط نتائج فلاتر مختلفة. */
    private mfgFilterKey(params: ReportParams): string {
      return [
        params.siteId, params.productId, params.lineId, params.shift,
        params.workCenterId, params.branchId, params.status,
      ].map((value) => value ?? '').join('|');
    }

    private mfgOrderScope(params: ReportParams, alias: string) {
      const actor = this.actor();
      return this.withAdvancedQueryScope(
        this.branchAccess.sqlScope(`${alias}.branch_id`, undefined, actor),
        params,
        this.mfgOrderAdditions(params, alias),
      );
    }

    /** Production orders created in the period with material/labor/total cost. */
    public async manufacturingProduction(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-production:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT o.id, o.order_number AS orderNumber, p.name AS productName, o.quantity,
                 o.produced_qty AS producedQty, o.status, o.priority,
                 o.start_date AS startDate, o.due_date AS dueDate, o.completed_at AS completedAt,
                 o.created_at AS createdAt,
                 so.order_number AS salesOrderNumber, c.name AS customerName,
                 br.name AS branchName
          FROM production_orders o
          JOIN products p ON p.id = o.product_id
          LEFT JOIN orders so ON so.id = o.sales_order_id
          LEFT JOIN customers c ON c.id = o.customer_id
          LEFT JOIN branches br ON br.id = o.branch_id
          WHERE o.status != 'CANCELLED'
            AND o.created_at >= ? AND o.created_at <= ?
            AND ${scope.clause}
          ORDER BY o.created_at DESC`,
          [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]
        );

        const orderIds = rows.map((row) => row.id ?? row.orderId).filter(Boolean);
        // Cost aggregates per order (materials consumed + labor incl. overhead).
        const costs = new Map<string, { material: number; labor: number }>();
        if (orderIds.length > 0) {
          const placeholders = orderIds.map(() => '?').join(',');
          const costRows = await this.db.queryAsync<any>(`
            SELECT reference_id AS orderId,
                   COALESCE(SUM(CASE
                     WHEN reference_type = 'PRODUCTION_ORDER' AND type = 'ADJUSTMENT_SUB' THEN total_cost
                     WHEN reference_type = 'PRODUCTION_MATERIAL_RETURN' THEN -total_cost
                     ELSE 0
                   END), 0) / 100.0 AS materialCost
            FROM inventory_transactions
            WHERE reference_id IN (${placeholders})
              AND reference_type IN ('PRODUCTION_ORDER', 'PRODUCTION_MATERIAL_RETURN')
            GROUP BY reference_id`,
            orderIds
          );
          const laborRows = await this.db.queryAsync<any>(`
            SELECT op.order_id AS orderId,
                   COALESCE(SUM(op.actual_minutes * (wc.cost_per_hour + wc.overhead_per_hour) / 100.0 / 60.0), 0) AS laborCost
            FROM production_order_operations op
            JOIN work_centers wc ON wc.id = op.work_center_id
            WHERE op.order_id IN (${placeholders})
            GROUP BY op.order_id`,
            orderIds
          );
          for (const row of costRows) costs.set(row.orderId, { material: num(row.materialCost), labor: 0 });
          for (const row of laborRows) {
            const entry = costs.get(row.orderId) || { material: 0, labor: 0 };
            entry.labor = num(row.laborCost);
            costs.set(row.orderId, entry);
          }
        }

        const reportRows = rows.map((row) => {
          const orderId = row.id ?? row.orderId;
          const cost = costs.get(orderId) || { material: 0, labor: 0 };
          const total = cost.material + cost.labor;
          const qty = num(row.quantity);
          return {
            orderNumber: row.orderNumber,
            productName: row.productName,
            quantity: qty,
            producedQty: num(row.producedQty),
            status: row.status,
            priority: row.priority,
            salesOrderNumber: row.salesOrderNumber || '—',
            customerName: row.customerName || '—',
            branchName: row.branchName || '—',
            startDate: row.startDate || '—',
            dueDate: row.dueDate || '—',
            completedAt: row.completedAt ? String(row.completedAt).slice(0, 10) : '—',
            materialCost: fmtMoney(cost.material),
            laborCost: fmtMoney(cost.labor),
            totalCost: fmtMoney(total),
            costPerUnit: qty > 0 ? fmtMoney(total / qty) : '—',
          };
        });

        const completedQty = reportRows.reduce((sum, row) => sum + num(row.producedQty || row.quantity), 0);
        const totalCost = [...costs.values()].reduce((sum, c) => sum + c.material + c.labor, 0);
        return {
          kpis: [
            { label: 'أوامر الإنتاج', value: reportRows.length },
            { label: 'الكمية المنتجة', value: Math.round(completedQty * 100) / 100 },
            { label: 'إجمالي التكلفة', value: fmtMoney(totalCost), tone: 'success' as const },
          ],
          columns: [
            { key: 'orderNumber', label: 'رقم الأمر' },
            { key: 'productName', label: 'المنتج' },
            { key: 'quantity', label: 'الكمية', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'المنتج فعليًا', type: 'qty' as const, align: 'end' as const },
            { key: 'status', label: 'الحالة' },
            { key: 'priority', label: 'الأولوية' },
            { key: 'salesOrderNumber', label: 'أمر البيع' },
            { key: 'customerName', label: 'العميل' },
            { key: 'branchName', label: 'الفرع' },
            { key: 'startDate', label: 'البدء' },
            { key: 'dueDate', label: 'الاستحقاق' },
            { key: 'completedAt', label: 'الاكتمال' },
            { key: 'materialCost', label: 'تكلفة المواد', align: 'end' as const },
            { key: 'laborCost', label: 'تكلفة العمالة', align: 'end' as const },
            { key: 'totalCost', label: 'الإجمالي', align: 'end' as const },
            { key: 'costPerUnit', label: 'تكلفة/وحدة', align: 'end' as const },
          ],
          rows: reportRows,
        };
      });
    }

    /** WIP valuation snapshot: open orders with planned material cost. */
    public async manufacturingWip(params: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-wip:${this.cachePartition(actor)}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT o.id AS orderId, o.order_number AS orderNumber, p.name AS productName,
                 o.quantity, o.produced_qty AS producedQty, o.status, o.priority,
                 o.due_date AS dueDate, br.name AS branchName,
                 COALESCE(SUM(m.planned_qty * pr.cost_price / 100.0), 0) AS plannedMaterialCost,
                 COALESCE(MAX(actual.materialCost), 0) AS consumedMaterialCost
          FROM production_orders o
          JOIN products p ON p.id = o.product_id
          LEFT JOIN production_order_materials m ON m.order_id = o.id
          LEFT JOIN products pr ON pr.id = m.product_id
          LEFT JOIN (
            SELECT reference_id AS orderId,
                   SUM(CASE
                     WHEN reference_type = 'PRODUCTION_ORDER' AND type = 'ADJUSTMENT_SUB' THEN total_cost
                     WHEN reference_type = 'PRODUCTION_MATERIAL_RETURN' THEN -total_cost
                     ELSE 0
                   END) / 100.0 AS materialCost
            FROM inventory_transactions
            WHERE reference_type IN ('PRODUCTION_ORDER', 'PRODUCTION_MATERIAL_RETURN')
            GROUP BY reference_id
          ) actual ON actual.orderId = o.id
          LEFT JOIN branches br ON br.id = o.branch_id
          WHERE o.status IN ('PLANNED', 'RELEASED', 'IN_PROGRESS')
            AND ${scope.clause}
          GROUP BY o.id
          ORDER BY o.due_date IS NULL, o.due_date`,
          scope.params
        );
        const reportRows = rows.map((row) => ({
          orderNumber: row.orderNumber,
          productName: row.productName,
          quantity: num(row.quantity),
          producedQty: num(row.producedQty),
          remainingQty: Math.round((num(row.quantity) - num(row.producedQty)) * 1000) / 1000,
          status: row.status,
          priority: row.priority,
          dueDate: row.dueDate || '—',
          branchName: row.branchName || '—',
          plannedMaterialCost: fmtMoney(num(row.plannedMaterialCost)),
          consumedMaterialCost: fmtMoney(num(row.consumedMaterialCost)),
        }));
        const totalPlanned = rows.reduce((sum, row) => sum + num(row.plannedMaterialCost), 0);
        return {
          kpis: [
            { label: 'أوامر مفتوحة', value: reportRows.length },
            { label: 'القيمة المخططة', value: fmtMoney(totalPlanned), tone: 'warning' as const },
          ],
          columns: [
            { key: 'orderNumber', label: 'رقم الأمر' },
            { key: 'productName', label: 'المنتج' },
            { key: 'quantity', label: 'الكمية', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'المنتج', type: 'qty' as const, align: 'end' as const },
            { key: 'remainingQty', label: 'المتبقي', type: 'qty' as const, align: 'end' as const },
            { key: 'status', label: 'الحالة' },
            { key: 'priority', label: 'الأولوية' },
            { key: 'dueDate', label: 'الاستحقاق' },
            { key: 'branchName', label: 'الفرع' },
            { key: 'plannedMaterialCost', label: 'تكلفة المواد المخططة', align: 'end' as const },
            { key: 'consumedMaterialCost', label: 'المصروف فعليًا', align: 'end' as const },
          ],
          rows: reportRows,
        };
      });
    }

    /** OEE per work center over the report period: availability × performance × quality. */
    public async manufacturingOee(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const wcScope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('wc.branch_id', undefined, actor),
        params,
        [
          { predicate: 'wc.site_id = ?', values: [params.siteId] },
          { predicate: 'wc.production_line_id = ?', values: [params.lineId] },
          { predicate: 'wc.id = ?', values: [params.workCenterId] },
          {
            predicate: `EXISTS (SELECT 1 FROM production_order_operations fop JOIN production_orders fo ON fo.id = fop.order_id
                       WHERE fop.work_center_id = wc.id AND fo.product_id = ?)`,
            values: [params.productId],
          },
          {
            predicate: `EXISTS (SELECT 1 FROM production_order_operations fop
                       JOIN operation_shifts fos ON fos.id = (SELECT operation_shift_id FROM production_orders WHERE id = fop.order_id)
                       JOIN attendance_shifts fsh ON fsh.id = fos.definition_id
                       WHERE fop.work_center_id = wc.id AND fsh.name = ?)`,
            values: [params.shift],
          },
        ],
      );
      const fromTs = `${from}T00:00:00`;
      const toTs = `${to}T23:59:59.999`;
      const key = `mfg-oee:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const centers = await this.db.queryAsync<any>(`
          SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId
          FROM work_centers wc
          WHERE wc.is_active = 1 AND ${wcScope.clause}
          ORDER BY wc.code`,
          wcScope.params
        );
        const reportRows = [] as any[];
        for (const center of centers) {
          const load = (await this.db.queryAsync<any>(`
            SELECT COALESCE(SUM(op.planned_minutes),0) AS plannedMinutes,
                   COALESCE(SUM(CASE WHEN op.status = 'COMPLETED' THEN op.actual_minutes ELSE 0 END),0) AS actualMinutes
            FROM production_order_operations op
            JOIN production_orders o ON o.id = op.order_id
            WHERE op.work_center_id = ? AND o.status != 'CANCELLED'
              AND COALESCE(op.completed_at, op.started_at, op.created_at, o.created_at) BETWEEN ? AND ?`,
            [center.id, fromTs, toTs]
          ))[0];
          const down = (await this.db.queryAsync<any>(`
            SELECT COALESCE(SUM(minutes),0) AS minutes FROM manufacturing_downtime
            WHERE work_center_id = ?
              AND COALESCE(started_at, created_at) <= ?
              AND COALESCE(ended_at, created_at) >= ?`,
            [center.id, toTs, fromTs]
          ))[0];
          const qual = (await this.db.queryAsync<any>(`
            SELECT COALESCE(SUM(q.quantity_inspected),0) AS inspected,
                   COALESCE(SUM(q.quantity_accepted),0) AS accepted
            FROM manufacturing_quality_checks q
            JOIN production_orders o ON o.id = q.production_order_id
            WHERE o.status != 'CANCELLED'
              AND q.created_at BETWEEN ? AND ?
              AND EXISTS (SELECT 1 FROM production_order_operations op
                          WHERE op.order_id = o.id AND op.work_center_id = ?)`,
            [fromTs, toTs, center.id]
          ))[0];
          const planned = num(load?.plannedMinutes);
          const actual = num(load?.actualMinutes);
          const downMin = num(down?.minutes);
          const inspected = num(qual?.inspected);
          const accepted = num(qual?.accepted);
          const availability = planned > 0 ? Math.round(Math.max(0, (planned - downMin) / planned) * 10000) / 100 : null;
          const perfRaw = actual > 0 ? Math.round((planned / actual) * 10000) / 100 : null;
          const performance = perfRaw === null ? null : Math.min(perfRaw, 100);
          const qualityPct = inspected > 0 ? Math.round((accepted / inspected) * 10000) / 100 : null;
          const oee = availability !== null && performance !== null && qualityPct !== null
            ? Math.round((availability / 100) * (performance / 100) * (qualityPct / 100) * 10000) / 100
            : null;
          reportRows.push({
            code: center.code,
            name: center.name,
            plannedMinutes: Math.round(planned),
            actualMinutes: Math.round(actual),
            downtimeMinutes: Math.round(downMin),
            availabilityPercent: availability,
            performancePercent: performance,
            qualityPercent: qualityPct,
            oeePercent: oee,
          });
        }
        const avgOee = reportRows.filter((r) => r.oeePercent !== null);
        const avg = avgOee.length
          ? Math.round((avgOee.reduce((s, r) => s + r.oeePercent, 0) / avgOee.length) * 100) / 100
          : null;
        return {
          kpis: [
            { label: 'مراكز العمل', value: reportRows.length },
            { label: 'متوسط OEE', value: avg === null ? '—' : `${avg}%`, tone: 'info' as const },
          ],
          columns: [
            { key: 'code', label: 'الرمز' },
            { key: 'name', label: 'مركز العمل' },
            { key: 'plannedMinutes', label: 'مخطط (دقيقة)', type: 'qty' as const, align: 'end' as const },
            { key: 'actualMinutes', label: 'فعلي (دقيقة)', type: 'qty' as const, align: 'end' as const },
            { key: 'downtimeMinutes', label: 'توقف (دقيقة)', type: 'qty' as const, align: 'end' as const },
            { key: 'availabilityPercent', label: 'التوافر %', align: 'end' as const },
            { key: 'performancePercent', label: 'الأداء %', align: 'end' as const },
            { key: 'qualityPercent', label: 'الجودة %', align: 'end' as const },
            { key: 'oeePercent', label: 'OEE %', align: 'end' as const },
          ],
          rows: reportRows,
          notes: [`فترة ${from} ← ${to}: OEE = التوافر × الأداء × الجودة عبر عمليات وأوامر الفترة غير الملغاة.`],
        };
      });
    }

    /** Downtime events in the period: per record with work center, order, minutes, reason. */
    public async manufacturingDowntime(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('d.branch_id', undefined, actor),
        params,
        [
          { predicate: 'd.site_id = ?', values: [params.siteId] },
          { predicate: 'po.product_id = ?', values: [params.productId] },
          { predicate: 'd.production_line_id = ?', values: [params.lineId] },
          { predicate: 'd.work_center_id = ?', values: [params.workCenterId] },
          { predicate: 'd.shift_name = ?', values: [params.shift] },
        ],
      );
      const key = `mfg-downtime:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT d.id, d.minutes, d.reason, d.started_at AS startedAt, d.ended_at AS endedAt,
                 d.created_at AS createdAt,
                 w.name AS workCenterName, w.code AS workCenterCode,
                 po.order_number AS orderNumber, p.name AS productName,
                 br.name AS branchName
          FROM manufacturing_downtime d
          LEFT JOIN work_centers w ON w.id = d.work_center_id
          LEFT JOIN production_orders po ON po.id = d.production_order_id
          LEFT JOIN products p ON p.id = po.product_id
          LEFT JOIN branches br ON br.id = d.branch_id
          WHERE d.created_at >= ? AND d.created_at <= ?
            AND ${scope.clause}
          ORDER BY d.created_at DESC`,
          [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]
        );

        const byReason = new Map<string, number>();
        const byCenter = new Map<string, number>();
        for (const row of rows) {
          const reason = row.reason?.trim() || 'بدون سبب';
          byReason.set(reason, (byReason.get(reason) || 0) + num(row.minutes));
          const center = row.workCenterName || 'غير محدد';
          byCenter.set(center, (byCenter.get(center) || 0) + num(row.minutes));
        }
        const topReason = [...byReason.entries()].sort((a, b) => b[1] - a[1])[0];
        const totalMinutes = rows.reduce((sum, row) => sum + num(row.minutes), 0);

        const reportRows = rows.map((row) => ({
          date: String(row.createdAt || '').slice(0, 16).replace('T', ' '),
          workCenter: row.workCenterName || '—',
          workCenterCode: row.workCenterCode || '—',
          orderNumber: row.orderNumber || '—',
          productName: row.productName || '—',
          minutes: Math.round(num(row.minutes)),
          reason: row.reason || '—',
          window: row.startedAt ? `${String(row.startedAt).slice(11, 16)} ← ${row.endedAt ? String(row.endedAt).slice(11, 16) : '—'}` : '—',
          branchName: row.branchName || '—',
        }));
        return {
          kpis: [
            { label: 'أحداث التوقف', value: reportRows.length },
            { label: 'إجمالي الدقائق', value: Math.round(totalMinutes), tone: 'warning' as const },
            { label: 'أعلى سبب', value: topReason?.[0] || '—', tone: 'danger' as const },
            { label: 'مراكز متأثرة', value: byCenter.size },
          ],
          columns: [
            { key: 'date', label: 'التاريخ' },
            { key: 'workCenter', label: 'مركز العمل' },
            { key: 'workCenterCode', label: 'الرمز' },
            { key: 'orderNumber', label: 'أمر الإنتاج' },
            { key: 'productName', label: 'المنتج' },
            { key: 'minutes', label: 'الدقائق', type: 'qty' as const, align: 'end' as const },
            { key: 'reason', label: 'السبب' },
            { key: 'window', label: 'الفترة' },
            { key: 'branchName', label: 'الفرع' },
          ],
          rows: reportRows,
          notes: [
            ...[...byReason.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)
              .map(([reason, minutes]) => `• ${reason}: ${Math.round(minutes)} دقيقة`),
          ],
        };
      });
    }

    /** Material consumption per order line: planned / issued / returned / net / variance. */
    public async manufacturingMaterialConsumption(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-consumption:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT o.id AS orderId, o.order_number AS orderNumber, o.quantity AS orderQty,
                 o.produced_qty AS producedQty, o.status AS orderStatus,
                 p.name AS productName, br.name AS branchName,
                 m.id AS materialId, mp.name AS materialName, mp.sku AS materialSku,
                 m.planned_qty AS plannedQty, m.consumed_qty AS consumedQty,
                 COALESCE(m.returned_qty, 0) AS returnedQty, m.status AS materialStatus
          FROM production_order_materials m
          JOIN production_orders o ON o.id = m.order_id
          JOIN products p ON p.id = o.product_id
          JOIN products mp ON mp.id = m.product_id
          LEFT JOIN branches br ON br.id = o.branch_id
          WHERE o.status != 'CANCELLED'
            AND o.created_at >= ? AND o.created_at <= ?
            AND ${scope.clause}
          ORDER BY o.created_at DESC, m.id`,
          [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]
        );

        const reportRows = rows.map((row) => {
          const planned = num(row.plannedQty);
          const consumed = num(row.consumedQty);
          const returned = num(row.returnedQty);
          const net = Math.round((consumed - returned) * 1000) / 1000;
          const orderQty = num(row.orderQty);
          const produced = num(row.producedQty);
          const share = orderQty > 0 ? Math.min(1, produced / orderQty) : 0;
          const expected = Math.round(planned * share * 1000) / 1000;
          return {
            orderNumber: row.orderNumber,
            productName: row.productName,
            materialName: row.materialName,
            materialSku: row.materialSku || '—',
            plannedQty: planned,
            consumedQty: consumed,
            returnedQty: returned,
            netQty: net,
            expectedQty: expected,
            varianceQty: Math.round((net - expected) * 1000) / 1000,
            remainingQty: Math.round((planned - net) * 1000) / 1000,
            orderStatus: row.orderStatus,
            materialStatus: row.materialStatus,
            branchName: row.branchName || '—',
          };
        });

        const totals = reportRows.reduce((acc, row) => ({
          planned: acc.planned + row.plannedQty,
          consumed: acc.consumed + row.consumedQty,
          returned: acc.returned + row.returnedQty,
          variance: acc.variance + Math.abs(row.varianceQty),
        }), { planned: 0, consumed: 0, returned: 0, variance: 0 });
        return {
          kpis: [
            { label: 'بنود الخامات', value: reportRows.length },
            { label: 'المخطط', value: Math.round(totals.planned * 100) / 100 },
            { label: 'الصافي المستهلك', value: Math.round((totals.consumed - totals.returned) * 100) / 100, tone: 'info' as const },
            { label: 'إجمالي المرتجع', value: Math.round(totals.returned * 100) / 100, tone: 'warning' as const },
            { label: 'إجمالي الفروقات', value: Math.round(totals.variance * 100) / 100, tone: 'danger' as const },
          ],
          columns: [
            { key: 'orderNumber', label: 'أمر الإنتاج' },
            { key: 'productName', label: 'المنتج النهائي' },
            { key: 'materialName', label: 'الخامة' },
            { key: 'materialSku', label: 'SKU' },
            { key: 'plannedQty', label: 'مخطط BOM', type: 'qty' as const, align: 'end' as const },
            { key: 'consumedQty', label: 'مصروف', type: 'qty' as const, align: 'end' as const },
            { key: 'returnedQty', label: 'مرتجع', type: 'qty' as const, align: 'end' as const },
            { key: 'netQty', label: 'الصافي', type: 'qty' as const, align: 'end' as const },
            { key: 'expectedQty', label: 'المتوقع', type: 'qty' as const, align: 'end' as const },
            { key: 'varianceQty', label: 'الفرق', type: 'qty' as const, align: 'end' as const },
            { key: 'remainingQty', label: 'المتبقي', type: 'qty' as const, align: 'end' as const },
            { key: 'orderStatus', label: 'الأمر' },
            { key: 'materialStatus', label: 'الخامة' },
            { key: 'branchName', label: 'الفرع' },
          ],
          rows: reportRows,
          notes: ['المتوقع = المخطط × نسبة الإنتاج المنجزة. الفرق = الصافي − المتوقع (موجب = استهلاك زائد).'],
        };
      });
    }

    /** Scrap & rework registry: failed/disposed quality checks with defect breakdown. */
    public async manufacturingScrapRework(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('q.branch_id', undefined, actor),
        params,
        [
          { predicate: 'o.site_id = ?', values: [params.siteId] },
          { predicate: 'o.product_id = ?', values: [params.productId] },
          { predicate: 'op.work_center_id = ?', values: [params.workCenterId] },
          {
            predicate: `EXISTS (SELECT 1 FROM work_centers fwc WHERE fwc.id = op.work_center_id AND fwc.production_line_id = ?)`,
            values: [params.lineId],
          },
          {
            predicate: `EXISTS (SELECT 1 FROM operation_shifts fos JOIN attendance_shifts fsh ON fsh.id = fos.definition_id
                       WHERE fos.id = o.operation_shift_id AND fsh.name = ?)`,
            values: [params.shift],
          },
        ],
      );
      const key = `mfg-scrap:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT q.id, q.inspection_type AS inspectionType, q.result, q.disposition,
                 q.disposition_qty AS dispositionQty, q.quantity_inspected AS quantityInspected,
                 q.quantity_rejected AS quantityRejected, q.notes, q.created_at AS createdAt,
                 o.order_number AS orderNumber, p.name AS productName,
                 op.operation_name AS operationName, br.name AS branchName
          FROM manufacturing_quality_checks q
          JOIN production_orders o ON o.id = q.production_order_id
          JOIN products p ON p.id = o.product_id
          LEFT JOIN production_order_operations op ON op.id = q.operation_id
          LEFT JOIN branches br ON br.id = q.branch_id
          WHERE q.created_at >= ? AND q.created_at <= ?
            AND (q.result = 'FAIL' OR q.disposition IN ('SCRAP','REWORK','RETURN'))
            AND ${scope.clause}
          ORDER BY q.created_at DESC`,
          [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]
        );

        const defectRows = rows.length > 0
          ? await this.db.queryAsync<any>(`
              SELECT d.quality_check_id AS checkId, dc.code AS defectCode, dc.name AS defectName,
                     SUM(d.quantity) AS quantity
              FROM manufacturing_quality_check_defects d
              JOIN manufacturing_defect_codes dc ON dc.id = d.defect_code_id
              WHERE d.quality_check_id IN (${rows.map(() => '?').join(',')})
              GROUP BY d.quality_check_id, dc.code`,
              rows.map((row) => row.id))
          : [];
        const defectsByCheck = new Map<string, string[]>();
        for (const d of defectRows) {
          const list = defectsByCheck.get(d.checkId) || [];
          list.push(`${d.defectCode}:${num(d.quantity)}`);
          defectsByCheck.set(d.checkId, list);
        }

        const reportRows = rows.map((row) => ({
          date: String(row.createdAt || '').slice(0, 16).replace('T', ' '),
          orderNumber: row.orderNumber,
          productName: row.productName,
          inspectionType: row.inspectionType,
          operationName: row.operationName || '—',
          inspected: num(row.quantityInspected),
          rejected: num(row.quantityRejected),
          disposition: row.disposition === 'NONE' ? 'بانتظار قرار' : row.disposition,
          dispositionQty: num(row.dispositionQty),
          defects: defectsByCheck.get(row.id)?.join('، ') || '—',
          notes: row.notes || '—',
          branchName: row.branchName || '—',
        }));
        const scrapQty = rows.filter((r) => r.disposition === 'SCRAP').reduce((s, r) => s + num(r.dispositionQty || r.quantityRejected), 0);
        const reworkQty = rows.filter((r) => r.disposition === 'REWORK').reduce((s, r) => s + num(r.dispositionQty || r.quantityRejected), 0);
        const pending = rows.filter((r) => r.disposition === 'NONE' || !r.disposition).length;
        return {
          kpis: [
            { label: 'فحوصات راسبة/مُتلفة', value: reportRows.length },
            { label: 'كمية الهالك', value: Math.round(scrapQty * 100) / 100, tone: 'danger' as const },
            { label: 'كمية إعادة التشغيل', value: Math.round(reworkQty * 100) / 100, tone: 'warning' as const },
            { label: 'بانتظار قرار الجودة', value: pending, tone: 'info' as const },
          ],
          columns: [
            { key: 'date', label: 'التاريخ' },
            { key: 'orderNumber', label: 'أمر الإنتاج' },
            { key: 'productName', label: 'المنتج' },
            { key: 'inspectionType', label: 'نوع الفحص' },
            { key: 'operationName', label: 'العملية' },
            { key: 'inspected', label: 'مفحوص', type: 'qty' as const, align: 'end' as const },
            { key: 'rejected', label: 'مرفوض', type: 'qty' as const, align: 'end' as const },
            { key: 'disposition', label: 'القرار' },
            { key: 'dispositionQty', label: 'كمية القرار', type: 'qty' as const, align: 'end' as const },
            { key: 'defects', label: 'العيوب' },
            { key: 'notes', label: 'ملاحظات' },
            { key: 'branchName', label: 'الفرع' },
          ],
          rows: reportRows,
          notes: ['يُدار القرار الكامل (قبول/إتلاف/إعادة عمل) من تبويب «الهالك وإعادة التشغيل» في صفحة التصنيع.'],
        };
      });
    }

    /** Per-shift production performance: target vs produced/good/scrap per machine & shift (page 78). */
    public async manufacturingShiftPerformance(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('os.branch_id', undefined, actor),
        params,
        [
          { predicate: 'wc.site_id = ?', values: [params.siteId] },
          { predicate: 'wc.production_line_id = ?', values: [params.lineId] },
          { predicate: 'wc.id = ?', values: [params.workCenterId] },
          { predicate: 'osp.product_id = ?', values: [params.productId] },
          { predicate: 'ds.name = ?', values: [params.shift] },
        ],
      );
      const key = `mfg-shift-perf:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT osp.id, os.business_date AS businessDate, os.shift_number AS shiftNumber,
                 ds.name AS shiftName, os.scheduled_start AS scheduledStart, os.scheduled_end AS scheduledEnd,
                 wc.name AS workCenterName, wc.code AS workCenterCode,
                 po.order_number AS orderNumber, p.name AS productName,
                 osp.target_qty AS targetQty, osp.produced_qty AS producedQty,
                 osp.good_qty AS goodQty, osp.scrap_qty AS scrapQty,
                 osp.downtime_minutes AS downtimeMinutes, osp.downtime_reason AS downtimeReason,
                 br.name AS branchName
          FROM operation_shift_production osp
          JOIN operation_shifts os ON os.id = osp.operation_shift_id
          LEFT JOIN attendance_shifts ds ON ds.id = os.definition_id
          LEFT JOIN work_centers wc ON wc.id = osp.work_center_id
          LEFT JOIN production_orders po ON po.id = osp.production_order_id
          LEFT JOIN products p ON p.id = osp.product_id
          LEFT JOIN branches br ON br.id = os.branch_id
          WHERE os.business_date >= ? AND os.business_date <= ?
            AND ${scope.clause}
          ORDER BY os.business_date DESC, os.scheduled_start, wc.code`,
          [from, to, ...scope.params]
        );

        const reportRows = rows.map((row) => {
          const target = num(row.targetQty);
          const produced = num(row.producedQty);
          const good = num(row.goodQty);
          const scrap = num(row.scrapQty);
          return {
            date: row.businessDate,
            shift: row.shiftName || row.shiftNumber || '—',
            window: row.scheduledStart ? `${String(row.scheduledStart).slice(11, 16)}–${row.scheduledEnd ? String(row.scheduledEnd).slice(11, 16) : '—'}` : '—',
            workCenter: row.workCenterName || '—',
            workCenterCode: row.workCenterCode || '—',
            orderNumber: row.orderNumber || '—',
            productName: row.productName || '—',
            targetQty: target,
            producedQty: produced,
            goodQty: good,
            scrapQty: scrap,
            achievementPercent: target > 0 ? Math.round((produced / target) * 10000) / 100 : null,
            scrapRatePercent: produced > 0 ? Math.round((scrap / produced) * 10000) / 100 : null,
            downtimeMinutes: Math.round(num(row.downtimeMinutes)),
            downtimeReason: row.downtimeReason || '—',
            branchName: row.branchName || '—',
          };
        });

        const totals = reportRows.reduce((acc, row) => ({
          target: acc.target + row.targetQty,
          produced: acc.produced + row.producedQty,
          good: acc.good + row.goodQty,
          scrap: acc.scrap + row.scrapQty,
          down: acc.down + row.downtimeMinutes,
        }), { target: 0, produced: 0, good: 0, scrap: 0, down: 0 });
        return {
          kpis: [
            { label: 'سجلات ورديات', value: reportRows.length },
            { label: 'الإنتاج الفعلي', value: Math.round(totals.produced * 100) / 100, tone: 'info' as const },
            { label: 'تحقيق المستهدف', value: totals.target > 0 ? `${Math.round((totals.produced / totals.target) * 100)}%` : '—', tone: 'success' as const },
            { label: 'معدل الهالك', value: totals.produced > 0 ? `${Math.round((totals.scrap / totals.produced) * 1000) / 10}%` : '0%', tone: 'danger' as const },
            { label: 'دقائق التوقف', value: Math.round(totals.down), tone: 'warning' as const },
          ],
          columns: [
            { key: 'date', label: 'التاريخ' },
            { key: 'shift', label: 'الوردية' },
            { key: 'window', label: 'الوقت' },
            { key: 'workCenter', label: 'خط/ماكينة' },
            { key: 'workCenterCode', label: 'الرمز' },
            { key: 'orderNumber', label: 'الأمر' },
            { key: 'productName', label: 'المنتج' },
            { key: 'targetQty', label: 'المستهدف', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'المنتج', type: 'qty' as const, align: 'end' as const },
            { key: 'goodQty', label: 'سليم', type: 'qty' as const, align: 'end' as const },
            { key: 'scrapQty', label: 'هالك', type: 'qty' as const, align: 'end' as const },
            { key: 'achievementPercent', label: 'التحقيق %', align: 'end' as const },
            { key: 'scrapRatePercent', label: 'الهالك %', align: 'end' as const },
            { key: 'downtimeMinutes', label: 'توقف (د)', type: 'qty' as const, align: 'end' as const },
            { key: 'downtimeReason', label: 'سبب التوقف' },
            { key: 'branchName', label: 'الفرع' },
          ],
          rows: reportRows,
          notes: ['المصدر: سجلات إنتاج الورديات (operation_shift_production) المرتبطة بمراكز العمل وأوامر الإنتاج.'],
        };
      });
    }

    /** Daily production: planned vs produced per day and product. */
    public async manufacturingDailyProduction(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-daily:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT substr(COALESCE(o.completed_at, o.updated_at, o.created_at), 1, 10) AS day,
                 p.id AS productId, p.name AS productName,
                 COUNT(DISTINCT o.id) AS orders,
                 COALESCE(SUM(o.quantity), 0) AS plannedQty,
                 COALESCE(SUM(o.produced_qty), 0) AS producedQty
          FROM production_orders o
          JOIN products p ON p.id = o.product_id
          WHERE o.status != 'CANCELLED'
            AND date(COALESCE(o.completed_at, o.updated_at, o.created_at)) BETWEEN ? AND ?
            AND ${scope.clause}
          GROUP BY day, p.id
          ORDER BY day DESC, producedQty DESC`,
          [from, to, ...scope.params]);
        const reportRows = rows.map((row) => {
          const planned = num(row.plannedQty);
          const produced = num(row.producedQty);
          return {
            day: row.day || '—',
            productName: row.productName || '—',
            orders: num(row.orders),
            plannedQty: planned,
            producedQty: produced,
            achievementPercent: planned > 0 ? Math.round((produced / planned) * 10000) / 100 : null,
          };
        });
        const totals = reportRows.reduce((acc, row) => ({
          planned: acc.planned + row.plannedQty,
          produced: acc.produced + row.producedQty,
          orders: acc.orders + row.orders,
        }), { planned: 0, produced: 0, orders: 0 });
        return {
          kpis: [
            { label: 'أوامر الإنتاج', value: totals.orders },
            { label: 'المخطط', value: Math.round(totals.planned * 100) / 100 },
            { label: 'المنتج', value: Math.round(totals.produced * 100) / 100, tone: 'success' as const },
            { label: 'نسبة الإنجاز', value: totals.planned > 0 ? `${Math.round((totals.produced / totals.planned) * 100)}%` : '—', tone: 'info' as const },
          ],
          columns: [
            { key: 'day', label: 'اليوم' },
            { key: 'productName', label: 'المنتج' },
            { key: 'orders', label: 'أوامر', type: 'qty' as const, align: 'end' as const },
            { key: 'plannedQty', label: 'مخطط', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'منتج', type: 'qty' as const, align: 'end' as const },
            { key: 'achievementPercent', label: 'الإنجاز %', align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'المنتج = إجمالي produced_qty على أوامر الإنتاج غير الملغاة والمؤرخة بيوم الاكتمال/التحديث.',
            'نسبة الإنجاز = المنتج ÷ المخطط × 100. المصدر: production_orders + products.',
          ],
        };
      });
    }

    /** Line productivity: operation load, actual minutes and efficiency per line/work center. */
    public async manufacturingLineProductivity(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('o.branch_id', undefined, actor),
        params,
        [
          { predicate: 'o.site_id = ?', values: [params.siteId] },
          { predicate: 'o.product_id = ?', values: [params.productId] },
          { predicate: 'pl.id = ?', values: [params.lineId] },
          { predicate: 'wc.id = ?', values: [params.workCenterId] },
          { predicate: 'o.operation_shift_id = ?', values: [params.shift] },
        ],
      );
      const key = `mfg-line:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT COALESCE(pl.id, '') AS lineId, COALESCE(pl.name, 'بدون خط') AS lineName,
                 wc.id AS workCenterId, wc.name AS workCenterName,
                 COUNT(DISTINCT op.id) AS operations,
                 COALESCE(SUM(op.planned_minutes), 0) AS plannedMinutes,
                 COALESCE(SUM(op.actual_minutes), 0) AS actualMinutes,
                 SUM(CASE WHEN op.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completedOperations,
                 SUM(CASE WHEN op.status IN ('PENDING', 'IN_PROGRESS') THEN 1 ELSE 0 END) AS openOperations
          FROM production_order_operations op
          JOIN production_orders o ON o.id = op.order_id
          JOIN work_centers wc ON wc.id = op.work_center_id
          LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
          WHERE o.status != 'CANCELLED'
            AND date(COALESCE(op.completed_at, op.started_at, op.created_at)) BETWEEN ? AND ?
            AND ${scope.clause}
          GROUP BY pl.id, wc.id
          ORDER BY plannedMinutes DESC`,
          [from, to, ...scope.params]);
        const reportRows = rows.map((row) => {
          const planned = num(row.plannedMinutes);
          const actual = num(row.actualMinutes);
          return {
            lineName: row.lineName,
            workCenterName: row.workCenterName,
            operations: num(row.operations),
            completedOperations: num(row.completedOperations),
            openOperations: num(row.openOperations),
            plannedMinutes: Math.round(planned),
            actualMinutes: Math.round(actual),
            efficiencyPercent: actual > 0 ? Math.round(Math.min(100, (planned / actual) * 100) * 100) / 100 : null,
          };
        });
        const totalPlanned = reportRows.reduce((sum, row) => sum + row.plannedMinutes, 0);
        const totalActual = reportRows.reduce((sum, row) => sum + row.actualMinutes, 0);
        return {
          kpis: [
            { label: 'خطوط/مراكز', value: reportRows.length },
            { label: 'دقائق مخططة', value: totalPlanned },
            { label: 'دقائق فعلية', value: totalActual, tone: 'info' as const },
            { label: 'الكفاءة العامة', value: totalActual > 0 ? `${Math.round(Math.min(100, (totalPlanned / totalActual) * 100))}%` : '—', tone: 'success' as const },
          ],
          columns: [
            { key: 'lineName', label: 'خط الإنتاج' },
            { key: 'workCenterName', label: 'مركز العمل' },
            { key: 'operations', label: 'عمليات', type: 'qty' as const, align: 'end' as const },
            { key: 'completedOperations', label: 'مكتملة', type: 'qty' as const, align: 'end' as const },
            { key: 'openOperations', label: 'مفتوحة', type: 'qty' as const, align: 'end' as const },
            { key: 'plannedMinutes', label: 'مخطط (د)', type: 'qty' as const, align: 'end' as const },
            { key: 'actualMinutes', label: 'فعلي (د)', type: 'qty' as const, align: 'end' as const },
            { key: 'efficiencyPercent', label: 'الكفاءة %', align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'الكفاءة = المخطط ÷ الفعلي × 100 (بحد أقصى 100). عندما يتجاوز الفعلي المخطط تنخفض الكفاءة.',
            'المصدر: production_order_operations + production_orders + work_centers + production_lines.',
          ],
        };
      });
    }

    /** Late production orders as of the end of the period. */
    public async manufacturingLateOrders(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-late:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT o.id, o.order_number AS orderNumber, p.name AS productName,
                 o.quantity, o.produced_qty AS producedQty, o.due_date AS dueDate, o.status,
                 CAST(julianday(?) - julianday(o.due_date) AS INTEGER) AS daysLate
          FROM production_orders o
          JOIN products p ON p.id = o.product_id
          WHERE o.status NOT IN ('COMPLETED', 'CANCELLED')
            AND o.due_date IS NOT NULL
            AND date(o.due_date) < date(?)
            AND ${scope.clause}
          ORDER BY daysLate DESC, o.due_date`,
          [to, to, ...scope.params]);
        const reportRows = rows.map((row) => ({
          orderNumber: row.orderNumber,
          productName: row.productName || '—',
          quantity: num(row.quantity),
          producedQty: num(row.producedQty),
          remainingQty: Math.round((num(row.quantity) - num(row.producedQty)) * 1000) / 1000,
          dueDate: row.dueDate ? String(row.dueDate).slice(0, 10) : '—',
          status: row.status,
          daysLate: Math.max(0, num(row.daysLate)),
        }));
        const totalRemaining = reportRows.reduce((sum, row) => sum + row.remainingQty, 0);
        const maxLate = reportRows.reduce((max, row) => Math.max(max, row.daysLate), 0);
        return {
          kpis: [
            { label: 'أوامر متأخرة', value: reportRows.length, tone: 'danger' as const },
            { label: 'الكمية المتبقية', value: Math.round(totalRemaining * 100) / 100, tone: 'warning' as const },
            { label: 'أقصى تأخير (يوم)', value: maxLate, tone: 'danger' as const },
          ],
          columns: [
            { key: 'orderNumber', label: 'رقم الأمر' },
            { key: 'productName', label: 'المنتج' },
            { key: 'quantity', label: 'الكمية', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'منتج', type: 'qty' as const, align: 'end' as const },
            { key: 'remainingQty', label: 'متبقي', type: 'qty' as const, align: 'end' as const },
            { key: 'dueDate', label: 'الاستحقاق' },
            { key: 'status', label: 'الحالة' },
            { key: 'daysLate', label: 'تأخير (يوم)', type: 'qty' as const, align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'التأخير محسوب حتى تاريخ نهاية الفترة المحددة، للأوامر غير المكتملة/الملغاة فقط.',
            'المصدر: production_orders.due_date + الحالة + الكمية المنتجة.',
          ],
        };
      });
    }

    /** Maintenance activity in the period with cost and overdue work. */
    public async manufacturingMaintenance(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('m.branch_id', undefined, actor),
        params,
        [
          { predicate: 'wc.site_id = ?', values: [params.siteId] },
          { predicate: 'wc.production_line_id = ?', values: [params.lineId] },
          { predicate: 'wc.id = ?', values: [params.workCenterId] },
        ],
      );
      const key = `mfg-maint:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT m.id, m.equipment_name AS equipmentName, m.maintenance_type AS maintenanceType,
                 m.status, m.scheduled_date AS scheduledDate, m.completed_date AS completedDate,
                 m.cost, m.notes, wc.name AS workCenterName, br.name AS branchName
          FROM manufacturing_maintenance m
          LEFT JOIN work_centers wc ON wc.id = m.work_center_id
          LEFT JOIN branches br ON br.id = m.branch_id
          WHERE date(COALESCE(m.completed_date, m.scheduled_date, m.created_at)) BETWEEN ? AND ?
            AND ${scope.clause}
          ORDER BY COALESCE(m.completed_date, m.scheduled_date) DESC`,
          [from, to, ...scope.params]);
        const reportRows = rows.map((row) => ({
          equipmentName: row.equipmentName,
          workCenterName: row.workCenterName || '—',
          maintenanceType: row.maintenanceType,
          status: row.status,
          scheduledDate: row.scheduledDate || '—',
          completedDate: row.completedDate || '—',
          cost: num(row.cost),
          notes: row.notes || '—',
          branchName: row.branchName || '—',
        }));
        const totalCost = reportRows.reduce((sum, row) => sum + row.cost, 0);
        const completed = reportRows.filter((row) => row.status === 'COMPLETED').length;
        const overdue = reportRows.filter((row) => row.status !== 'COMPLETED' && row.status !== 'CANCELLED' && row.scheduledDate < to).length;
        return {
          kpis: [
            { label: 'أعمال الصيانة', value: reportRows.length },
            { label: 'مكتملة', value: completed, tone: 'success' as const },
            { label: 'متأخرة', value: overdue, tone: 'danger' as const },
            { label: 'إجمالي التكلفة', value: fmtMoney(totalCost), tone: 'warning' as const },
          ],
          columns: [
            { key: 'equipmentName', label: 'المعدة' },
            { key: 'workCenterName', label: 'مركز العمل' },
            { key: 'maintenanceType', label: 'النوع' },
            { key: 'status', label: 'الحالة' },
            { key: 'scheduledDate', label: 'مجدولة' },
            { key: 'completedDate', label: 'مكتملة' },
            { key: 'cost', label: 'التكلفة', type: 'currency' as const, align: 'end' as const },
            { key: 'notes', label: 'ملاحظات' },
            { key: 'branchName', label: 'الفرع' },
          ],
          rows: reportRows,
          notes: [
            'لا ينطبق فلتر المنتج/الوردية على أعمال الصيانة؛ تُصفّى حسب المصنع والخط ومركز العمل والفترة.',
            'المصدر: manufacturing_maintenance + work_centers + branches.',
          ],
        };
      });
    }

    /** Production cost per order: material issues/returns plus labor and overhead. */
    public async manufacturingProductionCost(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-cost:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT o.id, o.order_number AS orderNumber, p.name AS productName,
                 o.quantity, o.produced_qty AS producedQty, o.status,
                 COALESCE(mat.materialCost, 0) AS materialCost,
                 COALESCE(lab.laborCost, 0) AS laborCost
          FROM production_orders o
          JOIN products p ON p.id = o.product_id
          LEFT JOIN (
            SELECT reference_id AS orderId,
                   SUM(CASE
                     WHEN reference_type = 'PRODUCTION_ORDER' AND type = 'ADJUSTMENT_SUB' THEN total_cost
                     WHEN reference_type = 'PRODUCTION_MATERIAL_RETURN' THEN -total_cost
                     ELSE 0 END) / 100.0 AS materialCost
            FROM inventory_transactions
            WHERE reference_type IN ('PRODUCTION_ORDER', 'PRODUCTION_MATERIAL_RETURN')
            GROUP BY reference_id
          ) mat ON mat.orderId = o.id
          LEFT JOIN (
            SELECT op.order_id AS orderId,
                   SUM(op.actual_minutes * (wc.cost_per_hour + wc.overhead_per_hour) / 100.0 / 60.0) AS laborCost
            FROM production_order_operations op
            JOIN work_centers wc ON wc.id = op.work_center_id
            GROUP BY op.order_id
          ) lab ON lab.orderId = o.id
          WHERE o.status != 'CANCELLED'
            AND o.created_at >= ? AND o.created_at <= ?
            AND ${scope.clause}
          ORDER BY o.created_at DESC`,
          [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]);
        const reportRows = rows.map((row) => {
          const material = num(row.materialCost);
          const labor = num(row.laborCost);
          const total = material + labor;
          const produced = num(row.producedQty);
          return {
            orderNumber: row.orderNumber,
            productName: row.productName || '—',
            quantity: num(row.quantity),
            producedQty: produced,
            status: row.status,
            materialCost: material,
            laborCost: labor,
            totalCost: total,
            costPerUnit: produced > 0 ? Math.round((total / produced) * 100) / 100 : null,
          };
        });
        const totals = reportRows.reduce((acc, row) => ({
          material: acc.material + row.materialCost,
          labor: acc.labor + row.laborCost,
          total: acc.total + row.totalCost,
        }), { material: 0, labor: 0, total: 0 });
        return {
          kpis: [
            { label: 'تكلفة المواد', value: fmtMoney(totals.material) },
            { label: 'تكلفة العمالة', value: fmtMoney(totals.labor), tone: 'info' as const },
            { label: 'إجمالي التكلفة', value: fmtMoney(totals.total), tone: 'success' as const },
            { label: 'أوامر', value: reportRows.length },
          ],
          columns: [
            { key: 'orderNumber', label: 'رقم الأمر' },
            { key: 'productName', label: 'المنتج' },
            { key: 'quantity', label: 'الكمية', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'منتج', type: 'qty' as const, align: 'end' as const },
            { key: 'status', label: 'الحالة' },
            { key: 'materialCost', label: 'مواد', type: 'currency' as const, align: 'end' as const },
            { key: 'laborCost', label: 'عمالة', type: 'currency' as const, align: 'end' as const },
            { key: 'totalCost', label: 'الإجمالي', type: 'currency' as const, align: 'end' as const },
            { key: 'costPerUnit', label: 'تكلفة/وحدة', type: 'currency' as const, align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'تكلفة المواد من حركات المخزون (صرف − مرتجع)، والعمالة = الدقائق الفعلية × (تكلفة الساعة + الأعباء) ÷ 60.',
            'تكلفة/وحدة = الإجمالي ÷ الكمية المنتجة. المصدر: inventory_transactions + production_order_operations + work_centers.',
          ],
        };
      });
    }

    /** Traceability: finished-goods batches with their genealogy links and material lots. */
    public async manufacturingTraceability(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('(SELECT w.branch_id FROM warehouses w WHERE w.id = pb.warehouse_id)', undefined, actor),
        params,
        [
          { predicate: 'o.site_id = ?', values: [params.siteId] },
          { predicate: 'pb.product_id = ?', values: [params.productId] },
          { predicate: 'o.operation_shift_id = ?', values: [params.shift] },
          {
            predicate: `EXISTS (SELECT 1 FROM production_receipt_genealogy g
                       JOIN work_centers wc ON wc.id = g.work_center_id
                       WHERE g.product_batch_id = pb.id AND wc.production_line_id = ?)`,
            values: [params.lineId],
          },
          {
            predicate: `EXISTS (SELECT 1 FROM production_receipt_genealogy g
                       WHERE g.product_batch_id = pb.id AND g.work_center_id = ?)`,
            values: [params.workCenterId],
          },
        ],
      );
      const key = `mfg-trace:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT pb.id AS batchId, pb.batch_number AS batchNumber, p.name AS productName,
                 o.order_number AS orderNumber, pb.production_date AS productionDate,
                 pb.quantity_m2 AS quantity, pb.quantity_remaining_m2 AS remainingQty,
                 (SELECT COUNT(*) FROM production_receipt_genealogy g WHERE g.product_batch_id = pb.id) AS genealogyLinks,
                 (SELECT COUNT(DISTINCT g.lot_ref) FROM production_receipt_genealogy g
                  WHERE g.product_batch_id = pb.id AND g.lot_ref IS NOT NULL) AS materialLots
          FROM product_batches pb
          JOIN products p ON p.id = pb.product_id
          LEFT JOIN production_orders o ON o.id = pb.production_order_id
          WHERE date(COALESCE(pb.production_date, pb.created_at)) BETWEEN ? AND ?
            AND ${scope.clause}
          ORDER BY pb.created_at DESC`,
          [from, to, ...scope.params]);
        const reportRows = rows.map((row) => ({
          batchNumber: row.batchNumber,
          productName: row.productName || '—',
          orderNumber: row.orderNumber || '—',
          productionDate: row.productionDate || '—',
          quantity: num(row.quantity),
          remainingQty: num(row.remainingQty),
          genealogyLinks: num(row.genealogyLinks),
          materialLots: num(row.materialLots),
        }));
        const withGenealogy = reportRows.filter((row) => row.genealogyLinks > 0).length;
        return {
          kpis: [
            { label: 'دفعات', value: reportRows.length },
            { label: 'لها تتبّع', value: withGenealogy, tone: 'success' as const },
            { label: 'بدون تتبّع', value: reportRows.length - withGenealogy, tone: 'warning' as const },
            { label: 'دفعات مواد مميزة', value: reportRows.reduce((sum, row) => sum + row.materialLots, 0), tone: 'info' as const },
          ],
          columns: [
            { key: 'batchNumber', label: 'الدفعة' },
            { key: 'productName', label: 'المنتج' },
            { key: 'orderNumber', label: 'أمر الإنتاج' },
            { key: 'productionDate', label: 'الإنتاج' },
            { key: 'quantity', label: 'الكمية', type: 'qty' as const, align: 'end' as const },
            { key: 'remainingQty', label: 'المتبقي', type: 'qty' as const, align: 'end' as const },
            { key: 'genealogyLinks', label: 'روابط التتبّع', type: 'qty' as const, align: 'end' as const },
            { key: 'materialLots', label: 'دفعات المواد', type: 'qty' as const, align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'روابط التتبّع = صفوف production_receipt_genealogy المرتبطة بالدفعة (مواد/عمليات/مسلسلات).',
            'دفعات المواد = عدد أرقام الدفعات (lot_ref) المميزة التي دخلت في الدفعة. المصدر: product_batches + production_receipt_genealogy.',
          ],
        };
      });
    }

    /** Safety: HSE incidents and permits in the period. */
    public async manufacturingSafety(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('i.branch_id', undefined, actor),
        params,
        [
          { predicate: 'COALESCE(po.site_id, wc.site_id) = ?', values: [params.siteId] },
          { predicate: 'po.product_id = ?', values: [params.productId] },
          { predicate: 'wc.production_line_id = ?', values: [params.lineId] },
          { predicate: 'wc.id = ?', values: [params.workCenterId] },
          { predicate: 'po.operation_shift_id = ?', values: [params.shift] },
        ],
      );
      const key = `mfg-safety:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT i.id, i.incident_date AS incidentDate, i.incident_type AS incidentType,
                 i.severity, i.description, i.location, i.lost_time_hours AS lostTimeHours,
                 i.status, wc.name AS workCenterName, po.order_number AS orderNumber, br.name AS branchName
          FROM hse_incidents i
          LEFT JOIN work_centers wc ON wc.id = i.work_center_id
          LEFT JOIN production_orders po ON po.id = i.production_order_id
          LEFT JOIN branches br ON br.id = i.branch_id
          WHERE date(i.incident_date) BETWEEN ? AND ?
            AND ${scope.clause}
          ORDER BY i.incident_date DESC`,
          [from, to, ...scope.params]);
        const permitScope = this.branchAccess.sqlScope('hp.branch_id', undefined, actor);
        const permits = (await this.db.queryAsync<any>(`
          SELECT COUNT(*) AS total,
                 SUM(CASE WHEN hp.status IN ('APPROVED', 'ACTIVE') THEN 1 ELSE 0 END) AS active,
                 SUM(CASE WHEN hp.valid_to IS NOT NULL AND date(hp.valid_to) < date(?) AND hp.status NOT IN ('CLOSED', 'CANCELLED') THEN 1 ELSE 0 END) AS expired
          FROM hse_permits hp
          WHERE date(hp.created_at) BETWEEN ? AND ? AND ${permitScope.clause}`,
          [to, from, to, ...permitScope.params]))[0] || {};
        const reportRows = rows.map((row) => ({
          incidentDate: String(row.incidentDate || '').slice(0, 10),
          incidentType: row.incidentType,
          severity: row.severity,
          description: row.description,
          location: row.location || '—',
          workCenterName: row.workCenterName || '—',
          orderNumber: row.orderNumber || '—',
          lostTimeHours: num(row.lostTimeHours),
          status: row.status,
          branchName: row.branchName || '—',
        }));
        const lostHours = reportRows.reduce((sum, row) => sum + row.lostTimeHours, 0);
        const critical = reportRows.filter((row) => row.severity === 'CRITICAL' || row.severity === 'SERIOUS').length;
        const open = reportRows.filter((row) => row.status !== 'CLOSED').length;
        return {
          kpis: [
            { label: 'حوادث', value: reportRows.length, tone: 'danger' as const },
            { label: 'حرجة/خطيرة', value: critical, tone: 'danger' as const },
            { label: 'مفتوحة', value: open, tone: 'warning' as const },
            { label: ' ساعات ضائعة', value: Math.round(lostHours * 100) / 100, tone: 'warning' as const },
            { label: 'تصاريح نشطة', value: num(permits.active), tone: 'success' as const },
            { label: 'تصاريح منتهية', value: num(permits.expired), tone: 'danger' as const },
          ],
          columns: [
            { key: 'incidentDate', label: 'التاريخ' },
            { key: 'incidentType', label: 'النوع' },
            { key: 'severity', label: 'الخطورة' },
            { key: 'description', label: 'الوصف' },
            { key: 'location', label: 'الموقع' },
            { key: 'workCenterName', label: 'مركز العمل' },
            { key: 'orderNumber', label: 'أمر الإنتاج' },
            { key: 'lostTimeHours', label: 'ساعات ضائعة', type: 'qty' as const, align: 'end' as const },
            { key: 'status', label: 'الحالة' },
            { key: 'branchName', label: 'الفرع' },
          ],
          rows: reportRows,
          notes: [
            'الحوادث من hse_incidents، والتصاريح من hse_permits (النشطة = APPROVED/ACTIVE، والمنتهية = valid_to سابق للحالة النهائية).',
            'فلتر المصنع يُطبّق على مركز العمل أو أمر الإنتاج المرتبط بالحادث.',
          ],
        };
      });
    }

    /** Factory performance: per-site production, completion, downtime and rejected quantity. */
    public async manufacturingFactoryPerformance(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-factory:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const [orders, downtime, quality] = await Promise.all([
          this.db.queryAsync<any>(`
            SELECT COALESCE(o.site_id, '') AS siteId, COALESCE(s.name, 'بدون مصنع') AS siteName,
                   COUNT(DISTINCT o.id) AS orders,
                   COALESCE(SUM(o.quantity), 0) AS plannedQty,
                   COALESCE(SUM(o.produced_qty), 0) AS producedQty,
                   SUM(CASE WHEN o.status = 'COMPLETED' THEN 1 ELSE 0 END) AS completedOrders
            FROM production_orders o
            LEFT JOIN sites s ON s.id = o.site_id
            WHERE o.status != 'CANCELLED' AND o.created_at >= ? AND o.created_at <= ?
              AND ${scope.clause}
            GROUP BY o.site_id ORDER BY producedQty DESC`,
            [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]),
          this.db.queryAsync<any>(`
            SELECT COALESCE(site_id, '') AS siteId, COALESCE(SUM(minutes), 0) AS minutes
            FROM manufacturing_downtime WHERE created_at >= ? AND created_at <= ? GROUP BY site_id`,
            [`${from}T00:00:00`, `${to}T23:59:59`]),
          this.db.queryAsync<any>(`
            SELECT COALESCE(o.site_id, '') AS siteId, COALESCE(SUM(q.quantity_rejected), 0) AS rejectedQty
            FROM manufacturing_quality_checks q JOIN production_orders o ON o.id = q.production_order_id
            WHERE q.created_at >= ? AND q.created_at <= ? GROUP BY o.site_id`,
            [`${from}T00:00:00`, `${to}T23:59:59`]),
        ]);
        const downMap = new Map(downtime.map((row) => [String(row.siteId), num(row.minutes)]));
        const rejectMap = new Map(quality.map((row) => [String(row.siteId), num(row.rejectedQty)]));
        const reportRows = orders.map((row) => {
          const planned = num(row.plannedQty);
          const produced = num(row.producedQty);
          const rejected = rejectMap.get(String(row.siteId)) || 0;
          return {
            siteName: row.siteName,
            orders: num(row.orders),
            completedOrders: num(row.completedOrders),
            plannedQty: planned,
            producedQty: produced,
            achievementPercent: planned > 0 ? Math.round((produced / planned) * 10000) / 100 : null,
            rejectedQty: rejected,
            downtimeMinutes: Math.round(downMap.get(String(row.siteId)) || 0),
          };
        });
        const totals = reportRows.reduce((acc, row) => ({
          planned: acc.planned + row.plannedQty,
          produced: acc.produced + row.producedQty,
          down: acc.down + row.downtimeMinutes,
          rejected: acc.rejected + row.rejectedQty,
        }), { planned: 0, produced: 0, down: 0, rejected: 0 });
        return {
          kpis: [
            { label: 'مصانع', value: reportRows.length },
            { label: 'المنتج', value: Math.round(totals.produced * 100) / 100, tone: 'success' as const },
            { label: 'الإنجاز', value: totals.planned > 0 ? `${Math.round((totals.produced / totals.planned) * 100)}%` : '—', tone: 'info' as const },
            { label: 'دقائق التوقف', value: Math.round(totals.down), tone: 'warning' as const },
            { label: 'الكمية المرفوضة', value: Math.round(totals.rejected * 100) / 100, tone: 'danger' as const },
          ],
          columns: [
            { key: 'siteName', label: 'المصنع' },
            { key: 'orders', label: 'أوامر', type: 'qty' as const, align: 'end' as const },
            { key: 'completedOrders', label: 'مكتملة', type: 'qty' as const, align: 'end' as const },
            { key: 'plannedQty', label: 'مخطط', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'منتج', type: 'qty' as const, align: 'end' as const },
            { key: 'achievementPercent', label: 'الإنجاز %', align: 'end' as const },
            { key: 'rejectedQty', label: 'مرفوض', type: 'qty' as const, align: 'end' as const },
            { key: 'downtimeMinutes', label: 'توقف (د)', type: 'qty' as const, align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'كل صف مصنع واحد: أوامر غير ملغاة في الفترة، مع التوقف والكمية المرفوضة لنفس المصنع.',
            'المصدر: production_orders + sites + manufacturing_downtime + manufacturing_quality_checks.',
          ],
        };
      });
    }

    /** Capacity: open operation load per work center. */
    public async manufacturingCapacity(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.withAdvancedQueryScope(
        this.branchAccess.sqlScope('wc.branch_id', undefined, actor),
        params,
        [
          { predicate: 'wc.site_id = ?', values: [params.siteId] },
          { predicate: 'wc.production_line_id = ?', values: [params.lineId] },
          { predicate: 'wc.id = ?', values: [params.workCenterId] },
          {
            predicate: `EXISTS (SELECT 1 FROM production_order_operations fop
                       JOIN production_orders fo ON fo.id = fop.order_id
                       WHERE fop.work_center_id = wc.id AND fop.status IN ('PENDING', 'IN_PROGRESS')
                         AND fo.product_id = ?)`,
            values: [params.productId],
          },
          {
            predicate: `EXISTS (SELECT 1 FROM production_order_operations fop
                       JOIN production_orders fo ON fo.id = fop.order_id
                       WHERE fop.work_center_id = wc.id AND fop.status IN ('PENDING', 'IN_PROGRESS')
                         AND EXISTS (SELECT 1 FROM operation_shifts fos
                                     JOIN attendance_shifts fsh ON fsh.id = fos.definition_id
                                     WHERE fos.id = fo.operation_shift_id AND fsh.name = ?))`,
            values: [params.shift],
          },
        ],
      );
      const key = `mfg-capacity:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT wc.id, wc.code, wc.name, pl.name AS lineName,
                 COALESCE(SUM(op.planned_minutes), 0) AS openMinutes,
                 COUNT(op.id) AS openOperations
          FROM work_centers wc
          LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
          LEFT JOIN production_order_operations op
            ON op.work_center_id = wc.id AND op.status IN ('PENDING', 'IN_PROGRESS')
          LEFT JOIN production_orders o ON o.id = op.order_id AND o.status != 'CANCELLED'
          WHERE wc.is_active = 1 AND ${scope.clause}
          GROUP BY wc.id
          ORDER BY openMinutes DESC`,
          [...scope.params]);
        const reportRows = rows.map((row) => ({
          code: row.code,
          name: row.name,
          lineName: row.lineName || '—',
          openOperations: num(row.openOperations),
          openMinutes: Math.round(num(row.openMinutes)),
          openHours: Math.round((num(row.openMinutes) / 60) * 100) / 100,
        }));
        const totalMinutes = reportRows.reduce((sum, row) => sum + row.openMinutes, 0);
        const top = [...reportRows].sort((a, b) => b.openMinutes - a.openMinutes)[0];
        return {
          kpis: [
            { label: 'مراكز نشطة', value: reportRows.length },
            { label: 'حمل مفتوح (ساعة)', value: Math.round((totalMinutes / 60) * 100) / 100, tone: 'warning' as const },
            { label: 'عمليات مفتوحة', value: reportRows.reduce((sum, row) => sum + row.openOperations, 0), tone: 'info' as const },
            { label: 'أعلى حمل', value: top?.name || '—', tone: 'danger' as const },
          ],
          columns: [
            { key: 'code', label: 'الرمز' },
            { key: 'name', label: 'مركز العمل' },
            { key: 'lineName', label: 'خط الإنتاج' },
            { key: 'openOperations', label: 'عمليات مفتوحة', type: 'qty' as const, align: 'end' as const },
            { key: 'openMinutes', label: 'دقائق مخططة', type: 'qty' as const, align: 'end' as const },
            { key: 'openHours', label: 'ساعات', type: 'qty' as const, align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'الحمل المفتوح = مجموع planned_minutes لعمليات PENDING/IN_PROGRESS على الأمر غير الملغى.',
            'الفترة تُستخدم مفتاحًا للتقرير؛ الحمل المفتوح لقطة حالية وليس تراكميًا تاريخيًا. المصدر: production_order_operations + work_centers.',
          ],
        };
      });
    }

    /** Plan variance: produced vs planned quantity and schedule slippage per order. */
    public async manufacturingPlanVariance(params: ReportParams): Promise<ReportResult> {
      const { from, to } = params;
      const actor = this.actor();
      const scope = this.mfgOrderScope(params, 'o');
      const key = `mfg-variance:${this.cachePartition(actor)}:${from}:${to}:${this.mfgFilterKey(params)}`;
      return this.withCache(key, async () => {
        const rows = await this.db.queryAsync<any>(`
          SELECT o.id, o.order_number AS orderNumber, p.name AS productName, o.status,
                 o.quantity AS plannedQty, o.produced_qty AS producedQty,
                 o.start_date AS startDate, o.due_date AS dueDate, o.completed_at AS completedAt,
                 CASE WHEN o.completed_at IS NOT NULL AND o.due_date IS NOT NULL
                      THEN CAST(julianday(date(o.completed_at)) - julianday(date(o.due_date)) AS INTEGER)
                      ELSE NULL END AS scheduleVarianceDays
          FROM production_orders o
          JOIN products p ON p.id = o.product_id
          WHERE o.status != 'CANCELLED'
            AND o.created_at >= ? AND o.created_at <= ?
            AND ${scope.clause}
          ORDER BY ABS(o.produced_qty - o.quantity) DESC, o.due_date`,
          [`${from}T00:00:00`, `${to}T23:59:59`, ...scope.params]);
        const reportRows = rows.map((row) => {
          const planned = num(row.plannedQty);
          const produced = num(row.producedQty);
          const variance = Math.round((produced - planned) * 1000) / 1000;
          return {
            orderNumber: row.orderNumber,
            productName: row.productName || '—',
            status: row.status,
            plannedQty: planned,
            producedQty: produced,
            varianceQty: variance,
            variancePercent: planned > 0 ? Math.round((variance / planned) * 10000) / 100 : null,
            dueDate: row.dueDate ? String(row.dueDate).slice(0, 10) : '—',
            completedAt: row.completedAt ? String(row.completedAt).slice(0, 10) : '—',
            scheduleVarianceDays: row.scheduleVarianceDays === null ? null : num(row.scheduleVarianceDays),
          };
        });
        const withVariance = reportRows.filter((row) => Math.abs(row.varianceQty) > 0.0001);
        const lateCompleted = reportRows.filter((row) => (row.scheduleVarianceDays ?? 0) > 0);
        const completed = reportRows.filter((row) => row.completedAt !== '—');
        const onTime = completed.length - lateCompleted.length;
        return {
          kpis: [
            { label: 'أوامر بفارق', value: withVariance.length, tone: 'warning' as const },
            { label: 'صافي الفارق', value: Math.round(withVariance.reduce((sum, row) => sum + row.varianceQty, 0) * 100) / 100, tone: 'danger' as const },
            { label: 'مكتملة متأخرة', value: lateCompleted.length, tone: 'danger' as const },
            { label: 'الالتزام بالموعد', value: completed.length > 0 ? `${Math.round((onTime / completed.length) * 100)}%` : '—', tone: 'success' as const },
          ],
          columns: [
            { key: 'orderNumber', label: 'رقم الأمر' },
            { key: 'productName', label: 'المنتج' },
            { key: 'status', label: 'الحالة' },
            { key: 'plannedQty', label: 'مخطط', type: 'qty' as const, align: 'end' as const },
            { key: 'producedQty', label: 'منتج', type: 'qty' as const, align: 'end' as const },
            { key: 'varianceQty', label: 'الفرق', type: 'qty' as const, align: 'end' as const },
            { key: 'variancePercent', label: 'الفرق %', align: 'end' as const },
            { key: 'dueDate', label: 'الاستحقاق' },
            { key: 'completedAt', label: 'الاكتمال' },
            { key: 'scheduleVarianceDays', label: 'انحراف الجدول (يوم)', type: 'qty' as const, align: 'end' as const },
          ],
          rows: reportRows,
          notes: [
            'فرق الكمية = المنتج − المخطط. انحراف الجدول = تاريخ الاكتمال − تاريخ الاستحقاق (موجب = تأخير).',
            'المصدر: production_orders (quantity, produced_qty, due_date, completed_at) + products.',
          ],
        };
      });
    }

    /** Data integrity: orphan rows across manufacturing relationships. */
    public async manufacturingDataIntegrity(_params: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const key = `mfg-integrity:${this.cachePartition(actor)}`;
      return this.withCache(key, async () => {
        const report = runManufacturingIntegrityChecks(this.db);
        const rows = report.checks.map((check) => ({
          label: check.label,
          table: check.table,
          reference: check.reference,
          missing: check.missing,
          sampleIds: check.sampleIds.join('، ') || '—',
          status: check.error ? `تعذر الفحص: ${check.error}` : check.missing > 0 ? 'صفوف يتيمة' : 'سليم',
        }));
        return {
          kpis: [
            { label: 'الفحوص المنفذة', value: report.checks.length, tone: 'info' as const },
            { label: 'إجمالي الصفوف اليتيمة', value: report.totalMissing, tone: report.totalMissing ? 'danger' as const : 'success' as const },
            { label: 'الفحوص غير المتاحة', value: report.checks.filter((check) => check.error).length, tone: 'warning' as const },
            { label: 'حالة السلامة', value: report.healthy ? 'سليمة' : 'تحتاج معالجة', tone: report.healthy ? 'success' as const : 'danger' as const },
          ],
          columns: [
            { key: 'label', label: 'الفحص' },
            { key: 'table', label: 'الجدول' },
            { key: 'reference', label: 'المرجع المطلوب' },
            { key: 'missing', label: 'عدد اليتيمة', type: 'qty' as const, align: 'end' as const },
            { key: 'sampleIds', label: 'أمثلة المعرفات' },
            { key: 'status', label: 'الحالة' },
          ],
          rows,
          notes: [
            'كل صف يقارن جدولًا فرعيًا بمرجعه عبر LEFT JOIN ويعدّ الصفوف التي لا يجد لها مرجعًا (orphans).',
            'المصدر: production_order_operations/material، manufacturing_quality_checks، manufacturing_downtime، product_batches، production_qc_holds، production_receipt_genealogy.',
            `وقت الفحص: ${report.checkedAt}`,
          ],
        };
      });
    }
  };
}
