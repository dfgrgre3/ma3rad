import { createRoutedByOps } from '../lan/routedService';
import { OperationsShiftService } from './OperationsShiftService';
import { LogisticsService } from './LogisticsService';
import { OperationsService } from './OperationsService';
import { MaintenanceHubService } from './MaintenanceHubService';

/** Operations writes: shifts, logistics shipments, branches/warehouses/drivers/vehicles/deliveries, legacy maintenance hub. Served by the Host as `<prefix>.<method>`. */
export const OPERATIONS_SHIFT_LAN_OPS = [
  'saveWorkMode',
  'saveShiftDefinition',
  'deactivateShiftDefinition',
  'assignEmployee',
  'removeAssignment',
  'ensureShiftInstances',
  'syncShiftLifecycle',
  'generateWorkforceSchedule',
  'requestShiftSwap',
  'decideShiftSwap',
  'openShift',
  'addStaff',
  'replaceAbsentStaff',
  'approveShiftOvertime',
  'recordStaffPresence',
  'submitHandover',
  'confirmHandover',
  'closeShift',
  'addIncident',
  'resolveIncident',
  'recordProduction',
] as const satisfies readonly (keyof OperationsShiftService)[];
export type RoutedOperationsShiftService = {
  [K in keyof OperationsShiftService]: K extends typeof OPERATIONS_SHIFT_LAN_OPS[number]
    ? (...args: Parameters<OperationsShiftService[K]>) => Promise<ReturnType<OperationsShiftService[K]>>
    : OperationsShiftService[K];
};
export const createRoutedOperationsShiftService = () => createRoutedByOps(new OperationsShiftService(), 'operationsShift', OPERATIONS_SHIFT_LAN_OPS) as unknown as RoutedOperationsShiftService;

export const LOGISTICS_LAN_OPS = [
  'createShipment',
  'addDeliveryToShipment',
  'removeDeliveryFromShipment',
  'assignVehicleDriver',
  'issueLoadingPermit',
  'startTrip',
  'recordArrival',
  'closeShipment',
  'cancelShipment',
  'recordPod',
] as const satisfies readonly (keyof LogisticsService)[];
export type RoutedLogisticsService = {
  [K in keyof LogisticsService]: K extends typeof LOGISTICS_LAN_OPS[number]
    ? (...args: Parameters<LogisticsService[K]>) => Promise<ReturnType<LogisticsService[K]>>
    : LogisticsService[K];
};
export const createRoutedLogisticsService = () => createRoutedByOps(new LogisticsService(), 'logistics', LOGISTICS_LAN_OPS) as unknown as RoutedLogisticsService;

export const OPERATIONS_CORE_LAN_OPS = [
  'createBranch',
  'toggleBranch',
  'createWarehouse',
  'updateWarehouseType',
  'updateWarehouse',
  'setWarehouseActive',
  'setDefaultWarehouse',
  'createDriver',
  'toggleDriver',
  'createVehicle',
  'updateVehicleStatus',
  'createDelivery',
  'updateDeliveryStatus',
  'addDeliveryItem',
  'removeDeliveryItem',
  'recordShipmentQc',
  'setDeliveryShipmentQcRequired',
] as const satisfies readonly (keyof OperationsService)[];
export type RoutedOperationsService = {
  [K in keyof OperationsService]: K extends typeof OPERATIONS_CORE_LAN_OPS[number]
    ? (...args: Parameters<OperationsService[K]>) => Promise<ReturnType<OperationsService[K]>>
    : OperationsService[K];
};
export const createRoutedOperationsService = () => createRoutedByOps(new OperationsService(), 'operationsCore', OPERATIONS_CORE_LAN_OPS) as unknown as RoutedOperationsService;

export const MAINTENANCE_HUB_LAN_OPS = [
  'addEquipment',
  'addOrder',
] as const satisfies readonly (keyof MaintenanceHubService)[];
export type RoutedMaintenanceHubService = {
  [K in keyof MaintenanceHubService]: K extends typeof MAINTENANCE_HUB_LAN_OPS[number]
    ? (...args: Parameters<MaintenanceHubService[K]>) => Promise<ReturnType<MaintenanceHubService[K]>>
    : MaintenanceHubService[K];
};
export const createRoutedMaintenanceHubService = () => createRoutedByOps(new MaintenanceHubService(), 'maintenanceHub', MAINTENANCE_HUB_LAN_OPS) as unknown as RoutedMaintenanceHubService;

