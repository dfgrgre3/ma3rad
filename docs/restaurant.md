# نظام المطاعم والمقاهي (Restaurant System)

وثيقة شاملة لنظام إدارة المطاعم والمقاهي الموجود في المشروع — يغطي البنية، الصفحات، الخدمات، قاعدة البيانات، سير العمل، الصلاحيات، والتكاملات.

---

## 1. نظرة عامة

نظام المطاعم هو **موديول (Module)** مستقل داخل النظام المتكامل، مُعرَّف في `src/config/moduleRegistry.ts` بالمعرّف `restaurant` بعنوان «المطاعم والمقاهي».

- **الوصف:** الصالة والطاولات وPOS والمطبخ KDS والمنيو والوصفات والتوصيل والولاء.
- **التبعيات (dependencies):** `sales` (المبيعات)، `inventory` (المخزون)، `customers` (العملاء)، إضافةً إلى التصنيع (Manufacturing) للوصفات.
- **التفعيل:** يتم عبر `ModuleRegistryService.assertModuleEnabled('restaurant')` — أي أن كل عملية تتطلب تفعيل الموديول.
- **أحداث الأعمال:** `restaurant.order.created`، `restaurant.order.billed`، `restaurant.order.cancelled`.
- **ملف النشاط التجاري:** `src/config/business-profiles/restaurant.json` — يعرّف الوحدات (PIECE/KG/LITER/BOX/PACK + حصة/وجبة)، وسمات المنتجات (نوع الوجبة، مستوى الحدة، النظام الغذائي، مدة التحضير، المكونات الرئيسية، درجة الحرارة).

النظام **كامل متكامل مع المحاسبة والمخزون**: الفاتورة تُنشأ كفاتورة مبيعات حقيقية عبر `SalesService`، والوصفات تُحوَّل لأوامر إنتاج عبر `ManufacturingService` فتُخصم المواد من المخزون.

---

## 2. البنية التقنية

```
src/pages/restaurant/            ← صفحات React للموديول (تفصيل المسارات في القسم 3)
src/services/domains/restaurant/ ← 6 خدمات دومين + types.ts
src/database/migrations/         ← جداول restaurant_* (part164–part321 وغيرها)
src/config/moduleRegistry.ts     ← تعريف الموديول
src/config/navigationGroups02.ts ← عناصر قائمة التنقل
src/config/routePermissions.ts   ← صلاحيات المسارات
src/config/business-profiles/    ← ملف النشاط restaurant.json
test/restaurant.test.ts          ← اختبارات
```

### الخدمات (Domain Services)

| الخدمة | الملف | المسؤولية |
|---|---|---|
| `RestaurantService` | `RestaurantService.ts` (~1140 سطر) | الأقسام، الطاولات، الطلبات، عناصرها، المطبخ (KDS)، الفوترة، الحجوزات، قائمة الانتظار، KPIs لوحة التحكم |
| `RestaurantMenuService` | `RestaurantMenuService.ts` | فئات المنيو، محطات التحضير، أصناف المنيو، مجموعات الإضافات والمعدّلات |
| `RestaurantDeliveryService` | `RestaurantDeliveryService.ts` | مناطق التوصيل، طلبات التوصيل الداخلي وطلبات QR المحلية، تعيين السائقين، تسويات السائقين |
| `RestaurantEngagementService` | `RestaurantEngagementService.ts` | نقاط الولاء، العروض الشخصية بحسب مشتريات العميل، الكوبونات، التقييمات/الشكاوى |
| `RestaurantRecipeService` | `RestaurantRecipeService.ts` | الوصفات (BOM) وربطها بأصناف المنيو وحساب التكلفة |
| `RestaurantReportsService` | `RestaurantReportsService.ts` | `getDashboard()` (نظرة عامة شاملة للوحة التحكم) + تقارير: مبيعات بالساعة، أكثر الأصناف، أوقات تحضير المطبخ، مبيعات بالفروع، مرتجعات/إلغاءات، مبيعات بالنادل |
| `RestaurantDashboardLiveService` | `RestaurantDashboardLiveService.ts` | تجميعات لوحة التحكم: خط المطبخ اللحظي، إحصاءات الفترة (ملغاة، خصومات، متوسط زمن الطلب، العملاء جدد/عائدون)، مبيعات وتقييمات الموظفين، المخزون الراكد، فروق الجرد، فروق إغلاق الخزينة، ملخص التقييمات |
| `RestaurantTaskService` | `RestaurantTaskService.ts` | إسناد مهام الموظفين، مواعيدها، أدلة التنفيذ، ومراجعة المدير |
| `MenuEngineeringService` | `MenuEngineeringService.ts` | تصنيف الأصناف (نجم/حصان عمل/لغز/ضعيف) واقتراحات التسعير وتطبيقها مع تدقيق |
| `RestaurantItem360Service` | `RestaurantItem360Service.ts` | بطاقة الصنف 360: مبيعات + تكلفة نظرية + هامش + مكوّنات، دون جداول جديدة |
| `RestaurantFoodCostService` | `RestaurantFoodCostService.ts` | تكلفة الأغذية النظرية مقابل الفعلية |
| `RestaurantProfitLeakService` | `RestaurantProfitLeakService.ts` | كشف تسريبات الأرباح |
| `RestaurantBranchComparisonService` | `RestaurantBranchComparisonService.ts` | مقارنة أداء الفروع وأسباب الاختلاف |
| `RestaurantIntelligenceService` | `RestaurantIntelligenceService.ts` | الذكاء المالي والتنبؤات |
| `RestaurantSupplierContractService` | `RestaurantSupplierContractService.ts` | عقود الموردين ومقارنة العروض |
| `RestaurantWasteService` | `RestaurantWasteService.ts` | تسجيل الهالك وتحليله |
| `RestaurantAuditIntegrityService` | `RestaurantAuditIntegrityService.ts` | سجل التدقيق المقاوم للتلاعب |
| `RestaurantAlertsService` | `RestaurantAlertsService.ts` | مركز التنبيهات |

> ملاحظة: يوجد في المجلد أكثر من 30 خدمة وملف مساعد (`restaurant*LanOps.ts` لتوجيه الكتابة عبر LAN، `payment`، `delivery`…)؛ الجدول أعلاه يغطي الأهم. المرجع النهائي هو محتوى `src/services/domains/restaurant/`.
| `RestaurantKitchenMetricsService` | `RestaurantKitchenMetricsService.ts` | أزمنة التحضير والتأخير والإلغاء ومؤشرات محطات المطبخ |
| `RestaurantProfitLeakService` | `RestaurantProfitLeakService.ts` | كشف الانحرافات بين استهلاك الوصفات الفعلي والنظري، والهالك والخصومات والمرتجعات |
| `RestaurantBranchComparisonService` | `RestaurantBranchComparisonService.ts` | مقارنة مؤشرات المبيعات والتكلفة والخدمة والهالك بين الفروع |

كل خدمة تتبع نفس النمط: `requirePermission()` يتحقق من تفعيل الموديول + `AuthService.requireAuth()` + `PermissionService.require()`، وتقييد الفروع عبر `BranchAccessService`، وتسجيل العمليات في سجل التدقيق (audit).

---

## 3. الصفحات والمسارات (Routes)

جميع المسارات تحت `/restaurant` ومُعرّفة في `src/router/routesList.tsx` مع Lazy Loading في `lazyPages_part01.ts`. القائمة الجانبية في `navigationGroups02.ts`.

