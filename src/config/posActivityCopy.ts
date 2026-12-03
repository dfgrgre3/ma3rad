/**
 * Point-of-sale copy that adapts to the selected business activity.
 *
 * Mirrors the activity page/path copy layers: each selectable activity (and
 * each family as a fallback) can override the wording the cashier sees —
 * invoice vs order, delivery vs shipping, service fee vs extra charges.
 * Anything not overridden falls back to POS_DEFAULT_COPY.
 */

export interface PosActivityCopy {
  /** عنوان الشاشة العلوي في نقطة البيع */
  screenTitle: string;
  /** اسم المستند الرئيسي: فاتورة / طلب */
  invoiceLabel: string;
  /** عنوان قسم تعديلات الفاتورة */
  adjustmentsTitle: string;
  /** عنوان حقل خصم الفاتورة */
  invoiceDiscountLabel: string;
  /** عنوان حقل النقل/الشحن */
  shippingLabel: string;
  /** سطر النقل داخل ملخص الإجماليات */
  shippingTotalLabel: string;
  /** عنوان حقل المصاريف الإضافية */
  extraFeesLabel: string;
  /** عنوان قسم طريقة السداد */
  paymentTitle: string;
  /** عنوان وبديل حقل الملاحظات */
  notesAriaLabel: string;
  notesPlaceholder: string;
  /** زر الاعتماد */
  checkoutLabel: string;
  checkoutBusyLabel: string;
  /** زر الحاسبة / المقايسة */
  calculatorLabel: string;
  /** عنوان سلة البيع */
  cartTitle: string;
  /** زر/عنوان الطلبات المعلقة */
  heldLabel: string;
  holdLabel: string;
  /** عميل نقدي / زبون نقدي */
  walkInLabel: string;
  /** شارة البيع المباشر بدون عميل */
  directSaleBadge: string;
  /** عنوان مودال نجاح الإصدار */
  successTitle: string;
  /** سطر رقم المستند في مودال النجاح */
  invoiceNumberLabel: string;
  /** زر إلغاء المستند في مودال النجاح */
  voidInvoiceLabel: string;
  /** عنوان نافذة شاشة عرض العميل */
  displayTitle: string;
  /** رسالة الانتظار قبل إضافة أصناف */
  displayWaiting: string;
  /** سطر المجموع الفرعي في شاشة العرض */
  displaySubtotal: string;
  /** سطر الخصم */
  displayDiscount: string;
  /** سطر الضريبة */
  displayTax: string;
  /** سطر الإجمالي */
  displayTotal: string;
  /** سطر المدفوع */
  displayPaid: string;
  /** سطر الباقي للعميل */
  displayChange: string;
  /** شريط الأدوات والوردية */
  openShiftLabel: string;
  closeShiftLabel: string;
  shortcutsLabel: string;
  cashboxesLabel: string;
  switchUserLabel: string;
  touchModeLabel: string;
  shiftOpenStatus: string;
  noShiftLabel: string;
  staffLabel: string;
  registerLabel: string;
  collectedLabel: string;
  /** البحث والأصناف */
  itemNoun: string;
  itemsNoun: string;
  searchPlaceholder: string;
  searchAriaLabel: string;
  addToCartLabel: string;
  inCartLabel: string;
  emptyResultsTitle: string;
  emptyResultsHint: string;
  statusAvailable: string;
  statusLow: string;
  statusUnavailable: string;
  /** الفلاتر */
  brandFilterLabel: string;
  brandAllLabel: string;
  gradeAllLabel: string;
  sizeAllLabel: string;
  colorAllLabel: string;
  supplierAllLabel: string;
  inStockOnlyLabel: string;
  /** سطر السلة والعميل */
  removeLineLabel: string;
  lineDiscountLabel: string;
  availableLabel: string;
  boxesNoun: string;
  discountedSaleLabel: string;
  customerFileLabel: string;
  customerSearchLabel: string;
  customerNoResults: string;
  loyaltyLabel: string;
  creditLabel: string;
  recentTransactionsLabel: string;
  /** شاشة الدفع والإجماليات */
  deliveryToggleLabel: string;
  deliveryDateLabel: string;
  repLabel: string;
  itemsTotalLabel: string;
  changeDueLabel: string;
  remainingLabel: string;
  finalTotalLabel: string;
  startSaleLabel: string;
  cartCompleteLabel: string;
  discountedStockLabel: string;
  discountedStockHint: string;
}

