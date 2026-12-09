import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { AUDIT_GENESIS_HASH, computeAuditRecordHash } from './auditHash';

export interface AuditWriteEntry {
  userId?: string;
  userName?: string;
  action: string;
  module: string;
  recordId?: string;
  oldValues?: string;
  newValues?: string;
  ipAddress?: string;
  page?: string;
  reason?: string;
  sessionId?: string;
  /** Origin of the event; defaults to APP for on-device business activity. */
  source?: string;
  /** Outcome of the action; defaults to SUCCESS. */
  status?: string;
}

/**
 * Low-level append-only audit writer.
 *
 * Kept dependency-free of `AuthService`/`PermissionService` so that permission
 * checks can record security events without importing the read/query side of
 * `AuditService`. Never throws: logging must not break a business action.
 *
 * Every write is linked to its predecessor with a SHA-256 hash chain
 * (migration 346), so deleting or editing history breaks verification.
 */
type AuditForwarder = (entry: AuditWriteEntry) => boolean;
let auditForwarder: AuditForwarder | null = null;

/**
 * A LAN client replica is overwritten by the Host snapshot, so a locally written audit row would
 * vanish. The client registers a forwarder that ships the entry to the Host, which appends it to its
 * own hash chain. Returning true means the entry was handed off and must not be written locally.
 */
export function setAuditForwarder(forwarder: AuditForwarder | null): void {
  auditForwarder = forwarder;
}

export function writeAuditLog(entry: AuditWriteEntry): void {
  try {
    if (auditForwarder?.(entry)) return;
    const db = DatabaseManager.getInstance();
    const id = `aud_${uuidv4().substring(0, 10)}`;
    const createdAt = new Date().toISOString();
    const userId = entry.userId || 'system';
    const userName = entry.userName || 'النظام';
    const oldValues = entry.oldValues || null;
    const newValues = entry.newValues || null;
    const recordId = entry.recordId || null;

    const latest = db.query<{ recordHash: string | null; record_hash?: string | null }>(
      'SELECT record_hash AS recordHash FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 1'
    )[0];
    const prevHash = latest?.recordHash ?? latest?.record_hash ?? AUDIT_GENESIS_HASH;
    const recordHash = computeAuditRecordHash({
      prevHash,
      id,
      userId,
      userName,
      action: entry.action,
      module: entry.module,
      recordId,
      oldValues,
      newValues,
      createdAt,
    });

    db.run(
      `INSERT INTO audit_logs
         (id, user_id, user_name, action, module, record_id, old_values, new_values,
          ip_address, page, reason, session_id, source, status, prev_hash, record_hash, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        userId,
        userName,
        entry.action,
        entry.module,
        recordId,
        oldValues,
        newValues,
        entry.ipAddress || null,
        entry.page || null,
        entry.reason || null,
        entry.sessionId || null,
        entry.source || 'APP',
        entry.status || 'SUCCESS',
        prevHash,
        recordHash,
        createdAt,
      ]
    );
  } catch (error) {
    console.error('Failed to write audit log', error);
  }
}
