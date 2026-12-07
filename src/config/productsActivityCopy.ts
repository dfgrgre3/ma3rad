/**
 * Per-activity wording for the product catalog (/products) and product detail
 * (/products/:id). Resolution: activity override → family fallback → defaults.
 */

export interface ProductsActivityCopy {
  // ── Catalog page ──
  pageTitleTemplate: string;
  pageDescription: string;
  importLabel: string;
  exportLabel: string;
  newItemTemplate: string;
  statTotalLabel: string;
  statActiveHintTemplate: string;
  statInactiveHint: string;
  statQtyLabel: string;
  statStockValueLabel: string;
  statLowLabel: string;
  statOutLabel: string;
  statCategoriesLabel: string;
  statAttributesHintTemplate: string;
  selectedTemplate: string;
  exportSelectedLabel: string;
  activateSelectedLabel: string;
  deactivateSelectedLabel: string;
  clearSelectionLabel: string;
  loadingText: string;
  loadErrorTitle: string;
  retryLabel: string;
  emptyTitle: string;
  emptyHint: string;
  confirmBulkTemplate: string;
  toastBulkErrorTemplate: string;
  confirmDelete: string;
  toastDeleteErrorTemplate: string;
  toastDuplicateErrorTemplate: string;
  toastToggleErrorTemplate: string;
  toastExportErrorTemplate: string;
  toastFileReadErrorTemplate: string;
  // ── Stock modal ──
  stockAddReason: string;
  stockModalTitle: string;
  stockQtyWarning: string;
  stockCreatedTemplate: string;
  stockCreatedHint: string;
  stockError: string;
  stockSubmitLabel: string;
  stockWarehouseLabel: string;
  stockCurrentBalance: string;
  stockQtyAddedGeneralTemplate: string;
  stockQtyAddedBoxes: string;
  stockValueAddedGeneralTemplate: string;
  stockValueAddedM2: string;
  stockReasonLabel: string;
  // ── Import modal ──
  importModalTitle: string;
  importModalDesc: string;
  importTemplateLabel: string;
  importPickLabel: string;
  importPickHint: string;
  importImportingLabel: string;
  importCreatedTemplate: string;
  importMoreErrorsTemplate: string;
  closeLabel: string;
  cancelLabel: string;
  // ── Filters ──
  searchPlaceholder: string;
  advancedFiltersLabel: string;
  allTypesOption: string;
  allBrandsOption: string;
  allGradesOption: string;
  stockStatusAll: string;
  stockStatusIn: string;
  stockStatusLow: string;
  stockStatusOut: string;
  sortName: string;
  sortNewest: string;
  sortPriceAsc: string;
  sortPriceDesc: string;
  sortStockAsc: string;
  sortStockLow: string;
  sortStockHigh: string;
  statusActive: string;
  statusInactive: string;
  statusAll: string;
  clearFiltersLabel: string;
  // ── Table / cards ──
  colItem: string;
  colCode: string;
  colType: string;
  colBrand: string;
  colSizeGrade: string;
  colConversion: string;
  colCost: string;
  colUnitPrice: string;
  colBoxPrice: string;
  colStock: string;
  colActions: string;
  inactiveTag: string;
  stockUnitLabel: string;
  perBoxTemplate: string;
  piecesPerBoxTemplate: string;
  unitPriceLabelTemplate: string;
  costPerUnitLabel: string;
  boxPriceLabel: string;
  minOrderTemplate: string;
  boxesLabel: string;
  piecesLabel: string;
  actionDetails: string;
  actionAddStock: string;
  actionEdit: string;
  actionDuplicate: string;
  actionBarcodes: string;
  actionToggleOff: string;
  actionToggleOn: string;
  actionDelete: string;
  // ── Form modal tabs ──
  tabBasic: string;
  tabUnits: string;
  tabPricing: string;
  tabStock: string;
  tabItemsMaster: string;
  tabExtras: string;
  // ── Product detail page ──
  detailNotFound: string;
  detailBackLabel: string;
  nameRequired: string;
  toastSaveError: string;
  bomTitle: string;
  bomEmpty: string;
  bomFinished: string;
  bomComponent: string;
  bomColFinished: string;
  bomColBom: string;
  bomColVersion: string;
  bomColRole: string;
  bomColQty: string;
  bomColStatus: string;
  priceListsTitle: string;
  inventoryHistoryTitle: string;
  operationalFieldsTitle: string;
  // ── Detail header & tabs ──
  activeBadge: string;
  inactiveBadge: string;
  barcodeLabel: string;
  editLabel: string;
  availableTemplate: string;
  boxUnitLabel: string;
  pieceUnitLabel: string;
  tabOverview: string;
  tabBatches: string;
  tabInventory: string;
  tabSales: string;
  tabPurchases: string;
  tabVariants: string;
  tabImages: string;
  tabDocuments: string;
  tabHistory: string;
  tabActivity: string;
  // ── Detail tab contents ──
  overviewBasicTitle: string;
  overviewItemsTitle: string;
  overviewPricingTitle: string;
  inventoryDistTitle: string;
  inventoryEmpty: string;
  salesTabTitle: string;
  salesEmpty: string;
  purchasesTabTitle: string;
  purchasesEmpty: string;
  colDate: string;
  colCustomer: string;
  colSupplier: string;
  colQty: string;
  colTotal: string;
  colWarehouse: string;
  colReserved: string;
  colAvailable: string;
  colTotalRow: string;
  // ── Categories page (/categories) ──
  catTitle: string;
  catDesc: string;
  catNewLabel: string;
  catStatTotal: string;
  catStatMain: string;
  catStatProducts: string;
  catSearchPlaceholder: string;
  catTreeTitleTemplate: string;
  catEmpty: string;
  catCountTemplate: string;
  catViewProductsTitle: string;
  catAddSubTitle: string;
  catModalEditTitle: string;
  catModalAddTitle: string;
  catNameLabel: string;
  catNamePlaceholder: string;
  catParentLabel: string;
  catNoParentOption: string;
  catDescLabel: string;
  catDescPlaceholder: string;
  catSaveLabel: string;
  catToastErrorTemplate: string;
  catConfirmDelete: string;
  // ── Brands page (/brands) ──
  brandTitle: string;
  brandDesc: string;
  brandNewLabel: string;
  brandStatTotal: string;
  brandStatProducts: string;
  brandSearchPlaceholder: string;
  brandEmpty: string;
  brandCountTemplate: string;
  brandViewProductsTitle: string;
  brandModalEditTitle: string;
  brandModalAddTitle: string;
  brandNameLabel: string;
  brandNamePlaceholder: string;
  brandDescLabel: string;
  brandSaveLabel: string;
  brandToastErrorTemplate: string;
  brandConfirmDelete: string;
  brandLoading: string;
  brandEmptyTitle: string;
  brandEmptyHint: string;
  brandLinkedLabel: string;
  brandNoCountry: string;
  brandCountryLabel: string;
  brandCountryPlaceholder: string;
  brandNamePlaceholderModal: string;
  brandSaveEditLabel: string;
  brandSaveAddLabel: string;
  brandUpdatedToast: string;
  brandAddedToast: string;
  brandDeletedToast: string;
  brandDeleteBlockedTemplate: string;
  brandConfirmDeleteTemplate: string;
  brandSearchPlaceholderActual: string;
  brandLoadErrorTemplate: string;
  brandDeleteBlockedTitle: string;
  // ── Pricing page (/pricing) ──
  pricePageTitle: string;
  pricePageDesc: string;
  priceNewBtn: string;
  priceSearchPlaceholder: string;
  priceTypeRetail: string;
  priceTypeWholesale: string;
  priceTypeContractor: string;
  priceTypeVip: string;
  priceTypeProject: string;
  priceStatusActive: string;
  priceStatusInactive: string;
  priceDefaultBadge: string;
  priceItemsCountTemplate: string;
  priceValidityTemplate: string;
  priceDisableBtn: string;
  priceEnableBtn: string;
  priceViewPricesBtn: string;
  priceEmpty: string;
  priceCreateModalTitle: string;
  priceNameLabel: string;
  priceCustomerTypeLabel: string;
  priceValidFromLabel: string;
  priceValidToLabel: string;
  priceDefaultCheckbox: string;
  priceCreateBtn: string;
  priceModalTitleTemplate: string;
  priceModalCodeTemplate: string;
  pricePickerAria: string;
  priceM2Placeholder: string;
  priceBoxPlaceholder: string;
  priceMinQtyPlaceholder: string;
  priceAddBtn: string;
  priceTableAria: string;
  priceColItem: string;
  priceColSku: string;
  priceColPriceM2: string;
  priceColPriceBox: string;
  priceColMin: string;
  priceEmptyItems: string;
  priceLoadError: string;
  priceCreateError: string;
  priceAddItemError: string;
  // ── Promotions page (/promotions) ──
  promoPageTitle: string;
  promoPageDesc: string;
  promoSearchPlaceholder: string;
  promoTypePercentage: string;
  promoTypeFixedAmount: string;
  promoTypeBuyXGetY: string;
  promoTypeBundlePrice: string;
  promoAppliesAll: string;
  promoAppliesProducts: string;
  promoAppliesCategories: string;
  promoAppliesBrands: string;
  promoStatusRunning: string;
  promoStatusEnabled: string;
  promoStatusDisabled: string;
  promoPeriodTemplate: string;
  promoAppliesTemplate: string;
  promoMinOrderTemplate: string;
  promoDescribePercentage: string;
  promoDescribeFixed: string;
  promoDescribeBuyX: string;
  promoDescribeBundle: string;
  promoEmpty: string;
  promoCreateModalTitle: string;
  promoNameLabel: string;
  promoTypeLabel: string;
  promoAppliesLabel: string;
  promoPctLabel: string;
  promoAmountLabel: string;
  promoBundlePriceLabel: string;
  promoBundleUnitsLabel: string;
  promoBuyLabel: string;
  promoGetLabel: string;
  promoTargetIdsLabel: string;
  promoCouponLabel: string;
  promoMinOrderLabel: string;
  promoUsageLimitLabel: string;
  promoFromLabel: string;
  promoToLabel: string;
  promoNotesLabel: string;
  promoDeleteConfirmTemplate: string;
  promoLoadError: string;
  promoCreateError: string;
  // ── Inventory dashboard (/inventory overview) ──
  invDashDesc: string;
  invDashRefresh: string;
  invDashStatSkus: string;
  invDashStatZeroStock: string;
  invDashStatMovements: string;
  invDashStatValue: string;
  invDashStatAvailable: string;
  invDashStatReserved: string;
  invDashStatInspection: string;
  invDashStatLowStock: string;
  invDashLowNeed: string;
  invDashAllAvailable: string;
  invDashStatExpiring: string;
  invDashExpiringNeed: string;
  invDashNoExpiring: string;
  invDashStatExpired: string;
  invDashExpiredHintWarn: string;
  invDashNoExpired: string;
  invDashStatDamaged: string;
  invDashDamagedHint: string;
  invDashNoDamaged: string;
  invDashQuickActions: string;
  invDashActTransfer: string;
  invDashActReceiving: string;
  invDashActIssue: string;
  invDashActCount: string;
  invDashActAdjust: string;
  invDashActLots: string;
  invDashActReorder: string;
  invDashActWarehouses: string;
  invDashDistTitle: string;
  invDashAvailForIssue: string;
  invDashReservedForProd: string;
  invDashAlertsTitle: string;
  invDashViewLink: string;
  invDashLowAlertTemplate: string;
  invDashLowAlertDesc: string;
  invDashExpiringAlertTemplate: string;
  invDashExpiringAlertDesc: string;
  invDashExpiredAlertTemplate: string;
  invDashExpiredAlertDesc: string;
  invDashDamagedAlertTemplate: string;
  invDashDamagedAlertDesc: string;
  invDashNoAlerts: string;
  invDashAllGood: string;
  invDashWhDistTitle: string;
  invDashItemsCountTemplate: string;
  invDashAvailableLabel: string;
  invDashReservedLabel: string;
  invDashProblemTitle: string;
  invDashSecValuation: string;
  invDashSecBalances: string;
  invDashSecSpecial: string;
  invDashSecExpiry: string;
  invDashUnavailable: string;
  // ── Stock transfers (/inventory/transfers) ──
  trfTitle: string;
  trfDesc: string;
  trfNewBtn: string;
  trfRefreshTitle: string;
  trfSummaryTitle: string;
  trfWorkflowTitleTemplate: string;
  trfFilterWarehouse: string;
  trfAllWarehouses: string;
  trfFromDate: string;
  trfToDate: string;
  trfStatusFilterAria: string;
  trfAllRunning: string;
  trfStatusDraft: string;
  trfStatusRequested: string;
  trfStatusApproved: string;
  trfStatusPreparing: string;
  trfStatusInTransit: string;
  trfStatusReceivedPartial: string;
  trfStatusApprovedFull: string;
  trfStatusPreparingFull: string;
  trfStatusInTransitFull: string;
  trfStatusReceivedFull: string;
  trfStatusCompletedFull: string;
  trfStatusRejectedFull: string;
  trfStatusReceivedPartialFull: string;
  trfInterSiteOnly: string;
  trfHistoryTitleTemplate: string;
  trfTotalIn: string;
  trfTotalOut: string;
  trfHistAria: string;
  trfColNum: string;
  trfColDate: string;
  trfColProduct: string;
  trfColFromWh: string;
  trfColToWh: string;
  trfInterSiteTag: string;
  trfColQty: string;
  trfColCost: string;
  trfColBy: string;
  trfSystemFallback: string;
  trfHistEmpty: string;
  trfWfAria: string;
  trfColNumDate: string;
  trfColItems: string;
  trfItemsCountTemplate: string;
  trfColQtyReq: string;
  trfColShipRecv: string;
  trfShippedLabel: string;
  trfReceivedLabel: string;
  trfLostLabel: string;
  trfColStatus: string;
  trfColActions: string;
  trfActDetails: string;
  trfActSubmit: string;
  trfActApprove: string;
  trfActReject: string;
  trfActPrepare: string;
  trfActDispatch: string;
  trfActReceive: string;
  trfRejectTitle: string;
  trfWfEmpty: string;
  trfDetailsTitleTemplate: string;
  trfPrintBtn: string;
  trfCloseBtn: string;
  trfStatusLabel: string;
  trfSourceLabel: string;
  trfDestLabel: string;
  trfCreatorLabel: string;
  trfApproverLabel: string;
  trfDispatcherLabel: string;
  trfReceiverLabel: string;
  trfRejectReasonLabel: string;
  trfItemsAria: string;
  trfColReq: string;
  trfColShip: string;
  trfColRecv: string;
  trfColLost: string;
  trfReceiptsTitleTemplate: string;
  trfReceiptsAria: string;
  trfColVoucher: string;
  trfColReceiver: string;
  trfColReceivedActual: string;
  trfColMissing: string;
  trfColNotes: string;
  trfBatchesTitleTemplate: string;
  trfBatchesAria: string;
  trfColBatchNum: string;
  trfColTone: string;
  trfCreateTitle: string;
  trfCreateDesc: string;
  trfFromLabel: string;
  trfToLabel: string;
  trfDateLabel: string;
  trfItemsTitle: string;
  trfAddItem: string;
  trfSrItemTemplate: string;
  trfPickerAriaTemplate: string;
  trfSrQtyTemplate: string;
  trfQtyPlaceholderTemplate: string;
  trfRemoveAriaTemplate: string;
  trfNotesLabel: string;
  trfNotesPlaceholder: string;
  trfSaveDraft: string;
  trfSubmitBtn: string;
  trfReceiveTitleTemplate: string;
  trfReceiveDescTemplate: string;
  trfReceivedValidLabel: string;
  trfLostInputLabel: string;
  trfDamagedInputLabel: string;
  trfConfirmReceive: string;
  trfPrintDocTitleTemplate: string;
  trfPrintTitleTemplate: string;
  trfPrintDateLabel: string;
  trfPrintStatusLabel: string;
  trfPrintRouteTemplate: string;
  trfPrintEmployeeLabel: string;
  trfPrintNotesLabel: string;
  trfPrintRejectReasonLabel: string;
  trfPrintSignSender: string;
  trfPrintSignReceiver: string;
  // ── Stock ledger (/inventory/ledger) ──
  ledgerTitle: string;
  ledgerMovementsTemplate: string;
  ledgerExportBtn: string;
  ledgerExportOkTitle: string;
  ledgerExportNoPermTitle: string;
  ledgerExportTitle: string;
  ledgerExportFromTemplate: string;
  ledgerExportToTemplate: string;
  ledgerSearchPlaceholder: string;
  ledgerAllTypes: string;
  ledgerFromLabel: string;
  ledgerToLabel: string;
  ledgerEmpty: string;
  ledgerTableAria: string;
  ledgerColDate: string;
  ledgerColProduct: string;
  ledgerColWarehouse: string;
  ledgerColType: string;
  ledgerColIn: string;
  ledgerColOut: string;
  ledgerColLoss: string;
  ledgerColPrev: string;
  ledgerColBalance: string;
  ledgerColRef: string;
  ledgerColUser: string;
  ledgerColNotes: string;
  ledgerPageTemplate: string;
  ledgerPrevBtn: string;
  ledgerNextBtn: string;
  ledgerTypePurchase: string;
  ledgerTypeSale: string;
  ledgerTypePurchaseReturn: string;
  ledgerTypeSalesReturn: string;
  ledgerTypeReturnIn: string;
  ledgerTypeReturnOut: string;
  ledgerTypeTransferIn: string;
  ledgerTypeTransferOut: string;
  ledgerTypeAdjustAdd: string;
  ledgerTypeAdjustSub: string;
  ledgerTypeAdjust: string;
  ledgerTypeOpening: string;
  ledgerTypeStockCount: string;
  ledgerTypeDamage: string;
  ledgerTypeVoid: string;
  cntTitle: string;
  cntDesc: string;
  cntNewBtn: string;
  cntErrNoPerm: string;
  cntErrSelectWarehouse: string;
  cntErrWarehouseAccess: string;
  cntErrSelectItem: string;
  cntErrStartTemplate: string;
  cntToastViewDisabled: string;
  cntToastOpenError: string;
  cntToastDraftSaved: string;
  cntToastDraftFailTemplate: string;
  cntToastDraftFailFallback: string;
  cntToastSubmitFailTemplate: string;
  cntToastApproveFail: string;
  cntToastRejectFail: string;
  cntToastCancelFail: string;
  cntRejectPrompt: string;
  cntCancelConfirm: string;
  cntSearchPlaceholder: string;
  cntFilterAll: string;
  cntFilterCounting: string;
  cntFilterReview: string;
  cntFilterPosted: string;
  cntFilterCancelled: string;
  cntTableAria: string;
  cntColCode: string;
  cntColWarehouse: string;
  cntColDate: string;
  cntColOwner: string;
  cntColItems: string;
  cntItemsTemplate: string;
  cntColVariance: string;
  cntVarianceTemplate: string;
  cntColVarianceValue: string;
  cntColStatus: string;
  cntStPosted: string;
  cntStReview: string;
  cntStCancelled: string;
  cntStCounting: string;
  cntColActions: string;
  cntViewReport: string;
  cntEnterCount: string;
  cntEmpty: string;
  cntModalTitle: string;
  cntWarehouseLabel: string;
  cntNotesLabel: string;
  cntNotesPlaceholder: string;
  cntTypeLabel: string;
  cntTypeFull: string;
  cntTypePeriodic: string;
  cntTypeSurprise: string;
  cntTypeBlind: string;
  cntTypePartial: string;
  cntTypeSpot: string;
  cntBlindLabel: string;
  cntBlindHint: string;
  cntProductsLabel: string;
  cntProductSearchPlaceholder: string;
  cntBalanceTemplate: string;
  cntNoProducts: string;
  cntSelectedTemplate: string;
  cntHint: string;
  cntCancel: string;
  cntSubmit: string;
  cntSessionTitleTemplate: string;
  cntSaveDraft: string;
  cntCancelSession: string;
  cntExportExcel: string;
  cntPrintPdf: string;
  cntReportTitleTemplate: string;
  cntClose: string;
  cntSendReview: string;
  cntRejectRecount: string;
  cntApprovePost: string;
  cntPrevRejection: string;
  cntCountedTemplate: string;
  cntCountedLabel: string;
  cntRemainingLabel: string;
  cntVarianceLabel: string;
  cntItemSearchPlaceholder: string;
  cntKindLabel: string;
  cntKindPosted: string;
  cntKindCounting: string;
  cntCounterLabel: string;
  cntDateLabel: string;
  cntItemsTableAria: string;
  cntColName: string;
  cntColSystem: string;
  cntBlindHidden: string;
  cntColActual: string;
  cntActualPlaceholder: string;
  cntColDiff: string;
  cntDiffPending: string;
  cntMatch: string;
  cntColReason: string;
  cntReasonUnspecified: string;
  cntReasonPlaceholder: string;
  cntReasonBreakage: string;
  cntReasonTheft: string;
  cntReasonMiscount: string;
  cntReasonInputError: string;
  cntReasonSupplierShortage: string;
  cntReasonOther: string;
  cntColCost: string;
  cntColFinDiff: string;
  cntColNotes: string;
  cntNotePlaceholder: string;
  cntEmptySearch: string;
  cntExpColProduct: string;
  cntExpColSystem: string;
  cntExpColCounted: string;
  cntExpColDiff: string;
  cntExpColReason: string;
  cntExpColNotes: string;
  valTitle: string;
  valDesc: string;
  valExportBtn: string;
  valExportTitle: string;
  valExpColWarehouse: string;
  valExpColItems: string;
  valExpColQuantities: string;
  valExpColCost: string;
  valExpColRetail: string;
  valExpColProfit: string;
  valStatCost: string;
  valStatRetail: string;
  valStatProfit: string;
  valSectionTitle: string;
  valTableAria: string;
  valColWarehouse: string;
  valColItems: string;
  valItemsTemplate: string;
  valColQuantities: string;
  valColCost: string;
  valColRetail: string;
  valColProfit: string;
  valColMargin: string;
  valAbcTitle: string;
  valAbcDesc: string;
  valTierA: string;
  valTierB: string;
  valTierC: string;
  adjTitle: string;
  adjDesc: string;
  adjPendingTemplate: string;
  adjPendingPermApprove: string;
  adjPendingPermPost: string;
  adjLoadError: string;
  adjOptionsError: string;
  adjItemsDisabled: string;
  adjItemsError: string;
  adjFormError: string;
  adjSaveErrorTemplate: string;
  adjSearchPlaceholder: string;
  adjEmpty: string;
  adjTableAria: string;
  adjColCode: string;
  adjColWarehouse: string;
  adjColType: string;
  adjTypeDamage: string;
  adjTypeSubtract: string;
  adjTypeAdd: string;
  adjColReason: string;
  adjColQty: string;
  adjColValue: string;
  adjColStatus: string;
  adjStPosted: string;
  adjStRejected: string;
  adjStApproved: string;
  adjStPending: string;
  adjColActors: string;
  adjCreatedBy: string;
  adjApprovedBy: string;
  adjPostedBy: string;
  adjColActions: string;
  adjViewItems: string;
  adjReviewApprovals: string;
  adjReviewApprovalsTitle: string;
  adjDetailTitleTemplate: string;
  adjCloseDetails: string;
  adjInfoWarehouse: string;
  adjInfoType: string;
  adjInfoReason: string;
  adjInfoDate: string;
  adjInfoCreator: string;
  adjInfoApprover: string;
  adjInfoPoster: string;
  adjNotApproved: string;
  adjNotPosted: string;
  adjItemsTableAria: string;
  adjItemColName: string;
  adjItemColQty: string;
  adjItemColBoxes: string;
  adjBoxesTemplate: string;
  adjItemColCost: string;
  adjItemColTotal: string;
  adjCreateTitle: string;
  adjWarehouseLabel: string;
  adjTypeLabel: string;
  adjTypeAddBtn: string;
  adjTypeSubtractBtn: string;
  adjTypeDamageBtn: string;
  adjProductLabel: string;
  adjProductPickerAria: string;
  adjQtyLabelTemplate: 'الكمية ({unit})';
  adjQtyPlaceholderTemplate: 'كمية {unit}';
  adjReasonLabel: string;
  adjReasonPlaceholder: string;
  adjNotesLabel: string;
  adjNotesPlaceholder: string;
  adjCancel: string;
  adjSubmit: string;
}

