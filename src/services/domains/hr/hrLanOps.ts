import { EmployeeService } from './EmployeeService';
import { AttendanceDeviceService } from './AttendanceDeviceService';
import { HrReportsService } from './HrReportsService';
import { PayrollSocialInsuranceService } from './PayrollSocialInsuranceService';
import { HrHseService } from './HrHseService';
import { HrMovementsService } from './HrMovementsService';
import { EmployeeClearanceService } from './EmployeeClearanceService';
import { WorkforcePlanningService } from './WorkforcePlanningService';
import { PerformanceService } from './PerformanceService';
import { TrainingService } from './TrainingService';
import { HrBenefitsService } from './HrBenefitsService';
import { HrIncentivesService } from './HrIncentivesService';
import { HrComplaintsService } from './HrComplaintsService';
import { HrDisciplineService } from './HrDisciplineService';
import { LeaveService } from './LeaveService';
import { AttendanceService } from './AttendanceService';
import { ShiftManagementFacade } from './ShiftManagementFacade';
import { ContractService } from './ContractService';
import { EmployeeDocumentService } from './EmployeeDocumentService';
import { RecruitmentService } from './RecruitmentService';
import { AdvancesLoansService } from './AdvancesLoansService';
import { HrRecordStoreService } from './HrRecordStoreService';
import { EmployeeOrganizationService } from './EmployeeOrganizationService';
import { createRoutedByOps, type Routed } from '../lan/routedService';

/**
 * Employee master data and payroll writes. On a LAN client each runs on the Host
 * (idempotent, transactional, as the logged-in user); elsewhere it runs locally.
 * EmployeeService is a static class, so the class itself is wrapped.
 */
export const EMPLOYEE_LAN_OPS = [
  'create', 'update', 'delete', 'addTransaction', 'deleteTransaction', 'accrueMonthlyPayroll',
  'calculatePayrollRun', 'approvePayrollRun', 'payPayrollRun', 'closePayrollRun',
] as const satisfies readonly (keyof typeof EmployeeService)[];

export type RoutedEmployeeService = Routed<typeof EmployeeService, typeof EMPLOYEE_LAN_OPS[number]>;

export function createRoutedEmployeeService(): RoutedEmployeeService {
  return createRoutedByOps(EmployeeService, 'employees', EMPLOYEE_LAN_OPS) as never;
}

/** Leave requests, approvals, balances and policies. */
export const LEAVE_LAN_OPS = [
  'saveDraft', 'resubmitRequest', 'requestLeave', 'decide', 'requestDocuments', 'returnForEdit', 'cancel',
  'adjustAnnualBalance', 'saveTypePolicy', 'saveAnnualAccrualPolicy',
] as const satisfies readonly (keyof LeaveService)[];
export type RoutedLeaveService = Routed<LeaveService, typeof LEAVE_LAN_OPS[number]>;
export function createRoutedLeaveService(): RoutedLeaveService {
  return createRoutedByOps(new LeaveService(), 'leave', LEAVE_LAN_OPS) as never;
}

/** Punches, breaks, manual records, corrections, overtime approval, shifts and holidays (static class). */
export const ATTENDANCE_LAN_OPS = [
  'punchIn', 'punchOut', 'startBreak', 'endBreak', 'saveManualRecord', 'decideCorrection', 'approveOvertime',
  'saveShift', 'assignShift', 'addHoliday', 'removeHoliday', 'importPunches', 'clockAttendancePeriod',
] as const satisfies readonly (keyof typeof AttendanceService)[];
export type RoutedAttendanceService = Routed<typeof AttendanceService, typeof ATTENDANCE_LAN_OPS[number]>;
export function createRoutedAttendanceService(): RoutedAttendanceService {
  return createRoutedByOps(AttendanceService, 'attendance', ATTENDANCE_LAN_OPS) as never;
}

