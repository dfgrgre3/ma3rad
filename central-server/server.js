'use strict';

require('dotenv').config();

const cron = require('node-cron');

const { app } = require('./app');
const { initDatabase, getDb, bootstrapDefaults, seedPlatformRBAC } = require('./lib/db');
const { initSigningKeys, signCertificate, verifyCertificate } = require('./lib/signing');
const { recordAuditEvent } = require('./lib/audit');
const { runCloneDetection } = require('./lib/cloneDetection');
const { startOpsWorker } = require('./lib/opsWorker');
const { attachLiveChannel } = require('./lib/liveChannel');

const PORT = process.env.PORT || 3001;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';
const HOST = process.env.HOST || (IS_PRODUCTION ? '0.0.0.0' : '127.0.0.1');
if (!IS_PRODUCTION && !['127.0.0.1', 'localhost', '::1'].includes(HOST)) {
  console.error('[FATAL] Refusing to expose the server on a non-loopback interface without NODE_ENV=production.');
  process.exit(1);
}

/**
 * Daily sweep for licenses and subscriptions that are about to expire or have
 * already expired. Takes real action: suspends expired items, creates audit
 * records and notifications instead of only logging to console.
 */
async function checkExpiringLicensesAndSubscriptions() {
  const db = getDb();
  const now = new Date();
  const todayStr = now.toISOString().slice(0, 10);
  console.log(`[${now.toISOString()}] Running scheduled check for expiring licenses and subscriptions...`);

  const horizons = [1, 7, 14, 30];

  // --- Expiring soon: create audit + notification hints (no state change) ---
  for (const days of horizons) {
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() + days);
    const cutoffStr = cutoff.toISOString().slice(0, 10);

    const expiringLicenses = await db.all(
      `SELECT l.*, t.name AS tenantName, t.id AS tenantId
       FROM platform_licenses l
       JOIN platform_tenants t ON t.id = l.tenant_id
       WHERE l.status IN ('ACTIVE', 'ISSUED')
         AND l.expires_at IS NOT NULL
         AND date(l.expires_at) = date(?)`,
      [cutoffStr]
    );
    for (const license of expiringLicenses) {
      console.log(`License expiring in ${days} days: ${license.id} for tenant ${license.tenantName}`);
      await recordAuditEvent({
        actorType: 'SYSTEM',
        actorId: null,
        actorName: 'System Scheduler',
        tenantId: license.tenantId,
        action: 'LICENSE_EXPIRING_SOON',
        resourceType: 'platform_licenses',
        resourceId: license.id,
        beforeData: null,
        afterData: { licenseKey: license.id, expiresAt: license.expires_at, daysRemaining: days },
        ipAddress: null,
        userAgent: 'system-scheduler',
      });
    }

    const expiringSubscriptions = await db.all(
      `SELECT s.*, t.name AS tenantName, t.id AS tenantId
       FROM platform_subscriptions s
       JOIN platform_tenants t ON t.id = s.tenant_id
       WHERE s.status IN ('ACTIVE', 'TRIAL')
         AND s.end_date IS NOT NULL
         AND date(s.end_date) = date(?)`,
      [cutoffStr]
    );
    for (const subscription of expiringSubscriptions) {
      console.log(`Subscription expiring in ${days} days: ${subscription.id} for tenant ${subscription.tenantName}`);
      await recordAuditEvent({
        actorType: 'SYSTEM',
        actorId: null,
        actorName: 'System Scheduler',
        tenantId: subscription.tenantId,
        action: 'SUBSCRIPTION_EXPIRING_SOON',
        resourceType: 'platform_subscriptions',
        resourceId: subscription.id,
        beforeData: null,
        afterData: { endDate: subscription.end_date, daysRemaining: days },
        ipAddress: null,
        userAgent: 'system-scheduler',
      });
    }
  }

  // --- Already expired licenses: suspend them ---
  const expiredLicenses = await db.all(
    `SELECT l.*, t.name AS tenantName, t.id AS tenantId
     FROM platform_licenses l
     JOIN platform_tenants t ON t.id = l.tenant_id
     WHERE l.status IN ('ACTIVE', 'ISSUED')
       AND l.expires_at IS NOT NULL
       AND date(l.expires_at) < date('now')`
  );
  for (const license of expiredLicenses) {
    console.log(`License ALREADY EXPIRED: suspending ${license.id} for tenant ${license.tenantName}`);
    await db.run(
      `UPDATE platform_licenses SET status = 'EXPIRED', updated_at = ? WHERE id = ?`,
      [now.toISOString(), license.id]
    );
    await recordAuditEvent({
      actorType: 'SYSTEM',
      actorId: null,
      actorName: 'System Scheduler',
      tenantId: license.tenantId,
      action: 'LICENSE_SUSPENDED_EXPIRY',
      resourceType: 'platform_licenses',
      resourceId: license.id,
      beforeData: { status: 'ACTIVE' },
      afterData: { status: 'EXPIRED', licenseKey: license.id, expiresAt: license.expires_at },
      ipAddress: null,
      userAgent: 'system-scheduler',
    });
  }

  // --- Already expired subscriptions: suspend them ---
  const expiredSubscriptions = await db.all(
    `SELECT s.*, t.name AS tenantName, t.id AS tenantId
     FROM platform_subscriptions s
     JOIN platform_tenants t ON t.id = s.tenant_id
     WHERE s.status IN ('ACTIVE', 'TRIAL')
       AND s.end_date IS NOT NULL
       AND date(s.end_date) < date('now')`
  );
  for (const subscription of expiredSubscriptions) {
    console.log(`Subscription ALREADY EXPIRED: suspending ${subscription.id} for tenant ${subscription.tenantName}`);
    await db.run(
      `UPDATE platform_subscriptions SET status = 'SUSPENDED', updated_at = ? WHERE id = ?`,
      [now.toISOString(), subscription.id]
    );
    await recordAuditEvent({
      actorType: 'SYSTEM',
      actorId: null,
      actorName: 'System Scheduler',
      tenantId: subscription.tenantId,
      action: 'SUBSCRIPTION_SUSPENDED_EXPIRY',
      resourceType: 'platform_subscriptions',
      resourceId: subscription.id,
      beforeData: { status: subscription.status, endDate: subscription.end_date },
      afterData: { status: 'SUSPENDED' },
      ipAddress: null,
      userAgent: 'system-scheduler',
    });

    // Also suspend all active licenses tied to this subscription
    await db.run(
      `UPDATE platform_licenses SET status = 'SUSPENDED', updated_at = ? WHERE subscription_id = ? AND status = 'ACTIVE'`,
      [now.toISOString(), subscription.id]
    );
  }

  // --- Tenants whose subscription is suspended: set tenant status ---
  const suspendedTenants = await db.all(
    `SELECT t.id, t.name, t.status
     FROM platform_tenants t
     JOIN platform_subscriptions s ON s.tenant_id = t.id
     WHERE t.status IN ('ACTIVE', 'TRIAL')
       AND s.status = 'SUSPENDED'
       AND s.end_date IS NOT NULL
       AND date(s.end_date) < date('now')
       AND NOT EXISTS (
         SELECT 1 FROM platform_subscriptions s2
         WHERE s2.tenant_id = t.id
           AND s2.status IN ('ACTIVE', 'TRIAL', 'PAST_DUE')
           AND (s2.end_date IS NULL OR date(s2.end_date) >= date('now'))
       )`
  );
  for (const tenant of suspendedTenants) {
    console.log(`Tenant ${tenant.name} (${tenant.id}) set to SUSPENDED due to expired subscription`);
    await db.run(
      `UPDATE platform_tenants SET status = 'SUSPENDED', updated_at = ? WHERE id = ?`,
      [now.toISOString(), tenant.id]
    );
    await recordAuditEvent({
      actorType: 'SYSTEM',
      actorId: null,
      actorName: 'System Scheduler',
      tenantId: tenant.id,
      action: 'TENANT_SUSPENDED_EXPIRY',
      resourceType: 'platform_tenants',
      resourceId: tenant.id,
      beforeData: { status: tenant.status },
      afterData: { status: 'SUSPENDED' },
      ipAddress: null,
      userAgent: 'system-scheduler',
    });
  }

  console.log(`[${new Date().toISOString()}] Scheduled check completed.`);
}

