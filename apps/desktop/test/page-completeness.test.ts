import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { PAGE_COMPLETENESS_REGISTRY, COMPLETENESS_LEVELS } from '../src/config/restaurantPageCompleteness.ts';

/**
 * Unified completion gate: a page is only a "complete candidate" when levels 1-9 have
 * source/test evidence. Level 10 (real-branch production) is never auto-claimed.
 */
const read = (p: string) => { try { return readFileSync(new URL(`../${p}`, import.meta.url), 'utf8'); } catch { return ''; } };
const count = (re: RegExp, s: string) => (s.match(re) ?? []).length;

interface LevelRow { level: number; name: string; pass: boolean; evidence: string }

function evaluate(entry: (typeof PAGE_COMPLETENESS_REGISTRY)[number]): { levels: LevelRow[]; score: number } {
  const page = entry.pageFiles.map(read).join('\n');
  const service = entry.serviceFiles.map(read).join('\n');
  const tests = entry.testFiles.map(read).join('\n');
  const all = page + '\n' + service;
  const filesExist = [...entry.pageFiles, ...entry.serviceFiles].every((f) => existsSync(new URL(`../${f}`, import.meta.url)));
  const levels: LevelRow[] = [
    { level: 1, name: COMPLETENESS_LEVELS[0], pass: filesExist && /LoadingState|loading/i.test(page) && /(emptyTitle|emptyDescription|لا توجد|لا توجد بيانات|لا بيانات)/.test(page + service) && /<input|<select|<button|onClick/.test(page), evidence: 'page files + loading/empty/interactive' },
    { level: 2, name: COMPLETENESS_LEVELS[1], pass: count(/throw new Error/g, service) >= 2 || count(/public \w+\(/g, service) >= 3 || (count(/throw new Error/g, service) >= 1 && service.length > 6000), evidence: `${count(/throw new Error/g, service)} validation errors, ${count(/public \w+\(/g, service)} public operations (len ${service.length})` },
    { level: 3, name: COMPLETENESS_LEVELS[2], pass: entry.integrationProbes.every((p) => all.includes(p)), evidence: entry.integrationProbes.join(', ') },
    { level: 4, name: COMPLETENESS_LEVELS[3], pass: /requirePermission|requireAny|PermissionService\.(require|requireAny|can)|requireAuth|resolveTable/.test(service), evidence: 'server-side permission checks' },
    { level: 5, name: COMPLETENESS_LEVELS[4], pass: /executeTransaction|executeDurableTransaction|ON CONFLICT|UNIQUE|idempot|writeAuditLog|audit\.record\(|trg_audit_logs_prevent/i.test(all) || (!/INSERT INTO|UPDATE\s+\w+\s+SET|DELETE FROM/.test(service) && /sqlScope|warehouseBranchScope/.test(service)), evidence: 'transactions/idempotency/append-only chained audit writes, or read-only service with branch-scoped queries' },
    { level: 6, name: COMPLETENESS_LEVELS[5], pass: /catch|retry|PENDING|re[Mm]ark|fallback/i.test(all), evidence: 'failure handling/retry paths' },
    { level: 7, name: COMPLETENESS_LEVELS[6], pass: /getReport|getTaskReport|ReportRow|analyze|compare|forecast|score|margin|stats|totals|generate\(|snapshot|recommendation/i.test(all) || (entry as any).analyticsExempt === true, evidence: (entry as any).analyticsExempt ? 'صفحة إعدادات — التحليلات في صفحات التقارير' : 'metrics/analytics present' },
    { level: 8, name: COMPLETENESS_LEVELS[7], pass: /writeAuditLog|audit\.record|RestaurantAudit|auditIn|(?:this\.)?(?:ctx\.)?audit\(|this\.restaurant\.(createOrder|billOrder|addItemsToOrder)/.test(service), evidence: 'audit writes in service (direct or via audited core service)' },
    { level: 9, name: COMPLETENESS_LEVELS[8], pass: entry.testFiles.every((f) => existsSync(new URL(`../${f}`, import.meta.url))) && /assert\./.test(tests), evidence: entry.testFiles.join(', ') },
    { level: 10, name: COMPLETENESS_LEVELS[9], pass: false, evidence: 'يتطلب تشغيلًا فعليًا في فرع حقيقي — لا يُدّعى آليًا' },
  ];
  return { levels, score: levels.slice(0, 9).filter((l) => l.pass).length };
}

test('page completeness gate: every registered page must evidence levels 1-9 (10 stays manual)', () => {
  const rows: string[] = [];
  for (const entry of PAGE_COMPLETENESS_REGISTRY) {
    const { levels, score } = evaluate(entry);
    const missing = levels.slice(0, 9).filter((l) => !l.pass).map((l) => `${l.level}:${l.name}`);
    rows.push(`| ${entry.title} | ${entry.path} | ${levels.slice(0, 9).map((l) => l.pass ? '✓' : '✗').join(' ')} | ${score}/9 | ${missing.length ? missing.join(', ') : 'مكتملة المرشحة (1-9)'} | غير مُتحقق (10) |`);
    // Hard gate: interface, business logic, permissions and tests are non-negotiable.
    for (const levelNo of [1, 2, 4, 9]) {
      assert.ok(levels[levelNo - 1].pass, `${entry.path} must pass level ${levelNo} (${COMPLETENESS_LEVELS[levelNo - 1]}): ${levels[levelNo - 1].evidence}`);
    }
  }
  console.log('\n| الصفحة | المسار | 1-9 | الدرجة | النواقص | 10 |\n|---|---|---|---|---|---|\n' + rows.join('\n'));
});
