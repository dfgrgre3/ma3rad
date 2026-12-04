/**
 * Sales & orders copy that adapts to the selected business activity.
 *
 * Covers the non-POS sales surfaces (invoices list, orders, quotations,
 * returns). Resolution order per section:
 *   activity override → family fallback → SALES_DEFAULT_COPY.
 * Wording only — the underlying pages, permissions and data stay identical.
 */

export interface SalesCommonCopy {
  customerSingular: string;
  customerPlural: string;
  invoiceNoun: string;
  orderNoun: string;
  quotationNoun: string;
  returnNoun: string;
  warehouseNoun: string;
  itemsNoun: string;
  lineNoun: string;
  phoneLabel: string;
  dateLabel: string;
  totalLabel: string;
  statusLabel: string;
  actionsLabel: string;
  reasonLabel: string;
  printLabel: string;
  detailsLabel: string;
  refreshTitle: string;
  cancelLabel: string;
  saveLabel: string;
}

export interface SalesInvoicesCopy {
  pageTitle: string;
  pageDescription: string;
  statCount: string;
  statTotal: string;
  statCollected: string;
  statRemaining: string;
  statReturns: string;
  statProfit: string;
  searchPlaceholder: string;
  searchAria: string;
  dateFromAria: string;
  dateToAria: string;
  paymentFilterAria: string;
  statusFilterAria: string;
  customerFilterAria: string;
  warehouseFilterAria: string;
  paymentFilterAll: string;
  paymentPaid: string;
  paymentPartial: string;
  paymentUnpaid: string;
  statusCompletedOnly: string;
  statusVoidOnly: string;
  statusAll: string;
  allCustomers: string;
  allWarehouses: string;
  presetsLabel: string;
  presetToday: string;
  presetYesterday: string;
  presetWeek: string;
  presetMonth: string;
  clearDates: string;
  clearFilters: string;
  colNumber: string;
  colCustomer: string;
  colWarehouse: string;
  colDate: string;
  colItems: string;
  colTotal: string;
  colPaid: string;
  colRemaining: string;
  colStatus: string;
  colActions: string;
  badgePaid: string;
  badgePartial: string;
  badgeUnpaid: string;
  badgeCompleted: string;
  badgeVoid: string;
  returnedTagTemplate: string;
  emptyTitle: string;
  actionPreview: string;
  actionDetails: string;
  actionPrintA4: string;
  actionPrintReceipt: string;
  actionCollect: string;
  actionReturn: string;
  exportTitle: string;
  exportSubtitleTemplate: string;
  exportPreviewTitle: string;
  exportColNumber: string;
  exportColDate: string;
  exportColCustomer: string;
  exportColPhone: string;
  exportColWarehouse: string;
  exportColShipping: string;
  exportColExtraFees: string;
  exportColTotal: string;
  exportColPaid: string;
  exportColRemaining: string;
  exportColStatus: string;
  exportColReturned: string;
  exportColProfit: string;
  exportColInvoiceStatus: string;
}

export interface SalesOrdersCopy {
  statTotal: string;
  statValue: string;
  statPending: string;
  statProcessing: string;
  statCompleted: string;
  statCompletedValue: string;
  searchPlaceholder: string;
  statusAll: string;
  colNumber: string;
  colCustomer: string;
  colWarehouse: string;
  colDate: string;
  colExpected: string;
  colItems: string;
  colDelivery: string;
  deliveryProgress: string;
  colTotal: string;
  colStatus: string;
  deliveryTag: string;
  billingTag: string;
  financialTag: string;
  colInvoice: string;
  colFields: string;
  colActions: string;
  deliveryFull: string;
  deliveryPartial: string;
  deliveryNone: string;
  billingInvoiced: string;
  billingNot: string;
  financialPaid: string;
  financialPartial: string;
  financialUnpaid: string;
  emptyTitle: string;
  actionDetails: string;
  actionPrint: string;
  actionTimeline: string;
  actionShare: string;
  actionEdit: string;
  actionDeliver: string;
  actionConvert: string;
  actionDelete: string;
  convertToInvoice: string;
  exportTitle: string;
  exportSubtitleTemplate: string;
  exportPreviewTitle: string;
  exportColNumber: string;
  exportColDate: string;
  exportColCustomer: string;
  exportColPhone: string;
  exportColWarehouse: string;
  exportColDelivery: string;
  exportColItems: string;
  exportColTotal: string;
  exportColStatus: string;
  exportColInvoice: string;
  deliveryDateTitleTemplate: string;
  deliveryDateCustomerLabel: string;
  deliveryDateLabel: string;
  saveDateLabel: string;
  noteTitleTemplate: string;
  noteHint: string;
  notePlaceholder: string;
  saveNoteLabel: string;
}

