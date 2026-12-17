import { defineRoutedDomain, type RoutedDomain } from './routedService';
import { CrmService } from '../crm/CrmService';
import { CustomerRelationsService } from '../customers/CustomerRelationsService';
import { PartnerService } from '../customers/PartnerService';
import { EducationService } from '../education/EducationService';
import { HospitalityService } from '../hospitality/HospitalityService';
import { WorkshopService } from '../workshop/WorkshopService';
import { CeramicsService } from '../ceramics/CeramicsService';
import { TimeBillingService } from '../professional/TimeBillingService';
import { ShowroomDisplayService } from '../retail/ShowroomDisplayService';
import { IntercompanySupplyService } from '../inventory/IntercompanySupplyService';
import { WarehouseOpsService } from '../inventory/WarehouseOpsService';
import { PackagingService } from '../inventory/PackagingService';
import { MaterialIssueService } from '../inventory/MaterialIssueService';
import { PickingService } from '../inventory/PickingService';
import { ProductSerialService } from '../inventory/ProductSerialService';
import { ExpiryService } from '../inventory/ExpiryService';
import { BatchService } from '../inventory/BatchService';
import { InventoryService } from '../inventory/InventoryService';
import { PricingService } from '../sales/PricingService';
import { WarrantyClaimService } from '../sales/WarrantyClaimService';
import { HistoricalReturnReconciliationService } from '../sales/HistoricalReturnReconciliationService';
import { SalesFinancialReconciliationService } from '../sales/SalesFinancialReconciliationService';
import { AvailabilityPromiseService } from '../sales/AvailabilityPromiseService';
import { ProductionCloseService } from '../manufacturing/ManufacturingService/closing';
import { ApprovalService } from '../approvals/ApprovalService';
import { ApprovalChainService } from '../approvals/ApprovalChainService';
import { ApprovalPolicyService } from '../approvals/ApprovalPolicyService';
import { DocumentCommentsService } from '../documents/DocumentCommentsService';
import { DocumentService } from '../documents/DocumentService/DocumentService';
import { CommercialContractService } from '../contracts/CommercialContractService';
import { SupplierService } from '../suppliers/SupplierService';
import { DataImportService } from '../admin/DataImportService';
import { DynamicDataService } from '../../infrastructure/data/DynamicDataService';
import { ReportDesignerService } from '../reports/ReportDesignerService';
import { DynamicImportHostOps } from './dataImportWrappers';
import { BranchService } from '../organization/BranchService';
import { SiteService } from '../organization/SiteService';
import { SegregationOfDutiesService } from '../security/SegregationOfDutiesService';
import { AttributeService } from '../products/AttributeService';
import { OperationalFieldService } from '../products/OperationalFieldService';

/** Commercial core (CRM, customer relations, partners, supplier extras). */
export const crmDomain = defineRoutedDomain('crm', 'crm', () => new CrmService(), [
  'createLead', 'updateLead', 'deleteLead', 'convertLeadToCustomer',
  'createActivity', 'completeActivity', 'cancelActivity', 'deleteActivity',
] as const, ['convertLeadToCustomer']);

export const customerRelationsDomain = defineRoutedDomain('customerRelations', 'customer', () => new CustomerRelationsService(), [
  'addContact', 'deleteContact', 'addComplaint', 'updateComplaintStatus', 'setAssignment',
] as const, ['addContact', 'setAssignment']);

export const partnersDomain = defineRoutedDomain('partners', 'partner', () => new PartnerService(), [
  'createPartner', 'updatePartner', 'postTransaction', 'reverseTransaction', 'distributeProfits',
] as const, ['postTransaction', 'reverseTransaction', 'distributeProfits', 'createPartner', 'updatePartner']);

export const supplierExtrasDomain = defineRoutedDomain('suppliers', 'supplier', () => new SupplierService(), [
  'addSupplierDocument', 'deleteSupplierDocument', 'addSupplierItem', 'updateSupplierItem', 'deleteSupplierItem',
  'recordSupplierRating', 'reallocateSupplierPayment',
] as const, ['reallocateSupplierPayment', 'recordSupplierRating']);

