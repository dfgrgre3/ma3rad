import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { writeAuditLog } from '../src/services/domains/security/auditWriter.ts';
import { RestaurantAuditIntegrityService } from '../src/services/domains/restaurant/RestaurantAuditIntegrityService.ts';
import { computeAuditRecordHash, AUDIT_GENESIS_HASH } from '../src/services/domains/security/auditHash.ts';

function q<T = any>(sql: string, params: any[] = []): T[] {
  return DatabaseManager.getInstance().query<T>(sql, params);
}

async function boot() {
  const manager = DatabaseManager.getInstance();
  await manager.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  if (!ModuleRegistryService.isModuleEnabled('restaurant')) {
    ModuleRegistryService.activate('restaurant', user);
  }
  return { manager, user };
}

test('migration 346 adds hash columns and append-only triggers to audit_logs', async () => {
  await boot();
  const columns = q<{ name: string }>(`SELECT name FROM pragma_table_info('audit_logs')`).map((r) => r.name);
  for (const column of ['prev_hash', 'record_hash', 'source', 'status', 'old_values']) {
    assert.ok(columns.includes(column), `missing audit_logs.${column}`);
  }
  const triggers = q<{ name: string }>(
    `SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'audit_logs'`
  ).map((r) => r.name);
  assert.ok(triggers.includes('trg_audit_logs_prevent_update'));
  assert.ok(triggers.includes('trg_audit_logs_prevent_delete'));
});

test('audit writer links every record to its predecessor with SHA-256', async () => {
  await boot();
  const before = q<{ id: string }>(`SELECT id FROM audit_logs ORDER BY created_at DESC, id DESC LIMIT 1`)[0];
  writeAuditLog({
    userId: 'u_test', userName: 'مختبر', action: 'اختبار سلامة السجل', module: 'RESTAURANT',
    recordId: 'rec_test', oldValues: JSON.stringify({ total: 100 }), newValues: JSON.stringify({ total: 90 }),
  });
  const after = q<any>(`SELECT * FROM audit_logs WHERE action = 'اختبار سلامة السجل' ORDER BY created_at DESC, id DESC LIMIT 1`)[0];
  assert.ok(after, 'audit row not written');
  const expectedPrev = before?.id
    ? (q<any>(`SELECT record_hash FROM audit_logs WHERE id = ?`, [before.id])[0]?.recordHash ?? AUDIT_GENESIS_HASH)
    : AUDIT_GENESIS_HASH;
  assert.equal(after.prevHash, expectedPrev);
  const recomputed = computeAuditRecordHash({
    prevHash: after.prevHash,
    id: after.id,
    userId: after.userId,
    userName: after.userName,
    action: after.action,
    module: after.module,
    recordId: after.recordId,
    oldValues: after.oldValues,
    newValues: after.newValues,
    createdAt: after.createdAt,
    branchId: after.branchId,
    deviceCode: after.deviceCode,
  });
  assert.equal(after.recordHash, recomputed);
});

test('audit rows carry branch and device, and both are covered by the hash chain', async () => {
  await boot();
  const svc = new RestaurantAuditIntegrityService();
  writeAuditLog({ userId: 'u1', userName: 'مستخدم', action: 'اختبار فرع وجهاز', module: 'RESTAURANT', recordId: 'br-dev-1', branchId: 'br_x', deviceCode: 'DEV-X' });
  writeAuditLog({ userId: 'u1', userName: 'مستخدم', action: 'اختبار بلا تحديد', module: 'RESTAURANT', recordId: 'br-dev-2' });
  const [explicit] = svc.getEntries({ recordId: 'br-dev-1' });
  assert.equal(explicit.branchId, 'br_x');
  assert.equal(explicit.deviceCode, 'DEV-X');
  const [auto] = svc.getEntries({ recordId: 'br-dev-2' });
  assert.ok(auto.branchId === null || typeof auto.branchId === 'string');
  assert.equal(svc.verifyChain().healthy, true);
  // The append-only trigger blocks UPDATE, so simulate tampering by recomputing without the branch.
  const withBranch = computeAuditRecordHash({ prevHash: 'p', id: 'i', userId: 'u', userName: 'n', action: 'a', module: 'm', recordId: null, oldValues: null, newValues: null, createdAt: 't', branchId: 'b1', deviceCode: 'd1' });
  const otherBranch = computeAuditRecordHash({ prevHash: 'p', id: 'i', userId: 'u', userName: 'n', action: 'a', module: 'm', recordId: null, oldValues: null, newValues: null, createdAt: 't', branchId: 'b2', deviceCode: 'd1' });
  const legacy = computeAuditRecordHash({ prevHash: 'p', id: 'i', userId: 'u', userName: 'n', action: 'a', module: 'm', recordId: null, oldValues: null, newValues: null, createdAt: 't' });
  assert.notEqual(withBranch, otherBranch);
  assert.notEqual(withBranch, legacy);
});

