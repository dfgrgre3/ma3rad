import { routeCall } from '../lan/LanClientService';
import { ManufacturingService } from './ManufacturingService';
import { createRoutedByOps, type Routed } from '../lan/routedService';
import { DemandForecastService } from './ManufacturingService/forecast';
import { WorkInstructionService } from './ManufacturingService/workInstructions';

/**
 * Every manufacturing write that changes protected tables (production orders,
 * material reservations/issues, receipts, BOMs, quality, maintenance...).
 * On a LAN client each one runs on the Host (idempotent, transactional, as the
 * cashier); on a standalone/Host device it runs locally. The Host registers
 * exactly this list, so a method cannot be routed without being served.
 */
export const MANUFACTURING_LAN_OPS = [
  'createWorkCenter', 'updateWorkCenter', 'createProductionLine', 'updateProductionLine',
  'saveWorkCenterResource', 'deleteWorkCenterResource', 'saveWorkCenterSkill', 'deleteWorkCenterSkill',
  'saveWorkCenterCalendarException', 'deleteWorkCenterCalendarException',
  'createBom', 'submitBomForApproval', 'approveBom', 'rejectBom', 'updateBom', 'setBomOperations', 'approveBomRouting',
  'recalculateBomStandardCost', 'decideBomApproval',
  'createManufacturingRoute', 'createManufacturingRouteRevision', 'setManufacturingRouteOperations',
  'approveManufacturingRoute', 'archiveManufacturingRoute', 'assignManufacturingRouteToBom',
  'createProductionOrder', 'updateProductionOrder', 'releaseOrder', 'requestOrderApproval',
  'approveProductionOrder', 'rejectProductionOrder', 'assignOrderToShift', 'startOrder',
  'completeOperation', 'startOperation', 'skipOperation', 'setOperationOperator',
  'consumeMaterial', 'returnMaterial', 'recordMaterialLoss', 'backflushOrderMaterials', 'completeOrder', 'reverseProductionReceipt', 'createReworkOrder', 'cancelOrder',
  'createProductionOrderFromSalesItem', 'createPurchaseRequestsFromShortages', 'recordDowntime',
  'updateDowntime', 'classifyDowntime', 'requestDowntimeClassification', 'cancelDowntime',
  'linkDowntimeToMaintenance', 'replaceDowntimeParts', 'replaceDowntimeCorrectiveActions',
  'updateDowntimeCorrectiveAction', 'saveDowntimeAutoSettings', 'detectAutomaticDowntime',
  'createProductionOrdersFromMrp', 'createPurchaseRequestsFromMrp', 'createPurchaseOrdersFromMrp',
  'createMpsEntry', 'cancelMpsEntry',
  'createHseIncident', 'updateHseIncidentStatus', 'createHsePermit', 'approveHsePermit', 'cancelHsePermit',
  'createHseInspection', 'createHseTraining', 'saveRisk', 'saveJsa', 'setWorkCenterPermitRequirement',
  'applyLockoutTag', 'removeLockoutTag', 'savePpeItem', 'issuePpe', 'saveContractor', 'checkInVisitor',
  'checkOutVisitor', 'saveEmergencyPlan', 'saveFireSystemTest', 'saveEnvironmentalReading', 'saveViolation',
  'updateIncidentInvestigation', 'approveIncidentClosure',
  'createQualityCheck', 'updateQualityCheck', 'recordQualityDisposition', 'createDefectCode',
  'saveQualitySpec', 'deleteQualitySpec', 'saveSamplingPlan', 'saveControlPlan', 'approveControlPlan',
  'recordQualityReadings', 'createNcr', 'updateNcr', 'createCapa', 'updateCapa', 'issueCertificate',
  'revokeCertificate', 'saveCalibrationRecord', 'approveScrapDisposition', 'saveScrapThreshold',
  'deleteScrapThreshold', 'linkScrapToCapa', 'saveReworkFollowup',
  'createMaintenance', 'updateMaintenance', 'setWorkCenterControllerRef',
  'saveMaintenancePlan', 'deactivateMaintenancePlan', 'generateWorkOrderFromPlan', 'requestMaintenancePart',
  'issueMaintenancePart', 'addMaintenanceTechnician', 'saveMaintenanceContract', 'approveMaintenanceCompletion',
  'deactivateDefectCode', 'activateBom', 'archiveBom',
  'setIdealCycleTime', 'deleteIdealCycleTime', 'saveOeeSettings', 'saveDowntimeReasonCode', 'freezeStandardCost',
  'runMultiLevelMrp', 'createProductionOrdersFromRun', 'approveMrpRun', 'updateMrpProposal', 'setProductPolicy', 'setBomItemPhantom',
  'saveMachineGatewayConfig', 'pollMachineGateway', 'reportMachineStatus', 'ingestMachineTelemetry',
  'updateMachineAsset', 'saveMachineComponent', 'deleteMachineComponent', 'saveMachineConnection',
  'deleteMachineConnection', 'saveMachineSensor', 'deleteMachineSensor', 'recordMachineSensorReading',
  'saveMachineOperatingLimit', 'deleteMachineOperatingLimit', 'recordMachineEnergy', 'saveMachineCompliance',
  'deleteMachineCompliance', 'transferMachine', 'assessMachineCondition',
  // Persisted APS schedule plans.
  'createSchedulePlan', 'approveSchedulePlan', 'publishSchedulePlan', 'archiveSchedulePlan',
  'updateScheduleEntry', 'deleteScheduleEntry',
  // Subcontracting.
  'createSubcontract', 'updateSubcontract', 'sendSubcontract', 'recordSubcontractReceipt',
  'closeSubcontract', 'cancelSubcontract',
  'saveSubcontractSupplier', 'saveSubcontractRate', 'deactivateSubcontractRate', 'matchSupplierInvoice',
  'returnSubcontractMaterials', 'evaluateSuppliers',
  'createMaterialIssueForSubcontract', 'approveSubcontractMaterialIssue', 'postSubcontractMaterialIssue',
  // Engineering change notices and first-article inspections.
  'createEcn', 'updateEcn', 'submitEcn', 'approveEcn', 'rejectEcn', 'implementEcn', 'cancelEcn',
  'createFirstArticle', 'recordFirstArticleMeasurements', 'decideFirstArticle', 'cancelFirstArticle',
  // Inter-plant transfer pricing and transfer lifecycle.
  'saveTransferPriceRule', 'deleteTransferPriceRule', 'createInterplantTransfer',
  'sendInterplantTransfer', 'receiveInterplantTransfer', 'cancelInterplantTransfer',
  'createBatchRecord', 'recordBatchReading', 'addBatchGenealogy', 'closeBatchRecord',
  'createRecallRecord', 'updateRecallStatus', 'resolveBatchDeviation',
  'createSerialNumber', 'registerAssemblyComponent',
  'createRecipe', 'updateRecipe', 'activateRecipe',
] as const satisfies readonly (keyof ManufacturingService)[];

