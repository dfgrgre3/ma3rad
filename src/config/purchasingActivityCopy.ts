/**
 * Purchasing wording that adapts to the selected business activity.
 * Resolution: activity override → family fallback → PURCHASING_DEFAULT_COPY.
 */
import { useMemo } from 'react';
import { useTheme } from '../contexts/useTheme';
import { getEffectiveBusinessType } from '../services/domains/config/BusinessTypeService';
import { BUSINESS_ACTIVITY_CATALOG } from './businessProfiles';

export interface PurchasingActivityCopy {
  supplierSingular: string;
  supplierObj: string;
  supplierPlural: string;
  purchaseOrderNoun: string;
  purchaseInvoiceNoun: string;
  goodsReceiptNoun: string;
  purchaseReturnNoun: string;
  supplierQuotationNoun: string;
  purchaseRequestNoun: string;
  itemsNoun: string;
  warehouseNoun: string;
  refreshLabel: string;
  searchPlaceholder: string;
  allStatuses: string;
  colNumber: string;
  colDate: string;
  colSupplier: string;
  colWarehouse: string;
  colExpected: string;
  colItems: string;
  colTotal: string;
  colStatus: string;
  colActions: string;
  statusDraft: string;
  statusSent: string;
  statusConfirmed: string;
  statusPartial: string;
  statusReceived: string;
  statusCancelled: string;
  emptyOrders: string;
  actionDetails: string;
  actionPrint: string;
  actionEdit: string;
  actionSend: string;
  actionConfirm: string;
  actionReceive: string;
  actionCancel: string;
  modalNew: string;
  modalEdit: string;
  fieldSupplier: string;
  selectSupplier: string;
  fieldWarehouse: string;
  selectWarehouse: string;
  fieldExpectedDate: string;
  fieldPaymentTerms: string;
  fieldItemsAria: string;
  colProduct: string;
  toastLoadError: string;
  toastSelectSupplier: string;
  toastSelectWarehouse: string;
  toastAddItem: string;
  toastCreated: string;
  toastUpdated: string;
  toastSaveError: string;
  toastStatusUpdated: string;
  receiveConfirmTemplate: string;
  toastReceivedTemplate: string;
  toastPrintError: string;
  itemsDisabledWarning: string;
  orderNotFound: string;
  invSearchPlaceholder: string;
  invColNumber: string;
  invColSupplierNum: string;
  invColSupplier: string;
  invColGoodsTotal: string;
  invColLanded: string;
  invColFinalTotal: string;
  invColPaidRemaining: string;
  invColMatching: string;
  invColDetails: string;
  invPaidBadge: string;
  invRemainingBadgeTemplate: string;
  invMatchBoth: string;
  invMatchPrice: string;
  invMatchQty: string;
  invMatchOk: string;
  invExpandedTitle: string;
  invColProduct: string;
  invColQty: string;
  invColUnitPrice: string;
  invColUnitShare: string;
  invColEffectiveCost: string;
  invPrintLabel: string;
  invNotesLabel: string;
  invEmpty: string;
  invToastDuplicateTitle: string;
  invToastSavedTitle: string;
  invToastSavedDesc: string;
  invToastSaveErrorTitle: string;
  reqTitle: string;
  reqDescription: string;
  reqSuggestionsBtn: string;
  reqSearchPlaceholder: string;
  reqColCode: string;
  reqColDate: string;
  reqColRequester: string;
  reqColItemsTemplate: string;
  reqColEstimated: string;
  reqColLevel: string;
  reqLevel2: string;
  reqLevel1: string;
  reqColPriority: string;
  reqColOptions: string;
  reqPriLow: string;
  reqPriNormal: string;
  reqPriHigh: string;
  reqPriUrgent: string;
  reqStatusPending: string;
  reqStatusApproved: string;
  reqStatusRejected: string;
  reqStatusOrderedTemplate: string;
  reqStatusCancelled: string;
  reqEmpty: string;
  reqPrintTitle: string;
  reqEditTitle: string;
  reqApproveTitle: string;
  reqRejectTitle: string;
  reqCancelTitle: string;
  reqRfqTitle: string;
  reqConvertTitleTemplate: string;
  reqToastLoadError: string;
  reqAddItemWarn: string;
  reqSubmitError: string;
  reqPrintError: string;
  reqConvertedTemplate: string;
  reqConfirmTemplate: string;
  reqDecideReject: string;
  reqDecideConvert: string;
  reqDecideCancel: string;
  reqDecideApproveL2: string;
  reqDecideApproveL1: string;
  reqModalEdit: string;
  reqModalNew: string;
  reqFieldWarehouse: string;
  reqSelectWarehouse: string;
  reqFieldNeededBy: string;
  reqFieldPriority: string;
  reqItemsAria: string;
  reqColQtyUnit: string;
  reqColUnitCost: string;
  reqAddItem: string;
  reqEstimatedLabel: string;
  reqApprovalRequired: string;
  reqSubmitLabel: string;
  suggTitle: string;
  suggDescription: string;
  suggColStock: string;
  suggColMin: string;
  suggColSuggested: string;
  suggColCost: string;
  suggEmpty: string;
  suggSummaryTemplate: string;
  suggImportBtn: string;
  suggAutoNotes: string;
  suggStockNoteTemplate: string;
  rfqPageTitle: string;
  rfqPageDescription: string;
  rfqSearchPlaceholder: string;
  rfqAllStatuses: string;
  rfqStatusOpen: string;
  rfqStatusEvaluating: string;
  rfqStatusAwarded: string;
  rfqStatusCancelled: string;
  rfqListTitleTemplate: string;
  rfqDateLabel: string;
  rfqDueLabel: string;
  rfqItemsCountLabel: string;
  rfqQuotesCountLabel: string;
  rfqEmpty: string;
  rfqCreatedByTemplate: string;
  rfqAdminFallback: string;
  rfqMaxDeadlineLabel: string;
  rfqAddQuoteBtn: string;
  rfqItemsTitle: string;
  rfqQtyRequiredLabel: string;
  rfqCompareTitle: string;
  rfqCompareDesc: string;
  rfqQuotesCountTemplate: string;
  rfqAwardedTag: string;
  rfqCheapestTag: string;
  rfqQuoteNumberLabel: string;
  rfqPhoneLabel: string;
  rfqTotalLabel: string;
  rfqDeliveryLabel: string;
  rfqWorkDaysSuffix: string;
  rfqPaymentLabel: string;
  rfqQualityLabel: string;
  rfqItemsAria: string;
  rfqUnitPriceHeader: string;
  rfqAwardBtn: string;
  rfqNoQuotes: string;
  rfqPickHintTitle: string;
  rfqPickHintDesc: string;
  rfqModalNewTitle: string;
  rfqDueDateLabel: string;
  rfqNotesLabel: string;
  rfqNotesPlaceholder: string;
  rfqLinesTitle: string;
  rfqAddLine: string;
  rfqSubmitNew: string;
  rfqQuoteModalTitleTemplate: string;
  rfqQuoteModalDesc: string;
  rfqSupplierLabel: string;
  rfqSupplierFallback: string;
  rfqQuoteNumberHeader: string;
  rfqDeliveryDaysLabel: string;
  rfqPaymentTermsLabel: string;
  rfqPaymentTermsPlaceholder: string;
  rfqQualityLabel2: string;
  rfqQualityPlaceholder: string;
  rfqValidUntilLabel: string;
  rfqPricesTitle: string;
  rfqPricePerUnitLabel: string;
  rfqQuoteTotalLabel: string;
  rfqSubmitQuote: string;
  rfqToastLoadError: string;
  rfqToastAddItem: string;
  rfqToastCreatedTemplate: string;
  rfqToastCreateError: string;
  rfqToastQuoteSaved: string;
  rfqToastQuoteError: string;
  rfqToastNoPermission: string;
  rfqAwardConfirmTemplate: string;
  rfqToastAwarded: string;
  rfqToastAwardError: string;
  grnPageTitle: string;
  grnPageDescription: string;
  grnSearchPlaceholder: string;
  grnAllStatuses: string;
  grnStatusAccepted: string;
  grnStatusRemarks: string;
  grnStatusRejected: string;
  grnStatusPending: string;
  grnShortAccepted: string;
  grnShortRemarks: string;
  grnShortRejected: string;
  grnShortPending: string;
  grnRefreshLabel: string;
  grnEmpty: string;
  grnDetailTitle: string;
  grnSupplierLabel: string;
  grnWarehouseLabel: string;
  grnDateLabel: string;
  grnOrderLabel: string;
  grnDeliveryNoteLabel: string;
  grnReceivedLabel: string;
  grnAcceptedLabel: string;
  grnDamagedLabel: string;
  grnShortageLabel: string;
  grnDefaultUnit: string;
  grnModalTitle: string;
  grnModalDesc: string;
  grnLinkPoLabel: string;
  grnLinkPoNone: string;
  grnPoOptionTemplate: string;
  grnSupplierOrFactory: string;
  grnWarehouseLabel2: string;
  grnSupplierInvoiceLabel: string;
  grnInvoiceFileLabel: string;
  grnFileTooLarge: string;
  grnFileAttached: string;
  grnDeliveryNoteLabel2: string;
  grnDeliveryNotePlaceholder: string;
  grnVehicleLabel: string;
  grnVehiclePlaceholder: string;
  grnDriverLabel: string;
  grnDriverPlaceholder: string;
  grnItemsTitle: string;
  grnAddItem: string;
  grnItemProductLabel: string;
  grnItemAriaTemplate: string;
  grnItemReceivedLabel: string;
  grnItemDamagedLabel: string;
  grnItemShortageLabel: string;
  grnItemAcceptedLabel: string;
  grnBatchLabel: string;
  grnToneLabel: string;
  grnCaliberLabel: string;
  grnGradeLabel: string;
  grnGradePlaceholder: string;
  grnExpiryLabel: string;
  grnRejectReasonLabel: string;
  grnInspectionNoteLabel: string;
  grnInspectionNotePlaceholder: string;
  grnNotesLabel: string;
  grnNotesPlaceholder: string;
  grnCancelLabel: string;
  grnSubmitLabel: string;
  grnToastLoadError: string;
  grnToastPickSupplier: string;
  grnToastPickWarehouse: string;
  grnToastAddItem: string;
  grnToastRejectReason: string;
  grnToastCreatedTemplate: string;
  grnToastCreateError: string;
  grnDiscrepancyConfirmTemplate: string;
  grnDefaultInspectionNote: string;
  grnPoInspectionNote: string;
  inPageTitle: string;
  inPageDescription: string;
  inOpenCountTemplate: string;
  inSearchPlaceholder: string;
  inOverdueOnly: string;
  inAllSuppliers: string;
  inAllWarehouses: string;
  inAllStatuses: string;
  inStatusSent: string;
  inStatusConfirmed: string;
  inStatusPartial: string;
  inExpectedFromAria: string;
  inExpectedToAria: string;
  inRefreshLabel: string;
  inExportExcel: string;
  inExportPdf: string;
  inOrderTitleTemplate: string;
  inSupplierLabel: string;
  inNoPhone: string;
  inNoAddress: string;
  inOrderDateLabel: string;
  inExpectedLabel: string;
  inExpectedNone: string;
  inOverdueLabel: string;
  inPartialLabel: string;
  inPendingLabel: string;
  inRecordReceipt: string;
  inTableAria: string;
  inColProduct: string;
  inColReq: string;
  inColRecv: string;
  inColLeft: string;
  inColPrice: string;
  inColValue: string;
  inExpectedDateLabel: string;
  inFollowUpNotesLabel: string;
  inToastFollowUp: string;
  inToastFollowUpError: string;
  inReceiptHistoryTitle: string;
  inHistoryItemTemplate: string;
  inHistoryEmpty: string;
  inEmpty: string;
  inReceiptModalTitleTemplate: string;
  inReceiptModalDesc: string;
  inReceiptRemainingLabel: string;
  inReceiptNotesPlaceholder: string;
  inCancelLabel: string;
  inSubmitLabel: string;
  inToastReceiptTemplate: string;
  inToastReceiptError: string;
  inReportTitle: string;
  inReportFileName: string;
  inColOrder: string;
  inColPhone: string;
  inColCode: string;
  inColQuantity: string;
  inColReceived: string;
  inColRemaining: string;
  inColUnit: string;
  inColCost: string;
  inColRemainingValue: string;
  inColExpected: string;
  inColStatus: string;
  retPageTitle: string;
  retPageDescription: string;
  retExportExcel: string;
  retExportPdf: string;
  retRefreshTitle: string;
  retNewBtn: string;
  retStatCount: string;
  retStatTotal: string;
  retStatCash: string;
  retStatBalance: string;
  retStatToday: string;
  retTopReasonsLabel: string;
  retSearchPlaceholder: string;
  retClearFilters: string;
  retColNumber: string;
  retColInvoice: string;
  retColSupplier: string;
  retColWarehouse: string;
  retColDate: string;
  retColItems: string;
  retColTotal: string;
  retColRefund: string;
  retRefundCash: string;
  retRefundBalance: string;
  retRefundNone: string;
  retColActions: string;
  retDetailsBtn: string;
  retEmpty: string;
  retModalTitle: string;
  retInvoiceLabel: string;
  retPickInvoice: string;
  retNoReturnable: string;
  retTableAria: string;
  retColProduct: string;
  retColPurchased: string;
  retColReturned: string;
  retColAvailable: string;
  retColCost: string;
  retColReturnQty: string;
  retColReturnQtyAria: string;
  retColReturnTotal: string;
  retMethodLabel: string;
  retMethodCashDesc: string;
  retMethodBalanceDesc: string;
  retStockReversalNote: string;
  retReasonLabel: string;
  retReasonPlaceholder: string;
  retExtraDataTitle: string;
  retTotalWarning: string;
  retCancelLabel: string;
  retSubmitLabel: string;
  retDetailTitleTemplate: string;
  retDetailInvoiceLine: string;
  retInfoSupplier: string;
  retInfoWarehouse: string;
  retInfoTotal: string;
  retInfoMethod: string;
  retInfoCashRefunded: string;
  retInfoBalance: string;
  retInfoCreatedBy: string;
  retReasonTitle: string;
  retDetailTableAria: string;
  retColGrade: string;
  retColQty: string;
  retColBoxes: string;
  retColUnitCost: string;
  retColRefundValue: string;
  retEmptyItems: string;
  retPrintLabel: string;
  retExportTitle: string;
  retExportSubtitleTemplate: string;
  retExportPreviewTitle: string;
  retReportFileName: string;
  retExportColNumber: string;
  retExportColInvoice: string;
  retExportColSupplier: string;
  retExportColDate: string;
  retExportColReason: string;
  retExportColTotal: string;
  retExportColCash: string;
  retExportColBalance: string;
  retExportColMethod: string;
  retToastLoadError: string;
  retToastLoadPurchases: string;
  retToastLoadItems: string;
  retToastPickInvoice: string;
  retToastPickQty: string;
  retToastOverQtyTemplate: string;
  retToastReason: string;
  retToastCreated: string;
  retToastCreateError: string;
  retReasons: string[];
  retRefundMethods: { value: string; label: string }[];
  clmPageTitle: string;
  clmPageDescription: string;
  clmSearchPlaceholder: string;
  clmAllStatuses: string;
  clmStatusOpen: string;
  clmStatusReview: string;
  clmStatusApproved: string;
  clmStatusSettled: string;
  clmStatusRejected: string;
  clmRefreshLabel: string;
  clmTypeDamage: string;
  clmTypeShortage: string;
  clmTypePrice: string;
  clmTypeLate: string;
  clmTypeOther: string;
  clmStatusOpenFull: string;
  clmStatusReviewFull: string;
  clmStatusApprovedFull: string;
  clmStatusSettledFull: string;
  clmStatusRejectedFull: string;
  clmSupplierLabel: string;
  clmDateLabel: string;
  clmGrnLabel: string;
  clmOrderLabel: string;
  clmClaimedLabel: string;
  clmSettledAmountLabel: string;
  clmDebitNoteLabel: string;
  clmPendingSettle: string;
  clmSettleBtn: string;
  clmItemsTitle: string;
  clmTableAria: string;
  clmColProduct: string;
  clmColDefect: string;
  clmDefectFallback: string;
  clmColQty: string;
  clmColCost: string;
  clmColTotal: string;
  clmColNotes: string;
  clmNotesTitle: string;
  clmEmpty: string;
  clmCreateTitle: string;
  clmCreateDesc: string;
  clmSupplierLabel2: string;
  clmGrnLabel2: string;
  clmGrnNone: string;
  clmTypeLabel: string;
  clmTypeDamageOpt: string;
  clmTypeShortageOpt: string;
  clmTypePriceOpt: string;
  clmTypeLateOpt: string;
  clmTypeOtherOpt: string;
  clmSeverityLabel: string;
  clmSeverityLow: string;
  clmSeverityMedium: string;
  clmSeverityCritical: string;
  clmLinesTitle: string;
  clmAddLine: string;
  clmQtyPlaceholder: string;
  clmPricePlaceholder: string;
  clmDefectPlaceholder: string;
  clmDefectDefault: string;
  clmTotalClaimedLabel: string;
  clmNotesLabel: string;
  clmNotesPlaceholder: string;
  clmCancelLabel: string;
  clmSubmitLabel: string;
  clmSettleTitleTemplate: string;
  clmSettleSupplierLine: string;
  clmSettleMethodLabel: string;
  clmSettleOptDebit: string;
  clmSettleOptRefund: string;
  clmSettleOptReplacement: string;
  clmSettleAmountLabel: string;
  clmSettleOriginalTemplate: string;
  clmSettleNotesLabel: string;
  clmSettleConfirmLabel: string;
  clmToastLoadError: string;
  clmToastPickSupplier: string;
  clmToastAmount: string;
  clmToastCreatedTemplate: string;
  clmToastCreateError: string;
  clmToastSettledDebitTemplate: string;
  clmToastSettledOther: string;
  clmToastSettleError: string;
  clmSettleNotesDefaultTemplate: string;
  clmItemAriaTemplate: string;
  stmtPageTitle: string;
  stmtPageDescription: string;
  stmtExportExcel: string;
  stmtExportPdf: string;
  stmtFilterAria: string;
  stmtSupplierLabel: string;
  stmtSupplierSearchAria: string;
  stmtSupplierSearchPlaceholder: string;
  stmtSupplierSelectAria: string;
  stmtDateFromLabel: string;
  stmtDateToLabel: string;
  stmtViewModeAria: string;
  stmtTabStatement: string;
  stmtTabMatching: string;
  stmtInvalidDate: string;
  stmtSummaryAria: string;
  stmtOpeningBalance: string;
  stmtPeriodPurchases: string;
  stmtPeriodCredits: string;
  stmtClosingBalance: string;
  stmtCurrentBalance: string;
  stmtEmptyTitle: string;
  stmtEmptyDesc: string;
  stmtLoading: string;
  stmtLoadError: string;
  stmtRetry: string;
  stmtInvalidRangeMsg: string;
  stmtMovementsTitle: string;
  stmtMovementsCountTemplate: string;
  stmtTableAria: string;
  stmtColDate: string;
  stmtColDoc: string;
  stmtColDesc: string;
  stmtColCredit: string;
  stmtColDebit: string;
  stmtColBalance: string;
  stmtOpeningDesc: string;
  stmtClosingDesc: string;
  stmtPeriodFromFallback: string;
  stmtPeriodToFallback: string;
  stmtEmptyTableTitle: string;
  stmtEmptyTableDesc: string;
  stmtMatchSummaryAria: string;
  stmtMatchPaid: string;
  stmtMatchOutstanding: string;
  stmtMatchAllocated: string;
  stmtMatchUnapplied: string;
  stmtInvoicesTitle: string;
  stmtInvoicesDesc: string;
  stmtInvoicesCountTemplate: string;
  stmtInvoiceSearchAria: string;
  stmtInvoiceSearchPlaceholder: string;
  stmtInvoiceStatusAria: string;
  stmtInvoiceStatusAll: string;
  stmtInvoiceStatusOutstanding: string;
  stmtInvoiceStatusPaid: string;
  stmtSupplierInvoiceNo: string;
  stmtPaidBadge: string;
  stmtRemainingBadgeTemplate: string;
  stmtInvoiceTotalLabel: string;
  stmtInvoicePaidLabel: string;
  stmtInvoiceRemainingLabel: string;
  stmtAllocationsSummaryTemplate: string;
  stmtNoInvoicesFiltered: string;
  stmtNoInvoicesPeriod: string;
  stmtPaymentsTitle: string;
  stmtPaymentsDesc: string;
  stmtPaymentsCountTemplate: string;
  stmtPaymentSearchAria: string;
  stmtPaymentSearchPlaceholder: string;
  stmtPaymentStatusAria: string;
  stmtPaymentStatusAll: string;
  stmtPaymentStatusAllocated: string;
  stmtPaymentStatusPartial: string;
  stmtPaymentStatusUnapplied: string;
  stmtReallocateBtn: string;
  stmtAllocatedLabel: string;
  stmtUnallocatedLabel: string;
  stmtAllocForInvoiceTemplate: string;
  stmtUnallocatedNote: string;
  stmtNoPaymentsFiltered: string;
  stmtNoPaymentsPeriod: string;
  stmtReallocTitleTemplate: string;
  stmtReallocSubtitleTemplate: string;
  stmtReallocCloseAria: string;
  stmtReallocNote: string;
  stmtInvoiceTotalLabel2: string;
  stmtPriorAllocLabel: string;
  stmtCapacityLabel: string;
  stmtNewAllocLabel: string;
  stmtAllocInputAriaTemplate: string;
  stmtNoInvoicesAvailable: string;
  stmtCapLabel: string;
  stmtTotalAllocatedLabel: string;
  stmtRemainingUnallocatedLabel: string;
  stmtInvalidAllocMsg: string;
  stmtCancelLabel: string;
  stmtSaveAllocLabel: string;
  stmtToastInvalidAlloc: string;
  stmtToastSaved: string;
  stmtToastSaveError: string;
  stmtToastLoadSuppliers: string;
  stmtToastLoadStatement: string;
  stmtExportTitleTemplate: string;
  stmtExportColDate: string;
  stmtExportColDoc: string;
  stmtExportColDesc: string;
  stmtExportColCredit: string;
  stmtExportColDebit: string;
  stmtExportColBalance: string;
  grdNotFound: string;
  grdLoadError: string;
  grdActionPo: string;
  grdActionClaims: string;
  grdInfoSupplier: string;
  grdInfoWarehouse: string;
  grdInfoDate: string;
  grdInfoCreated: string;
  grdInfoStatus: string;
  grdInfoOrder: string;
  grdLinkedToPo: string;
  grdStandalone: string;
  grdInfoDeliveryNote: string;
  grdInfoVehicle: string;
  grdInfoInspectedBy: string;
  grdUnitReceived: string;
  grdUnitAccepted: string;
  grdUnitDamaged: string;
  grdUnitShortage: string;
  grdDiscrepancyWarningTemplate: string;
  grdNotesLabel: string;
  grdTableAria: string;
  grdColProduct: string;
  grdColLot: string;
  grdColTone: string;
  grdColCaliber: string;
  grdColGrade: string;
  grdColReceived: string;
  grdColAccepted: string;
  grdColDamaged: string;
  grdColShortage: string;
  grdColVerdict: string;
  grdVerdictPass: string;
  grdVerdictDefect: string;
  grdVerdictRejected: string;
  grdColNotes: string;
  grdRelatedOrderTitleTemplate: string;
  grdRelatedOrderDesc: string;
  grdRelatedStandalone: string;
  grdHistoryCreated: string;
  grdHistoryCreatedByTemplate: string;
  grdHistoryReceived: string;
  grdHistoryInspected: string;
  grdShellTitleTemplate: string;
  grdShellTitleFallback: string;
  grdBackLabel: string;
  grdBackButton: string;
  grdHeaderAcceptedLabel: string;
  grdHeaderDamagedLineTemplate: string;
  grdTabOverview: string;
  grdTabItems: string;
  grdTabAttachments: string;
  grdTabApprovals: string;
  grdTabRelated: string;
  grdTabHistory: string;
  grdTabComments: string;
  prdNotFound: string;
  prdLoadError: string;
  prdDecisionReject: string;
  prdDecisionOrder: string;
  prdDecisionCancel: string;
  prdDecisionApproveL2: string;
  prdDecisionApproveL1: string;
  prdDecisionConfirmTemplate: string;
  prdToastDecidedTemplate: string;
  prdExportTitleTemplate: string;
  prdColProduct: string;
  prdColQty: string;
  prdColCost: string;
  prdColTotal: string;
  prdColNotes: string;
  prdActionExport: string;
  prdActionPrint: string;
  prdActionApprove: string;
  prdActionReject: string;
  prdActionToOrder: string;
  prdActionRfq: string;
  prdActionCancel: string;
  prdCancelConfirmTemplate: string;
  prdInfoRequester: string;
  prdInfoCreated: string;
  prdInfoWarehouse: string;
  prdInfoNeededBy: string;
  prdInfoPriority: string;
  prdInfoApprovalLevel: string;
  prdLevel2: string;
  prdLevel1: string;
  prdEstValueLabel: string;
  prdItemsCountTemplate: string;
  prdInfoDecidedBy: string;
  prdInfoNotDecided: string;
  prdInLabel: string;
  prdLevel2Warning: string;
  prdItemsDisabled: string;
  prdTableAria: string;
  prdColProductCode: string;
  prdColQtyUnit: string;
  prdColEstCost: string;
  prdColEstTotal: string;
  prdColItemNotes: string;
  prdEmptyItems: string;
  prdEstTotalLabel: string;
  prdHistoryCreated: string;
  prdHistoryCreatedByTemplate: string;
  prdHistoryDecisionTemplate: string;
  prdHistoryDecidedByTemplate: string;
  prdBackButton: string;
  prdTitleTemplate: string;
  prdTitleFallback: string;
  prdHeaderEstValue: string;
  prdLevelLabelTemplate: string;
  prdToastOrderCreatedTemplate: string;
  convTitleTemplate: string;
  convSupplierLabel: string;
  convSupplierNone: string;
  convWarehouseLabel: string;
  convWarehouseNone: string;
  convDesc: string;
  convErrorPickSupplier: string;
  convErrorPickWarehouse: string;
  convErrorCreate: string;
  convErrorLoad: string;
  convCancelLabel: string;
  convSubmitLabel: string;
  reqBackLabel: string;
  reqTabItems: string;
  prdItemsCountLabel: string;
  prdNotesLabel: string;
  prdTabOverview: string;
  prdTabItems: string;
  prdTabAttachments: string;
  prdTabApprovals: string;
  prdTabHistory: string;
  prdTabComments: string;
  podNotFound: string;
  podLoadError: string;
  podToastStatusUpdated: string;
  podToastReceivedTemplate: string;
  podToastFollowUpUpdated: string;
  podToastFollowUpError: string;
  podToastDuplicated: string;
  podToastDuplicateError: string;
  podExportTitleTemplate: string;
  podExportSubtitleTemplate: string;
  podColProduct: string;
  podColQty: string;
  podColReceived: string;
  podColCost: string;
  podColTotal: string;
  podPreviewTitleTemplate: string;
  podActionExport: string;
  podActionSend: string;
  podActionConfirm: string;
  podActionReceive: string;
  podActionPrint: string;
  podActionDuplicate: string;
  podActionFollowUp: string;
  podActionCancel: string;
  podReceiveConfirmTemplate: string;
  podCancelConfirmTemplate: string;
  podColBoxes: string;
  podColRemaining: string;
  podInfoSupplier: string;
  podInfoWarehouse: string;
  podInfoExpected: string;
  podCreatedByTemplate: string;
  podPaymentTermsTemplate: string;
  podInfoTotal: string;
  podItemsCountTemplate: string;
  podInfoSubtotal: string;
  podInfoDiscount: string;
  podInfoTax: string;
  podInfoShipping: string;
  podInfoNotes: string;
  podTableAria: string;
  podReceiptsEmpty: string;
  podRelatedEmpty: string;
  podHistoryEmpty: string;
  podSystemUser: string;
  podKindRequest: string;
  podKindInvoice: string;
  podBackButton: string;
  podTitleTemplate: string;
  podTitleFallback: string;
  podSubtitleTemplate: string;
  podBackLabel: string;
  podTabOverview: string;
  podTabReceipts: string;
  podTabAttachments: string;
  podTabApprovals: string;
  podTabRelated: string;
  podTabHistory: string;
  podTabComments: string;
  podFollowUpTitleTemplate: string;
  podFollowUpDate: string;
  podFollowUpNotes: string;
  podCancelLabel: string;
  podSaveLabel: string;
  pidNotFound: string;
  pidLoadError: string;
  pidToastPaymentTemplate: string;
  pidToastPaymentError: string;
  pidToastVoided: string;
  pidToastVoidError: string;
  pidExportTitleTemplate: string;
  pidColProduct: string;
  pidColQty: string;
  pidColBoxes: string;
  pidColUnitCost: string;
  pidColTotal: string;
  pidActionPrint: string;
  pidActionExport: string;
  pidActionPay: string;
  pidActionVoid: string;
  pidVoidConfirmTemplate: string;
  pidInfoSupplier: string;
  pidSupplierInvoiceTemplate: string;
  pidInfoWarehouse: string;
  pidCreatedAtTemplate: string;
  pidInfoPaymentType: string;
  pidInfoPaymentStatus: string;
  pidInfoOrder: string;
  pidLinkedToOrder: string;
  pidDirectPurchase: string;
  pidCreatedByTemplate: string;
  pidInfoTax: string;
  pidShippingTemplate: string;
  pidInfoDiscount: string;
  pidSubtotalTemplate: string;
  pidNotesLabel: string;
  pidPayCash: string;
  pidPayCredit: string;
  pidPayCard: string;
  pidPayBank: string;
  pidStatusUnpaid: string;
  pidStatusPartial: string;
  pidStatusPaid: string;
  pidTableAria: string;
  pidColGrade: string;
  pidColCost: string;
  pidSumSubtotal: string;
  pidSumDiscount: string;
  pidSumTax: string;
  pidSumShipping: string;
  pidSumTotal: string;
  pidSumPaid: string;
  pidSumRemaining: string;
  pidPaymentsAria: string;
  pidColReceipt: string;
  pidColDate: string;
  pidColType: string;
  pidColAmount: string;
  pidColBy: string;
  pidColNotes: string;
  pidPaymentsEmpty: string;
  pidRemainingBannerTemplate: string;
  pidRemainingBannerText: string;
  pidRemainingLabel: string;
  pidPayButton: string;
  pidRelatedEmpty: string;
  pidKindOrder: string;
  pidKindReturn: string;
  pidHistoryEmpty: string;
  pidSystemUser: string;
  pidBackButton: string;
  pidTitleTemplate: string;
  pidTitleFallback: string;
  pidSubtitleTemplate: string;
  pidBackLabel: string;
  pidTabOverview: string;
  pidTabItems: string;
  pidTabPayments: string;
  pidTabAttachments: string;
  pidTabApprovals: string;
  pidTabRelated: string;
  pidTabHistory: string;
  pidTabComments: string;
  pidHeaderTotal: string;
  pidHeaderRemainingTemplate: string;
  pidPayTitleTemplate: string;
  pidPayRemaining: string;
  pidPayAmount: string;
  pidPayType: string;
  pidPayNotes: string;
  pidPayOptional: string;
  pidPayDesc: string;
  pidPaySubmit: string;
  pidPayCancel: string;
  pidVoidTitleTemplate: string;
  pidVoidDesc: string;
  pidVoidReason: string;
  pidVoidReasonPlaceholder: string;
  pidVoidSubmit: string;
  pidVoidCancel: string;
}

