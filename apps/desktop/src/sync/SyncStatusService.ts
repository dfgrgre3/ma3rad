import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { SyncPolicyService } from './SyncPolicyService.ts';
import { AccountLinkService } from './AccountLinkService.ts';
import { PendingChangeService } from './PendingChangeService.ts';
import type {
  SyncBranchOpsMetric,
  SyncBranchStatus,
  SyncOverview,
  SyncPublicationRollbackConflict,
} from '../types/sync/index.ts';

const ONLINE_WINDOW_MS = 5 * 60 * 1000;
// Presence only needs minute-level freshness; the sync worker calls
// touchBranch every cycle, and DatabaseManager.run() marks the database
// dirty even for no-op writes — so the UPDATE is skipped while fresh.
const TOUCH_BRANCH_MIN_INTERVAL_SECONDS = 60;

function count(db: DatabaseManager, sql: string, params: unknown[] = []): number {
  return Number(db.query<{ count: number }>(sql, params as any[])[0]?.count ?? 0);
}

/**
 * Read-only aggregation of the whole synchronization surface: connection
 * state, last successful contact, queue depth, conflicts, pending owner
 * approvals, and one row per branch/linked account.
 */
export class SyncStatusService {
  private readonly db: DatabaseManager;
  private readonly links: AccountLinkService;
  private readonly pending: PendingChangeService;

  constructor(db: DatabaseManager = DatabaseManager.getInstance()) {
    this.db = db;
    this.links = new AccountLinkService(db);
    this.pending = new PendingChangeService(db);
  }

  overview(runtime?: { connected?: boolean; lastSuccessfulSyncAt?: string | null; lastError?: string | null }): SyncOverview {
    const identity = SyncPolicyService.currentIdentity();
    const configured = identity !== null;
    const tenantParams = identity ? [identity.tenantId] : [];
    const tenantScope = identity ? ' WHERE tenant_id=?' : ' WHERE 1=0';

    const outbox = this.db.query<{ status: string; count: number }>(
      `SELECT delivery_status AS status, COUNT(*) AS count FROM sync_outbox${tenantScope} GROUP BY delivery_status`,
      tenantParams as any[]
    );
    const byStatus = (status: string) => Number(outbox.find((row) => row.status === status)?.count ?? 0);

    const inboxPending = count(
      this.db, `SELECT COUNT(*) AS count FROM sync_inbox${tenantScope} AND status = 'RECEIVED'`, tenantParams
    );
    const inboxQuarantined = count(
      this.db, `SELECT COUNT(*) AS count FROM sync_inbox${tenantScope} AND status = 'REJECTED'`, tenantParams
    );
    const conflicts = count(
      this.db, `SELECT COUNT(*) AS count FROM sync_conflicts${tenantScope} AND status = 'OPEN'`, tenantParams
    );
    const lastSuccess = runtime?.lastSuccessfulSyncAt
      ?? this.db.query<{ at: string | null }>(
        `SELECT MAX(acknowledged_at) AS at FROM sync_outbox${tenantScope} AND delivery_status = 'ACKNOWLEDGED'`,
        tenantParams
      )[0]?.at
      ?? null;
    const lastError = runtime?.lastError
      ?? this.db.query<{ error: string | null }>(
        `SELECT last_error AS error FROM sync_outbox${tenantScope} AND last_error IS NOT NULL
         ORDER BY created_at DESC LIMIT 1`,
        tenantParams
      )[0]?.error
      ?? null;

    // Without a live engine handle, fall back to queue health: a clean queue
    // with recent successful delivery implies the link was reachable.
    const healthyQueue = byStatus('FAILED') === 0 && byStatus('DEAD_LETTER') === 0;
    const recentSuccess = Boolean(lastSuccess)
      && Date.now() - new Date(lastSuccess!).getTime() < ONLINE_WINDOW_MS;
    const connected = configured && (runtime?.connected ?? (healthyQueue && recentSuccess));

    return {
      configured,
      connected,
      lastSuccessfulSyncAt: lastSuccess,
      lastError,
      pendingCount: byStatus('PENDING') + byStatus('IN_FLIGHT'),
      failedCount: byStatus('FAILED'),
      deadLetterCount: byStatus('DEAD_LETTER'),
      inboxPendingCount: inboxPending,
      inboxQuarantinedCount: inboxQuarantined,
      conflictCount: conflicts,
      pendingApprovalCount: identity ? this.pending.countPending(identity.tenantId) : 0,
      branches: this.branches(),
      branchMetrics: this.branchMetrics(),
      links: this.links.list(),
    };
  }

