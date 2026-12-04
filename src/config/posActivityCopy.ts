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
  deliveryAddressLabel: string;
  deliveryCheckoutNote: string;
  repLabel: string;
  itemsTotalLabel: string;
  changeDueLabel: string;
  remainingLabel: string;
  finalTotalLabel: string;
  startSaleLabel: string;
  cartCompleteLabel: string;
  discountedStockLabel: string;
  discountedStockHint: string;
  /** الشريط الجانبي للسلة على الموبايل */
  cartPanelAria: string;
  cartCloseAria: string;
  cartBackdropAria: string;
  cartItemsCount: string;
  /** مودال نجاح الإصدار — الأسطر والإجراءات */
  successTotalLabel: string;
  successPaidLabel: string;
  successChangeLabel: string;
  successRemainingLabel: string;
  successStockNote: string;
  thermalReceiptLabel: string;
  previewPrintLabel: string;
  closeLabel: string;
  /** مودال الطلبات/المبيعات المعلقة */
  heldTitle: string;
  heldEmpty: string;
  heldNoMatch: string;
  heldResumeLabel: string;
  heldResumeTitle: string;
  heldResumeHint: string;
  heldDeleteAria: string;
  heldStaleBadge: string;
  heldExpiringBadge: string;
  heldExpiredBadge: string;
  heldExpiredTitle: string;
  heldManagedNote: string;
  heldItemsTemplate: string;
  heldCountTemplate: string;
  heldFilterStaff: string;
  heldFilterBranches: string;
  heldNoBranch: string;
  /** مودال إضافة عميل سريع */
  newCustomerTitle: string;
  newCustomerNameLabel: string;
  newCustomerNamePlaceholder: string;
  newCustomerPhoneLabel: string;
  newCustomerTypeLabel: string;
  newCustomerCreditLabel: string;
  newCustomerSaveLabel: string;
  /** تسميات أنواع العملاء — قابلة للتخصيص لكل نشاط */
  customerTypeLabels?: Record<string, string>;
  /** مودال فتح الوردية */
  openShiftTitle: string;
  openShiftRegisterLabel: string;
  openShiftNoRegisters: string;
  openShiftBalanceLabel: string;
  openShiftConfirmLabel: string;
  /** مودال إغلاق الوردية */
  closeShiftTitle: string;
  closeShiftNumberLabel: string;
  closeShiftOpeningLabel: string;
  closeShiftCashSalesLabel: string;
  closeShiftCollectionsLabel: string;
  closeShiftExpensesLabel: string;
  closeShiftExpectedLabel: string;
  closeShiftActualLabel: string;
  closeShiftDiffLabel: string;
  closeShiftNotesLabel: string;
  closeShiftNotesPlaceholder: string;
  closeShiftConfirmLabel: string;
  zReportLabel: string;
  /** مودال اعتماد المدير / PIN */
  managerTitle: string;
  managerHint: string;
  usernamePlaceholder: string;
  passwordPlaceholder: string;
  cancelLabel: string;
  confirmLabel: string;
  busyLabel: string;
  managerCredentialsRequired: string;
  managerCredentialsInvalid: string;
  pinHint: string;
  pinRequired: string;
  pinInvalid: string;
  /** مودال الاختصارات */
  shortcutsTitle: string;
  /** مودال مخزون البيع المخفض */
  discountedStockModalTitle: string;
  discountedStockModalHint: string;
  discountedStockModalEmpty: string;
  /** مودال الأرقام التسلسلية */
  serialTitle: string;
  serialHintTemplate: string;
  serialSearchPlaceholder: string;
  serialLoading: string;
  serialEmptyNone: string;
  serialEmptySearch: string;
  serialSelectedTemplate: string;
  serialAddTemplate: string;
  serialLoadError: string;
  serialPickRequired: string;
  serialReceivedTemplate: string;
  /** مودال استبدال الصنف */
  substituteTitle: string;
  substituteHintTemplate: string;
  substitutePickerLabel: string;
  substitutePlaceholder: string;
  /** مودال مسح الكاميرا */
  cameraTitle: string;
  cameraHint: string;
  cameraCloseLabel: string;
  cameraLastCode: string;
  cameraErrorUnsupported: string;
  cameraErrorNoDevice: string;
  cameraErrorPermission: string;
  cameraErrorGeneric: string;
  /** مودال ملف العميل */
  profileTitlePrefix: string;
  profileCodePrefix: string;
  openCustomerPageLabel: string;
  openCrmLabel: string;
  closeProfileAria: string;
  balanceLabel: string;
  creditLimitLabel: string;
  pointsNoun: string;
  tierPrefix: string;
  earnedPrefix: string;
  redeemedPrefix: string;
  notEnrolled: string;
  statementTitle: string;
  loadingLabel: string;
  emptyMovements: string;
  deliveriesTitle: string;
  newDeliveryLabel: string;
  deliveryAddressPlaceholder: string;
  deliveryCityPlaceholder: string;
  deliveryFeePlaceholder: string;
  createDeliveryLabel: string;
  noDeliveries: string;
  followUpTitle: string;
  followUpSubjectLabel: string;
  followUpSubjectPlaceholder: string;
  scheduleFollowUpLabel: string;
  savingLabel: string;
  noActivities: string;
  statusCompleted: string;
  statusCancelled: string;
  statusScheduled: string;
  /** منتقي العميل داخل السلة */
  debtorTag: string;
  creditorTag: string;
  balanceDueLabel: string;
  balanceDueHint: string;
  balanceCreditHint: string;
  balanceZeroHint: string;
  availablePrefix: string;
  pointsAvailableLabel: string;
  loadMoreCustomersLabel: string;
  recentCustomersLabel: string;
  profileOpenHint: string;
  clearCustomerHint: string;
  newCustomerSuffix: string;
  customerSearchFullPlaceholder: string;
  /** مودال اختيار العميل */
  selectTitle: string;
  selectCountTemplate: string;
  selectSearchPlaceholder: string;
  typeFilterAll: string;
  statusFilterAll: string;
  statusActiveLabel: string;
  statusInactiveLabel: string;
  selectColType: string;
  selectColStatus: string;
  selectColAction: string;
  selectEmpty: string;
  selectEmptyHint: string;
  selectRetry: string;
  selectLoading: string;
  selectLoadError: string;
  selectPrev: string;
  selectNext: string;
  selectRangeTemplate: string;
  selectPick: string;
  selectSelected: string;
  /** نقاط الولاء في لوحة الدفع */
  loyaltyDiscountLabel: string;
  loyaltyPointsPlaceholder: string;
  loyaltyApplyLabel: string;
  loyaltyRedeemNoteTemplate: string;
  /** فلاتر الكتالوج */
  warehousePrefix: string;
  sortNameLabel: string;
  sortPriceAscLabel: string;
  sortPriceDescLabel: string;
  sortStockDescLabel: string;
  filtersButtonLabel: string;
  /** تنبيهات السلة والكتالوج */
  stockExceededLabel: string;
  serialPendingLabel: string;
  serialsCountTemplate: string;
  costLabel: string;
  marginLabel: string;
  lastPurchaseLabel: string;
  editLabel: string;
  gridBlockedTemplate: string;
  gridOutOfStockTemplate: string;
  gridSingleOutOfStockTemplate: string;
  cannotAddTitle: string;
  unavailableForSaleLabel: string;
  noStockLabel: string;
  lowStockLabelTemplate: string;
  resultsFooterTemplate: string;
  selectedCountTemplate: string;
  selectVisibleLabel: string;
  clearSelectionLabel: string;
  gridViewLabel: string;
  tableViewLabel: string;
  gridViewTitleLabel: string;
  gridViewAriaLabel: string;
  tableViewTitleLabel: string;
  tableViewAriaLabel: string;
  perUnitTemplate: string;
  colSelectLabel: string;
  colCodeLabel: string;
  colDetailsLabel: string;
  colUnitLabel: string;
  colPriceLabel: string;
  colStockLabel: string;
  colActionLabel: string;
  boxPriceLabel: string;
  showMoreTemplate: string;
  loadMoreProductsTemplate: string;
  productsTableAriaLabel: string;
  openingBalanceLabel: string;
  unspecifiedLabel: string;
  moreOptionsLabel: string;
  moreOptionsAriaLabel: string;
  resetUserLabel: string;
  enabledLabel: string;
  disabledLabel: string;
  shortcutsTitleLabel: string;
  shortcutsAriaLabel: string;
  /** سطر السلة */
  lineAriaTemplate: string;
  selectLineLabel: string;
  unselectLineLabel: string;
  substituteAriaTemplate: string;
  qtyDecreaseAriaLabel: string;
  qtyIncreaseAriaLabel: string;
  qtyChangeAriaTemplate: string;
  priceChangeAriaTemplate: string;
  priceTierTitleLabel: string;
  priceTierMenuTitle: string;
  noPermissionPlaceholder: string;
  noDiscountPermissionTitle: string;
  priorDiscountNoteLabel: string;
  baseUnitLabel: string;
  lineDiscountAriaTemplate: string;
  /** سلة فارغة / تحرير جماعي */
  cartEmptyTitle: string;
  cartEmptyHint: string;
  bulkEditTitle: string;
  bulkEditDoneLabel: string;
  bulkDiscountPlaceholder: string;
  bulkDiscountAriaLabel: string;
  bulkDiscountApplyTitle: string;
  bulkApplyDiscountLabel: string;
  bulkDiscountNoPermissionTitle: string;
  bulkDeleteSelectedLabel: string;
  bulkNoDiscountNote: string;
  selectAllLabel: string;
  estimatedProfitLabel: string;
  costCoverageTemplate: string;
  undoRemovedTemplate: string;
  removedFallbackName: string;
  /** فلاتر الكتالوج */
  clearSearchAriaLabel: string;
  suggestionsAriaLabel: string;
  noSkuLabel: string;
  warehouseFilterAriaLabel: string;
  sortFilterAriaLabel: string;
  filtersAdvancedTitle: string;
  gradeFilterAriaLabel: string;
  sizeFilterAriaLabel: string;
  colorFilterAriaLabel: string;
  supplierFilterAriaLabel: string;
  minPriceAriaLabel: string;
  maxPriceAriaLabel: string;
  minPriceTitle: string;
  maxPriceTitle: string;
  minPricePlaceholder: string;
  maxPricePlaceholder: string;
  minStockAriaLabel: string;
  maxStockAriaLabel: string;
  minStockPlaceholder: string;
  maxStockPlaceholder: string;
  minStockTitle: string;
  maxStockTitle: string;
  inStockOnlyAriaLabel?: string;
  categoryAllTemplate: string;
  clearFiltersLabel: string;
  resultsCountTemplate: string;
  noBrandLabel: string;
  /** الدفع */
  paymentTypeLabels: Record<string, string>;
  noDiscountPermissionNote: string;
  discountTypeAriaLabel: string;
  percentDiscountTitle: string;
  fixedDiscountTitle: string;
  quickPercentsAriaLabel: string;
  taxPercentLabel: string;
  deliveryCityAriaLabel: string;
  bankAccountLabel: string;
  bankAccountPlaceholder: string;
  noBankAccountsNote: string;
  cashLabel: string;
  cardLabel: string;
  bankTransferLabel: string;
  chequeLabel: string;
  creditOnAccountLabel: string;
  fillRemainderTitle: string;
  paymentTotalTemplate: string;
  paymentTotalSuffix: string;
  paymentSumLabel: string;
  grandTotalLabel: string;
  splitMismatchTemplate: string;
  fillRemainderLabel: string;
  paidAmountAriaLabel: string;
  exactAmountLabel: string;
  totalsSummaryAriaTemplate: string;
  lineDiscountsTotalLabel: string;
  subtotalBeforeDiscountLabel: string;
  promoDiscountLabel: string;
  taxesLabelTemplate: string;
  noneOptionLabel: string;
  salesRepSuffix: string;
  outOfBranchTemplate: string;
  paymentMatchedLabel: string;
  paymentMismatchLabel: string;
  splitNoteLabel: string;
  couponPlaceholder: string;
  couponAriaLabel: string;
  paidAmountMixedLabel: string;
  paidAmountLabel: string;
  quickAmountsAriaLabel: string;
  clearButtonLabel: string;
  licenseLimitNote: string;
  /** قوائم العملاء */
  customerListAriaLabel: string;
  customerListTitle: string;
  recentCustomersAriaLabel: string;
  balanceTitle: string;
  creditLimitTitle: string;
  loyaltyPointsTitle: string;
  creditExceededTemplate: string;
  creditNearTemplate: string;
  taxNumberSuffix: string;
  paymentStatusLabels?: Record<string, string>;
  unavailableLabel: string;
  currentBalanceLabel: string;
  manualDeliveryNoteTemplate: string;
  deliveryCreatedTemplate: string;
  deliveryCreateError: string;
  followUpScheduledLabel: string;
  followUpScheduleError: string;
  /** مستند الفاتورة / المعاينة / التصدير */
  docTitleTemplate: string;
  docPreviewTitleTemplate: string;
  walkInDocLabel: string;
  excelColIdx: string;
  excelColProduct: string;
  excelColSku: string;
  excelColQty: string;
  excelColBoxes: string;
  excelColPrice: string;
  excelColDiscount: string;
  excelColTotal: string;
  whatsappTotalLabel: string;
  whatsappPaidLabel: string;
  whatsappRemainingLabel: string;
  whatsappThanksLabel: string;
  closeCustomerDialogAria: string;
  searchCustomerAriaLabel: string;
  customerTypeFilterLabel: string;
  customerStatusFilterLabel: string;
  customerPhoneHeader: string;
  /** حالة الوردية والمزيد */
  hoursAgoTemplate: string;
  minutesAgoTemplate: string;
  daysHoursTemplate: string;
  lessThanHourLabel: string;
  filterByUserAriaLabel: string;
  filterByBranchAriaLabel: string;
  fromDateAriaLabel: string;
  toDateAriaLabel: string;
  noBranchLabel: string;
  toneWarningTitle: string;
  toneWarningHint: string;
  toneLabel: string;
  caliberLabel: string;
  batchLabel: string;
  toneMixWarningNote: string;
  toneCancelLabel: string;
  toneContinueLabel: string;
  serialCloseAriaLabel: string;
  closeDialogAriaLabel: string;
  substituteCloseAriaLabel: string;
  scannerCloseAriaLabel: string;
  /** ولاء في PosPage */
  loyaltySelectCustomerFirst: string;
  loyaltyInvalidPoints: string;
  loyaltyNoPermission: string;
  loyaltyCancelled: string;
  loyaltyInsufficientTemplate: string;
  loyaltyAppliedTemplate: string;
  loyaltyVerifyError: string;
  serialTrackedNotifyTemplate: string;
  bulkAddedNotifyTemplate: string;
  returnedToOriginalUser: string;
  priceTierDefaults?: string[];
  /** خرائط تسميات قابلة للتخصيص لكل نشاط */
  deliveryStatusLabels?: Record<string, string>;
  activityTypeLabels?: Record<string, string>;
  statementTypeLabels?: Record<string, string>;
}

