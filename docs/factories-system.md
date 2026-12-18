# نظام المصانع — الدليل الشامل (Factories & Manufacturing)

> يغطي هذا الملف وحدتي **المصانع (Factories)** و**التصنيع (Manufacturing)** كما هما مطبّقتان فعلياً في الكود، مع مركز قيادة المصانع، والخدمات، وقاعدة البيانات، والصلاحيات، والتوسّع للمصانع الكبيرة.

---

## 1. نظرة عامة

النظام مقسّم إلى وحدتين متكاملتين:

| الوحدة | المسار الأساسي | الغرض |
|---|---|---|
| **المصانع** | `/factories` | إدارة مواقع الإنتاج (PLANT)، مركز القيادة، لوحة المصنع، ملف المصنع |
| **التصنيع** | `/manufacturing` | التنفيذ اليومي: أوامر، أرضية، MRP، جدولة، جودة، صيانة، تكاليف… |

كل مصنع يُمثّل في قاعدة البيانات كـ **موقع (OrgSite) من نوع `PLANT`**، وترتبط به كيانات: أقسام، خطوط إنتاج، مراكز عمل، مخازن، مشاريع، مراكز تكلفة، وورديات.

---

## 2. صفحات المصانع (4 شاشات)

### 2.1 `/factories` — إدارة المصانع
**الملف:** `src/pages/operations/factories/FactoriesPage.tsx`

- إضافة/تعديل موقع (الاسم، الكود، الشركة، الفرع، المدينة، العنوان، الهاتف، ملاحظات).
- إحصائيات لكل موقع: أوامر إنتاج، مراكز عمل، مخازن، مشاريع.
- كيانات تابعة: `DEPARTMENT`، `PRODUCTION_LINE`، `COST_CENTER`، `SHIFT`.
- تفعيل/إيقاف المصنع، بحث، وتحديث.
- خدمات موجهة عبر LAN: `siteDomain.create()` + `createRoutedEmployeeOrganizationService` + `createRoutedManufacturingService` + `createRoutedOperationsShiftService`.

### 2.2 `/factories/dashboard` — لوحة المصانع
**الملف:** `src/pages/operations/factories/FactoryDashboardPage.tsx`

- 12 مؤشراً: أوامر مفتوحة/قيد التنفيذ/متأخرة/مكتملة، دقائق التوقف، أحداث التوقف، أعطال مفتوحة، مواد ناقصة، ورديات اليوم/المفتوحة، مخازن، مشاريع نشطة.
- مقارنة بين المواقع (`ALL_SITES = '__ALL__'`).
- جدول أوامر وأعلى مراكز العمل توقفاً.
- يعتمد على `SiteService` + استعلامات SQL مباشرة عبر `DatabaseManager`.

### 2.3 `/factories/command-center` — مركز قيادة المصانع
**الملف:** `src/pages/operations/factories/FactoryCommandCenterPage.tsx`
**الخدمة:** `src/services/domains/operations/FactoryOperationsService.ts`

الشاشة الموحّدة للمصانع المتعددة:

- **الفلاتر:** نافذة زمنية جاهزة (7/30/90 يوماً) **أو مخصصة (من/إلى تاريخ)**، شركة، بحث نصي عن مصنع.
- **المؤشرات:** مصانع نشطة، أوامر مفتوحة، أوامر متأخرة، الكمية المنتَجة، دقائق التوقف، نواقص المواد، استخدام الطاقة، OEE، أعطال مفتوحة، حجوزات الجودة، حوادث السلامة، قيمة WIP.
- **الرسوم:** اتجاه الإنتاج واتجاه التوقفات (مكوّن `FactoryLineChart` المشترك).
- **جدول المقارنة:** فرز قابل للنقر على كل عمود، والنقر على صف يفتح ملف المصنع. تلوين الصفوف حسب الخطورة (متعثر/تحت المتابعة/يعمل).
- **التنبيهات:** مجمّعة حسب الخطورة (حرج/تحذير/معلومات) مع فئة (أوامر، مواد، جودة، صيانة، سلامة، طاقة، توقفات) وروابط مباشرة.
- **التصدير:** CSV و**Excel متعدد الأوراق** (ملخص + تنبيهات + اتجاهات) مع KPIs — محمي بصلاحية `ui.branches.factory_command_center.export_excel`. التصدير يستخدم الصفوف المعروضة فعلياً (بعد البحث/الفرز).
- **تحديث تلقائي:** زر «تلقائي» يفعّل تحديث المؤشرات كل 60 ثانية أثناء فتح الصفحة وكون التبويب ظاهراً (عبر `useAutoRefresh` المشترك) — مفيد للمراقبة المستمرة.

