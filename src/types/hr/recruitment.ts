export type RecruitmentJobStatus = 'OPEN' | 'ON_HOLD' | 'CLOSED';
export type RecruitmentApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type RecruitmentEmploymentType = 'FULL_TIME' | 'PART_TIME' | 'CONTRACT' | 'TEMPORARY' | 'INTERNSHIP';
export type RecruitmentCandidateStatus =
  | 'NEW'
  | 'SCREENING'
  | 'SHORTLISTED'
  | 'FIRST_INTERVIEW'
  | 'TECHNICAL_INTERVIEW'
  | 'INTERVIEW'
  | 'MEDICAL_CHECK'
  | 'ACCEPTED'
  | 'OFFER'
  | 'WAITLISTED'
  | 'HIRED'
  | 'REJECTED';
export type RecruitmentInterviewResult = 'PASS' | 'FAIL' | 'PENDING' | 'ADDITIONAL_INTERVIEW';
export type RecruitmentOfferStatus = 'DRAFT' | 'SENT' | 'ACCEPTED' | 'DECLINED' | 'WITHDRAWN';

export type RecruitmentRequisitionStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'RETURNED'
  | 'CANCELLED'
  | 'CONVERTED';

export type RecruitmentApprovalRoleKey =
  | 'DEPT_MANAGER'
  | 'FACTORY_MANAGER'
  | 'HR'
  | 'FINANCE'
  | 'FINAL_APPROVAL';

export type RecruitmentApprovalStepStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'RETURNED' | 'SKIPPED';

export interface RecruitmentApprovalStep {
  id: string;
  requisitionId: string;
  stepOrder: number;
  roleKey: RecruitmentApprovalRoleKey;
  roleLabel: string;
  status: RecruitmentApprovalStepStatus;
  approverName: string | null;
  decidedAt: string | null;
  notes: string | null;
}

export interface RecruitmentRequisition {
  id: string;
  requisitionNumber: string;
  branchId: string;
  branchName?: string | null;
  directorate: string | null;
  department: string;
  jobTitle: string;
  requestedCount: number;
  currentCount: number;
  shortageCount: number;
  reason: string;
  neededDate: string;
  employmentType: RecruitmentEmploymentType;
  proposedSalary: number;
  requiredShifts: string | null;
  requiredSkills: string | null;
  requiredQualifications: string | null;
  requesterName: string;
  status: RecruitmentRequisitionStatus;
  currentApprovalStep: number;
  jobPostingId: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  approvals?: RecruitmentApprovalStep[];
}

export interface CreateRecruitmentRequisitionDTO {
  branchId?: string;
  directorate?: string | null;
  department: string;
  jobTitle: string;
  requestedCount: number;
  currentCount?: number;
  reason: string;
  neededDate: string;
  employmentType: RecruitmentEmploymentType;
  proposedSalary?: number;
  requiredShifts?: string | null;
  requiredSkills?: string | null;
  requiredQualifications?: string | null;
  requesterName: string;
}

export type UpdateRecruitmentRequisitionDTO = Partial<CreateRecruitmentRequisitionDTO>;

export interface RecruitmentJob {
  id: string;
  title: string;
  department: string;
  location: string | null;
  employmentType: RecruitmentEmploymentType;
  openings: number;
  hiredCount: number;
  description: string | null;
  requirements: string | null;
  status: RecruitmentJobStatus;
  approvalStatus: RecruitmentApprovalStatus;
  approvedBy: string | null;
  approvedAt: string | null;
  isPublished: number;
  branchId: string;
  branchName?: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface RecruitmentCandidate {
  id: string;
  jobId: string;
  jobTitle?: string;
  jobLocation?: string | null;
  jobEmploymentType?: RecruitmentEmploymentType;
  branchId: string;
  branchName?: string | null;
  fullName: string;
  candidateNumber?: string | null;
  phone: string | null;
  email: string | null;
  qualification?: string | null;
  experienceYears?: number;
  expectedSalary?: number;
  rejectionReason?: string | null;
  source: string | null;
  status: RecruitmentCandidateStatus;
  employeeId: string | null;
  employeeContractId?: string | null;
  hiredAt: string | null;
  appliedAt: string;
  notes: string | null;
  resumeStorageName: string | null;
  resumeFileName: string | null;
  resumeMimeType: string | null;
  resumeFileSize: number | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateRecruitmentJobDTO {
  title: string;
  department: string;
  location?: string | null;
  employmentType: RecruitmentEmploymentType;
  openings: number;
  description?: string | null;
  requirements?: string | null;
}

export interface CreateRecruitmentCandidateDTO {
  jobId: string;
  fullName: string;
  phone?: string | null;
  email?: string | null;
  qualification?: string | null;
  experienceYears?: number;
  expectedSalary?: number;
  source?: string | null;
  notes?: string | null;
  resume?: RecruitmentResumeInput | null;
}

export interface RecruitmentResumeInput {
  storageName: string;
  fileName: string;
  mimeType: string;
  fileSize: number;
  checksum: string;
}

export interface RecruitmentInterview {
  id: string;
  candidateId: string;
  candidateName?: string;
  jobTitle?: string;
  scheduledAt: string;
  interviewer: string;
  location: string | null;
  status: 'SCHEDULED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  score: number | null;
  technicalScore?: number | null;
  experienceScore?: number | null;
  behaviorScore?: number | null;
  criteriaScoresJson?: string | null;
  result: RecruitmentInterviewResult | null;
  evaluation: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
}

export interface RecruitmentOffer {
  id: string;
  candidateId: string;
  candidateName?: string;
  salary: number;
  allowances?: number;
  salaryType: 'MONTHLY' | 'DAILY';
  jobTitle?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  startDate?: string | null;
  employmentType?: RecruitmentEmploymentType;
  probationDays?: number;
  offeredAt: string;
  expiresAt: string | null;
  status: RecruitmentOfferStatus;
  terms: string | null;
}

export interface CreateRecruitmentInterviewDTO {
  scheduledAt: string;
  interviewer: string;
  location?: string | null;
}

export interface EvaluateRecruitmentInterviewDTO {
  score: number;
  technicalScore?: number | null;
  experienceScore?: number | null;
  behaviorScore?: number | null;
  criteriaScoresJson?: string | null;
  result: RecruitmentInterviewResult;
  evaluation?: string | null;
}

export interface CreateRecruitmentOfferDTO {
  salary: number;
  allowances?: number;
  salaryType: 'MONTHLY' | 'DAILY';
  jobTitle?: string | null;
  branchId?: string | null;
  startDate?: string | null;
  employmentType?: RecruitmentEmploymentType;
  probationDays?: number;
  offeredAt: string;
  expiresAt?: string | null;
  terms?: string | null;
}

export interface HireRecruitmentCandidateDTO {
  phone: string;
  location: string;
  joinedDate: string;
  baseSalary: number;
  salaryType: 'MONTHLY' | 'DAILY';
  createDraftContract?: boolean;
}

export interface RecruitmentSummary {
  openJobs: number;
  candidates: number;
  interviews: number;
  offers: number;
  hires: number;
}
