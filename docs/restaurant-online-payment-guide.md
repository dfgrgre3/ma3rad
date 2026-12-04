# دليل الدفع الإلكتروني للمطاعم

## نظرة عامة

تم استكمال نظام الدفع الإلكتروني عبر QR ليكون تحصيلًا إلكترونيًا حقيقيًا بدلاً من مجرد طلب فاتورة للكاشير.

## المكونات الجديدة

### 1. طبقة موصلات بوابات الدفع (`src/services/domains/restaurant/payment/`)

#### `PaymentGatewayAdapter.ts`
- واجهة موحدة لجميع بوابات الدفع
- `PaymentGatewayAdapter`: واجهة موصل بوابة الدفع
- `BasePaymentGatewayAdapter`: تنفيذ أساسي مع منطق مشترك
- دوال مساعدة للمصادقة وتحويل العملات

#### `PaymobAdapter.ts`
- موصل لبوابة Paymob (مصر والمنطقة)
- ينفذ دورة إنشاء Payment Intent
- يحصل على payment key و iframe URL
- يتحقق من حالة الدفع

#### `StcPayAdapter.ts`
- موصل لبوابة STC Pay (السعودية)
- ينفذ دورة إنشاء الدفع والتحقق

#### `PaymentGatewayRegistry.ts`
- سجل الموصلات المتاحة
- دوال عامة: `createPaymentIntent()`, `verifyPayment()`, `handlePaymentWebhook()`
- يدير تسجيل الموصلات واسترجاعها

### 2. خدمة المعاملات (`PaymentTransactionService.ts`)

- يضمن جميع معاملات الدفع في قاعدة البيانات
- يربط المعاملات بالطلبات
- يتحقق من حالة الدفع ويحدث حالة الطلب
- يوفر استعلامات للمعاملات

### 3. تحديث QrMenuService

- `requestOnlinePayment()` الآن:
  - ينشئ Payment Intent حقيقي عبر بوابة الدفع
  - يسجل المعاملة في قاعدة البيانات
  - يعيد payment URL للعميل
  - لديه fallback لطلب الفاتورة إذا فشلت البوابة

### 4. جدول قاعدة البيانات

`restaurant_payment_transactions`:
- `id`: معرف المعاملة
- `order_id`: ربط بالطلب
- `gateway_id`: البوابة المستخدمة
- `gateway_reference`: مرجع البوابة
- `amount`: المبلغ (أصغر وحدة عملة)
- `status`: حالة المعاملة
- `payment_url`: رابط الدفع للعميل
- `transaction_id`: معرف المعاملة من البوابة
- `verified_at`: وقت التحقق

## كيفية الاستخدام

### 1. تشغيل Migration

```bash
sqlite3 your_database.db < scripts/migration-add-payment-transactions.sql
```

### 2. إعداد البوابة في إعدادات التكاملات

اذهب إلى صفحة "التكاملات الخارجية" وأضف:
- معرف المتجر (Merchant ID)
- مفتاح API (API Key)
- تفعيل البوابة

### 3. طلب الدفع من QR

العميل يضغط "دفع إلكتروني" في تطبيق QR:
```typescript
const result = await qrMenuService.requestOnlinePayment(
  tableToken,
  orderNumber,
  'PAYMOB' // أو 'STC_PAY'
);

// result.paymentUrl يحتوي على رابط الدفع
// العميل يُوجه إلى هذا الرابط لإتمام الدفع
```

### 4. التحقق من الدفع

يمكن التحقق يدويًا:
```typescript
const result = await paymentTransactionService.verifyTransaction(transactionId);
if (result.success) {
  // الدفع ناجح - الطلب محدث تلقائيًا
}
```

أو عبر Webhook (إذا كانت البوابة تدعم):
```typescript
const result = await handlePaymentWebhook('paymob', webhookPayload, headers);
```

## مواصفات البوابات المطلوبة

### Paymob
- **API Docs**: https://docs.paymob.com/
- **مطلوب**: API Key, Integration ID
- **العملات**: EGP, SAR, AED, USD
- **ملاحظات**: موصل PaymobAdapter حاليًا قالب - يجب تحديثه بالمواصفات الفعلية

### STC Pay
- **API Docs**: https://developer.stc.pay/
- **مطلوب**: API Key, Merchant ID
- **العملات**: SAR
- **ملاحظات**: موصل StcPayAdapter حاليًا قالب - يجب تحديثه بالمواصفات الفعلية

## إضافة بوابة جديدة

1. أنشئ فئة جديدة ترث من `BasePaymentGatewayAdapter`
2. نفذ `createPaymentIntent()` و `verifyPayment()`
3. سجلها في `PaymentGatewayRegistry.ts`
4. أضفها إلى فهرس `payment/index.ts`

مثال:
```typescript
export class NewGatewayAdapter extends BasePaymentGatewayAdapter {
  readonly gatewayId = 'newgateway';
  readonly gatewayName = 'New Gateway';

  async createPaymentIntent(...) { /* implementation */ }
  async verifyPayment(...) { /* implementation */ }
}

// في PaymentGatewayRegistry.ts
registerPaymentGateway(new NewGatewayAdapter());
```

## الأمان

- مفاتيح API مشفرة في `system_settings` (من خلال RestaurantSettingsService)
- لم تُعرض المفاتيح كاملة في الواجهة
- يمكن تدوير المفاتيح دون إعادة تشغيل

## المراجعة والاختبار

قبل الاستخدام في الإنتاج:
1. اختبار مع وضع sandbox/testing للبوابة
2. التحقق من تدفق Webhook
3. اختبار سيناريوهات الفشل
4. التأكد من معالجة الحالات edge (timeouts, double payment)
5. مراجعة شفرات العملة
