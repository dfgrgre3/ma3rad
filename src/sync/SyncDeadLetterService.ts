import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { AuthService } from '../services/domains/auth/AuthService';
import { PermissionService } from '../services/domains/auth/PermissionService';
import { RetryScheduler } from './RetryScheduler.ts';
import { SyncAuditLogger } from './SyncAuditLogger.ts';

/**
 * Dead-letter queue management for the sync outbox (ADM-05).
 *
 * An event lands in DEAD_LETTER when its error is permanent or it ran out of
 * automatic retries. The outbox sends each entity's events strictly in order,
 * so a dead event BLOCKS every later event of the same entity (and, for
 * category/brand events, every later product event) until it is dealt with.
 *
 * Operators can:
 *  - RETRY: put the event back to PENDING with a fresh attempt budget. It is
 *    sent with the SAME eventId; the server stores events with
 *    INSERT OR IGNORE on UNIQUE(tenant_id, event_id), so a replay of an event
 *    that was in fact received never produces a second effect.
 *    Manual retries are capped per event (MAX_MANUAL_RETRIES).
 *  - DISCARD: archive the event (full copy, with reason) and remove it from
 *    the outbox, which unblocks the events queued behind it. The local data
 *    change stays; only its replication is abandoned.
 * Every action is logged to sync_dlq_actions and sync_audit_log.
 */

export const MAX_MANUAL_RETRIES = 3;
export const SYNC_DLQ_MANAGE = 'ui.admin.sync_center.manage';
const SYNC_DLQ_VIEW = ['admin.view', 'ui.admin.sync_center.view', SYNC_DLQ_MANAGE];

export interface DeadLetterRow {
  eventId: string;
  status: 'DEAD_LETTER' | 'FAILED';
  entityType: string;
  entityId: string;
  operation: string;
  entityVersion: number;
  branchId: string;
  attempts: number;
  lastError: string | null;
  /** True when the last error looks transient (network/timeout/5xx): a retry is likely to succeed. */
  transient: boolean;
  createdAt: string;
  nextRetryAt: string | null;
  /** Later events of the same entity (or dependent products) stuck behind this one. */
  blockedBehind: number;
  manualRetries: number;
}

export interface DeadLetterAction {
  id: string;
  action: 'RETRY' | 'DISCARD';
  reason: string;
  attemptsBefore: number;
  lastError: string | null;
  actorName: string | null;
  createdAt: string;
}

export interface DeadLetterDetail extends DeadLetterRow {
  payload: unknown;
  actions: DeadLetterAction[];
  blockedEvents: Array<{ eventId: string; operation: string; status: string; createdAt: string }>;
}

export interface DeadLetterStats {
  deadLetter: number;
  failed: number;
  blockedEvents: number;
  oldestDeadLetterAt: string | null;
  archived: number;
}

export class SyncDeadLetterService {
  private db: DatabaseManager;
  private retry = new RetryScheduler();
  private audit: SyncAuditLogger;

  constructor(db?: DatabaseManager) {
    this.db = db || DatabaseManager.getInstance();
    this.audit = new SyncAuditLogger(this.db);
  }

  private viewActor() {
    const actor = AuthService.requireAuth();
    const ok = SYNC_DLQ_VIEW.some((code) => { try { PermissionService.require(actor, code); return true; } catch { return false; } });
    if (!ok) throw new Error('ليس لديك صلاحية عرض قائمة الأحداث المتعثرة.');
    return actor;
  }

