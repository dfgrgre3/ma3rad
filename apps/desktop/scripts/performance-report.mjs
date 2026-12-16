/**
 * performance-report.mjs — تقرير المعايير والأداء (Benchmark Report)
 *
 * يشغّل اختبارات الأداء الفعلية (test/performance.test.ts + performance-monitor.test.ts)
 * بمخرجات TAP حتمية، يقرأ أسطر [benchmark-data] المهيكلة، يقارن كل قياس
 * بسقوفه في src/config/performanceStandards.json، ثم يكتب:
 *   docs/reports/performance-benchmark-report.md
 *   docs/reports/performance-benchmark-report.json
 *
 * التشغيل:  node scripts/performance-report.mjs
 */
import { spawnSync } from 'node:child_process';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = resolve(ROOT, '..', '..', 'docs', 'reports');
const STANDARDS_PATH = join(ROOT, 'src', 'config', 'performanceStandards.json');
const TEST_FILES = ['test/performance.test.ts', 'test/performance-monitor.test.ts'];

const standards = JSON.parse(readFileSync(STANDARDS_PATH, 'utf8'));
const budgets = standards.budgetsMs ?? {};
const runtimeThresholds = standards.runtimeThresholds ?? {};
const scale = standards.scale ?? {};

mkdirSync(OUT_DIR, { recursive: true });

const env = { ...process.env, NO_COLOR: '1', FORCE_COLOR: '0' };
const startedAt = Date.now();
const run = spawnSync(
  process.execPath,
  [
    '--import', './test/register-hook.mjs',
    '--test', '--test-force-exit', '--test-concurrency=1',
    '--test-reporter=tap',
    ...TEST_FILES,
  ],
  { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 }
);

const output = `${run.stdout ?? ''}\n${run.stderr ?? ''}`;
const lines = output.split(/\r?\n/);