test('integrity service verifies a healthy chain and detects a tampered row', async () => {
  const { manager } = await boot();
  const service = new RestaurantAuditIntegrityService();
  assert.equal(service.isAppendOnlyEnforced(), true);

  const healthy = service.verifyChain();
  assert.equal(healthy.healthy, true, `unexpected issues: ${JSON.stringify(healthy.issues.slice(0, 3))}`);

  // Inject a row whose stored hash does not match its payload. INSERT is allowed
  // (append-only blocks UPDATE/DELETE), so this emulates forged history.
  const now = new Date().toISOString();
  manager.run(`INSERT INTO audit_logs
       (id, user_id, user_name, action, module, record_id, old_values, new_values, source, status, prev_hash, record_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['aud_forged', 'u_test', 'مختبر', 'عملية مزوّرة', 'RESTAURANT', 'rec_forged', null, '{}', 'RESTAURANT', 'SUCCESS', 'bad-prev', 'bad-hash', now]);

  const result = service.verifyChain();
  assert.equal(result.healthy, false);
  assert.ok(result.issues.length >= 1);
  assert.ok(result.issues.some((i) => i.kind === 'HASH_MISMATCH' || i.kind === 'BROKEN_LINK'));
});

test('chain verification resumes at a retention archive checkpoint', async () => {
  const { manager } = await boot();
  const service = new RestaurantAuditIntegrityService();
  const tailHash = q<{ recordHash: string }>(
    `SELECT record_hash AS recordHash FROM audit_logs ORDER BY created_at DESC, rowid DESC LIMIT 1`,
  )[0]?.recordHash;
  assert.ok(tailHash, 'chain tail exists');
  const hashOf = (prevHash: string, id: string, createdAt: string) => computeAuditRecordHash({
    prevHash, id, userId: 'u_test', userName: 'مختبر', action: 'صف أرشفة', module: 'TEST',
    recordId: id, oldValues: null, newValues: '{}', createdAt, branchId: null, deviceCode: null,
  });
  const r1Hash = hashOf(tailHash, 'aud_arch_r1', '2999-01-01 00:00:01');
  const r2Hash = hashOf(r1Hash, 'aud_arch_r2', '2999-01-01 00:00:02');
  manager.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values, prev_hash, record_hash, created_at)
    VALUES ('aud_arch_r1', 'u_test', 'مختبر', 'صف أرشفة', 'TEST', 'aud_arch_r1', '{}', ?, ?, '2999-01-01 00:00:01')`, [tailHash, r1Hash]);
  manager.run(`INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values, prev_hash, record_hash, created_at)
    VALUES ('aud_arch_r2', 'u_test', 'مختبر', 'صف أرشفة', 'TEST', 'aud_arch_r2', '{}', ?, ?, '2999-01-01 00:00:02')`, [r1Hash, r2Hash]);

  // Simulate retention: archive+delete every row before r2 (trigger dropped
  // and recreated inside one transaction, exactly like retention.ts does).
  manager.executeTransaction((db) => {
    db.run(`DROP TRIGGER IF EXISTS trg_audit_logs_prevent_delete`);
    try {
      db.run(`DELETE FROM audit_logs WHERE id != 'aud_arch_r2'`);
    } finally {
      db.run(`CREATE TRIGGER trg_audit_logs_prevent_delete
        BEFORE DELETE ON audit_logs
        BEGIN
          SELECT RAISE(ABORT, 'سجل التدقيق للقراءة فقط ولا يمكن حذفه.');
        END`);
    }
  });

  const withoutCheckpoint = service.verifyChain();
  assert.equal(withoutCheckpoint.healthy, false);
  assert.equal(withoutCheckpoint.issues[0]?.kind, 'BROKEN_LINK', 'prefix deletion is reported without a checkpoint');

  manager.run(`INSERT INTO platform_audit_retention_archives
    (id, archive_name, record_count, date_from, date_to, chain_checkpoint_hash, status)
    VALUES ('arch_test_boundary', 'audit-logs_test.sqlite.enc', 999, '2020-01-01', '2020-12-31', ?, 'COMPLETED')`, [r1Hash]);
  const withCheckpoint = service.verifyChain();
  assert.equal(withCheckpoint.checked, 1);
  assert.equal(withCheckpoint.healthy, true, `checkpoint must legitimise the boundary: ${JSON.stringify(withCheckpoint.issues)}`);
  assert.equal(service.isAppendOnlyEnforced(), true, 'delete guard restored after retention');
});

test('audit_logs rejects direct updates and deletes', async () => {
  const { manager } = await boot();
  const db = manager.getDatabase();
  const row = q<{ id: string }>(`SELECT id FROM audit_logs LIMIT 1`)[0];
  assert.ok(row, 'no audit row to probe');
  assert.throws(() => db.run(`UPDATE audit_logs SET action = 'tampered' WHERE id = ?`, [row.id]));
  assert.throws(() => db.run(`DELETE FROM audit_logs WHERE id = ?`, [row.id]));
});