> **ملاحظة التوافق:** الخدمة تقبل `from`/`to` صريحين (أولوية على `days`)، وتقيّد `days` بين 1 و365 يوماً.

### 2.4 `/factories/:siteId` — ملف المصنع
**الملف:** `src/pages/operations/factories/PlantProfilePage.tsx`

- 7 تبويبات: نظرة عامة، مراكز عمل، خطوط، ماكينات، ورديات، أوامر مفتوحة، تنبيهات.
- نافذة زمنية 7/30/90، تنسيق عربي `ar-EG`.
- روابط إلى `/manufacturing?site=<id>` وأوامر الإنتاج والعودة لمركز القيادة.

---

## 3. وحدة التصنيع (`/manufacturing`)

**الملف الأساسي:** `src/pages/manufacturing/manufacturing/ManufacturingTabShell.tsx`
**التعريفات:** `manufacturingShared.ts`، و`pages/` (أغلفة التبويبات)، و`tabs/` (20+ تبويباً).

### أهم التبويبات/الشاشات
| الشاشة | المسار | الوظيفة |
|---|---|---|
| نظرة عامة | `/manufacturing` | تنبيهات نقص المواد وإنشاء طلبات شراء |
| أوامر الإنتاج | `/manufacturing/orders` | إنشاء/إصدار/بدء/إكمال/إلغاء/اعتماد، صرف مواد، استلام إنتاج |
| أرضية الإنتاج | `/manufacturing/floor` | تنفيذ العمليات، توقفات، تتبع |
| شاشة المشغّل | `/manufacturing/operator-screen` | تشغيل مباشر للمشغّل |
| مراقبة المصنع | `/manufacturing/factory-monitor` | Telemetry وحالة الماكينات (PLC/SCADA/IoT) |
| خطوط الإنتاج | `/manufacturing/lines` | إدارة الخطوط ومراكز العمل |
| MRP / MPS | `/manufacturing/mrp` | احتياجات المواد، تحويل إلى أوامر/طلبات شراء |
| الجدولة | `/manufacturing/schedule`, `/scheduling-board` | جدولة متقدمة، طوابير، قيود WIP |
| BOM / التوجيه | `/manufacturing/boms`, `/routing` | نماذج، مكونات، عمليات، تفعيل/أرشفة |
| الجودة | `/manufacturing/quality` | فحوصات، AQL، عيوب، حجز جودة، إعادة عمل |
| الصيانة CMMS | `/manufacturing/maintenance` | أعطال، خطة وقائية، قطع غيار |
| السلامة HSE | `/manufacturing/hse` | حوادث، تصاريح، فحوصات، تدريبات |
| التكاليف والسعة | `/manufacturing/costing` | تكلفة الإنتاج، OEE، محاكاة what-if |
| التشغيل الخارجي | `/manufacturing/subcontracting` | أوامر المناولة الخارجية |
| هندسة التغيير | `/manufacturing/engineering-changes` | ECN/UAP، سجل تغييرات BOM/المسار |

> كل المسارات معرّفة في `src/router/routesList.tsx` (أسطر 91–97 للمصانع، 179–208 للتصنيع).

---

## 4. الخدمة `FactoryOperationsService`

**الملف:** `src/services/domains/operations/FactoryOperationsService.ts`

خدمة **قراءة فقط** تجمّع مؤشرات المصانع في طبقة واحدة:

- `getPlantSummaries(scope)` — ملخص لكل مصنع (أوامر، إنتاج، توقفات، نواقص، صيانة، جودة، سلامة، OEE، وقيمة WIP).
- `getTotals(plants)` — إجماليات عبر كل المصانع.
- `getTrend(scope)` — نقاط زمنية يومية (إنتاج/توقف/هالك).
- `getAlerts(scope)` — تنبيهات تشغيلية مصنّفة.
- `getPlantProfile(siteId, scope)` — ملف مصنع مفصّل.
- `exportSummaryCsv(scope)` — تصدير CSV.
- **`getAlerts` و`exportSummaryCsv` يقبلان ملخّصات جاهزة** (كما في `getTotals`) لتجنّب تكرار استعلامات الملخّص على المصانع الضخمة عندما تكون البيانات معروضة أصلاً في الصفحة.