const scenarios = [];
for (const line of lines) {
  const match = line.match(/\[benchmark-data\]\s*(\{.*\})\s*$/);
  if (!match) continue;
  try {
    scenarios.push(JSON.parse(match[1]));
  } catch (error) {
    console.warn(`[perf-report] Ignoring malformed benchmark data line: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const results = [];
for (const scenario of scenarios) {
  for (const [metric, value] of Object.entries(scenario.metricsMs ?? {})) {
    const budgetMs = budgets[metric];
    results.push({
      scenario: scenario.scenario,
      metric,
      valueMs: Math.round(Number(value) * 100) / 100,
      budgetMs: typeof budgetMs === 'number' ? budgetMs : null,
      marginPercent: typeof budgetMs === 'number' && budgetMs > 0
        ? Math.round(((budgetMs - Number(value)) / budgetMs) * 1000) / 10
        : null,
      status: typeof budgetMs === 'number' ? (Number(value) <= budgetMs ? 'PASS' : 'FAIL') : 'UNBUDGETED',
    });
  }
}

const readTapCount = (label) => {
  const found = lines.map((line) => line.match(new RegExp(`^#\\s*${label}\\s+(\\d+)\\s*$`))).filter(Boolean);
  return found.length ? Number(found[found.length - 1][1]) : 0;
};
const testsPassed = readTapCount('pass');
const testsFailed = readTapCount('fail');

let gitCommit = null;
try {
  gitCommit = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
} catch { /* not a git checkout */ }

const cpus = os.cpus();
const environment = {
  generatedAt: new Date().toISOString(),
  durationMs: Date.now() - startedAt,
  node: process.version,
  platform: `${os.platform()} ${os.release()}`,
  arch: os.arch(),
  cpuModel: cpus[0]?.model?.trim() ?? 'unknown',
  cpuCount: cpus.length,
  totalMemoryGB: Math.round((os.totalmem() / (1024 ** 3)) * 10) / 10,
  gitCommit,
};

const violations = results.filter((row) => row.status === 'FAIL');
const passedBudgetRows = results.filter((row) => row.status === 'PASS').length;
const reportPassed = run.status === 0 && testsFailed === 0 && violations.length === 0 && scenarios.length > 0;

const report = {
  schemaVersion: 1,
  kind: 'performance-benchmark-report',
  passed: reportPassed,
  environment,
  testRun: {
    command: `node --import ./test/register-hook.mjs --test --test-force-exit --test-concurrency=1 --test-reporter=tap ${TEST_FILES.join(' ')}`,
    exitCode: run.status,
    testsPassed,
    testsFailed,
    benchmarkScenarios: scenarios.length,
  },
  standards: { path: 'apps/desktop/src/config/performanceStandards.json', schemaVersion: standards.schemaVersion, updatedAt: standards.updatedAt, scale, budgetsMs: budgets, runtimeThresholds },
  results,
};

const formatMs = (value) => `${Number(value).toFixed(1)} ms`;
const md = [
  '# تقرير المعايير والأداء (Performance Benchmark Report)',
  '',
  `> مولّد آليًا بواسطة \`apps/desktop/scripts/performance-report.mjs\` — لا يُحرَّر يدويًا. آخر توليد: ${environment.generatedAt}.`,
  '',
  '## النتيجة الإجمالية',
  '',
  `- **الحالة:** ${reportPassed ? '✅ ناجح' : '❌ فشل'}`,
  `- **اختبارات الأداء:** ${testsPassed} ناجح / ${testsFailed} فاشل (رمز الخروج \`${run.status}\`)`,
  `- **سيناريوهات القياس:** ${scenarios.length}`,
  `- **صفوف ضمن السقف:** ${passedBudgetRows} / ${results.length}${violations.length ? ` — **${violations.length} تجاوز**` : ''}`,
  `- **مدة التشغيل:** ${(environment.durationMs / 1000).toFixed(1)} ثانية`,
  '',
  '## بيئة التشغيل',
  '',
  '| العنصر | القيمة |',
  '|---|---|',
  `| النظام | ${environment.platform} (${environment.arch}) |`,
  `| المعالج | ${environment.cpuModel} × ${environment.cpuCount} |`,
  `| الذاكرة | ${environment.totalMemoryGB} GB |`,
  `| Node.js | ${environment.node} |`,
  `| الالتزام (Git) | ${environment.gitCommit ?? '—'} |`,
  '',
  '## القياسات مقابل السقوف',
  '',
  'السقوف المصدر الوحيد: `apps/desktop/src/config/performanceStandards.json`.',
  '',
  '| السيناريو | المقياس | القياس | السقف | الهامش | الحالة |',
  '|---|---|---:|---:|---:|---|',
  ...results.map((row) => `| ${row.scenario} | ${row.metric} | ${formatMs(row.valueMs)} | ${row.budgetMs !== null ? formatMs(row.budgetMs) : '—'} | ${row.marginPercent !== null ? `${row.marginPercent}%` : '—'} | ${row.status === 'PASS' ? '✅ PASS' : row.status === 'FAIL' ? '❌ FAIL' : '—'} |`),
  '',
  '## معايير وقت التشغيل (Runtime Thresholds)',
  '',
  '| المعيار | الحد | المصدر |',
  '|---|---:|---|',
  `| زمن وصول قاعدة البيانات | ${runtimeThresholds.maxDbAccessTimeMs} ms | \`src/services/shared/performanceMonitor.ts\` |`,
  `| حجم قاعدة البيانات | ${runtimeThresholds.maxDbSizeMB} MB | \`src/services/shared/performanceMonitor.ts\` |`,
  `| ذاكرة العملية (x64) | ${runtimeThresholds.maxMemoryMB} MB | \`src/services/shared/performanceMonitor.ts\` |`,
  `| ذاكرة العملية (32-bit legacy) | ${runtimeThresholds.maxLegacyBuildMemoryMB} MB | \`src/services/shared/performanceMonitor.ts\` |`,
  `| نسبة الأخطاء | ${runtimeThresholds.maxErrorRatePercent}% | \`src/services/shared/performanceMonitor.ts\` |`,
  `| استعلام بطيء | ${runtimeThresholds.slowQueryMs} ms | \`src/database/repositories/databaseManager.ts\` |`,
  `| مهمة طويلة في الواجهة | ${runtimeThresholds.longTaskMs} ms | \`src/services/shared/rendererPerformanceMonitor.ts\` |`,
  `| عرض React بطيء (DEV) | ${runtimeThresholds.slowRenderMs} ms | \`src/services/shared/rendererPerformanceMonitor.ts\` |`,
  `| فحص أداء الاستعلام (تشخيص) | ${runtimeThresholds.diagnosticsQueryMs} ms | \`src/services/shared/SystemDiagnosticsService.ts\` |`,
  '',
  '## المنهجية والربط بالمعايير',
  '',
  '- المعيار المكتوب: [`docs/performance-standard.md`](../performance-standard.md).',
  '- الاختبارات المقيسة: `apps/desktop/test/performance.test.ts` (سقوف وقت التشغيل تُفحص في `performance-monitor.test.ts`).',
  '- الاختبارات تقرأ نفس ملف السقوف `src/config/performanceStandards.json`، وتُخرج أسطر `[benchmark-data]` المهيكلة التي يقرأها هذا المولّد.',
  `- أمر الاختبار: \`${report.testRun.command}\` (من مجلد \`apps/desktop\`).`,
  '',
  '> هذه القياسات على بيئة التطوير/الاختبار (sql.js في الذاكرة) وليست بديلًا عن قياس الإنتاج في فرع حقيقي (المستوى 10).',
  '',
].join('\n');

writeFileSync(join(OUT_DIR, 'performance-benchmark-report.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
writeFileSync(join(OUT_DIR, 'performance-benchmark-report.md'), md, 'utf8');

console.log(`[perf-report] ${reportPassed ? 'PASS' : 'FAIL'} — tests ${testsPassed}/${testsPassed + testsFailed}, scenarios ${scenarios.length}, budget rows ${passedBudgetRows}/${results.length}`);
if (!reportPassed) {
  if (violations.length) {
    for (const row of violations) console.error(`[perf-report] budget exceeded: ${row.metric} ${row.valueMs}ms > ${row.budgetMs}ms`);
  }
  if (scenarios.length === 0) console.error('[perf-report] no [benchmark-data] lines were produced by the test run');
  process.exitCode = 1;
}
