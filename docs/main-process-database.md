# قاعدة البيانات في العملية الرئيسية (Main-Process Database)

هجرة قاعدة البيانات الحية خارج Electron Renderer: كانت sql.js تعيش كاملةً في ذاكرة
الـ Renderer (WASM heap) وتنفّذ كل عبارة على خيط الواجهة، مع نسخة ثانية مكرّرة في
Web Worker — ما يجعل الـ Host ممتازاً لفروع صغيرة/متوسطة (1–5 أجهزة عبر
`lanHostServer.js` التسلسلي بحدّ طابور 200) وأقل ملاءمة للفروع الضخمة عالية الضغط.

## ما تغيّر (هذه المرحلة)

| المكوّن | قبل | بعد |
|---|---|---|
| مكان القاعدة الحية | ذاكرة Renderer ‏(sql.js) ‏+ نسخة Worker | ذاكرة **Main Process** ‏(`node:sqlite` المدمج في Electron 45) |
| تنفيذ العبارات | خيط واجهة الـ Renderer (+ Worker للقراءات) | ‏Main Process؛ الـ Renderer يحجب أثناء الاستدعاء المتزامن كما كان |
| القراءات/التصدير غير المتزامنة | Web Worker replica (نسخة ثانية كاملة) | IPC مباشر إلى المحرك الرئيسي — لا Worker ولا نسخة ثانية |
| صيغة القرص | لقطة SQLite مشفّرة (AES-GCM) + journal تراكمي | **بدون تغيير**: `serialize()`/`deserialize()` ينتجان ويستهلكان نفس بايتات SQLite القياسية |
| sql.js في الـ Renderer | المحرك الحاكم | **لا يُحمّل أصلاً** في وضع الـ Main (لا WASM في ذاكرة الـ Renderer)؛ يبقى للمتصفح/الاختبارات فقط. القواعد المؤقتة (تحقق الاستيراد، تعقيم نسخ LAN، أرشيف الاحتفاظ، فحص النسخ) تعمل على **اتصالات scratch داخل المحرك الرئيسي** (`scratchOpen` + `target`) |

الملفات:

- `electron/mainDatabase.js` — المحرك: ‏`DatabaseSync(':memory:')` ‏+ pragmas، مقسّم
  عبارات واعٍ بالاقتباس/التعليقات/أجسام الـ triggers، محاكاة prepared statements
  (`stmtPrepare/Bind/Next/Run/Free`)، توافق DQS مع دلالات sql.js القديمة،
  `enableDefensive(false)` لتوافق `PRAGMA writable_schema` (migration 133)،
  وتسجيل IPC ‏(`dbMain:call` async و `dbMain:sync` ‏sendSync) مع تحقق المُرسل.
- `electron/preload.js` — واجهة `window.ceramisys.dbMain`.
- `electron/main.js` — تسجيل المحرك مع `loadPersistedBytes` الذي يفك تشفير
  `DB_FILE` داخل الـ Main نفسه، فلا تعبر بايتات القاعدة النصّية إلى الـ Renderer عند الإقلاع.
- `src/database/mainDbFacade.ts` — الـ facade بنفس شكل sql.js
  ‏(`run/exec/prepare/bind/step/getAsObject/run/free/export/getRowsModified`)
  فوق IPC، ومسار `queryAll` السريع لرحلة واحدة.
- `initialization.ts` / `binaryIO.ts` / `databaseAsyncService.ts` / `queries.ts` —
  فروع اختيار الـ backend: الجلب من الملف داخل الـ Main، فتح الـ facade،
  إعادة فتح المحرك عند الاستيراد، وتوجيه الخدمة غير المتزامنة إلى المحرك.

## التشغيل والإيقاف

- الافتراضي في Electron: المحرك الرئيسي مفعّل عند توفر `dbMain` في الـ preload.
- **مفتاح إيقاف فوري** (بدون إعادة تثبيت): `localStorage.setItem('ceramisys:db-backend', 'sqljs')`
  ثم إعادة تشغيل التطبيق → عودة كاملة إلى مسار Renderer sql.js ‏+ Worker السابق.
- إن غاب `node:sqlite` عن بيئة التشغيل (Electron أقدم)، يردّ المحرك بـ
  `MAIN_DB_UNAVAILABLE` ويعود الإقلاع تلقائياً إلى sql.js في نفس الجلسة.
- فحص الحالة برمجياً: `DatabaseManager.getInstance().getDatabaseBackend()`
  يعيد `'main-process'` أو `'renderer-sqljs'`؛ وسطر `[database] backend=main-process`
  في سجل الإقلاع.

## حدود صريحة ومقايضات

1. **الكتابة تبقى تسلسلية عمداً**: ترقيم المستندات وفحص المخزون يتطلبان ذرّية؛
   طابور `lanHostServer.js` (حد 200، lane أولوية للقراءات، `queueStats` معروضة في
   إعدادات تعدد الأجهزة) لم يتغير. ما تغيّر هو *مكان* التنفيذ: لم تعد أوامر الشبكة
   تنافس رسم الواجهة على خيط الـ Renderer، وتحررت ذاكرة الـ Renderer من القاعدة.
