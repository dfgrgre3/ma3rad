import { createRoutedByOps } from '../lan/routedService';
import { RestaurantEquipmentService } from './RestaurantEquipmentService';

/** Specialised equipment writes routed to the Host as `restaurantEquipment.*`. */
export const RESTAURANT_EQUIPMENT_LAN_OPS = [
  'saveEquipment', 'addCalibration', 'saveContract', 'saveSparePart',
  'savePmPlan', 'completePmPlan', 'addReading', 'createWorkOrder', 'startWorkOrder',
  'addWorkOrderPart', 'closeWorkOrder', 'cancelWorkOrder', 'addAttachment',
] as const satisfies readonly (keyof RestaurantEquipmentService)[];

export type RoutedRestaurantEquipmentService = {
  [K in keyof RestaurantEquipmentService]: K extends typeof RESTAURANT_EQUIPMENT_LAN_OPS[number]
    ? (...args: Parameters<RestaurantEquipmentService[K]>) => Promise<ReturnType<RestaurantEquipmentService[K]>>
    : RestaurantEquipmentService[K];
};

export const createRoutedRestaurantEquipmentService = () =>
  createRoutedByOps(new RestaurantEquipmentService(), 'restaurantEquipment', RESTAURANT_EQUIPMENT_LAN_OPS) as unknown as RoutedRestaurantEquipmentService;
