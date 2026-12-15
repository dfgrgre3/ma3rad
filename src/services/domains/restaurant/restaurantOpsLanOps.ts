import { RestaurantAlertsService } from './RestaurantAlertsService';
import { RestaurantPrintFailureService } from './RestaurantPrintFailureService';
import { createRoutedByOps } from '../lan/routedService';
import { RestaurantSupplierContractService } from './RestaurantSupplierContractService';
import { RestaurantTaskService } from './RestaurantTaskService';
import { RestaurantProfitLeakService } from './RestaurantProfitLeakService';
import { RestaurantFoodCostService } from './RestaurantFoodCostService';
import { RestaurantWorkforcePlanService } from './RestaurantWorkforcePlanService';
import { RestaurantStaffService } from './RestaurantStaffService';

/** Supplier contracts, staff tasks and profit-leak detection writes. Served by the Host as `<prefix>.<method>`. */
export const RESTAURANT_SUPPLIER_CONTRACT_LAN_OPS = [
  'saveContract',
  'cancelContract',
  'decideContract',
  'renewContract',
  'requestCancellation',
  'addAttachment',
  'addEvaluation',
  'addIncident',
  'resolveIncident',
] as const satisfies readonly (keyof RestaurantSupplierContractService)[];
export type RoutedRestaurantSupplierContractService = {
  [K in keyof RestaurantSupplierContractService]: K extends typeof RESTAURANT_SUPPLIER_CONTRACT_LAN_OPS[number]
    ? (...args: Parameters<RestaurantSupplierContractService[K]>) => Promise<ReturnType<RestaurantSupplierContractService[K]>>
    : RestaurantSupplierContractService[K];
};
export const createRoutedRestaurantSupplierContractService = () => createRoutedByOps(new RestaurantSupplierContractService(), 'restaurantSupplierContract', RESTAURANT_SUPPLIER_CONTRACT_LAN_OPS) as unknown as RoutedRestaurantSupplierContractService;

export const RESTAURANT_TASK_LAN_OPS = [
  'createTask',
  'createFromTemplate',
  'addEvidence',
  'submitTask',
  'reviewTask',
  'updateTask',
  'cancelTask',
  'setChecklistItem',
  'generateRecurringTasks',
  'reassignTask',
  'escalateOverdueTasks',
] as const satisfies readonly (keyof RestaurantTaskService)[];
export type RoutedRestaurantTaskService = {
  [K in keyof RestaurantTaskService]: K extends typeof RESTAURANT_TASK_LAN_OPS[number]
    ? (...args: Parameters<RestaurantTaskService[K]>) => Promise<ReturnType<RestaurantTaskService[K]>>
    : RestaurantTaskService[K];
};
export const createRoutedRestaurantTaskService = () => createRoutedByOps(new RestaurantTaskService(), 'restaurantTask', RESTAURANT_TASK_LAN_OPS) as unknown as RoutedRestaurantTaskService;

export const RESTAURANT_PROFIT_LEAK_LAN_OPS = [
  'setThresholds',
  'runDetection',
  'updateStatus',
  'assign',
  'addNote',
  'requestClosure',
  'decideClosure',
] as const satisfies readonly (keyof RestaurantProfitLeakService)[];
export type RoutedRestaurantProfitLeakService = {
  [K in keyof RestaurantProfitLeakService]: K extends typeof RESTAURANT_PROFIT_LEAK_LAN_OPS[number]
    ? (...args: Parameters<RestaurantProfitLeakService[K]>) => Promise<ReturnType<RestaurantProfitLeakService[K]>>
    : RestaurantProfitLeakService[K];
};
export const createRoutedRestaurantProfitLeakService = () => createRoutedByOps(new RestaurantProfitLeakService(), 'restaurantProfitLeak', RESTAURANT_PROFIT_LEAK_LAN_OPS) as unknown as RoutedRestaurantProfitLeakService;