/**
 * Cross-tenant clone/license-abuse sweep. Runs without a platform session
 * because it is a SYSTEM job; tenant-scoped notifications are created for
 * every tenant touched by a finding.
 */
async function runScheduledCloneDetection() {
  const result = await runCloneDetection({
    actorName: 'System Scheduler',
    userAgent: 'system-scheduler',
    notifyTenants: true,
  });
  console.log(
    `[${new Date().toISOString()}] Clone detection completed: ` +
    `${result.alerts.length} alert(s), ${result.duplicateHwids.length} duplicated HWID group(s), ` +
    `${result.overLimitLicenses.length} over-limit license(s), ${result.suspiciousTransfers.length} suspicious transfer(s)`
  );
  return result;
}

function scheduleJobs() {
  // Run every day at 09:00 server time.
  cron.schedule('0 9 * * *', async () => {
    try {
      await checkExpiringLicensesAndSubscriptions();
    } catch (err) {
      console.error('Scheduled job failed:', err);
    }
    try {
      await runScheduledCloneDetection();
    } catch (err) {
      console.error('Scheduled clone detection failed:', err);
    }
  });

  if (process.env.CENTRAL_OPS_WORKER !== '0') {
    startOpsWorker({ intervalMs: Number(process.env.CENTRAL_OPS_WORKER_INTERVAL_MS) || 5000 });
    console.log('[ops-worker] started — draining platform_ops_jobs');
  }

  if (process.env.CENTRAL_DISABLE_STARTUP_CHECK !== '1') {
    setTimeout(async () => {
      try {
        await checkExpiringLicensesAndSubscriptions();
      } catch (err) {
        console.error('Initial check failed:', err);
      }
      try {
        await runScheduledCloneDetection();
      } catch (err) {
        console.error('Initial clone detection failed:', err);
      }
    }, 5000).unref?.();
  }
}