| المسار | الصفحة | الوصف |
|---|---|---|
| `/restaurant` | `RestaurantDashboardPage` | لوحة التحكم — KPIs مع مقارنة بالفترة السابقة، فلاتر فترة/فرع، رسوم بيانية (مبيعات يومية/فروع/نوع طلب/وسيلة دفع/أفضل الأصناف/حسب الساعة)، جداول مختصرة (طلبات، فواتير، ذمم، مخزون منخفض، ورديات)، وتصدير Excel |
| `/restaurant/floor` | `RestaurantFloorPage` | خريطة الصالة التفاعلية — حالة الطاولات والأقسام، النقر على طاولة لفتح طلب أو عرضه |
| `/restaurant/pos` | `RestaurantPosPage` | نقطة البيع — اختيار الأصناف والإضافات، إرسال للمطبخ أو التحصيل (500 سطر، أكبر صفحة) |
| `/restaurant/orders` | `RestaurantOrdersPage` | الطلبات النشطة والسجل الكامل مع التفاصيل والإجراءات |
| `/restaurant/kitchen` | `RestaurantKitchenPage` | شاشة المطبخ KDS — تتبع التحضير حسب محطات العمل، تحديث تلقائي كل 15 ثانية |
| `/restaurant/tasks` | `RestaurantTasksPage` | دورة المهمة من الإسناد والموعد إلى رفع الدليل ومراجعة المدير |
| `/restaurant/tables` | `RestaurantTablesPage` | إدارة أقسام الصالة والطاولات |
| `/restaurant/menu` | `RestaurantMenuPage` | إدارة المنيو — الأصناف والفئات، مع منشئ موحد لإنشاء/ربط المنتجات والأسعار والوصفات والإضافات والنشر |
| `/restaurant/modifiers` | `RestaurantModifiersPage` | مجموعات الإضافات (Modifiers) وخياراتها — تظهر عند اختيار الصنف في POS |
| `/restaurant/recipes` | `RestaurantRecipesPage` | الوصفات (BOM) — مكونات كل صنف وحساب التكلفة والهامش تلقائياً |
| `/restaurant/shifts` | `RestaurantShiftsPage` | ورديات الكاشير — فتح/إغلاق ورديات الصناديق وعدّ النقدية (عبر `CashierService`) |
| `/restaurant/staff` | `RestaurantStaffPage` | طاقم المطعم — حضور الموظفين وربطه بجدول الورديات المنشور واحتياجات العمالة حسب الفرع والمسمى |
| `/restaurant/reservations` | `RestaurantReservationsPage` | الحجوزات وقائمة الانتظار |
| `/restaurant/delivery` | `RestaurantDeliveryPage` | طلبات التوصيل الداخلي ومناطق التوصيل |
| `/restaurant/delivery/dispatch` | `RestaurantDispatchPage` | السائقون النشطون وأحمالهم اليومية وتسويات المستحقات |
| `/restaurant/online-orders` | `RestaurantOnlineOrdersPage` | وارد الطلبات المحلية عبر QR، مع القبول أو الرفض وتحويل المقبول إلى طلب داخلي |
| `/restaurant/integrations` | `RestaurantIntegrationsPage` | إعدادات WhatsApp Business للمطعم |
| `/restaurant/loyalty` | `RestaurantLoyaltyPage` | أرصدة العملاء وسجل المعاملات — تُمنح النقاط تلقائياً عند إغلاق الفاتورة |
| `/restaurant/coupons` | `RestaurantCouponsPage` | كوبونات خصم (نسبة/مبلغ) مع حدود الاستخدام وفترات السريان واختبار الكوبون |
| `/restaurant/feedback` | `RestaurantFeedbackPage` | تقييمات العملاء — متوسط التقييم والملاحظات والشكاوى والردود |
| `/restaurant/reports` | `RestaurantReportsPage` | تقارير المطعم الشاملة |
| `/restaurant/settings` | `RestaurantSettingsPage` | إعدادات المطعم ومحطات التحضير |

### منشئ منتجات المطعم

يُفتح محرر المنتج من صفحة `/restaurant/menu` للإضافة والتعديل، مع بقاء جدول المنيو وصفحات الإدارة الجماعية مستقلة. يتكون من سبعة تبويبات: البيانات الأساسية، الأسعار والأحجام، الوصفة والمكونات، الإضافات، التحضير، المخزون والتكلفة، والفروع والتوفر.

- يمكن إنشاء منتج كتالوج جديد عبر `ProductService` أو ربط منتج موجود دون تعديل بياناته الأساسية.
- تنسيق `RestaurantProductBuilderService` يحفظ المنتج والمنيو والأحجام والمجموعات والوصفات والفروع داخل معاملة واحدة.
- الوصفة تدعم التحويل لوحدة المنتج الأساسية، نسبة الهالك، وخطط الأحجام؛ وتُحسب التكلفة والهامش بعد تحويل الكميات للوحدة الأساسية.
- وصفات خيارات الإضافة تحفظ مكوناتها وهالكها وتكلفتها، وتُضمّن كمياتها الفعلية في استهلاك المخزون عند الفوترة.
- تبويب المخزون يعرض الرصيد المتاح بعد المحجوزات في مخازن الفرع، ونقص المكونات وإمكانية الإنتاج من الوصفة الحالية.
- يمكن تعيين أسعار قوائم البيع الموجودة للمنتج داخل تبويب الأسعار؛ الحفظ الموحد ينشئ أو يحدّث هذه الأسعار مع بقية بيانات الصنف.
- حالة المسودة لا تظهر في POS. النشر يتحقق من البيانات، وتُطبق قنوات البيع وأوقات التوفر على قائمة POS.
- صفحات الوصفات والإضافات الحالية ما زالت متاحة للإدارة المستقلة.

---

## 4. نموذج البيانات (الجداول)

### الصالة والطاولات

| الجدول | الوصف |
|---|---|
| `restaurant_sections` | أقسام الصالة (اسم، لون، ترتيب، فرع) |
| `restaurant_tables` | الطاولات (رقم، اسم، سعة، شكل SQUARE/ROUND/RECTANGLE، إحداثيات `pos_x/pos_y` لخريطة الصالة، نادل، `needs_cleaning`, `qr_token` لرمز QR الخاص بكل طاولة — انظر §7.1) |

### الطلبات والمطبخ

| الجدول | الوصف |
|---|---|
| `restaurant_orders` | الطلبات: رقم، فرع، طاولة، نمط الخدمة (DINE_IN/TAKEAWAY/DELIVERY/COUNTER)، عميل، مستودع، نادل، عدد ضيوف، حالة (OPEN/BILLED/CANCELLED)، طلب فاتورة، بيانات توصيل، رسوم توصيل، كوبون، خصم/خدمة/ضريبة، `invoice_id` مرتبط بفاتورة المبيعات، `channel` (POS/QR) و`guest_name`/`guest_phone` للطلبات الذاتية عبر QR) |
| `restaurant_order_items` | أصناف الطلب: منتج، صنف منيو، كمية، سعر، خصم، ملاحظات، رقم مقعد (seat)، محطة تحضير، حالة مطبخ (NEW→PREPARING→READY→SERVED/VOID)، `production_order_id` |
| `restaurant_order_item_modifiers` | إضافات كل صنف في الطلب |
| `restaurant_order_item_components` | مكونات الكومبو (combo items) |
| `restaurant_kitchen_stations` | محطات التحضير (مطبخ ساخن، بار، حلويات…) مع وجهة طباعة `printer_target` |
| `restaurant_kitchen_events` | سجل انتقالات حالات أصناف المطبخ مع المحطة والسبب وهوية المنفذ والتوقيت |

### المنيو

| الجدول | الوصف |
|---|---|
| `restaurant_menu_categories` | فئات المنيو (اسم عربي/إنجليزي، صورة، أيقونة، ساعات توفر `available_from/until`) |
| `restaurant_menu_items` | أصناف المنيو المرتبطة بالكتالوج: الأسعار والصورة والحدة والحساسية والمحطة والتوفر وحالة النشر |
| `restaurant_menu_item_service_modes` | قنوات البيع المسموحة للصنف (داخل المطعم، سفري، توصيل، كاونتر) |
| `restaurant_menu_item_details` | تفاصيل إضافية للصنف |
| `restaurant_menu_item_groups` | مجموعات الأصناف داخل المنيو |
| `restaurant_menu_branch_available` | توفر المنيو حسب الفرع |
| `restaurant_modifier_groups` / `restaurant_modifiers` | مجموعات الإضافات (مطلوبة؟ min/max اختيار) والخيارات بأسعار |
| `restaurant_item_modifier_map` / `restaurant_menu_item_groups` | ربط الأصناف بمجموعات الإضافات |
| `restaurant_combo_items` | مكونات الكومبو بوكس |
| `restaurant_price_lists` / `restaurant_price_list_items` | قوائم أسعار حسب الفرع والقناة؛ تتضمن فترة تفعيل اختيارية وسعرًا بديلًا لكل منتج |

### الوصفات والتصنيع

| الجدول | الوصف |
|---|---|
| `restaurant_recipes` / `restaurant_recipe_items` | الوصفات (BOM): مكونات الصنف وكمياتها ووحداتها وهالكها — لحساب التكلفة واستهلاك المخزون والتصنيع |
| `restaurant_modifier_recipe_items` | مكونات وهالك وصفة كل خيار إضافة؛ تُخصم عند اختيار الإضافة في الطلب |

### الحجوزات والتشغيل

| الجدول | الوصف |
|---|---|
| `restaurant_reservations` | الحجوزات: عميل، هاتف، عدد ضيوف، تاريخ/وقت، طاولة، مناسبة، عربون، حالة (PENDING/CONFIRMED/SEATED/CANCELLED/NO_SHOW) |
| `restaurant_waitlist` | قائمة الانتظار: اسم، هاتف، عدد ضيوف، حالة (WAITING/NOTIFIED/SEATED/CANCELLED) |

### التوصيل

