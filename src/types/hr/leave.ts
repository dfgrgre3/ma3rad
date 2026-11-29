export type LeaveType = 'ANNUAL' | 'SICK' | 'UNPAID' | 'OTHER';
export type LeaveStatus =
  | 'DRAFT'
  | 'PENDING'
  | 'RETURNED_FOR_EDIT'
  | 'DOCUMENT_REQUESTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export type AccrualMethod = 'MONTHLY' | 'ANNUAL_LUMP' | 'ON_DEMAND' | 'NONE';
export type PayrollImpact = 'FULL_PAY' | 'PARTIAL_PAY' | 'UNPAID_DEDUCTION' | 'COMPENSATORY';

export interface LeaveTypeConfig {
  id: string;
  code: string;
  name: string;
  baseType: LeaveType;
  isPaid: boolean;
  accrualMethod: AccrualMethod;
  eligibilityConditions: string;
  maxDaysPerYear: number | null;
  requiresDocument: boolean;
  approverRole: string;
  deductsFromAnnual: boolean;
  payrollImpact: PayrollImpact;
  carryoverRules: string;
  effectiveFrom: string;
  isActive: boolean;
}

export interface LeaveApprovalStep {
  stepOrder: number;
  roleName: string;
  label: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'SKIPPED';
  actorName?: string | null;
  actedAt?: string | null;
  note?: string | null;
}

export interface LeaveIntegrationImpact {
  balanceDeducted: boolean;
  scheduleUpdated: boolean;
  attendanceMarked: boolean;
  supervisorNotified: boolean;
  shiftHeadcountUpdated: boolean;
  payrollSynced: boolean;
  syncedAt: string;
}

export interface EmployeeLeaveRequest {
  id: string;
  employeeId: string;
  employeeName?: string | null;
  branchId: string;
  branchName?: string | null;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string | null;
  status: LeaveStatus;
  requestedBy: string;
  requesterName?: string | null;
  decidedBy: string | null;
  deciderName?: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
  leaveTypeCode?: string | null;
  leaveTypeName?: string | null;
  substituteEmployeeId?: string | null;
  substituteEmployeeName?: string | null;
  attachmentName?: string | null;
  approvalSteps?: LeaveApprovalStep[];
  integrationImpact?: LeaveIntegrationImpact | null;
}

export interface CreateLeaveRequestDTO {
  employeeId: string;
  leaveType?: LeaveType;
  leaveTypeCode?: string;
  startDate: string;
  endDate: string;
  reason?: string | null;
  substituteEmployeeId?: string | null;
  attachmentName?: string | null;
  isDraft?: boolean;
}

export interface LeaveFilters {
  status?: LeaveStatus | 'ALL';
  employeeId?: string;
  type?: LeaveType | 'ALL';
  from?: string;
  to?: string;
}

export interface LeaveSummary {
  pending: number;
  approved: number;
  rejected: number;
  cancelled: number;
  approvedDays: number;
  daysByType: Record<LeaveType, number>;
}
