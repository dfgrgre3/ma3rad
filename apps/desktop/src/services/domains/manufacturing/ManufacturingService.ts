import { localDateString } from '../../../utils/shared/date';
import type { ConsumeMaterialOptions, ReturnMaterialOptions } from './ManufacturingService/productionOrders';
import type {
  ApsCapacityRow,
  BillOfMaterials,
  BomApproval,
  BomApproverRole,
  BomCostAnalysis,
  BomCycle,
  BomSimulation,
  BomSimulationItemChange,
  BomStockShortage,
  BomTreeNode,
  BomWhereUsedRow,
  EnergyConsumptionReport,
  ProductEnergyReport,
  BomOperation,
  BomOperationInput,
  CreateBomDTO,
  CreateDowntimeDTO,
  ClassifyDowntimeDTO,
  CorrectiveActionStatus,
  CreateMaintenanceDTO,
  CreateMpsEntryDTO,
  CreateProductionLineDTO,
  CreateProductionOrderDTO,
  CreateManufacturingRouteDTO,
  CreateProductionOrderFromSalesItemDTO,
  CreateQualityCheckDTO,
  CreateWorkCenterDTO,
  DailyProductionSnapshot,
  DowntimeAnalytics,
  DowntimeAutoSettings,
  DowntimeCorrectiveAction,
  DowntimeCorrectiveActionInput,
  DowntimeFilter,
  DowntimeParetoRow,
  DowntimePart,
  DowntimePartInput,
  DowntimeRecord,
  DowntimeReportRow,
  DowntimeScheduleImpact,
  MaintenanceRecord,
  MaintenancePlan,
  MaintenancePlanDueRow,
  MaintenancePart,
  MaintenanceTechnician,
  MaintenanceContract,
  MaintenanceReliabilityRow,
  MaintenanceCostRow,
  MaintenanceRecurringFailureRow,
  MaintenanceRcmPriorityRow,
  MaintenanceScheduleConflictRow,
  SaveMaintenancePlanDTO,
  SaveMaintenancePartDTO,
  SaveMaintenanceTechnicianDTO,
  SaveMaintenanceContractDTO,
  MachineAssetRow,
  MachineDetail,
  MachinePredictiveInsight,
  MachineComponent,
  MachineConnection,
  MachineSensor,
  MachineOperatingLimit,
  MachineEnergyLog,
  MachineComplianceRecord,
  MachineConditionAssessment,
  UpdateMachineAssetDTO,
  SaveMachineComponentDTO,
  SaveMachineConnectionDTO,
  SaveMachineSensorDTO,
  RecordMachineSensorReadingDTO,
  SaveMachineOperatingLimitDTO,
  RecordMachineEnergyDTO,
  SaveMachineComplianceDTO,
  TransferMachineDTO,
  AssessMachineConditionDTO,
  MpsEntry,
  ProductionCostReport,
  CostingSummary,
  CostDistributionRow,
  WipAgingRow,
  ProductProfitabilityRow,
  CostSimulationInput,
  CostSimulationResult,
  PeriodCostAdjustment,
  ProductionLine,
  ProductionOrder,
  ProductionOrderCost,
  ProductionOrderMaterial,
  ProductionOrderOperation,
  ProductionReceiptDetails,
  ProductionReceiptRow,
  ProductionOrderRelatedDocument,
  ManufacturingRoute,
  ManufacturingRouteOperation,
  QualityCheck,
  QualityDefectCode,
  QualitySpec,
  SaveQualitySpecDTO,
  SamplingPlan,
  SaveSamplingPlanDTO,
  ControlPlan,
  SaveControlPlanDTO,
  QualityReading,
  RecordQualityReadingDTO,
  SpcAnalysis,
  Ncr,
  NcrStatus,
  CreateNcrDTO,
  UpdateNcrDTO,
  Capa,
  CapaStatus,
  CreateCapaDTO,
  UpdateCapaDTO,
  QualityCertificate,
  CalibrationRecord,
  SaveCalibrationDTO,
  SupplierQualityScore,
  CostOfPoorQuality,
  QualityPerformanceRow,
  ScrapParetoRow,
  ScrapRateRow,
  ScrapThreshold,
  SaveScrapThresholdDTO,
  ScrapEarlyWarning,
  ReworkFollowup,
  SaveReworkFollowupDTO,
  OeeAnalyticsOptions,
  OeeAnalyticsResult,
  OperatorLaborDailyRow,
  OperatorLaborRow,
  ProductionScheduleOptions,
  SalesOrderProductionCandidate,
  MaterialTraceability,
  OrderTraceability,
  TraceabilitySearchHit,
  GenealogyMap,
  RecallSimulation,
  RecallRecord,
  RecallSourceInput,
  CreateRecallDTO,
  UpdateBomDTO,
  UpdateDowntimeDTO,
  UpdateMaintenanceDTO,
  UpdateProductionLineDTO,
  UpdateProductionOrderDTO,
  UpdateQualityCheckDTO,
  UpdateWorkCenterDTO,
  WorkCenterCapacity,
  WorkCenterCapacityHistory,
  WorkCenterDetail,
  WorkCenterResource,
  WorkCenterSkill,
  WorkCenterCalendarException,
  SaveWorkCenterResourceDTO,
  SaveWorkCenterSkillDTO,
  SaveWorkCenterCalendarExceptionDTO,
  WipOrder,
  WorkCenter,
  WorkCenterLoad,
} from './ManufacturingService/types';
import { ManufacturingContext } from './ManufacturingService/context';
import { WorkCentersModule } from './ManufacturingService/workCenters';
import { BomsModule } from './ManufacturingService/boms';
import { ProductionOrdersModule } from './ManufacturingService/productionOrders';
import { ManufacturingRoutesModule } from './ManufacturingService/routes';
import { QualityModule } from './ManufacturingService/quality';
import { MaintenanceModule } from './ManufacturingService/maintenance';
import { CostingModule } from './ManufacturingService/costing';
import { DowntimeModule } from './ManufacturingService/downtime';
import { OeeModule } from './ManufacturingService/oee';
import { CostingVarianceModule } from './ManufacturingService/costingVariance';
import type {
  IdealCycleTimeRow, SetIdealCycleTimeDTO, OeeSettings, OeeLossesResult, OeeReliabilityRow,
  OeeTrendPoint, OeeAnalyticsRangeOptions, DowntimeReasonCode, SaveDowntimeReasonCodeDTO,
} from './ManufacturingService/types';
import { EnergyModule } from './ManufacturingService/energy';
import { MachinesModule } from './ManufacturingService/machines';
import { MrpModule, type MrpPlan, type TimePhasedMrp } from './ManufacturingService/mrp';
import { TraceabilityModule } from './ManufacturingService/traceability';
import { HseModule, type HseIncident, type HseInspection, type HsePermit, type HseTraining } from './ManufacturingService/hse';
import { MachineMonitorModule } from './ManufacturingService/monitor';
import { ManufacturingSchedulingModule } from './ManufacturingService/scheduling';
import { ApsModule, type FiniteApsOptions, type FiniteApsResult } from './ManufacturingService/aps';
import { SubcontractingModule } from './ManufacturingService/subcontracting';
import { EngineeringChangesModule } from './ManufacturingService/engineeringChanges';
import { FirstArticleModule } from './ManufacturingService/firstArticle';
export type {
  TransferPriceMethod,
  TransferPriceRule,
  SaveTransferPriceRuleDTO,
  ResolvedTransferPrice,
  InterplantTransferSummary,
  InterplantTransfer,
  CreateInterplantTransferDTO,
  InterplantAnalytics,
} from './ManufacturingService/interplant';
import { InterplantModule } from './ManufacturingService/interplant';
import { BatchAssemblyModule } from './ManufacturingService/batchAssembly';
import { ManufacturingIntegrityModule, type ManufacturingIntegrityReport } from './ManufacturingService/integrity';
export type { BatchRecord, SerialAssembly, ManufacturingRecipe } from './ManufacturingService/batchAssembly';
import type {
  FactoryMonitorSnapshot,
  MachineGatewayConfig,
  MachineMonitorCard,
  MachineTelemetryEventInput,
  MachineTelemetryEventRow,
  OeeBreakdownRow,
} from './ManufacturingService/monitor';

export * from './ManufacturingService/types';
export type {
  FactoryMonitorSnapshot,
  MachineGatewayConfig,
  MachineLiveStatus,
  MachineMonitorCard,
  MachineMonitorOrder,
  MachineTelemetryEventInput,
  MachineTelemetryEventRow,
  OeeBreakdownRow,
} from './ManufacturingService/monitor';
export type { HseIncident, HseInspection, HsePermit, HseTraining } from './ManufacturingService/hse';
export type {
  FiniteApsOptions,
  FiniteApsResult,
  FiniteApsOperationRow,
  FiniteApsCenterLoad,
  ApsDispatchRule,
} from './ManufacturingService/aps';
export type {
  SchedulePlanSummary,
  SchedulePlan,
  ScheduleEntry,
  CreateSchedulePlanDTO,
  SchedulePlanVarianceRow,
} from './ManufacturingService/scheduling';
export type {
  SubcontractSummary,
  Subcontract,
  SubcontractMaterial,
  CreateSubcontractDTO,
  UpdateSubcontractDTO,
  SubcontractAnalytics,
} from './ManufacturingService/subcontracting';
export type {
  EcnStatus,
  EcnChangeType,
  EcnSummary,
  Ecn,
  EcnLine,
  CreateEcnDTO,
  UpdateEcnDTO,
} from './ManufacturingService/engineeringChanges';
export type {
  FaiStatus,
  FaiMeasurement,
  FaiMeasurementInput,
  FaiSummary,
  Fai,
  CreateFaiDTO,
} from './ManufacturingService/firstArticle';

/**
 * Manufacturing domain facade. Implementation is split across
 * ./ManufacturingService/* modules grouped by responsibility:
 *  - workCenters.ts       — work-center queries
 *  - boms.ts              — bill-of-materials queries
 *  - productionOrders.ts  — production order lifecycle + WIP valuation
 *  - quality.ts           — quality checks & dispositions
 *  - maintenance.ts       — equipment maintenance records
 *  - context.ts           — shared db/branch access, permission & audit guards
 *  - types.ts             — public DTO/entity types (re-exported above)
 */