| الجدول | الوصف |
|---|---|
| `restaurant_delivery_zones` | مناطق التوصيل (اسم، رسوم، فرع، نشط) |
| `restaurant_delivery_orders` | طلبات التوصيل: حالة (NEW→ACCEPTED→PREPARING→OUT_FOR_DELIVERY→DELIVERED/CANCELLED)، سائق (اسم/هاتف)، إثبات تسليم |
| `restaurant_driver_settlements` | تسويات السائقين: فترة، عدد طلبات، مبلغ، طريقة دفع (CASH/TRANSFER)، حالة (PENDING/SETTLED) |
| `restaurant_external_delivery_orders` | مخزن قديم مشترك يحتفظ بطلبات QR المحلية ذات `platform = 'ONLINE'`؛ تكامل المنصات الخارجية أزيل |
| `restaurant_delivery_tracking` | تتبع التوصيل |

### الولاء والتفاعل

| الجدول | الوصف |
|---|---|
| `restaurant_loyalty_accounts` | حسابات نقاط الولاء لكل عميل (رصيد، تجميد) |
| `restaurant_loyalty_transactions` | حركات النقاط: EARN/REDEEM/ADJUST مع الرصيد بعد الحركة |
| `restaurant_loyalty_personalized_offers` | عروض مرتبطة بعميل وصنف من مشترياته، بكود وانتهاء وصرف لمرة واحدة |
| `restaurant_coupons` / `restaurant_coupon_redemptions` | الكوبونات (PERCENT/FIXED، حد أدنى، حد استخدام، فترة سريان) وسجل الاستخدام |
| `restaurant_feedback` | تقييمات العملاء: تقييم، تعليق، شكوى، رد مع ردّ حقيقي `responded_at` |

### المهام والأدلة

| الجدول | الوصف |
|---|---|
| `restaurant_tasks` | عنوان المهمة وتفاصيلها والفرع والموظف المسند إليه والموعد والحالة والمراجع |
| `restaurant_task_evidence` | أدلة التنفيذ (JPEG/PNG/WebP/PDF بحد أقصى 2 ميجابايت)، مع اسم الرافع والتوقيت |

### أعلام تشغيلية

جداول/أعمدة تشغيلية إضافية ظهرت في المخطط: `restaurant_operations_suite`، `restaurant_operations_phase`، `restaurant_operations_gaps`، `restaurant_table_layout`، `restaurant_table_kitchen_workflow`، `restaurant_pos`، `restaurant_guest_suite`، `restaurant_mode`، `restaurant_system` — تعكس مراحل تطوير الموديول وميزاته التشغيلية.

الإعدادات العامة تُخزَّن في `system_settings` بمفاتيح `restaurant.*` (انظر القسم 7).

---

## 5. سير العمل (Workflows)

### 5.1 دورة الطلب

```
إنشاء الطلب (POS / الصالة / سفري / توصيل / كاونتر)
  → restaurant_orders (OPEN) + restaurant_order_items (NEW)
  → المطبخ: NEW → PREPARING → READY → SERVED  (أو VOID)
  → طلب الفاتورة: bill_requested = 1 (اختياري)
  → التحصيل: billOrder() → SalesInvoice + الطلب يصبح BILLED
  → إلغاء: cancelOrder() → CANCELLED مع سبب
```

**أنماط الخدمة** (`RestaurantServiceMode`):
- `DINE_IN` صالة — مرتبط بطاولة
- `TAKEAWAY` سفري
- `DELIVERY` توصيل — بيانات عنوان/منطقة/رسوم
- `COUNTER` كاونتر

أنماط الخدمة المفعّلة تُضبط من الإعدادات (`restaurant.enable_*`).

### 5.2 المطبخ (KDS)

- كل صنف يُوجَّه إلى **محطة تحضير** (`restaurant_kitchen_stations`) حسب صنف المنيو.
- الانتقالات المسموحة معرّفة في `KITCHEN_TRANSITIONS`:
  - `NEW → PREPARING | VOID`
  - `PREPARING → READY | VOID`
  - `READY → SERVED | PREPARING | VOID`
  - `SERVED` و`VOID` نهائيتان.
- شاشة المطبخ `RestaurantKitchenPage` تتحدث تلقائياً كل 15 ثانية.
- الصفحات تدعم مقاعد منفصلة (`seat_no`) لكل صنف — لتقسيم الفاتورة حسب المقعد.

### 5.3 الفوترة والتحصيل

`RestaurantService.billOrder(orderId, paymentType, options)`:

1. يتحقق من صلاحيات `sales.create` + `restaurant.orders.update` + `sales.view`.
2. يرفض إذا كان الطلب ملغى، أو لا توجد أصناف صالحة (غير VOID)، **أو يوجد صنف لم يُسلَّم (غير SERVED) — يجب إكمال التقديم من المطبخ أولاً**.
3. يحسب الإجمالي: `subtotal − discount + serviceCharge + tax + deliveryFee`.
4. ينشئ فاتورة مبيعات حقيقية عبر `SalesService.createSale` ويربطها بالطلب ويحدّث أصناف الطلب والطاولة ضمن معاملة دائمة واحدة؛ فشل الربط يلغي إنشاء الفاتورة.
5. إعادة محاولة فوترة طلب كامل تُعيد الفاتورة المرتبطة بدلاً من إصدار فاتورة نقدية مكررة.
6. بعد اعتماد المعاملة، تُحدّث حالة الطاولة: `needs_cleaning = 1` وإخلاء النادل.
7. يدعم خصماً يدوياً، رسوم خدمة، ضريبة، وكوبون (`couponCode`) — مع استدعاء الكوبونات من `RestaurantEngagementService`.
8. عند النجاح: الطلب `BILLED`، والفاتورة تدخل دورة المبيعات/المحاسبة/المخزون.
9. في الفوترة الجزئية، يرتبط كل صنف بالفاتورة التي حُصّل عليها ويبقى محفوظاً مع أحداث المطبخ؛ ويظهر في الطلب المفتوح فقط ما لم تتم فوترته بعد.

في عميل LAN عند تعذر الوصول إلى الجهاز الرئيسي، يُحفظ الطلب الجديد فقط في IndexedDB قبل تفريغ السلة،
مع نسخة احتياطية محلية وترحيل تلقائي للطابور القديم من `localStorage`. يُعاد إرساله بمفتاح ثابت
لمنع التكرار، وتُستعاد الطلبات التي يرفضها المضيف كطلبات معلقة للمراجعة. طلب الفاتورة والدفع
والمرتجعات وتعديل طلب قائم تظل محظورة دون اتصال؛ الطابور لا يوسّع هذه الصلاحيات. إذا تعذر الحفظ،
يُبقى الطلب في السلة ويظهر الخطأ بدلاً من اعتباره محفوظاً.

### 5.4 الوصفات والتصنيع

- `RestaurantRecipeService` يدير وصفات (BOM) تربط صنف المنيو بمكونات مخزون بكميات.
- **سياسة استهلاك المكونات (مصدر واحد للحقيقة):**
  - صنف **خدمة** (`base_unit = SERVICE`) لا يحمل مخزوناً: مكوناته تُخصم من الوصفة عند الفوترة عبر `consumeForBilledItems` بشرط تفعيل «خصم المخزون» للوصفة، ولا يُنشأ له BOM تصنيع إطلاقاً.
  - صنف **مخزني**: يُخصم هو نفسه عند البيع، وتُستهلك مكوناته عبر أمر إنتاج مبني على BOM الوصفة عند تفعيل وحدة التصنيع.
  - `syncRecipeBom` يرفض إنشاء BOM لصنف خدمة أو لوصفة «تخصم عند الفوترة» حتى لا تُخصم المكونات مرتين، ويؤرشف النسخة السابقة عند تغيّر السياسة.
