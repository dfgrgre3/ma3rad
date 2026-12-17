import type {
  ApsCapacityRow,
  DowntimeRecord,
  MaintenanceRecord,
  MaterialShortage,
  ProductionFloorRow,
  ProductionOrder,
  ProductionReceiptRow,
  ProductionScheduleRow,
  QualityCheck,
  WipOrder,
  WorkCenterLoad,
} from '../../../../../services/domains/manufacturing/ManufacturingService';
import { addLocalDays, localDateString } from '../../../../../utils/shared/date';

/** الأبعاد المتاحة لتحليل الإنتاج في لوحة مدير الإنتاج. */
export type PeriodGranularity = 'day' | 'week' | 'month';

export interface PeriodPoint {
  key: string;
  label: string;
  target: number;
  actual: number;
}

const parseDate = (value?: string | null): Date | null => {
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
};

const dayDiff = (later: Date, earlier: Date): number =>
  Math.round((later.getTime() - earlier.getTime()) / 86_400_000);

const shortLabel = (date: Date): string => `${date.getDate()}/${date.getMonth() + 1}`;

const startOfWeek = (date: Date): Date => {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const offset = (copy.getDay() + 6) % 7; // الاثنين بداية الأسبوع
  return addLocalDays(copy, -offset);
};

/**
 * مخطط الإنتاج اليومي/الأسبوعي/الشهري مع فصل المستهدف (الكمية المتبقية من
 * الأوامر المستحقة في الفترة) عن الفعلي (كميات الاستلام المسجلة في الفترة).
 */
export function buildProductionSeries(
  orders: ProductionOrder[],
  receipts: ProductionReceiptRow[],
  granularity: PeriodGranularity,
  today: Date = new Date(),
  periodCount?: number,
): PeriodPoint[] {
  const count = periodCount ?? (granularity === 'day' ? 14 : granularity === 'week' ? 8 : 6);
  const buckets: Array<{ start: Date; end: Date; key: string; label: string; target: number; actual: number }> = [];
  const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  if (granularity === 'day') {
    for (let i = count - 1; i >= 0; i -= 1) {
      const start = addLocalDays(todayOnly, -i);
      buckets.push({ start, end: start, key: localDateString(start), label: shortLabel(start), target: 0, actual: 0 });
    }
  } else if (granularity === 'week') {
    const currentWeek = startOfWeek(todayOnly);
    for (let i = count - 1; i >= 0; i -= 1) {
      const start = addLocalDays(currentWeek, -7 * i);
      const end = addLocalDays(start, 6);
      buckets.push({
        start, end,
        key: localDateString(start),
        label: `${shortLabel(start)}–${shortLabel(end)}`,
        target: 0,
        actual: 0,
      });
    }
  } else {
    for (let i = count - 1; i >= 0; i -= 1) {
      const start = new Date(todayOnly.getFullYear(), todayOnly.getMonth() - i, 1);
      const end = new Date(start.getFullYear(), start.getMonth() + 1, 0);
      buckets.push({
        start, end,
        key: `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, '0')}`,
        label: `${start.getMonth() + 1}/${start.getFullYear()}`,
        target: 0,
        actual: 0,
      });
    }
  }

  const bucketFor = (value?: string | null) => {
    const date = parseDate(value);
    if (!date) return null;
    return buckets.find((bucket) => date >= bucket.start && date <= bucket.end) ?? null;
  };

  for (const order of orders) {
    if (order.status === 'CANCELLED') continue;
    const bucket = bucketFor(order.dueDate);
    if (!bucket) continue;
    const remaining = Math.max(Number(order.quantity) - Number(order.producedQty || 0), 0);
    bucket.target += remaining;
  }

  for (const receipt of receipts) {
    const bucket = bucketFor(receipt.receivedDate || receipt.productionDate || receipt.createdAt);
    if (!bucket) continue;
    bucket.actual += Number(receipt.quantity) || 0;
  }

  return buckets.map((bucket) => ({
    key: bucket.key,
    label: bucket.label,
    target: Math.round(bucket.target * 100) / 100,
    actual: Math.round(bucket.actual * 100) / 100,
  }));
}

