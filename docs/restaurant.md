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
src/pages/restaurant/            ← 19 صفحة React (واجهة المستخدم)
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
| `RestaurantDeliveryService` | `RestaurantDeliveryService.ts` | مناطق التوصيل، طلبات التوصيل الداخلي، تعيين السائقين، تسويات السائقين، طلبات المنصات الخارجية |
| `RestaurantEngagementService` | `RestaurantEngagementService.ts` | نقاط الولاء، الكوبونات، التقييمات/الشكاوى |
| `RestaurantRecipeService` | `RestaurantRecipeService.ts` | الوصفات (BOM) وربطها بأصناف المنيو وحساب التكلفة |
| `RestaurantReportsService` | `RestaurantReportsService.ts` | `getDashboard()` (نظرة عامة شاملة للوحة التحكم) + تقارير: مبيعات بالساعة، أكثر الأصناف، أوقات تحضير المطبخ، مبيعات بالفروع، مرتجعات/إلغاءات، مبيعات بالنادل |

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
| `/restaurant/tables` | `RestaurantTablesPage` | إدارة أقسام الصالة والطاولات |
| `/restaurant/menu` | `RestaurantMenuPage` | إدارة المنيو — الأصناف والفئات والتوفر اليومي |
| `/restaurant/modifiers` | `RestaurantModifiersPage` | مجموعات الإضافات (Modifiers) وخياراتها — تظهر عند اختيار الصنف في POS |
| `/restaurant/recipes` | `RestaurantRecipesPage` | الوصفات (BOM) — مكونات كل صنف وحساب التكلفة والهامش تلقائياً |
| `/restaurant/shifts` | `RestaurantShiftsPage` | ورديات الكاشير — فتح/إغلاق ورديات الصناديق وعدّ النقدية (عبر `CashierService`) |
| `/restaurant/reservations` | `RestaurantReservationsPage` | الحجوزات وقائمة الانتظار |
| `/restaurant/delivery` | `RestaurantDeliveryPage` | طلبات التوصيل الداخلي ومناطق التوصيل |
| `/restaurant/delivery/dispatch` | `RestaurantDispatchPage` | السائقون النشطون وأحمالهم اليومية وتسويات المستحقات |
| `/restaurant/external-delivery` | `RestaurantExternalDeliveryPage` | تكامل Talabat / HungerStation — استيراد ومزامنة الحالات |
| `/restaurant/loyalty` | `RestaurantLoyaltyPage` | أرصدة العملاء وسجل المعاملات — تُمنح النقاط تلقائياً عند إغلاق الفاتورة |
| `/restaurant/coupons` | `RestaurantCouponsPage` | كوبونات خصم (نسبة/مبلغ) مع حدود الاستخدام وفترات السريان واختبار الكوبون |
| `/restaurant/feedback` | `RestaurantFeedbackPage` | تقييمات العملاء — متوسط التقييم والملاحظات والشكاوى والردود |
| `/restaurant/reports` | `RestaurantReportsPage` | تقارير المطعم الشاملة |
| `/restaurant/settings` | `RestaurantSettingsPage` | إعدادات المطعم ومحطات التحضير |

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

### المنيو

| الجدول | الوصف |
|---|---|
| `restaurant_menu_categories` | فئات المنيو (اسم عربي/إنجليزي، صورة، أيقونة، ساعات توفر `available_from/until`) |
| `restaurant_menu_items` | أصناف المنيو — مرتبطة بمنتجات المخزون: سعر، صورة، مستوى حدة، مسببات حساسية، مميز، متوفر/مخفي، محطة |
| `restaurant_menu_item_details` | تفاصيل إضافية للصنف |
| `restaurant_menu_item_groups` | مجموعات الأصناف داخل المنيو |
| `restaurant_menu_branch_available` | توفر المنيو حسب الفرع |
| `restaurant_modifier_groups` / `restaurant_modifiers` | مجموعات الإضافات (مطلوبة؟ min/max اختيار) والخيارات بأسعار |
| `restaurant_item_modifier_map` / `restaurant_menu_item_groups` | ربط الأصناف بمجموعات الإضافات |
| `restaurant_combo_items` | مكونات الكومبو بوكس |
| `restaurant_price_lists` / `restaurant_price_list_items` / `restaurant_price_lists_branch` | قوائم أسعار (مخططة/جاهزة في المخطط) |

### الوصفات والتصنيع