- عند تنفيذ طلب، `RestaurantService.startRecipeProduction` ينشئ **أمر إنتاج** عبر `ManufacturingService`، و`completeRecipeProduction` يُكمله — أي أن الأصناف المخزنية المحضّرة تُستهلك من المخزون عبر دورة التصنيع.
- **تخصيص الفروع:** انحرافات الفرع في `restaurant_recipe_branch_items` تُنسخ إلى BOM خاص بالفرع (`bills_of_materials.branch_id`)، و`startRecipeProduction` يختار BOM فرع الطلب أولاً ثم BOM الشركة (`branch_id IS NULL`). لذلك تستهلك كل فرع كميته الفعلية لا الكمية القياسية.
- **تفويض الربط الآلي:** نداءات الإنتاج التلقائية (إنشاء/إصدار/بدء/إكمال أمر التحضير) تعمل داخل «ارتباط المطبخ→التصنيع» (`ManufacturingContext.runKitchenLink`)، فلا تطلب صلاحيات `manufacturing.*` من الشيف — يكفي صلاحية `restaurant.kitchen.manage` التي تتيح له تحريك الصنف أصلًا، بينما يبقى التدقيق يسجّل المستخدم الفعلي.
- **إلغاء صنف بعد التحضير:** `voidOrderItem` يُغلق الارتباط مع الإنتاج: أمر التحضير غير المكتمل يُلغى (مما يُطلق حجوزات مواده)، أما الصنف المكتمل (الذي استهلك مكوناته واستلم طبقه الجاهز في المخزون) فيُسجَّل كـ**مسودة هالك** بالسبب «إلغاء طلب بعد التحضير» لتتولى دورة الاعتماد خصم المخزون.
- **التوصيل وتتبع المطبخ:** انتقال حالة التوصيل إلى `PREPARING` يمرّ عبر `startDeliveryOrderPreparation` لا كتابة `kitchen_status` مباشرةً، فتُطبَّق قواعد الانتقال وتُسجَّل الأحداث ويُفتح رابط الوصفة/الإنتاج لطلبات التوصيل كما في شاشة المطبخ تمامًا.
- صفحة الوصفات تحسب **تكلفة الوصفة والهامش** تلقائياً وتقترح أصنافاً بلا وصفة (`getItemsWithoutRecipe`).

### 5.5 التوصيل

- **داخلي:** `restaurant_delivery_zones` (مناطق برسوم) → الطلب بحالة `DELIVERY` ينشئ سجل `restaurant_delivery_orders` عبر `ensureDeliveryOrder` → تعيين سائق (`assignDriver`) → تتبع الحالات → إثبات تسليم (`proofNote`) → تسويات السائقين (`restaurant_driver_settlements`) بمبالغ مستحقة وفترات دفع.
- **طلبات QR المحلية:** يقدم العميل طلبه من قائمة QR، ويظهر في `/restaurant/online-orders` للمراجعة؛ لا يتحول إلى طلب داخلي/مطبخ إلا بعد قبوله. لا يوجد اتصال بمنصات توصيل خارجية.
- إعداد WhatsApp Business يبقى في `/restaurant/integrations`؛ بياناته السرية مشفّرة محليًا.

### 5.6 الولاء والكوبونات والتقييمات

- **الولاء:** حساب لكل عميل، `earnForOrder` يمنح نقاطاً تلقائياً عند الفوترة (نقاط لكل وحدة عملة — `pointsPerCurrency`)، `adjustPoints` يدوي (EARN/REDEEM/ADJUST)، تجميد الحساب، وسجل معاملات كامل.
- **الكوبونات:** `validateCoupon` يتحقق من الكود والحد الأدنى والاستخدام/السريان ثم `redeemCoupon` يسجل الاستخدام عند الفوترة.
- **التقييمات:** تسجيل تقييم/تعليق/شكوى مرتبط بطلب أو فرع، مع ردود (`respondToFeedback`) ومتابعة `isComplaint`.

### 5.7 الحجوزات وقائمة الانتظار

- حجوزات بتواريخ وأوقات وعدد ضيوف وطاولات محددة ومناسبات وعربون، بحالات PENDING → CONFIRMED → SEATED أو CANCELLED / NO_SHOW.
- قائمة انتظار WAITING → NOTIFIED → SEATED / CANCELLED.
- كلتاهما مقيّدتان بالفرع والحالة والفرع (`branch_id` + status indexes).

---

## 6. الصلاحيات والأدوار والموافقات (RBAC & Approvals)

الصلاحيات مُعرَّفة في الموديول `RESTAURANT` داخل `src/services/domains/auth/permissions/catalog/businessPermissions.ts`.

### 6.1 مستويات الصلاحية

كل نطاق تشغيلي يحمل لاحقة المستوى المطلوبة، بدل صلاحية عامة واحدة:

| المستوى | مثال |
|---|---|
| مشاهدة | `restaurant.orders.view` |
| إضافة | `restaurant.orders.create` |
| تعديل | `restaurant.orders.update` |
| حذف | `restaurant.orders.delete` |
| اعتماد | `restaurant.orders.approve` / `restaurant.waste.approve` |
| إلغاء | `restaurant.orders.cancel` / `restaurant.invoices.cancel` |
| استرجاع | `restaurant.orders.reverse` / `restaurant.invoices.refund` |
| تصدير | `restaurant.orders.export` / `restaurant.reports.export` |
| التقارير | `restaurant.reports.view` |
| إدارة المستخدمين | `restaurant.staff.manage` / `restaurant.staff.permissions` |
| إعدادات الفرع | `restaurant.settings.branch` |

النطاقات المغطاة: الطلبات، الفواتير، الخصومات، المنيو، الوصفات، المطبخ، الصالة والطاولات، الحجوزات، الهالك، التوصيل والسائقون، الولاء والكوبونات والتقييمات، الموظفون، المخزون والمشتريات، المالية، التقارير، الإعدادات، وسجل التدقيق.

### 6.2 الأدوار

`src/config/business-profiles/restaurant.json` يعرّف 18 دوراً قابلاً للتخصيص:

`SAAS_OWNER` (مالك النظام)، `RESTAURANT_OWNER` (مالك المطعم)، `RESTAURANT_GENERAL_MANAGER` (المدير العام)، `RESTAURANT_BRANCH_MANAGER` (مدير الفرع)، `RESTAURANT_OPERATIONS_MANAGER` (مدير التشغيل)، `RESTAURANT_ACCOUNTANT` (المحاسب)، `RESTAURANT_WAREHOUSE_MANAGER` (مدير المخازن)، `RESTAURANT_PURCHASING` (المشتريات)، `RESTAURANT_CASHIER` (الكاشير)، `RESTAURANT_WAITER` (الكابتن/النادل)، `RESTAURANT_CHEF` (الشيف)، `RESTAURANT_KITCHEN_MANAGER` (مدير المطبخ)، `RESTAURANT_DELIVERY_OFFICER` (مسؤول التوصيل)، `RESTAURANT_DRIVER` (السائق)، `RESTAURANT_HR` (الموارد البشرية)، `RESTAURANT_CUSTOMER_SERVICE` (خدمة العملاء)، `RESTAURANT_AUDITOR` (المراجع)، و`RESTAURANT_MANAGER` (مدير مطعم).

- **نفس المسمى ≠ نفس الصلاحيات:** يمكن تخصيص صلاحيات كل مستخدم على حدة عبر `UserPermissionService` (منح/منع) مع نطاقات (فرع/مخزن/شركة)، دون تغيير الدور نفسه.
- تُطبَّق اقتراحات أدوار الملف التجاري عبر `BusinessProfileService.applyPermissionsFromSettings()` بشكل غير هدّام (يضيف فقط).
- صلاحيات المسارات في `routePermissions.ts` تتحكم في الوصول لكل صفحة، و`BranchAccessService` يقيّد الاستعلامات بنطاق الفروع.

### 6.3 الموافقات متعددة المستويات

العمليات الحساسة تمرّ عبر `OperationApprovalGate` وسياسات `approval_policies`:

1. المنفّذ (مثل موظف المخزن) يطلب العملية → تُنشأ `approval_request` بحالة `PENDING`.
2. المراجع الأول (مدير المخزن) يعتمد.
3. المعتمد النهائي (مدير الفرع) يعتمد حسب `minApprovals` وسلسلة القسم.
4. بعد الاعتماد تُنفَّذ الحركة تلقائياً (مثلاً خصم/تحويل المخزون) ويُستهلك الاعتماد داخل نفس المعاملة.

عمليات المطعم المتاحة في إعدادات السياسات: `restaurant.order.cancel` و`restaurant.invoice.discount` (مربوطتان بالتنفيذ الفعلي)، إضافةً إلى `restaurant.invoice.void`، `restaurant.waste.writeoff`، `restaurant.stock.transfer`، `restaurant.purchase.request`، `restaurant.purchase.approve`، `restaurant.staff.permissions`.

> تحويل المخزون بين المخازن/الفروع يستخدم سياسة `inventory.transfer.create` الجاهزة والمتكاملة بالفعل: موظف المخزن ينشئ الطلب، ثم يعتمده مدير المخزن ومدير الفرع حسب `approverRoles` و`minApprovals`، وبعد الاعتماد تُرحَّل الحركة تلقائياً.

كل سياسة تحدد: الوضع (`DIRECT` / `APPROVAL` / `DISABLED`)، أدوار المنفّذ والمعتمد، الحد المالي (`maxValue`)، عدد الاعتمادات، ومنع اعتماد الطالب لنفسه. الوضع الافتراضي `DIRECT` حتى لا تتأثر العمليات القائمة قبل ضبط السياسة.