// ── أوامر الإنتاج ───────────────────────────────────────────────────────────

export type PipelineKey = 'planned' | 'approved' | 'ready' | 'inProgress' | 'stopped' | 'completed' | 'late';

export interface PipelineStage {
  key: PipelineKey;
  label: string;
  count: number;
  tone: string;
}

const hasOpenDowntime = (orderId: string, downtime: DowntimeRecord[]): DowntimeRecord | undefined =>
  downtime.find((row) => row.productionOrderId === orderId && row.startedAt && !row.endedAt);

export function buildOrderPipeline(
  orders: ProductionOrder[],
  downtime: DowntimeRecord[] = [],
  today: Date = new Date(),
): PipelineStage[] {
  const active = orders.filter((order) => order.status !== 'CANCELLED');
  const todayKey = localDateString(today);
  const stopped = active.filter((order) => order.status === 'IN_PROGRESS' && hasOpenDowntime(order.id, downtime));
  const stoppedIds = new Set(stopped.map((order) => order.id));
  const late = active.filter(
    (order) => order.dueDate && order.dueDate < todayKey && !['COMPLETED', 'CANCELLED'].includes(order.status),
  );
  return [
    { key: 'planned', label: 'مخطط', count: active.filter((o) => o.status === 'PLANNED' && o.approvalStatus !== 'APPROVED').length, tone: 'text-ink-secondary' },
    { key: 'approved', label: 'معتمد', count: active.filter((o) => o.status === 'PLANNED' && o.approvalStatus === 'APPROVED').length, tone: 'text-primary' },
    { key: 'ready', label: 'جاهز للتنفيذ', count: active.filter((o) => o.status === 'RELEASED').length, tone: 'text-accent' },
    { key: 'inProgress', label: 'قيد التنفيذ', count: active.filter((o) => o.status === 'IN_PROGRESS' && !stoppedIds.has(o.id)).length, tone: 'text-warning' },
    { key: 'stopped', label: 'متوقف', count: stopped.length, tone: 'text-danger' },
    { key: 'completed', label: 'مكتمل', count: active.filter((o) => o.status === 'COMPLETED').length, tone: 'text-success' },
    { key: 'late', label: 'متأخر', count: late.length, tone: 'text-danger' },
  ];
}

/** نسبة إنجاز الأمر: من لوحة الأرضية إن توفرت، وإلا من العمليات أو الكمية المنتجة. */
export function orderCompletionPercent(order: ProductionOrder, floorRow?: ProductionFloorRow): number {
  if (floorRow && Number.isFinite(floorRow.progressPercent)) {
    return Math.max(0, Math.min(100, Math.round(floorRow.progressPercent)));
  }
  const ops = order.operations || [];
  if (ops.length > 0) {
    const done = ops.filter((op) => op.status === 'COMPLETED' || op.status === 'SKIPPED').length;
    const running = ops.filter((op) => op.status === 'IN_PROGRESS').length * 0.5;
    return Math.max(0, Math.min(100, Math.round(((done + running) / ops.length) * 100)));
  }
  const quantity = Number(order.quantity) || 0;
  return quantity > 0 ? Math.max(0, Math.min(100, Math.round(((Number(order.producedQty) || 0) / quantity) * 100))) : 0;
}

// ── شاشة التوقعات ──────────────────────────────────────────────────────────

export type RiskSeverity = 'HIGH' | 'MEDIUM' | 'LOW';

export interface OrderRisk {
  orderId: string;
  orderNumber: string;
  productName: string;
  priority: string;
  status: string;
  dueDate: string | null;
  severity: RiskSeverity;
  lateDays: number;
  progressPercent: number;
  remainingQty: number;
  reasons: string[];
  impact: string;
  action: string;
}