  branchMetrics(now: Date = new Date(), windowDays = 30): SyncBranchOpsMetric[] {
    const identity = SyncPolicyService.currentIdentity();
    if (!identity) return [];
    if (!Number.isFinite(now.getTime())) throw new TypeError('Metrics reference time must be valid');
    if (!Number.isInteger(windowDays) || windowDays < 1 || windowDays > 365) {
      throw new RangeError('Metrics window must be between 1 and 365 days');
    }

    const windowStart = new Date(now.getTime());
    windowStart.setUTCDate(windowStart.getUTCDate() - windowDays);
    const projections = this.db.query<{
      branchId: string;
      entityId: string;
      entityType: string;
      entityVersion: number;
      payload: string;
      updatedAt: string;
    }>(
      `SELECT source_branch_id AS branchId, entity_id AS entityId,
              entity_type AS entityType, entity_version AS entityVersion,
              payload, updated_at AS updatedAt
       FROM sync_remote_entities
       WHERE tenant_id=? AND entity_type IN
         ('sales_invoice','sales_return','purchase_invoice','customer_payment',
          'supplier_payment','stock_transfer','expense')
       ORDER BY updated_at DESC`,
      [identity.tenantId]
    );

    const branchRows = this.db.query<{ branchId: string; name: string; isVerified: number }>(
        `SELECT branch_id AS branchId, name, is_verified AS isVerified
         FROM sync_branches WHERE tenant_id=?`,
        [identity.tenantId]
      );
    const branchNames = new Map(branchRows.map((row) => [row.branchId, row.name]));
    const branchVerified = new Map(branchRows.map((row) => [row.branchId, row.isVerified === 1]));
    const pendingRows = this.db.query<{ branchId: string; entityType: string; entityId: string }>(
      `SELECT branch_id AS branchId, entity_type AS entityType, entity_id AS entityId
       FROM sync_pending_changes
       WHERE tenant_id=? AND status='PENDING'`,
      [identity.tenantId]
    );
    const pendingKeys = new Set(pendingRows.map((row) =>
      `${row.branchId || ''}\u0000${row.entityType}\u0000${row.entityId}`
    ));
    const pendingCountByBranch = new Map<string, number>();
    for (const row of pendingRows) {
      const key = row.branchId || '';
      pendingCountByBranch.set(key, (pendingCountByBranch.get(key) ?? 0) + 1);
    }
    const metrics = new Map<string, SyncBranchOpsMetric>();

    const getMetric = (branchId: string): SyncBranchOpsMetric => {
      if (!metrics.has(branchId)) {
        metrics.set(branchId, {
          branchId,
          name: branchNames.get(branchId) || branchId,
          branchVerified: branchVerified.get(branchId) ?? false,
          pendingApprovalCount: pendingCountByBranch.get(branchId) ?? 0,
          authorizedSnapshotCount: 0,
          excludedPendingCount: 0,
          excludedUnverifiedCount: 0,
          sales: { count: 0, netAmountMinor: 0, totalAmountMinor: 0 },
          salesReturns: { count: 0, amountMinor: 0 },
          purchases: { count: 0, totalAmountMinor: 0 },
          customerReceipts: { count: 0, amountMinor: 0 },
          supplierPayments: { count: 0, amountMinor: 0 },
          stockTransfers: { count: 0, quantityM2: null },
          expenses: { count: 0, amountMinor: 0 },
          latestProjectionAt: null,
        });
      }
      return metrics.get(branchId)!;
    };
    for (const branchId of branchNames.keys()) getMetric(branchId);

    const toMinorInteger = (value: unknown): number => {
      const number = typeof value === 'number' ? value : Number(value);
      return Number.isFinite(number) ? Math.trunc(number) : 0;
    };
    const documentDate = (header: Record<string, unknown>, updatedAt: string): Date => {
      const raw = header.date ?? header.created_at ?? header.updated_at ?? updatedAt;
      const date = new Date(String(raw));
      return Number.isFinite(date.getTime()) ? date : new Date(updatedAt);
    };

    // Resolve one latest snapshot per (tenant, branch, entity type, entity id)
    // before applying the rolling date window or any aggregation.
    const latestByEntity = new Map<string, typeof projections[number]>();
    for (const projection of projections) {
      const key = `${projection.branchId}\u0000${projection.entityType}\u0000${projection.entityId}`;
      const current = latestByEntity.get(key);
      if (!current ||
        projection.entityVersion > current.entityVersion ||
        (projection.entityVersion === current.entityVersion &&
          projection.updatedAt > current.updatedAt)) {
        latestByEntity.set(key, projection);
      }
    }

    for (const projection of latestByEntity.values()) {
      const metric = getMetric(projection.branchId);
      let parsed: unknown;
      try {
        parsed = JSON.parse(projection.payload);
      } catch {
        continue;
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) continue;
      const envelope = parsed as Record<string, unknown>;
      if (envelope.deleted === true) continue;
      const record = envelope.record;
      if (!record || typeof record !== 'object' || Array.isArray(record)) continue;
      const recordObject = record as Record<string, unknown>;
      const header = recordObject.header;
      if (!header || typeof header !== 'object' || Array.isArray(header)) continue;
      const headerObject = header as Record<string, unknown>;
      const date = documentDate(headerObject, projection.updatedAt);
      if (!Number.isFinite(date.getTime()) || date < windowStart || date > now) continue;

      if (!branchVerified.get(projection.branchId)) {
        metric.excludedUnverifiedCount += 1;
        continue;
      }
      const pendingKey = `${projection.branchId}\u0000${projection.entityType}\u0000${projection.entityId}`;
      if (pendingKeys.has(pendingKey)) {
        metric.excludedPendingCount += 1;
        continue;
      }
      metric.authorizedSnapshotCount += 1;
      if (!metric.latestProjectionAt || projection.updatedAt > metric.latestProjectionAt) {
        metric.latestProjectionAt = projection.updatedAt;
      }

      if (projection.entityType === 'sales_invoice') {
        const total = toMinorInteger(headerObject.total_amount);
        metric.sales.count += 1;
        metric.sales.totalAmountMinor += total;
      } else if (projection.entityType === 'sales_return') {
        metric.salesReturns.count += 1;
        metric.salesReturns.amountMinor += toMinorInteger(headerObject.total_amount);
      } else if (projection.entityType === 'purchase_invoice') {
        metric.purchases.count += 1;
        metric.purchases.totalAmountMinor += toMinorInteger(headerObject.total_amount);
      } else if (projection.entityType === 'customer_payment') {
        metric.customerReceipts.count += 1;
        metric.customerReceipts.amountMinor += toMinorInteger(headerObject.amount);
      } else if (projection.entityType === 'supplier_payment') {
        metric.supplierPayments.count += 1;
        metric.supplierPayments.amountMinor += toMinorInteger(headerObject.amount);
      } else if (projection.entityType === 'stock_transfer') {
        metric.stockTransfers.count += 1;
        const quantity = headerObject.total_quantity_m2;
        if (typeof quantity === 'number' || typeof quantity === 'string') {
          const parsedQuantity = Number(quantity);
          if (Number.isFinite(parsedQuantity)) {
            metric.stockTransfers.quantityM2 = (metric.stockTransfers.quantityM2 ?? 0) + parsedQuantity;
          }
        }
      } else if (projection.entityType === 'expense') {
        metric.expenses.count += 1;
        metric.expenses.amountMinor += toMinorInteger(headerObject.amount);
      }
    }

    for (const metric of metrics.values()) {
      metric.sales.netAmountMinor = metric.sales.totalAmountMinor - metric.salesReturns.amountMinor;
    }
    return Array.from(metrics.values()).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }

