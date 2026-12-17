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
  branchName: string | null;
  deviceCode: string | null;
  ipAddress: string | null;
  page: string | null;
  reason: string | null;
  /** Evidence/attachment name carried in the recorded snapshot, when present. */
  evidenceName: string | null;
}

export interface AuditVerificationRecord {
  checkedAt: string;
  healthy: boolean;
  checked: number;
  issues: number;
  status: string;
}

export interface AuditRetentionInfo {
  retentionDays: number;
  totalEntries: number;
  oldestEntryAt: string | null;
  newestEntryAt: string | null;
  archivedRecords: number;
  archives: Array<{
    id: string;
    archiveName: string;
    recordCount: number;
    dateFrom: string;
    dateTo: string;
    filePath: string | null;
    checksumSha256: string | null;
    status: string;
    checkpointHash: string | null;
    createdAt: string;
  }>;
}

export interface AuditTrailStats {
  total: number;
  today: number;
  failed: number;
  approvals: number;
  byStatus: Array<{ status: string; count: number }>;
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

/** Evidence attachment name embedded in a recorded snapshot, when the source event kept one. */
function extractEvidenceName(raw: string | null): string | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const name = parsed.attachmentName ?? parsed.attachment_name ?? parsed.evidenceName;
    return typeof name === 'string' && name.trim() ? name : null;
  } catch { return null; }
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
    ipAddress?: string;
    page?: string;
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
      ipAddress: input.ipAddress,
      page: input.page,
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
      `SELECT a.id, a.user_id AS userId, a.user_name AS userName, a.action, a.module,
              a.record_id AS recordId, a.old_values AS oldValues, a.new_values AS newValues,
              a.source, a.status, a.prev_hash AS prevHash, a.record_hash AS recordHash,
              a.created_at AS createdAt, a.branch_id AS branchId, b.name AS branchName,
              a.device_code AS deviceCode, a.ip_address AS ipAddress, a.page, a.reason
       FROM audit_logs a
       LEFT JOIN branches b ON b.id = a.branch_id
       ${clauses.length ? `WHERE ${clauses.map((c) => c.replace(/\b(module|action|record_id|user_id|created_at|user_name)\b/g, 'a.$1')).join(' AND ')}` : ''}
       ORDER BY a.created_at DESC, a.id DESC LIMIT ?`,
      [...params, limit]
    ).map((row) => ({
      ...row,
      source: row.source || 'APP',
      status: row.status || 'SUCCESS',
      branchId: row.branchId ?? null,
      branchName: row.branchName ?? null,
      deviceCode: row.deviceCode ?? null,
      ipAddress: row.ipAddress ?? null,
      page: row.page ?? null,
      reason: row.reason ?? null,
      evidenceName: extractEvidenceName(row.newValues),
    }));
  }

  /**
   * Walks the whole chain in append (rowid) order and re-computes every digest.
   * Any edit, deletion or reordering is reported as an issue.
   */
  public verifyChain(): AuditIntegrityReport {
    this.requirePermission('restaurant.audit.verify');
    const rows = this.db.query<any>(
      `SELECT id, user_id AS userId, user_name AS userName, action, module,
              record_id AS recordId, old_values AS oldValues, new_values AS newValues,
              prev_hash AS prevHash, record_hash AS recordHash, created_at AS createdAt,
              branch_id AS branchId, device_code AS deviceCode,
              entity_type AS entityType, approval_reference AS approvalReference, site_id AS siteId
       FROM audit_logs ORDER BY rowid`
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
        entityType: row.entityType ?? null,
        approvalReference: row.approvalReference ?? null,
        siteId: row.siteId ?? null,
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
   * Runs a full chain verification and records the verification itself as a
   * chained audit event, so periodic checks leave their own evidence trail.
   */
  public verifyAndRecord(): AuditIntegrityReport {
    const report = this.verifyChain();
    const actor = AuthService.requireAuth();
    this.record({
      actor: { id: actor.id, fullName: actor.fullName },
      action: 'التحقق من سلسلة التدقيق',
      recordId: 'audit-chain',
      newValues: {
        healthy: report.healthy,
        checked: report.checked,
        issues: report.issues.length,
        issueKinds: [...new Set(report.issues.map((i) => i.kind))],
      },
      reason: report.healthy ? undefined : `اكتشاف ${report.issues.length} مخالفة في سلامة سجل التدقيق`,
      status: report.healthy ? 'SUCCESS' : 'FAILED',
      page: '/restaurant/audit',
    });
    return report;
  }

  /** The most recent recorded periodic verification, if any. */
  public getLastVerification(): AuditVerificationRecord | null {
    this.requirePermission('restaurant.audit.view');
    const row = this.db.query<any>(
      `SELECT created_at AS createdAt, status, new_values AS newValues
       FROM audit_logs
       WHERE action = 'التحقق من سلسلة التدقيق' AND record_id = 'audit-chain'
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )[0];
    if (!row) return null;
    let parsed: { healthy?: boolean; checked?: number; issues?: number } = {};
    try { parsed = JSON.parse(row.newValues ?? '{}'); } catch { /* keep defaults */ }
    return {
      checkedAt: row.createdAt,
      healthy: parsed.healthy ?? row.status !== 'FAILED',
      checked: Number(parsed.checked ?? 0),
      issues: Number(parsed.issues ?? 0),
      status: row.status || 'SUCCESS',
    };
  }

  /** Retention/archival posture: configured days, archive ledger, and trail span. */
  public getRetentionInfo(): AuditRetentionInfo {
    this.requirePermission('restaurant.audit.view');
    let retentionDays = 365;
    try {
      const raw = this.db.query<{ value: string | null }>(
        `SELECT value FROM platform_settings WHERE key = 'policy.retention' LIMIT 1`,
      )[0]?.value;
      if (raw) {
        const parsed = JSON.parse(raw) as { auditRetentionDays?: number };
        if (Number.isFinite(parsed.auditRetentionDays) && Number(parsed.auditRetentionDays) > 0) {
          retentionDays = Math.floor(Number(parsed.auditRetentionDays));
        }
      }
    } catch { /* settings table/shape varies — default applies */ }
    let archives: AuditRetentionInfo['archives'] = [];
    try {
      archives = this.db.query<any>(
        `SELECT id, archive_name AS archiveName, record_count AS recordCount, date_from AS dateFrom,
                date_to AS dateTo, file_path AS filePath, checksum_sha256 AS checksumSha256,
                status, chain_checkpoint_hash AS checkpointHash, created_at AS createdAt
         FROM platform_audit_retention_archives
         ORDER BY created_at DESC LIMIT 50`,
      ).map((r: any) => ({ ...r, recordCount: Number(r.recordCount ?? 0) }));
    } catch { /* archive ledger optional on legacy DBs */ }
    const span = this.db.query<{ total: number; oldest: string | null; newest: string | null }>(
      `SELECT COUNT(*) AS total, MIN(created_at) AS oldest, MAX(created_at) AS newest FROM audit_logs`,
    )[0];
    return {
      retentionDays,
      totalEntries: Number(span?.total ?? 0),
      oldestEntryAt: span?.oldest ?? null,
      newestEntryAt: span?.newest ?? null,
      archivedRecords: archives.reduce((sum, a) => sum + a.recordCount, 0),
      archives,
    };
  }

  /** Volume/outcome summary of the trail (failures and approval-type events surface here). */
  public getTrailStats(): AuditTrailStats {
    this.requirePermission('restaurant.audit.view');
    const row = this.db.query<{ total: number; today: number; failed: number; approvals: number }>(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN date(created_at) = date('now') THEN 1 ELSE 0 END) AS today,
              SUM(CASE WHEN status = 'FAILED' THEN 1 ELSE 0 END) AS failed,
              SUM(CASE WHEN module = 'APPROVALS' OR action LIKE '%موافق%' OR action LIKE '%اعتماد%' OR action LIKE '%رفض%' THEN 1 ELSE 0 END) AS approvals
       FROM audit_logs`,
    )[0];
    const byStatus = this.db.query<{ status: string | null; count: number }>(
      `SELECT COALESCE(status, 'SUCCESS') AS status, COUNT(*) AS count FROM audit_logs GROUP BY status ORDER BY count DESC LIMIT 10`,
    ).map((r) => ({ status: r.status ?? 'SUCCESS', count: Number(r.count) }));
    return {
      total: Number(row?.total ?? 0),
      today: Number(row?.today ?? 0),
      failed: Number(row?.failed ?? 0),
      approvals: Number(row?.approvals ?? 0),
      byStatus,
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
