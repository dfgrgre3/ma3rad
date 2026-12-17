import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateMaterialFlow,
  analyzeOrderRisks,
  buildBottleneckRows,
  buildDecisionLog,
  buildOrderPipeline,
  buildPlanImpact,
  buildProductionSeries,
  buildWipAging,
  formatMinutes,
  orderCompletionPercent,
} from '../src/pages/manufacturing/manufacturing/tabs/overview/overviewInsights.ts';

const today = new Date(2026, 11, 17); // 2026-12-17

const order = (overrides: Record<string, unknown>) => ({
  id: 'po_1',
  orderNumber: 'PO-1',
  productId: 'p1',
  productName: 'منتج',
  bomId: 'bom_1',
  quantity: 100,
  status: 'IN_PROGRESS',
  priority: 'HIGH',
  startDate: '2026-12-01',
  dueDate: '2026-12-20',
  completedAt: null,
  producedQty: 20,
  branchId: 'br_1',
  branchName: 'الفرع',
  warehouseId: null,
  warehouseName: null,
  salesOrderId: null,
  salesOrderNumber: null,
  orderItemId: null,
  customerId: null,
  notes: null,
  approvalStatus: 'APPROVED',
  approvedBy: null,
  approvedAt: null,
  rejectionReason: null,
  materials: [],
  operations: [],
  createdBy: null,
  createdAt: '2026-12-01T08:00:00Z',
  updatedAt: '2026-12-10T08:00:00Z',
  ...overrides,
}) as any;

test('buildProductionSeries splits target and actual into daily buckets', () => {
  const series = buildProductionSeries(
    [order({ quantity: 100, producedQty: 40, dueDate: '2026-12-17' })],
    [
      { quantity: 25, receivedDate: '2026-12-17', productionDate: null, createdAt: '' },
      { quantity: 10, receivedDate: '2026-12-16', productionDate: null, createdAt: '' },
    ] as any,
    'day',
    today,
    3,
  );
  assert.equal(series.length, 3);
  assert.deepEqual(series.map((row) => row.key), ['2026-12-15', '2026-12-16', '2026-12-17']);
  assert.equal(series[2].target, 60);
  assert.equal(series[2].actual, 25);
  assert.equal(series[1].actual, 10);
});

test('orderCompletionPercent prefers floor progress, then operations, then quantity', () => {
  const withOps = order({
    operations: [
      { status: 'COMPLETED' }, { status: 'IN_PROGRESS' }, { status: 'PENDING' }, { status: 'PENDING' },
    ],
  });
  assert.equal(orderCompletionPercent(withOps), 38); // (1 + 0.5) / 4
  assert.equal(orderCompletionPercent(withOps, { orderId: 'po_1', progressPercent: 77 } as any), 77);
  assert.equal(orderCompletionPercent(order({ operations: [], quantity: 200, producedQty: 50 })), 25);
});

test('buildOrderPipeline classifies planned/approved/ready/running/stopped/completed/late', () => {
  const stages = buildOrderPipeline([
    order({ id: 'a', status: 'PLANNED', approvalStatus: 'PENDING' }),
    order({ id: 'b', status: 'PLANNED', approvalStatus: 'APPROVED' }),
    order({ id: 'c', status: 'RELEASED' }),
    order({ id: 'd', status: 'IN_PROGRESS' }),
    order({ id: 'e', status: 'IN_PROGRESS' }),
    order({ id: 'f', status: 'COMPLETED' }),
    order({ id: 'g', status: 'IN_PROGRESS', dueDate: '2026-12-01' }),
  ], [{ productionOrderId: 'e', startedAt: '2026-12-17T07:00:00Z', endedAt: null } as any], today);
  const byKey = Object.fromEntries(stages.map((stage) => [stage.key, stage.count]));
  assert.equal(byKey.planned, 1);
  assert.equal(byKey.approved, 1);
  assert.equal(byKey.ready, 1);
  assert.equal(byKey.inProgress, 2);
  assert.equal(byKey.stopped, 1);
  assert.equal(byKey.completed, 1);
  assert.equal(byKey.late, 1);
});

test('analyzeOrderRisks explains reason, impact and suggested action', () => {
  const risks = analyzeOrderRisks({
    orders: [order({ id: 'late', dueDate: '2026-12-10', operations: [{ workCenterId: 'wc_1', status: 'PENDING' }] })],
    schedule: [{ orderId: 'late', workCenterId: 'wc_1', operationStatus: 'PENDING', estimatedFinishDate: '2026-12-22T10:00:00' } as any],
    shortages: [{ orderId: 'late', componentName: 'خامة', deficitQty: 12 } as any],
    capacity: [{ workCenterId: 'wc_1', name: 'خط 1', loadPercent: 135 } as any],
    maintenanceOverdue: [{ id: 'm1', workCenterId: 'wc_1' } as any],
    today,
  });
  assert.equal(risks.length, 1);
  const risk = risks[0];
  assert.equal(risk.severity, 'HIGH');
  assert.equal(risk.lateDays, 12); // max(actual 7 days late, predicted 5 days late)
  assert.ok(risk.reasons.some((reason) => reason.includes('متأخر')));
  assert.ok(risk.reasons.some((reason) => reason.includes('نقص')));
  assert.ok(risk.reasons.some((reason) => reason.includes('اختناق')));
  assert.ok(risk.reasons.some((reason) => reason.includes('صيانة')));
  assert.ok(risk.action.includes('طلب شراء'));
  assert.ok(risk.impact.includes('وحدة متبقية'));
});

