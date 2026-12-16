'use strict';
/**
 * Gates sensitive operations on a decided approval (platform_op_approvals).
 *
 * Policy per operation (platform_approval_policies.mode):
 *   DIRECT (default when no row) – runs immediately
 *   APPROVAL                     – needs an APPROVED request for exactly this operation and target
 *   DISABLED                     – refused outright
 * An approval is single-use, bound to the requester, the operation, the target id and
 * (when set) the tenant, and expires `expires_after_hours` (default 24h) after the decision.
 * min_approvals > 1: the request becomes APPROVED only after that many distinct approvers
 * (platform_op_approval_decisions); the gate itself only ever sees the final APPROVED status.
 */
const DEFAULT_TTL_HOURS = 24;
let columnChecked = false;

async function ensureConsumedColumn(db) {
  if (columnChecked) return;
  const cols = await db.all('PRAGMA table_info(platform_op_approvals)');
  if (!cols.some((c) => c.name === 'consumed_at')) {
    await db.exec('ALTER TABLE platform_op_approvals ADD COLUMN consumed_at TEXT');
  }
  columnChecked = true;
}

async function policyModeFor(db, opType) {
  const policy = await db.get('SELECT mode FROM platform_approval_policies WHERE operation_code = ?', [opType]);
  return policy?.mode || 'DIRECT';
}

function resetApprovalGateCache() { columnChecked = false; }

/**
 * @returns {Promise<boolean>} true when the caller may proceed; otherwise a response was already sent.
 */
async function requireApprovalFor(req, res, db, { opType, targetId, tenantId = null }) {
  await ensureConsumedColumn(db);
  const policy = await db.get('SELECT mode, expires_after_hours FROM platform_approval_policies WHERE operation_code = ?', [opType]);
  const mode = policy?.mode || 'DIRECT';
  if (mode === 'DIRECT') return true;
  if (mode === 'DISABLED') {
    res.status(403).json({ error: `Operation ${opType} is disabled by policy` });
    return false;
  }

  const approvalId = String(req.body?.approvalId || req.headers['x-approval-id'] || '').trim();
  const fail = (status, msg) => { res.status(status).json({ error: msg }); return false; };
  if (!approvalId) return fail(428, `APPROVAL_REQUIRED: ${opType} on ${targetId} needs an approved request (send approvalId)`);

  const row = await db.get('SELECT * FROM platform_op_approvals WHERE id = ?', [approvalId]);
  if (!row || row.op_type !== opType) return fail(403, 'Approval does not match this operation');
  let payload = {};
  try { payload = JSON.parse(row.op_payload || '{}'); } catch { /* treated as mismatch below */ }
  if (String(payload.targetId || '') !== String(targetId)) return fail(403, 'Approval was granted for a different target');
  if (row.tenant_id && tenantId && row.tenant_id !== tenantId) return fail(403, 'Approval belongs to a different tenant');
  if (row.requested_by !== req.platformUser.id) return fail(403, 'Approval was requested by someone else');
  if (row.status !== 'APPROVED') return fail(409, `Approval is ${row.status}`);
  if (row.consumed_at) return fail(409, 'Approval was already used');
  const ttlMs = (Number(policy?.expires_after_hours) || DEFAULT_TTL_HOURS) * 3600 * 1000;
  if (Date.now() - Date.parse(row.decided_at) > ttlMs) return fail(409, 'Approval expired');

  const used = await db.run(
    'UPDATE platform_op_approvals SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL',
    [new Date().toISOString(), row.id]
  );
  if (used && used.changes === 0) return fail(409, 'Approval was already used');
  return true;
}

module.exports = { policyModeFor, requireApprovalFor, resetApprovalGateCache };
