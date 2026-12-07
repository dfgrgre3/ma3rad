import { routeCall } from '../lan/LanClientService';
import { ManufacturingService } from './ManufacturingService';

/**
 * Every manufacturing write that changes protected tables (production orders,
 * material reservations/issues, receipts, BOMs, quality, maintenance...).
 * On a LAN client each one runs on the Host (idempotent, transactional, as the
 * cashier); on a standalone/Host device it runs locally. The Host registers
 * exactly this list, so a method cannot be routed without being served.
 */
export const MANUFACTURING_LAN_OPS = [
  'createWorkCenter', 'updateWorkCenter', 'createProductionLine', 'updateProductionLine',
  'createBom', 'submitBomForApproval', 'approveBom', 'rejectBom', 'updateBom', 'setBomOperations', 'approveBomRouting',
  'createProductionOrder', 'updateProductionOrder', 'releaseOrder', 'requestOrderApproval',
  'approveProductionOrder', 'rejectProductionOrder', 'assignOrderToShift', 'startOrder',
  'completeOperation', 'startOperation', 'skipOperation', 'setOperationOperator',
  'consumeMaterial', 'returnMaterial', 'completeOrder', 'createReworkOrder', 'cancelOrder',
  'createProductionOrderFromSalesItem', 'createPurchaseRequestsFromShortages', 'recordDowntime',
  'createProductionOrdersFromMrp', 'createPurchaseRequestsFromMrp', 'createPurchaseOrdersFromMrp',
  'createMpsEntry', 'cancelMpsEntry',
  'createHseIncident', 'updateHseIncidentStatus', 'createHsePermit', 'approveHsePermit', 'cancelHsePermit',
  'createHseInspection', 'createHseTraining',
  'createQualityCheck', 'updateQualityCheck', 'recordQualityDisposition', 'createDefectCode',
  'createMaintenance', 'updateMaintenance', 'setWorkCenterControllerRef',
] as const satisfies readonly (keyof ManufacturingService)[];

export type ManufacturingLanOp = typeof MANUFACTURING_LAN_OPS[number];

/** ManufacturingService whose writes are async (routed to the Host on a LAN client). */
export type RoutedManufacturingService = {
  [K in keyof ManufacturingService]: K extends ManufacturingLanOp
    ? (...args: Parameters<ManufacturingService[K]>) => Promise<ReturnType<ManufacturingService[K]>>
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
