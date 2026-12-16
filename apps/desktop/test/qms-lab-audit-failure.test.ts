import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { QmsService } from '../src/services/domains/operations/QmsService.ts';
import { QmsLabService, QmsAuditService } from '../src/services/domains/operations/QmsLabAuditService.ts';
import { CmmsService } from '../src/services/domains/operations/CmmsService.ts';
import type { User } from '../src/types/auth/identity.ts';

const mkUser = (id: string, username: string): User => ({
  id, username, fullName: username, role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '',
});
const analyst = mkUser('usr_lab_analyst', 'lab-analyst');
const reviewer = mkUser('usr_lab_reviewer', 'lab-reviewer');

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  for (const u of [analyst, reviewer]) {
    db.run(
      `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
       VALUES (?, ?, 'test', ?, 'ADMIN', 1)`, [u.id, u.username, u.fullName]);
  }
  return db;
}
const as = (u: User) => { AuthService.setCurrentUser(u); PermissionService.invalidate(u); };

test('lab: pass/fail from limits, reviewer must differ from performer, failed sample cannot be released', async () => {
  await boot();
  as(analyst);
  const lab = new QmsLabService();
  const qms = new QmsService();

  const sample = lab.registerSample({
    itemName: 'بلاط اختبار', sourceType: 'FINAL', reference: 'LOT-1',
    tests: [
      { testName: 'امتصاص الماء', unit: '%', limitMax: 0.5 },
      { testName: 'مقاومة الكسر', unit: 'N', limitMin: 1000 },
    ],
  });
  assert.equal(sample.status, 'REGISTERED');
  assert.equal(sample.tests.length, 2);

  // Numeric limits require a numeric value.
  assert.throws(() => lab.recordResult(sample.tests[0].id, { text: 'جيد' }), /قيمة رقمية/);

  let s = lab.recordResult(sample.tests[0].id, { value: 0.3 });
  assert.equal(s.tests[0].passed, true);
  s = lab.recordResult(sample.tests[1].id, { value: 800 });
  assert.equal(s.tests[1].passed, false);
  assert.equal(s.failedTests, 1);
  assert.equal(s.status, 'IN_TESTING');

  // Same person cannot review their own result (SoD).
  assert.throws(() => lab.reviewTest(sample.tests[0].id), /فصل المهام/);

  as(reviewer);
  lab.reviewTest(sample.tests[0].id);
  s = lab.reviewTest(sample.tests[1].id);
  assert.equal(s.status, 'REVIEWED');

  // A failed test blocks release but allows rejection + NC.
  assert.throws(() => lab.decideSample(sample.id, 'RELEASED'), /اختبار راسب/);
  s = lab.decideSample(sample.id, 'REJECTED');
  assert.equal(s.status, 'REJECTED');
  const nc = lab.openNcForSample(sample.id, qms);
  assert.match(nc.code, /^NC-/);
  assert.throws(() => lab.addTest(sample.id, { testName: 'x' }), /تم البت/);

  // Reviewed result is immutable.
  assert.throws(() => lab.recordResult(sample.tests[0].id, { value: 0.1 }), /تمت مراجعة/);
});

test('lab: clean sample can be released only after all tests are reviewed', async () => {
  await boot();
  as(analyst);
  const lab = new QmsLabService();
  const sample = lab.registerSample({ itemName: 'خامة', tests: [{ testName: 'لون', limitMin: 1, limitMax: 5 }] });
  assert.throws(() => lab.decideSample(sample.id, 'RELEASED'), /مراجعة/);
  lab.recordResult(sample.tests[0].id, { value: 3 });
  as(reviewer);
  lab.reviewTest(sample.tests[0].id);
  assert.equal(lab.decideSample(sample.id, 'RELEASED').status, 'RELEASED');
});