export const purchasingTpl = (template: string, vars: Record<string, string | number>): string =>
  template.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? `{${key}}`));

export const PURCHASING_DEFAULT_COPY: PurchasingActivityCopy = {
  supplierSingular: 'مورد',
  supplierObj: 'المورد',
  supplierPlural: 'الموردون',
  purchaseOrderNoun: 'أمر شراء',
  purchaseInvoiceNoun: 'فاتورة توريد',
  goodsReceiptNoun: 'استلام',
  purchaseReturnNoun: 'مرتجع مشتريات',
  supplierQuotationNoun: 'عرض مورد',
  purchaseRequestNoun: 'طلب شراء',
  itemsNoun: 'الأصناف',
  warehouseNoun: 'المخزن',
  refreshLabel: 'تحديث',
  searchPlaceholder: 'بحث برقم الأمر أو المورد...',
  allStatuses: 'كل الحالات',
  colNumber: 'رقم الأمر',
  colDate: 'التاريخ',
  colSupplier: 'المورد',
  colWarehouse: 'المخزن',
  colExpected: 'التوريد المتوقع',
  colItems: 'الأصناف',
  colTotal: 'الإجمالي',
  colStatus: 'الحالة',
  colActions: 'إجراءات',
  statusDraft: 'مسودة',
  statusSent: 'مرسل للمورد',
  statusConfirmed: 'مؤكد',
  statusPartial: 'استلام جزئي',
  statusReceived: 'مستلم',
  statusCancelled: 'ملغي',
  emptyOrders: 'لا توجد أوامر شراء',
  actionDetails: 'تفاصيل',
  actionPrint: 'طباعة أمر الشراء',
  actionEdit: 'تعديل أمر الشراء',
  actionSend: 'إرسال للمورد',
  actionConfirm: 'اعتماد الأمر',
  actionReceive: 'استلام وترحيل فاتورة',
  actionCancel: 'إلغاء',
  modalNew: 'أمر شراء جديد',
  modalEdit: 'تعديل أمر شراء',
  fieldSupplier: 'المورد',
  selectSupplier: '— اختر المورد —',
  fieldWarehouse: 'المخزن',
  selectWarehouse: '— اختر المخزن —',
  fieldExpectedDate: 'تاريخ التوريد المتوقع',
  fieldPaymentTerms: 'شروط الدفع',
  fieldItemsAria: 'أصناف أمر الشراء',
  colProduct: 'الصنف',
  toastLoadError: 'تعذر تحميل أوامر الشراء.',
  toastSelectSupplier: 'اختر المورد.',
  toastSelectWarehouse: 'اختر المخزن.',
  toastAddItem: 'أضف صنفًا واحدًا على الأقل.',
  toastCreated: 'تم إنشاء أمر الشراء كمسودة.',
  toastUpdated: 'تم تعديل أمر الشراء.',
  toastSaveError: 'تعذر إنشاء أمر الشراء.',
  toastStatusUpdated: 'تم تحديث حالة أمر الشراء.',
  receiveConfirmTemplate: 'سيتم استلام {order} وترحيل {invoice} بقيمة {amount} على حساب {supplier}. متابعة؟',
  toastReceivedTemplate: 'تم الاستلام وترحيل الفاتورة {invoice}.',
  toastPrintError: 'تعذرت الطباعة.',
  itemsDisabledWarning: 'عرض بنود أمر الشراء معطل من إعدادات المنصة.',
  orderNotFound: 'أمر الشراء غير موجود.',
  invSearchPlaceholder: 'بحث برقم الفاتورة، اسم المورد، أو رقم فاتورة المورد...',
  invColNumber: 'رقم الفاتورة',
  invColSupplierNum: 'رقم فاتورة المورد',
  invColSupplier: 'المورد / الشركة المصنعة',
  invColGoodsTotal: 'إجمالي البضاعة',
  invColLanded: 'تكاليف الوصول (Landed)',
  invColFinalTotal: 'الإجمالي النهائي',
  invColPaidRemaining: 'المسدد / المتبقي',
  invColMatching: 'حالة المطابقة',
  invColDetails: 'التفاصيل',
  invPaidBadge: 'مسدد',
  invRemainingBadgeTemplate: 'متبقي: {amount}',
  invMatchBoth: 'فروق سعر وكمية',
  invMatchPrice: 'فرق سعر',
  invMatchQty: 'فرق كمية',
  invMatchOk: 'مطابقة متوافقة',
  invExpandedTitle: 'أصناف الفاتورة وتوزيع تكلفة الوصول الحقيقية (Landed Cost):',
  invColProduct: 'الصنف',
  invColQty: 'الكمية',
  invColUnitPrice: 'سعر شراء الصنف',
  invColUnitShare: 'نصيب الوحدة من النقل والمصاريف',
  invColEffectiveCost: 'تكلفة الوصول الحقيقية للوحدة',
  invPrintLabel: 'طباعة الفاتورة',
  invNotesLabel: 'ملاحظات',
  invEmpty: 'لا توجد فواتير مشتريات مسجلة',
  invToastDuplicateTitle: 'فاتورة مورد مكررة',
  invToastSavedTitle: 'تم تسجيل فاتورة الشراء',
  invToastSavedDesc: 'تم توزيع تكاليف الوصول وتحديث متوسطات التكلفة.',
  invToastSaveErrorTitle: 'تعذر تسجيل الفاتورة',
  reqTitle: 'طلبات الشراء والتوريد الداخلي',
  reqDescription: 'اقتراحات حد إعادة الطلب، طلبات التوريد، والاعتماد المتدرج حسب القيمة المالية',
  reqSuggestionsBtn: 'اقتراحات حد إعادة الطلب',
  reqSearchPlaceholder: 'بحث برقم الطلب أو مقدم الطلب ثم اضغط إدخال...',
  reqColCode: 'كود الطلب',
  reqColDate: 'تاريخ الطلب',
  reqColRequester: 'مقدم الطلب',
  reqColItemsTemplate: '{n} أصناف',
  reqColEstimated: 'القيمة التقديرية',
  reqColLevel: 'مستوى الاعتماد',
  reqLevel2: 'مستوى 2 (إدارة مالية)',
  reqLevel1: 'مستوى 1 (مباشر)',
  reqColPriority: 'الأولوية',
  reqColOptions: 'الخيارات',
  reqPriLow: 'منخفضة',
  reqPriNormal: 'عادية',
  reqPriHigh: 'عالية',
  reqPriUrgent: 'عاجلة',
  reqStatusPending: 'بانتظار الاعتماد',
  reqStatusApproved: 'تمت الموافقة',
  reqStatusRejected: 'مرفوض',
  reqStatusOrderedTemplate: 'تم {order}',
  reqStatusCancelled: 'ملغي',
  reqEmpty: 'لا توجد طلبات شراء مسجلة',
  reqPrintTitle: 'طباعة الطلب',
  reqEditTitle: 'تعديل الطلب',
  reqApproveTitle: 'اعتماد الطلب',
  reqRejectTitle: 'رفض',
  reqCancelTitle: 'إلغاء الطلب',
  reqRfqTitle: 'طرح عروض أسعار',
  reqConvertTitleTemplate: 'تحويل إلى {order}',
  reqToastLoadError: 'تعذر تحميل طلبات الشراء.',
  reqAddItemWarn: 'أضف صنفاً واحداً على الأقل.',
  reqSubmitError: 'تعذر تقديم الطلب.',
  reqPrintError: 'تعذرت الطباعة.',
  reqConvertedTemplate: 'تم إنشاء {order} {number} كمسودة.',
  reqConfirmTemplate: '{action} الطلب {number}؟ (القيمة التقديرية: {amount})',
  reqDecideReject: 'رفض',
  reqDecideConvert: 'تحويل لأمر شراء',
  reqDecideCancel: 'إلغاء',
  reqDecideApproveL2: 'اعتماد (مستوى 2 - إدارة عليا)',
  reqDecideApproveL1: 'اعتماد (مستوى 1)',
  reqModalEdit: 'تعديل طلب الشراء',
  reqModalNew: 'تقديم طلب توريد جديد',
  reqFieldWarehouse: 'المخزن المستلم',
  reqSelectWarehouse: '— بدون تحديد مخزن —',
  reqFieldNeededBy: 'مطلوب بحلول تاريخ',
  reqFieldPriority: 'درجة الأولوية',
  reqItemsAria: 'أصناف طلب الشراء',
  reqColQtyUnit: 'الكمية / الوحدة',
  reqColUnitCost: 'تكلفة الوحدة',
  reqAddItem: 'إضافة صنف',
  reqEstimatedLabel: 'القيمة التقديرية:',
  reqApprovalRequired: 'مستوى الاعتماد المطلوب:',
  reqSubmitLabel: 'تقديم الطلب',
  suggTitle: 'اقتراحات الشراء الآلية من حد إعادة الطلب',
  suggDescription: 'الأصناف التي وصل رصيدها الفعلي في المخازن إلى أو أقل من الحد الأدنى للأمان، مع حساب الكمية المقترحة لإعادة التوريد:',
  suggColStock: 'الرصيد الحالي',
  suggColMin: 'حد الأمان الأدنى',
  suggColSuggested: 'الكمية المقترحة',
  suggColCost: 'التكلفة التقديرية',
  suggEmpty: 'جميع الأصناف في المخازن تفوق حد الأمان ولا يوجد عجز حالياً',
  suggSummaryTemplate: 'إجمالي الأصناف المقترحة: {count} صنف · القيمة التقديرية: {amount}',
  suggImportBtn: 'استيراد وتحويل لطلب شراء',
  suggAutoNotes: 'طلب توريد تلقائي بناءً على الوصول لحد إعادة الطلب / نقص المخزون',
  suggStockNoteTemplate: 'رصيد حالي: {stock} {unit} - حد أدنى: {min} {unit}',
  rfqPageTitle: 'طلب عروض أسعار الموردين ومقارنة العروض (RFQ)',
  rfqPageDescription: 'طرح الاحتياجات للمصانع، تسجيل العروض التنافسية، والترسية مع توليد أمر الشراء آلياً',
  rfqSearchPlaceholder: 'بحث برقم الطلب أو الملاحظات...',
  rfqAllStatuses: 'جميع الحالات',
  rfqStatusOpen: 'مفتوح لتلقي العروض',
  rfqStatusEvaluating: 'قيد المقارنة والتقييم',
  rfqStatusAwarded: 'تمت الترسية',
  rfqStatusCancelled: 'ملغي',
  rfqListTitleTemplate: 'طلبات عروض الأسعار النشطة ({count})',
  rfqDateLabel: 'التاريخ',
  rfqDueLabel: 'مهلة التقديم',
  rfqItemsCountLabel: 'الأصناف المطلوبة',
  rfqQuotesCountLabel: 'العروض المستلمة',
  rfqEmpty: 'لا توجد طلبات عروض أسعار مسجلة',
  rfqCreatedByTemplate: 'تم الإنشاء بواسطة: {by} في {date}',
  rfqAdminFallback: 'المسؤول',
  rfqMaxDeadlineLabel: 'أقصى موعد لتلقي العروض',
  rfqAddQuoteBtn: 'تسجيل عرض سعر مورد جديد',
  rfqItemsTitle: 'الأصناف والكميات المطلوبة للمقارنة:',
  rfqQtyRequiredLabel: 'الكمية المطلوبة',
  rfqCompareTitle: 'مصفوفة مقارنة عروض الأسعار التنافسية',
  rfqCompareDesc: 'مقارنة السعر الإجمالي، مدة التوريد، شروط الدفع وجودة الفرز',
  rfqQuotesCountTemplate: 'عدد العروض المقدمة: {count}',
  rfqAwardedTag: 'تم الترسية',
  rfqCheapestTag: 'أقل سعر',
  rfqQuoteNumberLabel: 'عرض رقم',
  rfqPhoneLabel: 'هاتف',
  rfqTotalLabel: 'إجمالي قيمة العرض',
  rfqDeliveryLabel: 'موعد التوريد',
  rfqWorkDaysSuffix: 'يوم عمل',
  rfqPaymentLabel: 'شروط الدفع',
  rfqQualityLabel: 'تقييم الجودة/الفرز',
  rfqItemsAria: 'أصناف عرض السعر',
  rfqUnitPriceHeader: 'سعر الوحدة',
  rfqAwardBtn: 'ترسية العرض وإنشاء أمر شراء',
  rfqNoQuotes: 'لم يتم تسجيل أي عروض أسعار من الموردين لهذا الطلب حتى الآن. اضغط "تسجيل عرض سعر مورد جديد" للبدء.',
  rfqPickHintTitle: 'اختر طلب عروض أسعار من القائمة للمعاينة والمقارنة',
  rfqPickHintDesc: 'يمكنك مقارنة عروض الأسعار التنافسية المقدمة من مختلف الموردين والمصانع وترسية العرض الأنسب مباشرة.',
  rfqModalNewTitle: 'إنشاء طلب عروض أسعار جديد (RFQ)',
  rfqDueDateLabel: 'تاريخ أقصى موعد لتلقي العروض (Due Date)',
  rfqNotesLabel: 'ملاحظات أو مواصفات خاصة للتوريد',
  rfqNotesPlaceholder: 'مثال: شروط فحص كسر لا تتعدى 1%...',
  rfqLinesTitle: 'الأصناف المطلوبة لعروض الأسعار',
  rfqAddLine: '+ إضافة صنف آخر',
  rfqSubmitNew: 'حفظ وطرح طلب العروض',
  rfqQuoteModalTitleTemplate: 'تسجيل عرض سعر مورد لـ {number}',
  rfqQuoteModalDesc: 'إدخال الأسعار وشروط الدفع المقترحة من المصنع/المورد للمقارنة',
  rfqSupplierLabel: 'المورد / المصنع المقدم للعرض',
  rfqSupplierFallback: 'شركة',
  rfqQuoteNumberHeader: 'رقم عرض سعر المورد',
  rfqDeliveryDaysLabel: 'مدة التوريد (أيام عمل)',
  rfqPaymentTermsLabel: 'شروط الدفع المقترحة',
  rfqPaymentTermsPlaceholder: 'مثال: نقدي عند الاستلام / آجل 45 يوم',
  rfqQualityLabel2: 'درجة الجودة والفرز',
  rfqQualityPlaceholder: 'فرز أول أ / سوبر...',
  rfqValidUntilLabel: 'صلاحية العرض حتى تاريخ',
  rfqPricesTitle: 'أسعار الأصناف في هذا العرض:',
  rfqPricePerUnitLabel: 'السعر /',
  rfqQuoteTotalLabel: 'إجمالي قيمة هذا العرض:',
  rfqSubmitQuote: 'حفظ وإدراج العرض للمقارنة',
  rfqToastLoadError: 'تعذر تحميل طلبات عروض الأسعار.',
  rfqToastAddItem: 'أضف صنفاً واحداً على الأقل.',
  rfqToastCreatedTemplate: 'تم إنشاء طلب عروض الأسعار رقم {number}',
  rfqToastCreateError: 'تعذر إنشاء الطلب.',
  rfqToastQuoteSaved: 'تم تسجيل عرض سعر المورد بنجاح وإدراجه في المقارنة.',
  rfqToastQuoteError: 'تعذر إضافة عرض السعر.',
  rfqToastNoPermission: 'ليس لديك صلاحية اعتماد وترسية عروض الأسعار.',
  rfqAwardConfirmTemplate: 'هل أنت متأكد من ترسية العرض رقم {number} المقدم من {supplier}؟ سيتم إنشاء أمر شراء آلياً.',
  rfqToastAwarded: 'تمت ترسية العرض بنجاح وإنشاء أمر الشراء المرتبط به.',
  rfqToastAwardError: 'تعذر ترسية العرض.',
  grnPageTitle: 'إذن استلام مخزني وفحص الجودة والدفعة (GRN)',
  grnPageDescription: 'استلام مستقل عن فاتورة المورد، فحص الشيد والكاليبر، حصر التالف والعجز وزيادة رصيد المخزن',
  grnSearchPlaceholder: 'بحث برقم إذن الاستلام، المورد، رقم إذن التسليم، أو أمر الشراء...',
  grnAllStatuses: 'جميع حالات الفحص',
  grnStatusAccepted: 'استلام مطابق بالكامل',
  grnStatusRemarks: 'استلام به عيوب/نقص',
  grnStatusRejected: 'مرفوض كلياً',
  grnStatusPending: 'قيد الفحص المخزني',
  grnShortAccepted: 'مطابق بالكامل',
  grnShortRemarks: 'به عيوب أو نقص',
  grnShortRejected: 'مرفوض',
  grnShortPending: 'قيد الفحص',
  grnRefreshLabel: 'تحديث',
  grnEmpty: 'لا توجد أذونات استلام مخزني مسجلة مطابقة للبحث',
  grnDetailTitle: 'عرض التفاصيل',
  grnSupplierLabel: 'المورد:',
  grnWarehouseLabel: 'المخزن:',
  grnDateLabel: 'تاريخ الاستلام:',
  grnOrderLabel: 'أمر الشراء:',
  grnDeliveryNoteLabel: 'رقم إذن التسليم:',
  grnReceivedLabel: 'المستلم:',
  grnAcceptedLabel: 'المقبول السليم:',
  grnDamagedLabel: 'تالف:',
  grnShortageLabel: 'عجز:',
  grnDefaultUnit: 'وحدة',
  grnModalTitle: 'إذن استلام مخزني وفحص جودة (GRN)',
  grnModalDesc: 'فحص وتوريد بضاعة السيراميك لمخازن المعرض وتوثيق الشيد واللوت',
  grnLinkPoLabel: 'ربط بأمر شراء مفتوح (اختياري)',
  grnLinkPoNone: '-- استلام مباشر بدون أمر شراء --',
  grnPoOptionTemplate: '{order} ({supplier} - {amount} ج)',
  grnSupplierOrFactory: 'المورد / المصنع',
  grnWarehouseLabel2: 'المخزن المستلم للبضاعة',
  grnSupplierInvoiceLabel: 'رقم فاتورة المورد',
  grnInvoiceFileLabel: 'إرفاق صورة الفاتورة',
  grnFileTooLarge: 'حجم المرفق يجب ألا يتجاوز 2 ميجابايت.',
  grnFileAttached: 'تم إرفاق الملف',
  grnDeliveryNoteLabel2: 'رقم إذن تسليم / بوليصة المورد',
  grnDeliveryNotePlaceholder: 'رقم بوليصة الشحن...',
  grnVehicleLabel: 'رقم سيارة التوريد',
  grnVehiclePlaceholder: 'أ ب ج 1234',
  grnDriverLabel: 'اسم السائق الموصل',
  grnDriverPlaceholder: 'اسم السائق...',
  grnItemsTitle: 'الأصناف وفحص الجودة والدفعة:',
  grnAddItem: '+ إضافة صنف',
  grnItemProductLabel: 'الصنف',
  grnItemAriaTemplate: 'استعراض أصناف إذن الاستلام للسطر {n}',
  grnItemReceivedLabel: 'المستلم',
  grnItemDamagedLabel: 'التالف/مكسور',
  grnItemShortageLabel: 'العجز/نقص',
  grnItemAcceptedLabel: 'السليم (المضاف للمخزن)',
  grnBatchLabel: 'رقم التشغيلة / اللوت',
  grnToneLabel: 'الشيد / درجة اللون (Tone)',
  grnCaliberLabel: 'الكاليبر (المقاس)',
  grnGradeLabel: 'الفرز / الدرجة',
  grnGradePlaceholder: 'GRADE_1',
  grnExpiryLabel: 'تاريخ الصلاحية',
  grnRejectReasonLabel: 'سبب الرفض / التلف',
  grnInspectionNoteLabel: 'ملاحظات الفحص',
  grnInspectionNotePlaceholder: 'حالة الصناديق والطبليات...',
  grnNotesLabel: 'ملاحظات عامة على الاستلام',
  grnNotesPlaceholder: 'ملاحظات الحراسة، التفريغ، أو حالة الشحنة...',
  grnCancelLabel: 'إلغاء',
  grnSubmitLabel: 'اعتماد الاستلام وتحديث المخزون',
  grnToastLoadError: 'تعذر تحميل أذونات الاستلام.',
  grnToastPickSupplier: 'اختر المورد.',
  grnToastPickWarehouse: 'اختر المخزن المستلم.',
  grnToastAddItem: 'أدخل صنفاً مستلماً واحداً على الأقل.',
  grnToastRejectReason: 'سجّل سبب الرفض للأصناف التالفة أو الناقصة.',
  grnToastCreatedTemplate: 'تم تسجيل إذن الاستلام المخزني رقم {number} وإيداع الكميات السليمة في المخزن بنجاح.',
  grnToastCreateError: 'تعذر تسجيل إذن الاستلام.',
  grnDiscrepancyConfirmTemplate: 'تنبيه: تم رصد تلف ({damaged}) أو عجز ({shortage}) بوحدات الأصناف أثناء الفحص. هل تريد فتح شاشة تسجيل مطالبة مورد فوراً؟',
  grnDefaultInspectionNote: 'فحص سليم مطابق',
  grnPoInspectionNote: 'فحص استلام مطابق لأمر الشراء',
  inPageTitle: 'البضائع المنتظرة',
  inPageDescription: 'طلبات الشراء المفتوحة والكميات التي لم تصل بعد',
  inOpenCountTemplate: '{count} طلب مفتوح',
  inSearchPlaceholder: 'ابحث بالمنتج أو المورد أو رقم الطلب',
  inOverdueOnly: 'المتأخرة فقط',
  inAllSuppliers: 'كل الموردين',
  inAllWarehouses: 'كل المخازن',
  inAllStatuses: 'كل الحالات',
  inStatusSent: 'مرسل',
  inStatusConfirmed: 'مؤكد',
  inStatusPartial: 'استلام جزئي',
  inExpectedFromAria: 'من موعد الوصول المتوقع',
  inExpectedToAria: 'إلى موعد الوصول المتوقع',
  inRefreshLabel: 'تحديث',
  inExportExcel: 'جدول بيانات',
  inExportPdf: 'طباعة / مستند',
  inOrderTitleTemplate: 'أمر شراء {number}',
  inSupplierLabel: 'المورد:',
  inNoPhone: 'لا يوجد هاتف',
  inNoAddress: 'لا يوجد عنوان',
  inOrderDateLabel: 'تاريخ الطلب:',
  inExpectedLabel: 'متوقع:',
  inExpectedNone: 'غير محدد',
  inOverdueLabel: 'متأخر',
  inPartialLabel: 'وصل جزئيًا',
  inPendingLabel: 'بانتظار الوصول',
  inRecordReceipt: 'تسجيل استلام',
  inTableAria: 'أصناف الطلب الوارد',
  inColProduct: 'الصنف / الكود',
  inColReq: 'المطلوب',
  inColRecv: 'المستلم',
  inColLeft: 'المتبقي',
  inColPrice: 'سعر الوحدة',
  inColValue: 'القيمة المتبقية',
  inExpectedDateLabel: 'موعد الوصول المتوقع',
  inFollowUpNotesLabel: 'ملاحظات المتابعة',
  inToastFollowUp: 'تم تحديث متابعة التوريد.',
  inToastFollowUpError: 'تعذر تحديث المتابعة.',
  inReceiptHistoryTitle: 'سجل الاستلام:',
  inHistoryItemTemplate: '{date} · فاتورة {invoice} · {product}: {qty}',
  inHistoryEmpty: 'لا توجد استلامات سابقة.',
  inEmpty: 'لا توجد بضائع منتظرة مطابقة للبحث',
  inReceiptModalTitleTemplate: 'استلام من أمر {number}',
  inReceiptModalDesc: 'سيضاف للمخزون فقط ما تسجله هنا.',
  inReceiptRemainingLabel: 'متبقي',
  inReceiptNotesPlaceholder: 'ملاحظات الاستلام',
  inCancelLabel: 'إلغاء',
  inSubmitLabel: 'تأكيد الاستلام',
  inToastReceiptTemplate: 'تم تسجيل الاستلام في فاتورة {invoice} وتحديث المخزون.',
  inToastReceiptError: 'تعذر تسجيل الاستلام.',
  inReportTitle: 'تقرير البضائع المنتظرة',
  inReportFileName: 'البضائع-المنتظرة',
  inColOrder: 'طلب الشراء',
  inColPhone: 'الهاتف',
  inColCode: 'الكود',
  inColQuantity: 'المطلوب',
  inColReceived: 'المستلم',
  inColRemaining: 'المتبقي',
  inColUnit: 'الوحدة',
  inColCost: 'سعر الوحدة',
  inColRemainingValue: 'قيمة المتبقي',
  inColExpected: 'الوصول المتوقع',
  inColStatus: 'الحالة',
  retPageTitle: 'مرتجعات الشراء',
  retPageDescription: 'إرجاع أصناف للمورد مع عكس المخزون وتحديث حساب المورد أو الخزينة',
  retExportExcel: 'جدول بيانات',
  retExportPdf: 'مستند',
  retRefreshTitle: 'تحديث',
  retNewBtn: 'تسجيل مرتجع',
  retStatCount: 'عدد المرتجعات',
  retStatTotal: 'إجمالي القيمة',
  retStatCash: 'مُسترد نقداً',
  retStatBalance: 'على حساب المورد',
  retStatToday: 'مرتجعات اليوم',
  retTopReasonsLabel: 'أكثر أسباب الإرجاع:',
  retSearchPlaceholder: 'بحث برقم المرتجع أو الفاتورة أو المورد أو السبب...',
  retClearFilters: 'تفريغ',
  retColNumber: 'رقم المرتجع',
  retColInvoice: 'فاتورة الشراء',
  retColSupplier: 'المورد',
  retColWarehouse: 'المخزن',
  retColDate: 'التاريخ',
  retColItems: 'الأصناف',
  retColTotal: 'القيمة',
  retColRefund: 'نقدي / حساب المورد',
  retRefundCash: 'نقدي',
  retRefundBalance: 'حساب المورد',
  retRefundNone: '—',
  retColActions: 'إجراءات',
  retDetailsBtn: 'تفاصيل',
  retEmpty: 'لا توجد مرتجعات شراء مسجلة',
  retModalTitle: 'تسجيل مرتجع شراء',
  retInvoiceLabel: 'فاتورة الشراء *',
  retPickInvoice: '— اختر فاتورة —',
  retNoReturnable: 'لا توجد كميات متاحة للإرجاع من هذه الفاتورة (تم إرجاع كل الكميات سابقاً).',
  retTableAria: 'أصناف مرتجع الشراء',
  retColProduct: 'الصنف',
  retColPurchased: 'المشترى',
  retColReturned: 'مُرجع سابقاً',
  retColAvailable: 'القابل للإرجاع',
  retColCost: 'سعر التكلفة',
  retColReturnQty: 'كمية الإرجاع',
  retColReturnQtyAria: 'كمية الإرجاع {unit}',
  retColReturnTotal: 'الإجمالي',
  retMethodLabel: 'طريقة التسوية',
  retMethodCashDesc: 'يُضاف المبلغ إلى رصيد الخزينة ويُخصم من حساب المورد.',
  retMethodBalanceDesc: 'يُخصم المبلغ من رصيد المورد المستحق دون حركة نقدية.',
  retStockReversalNote: 'سيتم عكس الكميات من المخزن وتسجيل الحركة في دفتر المخزون.',
  retReasonLabel: 'سبب المرتجع *',
  retReasonPlaceholder: 'مثال: كسر، عيب صناعة، صنف خاطئ...',
  retExtraDataTitle: 'بيانات إضافية للمرتجع',
  retTotalWarning: 'إجمالي قيمة المرتجع',
  retCancelLabel: 'إلغاء',
  retSubmitLabel: 'ترحيل المرتجع',
  retDetailTitleTemplate: 'مرتجع {number}',
  retDetailInvoiceLine: 'فاتورة الشراء: {invoice} • {date}',
  retInfoSupplier: 'المورد',
  retInfoWarehouse: 'المخزن',
  retInfoTotal: 'القيمة',
  retInfoMethod: 'طريقة التسوية',
  retInfoCashRefunded: 'المُسترد نقداً',
  retInfoBalance: 'على حساب المورد',
  retInfoCreatedBy: 'بواسطة',
  retReasonTitle: 'سبب الإرجاع:',
  retDetailTableAria: 'أصناف مرتجع الشراء',
  retColGrade: 'الفرز',
  retColQty: 'الكمية',
  retColBoxes: 'الكراتين',
  retColUnitCost: 'سعر التكلفة',
  retColRefundValue: 'قيمة الارتجاع',
  retEmptyItems: 'لا توجد بنود',
  retPrintLabel: 'طباعة المرتجع',
  retExportTitle: 'سجل مرتجعات الشراء',
  retExportSubtitleTemplate: 'عدد المرتجعات: {count} • إجمالي القيمة: {total}',
  retExportPreviewTitle: 'معاينة سجل مرتجعات الشراء',
  retReportFileName: 'purchase-returns',
  retExportColNumber: 'رقم المرتجع',
  retExportColInvoice: 'فاتورة الشراء',
  retExportColSupplier: 'المورد',
  retExportColDate: 'التاريخ',
  retExportColReason: 'السبب',
  retExportColTotal: 'القيمة',
  retExportColCash: 'نقدي',
  retExportColBalance: 'على حساب المورد',
  retExportColMethod: 'طريقة التسوية',
  retToastLoadError: 'تعذر تحميل مرتجعات الشراء.',
  retToastLoadPurchases: 'تعذر تحميل فواتير الشراء.',
  retToastLoadItems: 'تعذر تحميل أصناف الفاتورة.',
  retToastPickInvoice: 'اختر فاتورة الشراء أولًا.',
  retToastPickQty: 'أدخل كمية مرتجعة لصنف واحد على الأقل.',
  retToastOverQtyTemplate: 'الكمية المرتجعة من "{name}" تتجاوز المتاح ({qty}).',
  retToastReason: 'سبب المرتجع مطلوب.',
  retToastCreated: 'تم تسجيل مرتجع الشراء وتحديث المخزون وحساب المورد.',
  retToastCreateError: 'تعذر تسجيل المرتجع.',
  retReasons: ['بضاعة تالفة', 'كسر أثناء النقل', 'عيب صناعة', 'صنف خاطئ', 'عدم مطابقة المواصفات', 'زيادة كمية', 'مقاس غير مطابق'],
  retRefundMethods: [
    { value: 'BALANCE', label: 'خصم من حساب المورد' },
    { value: 'CASH', label: 'استرداد نقدي من الخزينة' },
  ],
  clmPageTitle: 'مطالبات عيوب ونقص توريد الموردين',
  clmPageDescription: 'توثيق الكسر، العيوب، فروق الأسعار، وإصدار إشعارات الخصم (Debit Notes) المعتمدة',
  clmSearchPlaceholder: 'بحث برقم المطالبة، اسم المورد، أو الملاحظات...',
  clmAllStatuses: 'جميع الحالات',
  clmStatusOpen: 'مفتوحة',
  clmStatusReview: 'قيد المراجعة',
  clmStatusApproved: 'معتمدة',
  clmStatusSettled: 'تمت التسوية والخصم',
  clmStatusRejected: 'مرفوضة',
  clmRefreshLabel: 'تحديث',
  clmTypeDamage: 'كسر وعيوب تصنيع/فرز',
  clmTypeShortage: 'عجز أو نقص في الكمية',
  clmTypePrice: 'فرق سعر عن أمر الشراء',
  clmTypeLate: 'غرامة تأخير توريد',
  clmTypeOther: 'مطالبة أخرى',
  clmStatusOpenFull: 'مفتوحة / قيد الإرسال',
  clmStatusReviewFull: 'قيد المراجعة مع المصنع',
  clmStatusApprovedFull: 'معتمدة من المورد',
  clmStatusSettledFull: 'تمت التسوية والخصم',
  clmStatusRejectedFull: 'مرفوضة من المورد',
  clmSupplierLabel: 'المورد:',
  clmDateLabel: 'تاريخ المطالبة:',
  clmGrnLabel: 'إذن الاستلام:',
  clmOrderLabel: 'أمر الشراء:',
  clmClaimedLabel: 'القيمة المطالب بها:',
  clmSettledAmountLabel: 'المبلغ المسوى:',
  clmDebitNoteLabel: 'إشعار مدين',
  clmPendingSettle: 'بانتظار التسوية والاعتماد',
  clmSettleBtn: 'تسوية وإصدار إشعار مدين',
  clmItemsTitle: 'تفاصيل أصناف المطالبة والعيوب المرصودة:',
  clmTableAria: 'أصناف مطالبة المورد',
  clmColProduct: 'الصنف',
  clmColDefect: 'نوع العيب / المشكلة',
  clmDefectFallback: 'كسر/تلف',
  clmColQty: 'الكمية المتضررة',
  clmColCost: 'سعر التكلفة',
  clmColTotal: 'إجمالي قيمة الضرر',
  clmColNotes: 'ملاحظات',
  clmNotesTitle: 'ملاحظات المطالبة:',
  clmEmpty: 'لا توجد مطالبات مسجلة مطابقة للبحث',
  clmCreateTitle: 'تسجيل مطالبة نقص أو عيوب توريد',
  clmCreateDesc: 'توثيق الكسر، التلف أو العجز لخصم القيمة من حساب المورد',
  clmSupplierLabel2: 'المورد المعني بالمطالبة',
  clmGrnLabel2: 'إذن الاستلام المخزني المرتبط (اختياري)',
  clmGrnNone: '-- غير مرتبط بإذن محدد --',
  clmTypeLabel: 'نوع المطالبة',
  clmTypeDamageOpt: 'كسر وتلف / عيوب تصنيع',
  clmTypeShortageOpt: 'عجز أو نقص في كمية التوريد',
  clmTypePriceOpt: 'فرق سعر عن أمر الشراء',
  clmTypeLateOpt: 'غرامة تأخير توريد',
  clmTypeOtherOpt: 'مطالبة أخرى',
  clmSeverityLabel: 'درجة الأهمية / الخطورة',
  clmSeverityLow: 'منخفضة',
  clmSeverityMedium: 'متوسطة',
  clmSeverityCritical: 'حرجة / عاجلة',
  clmLinesTitle: 'الأصناف المتضررة / المطالب بها:',
  clmAddLine: '+ إضافة صنف',
  clmQtyPlaceholder: 'الكمية م²',
  clmPricePlaceholder: 'سعر المتر',
  clmDefectPlaceholder: 'نوع العيب وتفاصيله (مثال: كسر زوايا بالصناديق، شيد غير متناسق)...',
  clmDefectDefault: 'كسر ونقص كراتين',
  clmTotalClaimedLabel: 'إجمالي القيمة المطالب بخصمها:',
  clmNotesLabel: 'ملاحظات إضافية وتوثيق المطالبة',
  clmNotesPlaceholder: 'رقم محضر الفحص، أسماء الشهود أو تفاصيل الاتفاق مع مندوب المصنع...',
  clmCancelLabel: 'إلغاء',
  clmSubmitLabel: 'تسجيل المطالبة',
  clmSettleTitleTemplate: 'تسوية مطالبة {number}',
  clmSettleSupplierLine: 'المورد: {name}',
  clmSettleMethodLabel: 'طريقة التسوية المتفق عليها',
  clmSettleOptDebit: 'إشعار مدين (Debit Note) - خصم آلي من رصيد حساب المورد',
  clmSettleOptRefund: 'استرداد نقدي من المورد لخزينة المعرض',
  clmSettleOptReplacement: 'توريد بضاعة تعويضية بديلة بدون مقابل',
  clmSettleAmountLabel: 'المبلغ المتفق على تسويته (ج.م)',
  clmSettleOriginalTemplate: 'القيمة المطالب بها في البداية كانت: {amount}',
  clmSettleNotesLabel: 'ملاحظات التسوية ورقم الإشعار',
  clmSettleConfirmLabel: 'تأكيد التسوية والخصم',
  clmToastLoadError: 'تعذر تحميل مطالبات الموردين.',
  clmToastPickSupplier: 'اختر المورد.',
  clmToastAmount: 'أدخل قيمة صحيحة للمطالبة.',
  clmToastCreatedTemplate: 'تم تسجيل المطالبة رقم {number} بنجاح.',
  clmToastCreateError: 'تعذر تسجيل المطالبة.',
  clmToastSettledDebitTemplate: 'تمت تسوية المطالبة وخصم مبلغ {amount} من رصيد المورد وإصدار إشعار مدين.',
  clmToastSettledOther: 'تمت تسوية المطالبة بنجاح.',
  clmToastSettleError: 'تعذر تسوية المطالبة.',
  clmSettleNotesDefaultTemplate: 'تسوية مطالبة {number} بإشعار مدين.',
  clmItemAriaTemplate: 'استعراض أصناف مطالبة المورد للسطر {n}',
  stmtPageTitle: 'كشف حساب المورد',
  stmtPageDescription: 'مراجعة الحركات المالية ومطابقة سندات الصرف بفواتير الشراء',
  stmtExportExcel: 'تصدير Excel',
  stmtExportPdf: 'طباعة / PDF',
  stmtFilterAria: 'مرشحات كشف الحساب',
  stmtSupplierLabel: 'المورد',
  stmtSupplierSearchAria: 'بحث عن مورد',
  stmtSupplierSearchPlaceholder: 'ابحث بالاسم أو الكود',
  stmtSupplierSelectAria: 'اختيار المورد',
  stmtDateFromLabel: 'من تاريخ',
  stmtDateToLabel: 'إلى تاريخ',
  stmtViewModeAria: 'طريقة عرض الحساب',
  stmtTabStatement: 'كشف الحساب',
  stmtTabMatching: 'المطابقة',
  stmtInvalidDate: 'تاريخ البداية يجب أن يسبق تاريخ النهاية.',
  stmtSummaryAria: 'ملخص الفترة',
  stmtOpeningBalance: 'الرصيد الافتتاحي',
  stmtPeriodPurchases: 'مشتريات الفترة',
  stmtPeriodCredits: 'مسدد / خصومات الفترة',
  stmtClosingBalance: 'الرصيد الختامي للفترة',
  stmtCurrentBalance: 'الرصيد الحالي للمورد',
  stmtEmptyTitle: 'لا يوجد مورد مطابق للبحث',
  stmtEmptyDesc: 'غيّر عبارة البحث أو امسحها لعرض الموردين المتاحين.',
  stmtLoading: 'جارٍ تحميل بيانات المورد…',
  stmtLoadError: 'تعذر تحميل كشف حساب المورد.',
  stmtRetry: 'إعادة المحاولة',
  stmtInvalidRangeMsg: 'عدّل نطاق التاريخ لعرض كشف حساب متسق.',
  stmtMovementsTitle: 'حركات الحساب',
  stmtMovementsCountTemplate: '{count} حركة',
  stmtTableAria: 'كشف حساب المورد التفصيلي',
  stmtColDate: 'التاريخ',
  stmtColDoc: 'رقم المستند',
  stmtColDesc: 'البيان',
  stmtColCredit: 'دائن / فواتير (ج)',
  stmtColDebit: 'مدين / سداد (ج)',
  stmtColBalance: 'الرصيد المستحق (ج)',
  stmtOpeningDesc: 'الرصيد الافتتاحي للفترة',
  stmtClosingDesc: 'الرصيد الختامي للفترة',
  stmtPeriodFromFallback: 'بداية السجل',
  stmtPeriodToFallback: 'حتى اليوم',
  stmtEmptyTableTitle: 'لا توجد حركات في هذه الفترة',
  stmtEmptyTableDesc: 'الرصيد الختامي يساوي الرصيد الافتتاحي.',
  stmtMatchSummaryAria: 'ملخص المطابقة',
  stmtMatchPaid: 'المسدد على الفواتير',
  stmtMatchOutstanding: 'المتبقي على الفواتير',
  stmtMatchAllocated: 'مخصص من سندات الفترة',
  stmtMatchUnapplied: 'غير مخصص من سندات الفترة',
  stmtInvoicesTitle: 'فواتير الشراء',
  stmtInvoicesDesc: 'المسدد والمتبقي حسب بيانات الفاتورة الحالية',
  stmtInvoicesCountTemplate: '{shown} من {total}',
  stmtInvoiceSearchAria: 'بحث في الفواتير',
  stmtInvoiceSearchPlaceholder: 'رقم الفاتورة…',
  stmtInvoiceStatusAria: 'حالة الفاتورة',
  stmtInvoiceStatusAll: 'كل الحالات',
  stmtInvoiceStatusOutstanding: 'عليها متبقي',
  stmtInvoiceStatusPaid: 'مسددة',
  stmtSupplierInvoiceNo: 'رقم المورد:',
  stmtPaidBadge: 'مسددة',
  stmtRemainingBadgeTemplate: 'متبقي {amount}',
  stmtInvoiceTotalLabel: 'قيمة الفاتورة',
  stmtInvoicePaidLabel: 'المسدد',
  stmtInvoiceRemainingLabel: 'المتبقي',
  stmtAllocationsSummaryTemplate: 'عرض تخصيصات السداد ({count})',
  stmtNoInvoicesFiltered: 'لا توجد فواتير تطابق المرشحات',
  stmtNoInvoicesPeriod: 'لا توجد فواتير في الفترة المحددة',
  stmtPaymentsTitle: 'سندات الصرف',
  stmtPaymentsDesc: 'المبالغ المخصصة والمتبقية دون تخصيص',
  stmtPaymentsCountTemplate: '{shown} من {total}',
  stmtPaymentSearchAria: 'بحث في سندات الصرف',
  stmtPaymentSearchPlaceholder: 'رقم السند أو البيان…',
  stmtPaymentStatusAria: 'حالة تخصيص السند',
  stmtPaymentStatusAll: 'كل الحالات',
  stmtPaymentStatusAllocated: 'مخصص بالكامل',
  stmtPaymentStatusPartial: 'مخصص جزئياً',
  stmtPaymentStatusUnapplied: 'غير مخصص',
  stmtReallocateBtn: 'إعادة توزيع',
  stmtAllocatedLabel: 'مخصص للفواتير',
  stmtUnallocatedLabel: 'غير مخصص',
  stmtAllocForInvoiceTemplate: 'فاتورة {number} · {date}',
  stmtUnallocatedNote: 'السند غير مخصص لفاتورة محددة.',
  stmtNoPaymentsFiltered: 'لا توجد سندات تطابق المرشحات',
  stmtNoPaymentsPeriod: 'لا توجد سندات في الفترة المحددة',
  stmtReallocTitleTemplate: 'إعادة توزيع سند {number}',
  stmtReallocSubtitleTemplate: 'سقف السند {cap} · التوزيعات السابقة {prior}',
  stmtReallocCloseAria: 'إغلاق',
  stmtReallocNote: 'المتاح لكل فاتورة هو رصيدها الحالي مضافاً إليه تخصيص هذا السند السابق فقط؛ أي مبالغ مسددة أخرى تظل محجوزة.',
  stmtInvoiceTotalLabel2: 'قيمة الفاتورة:',
  stmtPriorAllocLabel: 'تخصيص هذا السند سابقاً:',
  stmtCapacityLabel: 'السعة المتبقية للتخصيص:',
  stmtNewAllocLabel: 'التخصيص الجديد',
  stmtAllocInputAriaTemplate: 'مبلغ التخصيص للفاتورة {number}',
  stmtNoInvoicesAvailable: 'لا توجد فواتير متاحة لهذا المورد.',
  stmtCapLabel: 'سقف السند',
  stmtTotalAllocatedLabel: 'إجمالي المخصص',
  stmtRemainingUnallocatedLabel: 'المتبقي غير المخصص',
  stmtInvalidAllocMsg: 'التخصيص يتجاوز سقف السند أو السعة المتبقية لإحدى الفواتير.',
  stmtCancelLabel: 'إلغاء',
  stmtSaveAllocLabel: 'حفظ التوزيع',
  stmtToastInvalidAlloc: 'تحقق من أن التوزيع لا يتجاوز قيمة السند أو المتبقي المتاح لكل فاتورة.',
  stmtToastSaved: 'تم تحديث مطابقة السند على الفواتير المحددة بنجاح.',
  stmtToastSaveError: 'تعذر حفظ مطابقة السند.',
  stmtToastLoadSuppliers: 'تعذر تحميل قائمة الموردين.',
  stmtToastLoadStatement: 'تعذر تحميل كشف حساب المورد.',
  stmtExportTitleTemplate: 'كشف حساب المورد: {name}',
  stmtExportColDate: 'التاريخ',
  stmtExportColDoc: 'رقم المستند',
  stmtExportColDesc: 'البيان',
  stmtExportColCredit: 'دائن / فواتير (ج)',
  stmtExportColDebit: 'مدين / سداد (ج)',
  stmtExportColBalance: 'الرصيد المستحق (ج)',
  grdNotFound: 'إذن الاستلام غير موجود.',
  grdLoadError: 'تعذر تحميل إذن الاستلام.',
  grdActionPo: 'أمر الشراء',
  grdActionClaims: 'فتح المطالبات',
  grdInfoSupplier: 'المورد',
  grdInfoWarehouse: 'المخزن المستلم',
  grdInfoDate: 'تاريخ الاستلام',
  grdInfoCreated: 'أُنشئ:',
  grdInfoStatus: 'حالة الفحص',
  grdInfoOrder: 'أمر الشراء',
  grdLinkedToPo: 'مرتبط بأمر شراء',
  grdStandalone: 'استلام مستقل',
  grdInfoDeliveryNote: 'إذن التسليم',
  grdInfoVehicle: 'المركبة / السائق',
  grdInfoInspectedBy: 'تم الفحص بواسطة',
  grdUnitReceived: 'المستلم',
  grdUnitAccepted: 'السليم',
  grdUnitDamaged: 'التالف',
  grdUnitShortage: 'العجز',
  grdDiscrepancyWarningTemplate: 'يوجد كسر/تلف أو عجز توريد موثق — تالف {damaged} · عجز {shortage}. يمكن رفع مطالبة رسمية لخصم القيمة من رصيد المورد.',
  grdNotesLabel: 'ملاحظات:',
  grdTableAria: 'أصناف إذن الاستلام',
  grdColProduct: 'الصنف',
  grdColLot: 'رقم التشغيلة (Lot)',
  grdColTone: 'الشيد (Tone)',
  grdColCaliber: 'الكاليبر',
  grdColGrade: 'الفرز',
  grdColReceived: 'المستلم',
  grdColAccepted: 'السليم (المقبول)',
  grdColDamaged: 'التالف',
  grdColShortage: 'العجز',
  grdColVerdict: 'الحكم',
  grdVerdictPass: 'سليم',
  grdVerdictDefect: 'به عيب',
  grdVerdictRejected: 'مرفوض',
  grdColNotes: 'ملاحظات الفحص',
  grdRelatedOrderTitleTemplate: 'أمر الشراء {number}',
  grdRelatedOrderDesc: 'المستند الذي تم الاستلام ضده',
  grdRelatedStandalone: 'استلام مستقل — لا يوجد أمر شراء مرتبط.',
  grdHistoryCreated: 'إنشاء إذن الاستلام',
  grdHistoryCreatedByTemplate: 'بواسطة {name}',
  grdHistoryReceived: 'استلام فعلي من المورد',
  grdHistoryInspected: 'اكتمال الفحص المخزني',
  grdShellTitleTemplate: 'إذن استلام {number}',
  grdShellTitleFallback: 'إذن استلام',
  grdBackLabel: 'أذونات الاستلام',
  grdBackButton: 'العودة لأذونات الاستلام',
  grdHeaderAcceptedLabel: 'المستلم / السليم',
  grdHeaderDamagedLineTemplate: 'تالف {damaged} · عجز {shortage}',
  grdTabOverview: 'نظرة عامة',
  grdTabItems: 'بنود الفحص',
  grdTabAttachments: 'المرفقات',
  grdTabApprovals: 'الموافقات',
  grdTabRelated: 'المستند المرتبط',
  grdTabHistory: 'سجل الحركة',
  grdTabComments: 'التعليقات',
  prdNotFound: 'طلب الشراء غير موجود.',
  prdLoadError: 'تعذر تحميل طلب الشراء.',
  prdDecisionReject: 'رفض',
  prdDecisionOrder: 'تحويل لأمر شراء',
  prdDecisionCancel: 'إلغاء',
  prdDecisionApproveL2: 'اعتماد (مستوى 2 - إدارة عليا)',
  prdDecisionApproveL1: 'اعتماد (مستوى 1)',
  prdDecisionConfirmTemplate: '{action} الطلب {number}؟ (القيمة التقديرية: {amount})',
  prdToastDecidedTemplate: 'تم {action} الطلب.',
  prdExportTitleTemplate: 'طلب شراء {number}',
  prdColProduct: 'الصنف',
  prdColQty: 'الكمية',
  prdColCost: 'التكلفة التقديرية',
  prdColTotal: 'الإجمالي التقديري',
  prdColNotes: 'ملاحظات',
  prdActionExport: 'تصدير',
  prdActionPrint: 'طباعة',
  prdActionApprove: 'اعتماد',
  prdActionReject: 'رفض',
  prdActionToOrder: 'أمر شراء',
  prdActionRfq: 'طرح عروض أسعار',
  prdActionCancel: 'إلغاء',
  prdCancelConfirmTemplate: 'إلغاء طلب الشراء {number}؟',
  prdInfoRequester: 'مقدم الطلب',
  prdInfoCreated: 'أُنشئ:',
  prdInfoWarehouse: 'المخزن',
  prdInfoNeededBy: 'موعد الاحتياج',
  prdInfoPriority: 'الأولوية',
  prdInfoApprovalLevel: 'مستوى الاعتماد',
  prdLevel2: 'مستوى 2 (إدارة عليا)',
  prdLevel1: 'مستوى 1 (مباشر)',
  prdEstValueLabel: 'القيمة التقديرية:',
  prdItemsCountTemplate: '{count} صنف',
  prdInfoDecidedBy: 'الاعتماد',
  prdInfoNotDecided: 'لم يُبت بعد',
  prdInLabel: 'في',
  prdLevel2Warning: 'قيمة الطلب تتجاوز حد المستوى الأول — يتطلب اعتماد الإدارة العليا وقد يخضع لرقابة الفصل بين المهام (SoD).',
  prdItemsDisabled: 'عرض بنود الطلب معطل من إعدادات المنصة.',
  prdTableAria: 'بنود طلب الشراء',
  prdColProductCode: 'الصنف والكود',
  prdColQtyUnit: 'الكمية بوحدة الصنف',
  prdColEstCost: 'التكلفة التقديرية',
  prdColEstTotal: 'الإجمالي التقديري',
  prdColItemNotes: 'ملاحظات البند',
  prdEmptyItems: 'لا توجد بنود',
  prdEstTotalLabel: 'الإجمالي التقديري',
  prdHistoryCreated: 'إنشاء طلب الشراء',
  prdHistoryCreatedByTemplate: 'بواسطة {name}',
  prdHistoryDecisionTemplate: 'البت في الطلب: {status}',
  prdHistoryDecidedByTemplate: 'بواسطة {name}',
  prdBackButton: 'العودة لطلبات الشراء',
  prdTitleTemplate: 'طلب شراء {number}',
  prdTitleFallback: 'طلب شراء',
  prdHeaderEstValue: 'القيمة التقديرية',
  prdLevelLabelTemplate: 'مستوى {level}',
  prdToastOrderCreatedTemplate: 'تم إنشاء أمر الشراء {number} كمسودة.',
  convTitleTemplate: 'تحويل الطلب {number} إلى أمر شراء',
  convSupplierLabel: 'المورد *',
  convSupplierNone: '— اختر المورد —',
  convWarehouseLabel: 'المخزن المستلم *',
  convWarehouseNone: '— اختر المخزن —',
  convDesc: 'يُنشأ أمر شراء بحالة مسودة بنفس الأصناف والكميات والتكلفة التقديرية، ويمكنك تعديله قبل إرساله للمورد.',
  convErrorPickSupplier: 'اختر المورد.',
  convErrorPickWarehouse: 'اختر المخزن المستلم.',
  convErrorCreate: 'تعذر إنشاء أمر الشراء.',
  convErrorLoad: 'تعذر تحميل الموردين.',
  convCancelLabel: 'إلغاء',
  convSubmitLabel: 'إنشاء أمر الشراء',
  reqBackLabel: 'طلبات الشراء',
  reqTabItems: 'البنود',
  prdItemsCountLabel: 'عدد البنود',
  prdNotesLabel: 'ملاحظات:',
  prdTabOverview: 'نظرة عامة',
  prdTabItems: 'البنود',
  prdTabAttachments: 'المرفقات',
  prdTabApprovals: 'الموافقات',
  prdTabHistory: 'سجل الحركة',
  prdTabComments: 'التعليقات',
  podNotFound: 'أمر الشراء غير موجود.',
  podLoadError: 'تعذر تحميل أمر الشراء.',
  podToastStatusUpdated: 'تم تحديث حالة أمر الشراء.',
  podToastReceivedTemplate: 'تم الاستلام وترحيل الفاتورة {invoice}.',
  podToastFollowUpUpdated: 'تم تحديث بيانات المتابعة.',
  podToastFollowUpError: 'تعذر تحديث المتابعة.',
  podToastDuplicated: 'تم إنشاء نسخة من الأمر.',
  podToastDuplicateError: 'تعذر نسخ الأمر.',
  podExportTitleTemplate: 'أمر شراء {number}',
  podExportSubtitleTemplate: 'المورد: {supplier} — التاريخ: {date}',
  podColProduct: 'الصنف',
  podColQty: 'الكمية',
  podColReceived: 'المستلم',
  podColCost: 'التكلفة',
  podColTotal: 'الإجمالي',
  podPreviewTitleTemplate: 'معاينة أمر الشراء {number}',
  podActionExport: 'تصدير',
  podActionSend: 'إرسال للمورد',
  podActionConfirm: 'تأكيد الأمر',
  podActionReceive: 'استلام وترحيل فاتورة',
  podActionPrint: 'طباعة',
  podActionDuplicate: 'نسخ الأمر',
  podActionFollowUp: 'تحديث المتابعة',
  podActionCancel: 'إلغاء الأمر',
  podReceiveConfirmTemplate: 'سيتم استلام الكميات المتبقية في أمر الشراء {number} وترحيل فاتورة توريد على حساب المورد. متابعة؟',
  podCancelConfirmTemplate: 'إلغاء أمر الشراء {number}؟',
  podColBoxes: 'الكراتين',
  podColRemaining: 'المتبقي',
  podInfoSupplier: 'المورد',
  podInfoWarehouse: 'المخزن',
  podInfoExpected: 'التسليم المتوقع',
  podCreatedByTemplate: 'أنشأه: {name}',
  podPaymentTermsTemplate: 'شروط الدفع: {terms}',
  podInfoTotal: 'الإجمالي',
  podItemsCountTemplate: '{count} بند',
  podInfoSubtotal: 'الإجمالي الفرعي',
  podInfoDiscount: 'الخصم',
  podInfoTax: 'الضريبة',
  podInfoShipping: 'الشحن',
  podInfoNotes: 'ملاحظات',
  podTableAria: 'بنود أمر الشراء',
  podReceiptsEmpty: 'لا توجد سندات استلام بعد.',
  podRelatedEmpty: 'لا توجد مستندات مرتبطة بعد.',
  podHistoryEmpty: 'لا يوجد سجل حركة بعد.',
  podSystemUser: 'النظام',
  podKindRequest: 'طلب الشراء',
  podKindInvoice: 'فاتورة التوريد',
  podBackButton: 'العودة لأوامر الشراء',
  podTitleTemplate: 'أمر شراء {number}',
  podTitleFallback: 'أمر شراء',
  podSubtitleTemplate: '{date} • {supplier} • {items}',
  podBackLabel: 'أوامر الشراء',
  podTabOverview: 'نظرة عامة',
  podTabReceipts: 'سندات الاستلام',
  podTabAttachments: 'المرفقات',
  podTabApprovals: 'الموافقات',
  podTabRelated: 'المستندات المرتبطة',
  podTabHistory: 'سجل الحركة',
  podTabComments: 'التعليقات',
  podFollowUpTitleTemplate: 'تحديث المتابعة — {number}',
  podFollowUpDate: 'تاريخ التسليم المتوقع',
  podFollowUpNotes: 'ملاحظات المتابعة',
  podCancelLabel: 'إلغاء',
  podSaveLabel: 'حفظ',
  pidNotFound: 'فاتورة الشراء غير موجودة.',
  pidLoadError: 'تعذر تحميل فاتورة الشراء.',
  pidToastPaymentTemplate: 'تم تسجيل سند الصرف {receipt} بمبلغ {amount}.',
  pidToastPaymentError: 'تعذر تسجيل الدفعة.',
  pidToastVoided: 'تم حذف فاتورة الشراء وعكس قيودها.',
  pidToastVoidError: 'تعذر حذف الفاتورة.',
  pidExportTitleTemplate: 'فاتورة شراء {number}',
  pidColProduct: 'الصنف',
  pidColQty: 'الكمية',
  pidColBoxes: 'الكراتين',
  pidColUnitCost: 'تكلفة الوحدة',
  pidColTotal: 'الإجمالي',
  pidActionPrint: 'طباعة',
  pidActionExport: 'تصدير',
  pidActionPay: 'تسجيل دفعة',
  pidActionVoid: 'حذف الفاتورة',
  pidVoidConfirmTemplate: 'حذف فاتورة الشراء {number}؟ سيتم عكس المخزون والقيود المحاسبية.',
  pidInfoSupplier: 'المورد',
  pidSupplierInvoiceTemplate: 'فاتورة المورد: {number}',
  pidInfoWarehouse: 'المخزن',
  pidCreatedAtTemplate: 'أُنشئت: {date}',
  pidInfoPaymentType: 'طريقة السداد',
  pidInfoPaymentStatus: 'حالة السداد',
  pidInfoOrder: 'أمر الشراء',
  pidLinkedToOrder: 'مرتبط',
  pidDirectPurchase: 'شراء مباشر',
  pidCreatedByTemplate: 'بواسطة {name}',
  pidInfoTax: 'الضريبة',
  pidShippingTemplate: 'الشحن: {amount}',
  pidInfoDiscount: 'الخصم',
  pidSubtotalTemplate: 'المجموع الفرعي: {amount}',
  pidNotesLabel: 'ملاحظات:',
  pidPayCash: 'نقدي',
  pidPayCredit: 'آجل',
  pidPayCard: 'بطاقة',
  pidPayBank: 'تحويل بنكي',
  pidStatusUnpaid: 'غير مسددة',
  pidStatusPartial: 'مسددة جزئياً',
  pidStatusPaid: 'مسددة بالكامل',
  pidTableAria: 'أصناف فاتورة الشراء',
  pidColGrade: 'الفرز',
  pidColCost: 'تكلفة الوحدة',
  pidSumSubtotal: 'المجموع الفرعي',
  pidSumDiscount: 'الخصم',
  pidSumTax: 'الضريبة',
  pidSumShipping: 'الشحن',
  pidSumTotal: 'الإجمالي',
  pidSumPaid: 'المدفوع',
  pidSumRemaining: 'المتبقي',
  pidPaymentsAria: 'مدفوعات فاتورة الشراء',
  pidColReceipt: 'سند الصرف',
  pidColDate: 'التاريخ',
  pidColType: 'الطريقة',
  pidColAmount: 'المبلغ',
  pidColBy: 'بواسطة',
  pidColNotes: 'ملاحظات',
  pidPaymentsEmpty: 'لا توجد دفعات مسجلة على هذه الفاتورة.',
  pidRemainingBannerTemplate: 'المتبقي على الفاتورة: {amount}',
  pidRemainingBannerText: 'المتبقي على الفاتورة:',
  pidRemainingLabel: 'المتبقي',
  pidPayButton: 'تسجيل دفعة',
  pidRelatedEmpty: 'لا توجد مستندات مرتبطة.',
  pidKindOrder: 'أمر شراء',
  pidKindReturn: 'مرتجع شراء',
  pidHistoryEmpty: 'لا يوجد سجل حركة بعد.',
  pidSystemUser: 'النظام',
  pidBackButton: 'العودة للمشتريات',
  pidTitleTemplate: 'فاتورة شراء {number}',
  pidTitleFallback: 'فاتورة شراء',
  pidSubtitleTemplate: '{supplier} • {date} • {warehouse}',
  pidBackLabel: 'المشتريات اليومية',
  pidTabOverview: 'نظرة عامة',
  pidTabItems: 'الأصناف والإجماليات',
  pidTabPayments: 'المدفوعات',
  pidTabAttachments: 'المرفقات',
  pidTabApprovals: 'الموافقات',
  pidTabRelated: 'المستندات المرتبطة',
  pidTabHistory: 'سجل الحركة',
  pidTabComments: 'التعليقات',
  pidHeaderTotal: 'الإجمالي',
  pidHeaderRemainingTemplate: 'متبقي {amount}',
  pidPayTitleTemplate: 'تسجيل دفعة للمورد — {number}',
  pidPayRemaining: 'المتبقي',
  pidPayAmount: 'المبلغ *',
  pidPayType: 'طريقة الدفع',
  pidPayNotes: 'ملاحظات',
  pidPayOptional: 'اختياري',
  pidPayDesc: 'سيتم إنشاء سند صرف وترحيل القيد المحاسبي وتحديث رصيد المورد.',
  pidPaySubmit: 'تسجيل الدفعة',
  pidPayCancel: 'إلغاء',
  pidVoidTitleTemplate: 'حذف فاتورة الشراء {number}',
  pidVoidDesc: 'سيؤدي الحذف إلى عكس إدخال المخزون وإلغاء المدفوعات المرتبطة وترحيل قيود عكسية — لا يمكن التراجع.',
  pidVoidReason: 'سبب الحذف *',
  pidVoidReasonPlaceholder: 'اذكر سبب حذف الفاتورة...',
  pidVoidSubmit: 'حذف نهائي',
  pidVoidCancel: 'إلغاء',
};

