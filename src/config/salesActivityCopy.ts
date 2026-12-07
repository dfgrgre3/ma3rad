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
  // ── Form modal ──
  formTitleNew: string;
  formTitleEdit: string;
  formCustomerLabel: string;
  formCustomerEmpty: string;
  formWarehouseLabel: string;
  formWarehouseEmpty: string;
  formDeliveryLabel: string;
  formRepLabel: string;
  formRepEmpty: string;
  repBadgeSuffix: string;
  repOutOfBranchTemplate: string;
  formItemsAria: string;
  formColProduct: string;
  formLinePickerAriaTemplate: string;
  formColQtyUnit: string;
  formQtyAriaTemplate: string;
  formUnitAriaTemplate: string;
  formColUnitPrice: string;
  formColLineDiscount: string;
  formColAvailable: string;
  formAddLine: string;
  formDiscountLabel: string;
  formTaxLabel: string;
  formShippingLabel: string;
  formNotesLabel: string;
  formNotesPlaceholder: string;
  formTotalLabel: string;
  creditTitle: string;
  creditWithin: string;
  creditExceeded: string;
  creditLimitLabel: string;
  creditBalanceLabel: string;
  creditAvailableLabel: string;
  creditAfterOrderLabel: string;
  creditWarnText: string;
  extraFieldsTitle: string;
  saveEditLabel: string;
  saveNewLabel: string;
  // ── Delivery modal ──
  deliveryTitleTemplate: string;
  deliveryHint: string;
  deliveryItemsAria: string;
  deliveryColRequired: string;
  deliveryColDeliveredBefore: string;
  deliveryColRemaining: string;
  deliveryColNow: string;
  deliveryDeliverAll: string;
  deliveryBatchTotal: string;
  deliveryNotesLabel: string;
  deliveryNotesPlaceholder: string;
  deliverySaveLabel: string;
  // ── Convert-to-invoice modal ──
  convertTitleTemplate: string;
  convertOrderValue: string;
  convertDepositTemplate: string;
  convertPayLabel: string;
  payCreditFull: string;
  payCashFull: string;
  payCard: string;
  payBank: string;
  convertNewPaymentLabel: string;
  convertNotesLabel: string;
  convertNotesPlaceholder: string;
  convertWarning: string;
  convertSubmitLabel: string;
  // ── Timeline modal ──
  timelineTitleTemplate: string;
  timelineDeliverySuffix: string;
  stagesTitle: string;
  stageReceived: string;
  stageReviewed: string;
  stagePlanning: string;
  stageProducing: string;
  stageQuality: string;
  stageReadyShip: string;
  stageShipped: string;
  stageDelivered: string;
  stageInvoiced: string;
  stageCollected: string;
  coverageTemplate: string;
  allStagesDone: string;
  viewProductionLink: string;
  complaintLink: string;
  updateDeliveryBtn: string;
  addNoteBtn: string;
  sendProductionBtn: string;
  timelineHistoryEmpty: string;
  historyFromLabel: string;
  historyByLabel: string;
  // ── Detail modal / page ──
  detailTitleTemplate: string;
  infoCustomer: string;
  infoExpectedDelivery: string;
  infoNoInvoice: string;
  infoInvoiceSubTemplate: string;
  infoDeliveryPct: string;
  infoValue: string;
  infoLinesCountTemplate: string;
  infoCollected: string;
  finPaidFull: string;
  finPartial: string;
  finNone: string;
  infoRemaining: string;
  finBalancePaid: string;
  finOwed: string;
  infoOpsStatus: string;
  opsDeliveredFull: string;
  opsDeliveredPartial: string;
  opsNotStarted: string;
  opsInvoicedTemplate: string;
  opsNotInvoiced: string;
  detailItemsAria: string;
  colProduct: string;
  colQty: string;
  colDelivered: string;
  colRemainingShortTemplate: string;
  colBoxes: string;
  colPrice: string;
  colDiscount: string;
  actPrintDoc: string;
  actShareDoc: string;
  actTimelineDoc: string;
  actDeliverDoc: string;
  actHold: string;
  actResumeConfirmed: string;
  actResumeProcessing: string;
  actReady: string;
  actUnready: string;
  actReschedule: string;
  actNote: string;
  actDuplicate: string;
  actProduction: string;
  actConvertDoc: string;
  actCancelOrder: string;
  actDeleteCancelled: string;
  // ── Detail page extras ──
  pageTitleDoc: string;
  pageTitleDocGeneric: string;
  backToOrders: string;
  backToOrdersShort: string;
  errorNotFound: string;
  loadError: string;
  whatsappTextTemplate: string;
  exportSingleTitleTemplate: string;
  exportSingleSubtitleTemplate: string;
  exportPreviewTemplate: string;
  exportColProduct: string;
  exportColQty: string;
  exportColDelivered: string;
  exportColPrice: string;
  exportColDisc: string;
  tabOverview: string;
  tabAttachments: string;
  tabApprovals: string;
  tabRelated: string;
  tabHistory: string;
  tabComments: string;
  infoSubtotal: string;
  infoTax: string;
  infoShipping: string;
  infoOrderNotes: string;
  infoDeliveryNotes: string;
  linkDocPlaceholder: string;
  linkDocButton: string;
  attachmentsEmptyTemplate: string;
  unlinkDocButton: string;
  approvalsDenied: string;
  approvalsEmpty: string;
  approvalValueTemplate: string;
  approvalNotePrefix: string;
  relatedEmpty: string;
  historyEmpty: string;
  systemUser: string;
  commentPlaceholder: string;
  commentAddButton: string;
  commentsEmpty: string;
  commentUserFallback: string;
  commentEditedSuffix: string;
  commentEditButton: string;
  commentDeleteButton: string;
  commentSaveButton: string;
  commentCancelButton: string;
  commentDeleteConfirm: string;
  relatedKindQuotation: string;
  relatedKindInvoice: string;
  relatedKindDelivery: string;
  relatedKindProduction: string;
  // ── Toasts / confirms ──
  toastLoadDataError: string;
  cancelConfirmTemplate: string;
  deleteCancelledConfirmTemplate: string;
  toastSelectCustomer: string;
  toastSelectWarehouse: string;
  toastAddLine: string;
  toastCreditConfirmTemplate: string;
  toastSaveError: string;
  toastStatusUpdated: string;
  toastCancelledSuccess: string;
  toastDeletedCancelled: string;
  toastDeliveryQty: string;
  toastDeliverySaved: string;
  toastDeliveryError: string;
  toastInvoiceIssuedTemplate: string;
  toastInvoiceError: string;
  toastDeliveryDateSaved: string;
  toastDeliveryDateError: string;
  toastNoteSaved: string;
  toastNoteError: string;
  toastDuplicatedTemplate: string;
  toastDuplicateError: string;
  toastProductionCreatedTemplate: string;
  toastProductionSkippedTemplate: string;
  toastProductionFailed: string;
  toastNoLines: string;
  toastCommentAdded: string;
  toastCommentEditError: string;
  toastCommentDeleteError: string;
  toastLinkDocSuccess: string;
  toastLinkDocError: string;
  toastUnlinkDocSuccess: string;
  toastUnlinkDocError: string;
  fieldsColumnHeader: string;
  paginationTemplate: string;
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
  exportTitle: string;
  exportSubtitleTemplate: string;
  exportPreviewTitle: string;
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
  // ── Page extras ──
  reconciliationButton: string;
  taxWarningTemplate: string;
  reasonsNetLabel: string;
  paginationTemplate: string;
  // ── Toasts ──
  toastLoadError: string;
  toastSelectInvoice: string;
  toastSelectQty: string;
  toastOverQtyTemplate: string;
  toastMissingSerialsTemplate: string;
  toastExchangeNeedItems: string;
  toastSaveError: string;
  defaultReturnReason: string;
  // ── Return modal table ──
  itemsAria: string;
  colProduct: string;
  colSold: string;
  colPrevReturned: string;
  colReturnable: string;
  colUnitPrice: string;
  colReturnQty: string;
  colBoxes: string;
  reasonPlaceholder: string;
  colDisposition: string;
  colTotal: string;
  dispRestock: string;
  dispSpecial: string;
  dispQuarantine: string;
  dispDamaged: string;
  specialStockTagTemplate: string;
  regularStockTag: string;
  serialNoneText: string;
  serialUnitSuffix: string;
  qtyAriaTemplate: string;
  unitAriaTemplate: string;
  exchangeTableAria: string;
  exchangeColProduct: string;
  exchangeColQty: string;
  exchangeColPrice: string;
  // ── Detail modal ──
  detailTitleTemplate: string;
  detailOriginalInvoiceLabel: string;
  detailInfoCustomer: string;
  detailInfoNet: string;
  detailInfoTax: string;
  detailInfoGross: string;
  detailInfoCashBalance: string;
  detailInfoRefundMethod: string;
  detailReasonPrefix: string;
  detailItemsAria: string;
  detailPrintLabel: string;
  taxUnrecordedLong: string;
  grossUnknownLong: string;
  // ── Restore banner (recipe ingredients) ──
  restoreBannerTemplate: string;
  restoreBannerOpenTemplate: string;
  restoreIgnoreLabel: string;
  restoreHintTemplate: string;
  restoreOpenOrderTemplate: string;
  // ── Historical reconciliation panel ──
  histTitle: string;
  histDesc: string;
  histRefresh: string;
  histSaveReview: string;
  histEmpty: string;
  histTaxBadge: string;
  histReviewFirstError: string;
  histFormIncompleteError: string;
  histApprovedTemplate: string;
  histReviewSaved: string;
  histNetLabel: string;
  histTaxLabel: string;
  histGrossLabel: string;
  histCashLabel: string;
  histBalanceLabel: string;
  histInvoiceTotalLabel: string;
  histLedgerLabel: string;
  histNoEntry: string;
  histCurrentBalanceLabel: string;
  histInvoiceRemainingLabel: string;
  histCashBalanceLabel: string;
  histShiftRefundsLabel: string;
  histLedgerLinesLabel: string;
  histMismatchWarning: string;
  histCashInput: string;
  histBalanceInput: string;
  histTaxQuestion: string;
  histTaxPlaceholder: string;
  histTaxYes: string;
  histTaxNo: string;
  histNotesLabel: string;
  histApproveButton: string;
  histApproving: string;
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
    formTitleNew: 'إنشاء طلب حجز بضاعة',
    formTitleEdit: 'تعديل طلب حجز',
    formCustomerLabel: 'العميل *',
    formCustomerEmpty: '— اختر العميل —',
    formWarehouseLabel: 'المخزن *',
    formWarehouseEmpty: '— اختر المخزن —',
    formDeliveryLabel: 'تاريخ التسليم المتوقع',
    formRepLabel: 'المندوب',
    formRepEmpty: '— بدون —',
    repBadgeSuffix: 'مندوب',
    repOutOfBranchTemplate: 'خارج نطاق الفرع: {branches}',
    formItemsAria: 'بنود طلب البيع',
    formColProduct: 'الصنف',
    formLinePickerAriaTemplate: 'استعراض أصناف طلب البيع للسطر {n}',
    formColQtyUnit: 'الكمية / الوحدة',
    formQtyAriaTemplate: 'الكمية {unit}',
    formUnitAriaTemplate: 'وحدة البند {name}',
    formColUnitPrice: 'سعر الوحدة',
    formColLineDiscount: 'خصم البند',
    formColAvailable: 'المتاح',
    formAddLine: 'إضافة صنف',
    formDiscountLabel: 'خصم الطلب (ج)',
    formTaxLabel: 'ضريبة (ج)',
    formShippingLabel: 'مصاريف الشحن (ج)',
    formNotesLabel: 'ملاحظات',
    formNotesPlaceholder: 'اختياري',
    formTotalLabel: 'إجمالي الطلب',
    creditTitle: 'فحص حد الائتمان',
    creditWithin: 'ضمن الحد',
    creditExceeded: 'تجاوز الحد',
    creditLimitLabel: 'الحد',
    creditBalanceLabel: 'الرصيد',
    creditAvailableLabel: 'المتاح',
    creditAfterOrderLabel: 'بعد الطلب',
    creditWarnText: 'الرصيد بعد هذا الطلب يتجاوز حد ائتمان العميل — راجع مسؤول الائتمان قبل الاعتماد.',
    extraFieldsTitle: 'بيانات إضافية للطلب',
    saveEditLabel: 'حفظ التعديلات',
    saveNewLabel: 'إنشاء الطلب',
    deliveryTitleTemplate: 'تسجيل تسليم الطلب {number}',
    deliveryHint: 'يمكن التسليم على دفعات. عدّل الكميات المسلّمة الآن وسيتم خصمها من المتبقي لكل بند.',
    deliveryItemsAria: 'بنود التسليم',
    deliveryColRequired: 'المطلوب',
    deliveryColDeliveredBefore: 'المسلّم سابقاً',
    deliveryColRemaining: 'المتبقي',
    deliveryColNow: 'تسليم الآن',
    deliveryDeliverAll: 'تسليم كل المتبقي',
    deliveryBatchTotal: 'إجمالي هذه الدفعة',
    deliveryNotesLabel: 'ملاحظات التسليم',
    deliveryNotesPlaceholder: 'مندوب التسليم / رقم السيارة / ملاحظات...',
    deliverySaveLabel: 'حفظ التسليم',
    convertTitleTemplate: 'إصدار فاتورة للطلب {number}',
    convertOrderValue: 'قيمة الطلب',
    convertDepositTemplate: 'العربون المقبوض سابقًا: {amount}. أدخل هنا الدفعة الجديدة فقط؛ ستُسوّى سندات العربون مع الفاتورة دون تحصيلها مرة أخرى.',
    convertPayLabel: 'طريقة الدفع',
    payCreditFull: 'آجل بالكامل',
    payCashFull: 'نقدي بالكامل',
    payCard: 'بطاقة',
    payBank: 'تحويل بنكي',
    convertNewPaymentLabel: 'دفعة جديدة عند إصدار الفاتورة',
    convertNotesLabel: 'ملاحظات الفاتورة',
    convertNotesPlaceholder: 'اختياري',
    convertWarning: 'سيتم خصم الكميات من المخزن وإتمام الطلب. تأكد من توفر الرصيد الكافي.',
    convertSubmitLabel: 'إصدار الفاتورة',
    timelineTitleTemplate: 'متابعة طلب العميل {number}',
    timelineDeliverySuffix: 'موعد التسليم',
    stagesTitle: 'مراحل تنفيذ الطلب',
    stageReceived: 'تم استلام الطلب',
    stageReviewed: 'تمت المراجعة',
    stagePlanning: 'قيد التخطيط',
    stageProducing: 'قيد التصنيع',
    stageQuality: 'قيد الجودة',
    stageReadyShip: 'جاهز للشحن',
    stageShipped: 'تم الشحن',
    stageDelivered: 'تم التسليم',
    stageInvoiced: 'تم إصدار الفاتورة',
    stageCollected: 'تم التحصيل',
    coverageTemplate: 'تغطية الإنتاج: {pct}% ({done}/{total} بند)',
    allStagesDone: 'اكتملت جميع المراحل المسجلة للطلب.',
    viewProductionLink: 'عرض أوامر الإنتاج',
    complaintLink: 'فتح شكوى / مطالبة',
    updateDeliveryBtn: 'تحديث موعد التسليم',
    addNoteBtn: 'إضافة ملاحظة',
    sendProductionBtn: 'إرسال لاحتياجات الإنتاج',
    timelineHistoryEmpty: 'لا يوجد سجل حالات لهذا الطلب بعد.',
    historyFromLabel: 'من',
    historyByLabel: 'بواسطة',
    detailTitleTemplate: 'طلب {number}',
    infoCustomer: 'العميل',
    infoExpectedDelivery: 'التسليم المتوقع',
    infoNoInvoice: 'لم تُصدر فاتورة',
    infoInvoiceSubTemplate: 'الفاتورة: {number}',
    infoDeliveryPct: 'نسبة التسليم',
    infoValue: 'القيمة',
    infoLinesCountTemplate: '{count} بند',
    infoCollected: 'المحصل',
    finPaidFull: 'مسدد بالكامل',
    finPartial: 'تحصيل جزئي',
    finNone: 'لم يتم التحصيل',
    infoRemaining: 'المتبقي',
    finBalancePaid: 'الرصيد مسدد',
    finOwed: 'مستحق على العميل',
    infoOpsStatus: 'حالة العملية',
    opsDeliveredFull: 'التسليم كامل',
    opsDeliveredPartial: 'تسليم جزئي',
    opsNotStarted: 'لم يبدأ التسليم',
    opsInvoicedTemplate: 'تمت الفوترة ({number})',
    opsNotInvoiced: 'لم تصدر فاتورة',
    detailItemsAria: 'بنود الطلب',
    colProduct: 'الصنف',
    colQty: 'الكمية',
    colDelivered: 'المسلّم',
    colRemainingShortTemplate: 'متبقي {qty}',
    colBoxes: 'الكراتين',
    colPrice: 'السعر',
    colDiscount: 'الخصم',
    actPrintDoc: 'طباعة',
    actShareDoc: 'واتساب',
    actTimelineDoc: 'سجل الحالات',
    actDeliverDoc: 'تسجيل تسليم',
    actHold: 'تعليق مؤقت',
    actResumeConfirmed: 'استئناف: تأكيد',
    actResumeProcessing: 'استئناف: تجهيز',
    actReady: 'تحديد كجاهز',
    actUnready: 'إعادة للتجهيز',
    actReschedule: 'تحديث موعد التسليم',
    actNote: 'إضافة ملاحظة',
    actDuplicate: 'نسخ الطلب',
    actProduction: 'إرسال لاحتياجات الإنتاج',
    actConvertDoc: 'إصدار فاتورة وإتمام',
    actCancelOrder: 'إلغاء الطلب',
    actDeleteCancelled: 'حذف الطلب الملغي',
    pageTitleDoc: 'طلب بيع {number}',
    pageTitleDocGeneric: 'طلب بيع',
    backToOrders: 'العودة للطلبات',
    backToOrdersShort: 'الطلبات',
    errorNotFound: 'الطلب غير موجود أو لا تملك صلاحية عرضه.',
    loadError: 'تعذر تحميل الطلب.',
    whatsappTextTemplate: 'مرحباً {customer}\nطلبكم رقم {number} بتاريخ {date}\nالإجمالي: {total}\n{delivery}شكراً لتعاملكم معنا.',
    exportSingleTitleTemplate: 'طلب بيع {number}',
    exportSingleSubtitleTemplate: 'العميل: {customer} — التاريخ: {date}',
    exportPreviewTemplate: 'معاينة الطلب {number}',
    exportColProduct: 'الصنف',
    exportColQty: 'الكمية',
    exportColDelivered: 'المسلّم',
    exportColPrice: 'السعر',
    exportColDisc: 'الخصم',
    tabOverview: 'نظرة عامة',
    tabAttachments: 'المرفقات',
    tabApprovals: 'الموافقات',
    tabRelated: 'المستندات المرتبطة',
    tabHistory: 'سجل الحركة',
    tabComments: 'التعليقات',
    infoSubtotal: 'الإجمالي الفرعي',
    infoTax: 'الضريبة',
    infoShipping: 'الشحن',
    infoOrderNotes: 'ملاحظات الطلب',
    infoDeliveryNotes: 'ملاحظات التسليم',
    linkDocPlaceholder: '— اختر مستنداً موجوداً لربطه —',
    linkDocButton: 'ربط',
    attachmentsEmptyTemplate: 'لا توجد مرفقات مرتبطة — ارفع المستند من صفحة المستندات ثم اربطه بنوع «{kind}».',
    unlinkDocButton: 'إلغاء الربط',
    approvalsDenied: 'لا تملك صلاحية عرض طلبات الاعتماد.',
    approvalsEmpty: 'لا توجد طلبات اعتماد مرتبطة بهذا الطلب.',
    approvalValueTemplate: 'قيمة {amount}',
    approvalNotePrefix: 'ملاحظة القرار',
    relatedEmpty: 'لا توجد مستندات مرتبطة بعد.',
    historyEmpty: 'لا يوجد سجل حالات بعد.',
    systemUser: 'النظام',
    commentPlaceholder: 'اكتب تعليقاً على هذا الطلب...',
    commentAddButton: 'إضافة',
    commentsEmpty: 'لا توجد تعليقات بعد.',
    commentUserFallback: 'مستخدم',
    commentEditedSuffix: '(معدّل)',
    commentEditButton: 'تعديل',
    commentDeleteButton: 'حذف',
    commentSaveButton: 'حفظ',
    commentCancelButton: 'إلغاء',
    commentDeleteConfirm: 'حذف هذا التعليق؟',
    relatedKindQuotation: 'عرض السعر',
    relatedKindInvoice: 'الفاتورة',
    relatedKindDelivery: 'أمر التسليم',
    relatedKindProduction: 'أمر الإنتاج',
    toastLoadDataError: 'تعذر تحميل بيانات الطلب.',
    cancelConfirmTemplate: 'إلغاء الطلب {number}؟ سيتم تحرير الكميات المحجوزة من المخزن.',
    deleteCancelledConfirmTemplate: 'حذف الطلب الملغي {number} نهائياً؟',
    toastSelectCustomer: 'اختر العميل.',
    toastSelectWarehouse: 'اختر المخزن.',
    toastAddLine: 'أضف صنفاً واحداً على الأقل بكمية أكبر من صفر.',
    toastCreditConfirmTemplate: 'إجمالي الطلب {total} يجعل رصيد العميل {customer} يتجاوز حد الائتمان ({limit}). هل تريد المتابعة؟',
    toastSaveError: 'تعذر حفظ الطلب.',
    toastStatusUpdated: 'تم تحديث حالة الطلب.',
    toastCancelledSuccess: 'تم إلغاء الطلب وتحرير الكميات المحجوزة.',
    toastDeletedCancelled: 'تم حذف الطلب الملغي نهائياً.',
    toastDeliveryQty: 'أدخل كمية تسليم أكبر من صفر لبند واحد على الأقل.',
    toastDeliverySaved: 'تم تسجيل التسليم وتحديث حالة الطلب بنجاح.',
    toastDeliveryError: 'تعذر تسجيل التسليم.',
    toastInvoiceIssuedTemplate: 'تم إصدار الفاتورة {number} بنجاح وإتمام الطلب.',
    toastInvoiceError: 'تعذر إصدار الفاتورة.',
    toastDeliveryDateSaved: 'تم تحديث موعد التسليم المتوقع.',
    toastDeliveryDateError: 'تعذر تحديث موعد التسليم.',
    toastNoteSaved: 'تمت إضافة الملاحظة إلى سجل الطلب.',
    toastNoteError: 'تعذر إضافة الملاحظة.',
    toastDuplicatedTemplate: 'تم إنشاء نسخة من الطلب {number}.',
    toastDuplicateError: 'تعذر نسخ الطلب.',
    toastProductionCreatedTemplate: 'تم إنشاء {count} أمر إنتاج من احتياجات الطلب.',
    toastProductionSkippedTemplate: '{count} بند له أمر إنتاج قائم أو بلا قائمة مواد (BOM) — لم يُنشأ جديد.',
    toastProductionFailed: 'تعذر إرسال بعض البنود للتخطيط.',
    toastNoLines: 'لا توجد بنود في الطلب.',
    toastCommentAdded: 'تمت إضافة التعليق.',
    toastCommentEditError: 'تعذر تعديل التعليق.',
    toastCommentDeleteError: 'تعذر حذف التعليق.',
    toastLinkDocSuccess: 'تم ربط المستند بالطلب.',
    toastLinkDocError: 'تعذر ربط المستند.',
    toastUnlinkDocSuccess: 'تم إلغاء ربط المستند.',
    toastUnlinkDocError: 'تعذر إلغاء الربط.',
    fieldsColumnHeader: 'بيانات النشاط',
    paginationTemplate: '{from} — {to} من {total}',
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
    exportTitle: 'سجل مرتجعات المبيعات',
    exportSubtitleTemplate: 'عدد المرتجعات: {count} • صافي المرتجعات: {net} • الضريبة المسجلة: {tax} • الإجمالي المحسوب من الضريبة المسجلة: {gross} • ضريبة غير مسجلة في {unrecorded} مرتجع',
    exportPreviewTitle: 'معاينة سجل مرتجعات المبيعات',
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
    reconciliationButton: 'مراجعة التسويات التاريخية',
    taxWarningTemplate: 'ضريبة {count} مرتجعًا تاريخيًا غير مسجلة صراحةً؛ الإجماليات أعلاه لا تستنتجها تلقائيًا. راجع التسوية التاريخية قبل المطابقة.',
    reasonsNetLabel: 'صافي',
    paginationTemplate: '{from} — {to} من {total}',
    toastLoadError: 'تعذر تحميل المرتجعات.',
    toastSelectInvoice: 'اختر الفاتورة الأصلية.',
    toastSelectQty: 'حدد كمية لصنف واحد على الأقل.',
    toastOverQtyTemplate: 'الكمية المرتجعة من "{product}" تتجاوز القابل للإرجاع ({available}).',
    toastMissingSerialsTemplate: 'الصنف "{product}" يتتبع الأرقام التسلسلية — حدد الأرقام المُعادة من القائمة.',
    toastExchangeNeedItems: 'في وضع الاستبدال، أضف صنفاً بديلاً واحداً على الأقل.',
    toastSaveError: 'تعذر تسجيل المرتجع.',
    defaultReturnReason: 'مرتجع مبيعات',
    itemsAria: 'أصناف الإرجاع',
    colProduct: 'الصنف',
    colSold: 'المباع',
    colPrevReturned: 'مُرجع سابقاً',
    colReturnable: 'القابل للإرجاع',
    colUnitPrice: 'سعر الوحدة',
    colReturnQty: 'كمية الإرجاع',
    colBoxes: 'الكراتين',
    reasonPlaceholder: 'كسر / عيب...',
    colDisposition: 'مصير المرتجع',
    colTotal: 'الإجمالي',
    dispRestock: 'إعادة للمخزون',
    dispSpecial: 'إعادة للمخزون الخاص',
    dispQuarantine: 'حجر / فحص',
    dispDamaged: 'تالف',
    specialStockTagTemplate: 'مخزون مخفض • {number}',
    regularStockTag: 'مخزون عادي',
    serialNoneText: 'لا توجد أرقام تسلسلية مُباعة غير مُعادة على هذا البند',
    serialUnitSuffix: 'وحدة',
    qtyAriaTemplate: 'كمية الإرجاع {unit}',
    unitAriaTemplate: 'وحدة الإرجاع للصنف {product}',
    exchangeTableAria: 'الأصناف البديلة',
    exchangeColProduct: 'الصنف',
    exchangeColQty: 'الكمية',
    exchangeColPrice: 'السعر',
    detailTitleTemplate: 'مرتجع {number}',
    detailOriginalInvoiceLabel: 'الفاتورة الأصلية',
    detailInfoCustomer: 'العميل',
    detailInfoNet: 'صافي المرتجع قبل الضريبة',
    detailInfoTax: 'ضريبة المرتجع',
    detailInfoGross: 'الإجمالي شامل الضريبة',
    detailInfoCashBalance: 'نقدي / رصيد',
    detailInfoRefundMethod: 'طريقة التعويض',
    detailReasonPrefix: 'سبب الإرجاع',
    detailItemsAria: 'أصناف المرتجع',
    detailPrintLabel: 'طباعة المرتجع',
    taxUnrecordedLong: 'غير مسجلة تاريخيًا',
    grossUnknownLong: 'غير معلوم تاريخيًا',
    restoreBannerTemplate: 'سُجّل المرتجع على فاتورة المطعم {invoice}: {lines} سطر من مكونات الوصفات المخصومة قابل للرد إلى المخزون. ردّها فقط إذا لم تُستهلك فعلًا.',
    restoreBannerOpenTemplate: 'فتح الطلب {number}',
    restoreIgnoreLabel: 'تجاهل',
    restoreHintTemplate: 'فاتورة مطعم خُصمت مكونات وصفاتها من المخزون ({lines} سطر). بعد حفظ المرتجع يمكنك ردّ المكونات من شاشة الطلبات — يُرد فقط ما لم يُستهلك فعلًا.',
    restoreOpenOrderTemplate: '{lines} سطر من مكونات الوصفات المخصومة لهذه الفاتورة قابل للرد إلى المخزون.',
    histTitle: 'مراجعة المرتجعات التاريخية قبل التسوية',
    histDesc: 'الضريبة محسوبة تناسبيًا من الفاتورة الأصلية للعرض فقط. لا تُعدّل الخزينة أو الوردية أو القيد التاريخي تلقائيًا؛ أثبت النقد والرصيد وحدد من مستندات الإصدار السابق هل خُصمت الضريبة من مشتريات العميل، ثم يُسجل أي قيد تصحيح بتاريخ اليوم.',
    histRefresh: 'تحديث',
    histSaveReview: 'حفظ تقرير الفروقات للمراجعة',
    histEmpty: 'لا توجد مرتجعات تاريخية بانتظار المراجعة.',
    histTaxBadge: 'الضريبة غير مسجلة',
    histReviewFirstError: 'احفظ تقرير الفروقات وراجعه قبل اعتماد أي تسوية.',
    histFormIncompleteError: 'أدخل المبلغين المؤكدين وحدد هل خُصمت الضريبة سابقًا من مشتريات العميل بعد مراجعة المستندات.',
    histApprovedTemplate: 'تم اعتماد تسوية {number}. لم تُعدّل حركة النقد التاريخية.',
    histReviewSaved: 'تم حفظ تقرير الفروقات في سجل التدقيق. راجعه قبل اعتماد أي تسوية.',
    histNetLabel: 'صافي المرتجع',
    histTaxLabel: 'الضريبة المحسوبة للعرض',
    histGrossLabel: 'الإجمالي المتوقع',
    histCashLabel: 'النقد المسجل / القيد',
    histBalanceLabel: 'الرصيد المسجل',
    histInvoiceTotalLabel: 'إجمالي المرتجع بالفاتورة',
    histLedgerLabel: 'قيد موجود',
    histNoEntry: 'لا يوجد',
    histCurrentBalanceLabel: 'رصيد العميل الحالي',
    histInvoiceRemainingLabel: 'المتبقي الحالي على الفاتورة',
    histCashBalanceLabel: 'رصيد الخزينة الحالي (للمراجعة فقط)',
    histShiftRefundsLabel: 'إجمالي مردودات الوردية (للمراجعة فقط)',
    histLedgerLinesLabel: 'تفاصيل أسطر القيد',
    histMismatchWarning: 'اختلاف بين النقد المسجل والقيد؛ لا يمكن اعتمادها آليًا قبل تسوية هذا الاختلاف ومراجعة الخزينة.',
    histCashInput: 'النقد المؤكد فعليًا',
    histBalanceInput: 'الرصيد المؤكد بعد مراجعة الحساب',
    histTaxQuestion: 'هل خُصمت الضريبة مسبقًا من مشتريات العميل؟',
    histTaxPlaceholder: 'حدد من مستندات الإصدار السابق',
    histTaxYes: 'نعم، خُصمت بالفعل (لا تخصمها مجددًا)',
    histTaxNo: 'لا، لم تُخصم (اخصمها الآن)',
    histNotesLabel: 'ملاحظة التدقيق / مرجع المستند',
    histApproveButton: 'اعتماد القيم وإنشاء قيد التصحيح',
    histApproving: 'جارٍ اعتماد التسوية...',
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
      formTitleNew: 'إنشاء طلب بلاط جديد',
      formTitleEdit: 'تعديل طلب بلاط',
      formCustomerLabel: 'العميل / المهندس *',
      formCustomerEmpty: '— اختر العميل / المهندس —',
      formWarehouseLabel: 'مخزن البلاط *',
      formDeliveryLabel: 'تاريخ التسليم للموقع',
      formRepLabel: 'مهندس الموقع',
      repBadgeSuffix: 'مهندس',
      formItemsAria: 'بنود طلب البلاط',
      formColProduct: 'البلاط / الصنف',
      formLinePickerAriaTemplate: 'استعراض أصناف البلاط للسطر {n}',
      formColQtyUnit: 'المساحة / الوحدة',
      formColUnitPrice: 'سعر الوحدة (ج)',
      formColAvailable: 'المتاح',
      formAddLine: 'إضافة صنف بلاط',
      formDiscountLabel: 'خصم الطلب (ج)',
      formShippingLabel: 'مصاريف النقل للموقع (ج)',
      formNotesPlaceholder: 'المشروع / موقع التنفيذ / ملاحظات التصميم...',
      formTotalLabel: 'إجمالي طلب البلاط',
      creditTitle: 'فحص حد ائتمان المهندس',
      creditWarnText: 'الرصيد بعد هذا الطلب يتجاوز حد ائتمان المهندس — راجع مسؤول الائتمان قبل الاعتماد.',
      extraFieldsTitle: 'بيانات إضافية لطلب البلاط',
      saveEditLabel: 'حفظ تعديلات الطلب',
      saveNewLabel: 'إنشاء طلب البلاط',
      deliveryTitleTemplate: 'تسجيل تسليم طلب البلاط {number}',
      deliveryHint: 'يمكن التسليم على دفعات. عدّل الكميات المسلّمة الآن وسيتم خصمها من المتبقي لكل صنف.',
      deliveryColDeliveredBefore: 'المسلّم سابقاً',
      deliveryColNow: 'تسليم الآن',
      deliveryDeliverAll: 'تسليم كل المتبقي',
      deliveryBatchTotal: 'إجمالي هذه الدفعة',
      deliveryNotesLabel: 'ملاحظات التسليم',
      deliveryNotesPlaceholder: 'مندوب التسليم / سيارة النقل / ملاحظات الموقع...',
      deliverySaveLabel: 'حفظ التسليم',
      convertTitleTemplate: 'إصدار فاتورة لطلب البلاط {number}',
      convertDepositTemplate: 'العربون المقبوض سابقًا: {amount}. أدخل هنا الدفعة الجديدة فقط؛ ستُسوّى سندات العربون مع الفاتورة دون تحصيلها مرة أخرى.',
      convertPayLabel: 'طريقة الدفع',
      convertNewPaymentLabel: 'دفعة جديدة عند إصدار الفاتورة',
      convertNotesLabel: 'ملاحظات الفاتورة',
      convertWarning: 'سيتم خصم الكميات من المخزن وإتمام طلب البلاط. تأكد من توفر الرصيد الكافي.',
      convertSubmitLabel: 'إصدار الفاتورة',
      timelineTitleTemplate: 'متابعة طلب البلاط {number}',
      stageProducing: 'قيد التجهيز',
      stageReadyShip: 'جاهز للتسليم',
      stageDelivered: 'تم التسليم للموقع',
      coverageTemplate: 'تغطية تجهيز البلاط: {pct}% ({done}/{total} صنف)',
      allStagesDone: 'اكتملت جميع مراحل تجهيز وتسليم الطلب.',
      viewProductionLink: 'عرض أوامر التجهيز',
      complaintLink: 'فتح شكوى / مطالبة',
      updateDeliveryBtn: 'تحديث موعد التسليم',
      addNoteBtn: 'إضافة ملاحظة',
      sendProductionBtn: 'إرسال لاحتياجات التجهيز',
      detailTitleTemplate: 'طلب بلاط {number}',
      infoCustomer: 'العميل / المهندس',
      infoExpectedDelivery: 'تسليم الموقع المتوقع',
      infoNoInvoice: 'لم تُصدر فاتورة',
      infoInvoiceSubTemplate: 'الفاتورة: {number}',
      infoDeliveryPct: 'نسبة تسليم البلاط',
      infoValue: 'قيمة الطلب',
      infoLinesCountTemplate: '{count} صنف',
      infoCollected: 'المحصّل',
      finOwed: 'مستحق على العميل / المهندس',
      infoOpsStatus: 'حالة التجهيز',
      opsDeliveredFull: 'التسليم كامل',
      opsDeliveredPartial: 'تسليم جزئي',
      opsNotStarted: 'لم يبدأ التسليم',
      opsInvoicedTemplate: 'تمت الفوترة ({number})',
      opsNotInvoiced: 'لم تصدر فاتورة',
      detailItemsAria: 'أصناف طلب البلاط',
      colProduct: 'البلاط / الصنف',
      colQty: 'المساحة / الكمية',
      colDelivered: 'المسلّم',
      colRemainingShortTemplate: 'متبقي {qty}',
      colBoxes: 'الكراتين',
      colPrice: 'السعر',
      colDiscount: 'الخصم',
      colTotal: 'الإجمالي',
      actPrintDoc: 'طباعة الطلب',
      actShareDoc: 'واتساب',
      actTimelineDoc: 'سجل الحالات',
      actDeliverDoc: 'تسجيل تسليم',
      actHold: 'تعليق مؤقت',
      actResumeConfirmed: 'استئناف: تأكيد',
      actResumeProcessing: 'استئناف: تجهيز',
      actReady: 'تحديد كجاهز',
      actUnready: 'إعادة للتجهيز',
      actReschedule: 'تحديث موعد التسليم',
      actNote: 'إضافة ملاحظة',
      actDuplicate: 'نسخ الطلب',
      actProduction: 'إرسال لاحتياجات التجهيز',
      actConvertDoc: 'إصدار فاتورة وإتمام',
      actCancelOrder: 'إلغاء الطلب',
      pageTitleDoc: 'طلب بلاط {number}',
      pageTitleDocGeneric: 'طلب بلاط',
      backToOrders: 'العودة لطلبات البلاط',
      backToOrdersShort: 'طلبات البلاط',
      errorNotFound: 'طلب البلاط غير موجود أو لا تملك صلاحية عرضه.',
      whatsappTextTemplate: 'مرحباً {customer}\nطلب البلاط رقم {number} بتاريخ {date}\nالإجمالي: {total}\n{delivery}شكراً لتعاملكم معنا.',
      exportSingleTitleTemplate: 'طلب بلاط {number}',
      exportSingleSubtitleTemplate: 'العميل / المهندس: {customer} — التاريخ: {date}',
      exportPreviewTemplate: 'معاينة طلب البلاط {number}',
      exportColProduct: 'البلاط / الصنف',
      exportColQty: 'المساحة / الكمية',
      exportColDelivered: 'المسلّم',
      exportColPrice: 'السعر',
      exportColDisc: 'الخصم',
      exportColTotal: 'الإجمالي',
      tabOverview: 'نظرة عامة',
      tabAttachments: 'المرفقات',
      tabApprovals: 'الموافقات',
      tabRelated: 'المستندات المرتبطة',
      tabHistory: 'سجل الحركة',
      tabComments: 'التعليقات',
      infoSubtotal: 'الإجمالي الفرعي',
      infoTax: 'الضريبة',
      infoShipping: 'النقل',
      infoOrderNotes: 'ملاحظات الطلب',
      infoDeliveryNotes: 'ملاحظات التسليم',
      linkDocPlaceholder: '— اختر مستنداً موجوداً لربطه —',
      linkDocButton: 'ربط',
      attachmentsEmptyTemplate: 'لا توجد مرفقات مرتبطة — ارفع المستند من صفحة المستندات ثم اربطه بنوع «{kind}».',
      unlinkDocButton: 'إلغاء الربط',
      approvalsDenied: 'لا تملك صلاحية عرض طلبات الاعتماد.',
      approvalsEmpty: 'لا توجد طلبات اعتماد مرتبطة بهذا الطلب.',
      approvalValueTemplate: 'قيمة {amount}',
      approvalNotePrefix: 'ملاحظة القرار',
      relatedEmpty: 'لا توجد مستندات مرتبطة بعد.',
      historyEmpty: 'لا يوجد سجل حالات بعد.',
      systemUser: 'النظام',
      commentPlaceholder: 'اكتب تعليقاً على طلب البلاط...',
      commentAddButton: 'إضافة',
      commentsEmpty: 'لا توجد تعليقات بعد.',
      commentUserFallback: 'مستخدم',
      commentEditedSuffix: '(معدّل)',
      commentEditButton: 'تعديل',
      commentDeleteButton: 'حذف',
      commentSaveButton: 'حفظ',
      commentCancelButton: 'إلغاء',
      commentDeleteConfirm: 'حذف هذا التعليق؟',
      relatedKindQuotation: 'عرض السعر / المقايسة',
      relatedKindInvoice: 'فاتورة البلاط',
      relatedKindDelivery: 'أمر التسليم',
      relatedKindProduction: 'أمر التجهيز',
      toastLoadDataError: 'تعذر تحميل بيانات الطلب.',
      toastSelectCustomer: 'اختر العميل / المهندس.',
      toastSelectWarehouse: 'اختر مخزن البلاط.',
      toastAddLine: 'أضف صنفاً واحداً على الأقل بكمية أكبر من صفر.',
      toastCreditConfirmTemplate: 'إجمالي الطلب {total} يجعل رصيد المهندس {customer} يتجاوز حد الائتمان ({limit}). هل تريد المتابعة؟',
      toastSaveError: 'تعذر حفظ طلب البلاط.',
      toastStatusUpdated: 'تم تحديث حالة الطلب.',
      toastCancelledSuccess: 'تم إلغاء الطلب وتحرير الكميات المحجوزة.',
      toastDeletedCancelled: 'تم حذف الطلب الملغي نهائياً.',
      toastDeliveryQty: 'أدخل كمية تسليم أكبر من صفر لصنف واحد على الأقل.',
      toastDeliverySaved: 'تم تسجيل التسليم وتحديث حالة الطلب بنجاح.',
      toastDeliveryError: 'تعذر تسجيل التسليم.',
      toastInvoiceIssuedTemplate: 'تم إصدار الفاتورة {number} بنجاح وإتمام الطلب.',
      toastInvoiceError: 'تعذر إصدار الفاتورة.',
      toastDeliveryDateSaved: 'تم تحديث موعد التسليم المتوقع.',
      toastDeliveryDateError: 'تعذر تحديث موعد التسليم.',
      toastNoteSaved: 'تمت إضافة الملاحظة إلى سجل الطلب.',
      toastNoteError: 'تعذر إضافة الملاحظة.',
      toastDuplicatedTemplate: 'تم إنشاء نسخة من الطلب {number}.',
      toastDuplicateError: 'تعذر نسخ الطلب.',
      toastProductionCreatedTemplate: 'تم إنشاء {count} أمر تجهيز من احتياجات الطلب.',
      toastProductionSkippedTemplate: '{count} صنف له أمر قائم أو بلا قائمة مواد — لم يُنشأ جديد.',
      toastProductionFailed: 'تعذر إرسال بعض الأصناف للتجهيز.',
      toastNoLines: 'لا توجد أصناف في الطلب.',
      toastCommentAdded: 'تمت إضافة التعليق.',
      toastCommentEditError: 'تعذر تعديل التعليق.',
      toastCommentDeleteError: 'تعذر حذف التعليق.',
      toastLinkDocSuccess: 'تم ربط المستند بالطلب.',
      toastLinkDocError: 'تعذر ربط المستند.',
      toastUnlinkDocSuccess: 'تم إلغاء ربط المستند.',
      toastUnlinkDocError: 'تعذر إلغاء الربط.',
      fieldsColumnHeader: 'بيانات المشروع',
      actDeleteCancelled: 'حذف طلب البلاط الملغي',
      paginationTemplate: '{from} — {to} من {total}',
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
      defaultReturnReason: 'مرتجع بلاط',
      toastSelectInvoice: 'اختر فاتورة البلاط الأصلية.',
      toastSaveError: 'تعذر تسجيل مرتجع البلاط.',
      detailTitleTemplate: 'مرتجع بلاط {number}',
      detailOriginalInvoiceLabel: 'فاتورة البلاط الأصلية',
      colProduct: 'البلاط / الصنف',
      itemsAria: 'أصناف الإرجاع',
      colSold: 'المُباع بالمتر',
      specialStockTagTemplate: 'مخزون مشروع مخفض • {number}',
      regularStockTag: 'مخزون المشروع',
      toastOverQtyTemplate: 'الكمية المرتجعة من "{product}" تتجاوز القابل للإرجاع ({available}) من المشروع.',
      toastMissingSerialsTemplate: 'البلاط "{product}" يتتبع الأرقام التسلسلية — حدد الأرقام المُعادة من القائمة.',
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
      actionDetails: 'تفاصيل الطلب',
      actionPrint: 'طباعة الطلب',
      actionDeliver: 'تسجيل تسليم',
      actionConvert: 'فاتورة',
      exportTitle: 'سجل طلبات المعرض',
      exportColCustomer: 'العميل',
      formTitleNew: 'إنشاء طلب معرض جديد',
      formTitleEdit: 'تعديل طلب معرض',
      formDeliveryLabel: 'تاريخ التسليم للعميل',
      formRepLabel: 'مسؤول المعرض',
      repBadgeSuffix: 'مسؤول',
      formItemsAria: 'بنود طلب المعرض',
      formColProduct: 'القطعة / الصنف',
      formLinePickerAriaTemplate: 'استعراض أصناف المعرض للسطر {n}',
      formAddLine: 'إضافة قطعة',
      formDiscountLabel: 'خصم الطلب (ج)',
      formShippingLabel: 'مصاريف التوصيل (ج)',
      formNotesPlaceholder: 'عنوان التسليم / ملاحظات العميل / ألوان مفضلة...',
      formTotalLabel: 'إجمالي طلب المعرض',
      extraFieldsTitle: 'بيانات إضافية لطلب المعرض',
      saveEditLabel: 'حفظ تعديلات الطلب',
      saveNewLabel: 'إنشاء طلب المعرض',
      deliveryTitleTemplate: 'تسجيل تسليم طلب المعرض {number}',
      deliveryHint: 'يمكن التسليم على دفعات. عدّل الكميات المسلّمة الآن وسيتم خصمها من المتبقي لكل قطعة.',
      deliveryColRequired: 'الكمية المطلوبة',
      deliveryColNow: 'تسليم الآن',
      deliveryDeliverAll: 'تسليم كل المتبقي',
      deliveryBatchTotal: 'إجمالي هذه الدفعة',
      deliveryNotesLabel: 'ملاحظات التسليم',
      deliveryNotesPlaceholder: 'مندوب التسليم / رقم السيارة / ملاحظات التغليف...',
      deliverySaveLabel: 'حفظ التسليم',
      convertTitleTemplate: 'إصدار فاتورة لطلب المعرض {number}',
      convertOrderValue: 'قيمة طلب المعرض',
      convertDepositTemplate: 'العربون المقبوض سابقًا: {amount}. أدخل هنا الدفعة الجديدة فقط؛ ستُسوّى سندات العربون مع الفاتورة دون تحصيلها مرة أخرى.',
      convertPayLabel: 'طريقة الدفع',
      convertNewPaymentLabel: 'دفعة جديدة عند إصدار الفاتورة',
      convertNotesLabel: 'ملاحظات الفاتورة',
      convertWarning: 'سيتم خصم الكميات من المخزن وإتمام طلب المعرض. تأكد من توفر الرصيد الكافي.',
      convertSubmitLabel: 'إصدار الفاتورة',
      timelineTitleTemplate: 'متابعة طلب المعرض {number}',
      stageReceived: 'تم استلام طلب المعرض',
      stageProducing: 'قيد تجهيز القطع',
      stageReadyShip: 'جاهز للتسليم',
      stageDelivered: 'تم التسليم للعميل',
      coverageTemplate: 'تغطية تجهيز المعرض: {pct}% ({done}/{total} قطعة)',
      allStagesDone: 'اكتملت جميع مراحل تجهيز وتسليم طلب المعرض.',
      viewProductionLink: 'عرض أوامر التجهيز',
      complaintLink: 'فتح شكوى / مطالبة',
      updateDeliveryBtn: 'تحديث موعد التسليم',
      addNoteBtn: 'إضافة ملاحظة',
      sendProductionBtn: 'إرسال لاحتياجات التجهيز',
      detailTitleTemplate: 'طلب المعرض {number}',
      infoCustomer: 'العميل',
      infoExpectedDelivery: 'تسليم العميل المتوقع',
      infoDeliveryPct: 'نسبة تسليم المعرض',
      infoValue: 'قيمة الطلب',
      infoLinesCountTemplate: '{count} قطعة',
      infoOpsStatus: 'حالة التجهيز',
      opsDeliveredFull: 'التسليم كامل',
      opsDeliveredPartial: 'تسليم جزئي',
      opsNotStarted: 'لم يبدأ التسليم',
      detailItemsAria: 'أصناف طلب المعرض',
      colProduct: 'القطعة / الصنف',
      colQty: 'الكمية',
      colDelivered: 'المسلّم',
      colRemainingShortTemplate: 'متبقي {qty}',
      colBoxes: 'الكراتين',
      colPrice: 'السعر',
      colDiscount: 'الخصم',
      colTotal: 'الإجمالي',
      actPrintDoc: 'طباعة الطلب',
      actShareDoc: 'واتساب',
      actTimelineDoc: 'سجل الحالات',
      actDeliverDoc: 'تسجيل تسليم',
      actHold: 'تعليق مؤقت',
      actResumeConfirmed: 'استئناف: تأكيد',
      actResumeProcessing: 'استئناف: تجهيز',
      actReady: 'تحديد كجاهز',
      actUnready: 'إعادة للتجهيز',
      actReschedule: 'تحديث موعد التسليم',
      actNote: 'إضافة ملاحظة',
      actDuplicate: 'نسخ الطلب',
      actProduction: 'إرسال لاحتياجات التجهيز',
      actConvertDoc: 'إصدار فاتورة وإتمام',
      actCancelOrder: 'إلغاء الطلب',
      pageTitleDoc: 'طلب المعرض {number}',
      pageTitleDocGeneric: 'طلب المعرض',
      backToOrders: 'العودة لطلبات المعرض',
      backToOrdersShort: 'طلبات المعرض',
      errorNotFound: 'طلب المعرض غير موجود أو لا تملك صلاحية عرضه.',
      whatsappTextTemplate: 'مرحباً {customer}\nطلب المعرض رقم {number} بتاريخ {date}\nالإجمالي: {total}\n{delivery}شكراً لتعاملكم معنا.',
      exportSingleTitleTemplate: 'طلب المعرض {number}',
      exportSingleSubtitleTemplate: 'العميل: {customer} — التاريخ: {date}',
      exportPreviewTemplate: 'معاينة طلب المعرض {number}',
      exportColProduct: 'القطعة / الصنف',
      exportColQty: 'الكمية',
      exportColDelivered: 'المسلّم',
      exportColPrice: 'السعر',
      exportColDisc: 'الخصم',
      exportColTotal: 'الإجمالي',
      tabOverview: 'نظرة عامة',
      tabAttachments: 'المرفقات',
      tabApprovals: 'الموافقات',
      tabRelated: 'المستندات المرتبطة',
      tabHistory: 'سجل الحركة',
      tabComments: 'التعليقات',
      infoSubtotal: 'الإجمالي الفرعي',
      infoTax: 'الضريبة',
      infoShipping: 'التوصيل',
      infoOrderNotes: 'ملاحظات الطلب',
      infoDeliveryNotes: 'ملاحظات التسليم',
      commentPlaceholder: 'اكتب تعليقاً على طلب المعرض...',
      commentDeleteConfirm: 'حذف هذا التعليق؟',
      relatedKindQuotation: 'عرض السعر',
      relatedKindInvoice: 'فاتورة المعرض',
      relatedKindDelivery: 'أمر التسليم',
      relatedKindProduction: 'أمر التجهيز',
      toastLoadDataError: 'تعذر تحميل بيانات طلب المعرض.',
      toastSelectCustomer: 'اختر العميل.',
      toastSelectWarehouse: 'اختر مخزن المعرض.',
      toastAddLine: 'أضف قطعة واحدة على الأقل بكمية أكبر من صفر.',
      toastCreditConfirmTemplate: 'إجمالي الطلب {total} يجعل رصيد العميل {customer} يتجاوز حد الائتمان ({limit}). هل تريد المتابعة؟',
      toastSaveError: 'تعذر حفظ طلب المعرض.',
      toastDeliveryQty: 'أدخل كمية تسليم أكبر من صفر لقطعة واحدة على الأقل.',
      toastDeliverySaved: 'تم تسجيل التسليم وتحديث حالة الطلب بنجاح.',
      toastDeliveryError: 'تعذر تسجيل التسليم.',
      toastInvoiceIssuedTemplate: 'تم إصدار الفاتورة {number} بنجاح وإتمام طلب المعرض.',
      toastInvoiceError: 'تعذر إصدار الفاتورة.',
      toastDeliveryDateSaved: 'تم تحديث موعد التسليم المتوقع.',
      toastDeliveryDateError: 'تعذر تحديث موعد التسليم.',
      toastNoteSaved: 'تمت إضافة الملاحظة إلى سجل الطلب.',
      toastNoteError: 'تعذر إضافة الملاحظة.',
      toastDuplicatedTemplate: 'تم إنشاء نسخة من طلب المعرض {number}.',
      toastDuplicateError: 'تعذر نسخ الطلب.',
      toastProductionCreatedTemplate: 'تم إنشاء {count} أمر تجهيز من احتياجات الطلب.',
      toastProductionSkippedTemplate: '{count} قطعة لها أمر قائم أو بلا قائمة مواد — لم يُنشأ جديد.',
      toastProductionFailed: 'تعذر إرسال بعض القطع للتجهيز.',
      toastNoLines: 'لا توجد قطع في الطلب.',
      fieldsColumnHeader: 'بيانات المعرض',
      actDeleteCancelled: 'حذف طلب المعرض الملغي',
      paginationTemplate: '{from} — {to} من {total}',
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
      defaultReturnReason: 'مرتجع معرض',
      toastSelectInvoice: 'اختر فاتورة المعرض الأصلية.',
      toastSaveError: 'تعذر تسجيل مرتجع المعرض.',
      detailTitleTemplate: 'مرتجع المعرض {number}',
      detailOriginalInvoiceLabel: 'فاتورة المعرض الأصلية',
      colProduct: 'القطعة / الصنف',
      colSold: 'المُباع',
      itemsAria: 'أصناف الإرجاع',
      specialStockTagTemplate: 'عرض مخفض • {number}',
      regularStockTag: 'عرض عادي',
      toastOverQtyTemplate: 'الكمية المرتجعة من "{product}" تتجاوز القابل للإرجاع ({available}) من المعرض.',
      toastMissingSerialsTemplate: 'القطعة "{product}" تتبع الأرقام التسلسلية — حدد الأرقام المُعادة من القائمة.',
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
      formTitleNew: 'إنشاء أمر إنتاج جديد',
      formTitleEdit: 'تعديل أمر إنتاج',
      formCustomerLabel: 'عميل التوريد *',
      formCustomerEmpty: '— اختر عميل التوريد —',
      formWarehouseLabel: 'موقع الإنتاج *',
      formWarehouseEmpty: '— اختر موقع الإنتاج —',
      formDeliveryLabel: 'موعد التسليم',
      formRepLabel: 'مسؤول المبيعات',
      repBadgeSuffix: 'مسؤول',
      formItemsAria: 'بنود أمر الإنتاج',
      formColProduct: 'المنتج / الصنف',
      formLinePickerAriaTemplate: 'استعراض أصناف الإنتاج للسطر {n}',
      formColQtyUnit: 'الكمية / الوحدة',
      formColUnitPrice: 'سعر الوحدة (ج)',
      formColAvailable: 'المتوفر',
      formAddLine: 'إضافة منتج',
      formDiscountLabel: 'خصم الأمر (ج)',
      formTaxLabel: 'ضريبة الأمر (ج)',
      formShippingLabel: 'مصاريف الشحن (ج)',
      formNotesLabel: 'ملاحظات الإنتاج',
      formNotesPlaceholder: 'موقع التسليم / مواصفات الإنتاج / أولوية التنفيذ...',
      formTotalLabel: 'إجمالي أمر الإنتاج',
      creditTitle: 'فحص حد ائتمان عميل التوريد',
      creditWarnText: 'الرصيد بعد هذا الأمر يتجاوز حد ائتمان عميل التوريد — راجع مسؤول الائتمان قبل الاعتماد.',
      extraFieldsTitle: 'بيانات إضافية لأمر الإنتاج',
      saveEditLabel: 'حفظ تعديلات الأمر',
      saveNewLabel: 'إنشاء أمر الإنتاج',
      deliveryTitleTemplate: 'تسجيل تسليم أمر الإنتاج {number}',
      deliveryHint: 'يمكن التسليم على دفعات. عدّل الكميات المسلّمة الآن وسيتم خصمها من المتبقي لكل منتج.',
      deliveryColDeliveredBefore: 'المسلّم سابقاً',
      deliveryColNow: 'تسليم الآن',
      deliveryDeliverAll: 'تسليم كل المتبقي',
      deliveryBatchTotal: 'إجمالي هذه الدفعة',
      deliveryNotesLabel: 'ملاحظات التسليم',
      deliveryNotesPlaceholder: 'شركة الشحن / بوليصة / ملاحظات موقع التسليم...',
      deliverySaveLabel: 'حفظ التسليم',
      convertTitleTemplate: 'إصدار أمر تسليم لأمر الإنتاج {number}',
      convertOrderValue: 'قيمة أمر الإنتاج',
      convertDepositTemplate: 'العربون المقبوض سابقًا: {amount}. أدخل هنا الدفعة الجديدة فقط؛ ستُسوّى سندات العربون مع أمر التسليم دون تحصيلها مرة أخرى.',
      convertPayLabel: 'طريقة الدفع',
      convertNewPaymentLabel: 'دفعة جديدة عند إصدار أمر التسليم',
      convertNotesLabel: 'ملاحظات أمر التسليم',
      convertNotesPlaceholder: 'اختياري',
      convertWarning: 'سيتم خصم الكميات من المخزون وإتمام أمر الإنتاج. تأكد من توفر الرصيد الكافي.',
      convertSubmitLabel: 'إصدار أمر التسليم',
      timelineTitleTemplate: 'متابعة أمر الإنتاج {number}',
      stageReceived: 'تم استلام أمر الإنتاج',
      stageReviewed: 'تمت المراجعة',
      stagePlanning: 'قيد تخطيط الإنتاج',
      stageProducing: 'قيد التصنيع',
      stageQuality: 'قيد فحص الجودة',
      stageReadyShip: 'جاهز للشحن',
      stageShipped: 'تم الشحن',
      stageDelivered: 'تم التسليم لعميل التوريد',
      stageInvoiced: 'تم إصدار أمر التسليم',
      coverageTemplate: 'تغطية الإنتاج: {pct}% ({done}/{total} بند)',
      allStagesDone: 'اكتملت جميع مراحل تنفيذ وتسليم الأمر.',
      viewProductionLink: 'عرض أوامر الإنتاج',
      complaintLink: 'فتح شكوى / مطالبة',
      updateDeliveryBtn: 'تحديث موعد التسليم',
      addNoteBtn: 'إضافة ملاحظة',
      sendProductionBtn: 'إرسال لاحتياجات الإنتاج',
      detailTitleTemplate: 'أمر إنتاج {number}',
      infoCustomer: 'عميل التوريد',
      infoExpectedDelivery: 'موعد التسليم',
      infoNoInvoice: 'لم يُصدر أمر تسليم',
      infoInvoiceSubTemplate: 'أمر التسليم: {number}',
      infoDeliveryPct: 'نسبة التسليم',
      infoValue: 'قيمة الأمر',
      infoLinesCountTemplate: '{count} بند',
      infoCollected: 'المحصّل',
      finOwed: 'مستحق على عميل التوريد',
      infoOpsStatus: 'حالة التنفيذ',
      opsDeliveredFull: 'التسليم كامل',
      opsDeliveredPartial: 'تسليم جزئي',
      opsNotStarted: 'لم يبدأ التسليم',
      opsInvoicedTemplate: 'تم إصدار أمر التسليم ({number})',
      opsNotInvoiced: 'لم يُصدر أمر تسليم',
      detailItemsAria: 'بنود أمر الإنتاج',
      colProduct: 'المنتج / الصنف',
      colQty: 'الكمية',
      colDelivered: 'المسلّم',
      colRemainingShortTemplate: 'متبقي {qty}',
      colBoxes: 'العبوات',
      colPrice: 'السعر',
      colDiscount: 'الخصم',
      colTotal: 'الإجمالي',
      actPrintDoc: 'طباعة الأمر',
      actShareDoc: 'واتساب',
      actTimelineDoc: 'سجل الحالات',
      actDeliverDoc: 'تسجيل تسليم',
      actHold: 'تعليق مؤقت',
      actResumeConfirmed: 'استئناف: تأكيد',
      actResumeProcessing: 'استئناف: إنتاج',
      actReady: 'تحديد كجاهز',
      actUnready: 'إعادة للإنتاج',
      actReschedule: 'تحديث موعد التسليم',
      actNote: 'إضافة ملاحظة',
      actDuplicate: 'نسخ الأمر',
      actProduction: 'إرسال لاحتياجات الإنتاج',
      actConvertDoc: 'إصدار أمر تسليم وإتمام',
      actCancelOrder: 'إلغاء الأمر',
      pageTitleDoc: 'أمر إنتاج {number}',
      pageTitleDocGeneric: 'أمر إنتاج',
      backToOrders: 'العودة لأوامر الإنتاج',
      backToOrdersShort: 'أوامر الإنتاج',
      errorNotFound: 'أمر الإنتاج غير موجود أو لا تملك صلاحية عرضه.',
      whatsappTextTemplate: 'مرحباً {customer}\nأمر الإنتاج رقم {number} بتاريخ {date}\nالإجمالي: {total}\n{delivery}شكراً لتعاملكم معنا.',
      exportSingleTitleTemplate: 'أمر إنتاج {number}',
      exportSingleSubtitleTemplate: 'عميل التوريد: {customer} — التاريخ: {date}',
      exportPreviewTemplate: 'معاينة أمر الإنتاج {number}',
      exportColProduct: 'المنتج / الصنف',
      exportColQty: 'الكمية',
      exportColDelivered: 'المسلّم',
      exportColPrice: 'السعر',
      exportColDisc: 'الخصم',
      exportColTotal: 'الإجمالي',
      tabOverview: 'نظرة عامة',
      tabAttachments: 'المرفقات',
      tabApprovals: 'الموافقات',
      tabRelated: 'المستندات المرتبطة',
      tabHistory: 'سجل الحركة',
      tabComments: 'التعليقات',
      infoSubtotal: 'الإجمالي الفرعي',
      infoTax: 'الضريبة',
      infoShipping: 'الشحن',
      infoOrderNotes: 'ملاحظات الإنتاج',
      infoDeliveryNotes: 'ملاحظات التسليم',
      commentPlaceholder: 'اكتب تعليقاً على أمر الإنتاج...',
      commentDeleteConfirm: 'حذف هذا التعليق؟',
      relatedKindQuotation: 'عرض سعر الإنتاج',
      relatedKindInvoice: 'أمر التسليم',
      relatedKindDelivery: 'أمر التسليم',
      relatedKindProduction: 'أمر الإنتاج',
      toastLoadDataError: 'تعذر تحميل بيانات أمر الإنتاج.',
      toastSelectCustomer: 'اختر عميل التوريد.',
      toastSelectWarehouse: 'اختر موقع الإنتاج.',
      toastAddLine: 'أضف منتجاً واحداً على الأقل بكمية أكبر من صفر.',
      toastCreditConfirmTemplate: 'إجمالي الأمر {total} يجعل رصيد عميل التوريد {customer} يتجاوز حد الائتمان ({limit}). هل تريد المتابعة؟',
      toastSaveError: 'تعذر حفظ أمر الإنتاج.',
      toastDeliveryQty: 'أدخل كمية تسليم أكبر من صفر لمنتج واحد على الأقل.',
      toastDeliverySaved: 'تم تسجيل التسليم وتحديث حالة الأمر بنجاح.',
      toastDeliveryError: 'تعذر تسجيل التسليم.',
      toastInvoiceIssuedTemplate: 'تم إصدار أمر التسليم {number} بنجاح وإتمام الأمر.',
      toastInvoiceError: 'تعذر إصدار أمر التسليم.',
      toastDeliveryDateSaved: 'تم تحديث موعد التسليم.',
      toastDeliveryDateError: 'تعذر تحديث موعد التسليم.',
      toastNoteSaved: 'تمت إضافة الملاحظة إلى سجل الأمر.',
      toastNoteError: 'تعذر إضافة الملاحظة.',
      toastDuplicatedTemplate: 'تم إنشاء نسخة من الأمر {number}.',
      toastDuplicateError: 'تعذر نسخ الأمر.',
      toastProductionCreatedTemplate: 'تم إنشاء {count} أمر إنتاج فرعي من احتياجات الأمر.',
      toastProductionSkippedTemplate: '{count} بند له أمر قائم أو بلا قائمة مواد — لم يُنشأ جديد.',
      toastProductionFailed: 'تعذر إرسال بعض البنود للتخطيط.',
      toastNoLines: 'لا توجد بنود في الأمر.',
      fieldsColumnHeader: 'بيانات الإنتاج',
      actDeleteCancelled: 'حذف الأمر الملغي',
      paginationTemplate: '{from} — {to} من {total}',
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
      defaultReturnReason: 'منتج مرتجع',
      toastSelectInvoice: 'اختر أمر التسليم الأصلي.',
      toastSaveError: 'تعذر تسجيل المنتج المرتجع.',
      detailTitleTemplate: 'منتج مرتجع {number}',
      detailOriginalInvoiceLabel: 'أمر التسليم الأصلي',
      colProduct: 'المنتج / الصنف',
      colSold: 'المُسلَّم',
      itemsAria: 'أصناف الإرجاع',
      specialStockTagTemplate: 'دفعة مخفضة • {number}',
      regularStockTag: 'مخزون المصنع',
      colBoxes: 'العبوات',
      detailPrintLabel: 'طباعة المرتجع',
      toastOverQtyTemplate: 'الكمية المرتجعة من "{product}" تتجاوز القابل للإرجاع ({available}).',
      toastMissingSerialsTemplate: 'المنتج "{product}" يتتبع الأرقام التسلسلية — حدد الأرقام المُعادة من القائمة.',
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
      formTitleNew: 'إنشاء طلب جديد',
      formTitleEdit: 'تعديل طلب',
      formCustomerLabel: 'الضيف *',
      formCustomerEmpty: '— اختر الضيف —',
      formWarehouseLabel: 'موقع التحضير *',
      formWarehouseEmpty: '— اختر موقع التحضير —',
      formDeliveryLabel: 'وقت التقديم المتوقع',
      formRepLabel: 'الويتر',
      repBadgeSuffix: 'ويتر',
      formItemsAria: 'بنود طلب المطعم',
      formColProduct: 'صنف المنيو',
      formLinePickerAriaTemplate: 'استعراض أصناف المنيو للسطر {n}',
      formColQtyUnit: 'الكمية',
      formColUnitPrice: 'السعر (ج)',
      formColAvailable: 'متاح',
      formAddLine: 'إضافة صنف',
      formDiscountLabel: 'خصم الطلب (ج)',
      formTaxLabel: 'ضريبة الخدمة (ج)',
      formShippingLabel: 'مصاريف التوصيل (ج)',
      formNotesLabel: 'ملاحظات المطبخ',
      formNotesPlaceholder: 'حساسية / طلب خاص / ملاحظات التقديم...',
      formTotalLabel: 'إجمالي الطلب',
      creditTitle: 'فحص حد ائتمان الضيف',
      creditWarnText: 'الرصيد بعد هذا الطلب يتجاوز حد ائتمان الضيف — راجع الإدارة قبل الاعتماد.',
      extraFieldsTitle: 'بيانات إضافية للطلب',
      saveEditLabel: 'حفظ تعديلات الطلب',
      saveNewLabel: 'إنشاء الطلب',
      deliveryTitleTemplate: 'تسجيل تقديم الطلب {number}',
      deliveryHint: 'يمكن التقديم على دفعات. عدّل الكميات المقدَّمة الآن وسيتم خصمها من المتبقي لكل صنف.',
      deliveryColRequired: 'المطلوب',
      deliveryColDeliveredBefore: 'مُقدَّم سابقاً',
      deliveryColRemaining: 'المتبقي',
      deliveryColNow: 'تقديم الآن',
      deliveryDeliverAll: 'تقديم كل المتبقي',
      deliveryBatchTotal: 'إجمالي هذه الدفعة',
      deliveryNotesLabel: 'ملاحظات التقديم',
      deliveryNotesPlaceholder: 'رقم الطاولة / ملاحظات المطبخ / ملاحظات التقديم...',
      deliverySaveLabel: 'حفظ التقديم',
      convertTitleTemplate: 'إصدار فاتورة للطلب {number}',
      convertOrderValue: 'قيمة الطلب',
      convertDepositTemplate: 'العربون المقبوض سابقًا: {amount}. أدخل هنا الدفعة الجديدة فقط؛ ستُسوّى سندات العربون مع الفاتورة دون تحصيلها مرة أخرى.',
      convertPayLabel: 'طريقة الدفع',
      payCreditFull: 'على حساب الضيف',
      payCashFull: 'نقدي بالكامل',
      payCard: 'بطاقة',
      payBank: 'تحويل بنكي',
      convertNewPaymentLabel: 'دفعة جديدة عند إصدار الفاتورة',
      convertNotesLabel: 'ملاحظات الفاتورة',
      convertNotesPlaceholder: 'اختياري',
      convertWarning: 'سيتم خصم الكميات من المخزون وإتمام الطلب. تأكد من توفر الأصناف المطلوبة.',
      convertSubmitLabel: 'إصدار الفاتورة',
      timelineTitleTemplate: 'متابعة طلب الضيف {number}',
      timelineDeliverySuffix: 'وقت التقديم',
      stagesTitle: 'مراحل تنفيذ الطلب',
      stageReceived: 'تم استلام الطلب',
      stageReviewed: 'تمت المراجعة',
      stagePlanning: 'قيد التجهيز',
      stageProducing: 'قيد التحضير',
      stageQuality: 'قيد الجودة',
      stageReadyShip: 'جاهز للتقديم',
      stageShipped: 'تم التقديم للمطبخ',
      stageDelivered: 'تم التقديم للضيف',
      stageInvoiced: 'تم إصدار الفاتورة',
      stageCollected: 'تم التحصيل',
      coverageTemplate: 'تغطية التحضير: {pct}% ({done}/{total} صنف)',
      allStagesDone: 'اكتملت جميع مراحل إعداد وتقديم الطلب.',
      viewProductionLink: 'عرض أوامر المطبخ',
      complaintLink: 'فتح شكوى الضيف',
      updateDeliveryBtn: 'تحديث وقت التقديم',
      addNoteBtn: 'إضافة ملاحظة',
      sendProductionBtn: 'إرسال لاحتياجات التحضير',
      detailTitleTemplate: 'طلب {number}',
      pageTitleDoc: 'طلب المطعم {number}',
      pageTitleDocGeneric: 'طلب مطعم',
      infoCustomer: 'الضيف',
      infoExpectedDelivery: 'وقت التقديم المتوقع',
      infoNoInvoice: 'لم تُصدر فاتورة',
      infoInvoiceSubTemplate: 'الفاتورة: {number}',
      infoDeliveryPct: 'نسبة التقديم',
      infoValue: 'قيمة الطلب',
      infoLinesCountTemplate: '{count} صنف',
      infoCollected: 'المقبوض',
      finPaidFull: 'مسدد بالكامل',
      finPartial: 'تحصيل جزئي',
      finNone: 'لم يتم التحصيل',
      infoRemaining: 'المتبقي',
      finBalancePaid: 'الرصيد مسدد',
      finOwed: 'مستحق على الضيف',
      infoOpsStatus: 'حالة التقديم',
      opsDeliveredFull: 'التقديم كامل',
      opsDeliveredPartial: 'تقديم جزئي',
      opsNotStarted: 'لم يبدأ التقديم',
      opsInvoicedTemplate: 'تمت الفوترة ({number})',
      opsNotInvoiced: 'لم تصدر فاتورة',
      detailItemsAria: 'أصناف طلب المطعم',
      colProduct: 'صنف المنيو',
      colQty: 'الكمية',
      colDelivered: 'المُقدَّم',
      colRemainingShortTemplate: 'متبقي {qty}',
      colBoxes: 'العبوات',
      colPrice: 'السعر',
      colDiscount: 'الخصم',
      colTotal: 'الإجمالي',
      actPrintDoc: 'طباعة الطلب',
      actShareDoc: 'واتساب',
      actTimelineDoc: 'سجل الحالات',
      actDeliverDoc: 'تسجيل تقديم',
      actHold: 'تعليق مؤقت',
      actResumeConfirmed: 'استئناف: تأكيد',
      actResumeProcessing: 'استئناف: تحضير',
      actReady: 'تحديد كجاهز',
      actUnready: 'إعادة للتحضير',
      actReschedule: 'تحديث وقت التقديم',
      actNote: 'إضافة ملاحظة',
      actDuplicate: 'نسخ الطلب',
      actProduction: 'إرسال لاحتياجات التحضير',
      actConvertDoc: 'إصدار فاتورة وإتمام',
      actCancelOrder: 'إلغاء الطلب',
      backToOrders: 'العودة لطلبات المطعم',
      backToOrdersShort: 'طلبات المطعم',
      errorNotFound: 'الطلب غير موجود أو لا تملك صلاحية عرضه.',
      whatsappTextTemplate: 'مرحباً {customer}\nطلبكم رقم {number} بتاريخ {date}\nالإجمالي: {total}\n{delivery}شكراً لزيارتكم.',
      exportSingleTitleTemplate: 'طلب المطعم {number}',
      exportSingleSubtitleTemplate: 'الضيف: {customer} — التاريخ: {date}',
      exportPreviewTemplate: 'معاينة طلب المطعم {number}',
      exportColProduct: 'صنف المنيو',
      exportColQty: 'الكمية',
      exportColDelivered: 'المُقدَّم',
      exportColPrice: 'السعر',
      exportColDisc: 'الخصم',
      exportColTotal: 'الإجمالي',
      tabOverview: 'نظرة عامة',
      tabAttachments: 'المرفقات',
      tabApprovals: 'الموافقات',
      tabRelated: 'المستندات المرتبطة',
      tabHistory: 'سجل الحركة',
      tabComments: 'التعليقات',
      infoSubtotal: 'الإجمالي الفرعي',
      infoTax: 'ضريبة الخدمة',
      infoShipping: 'التوصيل',
      infoOrderNotes: 'ملاحظات الطلب',
      infoDeliveryNotes: 'ملاحظات التقديم',
      commentPlaceholder: 'اكتب تعليقاً على هذا الطلب...',
      commentDeleteConfirm: 'حذف هذا التعليق؟',
      relatedKindQuotation: 'عرض المناسبة',
      relatedKindInvoice: 'فاتورة الطلب',
      relatedKindDelivery: 'أمر التوصيل',
      relatedKindProduction: 'أمر المطبخ',
      toastLoadDataError: 'تعذر تحميل بيانات الطلب.',
      toastSelectCustomer: 'اختر الضيف.',
      toastSelectWarehouse: 'اختر موقع التحضير.',
      toastAddLine: 'أضف صنفاً واحداً على الأقل بكمية أكبر من صفر.',
      toastCreditConfirmTemplate: 'إجمالي الطلب {total} يجعل رصيد الضيف {customer} يتجاوز حد الائتمان ({limit}). هل تريد المتابعة؟',
      toastSaveError: 'تعذر حفظ الطلب.',
      toastDeliveryQty: 'أدخل كمية تقديم أكبر من صفر لصنف واحد على الأقل.',
      toastDeliverySaved: 'تم تسجيل التقديم وتحديث حالة الطلب بنجاح.',
      toastDeliveryError: 'تعذر تسجيل التقديم.',
      toastInvoiceIssuedTemplate: 'تم إصدار الفاتورة {number} بنجاح وإتمام الطلب.',
      toastInvoiceError: 'تعذر إصدار الفاتورة.',
      toastDeliveryDateSaved: 'تم تحديث وقت التقديم المتوقع.',
      toastDeliveryDateError: 'تعذر تحديث وقت التقديم.',
      toastNoteSaved: 'تمت إضافة الملاحظة إلى سجل الطلب.',
      toastNoteError: 'تعذر إضافة الملاحظة.',
      toastDuplicatedTemplate: 'تم إنشاء نسخة من الطلب {number}.',
      toastDuplicateError: 'تعذر نسخ الطلب.',
      toastProductionCreatedTemplate: 'تم إنشاء {count} أمر مطبخ من احتياجات الطلب.',
      toastProductionSkippedTemplate: '{count} صنف له أمر قائم أو بلا وصفة — لم يُنشأ جديد.',
      toastProductionFailed: 'تعذر إرسال بعض الأصناف للتحضير.',
      toastNoLines: 'لا توجد أصناف في الطلب.',
      fieldsColumnHeader: 'بيانات الضيف',
      actDeleteCancelled: 'حذف الطلب الملغي',
      paginationTemplate: '{from} — {to} من {total}',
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
      defaultReturnReason: 'مرتجع طلب',
      toastSelectInvoice: 'اختر فاتورة الطلب الأصلية.',
      toastSaveError: 'تعذر تسجيل مرتجع الطلب.',
      detailTitleTemplate: 'مرتجع الطلب {number}',
      detailOriginalInvoiceLabel: 'فاتورة الطلب الأصلية',
      colProduct: 'صنف المنيو',
      colSold: 'المُقدَّم',
      itemsAria: 'أصناف المرتجع',
      specialStockTagTemplate: 'مكوّن مخفض • {number}',
      regularStockTag: 'مخزون المطعم',
      colBoxes: 'العدد',
      detailPrintLabel: 'طباعة مرتجع الطلب',
      toastOverQtyTemplate: 'الكمية المرتجعة من "{product}" تتجاوز القابل للإرجاع ({available}).',
      toastMissingSerialsTemplate: 'الصنف "{product}" يتتبع الأرقام التسلسلية — حدد الأرقام المُعادة من القائمة.',
      restoreBannerTemplate: 'سُجّل المرتجع على فاتورة المطعم {invoice}: {lines} سطر من مكونات الوصفات المخصومة قابل للرد إلى المخزون. ردّها فقط إذا لم تُستهلك فعلًا.',
      restoreHintTemplate: 'فاتورة مطعم خُصمت مكونات وصفاتها من المخزون ({lines} سطر). بعد حفظ المرتجع يمكنك ردّ المكونات من شاشة الطلبات — يُرد فقط ما لم يُستهلك فعلًا.',
      restoreOpenOrderTemplate: '{lines} سطر من مكونات الوصفات المخصومة لهذه الفاتورة قابل للرد إلى المخزون.',
      exchangeLabel: 'استبدال: إضافة أصناف بديلة — المرتجع يُسجل كرصيد دائن للضيف',
      exchangeSearchPlaceholder: 'بحث عن صنف بديل من المنيو...',
      refundMethodLabel: 'طريقة التعويض للضيف',
      refundPreviewHint: 'يُحسب الاسترداد النقدي من الجزء المسدد فقط، والباقي يُسجل كرصيد دائن للضيف.',
      refundBalanceLong: 'خصم من رصيد الضيف (دائن)',
      refundMethodBalance: 'رصيد الضيف',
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