/** Ops that await (machine-gateway network call): served through the serialised async path. */
export const MANUFACTURING_ASYNC_OPS = [
  'pollMachineGateway', 'saveMachineGatewayConfig',
  // These run their own durable transaction (worker snapshot + awaited write).
  'createPurchaseRequestsFromShortages', 'createPurchaseRequestsFromMrp', 'createPurchaseOrdersFromMrp',
  'createProductionOrder', 'releaseOrder', 'completeOperation', 'consumeMaterial', 'returnMaterial',
  'completeOrder', 'createReworkOrder', 'cancelOrder', 'createProductionOrderFromSalesItem',
  'createProductionOrdersFromRun', 'recordQualityDisposition',
  'createMaterialIssueForSubcontract', 'postSubcontractMaterialIssue', 'approveSubcontractMaterialIssue',
  'createBom', 'updateBom', 'setBomOperations', 'createManufacturingRouteRevision', 'setManufacturingRouteOperations',
  'createSchedulePlan', 'deleteScheduleEntry', 'createEcn', 'updateEcn', 'updateMaintenance',
  'createQualityCheck', 'updateQualityCheck', 'createSubcontract', 'updateSubcontract',
  // Downtime detection/recording run their own durable transaction.
  'recordDowntime', 'detectAutomaticDowntime',
] as const satisfies readonly (typeof MANUFACTURING_LAN_OPS)[number][];

export type ManufacturingLanOp = typeof MANUFACTURING_LAN_OPS[number];

/** ManufacturingService whose writes are async (routed to the Host on a LAN client). */
export type RoutedManufacturingService = {
  [K in keyof ManufacturingService]: K extends ManufacturingLanOp
    ? (...args: Parameters<ManufacturingService[K]>) => Promise<Awaited<ReturnType<ManufacturingService[K]>>>
    : ManufacturingService[K];
};

const OPS = new Set<string>(MANUFACTURING_LAN_OPS);

/** Creates a ManufacturingService whose writes go through routeCall. */
export function createRoutedManufacturingService(): RoutedManufacturingService {
  const base = new ManufacturingService();
  return new Proxy(base, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver);
      if (typeof prop === 'string' && OPS.has(prop) && typeof value === 'function') {
        return (...args: unknown[]) =>
          routeCall(`manufacturing.${prop}`, target, prop as never, args as never);
      }
      return typeof value === 'function' ? value.bind(target) : value;
    },
  }) as unknown as RoutedManufacturingService;
}

/** Demand-forecast writes (forecast + MPS conversion). Served by the Host as `manufacturingForecast.<method>`. */
export const FORECAST_LAN_OPS = ['generate', 'adjustLine', 'importLines', 'approve', 'convertToMps', 'saveSopScenario', 'deleteSopScenario'] as const satisfies readonly (keyof DemandForecastService)[];
/** Work-instruction writes. Served by the Host as `manufacturingInstructions.<method>`. */
export const WORK_INSTRUCTION_LAN_OPS = [
  'createInstruction', 'updateInstruction', 'saveDraft',
  'replaceSteps', 'replaceMedia', 'replaceResources', 'replaceParameters',
  'submitForApproval', 'decideApproval', 'publishVersion', 'withdraw',
  'acknowledge', 'requestReacknowledgement', 'getOfflinePackage', 'revokeOfflineExports',
] as const satisfies readonly (keyof WorkInstructionService)[];

export function createRoutedForecastService(): Routed<DemandForecastService, typeof FORECAST_LAN_OPS[number]> {
  return createRoutedByOps(new DemandForecastService(), 'manufacturingForecast', FORECAST_LAN_OPS) as never;
}

export function createRoutedWorkInstructionService(): Routed<WorkInstructionService, typeof WORK_INSTRUCTION_LAN_OPS[number]> {
  return createRoutedByOps(new WorkInstructionService(), 'manufacturingInstructions', WORK_INSTRUCTION_LAN_OPS) as never;
}