**مبدأ الأمان:** كل استعلام يمر عبر `safeQuery` — أي جدول/عمود غير موجود في نسخة قاعدة بيانات أقدم يُرجع صفراً بدل إسقاط الصفحة. نطاق المصنع يُبنى على `site_id` إن وُجد، وإلا على `branch_id`.

**واجهة النطاق `FactoryOpsScope`:**
```ts
{ siteIds?, companyId?, branchId?, from?, to?, days? }
```

---

## 5. المكونات المشتركة (`components/factories`)

لإعادة الاستخدام وتوحيد العرض بين شاشات المصانع:

| الملف | المحتوى |
|---|---|
| `factoryFormat.ts` | `fmtInt`, `fmtDec`, `fmtPct`, `shortDate`, `clockNow`, `dateRangeFromDays`, `normalizeDateRange`, `safe` |
| `FactoryLineChart.tsx` | رسم SVG خفيف للاتجاهات (بدون مكتبات خارجية) |

---

## 6. قاعدة البيانات (Migrations)

| Migration | ما أضافه |
|---|---|
| `part181` | جدول `sites` بنوع `PLANT` + `site_id` على أوامر الإنتاج ومراكز العمل والخطوط والمخازن والأقسام والمشاريع ومراكز التكلفة |
| `part156` | HSE (حوادث/تصاريح/فحوصات/تدريبات) + خطوط الإنتاج ومراكز العمل |
| `part178` | الهيكل التنظيمي للمصنع (تاريخ المدراء، سلسلة اعتماد) |
| `part180` | قوالب الورديات وجداولها ومتطلبات العمالة |
| `part303` | CMMS: أصول، أعطال، خطط صيانة، أوامر عمل، قطع غيار، عدّادات مرافق |
| `part316` | ربط توقفات الإنتاج بأعطال CMMS (`downtime_type`, `cmms_breakdown_id`) |
| `part317` | `controller_ref` (PLC/SCADA/IoT)، `machine_telemetry_events`, `machine_live_states` |
| `part318` | `site_id` على الجودة/الصيانة/التوقفات/MPS مع تعبئة عكسية من branch→PLANT |
| `part411–418` | الجدولة، التشغيل الخارجي، هندسة التغيير مع `site_id` |

---

## 7. الصلاحيات

### وحدة المصانع (`BRANCHES`)
| المفتاح | المسار | الإجراءات |
|---|---|---|
| `sites` | `/branches` | WRITE, manage, print |
| `factories` | `/factories` | WRITE, manage, print |
| `factory_command_center` | `/factories/command-center` | ANALYTICS, kpi, alerts, dashboard, timeline + export_excel/csv |
| `factory_profile` | `/factories/:siteId` | ANALYTICS, kpi, alerts, dashboard, timeline |

### وحدة التصنيع (`MANUFACTURING`)
`overview`، `orders`، `bom`، `quality`، `maintenance`، `wip`، `disposition`، `engineering_changes`، `subcontracting`، `scheduling_board`.

**حماية المسارات:** `src/config/routePermissions.ts` — `/factories` يتطلب `branches.view` أو `ui.branches.factories.view`؛ باقي صفحات المصانع تقبل أيضاً `manufacturing.view` أو `operations.view`.

---

## 8. نشاط المصانع (Activity Visibility)

لإخفاء ما لا يخص المصنع:

- عائلة `manufacturing` (`FAMILY_HIDDEN_PATHS`) تخفي: نقطة البيع، المبيعات/العملاء/المشاريع، النقل والأسطول (`/fleet/dashboard`، `/vehicles`، `/drivers`، `/deliveries`)، العمولات، وبعض صفحات المالية.
- نشاط `ceramics` (معرض/مصنع السيراميك، لا يتبع العائلة) يخفي مسارات الأسطول (`/fleet/dashboard`، `/vehicles`، `/drivers`) و`/promotions` و`/partners` عبر `ACTIVITY_HIDDEN_PATHS.ceramics`، **لكنه يحتفظ بـ `/deliveries`** لأن تسجيل تسليم طلب البيع جزء من سير عمله.
- الملف: `src/config/activityPageVisibility.ts`.

---

## 9. التوسّع للمصانع الكبيرة (Performance & Scale)

