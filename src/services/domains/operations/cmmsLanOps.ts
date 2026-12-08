import { CmmsService } from './CmmsService';
import { createRoutedByOps } from '../lan/routedService';

/** Every CMMS write (assets, PM plans, breakdowns, work orders, spare parts, meters, failure actions). Host serves `cmms.<method>`. */
export const CMMS_LAN_OPS = [
  'upsertAsset',
  'setAssetStatus',
  'createPmPlan',
  'updatePmPlan',
  'suspendPmPlan',
  'addPmTask',
  'deletePmTask',
  'generateWorkOrderFromPlan',
  'createBreakdown',
  'assignBreakdown',
  'setBreakdownPriority',
  'convertBreakdownToWorkOrder',
  'closeBreakdown',
  'createWorkOrder',
  'updateWorkOrder',
  'transitionWorkOrder',
  'addWoTask',
  'toggleWoTask',
  'deleteWoTask',
  'addWoPart',
  'removeWoPart',
  'reserveWoPart',
  'releaseWoPart',
  'issueWoPart',
  'createSparePart',
  'updateSparePart',
  'adjustSparePartStock',
  'linkPartMachine',
  'unlinkPartMachine',
  'createUtilityMeter',
  'recordUtilityReading',
  'createFailureAction',
  'setFailureActionStatus',
] as const satisfies readonly (keyof CmmsService)[];

export type CmmsLanOp = typeof CMMS_LAN_OPS[number];

export type RoutedCmmsService = {
  [K in keyof CmmsService]: K extends CmmsLanOp
    ? (...args: Parameters<CmmsService[K]>) => Promise<ReturnType<CmmsService[K]>>
    : CmmsService[K];
};

export function createRoutedCmmsService(): RoutedCmmsService {
  return createRoutedByOps(new CmmsService(), 'cmms', CMMS_LAN_OPS) as unknown as RoutedCmmsService;
}