async function start() {
  try {
    await initDatabase();
    await initSigningKeys();
    await bootstrapDefaults();
    await seedPlatformRBAC();

    scheduleJobs();

    const httpServer = app.listen(PORT, HOST, () => {
      console.log(`Central server running on http://localhost:${PORT}`);
      console.log(`Health check: http://localhost:${PORT}/api/v1/health`);
      console.log('');
      console.log('PRODUCTION SECURITY NOTE:');
      console.log('This server uses HTTP directly. For production deployment:');
      console.log('1. Place this server behind a reverse proxy (nginx, Apache, or a load balancer)');
      console.log('2. Configure TLS/HTTPS at the reverse proxy layer with valid certificates');
      console.log('3. Update CORS_ALLOWED_ORIGINS to use HTTPS URLs only');
      console.log('4. Ensure CENTRAL_API_URL in Electron clients uses HTTPS');
      console.log('5. Consider IP whitelisting and firewall rules for the central server');
    });

    if (process.env.CENTRAL_LIVE_CHANNEL !== '0') {
      attachLiveChannel(httpServer);
      console.log('[live-channel] WebSocket command channel ready at /api/v1/live');
    }
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
}

if (require.main === module) {
  start();
}

module.exports = {
  app,
  start,
  signCertificate,
  verifyCertificate,
  checkExpiringLicensesAndSubscriptions,
  runScheduledCloneDetection,
};
