import { QmsService } from './QmsService';
import { QmsLabService, QmsAuditService } from './QmsLabAuditService';
import { QualityHubService } from './QualityHubService';
import { createRoutedByOps } from '../lan/routedService';

/**
 * Every quality (QMS) write. The Host serves them as `qms.*`, `qmsLab.*`,
 * `qmsAudit.*` and `qualityHub.*`; on a LAN client they are routed there.
 */
export const QMS_LAN_OPS = [
  'createPlan',
  'updatePlan',
  'setPlanStatus',
  'addCharacteristic',
  'updateCharacteristic',
  'removeCharacteristic',
  'newPlanVersion',
  'addInstrument',
  'recordCalibration',
  'setInstrumentStatus',
  'startIncomingInspection',
  'setIncomingItemResult',
  'setIncomingItemDecision',
  'updateIncomingMeta',
  'completeIncomingInspection',
  'resampleIncomingInspection',
  'addReading',
  'issueCertificate',
  'holdQuantity',
  'resolveHold',
  'openNonconformance',
  'updateNc',
  'openNcFromCheck',
  'createCapa',
  'updateCapa',
  'addCapaTask',
  'toggleCapaTask',
  'removeCapaTask',
  'startRecall',
] as const satisfies readonly (keyof QmsService)[];

/** Ops that run their own durable transaction: served through the serialised async path. */
export const QMS_ASYNC_OPS = [
  'newPlanVersion', 'startIncomingInspection', 'completeIncomingInspection', 'resampleIncomingInspection',
] as const satisfies readonly (typeof QMS_LAN_OPS)[number][];
export const QMS_LAB_LAN_OPS = [
  'registerSample',
  'addTest',
  'recordResult',
  'reviewTest',
  'decideSample',
  'openNcForSample',
] as const satisfies readonly (keyof QmsLabService)[];
export const QMS_AUDIT_LAN_OPS = [
  'createAudit',
  'addChecklistItem',
  'setChecklistResult',
  'addFinding',
  'escalateFinding',
  'closeFinding',
  'setStatus',
] as const satisfies readonly (keyof QmsAuditService)[];
export const QUALITY_HUB_LAN_OPS = [
  'addInspection',
  'addCapa',
  'closeCapa',
  'addCertificate',
  'addLabInstrument',
  'recordCalibration',
] as const satisfies readonly (keyof QualityHubService)[];

export type RoutedQmsService = {
  [K in keyof QmsService]: K extends typeof QMS_LAN_OPS[number]
    ? (...args: Parameters<QmsService[K]>) => Promise<Awaited<ReturnType<QmsService[K]>>>
    : QmsService[K];
};
export type RoutedQmsLabService = {
  [K in keyof QmsLabService]: K extends typeof QMS_LAB_LAN_OPS[number]
    ? (...args: Parameters<QmsLabService[K]>) => Promise<ReturnType<QmsLabService[K]>>
    : QmsLabService[K];
};
export type RoutedQmsAuditService = {
  [K in keyof QmsAuditService]: K extends typeof QMS_AUDIT_LAN_OPS[number]
    ? (...args: Parameters<QmsAuditService[K]>) => Promise<ReturnType<QmsAuditService[K]>>
    : QmsAuditService[K];
};
export type RoutedQualityHubService = {
  [K in keyof QualityHubService]: K extends typeof QUALITY_HUB_LAN_OPS[number]
    ? (...args: Parameters<QualityHubService[K]>) => Promise<ReturnType<QualityHubService[K]>>
    : QualityHubService[K];
};

export const createRoutedQmsService = () => createRoutedByOps(new QmsService(), 'qms', QMS_LAN_OPS) as unknown as RoutedQmsService;
export const createRoutedQmsLabService = () => createRoutedByOps(new QmsLabService(), 'qmsLab', QMS_LAB_LAN_OPS) as unknown as RoutedQmsLabService;
export const createRoutedQmsAuditService = () => createRoutedByOps(new QmsAuditService(), 'qmsAudit', QMS_AUDIT_LAN_OPS) as unknown as RoutedQmsAuditService;
export const createRoutedQualityHubService = () => createRoutedByOps(new QualityHubService(), 'qualityHub', QUALITY_HUB_LAN_OPS) as unknown as RoutedQualityHubService;