/** يستبدل متغيرات {name} داخل قوالب النصوص. */
export const posTpl = (template: string, vars: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (m, k) => String(vars[k] ?? m));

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
  deliveryAddressLabel: 'عنوان التسليم',
  deliveryCheckoutNote: 'يُنشأ أمر توصيل مرتبط بـ{invoice} عند الاعتماد (يظهر في وحدة التوصيلات). رسوم الشحن المدخلة أعلاه تُسجَّل كرسوم التوصيل.',
  repLabel: 'المندوب',
  itemsTotalLabel: 'إجمالي المنتجات',
  changeDueLabel: 'الباقي للعميل',
  remainingLabel: 'المتبقي (على الحساب)',
  finalTotalLabel: 'الإجمالي النهائي',
  startSaleLabel: 'ابدأ البيع',
  cartCompleteLabel: 'وإتمام البيع',
  discountedStockLabel: 'البيع المخفض',
  discountedStockHint: 'مخزون الفرز الثاني والبواقي له سعر وتكلفة منفصلان',
  cartPanelAria: 'السلة وإتمام البيع',
  cartCloseAria: 'إغلاق السلة',
  cartBackdropAria: 'إغلاق السلة وإتمام البيع',
  cartItemsCount: 'أصناف',
  successTotalLabel: 'الإجمالي',
  successPaidLabel: 'المدفوع',
  successChangeLabel: 'الباقي للعميل',
  successRemainingLabel: 'المتبقي',
  successStockNote: 'تم خصم الكميات من المخزن وتحديث حساب العميل آلياً.',
  thermalReceiptLabel: 'إيصال حراري',
  previewPrintLabel: 'معاينة وطباعة',
  closeLabel: 'إغلاق',
  heldTitle: 'الطلبات المعلّقة',
  heldEmpty: 'لا توجد طلبات معلّقة حالياً',
  heldNoMatch: 'لا توجد طلبات مطابقة للفلاتر',
  heldResumeLabel: 'استرجاع',
  heldResumeTitle: 'استرجاع الطلب إلى السلة',
  heldResumeHint: 'انتهت صلاحية الطلب المعلق',
  heldDeleteAria: 'حذف الطلب المعلق',
  heldStaleBadge: 'معلق منذ فترة',
  heldExpiringBadge: 'يقترب من انتهاء الصلاحية',
  heldExpiredBadge: 'منتهي الصلاحية — لا يمكن استرجاعه',
  heldExpiredTitle: 'انتهت صلاحية الطلب المعلق',
  heldManagedNote: ' — الطلبات الموسومة بموظف آخر تتطلب صلاحية إدارة الطلبات المعلقة',
  heldItemsTemplate: '{count} أصناف',
  heldCountTemplate: '{filtered} من {total} طلب',
  heldFilterStaff: 'كل الموظفين',
  heldFilterBranches: 'كل الفروع',
  heldNoBranch: 'بدون فرع',
  newCustomerTitle: 'إضافة عميل سريع',
  newCustomerNameLabel: 'اسم العميل *',
  newCustomerNamePlaceholder: 'مثال: أحمد محمد',
  newCustomerPhoneLabel: 'رقم الهاتف *',
  newCustomerTypeLabel: 'نوع العميل',
  newCustomerCreditLabel: 'حد الائتمان',
  newCustomerSaveLabel: 'حفظ واختيار العميل',
  openShiftTitle: 'فتح وردية كاشير',
  openShiftRegisterLabel: 'الخزينة / نقطة الكاشير',
  openShiftNoRegisters: 'لا توجد خزائن متاحة لهذا المستخدم',
  openShiftBalanceLabel: 'الرصيد الافتتاحي (نقدي)',
  openShiftConfirmLabel: 'فتح الوردية',
  closeShiftTitle: 'إقفال الوردية ومطابقة الصندوق',
  closeShiftNumberLabel: 'رقم الوردية',
  closeShiftOpeningLabel: 'الرصيد الافتتاحي',
  closeShiftCashSalesLabel: 'مبيعات نقدية',
  closeShiftCollectionsLabel: 'تحصيلات العملاء',
  closeShiftExpensesLabel: 'مصروفات / مرتجعات',
  closeShiftExpectedLabel: 'النقد المتوقع بالصندوق',
  closeShiftActualLabel: 'النقد الفعلي بعد العد',
  closeShiftDiffLabel: 'فرق الصندوق المحسوب:',
  closeShiftNotesLabel: 'ملاحظات الإقفال',
  closeShiftNotesPlaceholder: 'سبب العجز أو الزيادة، إن وجد...',
  closeShiftConfirmLabel: 'تأكيد الرصيد المحسوب وإغلاق الوردية',
  zReportLabel: 'طباعة تقرير Z (ملخص الوردية)',
  managerTitle: 'اعتماد مدير',
  managerHint: 'أدخل بيانات مدير (مستخدم يملك صلاحية إلغاء الفاتورة)',
  usernamePlaceholder: 'اسم المستخدم',
  passwordPlaceholder: 'كلمة المرور',
  cancelLabel: 'إلغاء',
  confirmLabel: 'تأكيد',
  busyLabel: 'جاري...',
  managerCredentialsRequired: 'يرجى إدخال اسم المستخدم وكلمة المرور',
  managerCredentialsInvalid: 'اسم المستخدم أو كلمة المرور غير صحيحة، أو لا تملك الصلاحية.',
  pinHint: 'أدخل رمز PIN (4-8 أرقام)',
  pinRequired: 'يرجى إدخال رمز PIN',
  pinInvalid: 'رمز PIN غير صحيح.',
  shortcutsTitle: 'اختصارات لوحة المفاتيح',
  discountedStockModalTitle: 'مخزون البيع المخفض',
  discountedStockModalHint: 'كل بند يُخصم من سجل الحجر وتُستخدم تكلفته وسعره المعتمدان.',
  discountedStockModalEmpty: 'لا توجد كميات مسعّرة للبيع المخفض في هذا المخزن.',
  serialTitle: 'الأرقام التسلسلية',
  serialHintTemplate: 'كل رقم تسلسلي يمثل وحدة مباعة واحدة. المتاح في المخزن: {count}',
  serialSearchPlaceholder: 'ابحث برقم تسلسلي / IMEI…',
  serialLoading: 'جارٍ تحميل الأرقام المتاحة…',
  serialEmptyNone: 'لا توجد أرقام تسلسلية متاحة في هذا المخزن — سجّلها من صفحة الأرقام التسلسلية.',
  serialEmptySearch: 'لا توجد نتائج مطابقة للبحث.',
  serialSelectedTemplate: '{count} وحدة محددة',
  serialAddTemplate: 'إضافة للسلة ({count})',
  serialLoadError: 'تعذر تحميل الأرقام التسلسلية المتاحة.',
  serialPickRequired: 'حدد رقماً تسلسلياً واحداً على الأقل.',
  serialReceivedTemplate: 'استُلم {date}',
  substituteTitle: 'استبدال الصنف ببديل',
  substituteHintTemplate: 'سيتم استبدال «{name}» بالمنتج المختار مع الحفاظ على الكمية والخصم الصفري.',
  substitutePickerLabel: 'اختيار المنتج البديل',
  substitutePlaceholder: 'ابحث عن المنتج البديل…',
  cameraTitle: 'مسح الباركود بالكاميرا',
  cameraHint: 'وجّه الكاميرا نحو الباركود — تتم الإضافة تلقائياً عند التعرف عليه.',
  cameraCloseLabel: 'إغلاق الماسح',
  cameraLastCode: 'آخر كود ممسوح:',
  cameraErrorUnsupported: 'متصفحك لا يدعم التعرف على الباركود بالكاميرا. استخدم باركود سلكي أو جهازاً يدعم هذه الميزة.',
  cameraErrorNoDevice: 'الكاميرا غير متاحة في هذا الجهاز أو المتصفح.',
  cameraErrorPermission: 'تم رفض إذن الكاميرا. اسمح بالوصول من إعدادات المتصفح ثم أعد المحاولة.',
  cameraErrorGeneric: 'تعذر تشغيل الكاميرا على هذا الجهاز.',
  profileTitlePrefix: 'ملف العميل',
  profileCodePrefix: 'كود:',
  openCustomerPageLabel: 'فتح صفحة العميل',
  openCrmLabel: 'متابعة CRM',
  closeProfileAria: 'إغلاق ملف العميل',
  balanceLabel: 'الرصيد',
  creditLimitLabel: 'حد الائتمان',
  pointsNoun: 'نقطة',
  tierPrefix: 'الشريحة:',
  earnedPrefix: 'إجمالي مكتسب',
  redeemedPrefix: 'مستبدل',
  notEnrolled: 'العميل غير مشترك في برنامج الولاء بعد.',
  statementTitle: 'كشف الحساب — فواتير وسدادات ومرتجعات',
  loadingLabel: 'جارٍ التحميل…',
  emptyMovements: 'لا توجد حركات مسجلة.',
  deliveriesTitle: 'طلبات التوصيل',
  newDeliveryLabel: 'توصيل جديد',
  deliveryAddressPlaceholder: 'عنوان التسليم',
  deliveryCityPlaceholder: 'المدينة',
  deliveryFeePlaceholder: 'رسوم التوصيل',
  createDeliveryLabel: 'إنشاء أمر التوصيل',
  noDeliveries: 'لا توجد طلبات توصيل لهذا العميل.',
  followUpTitle: 'متابعة المبيعات والاتصال',
  followUpSubjectLabel: 'موضوع المتابعة',
  followUpSubjectPlaceholder: 'موضوع المتابعة (مثال: الاتصال لتجديد الطلب)',
  scheduleFollowUpLabel: '+ جدولة متابعة',
  savingLabel: 'جارٍ الحفظ…',
  noActivities: 'لا توجد أنشطة متابعة مسجلة.',
  statusCompleted: 'مكتمل',
  statusCancelled: 'ملغي',
  statusScheduled: 'مجدول',
  debtorTag: 'مدين',
  creditorTag: 'دائن',
  balanceDueLabel: 'مديونية العميل',
  balanceDueHint: 'عليه مديونية',
  balanceCreditHint: 'له رصيد',
  balanceZeroHint: 'لا يوجد رصيد',
  availablePrefix: 'المتاح:',
  pointsAvailableLabel: 'نقاط متاحة',
  loadMoreCustomersLabel: 'تحميل المزيد من العملاء',
  recentCustomersLabel: 'الأخيرة:',
  profileOpenHint: 'فتح ملف العميل: كشف حساب، ولاء، توصيلات، ومتابعة',
  clearCustomerHint: 'إلغاء اختيار العميل والعودة للبيع النقدي',
  newCustomerSuffix: 'جديد',
  customerSearchFullPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود',
  selectTitle: 'اختيار عميل',
  selectCountTemplate: '{count} عميل',
  selectSearchPlaceholder: 'ابحث بالاسم أو الهاتف أو كود العميل',
  typeFilterAll: 'كل أنواع العملاء',
  statusFilterAll: 'كل الحالات',
  statusActiveLabel: 'نشط',
  statusInactiveLabel: 'موقوف',
  selectColType: 'النوع',
  selectColStatus: 'الحالة',
  selectColAction: 'الإجراء',
  selectEmpty: 'لا توجد عملاء مطابقة',
  selectEmptyHint: 'جرّب تغيير البحث أو الفلاتر.',
  selectRetry: 'إعادة المحاولة',
  selectLoading: 'جارٍ تحميل العملاء…',
  selectLoadError: 'تعذر تحميل قائمة العملاء.',
  selectPrev: 'السابق',
  selectNext: 'التالي',
  selectRangeTemplate: 'عرض {from}–{to} من {total}',
  selectPick: 'اختيار',
  selectSelected: 'محدد',
  loyaltyDiscountLabel: 'خصم نقاط الولاء',
  loyaltyPointsPlaceholder: 'عدد نقاط الولاء',
  loyaltyApplyLabel: 'تطبيق النقاط',
  loyaltyRedeemNoteTemplate: 'تُخصم عند حفظ {invoice}',
  warehousePrefix: 'المخزن:',
  sortNameLabel: 'ترتيب: الاسم',
  sortPriceAscLabel: 'الأرخص أولاً',
  sortPriceDescLabel: 'الأغلى أولاً',
  sortStockDescLabel: 'الأكثر رصيداً',
  filtersButtonLabel: 'فلاتر',
  stockExceededLabel: 'الكمية تتجاوز الرصيد المتاح',
  serialPendingLabel: 'الصنف يتتبع الأرقام التسلسلية ولم تُحدد بعد — أضفه من جديد لاختيارها',
  serialsCountTemplate: 'الأرقام التسلسلية ({count}):',
  costLabel: 'التكلفة:',
  marginLabel: 'هامش الربح:',
  lastPurchaseLabel: 'آخر شراء:',
  editLabel: 'تعديل',
  gridBlockedTemplate: 'تم استبعاد {count} {noun} لعدم توفر رصيد في المخزن المحدد.',
  gridOutOfStockTemplate: 'يوجد {count} {noun} بدون رصيد. هل تريد إضافتها مع السماح بالمخزون السالب؟',
  gridSingleOutOfStockTemplate: 'رصيد {name} غير متاح ({qty}). هل تريد إضافته مع السماح بالمخزون السالب؟',
  cannotAddTitle: 'لا يمكن الإضافة: لا يوجد رصيد متاح في المخزن المحدد',
  unavailableForSaleLabel: 'غير متاح للبيع',
  noStockLabel: 'لا يوجد رصيد متاح',
  lowStockLabelTemplate: 'رصيد منخفض · {qty}',
  resultsFooterTemplate: 'يعرض {shown} من {loaded} محمّل · الإجمالي {total} · المتبقي للتحميل {remaining}',
  selectedCountTemplate: 'تم تحديد {count} {noun}',
  selectVisibleLabel: 'تحديد المنتجات المعروضة',
  clearSelectionLabel: 'إلغاء التحديد',
  gridViewLabel: 'شبكة',
  tableViewLabel: 'جدول',
  gridViewTitleLabel: 'عرض شبكي Grid',
  gridViewAriaLabel: 'عرض شبكي',
  tableViewTitleLabel: 'عرض جدول كامل',
  tableViewAriaLabel: 'عرض جدول كامل',
  perUnitTemplate: 'لكل {unit}',
  colSelectLabel: 'تحديد',
  colCodeLabel: 'الكود',
  colDetailsLabel: 'التفاصيل',
  colUnitLabel: 'الوحدة',
  colPriceLabel: 'السعر',
  colStockLabel: 'المخزون',
  colActionLabel: 'الإجراء',
  boxPriceLabel: 'الكرتونة:',
  showMoreTemplate: 'عرض المزيد ({count} {noun} متبقي)',
  loadMoreProductsTemplate: 'تحميل المزيد من {noun} ({count} متبقي)',
  productsTableAriaLabel: 'جدول {noun} نقطة البيع',
  openingBalanceLabel: 'الرصيد الافتتاحي',
  unspecifiedLabel: 'غير محدد',
  moreOptionsLabel: 'المزيد',
  moreOptionsAriaLabel: 'المزيد من خيارات نقطة البيع',
  resetUserLabel: 'العودة للمستخدم الأصلي',
  enabledLabel: 'مفعل',
  disabledLabel: 'متوقف',
  shortcutsTitleLabel: 'عرض اختصارات لوحة المفاتيح (F1)',
  shortcutsAriaLabel: 'اختصارات لوحة المفاتيح (F1)',
  lineAriaTemplate: 'سطر السلة: {name}',
  selectLineLabel: 'تحديد السطر',
  unselectLineLabel: 'إلغاء تحديد السطر',
  substituteAriaTemplate: 'استبدال {name}',
  qtyDecreaseAriaLabel: 'إنقاص الكمية',
  qtyIncreaseAriaLabel: 'زيادة الكمية',
  qtyChangeAriaTemplate: 'تغيير الكمية للمنتج {name}',
  priceChangeAriaTemplate: 'تغيير السعر للمنتج {name}',
  priceTierTitleLabel: 'تثبيت / اختيار مستوى السعر',
  priceTierMenuTitle: 'تثبيت السعر للصنف',
  noPermissionPlaceholder: 'بدون صلاحية',
  noDiscountPermissionTitle: 'لا تملك صلاحية تطبيق خصم على الصنف',
  priorDiscountNoteLabel: 'خصم مسجل سابقاً — لا تملك صلاحية تعديله',
  baseUnitLabel: 'الوحدة الأساسية',
  lineDiscountAriaTemplate: 'خصم {noun} {name}',
  cartEmptyTitle: 'السلة فارغة',
  cartEmptyHint: 'انقر على أي صنف لإضافته، أو امسح الباركود',
  bulkEditTitle: 'تعديل جماعي',
  bulkEditDoneLabel: 'إنهاء التحديد',
  bulkDiscountPlaceholder: 'نسبة الخصم %',
  bulkDiscountAriaLabel: 'نسبة الخصم الجماعي',
  bulkDiscountApplyTitle: 'تطبيق نسبة الخصم على الأصناف المحددة',
  bulkApplyDiscountLabel: 'تطبيق خصم %',
  bulkDiscountNoPermissionTitle: 'لا تملك صلاحية الخصم',
  bulkDeleteSelectedLabel: 'حذف المحدد',
  bulkNoDiscountNote: 'لا تملك صلاحية تطبيق خصومات — الحذف الجماعي متاح فقط.',
  selectAllLabel: 'تحديد الكل',
  estimatedProfitLabel: 'الربح التقديري',
  costCoverageTemplate: ' (بيانات تكلفة لـ {covered}/{total} {noun})',
  undoRemovedTemplate: 'تم حذف {name} من السلة — تراجع',
  removedFallbackName: 'المنتج',
  clearSearchAriaLabel: 'مسح البحث',
  suggestionsAriaLabel: 'اقتراحات المنتجات',
  noSkuLabel: 'بدون SKU',
  warehouseFilterAriaLabel: 'اختيار المخزن',
  sortFilterAriaLabel: 'ترتيب المنتجات',
  filtersAdvancedTitle: 'فلاتر متقدمة (ماركة / فرز / مقاس / لون / متوفر)',
  gradeFilterAriaLabel: 'فلتر الفرز',
  sizeFilterAriaLabel: 'فلتر المقاس',
  colorFilterAriaLabel: 'فلتر اللون',
  supplierFilterAriaLabel: 'فلتر المورد',
  minPriceAriaLabel: 'أقل سعر',
  maxPriceAriaLabel: 'أعلى سعر',
  minPriceTitle: 'أقل سعر بيع',
  maxPriceTitle: 'أعلى سعر بيع',
  minPricePlaceholder: 'السعر من',
  maxPricePlaceholder: 'السعر إلى',
  minStockAriaLabel: 'أقل رصيد',
  maxStockAriaLabel: 'أعلى رصيد',
  minStockPlaceholder: 'الرصيد من',
  maxStockPlaceholder: 'الرصيد إلى',
  minStockTitle: 'أقل رصيد متاح في المخزن المحدد',
  maxStockTitle: 'أعلى رصيد متاح في المخزن المحدد',
  categoryAllTemplate: 'الكل ({count})',
  clearFiltersLabel: 'مسح الفلاتر',
  resultsCountTemplate: 'النتائج: {count} {noun}',
  noBrandLabel: 'بدون ماركة',
  paymentTypeLabels: { CASH: 'نقدي', CARD: 'بطاقة', BANK_TRANSFER: 'تحويل بنكي', CHEQUE: 'شيك', CREDIT: 'آجل', MIXED: 'دفع مختلط', WALLET: 'محفظة', ONLINE: 'أونلاين' },
  noDiscountPermissionNote: 'لا تملك صلاحية منح خصم — الحقل للعرض فقط.',
  discountTypeAriaLabel: 'نوع الخصم',
  percentDiscountTitle: 'خصم بنسبة مئوية',
  fixedDiscountTitle: 'خصم بمبلغ ثابت',
  quickPercentsAriaLabel: 'نسب خصم سريعة',
  taxPercentLabel: 'ضريبة %',
  deliveryCityAriaLabel: 'مدينة التسليم',
  bankAccountLabel: 'الحساب البنكي المستلم *',
  bankAccountPlaceholder: 'اختر الحساب البنكي',
  noBankAccountsNote: 'لا توجد حسابات بنكية متاحة؛ اختر وسيلة دفع أخرى.',
  cashLabel: 'نقداً',
  cardLabel: 'بطاقة',
  bankTransferLabel: 'تحويل بنكي',
  chequeLabel: 'شيك',
  creditOnAccountLabel: 'آجل (على الحساب)',
  fillRemainderTitle: 'تعبئة المتبقي على حساب العميل',
  paymentTotalTemplate: 'مجموع الدفع: {paid} / الإجمالي: {total}',
  paymentTotalSuffix: '',
  paymentSumLabel: 'مجموع الدفع:',
  grandTotalLabel: 'الإجمالي:',
  splitMismatchTemplate: 'يجب أن يساوي إجمالي {invoice} — لا يمكن اعتماد {invoice}',
  fillRemainderLabel: 'تعبئة المتبقي',
  paidAmountAriaLabel: 'المبلغ المدفوع',
  exactAmountLabel: 'بالضبط',
  totalsSummaryAriaTemplate: 'ملخص {invoice}',
  lineDiscountsTotalLabel: 'خصم المنتجات',
  subtotalBeforeDiscountLabel: 'المجموع قبل الخصم',
  promoDiscountLabel: 'خصم العروض والكوبون',
  taxesLabelTemplate: 'الضرائب ({percent}%)',
  noneOptionLabel: '— بدون —',
  salesRepSuffix: 'مندوب',
  outOfBranchTemplate: 'خارج نطاق الفرع: {branches}',
  paymentMatchedLabel: '✓ مطابق للإجمالي',
  paymentMismatchLabel: '⚠ الفرق: {diff}',
  splitNoteLabel: 'يُسجَّل الجزء المسدد فوراً، ويُضاف الجزء الآجل إلى رصيد العميل.',
  couponPlaceholder: 'رمز القسيمة',
  couponAriaLabel: 'رمز القسيمة',
  paidAmountMixedLabel: 'المبلغ المدفوع (يُحتسب من أطر الدفع):',
  paidAmountLabel: 'المبلغ المدفوع (F4):',
  quickAmountsAriaLabel: 'مبالغ دفع سريعة',
  clearButtonLabel: 'إفراغ',
  licenseLimitNote: 'تم بلوغ الحد الشهري المسموح من الفواتير في الترخيص؛ راجع الإدارة المركزية لرفع الحد.',
  customerListAriaLabel: 'عرض قائمة العملاء',
  customerListTitle: 'عرض جميع العملاء',
  recentCustomersAriaLabel: 'عملاء تم اختيارهم مؤخرًا خلال هذه الجلسة',
  balanceTitle: 'الرصيد الحالي للعميل',
  creditLimitTitle: 'الحد الائتماني والمتاح منه',
  loyaltyPointsTitle: 'نقاط الولاء المتاحة للاستبدال',
  creditExceededTemplate: 'تجاوز العميل حد الائتمان بمقدار {amount} {currency}.',
  creditNearTemplate: 'اقترب العميل من حد الائتمان: استُخدم {percent}٪، والمتاح {available} {currency}.',
  taxNumberSuffix: 'أو الرقم الضريبي',
  paymentStatusLabels: { PAID: 'مدفوعة', PARTIAL: 'جزئي', UNPAID: 'آجلة' },
  unavailableLabel: 'غير متاح',
  currentBalanceLabel: 'الرصيد الحالي',
  manualDeliveryNoteTemplate: 'أمر توصيل يدوي من {profile} في نقطة البيع',
  deliveryCreatedTemplate: 'تم إنشاء أمر التوصيل {number}',
  deliveryCreateError: 'تعذر إنشاء أمر التوصيل',
  followUpScheduledLabel: 'تمت جدولة متابعة العميل',
  followUpScheduleError: 'تعذر جدولة المتابعة',
  docTitleTemplate: 'فاتورة مبيعات {number}',
  docPreviewTitleTemplate: 'معاينة الفاتورة {number}',
  walkInDocLabel: 'عميل نقدي',
  excelColIdx: '#',
  excelColProduct: 'الصنف',
  excelColSku: 'الكود',
  excelColQty: 'الكمية',
  excelColBoxes: 'الكراتين',
  excelColPrice: 'سعر الوحدة',
  excelColDiscount: 'الخصم',
  excelColTotal: 'الإجمالي',
  whatsappTotalLabel: 'الإجمالي:',
  whatsappPaidLabel: 'المدفوع:',
  whatsappRemainingLabel: 'المتبقي:',
  whatsappThanksLabel: 'شكراً لتعاملكم معنا.',
  closeCustomerDialogAria: 'إغلاق نافذة اختيار العميل',
  searchCustomerAriaLabel: 'البحث عن عميل',
  customerTypeFilterLabel: 'نوع العميل',
  customerStatusFilterLabel: 'حالة العميل',
  customerPhoneHeader: 'الهاتف',
  hoursAgoTemplate: '{hours} ساعة',
  minutesAgoTemplate: 'أقل من ساعة',
  daysHoursTemplate: '{days} يوم {hours} ساعة',
  lessThanHourLabel: 'أقل من ساعة',
  filterByUserAriaLabel: 'تصفية حسب الموظف',
  filterByBranchAriaLabel: 'تصفية حسب الفرع',
  fromDateAriaLabel: 'من تاريخ',
  toDateAriaLabel: 'إلى تاريخ',
  noBranchLabel: 'بدون فرع',
  toneWarningTitle: 'تحذير: خلط نغمات ألوان مختلفة',
  toneWarningHint: 'الكمية المطلوبة ستُسحب من دفعات بنغمات أو عيارات مختلفة',
  toneLabel: 'نغمة',
  caliberLabel: 'عيار',
  batchLabel: 'دفعة',
  toneMixWarningNote: 'قد يؤدي خلط هذه الدفعات إلى تباين في لون البلاط عند التركيب في موقع العميل.',
  toneCancelLabel: 'إلغاء — مراجعة الكميات',
  toneContinueLabel: 'متابعة على مسؤوليتي',
  serialCloseAriaLabel: 'إغلاق',
  closeDialogAriaLabel: 'إغلاق النافذة',
  substituteCloseAriaLabel: 'إغلاق نافذة الاستبدال',
  scannerCloseAriaLabel: 'إغلاق الماسح',
  loyaltySelectCustomerFirst: 'اختر العميل قبل تطبيق نقاط الولاء',
  loyaltyInvalidPoints: 'أدخل عددًا صحيحًا موجبًا من النقاط، أو صفرًا لإلغاء الخصم',
  loyaltyNoPermission: 'لا تملك صلاحية استبدال نقاط الولاء',
  loyaltyCancelled: 'تم إلغاء خصم نقاط الولاء',
  loyaltyInsufficientTemplate: 'رصيد الولاء غير كافٍ: المتاح {available} نقطة',
  loyaltyAppliedTemplate: 'تم تطبيق خصم {amount} {currency} من النقاط؛ ستُخصم النقاط عند حفظ الفاتورة',
  loyaltyVerifyError: 'تعذر التحقق من رصيد نقاط الولاء',
  serialTrackedNotifyTemplate: '{count} {noun} يتتبع الأرقام التسلسلية — أضفها فردياً لاختيار الأرقام',
  bulkAddedNotifyTemplate: 'تمت إضافة {count} {noun} إلى السلة بنجاح',
  returnedToOriginalUser: 'تم العودة للمستخدم الأصلي',
  priceTierDefaults: ['سعر القطاعي (الأساسي)', 'سعر الجملة', 'سعر خاص / موزع', 'سعر مشاريع', 'سعر كبار العملاء'],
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
  heldTitle: 'المبيعات المعلّقة', heldEmpty: 'لا توجد مبيعات معلّقة حالياً', heldNoMatch: 'لا توجد مبيعات مطابقة للفلاتر',
  heldResumeTitle: 'استرجاع البيع إلى السلة', heldResumeHint: 'انتهت صلاحية البيع المعلق', heldDeleteAria: 'حذف البيع المعلق',
  heldExpiredTitle: 'انتهت صلاحية البيع المعلق', heldItemsTemplate: '{count} أصناف', heldCountTemplate: '{filtered} من {total} بيع',
  heldManagedNote: ' — المبيعات الموسومة بموظف آخر تتطلب صلاحية إدارة المبيعات المعلقة',
  newCustomerTitle: 'إضافة عميل / مقاول سريع', newCustomerNameLabel: 'اسم العميل / المقاول *', newCustomerTypeLabel: 'نوع العميل',
  newCustomerSaveLabel: 'حفظ واختيار العميل',
  customerTypeLabels: { RETAIL: 'عميل', CONTRACTOR: 'مقاول', WHOLESALE: 'مكتب / جملة', ENGINEER: 'مهندس' },
  managerHint: 'أدخل بيانات مدير (مستخدم يملك صلاحية إلغاء الفاتورة / إرجاع البضاعة)',
  profileTitlePrefix: 'ملف العميل / المقاول', statementTitle: 'كشف الحساب — فواتير ومقايسات',
  deliveriesTitle: 'طلبات التركيب والتوصيل', newDeliveryLabel: 'تركيب / توصيل جديد',
  deliveryAddressPlaceholder: 'عنوان التركيب / التوصيل', deliveryFeePlaceholder: 'رسوم التركيب / التوصيل',
  createDeliveryLabel: 'إنشاء أمر تركيب', noDeliveries: 'لا توجد طلبات تركيب أو توصيل لهذا العميل.',
  followUpTitle: 'متابعة المقايسات والاتصال', followUpSubjectPlaceholder: 'موضوع المتابعة (مثال: الاتصال لتجديد المقايسة)',
  notEnrolled: 'العميل / المقاول غير مشترك في برنامج الولاء بعد.',
  successStockNote: 'تم خصم الكميات من المخزن وتحديث حساب العميل آلياً.',
  debtorTag: 'مدين', creditorTag: 'دائن', balanceDueLabel: 'مبلغ على العميل', balanceDueHint: 'عليه مبلغ',
  availablePrefix: 'المتاح:', pointsAvailableLabel: 'نقاط متاحة', loadMoreCustomersLabel: 'تحميل المزيد من العملاء',
  recentCustomersLabel: 'الأخيرة:', profileOpenHint: 'فتح ملف العميل / المقاول: كشف حساب، ولاء، تركيب، ومتابعة',
  clearCustomerHint: 'إلغاء اختيار العميل والعودة للبيع النقدي', newCustomerSuffix: 'جديد',
  customerSearchFullPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود',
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
  heldTitle: 'الطلبات المعلّقة', heldEmpty: 'لا توجد طلبات معلّقة حالياً', heldNoMatch: 'لا توجد طلبات مطابقة للفلاتر',
  heldCountTemplate: '{filtered} من {total} طلب',
  newCustomerTitle: 'إضافة عميل سريع', newCustomerNameLabel: 'اسم العميل *', newCustomerTypeLabel: 'نوع العميل',
  customerTypeLabels: { RETAIL: 'عميل', CONTRACTOR: 'مقاول', WHOLESALE: 'شركة', ENGINEER: 'مصمم' },
  profileTitlePrefix: 'ملف العميل', statementTitle: 'كشف الحساب — فواتير وسدادات ومرتجعات',
  deliveriesTitle: 'طلبات التوصيل والتركيب', newDeliveryLabel: 'توصيل / تركيب جديد',
  createDeliveryLabel: 'إنشاء أمر توصيل', followUpTitle: 'متابعة العميل والاتصال',
  notEnrolled: 'العميل غير مشترك في برنامج الولاء بعد.',
  debtorTag: 'مدين', creditorTag: 'دائن', balanceDueLabel: 'مديونية العميل', balanceDueHint: 'عليه مديونية',
  balanceCreditHint: 'له رصيد', balanceZeroHint: 'لا يوجد رصيد',
  availablePrefix: 'المتاح:', pointsAvailableLabel: 'نقاط متاحة', loadMoreCustomersLabel: 'تحميل المزيد من العملاء',
  recentCustomersLabel: 'الأخيرة:', profileOpenHint: 'فتح ملف العميل: كشف حساب، ولاء، توصيلات، ومتابعة',
  clearCustomerHint: 'إلغاء اختيار العميل والعودة للبيع النقدي', newCustomerSuffix: 'جديد',
  customerSearchFullPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود',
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
  heldTitle: 'أوامر التوريد المعلّقة', heldEmpty: 'لا توجد أوامر توريد معلّقة حالياً', heldNoMatch: 'لا توجد أوامر مطابقة للفلاتر',
  heldResumeTitle: 'استرجاع الطلب إلى السلة', heldResumeHint: 'انتهت صلاحية الطلب المعلق', heldDeleteAria: 'حذف الطلب المعلق',
  heldExpiredTitle: 'انتهت صلاحية الطلب المعلق', heldItemsTemplate: '{count} منتجات', heldCountTemplate: '{filtered} من {total} طلب',
  heldManagedNote: ' — الطلبات الموسومة بموظف آخر تتطلب صلاحية إدارة الطلبات المعلقة',
  newCustomerTitle: 'إضافة عميل توريد سريع', newCustomerNameLabel: 'اسم العميل / التاجر *', newCustomerTypeLabel: 'نوع العميل',
  newCustomerSaveLabel: 'حفظ واختيار العميل',
  customerTypeLabels: { RETAIL: 'تاجر', CONTRACTOR: 'مقاول', WHOLESALE: 'موزع', ENGINEER: 'شركة' },
  managerHint: 'أدخل بيانات مدير (مستخدم يملك صلاحية إلغاء الطلب)',
  profileTitlePrefix: 'ملف عميل التوريد', statementTitle: 'كشف الحساب — أوامر وسدادات',
  deliveriesTitle: 'طلبات الشحن', newDeliveryLabel: 'شحنة جديدة',
  deliveryAddressPlaceholder: 'عنوان الشحن', deliveryCityPlaceholder: 'المدينة / المنطقة', deliveryFeePlaceholder: 'تكلفة الشحن',
  createDeliveryLabel: 'إنشاء أمر شحن', noDeliveries: 'لا توجد طلبات شحن لهذا العميل.',
  followUpTitle: 'متابعة التوريد والاتصال', followUpSubjectPlaceholder: 'موضوع المتابعة (مثال: الاتصال لتجديد الطلب)',
  notEnrolled: 'العميل غير مشترك في برنامج الولاء بعد.',
  debtorTag: 'مدين', creditorTag: 'دائن', balanceDueLabel: 'مديونية عميل التوريد', balanceDueHint: 'عليه مديونية',
  balanceCreditHint: 'له رصيد', balanceZeroHint: 'لا يوجد رصيد',
  availablePrefix: 'المتاح:', pointsAvailableLabel: 'نقاط متاحة', loadMoreCustomersLabel: 'تحميل المزيد من العملاء',
  recentCustomersLabel: 'الأخيرة:', profileOpenHint: 'فتح ملف عميل التوريد: كشف حساب، ولاء، شحن، ومتابعة',
  clearCustomerHint: 'إلغاء اختيار العميل والعودة للطلب النقدي', newCustomerSuffix: 'جديد',
  customerSearchFullPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود',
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
  heldTitle: 'الطلبات المعلّقة', heldEmpty: 'لا توجد طلبات معلّقة حالياً', heldNoMatch: 'لا توجد طلبات مطابقة للفلاتر',
  heldResumeTitle: 'استرجاع الطلب إلى السلة', heldResumeHint: 'انتهت صلاحية الطلب المعلق', heldDeleteAria: 'حذف الطلب المعلق',
  heldExpiredTitle: 'انتهت صلاحية الطلب المعلق', heldItemsTemplate: '{count} أصناف', heldCountTemplate: '{filtered} من {total} طلب',
  heldManagedNote: ' — الطلبات الموسومة بموظف آخر تتطلب صلاحية إدارة الطلبات المعلقة',
  newCustomerTitle: 'تسجيل ضيف سريع', newCustomerNameLabel: 'اسم الضيف *', newCustomerNamePlaceholder: 'مثال: أحمد',
  newCustomerPhoneLabel: 'رقم الهاتف *', newCustomerTypeLabel: 'نوع الضيف',
  newCustomerSaveLabel: 'حفظ واختيار الضيف',
  customerTypeLabels: { RETAIL: 'زبون عادي', CONTRACTOR: 'شركة / حجز', WHOLESALE: 'زبون دائم', ENGINEER: 'ضيف مميز' },
  managerHint: 'أدخل بيانات مدير (مستخدم يملك صلاحية إلغاء الطلب)',
  profileTitlePrefix: 'ملف الضيف', statementTitle: 'كشف حساب الضيف — طلبات وسدادات',
  deliveriesTitle: 'طلبات الدليفري', newDeliveryLabel: 'دليفري جديد',
  deliveryAddressPlaceholder: 'عنوان التوصيل', deliveryFeePlaceholder: 'رسوم التوصيل',
  createDeliveryLabel: 'إنشاء طلب توصيل', noDeliveries: 'لا توجد طلبات توصيل لهذا الضيف.',
  followUpTitle: 'متابعة الضيف والاتصال', followUpSubjectPlaceholder: 'موضوع المتابعة (مثال: الاتصال بالضيف)',
  notEnrolled: 'الضيف غير مشترك في برنامج الولاء بعد.',
  successStockNote: 'تم خصم الأصناف من المنيو وتحديث حساب الضيف آلياً.',
  debtorTag: 'عليه', creditorTag: 'له', balanceDueLabel: 'حساب الضيف', balanceDueHint: 'عليه حساب',
  balanceCreditHint: 'له رصيد', balanceZeroHint: 'لا يوجد حساب',
  availablePrefix: 'المتاح:', pointsAvailableLabel: 'نقاط متاحة', loadMoreCustomersLabel: 'تحميل المزيد من الضيوف',
  recentCustomersLabel: 'الأخيرة:', profileOpenHint: 'فتح ملف الضيف: كشف حساب، نقاط، توصيل، ومتابعة',
  clearCustomerHint: 'إلغاء اختيار الضيف والعودة للطلب النقدي', newCustomerSuffix: 'جديد',
  customerSearchFullPlaceholder: 'ابحث بالاسم أو الهاتف',
};