export class ManufacturingService {
  private ctx = new ManufacturingContext();
  private workCenters = new WorkCentersModule(this.ctx);
  private boms = new BomsModule(this.ctx);
  private routes = new ManufacturingRoutesModule(this.ctx);
  private orders = new ProductionOrdersModule(this.ctx, this.boms, this.routes);
  private quality = new QualityModule(this.ctx, this.orders);
  private maintenance = new MaintenanceModule(this.ctx);
  private energy = new EnergyModule(this.ctx);
  private costing = new CostingModule(this.ctx, this.orders, this.energy);
  private downtime = new DowntimeModule(this.ctx);
  private oee = new OeeModule(this.ctx);
  private costingVariance = new CostingVarianceModule(this.ctx);
  private machines = new MachinesModule(this.ctx);
  private mrp = new MrpModule(this.ctx, this.boms, this.orders);
  private traceability = new TraceabilityModule(this.ctx, this.orders);
  private hse = new HseModule(this.ctx);
  private monitor = new MachineMonitorModule(this.ctx);
  private scheduling = new ManufacturingSchedulingModule(this.ctx, this.costing);
  private aps = new ApsModule(this.ctx);
  private subcontracting = new SubcontractingModule(this.ctx);
  private engineeringChanges = new EngineeringChangesModule(this.ctx);
  private firstArticle = new FirstArticleModule(this.ctx);
  private interplant = new InterplantModule(this.ctx);
  private batchAssembly = new BatchAssemblyModule(this.ctx);
  private integrity = new ManufacturingIntegrityModule(this.ctx);

  /**
   * Opens the automatic kitchen→production link for `fn`. Only the restaurant
   * kitchen flow uses it: the dish's own production calls then run without
   * demanding `manufacturing.*` permissions from the chef, while auditing the real
   * actor. See ManufacturingContext.runKitchenLink.
   */
  public runKitchenLink<T>(fn: () => T): T {
    return this.ctx.runKitchenLink(fn);
  }

  public async runKitchenLinkAsync<T>(fn: () => Promise<T>): Promise<T> {
    return this.ctx.runKitchenLinkAsync(fn);
  }

  // ── Work centers ──────────────────────────────────────────────────────────

  public getWorkCenters(branchId?: string, siteId?: string): WorkCenter[] {
    return this.workCenters.getWorkCenters(branchId, siteId);
  }

  public createWorkCenter(input: CreateWorkCenterDTO): WorkCenter {
    return this.workCenters.createWorkCenter(input);
  }

  public updateWorkCenter(id: string, input: UpdateWorkCenterDTO): WorkCenter {
    return this.workCenters.updateWorkCenter(id, input);
  }
  public getWorkCenterCapacity(workCenterId?: string): WorkCenterCapacity[] {
    return this.workCenters.getWorkCenterCapacity(workCenterId);
  }
  public getBottleneckWorkCenters(): WorkCenterCapacity[] {
    return this.workCenters.getBottleneckWorkCenters();
  }
  public getWorkCenterDetail(id: string): WorkCenterDetail {
    return this.workCenters.getWorkCenterDetail(id);
  }
  public getWorkCenterCapacityHistory(workCenterId: string): WorkCenterCapacityHistory[] {
    return this.workCenters.getWorkCenterCapacityHistory(workCenterId);
  }
  public saveWorkCenterResource(input: SaveWorkCenterResourceDTO): WorkCenterResource {
    return this.workCenters.saveWorkCenterResource(input);
  }
  public deleteWorkCenterResource(id: string): void {
    this.workCenters.deleteWorkCenterResource(id);
  }
  public saveWorkCenterSkill(input: SaveWorkCenterSkillDTO): WorkCenterSkill {
    return this.workCenters.saveWorkCenterSkill(input);
  }
  public deleteWorkCenterSkill(id: string): void {
    this.workCenters.deleteWorkCenterSkill(id);
  }
  public saveWorkCenterCalendarException(input: SaveWorkCenterCalendarExceptionDTO): WorkCenterCalendarException {
    return this.workCenters.saveWorkCenterCalendarException(input);
  }
  public deleteWorkCenterCalendarException(id: string): void {
    this.workCenters.deleteWorkCenterCalendarException(id);
  }

  // ── Production lines ──────────────────────────────────────────────────────

  public getProductionLines(branchId?: string, siteId?: string): ProductionLine[] {
    return this.workCenters.getProductionLines(branchId, siteId);
  }
  public createProductionLine(input: CreateProductionLineDTO): ProductionLine {
    return this.workCenters.createProductionLine(input);
  }
  public updateProductionLine(id: string, input: UpdateProductionLineDTO): ProductionLine {
    return this.workCenters.updateProductionLine(id, input);
  }

  // ── Bills of materials ────────────────────────────────────────────────────

  public getBoms(productId?: string, siteId?: string): BillOfMaterials[] {
    return this.boms.getBoms(productId, siteId);
  }
  public detectBomCycles(): BomCycle[] {
    return this.boms.detectBomCycles();
  }
  public getBomTree(bomId: string, quantity = 1): BomTreeNode {
    return this.boms.getBomTree(bomId, quantity);
  }
  public getWhereUsed(productId: string): BomWhereUsedRow[] {
    return this.boms.getWhereUsed(productId);
  }
  public validateBomStock(bomId: string, quantity = 1): BomStockShortage[] {
    return this.boms.validateBomStock(bomId, quantity);
  }
  public getBomCostAnalysis(bomId: string): BomCostAnalysis {
    return this.boms.getBomCostAnalysis(bomId);
  }
  public recalculateBomStandardCost(bomId: string): BillOfMaterials {
    return this.boms.recalculateBomStandardCost(bomId);
  }
  public simulateBomChange(bomId: string, changes: BomSimulationItemChange[], quantity = 1): BomSimulation {
    return this.boms.simulateBomChange(bomId, changes, quantity);
  }
  public getBomApprovals(bomId: string): BomApproval[] {
    return this.boms.getBomApprovals(bomId);
  }
  public decideBomApproval(bomId: string, role: BomApproverRole, decision: 'APPROVED' | 'REJECTED', comment?: string): BillOfMaterials {
    return this.boms.decideBomApproval(bomId, role, decision, comment);
  }

  public getBom(id: string): BillOfMaterials {
    return this.boms.getBom(id);
  }

  public async createBom(input: CreateBomDTO): Promise<BillOfMaterials> {
    return this.boms.createBom(input);
  }

  public activateBom(id: string): BillOfMaterials {
    return this.boms.activateBom(id);
  }

  /** Estimated material cost per BOM unit plus line breakdown. */
  public getBomCostEstimate(bomId: string) {
    return this.boms.getBomCostEstimate(bomId);
  }

  /** Critical components of active BOMs at/below stock thresholds. */
  public getBomStockAlerts() {
    return this.boms.getBomStockAlerts();
  }

  public archiveBom(id: string): BillOfMaterials {
    return this.boms.archiveBom(id);
  }

  /** Submit a DRAFT BOM for approval (read-only until reviewed). */
  public submitBomForApproval(id: string): BillOfMaterials {
    return this.boms.submitBomForApproval(id);
  }

  /** Approve a submitted BOM and activate it. */
  public approveBom(id: string): BillOfMaterials {
    return this.boms.approveBom(id);
  }

  /** Reject a submitted BOM back to DRAFT. */
  public rejectBom(id: string, reason?: string): BillOfMaterials {
    return this.boms.rejectBom(id, reason);
  }

  /** Edit a DRAFT BOM header and/or replace its components. */
  public async updateBom(id: string, input: UpdateBomDTO): Promise<BillOfMaterials> {
    return this.boms.updateBom(id, input);
  }

  /** Routing template of a BOM (operations copied into new production orders). */
  public getBomOperations(bomId: string): BomOperation[] {
    return this.boms.loadBomOperations(bomId);
  }

  /** Replace the routing template of a DRAFT BOM. */
  public async setBomOperations(bomId: string, operations: BomOperationInput[]): Promise<BomOperation[]> {
    return this.boms.setBomOperations(bomId, operations);
  }

  /** Approve a BOM routing template (freezes the operation sequence). */
  public approveBomRouting(bomId: string): BomOperation[] {
    return this.boms.approveBomRouting(bomId);
  }

  /** Explode a BOM into leaf-level material requirements for `quantity` units. */
  public getBomLeafRequirements(bomId: string, quantity = 1) {
    return this.boms.getBomLeafRequirements(bomId, quantity);
  }

  public getManufacturingRoutes(): ManufacturingRoute[] {
    return this.routes.getManufacturingRoutes();
  }

  public getManufacturingRoute(id: string): ManufacturingRoute & { operations: ManufacturingRouteOperation[] } {
    return this.routes.getManufacturingRoute(id);
  }

  public createManufacturingRoute(input: CreateManufacturingRouteDTO): ManufacturingRoute {
    return this.routes.createManufacturingRoute(input);
  }

  public async createManufacturingRouteRevision(id: string): Promise<ManufacturingRoute> {
    return this.routes.createManufacturingRouteRevision(id);
  }

  public async setManufacturingRouteOperations(id: string, operations: BomOperationInput[]): Promise<ManufacturingRouteOperation[]> {
    return this.routes.setManufacturingRouteOperations(id, operations);
  }

  public approveManufacturingRoute(id: string): ManufacturingRoute {
    return this.routes.approveManufacturingRoute(id);
  }

  public archiveManufacturingRoute(id: string): ManufacturingRoute {
    return this.routes.archiveManufacturingRoute(id);
  }

  public assignManufacturingRouteToBom(bomId: string, routeId: string | null): void {
    this.routes.assignManufacturingRouteToBom(bomId, routeId);
  }

  // ── Production orders ─────────────────────────────────────────────────────

  public getProductionOrders(branchId?: string, siteId?: string): ProductionOrder[] {
    return this.orders.getProductionOrders(branchId, siteId);
  }

  public getProductionOrder(id: string): ProductionOrder {
    return this.orders.getProductionOrder(id);
  }

  public async createProductionOrder(input: CreateProductionOrderDTO): Promise<ProductionOrder> {
    return this.orders.createProductionOrder(input);
  }

  /** Edit scheduling fields (priority, dates, notes) of a PLANNED order. */
  public updateProductionOrder(id: string, input: UpdateProductionOrderDTO): ProductionOrder {
    return this.orders.updateProductionOrder(id, input);
  }