2. **`sendSync` يحجب الـ Renderer** أثناء كل عبارة متزامنة (كما كان مع sql.js
   محلياً) ويحجب حلقة أحداث الـ Main لمدّة تنفيذ العبارة نفسها (عادةً مللي ثوانٍ).
   إزالة الحجب نهائياً تتطلب تحويل طبقة الخدمات المتزامنة (`db.query/run` في مئات
   المواضع) إلى async — مرحلة تالية كبيرة، وليست شرطاً لخروج البيانات من الـ Renderer.
3. **لا ملف SQLite نصّي على القرص**: المحرك `:memory:` مع `serialize/deserialize`،
   والتشفير عند السكون محفوظ كما هو (لقطة مشفّرة + journal مشفّر). المقايضة:
   عند انهيار الـ Main Process تُفقد الحالة غير المحفوظة بعد آخر لقطة/journal —
   نفس نموذج المتانة الحالي تماماً.
4. **تكلفة إقلاع أولى أعلى**: تطبيق الـ 462 migration على قاعدة جديدة يستغرق ~45 ثانية
   عبر IPC مقابل ~13 ثانية مع sql.js محلياً (رحلة ذهاب/عودة لكل عبارة تقريباً).
   الإقلاع المعتاد (قاعدة موجودة، مسار الـ migrations السريع) ~250ms دون تأثر يُذكر.
5. **عدّاد العبارات (`seq`) صار مرجعاً واحداً في المحرك**: المحرك يرقّم كل عملية
   معدِّلة (`run/exec/stmtRun/runMany`) — بما فيها الفاشلة (لأن `exec` قد يطبّق
   جزئياً) — ويُعيد الرقم للـ facade الذي يتبنّاه في `mutationSync`. لذا تيار
   الدلتا للـ LAN وحاجز اللقطة يشتركان في نفس السلطة. `db.snapshot` يُبنى الآن
   **داخل الـ Main** عبر `exportReplica` (تصدير + تعقيم على نسخة scratch في تنفيذ
   متزامن واحد، فالـ `seq` يطابق البايتات دائماً)، ويُعقَّم بفشل مغلق عند أي خطأ
   غير «جدول/عمود مفقود». يبقى الطلب يمرّ بطابور الـ LAN التسلسلي، لكن دون أي
   رحلة إلى الـ Renderer. `open` (استيراد/استعادة) يحافظ على العدّاد ويعيده
   للـ facade الجديد، فلا يتراجع أبداً. `ping` أيضاً يُجاب مباشرة من الـ Main
   (`directEngine` في `lanHostServer.js`) دون خانة في الطابور. عند تفعيل مفتاح
   الإيقاف (sql.js) يظل المحرك مغلقاً فتعود اللقطة لمسار الـ Renderer تلقائياً.

## التحقق

- `test/main-database-engine.test.cjs` — تقسيم العبارات (triggers/CASE/تعليقات)،
  BLOB/boolean params، ‏rollback، توافق بايتات التصدير مع sql.js، `runMany`،
  ترقيم `seq` و`exportReplica` (تعقيم + فشل مغلق + ثبات `seq`)، الـ scratch، IPC والـ sender guard.
- `test/main-db-facade.test.ts` — عقد الـ facade بنفس شكل sql.js فوق المحرك الحقيقي،
  بما فيه `getLastStatementSeq` و`statementSeq` على أخطاء `exec`.
- `test/main-db-integration.test.ts` — إقلاع `DatabaseManager` كاملاً على الـ backend
  الرئيسي: تطبيق كل الـ migrations بنجاح + كتابة/قراءة + `queryAsync/runAsync/execAsync`
  و`execRawAsync` دون `sendSync` + تطابق `seq` بعد الاستيراد + بقاء القراءات بلا
  استهلاك `seq` + ‏export/import مع بقاء الـ backend.
- `test/electron-lan-host.test.cjs` — `ping` ولقطة `db.snapshot` المباشرتين من الـ Main
  (مع نسخة معقّمة و`seq` المحرك) والرجوع لمسار الـ Renderer عند إغلاق المحرك.
- اختبارات القدم (journal/durability/LAN/handlers) تبقى خضراء على مسار sql.js.

## المراحل — الحالة

1. ~~تحويل `exportReplicaSnapshotBytes` والتحقق عند الاستيراد إلى عمليات scratch داخل
   المحرك الرئيسي~~ **اكتمل**: كل الـ scratch في الـ Main، وsql.js لا يُحمّل في الـ Renderer أصلاً بوضع الـ Main. أُضيف `runMany` (عبارات مجمّعة في رحلة واحدة) لأرشيف الاحتفاظ.
2. ~~توجيه قراءات LAN الخفيفة إلى المحرك الرئيسي مباشرة~~ **اكتمل**: `ping` و`db.snapshot`
   مباشران من الـ Main، وبقية قراءات `restaurantRead.*` تنفّذ SQL في المحرك الرئيسي
   عبر الـ facade. توحيد عدّاد العبارات في المحرك اكتمل (الحدّ 5).