/** نشاط مخصص — يعتمد على النصوص العامة مع تسميات محايدة. */
POS_ACTIVITY_COPY.custom = {
  ...POS_DEFAULT_COPY,
  heldTitle: 'العناصر المعلّقة', heldEmpty: 'لا توجد عناصر معلّقة حالياً', heldNoMatch: 'لا توجد عناصر مطابقة للفلاتر',
  heldCountTemplate: '{filtered} من {total} عنصر', heldItemsTemplate: '{count} عناصر',
  newCustomerTitle: 'إضافة عميل سريع', profileTitlePrefix: 'ملف العميل',
  deliveriesTitle: 'طلبات التوصيل', followUpTitle: 'متابعة العميل والاتصال',
  debtorTag: 'مدين', creditorTag: 'دائن', balanceDueLabel: 'مديونية العميل', balanceDueHint: 'عليه مديونية',
  balanceCreditHint: 'له رصيد', balanceZeroHint: 'لا يوجد رصيد',
  availablePrefix: 'المتاح:', pointsAvailableLabel: 'نقاط متاحة', loadMoreCustomersLabel: 'تحميل المزيد من العملاء',
  recentCustomersLabel: 'الأخيرة:', profileOpenHint: 'فتح ملف العميل: كشف حساب، ولاء، توصيلات، ومتابعة',
  clearCustomerHint: 'إلغاء اختيار العميل والعودة للبيع النقدي', newCustomerSuffix: 'جديد',
  customerSearchFullPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود',
};

