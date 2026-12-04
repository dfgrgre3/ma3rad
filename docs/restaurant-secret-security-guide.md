# دليل أمان مفاتيح التكاملات

## نظرة عامة

تم تعزيز حماية مفاتيح التكاملات (API Keys, Webhook Secrets) بإضافة طبقة إدارة أسرار متقدمة.

## المكونات الجديدة

### 1. SecretManager (`src/services/domains/restaurant/SecretManager.ts`)

خدمة متقدمة لإدارة الأسرار تتضمن:

- **تخزين آمن**: تشفير AES-256-GCM مع مفتاح مرتبط بالجهاز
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

## التكامل مع RestaurantSettingsService

عند حفظ إعدادات التكامل:

1. **التحقق من القوة**: يتحقق SecretManager من قوة المفتاح
2. **التخزين المزدوج**: يُخزن في SecretManager بالإضافة إلى system_settings
3. **التشفير**: يُشفر بواسطة secretBox قبل التخزين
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

- قاعدة البيانات المشفرة تحتوي مفاتيح مشفرة
- عند النسخ إلى جهاز آخر، لن يمكن فك التشفير
- المفتاح مرتبط بهوية الجهاز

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

إذا تم تدوير مفتاح بالخطأ، يمكن استعادته من الأرشيف:

```sql
SELECT value, rotated_at, rotated_by
FROM integration_secrets_archive
WHERE secret_id = 'integration_talabat_apikey'
ORDER BY rotated_at DESC
LIMIT 1;
```

ثم فك التشفير واستخدامه.
