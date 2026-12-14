import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { PermissionService } from '../auth/PermissionService';
import { writeAuditLog } from '../security/auditWriter';
import { AUDIT_GENESIS_HASH, computeAuditRecordHash } from '../security/auditHash';

export interface AuditIntegrityEntry {
  id: string;
  userId: string;
  userName: string;
  action: string;
  module: string;
  recordId: string | null;
  oldValues: string | null;
  newValues: string | null;
  source: string;
  status: string;
  prevHash: string | null;
  recordHash: string | null;
  createdAt: string;
  branchId: string | null;
  deviceCode: string | null;
}

export interface AuditIntegrityIssue {
  id: string;
  index: number;
  kind: 'BROKEN_LINK' | 'HASH_MISMATCH' | 'MISSING_HASH';
  expected: string;
  actual: string;
}

export interface AuditIntegrityReport {
  checked: number;
  healthy: boolean;
  issues: AuditIntegrityIssue[];
  checkedAt: string;
}

export interface AuditEntryFilters {
  module?: string;
  action?: string;
  recordId?: string;
  userId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  limit?: number;
}

/**
 * Read-only integrity controls for the tamper-evident audit trail.
 *
 * Restaurant edits, cancellations, discounts and approvals are ordinary
 * `audit_logs` rows; this service exposes verification and a filtered view so
 * a manager can confirm that no record was rewritten after the fact.
 */
export class RestaurantAuditIntegrityService {
  private db = DatabaseManager.getInstance();