1. **طبقة تجميع واحدة:** `FactoryOperationsService` يمنع تكرار SQL في الصفحات ويوحّد نطاق المصنع.
2. **safeQuery يتحمل الإصدارات القديمة:** الأعمدة/الجداول الناقصة لا تُسقط الشاشة.
3. **تحميل كسول (lazy):** كل صفحات المصانع والتصنيع محمّلة عبر `lazyPages*` — لا تُحمّل حتى تُزار.
4. **توجيه LAN:** عمليات الكتابة تمر عبر خدمات routed (حتى يعمل النظام مع خادم مركزي ونسخ محلية).
5. **تصدير محمي ومتعدد الأوراق:** تقارير Excel تشمل الملخص والتنبيهات والاتجاهات دون استدعاءات إضافية.
6. **التوصية للمصانع الضخمة:** فهرسة `site_id` على جداول التصنيع (موجودة في `part318`)، وتقليم النافذة الزمنية عند الاستعلامات الثقيلة، وتفضيل `from/to` محدد على `days` كبير.

---

## 10. الاختبارات

- `test/factory-operations.test.ts` — ملخصات، إجماليات، اتجاهات، تنبيهات، ملف مصنع، CSV.
- `test/manufacturing.test.ts` (32 اختباراً) — دورة أوامر الإنتاج، BOM، MRP، الجودة، الصيانة، OEE، مقارنة المصانع.
- `test/manufacturing-costing-planning.test.ts` (22) — تكاليف، سعة، تنبيهات، مركز قيادة تنفيذي، قيود WIP.
- `test/manufacturing-aps.test.ts` (5) — APS محدود السعة: توزيع العمل على السعة اليومية الفعلية، طابور المراكز وتسلسل المسار، سيناريوهات what-if (استبعاد أمر/عامل دقائق/عمل إضافي)، تهيئة تغيير المنتج، والتأخير والعمليات غير المجدولة خارج الأفق.
- `test/manufacturing-oee.test.ts`، `manufacturing-qc-gate.test.ts`، `manufacturing-scheduling-subcontracting.test.ts`، `manufacturing-quality.test.ts`، `manufacturing-maintenance.test.ts`، `mes-close-instructions-picking.test.ts`، `spc.test.ts`.

---

## 11. مرجع سريع للملفات

| الغرض | الملف |
|---|---|
| مسارات المصانع | `src/router/routesList.tsx:91-97` |
| مسارات التصنيع | `src/router/routesList.tsx:179-208` |
| مركز القيادة | `src/pages/operations/factories/FactoryCommandCenterPage.tsx` |
| خدمة العمليات | `src/services/domains/operations/FactoryOperationsService.ts` |
| مكونات مشتركة | `src/components/factories/` |
| صلاحيات | `src/config/permissionMatrix.ts:520-529, 641-664` |
| حماية المسارات | `src/config/routePermissions.ts:101-104, 175-190` |
| إخفاء حسب النشاط | `src/config/activityPageVisibility.ts` |
| وصف التصنيع التفصيلي | `docs/sales-daily-verticals.md:381-399` |
| خدمة التصنيع | `docs/details/services-misc1.md:191-320` |

## 12. ترحيل مخططات الجودة والصيانة والتصنيع

ابتداءً من `part469` تُنشأ جداول OEE وMRP والتكلفة القياسية وسجلات الجودة/الصيانة القديمة عبر ترحيل قاعدة البيانات، لا عبر `CREATE TABLE` عند استدعاء الخدمات. الترحيل إضافي وقابل لإعادة التشغيل؛ لا يحذف الجداول أو السجلات السابقة، ويوحّد أعمدة `quality_certificates` المطلوبة من واجهتي QMS والجودة.

تظل عائلات الجداول القديمة (`quality_*_hub`، `manufacturing_*`، `qms_*`، `cmms_*`، `maintenance_*_hub`) موجودة عمداً في هذه المرحلة. لا تُنقل بياناتها تلقائياً ولا تُحذف، لأن دورة حياة السجلات والصلاحيات والعلاقات تختلف بينها. أي توحيد لاحق يجب أن يبدأ بجرد العلاقات والمراجع، ثم ترحيل idempotent مع تقرير مطابقة واختبارات عدم فقدان، قبل إيقاف أي قارئ/كاتب قديم.