type PurchasingCopyOverrides = Partial<PurchasingActivityCopy>;

const base = (overrides: PurchasingCopyOverrides): PurchasingActivityCopy => ({ ...PURCHASING_DEFAULT_COPY, ...overrides });

export const PURCHASING_FAMILY_COPY: Record<string, PurchasingCopyOverrides> = {
  retail: {},
  manufacturing: {},
  food_service: {},
  professional_services: {},
};

export const PURCHASING_ACTIVITY_COPY: Record<string, PurchasingCopyOverrides> = {
  ceramics: {
    purchaseOrderNoun: 'أمر شراء بلاط',
    supplierSingular: 'مورد',
    supplierObj: 'المورد',
  },
  showroom: {},
  manufacturing: {
    purchaseOrderNoun: 'أمر شراء خامات',
    purchaseInvoiceNoun: 'فاتورة استلام خامات',
    goodsReceiptNoun: 'استلام خامات',
    supplierQuotationNoun: 'عرض خامات',
    purchaseRequestNoun: 'طلب خامات',
    colExpected: 'الاستلام المتوقع',
    searchPlaceholder: 'بحث برقم الأمر أو المورد...',
    modalNew: 'أمر شراء خامات جديد',
    modalEdit: 'تعديل أمر شراء خامات',
    actionPrint: 'طباعة أمر الشراء',
    emptyOrders: 'لا توجد أوامر شراء خامات',
  },
  restaurant: {
    purchaseOrderNoun: 'أمر شراء مستلزمات',
    purchaseInvoiceNoun: 'فاتورة مشتريات',
    goodsReceiptNoun: 'استلام بضاعة',
    supplierQuotationNoun: 'عرض مستلزمات',
    purchaseRequestNoun: 'طلب مستلزمات',
    supplierSingular: 'مورّد',
    supplierObj: 'المورّد',
    supplierPlural: 'المورّدون',
    modalNew: 'أمر شراء مستلزمات جديد',
    modalEdit: 'تعديل أمر شراء مستلزمات',
    emptyOrders: 'لا توجد أوامر شراء مستلزمات',
    colExpected: 'التوريد المتوقع',
  },
  custom: {},
};

export function resolvePurchasingActivityCopy(businessType: string, familyId?: string): PurchasingActivityCopy {
  const family = familyId ? PURCHASING_FAMILY_COPY[familyId] : undefined;
  const activity = PURCHASING_ACTIVITY_COPY[businessType];
  let merged = base({});
  if (family) merged = { ...merged, ...family };
  if (activity) merged = { ...merged, ...activity };
  return merged;
}

export function usePurchasingActivityCopy(): PurchasingActivityCopy {
  useTheme();
  const businessType = getEffectiveBusinessType();
  return useMemo(() => {
    const activity = BUSINESS_ACTIVITY_CATALOG.find((item) => item.id === businessType);
    return resolvePurchasingActivityCopy(businessType, activity?.familyId);
  }, [businessType]);
}