export const POS_DEFAULT_COPY: PosActivityCopy = {
  screenTitle: 'نقطة البيع',
  invoiceLabel: 'الفاتورة',
  adjustmentsTitle: 'تعديلات الفاتورة',
  invoiceDiscountLabel: 'خصم الفاتورة',
  shippingLabel: 'نقل / شحن',
  shippingTotalLabel: 'النقل والشحن',
  extraFeesLabel: 'مصاريف إضافية',
  paymentTitle: 'طريقة السداد',
  notesAriaLabel: 'ملاحظات الفاتورة',
  notesPlaceholder: 'ملاحظات على الفاتورة (اختياري)...',
  checkoutLabel: 'اعتماد وحفظ الفاتورة (F9)',
  checkoutBusyLabel: 'جاري الحفظ والخصم من المخزن...',
  calculatorLabel: 'مقايسة',
  cartTitle: 'سلة البيع',
  heldLabel: 'المعلّقة',
  holdLabel: 'تعليق',
  walkInLabel: 'عميل نقدي',
  directSaleBadge: 'بيع نقدي مباشر',
  successTitle: 'تم إصدار الفاتورة بنجاح',
  invoiceNumberLabel: 'رقم الفاتورة',
  voidInvoiceLabel: 'إلغاء هذه الفاتورة',
  displayTitle: 'عرض العميل',
  displayWaiting: 'في انتظار عناصر...',
  displaySubtotal: 'المجموع الفرعي',
  displayDiscount: 'خصم',
  displayTax: 'ضريبة',
  displayTotal: 'الإجمالي',
  displayPaid: 'المدفوع',
  displayChange: 'الباقي',
  openShiftLabel: 'فتح وردية',
  closeShiftLabel: 'إغلاق الوردية',
  shortcutsLabel: 'الاختصارات',
  cashboxesLabel: 'الخزينة وصناديق الكاش',
  switchUserLabel: 'تبديل المستخدم (PIN)',
  touchModeLabel: 'وضع شاشة اللمس',
  shiftOpenStatus: 'حالة الوردية: مفتوحة',
  noShiftLabel: 'لا توجد وردية مفتوحة',
  staffLabel: 'الموظف',
  registerLabel: 'الخزينة',
  collectedLabel: 'المتحصل خلال الوردية',
  itemNoun: 'صنف',
  itemsNoun: 'أصناف',
  searchPlaceholder: 'امسح الباركود أو ابحث بالاسم / SKU / رقم تسلسلي / IMEI / المقاس… (F2)',
  searchAriaLabel: 'بحث عن منتج',
  addToCartLabel: 'أضف إلى السلة',
  inCartLabel: 'في السلة',
  emptyResultsTitle: 'لا توجد أصناف مطابقة',
  emptyResultsHint: 'جرّب تغيير كلمة البحث أو مسح الفلاتر',
  statusAvailable: 'متوفر',
  statusLow: 'منخفض',
  statusUnavailable: 'غير متوفر',
  brandFilterLabel: 'فلتر الماركة',
  brandAllLabel: 'كل الماركات',
  gradeAllLabel: 'كل الأنواع والفرز',
  sizeAllLabel: 'كل المقاسات',
  colorAllLabel: 'كل الألوان',
  supplierAllLabel: 'كل الموردين',
  inStockOnlyLabel: 'المتوفر فقط',
  removeLineLabel: 'حذف من السلة',
  lineDiscountLabel: 'خصم الصنف',
  availableLabel: 'متاح',
  boxesNoun: 'كرتونة',
  discountedSaleLabel: 'بيع مخفض',
  customerFileLabel: 'ملف العميل',
  customerSearchLabel: 'بحث العميل',
  customerNoResults: 'لا توجد نتائج مطابقة — يمكنك إنشاء عميل جديد',
  loyaltyLabel: 'الولاء',
  creditLabel: 'الائتمان',
  recentTransactionsLabel: 'آخر التعاملات',
  deliveryToggleLabel: 'طلب توصيل لهذه الفاتورة',
  deliveryDateLabel: 'موعد التوصيل',
  repLabel: 'المندوب',
  itemsTotalLabel: 'إجمالي المنتجات',
  changeDueLabel: 'الباقي للعميل',
  remainingLabel: 'المتبقي (على الحساب)',
  finalTotalLabel: 'الإجمالي النهائي',
  startSaleLabel: 'ابدأ البيع',
  cartCompleteLabel: 'وإتمام البيع',
  discountedStockLabel: 'البيع المخفض',
  discountedStockHint: 'مخزون الفرز الثاني والبواقي له سعر وتكلفة منفصلان',
};