  public async releaseOrder(id: string): Promise<ProductionOrder> {
    return this.orders.releaseOrder(id);
  }

  /** Send a planned order for approval (or re-request after rejection). */
  public requestOrderApproval(id: string): ProductionOrder {
    return this.orders.requestOrderApproval(id);
  }

  /** Approve a pending order — approver must differ from the creator. */
  public approveProductionOrder(id: string): ProductionOrder {
    return this.orders.approveProductionOrder(id);
  }

  /** Reject a pending approval request. */
  public rejectProductionOrder(id: string, reason?: string): ProductionOrder {
    return this.orders.rejectProductionOrder(id, reason);
  }

  /** Link a released production order to an operations shift without starting it. */
  public assignOrderToShift(orderId: string, operationShiftId: string | null): ProductionOrder {
    return this.orders.assignOrderToShift(orderId, operationShiftId);
  }

  public startOrder(id: string, operationShiftId?: string | null): ProductionOrder {
    return this.orders.startOrder(id, operationShiftId);
  }

  public async completeOperation(operationId: string, actualMinutes: number): Promise<ProductionOrderOperation> {
    return this.orders.completeOperation(operationId, actualMinutes);
  }

  /** Start a single pending operation (sequence enforced). */
  public startOperation(operationId: string): ProductionOrderOperation {
    return this.orders.startOperation(operationId);
  }

  /** Skip a pending operation without executing it. */
  public skipOperation(operationId: string, reason?: string): ProductionOrderOperation {
    return this.orders.skipOperation(operationId, reason);
  }

  /** Assign (or clear) the operator responsible for an operation. */
  public setOperationOperator(operationId: string, employeeId: string | null): ProductionOrderOperation {
    return this.orders.setOperationOperator(operationId, employeeId);
  }

  public async consumeMaterial(materialId: string, quantity: number, options?: ConsumeMaterialOptions): Promise<ProductionOrderMaterial> {
    return this.orders.consumeMaterial(materialId, quantity, options);
  }

  /** Return issued-but-unused material from the line back to the warehouse. */
  public async returnMaterial(materialId: string, quantity: number, notes?: string, options?: ReturnMaterialOptions): Promise<ProductionOrderMaterial> {
    return this.orders.returnMaterial(materialId, quantity, notes, options);
  }

  public getMaterialMovements(orderId: string): Array<Record<string, unknown>> {
    return this.orders.getMaterialMovements(orderId);
  }

  public async recordMaterialLoss(materialId: string, quantity: number, kind: 'DAMAGE' | 'LOSS', notes?: string): Promise<ProductionOrderMaterial> {
    return this.orders.recordMaterialLoss(materialId, quantity, kind, notes);
  }

  public async backflushOrderMaterials(orderId: string): Promise<{ issued: number; skipped: number }> {
    return this.orders.backflushOrderMaterials(orderId);
  }

  /** Receive produced output; omit quantity to complete the remaining amount. */
  public async completeOrder(id: string, outputQuantity?: number, details?: ProductionReceiptDetails): Promise<ProductionOrder> {
    return this.orders.completeOrder(id, outputQuantity, details);
  }

  public async reverseProductionReceipt(batchId: string, reason: string): Promise<ProductionOrder> {
    return this.orders.reverseProductionReceipt(batchId, reason);
  }

  /** Quantity of an order's output currently held pending final QC. */
  public getQcHeldQuantity(orderId: string): number {
    return this.orders.getQcHeldQuantity(orderId);
  }

  /** Create a PLANNED rework order for output rejected by a quality check. */
  public async createReworkOrder(sourceOrderId: string, quantity: number, options?: { qualityCheckId?: string; notes?: string }): Promise<ProductionOrder> {
    return this.orders.createReworkOrder(sourceOrderId, quantity, options);
  }

  /** Rework orders spawned from a given production order. */
  public getReworkOrders(sourceOrderId: string): ProductionOrder[] {
    return this.orders.getReworkOrders(sourceOrderId);
  }

  /** Live production-floor snapshot for released/in-progress orders. */
  public getProductionFloor(siteId?: string) {
    return this.orders.getProductionFloor(siteId);
  }

  /** Daily planned-vs-actual production snapshot for the overview dashboard. */
  public getDailyProductionSnapshot(date?: string, siteId?: string): DailyProductionSnapshot {
    return this.orders.getDailyProductionSnapshot(date, siteId);
  }

  /** Finished-goods receipt registry (product batches) with QC hold status. */
  public getProductionReceipts(limit?: number, siteId?: string): ProductionReceiptRow[] {
    return this.orders.getProductionReceipts(limit, siteId);
  }

  public getWipValuation(siteId?: string): { orders: WipOrder[]; totalMaterialCost: number; totalQuantity: number } {
    return this.orders.getWipValuation(siteId);
  }

  public async cancelOrder(id: string, reason?: string): Promise<ProductionOrder> {
    return this.orders.cancelOrder(id, reason);
  }

  /** Audit trail (order + child operation/material events) for the detail page. */
  public getAuditTrail(orderId: string) {
    return this.orders.getAuditTrail(orderId);
  }

  /** Linked business documents for the detail page's related-documents tab. */
  public getRelatedDocuments(orderId: string): ProductionOrderRelatedDocument[] {
    return this.orders.getRelatedDocuments(orderId);
  }

  // ── Sales-order linkage (make-to-order) ───────────────────────────────────

  /** Sales order items ready to be turned into production orders. */
  public getSalesOrderProductionCandidates(siteId?: string): SalesOrderProductionCandidate[] {
    return this.orders.getSalesOrderProductionCandidates(siteId);
  }

  /** Make-to-order overview: ordered/converted/produced/delivered per sales item. */
  public getSalesOrderProductionOverview(siteId?: string) {
    return this.orders.getSalesOrderProductionOverview(siteId);
  }

  /** Create a production order from a sales order item. */
  public async createProductionOrderFromSalesItem(
    orderItemId: string,
    input?: CreateProductionOrderFromSalesItemDTO
  ): Promise<ProductionOrder> {
    return this.orders.createProductionOrderFromSalesItem(orderItemId, input);
  }

  /** Production coverage progress for a sales order (manufactured items only). */
  public getSalesOrderProductionProgress(salesOrderId: string) {
    return this.orders.getSalesOrderProductionProgress(salesOrderId);
  }

  // ── Costing & capacity planning ───────────────────────────────────────────

  /** Actual incurred cost (materials consumed + labor) for one order. */
  public getProductionOrderCost(orderId: string): ProductionOrderCost {
    return this.costing.getProductionOrderCost(orderId);
  }

  /** Cost report across all non-cancelled production orders. */
  public getProductionCostReport(siteId?: string): ProductionCostReport {
    return this.costing.getProductionCostReport(siteId);
  }
  public getCostingSummary(siteId?: string): CostingSummary {
    return this.costing.getCostingSummary(siteId);
  }
  public getCostDistribution(siteId?: string): CostDistributionRow[] {
    return this.costing.getCostDistribution(siteId);
  }
  public getWipAging(siteId?: string): WipAgingRow[] {
    return this.costing.getWipAging(siteId);
  }
  public getProductProfitability(siteId?: string): ProductProfitabilityRow[] {
    return this.costing.getProductProfitability(siteId);
  }
  public simulateCostChange(input: CostSimulationInput): CostSimulationResult {
    return this.costing.simulateCostChange(input);
  }
  public getPeriodCostAdjustment(from: string, to: string): PeriodCostAdjustment {
    return this.costing.getPeriodCostAdjustment(from, to);
  }

  /** Per-work-center planned/actual load for active orders. */
  public getCapacityPlan(siteId?: string): WorkCenterLoad[] {
    return this.costing.getCapacityPlan(siteId);
  }

  /** Efficiency, labor variance and monthly output analytics. */
  public getManufacturingAnalytics(siteId?: string) {
    return this.costing.getManufacturingAnalytics(siteId);
  }

  /** Component shortages across active production orders. */
  public getMaterialShortages(siteId?: string) {
    return this.costing.getMaterialShortages(siteId);
  }

  /** Aggregated purchase suggestions from production shortages. */
  public getPurchaseSuggestions(siteId?: string) {
    return this.costing.getPurchaseSuggestions(siteId);
  }

  /** Create purchase requests covering production shortages (one per warehouse). */
  public createPurchaseRequestsFromShortages(input?: {
    warehouseId?: string;
    priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
    neededBy?: string;
  }) {
    return this.costing.createPurchaseRequestsFromShortages(input);
  }

  /** Queued operations per work center with estimated start/finish dates.
   *  Pass options (excludeOrderIds / minutesScale) for a what-if dry run;
   *  `aps: true` additionally nets out scheduled maintenance windows and
   *  attaches alternative-center suggestions per operation. */
  public getProductionSchedule(options?: ProductionScheduleOptions) {
    return this.costing.getProductionSchedule(options);
  }

  /** APS capacity report: scheduled vs net available minutes per work center
   *  over the horizon, with bottleneck flags and maintenance windows. */
  public getApsCapacityReport(horizonDays = 30, siteId?: string): ApsCapacityRow[] {
    return this.costing.getApsCapacityReport(horizonDays, siteId);
  }

  /** Finite-capacity APS: forward-loads operations into real center capacity
   *  (calendars, holidays, maintenance), respecting routing precedence,
   *  operators and changeover setup. What-if options never persist anything. */
  public getFiniteApsSchedule(options?: FiniteApsOptions): FiniteApsResult {
    return this.aps.getFiniteSchedule(options);
  }

  /** Metered utility consumption & cost per work center for a period.
   *  Defaults to the last 30 days; pass { from, to, siteId } to narrow. */
  public getEnergyConsumptionReport(options?: { from?: string; to?: string; siteId?: string }): EnergyConsumptionReport {
    return this.energy.getEnergyConsumptionReport(options);
  }

  /** Energy cost allocated to products via completed operation run minutes. */
  public getProductEnergyCost(options?: { from?: string; to?: string; siteId?: string }): ProductEnergyReport {
    return this.energy.getProductEnergyCost(options);
  }

  /** Metered energy cost of a single order over its activity window. */
  public getOrderEnergyCost(orderId: string) {
    return this.energy.getOrderEnergyCost(orderId);
  }