  private manageActor() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, SYNC_DLQ_MANAGE);
    return actor;
  }

  private blockedCount(row: any): number {
    const sameEntity = Number(this.db.query<any>(
      `SELECT COUNT(*) AS n FROM sync_outbox
       WHERE tenant_id IS ? AND entity_type = ? AND entity_id = ? AND rowid > (SELECT rowid FROM sync_outbox WHERE event_id = ?)
         AND delivery_status != 'ACKNOWLEDGED'`,
      [row.tenant_id ?? row.tenantId ?? null, row.entity_type ?? row.entityType, row.entity_id ?? row.entityId, row.event_id ?? row.eventId])[0]?.n) || 0;
    const type = row.entity_type ?? row.entityType;
    if (type !== 'category' && type !== 'brand') return sameEntity;
    const products = Number(this.db.query<any>(
      `SELECT COUNT(*) AS n FROM sync_outbox
       WHERE tenant_id IS ? AND entity_type = 'product' AND rowid > (SELECT rowid FROM sync_outbox WHERE event_id = ?)
         AND delivery_status != 'ACKNOWLEDGED'`,
      [row.tenant_id ?? row.tenantId ?? null, row.event_id ?? row.eventId])[0]?.n) || 0;
    return sameEntity + products;
  }

  private mapRow(r: any): DeadLetterRow {
    return {
      eventId: r.event_id, status: r.delivery_status, entityType: r.entity_type, entityId: r.entity_id,
      operation: r.operation_type, entityVersion: Number(r.entity_version) || 1, branchId: r.branch_id,
      attempts: Number(r.attempts) || 0, lastError: r.last_error ?? null,
      transient: r.last_error ? this.retry.isTransientError(new Error(String(r.last_error))) : false,
      createdAt: r.created_at, nextRetryAt: r.next_retry_at ?? null, blockedBehind: this.blockedCount(r),
      manualRetries: Number(this.db.query<any>(
        `SELECT COUNT(*) AS n FROM sync_dlq_actions WHERE event_id = ? AND action = 'RETRY'`, [r.event_id])[0]?.n) || 0,
    };
  }

  public list(filter: { status?: 'DEAD_LETTER' | 'FAILED'; entityType?: string; search?: string; limit?: number } = {}): DeadLetterRow[] {
    this.viewActor();
    const where = [filter.status ? `delivery_status = ?` : `delivery_status IN ('DEAD_LETTER','FAILED')`];
    const params: Array<string | number> = filter.status ? [filter.status] : [];
    if (filter.entityType) { where.push('entity_type = ?'); params.push(filter.entityType); }
    if (filter.search?.trim()) {
      where.push(`(entity_id LIKE ? OR event_id LIKE ? OR last_error LIKE ?)`);
      const q = `%${filter.search.trim()}%`;
      params.push(q, q, q);
    }
    const limit = Math.min(Math.max(Math.floor(filter.limit ?? 200), 1), 500);
    return this.db.query<any>(
      `SELECT * FROM sync_outbox WHERE ${where.join(' AND ')} ORDER BY rowid ASC LIMIT ${limit}`, params)
      .map((r) => this.mapRow(r));
  }

  public get(eventId: string): DeadLetterDetail {
    this.viewActor();
    const r = this.db.query<any>(`SELECT * FROM sync_outbox WHERE event_id = ?`, [eventId])[0];
    if (!r) throw new Error('الحدث غير موجود في قائمة الإرسال.');
    let payload: unknown = r.payload;
    try { payload = JSON.parse(r.payload); } catch { /* keep raw */ }
    const actions = this.db.query<any>(
      `SELECT * FROM sync_dlq_actions WHERE event_id = ? ORDER BY created_at DESC, rowid DESC`, [eventId])
      .map((a) => ({
        id: a.id, action: a.action, reason: a.reason, attemptsBefore: Number(a.attempts_before) || 0,
        lastError: a.last_error ?? null, actorName: a.actor_name ?? null, createdAt: a.created_at,
      } as DeadLetterAction));
    const blockedEvents = this.db.query<any>(
      `SELECT event_id, operation_type, delivery_status, created_at FROM sync_outbox
       WHERE tenant_id IS ? AND entity_type = ? AND entity_id = ? AND rowid > ? AND delivery_status != 'ACKNOWLEDGED'
       ORDER BY rowid LIMIT 50`,
      [r.tenant_id ?? null, r.entity_type, r.entity_id, Number(this.db.query<any>(`SELECT rowid AS rid FROM sync_outbox WHERE event_id = ?`, [eventId])[0]?.rid)])
      .map((b) => ({ eventId: b.event_id, operation: b.operation_type, status: b.delivery_status, createdAt: b.created_at }));
    return { ...this.mapRow(r), payload, actions, blockedEvents };
  }

  public stats(): DeadLetterStats {
    this.viewActor();
    const n = (sql: string) => Number(this.db.query<any>(sql)[0]?.n) || 0;
    const dead = this.db.query<any>(`SELECT * FROM sync_outbox WHERE delivery_status = 'DEAD_LETTER'`);
    return {
      deadLetter: dead.length,
      failed: n(`SELECT COUNT(*) AS n FROM sync_outbox WHERE delivery_status = 'FAILED'`),
      blockedEvents: dead.reduce((s, r) => s + this.blockedCount(r), 0),
      oldestDeadLetterAt: this.db.query<any>(`SELECT MIN(created_at) AS t FROM sync_outbox WHERE delivery_status = 'DEAD_LETTER'`)[0]?.t ?? null,
      archived: n(`SELECT COUNT(*) AS n FROM sync_dlq_archive`),
    };
  }

  private record(action: 'RETRY' | 'DISCARD', row: any, reason: string, actor: { id: string; fullName?: string; username?: string }) {
    this.db.run(
      `INSERT INTO sync_dlq_actions (id, event_id, action, reason, attempts_before, last_error, actor_id, actor_name)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [`dla_${uuidv4().replace(/-/g, '').slice(0, 12)}`, row.event_id, action, reason, Number(row.attempts) || 0,
       row.last_error ?? null, actor.id, actor.fullName || actor.username || null]);
    this.audit.log({
      tenantId: row.tenant_id ?? null, branchId: row.branch_id ?? null, deviceId: row.device_id ?? null,
      action: action === 'RETRY' ? 'DLQ_RETRY' : 'DLQ_DISCARD',
      details: { eventId: row.event_id, entityType: row.entity_type, entityId: row.entity_id, reason, actorId: actor.id },
    });
  }

  /** Re-queue a dead event with a fresh attempt budget (capped manual retries, reason required). */
  public retryEvent(eventId: string, reason: string): DeadLetterDetail {
    const actor = this.manageActor();
    const why = reason?.trim() || '';
    if (why.length < 3) throw new Error('سبب إعادة المحاولة مطلوب (3 أحرف على الأقل).');
    this.db.executeTransaction(() => {
      const row = this.db.query<any>(`SELECT * FROM sync_outbox WHERE event_id = ?`, [eventId])[0];
      if (!row) throw new Error('الحدث غير موجود في قائمة الإرسال.');
      if (row.delivery_status !== 'DEAD_LETTER') throw new Error('إعادة المحاولة اليدوية للأحداث المتعثرة (Dead Letter) فقط.');
      const used = Number(this.db.query<any>(
        `SELECT COUNT(*) AS n FROM sync_dlq_actions WHERE event_id = ? AND action = 'RETRY'`, [eventId])[0]?.n) || 0;
      if (used >= MAX_MANUAL_RETRIES) {
        throw new Error(`استُنفدت محاولات الإعادة اليدوية (${MAX_MANUAL_RETRIES}). افحص السبب الجذري أو تجاهل الحدث مع توثيق السبب.`);
      }
      this.record('RETRY', row, why, actor);
      this.db.run(
        `UPDATE sync_outbox SET delivery_status = 'PENDING', attempts = 0, next_retry_at = NULL WHERE event_id = ? AND delivery_status = 'DEAD_LETTER'`,
        [eventId]);
    });
    return this.get(eventId);
  }

  public retryMany(eventIds: string[], reason: string): { retried: string[]; failed: Array<{ eventId: string; error: string }> } {
    this.manageActor();
    const retried: string[] = []; const failed: Array<{ eventId: string; error: string }> = [];
    for (const id of [...new Set(eventIds)].slice(0, 200)) {
      try { this.retryEvent(id, reason); retried.push(id); } catch (e: any) { failed.push({ eventId: id, error: e?.message || 'فشل' }); }
    }
    return { retried, failed };
  }

  /** Archive + remove a dead event so the events behind it can flow. Irreversible from the UI. */
  public discardEvent(eventId: string, reason: string): { unblocked: number } {
    const actor = this.manageActor();
    const why = reason?.trim() || '';
    if (why.length < 5) throw new Error('سبب التجاهل مطلوب (5 أحرف على الأقل) لأنه يلغي مزامنة هذا التغيير.');
    let unblocked = 0;
    this.db.executeTransaction(() => {
      const row = this.db.query<any>(`SELECT * FROM sync_outbox WHERE event_id = ?`, [eventId])[0];
      if (!row) throw new Error('الحدث غير موجود في قائمة الإرسال.');
      if (row.delivery_status !== 'DEAD_LETTER') throw new Error('التجاهل للأحداث المتعثرة (Dead Letter) فقط.');
      unblocked = this.blockedCount(row);
      this.db.run(
        `INSERT OR REPLACE INTO sync_dlq_archive
          (event_id, tenant_id, branch_id, device_id, entity_type, entity_id, operation_type, entity_version, schema_version,
           data_scope, payload, created_at, attempts, last_error, discarded_reason, discarded_by)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [row.event_id, row.tenant_id ?? null, row.branch_id ?? null, row.device_id ?? null, row.entity_type, row.entity_id,
         row.operation_type, row.entity_version ?? null, row.schema_version ?? null, row.data_scope ?? null, row.payload,
         row.created_at ?? null, Number(row.attempts) || 0, row.last_error ?? null, why, actor.id]);
      this.record('DISCARD', row, why, actor);
      this.db.run(`DELETE FROM sync_outbox WHERE event_id = ? AND delivery_status = 'DEAD_LETTER'`, [eventId]);
    });
    return { unblocked };
  }
}