/** Staff advances and loans: request, approval chain, disbursement and installment collection (static class). */
export const ADVANCES_LOANS_LAN_OPS = [
  'requestAdvance',
  'approveManager',
  'approveHr',
  'approveFinance',
  'disburseAdvance',
  'recordAdvanceInstallment',
  'deferAdvanceInstallment',
  'earlySettleAdvance',
  'closeAdvance',
  'createLoan',
  'recordLoanInstallment'
] as const satisfies readonly (keyof typeof AdvancesLoansService)[];
export type RoutedAdvancesLoansService = Routed<typeof AdvancesLoansService, typeof ADVANCES_LOANS_LAN_OPS[number]>;
export function createRoutedAdvancesLoansService(): RoutedAdvancesLoansService {
  return createRoutedByOps(AdvancesLoansService, 'advancesLoans', ADVANCES_LOANS_LAN_OPS) as never;
}

/** HrDisciplineService writes (static class). Run on the Host when called from a LAN client. */
export const HR_DISCIPLINE_LAN_OPS = [
  'addAttachment',
  'createAppeal',
  'createComplaint',
  'createPenalty',
  'createViolation',
  'issueWarning'
] as const satisfies readonly (keyof typeof HrDisciplineService)[];
export type RoutedHrDisciplineService = Routed<typeof HrDisciplineService, typeof HR_DISCIPLINE_LAN_OPS[number]>;
export function createRoutedHrDisciplineService(): RoutedHrDisciplineService {
  return createRoutedByOps(HrDisciplineService, 'hrDiscipline', HR_DISCIPLINE_LAN_OPS) as never;
}

/** HrComplaintsService writes (static class). Run on the Host when called from a LAN client. */
export const HR_COMPLAINTS_LAN_OPS = [
  'addResponse',
  'approveInvestigation',
  'assignComplaint',
  'createComplaint',
  'createInvestigation',
  'updateComplaintStatus',
  'updateInvestigationDetails'
] as const satisfies readonly (keyof typeof HrComplaintsService)[];
export type RoutedHrComplaintsService = Routed<typeof HrComplaintsService, typeof HR_COMPLAINTS_LAN_OPS[number]>;
export function createRoutedHrComplaintsService(): RoutedHrComplaintsService {
  return createRoutedByOps(HrComplaintsService, 'hrComplaints', HR_COMPLAINTS_LAN_OPS) as never;
}

/** HrIncentivesService writes (static class). Run on the Host when called from a LAN client. */
export const HR_INCENTIVES_LAN_OPS = [
  'advanceCalculationStatus',
  'createBonus',
  'createCalculation',
  'createProgram',
  'updateBonusStatus',
  'updateFormula'
] as const satisfies readonly (keyof typeof HrIncentivesService)[];
export type RoutedHrIncentivesService = Routed<typeof HrIncentivesService, typeof HR_INCENTIVES_LAN_OPS[number]>;
export function createRoutedHrIncentivesService(): RoutedHrIncentivesService {
  return createRoutedByOps(HrIncentivesService, 'hrIncentives', HR_INCENTIVES_LAN_OPS) as never;
}

/** HrBenefitsService writes (static class). Run on the Host when called from a LAN client. */
export const HR_BENEFITS_LAN_OPS = [
  'approveLeaveSettlement',
  'createAllowance',
  'createBenefit',
  'createLeaveSettlement',
  'createLoan',
  'deactivateAllowance',
  'updateBenefitStatus'
] as const satisfies readonly (keyof typeof HrBenefitsService)[];
export type RoutedHrBenefitsService = Routed<typeof HrBenefitsService, typeof HR_BENEFITS_LAN_OPS[number]>;
export function createRoutedHrBenefitsService(): RoutedHrBenefitsService {
  return createRoutedByOps(HrBenefitsService, 'hrBenefits', HR_BENEFITS_LAN_OPS) as never;
}