/** Fallback wording per activity family. */
export const POS_FAMILY_COPY: Record<string, Partial<PosActivityCopy>> = {
  retail: {
    shippingLabel: 'توصيل',
    shippingTotalLabel: 'التوصيل',
  },
  distribution: {
    shippingLabel: 'شحن',
    shippingTotalLabel: 'الشحن',
    extraFeesLabel: 'مصاريف شحن',
  },
  hospitality: {
    screenTitle: 'كاشير الضيافة',
    shippingLabel: 'توصيل',
    shippingTotalLabel: 'التوصيل',
    extraFeesLabel: 'رسوم خدمة',
    paymentTitle: 'طريقة الدفع',
    displayTitle: 'عرض الضيف',
    displayWaiting: 'في انتظار طلبك...',
    displayChange: 'الباقي للعميل',
  },
};

/** Per-activity overrides on top of the family wording. */
export const POS_ACTIVITY_COPY: Record<string, Partial<PosActivityCopy>> = {
  showroom: {
    screenTitle: 'كاشير المعرض',
    shippingLabel: 'توصيل / شحن',
    shippingTotalLabel: 'التوصيل والشحن',
    extraFeesLabel: 'رسوم إضافية',
  },
  ceramics: {
    shippingLabel: 'توصيل / تركيب',
    shippingTotalLabel: 'تركيب وتوصيل',
    extraFeesLabel: 'رسوم خدمة',
  },
  sanitary: {
    shippingLabel: 'توصيل',
    extraFeesLabel: 'رسوم تركيب',
  },
  furniture: {
    shippingLabel: 'توصيل / تركيب',
    shippingTotalLabel: 'تركيب وتوصيل',
    extraFeesLabel: 'رسوم تركيب',
  },
  home_appliances: {
    shippingLabel: 'توصيل',
    extraFeesLabel: 'رسوم تركيب',
  },
  automotive: {
    extraFeesLabel: 'رسوم خدمة',
  },
  building_materials: {
    shippingLabel: 'توصيل',
    extraFeesLabel: 'نقل / تركيب',
  },
  ecommerce: {
    shippingLabel: 'شحن',
    shippingTotalLabel: 'الشحن',
    extraFeesLabel: 'رسوم معالجة',
  },
  food: {
    extraFeesLabel: 'أكياس ورسوم',
  },
};