export interface SalesQuotationsCopy {
  statTotal: string;
  statPending: string;
  statConverted: string;
  statExpired: string;
  statFollowUpDue: string;
  statExpiringSoon: string;
  statTotalValue: string;
  searchPlaceholder: string;
  statusAll: string;
  followUpDueFilter: string;
  cardDateLabel: string;
  validUntilLabel: string;
  expiredTag: string;
  daysLeftTemplate: string;
  itemsLabel: string;
  followUpLabel: string;
  contactCountLabel: string;
  orderLabel: string;
  invoiceLabel: string;
  totalLabel: string;
  statusPending: string;
  statusConverted: string;
  statusExpired: string;
  statusCancelled: string;
  actionDetails: string;
  actionPrint: string;
  actionWhatsApp: string;
  actionFollowUp: string;
  actionContact: string;
  actionEdit: string;
  actionConvertOrder: string;
  actionConvertInvoice: string;
  emptyTitle: string;
  exportTitle: string;
  exportSubtitleTemplate: string;
  exportPreviewTitle: string;
  exportColNumber: string;
  exportColDate: string;
  exportColValidUntil: string;
  exportColCustomer: string;
  exportColPhone: string;
  exportColItems: string;
  exportColTotal: string;
  exportColStatus: string;
  exportColFollowUp: string;
  exportColOrder: string;
  exportColInvoice: string;
}

export interface SalesReturnsCopy {
  statTotal: string;
  statNet: string;
  statTax: string;
  statGross: string;
  statCashRefunded: string;
  statCredited: string;
  statToday: string;
  topReasonsLabel: string;
  searchPlaceholder: string;
  colNumber: string;
  colInvoice: string;
  colCustomer: string;
  colDate: string;
  colReason: string;
  colNet: string;
  colTax: string;
  colGross: string;
  colRefund: string;
  colActions: string;
  taxUnrecorded: string;
  grossUnknown: string;
  cashLabel: string;
  balanceLabel: string;
  refundMethodCash: string;
  refundMethodCard: string;
  refundMethodBank: string;
  refundMethodBalance: string;
  refundCashLong: string;
  refundCardLong: string;
  refundBankLong: string;
  refundBalanceLong: string;
  emptyTitle: string;
  actionDetails: string;
  actionPrint: string;
  originalInvoiceLabel: string;
  chooseInvoicePlaceholder: string;
  fieldsTitle: string;
  noReturnableWarning: string;
  exchangeLabel: string;
  exchangeSearchPlaceholder: string;
  exchangeQtyPlaceholder: string;
  exchangeAddLabel: string;
  refundMethodLabel: string;
  bankAccountLabel: string;
  bankAccountPlaceholder: string;
  noBankAccounts: string;
  refundPreviewCash: string;
  refundPreviewBalance: string;
  refundPreviewHint: string;
  totalBreakdownLabel: string;
  submitReturnLabel: string;
  submitExchangeLabel: string;
  returnReasons: string[];
}

export interface SalesActivityCopy {
  common: SalesCommonCopy;
  invoices: SalesInvoicesCopy;
  orders: SalesOrdersCopy;
  quotations: SalesQuotationsCopy;
  returns: SalesReturnsCopy;
}

type SalesCopyOverrides = {
  [K in keyof SalesActivityCopy]?: Partial<SalesActivityCopy[K]>;
};

const tpl = (template: string, vars: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));

export const salesTpl = tpl;