  /** Windowed OEE (availability × performance × quality) per work center.
   *  Pass { from, to } for a period analysis; defaults to the last 30 days. */
  public getOeeAnalytics(options?: OeeAnalyticsOptions): OeeAnalyticsResult {
    return this.oee.getOeeAnalytics(options);
  }

  /** CMMS asset register anchored on work centers (+ centers without assets). */
  public getMachineAssets(siteId?: string): MachineAssetRow[] {
    return this.machines.getMachineAssets(siteId);
  }
  public updateMachineAsset(assetId: string, input: UpdateMachineAssetDTO): MachineAssetRow {
    return this.machines.updateMachineAsset(assetId, input);
  }
  public getMachineDetail(assetId: string): MachineDetail {
    return this.machines.getMachineDetail(assetId);
  }
  public getPredictiveMaintenanceInsights(assetId?: string): MachinePredictiveInsight[] {
    return this.machines.getPredictiveMaintenanceInsights(assetId);
  }
  public saveMachineComponent(input: SaveMachineComponentDTO): MachineComponent {
    return this.machines.saveMachineComponent(input);
  }
  public deleteMachineComponent(id: string): void {
    this.machines.deleteMachineComponent(id);
  }
  public saveMachineConnection(input: SaveMachineConnectionDTO): MachineConnection {
    return this.machines.saveMachineConnection(input);
  }
  public deleteMachineConnection(id: string): void {
    this.machines.deleteMachineConnection(id);
  }
  public saveMachineSensor(input: SaveMachineSensorDTO): MachineSensor {
    return this.machines.saveMachineSensor(input);
  }
  public deleteMachineSensor(id: string): void {
    this.machines.deleteMachineSensor(id);
  }
  public recordMachineSensorReading(input: RecordMachineSensorReadingDTO): MachineSensor {
    return this.machines.recordMachineSensorReading(input);
  }
  public saveMachineOperatingLimit(input: SaveMachineOperatingLimitDTO): MachineOperatingLimit {
    return this.machines.saveMachineOperatingLimit(input);
  }
  public deleteMachineOperatingLimit(id: string): void {
    this.machines.deleteMachineOperatingLimit(id);
  }
  public recordMachineEnergy(input: RecordMachineEnergyDTO): MachineEnergyLog {
    return this.machines.recordMachineEnergy(input);
  }
  public saveMachineCompliance(input: SaveMachineComplianceDTO): MachineComplianceRecord {
    return this.machines.saveMachineCompliance(input);
  }
  public deleteMachineCompliance(id: string): void {
    this.machines.deleteMachineCompliance(id);
  }
  public transferMachine(input: TransferMachineDTO): MachineAssetRow {
    return this.machines.transferMachine(input);
  }
  public assessMachineCondition(input: AssessMachineConditionDTO): MachineConditionAssessment {
    return this.machines.assessMachineCondition(input);
  }

  /** Operator production minutes reconciled against HR attendance. */
  public getOperatorLaborSummary(siteId?: string): OperatorLaborRow[] {
    return this.costing.getOperatorLaborSummary(siteId);
  }

  /** Per-day operation labor vs attendance punches reconciliation. */
  public getOperatorLaborDaily(siteId?: string): OperatorLaborDailyRow[] {
    return this.costing.getOperatorLaborDaily(siteId);
  }

  // ── Multi-level MRP ───────────────────────────────────────────────────────
  public runMultiLevelMrp(...a: Parameters<MrpModule['runMultiLevelMrp']>) { return this.mrp.runMultiLevelMrp(...a); }
  public listMrpRuns(...a: Parameters<MrpModule['listMrpRuns']>) { return this.mrp.listMrpRuns(...a); }
  public getMrpRun(...a: Parameters<MrpModule['getMrpRun']>) { return this.mrp.getMrpRun(...a); }
  public createProductionOrdersFromRun(...a: Parameters<MrpModule['createProductionOrdersFromRun']>) { return this.mrp.createProductionOrdersFromRun(...a); }
  public approveMrpRun(...a: Parameters<MrpModule['approveMrpRun']>) { return this.mrp.approveMrpRun(...a); }
  public updateMrpProposal(...a: Parameters<MrpModule['updateMrpProposal']>) { return this.mrp.updateMrpProposal(...a); }
  public getProductPolicies() { return this.mrp.getProductPolicies(); }
  public setProductPolicy(...a: Parameters<MrpModule['setProductPolicy']>) { return this.mrp.setProductPolicy(...a); }
  public setBomItemPhantom(bomItemId: string, isPhantom: boolean): void { return this.boms.setBomItemPhantom(bomItemId, isPhantom); }

  // ── OEE depth ─────────────────────────────────────────────────────────────
  public getIdealCycleTimes(workCenterId?: string): IdealCycleTimeRow[] { return this.oee.getIdealCycleTimes(workCenterId); }
  public setIdealCycleTime(input: SetIdealCycleTimeDTO): IdealCycleTimeRow { return this.oee.setIdealCycleTime(input); }
  public deleteIdealCycleTime(id: string): void { return this.oee.deleteIdealCycleTime(id); }
  public getOeeSettings(): OeeSettings { return this.oee.getOeeSettings(); }
  public saveOeeSettings(input: OeeSettings): OeeSettings { return this.oee.saveOeeSettings(input); }
  public getOeeLosses(options?: OeeAnalyticsOptions): OeeLossesResult { return this.oee.getOeeLosses(options); }
  public getOeeReliability(options?: OeeAnalyticsOptions): OeeReliabilityRow[] { return this.oee.getOeeReliability(options); }
  public getOeeTrend(options?: OeeAnalyticsRangeOptions): OeeTrendPoint[] { return this.oee.getOeeTrend(options); }
  public getDowntimeReasonCodes(includeInactive = false): DowntimeReasonCode[] { return this.downtime.getReasonCodes(includeInactive); }
  public saveDowntimeReasonCode(input: SaveDowntimeReasonCodeDTO): Promise<DowntimeReasonCode> { return this.downtime.saveReasonCode(input); }

  // ── Standard cost / variance decomposition ────────────────────────────────
  public freezeStandardCost(productId: string) { return this.costingVariance.freezeStandardCost(productId); }
  public rollupStandardCost(productId: string) { return this.costingVariance.rollupStandardCost(productId); }
  public listStandardCosts() { return this.costingVariance.listStandardCosts(); }
  public getVarianceDecomposition(siteId?: string) { return this.costingVariance.getVarianceDecomposition(siteId); }

  // ── Downtime ──────────────────────────────────────────────────────────────

  public recordDowntime(input: CreateDowntimeDTO): Promise<DowntimeRecord> {
    return this.downtime.recordDowntime(input);
  }

  public getDowntimeRecords(filter?: DowntimeFilter): DowntimeRecord[] {
    return this.downtime.getDowntimeRecords(filter);
  }
  public updateDowntime(id: string, input: UpdateDowntimeDTO): DowntimeRecord {
    return this.downtime.updateDowntime(id, input);
  }
  public classifyDowntime(id: string, input: ClassifyDowntimeDTO): DowntimeRecord {
    return this.downtime.classifyDowntime(id, input);
  }
  public requestDowntimeClassification(id: string): DowntimeRecord {
    return this.downtime.requestClassification(id);
  }
  public cancelDowntime(id: string, reason: string): DowntimeRecord {
    return this.downtime.cancelDowntime(id, reason);
  }
  public linkDowntimeToMaintenance(downtimeId: string, maintenanceId: string | null): DowntimeRecord {
    return this.downtime.linkDowntimeToMaintenance(downtimeId, maintenanceId);
  }
  public getDowntimeParts(downtimeId: string): DowntimePart[] {
    return this.downtime.getDowntimeParts(downtimeId);
  }
  public replaceDowntimeParts(downtimeId: string, parts: DowntimePartInput[]): DowntimePart[] {
    return this.downtime.replaceDowntimeParts(downtimeId, parts);
  }
  public getDowntimeCorrectiveActions(downtimeId?: string): DowntimeCorrectiveAction[] {
    return this.downtime.getCorrectiveActions(downtimeId);
  }
  public replaceDowntimeCorrectiveActions(downtimeId: string, actions: DowntimeCorrectiveActionInput[]): DowntimeCorrectiveAction[] {
    return this.downtime.replaceCorrectiveActions(downtimeId, actions);
  }
  public updateDowntimeCorrectiveAction(actionId: string, status: CorrectiveActionStatus, notes?: string): DowntimeCorrectiveAction {
    return this.downtime.updateCorrectiveActionStatus(actionId, status, notes);
  }
  public getDowntimePareto(filter?: DowntimeFilter): DowntimeParetoRow[] {
    return this.downtime.getDowntimePareto(filter);
  }
  public getRecurringDowntimeReasons(minEvents = 3, filter?: DowntimeFilter): DowntimeParetoRow[] {
    return this.downtime.getRecurringDowntimeReasons(minEvents, filter);
  }
  public getDowntimeAnalytics(filter?: DowntimeFilter): DowntimeAnalytics {
    return this.downtime.getDowntimeAnalytics(filter);
  }
  public getDowntimeReport(filter?: DowntimeFilter): DowntimeReportRow[] {
    return this.downtime.getDowntimeReport(filter);
  }
  public getDowntimeScheduleImpact(downtimeId: string): DowntimeScheduleImpact | null {
    return this.downtime.getScheduleImpact(downtimeId);
  }
  public getDowntimeAutoSettings(): DowntimeAutoSettings {
    return this.downtime.getAutoSettings();
  }
  public saveDowntimeAutoSettings(input: Partial<DowntimeAutoSettings>): DowntimeAutoSettings {
    return this.downtime.saveAutoSettings(input);
  }
  public detectAutomaticDowntime(options?: { workCenterId?: string }): Promise<DowntimeRecord[]> {
    return this.downtime.detectAutomaticDowntime(options);
  }

  // ── MRP (materials requirements planning) ─────────────────────────────────

  /** Planned production + netted material needs from uncovered sales demand. */
  public getMrpPlan(siteId?: string): MrpPlan {
    return this.mrp.getMrpPlan(siteId);
  }

  /** Convert uncovered sales-order candidates into planned production orders. */
  public createProductionOrdersFromMrp(input?: {
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    notes?: string;
    siteId?: string;
    siteIdByOrderItem?: Record<string, string>;
  }) {
    return this.mrp.createProductionOrdersFromMrp(input);
  }