/** TrainingService writes (static class). Run on the Host when called from a LAN client. */
export const HR_TRAINING_LAN_OPS = [
  'addJobSkill',
  'createCourse',
  'createSkill',
  'createTrainer',
  'enroll',
  'postCourseCost',
  'recordExpense'
] as const satisfies readonly (keyof typeof TrainingService)[];
export type RoutedTrainingService = Routed<typeof TrainingService, typeof HR_TRAINING_LAN_OPS[number]>;
export function createRoutedTrainingService(): RoutedTrainingService {
  return createRoutedByOps(TrainingService, 'hrTraining', HR_TRAINING_LAN_OPS) as never;
}

/** PerformanceService writes (static class). Run on the Host when called from a LAN client. */
export const HR_PERFORMANCE_LAN_OPS = [
  'addEvaluationItem',
  'submitEvaluation',
  'autoCreateEvaluations',
  'autoScoreAllAttendance',
  'createCycle',
  'createEvaluation',
  'createGoal',
  'createKpi',
  'createPip',
  'createReward',
  'syncAttendanceKpi'
] as const satisfies readonly (keyof typeof PerformanceService)[];
export type RoutedPerformanceService = Routed<typeof PerformanceService, typeof HR_PERFORMANCE_LAN_OPS[number]>;
export function createRoutedPerformanceService(): RoutedPerformanceService {
  return createRoutedByOps(PerformanceService, 'hrPerformance', HR_PERFORMANCE_LAN_OPS) as never;
}

/** WorkforcePlanningService writes (static class). Run on the Host when called from a LAN client. */
export const HR_WORKFORCE_LAN_OPS = [
  'approveWorkforcePlan',
  'closeHiringRequisition',
  'closeWorkforcePlan',
  'createHiringRequisition',
  'decideHiringRequisition',
  'deleteWorkforcePlan',
  'generateShortageSurplusAlerts',
  'saveWorkforcePlan'
] as const satisfies readonly (keyof typeof WorkforcePlanningService)[];
export type RoutedWorkforcePlanningService = Routed<typeof WorkforcePlanningService, typeof HR_WORKFORCE_LAN_OPS[number]>;
export function createRoutedWorkforcePlanningService(): RoutedWorkforcePlanningService {
  return createRoutedByOps(WorkforcePlanningService, 'hrWorkforce', HR_WORKFORCE_LAN_OPS) as never;
}

/** Requisitions, jobs, candidates, interviews, offers and hiring. */
export const RECRUITMENT_LAN_OPS = [
  'createJob',
  'createCandidate',
  'setJobStatus',
  'setCandidateStatus',
  'approveJob',
  'setJobPublished',
  'scheduleInterview',
  'evaluateInterview',
  'createOffer',
  'setOfferStatus',
  'hireCandidate',
  'updateRequisition',
  'createRequisition',
  'decideRequisitionStep',
  'submitRequisition',
  'convertRequisitionToJob',
  'cancelRequisition'
] as const satisfies readonly (keyof RecruitmentService)[];
export type RoutedRecruitmentService = Routed<RecruitmentService, typeof RECRUITMENT_LAN_OPS[number]>;
export function createRoutedRecruitmentService(): RoutedRecruitmentService {
  return createRoutedByOps(new RecruitmentService(), 'recruitment', RECRUITMENT_LAN_OPS) as never;
}

/** EmployeeClearanceService writes (static class). Run on the Host when called from a LAN client. */
export const HR_CLEARANCE_LAN_OPS = [
  'approveClearance',
  'cancelClearance',
  'createEmployeeClearance',
  'createExitInterview',
  'issueClearanceCertificate',
  'rejectClearance',
  'updateChecklistItem',
  'verifyAssetReturn'
] as const satisfies readonly (keyof typeof EmployeeClearanceService)[];
export type RoutedEmployeeClearanceService = Routed<typeof EmployeeClearanceService, typeof HR_CLEARANCE_LAN_OPS[number]>;
export function createRoutedEmployeeClearanceService(): RoutedEmployeeClearanceService {
  return createRoutedByOps(EmployeeClearanceService, 'hrClearance', HR_CLEARANCE_LAN_OPS) as never;
}