/** Vertical modules. */
export const educationDomain = defineRoutedDomain('education', 'education', () => new EducationService(), [
  'saveClass', 'saveSchedule', 'deleteSchedule', 'enrollStudent', 'updateEnrollmentStatus', 'markAttendance',
  'addFeeInstallment', 'recordFeePayment', 'markOverdueFees',
] as const);
export const hospitalityDomain = defineRoutedDomain('hospitality', 'hospitality', () => new HospitalityService(), [
  'saveRoomType', 'saveRoom', 'setRoomStatus', 'setHousekeepingStatus', 'createReservation', 'updateReservationStatus',
  'postNightlyCharges', 'addFolioEntry', 'createHousekeepingTask', 'updateHousekeepingTask',
] as const);
export const workshopDomain = defineRoutedDomain('workshop', 'workshop', () => new WorkshopService(), [
  'createWorkOrder', 'updateWorkOrder', 'transitionStatus', 'saveInspectionItem', 'deleteInspectionItem',
  'addPart', 'updatePartStatus', 'approveWorkOrder',
] as const);
export const ceramicsDomain = defineRoutedDomain('ceramics', 'ceramics', () => new CeramicsService(), [
  'saveAreaQuote', 'updateAreaQuoteStatus', 'deleteAreaQuote', 'convertTakeoffToQuotation', 'saveServiceOrder',
  'updateServiceOrderStatus', 'deleteServiceOrder', 'saveCommission', 'updateCommissionStatus', 'deleteCommission',
] as const);
export const timeBillingDomain = defineRoutedDomain('timeBilling', 'time_billing', () => new TimeBillingService(), [
  'createTimeEntry', 'updateTimeEntry', 'transitionStatus', 'createBatch', 'markBatchInvoiced',
] as const);
export const showroomDisplayDomain = defineRoutedDomain('showroomDisplay', 'showroom', () => new ShowroomDisplayService(), [
  'saveZone', 'deleteZone', 'saveUnit', 'deleteUnit',
] as const);

/** Inventory extras (stock-affecting core ops are forwarded individually in lanOperations). */
export const intercompanySupplyDomain = defineRoutedDomain('intercompanySupply', 'inventory', () => new IntercompanySupplyService(), [
  'createRequest', 'approveRequest', 'rejectRequest', 'executeRequest', 'settleRequest',
] as const, ['createRequest', 'approveRequest', 'rejectRequest', 'executeRequest', 'settleRequest']);
export const warehouseOpsDomain = defineRoutedDomain('warehouseOps', 'inventory', () => new WarehouseOpsService(), [
  'createPutawayRule', 'deletePutawayRule', 'createCycleCountPlan', 'markCycleCountExecuted',
  'setCycleCountPlanStatus', 'deleteCycleCountPlan',
] as const);
export const packagingDomain = defineRoutedDomain('packaging', 'inventory', () => new PackagingService(), [
  'createTemplate', 'newTemplateVersion', 'createUnit', 'updateUnit', 'seal', 'reopen', 'pack', 'unpack',
  'dissolve', 'ship', 'recordPrint',
] as const);
export const materialIssueDomain = defineRoutedDomain('materialIssue', 'inventory', () => new MaterialIssueService(), [
  'createIssue', 'approveIssue', 'rejectIssue', 'postIssue', 'cancelIssue',
] as const, ['createIssue', 'approveIssue', 'rejectIssue', 'postIssue', 'cancelIssue']);
export const pickingDomain = defineRoutedDomain('picking', 'inventory', () => new PickingService(), [
  'createWave', 'releaseWave', 'cancelWave', 'startPicking', 'scan', 'finishShort', 'pack', 'close', 'cancel',
] as const);
export const productSerialDomain = defineRoutedDomain('productSerial', 'inventory', () => new ProductSerialService(), [
  'setTracking', 'registerSerials', 'setStatus',
] as const, ['registerSerials']);
export const expiryDomain = defineRoutedDomain('expiry', 'inventory', () => new ExpiryService(), [
  'createLot', 'consumeLot', 'deleteLot', 'setExpiryTracking',
] as const);
export const batchDomain = defineRoutedDomain('batches', 'inventory', () => new BatchService(), [
  'createBatch', 'updateBatch', 'deleteBatch',
] as const, ['createBatch']);
export const dataImportDomain = defineRoutedDomain('dataImport', 'data_import', () => new DataImportService(), [
  'import', 'rollbackImportBatch',
] as const, ['import', 'rollbackImportBatch']);
export const dynamicDataDomain = defineRoutedDomain('dynamicData', 'dynamic_data', () => new DynamicDataService(), [
  'createRecord', 'updateRecord', 'deleteRecord', 'addField', 'updateEntityRelations', 'rollbackBatch',
] as const);
export const dynamicImportDomain = defineRoutedDomain('dynamicImport', 'dynamic_data', () => new DynamicImportHostOps(), [
  'importSheets',
] as const);
export const reportDesignerDomain = defineRoutedDomain('reportDesigner', 'report', () => new ReportDesignerService(), [
  'save', 'test', 'run', 'publish', 'suspend', 'remove', 'setSchedule', 'runDueSchedules',
] as const);
export const branchDomain = defineRoutedDomain('branches', 'branch', () => new BranchService(), [
  'createBranch', 'updateBranch', 'setBranchActive', 'deleteBranch', 'updateBranchUserAssignments',
  'assignWarehouseToBranch', 'removeWarehouseFromBranch', 'assignUserToBranch', 'removeUserFromBranch', 'setUserBranchScope',
] as const);
export const siteDomain = defineRoutedDomain('sites', 'site', () => new SiteService(), [
  'createSite', 'updateSite', 'setSiteActive', 'setFactoryStatus', 'saveCalendarException', 'deleteCalendarException', 'createFactoryFromTemplate', 'deleteFactory',
] as const);
export const sodDomain = defineRoutedDomain('sod', 'sod', () => new SegregationOfDutiesService(), [
  'setRule', 'applyRecommendedPreset', 'reviewEvent',
] as const);
export const attributeDomain = defineRoutedDomain('attributes', 'product', () => new AttributeService(), [
  'addValue', 'removeValue', 'addCategory', 'updateCategory', 'deleteCategory',
] as const);
// `operationalFields.setRecordValues` is registered separately (lanOperations.ts).
export const operationalFieldDomain = defineRoutedDomain('operationalFields', 'operational_field', () => new OperationalFieldService(), [
  'addDefinition', 'updateDefinition', 'deleteDefinition', 'addOption', 'updateOption', 'removeOption',
  'updateProductGradeOption', 'addProductGradeOption',
] as const);
export const inventoryExtrasDomain = defineRoutedDomain('inventoryExtras', 'inventory', () => new InventoryService(), [
  'saveReconciliationLog', 'updateProductPlanningParameters',
] as const);