/** تسميات مودال اختيار العميل لكل نشاط. */
Object.assign(POS_ACTIVITY_COPY.ceramics, {
  selectTitle: 'اختيار عميل / مقاول', selectCountTemplate: '{count} عميل',
  selectSearchPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود', typeFilterAll: 'كل الأنواع',
  selectEmpty: 'لا توجد عملاء / مقاولين مطابقين',
});
Object.assign(POS_ACTIVITY_COPY.showroom, {
  selectTitle: 'اختيار عميل', selectCountTemplate: '{count} عميل',
  selectSearchPlaceholder: 'ابحث بالاسم أو الهاتف أو الموديل', typeFilterAll: 'كل الأنواع',
});
Object.assign(POS_ACTIVITY_COPY.manufacturing, {
  selectTitle: 'اختيار عميل / تاجر', selectCountTemplate: '{count} عميل',
  selectSearchPlaceholder: 'ابحث بالاسم أو الهاتف أو الكود', typeFilterAll: 'كل الأنواع',
  selectEmpty: 'لا يوجد عملاء مطابقون',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  selectTitle: 'اختيار ضيف', selectCountTemplate: '{count} ضيف',
  selectSearchPlaceholder: 'ابحث بالاسم أو الهاتف', typeFilterAll: 'كل أنواع الضيوف',
  selectEmpty: 'لا يوجد ضيوف مطابقون', selectEmptyHint: 'جرّب تغيير البحث أو الفلاتر.',
});
Object.assign(POS_ACTIVITY_COPY.custom, {
  selectTitle: 'اختيار عميل', selectCountTemplate: '{count} عميل',
});

