# تقرير المعايير والأداء (Performance Benchmark Report)

> مولّد آليًا بواسطة `apps/desktop/scripts/performance-report.mjs` — لا يُحرَّر يدويًا. آخر توليد: 2026-12-17T14:01:50.147Z.

## النتيجة الإجمالية

- **الحالة:** ✅ ناجح
- **اختبارات الأداء:** 5 ناجح / 0 فاشل (رمز الخروج `0`)
- **سيناريوهات القياس:** 2
- **صفوف ضمن السقف:** 11 / 11
- **مدة التشغيل:** 56.2 ثانية

## بيئة التشغيل

| العنصر | القيمة |
|---|---|
| النظام | win32 10.0.26300 (x64) |
| المعالج | Intel(R) Core(TM) i7-10700 CPU @ 2.90GHz × 16 |
| الذاكرة | 15.9 GB |
| Node.js | v26.13.0 |
| الالتزام (Git) | 8a167e59 |

## القياسات مقابل السقوف

السقوف المصدر الوحيد: `apps/desktop/src/config/performanceStandards.json`.

| السيناريو | المقياس | القياس | السقف | الهامش | الحالة |
|---|---|---:|---:|---:|---|
| bulk-product-insert | bulkInsert | 648.0 ms | 30000.0 ms | 97.8% | ✅ PASS |
| bulk-product-insert | bulkLookup | 29.0 ms | 5000.0 ms | 99.4% | ✅ PASS |
| catalogue-and-invoice-volume | seedCatalogue | 4594.0 ms | 120000.0 ms | 96.2% | ✅ PASS |
| catalogue-and-invoice-volume | productList | 799.0 ms | 5000.0 ms | 84% | ✅ PASS |
| catalogue-and-invoice-volume | productOptions | 35.0 ms | 5000.0 ms | 99.3% | ✅ PASS |
| catalogue-and-invoice-volume | customerOptions | 7.0 ms | 3000.0 ms | 99.8% | ✅ PASS |
| catalogue-and-invoice-volume | supplierOptions | 3.0 ms | 3000.0 ms | 99.9% | ✅ PASS |
| catalogue-and-invoice-volume | productSearch | 51.0 ms | 5000.0 ms | 99% | ✅ PASS |
| catalogue-and-invoice-volume | annualReport | 2.0 ms | 3000.0 ms | 99.9% | ✅ PASS |
| catalogue-and-invoice-volume | customerAging | 42.0 ms | 15000.0 ms | 99.7% | ✅ PASS |
| catalogue-and-invoice-volume | invoiceList | 347.0 ms | 10000.0 ms | 96.5% | ✅ PASS |

## معايير وقت التشغيل (Runtime Thresholds)

| المعيار | الحد | المصدر |
|---|---:|---|
| زمن وصول قاعدة البيانات | 500 ms | `src/services/shared/performanceMonitor.ts` |
| حجم قاعدة البيانات | 500 MB | `src/services/shared/performanceMonitor.ts` |
| ذاكرة العملية (x64) | 2048 MB | `src/services/shared/performanceMonitor.ts` |
| ذاكرة العملية (32-bit legacy) | 256 MB | `src/services/shared/performanceMonitor.ts` |
| نسبة الأخطاء | 5% | `src/services/shared/performanceMonitor.ts` |
| استعلام بطيء | 250 ms | `src/database/repositories/databaseManager.ts` |
| مهمة طويلة في الواجهة | 300 ms | `src/services/shared/rendererPerformanceMonitor.ts` |
| عرض React بطيء (DEV) | 250 ms | `src/services/shared/rendererPerformanceMonitor.ts` |
| فحص أداء الاستعلام (تشخيص) | 250 ms | `src/services/shared/SystemDiagnosticsService.ts` |

## المنهجية والربط بالمعايير

- المعيار المكتوب: [`docs/performance-standard.md`](../performance-standard.md).
- الاختبارات المقيسة: `apps/desktop/test/performance.test.ts` (سقوف وقت التشغيل تُفحص في `performance-monitor.test.ts`).
- الاختبارات تقرأ نفس ملف السقوف `src/config/performanceStandards.json`، وتُخرج أسطر `[benchmark-data]` المهيكلة التي يقرأها هذا المولّد.
- أمر الاختبار: `node --import ./test/register-hook.mjs --test --test-force-exit --test-concurrency=1 --test-reporter=tap test/performance.test.ts test/performance-monitor.test.ts` (من مجلد `apps/desktop`).

> هذه القياسات على بيئة التطوير/الاختبار (sql.js في الذاكرة) وليست بديلًا عن قياس الإنتاج في فرع حقيقي (المستوى 10).