const DEFAULTS: ProductsActivityCopy = {
  pageTitleTemplate: 'إدارة {products} المتكاملة',
  pageDescription: 'الأنواع والماركات والمقاسات والعدد والكمية والمترات والتسعير والمخزون والصور والمتغيرات · {profile}',
  importLabel: 'استيراد جدول بيانات',
  exportLabel: 'تصدير جدول بيانات',
  newItemTemplate: 'إضافة {item} جديد',
  statTotalLabel: 'إجمالي الأصناف',
  statActiveHintTemplate: 'نشط: {active} | موقوف: {inactive}',
  statInactiveHint: '',
  statQtyLabel: 'إجمالي الكميات',
  statStockValueLabel: 'قيمة المخزون',
  statLowLabel: 'أصناف قاربت على النفاذ',
  statOutLabel: 'أصناف نافدة',
  statCategoriesLabel: 'الأنواع / الماركات',
  statAttributesHintTemplate: '{count} خصائص',
  selectedTemplate: 'تم تحديد {count} صنف من الصفحة الحالية',
  exportSelectedLabel: 'تصدير المحدد',
  activateSelectedLabel: 'تفعيل المحدد',
  deactivateSelectedLabel: 'إيقاف المحدد',
  clearSelectionLabel: 'مسح التحديد',
  loadingText: 'جاري تحميل دليل الأصناف...',
  loadErrorTitle: 'تعذر تحميل البيانات',
  retryLabel: 'إعادة المحاولة',
  emptyTitle: 'لا توجد أصناف مطابقة',
  emptyHint: 'جرّب تعديل البحث أو أضف صنفًا جديدًا إلى الدليل.',
  confirmBulkTemplate: '{action} {count} صنف؟',
  toastBulkErrorTemplate: 'تعذر {action} الأصناف المحددة: {error}',
  confirmDelete: 'هل أنت متأكد من حذف/تعطيل هذا الصنف؟',
  toastDeleteErrorTemplate: 'تعذر الحذف: {error}',
  toastDuplicateErrorTemplate: 'تعذر نسخ الصنف: {error}',
  toastToggleErrorTemplate: 'تعذر تغيير حالة الصنف: {error}',
  toastExportErrorTemplate: 'تعذر التصدير: {error}',
  toastFileReadErrorTemplate: 'تعذر قراءة الملف: {error}',
  stockAddReason: 'إضافة كمية للمخزون',
  stockModalTitle: 'إضافة كمية للمخزون',
  stockQtyWarning: 'أدخل كمية أكبر من صفر في أحد المخازن.',
  stockCreatedTemplate: 'تم إنشاء {count} طلب إضافة',
  stockCreatedHint: 'لن يتغير الرصيد حتى الاعتماد والترحيل.',
  stockError: 'تعذر إضافة الكمية',
  stockSubmitLabel: 'إضافة للمخزون',
  stockWarehouseLabel: 'المخزن',
  stockCurrentBalance: 'الرصيد الحالي',
  stockQtyAddedGeneralTemplate: 'الكمية المضافة ({unit})',
  stockQtyAddedBoxes: 'عدد الكراتين المضافة',
  stockValueAddedGeneralTemplate: 'القيمة المضافة ({unit})',
  stockValueAddedM2: 'القيمة المضافة (م²)',
  stockReasonLabel: 'سبب الإضافة / ملاحظة',
  importModalTitle: 'استيراد الأصناف من جدول بيانات',
  importModalDesc: 'ارفع ملف جدول بيانات (.xlsx) لإضافة الأصناف دفعة واحدة',
  importTemplateLabel: 'تحميل قالب جدول بيانات جاهز',
  importPickLabel: 'اضغط لاختيار ملف جدول بيانات',
  importPickHint: 'يتم إنشاء الأنواع والماركات غير الموجودة تلقائيًا',
  importImportingLabel: 'جارٍ استيراد الأصناف...',
  importCreatedTemplate: 'تم إنشاء {count} صنفًا',
  importMoreErrorsTemplate: '... و{count} أخطاء أخرى',
  closeLabel: 'إغلاق',
  cancelLabel: 'إلغاء',
  searchPlaceholder: 'بحث بالاسم، الباركود، الكود، المقاس، النوع، الماركة...',
  advancedFiltersLabel: 'فلاتر متقدمة',
  allTypesOption: 'جميع الأنواع',
  allBrandsOption: 'جميع الماركات',
  allGradesOption: 'جميع الفرزات',
  stockStatusAll: 'حالة المخزون: الكل',
  stockStatusIn: 'متوفر',
  stockStatusLow: 'قارب على النفاذ',
  stockStatusOut: 'نافد',
  sortName: 'ترتيب: الاسم',
  sortNewest: 'الأحدث إضافة',
  sortPriceAsc: 'السعر: الأقل',
  sortPriceDesc: 'السعر: الأعلى',
  sortStockAsc: 'المخزون: الأقل',
  sortStockLow: 'المخزون: الأقل',
  sortStockHigh: 'المخزون: الأكثر',
  statusActive: 'الأصناف النشطة',
  statusInactive: 'الأصناف غير النشطة',
  statusAll: 'كل الأصناف',
  clearFiltersLabel: 'مسح عوامل التصفية',
  colItem: 'الصنف',
  colCode: 'الباركود / الكود',
  colType: 'نوع الصنف',
  colBrand: 'النوع والماركة',
  colSizeGrade: 'المقاس والفرز',
  colConversion: 'التحويل',
  colCost: 'التكلفة',
  colUnitPrice: 'سعر الوحدة',
  colBoxPrice: 'سعر الكرتونة',
  colStock: 'المخزون',
  colActions: 'الإجراءات',
  inactiveTag: 'موقوف',
  stockUnitLabel: 'وحدة المخزون',
  perBoxTemplate: '{qty} {unit} / كرتونة',
  piecesPerBoxTemplate: '{qty} قطعة / كرتونة',
  unitPriceLabelTemplate: 'سعر {unit}',
  costPerUnitLabel: 'التكلفة للوحدة',
  boxPriceLabel: 'سعر الكرتونة',
  minOrderTemplate: 'حد الطلب: {qty} {unit}',
  boxesLabel: 'كراتين',
  piecesLabel: 'قطع',
  actionDetails: 'عرض التفاصيل',
  actionAddStock: 'إضافة كمية للمخزون',
  actionEdit: 'تعديل',
  actionDuplicate: 'نسخ الصنف',
  actionBarcodes: 'طباعة باركود',
  actionToggleOff: 'إيقاف الصنف',
  actionToggleOn: 'تفعيل الصنف',
  actionDelete: 'حذف',
  tabBasic: 'البيانات الأساسية',
  tabUnits: 'المقاس والوحدات',
  tabPricing: 'التسعير',
  tabStock: 'المخزون',
  tabItemsMaster: 'بيانات الصنف المتكاملة',
  tabExtras: 'المتغيرات والصور',
  detailNotFound: 'المنتج غير موجود',
  detailBackLabel: 'العودة للمنتجات',
  nameRequired: 'اسم المنتج مطلوب.',
  toastSaveError: 'تعذر حفظ المنتج.',
  bomTitle: 'الاستخدام في قوائم الخامات (BOM)',
  bomEmpty: 'لا يُستخدم هذا الصنف في أي قائمة مواد.',
  bomFinished: 'منتج نهائي',
  bomComponent: 'مكوّن',
  bomColFinished: 'المنتج النهائي',
  bomColBom: 'قائمة المواد',
  bomColVersion: 'الإصدار',
  bomColRole: 'الدور',
  bomColQty: 'الكمية',
  bomColStatus: 'الحالة',
  priceListsTitle: 'قوائم الأسعار المرتبطة بالمنتج',
  inventoryHistoryTitle: 'حركات المخزون',
  operationalFieldsTitle: 'الحقول التشغيلية',
  activeBadge: 'نشط',
  inactiveBadge: 'غير نشط',
  barcodeLabel: 'باركود',
  editLabel: 'تعديل',
  availableTemplate: '{unit} متاح',
  boxUnitLabel: 'كرتونة',
  pieceUnitLabel: 'قطعة',
  tabOverview: 'نظرة عامة',
  tabBatches: 'الدفعات والنغمات',
  tabInventory: 'المخزون',
  tabSales: 'المبيعات',
  tabPurchases: 'المشتريات',
  tabVariants: 'الأنواع والمتغيرات',
  tabImages: 'الصور',
  tabDocuments: 'المستندات',
  tabHistory: 'السجل',
  tabActivity: 'النشاط',
  overviewBasicTitle: 'البيانات الأساسية',
  overviewItemsTitle: 'بيانات الصنف المتكاملة (Items Master)',
  overviewPricingTitle: 'الأسعار',
  inventoryDistTitle: 'توزيع المخزون بالمخازن',
  inventoryEmpty: 'لا توجد كميات مخزنة',
  salesTabTitle: 'آخر المبيعات (أحدث 15 حركة)',
  salesEmpty: 'لا توجد مبيعات',
  purchasesTabTitle: 'آخر المشتريات (أحدث 15 حركة)',
  purchasesEmpty: 'لا توجد مشتريات',
  colDate: 'التاريخ',
  colCustomer: 'العميل',
  colSupplier: 'المورد',
  colQty: 'الكمية',
  colTotal: 'الإجمالي',
  colWarehouse: 'المخزن',
  colReserved: 'محجوز',
  colAvailable: 'متاح',
  colTotalRow: 'الإجمالي',
  catTitle: 'أنواع المنتجات',
  catDesc: 'إدارة تصنيفات المنتجات والأنواع الفرعية',
  catNewLabel: 'إضافة نوع جديد',
  catStatTotal: 'إجمالي الأنواع',
  catStatMain: 'الأنواع الرئيسية',
  catStatProducts: 'المنتجات',
  catSearchPlaceholder: 'بحث في الأنواع والأنواع الفرعية...',
  catTreeTitleTemplate: 'شجرة الأنواع ({count})',
  catEmpty: 'لا توجد أنواع مطابقة.',
  catCountTemplate: '{count} منتج',
  catViewProductsTitle: 'عرض منتجات هذا النوع',
  catAddSubTitle: 'إضافة نوع فرعي',
  catModalEditTitle: 'تعديل النوع',
  catModalAddTitle: 'إضافة نوع جديد',
  catNameLabel: 'اسم النوع *',
  catNamePlaceholder: 'مثال: سيراميك أرضيات',
  catParentLabel: 'النوع الأب (اختياري)',
  catNoParentOption: 'بدون نوع أب (نوع رئيسي)',
  catDescLabel: 'الوصف',
  catDescPlaceholder: 'وصف النوع...',
  catSaveLabel: 'حفظ النوع',
  catToastErrorTemplate: 'خطأ: {error}',
  catConfirmDelete: 'هل أنت متأكد من حذف هذا النوع؟ لا يمكن الحذف إذا كان مرتبطًا بمنتجات.',
  brandTitle: 'ماركات المنتجات',
  brandDesc: 'إدارة ماركات المنتجات وتصنيفاتها',
  brandNewLabel: 'إضافة ماركة جديدة',
  brandStatTotal: 'إجمالي الماركات',
  brandStatProducts: 'المنتجات',
  brandSearchPlaceholder: 'بحث في الماركات...',
  brandEmpty: 'لا توجد ماركات مطابقة.',
  brandCountTemplate: '{count} منتج',
  brandViewProductsTitle: 'عرض منتجات هذه الماركة',
  brandModalEditTitle: 'تعديل الماركة',
  brandModalAddTitle: 'إضافة ماركة جديدة',
  brandNameLabel: 'اسم الماركة *',
  brandNamePlaceholder: 'مثال: ماركة البلاط',
  brandDescLabel: 'الوصف',
  brandSaveLabel: 'حفظ الماركة',
  brandToastErrorTemplate: 'خطأ: {error}',
  brandConfirmDelete: 'هل أنت متأكد من حذف هذه الماركة؟ لا يمكن الحذف إذا كانت مرتبطة بمنتجات.',
  brandLoading: 'جاري التحميل...',
  brandEmptyTitle: 'لا توجد ماركات مطابقة لبحثك',
  brandEmptyHint: 'جرب كلمات بحث مختلفة أو أضف ماركة جديدة',
  brandLinkedLabel: 'الأصناف المرتبطة',
  brandNoCountry: 'غير محدد الدولة',
  brandCountryLabel: 'الدولة / المنشأ',
  brandCountryPlaceholder: 'مثال: مصر',
  brandNamePlaceholderModal: 'مثال: سيراميكا كليوباترا',
  brandSaveEditLabel: 'حفظ التعديلات',
  brandSaveAddLabel: 'إضافة الماركة',
  brandUpdatedToast: 'تم تحديث بيانات الماركة بنجاح.',
  brandAddedToast: 'تم إضافة الماركة الجديدة بنجاح.',
  brandDeletedToast: 'تم حذف الماركة بنجاح.',
  brandDeleteBlockedTemplate: 'لا يمكن حذف "{name}" لأنها مرتبطة بـ {count} صنف. قم بحذف أو تعديل الأصناف أولاً.',
  brandConfirmDeleteTemplate: 'هل أنت متأكد من حذف ماركة "{name}"؟ هذا الإجراء لا يمكن التراجع عنه.',
  brandSearchPlaceholderActual: 'بحث باسم الماركة أو الدولة...',
  brandLoadErrorTemplate: 'فشل تحميل الماركات: {error}',
  brandDeleteBlockedTitle: 'لا يمكن الحذف: مرتبطة بمنتجات',
  pricePageTitle: 'قوائم الأسعار والخصومات',
  pricePageDesc: 'إعداد الخصومات وقوائم الأسعار المخصصة للعملاء والفئات',
  priceNewBtn: 'إنشاء قائمة أسعار',
  priceSearchPlaceholder: 'بحث باسم أو كود القائمة...',
  priceTypeRetail: 'بيع قطاعي',
  priceTypeWholesale: 'جملة الموزعين',
  priceTypeContractor: 'عملاء التوريد',
  priceTypeVip: 'عملاء VIP',
  priceTypeProject: 'مشاريع',
  priceStatusActive: 'نشطة',
  priceStatusInactive: 'معطلة',
  priceDefaultBadge: 'افتراضية',
  priceItemsCountTemplate: 'تضم {count} صنف بأسعار مخصصة.',
  priceValidityTemplate: 'الصلاحية: {from} → {to}',
  priceDisableBtn: 'تعطيل',
  priceEnableBtn: 'تفعيل',
  priceViewPricesBtn: 'عرض الأسعار',
  priceEmpty: 'لا توجد قوائم أسعار مطابقة',
  priceCreateModalTitle: 'إنشاء قائمة أسعار',
  priceNameLabel: 'اسم القائمة *',
  priceCustomerTypeLabel: 'نوع العملاء',
  priceValidFromLabel: 'صالح من',
  priceValidToLabel: 'صالح إلى',
  priceDefaultCheckbox: 'اجعلها القائمة الافتراضية',
  priceCreateBtn: 'إنشاء',
  priceModalTitleTemplate: 'أسعار: {name}',
  priceModalCodeTemplate: '{code} • {count} صنف',
  pricePickerAria: 'استعراض أصناف قائمة الأسعار',
  priceM2Placeholder: 'سعر الوحدة',
  priceBoxPlaceholder: 'سعر العبوة',
  priceMinQtyPlaceholder: 'الحد الأدنى للوحدة',
  priceAddBtn: 'إضافة',
  priceTableAria: 'أسعار مخصصة',
  priceColItem: 'الصنف',
  priceColSku: 'الكود',
  priceColPriceM2: 'سعر الوحدة',
  priceColPriceBox: 'سعر العبوة',
  priceColMin: 'الحد الأدنى',
  priceEmptyItems: 'لا توجد أسعار مخصصة — القائمة تستخدم السعر الأساسي للأصناف',
  priceLoadError: 'تعذر تحميل قوائم الأسعار.',
  priceCreateError: 'تعذر إنشاء القائمة.',
  priceAddItemError: 'تعذر إضافة الصنف.',
  promoPageTitle: 'العروض الترويجية والخصومات',
  promoPageDesc: 'إنشاء وجدولة الحملات الترويجية والخصومات الموسمية',
  promoSearchPlaceholder: 'بحث بالعروض الترويجية ثم اضغط إدخال...',
  promoTypePercentage: 'نسبة خصم %',
  promoTypeFixedAmount: 'خصم مبلغ ثابت',
  promoTypeBuyXGetY: 'اشترِ X واحصل على Y',
  promoTypeBundlePrice: 'سعر حزمة',
  promoAppliesAll: 'كل الأصناف',
  promoAppliesProducts: 'أصناف محددة',
  promoAppliesCategories: 'تصنيفات',
  promoAppliesBrands: 'ماركات',
  promoStatusRunning: 'نشط حالياً',
  promoStatusEnabled: 'مفعّل',
  promoStatusDisabled: 'معطّل',
  promoPeriodTemplate: 'من: {from} — إلى: {to}',
  promoAppliesTemplate: 'يطبق على: {applies}',
  promoMinOrderTemplate: 'الحد الأدنى للطلب: {amount}',
  promoDescribePercentage: 'خصم {pct}%',
  promoDescribeFixed: 'خصم {amount}',
  promoDescribeBuyX: 'اشترِ {buy} واحصل على {get}',
  promoDescribeBundle: 'سعر حزمة خاص',
  promoEmpty: 'لا توجد عروض ترويجية حالياً',
  promoCreateModalTitle: 'إنشاء عرض ترويجي',
  promoNameLabel: 'اسم العرض *',
  promoTypeLabel: 'نوع العرض',
  promoAppliesLabel: 'يطبق على',
  promoPctLabel: 'نسبة الخصم %',
  promoAmountLabel: 'مبلغ الخصم (ج)',
  promoBundlePriceLabel: 'سعر إجمالي الحزمة (ج)',
  promoBundleUnitsLabel: 'عدد الوحدات المؤهلة لكل حزمة',
  promoBuyLabel: 'اشترِ (كمية)',
  promoGetLabel: 'احصل على (كمية)',
  promoTargetIdsLabel: 'معرّفات المنتجات أو التصنيفات أو الماركات (افصل بينها بفاصلة)',
  promoCouponLabel: 'كود قسيمة اختياري',
  promoMinOrderLabel: 'حد أدنى للطلب (ج)',
  promoUsageLimitLabel: 'حد الاستخدام',
  promoFromLabel: 'من تاريخ *',
  promoToLabel: 'إلى تاريخ *',
  promoNotesLabel: 'ملاحظات',
  promoDeleteConfirmTemplate: 'حذف العرض "{name}"؟',
  promoLoadError: 'تعذر تحميل العروض.',
  promoCreateError: 'تعذر إنشاء العرض.',
  invDashDesc: 'نظرة شاملة على حالة المخزون والمؤشرات الرئيسية',
  invDashRefresh: 'تحديث',
  invDashStatSkus: 'إجمالي الأصناف',
  invDashStatZeroStock: 'الأصناف النافدة',
  invDashStatMovements: 'حركات المخزون اليوم',
  invDashStatValue: 'إجمالي قيمة المخزون',
  invDashStatAvailable: 'المخزون المتاح',
  invDashStatReserved: 'المحجوز للإنتاج',
  invDashStatInspection: 'تحت الفحص',
  invDashStatLowStock: 'أصناف منخفضة الرصيد',
  invDashLowNeed: 'تحتاج إعادة طلب',
  invDashAllAvailable: 'جميع الأصناف متوفرة',
  invDashStatExpiring: 'خامات قاربت على الانتهاء',
  invDashExpiringNeed: 'تحتاج متابعة',
  invDashNoExpiring: 'لا توجد تشغيلات قريبة من الانتهاء',
  invDashStatExpired: 'خامات منتهية الصلاحية',
  invDashExpiredHintWarn: 'محظورة للبيع',
  invDashNoExpired: 'لا توجد تشغيلات منتهية',
  invDashStatDamaged: 'بضاعة تالفة',
  invDashDamagedHint: 'تحتاج معالجة',
  invDashNoDamaged: 'لا توجد بضاعة تالفة',
  invDashQuickActions: 'إجراءات سريعة',
  invDashActTransfer: 'تحويل مخزني',
  invDashActReceiving: 'استلام بضاعة',
  invDashActIssue: 'إذن صرف جديد',
  invDashActCount: 'جرد جديد',
  invDashActAdjust: 'تسوية مخزون',
  invDashActLots: 'التشغيلات والصلاحية',
  invDashActReorder: 'إعادة الطلب',
  invDashActWarehouses: 'إدارة المخازن',
  invDashDistTitle: 'توزيع المخزون',
  invDashAvailForIssue: 'المتاح للصرف',
  invDashReservedForProd: 'محجوز للإنتاج',
  invDashAlertsTitle: 'تنبيهات تتطلب إجراء',
  invDashViewLink: 'عرض ←',
  invDashLowAlertTemplate: '{count} صنف منخفض الرصيد',
  invDashLowAlertDesc: 'يحتاج إنشاء طلبات شراء',
  invDashExpiringAlertTemplate: '{count} تشغيلة قاربت على الانتهاء',
  invDashExpiringAlertDesc: 'تحتاج بيع أو استخدام سريع',
  invDashExpiredAlertTemplate: '{count} تشغيلة منتهية الصلاحية',
  invDashExpiredAlertDesc: 'محظورة للبيع - تحتاج إعدام أو إرجاع',
  invDashDamagedAlertTemplate: '{count} صنف تالف',
  invDashDamagedAlertDesc: 'تحتاج معالجة أو إعدام',
  invDashNoAlerts: 'لا توجد تنبيهات',
  invDashAllGood: 'جميع مؤشرات المخزون في حالة جيدة',
  invDashWhDistTitle: 'توزيع الأرصدة حسب المستودع',
  invDashItemsCountTemplate: '{count} صنف',
  invDashAvailableLabel: 'متاح: {value}',
  invDashReservedLabel: 'محجوز: {value}',
  invDashProblemTitle: 'بعض مؤشرات المخزون غير متاحة',
  invDashSecValuation: 'التقييم',
  invDashSecBalances: 'الأرصدة',
  invDashSecSpecial: 'المخزون الخاص',
  invDashSecExpiry: 'الصلاحية',
  invDashUnavailable: 'غير متاح',
  trfTitle: 'التحويلات المخزنية ودورة الحياة الكاملة',
  trfDesc: 'طلب، اعتماد، تجهيز، إرسال، واستلام جزئي/كامل مع توثيق الفقد أو الرفض',
  trfNewBtn: 'طلب تحويل مخزني جديد',
  trfRefreshTitle: 'تحديث',
  trfSummaryTitle: 'ملخص أرصدة المخازن',
  trfWorkflowTitleTemplate: 'طلبات التحويل قيد التنفيذ ({count})',
  trfFilterWarehouse: 'تصفية حسب المخزن',
  trfAllWarehouses: 'كل المخازن',
  trfFromDate: 'من تاريخ',
  trfToDate: 'إلى تاريخ',
  trfStatusFilterAria: 'تصفية حسب الحالة',
  trfAllRunning: 'كل الحالات الجارية',
  trfStatusDraft: 'مسودة',
  trfStatusRequested: 'طلب جديد (بانتظار الاعتماد)',
  trfStatusApproved: 'معتمد',
  trfStatusPreparing: 'قيد التجهيز',
  trfStatusInTransit: 'في الطريق',
  trfStatusReceivedPartial: 'استلام جزئي',
  trfStatusApprovedFull: 'معتمد (جاهز للتجهيز)',
  trfStatusPreparingFull: 'قيد التجهيز والتحميل',
  trfStatusInTransitFull: 'قيد النقل والتوصيل',
  trfStatusReceivedFull: 'مستلم بالكامل',
  trfStatusCompletedFull: 'مكتمل مع فقد موثق',
  trfStatusRejectedFull: 'مرفوض / ملغي',
  trfStatusReceivedPartialFull: 'استلام جزئي (يوجد فقد/عجز)',
  trfInterSiteOnly: 'تحويلات بين المصانع فقط',
  trfHistoryTitleTemplate: 'سجل التحويلات المكتملة ({count})',
  trfTotalIn: 'إجمالي الوارد',
  trfTotalOut: 'إجمالي الصادر',
  trfHistAria: 'سجل حركات التحويل',
  trfColNum: 'رقم الحركة',
  trfColDate: 'التاريخ',
  trfColProduct: 'الصنف',
  trfColFromWh: 'من مخزن',
  trfColToWh: 'إلى مخزن',
  trfInterSiteTag: 'بين المصانع',
  trfColQty: 'الكمية',
  trfColCost: 'التكلفة',
  trfColBy: 'المنفذ',
  trfSystemFallback: 'النظام',
  trfHistEmpty: 'لا توجد حركات تحويل منفذة سابقة',
  trfWfAria: 'أوامر تحويل المخزون',
  trfColNumDate: 'رقم التحويل / التاريخ',
  trfColItems: 'عدد الأصناف',
  trfItemsCountTemplate: '{count} صنف',
  trfColQtyReq: 'الكمية المطلوبة',
  trfColShipRecv: 'المشحون / المستلم',
  trfShippedLabel: 'مشحون: {value}',
  trfReceivedLabel: 'مستلم: {value}',
  trfLostLabel: 'فقد: {value}',
  trfColStatus: 'الحالة',
  trfColActions: 'الإجراءات والمراحل',
  trfActDetails: 'التفاصيل',
  trfActSubmit: 'إرسال للاعتماد',
  trfActApprove: 'اعتماد',
  trfActReject: 'رفض',
  trfActPrepare: 'بدء التجهيز',
  trfActDispatch: 'إرسال وشحن',
  trfActReceive: 'استلام البضاعة',
  trfRejectTitle: 'رفض وإرجاع للمصدر',
  trfWfEmpty: 'لا توجد أوامر تحويل في هذه الحالة',
  trfDetailsTitleTemplate: 'تفاصيل أمر التحويل ({number})',
  trfPrintBtn: 'طباعة التحويل',
  trfCloseBtn: 'إغلاق',
  trfStatusLabel: 'الحالة:',
  trfSourceLabel: 'المصدر:',
  trfDestLabel: 'الوجهة:',
  trfCreatorLabel: 'المنشئ:',
  trfApproverLabel: 'المعتمد:',
  trfDispatcherLabel: 'المسؤول عن الإرسال:',
  trfReceiverLabel: 'المستلم:',
  trfRejectReasonLabel: 'سبب الرفض:',
  trfItemsAria: 'أصناف أمر التحويل',
  trfColReq: 'المطلوب',
  trfColShip: 'المشحون',
  trfColRecv: 'المستلم',
  trfColLost: 'الفقد',
  trfReceiptsTitleTemplate: 'سندات الاستلام ({count})',
  trfReceiptsAria: 'سندات استلام التحويل',
  trfColVoucher: 'السند',
  trfColReceiver: 'المستلم',
  trfColReceivedActual: 'المستلم فعليًا',
  trfColMissing: 'المفقود',
  trfColNotes: 'ملاحظات',
  trfBatchesTitleTemplate: 'تخصيصات التشغيلة/الدرجة ({count})',
  trfBatchesAria: 'تخصيصات دفعات التحويل',
  trfColBatchNum: 'رقم التشغيلة',
  trfColTone: 'الدرجه/العيار',
  trfCreateTitle: 'طلب تحويل مخزني جديد',
  trfCreateDesc: 'إنشاء طلب تحويل بين المخازن بانتظار الاعتماد',
  trfFromLabel: 'من مخزن (المصدر)',
  trfToLabel: 'إلى مخزن (الوجهة)',
  trfDateLabel: 'تاريخ التحويل',
  trfItemsTitle: 'الأصناف المراد تحويلها',
  trfAddItem: 'إضافة صنف',
  trfSrItemTemplate: 'الصنف {n}',
  trfPickerAriaTemplate: 'استعراض أصناف التحويل للسطر {n}',
  trfSrQtyTemplate: 'الكمية {n}',
  trfQtyPlaceholderTemplate: 'الكمية {unit}',
  trfRemoveAriaTemplate: 'حذف الصنف {n}',
  trfNotesLabel: 'ملاحظات التحويل',
  trfNotesPlaceholder: 'سبب التحويل أو بيانات السائق...',
  trfSaveDraft: 'حفظ كمسودة',
  trfSubmitBtn: 'إرسال الطلب للاعتماد',
  trfReceiveTitleTemplate: 'استلام شحنة التحويل ({number})',
  trfReceiveDescTemplate: 'من: {from} ← إلى: {to}',
  trfReceivedValidLabel: 'المستلم صالح ({unit})',
  trfLostInputLabel: 'فقد وعجز ({unit})',
  trfDamagedInputLabel: 'كسر وتالف ({unit})',
  trfConfirmReceive: 'تأكيد الاستلام وإضافة الرصيد',
  trfPrintDocTitleTemplate: 'تحويل {number}',
  trfPrintTitleTemplate: 'أمر تحويل بين المخازن — {number}',
  trfPrintDateLabel: 'التاريخ:',
  trfPrintStatusLabel: 'الحالة:',
  trfPrintRouteTemplate: 'من مخزن: {from} ← إلى مخزن: {to}',
  trfPrintEmployeeLabel: 'الموظف:',
  trfPrintNotesLabel: 'ملاحظات:',
  trfPrintRejectReasonLabel: 'سبب الرفض:',
  trfPrintSignSender: 'توقيع المسلِّم: ________',
  trfPrintSignReceiver: 'توقيع المستلِم: ________',
  ledgerTitle: 'سجل المخزون (Stock Ledger)',
  ledgerMovementsTemplate: '{count} حركة',
  ledgerExportBtn: 'تصدير',
  ledgerExportOkTitle: 'تصدير سجل الحركة إلى Excel',
  ledgerExportNoPermTitle: 'لا تملك صلاحية تصدير حركة المخزون',
  ledgerExportTitle: 'سجل حركة المخزون',
  ledgerExportFromTemplate: 'من {date}',
  ledgerExportToTemplate: 'إلى {date}',
  ledgerSearchPlaceholder: 'بحث بالمنتج أو رقم المرجع...',
  ledgerAllTypes: 'كل الأنواع',
  ledgerFromLabel: 'من',
  ledgerToLabel: 'إلى',
  ledgerEmpty: 'لا توجد حركات مطابقة',
  ledgerTableAria: 'دفتر حركة المخزون',
  ledgerColDate: 'التاريخ',
  ledgerColProduct: 'المنتج',
  ledgerColWarehouse: 'المخزن',
  ledgerColType: 'النوع',
  ledgerColIn: 'وارد',
  ledgerColOut: 'صادر',
  ledgerColLoss: 'فقد / تلف',
  ledgerColPrev: 'الرصيد السابق',
  ledgerColBalance: 'الرصيد بعد الحركة',
  ledgerColRef: 'المرجع الأصلي',
  ledgerColUser: 'المستخدم',
  ledgerColNotes: 'ملاحظات',
  ledgerPageTemplate: 'صفحة {page} من {total} — {count} نتيجة',
  ledgerPrevBtn: 'السابق',
  ledgerNextBtn: 'التالي',
  ledgerTypePurchase: 'شراء',
  ledgerTypeSale: 'بيع',
  ledgerTypePurchaseReturn: 'مرتجع شراء',
  ledgerTypeSalesReturn: 'مرتجع بيع',
  ledgerTypeReturnIn: 'مرتجع وارد',
  ledgerTypeReturnOut: 'مرتجع صادر',
  ledgerTypeTransferIn: 'تحويل وارد',
  ledgerTypeTransferOut: 'تحويل صادر',
  ledgerTypeAdjustAdd: 'تسوية إضافة',
  ledgerTypeAdjustSub: 'تسوية خصم',
  ledgerTypeAdjust: 'تسوية',
  ledgerTypeOpening: 'رصيد افتتاحي',
  ledgerTypeStockCount: 'تسوية جرد',
  ledgerTypeDamage: 'تالف',
  ledgerTypeVoid: 'إلغاء',
  cntTitle: 'جرد المخزون (Inventory Count)',
  cntDesc: 'متابعة ومطابقة الجرد الدوري والمفاجئ للمخازن والمعارض',
  cntNewBtn: 'بدء جلسة جرد جديدة',
  cntErrNoPerm: 'ليس لديك صلاحية بدء جلسة جرد.',
  cntErrSelectWarehouse: 'الرجاء اختيار مستودع الجرد.',
  cntErrWarehouseAccess: 'ليس لديك صلاحية الوصول إلى المخزن المحدد.',
  cntErrSelectItem: 'اختر صنفًا واحدًا على الأقل للجرد الجزئي أو المفاجئ.',
  cntErrStartTemplate: 'حدث خطأ أثناء بدء جلسة الجرد: {error}',
  cntToastViewDisabled: 'عرض أصناف الجرد معطل من إعدادات المنصة.',
  cntToastOpenError: 'تعذر فتح جلسة الجرد.',
  cntToastDraftSaved: 'تم حفظ المسودة بنجاح.',
  cntToastDraftFailTemplate: 'فشل حفظ المسودة: {error}',
  cntToastDraftFailFallback: 'فشل حفظ المسودة.',
  cntToastSubmitFailTemplate: 'فشل ترحيل الجرد: {error}',
  cntToastApproveFail: 'تعذر اعتماد الجرد.',
  cntToastRejectFail: 'تعذر رفض الجرد.',
  cntToastCancelFail: 'تعذر إلغاء جلسة الجرد.',
  cntRejectPrompt: 'اكتب سبب رفض الجرد وإعادته للعد:',
  cntCancelConfirm: 'هل تريد إلغاء جلسة الجرد؟ لن يتم تعديل أرصدة المخزون.',
  cntSearchPlaceholder: 'بحث برقم الجلسة، المخزن، أو القائم بالجرد...',
  cntFilterAll: 'كل الحالات',
  cntFilterCounting: 'قيد الجرد',
  cntFilterReview: 'بانتظار المراجعة',
  cntFilterPosted: 'مرحل',
  cntFilterCancelled: 'ملغى',
  cntTableAria: 'جلسات الجرد السابقة',
  cntColCode: 'كود الجلسة',
  cntColWarehouse: 'المخزن المستهدف',
  cntColDate: 'التاريخ',
  cntColOwner: 'المسؤول',
  cntColItems: 'الأصناف',
  cntItemsTemplate: '{count} صنف',
  cntColVariance: 'الفروقات',
  cntVarianceTemplate: '{count} أصناف',
  cntColVarianceValue: 'قيمة الفروقات',
  cntColStatus: 'الحالة',
  cntStPosted: 'مطابق ومرحل',
  cntStReview: 'بانتظار المراجعة',
  cntStCancelled: 'ملغى',
  cntStCounting: 'قيد الجرد والتعبئة',
  cntColActions: 'الخيارات',
  cntViewReport: 'عرض التقرير',
  cntEnterCount: 'إدخال الجرد',
  cntEmpty: 'لا توجد جلسات جرد سابقة',
  cntModalTitle: 'بدء جلسة جرد مخازن جديدة',
  cntWarehouseLabel: 'المخزن المراد جرده',
  cntNotesLabel: 'ملاحظات الجلسة',
  cntNotesPlaceholder: 'ملاحظات لفريق الجرد',
  cntTypeLabel: 'نوع الجرد',
  cntTypeFull: 'جرد كلي شامل (لكل المنتجات)',
  cntTypePeriodic: 'جرد دوري مجدول',
  cntTypeSurprise: 'جرد مفاجئ',
  cntTypeBlind: 'عدّ أعمى (Blind Count)',
  cntTypePartial: 'جرد جزئي',
  cntTypeSpot: 'جرد عشوائي سريع',
  cntBlindLabel: 'تفعيل العد الأعمى (Blind Count)',
  cntBlindHint: 'إخفاء كميات النظام الدفترية عن فريق الجرد أثناء الإدخال لمنع الانحياز وضمان دقة ونزاهة الحصر الفعلي.',
  cntProductsLabel: 'الأصناف المطلوب جردها',
  cntProductSearchPlaceholder: 'ابحث باسم الصنف أو الكود...',
  cntBalanceTemplate: 'رصيد: {value}',
  cntNoProducts: 'لا توجد أصناف نشطة في النظام.',
  cntSelectedTemplate: 'تم اختيار {count} صنف',
  cntHint: '* عند الضغط على "بدء الجرد"، سيقوم النظام بتثبيت وحفظ الأرصدة الدفترية الحالية للأصناف لمقارنتها لاحقاً مع الكميات التي ستقوم بعدّها وإدخالها.',
  cntCancel: 'إلغاء',
  cntSubmit: 'توليد جلسة وبدء الجرد',
  cntSessionTitleTemplate: 'جلسة الجرد: {code} ({warehouse})',
  cntSaveDraft: 'حفظ كمسودة',
  cntCancelSession: 'إلغاء الجلسة',
  cntExportExcel: 'تصدير Excel',
  cntPrintPdf: 'طباعة / PDF',
  cntReportTitleTemplate: 'تقرير الجرد {code}',
  cntClose: 'إغلاق',
  cntSendReview: 'إرسال الجرد للمراجعة والاعتماد',
  cntRejectRecount: 'رفض وإعادة للعد',
  cntApprovePost: 'اعتماد وترحيل الفروقات',
  cntPrevRejection: 'سبب الرفض السابق:',
  cntCountedTemplate: '{counted}/{total}',
  cntCountedLabel: 'أصناف تم جردها',
  cntRemainingLabel: 'أصناف متبقية',
  cntVarianceLabel: 'فروقات مسجلة',
  cntItemSearchPlaceholder: 'بحث داخل أصناف الجرد...',
  cntKindLabel: 'النوع:',
  cntKindPosted: 'مرحل ومعتمد',
  cntKindCounting: 'قيد الجرد الفعلي',
  cntCounterLabel: 'القائم بالجرد:',
  cntDateLabel: 'التاريخ:',
  cntItemsTableAria: 'أصناف جلسة الجرد',
  cntColName: 'اسم الصنف',
  cntColSystem: 'رصيد النظام',
  cntBlindHidden: '🔒 مخفي (عدّ أعمى)',
  cntColActual: 'الجرد الفعلي',
  cntActualPlaceholder: 'أدخل الجرد الفعلي',
  cntColDiff: 'الفارق',
  cntDiffPending: 'يحتسب بعد الإدخال',
  cntMatch: 'مطابق',
  cntColReason: 'سبب الفارق',
  cntReasonUnspecified: 'غير محدد',
  cntReasonPlaceholder: '-- سبب الفارق --',
  cntReasonBreakage: 'كسر وتلف',
  cntReasonTheft: 'عجز / فقد',
  cntReasonMiscount: 'خطأ في العد',
  cntReasonInputError: 'خطأ إدخال سابق',
  cntReasonSupplierShortage: 'عجز توريد',
  cntReasonOther: 'أخرى',
  cntColCost: 'سعر التكلفة',
  cntColFinDiff: 'الفارق المالي',
  cntColNotes: 'ملاحظات',
  cntNotePlaceholder: 'ملاحظة',
  cntEmptySearch: 'لا توجد أصناف تطابق البحث',
  cntExpColProduct: 'الصنف',
  cntExpColSystem: 'الكمية بالنظام',
  cntExpColCounted: 'الكمية المعدودة',
  cntExpColDiff: 'الفرق',
  cntExpColReason: 'السبب',
  cntExpColNotes: 'ملاحظات',
  valTitle: 'تقييم المخزون (Inventory Valuation)',
  valDesc: 'حساب القيمة المالية الحالية للبضائع المتاحة بسعر التكلفة وسعر البيع',
  valExportBtn: 'تصدير التقرير المالي في جدول بيانات',
  valExportTitle: 'تقييم المخزون حسب المستودع',
  valExpColWarehouse: 'المستودع',
  valExpColItems: 'الأصناف',
  valExpColQuantities: 'الكميات حسب الوحدة',
  valExpColCost: 'قيمة المخزون بالتكلفة',
  valExpColRetail: 'قيمة المخزون بسعر البيع',
  valExpColProfit: 'الربح المتوقع',
  valStatCost: 'إجمالي قيمة المخزون بالتكلفة',
  valStatRetail: 'إجمالي قيمة البيع (سعر المعرض)',
  valStatProfit: 'الربح المتوقع للمخزون بالكامل',
  valSectionTitle: 'توزيع وتقييم البضاعة حسب المخازن',
  valTableAria: 'تقييم المخزون',
  valColWarehouse: 'المخزن',
  valColItems: 'عدد الأصناف',
  valItemsTemplate: '{count} صنف',
  valColQuantities: 'الكميات حسب الوحدة',
  valColCost: 'القيمة بسعر الشراء',
  valColRetail: 'القيمة بسعر البيع',
  valColProfit: 'الربح المتوقع',
  valColMargin: 'هامش الربح %',
  valAbcTitle: 'تصنيف القيمة (ABC Analysis) حسب المستودع',
  valAbcDesc: 'توزيع رأس المال المستثمر في المخزون',
  valTierA: 'A (أساسي)',
  valTierB: 'B (متوسط)',
  valTierC: 'C (منخفض)',
  adjTitle: 'تسويات المخزون',
  adjDesc: 'طلب ← اعتماد من مستخدم آخر ← ترحيل مخزني ومالي',
  adjPendingTemplate: '{count} طلب تسوية بانتظار الاعتماد أو الترحيل',
  adjPendingPermApprove: 'اعتماد: تحتاج صلاحية inventory.adjustment.approve. ',
  adjPendingPermPost: 'ترحيل: تحتاج صلاحية inventory.adjustment.post.',
  adjLoadError: 'تعذر تحميل التسويات.',
  adjOptionsError: 'تعذر تحميل خيارات التسوية.',
  adjItemsDisabled: 'عرض بنود التسوية معطل من إعدادات المنصة.',
  adjItemsError: 'تعذر تحميل تفاصيل التسوية.',
  adjFormError: 'الرجاء تعبئة كافة الحقول المطلوبة وإدخال كمية أكبر من الصفر.',
  adjSaveErrorTemplate: 'حدث خطأ أثناء حفظ طلب التسوية: {error}',
  adjSearchPlaceholder: 'بحث برقم التسوية، المخزن، أو السبب...',
  adjEmpty: 'لا توجد تسويات مسجلة',
  adjTableAria: 'تسويات المخزون',
  adjColCode: 'رقم التسوية',
  adjColWarehouse: 'المخزن',
  adjColType: 'نوع التسوية',
  adjTypeDamage: 'تالف (-)',
  adjTypeSubtract: 'عجز / صرف (-)',
  adjTypeAdd: 'زيادة / إضافة (+)',
  adjColReason: 'سبب التسوية',
  adjColQty: 'الكمية',
  adjColValue: 'القيمة',
  adjColStatus: 'الحالة',
  adjStPosted: 'مرحّلة',
  adjStRejected: 'مرفوضة',
  adjStApproved: 'معتمدة - بانتظار الترحيل',
  adjStPending: 'بانتظار الاعتماد',
  adjColActors: 'منشئ الطلب / المعتمد / المرحّل',
  adjCreatedBy: 'الإنشاء:',
  adjApprovedBy: 'الاعتماد:',
  adjPostedBy: 'الترحيل:',
  adjColActions: 'الخيارات',
  adjViewItems: 'عرض البنود',
  adjReviewApprovals: 'مراجعة في صندوق الموافقات',
  adjReviewApprovalsTitle: 'تُعالج اعتمادات التسويات من صندوق الموافقات',
  adjDetailTitleTemplate: 'تفاصيل تسوية المخزون: {code}',
  adjCloseDetails: 'إغلاق التفاصيل',
  adjInfoWarehouse: 'المستودع',
  adjInfoType: 'نوع التسوية',
  adjInfoReason: 'السبب',
  adjInfoDate: 'التاريخ',
  adjInfoCreator: 'منشئ الطلب',
  adjInfoApprover: 'المعتمد',
  adjInfoPoster: 'المرحّل',
  adjNotApproved: 'لم يعتمد بعد',
  adjNotPosted: 'لم ترحّل بعد',
  adjItemsTableAria: 'أصناف التسوية',
  adjItemColName: 'الصنف',
  adjItemColQty: 'الكمية',
  adjItemColBoxes: 'عدد الصناديق',
  adjBoxesTemplate: '{count} صندوق',
  adjItemColCost: 'سعر التكلفة',
  adjItemColTotal: 'القيمة الإجمالية',
  adjCreateTitle: 'طلب تسوية مخزنية جديدة',
  adjWarehouseLabel: 'المخزن المستهدف',
  adjTypeLabel: 'نوع التسوية',
  adjTypeAddBtn: 'إضافة رصيد (+)',
  adjTypeSubtractBtn: 'عجز / سحب (-)',
  adjTypeDamageBtn: 'تالف (-)',
  adjProductLabel: 'الصنف المراد تسويته',
  adjProductPickerAria: 'استعراض أصناف التسوية المخزنية',
  adjQtyLabelTemplate: 'الكمية ({unit})',
  adjQtyPlaceholderTemplate: 'كمية {unit}',
  adjReasonLabel: 'سبب التسوية',
  adjReasonPlaceholder: 'مثال: تلف أثناء الترتيب، زيادة في الشحنة',
  adjNotesLabel: 'ملاحظات إضافية',
  adjNotesPlaceholder: 'ملاحظات أو تفاصيل أكثر...',
  adjCancel: 'إلغاء',
  adjSubmit: 'حفظ التسوية',
};