test('analyzeOrderRisks ignores healthy completed orders', () => {
  const risks = analyzeOrderRisks({
    orders: [order({ status: 'COMPLETED', producedQty: 100 })],
    today,
  });
  assert.deepEqual(risks, []);
});

test('aggregateMaterialFlow totals reserved, issued, consumed and returned', () => {
  const flow = aggregateMaterialFlow([
    order({
      materials: [
        { productId: 'm1', productName: 'حديد', plannedQty: 10, consumedQty: 8, reservedQty: 2, returnedQty: 1, status: 'CONSUMED' },
        { productId: 'm1', productName: 'حديد', plannedQty: 5, consumedQty: 3, reservedQty: 0, returnedQty: 0, status: 'ISSUED' },
        { productId: 'm2', productName: 'طلاء', plannedQty: 2, consumedQty: 0, reservedQty: 2, returnedQty: 0, status: 'SHORTAGE' },
      ],
    }),
  ]);
  assert.equal(flow.totals.consumed, 11);
  assert.equal(flow.totals.returned, 1);
  assert.equal(flow.totals.issued, 12);
  assert.equal(flow.totals.reserved, 4);
  assert.equal(flow.totals.shortageLines, 1);
  assert.equal(flow.rows[0].orders, 2);
});

test('buildWipAging computes age and current location from the order', () => {
  const rows = buildWipAging(
    [{ orderId: 'po_1', orderNumber: 'PO-1', productName: 'منتج', quantity: 5, status: 'IN_PROGRESS', branchId: 'br_1', materialCost: 500, finishedProductCostPrice: 0 } as any],
    [order({ operations: [{ status: 'IN_PROGRESS', workCenterName: 'خط التجميع' }] })],
    today,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].ageDays, 16);
  assert.equal(rows[0].location, 'خط التجميع');
  assert.equal(rows[0].materialCost, 500);
});

test('buildBottleneckRows merges capacity plan with APS flags', () => {
  const rows = buildBottleneckRows(
    [{ workCenterId: 'wc_1', code: 'WC1', name: 'مركز 1', branchId: 'br', capacityPerDay: 480, activeOrders: 3, plannedMinutes: 600, actualMinutes: 500, downtimeMinutes: 0, loadPercent: 125 } as any],
    [{ workCenterId: 'wc_1', code: 'WC1', name: 'مركز 1', branchId: 'br', scheduledMinutes: 600, capacityMinutes: 480, utilizationPercent: 125, isBottleneck: true, maintenanceBlocks: 1, maintenanceMinutesBlocked: 60, nextMaintenanceDate: '2026-12-20' } as any],
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].loadPercent, 125);
  assert.equal(rows[0].utilizationPercent, 125);
  assert.equal(rows[0].isBottleneck, true);
  assert.equal(rows[0].maintenanceMinutesBlocked, 60);
});

test('buildPlanImpact links maintenance and open downtime to scheduled minutes', () => {
  const rows = buildPlanImpact({
    maintenanceOverdue: [{ id: 'm1', workCenterId: 'wc_1', equipmentName: 'خط 1', maintenanceType: 'PREVENTIVE', scheduledDate: '2026-12-10' } as any],
    openDowntime: [{ id: 'd1', workCenterId: 'wc_2', workCenterName: 'خط 2', minutes: 30, reason: 'عطل', downtimeType: 'BREAKDOWN', startedAt: '2026-12-17', endedAt: null } as any],
    schedule: [
      { workCenterId: 'wc_1', orderId: 'o1', plannedMinutes: 120, operationStatus: 'PENDING' } as any,
      { workCenterId: 'wc_1', orderId: 'o2', plannedMinutes: 60, operationStatus: 'PENDING' } as any,
    ],
  });
  assert.equal(rows.length, 2);
  const maintenance = rows.find((row) => row.source === 'صيانة')!;
  assert.equal(maintenance.affectedOrders, 2);
  assert.equal(maintenance.affectedMinutes, 180);
  assert.equal(maintenance.severity, 'HIGH');
});

test('buildDecisionLog merges operational decisions newest first', () => {
  const rows = buildDecisionLog({
    downtime: [{ id: 'd1', minutes: 30, reason: 'عطل كهرباء', downtimeType: 'BREAKDOWN', orderNumber: 'PO-1', startedAt: '2026-12-16T10:00:00Z', endedAt: '2026-12-16T10:30:00Z', createdAt: '' } as any],
    maintenance: [{ id: 'm1', equipmentName: 'خط 1', maintenanceType: 'CORRECTIVE', status: 'COMPLETED', cost: 100, completedDate: '2026-12-17', createdAt: '' } as any],
    qualityChecks: [{ id: 'q1', productionOrderId: 'po_1', result: 'FAIL', quantityInspected: 10, quantityRejected: 2, disposition: 'REWORK', dispositionQty: 2, dispositionAt: '2026-12-15', updatedAt: '', createdAt: '' } as any],
    orders: [order({})],
  });
  assert.equal(rows.length, 3);
  assert.equal(rows[0].kind, 'صيانة');
  assert.ok(rows.some((row) => row.kind === 'جودة' && row.action.includes('إعادة تشغيل')));
  assert.ok(rows.some((row) => row.kind === 'توقف' && row.status === 'مغلق'));
});

test('formatMinutes renders hours and minutes', () => {
  assert.equal(formatMinutes(45), '45 د');
  assert.equal(formatMinutes(125), '2س 5د');
  assert.equal(formatMinutes(null), '—');
});
