import { ReportCenterContext } from './context';
import type { ReportParams, ReportResult } from './types';
import { num, fmtMoney } from './helpers';

type Constructor<T = object> = new (...args: any[]) => T;

/**
 * Manufacturing reports: production orders with incurred cost, WIP snapshot
 * and quality yield. All queries are branch scoped like every other report.
 */
export function ManufacturingReports<TBase extends Constructor<ReportCenterContext>>(Base: TBase) {
  return class ManufacturingReports extends Base {
    /** Production orders created in the period with material/labor/total cost. */
    public async manufacturingProduction({ from, to }: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
      const key = `mfg-production:${this.cachePartition(actor)}:${from}:${to}`;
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
    public async manufacturingWip(_: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
      const key = `mfg-wip:${this.cachePartition(actor)}`;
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
    public async manufacturingOee({ from, to }: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const wcScope = this.branchAccess.sqlScope('wc.branch_id', undefined, actor);
      const fromTs = `${from}T00:00:00`;
      const toTs = `${to}T23:59:59.999`;
      const key = `mfg-oee:${this.cachePartition(actor)}:${from}:${to}`;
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
    public async manufacturingDowntime({ from, to }: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.branchAccess.sqlScope('d.branch_id', undefined, actor);
      const key = `mfg-downtime:${this.cachePartition(actor)}:${from}:${to}`;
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
    public async manufacturingMaterialConsumption({ from, to }: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.branchAccess.sqlScope('o.branch_id', undefined, actor);
      const key = `mfg-consumption:${this.cachePartition(actor)}:${from}:${to}`;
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
    public async manufacturingScrapRework({ from, to }: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.branchAccess.sqlScope('q.branch_id', undefined, actor);
      const key = `mfg-scrap:${this.cachePartition(actor)}:${from}:${to}`;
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
    public async manufacturingShiftPerformance({ from, to }: ReportParams): Promise<ReportResult> {
      const actor = this.actor();
      const scope = this.branchAccess.sqlScope('os.branch_id', undefined, actor);
      const key = `mfg-shift-perf:${this.cachePartition(actor)}:${from}:${to}`;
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
  };
}