export const SALES_DEFAULT_COPY: SalesActivityCopy = {
  common: {
    customerSingular: 'عميل',
    customerPlural: 'العملاء',
    invoiceNoun: 'فاتورة',
    orderNoun: 'طلب',
    quotationNoun: 'عرض سعر',
    returnNoun: 'مرتجع',
    warehouseNoun: 'المخزن',
    itemsNoun: 'البنود',
    lineNoun: 'البند',
    phoneLabel: 'الهاتف',
    dateLabel: 'التاريخ',
    totalLabel: 'الإجمالي',
    statusLabel: 'الحالة',
    actionsLabel: 'الإجراءات',
    reasonLabel: 'السبب',
    printLabel: 'طباعة',
    detailsLabel: 'تفاصيل',
    refreshTitle: 'تحديث',
    cancelLabel: 'إلغاء',
    saveLabel: 'حفظ',
  },
  invoices: {
    pageTitle: 'سجل فواتير المبيعات',
    pageDescription: 'متابعة الفواتير، التحصيلات، المرتجعات، وإعادة الطباعة مع رقابة كاملة على الحسابات',
    statCount: 'عدد الفواتير',
    statTotal: 'إجمالي المبيعات',
    statCollected: 'المحصّل',
    statRemaining: 'المتبقي (آجل)',
    statReturns: 'المرتجعات',
    statProfit: 'الربح الإجمالي',
    searchPlaceholder: 'بحث برقم الفاتورة أو اسم العميل أو الهاتف...',
    searchAria: 'بحث في الفواتير',
    dateFromAria: 'من تاريخ',
    dateToAria: 'إلى تاريخ',
    paymentFilterAria: 'حالة السداد',
    statusFilterAria: 'حالة الفاتورة',
    customerFilterAria: 'العميل',
    warehouseFilterAria: 'المخزن',
    paymentFilterAll: 'كل حالات السداد',
    paymentPaid: 'مسددة بالكامل',
    paymentPartial: 'مسدد جزء',
    paymentUnpaid: 'آجل / غير مسدد',
    statusCompletedOnly: 'الفواتير المكتملة',
    statusVoidOnly: 'الفواتير الملغاة',
    statusAll: 'كل الفواتير',
    allCustomers: 'كل العملاء',
    allWarehouses: 'كل المخازن',
    presetsLabel: 'فترات سريعة:',
    presetToday: 'اليوم',
    presetYesterday: 'أمس',
    presetWeek: 'آخر 7 أيام',
    presetMonth: 'هذا الشهر',
    clearDates: 'مسح التاريخ',
    clearFilters: 'مسح كل الفلاتر',
    colNumber: 'رقم الفاتورة',
    colCustomer: 'العميل',
    colWarehouse: 'المخزن',
    colDate: 'التاريخ',
    colItems: 'البنود',
    colTotal: 'الإجمالي',
    colPaid: 'المدفوع',
    colRemaining: 'المتبقي',
    colStatus: 'حالة الفاتورة',
    colActions: 'الإجراءات',
    badgePaid: 'مسددة بالكامل',
    badgePartial: 'مسدد جزء',
    badgeUnpaid: 'آجل / غير مسدد',
    badgeCompleted: 'مكتملة',
    badgeVoid: 'ملغاة',
    returnedTagTemplate: 'مرتجع: {amount}',
    emptyTitle: 'لا توجد فواتير مطابقة للفلتر الحالي',
    actionPreview: 'معاينة الفاتورة',
    actionDetails: 'تفاصيل الفاتورة',
    actionPrintA4: 'طباعة A4',
    actionPrintReceipt: 'طباعة إيصال حراري',
    actionCollect: 'تحصيل دفعة',
    actionReturn: 'مرتجع مبيعات',
    exportTitle: 'سجل فواتير المبيعات',
    exportSubtitleTemplate: 'عدد الفواتير: {count}',
    exportPreviewTitle: 'معاينة سجل فواتير المبيعات',
    exportColNumber: 'رقم الفاتورة',
    exportColDate: 'التاريخ',
    exportColCustomer: 'العميل',
    exportColPhone: 'الهاتف',
    exportColWarehouse: 'المخزن',
    exportColShipping: 'النقل والشحن',
    exportColExtraFees: 'مصاريف إضافية',
    exportColTotal: 'الإجمالي',
    exportColPaid: 'المدفوع',
    exportColRemaining: 'المتبقي',
    exportColStatus: 'حالة السداد',
    exportColReturned: 'المرتجع',
    exportColProfit: 'الربح',
    exportColInvoiceStatus: 'حالة الفاتورة',
  },
  orders: {
    statTotal: 'إجمالي الطلبات',
    statValue: 'قيمة الطلبات',
    statPending: 'بانتظار التأكيد',
    statProcessing: 'قيد التجهيز',
    statCompleted: 'مكتملة / مفوترة',
    statCompletedValue: 'قيمة المكتملة',
    searchPlaceholder: 'بحث برقم الطلب أو العميل أو الهاتف أو الفاتورة...',
    statusAll: 'كل الحالات',
    colNumber: 'رقم الطلب',
    colCustomer: 'العميل',
    colWarehouse: 'المخزن',
    colDate: 'التاريخ',
    colExpected: 'التسليم المتوقع',
    colItems: 'البنود',
    colDelivery: 'التسليم',
    deliveryProgress: 'اكتمال البنود',
    colTotal: 'الإجمالي',
    colStatus: 'الحالة',
    deliveryTag: 'التسليم',
    billingTag: 'الفوترة',
    financialTag: 'ماليًا',
    colInvoice: 'الفاتورة',
    colFields: 'بيانات النشاط',
    colActions: 'الإجراءات',
    deliveryFull: 'كامل',
    deliveryPartial: 'جزئي',
    deliveryNone: 'لم يبدأ',
    billingInvoiced: 'مفوتر',
    billingNot: 'غير مفوتر',
    financialPaid: 'مسدد',
    financialPartial: 'جزئي',
    financialUnpaid: 'غير مسدد',
    emptyTitle: 'لا توجد طلبات مطابقة.',
    actionDetails: 'تفاصيل الطلب',
    actionPrint: 'طباعة الطلب',
    actionTimeline: 'سجل الحالات',
    actionShare: 'مشاركة واتساب',
    actionEdit: 'تعديل الطلب',
    actionDeliver: 'تسجيل تسليم',
    actionConvert: 'فاتورة',
    actionDelete: 'حذف الطلب الملغي',
    convertToInvoice: 'فاتورة',
    exportTitle: 'سجل طلبات وحجوزات العملاء',
    exportSubtitleTemplate: 'عدد الطلبات: {count}',
    exportPreviewTitle: 'معاينة سجل أوامر البيع',
    exportColNumber: 'رقم الطلب',
    exportColDate: 'التاريخ',
    exportColCustomer: 'العميل',
    exportColPhone: 'الهاتف',
    exportColWarehouse: 'المخزن',
    exportColDelivery: 'التسليم المتوقع',
    exportColItems: 'عدد البنود',
    exportColTotal: 'الإجمالي',
    exportColStatus: 'الحالة',
    exportColInvoice: 'الفاتورة',
    deliveryDateTitleTemplate: 'تحديث موعد التسليم — {number}',
    deliveryDateCustomerLabel: 'العميل',
    deliveryDateLabel: 'موعد التسليم المتوقع',
    saveDateLabel: 'حفظ الموعد',
    noteTitleTemplate: 'إضافة ملاحظة — {number}',
    noteHint: 'تُسجَّل الملاحظة في سجل حالات الطلب.',
    notePlaceholder: 'مثال: العميل طلب تأخير التسليم أسبوعاً...',
    saveNoteLabel: 'حفظ الملاحظة',
  },
  quotations: {
    statTotal: 'إجمالي العروض',
    statPending: 'بانتظار الموافقة',
    statConverted: 'محوّلة لفواتير',
    statExpired: 'منتهية الصلاحية',
    statFollowUpDue: 'متابعات مستحقة',
    statExpiringSoon: 'تنتهي قريباً',
    statTotalValue: 'إجمالي القيمة',
    searchPlaceholder: 'بحث برقم العرض أو العميل أو الهاتف أو الفاتورة...',
    statusAll: 'كل الحالات',
    followUpDueFilter: 'متابعات مستحقة',
    cardDateLabel: 'تاريخ العرض',
    validUntilLabel: 'صالح لغاية',
    expiredTag: '(منتهي)',
    daysLeftTemplate: 'باقي {days} يوم',
    itemsLabel: 'البنود',
    followUpLabel: 'المتابعة القادمة',
    contactCountLabel: 'مرات التواصل',
    orderLabel: 'الطلب',
    invoiceLabel: 'الفاتورة',
    totalLabel: 'إجمالي المقايسة',
    statusPending: 'بانتظار الموافقة',
    statusConverted: 'محوّل إلى فاتورة',
    statusExpired: 'منتهي الصلاحية',
    statusCancelled: 'ملغي',
    actionDetails: 'تفاصيل',
    actionPrint: 'طباعة',
    actionWhatsApp: 'واتساب',
    actionFollowUp: 'متابعة',
    actionContact: 'تواصل',
    actionEdit: 'تعديل',
    actionConvertOrder: 'طلب',
    actionConvertInvoice: 'فاتورة',
    emptyTitle: 'لا توجد عروض أسعار مطابقة.',
    exportTitle: 'سجل عروض الأسعار والمقايسات',
    exportSubtitleTemplate: 'عدد العروض: {count}',
    exportPreviewTitle: 'معاينة سجل عروض الأسعار',
    exportColNumber: 'رقم العرض',
    exportColDate: 'التاريخ',
    exportColValidUntil: 'صالح لغاية',
    exportColCustomer: 'العميل',
    exportColPhone: 'الهاتف',
    exportColItems: 'عدد البنود',
    exportColTotal: 'الإجمالي',
    exportColStatus: 'الحالة',
    exportColFollowUp: 'المتابعة القادمة',
    exportColOrder: 'الطلب',
    exportColInvoice: 'الفاتورة',
  },
  returns: {
    statTotal: 'إجمالي المرتجعات',
    statNet: 'صافي المرتجعات قبل الضريبة',
    statTax: 'ضريبة المرتجعات المسجلة',
    statGross: 'الإجمالي بحسب الضريبة المسجلة',
    statCashRefunded: 'استُردت نقداً (شامل الضريبة)',
    statCredited: 'على الرصيد (شامل الضريبة)',
    statToday: 'مرتجعات اليوم (صافي / ضريبة / شامل)',
    topReasonsLabel: 'أكثر أسباب الإرجاع:',
    searchPlaceholder: 'بحث برقم المرتجع أو العميل أو الفاتورة...',
    colNumber: 'رقم المرتجع',
    colInvoice: 'الفاتورة الأصلية',
    colCustomer: 'العميل',
    colDate: 'التاريخ',
    colReason: 'السبب',
    colNet: 'صافي قبل الضريبة',
    colTax: 'الضريبة',
    colGross: 'الإجمالي شامل الضريبة',
    colRefund: 'نقدي / رصيد',
    colActions: 'إجراءات',
    taxUnrecorded: 'غير مسجلة',
    grossUnknown: 'غير معلوم',
    cashLabel: 'نقدي',
    balanceLabel: 'على الرصيد',
    refundMethodCash: 'نقدي',
    refundMethodCard: 'بطاقة',
    refundMethodBank: 'تحويل بنكي',
    refundMethodBalance: 'رصيد العميل',
    refundCashLong: 'استرداد نقدي من الخزينة',
    refundCardLong: 'استرداد على البطاقة',
    refundBankLong: 'تحويل بنكي للعميل',
    refundBalanceLong: 'خصم من رصيد العميل (دائن)',
    emptyTitle: 'لا توجد مرتجعات مسجلة',
    actionDetails: 'تفاصيل',
    actionPrint: 'طباعة',
    originalInvoiceLabel: 'الفاتورة الأصلية *',
    chooseInvoicePlaceholder: '— اختر الفاتورة —',
    fieldsTitle: 'بيانات إضافية للمرتجع',
    noReturnableWarning: 'لا توجد كميات متاحة للإرجاع من هذه الفاتورة (تم إرجاع كل الكميات سابقاً).',
    exchangeLabel: 'استبدال (Exchange): إضافة أصناف بديلة — المرتجع يُسجل كرصيد دائن للعميل',
    exchangeSearchPlaceholder: 'بحث عن صنف بديل...',
    exchangeQtyPlaceholder: 'كمية',
    exchangeAddLabel: 'إضافة للقائمة',
    refundMethodLabel: 'طريقة التعويض',
    bankAccountLabel: 'الحساب البنكي الذي سيصدر منه الرد *',
    bankAccountPlaceholder: 'اختر الحساب البنكي',
    noBankAccounts: 'لا توجد حسابات بنكية متاحة؛ اختر طريقة أخرى.',
    refundPreviewCash: 'نقدي',
    refundPreviewBalance: 'على الرصيد',
    refundPreviewHint: 'يُحسب الاسترداد النقدي من الجزء المسدد فقط، والباقي يُسجل كرصيد دائن للعميل.',
    totalBreakdownLabel: 'الإجمالي قبل الضريبة + الضريبة = شامل الضريبة',
    submitReturnLabel: 'اعتماد المرتجع',
    submitExchangeLabel: 'اعتماد الاستبدال',
    returnReasons: [
      'كسر أثناء النقل',
      'عيب صناعة',
      'مقاس غير مناسب',
      'عميل غيّر رأيه',
      'خطأ في الطلب',
      'زيادة كمية',
    ],
  },
};