/** HrMovementsService writes (static class). Run on the Host when called from a LAN client. */
export const HR_MOVEMENTS_LAN_OPS = [
  'approve',
  'cancel',
  'createMovement',
  'execute',
  'reject',
  'setEffectiveDate',
  'submitForApproval'
] as const satisfies readonly (keyof typeof HrMovementsService)[];
export type RoutedHrMovementsService = Routed<typeof HrMovementsService, typeof HR_MOVEMENTS_LAN_OPS[number]>;
export function createRoutedHrMovementsService(): RoutedHrMovementsService {
  return createRoutedByOps(HrMovementsService, 'hrMovements', HR_MOVEMENTS_LAN_OPS) as never;
}

/** HrHseService writes (static class). Run on the Host when called from a LAN client. */
export const HR_HSE_LAN_OPS = [
  'approveFitness',
  'closeIncident',
  'createIncident',
  'createMedicalFitness',
  'createPpe',
  'recordPpeReceipt',
  'requestPpeReplacement',
  'returnPpe',
  'updateIncidentInvestigation',
  'uploadFitnessReport'
] as const satisfies readonly (keyof typeof HrHseService)[];
export type RoutedHrHseService = Routed<typeof HrHseService, typeof HR_HSE_LAN_OPS[number]>;
export function createRoutedHrHseService(): RoutedHrHseService {
  return createRoutedByOps(HrHseService, 'hrHse', HR_HSE_LAN_OPS) as never;
}

/** PayrollSocialInsuranceService writes (static class). Run on the Host when called from a LAN client. */
export const HR_SOCIAL_INSURANCE_LAN_OPS = [
  'deleteEndOfServiceRule',
  'deleteSocialInsuranceRule',
  'saveEndOfServiceRule',
  'saveSocialInsuranceRule'
] as const satisfies readonly (keyof typeof PayrollSocialInsuranceService)[];
export type RoutedPayrollSocialInsuranceService = Routed<typeof PayrollSocialInsuranceService, typeof HR_SOCIAL_INSURANCE_LAN_OPS[number]>;
export function createRoutedPayrollSocialInsuranceService(): RoutedPayrollSocialInsuranceService {
  return createRoutedByOps(PayrollSocialInsuranceService, 'hrSocialInsurance', HR_SOCIAL_INSURANCE_LAN_OPS) as never;
}

/** HrReportsService writes (static class). Run on the Host when called from a LAN client. */
export const HR_REPORTS_LAN_OPS = [
  'createSchedule',
  'savePreset'
] as const satisfies readonly (keyof typeof HrReportsService)[];
export type RoutedHrReportsService = Routed<typeof HrReportsService, typeof HR_REPORTS_LAN_OPS[number]>;
export function createRoutedHrReportsService(): RoutedHrReportsService {
  return createRoutedByOps(HrReportsService, 'hrReports', HR_REPORTS_LAN_OPS) as never;
}

/** Employment contracts (create/approve/activate/renew/terminate...). */
export const CONTRACT_LAN_OPS = [
  'createContract',
  'updateContract',
  'approveContract',
  'attachSignedDocument',
  'submitForReview',
  'activateContract',
  'renewContract',
  'terminateContract',
  'deleteContract'
] as const satisfies readonly (keyof ContractService)[];
/** Employee documents and versions. */
export const EMPLOYEE_DOCUMENT_LAN_OPS = [
  'createDocument',
  'updateDocument',
  'archiveDocument',
  'addVersion'
] as const satisfies readonly (keyof EmployeeDocumentService)[];
export type RoutedContractService = Routed<ContractService, typeof CONTRACT_LAN_OPS[number]>;
export type RoutedEmployeeDocumentService = Routed<EmployeeDocumentService, typeof EMPLOYEE_DOCUMENT_LAN_OPS[number]>;
export function createRoutedContractService(): RoutedContractService {
  return createRoutedByOps(new ContractService(), 'hrContracts', CONTRACT_LAN_OPS) as never;
}
export function createRoutedEmployeeDocumentService(): RoutedEmployeeDocumentService {
  return createRoutedByOps(new EmployeeDocumentService(), 'hrDocuments', EMPLOYEE_DOCUMENT_LAN_OPS) as never;
}

