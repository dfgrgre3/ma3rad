# دليل أمان مفاتيح التكاملات

## نظرة عامة

تم تعزيز حماية مفاتيح التكاملات (API Keys, Webhook Secrets) بإضافة طبقة إدارة أسرار متقدمة.

## المكونات الجديدة

### 1. SecretManager (`src/services/domains/restaurant/SecretManager.ts`)

خدمة متقدمة لإدارة الأسرار تتضمن:

- **تخزين آمن**: تُشفّر الأسرار بمفتاح قاعدة البيانات المحمي بواسطة Electron `safeStorage` ومخزن نظام التشغيل
- **قناع البيانات**: إخفاء الأسرار في الواجهة والسجلات
- **تدوير المفاتيح**: أرشفة المفاتيح القديمة عند التغيير
- **سجل التدقيق**: تتبع جميع عمليات الوصول والتغييرات
- **التحقق من القوة**: التأكد من أن المفاتيح الجديدة قوية

### 2. دوال مساعدة

- `maskSecret()`: إخفاء السر للعرض (••••••••••••)
- `maskSecretPartial()`: إظهار أول 4 وآخر 4 أحرف فقط
- `validateSecretStrength()`: التحقق من قوة المفتاح

### 3. جداول قاعدة البيانات

**`integration_secrets`**
- تخزين الأسرار المشفرة
- ربط بنوع التكامل
- تتبع التحديثات

**`integration_secrets_archive`**
- أرشفة المفاتيح القديمة عند التدوير
- الاحتفاظ بسجل التغييرات

**`secret_audit_log`**
- سجل جميع العمليات (إنشاء، تحديث، وصول، تدوير، حذف)
- تتبع المستخدم والوقت

## كيفية الاستخدام

### 1. تشغيل Migration

```bash
sqlite3 your_database.db < scripts/migration-add-secret-manager.sql
```

### 2. حفظ مفتاح جديد

```typescript
await secretManager.storeSecret({
  id: 'integration_talabat_apikey',
  type: 'DELIVERY_API_KEY',
  value: 'sk_live_xxxxxxxxxxxxxx',
  rotate: false, // تعيين true للتدوير
});
```

### 3. استرجاع مفتاح (للاستخدام فقط)

```typescript
const apiKey = await secretManager.retrieveSecret('integration_talabat_apikey');
// ملاحظة: يتم تسجيل هذا الوصول في سجل التدقيق
```

### 4. عرض مفتاح مقنعة (للواجهة)

```typescript
const masked = secretManager.getMaskedSecret('integration_talabat_apikey');
// النتيجة: "sk_l•••••••••••• (مشفر)"
```

### 5. تدوير مفتاح

```typescript
await secretManager.storeSecret({
  id: 'integration_talabat_apikey',
  type: 'DELIVERY_API_KEY',
  value: 'sk_live_yyyyyyyyyyyyyyyy',
  rotate: true, // المفتاح القديم يُؤرشف
});
```

### 6. حذف مفتاح

```typescript
secretManager.deleteSecret('integration_talabat_apikey');
```

### 7. عرض سجل التدقيق

```typescript
const auditLog = secretManager.getAuditLog('integration_talabat_apikey');
// يعيد قائمة بجميع العمليات على هذا المفتاح
```

## ترحيل الأسرار القديمة

التنسيق الجديد `safe:v1:` يستخدم واجهة التشفير الآمنة في تطبيق Electron. لا يُشتق المفتاح من
`central_device_id` ولا توجد قيمة افتراضية مثل `dev_unknown`.

تظل القيم القديمة `enc:v1:` قابلة للفك مؤقتاً لغرض الترحيل فقط.
`secretManager.migrateLegacySecrets()` يعيد تشفير القيم في `integration_secrets`
والأرشيف وإعداد `restaurant.external_integrations`. كذلك يعيد `retrieveSecret()` تشفير
السجل الذي يسترجعه، ويُؤرشف `storeSecret({ rotate: true })` القيمة السابقة بالتنسيق الآمن.
بعد الترحيل، تُحفظ القيم الجديدة بمفتاح النظام الآمن.

