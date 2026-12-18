# Sync API (`apps/sync-api`)

خدمة مزامنة مستقلة (serverless relay) تحفظ سجل الأحداث (event log) في PostgreSQL وتخدم
دفع/سحب الأحداث للأجهزة المكتبية عبر توكنات Bearer محدودة النطاق.

> **الفرق عن Central API:** المزامنة الأساسية للمستأجرين موجودة في `apps/central-api`
> (`/api/v1/tenant/v1/sync/*`) مع مفاتيح API وscopes. هذه الخدمة هي مرحّل منفصل اختياري
> يعمل على Vercel بقاعدة بياناته الخاصة، ولها إعداد نشر مستقل (`vercel.json` هنا) بدل
> إدراجها في إعداد Vercel الجذري الخاص بتطبيق سطح المكتب.

## المسارات

| المسار | الطريقة | الصلاحية | الوظيفة |
|---|---|---|---|
| `/health`, `/sync/health` | GET | عام | فحص اتصال قاعدة البيانات فعليًا (`SELECT 1`) — يعيد 503 عند تعذّر الاتصال |
| `/sync/push` | POST | `push` | يدفع `{ events: SyncEvent[] }` بشكل idempotent |
| `/sync/pull` | GET | `pull` | `?cursor&limit&entityType&excludeDeviceId` — سحب مرتّب بالـ cursor |
| `/sync/events` | GET | `pull` | مرادف لـ `/sync/pull` |

شكل حدث الزرع:
```json
{ "eventId": "evt-1", "entityType": "sales_invoice", "entityId": "inv-1",
  "operationType": "CREATE", "entityVersion": 1, "schemaVersion": 1,
  "branchId": "br-1", "deviceId": "dev-1", "dataScope": "BRANCH",
  "payload": { "total": 10 }, "createdAt": "2026-01-01T00:00:00.000Z" }
```

استجابة الدفع: `{ ok, accepted, duplicates, failed, cursor }`. إعادة إرسال نفس الحدث
تُحسب `duplicate`، وإعادة استخدام `eventId` بمحتوى مختلف تُرفض في `failed`.

## الصلاحيات وعزل المستأجر

- `SYNC_API_TOKENS` بالتنسيق `token:tenantId:push,pull;token2:tenantId2:pull`.
- يُخزَّن هاش التوكن فقط في الذاكرة، وكل طلب يُقيَّد بـ `tenantId` الخاص بالتوكن.
- `push` يحتاج نطاق `push`، و`pull` يحتاج نطاق `pull`؛ وإلا 403.
- الهيدر: `Authorization: Bearer <token>`.

## متغيرات البيئة

| المتغير | إلزامي | الافتراضي |
|---|---|---|
| `DATABASE_URL` | نعم | — |
| `SYNC_API_TOKENS` | نعم | — |
| `SYNC_MAX_BATCH` | لا | `500` |
| `SYNC_MAX_PAYLOAD_BYTES` | لا | `204800` |
| `PGSSL` | لا | `0` |

تُتحقق القيم عبر `syncApiEnvSchema` في `@ceramisys/config` (انظر `lib/config.js`).

## النشر

المشروع مستقل: انشره من جذر `apps/sync-api` باستخدام `vercel.json` الموجود هنا
(`@vercel/node` + إعادة توجيه كل المسارات إلى `vercel.js`)، مع ضبط متغيرات البيئة أعلاه.

## الاختبارات

```bash
npm test --workspace=ma3rad-sync-server
# أو
npx nx run sync-api:test
```

الاختبارات تُشغّل المعالج الحقيقي على PostgreSQL وهمي (`pg-mem`) وتغطي: المصادقة،
النطاقات، عزل المستأجر، idempotency، تعارض المعرّفات، الترقيم بالفهرس، الحدود والحجم.