/** تسميات المستند الأساسية لكل نشاط — فاتورة / طلب. */
Object.assign(POS_ACTIVITY_COPY.ceramics, {
  invoiceLabel: 'الفاتورة', invoiceDiscountLabel: 'خصم الفاتورة', adjustmentsTitle: 'تعديلات الفاتورة',
  successTitle: 'تم إصدار الفاتورة بنجاح', invoiceNumberLabel: 'رقم الفاتورة', voidInvoiceLabel: 'إلغاء هذه الفاتورة',
  notesAriaLabel: 'ملاحظات الفاتورة', notesPlaceholder: 'ملاحظات على الفاتورة (اختياري)...',
  checkoutLabel: 'اعتماد وحفظ الفاتورة (F9)', cartTitle: 'سلة البيع', walkInLabel: 'عميل نقدي',
  directSaleBadge: 'بيع نقدي مباشر', successStockNote: 'تم خصم الكميات من المخزن وتحديث حساب العميل آلياً.',
});
Object.assign(POS_ACTIVITY_COPY.showroom, {
  invoiceLabel: 'الفاتورة', invoiceDiscountLabel: 'خصم الفاتورة', adjustmentsTitle: 'تعديلات الفاتورة',
  successTitle: 'تم إصدار الفاتورة بنجاح', invoiceNumberLabel: 'رقم الفاتورة', voidInvoiceLabel: 'إلغاء هذه الفاتورة',
  notesAriaLabel: 'ملاحظات الفاتورة', notesPlaceholder: 'ملاحظات على الفاتورة (اختياري)...',
  checkoutLabel: 'اعتماد وحفظ الفاتورة (F9)', cartTitle: 'سلة البيع', walkInLabel: 'عميل نقدي',
  directSaleBadge: 'بيع نقدي مباشر',
});
Object.assign(POS_ACTIVITY_COPY.manufacturing, {
  invoiceLabel: 'الطلب', invoiceDiscountLabel: 'خصم الطلب', adjustmentsTitle: 'تعديلات الطلب',
  successTitle: 'تم حفظ الطلب بنجاح', invoiceNumberLabel: 'رقم الطلب', voidInvoiceLabel: 'إلغاء هذا الطلب',
  notesAriaLabel: 'ملاحظات الطلب', notesPlaceholder: 'ملاحظات على الطلب (اختياري)...',
  checkoutLabel: 'اعتماد الطلب (F9)', cartTitle: 'سلة الطلب', walkInLabel: 'عميل نقدي',
  directSaleBadge: 'طلب نقدي مباشر',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  invoiceLabel: 'الطلب', invoiceDiscountLabel: 'خصم الطلب', adjustmentsTitle: 'تعديلات الطلب',
  successTitle: 'تم إرسال الطلب بنجاح', invoiceNumberLabel: 'رقم الطلب', voidInvoiceLabel: 'إلغاء هذا الطلب',
  notesAriaLabel: 'ملاحظات الطلب', notesPlaceholder: 'ملاحظات على الطلب (مثال: بدون بصل)...',
  checkoutLabel: 'إرسال الطلب (F9)', cartTitle: 'طلب الضيف', walkInLabel: 'ضيف نقدي',
  directSaleBadge: 'طلب نقدي مباشر',
});
Object.assign(POS_ACTIVITY_COPY.custom, {
  invoiceLabel: 'المستند', invoiceDiscountLabel: 'الخصم', adjustmentsTitle: 'التعديلات',
  successTitle: 'تم الحفظ بنجاح', invoiceNumberLabel: 'الرقم', voidInvoiceLabel: 'إلغاء هذا المستند',
  notesAriaLabel: 'ملاحظات', notesPlaceholder: 'ملاحظات (اختياري)...',
  checkoutLabel: 'حفظ (F9)', cartTitle: 'السلة', walkInLabel: 'عميل نقدي',
  directSaleBadge: 'بيع نقدي مباشر',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  loyaltyDiscountLabel: 'خصم نقاط الضيف', loyaltyPointsPlaceholder: 'عدد نقاط الضيف',
});
Object.assign(POS_ACTIVITY_COPY.manufacturing, {
  warehousePrefix: 'موقع التخزين:', sortStockDescLabel: 'الأكثر رصيداً',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  warehousePrefix: 'موقع التحضير:', sortStockDescLabel: 'الأكثر طلباً',
});
Object.assign(POS_ACTIVITY_COPY.ceramics, {
  warehousePrefix: 'المخزن:', sortStockDescLabel: 'الأكثر رصيداً',
});
Object.assign(POS_ACTIVITY_COPY.custom, {
  warehousePrefix: 'المخزن:', sortStockDescLabel: 'الأكثر رصيداً',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  serialPendingLabel: 'الصنف يتتبع الأرقام التسلسلية ولم تُحدد بعد — أعد إضافته لاختيارها',
});
Object.assign(POS_ACTIVITY_COPY.custom, {
  serialPendingLabel: 'الصنف يتتبع الأرقام التسلسلية ولم تُحدد بعد — أعد إضافته لاختيارها',
});