  listPublicationRollbackConflicts(limit = 100): SyncPublicationRollbackConflict[] {
    const identity = SyncPolicyService.currentIdentity();
    if (!identity) return [];
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new RangeError('Rollback conflict list size must be an integer between 1 and 500');
    }
    return this.db.query<SyncPublicationRollbackConflict>(
      `SELECT id, publication_id AS publicationId, source_branch_id AS sourceBranchId,
              entity_type AS entityType, entity_id AS entityId, reason, status,
              created_at AS createdAt
       FROM sync_publication_rollback_conflicts
       WHERE tenant_id=? AND branch_id=? AND status='PENDING'
       ORDER BY created_at ASC, id ASC LIMIT ?`,
      [identity.tenantId, identity.branchId, limit]
    );
  }

  branches(): SyncBranchStatus[] {
    const now = Date.now();
    const identity = SyncPolicyService.currentIdentity();
    if (!identity) return [];
    return this.db
      .query<{
        branchId: string;
        name: string;
        status: string;
        isVerified: number;
        lastContactAt: string | null;
        lastSyncAt: string | null;
      }>(
        `SELECT branch_id AS branch_id, name, status, is_verified AS is_verified,
                last_contact_at AS last_contact_at, last_sync_at AS last_sync_at
         FROM sync_branches WHERE tenant_id=? ORDER BY name`,
        [identity.tenantId]
      )
      .map((row) => {
        const deviceCount = count(
          this.db,
          `SELECT COUNT(*) AS count FROM sync_devices WHERE tenant_id=? AND branch_id=?`,
          [identity.tenantId, row.branchId]
        );
        const pendingChanges = count(
          this.db,
          `SELECT COUNT(*) AS count FROM sync_pending_changes
           WHERE tenant_id=? AND status='PENDING' AND branch_id=?`,
          [identity.tenantId, row.branchId]
        );
        const lastContact = row.lastContactAt ?? null;
        const online = Boolean(lastContact) && now - new Date(lastContact!).getTime() < ONLINE_WINDOW_MS;
        return {
          branchId: row.branchId,
          name: row.name,
          status: row.status,
          isVerified: row.isVerified === 1,
          lastContactAt: lastContact,
          lastSyncAt: row.lastSyncAt ?? null,
          deviceCount,
          pendingChanges,
          online,
        };
      });
  }

  /** Record a successful contact with a branch (called by the sync worker). */
  touchBranch(branchId: string, syncedAt: string = new Date().toISOString()): void {
    const identity = SyncPolicyService.currentIdentity();
    if (!identity) return;
    const fresh = this.db.query<{ fresh: number }>(
      `SELECT CASE WHEN last_contact_at IS NOT NULL
         AND datetime(last_contact_at) >= datetime('now', '-${TOUCH_BRANCH_MIN_INTERVAL_SECONDS} seconds')
       THEN 1 ELSE 0 END AS fresh
       FROM sync_branches WHERE tenant_id=? AND branch_id=?`,
      [identity.tenantId, branchId]
    )[0];
    if (fresh?.fresh === 1) return;
    this.db.run(
      `UPDATE sync_branches
       SET last_contact_at = CURRENT_TIMESTAMP, last_sync_at = ?, updated_at = CURRENT_TIMESTAMP
       WHERE tenant_id=? AND branch_id=?`,
      [syncedAt, identity.tenantId, branchId]
    );
  }
}