/**
 * توقّع الأوامر المعرضة للتأخير قبل وقوعه: يجمع أثر الجدولة التقديرية،
 * نقص المواد، اختناق السعة، الصيانة المتأخرة والتوقف المفتوح في تشخيص واحد
 * مع سبب وتأثير وإجراء مقترح لكل أمر.
 */
export function analyzeOrderRisks(input: {
  orders: ProductionOrder[];
  schedule?: ProductionScheduleRow[];
  shortages?: MaterialShortage[];
  capacity?: WorkCenterLoad[];
  aps?: ApsCapacityRow[];
  maintenanceOverdue?: MaintenanceRecord[];
  downtime?: DowntimeRecord[];
  floor?: ProductionFloorRow[];
  today?: Date;
}): OrderRisk[] {
  const {
    orders, schedule = [], shortages = [], capacity = [], aps = [],
    maintenanceOverdue = [], downtime = [], floor = [], today = new Date(),
  } = input;
  const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const floorByOrder = new Map(floor.map((row) => [row.orderId, row]));
  const overloaded = new Map(capacity.filter((row) => (row.loadPercent ?? 0) > 100).map((row) => [row.workCenterId, row.loadPercent ?? 0]));
  for (const row of aps) if (row.isBottleneck) overloaded.set(row.workCenterId, row.utilizationPercent ?? 100);
  const maintenanceCenters = new Set(maintenanceOverdue.map((row) => row.workCenterId).filter(Boolean) as string[]);
  const shortagesByOrder = new Map<string, MaterialShortage[]>();
  for (const row of shortages) {
    const list = shortagesByOrder.get(row.orderId) ?? [];
    list.push(row);
    shortagesByOrder.set(row.orderId, list);
  }

  const risks: OrderRisk[] = [];
  for (const order of orders) {
    if (['COMPLETED', 'CANCELLED'].includes(order.status)) continue;
    const reasons: string[] = [];
    let lateDays = 0;
    let severity: RiskSeverity = 'LOW';

    const due = parseDate(order.dueDate);
    if (due && due < todayOnly) {
      lateDays = dayDiff(todayOnly, due);
      reasons.push(`متأخر فعلاً ${lateDays} يوم عن تاريخ الاستحقاق`);
      severity = 'HIGH';
    }

    const rows = schedule.filter((row) => row.orderId === order.id && row.operationStatus !== 'COMPLETED');
    const estimatedFinish = rows
      .map((row) => parseDate(row.estimatedFinishDate))
      .filter((date): date is Date => date != null)
      .sort((a, b) => b.getTime() - a.getTime())[0];
    if (due && estimatedFinish) {
      const predictedLate = dayDiff(estimatedFinish, due);
      if (predictedLate > 0) {
        lateDays = Math.max(lateDays, predictedLate);
        reasons.push(`الجدولة الحالية تنتهي بعد الاستحقاق بـ ${predictedLate} يوم`);
        severity = predictedLate >= 3 ? 'HIGH' : severity === 'HIGH' ? 'HIGH' : 'MEDIUM';
      }
    }

    const orderShortages = shortagesByOrder.get(order.id) ?? [];
    if (orderShortages.length > 0) {
      const deficit = orderShortages.reduce((sum, row) => sum + (Number(row.deficitQty) || 0), 0);
      reasons.push(`نقص ${orderShortages.length} مكوّن (عجز ${deficit.toLocaleString()})`);
      severity = 'HIGH';
    }

    const centerIds = new Set<string>();
    order.operations?.forEach((op) => centerIds.add(op.workCenterId));
    rows.forEach((row) => centerIds.add(row.workCenterId));
    const bottleneckCenters = [...centerIds].filter((id) => overloaded.has(id));
    if (bottleneckCenters.length > 0) {
      const names = bottleneckCenters
        .map((id) => capacity.find((row) => row.workCenterId === id)?.name
          ?? aps.find((row) => row.workCenterId === id)?.name
          ?? id)
        .slice(0, 2);
      reasons.push(`اختناق سعة في ${names.join('، ')}`);
      if (severity !== 'HIGH') severity = 'MEDIUM';
    }

    const maintenanceHits = [...centerIds].filter((id) => maintenanceCenters.has(id));
    if (maintenanceHits.length > 0) {
      reasons.push(`صيانة متأخرة على ${maintenanceHits.length} مركز مستخدم`);
      if (severity === 'LOW') severity = 'MEDIUM';
    }

    const openStop = hasOpenDowntime(order.id, downtime);
    if (openStop) {
      reasons.push(`توقف مفتوح: ${openStop.reason || openStop.downtimeType}`);
      severity = 'HIGH';
    }

    if (reasons.length === 0) continue;

    const progress = orderCompletionPercent(order, floorByOrder.get(order.id));
    const remaining = Math.max((Number(order.quantity) || 0) - (Number(order.producedQty) || 0), 0);
    const impactParts = [
      `${remaining.toLocaleString()} وحدة متبقية`,
      lateDays > 0 ? `تأخير ${lateDays} يوم` : 'خطر تأخير قبل الاستحقاق',
    ];
    if (order.salesOrderNumber) impactParts.push(`أوامر بيع مرتبطة: ${order.salesOrderNumber}`);
    if (progress >= 80) impactParts.push(`المرحلة النهائية (${progress}%)`);

    const action = orderShortages.length > 0
      ? 'تحويل العجز إلى طلب شراء عاجل أو استخدام بديل معتمد، ومراجعة أولوية الأمر.'
      : bottleneckCenters.length > 0
        ? 'نقل العمليات المتبقية إلى مركز بديل أقل حملًا أو إضافة وردية، ثم إعادة جدولة الأمر.'
        : maintenanceHits.length > 0
          ? 'جدولة الصيانة المتأخرة فورًا أو تأجيل العمليات التي تحتاج نفس المركز.'
          : openStop
            ? 'معالجة سبب التوقف وإعادة تشغيل العملية، ثم تحديث تاريخ الاستحقاق إن لزم.'
            : 'مراجعة تاريخ الاستحقاق مع الإنتاج أو إعادة ترتيب الأولوية.';

    risks.push({
      orderId: order.id,
      orderNumber: order.orderNumber,
      productName: order.productName ?? '—',
      priority: order.priority,
      status: order.status,
      dueDate: order.dueDate,
      severity,
      lateDays,
      progressPercent: progress,
      remainingQty: remaining,
      reasons,
      impact: impactParts.join(' • '),
      action,
    });
  }
  const weight: Record<RiskSeverity, number> = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  return risks.sort((a, b) => weight[b.severity] - weight[a.severity] || b.lateDays - a.lateDays);
}