/** Sales extras (orders/quotations/invoices are forwarded individually in lanOperations). */
export const pricingDomain = defineRoutedDomain('pricing', 'pricing', () => new PricingService(), [
  'createPriceList', 'updatePriceList', 'addPriceListItem', 'deletePriceListItem', 'createPromotion',
  'updatePromotion', 'togglePromotion', 'deletePromotion', 'setCustomerOverride', 'deleteCustomerOverride',
] as const);
export const warrantyClaimDomain = defineRoutedDomain('warrantyClaims', 'warranty', () => new WarrantyClaimService(), [
  'createClaim', 'transition',
] as const, ['transition']);
export const returnReconciliationDomain = defineRoutedDomain('returnReconciliation', 'sales_return', () => new HistoricalReturnReconciliationService(), [
  'recordReportReview', 'approve',
] as const, ['recordReportReview', 'approve']);
export const salesReconciliationDomain = defineRoutedDomain('salesReconciliation', 'sales_invoice', () => new SalesFinancialReconciliationService(), [
  'closeReconciliation',
] as const, ['closeReconciliation']);
export const availabilityDomain = defineRoutedDomain('availability', 'availability', () => new AvailabilityPromiseService(), [
  'save', 'releaseHold',
] as const, ['save', 'releaseHold']);

/** Manufacturing order close/reopen (the rest of manufacturing is routed via manufacturingLanOps). */
export const productionCloseDomain = defineRoutedDomain('productionClose', 'production_order', () => new ProductionCloseService(), [
  'closeOrder', 'reopenOrder', 'saveCloseChecklist', 'deactivateCloseChecklist',
  'requestReopenOrder', 'approveReopenOrder', 'saveClosureReport',
] as const, ['closeOrder']);

/** Approvals, documents and contracts. */
export const approvalsDomain = defineRoutedDomain('approvals', 'approval', () => new ApprovalService(), [
  'createRequest', 'cancel',
] as const);
export const approvalChainDomain = defineRoutedDomain('approvalChain', 'approval', () => new ApprovalChainService(), [
  'createTemplate', 'updateTemplate', 'setTemplateActive', 'deleteTemplate',
] as const);
export const approvalPolicyDomain = defineRoutedDomain('approvalPolicy', 'approval', () => new ApprovalPolicyService(), [
  'setPolicy',
] as const);
export const documentCommentsDomain = defineRoutedDomain('documentComments', 'document', () => new DocumentCommentsService(), [
  'add', 'edit', 'remove',
] as const);
export const documentsDomain = defineRoutedDomain('documents', 'document', () => new DocumentService(), [
  'createContract', 'updateContract', 'activateContract', 'renewContract', 'createDocument', 'updateDocument',
  'addDocumentVersion', 'setDocumentStatus', 'linkDocument', 'unlinkDocument',
] as const);
export const commercialContractsDomain = defineRoutedDomain('commercialContracts', 'contract', () => new CommercialContractService(), [
  'create',
] as const);

/** Every routed domain the Host must serve. */
export const ROUTED_DOMAINS: readonly RoutedDomain[] = [
  crmDomain, customerRelationsDomain, partnersDomain, supplierExtrasDomain,
  intercompanySupplyDomain, warehouseOpsDomain, packagingDomain, materialIssueDomain, pickingDomain,
  productSerialDomain, expiryDomain, batchDomain, branchDomain, siteDomain, sodDomain, attributeDomain, operationalFieldDomain, dataImportDomain, dynamicDataDomain, dynamicImportDomain, reportDesignerDomain, inventoryExtrasDomain,
  approvalsDomain, approvalChainDomain, approvalPolicyDomain, documentCommentsDomain, documentsDomain,
  commercialContractsDomain, productionCloseDomain, pricingDomain, warrantyClaimDomain, returnReconciliationDomain,
  salesReconciliationDomain, availabilityDomain,
  educationDomain, hospitalityDomain, workshopDomain, ceramicsDomain, timeBillingDomain, showroomDisplayDomain,
];
