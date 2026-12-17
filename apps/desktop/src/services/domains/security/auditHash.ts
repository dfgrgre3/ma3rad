import crypto from '../../../shims/crypto';

/** Sentinel used for the first record in the chain. */
export const AUDIT_GENESIS_HASH = 'GENESIS_ZERO_HASH_00000000000000000000000000000000';

/**
 * The exact payload committed to the hash of every audit row.
 * Keeping one canonical serializer for writes and verification guarantees
 * that integrity checks reproduce the same digest.
 */
export function computeAuditRecordHash(input: {
  prevHash: string;
  id: string;
  userId: string;
  userName: string;
  action: string;
  module: string;
  recordId: string | null;
  oldValues: string | null;
  newValues: string | null;
  createdAt: string;
  /** Committed to the hash only when present, so rows written before migration 399 still verify. */
  branchId?: string | null;
  deviceCode?: string | null;
  /** Committed only when present (migration 510), so older rows keep their digest. */
  entityType?: string | null;
  approvalReference?: string | null;
  siteId?: string | null;
}): string {
  const payload = [
    input.prevHash,
    input.id,
    input.userId,
    input.userName,
    input.action,
    input.module,
    input.recordId ?? '',
    input.oldValues ?? '',
    input.newValues ?? '',
    input.createdAt,
    ...(input.branchId || input.deviceCode ? [input.branchId ?? '', input.deviceCode ?? ''] : []),
    ...(input.entityType || input.approvalReference || input.siteId
      ? [input.entityType ?? '', input.approvalReference ?? '', input.siteId ?? '']
      : []),
  ].join('|');
  return crypto.createHash('sha256').update(payload).digest('hex');
}
