import { createRoutedByOps } from '../lan/routedService';
import { FacilityManagementService } from './FacilityManagementService';
import { FacilityCleaningService } from './FacilityCleaningService';
import { FacilityPredictiveMaintenanceService } from './FacilityPredictiveMaintenanceService';
import { FacilitySafetyService } from './FacilitySafetyService';
import { FacilityUtilityService } from './FacilityUtilityService';
import { FacilityContractSLAService } from './FacilityContractSLAService';

/**
 * Every facility-management write (locations, assets, work orders, contracts,
 * cleaning, predictive maintenance, safety, utilities, SLA). The Host serves
 * them as `<prefix>.<method>`; on a LAN client they are routed there.
 * Reminder/alert generators that only create per-user notifications stay local.
 */
export const FACILITY_MGMT_LAN_OPS = [
  'createLocation',
  'createAsset',
  'createWorkOrder',
  'createDueScheduleWorkOrder',
  'updateWorkOrderStatus',
  'createContract',
  'createSafetyRecord',
  'closeSafetyRecord',
  'updateContract',
  'updateSafetyRecord',
  'updateLocation',
  'archiveLocation',
  'restoreLocation',
  'updateAsset',
  'archiveAsset',
  'setMachineRunState',
  'restoreAsset',
  'retireAsset',
  'transferAsset',
  'updateWorkOrder',
  'approveWorkOrder',
  'startWorkOrder',
  'assignTechnician',
  'completeWorkOrder',
  'reopenWorkOrder',
  'cancelWorkOrder',
  'addWorkOrderAttachment',
  'removeWorkOrderAttachment',
] as const satisfies readonly (keyof FacilityManagementService)[];
export type RoutedFacilityManagementService = {
  [K in keyof FacilityManagementService]: K extends typeof FACILITY_MGMT_LAN_OPS[number]
    ? (FacilityManagementService[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never)
    : FacilityManagementService[K];
};
export const createRoutedFacilityManagementService = () => createRoutedByOps(new FacilityManagementService(), 'facility', FACILITY_MGMT_LAN_OPS) as unknown as RoutedFacilityManagementService;

export const FACILITY_CLEANING_LAN_OPS = [
  'createCleaningSchedule',
  'updateCleaningSchedule',
  'createCleaningChecklist',
  'createCleaningTask',
  'updateCleaningTaskStatus',
  'createCleaningSupply',
  'updateCleaningSupplyStock',
  'recordSupplyUsage',
] as const satisfies readonly (keyof typeof FacilityCleaningService)[];
export type RoutedFacilityCleaningService = {
  [K in keyof typeof FacilityCleaningService]: K extends typeof FACILITY_CLEANING_LAN_OPS[number]
    ? (typeof FacilityCleaningService[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never)
    : typeof FacilityCleaningService[K];
};
export const createRoutedFacilityCleaningService = () => createRoutedByOps(FacilityCleaningService, 'facilityCleaning', FACILITY_CLEANING_LAN_OPS) as unknown as RoutedFacilityCleaningService;

export const FACILITY_PREDICTIVE_LAN_OPS = [
  'createAssetHealth',
  'createConditionTrigger',
  'createConditionActivation',
  'acknowledgeActivation',
  'createFailurePrediction',
  'createRULTracking',
] as const satisfies readonly (keyof typeof FacilityPredictiveMaintenanceService)[];
export type RoutedFacilityPredictiveMaintenanceService = {
  [K in keyof typeof FacilityPredictiveMaintenanceService]: K extends typeof FACILITY_PREDICTIVE_LAN_OPS[number]
    ? (typeof FacilityPredictiveMaintenanceService[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never)
    : typeof FacilityPredictiveMaintenanceService[K];
};
export const createRoutedFacilityPredictiveMaintenanceService = () => createRoutedByOps(FacilityPredictiveMaintenanceService, 'facilityPredictive', FACILITY_PREDICTIVE_LAN_OPS) as unknown as RoutedFacilityPredictiveMaintenanceService;

export const FACILITY_SAFETY_LAN_OPS = [
  'createRiskRegisterItem',
  'updateRiskRegisterItem',
  'closeRiskRegisterItem',
  'createInspectionChecklist',
  'createInspectionRecord',
  'closeInspectionRecord',
  'createAccidentRecord',
  'investigateAccident',
  'createCAPA',
  'updateCAPAStatus',
  'createFireEquipment',
  'updateFireEquipmentStatus',
  'createEvacuationDrill',
  'createPPEInventory',
  'assignPPE',
  'returnPPE',
  'createSafetyTraining',
  'addTrainingAttendee',
] as const satisfies readonly (keyof typeof FacilitySafetyService)[];
export type RoutedFacilitySafetyService = {
  [K in keyof typeof FacilitySafetyService]: K extends typeof FACILITY_SAFETY_LAN_OPS[number]
    ? (typeof FacilitySafetyService[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never)
    : typeof FacilitySafetyService[K];
};
export const createRoutedFacilitySafetyService = () => createRoutedByOps(FacilitySafetyService, 'facilitySafety', FACILITY_SAFETY_LAN_OPS) as unknown as RoutedFacilitySafetyService;

export const FACILITY_UTILITY_LAN_OPS = [
  'createUtilityMeter',
  'updateUtilityMeter',
  'toggleMeterActive',
  'createUtilityReading',
  'createUtilityBill',
  'payUtilityBill',
  'createUtilityContract',
  'updateUtilityContractStatus',
  'createUtilityOutage',
  'resolveUtilityOutage',
] as const satisfies readonly (keyof typeof FacilityUtilityService)[];
export type RoutedFacilityUtilityService = {
  [K in keyof typeof FacilityUtilityService]: K extends typeof FACILITY_UTILITY_LAN_OPS[number]
    ? (typeof FacilityUtilityService[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never)
    : typeof FacilityUtilityService[K];
};
export const createRoutedFacilityUtilityService = () => createRoutedByOps(FacilityUtilityService, 'facilityUtility', FACILITY_UTILITY_LAN_OPS) as unknown as RoutedFacilityUtilityService;

export const FACILITY_SLA_LAN_OPS = [
  'createServiceVendor',
  'updateServiceVendor',
  'updateContractSLA',
  'createContractPayment',
  'recordContractPayment',
  'createContractRenewal',
  'decideContractRenewal',
  'createVendorEvaluation',
  'createContractAmendment',
  'acknowledgeSLASeverity',
] as const satisfies readonly (keyof typeof FacilityContractSLAService)[];
export type RoutedFacilityContractSLAService = {
  [K in keyof typeof FacilityContractSLAService]: K extends typeof FACILITY_SLA_LAN_OPS[number]
    ? (typeof FacilityContractSLAService[K] extends (...a: infer A) => infer R ? (...a: A) => Promise<R> : never)
    : typeof FacilityContractSLAService[K];
};
export const createRoutedFacilityContractSLAService = () => createRoutedByOps(FacilityContractSLAService, 'facilitySla', FACILITY_SLA_LAN_OPS) as unknown as RoutedFacilityContractSLAService;

