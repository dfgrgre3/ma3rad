import { ProjectService } from './ProjectService';
import { ProjectExecutionService } from './ProjectExecutionService';
import { ApartmentEstimateService } from './ApartmentEstimateService';
import { ProjectBoqService } from './ProjectBoqService';
import { SiteManagementService } from './SiteManagementService';
import { createRoutedByOps, type Routed } from '../lan/routedService';

/** Project, unit, product, task, time, budget, risk, change-request and deliverable writes. Served as `projects.<method>`. */
export const PROJECT_LAN_OPS = [
  'createProject', 'updateProject', 'deleteProject',
  'createUnit', 'updateUnit', 'deleteUnit',
  'addProjectProduct', 'updateProjectProduct', 'deleteProjectProduct',
  'createTask', 'updateTask', 'deleteTask', 'addTaskDependency', 'removeTaskDependency', 'removeTaskDependencyByPair',
  'addTimeEntry', 'deleteTimeEntry',
  'addBudgetLine', 'updateBudgetLine', 'deleteBudgetLine',
  'createRisk', 'updateRisk', 'deleteRisk',
  'createChangeRequest', 'decideChangeRequest', 'cancelChangeRequest',
  'createDeliverable', 'updateDeliverable', 'deleteDeliverable',
] as const satisfies readonly (keyof ProjectService)[];

/** Contracts, payment certificates, actual costs and line progress. Served as `projectExecution.<method>`. */
export const PROJECT_EXECUTION_LAN_OPS = [
  'initializeFromApprovedEstimate', 'createContract', 'updateContractStatus', 'createCertificate',
  'submitCertificate', 'reviewCertificate', 'recordCertificatePayment', 'addActualCost', 'recordLineProgress',
] as const satisfies readonly (keyof ProjectExecutionService)[];

/** Apartment estimates and their approval/quotation links. Served as `projectEstimates.<method>`. */
export const PROJECT_ESTIMATE_LAN_OPS = [
  'save', 'submitVersionForReview', 'decideVersion', 'linkQuotation',
] as const satisfies readonly (keyof ApartmentEstimateService)[];

/** Bill of quantities. Served as `projectBoq.<method>`. */
export const PROJECT_BOQ_LAN_OPS = ['save'] as const satisfies readonly (keyof ProjectBoqService)[];

/** Subcontractors, site daily reports and subcontractor certificates. Served as `projectSite.<method>`. */
export const PROJECT_SITE_LAN_OPS = [
  'createSubcontractor', 'updateSubcontractorStatus', 'createDailyReport', 'approveDailyReport',
  'createSubCertificate', 'submitSubCertificate', 'approveSubCertificate', 'paySubCertificate',
] as const satisfies readonly (keyof SiteManagementService)[];

export type RoutedProjectService = Routed<ProjectService, typeof PROJECT_LAN_OPS[number]>;
export function createRoutedProjectService(): RoutedProjectService {
  return createRoutedByOps(new ProjectService(), 'projects', PROJECT_LAN_OPS) as never;
}
export type RoutedProjectExecutionService = Routed<ProjectExecutionService, typeof PROJECT_EXECUTION_LAN_OPS[number]>;
export function createRoutedProjectExecutionService(): RoutedProjectExecutionService {
  return createRoutedByOps(new ProjectExecutionService(), 'projectExecution', PROJECT_EXECUTION_LAN_OPS) as never;
}
export function createRoutedApartmentEstimateService(): Routed<ApartmentEstimateService, typeof PROJECT_ESTIMATE_LAN_OPS[number]> {
  return createRoutedByOps(new ApartmentEstimateService(), 'projectEstimates', PROJECT_ESTIMATE_LAN_OPS) as never;
}
export function createRoutedProjectBoqService(): Routed<ProjectBoqService, typeof PROJECT_BOQ_LAN_OPS[number]> {
  return createRoutedByOps(new ProjectBoqService(), 'projectBoq', PROJECT_BOQ_LAN_OPS) as never;
}
export function createRoutedSiteManagementService(): Routed<SiteManagementService, typeof PROJECT_SITE_LAN_OPS[number]> {
  return createRoutedByOps(new SiteManagementService(), 'projectSite', PROJECT_SITE_LAN_OPS) as never;
}