/** Shift templates, schedules, entries and labor requirements. */
export const SHIFT_LAN_OPS = [
  'saveShiftTemplate',
  'duplicateShiftTemplate',
  'updateShiftTemplateStatus',
  'createShiftSchedule',
  'upsertScheduleEntry',
  'autoDistributeSchedule',
  'copySchedulePattern',
  'swapScheduleEntries',
  'updateScheduleStatus',
  'saveLaborRequirement'
] as const satisfies readonly (keyof ShiftManagementFacade)[];
export type RoutedShiftManagement = Routed<ShiftManagementFacade, typeof SHIFT_LAN_OPS[number]>;
export function createRoutedShiftManagement(): RoutedShiftManagement {
  return createRoutedByOps(new ShiftManagementFacade(), 'hrShifts', SHIFT_LAN_OPS) as never;
}

/** AttendanceDeviceService writes (static class). Run on the Host when called from a LAN client. */
export const HR_DEVICES_LAN_OPS = [
  'createAttendanceDevice',
  'createMobileAttendanceSession',
  'deleteAttendanceDevice',
  'importDeviceRecords',
  'linkRecordToEmployee',
  'mapEmployeeDeviceCode',
  'processPendingRecords',
  'retryUnsyncedRecords',
  'updateAttendanceDevice',
  'verifyMobileSession'
] as const satisfies readonly (keyof typeof AttendanceDeviceService)[];
export type RoutedAttendanceDeviceService = Routed<typeof AttendanceDeviceService, typeof HR_DEVICES_LAN_OPS[number]>;
export function createRoutedAttendanceDeviceService(): RoutedAttendanceDeviceService {
  return createRoutedByOps(AttendanceDeviceService, 'hrDevices', HR_DEVICES_LAN_OPS) as never;
}

/** Departments, job titles/grades, cost centers, transfers, onboarding, custody, probation, offboarding. */
export const HR_ORGANIZATION_LAN_OPS = [
  'createDepartment', 'updateDepartment', 'deactivateDepartment', 'updateDepartmentStructure', 'setApprovalChain',
  'createJobTitle', 'updateJobTitle', 'updateJobTitleDetails', 'deactivateJobTitle',
  'createJobGrade', 'deactivateJobGrade', 'createCostCenter', 'updateCostCenter', 'deactivateCostCenter',
  'transferEmployee', 'addLifecycleEvent', 'promoteEmployee',
  'createOnboardingChecklist', 'completeOnboardingTask', 'cancelOnboardingTask',
  'assignCustodyItem', 'returnCustodyItem',
  'createProbationReview', 'submitProbationReview', 'runProbationCycle',
  'requestOffboardingApproval', 'finalizeOffboarding', 'notifyHrAlerts',
] as const satisfies readonly (keyof EmployeeOrganizationService)[];

export type RoutedEmployeeOrganizationService = Routed<EmployeeOrganizationService, typeof HR_ORGANIZATION_LAN_OPS[number]>;
export function createRoutedEmployeeOrganizationService(): RoutedEmployeeOrganizationService {
  return createRoutedByOps(new EmployeeOrganizationService(), 'hrOrganization', HR_ORGANIZATION_LAN_OPS) as never;
}

/** Overtime requests, exit permissions and missions (document store). Served as `hrRecords.<method>`. */
export const HR_RECORD_LAN_OPS = ['replaceAll'] as const satisfies readonly (keyof typeof HrRecordStoreService)[];
export type RoutedHrRecordStore = Routed<typeof HrRecordStoreService, typeof HR_RECORD_LAN_OPS[number]>;
export function createRoutedHrRecordStore(): RoutedHrRecordStore {
  return createRoutedByOps(HrRecordStoreService, 'hrRecords', HR_RECORD_LAN_OPS) as never;
}
