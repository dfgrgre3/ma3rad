'use strict';
const express = require('express');
const { requireApprovalFor } = require('../lib/approvalGate');

const crypto = require('crypto');
const { getDb } = require('../lib/db');
const { nowIso } = require('../lib/time');
const { recordAuditEvent } = require('../lib/audit');
const {
  authenticatePlatformUser,
  requirePlatformPermission,
  getScopedTenantIds,
  assertTenantAccess,
} = require('../middleware/auth');

const router = express.Router();

const JOB_TYPES = ['BACKUP_CREATE', 'BACKUP_RESTORE', 'REMOTE_SYNC', 'CONFIG_PUSH', 'PROVISIONING', 'MIGRATION', 'CUSTOM'];
const JOB_STATUSES = ['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'];

function mapJobRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    tenantId: row.tenant_id ?? null,
    tenantName: row.tenant_name ?? null,
    type: row.type,
    status: row.status,
    payload: safeJson(row.payload),
    result: safeJson(row.result),
    error: row.error ?? null,
    attempts: row.attempts ?? 0,
    runAt: row.run_at ?? null,
    startedAt: row.started_at ?? null,
    finishedAt: row.finished_at ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function safeJson(value) {
  if (value == null) return null;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch { return value; }
}

// ─── Maintenance windows ─────────────────────────────────────────────────────

function effectiveMaintenanceStatus(row, now = Date.now()) {
  if (row.status === 'CANCELLED') return 'CANCELLED';
  const starts = Date.parse(row.starts_at);
  const ends = Date.parse(row.ends_at);
  if (Number.isFinite(ends) && now > ends) return 'COMPLETED';
  if (Number.isFinite(starts) && now >= starts && (!Number.isFinite(ends) || now <= ends)) return 'ACTIVE';
  return 'SCHEDULED';
}

function mapMaintenanceWindowRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    description: row.description ?? null,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    affectedServices: safeJson(row.affected_services) || [],
    status: effectiveMaintenanceStatus(row),
    createdBy: row.created_by ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// ── Sensitive-operation approvals (two-person rule) ────────────────────────