/** Deep-merge section overrides onto the default copy. */
function mergeCopy(base: SalesActivityCopy, overrides?: SalesCopyOverrides): SalesActivityCopy {
  if (!overrides) return base;
  const out: SalesActivityCopy = {
    common: { ...base.common, ...overrides.common },
    invoices: { ...base.invoices, ...overrides.invoices },
    orders: { ...base.orders, ...overrides.orders },
    quotations: { ...base.quotations, ...overrides.quotations },
    returns: { ...base.returns, ...overrides.returns },
  };
  return out;
}

export const SALES_FAMILY_COPY: Record<string, SalesCopyOverrides> = {
  retail: {},
  manufacturing: {
    common: {
      customerSingular: 'عميل توريد',
      customerPlural: 'عملاء التوريد',
      invoiceNoun: 'أمر تسليم',
      orderNoun: 'أمر إنتاج',
      quotationNoun: 'عرض سعر إنتاج',
      returnNoun: 'منتج مرتجع',
      warehouseNoun: 'موقع الإنتاج',
      itemsNoun: 'الأصناف',
    },
    invoices: {
      pageTitle: 'سجل أوامر التسليم',
      statCount: 'عدد الأوامر',
      statTotal: 'إجمالي قيمة التسليم',
      statCollected: 'تحصيلات العملاء',
      statRemaining: 'ذمم العملاء',
      colNumber: 'رقم الأمر',
      colStatus: 'حالة الأمر',
      badgeCompleted: 'مسلّم',
      emptyTitle: 'لا توجد أوامر تسليم مطابقة للفلتر الحالي',
      actionDetails: 'تفاصيل الأمر',
      actionPreview: 'معاينة الأمر',
      exportTitle: 'سجل أوامر التسليم',
      exportColNumber: 'رقم الأمر',
      exportColStatus: 'حالة السداد',
    },
    orders: {
      statTotal: 'إجمالي أوامر الإنتاج',
      statValue: 'قيمة أوامر الإنتاج',
      statPending: 'بانتظار الاعتماد',
      statProcessing: 'قيد الإنتاج',
      statCompleted: 'مسلّمة / مفوترة',
      colNumber: 'رقم الأمر',
      colExpected: 'موعد التسليم',
      emptyTitle: 'لا توجد أوامر إنتاج مطابقة.',
      actionDetails: 'تفاصيل الأمر',
      actionPrint: 'طباعة الأمر',
      actionDeliver: 'تسجيل تسليم',
      actionConvert: 'تسليم',
      exportTitle: 'سجل أوامر الإنتاج',
      exportColNumber: 'رقم الأمر',
      exportColDelivery: 'موعد التسليم',
    },
    quotations: {
      statTotal: 'إجمالي عروض الإنتاج',
      statPending: 'بانتظار الاعتماد',
      statConverted: 'محوّلة لأوامر',
      cardDateLabel: 'تاريخ العرض',
      totalLabel: 'إجمالي عرض الإنتاج',
      emptyTitle: 'لا توجد عروض إنتاج مطابقة.',
      exportTitle: 'سجل عروض الإنتاج',
    },
    returns: {
      statTotal: 'إجمالي المرتجعات',
      colInvoice: 'أمر التسليم الأصلي',
      originalInvoiceLabel: 'أمر التسليم الأصلي *',
      emptyTitle: 'لا توجد مرتجعات مسجلة',
      returnReasons: ['عيب تصنيع', 'ضرر أثناء الشحن', 'خطأ في المواصفات', 'زيادة كمية', 'إلغاء طلب'],
    },
  },
  food_service: {},
  professional_services: {},
};

