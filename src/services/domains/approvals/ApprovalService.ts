import { ApprovalDecisionService } from './ApprovalDecisionService';
import { ApprovalQueryService } from './ApprovalQueryService';
import { ApprovalRequestService } from './ApprovalRequestService';
import type { ApprovalRequest, CreateApprovalRequestInput, PendingApprovalTask } from './approvalTypes';

export type { ApprovalRequest, ApprovalType, CreateApprovalRequestInput, PendingApprovalTask } from './approvalTypes';

export class ApprovalService {
  private readonly queries = new ApprovalQueryService();
  private readonly requests = new ApprovalRequestService();
  private readonly decisions = new ApprovalDecisionService();

  getRequests(status = 'ALL', search = '', type = 'ALL', companyId?: string): ApprovalRequest[] {
    return this.queries.getRequests(status, search, type, companyId);
  }

  getPendingTaskRequests(): Promise<PendingApprovalTask[]> {
    return this.queries.getPendingTaskRequests();
  }

  getRequestsForRecord(referenceId: string): ApprovalRequest[] {
    return this.queries.getRequestsForRecord(referenceId);
  }

  getStats(companyId?: string): { pending: number; approved: number; rejected: number; cancelled: number; expired: number } {
    return this.queries.getStats(companyId);
  }

  createRequest(input: CreateApprovalRequestInput): ApprovalRequest {
    return this.requests.createRequest(input);
  }

  decide(id: string, approved: boolean, notes?: string, options: { sodOverrideReason?: string } = {}): void {
    this.decisions.decide(id, approved, notes, options);
  }

  cancel(id: string): void {
    this.requests.cancel(id);
  }

  findApprovedDiscountRequest(customerId: string | null | undefined, amount: number): { id: string } | null {
    return this.requests.findApprovedDiscountRequest(customerId, amount);
  }
}