test('audit: checklist must be complete, MAJOR finding opens NC+CAPA, close requires closed findings', async () => {
  await boot();
  as(analyst);
  const audit = new QmsAuditService();
  const qms = new QmsService();

  const a = audit.createAudit({
    title: 'تدقيق خط 1', auditDate: '2026-12-01', standard: 'ISO 9001', questions: ['هل السجلات محدثة؟', 'هل المعايرة سارية؟'],
  });
  assert.equal(a.status, 'PLANNED');
  assert.equal(a.checklist.length, 2);
  assert.throws(() => audit.setStatus(a.id, 'COMPLETED'), /قائمة التحقق/);

  let cur = audit.setChecklistResult(a.checklist[0].id, 'CONFORM');
  assert.equal(cur.status, 'IN_PROGRESS');
  cur = audit.setChecklistResult(a.checklist[1].id, 'NONCONFORM', 'شهادة منتهية');

  cur = audit.addFinding(a.id, { severity: 'MAJOR', description: 'معايرة منتهية' });
  cur = audit.addFinding(a.id, { severity: 'OBSERVATION', description: 'تحسين ترتيب' });
  const major = cur.findings.find((f) => f.severity === 'MAJOR')!;
  const obs = cur.findings.find((f) => f.severity === 'OBSERVATION')!;
  assert.throws(() => audit.escalateFinding(obs.id, qms), /لا تُصعَّد/);

  cur = audit.escalateFinding(major.id, qms);
  const escalated = cur.findings.find((f) => f.id === major.id)!;
  assert.ok(escalated.ncId && escalated.capaId);
  assert.throws(() => audit.escalateFinding(major.id, qms), /مسبقًا/);

  cur = audit.setStatus(a.id, 'COMPLETED', 'ملخص');
  assert.equal(cur.status, 'COMPLETED');
  assert.throws(() => audit.setStatus(a.id, 'CLOSED'), /ملاحظات مفتوحة/);

  // Finding cannot close while its CAPA is open.
  assert.throws(() => audit.closeFinding(major.id), /CAPA/);
  qms.updateCapa(escalated.capaId!, { status: 'CLOSED' });
  audit.closeFinding(major.id);
  cur = audit.setStatus(a.id, 'CLOSED');
  assert.equal(cur.status, 'CLOSED');
  assert.throws(() => audit.addFinding(a.id, { severity: 'MINOR', description: 'x' }), /مغلق/);
});

test('cmms: failure Pareto, MTTR/MTBF and prevention actions', async () => {
  const db = await boot();
  as(analyst);
  db.run(`DELETE FROM cmms_failure_actions`);
  db.run(`DELETE FROM cmms_breakdowns WHERE id LIKE 'fa_test_%'`);
  const today = new Date();
  const iso = (daysAgo: number, hour: number) => {
    const d = new Date(today.getTime() - daysAgo * 86400000);
    d.setUTCHours(hour, 0, 0, 0);
    return d.toISOString();
  };
  const ins = (n: number, fault: string, daysAgo: number, _hours: number) => {
    db.run(
      `INSERT INTO cmms_breakdowns (id, report_number, reported_at, downtime_start, fault_type, description, resolved_at, status)
       VALUES (?, ?, ?, ?, ?, 'x', ?, 'CLOSED')`,
      [`fa_test_${n}`, `FA-T-${n}`, iso(daysAgo, 8), iso(daysAgo, 8), fault, iso(daysAgo, 10)]);
  };
  ins(1, 'كهربائي', 20, 2); ins(2, 'كهربائي', 10, 2); ins(3, 'كهربائي', 5, 2); ins(4, 'ميكانيكي', 3, 2);

  const cmms = new CmmsService();
  const r = cmms.getFailureAnalysis(iso(30, 0).slice(0, 10), today.toISOString().slice(0, 10));
  const ours = r.pareto.find((p) => p.faultType === 'كهربائي')!;
  assert.ok(ours.count >= 3);
  assert.equal(r.pareto[0].cumulativePct <= 100, true);
  const none = r.assets.find((a) => a.assetName === 'غير محدد')!;
  assert.ok(none.count >= 4);
  assert.equal(none.mttrMinutes, 120);
  assert.ok(none.mtbfHours !== null && none.mtbfHours > 0);
  assert.equal(none.repeat, true);

  assert.throws(() => cmms.createFailureAction({ action: 'استبدال الكابل' }), /المعدة أو نوع العطل/);
  const act = cmms.createFailureAction({ faultType: 'كهربائي', action: 'استبدال الكابل', method: '5WHY' });
  assert.equal(act.status, 'OPEN');
  cmms.setFailureActionStatus(act.id, 'DONE');
  assert.equal(cmms.getFailureActions('DONE').length, 1);
});