export const SALES_ACTIVITY_COPY: Record<string, SalesCopyOverrides> = {
  ceramics: {
    common: {
      customerSingular: 'عميل / مهندس',
      customerPlural: 'العملاء والمهندسون',
      invoiceNoun: 'فاتورة',
      orderNoun: 'طلب بلاط',
      quotationNoun: 'عرض سعر / مقايسة',
      returnNoun: 'مرتجع بلاط',
      itemsNoun: 'الأصناف',
    },
    invoices: {
      pageTitle: 'سجل فواتير مبيعات البلاط',
      pageDescription: 'متابعة فواتير السيراميك والتحصيلات والمرتجعات وإعادة الطباعة',
      statCount: 'عدد الفواتير',
      statTotal: 'إجمالي مبيعات البلاط',
      statCollected: 'المحصّل من العملاء',
      statRemaining: 'أقساط ومديونيات العملاء',
      statReturns: 'مرتجعات البلاط',
      statProfit: 'الربح الإجمالي',
      searchPlaceholder: 'بحث برقم الفاتورة أو اسم العميل أو المهندس أو الهاتف...',
      paymentPaid: 'مسددة بالكامل',
      paymentPartial: 'مسدد جزء',
      paymentUnpaid: 'آجل / غير مسدد',
      colCustomer: 'العميل / المهندس',
      colItems: 'الأصناف',
      badgePaid: 'مسددة بالكامل',
      badgePartial: 'مسدد جزء',
      badgeUnpaid: 'آجل / غير مسدد',
      returnedTagTemplate: 'مرتجع بلاط: {amount}',
      emptyTitle: 'لا توجد فواتير بلاط مطابقة للفلتر الحالي',
      actionReturn: 'مرتجع بلاط',
      exportTitle: 'سجل فواتير مبيعات البلاط',
      exportPreviewTitle: 'معاينة سجل فواتير مبيعات البلاط',
      exportColCustomer: 'العميل / المهندس',
      exportColReturned: 'مرتجع البلاط',
    },
    orders: {
      statTotal: 'إجمالي طلبات البلاط',
      statValue: 'قيمة طلبات البلاط',
      statPending: 'بانتظار التأكيد',
      statProcessing: 'قيد التجهيز من المخزن',
      statCompleted: 'مكتملة / مفوترة',
      colNumber: 'رقم الطلب',
      colCustomer: 'العميل / المهندس',
      colItems: 'الأصناف',
      emptyTitle: 'لا توجد طلبات بلاط مطابقة.',
      actionDetails: 'تفاصيل الطلب',
      actionPrint: 'طباعة الطلب',
      actionDeliver: 'تسجيل تسليم',
      actionConvert: 'فاتورة',
      exportTitle: 'سجل طلبات البلاط',
      exportColCustomer: 'العميل / المهندس',
    },
    quotations: {
      statTotal: 'إجمالي عروض البلاط',
      statPending: 'بانتظار الموافقة',
      statConverted: 'محوّلة لفواتير',
      cardDateLabel: 'تاريخ العرض',
      totalLabel: 'إجمالي عرض البلاط',
      emptyTitle: 'لا توجد عروض بلاط مطابقة.',
      exportTitle: 'سجل عروض أسعار البلاط',
      exportPreviewTitle: 'معاينة سجل عروض البلاط',
    },
    returns: {
      statTotal: 'إجمالي مرتجعات البلاط',
      statNet: 'صافي مرتجعات البلاط قبل الضريبة',
      colCustomer: 'العميل / المهندس',
      originalInvoiceLabel: 'فاتورة البلاط الأصلية *',
      emptyTitle: 'لا توجد مرتجعات بلاط مسجلة',
      returnReasons: [
        'كسر أثناء النقل أو التفريغ',
        'عيب صناعة أو اختلاف فرز/لون',
        'مقاس غير متطابق مع التصميم',
        'زيادة كمية عن مساحة المشروع',
        'تغيير اختيار العميل لموديل آخر',
        'خطأ في تسجيل كود الصنف بالمعرض',
      ],
    },
  },
  showroom: {
    common: {
      customerSingular: 'عميل',
      customerPlural: 'العملاء',
      invoiceNoun: 'فاتورة',
      orderNoun: 'طلب',
      quotationNoun: 'عرض سعر',
      returnNoun: 'مرتجع',
      itemsNoun: 'الأصناف',
    },
    invoices: {
      pageTitle: 'سجل فواتير المعرض',
      pageDescription: 'متابعة فواتير المعرض والتحصيلات والمرتجعات وإعادة الطباعة',
      statTotal: 'إجمالي مبيعات المعرض',
      statCollected: 'المحصّل من العملاء',
      statRemaining: 'أقساط ومديونيات العملاء',
      statReturns: 'مرتجعات المعرض',
      colCustomer: 'العميل',
      emptyTitle: 'لا توجد فواتير معرض مطابقة للفلتر الحالي',
      exportTitle: 'سجل فواتير المعرض',
      exportPreviewTitle: 'معاينة سجل فواتير المعرض',
    },
    orders: {
      statTotal: 'إجمالي طلبات المعرض',
      statValue: 'قيمة طلبات المعرض',
      statProcessing: 'قيد التجهيز من المخزن',
      colCustomer: 'العميل',
      emptyTitle: 'لا توجد طلبات معرض مطابقة.',
      exportTitle: 'سجل طلبات المعرض',
    },
    quotations: {
      statTotal: 'إجمالي عروض المعرض',
      totalLabel: 'إجمالي عرض المعرض',
      emptyTitle: 'لا توجد عروض معرض مطابقة.',
      exportTitle: 'سجل عروض أسعار المعرض',
      exportPreviewTitle: 'معاينة سجل عروض المعرض',
    },
    returns: {
      statTotal: 'إجمالي مرتجعات المعرض',
      statNet: 'صافي مرتجعات المعرض قبل الضريبة',
      colCustomer: 'العميل',
      originalInvoiceLabel: 'فاتورة المعرض الأصلية *',
      emptyTitle: 'لا توجد مرتجعات معرض مسجلة',
      returnReasons: [
        'كسر أثناء النقل أو التفريغ',
        'عيب صناعة',
        'مقاس أو نوع غير مناسب',
        'زيادة كمية',
        'تغيير اختيار العميل',
        'خطأ في تسجيل الصنف',
      ],
    },
  },
  manufacturing: {
    common: {
      customerSingular: 'عميل توريد',
      customerPlural: 'عملاء التوريد',
      invoiceNoun: 'أمر تسليم',
      orderNoun: 'أمر إنتاج',
      quotationNoun: 'عرض سعر إنتاج',
      returnNoun: 'منتج مرتجع',
      warehouseNoun: 'موقع الإنتاج',
      itemsNoun: 'الأصناف',
    },
    invoices: {
      pageTitle: 'سجل أوامر التسليم',
      pageDescription: 'متابعة أوامر التسليم والتحصيلات والمرتجعات',
      statCount: 'عدد الأوامر',
      statTotal: 'إجمالي قيمة التسليم',
      statCollected: 'تحصيلات العملاء',
      statRemaining: 'ذمم العملاء',
      colNumber: 'رقم الأمر',
      colCustomer: 'عميل التوريد',
      colWarehouse: 'موقع الإنتاج',
      colStatus: 'حالة الأمر',
      badgeCompleted: 'مسلّم',
      emptyTitle: 'لا توجد أوامر تسليم مطابقة للفلتر الحالي',
      actionDetails: 'تفاصيل الأمر',
      actionPreview: 'معاينة الأمر',
      exportTitle: 'سجل أوامر التسليم',
      exportPreviewTitle: 'معاينة سجل أوامر التسليم',
      exportColNumber: 'رقم الأمر',
      exportColCustomer: 'عميل التوريد',
      exportColWarehouse: 'موقع الإنتاج',
    },
    orders: {
      statTotal: 'إجمالي أوامر الإنتاج',
      statValue: 'قيمة أوامر الإنتاج',
      statPending: 'بانتظار الاعتماد',
      statProcessing: 'قيد الإنتاج',
      statCompleted: 'مسلّمة / مفوترة',
      colNumber: 'رقم الأمر',
      colCustomer: 'عميل التوريد',
      colExpected: 'موعد التسليم',
      emptyTitle: 'لا توجد أوامر إنتاج مطابقة.',
      actionDetails: 'تفاصيل الأمر',
      actionPrint: 'طباعة الأمر',
      actionDeliver: 'تسجيل تسليم',
      actionConvert: 'تسليم',
      exportTitle: 'سجل أوامر الإنتاج',
      exportPreviewTitle: 'معاينة سجل أوامر الإنتاج',
      exportColNumber: 'رقم الأمر',
      exportColCustomer: 'عميل التوريد',
      exportColDelivery: 'موعد التسليم',
    },
    quotations: {
      statTotal: 'إجمالي عروض الإنتاج',
      statPending: 'بانتظار الاعتماد',
      statConverted: 'محوّلة لأوامر',
      totalLabel: 'إجمالي عرض الإنتاج',
      emptyTitle: 'لا توجد عروض إنتاج مطابقة.',
      exportTitle: 'سجل عروض الإنتاج',
      exportPreviewTitle: 'معاينة سجل عروض الإنتاج',
    },
    returns: {
      statTotal: 'إجمالي المرتجعات',
      colInvoice: 'أمر التسليم الأصلي',
      colCustomer: 'عميل التوريد',
      originalInvoiceLabel: 'أمر التسليم الأصلي *',
      emptyTitle: 'لا توجد مرتجعات مسجلة',
      returnReasons: ['عيب تصنيع', 'ضرر أثناء الشحن', 'خطأ في المواصفات', 'زيادة كمية', 'إلغاء طلب'],
    },
  },
  restaurant: {
    common: {
      customerSingular: 'ضيف',
      customerPlural: 'الضيوف والعملاء',
      invoiceNoun: 'فاتورة',
      orderNoun: 'طلب',
      quotationNoun: 'عرض مناسبة',
      returnNoun: 'مرتجع',
      itemsNoun: 'الأصناف',
    },
    invoices: {
      pageTitle: 'سجل فواتير المطعم',
      pageDescription: 'متابعة فواتير الطلبات والتحصيلات وإعادة الطباعة',
      statCount: 'عدد الفواتير',
      statTotal: 'إجمالي الإيراد',
      statCollected: 'المقبوض',
      statRemaining: 'المستحق على الضيوف',
      statReturns: 'المرتجعات',
      statProfit: 'مجمل الربح',
      searchPlaceholder: 'بحث برقم الفاتورة أو اسم الضيف أو الهاتف...',
      customerFilterAria: 'الضيف',
      paymentFilterAria: 'حالة الدفع',
      statusFilterAria: 'حالة الفاتورة',
      paymentFilterAll: 'كل حالات الدفع',
      paymentPaid: 'مسددة',
      paymentPartial: 'مسددة جزئيًا',
      paymentUnpaid: 'غير مسددة',
      statusCompletedOnly: 'الفواتير المكتملة',
      statusVoidOnly: 'الفواتير الملغاة',
      statusAll: 'كل الفواتير',
      allCustomers: 'كل الضيوف',
      colCustomer: 'الضيف',
      colItems: 'أصناف الطلب',
      badgePaid: 'مسددة',
      badgePartial: 'جزئية',
      badgeUnpaid: 'غير مسددة',
      returnedTagTemplate: 'مرتجع: {amount}',
      emptyTitle: 'لا توجد فواتير مطابقة للفلتر الحالي',
      actionPreview: 'معاينة الفاتورة',
      actionDetails: 'تفاصيل الفاتورة',
      actionCollect: 'تحصيل من ضيف',
      actionReturn: 'مرتجع طلب',
      exportTitle: 'سجل فواتير المطعم',
      exportSubtitleTemplate: 'عدد الفواتير: {count}',
      exportPreviewTitle: 'معاينة سجل فواتير المطعم',
      exportColCustomer: 'الضيف',
    },
    orders: {
      statTotal: 'إجمالي طلبات المطعم',
      statValue: 'قيمة طلبات المطعم',
      statPending: 'بانتظار التأكيد',
      statProcessing: 'قيد التحضير',
      statCompleted: 'مكتملة / مفوترة',
      colCustomer: 'الضيف',
      colItems: 'أصناف الطلب',
      emptyTitle: 'لا توجد طلبات مطابقة.',
      actionDetails: 'تفاصيل الطلب',
      actionPrint: 'طباعة الطلب',
      actionDeliver: 'تسجيل تسليم',
      actionConvert: 'فاتورة',
      exportTitle: 'سجل طلبات المطعم',
      exportColCustomer: 'الضيف',
    },
    quotations: {
      statTotal: 'إجمالي العروض',
      totalLabel: 'إجمالي العرض',
      emptyTitle: 'لا توجد عروض مطابقة.',
      exportTitle: 'سجل العروض',
      exportPreviewTitle: 'معاينة سجل العروض',
    },
    returns: {
      statTotal: 'إجمالي المرتجعات',
      colCustomer: 'الضيف',
      originalInvoiceLabel: 'فاتورة الطلب الأصلية *',
      emptyTitle: 'لا توجد مرتجعات مسجلة',
      returnReasons: ['خطأ في تجهيز الطلب', 'جودة الصنف', 'تأخير في التقديم', 'طلب العميل', 'أخرى'],
    },
  },
  custom: {
    common: {
      customerSingular: 'عميل',
      customerPlural: 'العملاء',
      invoiceNoun: 'فاتورة',
      orderNoun: 'طلب',
      quotationNoun: 'عرض سعر',
      returnNoun: 'مرتجع',
      itemsNoun: 'البنود',
    },
    invoices: {
      pageTitle: 'سجل الفواتير',
      pageDescription: 'متابعة الفواتير والتحصيلات والمرتجعات وإعادة الطباعة',
      statTotal: 'إجمالي المبيعات',
      statCollected: 'المحصّل',
      statRemaining: 'المتبقي',
      statReturns: 'المرتجعات',
      colCustomer: 'العميل',
      emptyTitle: 'لا توجد فواتير مطابقة للفلتر الحالي',
      exportTitle: 'سجل الفواتير',
      exportPreviewTitle: 'معاينة سجل الفواتير',
    },
    orders: {
      statTotal: 'إجمالي الطلبات',
      statValue: 'قيمة الطلبات',
      statProcessing: 'قيد التجهيز',
      colCustomer: 'العميل',
      emptyTitle: 'لا توجد طلبات مطابقة.',
      exportTitle: 'سجل الطلبات',
      exportPreviewTitle: 'معاينة سجل الطلبات',
    },
    quotations: {
      statTotal: 'إجمالي العروض',
      totalLabel: 'إجمالي العرض',
      emptyTitle: 'لا توجد عروض مطابقة.',
      exportTitle: 'سجل العروض',
      exportPreviewTitle: 'معاينة سجل العروض',
    },
    returns: {
      statTotal: 'إجمالي المرتجعات',
      colCustomer: 'العميل',
      originalInvoiceLabel: 'الفاتورة الأصلية *',
      emptyTitle: 'لا توجد مرتجعات مسجلة',
      returnReasons: ['عيب', 'خطأ في الطلب', 'تغيير رأي', 'زيادة كمية', 'أخرى'],
    },
  },
};

export function resolveSalesActivityCopy(
  businessType: string,
  familyId?: string,
): SalesActivityCopy {
  const family = familyId ? SALES_FAMILY_COPY[familyId] : undefined;
  const activity = SALES_ACTIVITY_COPY[businessType];
  // Family first, then activity on top (activity wins), all over defaults.
  const merged = mergeCopy(SALES_DEFAULT_COPY, family);
  return mergeCopy(merged, activity);
}