// ── المواد ────────────────────────────────────────────────────────────────

export interface MaterialFlowTotals {
  reserved: number;
  issued: number;
  consumed: number;
  returned: number;
  planned: number;
  shortageLines: number;
}

export interface MaterialFlowRow extends MaterialFlowTotals {
  productId: string;
  productName: string;
  orders: number;
}

/**
 * تدفق الخامات: المحجوز، المصروف، المستهلك والمرتجع.
 * "المصروف" = ما خرج من المخزن فعلاً (المستهلك + المرتجع).
 */
export function aggregateMaterialFlow(orders: ProductionOrder[]): { totals: MaterialFlowTotals; rows: MaterialFlowRow[] } {
  const map = new Map<string, MaterialFlowRow>();
  for (const order of orders) {
    if (order.status === 'CANCELLED') continue;
    for (const material of order.materials || []) {
      const key = material.productId;
      const row = map.get(key) ?? {
        productId: key,
        productName: material.productName || key,
        orders: 0,
        planned: 0, reserved: 0, issued: 0, consumed: 0, returned: 0, shortageLines: 0,
      };
      const consumed = Number(material.consumedQty) || 0;
      const returned = Number(material.returnedQty) || 0;
      row.orders += 1;
      row.planned += Number(material.plannedQty) || 0;
      row.reserved += Number(material.reservedQty) || 0;
      row.consumed += consumed;
      row.returned += returned;
      row.issued += consumed + returned;
      if (material.status === 'SHORTAGE') row.shortageLines += 1;
      map.set(key, row);
    }
  }
  const rows = [...map.values()].sort((a, b) => b.consumed - a.consumed);
  const totals = rows.reduce<MaterialFlowTotals>((acc, row) => ({
    planned: acc.planned + row.planned,
    reserved: acc.reserved + row.reserved,
    issued: acc.issued + row.issued,
    consumed: acc.consumed + row.consumed,
    returned: acc.returned + row.returned,
    shortageLines: acc.shortageLines + row.shortageLines,
  }), { planned: 0, reserved: 0, issued: 0, consumed: 0, returned: 0, shortageLines: 0 });
  return { totals, rows };
}