export const RESTAURANT_FOOD_COST_LAN_OPS = [
  'setSettings',
] as const satisfies readonly (keyof RestaurantFoodCostService)[];
export type RoutedRestaurantFoodCostService = {
  [K in keyof RestaurantFoodCostService]: K extends typeof RESTAURANT_FOOD_COST_LAN_OPS[number]
    ? (...args: Parameters<RestaurantFoodCostService[K]>) => Promise<ReturnType<RestaurantFoodCostService[K]>>
    : RestaurantFoodCostService[K];
};
export const createRoutedRestaurantFoodCostService = () => createRoutedByOps(new RestaurantFoodCostService(), 'restaurantFoodCost', RESTAURANT_FOOD_COST_LAN_OPS) as unknown as RoutedRestaurantFoodCostService;

export const RESTAURANT_WORKFORCE_LAN_OPS = [
  'setCapacities',
  'applyShiftStaffing',
] as const satisfies readonly (keyof RestaurantWorkforcePlanService)[];
export type RoutedRestaurantWorkforcePlanService = {
  [K in keyof RestaurantWorkforcePlanService]: K extends typeof RESTAURANT_WORKFORCE_LAN_OPS[number]
    ? (...args: Parameters<RestaurantWorkforcePlanService[K]>) => Promise<ReturnType<RestaurantWorkforcePlanService[K]>>
    : RestaurantWorkforcePlanService[K];
};
export const createRoutedRestaurantWorkforcePlanService = () => createRoutedByOps(new RestaurantWorkforcePlanService(), 'restaurantWorkforce', RESTAURANT_WORKFORCE_LAN_OPS) as unknown as RoutedRestaurantWorkforcePlanService;


/** Staffing requirements entered from the restaurant staff page (HR labor-requirement table lives on the Host). */
export const RESTAURANT_STAFF_LAN_OPS = [
  'saveStaffingRequirement',
  'assignStation',
  'setEmployeePhoto',
] as const satisfies readonly (keyof RestaurantStaffService)[];
export type RoutedRestaurantStaffService = {
  [K in keyof RestaurantStaffService]: K extends typeof RESTAURANT_STAFF_LAN_OPS[number]
    ? (...args: Parameters<RestaurantStaffService[K]>) => Promise<ReturnType<RestaurantStaffService[K]>>
    : RestaurantStaffService[K];
};
export const createRoutedRestaurantStaffService = () => createRoutedByOps(new RestaurantStaffService(), 'restaurantStaff', RESTAURANT_STAFF_LAN_OPS) as unknown as RoutedRestaurantStaffService;

export const RESTAURANT_ALERTS_LAN_OPS = [
  'syncStates',
  'acknowledge',
  'assign',
  'close',
  'saveRule',
  'escalateAlert',
  'autoEscalateOverdue',
  'notifyAlert',
] as const satisfies readonly (keyof RestaurantAlertsService)[];
export type RoutedRestaurantAlertsService = {
  [K in keyof RestaurantAlertsService]: K extends typeof RESTAURANT_ALERTS_LAN_OPS[number]
    ? (...args: Parameters<RestaurantAlertsService[K]>) => Promise<ReturnType<RestaurantAlertsService[K]>>
    : RestaurantAlertsService[K];
};
export const createRoutedRestaurantAlertsService = () => createRoutedByOps(new RestaurantAlertsService(), 'restaurantAlerts', RESTAURANT_ALERTS_LAN_OPS) as unknown as RoutedRestaurantAlertsService;

export const RESTAURANT_PRINT_FAILURE_LAN_OPS = ['record', 'resolveStation'] as const satisfies readonly (keyof RestaurantPrintFailureService)[];
export type RoutedRestaurantPrintFailureService = {
  [K in keyof RestaurantPrintFailureService]: K extends typeof RESTAURANT_PRINT_FAILURE_LAN_OPS[number]
    ? (...args: Parameters<RestaurantPrintFailureService[K]>) => Promise<ReturnType<RestaurantPrintFailureService[K]>>
    : RestaurantPrintFailureService[K];
};
export const createRoutedRestaurantPrintFailureService = () => createRoutedByOps(new RestaurantPrintFailureService(), 'restaurantPrintFailure', RESTAURANT_PRINT_FAILURE_LAN_OPS) as unknown as RoutedRestaurantPrintFailureService;
