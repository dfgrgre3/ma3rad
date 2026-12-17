export type BomStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type BomApprovalStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type ProductionOrderStatus = 'PLANNED' | 'RELEASED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type ProductionPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type ProductionMaterialStatus = 'PENDING' | 'ISSUED' | 'CONSUMED' | 'SHORTAGE';
export type ProductionOperationStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED';

export type WorkCenterType = 'MACHINE' | 'ASSEMBLY' | 'PACKAGING' | 'QUALITY' | 'UTILITY' | 'MANUAL';

export interface WorkCenter {
  id: string;
  code: string;
  name: string;
  description: string | null;
  costPerHour: number;
  overheadPerHour: number;
  capacityPerDay: number;
  branchId: string;
  siteId?: string | null;
  departmentId?: string | null;
  productionLineId?: string | null;
  productionLineName?: string | null;
  /** Machine controller reference used by the telemetry gateway (work_centers.controller_ref). */
  controllerRef?: string | null;
  centerType?: WorkCenterType;
  functionName?: string | null;
  operatingHoursPerDay?: number | null;
  shiftsCount?: number;
  theoreticalCapacity?: number | null;
  actualCapacity?: number | null;
  standardRate?: number | null;
  standardRateUnit?: string | null;
  requiredOperators?: number;
  skillsRequired?: string | null;
  certificationsRequired?: string | null;
  setupCost?: number;
  efficiencyRate?: number | null;
  alternativeWorkCenterId?: string | null;
  alternativeWorkCenterName?: string | null;
  toolsRequired?: string | null;
  usageConstraints?: string | null;
  lastCapacityReviewAt?: string | null;
  /** Live capacity figures (computed from open production operations). */
  reservedMinutes?: number;
  availableMinutes?: number;
  utilizationPercent?: number;
  isBottleneck?: boolean;
  isActive: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionLine {
  id: string;
  branchId: string;
  branchName?: string | null;
  code: string;
  name: string;
  description: string | null;
  isActive: number;
  workCentersCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface BomItem {
  id: string;
  bomId: string;
  componentProductId: string;
  componentName?: string;
  quantity: number;
  unit: string;
  /** Preparation loss percentage; inflates required quantity and line cost. */
  wastePercent?: number;
  /** Alternative material used when this component is unavailable. */
  substituteProductId?: string | null;
  substituteName?: string | null;
  /** Explicit phantom flag (1 = explode through, 0 = produced sub-assembly). Absent = phantom. */
  isPhantom?: number | boolean | null;
  /** COMPONENT (consumed), BYPRODUCT / COPRODUCT (produced alongside) or SHARED (common material). */
  itemType?: 'COMPONENT' | 'BYPRODUCT' | 'COPRODUCT' | 'SHARED';
  isShared?: boolean;
  sequence?: number | null;
  /** Multiplier from the BOM unit to the component base unit (informational). */
  conversionFactor?: number | null;
  standardCost?: number | null;
  notes: string | null;
  createdAt: string;
}

export interface BillOfMaterials {
  id: string;
  productId: string;
  productName?: string;
  /** Branch this BOM applies to; NULL means the recipe is shared by every branch. */
  branchId?: string | null;
  /** Factory/site this recipe variant belongs to (NULL = shared). */
  siteId?: string | null;
  bomType?: string;
  standardMaterialCost?: number | null;
  lastCostedAt?: string | null;
  engineeringApprovedBy?: string | null;
  engineeringApprovedAt?: string | null;
  qualityApprovedBy?: string | null;
  qualityApprovedAt?: string | null;
  productionApprovedBy?: string | null;
  productionApprovedAt?: string | null;
  name: string;
  version: string;
  status: BomStatus;
  notes: string | null;
  /** Effective validity window of this recipe version (ISO date strings). */
  validFrom?: string | null;
  validTo?: string | null;
  manufacturingRouteId?: string | null;
  approvalStatus?: BomApprovalStatus;
  submittedBy?: string | null;
  submittedAt?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  items: BomItem[];
  operations?: BomOperation[];
  estimatedCost?: number;
  /** When true, produced output is held in QC quarantine until a FINAL inspection accepts it. */
  requiresFinalQc?: boolean;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Input for one routing operation on a BOM (setup + run time per finished unit). */
export interface BomOperationInput {
  workCenterId: string;
  /** Process/step name e.g. «تشغيل الماكينة الأولى». */
  operationName?: string;
  /** Run time in minutes per finished unit. */
  minutesPerUnit: number;
  /** One-time setup time in minutes per production order/batch. */
  setupMinutes?: number;
  /** Number of operators required. */
  laborCount?: number;
  skillRequired?: string;
  tools?: string;
  safetyInstructions?: string;
  qcPoints?: string;
  instructions?: string;
  /** Machine / equipment group assigned to this step (a work_centers id). */
  machineId?: string;
}

/** Routing template line stored on a BOM (minutes per finished unit). */
export interface BomOperation {
  id: string;
  bomId: string;
  workCenterId: string;
  workCenterName?: string;
  sequence: number;
  minutesPerUnit: number;
  operationName?: string | null;
  setupMinutes?: number;
  laborCount?: number;
  skillRequired?: string | null;
  tools?: string | null;
  safetyInstructions?: string | null;
  qcPoints?: string | null;
  instructions?: string | null;
  machineId?: string | null;
  machineName?: string | null;
  routingApproved?: boolean;
  createdAt: string;
}

export type ManufacturingRouteStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';

export interface ManufacturingRoute {
  id: string;
  familyId: string;
  code: string;
  name: string;
  version: string;
  status: ManufacturingRouteStatus;
  notes: string | null;
  operationsCount: number;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ManufacturingRouteOperation extends Omit<BomOperation, 'bomId'> {
  routeId: string;
}

export interface CreateManufacturingRouteDTO {
  code: string;
  name: string;
  notes?: string;
}

export interface ProductionOrderMaterial {
  id: string;
  orderId: string;
  productId: string;
  productName?: string;
  plannedQty: number;
  consumedQty: number;
  reservedQty: number;
  /** Quantity issued to the line but later returned unused to the warehouse. */
  returnedQty?: number;
  status: ProductionMaterialStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionOrderOperation {
  id: string;
  orderId: string;
  workCenterId: string;
  workCenterName?: string;
  sequence: number;
  /** Operation name copied from a BOM template or standalone route. */
  operationName?: string | null;
  /** Mandatory QC points declared on a routing operation. */
  qcPoints?: string | null;
  manufacturingRouteOperationId?: string | null;
  /** bom_operations row this operation was generated from. */
  bomOperationId?: string | null;
  plannedMinutes: number;
  actualMinutes: number;
  status: ProductionOperationStatus;
  operatorId: string | null;
  operatorName?: string | null;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionOrder {
  id: string;
  orderNumber: string;
  productId: string;
  productName?: string;
  bomId: string;
  bomName?: string;
  quantity: number;
  status: ProductionOrderStatus;
  priority: ProductionPriority;
  startDate: string | null;
  dueDate: string | null;
  completedAt: string | null;
  producedQty: number;
  branchId: string;
  branchName?: string | null;
  companyId?: string | null;
  siteId?: string | null;
  operationShiftId?: string | null;
  projectId?: string | null;
  costCenterId?: string | null;
  warehouseId: string | null;
  warehouseName?: string | null;
  salesOrderId: string | null;
  salesOrderNumber?: string | null;
  orderItemId: string | null;
  customerId: string | null;
  customerName?: string | null;
  notes: string | null;
  approvalStatus: 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  /** Set when this order was created to re-produce rejected output of another order. */
  reworkOfOrderId?: string | null;
  /** Quality check whose REWORK disposition spawned this order. */
  sourceQualityCheckId?: string | null;
  materials: ProductionOrderMaterial[];
  operations: ProductionOrderOperation[];
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProductionOrderCost {
  orderId: string;
  orderNumber: string;
  productId: string;
  productName: string;
  quantity: number;
  status: ProductionOrderStatus;
  materialCost: number;
  laborCost: number;
  /** Direct labor share of laborCost (work-center cost_per_hour only). */
  directLaborCost?: number;
  /** Indirect industrial overhead share (work-center overhead_per_hour). */
  overheadCost?: number;
  /** Metered utility energy cost allocated by operation run minutes. */
  energyCost?: number;
  /** تكلفة عقود التشغيل الخارجي (خدمات مقاولي الباطن) المستلمة أو المغلقة — تكلفة فعلية. */
  subcontractCost: number;
  totalCost: number;
  costPerUnit: number;
  /** Planned standard cost: planned material qty × cost price + planned minutes × rates. */
  standardCost?: number;
  /** totalCost − standardCost (positive = over standard). */
  costVariance?: number;
  variancePercent?: number | null;
  currency?: string;
}

export interface ProductionCostReport {
  orders: ProductionOrderCost[];
  totalMaterialCost: number;
  totalLaborCost: number;
  totalCost: number;
  totalQuantity: number;
  /** Completed maintenance spend in scope (equipment upkeep, not per-order). */
  maintenanceCost: number;
  maintenanceByWorkCenter: Array<{ workCenterId: string | null; workCenterName: string; cost: number }>;
}

export interface CostingUtilityBreakdown {
  utilityType: string; cost: number; consumption: number; unitOfMeasure: string | null; meterCount: number;
}
export interface CostingSummary {
  materialCost: number; directLaborCost: number; machineCost: number; overheadCost: number; energyCost: number;
  maintenanceCost: number; scrapCost: number; reworkCost: number; subcontractCost: number; totalCost: number;
  utilities: CostingUtilityBreakdown[];
}
export interface CostDistributionRow {
  scope: 'SITE' | 'LINE' | 'PRODUCT' | 'SHIFT' | 'COST_CENTER';
  id: string | null; name: string;
  materialCost: number; laborCost: number; machineCost: number; overheadCost: number; energyCost: number;
  maintenanceCost: number; scrapCost: number; reworkCost: number; subcontractCost: number; totalCost: number;
  quantity: number; unitCost: number; orders: number;
}
export interface WipAgingRow {
  orderId: string; orderNumber: string; productName: string; status: string;
  enteredAt: string; ageDays: number; bucket: '0-7' | '8-30' | '31-60' | '61-90' | '90+';
  materialCost: number; laborCost: number; overheadCost: number; totalCost: number;
}
export interface ProductProfitabilityRow {
  productId: string; productName: string; quantity: number; productionCost: number; unitCost: number;
  sellingPrice: number; revenue: number; grossMargin: number; marginPercent: number | null;
}
export interface CostSimulationInput {
  productId: string; bomId?: string; quantity?: number;
  materialPriceDeltaPercent?: number; runTimeDeltaPercent?: number; energyCostDeltaPercent?: number;
  laborRateDeltaPercent?: number; overheadDeltaPercent?: number;
}
export interface CostSimulationComponents {
  materialCost: number; laborCost: number; machineCost: number; overheadCost: number; energyCost: number;
  totalCost: number; unitCost: number;
}
export interface CostSimulationResult {
  productId: string; productName: string; bomId: string | null; quantity: number;
  base: CostSimulationComponents; simulated: CostSimulationComponents;
  totalDelta: number; unitCostDelta: number; sellingPrice: number;
  baseMargin: number; simulatedMargin: number; marginDelta: number; baseMarginPercent: number | null; simulatedMarginPercent: number | null;
}
export interface PeriodCostAdjustment {
  from: string; to: string;
  standardCost: number; actualCost: number; variance: number;
  scrapCost: number; reworkCost: number; maintenanceCost: number; energyCost: number;
  adjustmentAmount: number; orders: number;
}

export interface ProductionScheduleRow {
  operationId: string;
  orderId: string;
  orderNumber: string;
  productName?: string;
  quantity: number;
  orderStatus: ProductionOrderStatus;
  priority: ProductionPriority;
  startDate?: string | null;
  dueDate: string | null;
  salesOrderNumber?: string | null;
  workCenterId: string;
  workCenterCode?: string;
  workCenterName?: string;
  sequence: number;
  plannedMinutes: number;
  actualMinutes: number;
  operationStatus: string;
  /** Assigned operator (production_order_operations.operator_id), if any. */
  operatorId?: string | null;
  operatorName?: string | null;
  queuePosition: number;
  cumulativeMinutesBefore: number;
  startOffsetMinutes: number;
  finishOffsetMinutes: number;
  estimatedStartDate: string;
  estimatedFinishDate: string;
  /** APS mode only: alternative work centers ranked by lowest queued load. */
  apsAlternatives?: ApsAlternativeCenter[];
  /** APS mode only: maintenance minutes subtracted from this center's capacity
   *  on the operation's scheduled dates (informational). */
  apsMaintenanceBlockedMinutes?: number;
}

/** One utility type's metered consumption on a work center (or facility-wide). */
export interface EnergyTypeConsumption {
  utilityType: string;
  unitOfMeasure: string;
  meterCount: number;
  consumption: number;
  cost: number;
}

/** Energy consumption & cost attributed to one work center in a period. */
export interface EnergyWorkCenterRow {
  workCenterId: string;
  code: string;
  name: string;
  branchId: string | null;
  byType: EnergyTypeConsumption[];
  meterCount: number;
  totalConsumption: number;
  totalCost: number;
  /** Completed operation minutes on this center in the period. */
  runMinutes: number;
  /** totalCost ÷ runMinutes — the rate used for order/product allocation. */
  costPerRunMinute: number | null;
}

export interface EnergyConsumptionReport {
  period: { from: string; to: string };
  workCenters: EnergyWorkCenterRow[];
  /** Facility-wide meters with no work-center link. */
  unallocated: {
    meterCount: number;
    byType: EnergyTypeConsumption[];
    totalConsumption: number;
    totalCost: number;
  };
  totals: {
    allocatedCost: number;
    unallocatedCost: number;
    totalCost: number;
  };
}

/** Energy cost allocated to one product via completed operation run minutes. */
export interface ProductEnergyRow {
  productId: string;
  productName: string;
  orders: number;
  quantity: number;
  energyCost: number;
  costPerUnit: number | null;
  byWorkCenter: Array<{ workCenterId: string; energyCost: number }>;
}

export interface ProductEnergyReport {
  period: { from: string; to: string };
  products: ProductEnergyRow[];
  totals: {
    /** Total metered cost on work-center-linked meters in the period. */
    meterCost: number;
    /** Portion actually allocated to completed operations. */
    allocatedCost: number;
    /** Metered cost with no matching run minutes (idle time, unmeasured ops). */
    unallocatedCost: number;
  };
}

/** A candidate work center that could absorb an operation in APS mode. */
export interface ApsAlternativeCenter {
  workCenterId: string;
  code: string;
  name: string;
  /** Sum of pending planned minutes already queued on that center. */
  queuedMinutes: number;
  /** Queued minutes on that center for the same product as the operation —
   *  running the same product avoids a changeover, so these minutes count
   *  less toward the center's effective load when ranking alternatives. */
  sameProductQueuedMinutes?: number;
  capacityPerDay: number;
}

/** Per-center capacity vs scheduled load over the APS horizon. */
export interface ApsCapacityRow {
  workCenterId: string;
  code: string;
  name: string;
  branchId: string | null;
  /** Pending planned minutes across active orders. */
  scheduledMinutes: number;
  /** Net available work-minutes across the horizon (shifts − holidays −
   *  scheduled maintenance windows). */
  capacityMinutes: number;
  utilizationPercent: number | null;
  /** utilization > 100% — the center is the schedule's bottleneck. */
  isBottleneck: boolean;
  maintenanceBlocks: number;
  maintenanceMinutesBlocked: number;
  nextMaintenanceDate: string | null;
}

export interface WorkCenterLoad {
  workCenterId: string;
  code: string;
  name: string;
  branchId: string;
  capacityPerDay: number;
  activeOrders: number;
  plannedMinutes: number;
  actualMinutes: number;
  downtimeMinutes: number;
  loadPercent: number | null;
}

/** Make-to-order view of one sales order item: what was ordered, produced, converted and delivered. */
export interface SalesOrderProductionOverviewRow {
  orderItemId: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerId: string | null;
  customerName: string | null;
  productId: string;
  productName: string;
  unit: string | null;
  /** Ordered quantity on the sales item. */
  orderedQty: number;
  /** Quantity already turned into non-cancelled production orders. */
  convertedQty: number;
  /** Good output received from those production orders. */
  producedQty: number;
  /** Delivered quantity on the sales item. */
  deliveredQty: number;
  /** ordered − converted (may be zero). */
  remainingQty: number;
  salesStatus: string;
  deliveryDate: string | null;
  warehouseId: string | null;
  bomId: string | null;
  bomName: string | null;
  routeId: string | null;
  routeCode: string | null;
  routeVersion: string | null;
  /** Non-cancelled production order numbers linked to this item. */
  productionOrderNumbers: string[];
  /** Active (PLANNED/RELEASED/IN_PROGRESS) production orders. */
  activeOrders: number;
}

export interface SalesOrderProductionCandidate {
  orderItemId: string;
  salesOrderId: string;
  salesOrderNumber: string;
  customerId: string;
  customerName: string;
  productId: string;
  productName: string;
  quantity: number;
  unit: string;
  bomId: string;
  bomName: string;
}

export interface MaterialShortage {
  orderId: string;
  orderNumber: string;
  orderStatus: ProductionOrderStatus;
  componentProductId: string;
  componentName: string;
  warehouseId: string;
  requiredQty: number;
  availableQty: number;
  deficitQty: number;
}

export interface BomStockAlert {
  componentProductId: string;
  componentName: string;
  reorderPoint: number;
  availableQty: number;
  severity: 'OUT' | 'LOW';
  usedBy: Array<{ bomId: string; bomName: string; productName: string }>;
}

/** Leaf-level material requirement after exploding multi-level BOMs. */
export interface BomLeafRequirement {
  componentProductId: string;
  componentName?: string;
  quantity: number;
  unit: string;
}

export interface BomCostEstimate {
  bomId: string;
  totalCost: number;
  items: Array<{
    componentProductId: string;
    componentName: string;
    quantity: number;
    unitCost: number;
    lineCost: number;
  }>;
}

/** Independent (non-sales-order) production demand for the MPS/time-phased MRP. */
export interface MpsEntry {
  id: string;
  productId: string;
  productName?: string;
  bomId: string | null;
  bomName?: string | null;
  quantity: number;
  warehouseId: string | null;
  warehouseName?: string | null;
  branchId: string | null;
  siteId?: string | null;
  needDate: string;
  source: string;
  status: 'OPEN' | 'CANCELLED';
  notes: string | null;
  createdBy: string | null;
  createdAt: string;
}

/** Lot genealogy: everything needed to trace a production order/batch. */
export interface OrderTraceability {
  orderId: string;
  orderNumber: string;
  productId: string;
  productName: string;
  quantity: number;
  producedQty: number;
  status: string;
  branchId: string | null;
  warehouseId: string | null;
  salesOrderId: string | null;
  salesOrderNumber: string | null;
  customerId?: string | null;
  customerName: string | null;
  producedBatches: Array<{
    id: string; batchNumber: string; quantity: number; quantityRemaining: number;
    productionDate: string | null; receivedDate: string | null;
    expiryDate?: string | null; coaUrl?: string | null; coaResult?: string | null;
  }>;
  materials: Array<{
    componentProductId: string; componentName: string; quantity: number;
    supplierId: string | null; supplierName: string | null;
    goodsReceiptId: string | null; goodsReceiptNumber?: string | null;
    purchaseId: string | null; purchaseNumber?: string | null;
    producedBatchId: string | null; producedBatchNumber: string | null;
    batchNumber?: string | null; expiryDate?: string | null;
    coaUrl?: string | null; coaResult?: string | null;
  }>;
  operations?: Array<{
    id: string; sequence: number; operationName: string | null; workCenterId: string | null;
    workCenterName: string | null; machineId?: string | null; status: string;
    operatorName: string | null; plannedMinutes: number; actualMinutes: number;
    startedAt: string | null; completedAt: string | null;
  }>;
  serials?: Array<{ id: string; serialNumber: string; productName: string; status: string; producedAt: string | null }>;
  packaging?: Array<{
    unitId: string; code: string; sscc: string; unitType: string; parentId: string | null;
    lotRef: string | null; quantity: number; expiryDate: string | null; status: string;
  }>;
  shipments?: Array<{ shipmentNumber: string; status: string; customerName: string | null; deliveredAt: string | null }>;
  operators: Array<{ employeeId: string; name: string; minutes: number }>;
  qualityChecks: Array<{
    id: string; inspectionType: string; result: string;
    quantityInspected: number; quantityAccepted: number; quantityRejected: number;
    disposition: string; dispositionQty: number;
    /** Routing operation this check inspected (when linked). */
    operationId: string | null;
  }>;
  reworkOrders: Array<{ id: string; orderNumber: string; quantity: number; status: string }>;
}

/** Reverse traceability: a raw-material batch/GRN → produced batches. */
export interface MaterialTraceability {
  componentProductId: string;
  componentName: string;
  goodsReceiptId: string | null;
  supplierId: string | null;
  supplierName: string | null;
  producedBatches: Array<{
    batchId: string; batchNumber: string; productName: string;
    orderId: string; orderNumber: string; customerName: string | null;
    quantity: number; producedDate: string | null;
    expiryDate?: string | null; coaUrl?: string | null; shipmentNumber?: string | null;
  }>;
}

export interface TraceabilitySearchHit {
  kind: 'LOT' | 'SERIAL' | 'ORDER' | 'GOODS_RECEIPT' | 'PURCHASE';
  id: string;
  label: string;
  detail?: string | null;
}

export interface GenealogyMapNode {
  id: string;
  kind: 'SUPPLIER' | 'GOODS_RECEIPT' | 'MATERIAL_BATCH' | 'PRODUCTION_ORDER' | 'PRODUCT_BATCH' | 'SERIAL' | 'PACKAGE' | 'SHIPMENT' | 'CUSTOMER';
  label: string;
  meta?: string | null;
}
export interface GenealogyMapEdge { from: string; to: string; label?: string | null }
export interface GenealogyMap { rootId: string; nodes: GenealogyMapNode[]; edges: GenealogyMapEdge[] }

export type RecallSourceType = 'MATERIAL_BATCH' | 'SERIAL' | 'ORDER' | 'PRODUCT_BATCH';
export interface RecallSourceInput { sourceType: RecallSourceType; sourceId: string }
export interface RecallAffectedItem {
  itemKind: 'PRODUCT' | 'CUSTOMER' | 'SITE' | 'SHIPMENT';
  productId?: string | null; productName?: string | null;
  batchId?: string | null; batchNumber?: string | null;
  orderId?: string | null; orderNumber?: string | null;
  customerId?: string | null; customerName?: string | null;
  siteId?: string | null; siteName?: string | null;
  shipmentNumber?: string | null;
  quantity: number; unit?: string | null; notes?: string | null;
}
export interface RecallSimulation {
  sourceType: RecallSourceType;
  sourceId: string;
  sourceLabel: string;
  affectedOrders: number;
  affectedProducts: number;
  affectedCustomers: number;
  affectedSites: number;
  totalQuantity: number;
  shipments: string[];
  items: RecallAffectedItem[];
  orders: Array<{ orderId: string; orderNumber: string; productName: string; customerName: string | null; siteId: string | null; quantity: number }>;
}
export interface RecallRecord {
  id: string; recallNumber: string; sourceType: RecallSourceType; sourceId: string; sourceLabel: string | null;
  status: 'DRAFT' | 'INVESTIGATING' | 'CONFIRMED' | 'CLOSED' | 'CANCELLED';
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  reason: string | null; affectedOrders: number; affectedProducts: number; affectedCustomers: number;
  affectedSites: number; totalQuantity: number; summaryJson: string | null; notes: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
  confirmedBy: string | null; confirmedAt: string | null; closedBy: string | null; closedAt: string | null;
  items: RecallAffectedItem[];
}
export interface CreateRecallDTO extends RecallSourceInput {
  reason: string; severity?: RecallRecord['severity']; notes?: string;
  /** Stable key for a submit attempt: retries return the same recall instead of duplicating it. */
  idempotencyKey?: string;
}

/** Seed selector for a unified genealogy investigation. */
export interface GenealogyInvestigationInput {
  orderId?: string;
  batchId?: string;
  serialNumber?: string;
  productBatchId?: string;
}

/** One manufacturing batch record of the investigated order. */
export interface GenealogyBatchNode {
  id: string;
  batchNumber: string;
  status: string;
  expectedYield: number;
  actualYield: number;
  readings: number;
  deviationsOpen: number;
  deviationsAccepted: number;
}

/** A batch outside the investigated order that consumed the same component lot. */
export interface GenealogyAffectedBatch {
  batchId: string;
  batchNumber: string;
  orderId: string;
  orderNumber: string;
  productName: string;
  status: string;
  sharedComponentProductId: string;
  sharedComponentName: string;
  sharedComponentBatchId: string | null;
}

export interface GenealogyInvestigation {
  seed: { kind: 'ORDER' | 'BATCH' | 'SERIAL' | 'PRODUCT_BATCH'; id: string; label: string };
  order: {
    id: string; orderNumber: string; status: string; productName: string;
    quantity: number; producedQty: number; branchId: string | null;
    salesOrderNumber: string | null; customerName: string | null;
  };
  /** Batch records of the order (including the seed batch); siblings share the order. */
  batches: GenealogyBatchNode[];
  serials: Array<{ id: string; serialNumber: string; status: string; components: number }>;
  quality: Array<{ id: string; inspectionType: string; result: string; disposition: string; quantityRejected: number }>;
  deviations: { open: number; accepted: number; rejected: number };
  components: Array<{
    componentProductId: string; componentName: string; componentBatchId: string | null;
    quantity: number; source: 'GENEALOGY' | 'ISSUE';
  }>;
  /** Other batches that consumed the same component lots (cross-contamination candidates). */
  affectedBatches: GenealogyAffectedBatch[];
  /** QMS nonconformances linked to the order or its product. */
  nonconformances: Array<{ id: string; code: string; itemName: string; severity: string; status: string; batchRef: string | null; createdAt: string }>;
  /** Quality holds on the lots produced by the order (HELD blocks sale/issue). */
  batchHolds: Array<{ id: string; batchId: string | null; quantity: number; reason: string; status: string; createdAt: string }>;
  /** Open complaints of the customer linked to the order's sales order. */
  complaints: Array<{ id: string; subject: string; severity: string; status: string; createdAt: string }>;
  producedLots: Array<{ id: string; batchNumber: string; quantity: number; quantityRemaining: number }>;
  /** Human-readable conclusions the investigator must act on. */
  findings: string[];
}

export interface CreateMpsEntryDTO {
  productId: string;
  bomId?: string;
  quantity: number;
  needDate: string;
  warehouseId?: string;
  branchId?: string;
  siteId?: string;
  notes?: string;
}

export interface PurchaseSuggestion {
  componentProductId: string;
  componentName: string;
  warehouseId: string;
  totalRequiredQty: number;
  availableQty: number;
  suggestedQty: number;
  unitCost: number;
  estimatedValue: number;
  affectedOrders: number;
  orderNumbers: string[];
}

export interface QualityCheckDefect {
  defectCodeId: string;
  defectCode: string;
  defectName: string;
  quantity: number;
}

export interface QualityCheck {
  id: string;
  productionOrderId: string;
  inspectionType: 'INCOMING' | 'IN_PROCESS' | 'FINAL';
  result: 'PASS' | 'FAIL' | 'PENDING' | 'CONDITIONAL';
  quantityInspected: number;
  quantityAccepted: number;
  quantityRejected: number;
  /** AQL sampling plan values recorded for the inspection. */
  sampleSize: number | null;
  acceptNumber: number | null;
  rejectNumber: number | null;
  disposition: 'NONE' | 'ACCEPT' | 'SCRAP' | 'REWORK' | 'RETURN';
  dispositionQty: number;
  dispositionAt: string | null;
  /** Routing operation (production_order_operations) this check inspected. */
  operationId: string | null;
  operationName?: string | null;
  notes: string | null;
  inspectorId: string | null;
  branchId: string | null;
  inspectionStage?: 'ROUTINE' | 'FIRST_ARTICLE';
  checkMode?: 'MANUAL' | 'AUTO';
  machineId?: string | null;
  machineName?: string | null;
  operatorId?: string | null;
  operatorName?: string | null;
  productBatchId?: string | null;
  controlPlanId?: string | null;
  samplingPlanId?: string | null;
  specId?: string | null;
  ncrId?: string | null;
  certificateId?: string | null;
  spcStatus?: string | null;
  scrapCost?: number;
  reworkCost?: number;
  repairability?: 'REPAIRABLE' | 'UNREPAIRABLE' | 'RETURNABLE' | null;
  useAsIsQty?: number;
  scrapApprovedBy?: string | null;
  scrapApprovedAt?: string | null;
  shiftName?: string | null;
  capaId?: string | null;
  reworkFollowupStatus?: string | null;
  reworkFollowupNotes?: string | null;
  defects: QualityCheckDefect[];
  createdAt: string;
  updatedAt: string;
}

export interface QualityDefectCode {
  id: string;
  code: string;
  name: string;
  branchId: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface QualityCheckDefectInput {
  defectCodeId: string;
  quantity: number;
}

export interface CreateQualityCheckDTO {
  productionOrderId: string;
  /** Stable key for a submit attempt: retries return the same check instead of duplicating it. */
  idempotencyKey?: string;
  /** Optional routing operation this inspection covers (must belong to the order). */
  operationId?: string;
  inspectionType?: 'INCOMING' | 'IN_PROCESS' | 'FINAL';
  result?: 'PASS' | 'FAIL' | 'PENDING' | 'CONDITIONAL';
  quantityInspected?: number;
  quantityAccepted?: number;
  quantityRejected?: number;
  sampleSize?: number;
  acceptNumber?: number;
  rejectNumber?: number;
  notes?: string;
  defects?: QualityCheckDefectInput[];
  inspectionStage?: 'ROUTINE' | 'FIRST_ARTICLE';
  checkMode?: 'MANUAL' | 'AUTO';
  machineId?: string;
  operatorId?: string;
  productBatchId?: string;
  controlPlanId?: string;
  samplingPlanId?: string;
  specId?: string;
  shiftName?: string;
  scrapCost?: number;
  reworkCost?: number;
  repairability?: 'REPAIRABLE' | 'UNREPAIRABLE' | 'RETURNABLE';
  useAsIsQty?: number;
  capaId?: string;
}

export interface UpdateQualityCheckDTO {
  inspectionType?: 'INCOMING' | 'IN_PROCESS' | 'FINAL';
  result?: 'PASS' | 'FAIL' | 'PENDING' | 'CONDITIONAL';
  quantityInspected?: number;
  quantityAccepted?: number;
  quantityRejected?: number;
  sampleSize?: number | null;
  acceptNumber?: number | null;
  rejectNumber?: number | null;
  notes?: string | null;
  defects?: QualityCheckDefectInput[];
}

export type QualitySpecType = 'DIMENSIONAL' | 'WEIGHT' | 'APPEARANCE' | 'MECHANICAL' | 'CHEMICAL' | 'FUNCTIONAL';
export interface QualitySpec {
  id: string; productId: string | null; operationId: string | null; workCenterId: string | null;
  parameterName: string; specType: QualitySpecType; targetValue: number | null;
  upperLimit: number | null; lowerLimit: number | null; unit: string | null;
  isCritical: boolean; isActive: boolean; notes: string | null; branchId: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}
export interface SaveQualitySpecDTO {
  id?: string; productId?: string; operationId?: string; workCenterId?: string;
  parameterName: string; specType?: QualitySpecType; targetValue?: number; upperLimit?: number;
  lowerLimit?: number; unit?: string; isCritical?: boolean; isActive?: boolean; notes?: string;
}
export interface SamplingPlan {
  id: string; code: string; lotMin: number; lotMax: number | null; sampleSize: number;
  acceptNumber: number; rejectNumber: number; aql: number | null; severity: string;
  inspectionLevel: string; isActive: boolean; notes: string | null; branchId: string | null; createdAt: string;
}
export interface SaveSamplingPlanDTO {
  id?: string; code: string; lotMin?: number; lotMax?: number; sampleSize: number;
  acceptNumber?: number; rejectNumber?: number; aql?: number; severity?: string;
  inspectionLevel?: string; isActive?: boolean; notes?: string;
}
export interface ControlPlan {
  id: string; code: string; productId: string | null; bomId: string | null; operationId: string | null;
  workCenterId: string | null; processName: string; controlItem: string; specId: string | null;
  sampleSize: number | null; frequency: string | null; controlMethod: string;
  reactionPlan: string | null; isMandatory: boolean; status: string;
  approvedBy: string | null; approvedAt: string | null; branchId: string | null; siteId: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}
export interface SaveControlPlanDTO {
  id?: string; code?: string; productId?: string; bomId?: string; operationId?: string;
  workCenterId?: string; processName: string; controlItem: string; specId?: string;
  sampleSize?: number; frequency?: string; controlMethod?: 'MANUAL' | 'AUTO';
  reactionPlan?: string; isMandatory?: boolean;
}
export interface QualityReading {
  id: string; qualityCheckId: string; specId: string | null; parameterName: string;
  readingValue: number | null; readingText: string | null; unit: string | null;
  sampleNo: number | null; machineId: string | null; operatorId: string | null;
  measuredAt: string; measuredBy: string | null; status: string; notes: string | null;
}
export interface RecordQualityReadingDTO {
  specId?: string; parameterName: string; readingValue?: number; readingText?: string;
  unit?: string; sampleNo?: number; machineId?: string; operatorId?: string; notes?: string;
}
export interface SpcAnalysis {
  specId: string | null; parameterName: string; readings: number[];
  upperLimit: number | null; lowerLimit: number | null; target: number | null;
  enoughData: boolean; reasons: string[];
  mean: number | null; stdDev: number | null;
  cp: number | null; cpk: number | null; pp: number | null; ppk: number | null;
  chartType: 'I-MR' | 'X-BAR/R' | 'NONE';
  chart: {
    centerLine: number | null; ucl: number | null; lcl: number | null;
    points: Array<{ index: number; value: number; outOfControl: boolean }>;
    violations: string[];
  };
}
export type NcrStatus = 'OPEN' | 'INVESTIGATING' | 'ACTION_PENDING' | 'CLOSED' | 'REJECTED';
export interface Ncr {
  id: string; ncrNumber: string; sourceType: string; sourceCheckId: string | null;
  productionOrderId: string | null; productId: string | null; productBatchId: string | null;
  machineId: string | null; operationId: string | null; quantity: number; description: string;
  severity: string; status: NcrStatus; rootCause: string | null; fiveWhys: string[];
  containment: string | null; disposition: string | null; capaId: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string; closedBy: string | null; closedAt: string | null;
}
export interface CreateNcrDTO {
  sourceType?: string; sourceCheckId?: string; productionOrderId?: string; productId?: string;
  productBatchId?: string; machineId?: string; operationId?: string; quantity: number;
  description: string; severity?: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; containment?: string;
}
export interface UpdateNcrDTO {
  status?: NcrStatus; rootCause?: string; fiveWhys?: string[]; containment?: string;
  disposition?: string; capaId?: string;
}
export type CapaStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'VERIFIED' | 'CANCELLED';
export interface Capa {
  id: string; capaNumber: string; ncrId: string | null; title: string; problem: string | null;
  rootCause: string | null; fiveWhys: string[]; actionType: 'CORRECTIVE' | 'PREVENTIVE';
  ownerUserId: string | null; ownerName: string | null; dueDate: string | null; status: CapaStatus;
  correctiveAction: string | null; preventiveAction: string | null; effectivenessCheck: string | null;
  verifiedBy: string | null; verifiedAt: string | null; createdBy: string | null;
  createdAt: string; updatedAt: string;
}
export interface CreateCapaDTO {
  ncrId?: string; title: string; problem?: string; rootCause?: string; fiveWhys?: string[];
  actionType?: 'CORRECTIVE' | 'PREVENTIVE'; ownerUserId?: string; ownerName?: string;
  dueDate?: string; correctiveAction?: string; preventiveAction?: string;
}
export interface UpdateCapaDTO {
  status?: CapaStatus; rootCause?: string; fiveWhys?: string[]; correctiveAction?: string;
  preventiveAction?: string; effectivenessCheck?: string; dueDate?: string; ownerName?: string;
}
export interface QualityCertificate {
  id: string; certificateNumber: string; productionOrderId: string | null; productId: string | null;
  productBatchId: string | null; conformityStatement: string | null; status: 'ISSUED' | 'REVOKED';
  issuedBy: string | null; issuedAt: string; fileUrl: string | null; notes: string | null;
  revokedBy: string | null; revokedAt: string | null; revokeReason: string | null;
}
export interface CalibrationRecord {
  id: string; instrumentCode: string; instrumentName: string; serialNumber: string | null;
  workCenterId: string | null; lastCalibrationAt: string | null; nextDueAt: string | null;
  result: string; certificateRef: string | null; performedBy: string | null;
  status: string; notes: string | null; branchId: string | null; createdBy: string | null; createdAt: string;
}
export interface SaveCalibrationDTO {
  id?: string; instrumentCode: string; instrumentName: string; serialNumber?: string;
  workCenterId?: string; lastCalibrationAt?: string; nextDueAt?: string; result?: 'PASS' | 'FAIL' | 'CONDITIONAL';
  certificateRef?: string; performedBy?: string; status?: 'ACTIVE' | 'BLOCKED' | 'RETIRED'; notes?: string;
}
export interface SupplierQualityScore {
  supplierId: string; supplierName: string;
  lotsReceived: number; lotsRejected: number; incomingQualityRate: number | null;
  ncrs: number; openNcrs: number; score: number;
  rating: 'APPROVED' | 'CONDITIONAL' | 'BLOCKED';
}
export interface CostOfPoorQuality {
  scrapQty: number; scrapCost: number; reworkQty: number; reworkValue: number;
  returnQty: number; ncrCount: number; openNcrCount: number; capaOpen: number;
  calibrationOverdue: number; totalCost: number;
}
export interface QualityPerformanceRow {
  scope: 'SITE' | 'LINE' | 'PRODUCT';
  id: string | null; name: string;
  checks: number; passed: number; failed: number; pending: number;
  rejectionQty: number; passRate: number | null; scrapCost: number;
}
export interface ScrapParetoRow {
  defectCodeId: string | null; defectCode: string | null; defectName: string;
  scrapQty: number; reworkQty: number; totalQty: number; minutes?: number;
  scrapCost: number; events: number; percent: number; cumulativePercent: number;
}
export interface ScrapRateRow {
  scope: 'SITE' | 'LINE' | 'PRODUCT' | 'OPERATION';
  id: string | null; name: string;
  inspectedQty: number; rejectedQty: number; scrapQty: number; reworkQty: number;
  scrapPercent: number; scrapCost: number; reworkCost: number;
}
export interface ScrapThreshold {
  id: string; scopeType: 'PRODUCT' | 'OPERATION' | 'LINE'; scopeId: string | null;
  maxScrapPercent: number | null; maxCost: number | null; periodDays: number;
  isActive: boolean; notes: string | null; branchId: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}
export interface SaveScrapThresholdDTO {
  id?: string; scopeType: 'PRODUCT' | 'OPERATION' | 'LINE'; scopeId?: string;
  maxScrapPercent?: number; maxCost?: number; periodDays?: number; isActive?: boolean; notes?: string;
}
export interface ScrapEarlyWarning {
  scopeType: string; scopeId: string | null; scopeName: string;
  scrapPercent: number; thresholdPercent: number | null; cost: number; thresholdCost: number | null;
  severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string;
}
export interface ReworkFollowup {
  id: string; qualityCheckId: string | null; reworkOrderId: string | null;
  status: string; resultQty: number | null; notes: string | null;
  verifiedBy: string | null; verifiedAt: string | null; createdBy: string | null; createdAt: string;
}
export interface SaveReworkFollowupDTO {
  id?: string; qualityCheckId?: string; reworkOrderId?: string; status?: string;
  resultQty?: number; notes?: string;
}
/** Classification of a shop-floor downtime event (OEE loss bucket). */
export type DowntimeType =
  | 'BREAKDOWN'            // unplanned equipment failure
  | 'PLANNED_MAINTENANCE'  // scheduled maintenance window
  | 'CHANGEOVER'           // product/tooling changeover
  | 'QUALITY'              // quality hold / rework stop
  | 'OPERATOR'             // staffing, breaks, waiting for material
  | 'OTHER';

export const DOWNTIME_TYPES: DowntimeType[] = [
  'BREAKDOWN', 'PLANNED_MAINTENANCE', 'CHANGEOVER', 'QUALITY', 'OPERATOR', 'OTHER',
];

export type DowntimeStatus = 'OPEN' | 'PENDING_CLASSIFICATION' | 'CONFIRMED' | 'CANCELLED';
export type DowntimeSource = 'MANUAL' | 'AUTO' | 'MAINTENANCE' | 'TELEMETRY';
export type DowntimePlannedSource = 'NONE' | 'MAINTENANCE' | 'SCHEDULE';
export type CorrectiveActionStatus = 'OPEN' | 'IN_PROGRESS' | 'DONE' | 'VERIFIED' | 'CANCELLED';

export interface DowntimeRecord {
  id: string;
  workCenterId: string | null;
  workCenterName?: string;
  productionLineId: string | null;
  productionLineName?: string | null;
  machineId: string | null;
  machineName?: string | null;
  operationId: string | null;
  productionOrderId: string | null;
  orderNumber?: string;
  minutes: number;
  reason: string | null;
  downtimeType: DowntimeType;
  /** Hierarchical main reason code (downtime_reason_codes.id), when selected. */
  reasonCodeId?: string | null;
  reasonCodeName?: string | null;
  subReasonCodeId?: string | null;
  subReasonCodeName?: string | null;
  cmmsBreakdownId: string | null;
  maintenanceId?: string | null;
  maintenanceTitle?: string | null;
  startedAt: string | null;
  endedAt: string | null;
  detectedAt?: string | null;
  respondedAt?: string | null;
  repairedAt?: string | null;
  planned: boolean;
  plannedSource: DowntimePlannedSource;
  source: DowntimeSource;
  status: DowntimeStatus;
  responsibleUserId?: string | null;
  responsibleName?: string | null;
  lostQuantity?: number;
  lostQuantityUnit?: string | null;
  shiftName?: string | null;
  shiftDate?: string | null;
  classificationRequestedAt?: string | null;
  classifiedBy?: string | null;
  classifiedAt?: string | null;
  notes?: string | null;
  branchId: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateDowntimeDTO {
  /** Stable key for a submit attempt: retries return the same downtime record instead of duplicating it. */
  idempotencyKey?: string;
  workCenterId?: string;
  productionLineId?: string;
  machineId?: string;
  operationId?: string;
  productionOrderId?: string;
  minutes?: number;
  reason?: string;
  downtimeType?: DowntimeType;
  /** Optional hierarchical reason code (leaf or parent); fills reason/type when omitted. */
  reasonCodeId?: string;
  subReasonCodeId?: string;
  /** Optional link to a CMMS breakdown report (cmms_breakdowns.id). */
  cmmsBreakdownId?: string;
  maintenanceId?: string;
  startedAt?: string;
  endedAt?: string;
  detectedAt?: string;
  respondedAt?: string;
  repairedAt?: string;
  planned?: boolean;
  plannedSource?: DowntimePlannedSource;
  source?: DowntimeSource;
  status?: DowntimeStatus;
  responsibleUserId?: string;
  responsibleName?: string;
  lostQuantity?: number;
  lostQuantityUnit?: string;
  shiftName?: string;
  shiftDate?: string;
  notes?: string;
  branchId?: string;
}

export interface UpdateDowntimeDTO {
  endedAt?: string | null;
  minutes?: number;
  reason?: string;
  downtimeType?: DowntimeType;
  responsibleUserId?: string | null;
  responsibleName?: string | null;
  respondedAt?: string | null;
  repairedAt?: string | null;
  detectedAt?: string | null;
  lostQuantity?: number | null;
  lostQuantityUnit?: string | null;
  maintenanceId?: string | null;
  cmmsBreakdownId?: string | null;
  notes?: string | null;
}

export interface ClassifyDowntimeDTO {
  reasonCodeId?: string;
  subReasonCodeId?: string;
  reason?: string;
  downtimeType?: DowntimeType;
  planned?: boolean;
  plannedSource?: DowntimePlannedSource;
  responsibleUserId?: string;
  responsibleName?: string;
  lostQuantity?: number;
  lostQuantityUnit?: string;
}

export interface DowntimePartInput {
  productId?: string;
  partName: string;
  quantity: number;
  unit?: string;
  unitCost?: number;
  notes?: string;
}

export interface DowntimePart extends DowntimePartInput {
  id: string;
  downtimeId: string;
  createdAt: string;
}

export interface DowntimeCorrectiveActionInput {
  description: string;
  ownerUserId?: string;
  ownerName?: string;
  dueDate?: string;
  notes?: string;
}

export interface DowntimeCorrectiveAction extends DowntimeCorrectiveActionInput {
  id: string;
  downtimeId: string;
  status: CorrectiveActionStatus;
  completedAt: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DowntimeFilter {
  workCenterId?: string;
  productionLineId?: string;
  machineId?: string;
  productionOrderId?: string;
  siteId?: string;
  from?: string;
  to?: string;
  shiftName?: string;
  planned?: boolean;
  status?: DowntimeStatus;
  source?: DowntimeSource;
}

export interface DowntimeParetoRow {
  key: string;
  code: string | null;
  label: string;
  minutes: number;
  events: number;
  lostQuantity: number;
  percent: number;
  cumulativePercent: number;
}

export interface DowntimeAnalytics {
  totalMinutes: number;
  plannedMinutes: number;
  unplannedMinutes: number;
  events: number;
  pendingClassification: number;
  maintenanceLinked: number;
  lostQuantity: number;
  mttaMinutes: number | null;
  mttrMinutes: number | null;
  byType: Array<{ type: string; minutes: number; events: number }>;
  byMachine: Array<{ machineId: string | null; machineName: string; minutes: number; events: number }>;
  byLine: Array<{ lineId: string | null; lineName: string; minutes: number; events: number }>;
  byShift: Array<{ shift: string; minutes: number; events: number }>;
}

export interface DowntimeReportRow {
  shiftDate: string;
  shiftName: string;
  productionLineId: string | null;
  productionLineName: string;
  machineId: string | null;
  machineName: string;
  workCenterId: string | null;
  workCenterName: string;
  events: number;
  totalMinutes: number;
  plannedMinutes: number;
  unplannedMinutes: number;
  pendingClassification: number;
  lostQuantity: number;
}

export interface DowntimeScheduleImpact {
  downtimeId: string;
  productionOrderId: string;
  orderNumber: string;
  dueDate: string | null;
  downtimeMinutes: number;
  remainingPlannedMinutes: number;
  projectedFinishDate: string;
  delayDays: number;
  atRisk: boolean;
}

export interface DowntimeAutoSettings {
  enabled: boolean;
  thresholdMinutes: number;
  lookbackHours: number;
}

export interface MaintenanceRecord {
  id: string;
  workCenterId: string | null;
  assetId?: string | null;
  workOrderNumber?: string | null;
  planId?: string | null;
  equipmentName: string;
  maintenanceType: 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE';
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  scheduledDate: string | null;
  completedDate: string | null;
  cost: number;
  notes: string | null;
  performedBy: string | null;
  problemDescription?: string | null;
  symptoms?: string | null;
  cause?: string | null;
  technicianId?: string | null;
  technicianName?: string | null;
  skillsRequired?: string | null;
  toolsRequired?: string | null;
  downtimeId?: string | null;
  startedAt?: string | null;
  respondedAt?: string | null;
  repairedAt?: string | null;
  repairMinutes?: number | null;
  approvalStatus?: string;
  approvedBy?: string | null;
  approvedAt?: string | null;
  releaseToProductionBy?: string | null;
  releaseToProductionAt?: string | null;
  releaseCheckResult?: string | null;
  effectivenessScore?: number | null;
  contractId?: string | null;
  branchId: string | null;
  /** Days between occurrences for PREVENTIVE records; null = one-off. */
  recurrenceIntervalDays: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMaintenanceDTO {
  /** Stable key for a submit attempt: retries return the same maintenance record instead of duplicating it. */
  idempotencyKey?: string;
  workCenterId?: string;
  assetId?: string;
  equipmentName: string;
  maintenanceType?: 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE';
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  scheduledDate?: string;
  notes?: string;
  branchId?: string;
  recurrenceIntervalDays?: number | null;
  planId?: string;
  problemDescription?: string;
  symptoms?: string;
  cause?: string;
  technicianId?: string;
  technicianName?: string;
  skillsRequired?: string;
  toolsRequired?: string;
  contractId?: string;
}

export interface MaintenancePlan {
  id: string; planNumber: string; assetId: string | null; workCenterId: string | null; name: string;
  frequencyType: 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'RUNTIME_HOURS' | 'SENSOR';
  intervalValue: number; runtimeIntervalHours: number | null; sensorId: string | null; sensorCondition: string | null;
  tasks: string[]; priority: string; lastPerformedAt: string | null; nextDueAt: string | null;
  nextDueHours: number | null; isActive: boolean; branchId: string | null; siteId: string | null;
  createdBy: string | null; createdAt: string; updatedAt: string;
}
export interface SaveMaintenancePlanDTO {
  id?: string; assetId?: string; workCenterId?: string; name: string;
  frequencyType?: MaintenancePlan['frequencyType']; intervalValue?: number; runtimeIntervalHours?: number;
  sensorId?: string; sensorCondition?: string; tasks?: string[]; priority?: string;
  lastPerformedAt?: string; nextDueAt?: string; nextDueHours?: number; isActive?: boolean;
}
export interface MaintenancePart {
  id: string; maintenanceId: string; sparePartId: string | null; productId: string | null; partName: string;
  quantity: number; issuedQty: number; unit: string | null; status: string; requestedBy: string | null;
  requestedAt: string | null; issuedBy: string | null; issuedAt: string | null; notes: string | null;
}
export interface SaveMaintenancePartDTO {
  maintenanceId: string; sparePartId?: string; productId?: string; partName: string;
  quantity: number; unit?: string; notes?: string;
}
export interface MaintenanceTechnician {
  id: string; maintenanceId: string; employeeId: string | null; employeeName: string | null;
  role: string | null; minutes: number;
}
export interface SaveMaintenanceTechnicianDTO {
  maintenanceId: string; employeeId?: string; employeeName?: string; role?: string; minutes?: number;
}
export interface MaintenanceContract {
  id: string; contractNumber: string; supplierId: string | null; supplierName: string | null; scope: string | null;
  startDate: string | null; endDate: string | null; contractValue: number; status: string; notes: string | null;
  branchId: string | null; createdBy: string | null; createdAt: string; updatedAt: string;
}
export interface SaveMaintenanceContractDTO {
  id?: string; contractNumber: string; supplierId?: string; supplierName?: string; scope?: string;
  startDate?: string; endDate?: string; contractValue?: number; status?: string; notes?: string;
}
export interface MaintenanceReliabilityRow {
  workCenterId: string | null; assetId: string | null; name: string;
  breakdowns: number; downtimeMinutes: number; runtimeHours: number;
  mtbfHours: number | null; mttrMinutes: number | null; availabilityPercent: number | null;
  maintenanceCost: number;
}
export interface MaintenanceCostRow {
  scope: 'MACHINE' | 'LINE'; id: string | null; name: string;
  orders: number; laborCost: number; partsCost: number; totalCost: number;
}
export interface MaintenanceRecurringFailureRow {
  assetId: string | null; assetName: string; faultType: string; occurrences: number;
  totalDowntimeMinutes: number; lastOccurredAt: string | null;
}
export interface MaintenanceRcmPriorityRow {
  assetId: string; assetName: string; criticality: string;
  consequenceScore: number; probabilityScore: number; rcmScore: number;
  priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; recommendedStrategy: string;
}
export interface MaintenancePlanDueRow {
  planId: string; planName: string; assetId: string | null; assetName: string;
  frequencyType: string; reason: 'DATE' | 'RUNTIME' | 'SENSOR';
  dueAt: string | null; currentValue: number | null; targetValue: number | null; priority: string;
}
export interface MaintenanceScheduleConflictRow {
  maintenanceId: string; workOrderNumber: string | null; workCenterId: string | null; workCenterName: string;
  scheduledDate: string | null; productionOrderId: string | null; productionOrderNumber: string | null;
  productName: string | null; overlapMinutes: number;
}

export interface UpdateMaintenanceDTO {
  status?: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  completedDate?: string;
  cost?: number;
  notes?: string | null;
  maintenanceType?: 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE';
  recurrenceIntervalDays?: number | null;
  priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
  problemDescription?: string | null;
  symptoms?: string | null;
  cause?: string | null;
  technicianId?: string | null;
  technicianName?: string | null;
  skillsRequired?: string | null;
  toolsRequired?: string | null;
  startedAt?: string | null;
  respondedAt?: string | null;
  repairedAt?: string | null;
  contractId?: string | null;
  effectivenessScore?: number | null;
}
export interface ProductionFloorRow {
  orderId: string;
  orderNumber: string;
  productName?: string;
  quantity: number;
  producedQty?: number;
  status: ProductionOrderStatus;
  priority: ProductionPriority;
  dueDate: string | null;
  branchName?: string | null;
  warehouseName?: string | null;
  salesOrderNumber?: string | null;
  customerName?: string | null;
  operationShiftId: string | null;
  opsTotal: number;
  opsCompleted: number;
  opsInProgress: number;
  currentOperation: {
    workCenterName?: string;
    sequence: number;
    plannedMinutes: number;
    status: string;
  } | null;
  materialsTotal: number;
  materialsPlannedQty: number;
  materialsConsumedQty: number;
  materialsShort: number;
  progressPercent: number;
  /** Produced quantity currently held pending final QC inspection. */
  qcHeldQty?: number;
}

export interface WipOrder {
  orderId: string;
  orderNumber: string;
  productName: string;
  quantity: number;
  status: ProductionOrderStatus;
  branchId: string;
  materialCost: number;
  finishedProductCostPrice: number;
}
export interface CreateWorkCenterDTO {

  code: string;
  name: string;
  description?: string;
  costPerHour?: number;
  overheadPerHour?: number;
  capacityPerDay?: number;
  branchId?: string;
  siteId?: string;
  departmentId?: string;
  productionLineId?: string;
  /** PLC/SCADA/IoT tag identifying this machine to the telemetry gateway. */
  controllerRef?: string;
  centerType?: WorkCenterType;
  functionName?: string;
  operatingHoursPerDay?: number;
  shiftsCount?: number;
  theoreticalCapacity?: number;
  actualCapacity?: number;
  standardRate?: number;
  standardRateUnit?: string;
  requiredOperators?: number;
  skillsRequired?: string;
  certificationsRequired?: string;
  setupCost?: number;
  efficiencyRate?: number;
  alternativeWorkCenterId?: string;
  toolsRequired?: string;
  usageConstraints?: string;
}

export interface UpdateWorkCenterDTO {
  code?: string;
  name?: string;
  description?: string | null;
  costPerHour?: number;
  overheadPerHour?: number;
  capacityPerDay?: number;
  productionLineId?: string | null;
  siteId?: string;
  departmentId?: string | null;
  /** PLC/SCADA/IoT tag identifying this machine to the telemetry gateway. */
  controllerRef?: string | null;
  centerType?: WorkCenterType;
  functionName?: string | null;
  operatingHoursPerDay?: number | null;
  shiftsCount?: number;
  theoreticalCapacity?: number | null;
  actualCapacity?: number | null;
  standardRate?: number | null;
  standardRateUnit?: string | null;
  requiredOperators?: number;
  skillsRequired?: string | null;
  certificationsRequired?: string | null;
  setupCost?: number;
  efficiencyRate?: number | null;
  alternativeWorkCenterId?: string | null;
  toolsRequired?: string | null;
  usageConstraints?: string | null;
  isActive?: boolean;
}

export type WorkCenterResourceType = 'MACHINE' | 'TOOL' | 'TEMPLATE' | 'GAUGE';

export interface WorkCenterResource {
  id: string;
  workCenterId: string;
  resourceType: WorkCenterResourceType;
  code: string | null;
  name: string;
  quantity: number;
  capacityPerHour: number | null;
  assetId: string | null;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SaveWorkCenterResourceDTO {
  id?: string;
  workCenterId: string;
  resourceType?: WorkCenterResourceType;
  code?: string;
  name: string;
  quantity?: number;
  capacityPerHour?: number;
  assetId?: string;
  isActive?: boolean;
  notes?: string;
}

export interface WorkCenterSkill {
  id: string;
  workCenterId: string;
  skillName: string;
  level: number;
  certificateRequired: string | null;
  isRequired: boolean;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
}

export interface SaveWorkCenterSkillDTO {
  id?: string;
  workCenterId: string;
  skillName: string;
  level?: number;
  certificateRequired?: string;
  isRequired?: boolean;
  isActive?: boolean;
  notes?: string;
}

export interface WorkCenterCalendarException {
  id: string;
  workCenterId: string;
  exceptionDate: string;
  isWorking: boolean;
  hours: number | null;
  reason: string | null;
  createdAt: string;
}

export interface SaveWorkCenterCalendarExceptionDTO {
  workCenterId: string;
  exceptionDate: string;
  isWorking: boolean;
  hours?: number;
  reason?: string;
}

export interface WorkCenterCapacityHistory {
  id: string;
  workCenterId: string;
  fieldName: string;
  oldValue: string | null;
  newValue: string | null;
  reason: string | null;
  changedBy: string | null;
  changedByName?: string | null;
  changedAt: string;
}

export interface WorkCenterCapacity {
  workCenterId: string;
  code: string;
  name: string;
  siteId: string | null;
  productionLineId: string | null;
  capacityMinutesPerDay: number;
  reservedMinutes: number;
  availableMinutes: number;
  utilizationPercent: number;
  isBottleneck: boolean;
  openOrders: number;
  maintenanceMinutes: number;
}

export interface WorkCenterDetail extends WorkCenter {
  resources: WorkCenterResource[];
  skills: WorkCenterSkill[];
  calendarExceptions: WorkCenterCalendarException[];
  capacityHistory: WorkCenterCapacityHistory[];
  capacity: WorkCenterCapacity;
  downtimeMinutes: number;
  openMaintenance: number;
}

export interface CreateProductionLineDTO {
  code: string;
  name: string;
  description?: string;
  branchId?: string;
  siteId?: string;
}

export interface UpdateProductionLineDTO {
  code?: string;
  name?: string;
  description?: string | null;
  isActive?: boolean;
}

export interface UpdateBomDTO {
  /** ETag / row_version captured when the form was opened (BR-027); a mismatch refuses the save. */
  expectedVersion?: number;
  name?: string;
  version?: string;
  notes?: string | null;
  validFrom?: string | null;
  validTo?: string | null;
  requiresFinalQc?: boolean;
  siteId?: string | null;
  bomType?: string;
  /** When provided, replaces the whole component list (DRAFT only). */
  items?: CreateBomDTO['items'];
}

export interface CreateBomDTO {
  productId: string;
  /** Stable key for a submit attempt: retries return the same BOM instead of duplicating it. */
  idempotencyKey?: string;
  name: string;
  version?: string;
  notes?: string;
  validFrom?: string;
  validTo?: string;
  siteId?: string;
  bomType?: string;
  items: Array<{
    componentProductId: string; quantity: number; unit?: string; wastePercent?: number;
    substituteProductId?: string; notes?: string; isPhantom?: boolean;
    itemType?: 'COMPONENT' | 'BYPRODUCT' | 'COPRODUCT' | 'SHARED';
    isShared?: boolean; sequence?: number; conversionFactor?: number;
  }>;
  operations?: BomOperationInput[];
  requiresFinalQc?: boolean;
}

export type BomApproverRole = 'ENGINEERING' | 'QUALITY' | 'PRODUCTION';
export interface BomApproval {
  id: string; bomId: string; approverRole: BomApproverRole;
  status: 'PENDING' | 'APPROVED' | 'REJECTED'; approverId: string | null; approverName: string | null;
  comment: string | null; decidedAt: string | null; createdAt: string;
}
export interface BomWhereUsedRow {
  bomId: string; bomName: string; bomVersion: string; bomStatus: string; siteId: string | null;
  productId: string; productName: string; itemId: string; quantity: number; wastePercent: number;
  itemType: string; substituteProductId: string | null;
}
export interface BomCostAnalysisRow {
  componentProductId: string; componentName: string; quantity: number; unitCost: number; lineCost: number;
  itemType: string;
}
export interface BomCostAnalysis {
  bomId: string; productName: string; materialCost: number; laborCost: number; overheadCost: number;
  byProductCredit: number; totalCost: number; items: BomCostAnalysisRow[];
}
export interface BomTreeNode {
  productId: string; productName: string; bomId: string | null; quantity: number; unit: string;
  level: number; isPhantom: boolean; itemType: string; children: BomTreeNode[];
}
export interface BomCycle {
  productId: string; productName: string; path: string[]; bomIds: string[];
}
export interface BomStockShortage {
  componentProductId: string; componentName: string; required: number; available: number; shortage: number;
  unit: string; reorderPoint: number;
}
export interface BomSimulationItemChange {
  componentProductId: string;
  quantity?: number;
  wastePercent?: number;
  substituteProductId?: string | null;
  remove?: boolean;
}
export interface BomSimulation {
  bomId: string; quantity: number;
  baseCost: number; simulatedCost: number; costDelta: number;
  materialChanges: Array<{
    componentProductId: string; componentName: string; baseQty: number; simulatedQty: number;
    deltaQty: number; unitCost: number; costDelta: number; stockAvailable: number; suggestedPurchaseQty: number;
  }>;
  purchaseNeedsDelta: Array<{ componentProductId: string; componentName: string; deltaQty: number; suggestedPurchaseQty: number; unit: string }>;
  openOrdersAffected: Array<{ orderId: string; orderNumber: string; remainingQty: number; costDelta: number }>;
  totalOpenOrdersCostDelta: number;
}

export interface CreateProductionOrderDTO {
  productId: string;
  bomId: string;
  quantity: number;
  priority?: ProductionPriority;
  startDate?: string;
  dueDate?: string;
  branchId?: string;
  warehouseId?: string;
  siteId?: string;
  projectId?: string;
  operations?: Array<{ workCenterId: string; plannedMinutes: number }>;
  salesOrderId?: string;
  orderItemId?: string;
  customerId?: string;
  notes?: string;
  requiresApproval?: boolean;
  /** Stable key for a submit attempt: retries return the same order instead of duplicating it. */
  idempotencyKey?: string;
}

export interface UpdateProductionOrderDTO {
  /** ETag / row_version captured when the form was opened (BR-027); a mismatch refuses the save. */
  expectedVersion?: number;
  priority?: ProductionPriority;
  startDate?: string | null;
  dueDate?: string | null;
  notes?: string | null;
}

export interface CreateProductionOrderFromSalesItemDTO {
  quantity?: number;
  bomId?: string;
  priority?: ProductionPriority;
  startDate?: string;
  dueDate?: string;
  branchId?: string;
  warehouseId?: string;
  siteId?: string;
  projectId?: string;
  operations?: Array<{ workCenterId: string; plannedMinutes: number }>;
  notes?: string;
  requiresApproval?: boolean;
}

/** Windowed OEE query options. Dates are inclusive YYYY-MM-DD. */
export interface OeeAnalyticsOptions {
  /** Window start. Defaults to 30 days before `to`. */
  from?: string;
  /** Window end. Defaults to today. */
  to?: string;
  workCenterId?: string;
  siteId?: string;
}

/** OEE (Overall Equipment Effectiveness) per work center. */
export interface OeeWorkCenterRow {
  workCenterId: string;
  code: string;
  name: string;
  branchId: string;
  /** Planned production time in the window: scheduled shift minutes when
   *  operation shifts exist, otherwise summed planned operation minutes. */
  plannedMinutes: number;
  /** Where `plannedMinutes` came from. */
  plannedSource?: 'SHIFT_SCHEDULE' | 'PLANNED_LOAD' | 'NONE';
  /** Run time = planned production time − downtime (OEE run-time basis). */
  runMinutes?: number;
  /** Total units produced in the window. */
  totalCount?: number;
  goodCount?: number;
  scrapCount?: number;
  /** Where the unit counts came from. */
  countSource?: 'TELEMETRY' | 'SHIFT_PRODUCTION' | 'ORDERS' | 'NONE';
  /** Ideal cycle time in minutes per unit (planned minutes ÷ order qty). */
  idealCycleMinutes?: number | null;
  /** MASTER = from ideal_cycle_times master; ORDERS = derived from planned minutes. */
  idealCycleSource?: 'MASTER' | 'ORDERS' | null;
  /** Lost minutes per six-big-losses bucket (downtime, speed loss, reject time). */
  lossesByCategory?: Array<{ loss: SixBigLoss; minutes: number }>;
  actualMinutes: number;
  downtimeMinutes: number;
  /** Availability = run time / planned production time. */
  availabilityPercent: number | null;
  /** Performance = (ideal cycle × total count) / run time; may exceed 100
   *  (faster than ideal). Falls back to planned/actual load ratio when no
   *  unit counts exist. OEE always uses the ≤100 normalized value. */
  performancePercent: number | null;
  /** Quality = good units / total units (shift log) or accepted / inspected
   *  quality checks (orders fallback). */
  qualityPercent: number | null;
  /** OEE = availability × min(performance, 100) × quality. */
  oeePercent: number | null;
  /** Downtime minutes grouped by recorded reason (top contributors first). */
  downtimeReasons?: Array<{ reason: string; minutes: number; events: number }>;
  /** Downtime minutes grouped by loss type (breakdown / planned maintenance / …). */
  downtimeByType?: Array<{ type: DowntimeType | 'UNSPECIFIED'; minutes: number; events: number }>;
  /** CMMS corrective/preventive work-order cost on this center in the window. */
  maintenanceCost?: number;
  /** CMMS work orders (non-cancelled) touching this center in the window. */
  maintenanceWorkOrders?: number;
  /** CMMS breakdown reports filed against this center in the window. */
  breakdownCount?: number;
}

/** Machine/asset card row: CMMS asset anchored to a work center (or the work
 *  center itself when no asset register row exists yet). */
export interface MachineAssetRow {
  /** cmms_assets.id, or `wc-<workCenterId>` for work-center-only entries. */
  assetId: string;
  workCenterId: string | null;
  workCenterCode: string | null;
  workCenterName: string | null;
  code: string;
  name: string;
  category: string | null;
  location: string | null;
  status: string;
  model: string | null;
  serialNumber: string | null;
  manufacturer: string | null;
  capacityNote: string | null;
  powerKw: number | null;
  purchaseDate: string | null;
  warrantyUntil: string | null;
  commissionDate: string | null;
  runtimeHours: number;
  openBreakdowns: number;
  openWorkOrders: number;
  /** True when the row is a bare work center without a CMMS asset record. */
  isWorkCenterOnly: boolean;
  siteId?: string | null;
  departmentId?: string | null;
  productionLineId?: string | null;
  productionLineName?: string | null;
  installedAt?: string | null;
  operationStartAt?: string | null;
  usefulLifeYears?: number | null;
  residualValue?: number | null;
  parentAssetId?: string | null;
  plcRef?: string | null;
  controllerRef?: string | null;
  gatewayRef?: string | null;
  operatingSpecs?: string | null;
  designCapacity?: string | null;
  energyKw?: number | null;
  energyKwhPerHour?: number | null;
  criticality?: string;
  conditionGrade?: string | null;
  conditionScore?: number | null;
  lastAssessedAt?: string | null;
  locationChangedAt?: string | null;
  purchasePrice?: number;
  supplier?: string | null;
  notes?: string | null;
  /** Computed lifecycle figures. */
  downtimeMinutes?: number;
  mtbfHours?: number | null;
  mttrMinutes?: number | null;
  maintenanceCost?: number;
  energyCost?: number;
  remainingLifeHours?: number | null;
  lifeUsedPercent?: number | null;
  openPmPlans?: number;
  sensorAlarms?: number;
  lastSeenAt?: string | null;
  liveStatus?: string | null;
}

export interface MachineComponent {
  id: string; assetId: string; parentComponentId: string | null; name: string; code: string | null;
  serialNumber: string | null; status: string; installedAt: string | null; notes: string | null; createdAt: string;
}
export interface MachineConnection {
  id: string; assetId: string; connectionType: string; name: string; reference: string | null;
  protocol: string | null; endpoint: string | null; isActive: boolean; lastSeenAt: string | null;
  notes: string | null; createdAt: string; updatedAt: string;
}
export interface MachineSensor {
  id: string; assetId: string; connectionId: string | null; sensorCode: string; name: string;
  signalType: string; unit: string | null; minValue: number | null; maxValue: number | null;
  alarmLow: number | null; alarmHigh: number | null; samplingSeconds: number | null;
  isActive: boolean; lastValue: number | null; lastStatus: string | null; lastSeenAt: string | null;
  notes: string | null; createdAt: string;
}
export interface MachineOperatingLimit {
  id: string; assetId: string; parameter: string; targetValue: number | null; minValue: number | null;
  maxValue: number | null; unit: string | null; isCritical: boolean; notes: string | null; createdAt: string;
}
export interface MachineEnergyLog {
  id: string; assetId: string; readingAt: string; kwh: number; cost: number; source: string | null;
  notes: string | null; createdAt: string;
}
export interface MachineComplianceRecord {
  id: string; assetId: string; recordType: string; reference: string | null; performedAt: string | null;
  dueAt: string | null; result: string; certificateRef: string | null; performedBy: string | null;
  attachmentUrl: string | null; notes: string | null; createdAt: string;
}
export interface MachineTransferHistory {
  id: string; assetId: string; fromSiteId: string | null; toSiteId: string | null;
  fromWorkCenterId: string | null; toWorkCenterId: string | null; fromLineId: string | null; toLineId: string | null;
  transferredAt: string; transferredBy: string | null; reason: string | null; notes: string | null;
}
export interface MachineConditionAssessment {
  id: string; assetId: string; assessedAt: string; conditionScore: number | null; grade: string | null;
  remainingLifeHours: number | null; notes: string | null; assessedBy: string | null;
}

export interface UpdateMachineAssetDTO {
  siteId?: string | null; departmentId?: string | null; productionLineId?: string | null;
  installedAt?: string | null; operationStartAt?: string | null; usefulLifeYears?: number | null;
  residualValue?: number | null; plcRef?: string | null; controllerRef?: string | null; gatewayRef?: string | null;
  operatingSpecs?: string | null; designCapacity?: string | null; energyKw?: number | null;
  energyKwhPerHour?: number | null; criticality?: string; conditionGrade?: string | null;
  conditionScore?: number | null; nameplateJson?: string | null; notes?: string | null;
  status?: 'ACTIVE' | 'IDLE' | 'MAINTENANCE' | 'OUT_OF_SERVICE' | 'RETIRED';
}

export interface SaveMachineChildDTOBase { id?: string; assetId: string }
export interface SaveMachineComponentDTO extends SaveMachineChildDTOBase {
  parentComponentId?: string; name: string; code?: string; serialNumber?: string; status?: string; installedAt?: string; notes?: string;
}
export interface SaveMachineConnectionDTO extends SaveMachineChildDTOBase {
  connectionType?: 'PLC' | 'CONTROLLER' | 'GATEWAY';
  name: string; reference?: string; protocol?: string; endpoint?: string; isActive?: boolean; lastSeenAt?: string; notes?: string;
}
export interface SaveMachineSensorDTO extends SaveMachineChildDTOBase {
  connectionId?: string; sensorCode: string; name: string; signalType?: string; unit?: string;
  minValue?: number; maxValue?: number; alarmLow?: number; alarmHigh?: number; samplingSeconds?: number;
  isActive?: boolean; notes?: string;
}
export interface RecordMachineSensorReadingDTO {
  sensorId: string; value: number; recordedAt?: string; source?: string;
}
export interface SaveMachineOperatingLimitDTO extends SaveMachineChildDTOBase {
  parameter: string; targetValue?: number; minValue?: number; maxValue?: number; unit?: string; isCritical?: boolean; notes?: string;
}
export interface RecordMachineEnergyDTO {
  assetId: string; readingAt?: string; kwh: number; cost?: number; source?: string; notes?: string;
}
export interface SaveMachineComplianceDTO extends SaveMachineChildDTOBase {
  recordType?: 'CALIBRATION' | 'INSPECTION' | 'SAFETY';
  reference?: string; performedAt?: string; dueAt?: string; result?: 'PASS' | 'FAIL' | 'CONDITIONAL';
  certificateRef?: string; performedBy?: string; attachmentUrl?: string; notes?: string;
}
export interface TransferMachineDTO {
  assetId: string; toSiteId?: string | null; toWorkCenterId?: string | null; toLineId?: string | null;
  reason?: string; notes?: string;
}
export interface AssessMachineConditionDTO {
  assetId: string; conditionScore?: number; grade?: string; remainingLifeHours?: number; notes?: string;
}
export interface MachinePredictiveInsight {
  assetId: string; code: string; name: string; riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  score: number; confidence: number; dataSufficiency: boolean; factors: string[];
  recommendedAction: string; generatedAt: string;
  /** Predictions never create or approve maintenance orders automatically. */
  createsWorkOrder: false;
}
export interface MachineDetail extends MachineAssetRow {
  components: MachineComponent[];
  connections: MachineConnection[];
  sensors: MachineSensor[];
  limits: MachineOperatingLimit[];
  energyLogs: MachineEnergyLog[];
  compliance: MachineComplianceRecord[];
  transfers: MachineTransferHistory[];
  assessments: MachineConditionAssessment[];
  pmPlans: Array<{ id: string; name: string; nextDueDate: string | null; estimatedDurationMin: number | null; status: string }>;
  breakdowns: Array<{ id: string; reportNumber: string; reportedAt: string; description: string; severity: string; status: string }>;
  spareParts: Array<{ id: string; code: string; name: string; stockQty: number; unit: string }>;
  predictive: MachinePredictiveInsight;
}

export interface OeeAnalyticsResult {
  centers: OeeWorkCenterRow[];
  period: { from: string; to: string };
  periodNote: string;
}

/** HR attendance reconciliation for operators assigned to operations. */
export interface OperatorLaborRow {
  operatorId: string;
  operatorName: string;
  operationsCount: number;
  plannedMinutes: number;
  actualMinutes: number;
  /** Worked minutes recorded in HR attendance on operation dates. */
  attendanceMinutes: number;
  /** Minutes logged per-operation in production_operation_labor. */
  loggedMinutes: number;
  /** actual − attendance: positive means production logged beyond attendance. */
  varianceMinutes: number;
}

/** Per-day reconciliation: operation labor log vs HR attendance punches. */
export interface OperatorLaborDailyRow {
  operatorId: string;
  operatorName: string;
  workDate: string;
  /** Minutes logged on production operations that day. */
  operationMinutes: number;
  /** worked_minutes recorded in HR attendance for that date (0 if absent). */
  attendanceMinutes: number;
  checkInAt: string | null;
  checkOutAt: string | null;
}

/** What-if inputs for schedule simulation — nothing is persisted. */
export interface ProductionScheduleOptions {
  /** Orders to exclude from the simulated schedule. */
  excludeOrderIds?: string[];
  /** Scale factor applied to planned minutes (e.g. 1.2 = 20% slower). */
  minutesScale?: number;
  /** Advanced mode: subtract scheduled maintenance windows (CMMS PM plans +
   *  manufacturing_maintenance) from per-center daily capacity and attach
   *  alternative-center suggestions to each row. */
  aps?: boolean;
  /** Restrict the simulated schedule to one factory (site). */
  siteId?: string;
}

/** One row of the scrap & rework registry (quality disposition log). */
export interface ScrapReworkEntry {
  checkId: string;
  productionOrderId: string;
  orderNumber: string;
  orderStatus: ProductionOrderStatus;
  productId: string;
  productName: string;
  branchId: string | null;
  branchName: string | null;
  inspectionType: 'INCOMING' | 'IN_PROCESS' | 'FINAL';
  result: 'PASS' | 'FAIL' | 'PENDING' | 'CONDITIONAL';
  quantityInspected: number;
  quantityAccepted: number;
  quantityRejected: number;
  /** Rejected quantity still awaiting a disposition decision. */
  pendingQty: number;
  disposition: 'NONE' | 'ACCEPT' | 'SCRAP' | 'REWORK' | 'RETURN';
  dispositionQty: number;
  dispositionAt: string | null;
  notes: string | null;
  defects: QualityCheckDefect[];
  /** Posted scrap loss value (ledger Dr 5201) for SCRAP dispositions. */
  scrapCost: number;
  /** Value returned to WIP (ledger Dr 1205) for REWORK dispositions. */
  reworkValue: number;
  reworkOrderId: string | null;
  reworkOrderNumber: string | null;
  reworkOrderStatus: ProductionOrderStatus | null;
  createdAt: string;
}

/** Root-cause aggregation across scrapped/reworked quantities. */
export interface ScrapCauseAnalysisRow {
  defectCodeId: string;
  defectCode: string;
  defectName: string;
  scrapQty: number;
  reworkQty: number;
  totalQty: number;
  checksCount: number;
}

export interface ScrapReworkReport {
  /** Checks that already have a disposition or rejected quantity. */
  entries: ScrapReworkEntry[];
  /** Rejected quantities still awaiting a quality decision. */
  pending: ScrapReworkEntry[];
  causeAnalysis: ScrapCauseAnalysisRow[];
  totals: {
    scrapQty: number;
    scrapCost: number;
    reworkQty: number;
    reworkValue: number;
    returnQty: number;
    pendingQty: number;
    pendingChecks: number;
  };
}

/** Daily production snapshot for the manufacturing overview dashboard. */
export interface DailyProductionSnapshot {
  date: string;
  /** Remaining quantity of orders due today (planned target). */
  targetQty: number;
  ordersDueToday: number;
  /** Good output received into stock today (product batches). */
  producedQty: number;
  ordersRunning: number;
  downtimeEvents: number;
  downtimeMinutes: number;
  scrapQtyToday: number;
  progressPercent: number | null;
  byProduct: Array<{ productName: string; qty: number }>;
  byShift: Array<{
    shiftName: string;
    producedQty: number;
    goodQty: number;
    scrapQty: number;
    downtimeMinutes: number;
  }>;
}

/** One finished-goods receipt (product batch) for the receipt registry. */
export interface ProductionReceiptRow {
  batchId: string;
  batchNumber: string;
  productId: string;
  productName: string;
  orderId: string;
  orderNumber: string;
  orderStatus: ProductionOrderStatus;
  quantity: number;
  quantityRemaining: number;
  warehouseId: string | null;
  warehouseName: string | null;
  productionDate: string | null;
  receivedDate: string | null;
  qcHeldQty: number;
  qualityCertificateRef?: string | null;
  createdAt: string;
}

/** Optional receipt details for completeOrder: units produced but not
 * received as good output (rejected → scrap record, reworked → rework order). */
export interface ProductionReceiptDetails {
  rejectedQuantity?: number;
  reworkQuantity?: number;
  notes?: string;
  /** Warehouse to receive into (defaults to the order warehouse). */
  warehouseId?: string;
  /** Storage location inside that warehouse. */
  locationId?: string;
  /** Serial numbers of finished units that require them. */
  serialNumbers?: string[];
  /** Client-generated key: the same submission can never post twice. */
  idempotencyKey?: string;
  /** Quality certificate reference linked to the produced batch. */
  certificateRef?: string;
  /** Justification for an approved over-receipt (requires manufacturing.orders.approve, max 5%). */
  overrideReason?: string;
}

/** A business document linked to a production order (detail-page related tab). */
export interface ProductionOrderRelatedDocument {
  kind: 'SALES_ORDER' | 'GOODS_RECEIPT' | 'PURCHASE_INVOICE' | 'REWORK_ORDER';
  id: string;
  number: string;
  label: string;
  status: string | null;
}

// ── OEE depth: six big losses, ideal cycle master, MTBF/MTTR, trend, target ──

export type SixBigLoss =
  | 'BREAKDOWN' | 'SETUP_ADJUSTMENT' | 'MINOR_STOPS'
  | 'REDUCED_SPEED' | 'STARTUP_REJECTS' | 'PRODUCTION_REJECTS';

export const SIX_BIG_LOSSES: SixBigLoss[] = [
  'BREAKDOWN', 'SETUP_ADJUSTMENT', 'MINOR_STOPS', 'REDUCED_SPEED', 'STARTUP_REJECTS', 'PRODUCTION_REJECTS',
];

export interface IdealCycleTimeRow {
  id: string;
  productId: string;
  productName?: string | null;
  workCenterId: string;
  workCenterName?: string | null;
  idealCycleMinutes: number;
  updatedAt?: string | null;
}

export interface SetIdealCycleTimeDTO {
  productId: string;
  workCenterId: string;
  idealCycleMinutes: number;
}

export interface DowntimeReasonCode {
  id: string;
  parentId: string | null;
  code: string;
  name: string;
  lossCategory: SixBigLoss | null;
  downtimeType: DowntimeType | null;
  isActive: boolean;
  sortOrder: number;
}

export interface SaveDowntimeReasonCodeDTO {
  id?: string;
  parentId?: string | null;
  code: string;
  name: string;
  lossCategory?: SixBigLoss | null;
  downtimeType?: DowntimeType | null;
  isActive?: boolean;
  sortOrder?: number;
}

export interface OeeLossParetoRow {
  loss: SixBigLoss;
  minutes: number;
  percent: number;
  cumulativePercent: number;
}

export interface OeeLossesResult {
  period: { from: string; to: string };
  totalMinutes: number;
  rows: OeeLossParetoRow[];
}

export interface OeeReliabilityRow {
  workCenterId: string;
  code: string;
  name: string;
  failures: number;
  breakdownMinutes: number;
  /** Mean time between failures (operating minutes / failures); null when no failures. */
  mtbfMinutes: number | null;
  /** Mean time to repair (breakdown minutes / failures); null when no failures. */
  mttrMinutes: number | null;
}

export interface OeeTrendPoint {
  from: string;
  to: string;
  label: string;
  oeePercent: number | null;
  availabilityPercent: number | null;
  performancePercent: number | null;
  qualityPercent: number | null;
}

export interface OeeSettings {
  /** World-class/goal OEE; at or above is "good". */
  targetPercent: number;
  /** Below this is "critical"; between warn and target is "warning". */
  warnPercent: number;
}

export interface OeeAnalyticsRangeOptions extends OeeAnalyticsOptions {
  granularity?: 'DAY' | 'WEEK';
}

// ---------------------------------------------------------------------------
// Multi-level MRP (additive)
// ---------------------------------------------------------------------------

export interface BomLevelLine {
  bomItemId: string;
  componentProductId: string;
  componentName: string;
  /** Per-unit required quantity including waste. */
  unitQty: number;
  /** Preparation/scrap loss percent declared on the BOM line. */
  wastePercent: number;
  isPhantom: boolean;
  /** Component's own ACTIVE BOM id, null for purchased/raw items. */
  subBomId: string | null;
  unit?: string;
}

export type MrpLotRule = 'LOT_FOR_LOT' | 'FIXED_QTY' | 'MIN_MAX_MULTIPLE';

export interface MrpProductPolicy {
  productId: string;
  lotRule: MrpLotRule;
  fixedQty: number | null;
  minQty: number | null;
  maxQty: number | null;
  multipleQty: number | null;
  safetyStock: number;
}

export interface MrpPeg {
  kind: 'SALES' | 'MPS' | 'PARENT';
  /** Sales order number / MPS entry id / parent planned order id. */
  ref: string;
  label: string;
}

/** A planned production order produced by multi-level explosion. */
export interface MrpPlannedOrder {
  planId: string;
  parentPlanId: string | null;
  level: number;
  productId: string;
  productName: string;
  bomId: string;
  quantity: number;
  grossQty: number;
  onHandCovered: number;
  openOrdersCovered: number;
  warehouseId: string | null;
  neededBy: string | null;
  startBy: string | null;
  pegging: MrpPeg[];
  /** Sales order item this top-level order covers (level 0, SALES demand). */
  orderItemId?: string | null;
  /** Set once converted into a real production order. */
  productionOrderId?: string | null;
  /** Supervisor decision on this proposal (persisted in the saved run). */
  cancelled?: boolean;
  cancelReason?: string | null;
  decisionNote?: string | null;
  /** Derived exception messages (late start, overdue need date, …). */
  exceptions?: Array<{ code: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string }>;
}

export interface MrpNetMaterial {
  componentProductId: string;
  componentName: string;
  warehouseId: string;
  grossQty: number;
  /** ATP at planning time: actual stock − reserved (kept for compatibility). */
  onHandQty: number;
  /** Physical stock before reservations. */
  stockOnHandQty?: number;
  /** Quantity reserved by other documents. */
  reservedQty?: number;
  /** stockOnHand − reserved. */
  availableQty?: number;
  safetyStock: number;
  openPoQty: number;
  /** Open production-order quantity for this component. */
  openProductionQty?: number;
  netQty: number;
  /** After lot-sizing rounding. */
  plannedQty: number;
  lotRule: MrpLotRule;
  neededBy: string | null;
  leadTimeDays: number;
  orderByDate: string | null;
  /** Lot-sizing policy values used for this material. */
  minOrderQty?: number | null;
  multipleQty?: number | null;
  fixedOrderQty?: number | null;
  /** Highest preparation/scrap loss percent on the BOM lines driving this need. */
  wastePercent?: number;
  /** 1 / (1 − waste%) — required quantity multiplier already reflected in gross. */
  yieldFactor?: number;
  pegging: MrpPeg[];
  exceptions?: Array<{ code: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string }>;
}

export interface MrpRunApproval {
  status: 'DRAFT' | 'APPROVED';
  approvedBy?: string | null;
  approvedByName?: string | null;
  approvedAt?: string | null;
  note?: string | null;
}

export interface MrpRunParams {
  siteId?: string;
  includeMps?: boolean;
  includeOpenPurchaseOrders?: boolean;
  includeOpenProductionOrders?: boolean;
  notes?: string;
}

export interface MrpRunResult {
  plannedOrders: MrpPlannedOrder[];
  materials: MrpNetMaterial[];
  /** Review/approval state of this saved run. Absent on legacy runs = DRAFT. */
  approval?: MrpRunApproval;
}

export interface MrpRunRecord {
  id: string;
  runDate: string;
  siteId: string | null;
  params: MrpRunParams;
  plannedOrdersCount: number;
  materialNeedsCount: number;
  createdBy: string | null;
  createdAt: string;
  result?: MrpRunResult;
}