// ── تحت التصنيع WIP ───────────────────────────────────────────────────────

export interface WipAgingRow {
  orderId: string;
  orderNumber: string;
  productName: string;
  quantity: number;
  materialCost: number;
  ageDays: number;
  location: string;
  branchName: string;
  status: string;
}

/** قيمة WIP وعمره وموقعه الحالي (المركز الجاري أو المخزن/الفرع). */
export function buildWipAging(
  wipOrders: WipOrder[],
  orders: ProductionOrder[],
  today: Date = new Date(),
): WipAgingRow[] {
  const byId = new Map(orders.map((order) => [order.id, order]));
  return wipOrders
    .map((wip) => {
      const order = byId.get(wip.orderId);
      const reference = order?.startDate || order?.createdAt;
      const start = parseDate(reference);
      const ageDays = start ? Math.max(0, dayDiff(today, start)) : 0;
      const currentOp = order?.operations?.find((op) => op.status === 'IN_PROGRESS')
        ?? order?.operations?.find((op) => op.status === 'PENDING');
      const location = currentOp?.workCenterName
        || order?.warehouseName
        || order?.branchName
        || wip.branchId
        || '—';
      return {
        orderId: wip.orderId,
        orderNumber: wip.orderNumber,
        productName: wip.productName,
        quantity: Number(wip.quantity) || 0,
        materialCost: Number(wip.materialCost) || 0,
        ageDays,
        location,
        branchName: order?.branchName || wip.branchId,
        status: wip.status,
      };
    })
    .sort((a, b) => b.ageDays - a.ageDays);
}

// ── الاختناقات ────────────────────────────────────────────────────────────

export interface BottleneckRow {
  workCenterId: string;
  code: string;
  name: string;
  loadPercent: number | null;
  utilizationPercent: number | null;
  activeOrders: number;
  plannedMinutes: number;
  capacityMinutes: number | null;
  isBottleneck: boolean;
  maintenanceMinutesBlocked: number;
  nextMaintenanceDate: string | null;
}

/** دمج حمل مراكز العمل (costing) مع تقرير السعة APS لاستخراج الاختناقات. */
export function buildBottleneckRows(capacity: WorkCenterLoad[], aps: ApsCapacityRow[] = []): BottleneckRow[] {
  const map = new Map<string, BottleneckRow>();
  for (const row of capacity) {
    map.set(row.workCenterId, {
      workCenterId: row.workCenterId,
      code: row.code,
      name: row.name,
      loadPercent: row.loadPercent,
      utilizationPercent: null,
      activeOrders: row.activeOrders,
      plannedMinutes: row.plannedMinutes,
      capacityMinutes: null,
      isBottleneck: (row.loadPercent ?? 0) > 100,
      maintenanceMinutesBlocked: 0,
      nextMaintenanceDate: null,
    });
  }
  for (const row of aps) {
    const current = map.get(row.workCenterId);
    if (current) {
      current.utilizationPercent = row.utilizationPercent;
      current.capacityMinutes = row.capacityMinutes;
      current.isBottleneck = current.isBottleneck || row.isBottleneck;
      current.maintenanceMinutesBlocked = row.maintenanceMinutesBlocked;
      current.nextMaintenanceDate = row.nextMaintenanceDate;
    } else {
      map.set(row.workCenterId, {
        workCenterId: row.workCenterId,
        code: row.code,
        name: row.name,
        loadPercent: null,
        utilizationPercent: row.utilizationPercent,
        activeOrders: 0,
        plannedMinutes: row.scheduledMinutes,
        capacityMinutes: row.capacityMinutes,
        isBottleneck: row.isBottleneck,
        maintenanceMinutesBlocked: row.maintenanceMinutesBlocked,
        nextMaintenanceDate: row.nextMaintenanceDate,
      });
    }
  }
  return [...map.values()].sort(
    (a, b) => Math.max(b.loadPercent ?? 0, b.utilizationPercent ?? 0) - Math.max(a.loadPercent ?? 0, a.utilizationPercent ?? 0),
  );
}