- **التدقيق:** كل عملية حفظ/إلغاء/تحصيل/اعتماد تُسجَّل في سجل التدقيق مع المستخدم والقيم.

### 6.4 نماذج التشغيل والطبقات الثلاث (Operating Models)

`src/config/restaurantOperatingModels.ts` يعرّف ثلاثة مساحات عمل وثمانية نماذج تشغيل، ويطبّقها `RestaurantOperatingModelService` (إعداد `restaurant.operating_model`):

| الطبقة | الغرض |
|---|---|
| `OPERATIONS` | شاشات الموظف اليومية: POS، الصالة، المطبخ، التوصيل، الورديات |
| `MANAGEMENT` | المتابعة والاعتماد: الطلبات، الهالك، المخزون، المستخدمون، الإعدادات، التدقيق |
| `INTELLIGENCE` | التحليل: التقارير والمبيعات والأصناف والفروع والولاء والتقييمات |

النماذج: `QSR` (وجبات سريعة)، `FULL_SERVICE` (خدمة كاملة — الافتراضي)، `CAFE` (كافيه)، `HYBRID` (مطعم وكافيه)، `CLOUD_KITCHEN` (مطبخ سحابي)، `CHAIN` (سلسلة فروع)، `DELIVERY_FIRST` (توصيل أولاً)، `RESERVATION_FIRST` (حجوزات وطاولات).

كل نموذج يحدد: الموديولات المفعلة، أنماط الخدمة (`DINE_IN/TAKEAWAY/DELIVERY/COUNTER`)، القدرات الإضافية (طاولات، حجوزات، توصيل، ولاء…)، مسارات كل طبقة، الـ KPIs، والأدوار المقترحة. التطبيق **يخفي ولا يحذف**: أي شاشة يمكن إظهارها لاحقاً بتغيير النموذج أو إضافة قدرة.

- `resolveRestaurantLayer(modelId, path)` يحدد طبقة أي مسار (مع توريث الصفحات الفرعية الحقيقية مثل `/restaurant/settings/stock-policy`).
- اختيار النموذج يتطلب `restaurant.settings.manage`، ويتم من صفحة إعدادات المطعم (بطاقة «نموذج التشغيل»).
- `NavigationService` يفلتر عناصر القائمة الجانبية حسب النموذج المختار، مع إبقاء المسارات المباشرة متاحة حسب الصلاحيات (إخفاء لا حذف). تغيير النموذج يبث حدث `restaurant:operating-model-changed` لتحديث التنقل فوراً.
- **مبدّل مساحات العمل** (`RestaurantWorkspaceSwitcher`): يظهر في غلاف التطبيق بكل صفحات المطعم. اختيار «الكل / تشغيل / إدارة / ذكاء» يُحفظ لكل جهاز في `localStorage` (`restaurant.workspace.layer`) ويضيّق التنقل عبر `isRestaurantPathVisible`، ثم يفتح الصفحة الرئيسية المناسبة للطبقة أو أول وجهة مسموح بها للمستخدم. تتضمن الوجهات التشغيلية حسب الدور شاشة التوصيل للسائق ولوحة التوزيع لمسؤول التوصيل. الوجهات البديلة تُحسب مع تجاهل مرشح الطبقة الحالي، لذلك يمكن الانتقال بين الطبقات دون فقدان روابطها. الافتراضي «الكل».
- **سلوك النموذج** (`getRestaurantBehavior`): يشتق من قدرات النموذج نمط الخدمة الافتراضي للطلب الجديد، وإظهار الطاولة/النادل، وأهمية التوصيل والحجوزات، وسِمَة الخدمة السريعة. POS يستخدمه لضبط نمط الطلب الجديد وإخفاء عناصر الطاولة/النادل في نماذج مثل QSR والمطبخ السحابي.
- لوحة تحكم المطعم تعرض شريط «مؤشرات النموذج» عبر `RestaurantModelKpiService`: يحوّل `kpis` إلى قيم فعلية من التقارير وقاعدة البيانات (طلبات/ساعة، زمن التحضير، متوسط الفاتورة، الإلغاءات، الإشغال/دوران الطاولات، مبيعات النُدُل، أصناف/فاتورة، ساعة الذروة، استبدال الولاء، زمن/تكلفة التوصيل، استحقاق واستغلال السائقين، مزيج الخدمة، مقارنة الفروع، المبيعات الموحدة، نسبة الهالك، طلبات الاعتماد المعلقة، نسبة عدم الحضور، عرابين الحجوزات). كل مؤشر معزول بـ try/catch فلا يُخفي فشل مؤشر واحد بقية المؤشرات.
- زر «تطبيق الأدوار المقترحة» يستدعي `BusinessProfileService.applyPermissionsFromSettings({ roles: model.defaultRoles })` بشكل غير هدّام: ينشئ أدوار النموذج المختار وصلاحياتها الناقصة فقط، ولا يحذف تخصيصات المدير ولا يمس أدوار النماذج الأخرى. ربط المستخدمين بهذه الأدوار يبقى قراراً إدارياً صريحاً (لم يُؤتمت).
- زر «تطبيق إعدادات النموذج» (`applySelectedModelDefaults`) يضبط أنماط الخدمة الأربعة على النموذج المختار، ويفعّل موديولاته المقترحة عبر `ModuleRegistryService`. الموديولات الأخرى لا تُعطَّل إلا بخيار `deactivateOthers` الصريح، والتفعيل يتطلب `ui.modules.registry.manage` (وإلا يُطبَّق أنماط الخدمة فقط مع تنبيه).

#### طبقة الذكاء: `RestaurantInsightsService`

خدمة استنتاجات حتمية وقابلة للتفسير (`getInsights`) تبني من بيانات التقارير قائمة ملاحظات مرتبة بالخطورة (`CRITICAL` / `WARNING` / `OPPORTUNITY` / `INFO`)، وكل ملاحظة تحمل رقماً ومساراً للتنفيذ. القواعد الحالية:

- اتجاه المبيعات مقارنة بالفترة السابقة (هبوط/نمو).
- ساعة الذروة (تجهيز الطاقم والمخزون).
- أكبر نمط خدمة ونسبته.
- أصناف تحت حد إعادة الطلب.
- فواتير غير محصّلة وقيمتها.
- عدم وجود وردية مفتوحة.
- نسبة إلغاء الطلبات والأصناف الملغاة.
- أبطأ الأصناف في المطبخ.
- تركّز الإيراد على صنف واحد.
- نسبة الهالك المعتمد إلى المبيعات (لمن يملك `restaurant.waste.view`).
- مهام المطعم المتأخرة أو المرسلة بانتظار مراجعة المدير (لمن يملك `restaurant.tasks.manage`).
- طلبات التوصيل الجاهزة التي لم يُعيّن لها سائق (لمن يملك `restaurant.delivery.manage`، مع احترام نطاق الفرع).
- طلبات التوصيل التي خرجت مع السائق وتجاوزت موعد الوصول المتوقع.
- طلبات اعتماد عمليات المطعم المعلقة (لمن يملك `approvals.view` أو `approvals.approve`).

تُعرض داخل لوحة التحكم في بطاقة «الذكاء والتحليل».

---

## 7. الإعدادات

مفاتيح `system_settings` بمقدمة `restaurant.` (صفحة `/restaurant/settings`):

| المفتاح | المعنى | الافتراضي |
|---|---|---|
| `restaurant.service_charge_pct` | نسبة رسوم الخدمة % | 0 |
| `restaurant.tax_pct` | نسبة الضريبة % | 0 |
| `restaurant.default_prep_minutes` | وقت التحضير الافتراضي (دقيقة) | 15 |
| `restaurant.default_delivery_fee` | رسوم التوصيل الافتراضية | 0 |
| `restaurant.enable_dine_in` | تفعيل نمط الصالة | 1 |
| `restaurant.enable_takeaway` | تفعيل السفري | 1 |
| `restaurant.enable_delivery` | تفعيل التوصيل | 1 |
| `restaurant.enable_counter` | تفعيل الكاونتر | 1 |
| `restaurant.qr_enabled` | تفعيل سيرفر QR للطلب الذاتي | 0 |
| `restaurant.qr_port` | منفذ سيرفر QR المحلي | 47823 |
| `restaurant.qr_public_url` | الرابط العام عبر Tunnel/Reverse Proxy (عرض الرابط فقط) | — |
| `restaurant.qr_proxy_secret` | سر البروكسي الموثوق (≥16 حرفاً) — بدونه يبقى QR محلياً فقط | — |
| `restaurant.cloud_order_slug` | معرّف الفرع على بوابة الطلب السحابية المركزية (فارغ = relay مغلق) | — |

وفي `moduleRegistry.ts` إعدادات الموديول: `serviceChargePercent`، `defaultTaxPercent`، `defaultDeliveryFee`.