/** تخصيصات إضافية للأنشطة الخمسة — السلة والدفع والفلاتر. */
Object.assign(POS_ACTIVITY_COPY.ceramics, {
  cartEmptyTitle: 'المقايسة فارغة', cartEmptyHint: 'امسح الباركود أو اختر بلاطة من المعرض',
  bulkEditTitle: 'تعديل جماعي للمقايسة', estimatedProfitLabel: 'ربح المقايسة التقديري',
  paymentSumLabel: 'مجموع الدفع:', grandTotalLabel: 'إجمالي الفاتورة:',
  splitNoteLabel: 'يُسجَّل الجزء المسدد فوراً، ويُضاف الباقي لمديونية العميل.',
  lineDiscountsTotalLabel: 'خصم البنود', subtotalBeforeDiscountLabel: 'المجموع قبل الخصم',
  promoDiscountLabel: 'خصم العروض والكوبون',
});
Object.assign(POS_ACTIVITY_COPY.showroom, {
  cartEmptyTitle: 'العرض فارغ', cartEmptyHint: 'امسح الباركود أو اختر قطعة من المعرض',
  bulkEditTitle: 'تعديل جماعي للعرض',
  paymentSumLabel: 'مجموع الدفع:', grandTotalLabel: 'إجمالي الفاتورة:',
});
Object.assign(POS_ACTIVITY_COPY.manufacturing, {
  cartEmptyTitle: 'الطلب فارغ', cartEmptyHint: 'ابحث عن منتج أو امسح الكود لإضافته',
  bulkEditTitle: 'تعديل جماعي للطلب', estimatedProfitLabel: 'هامش الطلب التقديري',
  paymentSumLabel: 'مجموع السداد:', grandTotalLabel: 'إجمالي الطلب:',
  splitNoteLabel: 'يُسجَّل الجزء المسدد فوراً، ويُضاف الباقي لمديونية العميل.',
  creditOnAccountLabel: 'آجل (على حساب العميل)',
  lineDiscountsTotalLabel: 'خصم البنود', promoDiscountLabel: 'خصم العروض',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  cartEmptyTitle: 'الطلب فارغ', cartEmptyHint: 'اختر صنفاً من المنيو لإضافته للطلب',
  bulkEditTitle: 'تعديل جماعي للطلب', estimatedProfitLabel: 'ربح الطلب التقديري',
  paymentSumLabel: 'مجموع الدفع:', grandTotalLabel: 'إجمالي الحساب:',
  splitNoteLabel: 'يُسجَّل الجزء المدفوع فوراً، ويُضاف الباقي لحساب الضيف.',
  creditOnAccountLabel: 'آجل (على حساب الضيف)',
  bankAccountLabel: 'الحساب المستلم *', cashLabel: 'كاش', cardLabel: 'فيزا / بطاقة',
  lineDiscountsTotalLabel: 'خصم الأصناف', promoDiscountLabel: 'خصم العروض',
  suggestionsAriaLabel: 'اقتراحات المنيو', categoryAllTemplate: 'الكل ({count})',
  customerPhoneHeader: 'الجوال',
});
Object.assign(POS_ACTIVITY_COPY.custom, {
  cartEmptyTitle: 'السلة فارغة', cartEmptyHint: 'امسح الباركود أو اختر صنفاً لإضافته',
});