// ── سجل القرارات والإجراءات ───────────────────────────────────────────────

export interface DecisionLogRow {
  id: string;
  date: string;
  kind: string;
  reference: string;
  detail: string;
  action: string;
  status: string;
  tone: 'danger' | 'warning' | 'success' | 'muted';
}

const DISPOSITION_LABEL: Record<string, string> = {
  NONE: 'بانتظار القرار',
  ACCEPT: 'قبول',
  SCRAP: 'هالك',
  REWORK: 'إعادة تشغيل',
  RETURN: 'إرجاع',
};

/** سجل موحّد للقرارات والإجراءات التشغيلية من التوقفات والصيانة والجودة والاعتمادات. */
export function buildDecisionLog(input: {
  downtime?: DowntimeRecord[];
  maintenance?: MaintenanceRecord[];
  qualityChecks?: QualityCheck[];
  orders?: ProductionOrder[];
  limit?: number;
}): DecisionLogRow[] {
  const { downtime = [], maintenance = [], qualityChecks = [], orders = [], limit = 20 } = input;
  const orderNumbers = new Map(orders.map((order) => [order.id, order.orderNumber]));
  const rows: DecisionLogRow[] = [];

  for (const row of downtime) {
    rows.push({
      id: `dt-${row.id}`,
      date: row.startedAt || row.createdAt,
      kind: 'توقف',
      reference: row.orderNumber || row.workCenterName || '—',
      detail: `${Math.round(row.minutes)} دقيقة • ${row.reason || row.downtimeType}`,
      action: row.endedAt ? 'تم إنهاء التوقف' : 'إجراء مطلوب: معالجة التوقف',
      status: row.endedAt ? 'مغلق' : 'مفتوح',
      tone: row.endedAt ? 'muted' : 'danger',
    });
  }

  for (const row of maintenance) {
    rows.push({
      id: `mt-${row.id}`,
      date: row.completedDate || row.scheduledDate || row.createdAt,
      kind: 'صيانة',
      reference: row.equipmentName,
      detail: row.notes || `${row.maintenanceType} • تكلفة ${row.cost.toLocaleString()}`,
      action: row.status === 'COMPLETED' ? 'أُنجزت الصيانة' : row.status === 'IN_PROGRESS' ? 'جارية' : 'مجدولة',
      status: row.status,
      tone: row.status === 'COMPLETED' ? 'success' : row.status === 'CANCELLED' ? 'muted' : 'warning',
    });
  }

  for (const row of qualityChecks) {
    if (row.result === 'PENDING' && row.disposition === 'NONE') continue;
    rows.push({
      id: `qc-${row.id}`,
      date: row.dispositionAt || row.updatedAt || row.createdAt,
      kind: 'جودة',
      reference: orderNumbers.get(row.productionOrderId) || row.productionOrderId,
      detail: `${row.result} • فُحص ${row.quantityInspected} / مرفوض ${row.quantityRejected}`,
      action: `القرار: ${DISPOSITION_LABEL[row.disposition] || row.disposition}${row.dispositionQty ? ` (${row.dispositionQty})` : ''}`,
      status: row.disposition === 'NONE' ? 'معلق' : 'معتمد',
      tone: row.result === 'FAIL' ? 'danger' : row.disposition === 'REWORK' ? 'warning' : 'success',
    });
  }

  for (const order of orders) {
    if (order.approvalStatus === 'REJECTED') {
      rows.push({
        id: `po-${order.id}`,
        date: order.updatedAt || order.createdAt,
        kind: 'اعتماد أمر',
        reference: order.orderNumber,
        detail: order.rejectionReason || 'أمر إنتاج مرفوض',
        action: 'إعادة تقديم للاعتماد بعد المعالجة',
        status: 'مرفوض',
        tone: 'danger',
      });
    }
  }

  return rows.sort((a, b) => (b.date || '').localeCompare(a.date || '')).slice(0, limit);
}