يجب تشغيل الترحيل في تطبيق سطح المكتب؛ إذا تعذر فك سر قديم (مثلاً لأن معرّف الجهاز السابق
غير متاح)، لا يُعاد السر فارغاً ولا يُحفظ بصيغة أضعف. أعد إدخال السر من مزوّده ثم دوّره.

## التكامل مع إعدادات المطعم

عند حفظ أو استخدام إعدادات التكامل:

1. **التحقق من القوة**: يتحقق SecretManager من قوة المفتاح
2. **التخزين المزدوج**: يُخزن في SecretManager بالإضافة إلى system_settings
3. **التشفير**: يُشفر بواسطة `secretBox` وواجهة آمنة محمية بـ `safeStorage`
4. **التدقيق**: يُسجل العملية في سجل التدقيق

## متطلبات قوة المفتاح

المفتاح يجب أن:
- يكون 16 حرف على الأقل
- يحتوي على حروف كبيرة
- يحتوي على أرقام
- يحتوي على رموز خاصة

مثال على مفتاح قوي:
```
sk_live_xK9$mP2#vL8@qR5
```

## اعتبارات الأمان

### 1. عرض المفاتيح في الواجهة

- لا تعرض المفاتيح كاملة أبدًا
- استخدم `maskSecret()` للعرض
- استخدم `maskSecretPartial()` للتحقق الجزئي

### 2. السجلات

- لا تسجل المفاتيح في السجلات
- استخدم المقنعة فقط عند الضرورة
- SecretManager يسجل الوصول تلقائيًا

### 3. النسخ الاحتياطي

- تُشفّر قاعدة البيانات والأسرار المنسوخة داخلها.
- يعتمد فك تشفير النسخ على مفتاح قاعدة البيانات المحمي بمخزن نظام التشغيل؛ لا تنقل ملفات المفاتيح
  المحمية أو مفاتيح الاسترداد إلى السجلات أو المستودع.

### 4. تدوير المفاتيح

- قم بتدوير المفاتيح بشكل دوري (مثلاً كل 90 يوم)
- عند التدوير، المفتاح القديم يُؤرشف للاستعادة
- استخدم خيار `rotate: true` عند الحفظ

## الإصلاح من المشكلة الأصلية

### المشكلة السابقة:
- مفاتيح API كانت تُخزن في JSON في `system_settings`
- تشفير موجود لكن لا يوجد سجل تدقيق
- لا يوجد تحقق من قوة المفتاح
- لا يوجد آلية تدوير

### الحل الجديد:
- تخزين منفصل في جداول متخصصة
- سجل تدقيق شامل لجميع العمليات
- التحقق من القوة قبل الحفظ
- أرشفة المفاتيح القديمة
- قناع تلقائي في الواجهة

## أمثلة الاستخدام في الكود

### في صفحة التكاملات:

```typescript
// عرض مفتاح مقنعة
<div className="text-xs text-muted">
  مفتاح API: {maskSecret(config.apiKey)}
</div>

// عند الحفظ
try {
  await restaurantSettingsService.saveIntegrations(configs);
  // SecretManager يتحقق من القوة ويسجل تلقائيًا
} catch (e) {
  if (e.message.includes('ضعيف')) {
    // عرض رسالة خطأ للمستخدم
  }
}
```

### في الموصلات:

```typescript
// استرجاع المفتاح للاستخدام في API
const config = await restaurantSettingsService.getDecryptedIntegrations();
const apiKey = config.find(c => c.id === 'talabat')?.apiKey;
// المفتاح مشفر ويفك عند الاستخدام فقط
```

## الاستعادة من الأرشيف

الأرشيف يحتفظ بالقيمة القديمة مشفرة. لا تستخرج قيمة السر مباشرةً عبر SQL؛ استخدم إجراء استعادة
مصرّحاً به داخل التطبيق، ثم دوّر السر لدى مزوّد التكامل إذا كان قد انكشف.