  /** Convert MRP material needs into purchase requests (lead-time aware). */
  public createPurchaseRequestsFromMrp(input?: {
    priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
    warehouseId?: string;
  }) {
    return this.mrp.createPurchaseRequestsFromMrp(input);
  }

  /**
   * Convert MRP material needs directly into DRAFT purchase orders grouped by
   * supplier+warehouse (needs without a resolvable supplier are skipped).
   */
  public createPurchaseOrdersFromMrp(input?: { warehouseId?: string }) {
    return this.mrp.createPurchaseOrdersFromMrp(input);
  }

  // ── Master Production Schedule (MPS) & time-phased MRP ────────────────────

  /** Independent production demand entries feeding the time-phased MRP. */
  public getMpsEntries(status?: 'OPEN' | 'CANCELLED', siteId?: string): MpsEntry[] {
    return this.mrp.getMpsEntries(status, siteId);
  }

  public createMpsEntry(input: CreateMpsEntryDTO): Promise<MpsEntry> {
    return this.mrp.createMpsEntry(input);
  }

  public cancelMpsEntry(id: string): Promise<MpsEntry> {
    return this.mrp.cancelMpsEntry(id);
  }

  /** Weekly-bucketed MRP: sales + MPS demand exploded through BOMs, netted
   *  against ATP bucket-by-bucket into planned production and purchase needs. */
  public getTimePhasedMrp(weeks = 8, siteId?: string): TimePhasedMrp {
    return this.mrp.getTimePhasedMrp(weeks, siteId);
  }

  // ── Traceability (lot genealogy) ──────────────────────────────────────────

  /** Forward traceability: order → raw materials/suppliers → batches → QC → customer. */
  public getOrderTraceability(orderId: string): OrderTraceability {
    return this.traceability.getOrderTraceability(orderId);
  }

  /** Backward traceability: raw GRN/purchase/supplier/batch → finished batches. */
  public getMaterialTraceability(filter: {
    goodsReceiptId?: string;
    purchaseId?: string;
    supplierId?: string;
    productBatchId?: string;
  }): MaterialTraceability[] {
    return this.traceability.getMaterialTraceability(filter);
  }

  /** Unified investigation: seed lot/serial/order → siblings, quality, deviations, shared component lots. */
  public investigateGenealogy(input: Parameters<TraceabilityModule['investigateGenealogy']>[0]) {
    return this.traceability.investigateGenealogy(input);
  }
  public searchTraceability(term: string): TraceabilitySearchHit[] {
    return this.traceability.searchTraceability(term);
  }
  public getGenealogyMap(orderId: string): GenealogyMap {
    return this.traceability.getGenealogyMap(orderId);
  }
  public simulateRecall(input: RecallSourceInput): RecallSimulation {
    return this.traceability.simulateRecall(input);
  }
  public createRecallRecord(input: CreateRecallDTO): RecallRecord {
    return this.traceability.createRecallRecord(input);
  }
  public getRecallRecords(filter?: { status?: RecallRecord['status']; sourceType?: RecallRecord['sourceType'] }): RecallRecord[] {
    return this.traceability.getRecallRecords(filter);
  }
  public getRecallRecord(id: string): RecallRecord | null {
    return this.traceability.getRecallRecord(id);
  }
  public updateRecallStatus(id: string, status: RecallRecord['status'], notes?: string): RecallRecord {
    return this.traceability.updateRecallStatus(id, status, notes);
  }

  // ── HSE (health, safety & environment) ────────────────────────────────────

  public getHseIncidents(filter?: { status?: string; branchId?: string; siteId?: string }): HseIncident[] {
    return this.hse.getHseIncidents(filter);
  }
  public createHseIncident(input: Parameters<HseModule['createHseIncident']>[0]): Promise<HseIncident> {
    return this.hse.createHseIncident(input);
  }
  public updateHseIncidentStatus(id: string, status: 'OPEN' | 'INVESTIGATING' | 'CLOSED', correctiveAction?: string): Promise<HseIncident> {
    return this.hse.updateHseIncidentStatus(id, status, correctiveAction);
  }
  public getHsePermits(filter?: { status?: string; siteId?: string }): HsePermit[] {
    return this.hse.getHsePermits(filter);
  }
  public createHsePermit(input: Parameters<HseModule['createHsePermit']>[0]): Promise<HsePermit> {
    return this.hse.createHsePermit(input);
  }
  public approveHsePermit(id: string, conditions?: string): Promise<HsePermit> {
    return this.hse.approveHsePermit(id, conditions);
  }
  public cancelHsePermit(id: string): Promise<HsePermit> {
    return this.hse.cancelHsePermit(id);
  }
  public getHsePermitAlerts(withinDays = 7, siteId?: string) {
    return this.hse.getHsePermitAlerts(withinDays, siteId);
  }
  public getHseInspections(filter?: { result?: string; siteId?: string }): HseInspection[] {
    return this.hse.getHseInspections(filter);
  }
  public createHseInspection(input: Parameters<HseModule['createHseInspection']>[0]): Promise<HseInspection> {
    return this.hse.createHseInspection(input);
  }
  public getHseTrainings(filter?: { employeeId?: string; expiringWithinDays?: number; siteId?: string }): HseTraining[] {
    return this.hse.getHseTrainings(filter);
  }
  public createHseTraining(input: Parameters<HseModule['createHseTraining']>[0]): Promise<HseTraining> {
    return this.hse.createHseTraining(input);
  }
  public getRiskRegister(filter?: Parameters<HseModule['getRiskRegister']>[0]): ReturnType<HseModule['getRiskRegister']> {
    return this.hse.getRiskRegister(filter);
  }
  public saveRisk(input: Parameters<HseModule['saveRisk']>[0]): ReturnType<HseModule['saveRisk']> {
    return this.hse.saveRisk(input);
  }
  public getJsa(riskId?: string): ReturnType<HseModule['getJsa']> {
    return this.hse.getJsa(riskId);
  }
  public saveJsa(input: Parameters<HseModule['saveJsa']>[0]): ReturnType<HseModule['saveJsa']> {
    return this.hse.saveJsa(input);
  }
  public setWorkCenterPermitRequirement(workCenterId: string, permitType: string | null, riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'): ReturnType<HseModule['setWorkCenterPermitRequirement']> {
    return this.hse.setWorkCenterPermitRequirement(workCenterId, permitType, riskLevel);
  }
  public getLockoutTags(workCenterId?: string): ReturnType<HseModule['getLockoutTags']> {
    return this.hse.getLockoutTags(workCenterId);
  }
  public applyLockoutTag(input: Parameters<HseModule['applyLockoutTag']>[0]): ReturnType<HseModule['applyLockoutTag']> {
    return this.hse.applyLockoutTag(input);
  }
  public removeLockoutTag(id: string, notes?: string): ReturnType<HseModule['removeLockoutTag']> {
    return this.hse.removeLockoutTag(id, notes);
  }
  public getPpeItems(): ReturnType<HseModule['getPpeItems']> {
    return this.hse.getPpeItems();
  }
  public savePpeItem(input: Parameters<HseModule['savePpeItem']>[0]): ReturnType<HseModule['savePpeItem']> {
    return this.hse.savePpeItem(input);
  }
  public issuePpe(input: Parameters<HseModule['issuePpe']>[0]): ReturnType<HseModule['issuePpe']> {
    return this.hse.issuePpe(input);
  }
  public getPpeIssues(employeeId?: string): ReturnType<HseModule['getPpeIssues']> {
    return this.hse.getPpeIssues(employeeId);
  }
  public getPpeAlerts(withinDays = 30): ReturnType<HseModule['getPpeAlerts']> {
    return this.hse.getPpeAlerts(withinDays);
  }
  public getContractors(): ReturnType<HseModule['getContractors']> {
    return this.hse.getContractors();
  }
  public saveContractor(input: Parameters<HseModule['saveContractor']>[0]): ReturnType<HseModule['saveContractor']> {
    return this.hse.saveContractor(input);
  }
  public getVisitors(openOnly = false): ReturnType<HseModule['getVisitors']> {
    return this.hse.getVisitors(openOnly);
  }
  public checkInVisitor(input: Parameters<HseModule['checkInVisitor']>[0]): ReturnType<HseModule['checkInVisitor']> {
    return this.hse.checkInVisitor(input);
  }
  public checkOutVisitor(id: string): ReturnType<HseModule['checkOutVisitor']> {
    return this.hse.checkOutVisitor(id);
  }
  public getEmergencyPlans(): ReturnType<HseModule['getEmergencyPlans']> {
    return this.hse.getEmergencyPlans();
  }
  public saveEmergencyPlan(input: Parameters<HseModule['saveEmergencyPlan']>[0]): ReturnType<HseModule['saveEmergencyPlan']> {
    return this.hse.saveEmergencyPlan(input);
  }
  public getFireSystemTests(): ReturnType<HseModule['getFireSystemTests']> {
    return this.hse.getFireSystemTests();
  }
  public saveFireSystemTest(input: Parameters<HseModule['saveFireSystemTest']>[0]): ReturnType<HseModule['saveFireSystemTest']> {
    return this.hse.saveFireSystemTest(input);
  }
  public getEnvironmentalReadings(filter?: Parameters<HseModule['getEnvironmentalReadings']>[0]): ReturnType<HseModule['getEnvironmentalReadings']> {
    return this.hse.getEnvironmentalReadings(filter);
  }
  public saveEnvironmentalReading(input: Parameters<HseModule['saveEnvironmentalReading']>[0]): ReturnType<HseModule['saveEnvironmentalReading']> {
    return this.hse.saveEnvironmentalReading(input);
  }
  public getViolations(status?: string): ReturnType<HseModule['getViolations']> {
    return this.hse.getViolations(status);
  }
  public saveViolation(input: Parameters<HseModule['saveViolation']>[0]): ReturnType<HseModule['saveViolation']> {
    return this.hse.saveViolation(input);
  }
  public updateIncidentInvestigation(id: string, input: Parameters<HseModule['updateIncidentInvestigation']>[1]): ReturnType<HseModule['updateIncidentInvestigation']> {
    return this.hse.updateIncidentInvestigation(id, input);
  }
  public approveIncidentClosure(id: string, decision: 'APPROVED' | 'REJECTED', notes?: string): ReturnType<HseModule['approveIncidentClosure']> {
    return this.hse.approveIncidentClosure(id, decision, notes);
  }
  public getHseKpis(siteId?: string, hoursWorked?: number): ReturnType<HseModule['getHseKpis']> {
    return this.hse.getHseKpis(siteId, hoursWorked);
  }