| الجدول | الوصف |
|---|---|
| `restaurant_recipes` / `restaurant_recipe_items` | الوصفات (BOM): مكونات كل صنف منيو بكميات — تُستخدم لحساب تكلفة الهامش وتوليد أوامر إنتاج |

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
| `restaurant_external_delivery_orders` | طلبات المنصات الخارجية: منصة، مرجع خارجي، حالة (NEW/ACCEPTED/REJECTED/PREPARING/OUT_FOR_DELIVERY/DELIVERED/CANCELLED)، ربط بطلب داخلي |
| `restaurant_delivery_tracking` | تتبع التوصيل |

### الولاء والتفاعل

| الجدول | الوصف |
|---|---|
| `restaurant_loyalty_accounts` | حسابات نقاط الولاء لكل عميل (رصيد، تجميد) |
| `restaurant_loyalty_transactions` | حركات النقاط: EARN/REDEEM/ADJUST مع الرصيد بعد الحركة |
| `restaurant_coupons` / `restaurant_coupon_redemptions` | الكوبونات (PERCENT/FIXED، حد أدنى، حد استخدام، فترة سريان) وسجل الاستخدام |
| `restaurant_feedback` | تقييمات العملاء: تقييم، تعليق، شكوى، رد مع ردّ حقيقي `responded_at` |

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
4. ينشئ فاتورة مبيعات حقيقية عبر `SalesService.createSale` بوسيلة دفع: CASH / CARD / BANK_TRANSFER / CHEQUE / WALLET / INSTALMENT.
5. يربط الفاتورة بالطلب (`invoice_id`) والطلب بالفاتورة (`sales_invoices.restaurant_order_id`).
6. يحدّث حالة الطاولة: `needs_cleaning = 1` وإخلاء النادل.
7. يدعم خصماً يدوياً، رسوم خدمة، ضريبة، وكوبون (`couponCode`) — مع استدعاء الكوبونات من `RestaurantEngagementService`.
8. عند النجاح: الطلب `BILLED`، والفاتورة تدخل دورة المبيعات/المحاسبة/المخزون.

### 5.4 الوصفات والتصنيع

- `RestaurantRecipeService` يدير وصفات (BOM) تربط صنف المنيو بمكونات مخزون بكميات.
- عند تنفيذ طلب، `RestaurantService.startRecipeProduction` ينشئ **أمر إنتاج** عبر `ManufacturingService`، و`completeRecipeProduction` يُكمله — أي أن الأصناف المحضّرة تُستهلك من المخزون عبر دورة التصنيع.
- صفحة الوصفات تحسب **تكلفة الوصفة والهامش** تلقائياً وتقترح أصنافاً بلا وصفة (`getItemsWithoutRecipe`).

### 5.5 التوصيل

- **داخلي:** `restaurant_delivery_zones` (مناطق برسوم) → الطلب بحالة `DELIVERY` ينشئ سجل `restaurant_delivery_orders` عبر `ensureDeliveryOrder` → تعيين سائق (`assignDriver`) → تتبع الحالات → إثبات تسليم (`proofNote`) → تسويات السائقين (`restaurant_driver_settlements`) بمبالغ مستحقة وفترات دفع.
- **خارجي:** صفحة `external-delivery` لاستيراد طلبات Talabat / HungerStation يدوياً عبر `importExternalOrder` ومزامنة حالاتها، مع ربطها بطلب داخلي `restaurantOrderId`.

### 5.6 الولاء والكوبونات والتقييمات

- **الولاء:** حساب لكل عميل، `earnForOrder` يمنح نقاطاً تلقائياً عند الفوترة (نقاط لكل وحدة عملة — `pointsPerCurrency`)، `adjustPoints` يدوي (EARN/REDEEM/ADJUST)، تجميد الحساب، وسجل معاملات كامل.
- **الكوبونات:** `validateCoupon` يتحقق من الكود والحد الأدنى والاستخدام/السريان ثم `redeemCoupon` يسجل الاستخدام عند الفوترة.
- **التقييمات:** تسجيل تقييم/تعليق/شكوى مرتبط بطلب أو فرع، مع ردود (`respondToFeedback`) ومتابعة `isComplaint`.

### 5.7 الحجوزات وقائمة الانتظار

- حجوزات بتواريخ وأوقات وعدد ضيوف وطاولات محددة ومناسبات وعربون، بحالات PENDING → CONFIRMED → SEATED أو CANCELLED / NO_SHOW.
- قائمة انتظار WAITING → NOTIFIED → SEATED / CANCELLED.
- كلتاهما مقيّدتان بالفرع والحالة والفرع (`branch_id` + status indexes).

---

## 6. الصلاحيات (Permissions)

الموديول `RESTAURANT` في `src/services/domains/auth/permissions/catalog/businessPermissions.ts` — 16 صلاحية:

