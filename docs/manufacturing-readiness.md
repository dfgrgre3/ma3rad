# جاهزية نظام المصانع والتصنيع (Manufacturing Readiness)

مرجع موحّد لحالة نظام المصانع بعد تنفيذ نتائج «تقرير فحص نشاط المصانع والجاهزية للإنتاج» ومصفوفة التقييم.
التاريخ: 2026-12-17 · النطاق: `apps/desktop` (التصنيع + صفحات المصانع + البوابة الصناعية).

> الدرجات في التقرير الأصلي تقدير هندسي من مراجعة الكود. لا تُدّعى أي درجة إنتاجية من هذه البيئة:
> المستوى 10 (تشغيل في مصنع حقيقي) يدوي دائمًا ويتطلب Pilot موقّع من المصنع.

## 1. ما أُنجز في الكود

| البند (من التقرير) | الحالة | التنفيذ | الدليل |
|---|---|---|---|
| P0 أمن بوابة الماكينات | مغلق | رمز إلزامي قوي (16 حرفًا، رفض الافتراضي القديم)، مقارنة ثابتة الزمن، TLS/mTLS، قائمة مصادر، استماع افتراضي على `127.0.0.1`، ورفض `http` على غير localhost في التطبيق | `scripts/machine-gateway.mjs`، `ManufacturingService/monitor.ts`، `test/manufacturing-gateway-costing-lan.test.ts` |
| P1 توجيه تجميد التكلفة عبر LAN | مغلق | `CostingTab` يستدعي `service.freezeStandardCost` من الخدمة الموجّهة، وزر التجميد مقيّد بصلاحية `manufacturing.costing.freeze` | `tabs/CostingTab.tsx`، `test/manufacturing-gateway-costing-lan.test.ts` |
| P1 حدود معلمات الوصفة | مغلق | `manufacturing_recipe_parameters` (المرحلة، المعلمة، min/max، الوحدة، إلزامية) لكل وصفة | ترحيل `470_manufacturing_recipe_parameters`، `batchAssembly.ts` |
| P1 بوابة إفراج الدفعات | مغلق | منع `RELEASED` عند فقد قراءة مطلوبة أو خروج قيمة عن الحدود أو اختلاف الوحدة أو قراءة نصية لمعلمة رقمية | `batchAssembly.ts`، `test/manufacturing.test.ts` |
| P1 تسلسل المراحل | مغلق | لا قراءة لمرحلة لاحقة قبل القراءات المطلوبة للمراحل الأسبق | `batchAssembly.ts`، `test/manufacturing.test.ts` |
| P1 سجل الدفعة الإلكتروني (e-signature) | مغلق | كل مخالفة تفتح انحرافًا؛ الإفراج محجوب حتى اعتماد/رفض موقّع بمبرر مكتوب مع تسجيل من وقّع ومتى في التدقيق | ترحيل `477_manufacturing_batch_deviations`، `batchAssembly.ts`، `pages/manufacturing/batch-assembly/BatchAssemblyPage.tsx` |
| P2 فصل الصلاحيات الدقيقة | مغلق جزئيًا | `manufacturing.costing.freeze`، `manufacturing.orders.reopen`، `manufacturing.batch.release` + منح ترقّب للأدوار الحالية | ترحيل `475_manufacturing_action_permissions`، `permissions/catalog/*` |
| P2 سجل اكتمال صفحات التصنيع | مغلق | 35 مسار تصنيع/مصانع مسجلًا بملفات الصفحة والخدمة والاختبار وأدلة التكامل | `src/config/restaurantPageCompleteness.ts`، `test/page-completeness.test.ts` |
| P2 التحقيق الموحد في التسلسل الجيني | مغلق | تحقيق واحد يربط: الأمر والعميل والدفعات الشقيقة، الانحرافات، فحوصات الجودة، الأرقام التسلسلية، دُفعات أخرى استهلكت نفس المكونات، عدم مطابقات QMS، حجوزات الجودة، وشكاوى العميل | `ManufacturingService/traceability.ts`، `tabs/TraceabilityTab.tsx`، `test/manufacturing.test.ts` |
| P2 S&OP وتوازن العرض والطلب | مغلق (نطاق أول) | توازن شهري: الطلب (الأعلى بين التنبؤ والطلبات المؤكدة)، التوريد، المخزون المتوقع، السعة والحمل، القيمة المالية والهامش، وملخص لكل صنف | `ManufacturingService/forecast.ts`، `tabs/DemandForecastTab.tsx` |
| P2 السيناريوهات | مغلق | تقييم فوري بنسب تغيير، وحفظ دائم للأسماء في `system_settings` مع تدقيق وصلاحية إدارة | `forecast.ts`، `DemandForecastTab.tsx` |
| P2 ATP/CTP | مغلق (نطاق أول) | ATP من المخزون المتوقع، وCTP بالإضافة إلى سعة مراكز العمل (دقائق BOM) وتوفر الخامات بانفجار BOM متعدد المستويات | `forecast.ts`، `test/forecast-promise-designer.test.ts` |
| P1 Typecheck/lint لصفحات التصنيع | مغلق للنطاق | صفر أخطاء TypeScript في مسارات التصنيع/المصانع، وصفر أخطاء eslint في ملفات التصنيع المعدلة | `npx tsc --noEmit`، `npx eslint src/pages/manufacturing ...` |
| Modbus TCP / عقد الموصلات | منفذ بواسطة العمل المتوازي | موصل Modbus مدمج وعقد `--connector-module` لبقية البروتوكولات | `scripts/machine-connectors.mjs`، `docs/factories-system.md §13` |
| بروتوكولات صناعية إضافية | مغلق (نطاق مدعوم) | موصلات مدمجة `mqtt` و`s7` و`opc-ua-bridge` بلا تبعيات، مع اختبارات بأجهزة وهمية؛ OPC UA المباشر يبقى عبر `--connector-module` | `scripts/machine-connectors.mjs`، `test/manufacturing-industrial-connectors.test.ts` |
| تقوية التوقيع الإلكتروني | مغلق | تجزئة SHA-256 بسلسلة `previous_hash` ونص موقّع قابل لإعادة التحقق، وإلزام إعادة المصادقة للإفراج/اعتماد الانحراف | ترحيل `490_esignature_strengthening`، `batchAssembly.ts`، `test/manufacturing-esignature-chain.test.ts` |
| مزامنة مركزية للكيانات التصنيعية | مغلق (نطاق أول) | أوامر الإنتاج، سجلات الدفعات، فحوصات الجودة، التتبع الجيني، وحوادث HSE مسجّلة في سياسة المزامنة ومنتج اللقطات، مع Disabled-by-default policies | ترحيل `516_manufacturing_sync_projections`، `SyncPolicyService.ts`، `BusinessRecordSyncService.ts`، `test/manufacturing-sync-entities.test.ts` |
| محرك APS ديناميكي | مغلق (نطاق أول) | إعادة جدولة بسبب العطل/تأخر الخامة/تغيير الأولوية، مع سعة مخفّضة، موارد بديلة، قيود أدوات مشتركة وخامات ومهارات، وتدقيق بالسبب | `scheduling.ts`، `test/manufacturing-aps-dynamic.test.ts` |