إعدادات إضافية مُدارة من نفس الصفحة: **محطات التحضير** (اسم، وجهة طابعة `printer_target`، ترتيب، تفعيل).

### 7.1 الطلب الذاتي عبر QR (Self-Ordering)

العميل يمسح QR على الطاولة ويفتح صفحة منيو على موبايله (نفس شبكة الواي فاي) ويطلب بنفسه — الطلب يصل للمطبخ مباشرة بقناة `QR`.

**المعمارية:**

- `electron/qrMenuServer.js` — سيرفر HTTP محلي في الـ main process (منفذ `restaurant.qr_port`، افتراضي 47823). يقدّم `qrMenuPage.html` (صفحة منيو self-contained) وواجهة JSON `/api/m/<token>/...` فقط — لا أي مسار آخر.
- `electron/preload.js` — يعرض `window.ceramisys.qrMenu` (`configure`/`getInfo`/`onRequest`/`respond`).
- `src/services/domains/restaurant/QrMenuBridge.ts` — يجسر طلبات الـ HTTP إلى الـ renderer عبر IPC (`qr-menu:request`/`qr-menu:response`) لأن قاعدة البيانات SQL.js تعمل في الـ renderer.
- `src/services/domains/restaurant/QrMenuService.ts` — منطق المنيو العام وتقديم الطلب؛ يعيد استخدام `RestaurantService.createOrder`/`addItemsToOrder` بعد المصادقة، فيمرّ الطلب بنفس الصلاحيات والتدقيق.

**الطلب السحابي العام (Cloud Relay):** عند تعيين `restaurant.cloud_order_slug` يعمل `CloudOrderRelayService` باتصال **صادر فقط** إلى central-server (`central-server/routes/cloudOrders.js`): يرفع لقطة المنيو (`getOnlineMenu`) كل دقيقتين، ويستطلع الطلبات كل 15 ثانية وينشئها عبر `QrMenuService` (التي تعيد حساب الأسعار والمخزون محلياً — لا يُوثق بأسعار قادمة من الشبكة). لكل حجز مهلة 60 ثانية ورمز fencing؛ إذا لم تصل نتيجة قبل انتهائها يعود الطلب للطابور، ولا يستطيع الحجز القديم إرسال نتيجة بعد إعادة الحجز. يستخدم الفرع مرجع الطلب السحابي لإعادة استخدام السجل المحلي نفسه عند إعادة المعالجة ومنع إنشاء طلب مكرر. تمر الحالة من `RECEIVED` إلى `SENT_TO_BRANCH` ثم `AWAITING_ACCEPTANCE`؛ وبعد قرار الموظف وتحديثات المطبخ/التوصيل، يزامن الجهاز `ACCEPTED` أو `REJECTED` ثم `PREPARING` و`READY` و`COMPLETED` إلى الخادم المركزي. الضيف يفتح `GET /api/v1/public/cloud-orders/<slug>` على central (صفحة `central-server/public/cloudOrders/`) ويتتبع حالته بالمرجع `WEB-XXXXXXXX`. يرسل Checkout ترويسة `Idempotency-Key` ثابتة لمحاولة الإرسال نفسها؛ يعيد الخادم الطلب المحفوظ للمفتاح والحمولة نفسيهما، ويرفض المفتاح ذاته إذا استُخدم لحمولة مختلفة. الرابط (slug → tenant+device) يُنشأ من لوحة المنصة `POST /api/v1/admin/cloud-orders/links`. بدون slug يبقى الـ relay مغلقاً تماماً.

**التدفق:**

1. من صفحة «الطاولات والأقسام» يُولَّد `qr_token` فريد لكل طاولة (uuid) ويُطبع QR يشير إلى `http://<lan-ip>:<port>/m/<token>` — مع زر «تجديد الرمز» لإبطال الرموز المسروبة.
2. الضيف يفتح `/m/<token>` → `GET /api/m/<token>/menu` يعيد المنيو (فئات/أصناف/إضافات/توابل/نوافذ توفر `available_from/until`).
3. الإرسال `POST /api/m/<token>/orders` → `QrMenuService.createQrOrder`:
   - يتحقق من الـ token وأن الطاولة نشطة.
   - إن وُجد طلب `OPEN` على الطاولة **يُضاف** إليه (rounds إضافية) ويُحدَّث `guest_name/phone` بـ COALESCE.
   - وإلا يُنشئ طلباً جديداً `channel='QR'`، `service_mode='DINE_IN'`، بعميل نقدي مشترك (`code='QR-GUEST'` — يُنشأ تلقائياً عند الحاجة) والمخزن الافتراضي.
   - الإضافات (modifiers) تُتحقق من ربطها بالصنف ومن فعاليتها.
4. تتبع حالة الطلب `GET /api/m/<token>/orders/<orderNumber>` يعرض حالة المطبخ لكل صنف (يُستطلع كل 15 ثانية).
5. التقييم `POST /api/m/<token>/feedback` يُدرج في `restaurant_feedback` مربوطاً بالطلب.

**الأمان:** rate-limit لكل IP (60 طلب/دقيقة عام، 12 طلب/دقيقة للطلبات)، حد حجم الجسم 64KB، مهلة 10 ثوانٍ لجسر IPC، التحقق من صحة كل المدخلات، والسيرفر معطّل افتراضياً حتى يُفعَّل من الإعدادات ويُسجَّل دخول المستخدم.

**قاعدة البيانات (migration 322):**

- `restaurant_tables.qr_token` — رمز فريد لكل طاولة (يُملأ تلقائياً للصفوف القديمة).
- `restaurant_orders.channel` (`'POS'`|`'QR'`)، `guest_name`، `guest_phone`.

**الواجهة:** أيقونة QR في صفحة الطاولات تفتح مودالاً يعرض الرمز/الرابط/الطباعة/النسخ مع تحذير إن كان السيرفر متوقفاً. شارة «QR» تظهر في قوائم الطلبات وشاشة المطبخ. إعدادات التفعيل في صفحة إعدادات المطعم («الطلب الذاتي عبر QR»).

---

## 8. التكاملات مع الأنظمة الأخرى

| النظام | نوع التكامل |
|---|---|
| **المبيعات** (`SalesService`) | `billOrder` ينشئ `SalesInvoice` حقيقي بخصومات/ضريبة/رسوم/وسيلة دفع، ويربط `restaurant_order_id` بالفاتورة — أي دخول المخزون/الذمم/التقارير العامة |
| **التصنيع** (`ManufacturingService`) | الوصفات تولّد أوامر إنتاج (`production_order_id`) تستهلك المواد من المخزون |
| **المخزون** | أصناف المنيو مرتبطة بمنتجات (`product_id`)؛ الوحدات من ملف النشاط (حصة/وجبة مخصصة) |
| **العملاء** (`customers`) | كل طلب مرتبط بعميل؛ الولاء والتقييمات والكوبونات تعتمد على العميل |
| **الخزينة/الكاشير** (`CashierService`) | صفحة الورديات تدير فتح/إغلاق ورديات الصناديق وعدّ النقدية وحركات الإيداع/السحب |
| **المصنع/الباركود** | `isServiceProduct` من `utils/products/productUnits` يميّز أصناف الخدمة عن المنتجات المخزنية |
| **الصلاحيات** | `PermissionService` + `BranchAccessService` + `ModuleRegistryService` |
| **التقارير العامة** | فواتير المطعم تدخل تقارير المبيعات/الضريبة/الأرباح العامة |

---

## 9. التقارير (`RestaurantReportsService` + `RestaurantReportsPage`)

| التقرير | الدالة | المحتوى |
|---|---|---|
| المبيعات بالساعة | `salesByHour` | توزيع صافي المبيعات وعدد الطلبات على ساعات اليوم، من فواتير المبيعات المرتبطة |
| أكثر الأصناف مبيعاً | `topItems` | Top N أصناف حسب تفاصيل الفواتير، بما فيها الإضافات والخصومات على السطر |
| أوقات تحضير المطبخ | `kitchenPrepTimes` | الأصناف الأبطأ تحضيراً، من وقت انتقال أحداث المطبخ بين PREPARING و READY |
| المبيعات بالفروع | `salesByBranch` | مقارنة صافي مبيعات الفروع من الفواتير المرحلة، بما فيها الفوترة الجزئية |
| المرتجعات والإلغاءات | `voidAndCancellation` | إحصائيات VOID والإلغاء |
| مبيعات بالنادل | `salesByWaiter` | أداء Waiters |

تستخدم لوحة المؤشرات إجماليات الفواتير المرتبطة بالطلب بدلاً من إعادة جمع عناصر الطلب المفتوحة؛ لذلك تظل المبيعات صحيحة بعد تقسيم الفاتورة أو حذف الأصناف المفوترة من الطلب، وتُستبعد الفواتير الملغاة وتُخصم المرتجعات من صافي المبيعات.