  // ── Quality checks ────────────────────────────────────────────────────────

  public async createQualityCheck(input: CreateQualityCheckDTO): Promise<QualityCheck> {
    return await this.quality.createQualityCheck(input);
  }

  public getQualityCheck(id: string): QualityCheck {
    return this.quality.getQualityCheck(id);
  }

  public getQualityChecks(productionOrderId?: string, siteId?: string): QualityCheck[] {
    return this.quality.getQualityChecks(productionOrderId, siteId);
  }

  public async updateQualityCheck(id: string, input: UpdateQualityCheckDTO): Promise<QualityCheck> {
    return await this.quality.updateQualityCheck(id, input);
  }

  public async recordQualityDisposition(id: string, disposition: 'ACCEPT' | 'SCRAP' | 'REWORK' | 'RETURN', quantity: number, _notes?: string): Promise<QualityCheck> {
    return this.quality.recordQualityDisposition(id, disposition, quantity, _notes);
  }

  /** Defect-code catalog for quality root-cause tracking. */
  public getDefectCodes(includeInactive = false): QualityDefectCode[] {
    return this.quality.getDefectCodes(includeInactive);
  }

  public createDefectCode(input: { code: string; name: string; branchId?: string }): QualityDefectCode {
    return this.quality.createDefectCode(input);
  }

  public deactivateDefectCode(id: string): void {
    return this.quality.deactivateDefectCode(id);
  }

  /** Scrap & rework registry with costs, linked rework orders and root causes. */
  public getScrapReworkReport(siteId?: string) {
    return this.quality.getScrapReworkReport(siteId);
  }
  public approveScrapDisposition(qualityCheckId: string, notes?: string): QualityCheck {
    return this.quality.approveScrapDisposition(qualityCheckId, notes);
  }
  public getScrapPareto(siteId?: string): ScrapParetoRow[] {
    return this.quality.getScrapPareto(siteId);
  }
  public getScrapRateByScope(siteId?: string): ScrapRateRow[] {
    return this.quality.getScrapRateByScope(siteId);
  }
  public getRecurringScrapCauses(minEvents = 3, siteId?: string): ScrapParetoRow[] {
    return this.quality.getRecurringScrapCauses(minEvents, siteId);
  }
  public getScrapThresholds(): ScrapThreshold[] {
    return this.quality.getScrapThresholds();
  }
  public saveScrapThreshold(input: SaveScrapThresholdDTO): ScrapThreshold {
    return this.quality.saveScrapThreshold(input);
  }
  public deleteScrapThreshold(id: string): void {
    this.quality.deleteScrapThreshold(id);
  }
  public getScrapEarlyWarnings(siteId?: string): ScrapEarlyWarning[] {
    return this.quality.getScrapEarlyWarnings(siteId);
  }
  public linkScrapToCapa(qualityCheckId: string, capaId: string | null): QualityCheck {
    return this.quality.linkScrapToCapa(qualityCheckId, capaId);
  }
  public getReworkFollowups(qualityCheckId?: string): ReworkFollowup[] {
    return this.quality.getReworkFollowups(qualityCheckId);
  }
  public saveReworkFollowup(input: SaveReworkFollowupDTO): ReworkFollowup {
    return this.quality.saveReworkFollowup(input);
  }
  public getQualitySpecs(productId?: string, operationId?: string): QualitySpec[] {
    return this.quality.getQualitySpecs(productId, operationId);
  }
  public saveQualitySpec(input: SaveQualitySpecDTO): QualitySpec {
    return this.quality.saveQualitySpec(input);
  }
  public deleteQualitySpec(id: string): void {
    this.quality.deleteQualitySpec(id);
  }
  public getSamplingPlans(): SamplingPlan[] {
    return this.quality.getSamplingPlans();
  }
  public saveSamplingPlan(input: SaveSamplingPlanDTO): SamplingPlan {
    return this.quality.saveSamplingPlan(input);
  }
  public resolveSamplingPlan(lotSize: number, aql?: number): SamplingPlan | null {
    return this.quality.resolveSamplingPlan(lotSize, aql);
  }
  public getControlPlans(productId?: string): ControlPlan[] {
    return this.quality.getControlPlans(productId);
  }
  public saveControlPlan(input: SaveControlPlanDTO): ControlPlan {
    return this.quality.saveControlPlan(input);
  }
  public approveControlPlan(id: string): ControlPlan {
    return this.quality.approveControlPlan(id);
  }
  public getQualityReadings(qualityCheckId: string): QualityReading[] {
    return this.quality.getQualityReadings(qualityCheckId);
  }
  public recordQualityReadings(qualityCheckId: string, readings: RecordQualityReadingDTO[]): QualityReading[] {
    return this.quality.recordQualityReadings(qualityCheckId, readings);
  }
  public getSpcAnalysis(filter: { qualityCheckId?: string; specId?: string }): SpcAnalysis {
    return this.quality.getSpcAnalysis(filter);
  }
  public getNcrs(filter?: { status?: NcrStatus; productionOrderId?: string }): Ncr[] {
    return this.quality.getNcrs(filter);
  }
  public createNcr(input: CreateNcrDTO): Ncr {
    return this.quality.createNcr(input);
  }
  public updateNcr(id: string, input: UpdateNcrDTO): Ncr {
    return this.quality.updateNcr(id, input);
  }
  public getCapas(status?: CapaStatus): Capa[] {
    return this.quality.getCapas(status);
  }
  public createCapa(input: CreateCapaDTO): Capa {
    return this.quality.createCapa(input);
  }
  public updateCapa(id: string, input: UpdateCapaDTO): Capa {
    return this.quality.updateCapa(id, input);
  }
  public issueCertificate(productionOrderId: string, notes?: string): QualityCertificate {
    return this.quality.issueCertificate(productionOrderId, notes);
  }
  public getCertificates(productionOrderId?: string): QualityCertificate[] {
    return this.quality.getCertificates(productionOrderId);
  }
  public revokeCertificate(id: string, reason: string): QualityCertificate {
    return this.quality.revokeCertificate(id, reason);
  }
  public getCalibrationRecords(dueWithinDays?: number): CalibrationRecord[] {
    return this.quality.getCalibrationRecords(dueWithinDays);
  }
  public saveCalibrationRecord(input: SaveCalibrationDTO): CalibrationRecord {
    return this.quality.saveCalibrationRecord(input);
  }
  public getSupplierQualityScorecard(supplierId?: string): SupplierQualityScore[] {
    return this.quality.getSupplierQualityScorecard(supplierId);
  }
  public getCostOfPoorQuality(siteId?: string): CostOfPoorQuality {
    return this.quality.getCostOfPoorQuality(siteId);
  }
  public getQualityPerformance(siteId?: string): QualityPerformanceRow[] {
    return this.quality.getQualityPerformance(siteId);
  }
  public getQcHolds(productionOrderId?: string) {
    return this.quality.getQcHolds(productionOrderId);
  }
  public canReleaseOrderToStock(productionOrderId: string): { allowed: boolean; reasons: string[] } {
    return this.quality.canReleaseOrderToStock(productionOrderId);
  }

  // ── Maintenance ───────────────────────────────────────────────────────────

  public createMaintenance(input: CreateMaintenanceDTO): MaintenanceRecord {
    return this.maintenance.createMaintenance(input);
  }

  public getMaintenance(id: string): MaintenanceRecord {
    return this.maintenance.getMaintenance(id);
  }

  public getMaintenanceRecords(filters?: { status?: string; workCenterId?: string; siteId?: string }): MaintenanceRecord[] {
    return this.maintenance.getMaintenanceRecords(filters);
  }

  public async updateMaintenance(id: string, input: UpdateMaintenanceDTO): Promise<MaintenanceRecord> {
    return this.maintenance.updateMaintenance(id, input);
  }

  /** Overdue and upcoming preventive-maintenance schedules. */
  public getMaintenanceAlerts(withinDays = 7, siteId?: string): { overdue: MaintenanceRecord[]; dueSoon: MaintenanceRecord[] } {
    return this.maintenance.getMaintenanceAlerts(withinDays, siteId);
  }
  public getMaintenancePlans(siteId?: string): MaintenancePlan[] {
    return this.maintenance.getMaintenancePlans(siteId);
  }
  public saveMaintenancePlan(input: SaveMaintenancePlanDTO): MaintenancePlan {
    return this.maintenance.saveMaintenancePlan(input);
  }
  public deactivateMaintenancePlan(id: string): void {
    this.maintenance.deactivateMaintenancePlan(id);
  }
  public getDueMaintenancePlans(siteId?: string): MaintenancePlanDueRow[] {
    return this.maintenance.getDueMaintenancePlans(siteId);
  }
  public generateWorkOrderFromPlan(planId: string): MaintenanceRecord {
    return this.maintenance.generateWorkOrderFromPlan(planId);
  }
  public getMaintenanceParts(maintenanceId: string): MaintenancePart[] {
    return this.maintenance.getMaintenanceParts(maintenanceId);
  }
  public requestMaintenancePart(input: SaveMaintenancePartDTO): MaintenancePart {
    return this.maintenance.requestMaintenancePart(input);
  }
  public issueMaintenancePart(partId: string, issuedQty?: number): MaintenancePart {
    return this.maintenance.issueMaintenancePart(partId, issuedQty);
  }
  public getMaintenanceTechnicians(maintenanceId: string): MaintenanceTechnician[] {
    return this.maintenance.getMaintenanceTechnicians(maintenanceId);
  }
  public addMaintenanceTechnician(input: SaveMaintenanceTechnicianDTO): MaintenanceTechnician {
    return this.maintenance.addMaintenanceTechnician(input);
  }
  public getMaintenanceContracts(): MaintenanceContract[] {
    return this.maintenance.getMaintenanceContracts();
  }
  public saveMaintenanceContract(input: SaveMaintenanceContractDTO): MaintenanceContract {
    return this.maintenance.saveMaintenanceContract(input);
  }
  public approveMaintenanceCompletion(
    id: string,
    input: { releaseToProduction?: boolean; releaseCheckResult?: 'PASS' | 'CONDITIONAL' | 'FAIL'; effectivenessScore?: number; notes?: string },
  ): MaintenanceRecord {
    return this.maintenance.approveMaintenanceCompletion(id, input);
  }
  public getMaintenanceReliability(siteId?: string): MaintenanceReliabilityRow[] {
    return this.maintenance.getReliabilityMetrics(siteId);
  }
  public getMaintenanceCosts(siteId?: string): MaintenanceCostRow[] {
    return this.maintenance.getMaintenanceCosts(siteId);
  }
  public getRecurringFailures(siteId?: string): MaintenanceRecurringFailureRow[] {
    return this.maintenance.getRecurringFailures(siteId);
  }
  public getRcmPriorities(siteId?: string): MaintenanceRcmPriorityRow[] {
    return this.maintenance.getRcmPriorities(siteId);
  }
  public getMaintenanceScheduleConflicts(from: string, to: string, siteId?: string): MaintenanceScheduleConflictRow[] {
    return this.maintenance.getMaintenanceScheduleConflicts(from, to, siteId);
  }