## 2. التحقق المنفذ (اختبارات شُغّلت)

| الأمر | النتيجة |
|---|---|
| `node --test test/manufacturing.test.ts` | 36/36 ناجح |
| `node --test test/manufacturing-gateway-costing-lan.test.ts` | 7/7 ناجح |
| `node --test test/forecast-promise-designer.test.ts` | 4/4 ناجح |
| `node --test test/page-completeness.test.ts` | ناجح — كل مسارات التصنيع/المصانع 9/9 مرشحة (1-9) |
| حزمة 12 ملفًا للتصنيع | 64/65 ناجح (الإخفاق الوحيد اختبار APS لدى العمل المتوازي) |

## 3. المتبقي (لا يمكن إغلاقه في هذه البيئة)

- **محرك APS التحسيني**: أُضيفت إعادة الجدولة الديناميكية بالأسباب والقيود، لكن Solver رياضي كامل يبحث في فضاء حلول واسع (مع تحسين متعدد الأهداف) لا يزال خارج النطاق؛ السعة والموارد البديلة والقيود تُطبَّق بقواعد حتمية قابلة للتفسير.
- **OPC UA المباشر / EtherNet-IP**: لا يزالان عبر وحدة Edge خارجية بعقد `createConnector(config)`؛ `s7` و`mqtt` و`opc-ua-bridge` مدمجة الآن. التحقق النهائي يحتاج PLC حقيقيًا أو محاكيًا صناعيًا، وليس خوادم اختبار وهمية فقط.
- **S&OP بالمستوى المؤسسي الكامل**: توجد الآن الموازنة والسيناريوهات وATP/CTP؛ يبقى زمن التثبيت (time fences)، توريد المشتريات، والموازنة التكاملية مع الشحن والمالية.
- **المستوى 10**: Pilot في خط/مصنع واحد بأوامر حقيقية منخفضة المخاطر، مع قبول الجودة والكمية والتكلفة والتتبع والنسخ الاحتياطي والاسترجاع. لا يُدّعى آليًا.

## 4. أوامر التحقق

```bash
cd apps/desktop
npx tsc --noEmit
npx eslint src/pages/manufacturing src/services/domains/manufacturing
node --import ./test/register-hook.mjs --test --test-force-exit --test-concurrency=1 \
  test/manufacturing.test.ts test/manufacturing-gateway-costing-lan.test.ts \
  test/forecast-promise-designer.test.ts test/page-completeness.test.ts \
  test/manufacturing-esignature-chain.test.ts test/manufacturing-sync-entities.test.ts \
  test/manufacturing-industrial-connectors.test.ts test/manufacturing-aps-dynamic.test.ts
```
