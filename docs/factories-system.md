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