/** تخصيص مستند البيع لكل نشاط. */
Object.assign(POS_ACTIVITY_COPY.ceramics, {
  docTitleTemplate: 'فاتورة مبيعات {number}', docPreviewTitleTemplate: 'معاينة الفاتورة {number}',
  walkInDocLabel: 'عميل نقدي', excelColBoxes: 'الكراتين', excelColProduct: 'البلاط / الصنف',
});
Object.assign(POS_ACTIVITY_COPY.showroom, {
  docTitleTemplate: 'فاتورة مبيعات {number}', docPreviewTitleTemplate: 'معاينة الفاتورة {number}',
  walkInDocLabel: 'عميل نقدي', excelColBoxes: 'الكراتين', excelColProduct: 'القطعة / الصنف',
});
Object.assign(POS_ACTIVITY_COPY.manufacturing, {
  docTitleTemplate: 'أمر بيع {number}', docPreviewTitleTemplate: 'معاينة أمر البيع {number}',
  walkInDocLabel: 'عميل نقدي', excelColBoxes: 'العبوات', excelColProduct: 'المنتج',
});
Object.assign(POS_ACTIVITY_COPY.restaurant, {
  docTitleTemplate: 'فاتورة طلب {number}', docPreviewTitleTemplate: 'معاينة الطلب {number}',
  walkInDocLabel: 'ضيف نقدي', excelColBoxes: 'الوجبات', excelColProduct: 'الصنف / الطبق',
  whatsappThanksLabel: 'شكراً لزيارتكم.',
});
Object.assign(POS_ACTIVITY_COPY.custom, {
  docTitleTemplate: 'مستند بيع {number}', docPreviewTitleTemplate: 'معاينة المستند {number}',
});
