# قناة الأوامر الحية (Live Command Channel)

قناة WebSocket تدفع أوامر لوحة المنصة إلى برنامج العميل **فوراً** بدل انتظار استطلاع الـ 30 ثانية.

## البنية

```
Platform Admin ──POST /api/v1/admin/full-control/commands──▶ central-server
                                                              │
                                          broadcastCommand() ─┤
                                                              ▼
                                              /api/v1/live (WebSocket)
                                                              │
                                      Electron main (platformLiveSocket.js)
                                           ├── RELAUNCH / LOCK / UNLOCK → IPC
                                           └── بقية الأوامر → renderer (platform:live-command)
                                                              │
                                      PlatformControlContext.applyCommandOnce()
                                                              │
                                      POST /client/live-controls/commands/:id/result
```

## المصادقة

- العميل يفتح `wss://<host>/api/v1/live?deviceId=<hwid>&credential=<secret>`.
- الـ credential هو نفسه المستخدم في كل قنوات الجهاز (مخزّن مشفراً في main process).
- السيرفر يتحقق من `credential_hash` بـ `timingSafeEqual` **قبل** ترقية الاتصال، ويشتق `tenant_id` من الجهاز — لا يمكن للعميل اختيار مستأجر آخر.
- أي اتصال غير صالح يُرفض بـ HTTP 401.

## السلوك

- أمر جديد → `broadcastCommand()` يرسله لكل الأجهزة المتصلة بالمستأجر المستهدف خلال milliseconds.
- الأوامر `LOCK`/`UNLOCK`/`RELOAD` تُبث لكل أجهزة المستأجر؛ الباقي يُطالب به جهاز واحد (كما في السابق).
- `RELAUNCH` و`LOCK`/`UNLOCK` تُنفّذ في الـ main process لصلاحيات سطح المكتب.
- النتيجة تُبلَّغ للخادم عبر مسار_result المعتاد، وتظهر في سجل الأوامر.

## التوافق وال暖fallback

- استطلاع `GET /client/live-controls` ما زال يعمل لكن بتواتر **5 دقائق** فقط كشبكة أمان للأجهزة غير المتصلة.
- منع التكرار: `handledCommands` في `PlatformControlContext` يضمن تنفيذ الأمر مرة واحدة حتى لو وصل عبر القناةتين.
- تعطيل القناة: اضبط `CENTRAL_LIVE_CHANNEL=0` على السيرفر أو `CERAMISYS_LIVE_CHANNEL=0` على العميل.

## مؤشر الاتصال في لوحة المنصة

- `GET /api/v1/admin/full-control/live-devices` (صلاحية `platform.devices.view`) يعيد لقطة بالأجهزة المتصلة حالياً: `hardwareId`، `tenantId`، `connectedAt`، `status`.
- صفحة `/platform/devices` تعرض شارة «مباشر» خضراء نابضة بجانب كل جهاز متصل، وبطاقة «متصل الآن» تعدّ الأجهزة القابلة لاستقبال الأوامر فوراً.
- التحديث كل 15 ثانية — لا يؤثر على أداء السيرفر (قراءة ذاكرة فقط، بلا استعلام قاعدة بيانات).

## الاختبارات

`apps/central-api/test/live-channel.test.cjs` يغطي:
- رفض credential خاطئ (401)
- استلام HELLO و COMMAND فوراً
- قائمة الأجهزة المتصلة للوحة الإدارة
- عزل الأوامر بين المستأجرين