3. **المتبقي**: تحويل طبقة الخدمات المتزامنة (`db.query/run/exec` وcallbacks الـ
   transactions في مئات المواضع) إلى الواجهة غير المتزامنة لإزالة `sendSync`
   نهائياً. اكتمل المسار والبنية: `queryAsync/runAsync/execAsync` صارت مساراً غير
   متزامن حقيقياً عبر `dbMain:call` (بنفس كتابة journal/dirty/LAN)، وأُضيف
   `execRawAsync`/`querySets` للقراءات الخام (نتائج بشكل sql.js دون احتساب `seq`
   ودون تمرير طفرة)، مع حارس داخلي يعيد التنفيذ المتزامن إذا كانت معاملة مفتوحة
   حتى لا يكسر الطابور ذرّية `BEGIN/COMMIT`. حُوّلت حتى الآن: لوحة المعلومات
   التنفيذية (16 استعلاماً ثقيلاً)، التحقق من كلمة المرور، `loginAsync`، دخول الدعم،
   عرض رموز الدخول وتغيير كلمة المرور ومفتاح الأمان، دخول موظفي المنصة، إغلاق
   الورديات المجدولة، تنظيف النسخ الاحتياطية، `performanceMonitor`، استرجاع
   الأسرار، فحص الإشعارات المركزية، وقراءة مهمة التجهيز، ثم دفعة ثانية شملت:
   تحديث/تحويل الورديات البديلة، تحويل بلاغ عطل CMMS إلى أمر عمل، تحويل التسليم
   إلى فاتورة، تحويل طلب الشراء إلى أمر، تحديث حالة التوصيل، إنشاء دفعة تحضير،
   اعتماد الهالك، وعود التسليم (حفظ/تحرير حجز)، تسجيل دفعات التقويم المالي،
   بدء تحضير وصفة المطبخ، أوامر MRP والإنتاج والتشغيل الخارجي، وتسجيل دخول/خروج
   رموز الدخول. ودفعة ثالثة شملت: قراءات التحقق قبل المعاملات في
   `CashierService` (فتح/إغلاق وردية، حركة نقدية، مصروفات — مع توحيد استعلام
   حد المصروف اليومي بدل تكراره) وتحويل `recordCashCount` إلى كتابة durable،
   وقراءات `createPurchase` المسبقة الثلاث في `PurchaseService` وقراءات
   `recordPayment`/`deletePurchase` المسبقة عبر التوأم `readPurchaseByIdAsync`،
   وقراءة فاتورة `exchangeSale` المسبقة عبر `fetchInvoiceByIdAsync`، وتحويل
   `recordReservationDepositMovement` وسلسلة عربون الحجز في `RestaurantService`
   (`postDepositEntry`/`syncDepositReceipt`/`saveReservation`/
   `updateReservationStatus`/`refundReservationDeposit`) إلى كتابات durable،
   وقراءات الدفع المسبقة في `CustomerService`/`SupplierService` عبر توأمين
   خاصين جديدين (`findCustomerByIdAsync`/`readSupplierAsync` — التوائم العامة
   تضيف فحص صلاحية عرض لا تطلبه مسارات الكتابة الداخلية)، وقراءات
   `billOrderCore` المسبقة في `RestaurantService` عبر توأم داخلي جديد
   (`getOrderInternalAsync` + `getOrderItemsAsync` بتعيين مشترك مستخرج
   `mapOrderItemRows`)، ودفعة ولاء/هدايا المطاعم: `validateCoupon` و
   `redeemPointsForOrder`/`refundRedemption`/`restorePointsForOrder`/
   `redeemCoupon` في `RestaurantEngagementService` (قراءات `queryAsync` +
   كتابات durable) وسطح الكتابة الكامل في `RestaurantGiftCardService`
   (`issue`/`assertRedeemable`/`redeemReserved`/`redeem`/`linkInvoice`/
   `releaseRedeem`/`cancel`/`setFrozen`) مع توأم `getByCodeAsync`، وكل
   الاستدعاءات داخل `billOrderCore` ومسارات التعويض في `catch` الخاص بها
   أصبحت منتظَرة، ثم بقية كتابات الولاء (`adjustPoints`/`earnForOrder`/
   `redeemReward`/`expireInactivePoints`/`setLoyaltyFrozen`/`saveCoupon`/
   `deleteCoupon` + `awardLoyaltyPoints` بعد الفوترة) فأصبحت الخدمتان بلا أي
   معاملة متزامنة متبقية. يتبقى تحويل بقية الخدمات
   منطقةً منطقة (خاصة قراءات التحقق قبل المعاملات المالية) مع بقاء الـ facade
   المتزامن احتياطياً. أما WAL على
   ملف: **قرار بعدم الاعتماد** — ملف SQLite صريح على القرص يكسر ضمان التشفير عند
   السكون، و`node:sqlite` لا يوفّر SQLCipher؛ نموذج اللقطة المشفّرة + journal يبقى
   هو الأساس، ولا يُعاد النظر إلا بتوفر محرك بتشفير أصلي.