---

## 10. KPIs لوحة التحكم

`RestaurantService.getDashboardKpis()` يعيد:

- `todaySales` — مبيعات اليوم
- `todayOrders` — طلبات اليوم
- `openOrders` — الطلبات المفتوحة
- `occupiedTables` / `totalTables` — إشغال الصالة
- `avgTicket` — متوسط قيمة الفاتورة
- `lateKitchenItems` — أصناف مطبخ متأخرة عن وقت التحضير الافتراضي


### أقسام الصفحة الرئيسية (`/restaurant`)

تُعرض الأقسام كـ Widgets مستقلة، ولكل قسم صلاحية عرض (`dashboardLayout.ts`)؛ القسم الذي لا يملك المستخدم صلاحيته لا يظهر ولا يظهر في شاشة التخصيص. الفترات: اليوم، أمس، آخر 7 أيام، هذا الأسبوع، آخر 30 يومًا، هذا الشهر، فترة مخصصة.

| القسم | المحتوى | الصلاحية |
|---|---|---|
| إجراءات سريعة | 9 أزرار، يظهر كل زر لمن يملك صلاحية العملية فقط | حسب الزر |
| التنبيهات | تنبيهات بالخطورة والفرع والوقت والجهة المسؤولة والإجراء (طلبات متأخرة، نفاد/حد الطلب، دفعات منتهية/قريبة الانتهاء، فروق جرد بالنقص، طلبات شراء معلقة، ورديات لم تُغلق، فرق إغلاق الخزينة، ارتفاع الإلغاء، أصناف بخسارة) | `restaurant.view` |
| مؤشرات الأداء | 8 مؤشرات رئيسية + 4 إضافية. صافي الربح وتكلفة المواد والهامش تتطلب `restaurant.finance.view` | `restaurant.reports.view` |
| التشغيل المباشر | جديدة/قيد التحضير/جاهزة/متأخرة (20 دقيقة)، طاولات مشغولة ومتاحة، حجوزات قادمة؛ تحديث كل 30 ثانية | `restaurant.view` |
| تحليل المبيعات | رسم مساحة/أعمدة/خط، مقارنة بفترة سابقة بنفس الطول، إجمالي/خصومات/مرتجعات/صافي، تصدير Excel وPDF | `restaurant.reports.view` |
| أفضل الأصناف | مبيعات وتكلفة وربح وهامش ومساهمة وصورة، وتصنيف نجم/حصان عمل/لغز/ضعيف من `MenuEngineeringService` | `restaurant.reports.view` |
| المخزون | نفد، حد الطلب، منتهية/قريبة الانتهاء، راكدة 30 يومًا+، جرد به فروق، طلبات شراء معلقة | `restaurant.inventory.view` أو `restaurant.reports.view` |
| الموظفون | حاضرون/متأخرون/غائبون، مبيعات وزمن تنفيذ وتقييم وإلغاءات وخصومات لكل موظف (أرقام خام تُقرأ مع حجم العمل) | `restaurant.staff.view` أو `restaurant.reports.view` |

**منشئ لوحة التحكم:** إظهار/إخفاء وترتيب الأقسام، عدة تخطيطات وتخطيط افتراضي، وحفظ تخطيط كقالب لدور المستخدم (يتطلب `restaurant.settings.manage`). يُحفظ في `localStorage` على الجهاز، ولا يتزامن بين الأجهزة.

**تعريفات:** إجمالي المبيعات قبل المرتجعات وليس الإيراد المحصّل؛ تكلفة المواد من وصفات الأصناف المباعة فقط (تُعرض نسبة التغطية)؛ المخزون الراكد = رصيد متاح دون حركة صرف 30 يومًا (`STAGNANT_DAYS`).

**غير متوفر بعد:** تنبيه الأجهزة غير المتصلة (يحتاج نبضة اتصال وجدولًا لها).

---

## 11. الاختبارات والتغطية

- `test/restaurant.test.ts` — اختبارات الدومين.
- صفحات الموديول Lazy-loaded عبر `moduleLazy('restaurant', ...)` فلا تُحمَّل إلا عند تفعيل الموديول.
- بنية الاختبارات E2E في `e2e/` وبيانات اختبار في `e2e-data/` (ceramisys-e2e).

---

## 12. ملاحظات وملاحظات تطويرية

- **POS** هو أكبر صفحة (500 سطر) وتدعم: الدفع النقدي/بطاقة/محفظة/تحويل بنكي، خصومات، كوبونات، رسوم خدمة/ضريبة، إرسال للمطبخ أو تحصيل مباشر.
- **القوائم السعرية** (`restaurant_price_lists`) موجودة في المخطط لكن الاستخدام الفعلي محدود — نقطة توسع محتملة.
- **تكامل المنصات الخارجية** (Talabat/HungerStation) يعمل حالياً بالاستيراد/المزامنة اليدوي — لا يوجد webhook تلقائي في `central-server`.
- **شاشة العميل (Customer Display):** زر «شاشة العميل» في POS يفتح نافذة `about:blank` ثانية (`restaurantCustomerDisplay.ts`) تعرض السلة/الطلب المرسل/إيصال الدفع للعميل — نفس نمط شاشة البيع الرئيسي، بدون وصول لقاعدة البيانات.
- **الطباعة:** المحطات تحمل `printer_target` كوجهة منطقية؛ التنفيذ الفعلي للطباعة يعتمد على بنية الطباعة في النظام.
- **طاقم المطعم:** صفحة `/restaurant/staff` تعرض موظفي الفرع وسجل الحضور والوردية المنشورة من سجلات HR نفسها، وتدير احتياج العمالة على مستوى المنطقة والوردية. تُحفظ الاحتياجات في `hr_shift_labor_requirements` بمعرّف منطقة `restaurant:*` لتجنب خلطها باحتياجات التصنيع؛ وتبقى جدولة الموظفين وتعديل الحضور عبر أدوات HR القائمة.
- الوثائق القديمة في `docs/details/services-*.md` قد تغطي جزءاً من هذه الخدمات ضمن ملفات مجمعة.

---

## 13. رقابة سجل المطعم (Tamper-Evident Audit)

- **الهجرة:** `src/database/migrations/part346.ts` — تضيف إلى `audit_logs` الأعمدة `prev_hash`، `record_hash`، `source`، `status`، `reason`، `page`، `session_id`، مع trigger يمنع التعديل والحذف المباشرين (append-only)، وفهارس للفحص.
- **الكاتب المركزي:** `src/services/domains/security/auditWriter.ts` يربط كل عملية بسابقتها عبر SHA-256 (المساعد `src/services/domains/security/auditHash.ts`)، ويملأ `old_values` و`new_values` وهوية المستخدم والزمن.
- **خدمة الفحص:** `src/services/domains/restaurant/RestaurantAuditIntegrityService.ts` — `verifyChain()` يعيد حساب كل بصمة ويكشف أي تلاعب (BROKEN_LINK / HASH_MISMATCH / MISSING_HASH)، و`getEntries()` يعرض القيم قبل/بعد، و`isAppendOnlyEnforced()` يتحقق من الـ triggers.
- **الصفحة:** `/restaurant/audit` — `src/pages/restaurant/audit/RestaurantAuditIntegrityPage.tsx`.
- **الصلاحيات:** `restaurant.audit.view`، `restaurant.audit.verify`.
- **الاختبارات:** `test/restaurant-audit-integrity.test.ts` (4 اختبارات: الهجرة، السلسلة، كشف التلاعب، منع التعديل/الحذف).

---

## 14. كاشف تسريب الأرباح (Profit Leak Detection)

- **الهجرة:** `src/database/migrations/part347.ts` — جدول `restaurant_profit_leak_alerts` وجدول `restaurant_profit_leak_settings` (عتبات قابلة للضبط).
- **الخدمة:** `src/services/domains/restaurant/RestaurantProfitLeakService.ts` — `runDetection(from, to)` تفحص خمسة أنواع:
  1. `CONSUMPTION_VARIANCE` — مقارنة الاستهلاك النظري والفعلي لكل منتج بوحدة قياسه، بما فيها المواد المصروفة دون استهلاك نظري.
  2. `UNUSUAL_WASTE` — قيمة الهالك المعتمد كنسبة من مبيعات الفرع نفسه.
  3. `SUSPICIOUS_DISCOUNT` — خصم يتجاوز نسبة من قيمة الطلب.
  4. `SUSPICIOUS_RETURN` — مرتجع بعد ساعات تتجاوز العتبة.
  5. `MISSING_CONSUMPTION` — طلب مفوتر بوصفات تخصم من المخزون دون سجل خصم.
  الفحص idempotent لنفس الفترة؛ كل كشف يُكتب في `audit_logs` عبر `RestaurantAuditIntegrityService`.