// ── الصيانة والتوقف وأثرها على الخطة ──────────────────────────────────────

export interface PlanImpactRow {
  id: string;
  source: 'صيانة' | 'توقف';
  reference: string;
  workCenterId: string | null;
  workCenterName: string;
  detail: string;
  affectedOrders: number;
  affectedMinutes: number;
  severity: 'HIGH' | 'MEDIUM' | 'LOW';
}

/** يربط تنبيهات الصيانة والتوقفات المفتوحة بالعمليات المجدولة على نفس المركز. */
export function buildPlanImpact(input: {
  maintenanceOverdue?: MaintenanceRecord[];
  openDowntime?: DowntimeRecord[];
  schedule?: ProductionScheduleRow[];
}): PlanImpactRow[] {
  const { maintenanceOverdue = [], openDowntime = [], schedule = [] } = input;
  const impactFor = (workCenterId: string | null) => {
    if (!workCenterId) return { orders: 0, minutes: 0 };
    const rows = schedule.filter((row) => row.workCenterId === workCenterId && row.operationStatus !== 'COMPLETED');
    return {
      orders: new Set(rows.map((row) => row.orderId)).size,
      minutes: rows.reduce((sum, row) => sum + (Number(row.plannedMinutes) || 0), 0),
    };
  };
  const rows: PlanImpactRow[] = [];
  for (const row of maintenanceOverdue) {
    const impact = impactFor(row.workCenterId);
    rows.push({
      id: `mt-${row.id}`,
      source: 'صيانة',
      reference: row.equipmentName,
      workCenterId: row.workCenterId,
      workCenterName: row.equipmentName,
      detail: `${row.maintenanceType} • استحقاق ${row.scheduledDate || 'غير محدد'}`,
      affectedOrders: impact.orders,
      affectedMinutes: impact.minutes,
      severity: impact.orders > 0 ? 'HIGH' : 'MEDIUM',
    });
  }
  for (const row of openDowntime) {
    const impact = impactFor(row.workCenterId);
    rows.push({
      id: `dt-${row.id}`,
      source: 'توقف',
      reference: row.orderNumber || row.workCenterName || '—',
      workCenterId: row.workCenterId,
      workCenterName: row.workCenterName || '—',
      detail: `${row.reason || row.downtimeType} • ${Math.round(row.minutes)} دقيقة`,
      affectedOrders: impact.orders,
      affectedMinutes: impact.minutes,
      severity: 'HIGH',
    });
  }
  const weight = { HIGH: 3, MEDIUM: 2, LOW: 1 };
  return rows.sort((a, b) => weight[b.severity] - weight[a.severity] || b.affectedMinutes - a.affectedMinutes);
}

// ── أدوات عرض ─────────────────────────────────────────────────────────────

export function formatMinutes(minutes: number | null | undefined): string {
  if (minutes == null) return '—';
  const rounded = Math.round(minutes);
  if (rounded < 60) return `${rounded} د`;
  return `${Math.floor(rounded / 60)}س ${rounded % 60}د`;
}

export function formatPercent(value: number | null | undefined): string {
  return value == null ? '—' : `${Math.round(value * 10) / 10}%`;
}