const OVERRIDES: Record<string, Partial<ProductsActivityCopy>> = {
  ceramics: {
    statTotalLabel: 'إجمالي أصناف البلاط',
    statQtyLabel: 'إجمالي مساحات البلاط',
    emptyTitle: 'لا توجد أصناف بلاط مطابقة',
    emptyHint: 'جرّب تعديل البحث أو أضف بلاطة جديدة إلى الدليل.',
    loadingText: 'جاري تحميل دليل البلاط...',
    selectedTemplate: 'تم تحديد {count} صنف بلاط من الصفحة الحالية',
    colItem: 'البلاط',
    colSizeGrade: 'المقاس والدرج',
    colConversion: 'التحويل',
    perBoxTemplate: '{qty} م² / كرتونة',
    piecesPerBoxTemplate: '{qty} قطعة / كرتونة',
    boxesLabel: 'كراتين',
    minOrderTemplate: 'حد المشروع: {qty} {unit}',
    confirmDelete: 'هل أنت متأكد من حذف/تعطيل هذا الصنف؟',
    nameRequired: 'اسم الصنف مطلوب.',
    detailNotFound: 'الصنف غير موجود',
    detailBackLabel: 'العودة للبلاط',
    importModalTitle: 'استيراد البلاط من جدول بيانات',
    importModalDesc: 'ارفع ملف جدول بيانات (.xlsx) لإضافة أصناف البلاط دفعة واحدة',
    importCreatedTemplate: 'تم إنشاء {count} صنف بلاط',
    bomEmpty: 'لا يُستخدم هذا الصنف في أي قائمة خامات.',
    toastSaveError: 'تعذر حفظ الصنف.',
    salesTabTitle: 'آخر مبيعات البلاط (أحدث 15 حركة)',
    salesEmpty: 'لا توجد مبيعات مسجلة',
    purchasesTabTitle: 'آخر مشتريات البلاط (أحدث 15 حركة)',
    purchasesEmpty: 'لا توجد مشتريات مسجلة',
    inventoryDistTitle: 'توزيع مخزون البلاط بالمخازن',
    inventoryEmpty: 'لا توجد كميات مخزنة من هذا الصنف',
    catTitle: 'أنواع البلاط',
    catDesc: 'إدارة تصنيفات البلاط والأنواع الفرعية',
    catNewLabel: 'إضافة نوع بلاط جديد',
    catStatTotal: 'إجمالي أنواع البلاط',
    catStatMain: 'الأنواع الرئيسية',
    catStatProducts: 'أصناف البلاط',
    catSearchPlaceholder: 'بحث في أنواع البلاط...',
    catTreeTitleTemplate: 'شجرة أنواع البلاط ({count})',
    catNameLabel: 'اسم النوع *',
    catNamePlaceholder: 'مثال: بلاط أرضيات',
    catDescPlaceholder: 'وصف نوع البلاط...',
    catSaveLabel: 'حفظ نوع البلاط',
    catConfirmDelete: 'هل أنت متأكد من حذف هذا النوع؟ لا يمكن الحذف إذا كان مرتبطًا بأصناف بلاط.',
    brandTitle: 'ماركات البلاط',
    brandDesc: 'إدارة ماركات البلاط وتصنيفاتها',
    brandNewLabel: 'إضافة ماركة بلاط جديدة',
    brandStatTotal: 'إجمالي ماركات البلاط',
    brandStatProducts: 'أصناف البلاط',
    brandSearchPlaceholder: 'بحث في ماركات البلاط...',
    brandEmpty: 'لا توجد ماركات بلاط مطابقة.',
    brandNamePlaceholder: 'مثال: ماركة بلاط',
    brandSaveLabel: 'حفظ ماركة البلاط',
    brandConfirmDelete: 'هل أنت متأكد من حذف هذه الماركة؟ لا يمكن الحذف إذا كانت مرتبطة بأصناف بلاط.',
    pricePageTitle: 'قوائم تسعير السيراميك والمواد',
    pricePageDesc: 'إعداد الخصومات وقوائم الأسعار المخصصة للمقاولين والتجار وكبار العملاء',
    priceTypeContractor: 'سعر المقاولين',
    priceItemsCountTemplate: 'تضم {count} صنف بلاط بأسعار مخصصة.',
    priceM2Placeholder: 'سعر المتر',
    priceBoxPlaceholder: 'سعر الكرتونة',
    priceMinQtyPlaceholder: 'الحد الأدنى للمتر',
    priceColPriceM2: 'سعر المتر',
    priceColPriceBox: 'سعر الكرتونة',
    promoPageTitle: 'عروض البلاط الترويجية',
    promoPageDesc: 'إنشاء وجدولة عروض وخصومات البلاط الموسمية',
    promoAppliesProducts: 'بلاط محدد',
    promoEmpty: 'لا توجد عروض ترويجية على البلاط حالياً',
    promoCreateModalTitle: 'إنشاء عرض بلاط ترويجي',
    promoNameLabel: 'اسم العرض *',
    promoTargetIdsLabel: 'معرّفات البلاط أو التصنيفات أو الماركات (افصل بينها بفاصلة)',
    promoMinOrderLabel: 'حد أدنى للطلب بالمتر (ج)',
    invDashDesc: 'نظرة شاملة على مخزون البلاط والمؤشرات الرئيسية',
    invDashStatExpiring: 'بلاط قاربت تشغيلة على الانتهاء',
    invDashExpiringNeed: 'تحتاج بيع أو استخدام سريع',
    invDashNoExpiring: 'لا توجد تشغيلات بلاط قريبة من الانتهاء',
    invDashStatExpired: 'بلاط منتهي الصلاحية',
    invDashExpiredHintWarn: 'محظور للبيع',
    invDashNoExpired: 'لا توجد تشغيلات بلاط منتهية',
    invDashStatDamaged: 'بلاط تالف',
    invDashDamagedHint: 'يحتاج فرز أو إعدام',
    invDashNoDamaged: 'لا يوجد بلاط تالف',
    invDashLowAlertTemplate: '{count} صنف بلاط منخفض الرصيد',
    invDashExpiringAlertTemplate: '{count} تشغيلة بلاط قاربت على الانتهاء',
    invDashExpiredAlertTemplate: '{count} تشغيلة بلاط منتهية الصلاحية',
    invDashDamagedAlertTemplate: '{count} صنف بلاط تالف',
    invDashActIssue: 'إذن صرف مواد',
    trfTitle: 'تحويلات البلاط ودورة الحياة الكاملة',
    trfDesc: 'طلب، اعتماد، تجهيز، إرسال، واستلام بلاط بين المخازن والمواقع',
    trfNewBtn: 'طلب تحويل بلاط جديد',
    trfSummaryTitle: 'ملخص أرصدة مخازن البلاط',
    trfWorkflowTitleTemplate: 'طلبات تحويل البلاط قيد التنفيذ ({count})',
    trfHistoryTitleTemplate: 'سجل تحويلات البلاط المكتملة ({count})',
    trfWfAria: 'أوامر تحويل البلاط',
    trfActReceive: 'استلام البلاط',
    trfDetailsTitleTemplate: 'تفاصيل أمر تحويل البلاط ({number})',
    trfPrintBtn: 'طباعة التحويل',
    trfCreateTitle: 'طلب تحويل بلاط جديد',
    trfCreateDesc: 'إنشاء طلب تحويل بلاط بين المخازن بانتظار الاعتماد',
    trfItemsTitle: 'أصناف البلاط المراد تحويلها',
    trfPickerAriaTemplate: 'استعراض أصناف البلاط للتحويل للسطر {n}',
    trfReceiveTitleTemplate: 'استلام شحنة تحويل البلاط ({number})',
    trfConfirmReceive: 'تأكيد استلام البلاط وإضافة الرصيد',
    trfHistEmpty: 'لا توجد حركات تحويل بلاط منفذة سابقة',
    trfWfEmpty: 'لا توجد أوامر تحويل بلاط في هذه الحالة',
    ledgerTitle: 'سجل حركة البلاط (Stock Ledger)',
    ledgerExportTitle: 'سجل حركة البلاط',
    ledgerTypeSale: 'بيع بلاط',
    ledgerTypePurchase: 'شراء بلاط',
    cntTitle: 'جرد البلاط (Inventory Count)',
    cntDesc: 'متابعة ومطابقة الجرد الدوري والمفاجئ لمخازن البلاط والمعارض',
    cntColName: 'اسم الصنف / البلاط',
    cntProductsLabel: 'أصناف البلاط المطلوب جردها',
    cntNoProducts: 'لا توجد أصناف بلاط نشطة في النظام.',
    cntItemsTemplate: '{count} صنف بلاط',
    cntVarianceTemplate: '{count} أصناف بلاط',
    cntEmpty: 'لا توجد جلسات جرد بلاط سابقة',
    cntReportTitleTemplate: 'تقرير جرد البلاط {code}',
    valTitle: 'تقييم مخزون البلاط (Inventory Valuation)',
    valDesc: 'حساب القيمة المالية الحالية للبلاط المتاح بسعر التكلفة وسعر البيع',
    valExportTitle: 'تقييم مخزون البلاط حسب المستودع',
    valStatRetail: 'إجمالي قيمة بيع البلاط (سعر المعرض)',
    valStatProfit: 'الربح المتوقع من مخزون البلاط بالكامل',
    valItemsTemplate: '{count} صنف بلاط',
    adjTitle: 'تسويات مخزون البلاط',
    adjDesc: 'طلب ← اعتماد من مستخدم آخر ← ترحيل مخزني ومالي لمخزون البلاط',
    adjProductLabel: 'صنف البلاط المراد تسويته',
    adjProductPickerAria: 'استعراض أصناف بلاط التسوية المخزنية',
    adjReasonPlaceholder: 'مثال: كسر بلاط أثناء الترتيب، زيادة في الشحنة',
    adjDetailTitleTemplate: 'تفاصيل تسوية مخزون البلاط: {code}',
    adjItemColName: 'صنف البلاط',
  },
  showroom: {
    statTotalLabel: 'إجمالي أصناف المعرض',
    statQtyLabel: 'إجمالي قطع المعرض',
    emptyTitle: 'لا توجد أصناف معرض مطابقة',
    emptyHint: 'جرّب تعديل البحث أو أضف قطعة جديدة إلى الدليل.',
    loadingText: 'جاري تحميل دليل المعرض...',
    selectedTemplate: 'تم تحديد {count} صنف من المعرض',
    colItem: 'القطعة / الصنف',
    colSizeGrade: 'المقاس',
    piecesPerBoxTemplate: '{qty} قطعة',
    boxesLabel: 'قطع',
    minOrderTemplate: 'حد القطع: {qty}',
    nameRequired: 'اسم الصنف مطلوب.',
    detailNotFound: 'الصنف غير موجود',
    detailBackLabel: 'العودة للمعرض',
    importModalTitle: 'استيراد أصناف المعرض من جدول بيانات',
    importCreatedTemplate: 'تم إنشاء {count} صنف معرض',
    priceListsTitle: 'قوائم الأسعار المرتبطة بالصنف',
    salesTabTitle: 'آخر مبيعات المعرض (أحدث 15 حركة)',
    salesEmpty: 'لا توجد مبيعات مسجلة',
    inventoryDistTitle: 'توزيع مخزون المعرض',
    inventoryEmpty: 'لا توجد كميات مخزنة من هذه القطعة',
    catTitle: 'أنواع المعرض',
    catDesc: 'إدارة تصنيفات القطع والأنواع الفرعية',
    catNewLabel: 'إضافة نوع جديد',
    catStatTotal: 'إجمالي أنواع المعرض',
    catStatMain: 'الأنواع الرئيسية',
    catStatProducts: 'قطع المعرض',
    catSearchPlaceholder: 'بحث في أنواع المعرض...',
    catTreeTitleTemplate: 'شجرة أنواع المعرض ({count})',
    catNameLabel: 'اسم النوع *',
    catNamePlaceholder: 'مثال: كراسي',
    catDescPlaceholder: 'وصف النوع...',
    catSaveLabel: 'حفظ النوع',
    catConfirmDelete: 'هل أنت متأكد من حذف هذا النوع؟ لا يمكن الحذف إذا كان مرتبطًا بقطع.',
    brandTitle: 'ماركات المعرض',
    brandDesc: 'إدارة ماركات قطع المعرض',
    brandNewLabel: 'إضافة ماركة جديدة',
    brandStatTotal: 'إجمالي ماركات المعرض',
    brandStatProducts: 'قطع المعرض',
    brandSearchPlaceholder: 'بحث في ماركات المعرض...',
    brandEmpty: 'لا توجد ماركات معرض مطابقة.',
    brandNamePlaceholder: 'مثال: ماركة القطعة',
    brandSaveLabel: 'حفظ الماركة',
    brandConfirmDelete: 'هل أنت متأكد من حذف هذه الماركة؟ لا يمكن الحذف إذا كانت مرتبطة بقطع.',
    pricePageTitle: 'قوائم أسعار المعرض',
    pricePageDesc: 'إعداد قوائم أسعار وخصومات قطع المعرض حسب العميل أو الفئة',
    priceNewBtn: 'إنشاء قائمة أسعار',
    priceTypeContractor: 'عملاء الجملة',
    priceItemsCountTemplate: 'تضم {count} قطعة بأسعار مخصصة.',
    priceM2Placeholder: 'سعر القطعة',
    priceBoxPlaceholder: 'سعر الحزمة',
    priceMinQtyPlaceholder: 'الحد الأدنى للقطعة',
    priceColPriceM2: 'سعر القطعة',
    priceColPriceBox: 'سعر الحزمة',
    promoPageTitle: 'عروض المعرض الترويجية',
    promoPageDesc: 'إنشاء وجدولة عروض وخصومات قطع المعرض الموسمية',
    promoAppliesProducts: 'قطع محددة',
    promoEmpty: 'لا توجد عروض ترويجية على المعرض حالياً',
    promoCreateModalTitle: 'إنشاء عرض المعرض ترويجي',
    promoTargetIdsLabel: 'معرّفات القطع أو التصنيفات أو الماركات (افصل بينها بفاصلة)',
    promoMinOrderLabel: 'حد أدنى للطلب بالقطعة (ج)',
    invDashDesc: 'نظرة شاملة على قطع المعرض والمؤشرات الرئيسية',
    invDashStatExpiring: 'قطع قاربت على الانتهاء',
    invDashNoExpiring: 'لا توجد قطع قريبة من الانتهاء',
    invDashStatExpired: 'قطع منتهية الصلاحية',
    invDashNoExpired: 'لا توجد قطع منتهية',
    invDashStatDamaged: 'قطع تالفة',
    invDashNoDamaged: 'لا توجد قطع تالفة',
    invDashLowAlertTemplate: '{count} قطعة منخفضة الرصيد',
    invDashExpiringAlertTemplate: '{count} قطعة قاربت على الانتهاء',
    invDashExpiredAlertTemplate: '{count} قطعة منتهية الصلاحية',
    invDashDamagedAlertTemplate: '{count} قطعة تالفة',
    invDashActIssue: 'إذن صرف قطع',
    trfTitle: 'تحويلات المعرض ودورة الحياة الكاملة',
    trfDesc: 'طلب، اعتماد، تجهيز، إرسال، واستلام قطع المعرض بين المخازن',
    trfNewBtn: 'طلب تحويل قطع جديد',
    trfSummaryTitle: 'ملخص أرصدة مخازن المعرض',
    trfWorkflowTitleTemplate: 'طلبات تحويل المعرض قيد التنفيذ ({count})',
    trfHistoryTitleTemplate: 'سجل تحويلات المعرض المكتملة ({count})',
    trfWfAria: 'أوامر تحويل قطع المعرض',
    trfActReceive: 'استلام القطع',
    trfDetailsTitleTemplate: 'تفاصيل أمر تحويل المعرض ({number})',
    trfCreateTitle: 'طلب تحويل قطع جديد',
    trfCreateDesc: 'إنشاء طلب تحويل قطع بين المخازن بانتظار الاعتماد',
    trfItemsTitle: 'قطع المعرض المراد تحويلها',
    trfPickerAriaTemplate: 'استعراض قطع المعرض للتحويل للسطر {n}',
    trfReceiveTitleTemplate: 'استلام شحنة تحويل المعرض ({number})',
    trfConfirmReceive: 'تأكيد استلام القطع وإضافة الرصيد',
    trfHistEmpty: 'لا توجد حركات تحويل منفذة سابقة',
    trfWfEmpty: 'لا توجد أوامر تحويل في هذه الحالة',
    ledgerTitle: 'سجل حركة المعرض (Stock Ledger)',
    ledgerExportTitle: 'سجل حركة المعرض',
    ledgerTypeSale: 'بيع من المعرض',
    cntTitle: 'جرد المعرض (Inventory Count)',
    cntDesc: 'متابعة ومطابقة الجرد الدوري والمفاجئ لقطع المعرض',
    cntColName: 'اسم القطعة / الصنف',
    cntProductsLabel: 'قطع المعرض المطلوب جردها',
    cntNoProducts: 'لا توجد قطع نشطة في النظام.',
    cntItemsTemplate: '{count} قطعة',
    cntVarianceTemplate: '{count} قطع',
    cntEmpty: 'لا توجد جلسات جرد معرض سابقة',
    cntReportTitleTemplate: 'تقرير جرد المعرض {code}',
    valTitle: 'تقييم مخزون المعرض (Inventory Valuation)',
    valDesc: 'حساب القيمة المالية الحالية لقطع المعرض المتاحة بسعر التكلفة وسعر البيع',
    valExportTitle: 'تقييم مخزون المعرض حسب المستودع',
    valStatRetail: 'إجمالي قيمة بيع قطع المعرض',
    valStatProfit: 'الربح المتوقع من مخزون المعرض بالكامل',
    valItemsTemplate: '{count} قطعة',
    adjTitle: 'تسويات مخزون المعرض',
    adjDesc: 'طلب ← اعتماد من مستخدم آخر ← ترحيل مخزني ومالي لقطع المعرض',
    adjProductLabel: 'القطعة المراد تسويتها',
    adjProductPickerAria: 'استعراض قطع المعرض للتسوية المخزنية',
    adjReasonPlaceholder: 'مثال: كسر قطعة أثناء العرض، زيادة في الشحنة',
    adjDetailTitleTemplate: 'تفاصيل تسوية مخزون المعرض: {code}',
    adjItemColName: 'القطعة',
    adjBoxesTemplate: '{count} حزمة',
  },
  manufacturing: {
    statTotalLabel: 'إجمالي أصناف الإنتاج',
    statQtyLabel: 'إجمالي كميات الإنتاج',
    emptyTitle: 'لا توجد أصناف إنتاج مطابقة',
    emptyHint: 'جرّب تعديل البحث أو أضف صنف إنتاج جديداً.',
    loadingText: 'جاري تحميل دليل الإنتاج...',
    selectedTemplate: 'تم تحديد {count} صنف إنتاج',
    colItem: 'المنتج / الصنف',
    colSizeGrade: 'المقاس',
    colBoxPrice: 'سعر العبوة',
    perBoxTemplate: '{qty} {unit} / عبوة',
    piecesPerBoxTemplate: '{qty} قطعة / عبوة',
    boxesLabel: 'عبوات',
    piecesLabel: 'قطع',
    nameRequired: 'اسم الصنف مطلوب.',
    detailNotFound: 'الصنف غير موجود',
    detailBackLabel: 'العودة للإنتاج',
    importModalTitle: 'استيراد أصناف الإنتاج من جدول بيانات',
    importModalDesc: 'ارفع ملف جدول بيانات (.xlsx) لإضافة أصناف الإنتاج دفعة واحدة',
    importCreatedTemplate: 'تم إنشاء {count} صنف إنتاج',
    bomTitle: 'الاستخدام في قوائم الخامات (BOM)',
    bomEmpty: 'لا يُستخدم هذا الصنف في أي قائمة مواد.',
    priceListsTitle: 'قوائم أسعار التوريد المرتبطة بالصنف',
    salesTabTitle: 'آخر أوامر التسليم (أحدث 15 حركة)',
    salesEmpty: 'لا توجد أوامر تسليم مسجلة',
    purchasesTabTitle: 'آخر أوامر الشراء (أحدث 15 حركة)',
    purchasesEmpty: 'لا توجد أوامر شراء مسجلة',
    inventoryDistTitle: 'توزيع مخزون الإنتاج',
    inventoryEmpty: 'لا توجد كميات مخزنة من هذا الصنف',
    catTitle: 'أنواع الإنتاج',
    catDesc: 'إدارة تصنيفات منتجات الإنتاج والأنواع الفرعية',
    catNewLabel: 'إضافة نوع إنتاج جديد',
    catStatTotal: 'إجمالي أنواع الإنتاج',
    catStatMain: 'الأنواع الرئيسية',
    catStatProducts: 'أصناف الإنتاج',
    catSearchPlaceholder: 'بحث في أنواع الإنتاج...',
    catTreeTitleTemplate: 'شجرة أنواع الإنتاج ({count})',
    catNameLabel: 'اسم النوع *',
    catNamePlaceholder: 'مثال: منتجات أخشاب',
    catDescPlaceholder: 'وصف النوع...',
    catSaveLabel: 'حفظ نوع الإنتاج',
    catConfirmDelete: 'هل أنت متأكد من حذف هذا النوع؟ لا يمكن الحذف إذا كان مرتبطًا بأصناف إنتاج.',
    brandTitle: 'ماركات الإنتاج',
    brandDesc: 'إدارة ماركات منتجات الإنتاج',
    brandNewLabel: 'إضافة ماركة إنتاج جديدة',
    brandStatTotal: 'إجمالي ماركات الإنتاج',
    brandStatProducts: 'أصناف الإنتاج',
    brandSearchPlaceholder: 'بحث في ماركات الإنتاج...',
    brandEmpty: 'لا توجد ماركات إنتاج مطابقة.',
    brandNamePlaceholder: 'مثال: ماركة المنتج',
    brandSaveLabel: 'حفظ ماركة الإنتاج',
    brandConfirmDelete: 'هل أنت متأكد من حذف هذه الماركة؟ لا يمكن الحذف إذا كانت مرتبطة بأصناف إنتاج.',
    pricePageTitle: 'قوائم أسعار الإنتاج والتوريد',
    pricePageDesc: 'إعداد قوائم أسعار المنتجات وشرائح الخصومات لعملاء التوريد',
    priceTypeContractor: 'عملاء التوريد',
    priceItemsCountTemplate: 'تضم {count} صنف إنتاج بأسعار مخصصة.',
    priceM2Placeholder: 'سعر الوحدة',
    priceBoxPlaceholder: 'سعر العبوة',
    priceMinQtyPlaceholder: 'الحد الأدنى للعبوة',
    priceColPriceBox: 'سعر العبوة',
    promoPageTitle: 'عروض الإنتاج الترويجية',
    promoPageDesc: 'إنشاء وجدولة عروض وخصومات منتجات الإنتاج',
    promoAppliesProducts: 'منتجات محددة',
    promoEmpty: 'لا توجد عروض ترويجية على الإنتاج حالياً',
    promoCreateModalTitle: 'إنشاء عرض إنتاج ترويجي',
    promoTargetIdsLabel: 'معرّفات المنتجات أو التصنيفات أو الماركات (افصل بينها بفاصلة)',
    invDashDesc: 'نظرة شاملة على مخزون الإنتاج والخامات والمؤشرات الرئيسية',
    invDashStatReserved: 'المحجوز للإنتاج',
    invDashStatExpiring: 'خامات الإنتاج قاربت على الانتهاء',
    invDashExpiringNeed: 'تحتاج استخدام أو استبدال',
    invDashNoExpiring: 'لا توجد تشغيلات خامات قريبة من الانتهاء',
    invDashStatExpired: 'خامات إنتاج منتهية الصلاحية',
    invDashNoExpired: 'لا توجد خامات منتهية',
    invDashStatDamaged: 'خامات وإنتاج تالف',
    invDashNoDamaged: 'لا توجد خامات تالفة',
    invDashLowAlertTemplate: '{count} صنف إنتاج منخفض الرصيد',
    invDashLowAlertDesc: 'يحتاج إنشاء أوامر شراء/إنتاج',
    invDashExpiringAlertTemplate: '{count} تشغيلة خامات قاربت على الانتهاء',
    invDashExpiredAlertTemplate: '{count} تشغيلة خامات منتهية الصلاحية',
    invDashDamagedAlertTemplate: '{count} صنف خامات تالف',
    invDashActIssue: 'إذن صرف خامات',
    invDashActReceiving: 'استلام خامات',
    trfTitle: 'تحويلات الإنتاج والخامات ودورة الحياة الكاملة',
    trfDesc: 'طلب، اعتماد، تجهيز، إرسال، واستلام خامات ومنتجات بين المصانع والمخازن',
    trfNewBtn: 'طلب تحويل إنتاج جديد',
    trfSummaryTitle: 'ملخص أرصدة مخازن الإنتاج',
    trfWorkflowTitleTemplate: 'طلبات تحويل الإنتاج قيد التنفيذ ({count})',
    trfHistoryTitleTemplate: 'سجل تحويلات الإنتاج المكتملة ({count})',
    trfInterSiteOnly: 'تحويلات بين المصانع فقط',
    trfWfAria: 'أوامر تحويل الإنتاج والخامات',
    trfActReceive: 'استلام الإنتاج',
    trfDetailsTitleTemplate: 'تفاصيل أمر تحويل الإنتاج ({number})',
    trfCreateTitle: 'طلب تحويل إنتاج جديد',
    trfCreateDesc: 'إنشاء طلب تحويل بين المصانع والمخازن بانتظار الاعتماد',
    trfItemsTitle: 'خامات ومنتجات الإنتاج المراد تحويلها',
    trfPickerAriaTemplate: 'استعراض أصناف الإنتاج للتحويل للسطر {n}',
    trfReceiveTitleTemplate: 'استلام شحنة تحويل الإنتاج ({number})',
    trfConfirmReceive: 'تأكيد استلام الإنتاج وإضافة الرصيد',
    trfHistEmpty: 'لا توجد حركات تحويل إنتاج منفذة سابقة',
    trfWfEmpty: 'لا توجد أوامر تحويل إنتاج في هذه الحالة',
    ledgerTitle: 'سجل حركة الإنتاج والخامات (Stock Ledger)',
    ledgerExportTitle: 'سجل حركة الإنتاج والخامات',
    ledgerTypeSale: 'أمر تسليم',
    ledgerTypePurchase: 'أمر شراء',
    cntTitle: 'جرد الإنتاج والخامات (Inventory Count)',
    cntDesc: 'متابعة ومطابقة الجرد الدوري والمفاجئ لمخازن الإنتاج والخامات',
    cntColName: 'اسم المنتج / الخامة',
    cntProductsLabel: 'أصناف الإنتاج والخامات المطلوب جردها',
    cntNoProducts: 'لا توجد أصناف إنتاج نشطة في النظام.',
    cntItemsTemplate: '{count} صنف إنتاج',
    cntVarianceTemplate: '{count} أصناف إنتاج',
    cntEmpty: 'لا توجد جلسات جرد إنتاج سابقة',
    cntReportTitleTemplate: 'تقرير جرد الإنتاج {code}',
    valTitle: 'تقييم مخزون الإنتاج والخامات (Inventory Valuation)',
    valDesc: 'حساب القيمة المالية الحالية للإنتاج والخامات المتاحة بسعر التكلفة وسعر البيع',
    valExportTitle: 'تقييم مخزون الإنتاج والخامات حسب المستودع',
    valStatRetail: 'إجمالي قيمة بيع الإنتاج (سعر التوريد)',
    valStatProfit: 'الربح المتوقع من مخزون الإنتاج والخامات بالكامل',
    valItemsTemplate: '{count} صنف إنتاج',
    adjTitle: 'تسويات مخزون الإنتاج والخامات',
    adjDesc: 'طلب ← اعتماد من مستخدم آخر ← ترحيل مخزني ومالي لمخزون الإنتاج والخامات',
    adjProductLabel: 'صنف الإنتاج المراد تسويته',
    adjProductPickerAria: 'استعراض أصناف الإنتاج والخامات للتسوية',
    adjReasonPlaceholder: 'مثال: تالف خامات أثناء التخزين، عجز استلام',
    adjDetailTitleTemplate: 'تفاصيل تسوية مخزون الإنتاج: {code}',
    adjItemColName: 'المنتج / الخامة',
    adjItemColBoxes: 'عدد العبوات',
    adjBoxesTemplate: '{count} عبوة',
  },
  restaurant: {
    statTotalLabel: 'إجمالي أصناف المنيو',
    statQtyLabel: 'إجمالي كميات المنيو',
    emptyTitle: 'لا توجد أصناف منيو مطابقة',
    emptyHint: 'جرّب تعديل البحث أو أضف صنف منيو جديداً.',
    loadingText: 'جاري تحميل المنيو...',
    selectedTemplate: 'تم تحديد {count} صنف منيو',
    searchPlaceholder: 'بحث بالاسم، الباركود، الكود، الفئة...',
    colItem: 'صنف المنيو',
    colType: 'فئة الصنف',
    colSizeGrade: 'الوصف',
    colConversion: 'التجهيز',
    colUnitPrice: 'سعر الصنف',
    colBoxPrice: 'سعر الوجبة',
    boxesLabel: 'وجبات',
    piecesLabel: 'حصص',
    minOrderTemplate: 'الحد الأدنى: {qty}',
    tabUnits: 'الحجم والوحدات',
    tabItemsMaster: 'بيانات الصنف',
    tabExtras: 'الصور والمتغيرات',
    nameRequired: 'اسم الصنف مطلوب.',
    detailNotFound: 'الصنف غير موجود',
    detailBackLabel: 'العودة للمنيو',
    importModalTitle: 'استيراد المنيو من جدول بيانات',
    importModalDesc: 'ارفع ملف جدول بيانات (.xlsx) لإضافة أصناف المنيو دفعة واحدة',
    importCreatedTemplate: 'تم إنشاء {count} صنف منيو',
    importPickLabel: 'اضغط لاختيار ملف المنيو',
    importImportingLabel: 'جارٍ استيراد المنيو...',
    importPickHint: 'يتم إنشاء الفئات غير الموجودة تلقائيًا',
    bomTitle: 'الاستخدام في الوصفات',
    bomEmpty: 'لا تُستخدم هذه المادة في أي وصفة.',
    bomColFinished: 'الطبق',
    bomColBom: 'الوصفة',
    bomFinished: 'طبق',
    bomComponent: 'مكوّن',
    priceListsTitle: 'قوائم الأسعار المرتبطة بالصنف',
    inventoryHistoryTitle: 'حركات المخزون',
    operationalFieldsTitle: 'الحقول التشغيلية',
    tabBatches: 'الوصفات والمكونات',
    tabInventory: 'المخزون',
    boxUnitLabel: 'وجبة',
    pieceUnitLabel: 'حصة',
    salesTabTitle: 'آخر طلبات المنيو (أحدث 15 حركة)',
    salesEmpty: 'لا توجد طلبات مسجلة',
    purchasesTabTitle: 'آخر مشتريات المطعم (أحدث 15 حركة)',
    purchasesEmpty: 'لا توجد مشتريات مسجلة',
    inventoryDistTitle: 'توزيع مخزون المنيو',
    inventoryEmpty: 'لا توجد كميات مخزنة من هذا الصنف',
    colCustomer: 'الضيف',
    catTitle: 'فئات المنيو',
    catDesc: 'إدارة فئات الأصناف والأنواع الفرعية',
    catNewLabel: 'إضافة فئة جديدة',
    catStatTotal: 'إجمالي فئات المنيو',
    catStatMain: 'الفئات الرئيسية',
    catStatProducts: 'أصناف المنيو',
    catSearchPlaceholder: 'بحث في فئات المنيو...',
    catTreeTitleTemplate: 'شجرة فئات المنيو ({count})',
    catNameLabel: 'اسم الفئة *',
    catNamePlaceholder: 'مثال: مشويات',
    catDescPlaceholder: 'وصف الفئة...',
    catSaveLabel: 'حفظ الفئة',
    catConfirmDelete: 'هل أنت متأكد من حذف هذه الفئة؟ لا يمكن الحذف إذا كانت مرتبطة بأصناف منيو.',
    brandTitle: 'ماركات المنيو',
    brandDesc: 'إدارة ماركات أصناف المنيو',
    brandNewLabel: 'إضافة ماركة جديدة',
    brandStatTotal: 'إجمالي ماركات المنيو',
    brandStatProducts: 'أصناف المنيو',
    brandSearchPlaceholder: 'بحث في ماركات المنيو...',
    brandEmpty: 'لا توجد ماركات منيو مطابقة.',
    brandNamePlaceholder: 'مثال: ماركة المنيو',
    brandSaveLabel: 'حفظ الماركة',
    brandConfirmDelete: 'هل أنت متأكد من حذف هذه الماركة؟ لا يمكن الحذف إذا كانت مرتبطة بأصناف منيو.',
    pricePageTitle: 'قوائم أسعار المنيو',
    pricePageDesc: 'إعداد أسعار وأصناف المنيو حسب فئة الضيوف والعروض',
    priceTypeRetail: 'ضيوف عاديين',
    priceTypeWholesale: 'طلبات كبيرة',
    priceTypeContractor: 'عملاء دائمين',
    priceItemsCountTemplate: 'تضم {count} صنف منيو بأسعار مخصصة.',
    priceM2Placeholder: 'سعر الصنف',
    priceBoxPlaceholder: 'سعر الحصة',
    priceMinQtyPlaceholder: 'الحد الأدنى للحصة',
    priceColPriceM2: 'سعر الصنف',
    priceColPriceBox: 'سعر الحصة',
    priceEmptyItems: 'لا توجد أسعار مخصصة — القائمة تستخدم السعر الأساسي لأصناف المنيو',
    promoPageTitle: 'عروض المنيو الترويجية',
    promoPageDesc: 'إنشاء وجدولة عروض وخصومات المنيو الموسمية',
    promoAppliesProducts: 'أصناف منيو محددة',
    promoAppliesAll: 'كل أصناف المنيو',
    promoEmpty: 'لا توجد عروض ترويجية على المنيو حالياً',
    promoCreateModalTitle: 'إنشاء عرض منيو ترويجي',
    promoNameLabel: 'اسم العرض *',
    promoTargetIdsLabel: 'معرّفات أصناف المنيو أو التصنيفات أو الماركات (افصل بينها بفاصلة)',
    promoMinOrderLabel: 'حد أدنى للطلب بالوجبة (ج)',
    invDashDesc: 'نظرة شاملة على مخزون المنيو والمواد الخام والمؤشرات الرئيسية',
    invDashStatSkus: 'إجمالي أصناف المنيو',
    invDashStatZeroStock: 'الأصناف النافدة',
    invDashStatExpiring: 'مواد خام قاربت على الانتهاء',
    invDashExpiringNeed: 'تحتاج استخدام سريع',
    invDashNoExpiring: 'لا توجد مواد قريبة من الانتهاء',
    invDashStatExpired: 'مواد خام منتهية الصلاحية',
    invDashExpiredHintWarn: 'ممنوعة في التحضير',
    invDashNoExpired: 'لا توجد مواد منتهية',
    invDashStatDamaged: 'مواد تالفة',
    invDashNoDamaged: 'لا توجد مواد تالفة',
    invDashLowAlertTemplate: '{count} صنف منيو منخفض الرصيد',
    invDashLowAlertDesc: 'يحتاج إنشاء طلبات شراء مواد',
    invDashExpiringAlertTemplate: '{count} تشغيلة مواد قاربت على الانتهاء',
    invDashExpiredAlertTemplate: '{count} تشغيلة مواد منتهية الصلاحية',
    invDashDamagedAlertTemplate: '{count} صنف مواد تالف',
    invDashActIssue: 'إذن صرف للمطبخ',
    invDashActReceiving: 'استلام مواد خام',
    trfTitle: 'تحويلات المنيو والمواد ودورة الحياة الكاملة',
    trfDesc: 'طلب، اعتماد، تجهيز، إرسال، واستلام مواد وأصناف المنيو بين المخازن',
    trfNewBtn: 'طلب تحويل مواد جديد',
    trfSummaryTitle: 'ملخص أرصدة مخازن المطعم',
    trfWorkflowTitleTemplate: 'طلبات تحويل المنيو قيد التنفيذ ({count})',
    trfHistoryTitleTemplate: 'سجل تحويلات المنيو المكتملة ({count})',
    trfWfAria: 'أوامر تحويل المنيو والمواد',
    trfActReceive: 'استلام المواد',
    trfDetailsTitleTemplate: 'تفاصيل أمر تحويل المنيو ({number})',
    trfCreateTitle: 'طلب تحويل مواد جديد',
    trfCreateDesc: 'إنشاء طلب تحويل مواد بين المخازن بانتظار الاعتماد',
    trfItemsTitle: 'مواد وأصناف المنيو المراد تحويلها',
    trfPickerAriaTemplate: 'استعراض أصناف المنيو للتحويل للسطر {n}',
    trfReceiveTitleTemplate: 'استلام شحنة تحويل المنيو ({number})',
    trfConfirmReceive: 'تأكيد استلام المواد وإضافة الرصيد',
    trfHistEmpty: 'لا توجد حركات تحويل منفذة سابقة',
    trfWfEmpty: 'لا توجد أوامر تحويل في هذه الحالة',
    ledgerTitle: 'سجل حركة المنيو (Stock Ledger)',
    ledgerExportTitle: 'سجل حركة المنيو',
    ledgerTypeSale: 'طلب',
    ledgerTypePurchase: 'توريد مواد',
    ledgerColProduct: 'صنف المنيو',
    ledgerSearchPlaceholder: 'بحث بصنف المنيو أو رقم المرجع...',
    cntTitle: 'جرد المنيو والمواد (Inventory Count)',
    cntDesc: 'متابعة ومطابقة الجرد الدوري والمفاجئ لمخزون المنيو والمواد الخام',
    cntColName: 'اسم الصنف / المادة',
    cntProductsLabel: 'أصناف المنيو والمواد المطلوب جردها',
    cntNoProducts: 'لا توجد أصناف نشطة في النظام.',
    cntItemsTemplate: '{count} صنف',
    cntEmpty: 'لا توجد جلسات جرد سابقة',
    cntReportTitleTemplate: 'تقرير الجرد {code}',
    cntReasonSupplierShortage: 'عجز توريد مواد',
    valTitle: 'تقييم مخزون المنيو والمواد (Inventory Valuation)',
    valDesc: 'حساب القيمة المالية الحالية لأصناف المنيو والمواد الخام المتاحة بسعر التكلفة وسعر البيع',
    valExportTitle: 'تقييم مخزون المنيو والمواد حسب المستودع',
    valStatRetail: 'إجمالي قيمة بيع المنيو والمواد',
    valStatProfit: 'الربح المتوقع من مخزون المنيو والمواد بالكامل',
    valItemsTemplate: '{count} صنف',
    adjTitle: 'تسويات مخزون المنيو والمواد',
    adjDesc: 'طلب ← اعتماد من مستخدم آخر ← ترحيل مخزني ومالي لمخزون المنيو والمواد الخام',
    adjProductLabel: 'صنف المنيو أو المادة المراد تسويتها',
    adjProductPickerAria: 'استعراض أصناف المنيو والمواد للتسوية',
    adjReasonPlaceholder: 'مثال: تلف مواد أثناء التخزين، نقص في العد',
    adjDetailTitleTemplate: 'تفاصيل تسوية مخزون المنيو: {code}',
    adjItemColName: 'الصنف / المادة',
    adjItemColBoxes: 'عدد الحصص',
    adjBoxesTemplate: '{count} حصة',
  },
  custom: {},
};

export function prodTpl(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));
}

export function resolveProductsActivityCopy(businessType: string): ProductsActivityCopy {
  return { ...DEFAULTS, ...(OVERRIDES[businessType] || {}) };
}