- **الصفحة:** `/restaurant/profit-leaks` — `src/pages/restaurant/profit-leaks/RestaurantProfitLeaksPage.tsx`.
- **الصلاحيات:** `restaurant.leaks.view`، `restaurant.leaks.manage`.
- **الاختبارات:** `test/restaurant-profit-leaks.test.ts` تشمل الهجرة والعتبات والخصومات والمرتجعات ومقارنة الهالك حسب الفرع والتدقيق.

---

## 15. مقارنة أداء الفروع تلقائياً (Branch Comparison)

- **الخدمة:** `src/services/domains/restaurant/RestaurantBranchComparisonService.ts` — `compare(from, to)` تجلب لكل فرع (ضمن صلاحية المستخدم لكل الفروع لا الفرع الحالي فقط):
  المبيعات، عدد الطلبات، متوسط التذكرة، الربح الإجمالي، هامش الربح، التكلفة، متوسط زمن الخدمة (NEW→SERVED)، قيمة ونسبة الهالك، الخصومات، ونسبة الإلغاء.
- **تحليل الأسباب:** لكل فرع تُحسب أسباب الاختلاف عن المتوسط بأرقامها (هالك أعلى، زمن تحضير أطول، هامش أقل، إلغاءات أكثر، مبيعات أقل)، إضافة إلى درجة أداء مركّبة وتصنيف أفضل/أقل فرع.
- **الصفحة:** `/restaurant/branch-comparison` — `src/pages/restaurant/branch-comparison/RestaurantBranchComparisonPage.tsx`.
- **الصلاحية:** `restaurant.comparison.view`.
- **التدقيق:** كل مقارنة تُنشأ تُكتب في `audit_logs` عبر `RestaurantAuditIntegrityService`.
- **الاختبار:** `test/restaurant-branch-comparison.test.ts`.

---

## 16. المهام والأداء التشغيلي

- **الهجرة:** `src/database/migrations/part348.ts` — جداول المهام والأدلة، والعروض الشخصية، وأحداث انتقالات المطبخ.
- **دورة المهمة:** المدير ينشئ مهمة لموظف نشط مرتبط بحساب مستخدم ويحدد موعدها؛ الموظف يرفق صورة أو PDF ثم يرسلها للمراجعة؛ المدير يعتمدها أو يرفضها مع سبب لإعادة التنفيذ.
- **الواجهة والصلاحيات:** `/restaurant/tasks`، مع `restaurant.tasks.view` و`restaurant.tasks.submit` و`restaurant.tasks.manage`. تُقيد المهام بنطاق الفروع.
- **الأدلة:** JPEG/PNG/WebP/PDF فقط وبحد أقصى 2 ميجابايت؛ لا تُنسخ بيانات المرفق إلى سجل التدقيق.
- **العروض الشخصية:** من صفحة الولاء، يقترح النظام الأصناف الأعلى شراءً للعميل؛ ينشئ المدير خصماً بكود مرتبط بالعميل والصنف وتاريخ انتهاء، ويُتحقق من العميل والصنف عند التحصيل ويُستهلك العرض بعد إصدار الفاتورة.
- **مؤشرات المطبخ:** شاشة المطبخ تعرض أعداد الأصناف المكتملة والمتأخرة والملغاة، معدل أسباب الأخطاء المسجلة، ومتوسط وقت التحضير من بدء التحضير إلى الجاهزية. تصنيف الخطأ الحالي يعتمد على احتواء سبب الإلغاء على «خطأ» أو `error`.
- **التدقيق:** إنشاء المهام وإرفاق الأدلة وإرسالها ومراجعتها وإصدار العروض الشخصية تُسجل عبر الكاتب المركزي مع القيم المناسبة قبل/بعد التغيير.
- **الاختبارات:** `test/restaurant.test.ts` يغطي دورة المهمة، عرض الولاء الشخصي عند الفوترة، وتسجيل مؤشرات المطبخ.

---

## 17. مزامنة بيانات السلسلة بين الفروع (Chain Sync)

بيانات المطعم الأساسية (master data) تُزامَن الآن بين الفروع عبر الخادم المركزي بسجل أحداث `tenant_sync_events` — بنفس عقد المزامنة العام (`sync_outbox`/`sync_inbox` + سياسات `sync_entity_policies`).

- **الكيانات (19 نوعًا):** فئات المنيو، أصناف المنيو، ظهور الأصناف/الفئات بالفروع، مجموعات وخيارات الإضافات، ربط الأصناف بالإضافات، وصفات الإضافات، محطات المطبخ، الوصفات ومكوناتها، عوامل وكميات الأحجام، أحجام الأصناف، قنوات البيع، أسعار الفروع، استبعادات الأصناف، قوائم الأسعار وبنودها — انظر `RESTAURANT_CHAIN_ENTITY_SPECS` في `src/sync/RestaurantChainSyncService.ts`. السياسات تُبذر بهجرة `427_restaurant_chain_sync_policies` بنطاق TENANT وإدارة المقرّ (managed_by_head_office=1).
- **النموذج:** الجهاز الرئيسي المهيأ بصلاحية إدارة سياسات المزامنة (head-office) ينشر؛ الفروع تستقبل فقط. الصفوف تحتفظ بـ `branch_id` المالكة الأصلية + جداول الظهور (`restaurant_menu_item_branches`/`restaurant_menu_category_branches`)، وهو نفس نموذج الظهور المحلي في `RestaurantMenuService` — لذا صنف منشور من المقرّ يظهر في فرعٍ ما فقط إذا كان الفرع مالكًا أو مدرجًا في جدول الظهور.
- **المنتِج:** كتابات `RestaurantMenuService` و`RestaurantRecipeService` (حفظ فئة/صنف/محطة/إضافة/وصفة/قائمة أسعار…) تُلتقط تلقائيًا في الـ outbox عبر `syncCapture` (لا تكسر الكتابة المحلية أبدًا، وتعمل فقط من جهاز المقرّ). منشئ المنتجات الموحد يمر عبر نفس الدوال فتُلتقط تعديلاته تلقائيًا أيضًا.
- **النشر الكامل:** زر «نشر بيانات المنيو إلى الفروع» في صفحة `/restaurant/chain-hq` (خدمة `RestaurantChainHqService.publishMenu`) يلتقط المنتجات المرجعية ويرسل أحداثها قبل لقطات المطعم التابعة لها. هجرة `433_restaurant_product_sync_policy` تجعل سياسة المنتجات مُدارة من المقرّ حتى تستقبلها الفروع، ثم تُطبَّق أحداث المنتجات والمطعم بالترتيب نفسه من الطابور.
- **المستهلك:** `RestaurantChainSyncService.applyIncoming` — حارس إصدارات (الأحداث الأقدم/المكررة تُتجاهل لأن اللقطات كاملة الصف)، حذف آمن (تليين `is_active=0` عند وجود مراجع)، وإعادة تعيين `created_by` لمستخدم محلي نشط عند غياب مستخدم الناشر محليًا.
- **الصلاحيات:** `restaurant.chain.view` للعرض و`restaurant.chain.manage` للنشر وتغيير السياسات. تغيير السياسات نفسها محكوم بـ `SyncPolicyService` (جهاز المقرّ فقط).
- **الاختبارات:** `test/restaurant-chain-sync.test.ts` — نشر كامل وإعادة إنشاء المنيو والمنتجات المرجعية على فرع بلا سجلات المطعم أو المنتجات، مع التحقق من ترتيب أحداث الاعتماديات؛ إضافة إلى تجاهل الإصدارات القديمة، التقاط الكتابات التلقائي، بوابة السياسات، وخدمة المقرّ.
- **بوابة السلسلة السحابية (Portal):** الخادم المركزي يقدّم واجهة ثابتة للعرض فقط على `/portal` (`central-server/public/portal/`) — تُسجَّل الدخول بمفتاح API خاص بالمنشأة (`pk_…` بنطاق `read`، يُنشأ من ملف العميل في لوحة المنصة)، وتعرض لوحة معلومات (أعداد الكيانات وحالة المزامنة من `/sync/summary` و`/erp/types`)، ومتصفح بيانات المطعم بفلتر فرع/بحث وسجل نسخ لكل سجل (`/erp/:entityType` و`/history`)، وقائمة الأجهزة (`/devices`)، وأحدث أحداث المزامنة (`/sync/events`). البوابة لا تنشر ولا تكتب — النشر يبقى من جهاز المقرّ في التطبيق، وكل الاستعلامات محصورة بمستأجر المفتاح خادميًا. الاختبارات: `central-server/test/chain-portal.test.cjs`.
