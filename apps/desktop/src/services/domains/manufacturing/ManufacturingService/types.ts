export type BomStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type BomApprovalStatus = 'NONE' | 'PENDING' | 'APPROVED' | 'REJECTED';
export type ProductionOrderStatus = 'PLANNED' | 'RELEASED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
export type ProductionPriority = 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
export type ProductionMaterialStatus = 'PENDING' | 'ISSUED' | 'CONSUMED' | 'SHORTAGE';
export type ProductionOperationStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'SKIPPED';

export interface WorkCenter {
  id: string;
  code: string;
  name: string;
  description: string | null;
  costPerHour: number;
  overheadPerHour: number;
  capacityPerDay: number;
  branchId: string;
  productionLineId?: string | null;
  productionLineName?: string | null;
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
  notes: string | null;
  createdAt: string;
}

export interface BillOfMaterials {
  id: string;
  productId: string;
  productName?: string;
  /** Branch this BOM applies to; NULL means the recipe is shared by every branch. */
  branchId?: string | null;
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
  customerName: string | null;
  producedBatches: Array<{
    id: string; batchNumber: string; quantity: number; quantityRemaining: number;
    productionDate: string | null; receivedDate: string | null;
  }>;
  materials: Array<{
    componentProductId: string; componentName: string; quantity: number;
    supplierId: string | null; supplierName: string | null;
    goodsReceiptId: string | null; purchaseId: string | null;
    producedBatchId: string | null; producedBatchNumber: string | null;
  }>;
  operators: Array<{ employeeId: string; name: string; minutes: number }>;
  qualityChecks: Array<{
    id: string; inspectionType: string; result: string;
    quantityInspected: number; quantityAccepted: number; quantityRejected: number;
    disposition: string; dispositionQty: number;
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
  }>;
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

export interface DowntimeRecord {
  id: string;
  workCenterId: string | null;
  workCenterName?: string;
  operationId: string | null;
  productionOrderId: string | null;
  orderNumber?: string;
  minutes: number;
  reason: string | null;
  downtimeType: DowntimeType;
  /** Hierarchical reason code (downtime_reason_codes.id), when selected. */
  reasonCodeId?: string | null;
  cmmsBreakdownId: string | null;
  startedAt: string | null;
  endedAt: string | null;
  branchId: string | null;
  createdBy: string | null;
  createdAt: string;
}

export interface CreateDowntimeDTO {
  workCenterId?: string;
  operationId?: string;
  productionOrderId?: string;
  minutes: number;
  reason?: string;
  downtimeType?: DowntimeType;
  /** Optional hierarchical reason code (leaf or parent); fills reason/type when omitted. */
  reasonCodeId?: string;
  /** Optional link to a CMMS breakdown report (cmms_breakdowns.id). */
  cmmsBreakdownId?: string;
  startedAt?: string;
  endedAt?: string;
  branchId?: string;
}

export interface MaintenanceRecord {
  id: string;
  workCenterId: string | null;
  equipmentName: string;
  maintenanceType: 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE';
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  scheduledDate: string | null;
  completedDate: string | null;
  cost: number;
  notes: string | null;
  performedBy: string | null;
  branchId: string | null;
  /** Days between occurrences for PREVENTIVE records; null = one-off. */
  recurrenceIntervalDays: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateMaintenanceDTO {
  workCenterId?: string;
  equipmentName: string;
  maintenanceType?: 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE';
  scheduledDate?: string;
  notes?: string;
  branchId?: string;
  recurrenceIntervalDays?: number | null;
}

export interface UpdateMaintenanceDTO {
  status?: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  completedDate?: string;
  cost?: number;
  notes?: string | null;
  maintenanceType?: 'PREVENTIVE' | 'CORRECTIVE' | 'PREDICTIVE';
  recurrenceIntervalDays?: number | null;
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
  productionLineId?: string;
  /** PLC/SCADA/IoT tag identifying this machine to the telemetry gateway. */
  controllerRef?: string;
}

export interface UpdateWorkCenterDTO {
  code?: string;
  name?: string;
  description?: string | null;
  costPerHour?: number;
  overheadPerHour?: number;
  capacityPerDay?: number;
  productionLineId?: string | null;
  /** PLC/SCADA/IoT tag identifying this machine to the telemetry gateway. */
  controllerRef?: string | null;
  isActive?: boolean;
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
  /** When provided, replaces the whole component list (DRAFT only). */
  items?: CreateBomDTO['items'];
}

export interface CreateBomDTO {
  productId: string;
  name: string;
  version?: string;
  notes?: string;
  validFrom?: string;
  validTo?: string;
  items: Array<{ componentProductId: string; quantity: number; unit?: string; wastePercent?: number; substituteProductId?: string; notes?: string; isPhantom?: boolean }>;
  operations?: BomOperationInput[];
  requiresFinalQc?: boolean;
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
  createdAt: string;
}

/** Optional receipt details for completeOrder: units produced but not
 * received as good output (rejected → scrap record, reworked → rework order). */
export interface ProductionReceiptDetails {
  rejectedQuantity?: number;
  reworkQuantity?: number;
  notes?: string;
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
}

export interface MrpNetMaterial {
  componentProductId: string;
  componentName: string;
  warehouseId: string;
  grossQty: number;
  onHandQty: number;
  safetyStock: number;
  openPoQty: number;
  netQty: number;
  /** After lot-sizing rounding. */
  plannedQty: number;
  lotRule: MrpLotRule;
  neededBy: string | null;
  leadTimeDays: number;
  orderByDate: string | null;
  pegging: MrpPeg[];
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