function mapApprovalRow(row) {
  let payload = {};
  try { payload = JSON.parse(row.op_payload || '{}'); } catch { /* keep empty */ }
  return {
    id: row.id,
    opType: row.op_type,
    opPayload: payload,
    tenantId: row.tenant_id ?? null,
    requestedBy: row.requested_by_name || row.requested_by,
    requestedById: row.requested_by,
    approvedBy: row.decided_by_name || row.decided_by || undefined,
    status: row.status,
    notes: row.notes ?? undefined,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

router.get(
  '/approvals',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const status = req.query.status ? String(req.query.status) : null;
      const scoped = await getScopedTenantIds(req);
      let sql = 'SELECT * FROM platform_op_approvals WHERE 1=1';
      const params = [];
      if (status) { sql += ' AND status = ?'; params.push(status); }
      if (Array.isArray(scoped)) {
        // Limited-scope staff see only approvals tied to their tenants (fail closed).
        if (!scoped.length) return res.json({ data: [], requestId: req.requestId });
        sql += ` AND tenant_id IN (${scoped.map(() => '?').join(',')})`;
        params.push(...scoped.map(String));
      }
      sql += ' ORDER BY created_at DESC LIMIT 500';
      const rows = await db.all(sql, params);
      res.json({ data: rows.map(mapApprovalRow), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post(
  '/approvals',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.create', 'platform.operations.approve']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const { opType, opPayload, tenantId } = req.body || {};
      if (!opType || typeof opType !== 'string' || opType.length > 100) {
        return res.status(400).json({ error: 'opType is required' });
      }
      if (tenantId && !(await assertTenantAccess(req, res, String(tenantId)))) return;
      const id = `opa_${crypto.randomBytes(6).toString('hex')}`;
      const now = nowIso();
      await db.run(
        `INSERT INTO platform_op_approvals (id, op_type, op_payload, tenant_id, requested_by, requested_by_name, status, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)`,
        [id, opType, JSON.stringify(opPayload ?? {}), tenantId ?? null, req.platformUser.id, req.platformUser.full_name ?? null, now, now]
      );
      await recordAuditEvent({
        actorId: req.platformUser.id, actorName: req.platformUser.full_name,
        action: 'OP_APPROVAL_REQUESTED', resourceType: 'platform_op_approvals', resourceId: id,
        afterData: { opType, tenantId: tenantId ?? null }, ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_op_approvals WHERE id = ?', [id]);
      res.status(201).json({ data: mapApprovalRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

function decideApproval(decision) {
  return async (req, res, next) => {
    try {
      const db = getDb();
      const row = await db.get('SELECT * FROM platform_op_approvals WHERE id = ?', [req.params.id]);
      if (!row) return res.status(404).json({ error: 'Approval request not found' });
      if (row.tenant_id && !(await assertTenantAccess(req, res, row.tenant_id))) return;
      if (row.status !== 'PENDING') return res.status(409).json({ error: `Request already ${row.status}` });

      // Two-person rule: the requester cannot decide their own request unless
      // an explicit policy for this operation allows self-approval.
      if (row.requested_by === req.platformUser.id) {
        const policy = await db.get('SELECT allow_self_approval FROM platform_approval_policies WHERE operation_code = ?', [row.op_type]);
        if (!policy || !policy.allow_self_approval) {
          return res.status(403).json({ error: 'Requester cannot approve or reject their own request' });
        }
      }

      const notes = typeof req.body?.notes === 'string' ? req.body.notes.slice(0, 1000) : null;
      const now = nowIso();

      // Multi-approver policies: record this approver's vote and only finalise once enough
      // distinct approvers agreed. A rejection is final immediately.
      if (decision === 'APPROVED') {
        const pol = await db.get('SELECT min_approvals FROM platform_approval_policies WHERE operation_code = ?', [row.op_type]);
        const needed = Math.max(1, Number(pol?.min_approvals) || 1);
        if (needed > 1) {
          await db.exec(`CREATE TABLE IF NOT EXISTS platform_op_approval_decisions (
            approval_id TEXT NOT NULL, decided_by TEXT NOT NULL, decided_by_name TEXT, notes TEXT, created_at TEXT NOT NULL,
            PRIMARY KEY (approval_id, decided_by))`);
          const vote = await db.run(
            `INSERT OR IGNORE INTO platform_op_approval_decisions (approval_id, decided_by, decided_by_name, notes, created_at) VALUES (?, ?, ?, ?, ?)`,
            [row.id, req.platformUser.id, req.platformUser.full_name ?? null, notes, now]
          );
          if (vote && vote.changes === 0) return res.status(409).json({ error: 'You already approved this request' });
          const { c } = await db.get('SELECT COUNT(*) AS c FROM platform_op_approval_decisions WHERE approval_id = ?', [row.id]);
          await recordAuditEvent({
            actorId: req.platformUser.id, actorName: req.platformUser.full_name,
            action: 'OP_APPROVAL_VOTE', resourceType: 'platform_op_approvals', resourceId: row.id,
            afterData: { opType: row.op_type, votes: c, needed }, ipAddress: req.ip, userAgent: req.headers['user-agent'],
          });
          if (c < needed) {
            return res.json({ data: { ...mapApprovalRow(row), votes: c, minApprovals: needed }, requestId: req.requestId });
          }
        }
      }
      // Conditional update makes the decision atomic against concurrent approvers.
      const result = await db.run(
        `UPDATE platform_op_approvals SET status = ?, decided_by = ?, decided_by_name = ?, decided_at = ?, notes = ?, updated_at = ?
         WHERE id = ? AND status = 'PENDING'`,
        [decision, req.platformUser.id, req.platformUser.full_name ?? null, now, notes, now, row.id]
      );
      if (result && result.changes === 0) return res.status(409).json({ error: 'Request was already decided' });
      await recordAuditEvent({
        actorId: req.platformUser.id, actorName: req.platformUser.full_name,
        action: decision === 'APPROVED' ? 'OP_APPROVAL_APPROVED' : 'OP_APPROVAL_REJECTED',
        resourceType: 'platform_op_approvals', resourceId: row.id,
        beforeData: { status: 'PENDING' }, afterData: { status: decision, opType: row.op_type, notes },
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const updated = await db.get('SELECT * FROM platform_op_approvals WHERE id = ?', [row.id]);
      res.json({ data: mapApprovalRow(updated), requestId: req.requestId });
    } catch (err) { next(err); }
  };
}

const GATED_OPERATIONS = ['LICENSE_REVOKE', 'DEVICE_REVOKE', 'TENANT_SUSPEND', 'API_KEY_ROTATE', 'PAGE_CONTROLS_RESTORE', 'DEVICE_LOCK', 'TENANT_USER_DELETE'];

router.get(
  '/approval-policies',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view', 'platform.operations.approve', 'platform.settings.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const rows = await db.all('SELECT * FROM platform_approval_policies');
      const byCode = new Map(rows.map((r) => [r.operation_code, r]));
      res.json({
        data: GATED_OPERATIONS.map((code) => {
          const r = byCode.get(code);
          return {
            operationCode: code,
            mode: r?.mode || 'DIRECT',
            allowSelfApproval: Boolean(r?.allow_self_approval),
            expiresAfterHours: r?.expires_after_hours ?? 24,
            minApprovals: r?.min_approvals ?? 1,
          };
        }),
        requestId: req.requestId,
      });
    } catch (err) { next(err); }
  }
);

router.put(
  '/approval-policies/:code',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.settings.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const code = String(req.params.code);
      if (!GATED_OPERATIONS.includes(code)) return res.status(404).json({ error: 'Operation is not gateable' });
      const { mode, allowSelfApproval, expiresAfterHours } = req.body || {};
      const minApprovals = req.body?.minApprovals === undefined ? 1 : Number(req.body.minApprovals);
      if (!Number.isInteger(minApprovals) || minApprovals < 1 || minApprovals > 5) return res.status(400).json({ error: 'minApprovals must be 1-5' });
      if (!['DIRECT', 'APPROVAL', 'DISABLED'].includes(mode)) return res.status(400).json({ error: 'mode must be DIRECT, APPROVAL or DISABLED' });
      const ttl = expiresAfterHours === undefined ? 24 : Number(expiresAfterHours);
      if (!Number.isInteger(ttl) || ttl < 1 || ttl > 720) return res.status(400).json({ error: 'expiresAfterHours must be 1-720' });
      const now = nowIso();
      const before = await db.get('SELECT mode FROM platform_approval_policies WHERE operation_code = ?', [code]);
      await db.run(
        `INSERT INTO platform_approval_policies (id, operation_code, mode, allow_self_approval, expires_after_hours, min_approvals, updated_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(operation_code) DO UPDATE SET mode = excluded.mode, allow_self_approval = excluded.allow_self_approval,
           expires_after_hours = excluded.expires_after_hours, min_approvals = excluded.min_approvals, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
        [`apol_${crypto.randomBytes(6).toString('hex')}`, code, mode, allowSelfApproval ? 1 : 0, ttl, minApprovals, req.platformUser.id, now, now]
      );
      await recordAuditEvent({
        actorId: req.platformUser.id, actorName: req.platformUser.full_name,
        action: 'OP_APPROVAL_POLICY_CHANGED', resourceType: 'platform_approval_policies', resourceId: code,
        beforeData: { mode: before?.mode || 'DIRECT' }, afterData: { mode, allowSelfApproval: Boolean(allowSelfApproval), expiresAfterHours: ttl, minApprovals },
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      res.json({ data: { operationCode: code, mode, allowSelfApproval: Boolean(allowSelfApproval), expiresAfterHours: ttl, minApprovals }, requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post('/approvals/:id/approve', authenticatePlatformUser, requirePlatformPermission(['platform.operations.approve']), decideApproval('APPROVED'));
router.post('/approvals/:id/reject', authenticatePlatformUser, requirePlatformPermission(['platform.operations.approve']), decideApproval('REJECTED'));


router.get(
  '/maintenance-windows',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const { status = '' } = req.query;
      const rows = await db.all(
        'SELECT * FROM platform_maintenance_windows ORDER BY starts_at ASC LIMIT 500'
      );
      let windows = rows.map(mapMaintenanceWindowRow);
      if (status) windows = windows.filter((w) => w.status === status);
      res.json({ data: windows, meta: { total: windows.length }, requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post(
  '/maintenance-windows',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.create', 'platform.operations.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const { title, description = null, startsAt, endsAt, affectedServices = [] } = req.body || {};
      if (!title || !String(title).trim()) {
        return res.status(400).json({ error: 'title is required' });
      }
      const starts = Date.parse(startsAt);
      const ends = Date.parse(endsAt);
      if (!Number.isFinite(starts) || !Number.isFinite(ends)) {
        return res.status(400).json({ error: 'startsAt and endsAt must be valid ISO timestamps' });
      }
      if (ends <= starts) {
        return res.status(400).json({ error: 'endsAt must be after startsAt' });
      }
      if (affectedServices !== undefined && !Array.isArray(affectedServices)) {
        return res.status(400).json({ error: 'affectedServices must be an array of strings' });
      }
      const id = `mw_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const now = nowIso();
      await db.run(
        `INSERT INTO platform_maintenance_windows
          (id, title, description, starts_at, ends_at, affected_services, status, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 'SCHEDULED', ?, ?, ?)`,
        [
          id, String(title).trim(), description || null,
          new Date(starts).toISOString(), new Date(ends).toISOString(),
          JSON.stringify(affectedServices.filter((s) => typeof s === 'string')),
          req.platformUser?.id ?? null, now, now,
        ]
      );
      await recordAuditEvent({
        actorId: req.platformUser?.id, actorName: req.platformUser?.full_name,
        action: 'MAINTENANCE_WINDOW_CREATED', resourceType: 'platform_maintenance_windows', resourceId: id,
        afterData: { title: String(title).trim(), startsAt, endsAt },
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_maintenance_windows WHERE id = ?', [id]);
      res.status(201).json({ data: mapMaintenanceWindowRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post(
  '/maintenance-windows/:id/cancel',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.update']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const window = await db.get('SELECT * FROM platform_maintenance_windows WHERE id = ?', [req.params.id]);
      if (!window) return res.status(404).json({ error: 'Maintenance window not found' });
      const status = effectiveMaintenanceStatus(window);
      if (!['SCHEDULED', 'ACTIVE'].includes(status)) {
        return res.status(409).json({ error: `Cannot cancel maintenance window in status ${status}` });
      }
      const now = nowIso();
      await db.run(
        "UPDATE platform_maintenance_windows SET status = 'CANCELLED', updated_at = ? WHERE id = ?",
        [now, window.id]
      );
      await recordAuditEvent({
        actorId: req.platformUser?.id, actorName: req.platformUser?.full_name,
        action: 'MAINTENANCE_WINDOW_CANCELLED', resourceType: 'platform_maintenance_windows', resourceId: window.id,
        beforeData: { status },
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_maintenance_windows WHERE id = ?', [window.id]);
      res.json({ data: mapMaintenanceWindowRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.get(
  '/jobs',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const { status = '', type = '', tenantId = '' } = req.query;
      const clauses = [];
      const params = [];
      const scoped = await getScopedTenantIds(req);
      if (Array.isArray(scoped)) {
        const visible = scoped.filter(Boolean);
        if (tenantId) {
          if (!visible.includes(String(tenantId))) {
            return res.status(403).json({ error: 'Tenant is outside your data scope' });
          }
          clauses.push('j.tenant_id = ?');
          params.push(tenantId);
        } else if (visible.length) {
          clauses.push(`j.tenant_id IN (${visible.map(() => '?').join(',')})`);
          params.push(...visible);
        } else {
          clauses.push('j.tenant_id IS NULL');
        }
      } else if (tenantId) {
        clauses.push('j.tenant_id = ?');
        params.push(tenantId);
      }
      if (status) { clauses.push('j.status = ?'); params.push(status); }
      if (type) { clauses.push('j.type = ?'); params.push(type); }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
      const rows = await db.all(
        `SELECT j.*, t.name AS tenant_name FROM platform_ops_jobs j
         LEFT JOIN platform_tenants t ON t.id = j.tenant_id
         ${where} ORDER BY j.created_at DESC LIMIT 500`,
        params
      );
      res.json({ data: rows.map(mapJobRow), meta: { total: rows.length }, requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post(
  '/jobs',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.create', 'platform.operations.approve']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const { tenantId = null, type, payload = {}, runAt = null } = req.body || {};
      if (!type || !JOB_TYPES.includes(type)) {
        return res.status(400).json({ error: `type must be one of ${JOB_TYPES.join(', ')}` });
      }
      if (tenantId && !(await assertTenantAccess(req, res, tenantId))) return;
      const jobId = `job_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
      const now = nowIso();
      await db.run(
        `INSERT INTO platform_ops_jobs (id, tenant_id, type, status, payload, run_at, attempts, created_at, updated_at)
         VALUES (?, ?, ?, 'PENDING', ?, ?, 0, ?, ?)`,
        [jobId, tenantId || null, type, JSON.stringify(payload || {}), runAt || null, now, now]
      );
      await recordAuditEvent({
        actorId: req.platformUser?.id, actorName: req.platformUser?.full_name, tenantId: tenantId || undefined,
        action: 'OPS_JOB_CREATED', resourceType: 'platform_ops_jobs', resourceId: jobId,
        afterData: { type },
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_ops_jobs WHERE id = ?', [jobId]);
      res.status(201).json({ data: mapJobRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post(
  '/jobs/:id/cancel',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.update', 'platform.operations.approve']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const job = await db.get('SELECT * FROM platform_ops_jobs WHERE id = ?', [req.params.id]);
      if (!job) return res.status(404).json({ error: 'Job not found' });
      if (job.tenant_id && !(await assertTenantAccess(req, res, job.tenant_id))) return;
      if (!['PENDING'].includes(job.status)) {
        return res.status(409).json({ error: `Cannot cancel job in status ${job.status}` });
      }
      await db.run("UPDATE platform_ops_jobs SET status = 'CANCELLED', finished_at = ?, updated_at = ? WHERE id = ?",
        [nowIso(), nowIso(), job.id]);
      await recordAuditEvent({
        actorId: req.platformUser?.id, actorName: req.platformUser?.full_name, tenantId: job.tenant_id ?? undefined,
        action: 'OPS_JOB_CANCELLED', resourceType: 'platform_ops_jobs', resourceId: job.id,
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_ops_jobs WHERE id = ?', [job.id]);
      res.json({ data: mapJobRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.post(
  '/jobs/:id/retry',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.update', 'platform.operations.approve']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const job = await db.get('SELECT * FROM platform_ops_jobs WHERE id = ?', [req.params.id]);
      if (!job) return res.status(404).json({ error: 'Job not found' });
      if (job.tenant_id && !(await assertTenantAccess(req, res, job.tenant_id))) return;
      if (!['FAILED', 'CANCELLED'].includes(job.status)) {
        return res.status(409).json({ error: `Cannot retry job in status ${job.status}` });
      }
      const now = nowIso();
      await db.run(
        `UPDATE platform_ops_jobs SET status = 'PENDING', attempts = 0, error = NULL,
           result = NULL, started_at = NULL, finished_at = NULL, run_at = NULL, updated_at = ? WHERE id = ?`,
        [now, job.id]
      );
      await recordAuditEvent({
        actorId: req.platformUser?.id, actorName: req.platformUser?.full_name, tenantId: job.tenant_id ?? undefined,
        action: 'OPS_JOB_RETRIED', resourceType: 'platform_ops_jobs', resourceId: job.id,
        beforeData: { status: job.status, error: job.error },
        ipAddress: req.ip, userAgent: req.headers['user-agent'],
      });
      const row = await db.get('SELECT * FROM platform_ops_jobs WHERE id = ?', [job.id]);
      res.json({ data: mapJobRow(row), requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

// ─── Usage monitoring ────────────────────────────────────────────────────────

router.get(
  '/usage',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view', 'platform.platform-health.view', 'platform.tenants.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const scoped = await getScopedTenantIds(req);
      const clauses = [];
      const params = [];
      if (Array.isArray(scoped)) {
        const visible = scoped.filter(Boolean);
        if (!visible.length) {
          return res.json({ data: [], meta: { total: 0 }, requestId: req.requestId });
        }
        clauses.push(`t.id IN (${visible.map(() => '?').join(',')})`);
        params.push(...visible);
      }
      const { status = '', planId = '' } = req.query;
      if (status) { clauses.push('t.status = ?'); params.push(status); }
      if (planId) { clauses.push('t.plan_id = ?'); params.push(planId); }
      const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';

      const rows = await db.all(
        `SELECT t.id, t.code, t.name, t.status, t.plan_id,
                p.name AS plan_name,
                (SELECT COUNT(*) FROM platform_devices d WHERE d.tenant_id = t.id AND d.status = 'ACTIVE') AS devices_active,
                (SELECT COUNT(*) FROM platform_devices d WHERE d.tenant_id = t.id) AS devices_total,
                (SELECT COUNT(*) FROM platform_tenant_users u WHERE u.tenant_id = t.id AND u.is_active = 1) AS users_active,
                (SELECT COUNT(*) FROM platform_tenant_users u WHERE u.tenant_id = t.id) AS users_total,
                (SELECT COUNT(*) FROM platform_invoices i WHERE i.tenant_id = t.id) AS invoices_count,
                (SELECT COALESCE(SUM(i.total),0) FROM platform_invoices i WHERE i.tenant_id = t.id) AS invoices_total,
                (SELECT COALESCE(SUM(paid.amount),0) FROM platform_payments paid WHERE paid.tenant_id = t.id) AS payments_total,
                (SELECT COUNT(*) FROM platform_support_tickets s WHERE s.tenant_id = t.id AND s.status IN ('OPEN','IN_PROGRESS')) AS open_tickets,
                (SELECT MAX(a.created_at) FROM platform_audit_events a WHERE a.tenant_id = t.id) AS last_activity_at
         FROM platform_tenants t
         LEFT JOIN platform_plans p ON p.id = t.plan_id
         ${where}
         ORDER BY t.name ASC
         LIMIT 1000`,
        params
      );
      res.json({ data: rows, meta: { total: rows.length }, requestId: req.requestId });
    } catch (err) { next(err); }
  }
);

router.get(
  '/usage/:tenantId',
  authenticatePlatformUser,
  requirePlatformPermission(['platform.operations.view', 'platform.platform-health.view', 'platform.tenants.view']),
  async (req, res, next) => {
    try {
      const db = getDb();
      const { tenantId } = req.params;
      if (!(await assertTenantAccess(req, res, tenantId))) return;
      const tenant = await db.get('SELECT id, code, name, status, plan_id FROM platform_tenants WHERE id = ?', [tenantId]);
      if (!tenant) return res.status(404).json({ error: 'Tenant not found' });

      const [devices, users, invoices, payments, tickets, subscriptions, licenses, recentAudit] = await Promise.all([
        db.all(`SELECT status, COUNT(*) AS count FROM platform_devices WHERE tenant_id = ? GROUP BY status`, [tenantId]),
        db.all(`SELECT status, COUNT(*) AS count FROM platform_tenant_users WHERE tenant_id = ? GROUP BY status`, [tenantId]),
        db.get(`SELECT COUNT(*) AS count, COALESCE(SUM(total),0) AS total, COALESCE(SUM(paid_amount),0) AS paid FROM platform_invoices WHERE tenant_id = ?`, [tenantId]),
        db.get(`SELECT COUNT(*) AS count, COALESCE(SUM(amount),0) AS total FROM platform_payments WHERE tenant_id = ?`, [tenantId]),
        db.get(`SELECT COUNT(*) AS open_count FROM platform_support_tickets WHERE tenant_id = ? AND status IN ('OPEN','IN_PROGRESS')`, [tenantId]),
        db.all(`SELECT id, plan_id, status, start_date, end_date FROM platform_subscriptions WHERE tenant_id = ? ORDER BY created_at DESC`, [tenantId]),
        db.all(`SELECT status, COUNT(*) AS count FROM platform_licenses WHERE tenant_id = ? GROUP BY status`, [tenantId]),
        db.all(`SELECT action, resource_type, created_at FROM platform_audit_events WHERE tenant_id = ? ORDER BY sequence DESC LIMIT 20`, [tenantId]),
      ]);

      res.json({
        data: {
          tenant,
          devices: devices.map((r) => ({ status: r.status, count: r.count })),
          users: users.map((r) => ({ status: r.status, count: r.count })),
          invoices: { count: invoices?.count || 0, total: invoices?.total || 0, paid: invoices?.paid || 0 },
          payments: { count: payments?.count || 0, total: payments?.total || 0 },
          openTickets: tickets?.open_count || 0,
          subscriptions,
          licenses: licenses.map((r) => ({ status: r.status, count: r.count })),
          recentActivity: recentAudit,
        },
        requestId: req.requestId,
      });
    } catch (err) { next(err); }
  }
);

module.exports = router;