قيود الحسابات التصنيعية تستفيد من `manufacturing_account_mappings` عبر محلّل الأستاذ العام. يمكن ربط كود الحساب المصدر بحساب دليل نشط، مع أولوية للتخصيص الأكثر تحديداً: الشركة + المصنع + فئة الصنف، ثم التخصيصات الأعم. عند عدم وجود تخصيص، يستمر السلوك السابق عبر `company_account_map` ثم دليل الحسابات الموحد. إدارة التخصيص متاحة في `CompanyAccountService`؛ ربطها بواجهة إعدادات محاسبية للمستخدم ما زال عملاً لاحقاً.

## 13. بوابة الماكينات وموصلات البروتوكولات الصناعية

`scripts/machine-gateway.mjs` بوابة Edge بلا تبعيات خارجية تستقبل Telemetry من PLC/SCADA/IoT عبر HTTP وتخزّنها في سجل JSONL يسحبه التطبيق دورياً.

- **الأمان:** رمز وصول إلزامي قوي (16 حرفاً على الأقل، ورفض الرمز الافتراضي القديم)، مقارنة ثابتة الزمن، TLS عبر `--cert/--key` وmTLS عبر `--ca`، استماع افتراضي على `127.0.0.1`، وقائمة مصادر مسموحة `--allow`. التطبيق يرفض `http://` على غير localhost ويرفض الرموز الضعيفة عند الحفظ والسحب.
- **الموصلات:** `scripts/machine-connectors.mjs` يعرّف واجهة الموصل `{ name, poll(), stop() }`:
  - `modbus-tcp` مدمج: قراءة Holding Registers (وظيفة 3) بتكوين JSON يربط كل سجل بمقياس الماكينة (`producedQty`، `goodQty`، `scrapQty`، `status` مع `statusMap`)، مع كشف تغيّر القيم قبل إلحاق حدث جديد.
  - `mqtt` مدمج: عميل MQTT 3.1.1 أدنى عبر TCP (CONNECT/CONNACK/SUBSCRIBE/PUBLISH مع QoS1)، يقرأ حزمة JSON واحدة لكل استطلاع ويربط المواضيع بمقاييس الماكينة.
  - `s7` مدمج: قراءة متغيرات Siemens S7 عبر ISO-on-TCP (RFC 1006) وS7comm Read Job، مع دعم int32be/uint16be/float32be/float64be و`statusMap`.
  - `opc-ua-bridge` مدمج: محوّل إلى جسر OPC UA→JSON على شبكة OT (سطر JSON بعقد `nodeIds`)؛ لا يشغّل حزمة OPC UA ثنائية كاملة داخل البوابة الخالية من التبعيات.
  - بروتوكولات أخرى (OPC UA المباشر، EtherNet/IP، أو بروتوكول خاص بمورد): تُحمّل عبر `--connector-module <file.mjs>` الذي يصدّر `createConnector(config)` بنفس الواجهة، دون إضافة تبعيات إلى نواة البوابة.
  - مثال تشغيل: `node scripts/machine-gateway.mjs --connector-config connectors.json` بعد ضبط `MACHINE_GATEWAY_TOKEN` وTLS.
- **عزل شبكة OT:** البوابة تُشغّل على جهاز Edge داخل شبكة المصنع، ولا ينبغي تعريض منفذها للإنترنت؛ قائمة `--allow` وTLS/mTLS هما الحد الأدنى عند عبور الشبكة.

اختبارات: `test/manufacturing-gateway-costing-lan.test.ts` (7) — رفض التشغيل بلا رمز قوي، 401/403 وقائمة المصادر، رفض إعدادات LAN غير الآمنة، موصل Modbus TCP فعلي مع خادم PLC وهمي وكشف تغيّر القيم، رفض نوع موصل مجهول، وتوجيه تجميد التكلفة عبر المضيف.

## 14. ضبط الدفعات وS&OP وATP/CTP

### 14.1 حدود معلمات الوصفة وبوابة الإفراج
وصفة التصنيع تحمل حدودًا لكل (مرحلة، معلمة): الحد الأدنى/الأقصى والوحدة وإلزامية القراءة، في جدول `manufacturing_recipe_parameters` (ترحيل `470_manufacturing_recipe_parameters`). القراءات تُسجَّل بحرية أثناء التشغيل كدليل، لكن تحويل سجل التشغيلة إلى `RELEASED` يمر عبر بوابة تتحقق من:
- وجود قراءة لكل معلمة إلزامية،
- تطابق الوحدة مع الوصفة،
- وقوع القيمة الرقمية داخل الحدين (والقراءة النصية ممنوعة لمعلمة لها حدود)،
- ترتيب المراحل: لا تُسجَّل قراءة مرحلة لاحقة قبل القراءة المطلوبة لكل مرحلة أسبق في الوصفة.