  // ── Live machine monitoring (PLC/SCADA/IoT telemetry) ────────────────────

  /** Ingest telemetry events from gateways or operator screens. */
  public ingestMachineTelemetry(events: MachineTelemetryEventInput[]) {
    return this.monitor.ingestTelemetry(events);
  }

  /** Manual status report for a work center (runs through the telemetry pipeline). */
  public reportMachineStatus(workCenterId: string, input: {
    status: string;
    orderRef?: string;
    downtimeMinutes?: number;
    downtimeReason?: string;
    notes?: string;
  }): void {
    return this.monitor.reportMachineStatus(workCenterId, input);
  }

  /** Bind a PLC/IoT controller tag (controller_ref) to a work center. */
  public setWorkCenterControllerRef(workCenterId: string, controllerRef: string | null): void {
    return this.monitor.setWorkCenterControllerRef(workCenterId, controllerRef);
  }

  /** Gateway connection settings for the local machine telemetry gateway. */
  public getMachineGatewayConfig(): MachineGatewayConfig {
    return this.monitor.getGatewayConfig();
  }

  public async saveMachineGatewayConfig(input: {
    enabled?: boolean;
    url?: string;
    token?: string;
    pollSeconds?: number;
  }): Promise<MachineGatewayConfig> {
    return this.monitor.saveGatewayConfig(input);
  }

  /** Pull pending events from the configured gateway and ingest them. */
  public async pollMachineGateway(): Promise<{ polled: boolean; ingested: number; duplicates: number; unresolved: number; error: string | null }> {
    return this.monitor.pollMachineGateway();
  }

  /** Factory-wide live snapshot grouped by production line. */
  public getFactoryMonitorSnapshot(branchId?: string): FactoryMonitorSnapshot {
    const snapshot = this.monitor.getFactorySnapshot(branchId);
    // Enrich cards with today's per-center OEE.
    try {
      const oee = this.oee.getOeeAnalytics({ from: snapshot.today, to: snapshot.today });
      const byCenter = new Map(oee.centers.map((row) => [row.workCenterId, row]));
      const apply = (card: MachineMonitorCard) => {
        const row = byCenter.get(card.workCenterId);
        if (row) {
          card.oeeToday = {
            availabilityPercent: row.availabilityPercent,
            performancePercent: row.performancePercent,
            qualityPercent: row.qualityPercent,
            oeePercent: row.oeePercent,
          };
        }
      };
      snapshot.lines.forEach((line) => line.machines.forEach(apply));
      snapshot.unassignedMachines.forEach(apply);
    } catch (error) {
      console.warn('[manufacturing] Unable to enrich factory snapshot with OEE data.', error);
    }
    return snapshot;
  }

  /** Drill-down detail for a single machine. */
  public getMachineMonitorCard(workCenterId: string) {
    const detail = this.monitor.getMachineCard(workCenterId);
    try {
      const oee = this.oee.getOeeAnalytics({ from: localDateString(), to: localDateString() });
      const row = oee.centers.find((r) => r.workCenterId === workCenterId);
      if (row) {
        detail.card.oeeToday = {
          availabilityPercent: row.availabilityPercent,
          performancePercent: row.performancePercent,
          qualityPercent: row.qualityPercent,
          oeePercent: row.oeePercent,
        };
      }
    } catch (error) {
      console.warn('[manufacturing] Unable to enrich machine detail with OEE data.', error);
    }
    return detail;
  }

  public getMachineTelemetryEvents(filter?: {
    workCenterId?: string;
    controllerRef?: string;
    from?: string;
    to?: string;
    limit?: number;
  }): MachineTelemetryEventRow[] {
    return this.monitor.getTelemetryEvents(filter);
  }

  // ── Persisted APS schedule plans ─────────────────────────────────────────

  public getSchedulePlans(filter?: Parameters<ManufacturingSchedulingModule['getSchedulePlans']>[0]) {
    return this.scheduling.getSchedulePlans(filter);
  }

  public getSchedulePlan(id: string) {
    return this.scheduling.getSchedulePlan(id);
  }

  public async createSchedulePlan(input: Parameters<ManufacturingSchedulingModule['createSchedulePlan']>[0]) {
    return this.scheduling.createSchedulePlan(input);
  }

  public approveSchedulePlan(id: string, expectedVersion?: number) {
    return this.scheduling.approveSchedulePlan(id, expectedVersion);
  }

  public publishSchedulePlan(id: string) {
    return this.scheduling.publishSchedulePlan(id);
  }

  public archiveSchedulePlan(id: string) {
    return this.scheduling.archiveSchedulePlan(id);
  }

  public updateScheduleEntry(entryId: string, input: Parameters<ManufacturingSchedulingModule['updateScheduleEntry']>[1]) {
    return this.scheduling.updateScheduleEntry(entryId, input);
  }

  public rescheduleSchedulePlan(planId: string, options?: Parameters<ManufacturingSchedulingModule['rescheduleSchedulePlan']>[1]) {
    return this.scheduling.rescheduleSchedulePlan(planId, options);
  }

  public rescheduleWithReason(
    planId: string,
    reason: Parameters<ManufacturingSchedulingModule['rescheduleWithReason']>[1],
    detail?: Parameters<ManufacturingSchedulingModule['rescheduleWithReason']>[2],
  ) {
    return this.scheduling.rescheduleWithReason(planId, reason, detail);
  }

  public reschedulePlantPlans(options?: Parameters<ManufacturingSchedulingModule['reschedulePlantPlans']>[0]) {
    return this.scheduling.reschedulePlantPlans(options);
  }

  public async deleteScheduleEntry(entryId: string): Promise<void> {
    await this.scheduling.deleteScheduleEntry(entryId);
  }

  public getScheduleBoard(siteId?: string) {
    return this.scheduling.getScheduleBoard(siteId);
  }

  public getSchedulePlanVariance(planId: string) {
    return this.scheduling.getSchedulePlanVariance(planId);
  }

  public compareSchedulePlans(planAId: string, planBId: string) {
    return this.scheduling.compareSchedulePlans(planAId, planBId);
  }

  public getSetupMatrix() {
    return this.scheduling.getSetupMatrix();
  }

  public saveSetupMatrixEntry(input: Parameters<ManufacturingSchedulingModule['saveSetupMatrixEntry']>[0]) {
    return this.scheduling.saveSetupMatrixEntry(input);
  }

  public deleteSetupMatrixEntry(id: string) {
    return this.scheduling.deleteSetupMatrixEntry(id);
  }

  // ── Subcontracting (operations sent to a supplier) ───────────────────────

  public getSubcontracts(filter?: Parameters<SubcontractingModule['getSubcontracts']>[0]) {
    return this.subcontracting.getSubcontracts(filter);
  }

  public getSubcontract(id: string) {
    return this.subcontracting.getSubcontract(id);
  }

  public createSubcontract(input: Parameters<SubcontractingModule['createSubcontract']>[0]) {
    return this.subcontracting.createSubcontract(input);
  }

  public updateSubcontract(id: string, input: Parameters<SubcontractingModule['updateSubcontract']>[1]) {
    return this.subcontracting.updateSubcontract(id, input);
  }

  public sendSubcontract(id: string, payload?: Parameters<SubcontractingModule['sendSubcontract']>[1]) {
    return this.subcontracting.sendSubcontract(id, payload);
  }

  public recordSubcontractReceipt(id: string, payload: Parameters<SubcontractingModule['recordSubcontractReceipt']>[1]) {
    return this.subcontracting.recordSubcontractReceipt(id, payload);
  }

  public closeSubcontract(id: string) {
    return this.subcontracting.closeSubcontract(id);
  }

  public cancelSubcontract(id: string, reason?: string) {
    return this.subcontracting.cancelSubcontract(id, reason);
  }

  public getSubcontractAnalytics(filter?: Parameters<SubcontractingModule['getSubcontractAnalytics']>[0]) {
    return this.subcontracting.getSubcontractAnalytics(filter);
  }

  public getSubcontractSuppliers(filter?: Parameters<SubcontractingModule['getSubcontractSuppliers']>[0]) {
    return this.subcontracting.getSubcontractSuppliers(filter);
  }

  public saveSubcontractSupplier(input: Parameters<SubcontractingModule['saveSubcontractSupplier']>[0]) {
    return this.subcontracting.saveSubcontractSupplier(input);
  }

  public getSubcontractRates(supplierId?: string) {
    return this.subcontracting.getSubcontractRates(supplierId);
  }

  public saveSubcontractRate(input: Parameters<SubcontractingModule['saveSubcontractRate']>[0]) {
    return this.subcontracting.saveSubcontractRate(input);
  }

  public deactivateSubcontractRate(id: string) {
    return this.subcontracting.deactivateSubcontractRate(id);
  }

  public matchSupplierInvoice(id: string, input: Parameters<SubcontractingModule['matchSupplierInvoice']>[1]) {
    return this.subcontracting.matchSupplierInvoice(id, input);
  }

  public getSubcontractableOperations() {
    return this.subcontracting.getSubcontractableOperations();
  }

  public getSubcontractSettlement(id: string) {
    return this.subcontracting.getSubcontractSettlement(id);
  }