test('restaurant menu and recipe edits write chained audit rows (no missing hashes)', async () => {
  const { manager } = await boot();
  const { RestaurantMenuService } = await import('../src/services/domains/restaurant/RestaurantMenuService.ts');
  const { RestaurantRecipeService } = await import('../src/services/domains/restaurant/RestaurantRecipeService.ts');
  const suffix = Date.now();
  const ingId = `ing_aud_${suffix}`;
  const mainId = `prod_aud_${suffix}`;
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'GENERAL', ?, ?, 'مكون التدقيق', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'KG', 'KG', 1, 1, 500, 0, 1)`,
    [ingId, `ING-AUD-${suffix}`, `B-ING-AUD-${suffix}`],
  );
  manager.run(
    `INSERT INTO products (id, product_type, sku, barcode, name, category_id, brand_id, grade, size, base_unit, sell_unit, pieces_per_box, meters_per_box, cost_price, selling_price_m2, is_active)
     VALUES (?, 'SERVICE', ?, ?, 'صنف التدقيق', 'cat_floor', 'br_cleo', 'GRADE_1', '', 'SERVICE', 'SERVICE', 1, 1, 0, 10000, 1)`,
    [mainId, `MAIN-AUD-${suffix}`, `B-MAIN-AUD-${suffix}`],
  );
  const menu = new RestaurantMenuService();
  const item = menu.saveMenuItem({ productId: mainId, unitPrice: 100 });
  new RestaurantRecipeService().saveRecipe({
    menuItemId: item.id, yieldQuantity: 1, yieldUnit: 'PIECE', items: [{ productId: ingId, quantity: 1 }],
  });
  const svc = new RestaurantAuditIntegrityService();
  const recipeRows = q<{ recordHash: string | null }>(
    `SELECT record_hash AS recordHash FROM audit_logs WHERE module = 'RESTAURANT' AND action LIKE '%وصفة%'`,
  );
  assert.ok(recipeRows.length >= 1, 'recipe edits are audited');
  assert.ok(recipeRows.every((r) => r.recordHash), 'recipe audit rows carry chain hashes');
  const report = svc.verifyChain();
  assert.equal(report.healthy, true, `chain stays healthy after menu/recipe edits: ${JSON.stringify(report.issues.slice(0, 3))}`);
});

test('periodic verification is recorded, evidence/IP/reason surface, and retention info is exposed', async () => {
  await boot();
  const svc = new RestaurantAuditIntegrityService();
  const report = svc.verifyAndRecord();
  assert.equal(report.healthy, true);
  const last = svc.getLastVerification();
  assert.ok(last && last.healthy && last.checked >= 1, 'recorded verification is readable');
  const [entry] = svc.getEntries({ recordId: 'audit-chain' });
  assert.equal(entry.action, 'التحقق من سلسلة التدقيق');
  assert.equal(entry.page, '/restaurant/audit');

  writeAuditLog({
    userId: 'u_evidence', userName: 'مختبر الأدلة', action: 'تسجيل هالك موثق', module: 'RESTAURANT',
    recordId: 'ev-1', newValues: JSON.stringify({ attachmentName: 'damage.jpg', total: 5 }),
    ipAddress: '192.168.1.9', reason: 'تلف موثق بالصور',
  });
  const [ev] = svc.getEntries({ recordId: 'ev-1' });
  assert.equal(ev.evidenceName, 'damage.jpg', 'evidence attachment name surfaced from the snapshot');
  assert.equal(ev.ipAddress, '192.168.1.9');
  assert.equal(ev.reason, 'تلف موثق بالصور');
  assert.equal(svc.verifyChain().healthy, true, 'evidence-bearing rows stay chained');

  const retention = svc.getRetentionInfo();
  assert.equal(retention.retentionDays, 365, 'default retention policy is 365 days');
  assert.ok(retention.totalEntries >= 1);
  assert.ok(Array.isArray(retention.archives));
  const stats = svc.getTrailStats();
  assert.ok(stats.total >= 1 && stats.byStatus.length >= 1);
  assert.equal(typeof stats.approvals, 'number');
});

test('a broken chain raises a critical alerts-center alert', async () => {
  const { manager } = await boot();
  manager.run(`INSERT INTO audit_logs
       (id, user_id, user_name, action, module, record_id, old_values, new_values, source, status, prev_hash, record_hash, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ['aud_forged_alert', 'u_test', 'مختبر', 'عملية مزوّرة للتنبيه', 'RESTAURANT', 'rec_forged_alert', null, '{}', 'RESTAURANT', 'SUCCESS', 'bad-prev', 'bad-hash', new Date().toISOString()]);
  const svc = new RestaurantAuditIntegrityService();
  const report = svc.verifyAndRecord();
  assert.equal(report.healthy, false, 'tampered chain is detected');
  const { RestaurantAlertsService } = await import('../src/services/domains/restaurant/RestaurantAlertsService.ts');
  const scan = new RestaurantAlertsService().scan({});
  assert.ok(
    scan.alerts.some((a: any) => a.id === 'audit-chain-integrity' && a.severity === 'CRITICAL' && a.actionPath === '/restaurant/audit'),
    'broken chain raises a critical alert linked to the audit page',
  );
});