  private requirePermission(permission: string) {
    ModuleRegistryService.assertModuleEnabled('restaurant');
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, permission);
    return actor;
  }

  /**
   * Appends a restaurant audit event. The hash chain and `created_at` are
   * supplied by the central writer so verification stays reproducible.
   */
  public record(input: {
    actor: { id: string; fullName: string };
    action: string;
    recordId: string;
    oldValues?: object | null;
    newValues?: object | null;
    reason?: string;
    status?: string;
  }): void {
    writeAuditLog({
      userId: input.actor.id,
      userName: input.actor.fullName,
      action: input.action,
      module: 'RESTAURANT',
      recordId: input.recordId,
      oldValues: input.oldValues ? JSON.stringify(input.oldValues) : undefined,
      newValues: input.newValues ? JSON.stringify(input.newValues) : undefined,
      reason: input.reason,
      source: 'RESTAURANT',
      status: input.status || 'SUCCESS',
    });
  }

  /** Filtered, newest-first audit entries. */
  public getEntries(filters: AuditEntryFilters = {}): AuditIntegrityEntry[] {
    this.requirePermission('restaurant.audit.view');
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filters.module) { clauses.push('module = ?'); params.push(filters.module); }
    if (filters.action) { clauses.push('action LIKE ?'); params.push(`%${filters.action}%`); }
    if (filters.recordId) { clauses.push('record_id = ?'); params.push(filters.recordId); }
    if (filters.userId) { clauses.push('user_id = ?'); params.push(filters.userId); }
    if (filters.dateFrom) { clauses.push('substr(created_at, 1, 10) >= ?'); params.push(filters.dateFrom); }
    if (filters.dateTo) { clauses.push('substr(created_at, 1, 10) <= ?'); params.push(filters.dateTo); }
    if (filters.search) {
      clauses.push('(action LIKE ? OR user_name LIKE ? OR record_id LIKE ?)');
      params.push(`%${filters.search}%`, `%${filters.search}%`, `%${filters.search}%`);
    }
    const limit = Math.min(Math.max(Number(filters.limit) || 300, 1), 1000);
    return this.db.query<any>(
      `SELECT id, user_id AS userId, user_name AS userName, action, module,
              record_id AS recordId, old_values AS oldValues, new_values AS newValues,
              source, status, prev_hash AS prevHash, record_hash AS recordHash,
              created_at AS createdAt, branch_id AS branchId, device_code AS deviceCode
       FROM audit_logs
       ${clauses.length ? `WHERE ${clauses.join(' AND ')}` : ''}
       ORDER BY created_at DESC, id DESC LIMIT ?`,
      [...params, limit]
    ).map((row) => ({
      ...row,
      source: row.source || 'APP',
      status: row.status || 'SUCCESS',
      branchId: row.branchId ?? null,
      deviceCode: row.deviceCode ?? null,
    }));
  }

  /**
   * Walks the whole chain in chronological order and re-computes every digest.
   * Any edit, deletion or reordering is reported as an issue.
   */
  public verifyChain(): AuditIntegrityReport {
    this.requirePermission('restaurant.audit.verify');
    const rows = this.db.query<any>(
      `SELECT id, user_id AS userId, user_name AS userName, action, module,
              record_id AS recordId, old_values AS oldValues, new_values AS newValues,
              prev_hash AS prevHash, record_hash AS recordHash, created_at AS createdAt,
              branch_id AS branchId, device_code AS deviceCode
       FROM audit_logs ORDER BY created_at, rowid`
    );
    const issues: AuditIntegrityIssue[] = [];
    // Retention archives the chain prefix to a separate encrypted file; the
    // ledger's checkpoint hash (last archived record_hash) legitimises the
    // first surviving link instead of reporting it as tampering.
    const archiveCheckpoints = new Set<string>();
    try {
      for (const row of this.db.query<{ h: string }>(
        `SELECT chain_checkpoint_hash AS h FROM platform_audit_retention_archives
         WHERE chain_checkpoint_hash IS NOT NULL`,
      )) archiveCheckpoints.add(row.h);
    } catch { /* ledger/table predates migration 428 — no checkpoints */ }
    let expectedPrev = AUDIT_GENESIS_HASH;
    rows.forEach((row, index) => {
      if (!row.recordHash || !row.prevHash) {
        issues.push({ id: row.id, index, kind: 'MISSING_HASH', expected: expectedPrev, actual: row.recordHash ?? '' });
        return;
      }
      const atArchiveBoundary = index === 0 && archiveCheckpoints.has(row.prevHash);
      if (!atArchiveBoundary && row.prevHash !== expectedPrev) {
        issues.push({ id: row.id, index, kind: 'BROKEN_LINK', expected: expectedPrev, actual: row.prevHash });
      }
      const recomputed = computeAuditRecordHash({
        prevHash: row.prevHash,
        id: row.id,
        userId: row.userId || 'system',
        userName: row.userName || 'النظام',
        action: row.action,
        module: row.module,
        recordId: row.recordId ?? null,
        oldValues: row.oldValues ?? null,
        newValues: row.newValues ?? null,
        createdAt: row.createdAt,
        branchId: row.branchId ?? null,
        deviceCode: row.deviceCode ?? null,
      });
      if (recomputed !== row.recordHash) {
        issues.push({ id: row.id, index, kind: 'HASH_MISMATCH', expected: recomputed, actual: row.recordHash });
      }
      expectedPrev = row.recordHash;
    });
    return {
      checked: rows.length,
      healthy: issues.length === 0,
      issues,
      checkedAt: new Date().toISOString(),
    };
  }

  /**
   * Confirms the append-only guard is active by inspecting the trigger
   * definitions in sqlite_master. Read-only — probing with a real write would
   * leave an unchained row in history.
   */
  public isAppendOnlyEnforced(): boolean {
    this.requirePermission('restaurant.audit.verify');
    const rows = this.db.query<{ name: string }>(
      `SELECT name FROM sqlite_master
       WHERE type = 'trigger' AND tbl_name = 'audit_logs'
         AND name IN ('trg_audit_logs_prevent_update', 'trg_audit_logs_prevent_delete')`
    );
    const names = new Set(rows.map((row) => row.name));
    return names.has('trg_audit_logs_prevent_update') && names.has('trg_audit_logs_prevent_delete');
  }
}