### 14.2 الانحرافات والتوقيع الإلكتروني
كل قراءة تخالف حدود الوصفة تفتح انحرافًا في `manufacturing_batch_deviations` (ترحيل `477_manufacturing_batch_deviations`). لا يُفرج عن التشغيلة وبها انحراف `OPEN`؛ ويعالج الانحراف باعتماد `ACCEPTED` بمبرر مكتوب (توقيع إلكتروني مع من وقّع ومتى) أو رفض `REJECTED` يُبقي الحجب. القراءة المطلوبة الغائبة لا يمكن تجاوزها بتوقيع. تُسجَّل قرارات الاعتماد والرفض في سجل التدقيق، وتُدار من صفحة الدفعات والتجميع.

### 14.3 توازن S&OP والسيناريوهات
`DemandForecastService.getSopBalance` يحسب شهريًا:
- الطلب = الأعلى بين التنبؤ (المعتمد أو المحدد) والطلبات المؤكدة غير المسلّمة لكل صنف/شهر (تجنب الاحتساب المزدوج)،
- العرض = المخزون المتاح + الكميات المتبقية من أوامر الإنتاج المفتوحة،
- المخزون المتوقع التراكمي، فجوة الطلب، سعة مراكز العمل (6 أيام عمل أسبوعيًا، الجمعة راحة) مقابل حمل العمليات المفتوحة،
- الأثر المالي: قيمة الطلب بسعر البيع، تكلفة التوريد بسعر التكلفة، والهامش المتوقع، مع صف ملخص لكل صنف (مخزون، طلب، توريد، مخزون متوقع، قيمة، هامش) لأن الوحدات تختلف بين الأصناف.

السيناريوهات تُقيَّم بنسب تغيير على الطلب/التوريد/السعة (افتراضيًا: أساسي، طلب ±15%، فقد سعة 10%) دون تعديل أي بيانات، ويمكن حفظ السيناريوهات بالأسماء في `system_settings` (مفتاح `manufacturing.sop.scenarios`) وتطبيقها أو حذفها لاحقًا؛ الحفظ والحذف يتطلبان `manufacturing.manage` ويُسجَّلان في التدقيق.

### 14.4 وعد التسليم ATP/CTP
`getCapableToPromise` يعيد:
- **ATP**: أول شهر يغطي فيه المخزون المتوقع الكمية،
- **CTP**: نفس الشرط + كفاية سعة مراكز العمل لدقائق العمليات من توجيه BOM النشط + توفر الخامات الأوراقية (انفجار متعدد المستويات للـBOM مقابل مخزون الفروع).
الوعد تقدير تخطيطي وليس حجزًا فعليًا للمخزون أو السعة.

### 14.5 الصلاحيات الدقيقة
أضيفت `manufacturing.costing.freeze` (تجميد التكلفة المعيارية)، `manufacturing.orders.reopen` (إعادة فتح أمر مغلق)، و`manufacturing.batch.release` (إفراج الدفعات). الترحيل `475_manufacturing_action_permissions` يمنحها للأدوار الحالية من صلاحياتها الأساسية عند الترقية، وواجهة الدفعات تُخفي/تعطّل الإجراءات غير المصرّح بها.

### 14.6 التحقيق الموحد في التسلسل الجيني
`TraceabilityModule.investigateGenealogy({ orderId | batchId | serialNumber | productBatchId })` يجمع في نتيجة واحدة:
- ملخص أمر الإنتاج والعميل وأمر البيع والدفعات المنتجة،
- كل سجلات التشغيلة التابعة للأمر مع عدد القراءات وحالة الانحرافات (مفتوح/معتمد)،
- فحوصات الجودة والأرقام التسلسلية ومكونات التجميع،
- دفعات أخرى في أوامر مختلفة استهلكت نفس دُفعات المكونات (احتمال انتقال التلوث)،
- روابط QMS: عدم المطابقات المرتبطة بالأمر/المنتج، حجوزات الجودة على الدفعات المنتجة، والشكاوى المفتوحة لعميل أمر البيع،
- قائمة استنتاجات «ماذا يجب مراجعته» تُبنى من هذه المؤشرات.
النطاق محكوم بالفرع عبر `BranchAccessService`، والواجهة في تبويب التتبع تعرض الملخص والجداول والاستنتاجات.
