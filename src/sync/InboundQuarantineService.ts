import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { AuthService } from '../services/domains/auth/AuthService';
import { PermissionService } from '../services/domains/auth/PermissionService';
import { InboxRepository } from './InboxRepository.ts';
import { SyncAuditLogger } from './SyncAuditLogger.ts';
import { SYNC_DLQ_MANAGE } from './SyncDeadLetterService.ts';

const VIEW_CODES = ['admin.view', 'ui.admin.sync_center.view', SYNC_DLQ_MANAGE];

export interface QuarantinedEvent {
  eventId: string;
  entityType: string;
  entityId: string;
  operation: string;
  entityVersion: number;
  sourceBranchId: string | null;
  receivedAt: string;
  attempts: number;
  error: string;
}

/**
 * Incoming events that failed to apply MAX_APPLY_ATTEMPTS times are quarantined
 * (REJECTED) so they stop blocking the cursor. This service makes that visible
 * and lets an authorised operator put them back in the apply queue once the
 * cause (missing handler, newer schema, bad data) has been fixed.
 */
export class InboundQuarantineService {
  private readonly db: DatabaseManager;
  private readonly inbox: InboxRepository;
  private readonly audit: SyncAuditLogger;

  constructor(db?: DatabaseManager) {
    this.db = db || DatabaseManager.getInstance();
    this.inbox = new InboxRepository(this.db);
    this.audit = new SyncAuditLogger(this.db);
  }

  count(): number {
    return this.inbox.countRejected();
  }

  list(limit = 200): QuarantinedEvent[] {
    const actor = AuthService.requireAuth();
    const allowed = VIEW_CODES.some((code) => {
      try { PermissionService.require(actor, code); return true; } catch { return false; }
    });
    if (!allowed) throw new Error('ليس لديك صلاحية عرض الأحداث الواردة المعزولة.');
    return this.inbox.listRejected(limit).map((row) => {
      const raw = row.error ?? '';
      const match = /^\[#(\d+)\] ([\s\S]*)$/.exec(raw);
      return {
        eventId: row.eventId,
        entityType: row.entityType,
        entityId: row.entityId,
        operation: row.operationType,
        entityVersion: row.entityVersion,
        sourceBranchId: row.sourceBranchId,
        receivedAt: row.receivedAt,
        attempts: match ? Number(match[1]) : 0,
        error: match ? match[2] : raw,
      };
    });
  }

  /** Re-queue the given quarantined events (or all of them when no ids are given). */
  retry(eventIds?: string[]): { requeued: number } {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, SYNC_DLQ_MANAGE);
    const ids = eventIds && eventIds.length > 0
      ? [...new Set(eventIds)].slice(0, 500)
      : this.inbox.listRejected(500).map((row) => row.eventId);
    const requeued = this.inbox.requeueRejected(ids);
    this.audit.log({
      branchId: null,
      action: 'INBOX_QUARANTINE_RETRY',
      details: { requeued, actorId: actor.id, eventIds: ids.slice(0, 50) },
    });
    return { requeued };
  }
}