  public returnSubcontractMaterials(id: string, input?: Parameters<SubcontractingModule['returnSubcontractMaterials']>[1]) {
    return this.subcontracting.returnSubcontractMaterials(id, input);
  }

  public evaluateSuppliers(period?: { from?: string; to?: string }) {
    return this.subcontracting.evaluateSuppliers(period);
  }

  public getSupplierEvaluations(supplierId?: string, limit?: number) {
    return this.subcontracting.getSupplierEvaluations(supplierId, limit);
  }

  /** Issues the contract's materials from stock (a real material-issue voucher). */
  public createMaterialIssueForSubcontract(
    id: string,
    input: Parameters<SubcontractingModule['createMaterialIssueForSubcontract']>[1],
  ) {
    return this.subcontracting.createMaterialIssueForSubcontract(id, input);
  }

  /** Approves the linked material issue (a second actor, per segregation of duties). */
  public approveSubcontractMaterialIssue(id: string) {
    return this.subcontracting.approveSubcontractMaterialIssue(id);
  }

  /** Posts the linked material issue: stock, costing and ledger effects. */
  public postSubcontractMaterialIssue(id: string) {
    return this.subcontracting.postSubcontractMaterialIssue(id);
  }

  // ── Engineering change notices (ECN) ─────────────────────────────────────

  public getEcns(filter?: Parameters<EngineeringChangesModule['getEcns']>[0]) {
    return this.engineeringChanges.getEcns(filter);
  }

  public getEcn(id: string) {
    return this.engineeringChanges.getEcn(id);
  }

  public async createEcn(input: Parameters<EngineeringChangesModule['createEcn']>[0]) {
    return this.engineeringChanges.createEcn(input);
  }

  public analyzeEcnImpact(id: string) {
    return this.engineeringChanges.analyzeEcnImpact(id);
  }

  public getEcnImpact(id: string) {
    return this.engineeringChanges.getEcnImpact(id);
  }

  public getEcnApprovals(id: string) {
    return this.engineeringChanges.getEcnApprovals(id);
  }

  public signEcnApproval(id: string, input: Parameters<EngineeringChangesModule['signEcnApproval']>[1]) {
    return this.engineeringChanges.signEcnApproval(id, input);
  }

  public rollbackEcn(id: string, note: string) {
    return this.engineeringChanges.rollbackEcn(id, note);
  }

  public async updateEcn(
    id: string,
    input: Parameters<EngineeringChangesModule['updateEcn']>[1],
    expectedVersion?: number,
  ) {
    return this.engineeringChanges.updateEcn(id, input, expectedVersion);
  }

  public submitEcn(id: string) {
    return this.engineeringChanges.submitEcn(id);
  }

  public approveEcn(id: string) {
    return this.engineeringChanges.approveEcn(id);
  }

  public rejectEcn(id: string, reason: string) {
    return this.engineeringChanges.rejectEcn(id, reason);
  }

  public implementEcn(id: string, input: Parameters<EngineeringChangesModule['implementEcn']>[1]) {
    return this.engineeringChanges.implementEcn(id, input);
  }

  public cancelEcn(id: string, reason?: string) {
    return this.engineeringChanges.cancelEcn(id, reason);
  }

  // ── First article inspection (FAI) ──────────────────────────────────────

  public getFirstArticles(filter?: Parameters<FirstArticleModule['getFirstArticles']>[0]) {
    return this.firstArticle.getFirstArticles(filter);
  }

  public getFirstArticle(id: string) {
    return this.firstArticle.getFirstArticle(id);
  }

  public createFirstArticle(input: Parameters<FirstArticleModule['createFirstArticle']>[0]) {
    return this.firstArticle.createFirstArticle(input);
  }

  public recordFirstArticleMeasurements(
    id: string,
    measurements: Parameters<FirstArticleModule['recordFirstArticleMeasurements']>[1],
  ) {
    return this.firstArticle.recordFirstArticleMeasurements(id, measurements);
  }

  public decideFirstArticle(id: string, input: Parameters<FirstArticleModule['decideFirstArticle']>[1]) {
    return this.firstArticle.decideFirstArticle(id, input);
  }

  public cancelFirstArticle(id: string, reason: string) {
    return this.firstArticle.cancelFirstArticle(id, reason);
  }

  public getOrderFirstArticleStatus(productionOrderId: string) {
    return this.firstArticle.getOrderFirstArticleStatus(productionOrderId);
  }

  /** Subcontract cost accumulated on a production order (currency units). */
  public getOrderSubcontractCost(orderId: string): number {
    return this.subcontracting.getOrderSubcontractCost(orderId);
  }

  /** OEE breakdown grouped by shift, production line, or product. */
  public getOeeBreakdown(options: {
    from?: string;
    to?: string;
    groupBy: 'shift' | 'line' | 'product';
    branchId?: string;
  }): { groupBy: string; period: { from: string; to: string }; rows: OeeBreakdownRow[]; note: string } {
    return this.monitor.getOeeBreakdown(options);
  }

  // ── Inter-plant transfers ───────────────────────────────────────────────

  public getTransferPriceRules(filter?: Parameters<InterplantModule['getTransferPriceRules']>[0]) {
    return this.interplant.getTransferPriceRules(filter);
  }

  public saveTransferPriceRule(input: Parameters<InterplantModule['saveTransferPriceRule']>[0]) {
    return this.interplant.saveTransferPriceRule(input);
  }

  public deleteTransferPriceRule(id: string): void {
    this.interplant.deleteTransferPriceRule(id);
  }

  public resolveTransferPrice(input: Parameters<InterplantModule['resolveTransferPrice']>[0]) {
    return this.interplant.resolveTransferPrice(input);
  }

  public getInterplantTransfers(filter?: Parameters<InterplantModule['getInterplantTransfers']>[0]) {
    return this.interplant.getInterplantTransfers(filter);
  }

  public getInterplantTransfer(id: string) {
    return this.interplant.getInterplantTransfer(id);
  }

  public createInterplantTransfer(input: Parameters<InterplantModule['createInterplantTransfer']>[0]) {
    return this.interplant.createInterplantTransfer(input);
  }

  public sendInterplantTransfer(id: string, payload?: Parameters<InterplantModule['sendInterplantTransfer']>[1]) {
    return this.interplant.sendInterplantTransfer(id, payload);
  }

  public approveInterplantTransfer(id: string) {
    return this.interplant.approveInterplantTransfer(id);
  }

  public closeInterplantTransfer(id: string, notes?: string) {
    return this.interplant.closeInterplantTransfer(id, notes);
  }

  public getInterplantNetwork() {
    return this.interplant.getInterplantNetwork();
  }

  public receiveInterplantTransfer(id: string, payload?: Parameters<InterplantModule['receiveInterplantTransfer']>[1]) {
    return this.interplant.receiveInterplantTransfer(id, payload);
  }

  public cancelInterplantTransfer(id: string, reason?: string) {
    return this.interplant.cancelInterplantTransfer(id, reason);
  }

  public getInterplantAnalytics(filter?: Parameters<InterplantModule['getInterplantAnalytics']>[0]) {
    return this.interplant.getInterplantAnalytics(filter);
  }

  // ── Batch and serial assembly foundations ───────────────────────────────

  public createBatchRecord(input: Parameters<BatchAssemblyModule['createBatchRecord']>[0]) {
    return this.batchAssembly.createBatchRecord(input);
  }

  public getBatchRecord(id: string) {
    return this.batchAssembly.getBatchRecord(id);
  }

  public recordBatchReading(input: Parameters<BatchAssemblyModule['recordBatchReading']>[0]) {
    return this.batchAssembly.recordBatchReading(input);
  }

  public addBatchGenealogy(input: Parameters<BatchAssemblyModule['addBatchGenealogy']>[0]) {
    return this.batchAssembly.addBatchGenealogy(input);
  }

  public closeBatchRecord(id: string, input: Parameters<BatchAssemblyModule['closeBatchRecord']>[1]) {
    return this.batchAssembly.closeBatchRecord(id, input);
  }

  public getBatchDeviations(batchId: string) {
    return this.batchAssembly.getBatchDeviations(batchId);
  }

  public resolveBatchDeviation(id: string, input: Parameters<BatchAssemblyModule['resolveBatchDeviation']>[1]) {
    return this.batchAssembly.resolveBatchDeviation(id, input);
  }

  public createSerialNumber(input: Parameters<BatchAssemblyModule['createSerialNumber']>[0]) {
    return this.batchAssembly.createSerialNumber(input);
  }

  public registerAssemblyComponent(input: Parameters<BatchAssemblyModule['registerAssemblyComponent']>[0]) {
    return this.batchAssembly.registerAssemblyComponent(input);
  }

  public getSerialAssembly(id: string) {
    return this.batchAssembly.getSerialAssembly(id);
  }

  public createRecipe(input: Parameters<BatchAssemblyModule['createRecipe']>[0]) {
    return this.batchAssembly.createRecipe(input);
  }

  public updateRecipe(id: string, input: Parameters<BatchAssemblyModule['updateRecipe']>[1]) {
    return this.batchAssembly.updateRecipe(id, input);
  }

  public getRecipes(productId?: string) {
    return this.batchAssembly.getRecipes(productId);
  }

  public getRecipe(id: string) {
    return this.batchAssembly.getRecipe(id);
  }

  public activateRecipe(id: string) {
    return this.batchAssembly.activateRecipe(id);
  }

  public getBatchRecords(productionOrderId?: string, limit = 300) {
    return this.batchAssembly.getBatchRecords(productionOrderId, limit);
  }

  public getBatchMaterialReconciliation(batchId: string) {
    return this.batchAssembly.getBatchMaterialReconciliation(batchId);
  }

  public getBatchCertificate(batchId: string) {
    return this.batchAssembly.getBatchCertificate(batchId);
  }

  /** فحص سلامة العلاقات بين سجلات التصنيع (صفوف يتيمة). */
  public getDataIntegrityReport(): ManufacturingIntegrityReport {
    return this.integrity.getDataIntegrityReport();
  }

  public getBatchAuditTrail(batchId: string) {
    return this.batchAssembly.getBatchAuditTrail(batchId);
  }

  public getSerialAssemblies(productionOrderId?: string, limit = 300) {
    return this.batchAssembly.getSerialAssemblies(productionOrderId, limit);
  }
}