/** Overrides for the five selectable activities (win over family wording). */
POS_ACTIVITY_COPY.ceramics = {
  ...POS_ACTIVITY_COPY.ceramics,
  deliveryToggleLabel: 'توصيل / تركيب لهذه الفاتورة', deliveryDateLabel: 'موعد التوصيل أو التركيب', repLabel: 'مندوب المبيعات',
  itemsTotalLabel: 'إجمالي البنود', startSaleLabel: 'ابدأ المقايسة', cartCompleteLabel: 'وإصدار الفاتورة',
  discountedStockLabel: 'بيع الفرز الثاني والبواقي',
  removeLineLabel: 'حذف من المقايسة', discountedSaleLabel: 'بيع تصفية', customerFileLabel: 'ملف العميل / المقاول',
  recentTransactionsLabel: 'آخر المقايسات والفواتير',
  searchPlaceholder: 'امسح الباركود أو ابحث بالاسم / الكود / المقاس / الدرجة… (F2)',
  itemNoun: 'بلاط', itemsNoun: 'أصناف سيراميك',
  addToCartLabel: 'أضف للمقايسة والسلة',
  gradeAllLabel: 'كل الدرجات (فرز)', sizeAllLabel: 'كل المقاسات', brandAllLabel: 'كل المصانع / الماركات',
  closeShiftLabel: 'إغلاق وردية المعرض', openShiftLabel: 'فتح وردية المعرض',
  emptyResultsHint: 'جرّب تغيير المقاس أو الدرجة أو مسح الفلاتر',
};
POS_ACTIVITY_COPY.showroom = {
  ...POS_ACTIVITY_COPY.showroom,
  deliveryToggleLabel: 'توصيل وتركيب للعميل', deliveryDateLabel: 'موعد التسليم', repLabel: 'مسؤول المبيعات',
  itemsTotalLabel: 'إجمالي القطع', startSaleLabel: 'ابدأ البيع', discountedStockLabel: 'عروض المعرض والتصفية',
  discountedStockHint: 'قطع العرض والتصفية لها سعر وتكلفة منفصلان',
  removeLineLabel: 'حذف من العرض', customerFileLabel: 'ملف العميل', discountedSaleLabel: 'سعر عرض خاص',
  recentTransactionsLabel: 'آخر الزيارات والمشتريات',
  searchPlaceholder: 'ابحث بالاسم / الكود / الموديل / اللون… (F2)',
  itemNoun: 'قطعة', itemsNoun: 'قطع',
  addToCartLabel: 'أضف للعرض والسلة',
  staffLabel: 'مسؤول المبيعات', registerLabel: 'خزينة المعرض',
  closeShiftLabel: 'إغلاق وردية المعرض', openShiftLabel: 'فتح وردية المعرض',
  emptyResultsHint: 'جرّب تغيير الموديل أو اللون أو مسح الفلاتر',
  brandAllLabel: 'كل الماركات',
};
POS_ACTIVITY_COPY.manufacturing = {
  ...POS_ACTIVITY_COPY.manufacturing,
  deliveryToggleLabel: 'شحن هذا الطلب للعميل', deliveryDateLabel: 'موعد الشحن', repLabel: 'مندوب التوريد',
  itemsTotalLabel: 'إجمالي المنتجات', changeDueLabel: 'الباقي للعميل / التاجر', remainingLabel: 'المتبقي على حساب العميل',
  finalTotalLabel: 'إجمالي الطلب', startSaleLabel: 'ابدأ الطلب', cartCompleteLabel: 'واعتماد الطلب',
  removeLineLabel: 'حذف من الطلب', lineDiscountLabel: 'خصم الكمية', boxesNoun: 'عبوة', discountedSaleLabel: 'سعر تعاقدي',
  customerFileLabel: 'ملف العميل / التاجر', customerSearchLabel: 'بحث العميل أو الموزع', customerNoResults: 'لا يوجد عميل مطابق — يمكنك إضافة عميل جديد',
  creditLabel: 'حد الائتمان', recentTransactionsLabel: 'آخر أوامر التوريد',
  screenTitle: 'نقطة بيع المصنع',
  searchPlaceholder: 'ابحث بكود المنتج / الاسم / رقم التشغيلة… (F2)',
  itemNoun: 'منتج', itemsNoun: 'منتجات',
  addToCartLabel: 'أضف للطلب',
  inCartLabel: 'في الطلب',
  staffLabel: 'مسؤول المبيعات', registerLabel: 'خزينة المصنع',
  closeShiftLabel: 'إغلاق وردية المبيعات', openShiftLabel: 'فتح وردية المبيعات',
  statusAvailable: 'جاهز للتسليم', statusLow: 'مخزون منخفض', statusUnavailable: 'غير متوفر بالمخزن',
  emptyResultsTitle: 'لا توجد منتجات مطابقة',
  emptyResultsHint: 'جرّب تغيير كلمة البحث أو مسح الفلاتر',
  brandAllLabel: 'كل خطوط الإنتاج', supplierAllLabel: 'كل الموردين',
};
POS_ACTIVITY_COPY.restaurant = {
  ...POS_ACTIVITY_COPY.restaurant,
  deliveryToggleLabel: 'طلب دليفري', deliveryDateLabel: 'موعد التسليم', repLabel: 'الويتر / المسؤول',
  itemsTotalLabel: 'إجمالي الأصناف', changeDueLabel: 'الباقي للضيف', remainingLabel: 'المتبقي على الحساب',
  finalTotalLabel: 'إجمالي الحساب', startSaleLabel: 'ابدأ الطلب', cartCompleteLabel: 'وإرسال الطلب',
  removeLineLabel: 'حذف من الطلب', lineDiscountLabel: 'خصم الصنف', boxesNoun: 'وجبة', availableLabel: 'متاح بالمطبخ', discountedSaleLabel: 'عرض خاص',
  customerFileLabel: 'ملف الضيف', customerSearchLabel: 'بحث عن ضيف', customerNoResults: 'لا يوجد ضيف مطابق — يمكنك تسجيل ضيف جديد',
  loyaltyLabel: 'نقاط الضيف', recentTransactionsLabel: 'آخر الطلبات',
  searchPlaceholder: 'ابحث عن صنف في المنيو بالاسم أو الكود… (F2)',
  itemNoun: 'صنف', itemsNoun: 'أصناف المنيو',
  addToCartLabel: 'أضف للطلب',
  inCartLabel: 'في الطلب',
  staffLabel: 'الكاشير', registerLabel: 'درج الكاشير',
  openShiftLabel: 'فتح وردية الكاشير', closeShiftLabel: 'إغلاق وردية الكاشير',
  shiftOpenStatus: 'حالة الوردية: الكاشير يعمل',
  noShiftLabel: 'لا توجد وردية كاشير مفتوحة',
  collectedLabel: 'مبيعات الوردية',
  cashboxesLabel: 'درج الكاشير والصناديق',
  statusAvailable: 'متاح', statusLow: 'كمية محدودة', statusUnavailable: 'نفد من المنيو',
  emptyResultsTitle: 'لا توجد أصناف في المنيو بهذا الاسم',
  emptyResultsHint: 'جرّب كلمة بحث أخرى أو اختر قسماً آخر من المنيو',
  brandAllLabel: 'كل الأقسام', inStockOnlyLabel: 'المتاح فقط',
};