| الصلاحية | الوصف |
|---|---|
| `restaurant.view` | عرض المطعم والطلبات |
| `restaurant.manage` | إدارة المطعم والطاولات |
| `restaurant.orders.create` | إنشاء طلب مطعم |
| `restaurant.orders.update` | تعديل طلب مطعم |
| `restaurant.menu.view` / `restaurant.menu.manage` | عرض / إدارة المنيو والفئات |
| `restaurant.recipes.manage` | إدارة الوصفات |
| `restaurant.kitchen.manage` | إدارة شاشة المطبخ وحالات التحضير |
| `restaurant.reservations.manage` | إدارة الحجوزات وقائمة الانتظار |
| `restaurant.delivery.manage` | إدارة التوصيل والسائقين |
| `restaurant.loyalty.manage` | إدارة نقاط الولاء |
| `restaurant.coupons.manage` | إدارة الكوبونات |
| `restaurant.feedback.manage` | إدارة تقييمات العملاء |
| `restaurant.reports.view` | عرض التقارير |
| `restaurant.reports.export` | تصدير تقارير المطعم |
| `restaurant.settings.manage` | إدارة الإعدادات |

- الأدوار الافتراضية في `roleDefaults.ts` تمنح النادل: `view` + `orders.create` + `orders.update` + `menu.view`.
- صلاحيات المسارات في `routePermissions.ts` تتحكم في الوصول لكل صفحة.
- **تعدد الفروع:** `BranchAccessService` يقيّد كل استعلام بنطاق الفروع المسموح للمستخدم (`sqlScope`).
- **التدقيق:** كل عملية حفظ/إلغاء/تحصيل تُسجَّل في سجل التدقيق مع المستخدم والقيم.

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

وفي `moduleRegistry.ts` إعدادات الموديول: `serviceChargePercent`، `defaultTaxPercent`، `defaultDeliveryFee`.

إعدادات إضافية مُدارة من نفس الصفحة: **محطات التحضير** (اسم، وجهة طابعة `printer_target`، ترتيب، تفعيل).

### 7.1 الطلب الذاتي عبر QR (Self-Ordering)

العميل يمسح QR على الطاولة ويفتح صفحة منيو على موبايله (نفس شبكة الواي فاي) ويطلب بنفسه — الطلب يصل للمطبخ مباشرة بقناة `QR`.

**المعمارية:**

- `electron/qrMenuServer.js` — سيرفر HTTP محلي في الـ main process (منفذ `restaurant.qr_port`، افتراضي 47823). يقدّم `qrMenuPage.html` (صفحة منيو self-contained) وواجهة JSON `/api/m/<token>/...` فقط — لا أي مسار آخر.
- `electron/preload.js` — يعرض `window.ceramisys.qrMenu` (`configure`/`getInfo`/`onRequest`/`respond`).
- `src/services/domains/restaurant/QrMenuBridge.ts` — يجسر طلبات الـ HTTP إلى الـ renderer عبر IPC (`qr-menu:request`/`qr-menu:response`) لأن قاعدة البيانات SQL.js تعمل في الـ renderer.
- `src/services/domains/restaurant/QrMenuService.ts` — منطق المنيو العام وتقديم الطلب؛ يعيد استخدام `RestaurantService.createOrder`/`addItemsToOrder` بعد المصادقة، فيمرّ الطلب بنفس الصلاحيات والتدقيق.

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
| المبيعات بالساعة | `salesByHour` | توزيع المبيعات على ساعات اليوم |
| أكثر الأصناف مبيعاً | `topItems` | Top N أصناف بفلترة تاريخية |
| أوقات تحضير المطبخ | `kitchenPrepTimes` | الأصناف الأبطأ تحضيراً ( lateKitchenItems في KPI) |
| المبيعات بالفروع | `salesByBranch` | مقارنة فروع |
| المرتجعات والإلغاءات | `voidAndCancellation` | إحصائيات VOID والإلغاء |
| مبيعات بالنادل | `salesByWaiter` | أداء Waiters |

---

## 10. KPIs لوحة التحكم

`RestaurantService.getDashboardKpis()` يعيد:

- `todaySales` — مبيعات اليوم
- `todayOrders` — طلبات اليوم
- `openOrders` — الطلبات المفتوحة
- `occupiedTables` / `totalTables` — إشغال الصالة
- `avgTicket` — متوسط قيمة الفاتورة
- `lateKitchenItems` — أصناف مطبخ متأخرة عن وقت التحضير الافتراضي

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
- الوثائق القديمة في `docs/details/services-*.md` قد تغطي جزءاً من هذه الخدمات ضمن ملفات مجمعة.
