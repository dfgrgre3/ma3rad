import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { SalesService } from '../sales/SalesService';
import { OrderService } from '../sales/OrderService';
import { QuotationService } from '../sales/QuotationService';
import { OperationsService } from '../operations/OperationsService';
import { InventoryService } from '../inventory/InventoryService';
import { PurchaseService } from '../purchases/PurchaseService';
import { CustomerService } from '../customers/CustomerService';
import { SupplierService } from '../suppliers/SupplierService';
import { ProcurementService } from '../procurement/ProcurementService';
import { ApprovalService } from '../approvals/ApprovalService';
import { PurchaseRequestService } from '../purchases/PurchaseRequestService';
import { PurchaseReturnService } from '../purchases/PurchaseReturnService';
import { PurchaseOrderService } from '../purchases/PurchaseOrderService';
import { ProductService } from '../products/ProductService';
import { importProductsWithServices } from '../../../components/products/ProductsView/productImportExport';
import { ProductExtraService } from '../products/ProductExtraService';
import { OperationalFieldService } from '../products/OperationalFieldService';
import { RestaurantMenuService } from '../restaurant/RestaurantMenuService';
import { RestaurantProductBuilderService } from '../restaurant/RestaurantProductBuilderService';
import { MenuEngineeringService } from '../restaurant/MenuEngineeringService';
import { RESTAURANT_MENU_LAN_OPS, RESTAURANT_PRODUCT_BUILDER_LAN_OPS, MENU_ENGINEERING_LAN_OPS } from '../restaurant/restaurantMenuLanOps';
import { RestaurantWasteService } from '../restaurant/RestaurantWasteService';
import { RESTAURANT_PREP_PLAN_LAN_OPS } from '../restaurant/restaurantPrepPlanLanOps';
import { RestaurantPrepPlanService } from '../restaurant/RestaurantPrepPlanService';
import { RESTAURANT_SCHEDULED_REPORT_LAN_OPS } from '../restaurant/restaurantScheduledReportLanOps';
import { RestaurantScheduledReportService } from '../restaurant/RestaurantScheduledReportService';
import { RestaurantUnifiedReportsService } from '../restaurant/RestaurantUnifiedReportsService';
import { RESTAURANT_UNIFIED_REPORTS_LAN_OPS } from '../restaurant/restaurantUnifiedReportsLanOps';
import { RestaurantScopedSettingsService } from '../restaurant/RestaurantScopedSettingsService';
import { RESTAURANT_SCOPED_SETTINGS_LAN_OPS } from '../restaurant/restaurantScopedSettingsLanOps';
import { RESTAURANT_NUTRITION_LAN_OPS } from '../restaurant/restaurantNutritionLanOps';
import { RESTAURANT_PREP_LAN_OPS } from '../restaurant/restaurantPrepLanOps';
import { RestaurantPrepService } from '../restaurant/RestaurantPrepService';
import { RESTAURANT_INVENTORY_LAN_OPS } from '../restaurant/restaurantInventoryLanOps';
import { RestaurantInventoryService } from '../restaurant/RestaurantInventoryService';
import { RestaurantNutritionService } from '../restaurant/RestaurantNutritionService';
import { RestaurantAlertsService } from '../restaurant/RestaurantAlertsService';
import { RESTAURANT_HACCP_LAN_OPS } from '../restaurant/restaurantHaccpLanOps';
import { RESTAURANT_FOOD_SAFETY_LAN_OPS } from '../restaurant/restaurantFoodSafetyLanOps';
import { RESTAURANT_EQUIPMENT_LAN_OPS } from '../restaurant/restaurantEquipmentLanOps';
import { RestaurantFoodSafetyService } from '../restaurant/RestaurantFoodSafetyService';
import { RestaurantEquipmentService } from '../restaurant/RestaurantEquipmentService';
import { RestaurantIntelligenceService } from '../restaurant/RestaurantIntelligenceService';
import { RESTAURANT_INTELLIGENCE_LAN_OPS } from '../restaurant/restaurantIntelligenceLanOps';
import { RestaurantHaccpService } from '../restaurant/RestaurantHaccpService';
import { RESTAURANT_STOCK_CONTROL_LAN_OPS } from '../restaurant/restaurantStockControlLanOps';
import { RestaurantStockControlService } from '../restaurant/RestaurantStockControlService';
import { RESTAURANT_PURCHASING_LAN_OPS } from '../restaurant/restaurantPurchasingLanOps';
import { RestaurantPurchasingService } from '../restaurant/RestaurantPurchasingService';
import { RESTAURANT_RECIPE_LAN_OPS, RESTAURANT_WASTE_LAN_OPS } from '../restaurant/restaurantRecipeWasteLanOps';
import { RestaurantCrmService } from '../restaurant/RestaurantCrmService';
import { RestaurantEngagementService } from '../restaurant/RestaurantEngagementService';
import { RestaurantSupplierContractService } from '../restaurant/RestaurantSupplierContractService';
import { RestaurantTaskService } from '../restaurant/RestaurantTaskService';
import { RestaurantProfitLeakService } from '../restaurant/RestaurantProfitLeakService';
import { RESTAURANT_SUPPLIER_CONTRACT_LAN_OPS, RESTAURANT_TASK_LAN_OPS, RESTAURANT_PROFIT_LEAK_LAN_OPS, RESTAURANT_ALERTS_LAN_OPS, RESTAURANT_PRINT_FAILURE_LAN_OPS } from '../restaurant/restaurantOpsLanOps';
import { RestaurantPrintFailureService } from '../restaurant/RestaurantPrintFailureService';
import { RestaurantFoodCostService } from '../restaurant/RestaurantFoodCostService';
import { RestaurantWorkforcePlanService } from '../restaurant/RestaurantWorkforcePlanService';
import { RESTAURANT_FOOD_COST_LAN_OPS, RESTAURANT_WORKFORCE_LAN_OPS, RESTAURANT_STAFF_LAN_OPS } from '../restaurant/restaurantOpsLanOps';
import { RestaurantStaffService } from '../restaurant/RestaurantStaffService';
import { RESTAURANT_DELIVERY_LAN_OPS } from '../restaurant/restaurantDeliveryLanOps';
import { RESTAURANT_CRM_LAN_OPS, RESTAURANT_ENGAGEMENT_LAN_OPS } from '../restaurant/restaurantCrmLanOps';
import { RestaurantService } from '../restaurant/RestaurantService';
import { RestaurantDeliveryService } from '../restaurant/RestaurantDeliveryService';
import { RESTAURANT_LAN_OPS } from '../restaurant/restaurantLanOps';
import { RestaurantRecipeService } from '../restaurant/RestaurantRecipeService';
import { ManufacturingService } from '../manufacturing/ManufacturingService';
import { QmsService } from '../operations/QmsService';
import { QmsLabService, QmsAuditService } from '../operations/QmsLabAuditService';
import { QualityHubService } from '../operations/QualityHubService';
import { QMS_LAN_OPS, QMS_ASYNC_OPS, QMS_LAB_LAN_OPS, QMS_AUDIT_LAN_OPS, QUALITY_HUB_LAN_OPS } from '../operations/qmsLanOps';
import { FacilityManagementService } from '../operations/FacilityManagementService';
import { FacilityCleaningService } from '../operations/FacilityCleaningService';
import { FacilityPredictiveMaintenanceService } from '../operations/FacilityPredictiveMaintenanceService';
import { FacilitySafetyService } from '../operations/FacilitySafetyService';
import { FacilityUtilityService } from '../operations/FacilityUtilityService';
import { FacilityContractSLAService } from '../operations/FacilityContractSLAService';
import { FACILITY_MGMT_LAN_OPS, FACILITY_CLEANING_LAN_OPS, FACILITY_PREDICTIVE_LAN_OPS, FACILITY_SAFETY_LAN_OPS, FACILITY_UTILITY_LAN_OPS, FACILITY_SLA_LAN_OPS } from '../operations/facilityLanOps';
import { OperationsShiftService } from '../operations/OperationsShiftService';
import { LogisticsService } from '../operations/LogisticsService';
import { MaintenanceHubService } from '../operations/MaintenanceHubService';
import { OPERATIONS_SHIFT_LAN_OPS, LOGISTICS_LAN_OPS, OPERATIONS_CORE_LAN_OPS, MAINTENANCE_HUB_LAN_OPS } from '../operations/operationsLanOps';
import { CmmsService } from '../operations/CmmsService';
import { CMMS_LAN_OPS, CMMS_ASYNC_OPS } from '../operations/cmmsLanOps';
import { MANUFACTURING_ASYNC_OPS, MANUFACTURING_LAN_OPS, FORECAST_LAN_OPS, WORK_INSTRUCTION_LAN_OPS } from '../manufacturing/manufacturingLanOps';
import { CASHIER_LAN_OPS, FINANCE_EXTRAS_LAN_OPS, FINANCE_EXTRAS_ASYNC_OPS, INSTALLMENT_LAN_OPS, FINANCE_ENTERPRISE_LAN_OPS, FINANCE_ENTERPRISE_ASYNC_OPS, CALENDAR_LAN_OPS, INTERCOMPANY_LAN_OPS } from '../finance/financeLanOps';
import { FinancialCalendarEventsService } from '../finance/FinancialCalendarEventsService';
import { IntercompanyService } from '../finance/IntercompanyService';
import { EmployeeService } from '../hr/EmployeeService';
import { EMPLOYEE_LAN_OPS, LEAVE_LAN_OPS, ATTENDANCE_LAN_OPS, ADVANCES_LOANS_LAN_OPS, RECRUITMENT_LAN_OPS, SHIFT_LAN_OPS, CONTRACT_LAN_OPS, EMPLOYEE_DOCUMENT_LAN_OPS, HR_DISCIPLINE_LAN_OPS, HR_COMPLAINTS_LAN_OPS, HR_INCENTIVES_LAN_OPS, HR_BENEFITS_LAN_OPS, HR_TRAINING_LAN_OPS, HR_PERFORMANCE_LAN_OPS, HR_WORKFORCE_LAN_OPS, HR_CLEARANCE_LAN_OPS, HR_MOVEMENTS_LAN_OPS, HR_HSE_LAN_OPS, HR_SOCIAL_INSURANCE_LAN_OPS, HR_REPORTS_LAN_OPS, HR_DEVICES_LAN_OPS, HR_ORGANIZATION_LAN_OPS, HR_RECORD_LAN_OPS } from '../hr/hrLanOps';
import { HrRecordStoreService } from '../hr/HrRecordStoreService';
import { EmployeeOrganizationService } from '../hr/EmployeeOrganizationService';
import { NOTIFICATION_LAN_OPS } from '../notifications/notificationLanOps';
import { NotificationService } from '../notifications/NotificationService';
import { PROJECT_LAN_OPS, PROJECT_EXECUTION_LAN_OPS, PROJECT_ESTIMATE_LAN_OPS, PROJECT_BOQ_LAN_OPS, PROJECT_SITE_LAN_OPS } from '../projects/projectsLanOps';
import { ProjectService } from '../projects/ProjectService';
import { ProjectExecutionService } from '../projects/ProjectExecutionService';
import { ApartmentEstimateService } from '../projects/ApartmentEstimateService';
import { ProjectBoqService } from '../projects/ProjectBoqService';
import { SiteManagementService } from '../projects/SiteManagementService';
import { AttendanceDeviceService } from '../hr/AttendanceDeviceService';
import { HrReportsService } from '../hr/HrReportsService';
import { PayrollSocialInsuranceService } from '../hr/PayrollSocialInsuranceService';
import { HrHseService } from '../hr/HrHseService';
import { HrMovementsService } from '../hr/HrMovementsService';
import { EmployeeClearanceService } from '../hr/EmployeeClearanceService';
import { WorkforcePlanningService } from '../hr/WorkforcePlanningService';
import { PerformanceService } from '../hr/PerformanceService';
import { TrainingService } from '../hr/TrainingService';
import { HrBenefitsService } from '../hr/HrBenefitsService';
import { HrIncentivesService } from '../hr/HrIncentivesService';
import { HrComplaintsService } from '../hr/HrComplaintsService';
import { HrDisciplineService } from '../hr/HrDisciplineService';
import { LeaveService } from '../hr/LeaveService';
import { AttendanceService } from '../hr/AttendanceService';
import { AdvancesLoansService } from '../hr/AdvancesLoansService';
import { RecruitmentService } from '../hr/RecruitmentService';
import { ShiftManagementFacade } from '../hr/ShiftManagementFacade';
import { ContractService } from '../hr/ContractService';
import { EmployeeDocumentService } from '../hr/EmployeeDocumentService';
import { InstallmentService } from '../finance/InstallmentService';
import { CashierService } from '../finance/CashierService';
import { FinanceExtrasService } from '../finance/FinanceExtrasService';
import { FinanceEnterpriseService } from '../finance/FinanceEnterpriseService';
import { DemandForecastService } from '../manufacturing/ManufacturingService/forecast';
import { WorkInstructionService } from '../manufacturing/ManufacturingService/workInstructions';
import type { CreateSaleDTO, ReturnRequestItem } from '../../../types/sales/serviceTypes';
import { registerLanOperation, notifyLanClients, type LanCallContext } from './LanHostBridge';
import { notifyRestaurantKdsUpdate } from '../restaurant/restaurantEvents';
import { localDateString } from '../../../utils/shared/date';
import { getHostStatementSeq } from '../../../database/repositories/databaseManager/mutationSync';
import { exportReplicaSnapshotAsync } from '../../../database/databaseAsyncService';
import { runAsActor, runAsActorAsync } from './lanActor';
import { ROUTED_DOMAINS } from './routedDomains';
import { GLOBAL_SETTINGS_OPS, hostArgs } from '../config/globalSettingsLanOps';
import { AuditHostOps } from '../security/AuditHostOps';
import { isSodViolation } from '../security/SodEngine';
import { SOD_ERROR_PREFIX } from './lanErrors';
import { lanLogin, lanLogout, resolveLanSession } from './lanAuth';

/**
 * Write operations clients may run on the Host. Envelope sent by clients:
 *   { sessionToken, idempotencyKey, args }
 * - sessionToken: issued by `lan.login` after the Host verified the cashier's
 *   credentials; bound to the cashier AND the device. Permissions are enforced
 *   as that cashier.
 * - idempotencyKey: a retry after a timeout must NOT create a second invoice;
 *   the Host replays the first result instead.
 */
interface Envelope<T> {
  sessionToken?: string;
  idempotencyKey?: string;
  args?: T;
}

const IDEMPOTENCY_RETENTION_DAYS = 30;
let tableReady = false;

/**
 * Results are stored IN the Host database, in the same transaction as the
 * operation itself. A retry after a lost reply (or after the Host restarted)
 * therefore replays the first result instead of creating a second document,
 * and a crash can never leave an operation done but unrecorded.
 */
function ensureIdempotencyTable(): void {
  if (tableReady) return;
  // Normally created by migration 351. This fallback only covers a database
  // that has not been migrated yet (e.g. an older restored backup).
  const db = DatabaseManager.getInstance();
  db.run(`CREATE TABLE IF NOT EXISTS lan_idempotency (
    key TEXT PRIMARY KEY,
    operation TEXT NOT NULL,
    device_id TEXT NOT NULL,
    result_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  )`);
  db.run('CREATE INDEX IF NOT EXISTS idx_lan_idempotency_created ON lan_idempotency(created_at)');
  tableReady = true;
}

function readReplay(key: string): { found: boolean; value?: unknown } {
  const row = DatabaseManager.getInstance().query<{ resultJson: string }>(
    'SELECT result_json AS resultJson FROM lan_idempotency WHERE key = ?', [key],
  )[0];
  return row ? { found: true, value: JSON.parse(row.resultJson) } : { found: false };
}

function pruneIdempotency(): void {
  const cutoff = new Date(Date.now() - IDEMPOTENCY_RETENTION_DAYS * 86400000).toISOString();
  DatabaseManager.getInstance().run('DELETE FROM lan_idempotency WHERE created_at < ?', [cutoff]);
}

/** Builds a mutating operation: idempotent, executed as the cashier, then announced. */
function mutation<A, R>(
  name: string,
  entity: string,
  run: (args: A, ctx: LanCallContext) => R,
): void {
  registerLanOperation(name, (payload, ctx) => {
    const env = (payload ?? {}) as Envelope<A>;
    if (!env.idempotencyKey) throw new Error('مفتاح منع التكرار (idempotencyKey) مطلوب.');
    // Authenticate first: an unauthenticated retry must not learn cached results.
    const actorUserId = resolveLanSession(env.sessionToken, ctx.device.id);
    ensureIdempotencyTable();
    const key = `${ctx.device.id}:${name}:${env.idempotencyKey}`;
    const replay = readReplay(key);
    if (replay.found) return replay.value;

    const db = DatabaseManager.getInstance();
    let result!: R;
    try {
      db.executeTransaction(() => {
        result = runAsActor(actorUserId, () => run(env.args as A, ctx));
        db.run(
          'INSERT INTO lan_idempotency (key, operation, device_id, result_json, created_at) VALUES (?,?,?,?,?)',
          [key, name, ctx.device.id, JSON.stringify(result ?? null), new Date().toISOString()],
        );
      });
    } catch (error) {
      // Electron IPC flattens errors to text: keep segregation-of-duties
      // violations recognisable so the client can ask for an override reason.
      if (isSodViolation(error)) {
        throw new Error(SOD_ERROR_PREFIX + JSON.stringify({
          message: error.message, ruleCode: error.ruleCode, ruleName: error.ruleName, overridable: error.overridable,
        }));
      }
      throw error;
    }
    try { pruneIdempotency(); } catch { /* best-effort housekeeping */ }
    notifyLanClients({ type: 'changed', entity, op: name });
    // A KDS window open on the Host itself must refresh immediately, not on
    // its next polling cycle (the SSE notice only reaches remote devices).
    if (entity === 'restaurant_order' || name === 'restaurant.billOrder') {
      try { notifyRestaurantKdsUpdate('KITCHEN_STATUS'); } catch { /* best-effort */ }
    }
    return result;
  });
}

/** Lightweight read: authenticated as the cashier, but no idempotency record, no transaction, no change broadcast. */
function query<A, R>(name: string, run: (args: A, ctx: LanCallContext) => R): void {
  registerLanOperation(name, (payload, ctx) => {
    const env = (payload ?? {}) as Envelope<A>;
    const actorUserId = resolveLanSession(env.sessionToken, ctx.device.id);
    return runAsActor(actorUserId, () => run((env.args ?? {}) as A, ctx));
  });
}

/**
 * Async mutation (secret encryption/storage). The operation's own writes are individually atomic
 * and idempotent upserts; the replay record is stored right after it completes.
 */
function asyncMutation<A, R>(name: string, entity: string, run: (args: A, ctx: LanCallContext) => Promise<R>): void {
  registerLanOperation(name, async (payload, ctx) => {
    const env = (payload ?? {}) as Envelope<A>;
    if (!env.idempotencyKey) throw new Error('مفتاح منع التكرار (idempotencyKey) مطلوب.');
    const actorUserId = resolveLanSession(env.sessionToken, ctx.device.id);
    ensureIdempotencyTable();
    const key = `${ctx.device.id}:${name}:${env.idempotencyKey}`;
    const replay = readReplay(key);
    if (replay.found) return replay.value;
    let result: R;
    try {
      result = await runAsActorAsync(actorUserId, () => run(env.args as A, ctx));
    } catch (error) {
      // sql.js throws raw strings; normalise so callers always receive an
      // Error with a message (the sync mutation path gets this via
      // executeTransaction's toAppError wrapping).
      throw error instanceof Error ? error : new Error(String(error));
    }
    DatabaseManager.getInstance().run(
      'INSERT INTO lan_idempotency (key, operation, device_id, result_json, created_at) VALUES (?,?,?,?,?)',
      [key, name, ctx.device.id, JSON.stringify(result ?? null), new Date().toISOString()],
    );
    try { pruneIdempotency(); } catch { /* best-effort housekeeping */ }
    notifyLanClients({ type: 'changed', entity, op: name });
    return result;
  });
}

let registered = false;

export function registerSalesLanOperations(): void {
  if (registered) return;
  registered = true;
  registerSnapshotOperation();
  registerRestaurantReadOperations();
  registerLanOperation('lan.login', (payload, ctx) => lanLogin(ctx.device.id, (payload ?? {}) as never));
  registerLanOperation('lan.logout', (payload) => {
    lanLogout(String((payload as { sessionToken?: string })?.sessionToken ?? ''));
    return { ok: true };
  });
  const sales = new SalesService();

  asyncMutation<CreateSaleDTO, unknown>('sales.createInvoice', 'sales_invoice', async (dto, ctx) => {
    if (dto.offlineNumber) {
      // Only the device that issued the number may replay it: INV-<deviceCode>-...
      const code = ctx.device.deviceCode;
      if (!code || !dto.offlineNumber.startsWith(`INV-${code}-`)) {
        throw new Error('رقم الفاتورة غير المتصلة لا يخص هذا الجهاز.');
      }
    }
    return sales.createSale(dto);
  });

  asyncMutation<{
    invoiceId: string;
    items: ReturnRequestItem[];
    refundCash?: boolean;
    performedBy?: string;
    options?: Record<string, unknown>;
  }, unknown>('sales.createReturn', 'sales_return', async (a) =>
    sales.returnSale(a.invoiceId, a.items, a.refundCash ?? true, a.performedBy, a.options as never));

  // Document conversions / billing: same service methods the screens already
  // call, executed on the Host as the cashier. Payload: { args: [...] }.
  const forward = <T extends object>(name: string, entity: string, make: () => T, method: keyof T & string) =>
    mutation<{ args: unknown[] }, unknown>(name, entity, (a) =>
      (make()[method] as unknown as (...x: unknown[]) => unknown).apply(make(), a.args));
  // Async variant for methods that run their own durable transaction.
  const asyncForward = <T extends object>(name: string, entity: string, make: () => T, method: keyof T & string) =>
    asyncMutation<{ args: unknown[] }, unknown>(name, entity, async (a) =>
      (make()[method] as unknown as (...x: unknown[]) => Promise<unknown>).apply(make(), a.args));
  forward('audit.append', 'audit', () => new AuditHostOps(), 'append');
  asyncForward('orders.convertToInvoice', 'sales_invoice', () => new OrderService(), 'convertToInvoice');
  asyncForward('quotations.convertToInvoice', 'sales_invoice', () => new QuotationService(), 'convertToInvoice');
  asyncForward('operations.convertDeliveryToInvoice', 'sales_invoice', () => new OperationsService(), 'convertDeliveryToInvoice');
  // Billing runs its own durable transaction (worker snapshot + awaited disk
  // write), so it must go through the async mutation path, not the sync one.
  asyncMutation<{ args: unknown[] }, unknown>('restaurant.billOrder', 'sales_invoice', async (a) => {
    const [orderId, paymentType, options] = a.args ?? [];
    return new RestaurantService().billOrder(orderId as string, paymentType as never, options as never);
  });
  for (const method of RESTAURANT_LAN_OPS) {
    // updateKitchenStatus/voidOrderItem await the recipe-production link (durable manufacturing calls);
    // reservation writes await the cashier deposit-movement durable path.
    if (method === 'updateKitchenStatus' || method === 'voidOrderItem' || method === 'saveReservation' || method === 'updateReservationStatus' || method === 'refundReservationDeposit' || method === 'issueGiftCard' || method === 'cancelGiftCard' || method === 'setGiftCardFrozen' || method === 'reloadGiftCard' || method === 'transferGiftCard') {
      asyncForward(`restaurant.${method}`, 'restaurant_order', () => new RestaurantService(), method);
    } else {
      forward(`restaurant.${method}`, 'restaurant_order', () => new RestaurantService(), method);
    }
  }
  for (const domain of ROUTED_DOMAINS) {
    for (const method of domain.ops) {
      if (domain.asyncOps?.includes(method)) {
        asyncMutation<{ args: unknown[] }, unknown>(`${domain.prefix}.${method}`, domain.entity, async (a) => {
          const target = domain.make() as Record<string, (...x: unknown[]) => unknown>;
          return target[method](...(a.args ?? []));
        });
      } else {
        forward(`${domain.prefix}.${method}`, domain.entity, domain.make as () => Record<string, unknown>, method);
      }
    }
  }
  for (const entry of GLOBAL_SETTINGS_OPS) {
    const call = (a: { args: unknown[] }) => {
      const target = entry.make();
      return (target as Record<string, (...x: unknown[]) => unknown>)[entry.method].apply(target, hostArgs(entry, a.args ?? []));
    };
    if (entry.async) asyncMutation<{ args: unknown[] }, unknown>(entry.op, entry.entity, async (a) => call(a));
    else mutation<{ args: unknown[] }, unknown>(entry.op, entry.entity, call);
  }
  forward('restaurant.ensureDeliveryOrder', 'restaurant_order', () => new RestaurantDeliveryService(), 'ensureDeliveryOrder');
  asyncForward('sales.recordInvoicePayment', 'sales_invoice', () => new SalesService(), 'recordInvoicePayment');
  asyncForward('sales.deleteInvoicePayment', 'sales_invoice', () => new SalesService(), 'deleteInvoicePayment');
  asyncForward('sales.recordCustomerPaymentAllocations', 'sales_invoice', () => new SalesService(), 'recordCustomerPaymentAllocations');
  asyncForward('sales.exchangeSale', 'sales_return', () => new SalesService(), 'exchangeSale');
  asyncForward('inventory.createAdjustment', 'inventory', () => new InventoryService(), 'createAdjustment');
  asyncForward('inventory.createTransferRequest', 'inventory', () => new InventoryService(), 'createTransferRequest');
  asyncForward('inventory.submitTransferDraft', 'inventory', () => new InventoryService(), 'submitTransferDraft');
  asyncForward('inventory.approveTransfer', 'inventory', () => new InventoryService(), 'approveTransfer');
  asyncForward('inventory.prepareTransfer', 'inventory', () => new InventoryService(), 'prepareTransfer');
  asyncForward('inventory.dispatchTransfer', 'inventory', () => new InventoryService(), 'dispatchTransfer');
  asyncForward('inventory.receiveTransfer', 'inventory', () => new InventoryService(), 'receiveTransfer');
  asyncForward('inventory.rejectTransfer', 'inventory', () => new InventoryService(), 'rejectTransfer');
  asyncForward('purchases.createPurchase', 'purchase', () => new PurchaseService(), 'createPurchase');
  asyncForward('purchases.recordPayment', 'purchase', () => new PurchaseService(), 'recordPayment');
  asyncForward('purchases.deletePurchase', 'purchase', () => new PurchaseService(), 'deletePurchase');
  asyncForward('customers.recordPayment', 'customer', () => new CustomerService(), 'recordPayment');
  asyncForward('suppliers.recordPayment', 'supplier', () => new SupplierService(), 'recordPayment');
  asyncForward('customers.createCustomer', 'customer', () => new CustomerService(), 'createCustomer');
  asyncForward('customers.updateCustomer', 'customer', () => new CustomerService(), 'updateCustomer');
  asyncForward('suppliers.createSupplier', 'supplier', () => new SupplierService(), 'createSupplier');
  asyncForward('suppliers.updateSupplier', 'supplier', () => new SupplierService(), 'updateSupplier');
  asyncForward('procurement.createGoodsReceipt', 'goods_receipt', () => new ProcurementService(), 'createGoodsReceipt');
  asyncForward('customers.deleteCustomer', 'customer', () => new CustomerService(), 'deleteCustomer');

  // Product catalogue (products table is Host-owned).
  forward('products.createProduct', 'product', () => new ProductService(), 'createProduct');
  forward('products.updateProduct', 'product', () => new ProductService(), 'updateProduct');
  forward('products.deleteProduct', 'product', () => new ProductService(), 'deleteProduct');
  forward('products.setProductActive', 'product', () => new ProductService(), 'setProductActive');
  asyncForward('customers.deletePayment', 'customer', () => new CustomerService(), 'deletePayment');
  asyncForward('purchaseReturns.createReturn', 'purchase_return', () => new PurchaseReturnService(), 'createReturn');

  // Purchase requests.
  asyncForward('purchaseRequests.createRequest', 'purchase_request', () => new PurchaseRequestService(), 'createRequest');
  asyncForward('purchaseRequests.updateRequest', 'purchase_request', () => new PurchaseRequestService(), 'updateRequest');
  asyncForward('purchaseRequests.convertToOrder', 'purchase_order', () => new PurchaseRequestService(), 'convertToOrder');

  forward('purchaseRequests.decide', 'purchase_request', () => new PurchaseRequestService(), 'decide');
  forward('approvals.decide', 'approval', () => new ApprovalService(), 'decide');

  // Sales orders and quotations.
  forward('orders.updateStatus', 'order', () => new OrderService(), 'updateStatus');
  forward('orders.cancelOrder', 'order', () => new OrderService(), 'cancelOrder');
  forward('orders.deleteCancelledOrder', 'order', () => new OrderService(), 'deleteCancelledOrder');
  forward('orders.updateExpectedDeliveryDate', 'order', () => new OrderService(), 'updateExpectedDeliveryDate');
  forward('orders.addOrderNote', 'order', () => new OrderService(), 'addOrderNote');
  forward('orders.duplicateOrder', 'order', () => new OrderService(), 'duplicateOrder');
  forward('orders.createOrder', 'order', () => new OrderService(), 'createOrder');
  forward('orders.updateOrder', 'order', () => new OrderService(), 'updateOrder');
  forward('orders.recordDelivery', 'order', () => new OrderService(), 'recordDelivery');
  forward('quotations.convertToOrder', 'order', () => new QuotationService(), 'convertToOrder');
  forward('orders.recordDeposit', 'order', () => new OrderService(), 'recordDeposit');
  forward('orders.refundDeposit', 'order', () => new OrderService(), 'refundDeposit');
  forward('quotations.setStatus', 'quotation', () => new QuotationService(), 'setStatus');
  forward('quotations.deleteQuotation', 'quotation', () => new QuotationService(), 'deleteQuotation');
  forward('quotations.duplicateQuotation', 'quotation', () => new QuotationService(), 'duplicateQuotation');
  forward('quotations.createQuotation', 'quotation', () => new QuotationService(), 'createQuotation');
  forward('quotations.updateQuotation', 'quotation', () => new QuotationService(), 'updateQuotation');
  forward('quotations.scheduleFollowUp', 'quotation', () => new QuotationService(), 'scheduleFollowUp');
  forward('quotations.recordContact', 'quotation', () => new QuotationService(), 'recordContact');

  // Bulk product import: one Host call runs every row against the Host database.
  forward('products.importRows', 'product', () => ({ importRows: importProductsWithServices }), 'importRows');

  // Product extras (variants, images, attributes) and custom field values.
  forward('productExtras.createVariant', 'product', () => new ProductExtraService(), 'createVariant');
  forward('productExtras.updateVariant', 'product', () => new ProductExtraService(), 'updateVariant');
  forward('productExtras.deleteVariant', 'product', () => new ProductExtraService(), 'deleteVariant');
  forward('productExtras.addImage', 'product', () => new ProductExtraService(), 'addImage');
  forward('productExtras.deleteImage', 'product', () => new ProductExtraService(), 'deleteImage');
  forward('productExtras.setAttributeValues', 'product', () => new ProductExtraService(), 'setAttributeValues');
  forward('operationalFields.setRecordValues', 'operational_field', () => new OperationalFieldService(), 'setRecordValues');

  // Purchase orders: status changes and receiving create invoices and move stock.
  asyncForward('purchaseOrders.createOrder', 'purchase_order', () => new PurchaseOrderService(), 'createOrder');
  asyncForward('purchaseOrders.updateOrder', 'purchase_order', () => new PurchaseOrderService(), 'updateOrder');
  asyncForward('purchaseOrders.updateStatus', 'purchase_order', () => new PurchaseOrderService(), 'updateStatus');
  asyncForward('purchaseOrders.receiveOrder', 'purchase_order', () => new PurchaseOrderService(), 'receiveOrder');
  asyncForward('purchaseOrders.receiveQuantities', 'purchase_order', () => new PurchaseOrderService(), 'receiveQuantities');
  asyncForward('purchaseOrders.updateFollowUp', 'purchase_order', () => new PurchaseOrderService(), 'updateFollowUp');
  asyncForward('purchaseOrders.duplicateOrder', 'purchase_order', () => new PurchaseOrderService(), 'duplicateOrder');

  // Supplier RFQs / quotations.
  forward('procurement.createRfq', 'rfq', () => new ProcurementService(), 'createRfq');
  forward('procurement.addSupplierQuotation', 'rfq', () => new ProcurementService(), 'addSupplierQuotation');
  forward('procurement.awardQuotation', 'rfq', () => new ProcurementService(), 'awardQuotation');

  asyncForward('restaurantRecipes.retryFailedConsumptions', 'restaurant_recipe', () => new RestaurantRecipeService(), 'retryFailedConsumptions');

  // Manufacturing: production orders, material issue/receipt, BOMs, quality, maintenance.
  for (const method of MANUFACTURING_LAN_OPS) {
    if ((MANUFACTURING_ASYNC_OPS as readonly string[]).includes(method)) {
      asyncMutation<{ args: unknown[] }, unknown>(`manufacturing.${method}`, 'manufacturing', async (a) => {
        const svc = new ManufacturingService() as unknown as Record<string, (...x: unknown[]) => unknown>;
        return svc[method](...(a.args ?? []));
      });
    } else {
      forward(`manufacturing.${method}`, 'manufacturing', () => new ManufacturingService(), method);
    }
  }
  for (const method of CMMS_LAN_OPS) {
    if ((CMMS_ASYNC_OPS as readonly string[]).includes(method)) {
      asyncForward(`cmms.${method}`, 'cmms', () => new CmmsService(), method);
    } else {
      forward(`cmms.${method}`, 'cmms', () => new CmmsService(), method);
    }
  }
  for (const method of QMS_LAN_OPS) {
    if ((QMS_ASYNC_OPS as readonly string[]).includes(method)) {
      asyncForward(`qms.${method}`, 'qms', () => new QmsService(), method);
    } else {
      forward(`qms.${method}`, 'qms', () => new QmsService(), method);
    }
  }
  for (const method of QMS_LAB_LAN_OPS) forward(`qmsLab.${method}`, 'qms', () => new QmsLabService(), method);
  for (const method of QMS_AUDIT_LAN_OPS) forward(`qmsAudit.${method}`, 'qms', () => new QmsAuditService(), method);
  for (const method of QUALITY_HUB_LAN_OPS) forward(`qualityHub.${method}`, 'quality_hub', () => new QualityHubService(), method);
  for (const method of FACILITY_MGMT_LAN_OPS) forward(`facility.${method}`, 'facility', () => new FacilityManagementService(), method);
  for (const method of FACILITY_CLEANING_LAN_OPS) forward(`facilityCleaning.${method}`, 'facility', () => FacilityCleaningService, method);
  for (const method of FACILITY_PREDICTIVE_LAN_OPS) forward(`facilityPredictive.${method}`, 'facility', () => FacilityPredictiveMaintenanceService, method);
  for (const method of FACILITY_SAFETY_LAN_OPS) forward(`facilitySafety.${method}`, 'facility', () => FacilitySafetyService, method);
  for (const method of FACILITY_UTILITY_LAN_OPS) forward(`facilityUtility.${method}`, 'facility', () => FacilityUtilityService, method);
  for (const method of FACILITY_SLA_LAN_OPS) forward(`facilitySla.${method}`, 'facility', () => FacilityContractSLAService, method);
  for (const method of OPERATIONS_SHIFT_LAN_OPS) forward(`operationsShift.${method}`, 'operation_shift', () => new OperationsShiftService(), method);
  for (const method of LOGISTICS_LAN_OPS) forward(`logistics.${method}`, 'logistics', () => new LogisticsService(), method);
  for (const method of OPERATIONS_CORE_LAN_OPS) forward(`operationsCore.${method}`, 'operations', () => new OperationsService(), method);
  for (const method of MAINTENANCE_HUB_LAN_OPS) forward(`maintenanceHub.${method}`, 'maintenance_hub', () => new MaintenanceHubService(), method);
  for (const method of RESTAURANT_MENU_LAN_OPS) forward(`restaurantMenu.${method}`, 'restaurant_menu', () => new RestaurantMenuService(), method);
  for (const method of RESTAURANT_PRODUCT_BUILDER_LAN_OPS) forward(`restaurantProductBuilder.${method}`, 'restaurant_menu', () => new RestaurantProductBuilderService(), method);
  for (const method of MENU_ENGINEERING_LAN_OPS) forward(`menuEngineering.${method}`, 'restaurant_menu', () => new MenuEngineeringService(), method);
  for (const method of RESTAURANT_RECIPE_LAN_OPS) forward(`restaurantRecipes.${method}`, 'restaurant_recipe', () => new RestaurantRecipeService(), method);
  for (const method of RESTAURANT_SCHEDULED_REPORT_LAN_OPS) forward(`restaurantScheduledReport.${method}`, 'restaurant_scheduled_report', () => new RestaurantScheduledReportService(), method);
  for (const method of RESTAURANT_UNIFIED_REPORTS_LAN_OPS) forward(`restaurantUnifiedReports.${method}`, 'restaurant_saved_reports', () => new RestaurantUnifiedReportsService(), method);
  for (const method of RESTAURANT_SCOPED_SETTINGS_LAN_OPS) forward(`restaurantScopedSettings.${method}`, 'restaurant_scoped_settings', () => new RestaurantScopedSettingsService(), method);
  for (const method of RESTAURANT_PREP_PLAN_LAN_OPS) {
    if (method === 'createPurchaseRequest') {
      asyncForward(`restaurantPrepPlan.${method}`, 'restaurant_prep_plan', () => new RestaurantPrepPlanService(), method);
    } else {
      forward(`restaurantPrepPlan.${method}`, 'restaurant_prep_plan', () => new RestaurantPrepPlanService(), method);
    }
  }
  for (const method of RESTAURANT_NUTRITION_LAN_OPS) forward(`restaurantNutrition.${method}`, 'restaurant_menu', () => new RestaurantNutritionService(), method);
  for (const method of RESTAURANT_PREP_LAN_OPS) asyncForward(`restaurantPrep.${method}`, 'restaurant_recipe', () => new RestaurantPrepService(), method);
  for (const method of RESTAURANT_INVENTORY_LAN_OPS) forward(`restaurantInventory.${method}`, 'restaurant_recipe', () => new RestaurantInventoryService(), method);
  for (const method of RESTAURANT_HACCP_LAN_OPS) forward(`restaurantHaccp.${method}`, 'restaurant_haccp', () => new RestaurantHaccpService(), method);
  for (const method of RESTAURANT_FOOD_SAFETY_LAN_OPS) forward(`restaurantFoodSafety.${method}`, 'restaurant_haccp', () => new RestaurantFoodSafetyService(), method);
  for (const method of RESTAURANT_EQUIPMENT_LAN_OPS) forward(`restaurantEquipment.${method}`, 'restaurant_haccp', () => new RestaurantEquipmentService(), method);
  for (const method of RESTAURANT_INTELLIGENCE_LAN_OPS) forward(`restaurantIntelligence.${method}`, 'restaurant_intelligence', () => new RestaurantIntelligenceService(), method);
  for (const method of RESTAURANT_STOCK_CONTROL_LAN_OPS) {
    if (method === 'approveCount') {
      asyncForward(`restaurantStockControl.${method}`, 'restaurant_stock_control', () => new RestaurantStockControlService(), method);
    } else {
      forward(`restaurantStockControl.${method}`, 'restaurant_stock_control', () => new RestaurantStockControlService(), method);
    }
  }
  for (const method of RESTAURANT_PURCHASING_LAN_OPS) asyncForward(`restaurantPurchasing.${method}`, 'restaurant_purchasing', () => new RestaurantPurchasingService(), method);
  for (const method of RESTAURANT_WASTE_LAN_OPS) asyncForward(`restaurantWaste.${method}`, 'restaurant_waste', () => new RestaurantWasteService(), method);
  for (const method of RESTAURANT_CRM_LAN_OPS) {
    if (method === 'createCustomer' || method === 'updateCustomer' || method === 'setCustomerActive') {
      asyncForward(`restaurantCrm.${method}`, 'restaurant_customer', () => new RestaurantCrmService(), method);
    } else {
      forward(`restaurantCrm.${method}`, 'restaurant_customer', () => new RestaurantCrmService(), method);
    }
  }
  for (const method of RESTAURANT_ENGAGEMENT_LAN_OPS) {
    if (method === 'redeemPointsForOrder' || method === 'restorePointsForOrder' || method === 'redeemCoupon' || method === 'adjustPoints' || method === 'setLoyaltyFrozen' || method === 'expireInactivePoints' || method === 'redeemReward' || method === 'earnForOrder' || method === 'saveCoupon' || method === 'deleteCoupon') {
      asyncForward(`restaurantEngagement.${method}`, 'restaurant_loyalty', () => new RestaurantEngagementService(), method);
    } else {
      forward(`restaurantEngagement.${method}`, 'restaurant_loyalty', () => new RestaurantEngagementService(), method);
    }
  }
  for (const method of RESTAURANT_DELIVERY_LAN_OPS) {
    if (method === 'updateDeliveryStatus') {
      asyncForward(`restaurantDelivery.${method}`, 'restaurant_delivery', () => new RestaurantDeliveryService(), method);
    } else {
      forward(`restaurantDelivery.${method}`, 'restaurant_delivery', () => new RestaurantDeliveryService(), method);
    }
  }
  for (const method of RESTAURANT_SUPPLIER_CONTRACT_LAN_OPS) forward(`restaurantSupplierContract.${method}`, 'restaurantSupplierContract', () => new RestaurantSupplierContractService(), method);
  for (const method of RESTAURANT_TASK_LAN_OPS) forward(`restaurantTask.${method}`, 'restaurantTask', () => new RestaurantTaskService(), method);
  for (const method of RESTAURANT_PRINT_FAILURE_LAN_OPS) forward(`restaurantPrintFailure.${method}`, 'restaurantPrintFailure', () => new RestaurantPrintFailureService(), method);
  for (const method of RESTAURANT_ALERTS_LAN_OPS) forward(`restaurantAlerts.${method}`, 'restaurantAlerts', () => new RestaurantAlertsService(), method);
  for (const method of RESTAURANT_PROFIT_LEAK_LAN_OPS) forward(`restaurantProfitLeak.${method}`, 'restaurantProfitLeak', () => new RestaurantProfitLeakService(), method);
  for (const method of RESTAURANT_FOOD_COST_LAN_OPS) forward(`restaurantFoodCost.${method}`, 'restaurantProfitLeak', () => new RestaurantFoodCostService(), method);
  for (const method of RESTAURANT_WORKFORCE_LAN_OPS) forward(`restaurantWorkforce.${method}`, 'restaurantWorkforce', () => new RestaurantWorkforcePlanService(), method);
  for (const method of RESTAURANT_STAFF_LAN_OPS) forward(`restaurantStaff.${method}`, 'restaurantWorkforce', () => new RestaurantStaffService(), method);
  for (const method of CASHIER_LAN_OPS) {
    // All cashier writes run their own durable transaction now.
    asyncForward(`cashier.${method}`, 'cash_shift', () => new CashierService(), method);
  }
  for (const method of CALENDAR_LAN_OPS) {
    // All calendar writes run their own durable transaction now.
    asyncForward(`financialCalendar.${method}`, 'financial_calendar', () => new FinancialCalendarEventsService(), method);
  }
  for (const method of INTERCOMPANY_LAN_OPS) {
    forward(`intercompany.${method}`, 'intercompany', () => new IntercompanyService(), method);
  }
  for (const method of ADVANCES_LOANS_LAN_OPS) {
    forward(`advancesLoans.${method}`, 'hr_advance', () => AdvancesLoansService, method);
  }
  for (const method of ATTENDANCE_LAN_OPS) {
    forward(`attendance.${method}`, 'attendance', () => AttendanceService, method);
  }
  for (const method of LEAVE_LAN_OPS) {
    asyncForward(`leave.${method}`, 'leave', () => new LeaveService(), method);
  }
  for (const method of HR_DISCIPLINE_LAN_OPS) {
    forward(`hrDiscipline.${method}`, 'hr_discipline', () => HrDisciplineService, method);
  }
  for (const method of HR_COMPLAINTS_LAN_OPS) {
    forward(`hrComplaints.${method}`, 'hr_complaint', () => HrComplaintsService, method);
  }
  for (const method of HR_INCENTIVES_LAN_OPS) {
    forward(`hrIncentives.${method}`, 'hr_incentive', () => HrIncentivesService, method);
  }
  for (const method of HR_BENEFITS_LAN_OPS) {
    forward(`hrBenefits.${method}`, 'hr_benefit', () => HrBenefitsService, method);
  }
  for (const method of HR_TRAINING_LAN_OPS) {
    forward(`hrTraining.${method}`, 'hr_training', () => TrainingService, method);
  }
  for (const method of HR_PERFORMANCE_LAN_OPS) {
    forward(`hrPerformance.${method}`, 'hr_performance', () => PerformanceService, method);
  }
  for (const method of HR_WORKFORCE_LAN_OPS) {
    forward(`hrWorkforce.${method}`, 'hr_workforce', () => WorkforcePlanningService, method);
  }
  for (const method of RECRUITMENT_LAN_OPS) {
    forward(`recruitment.${method}`, 'recruitment', () => new RecruitmentService(), method);
  }
  for (const method of HR_CLEARANCE_LAN_OPS) {
    if (method === 'createEmployeeClearance') {
      asyncForward(`hrClearance.${method}`, 'hr_clearance', () => EmployeeClearanceService, method);
    } else {
      forward(`hrClearance.${method}`, 'hr_clearance', () => EmployeeClearanceService, method);
    }
  }
  for (const method of HR_MOVEMENTS_LAN_OPS) {
    forward(`hrMovements.${method}`, 'hr_movement', () => HrMovementsService, method);
  }
  for (const method of HR_HSE_LAN_OPS) {
    forward(`hrHse.${method}`, 'hr_hse', () => HrHseService, method);
  }
  for (const method of HR_SOCIAL_INSURANCE_LAN_OPS) {
    asyncForward(`hrSocialInsurance.${method}`, 'hr_social_insurance', () => PayrollSocialInsuranceService, method);
  }
  for (const method of HR_REPORTS_LAN_OPS) {
    forward(`hrReports.${method}`, 'hr_report', () => HrReportsService, method);
  }
  for (const method of CONTRACT_LAN_OPS) {
    forward(`hrContracts.${method}`, 'hr_contract', () => new ContractService(), method);
  }
  for (const method of EMPLOYEE_DOCUMENT_LAN_OPS) {
    forward(`hrDocuments.${method}`, 'hr_document', () => new EmployeeDocumentService(), method);
  }
  for (const method of SHIFT_LAN_OPS) {
    forward(`hrShifts.${method}`, 'hr_shift', () => new ShiftManagementFacade(), method);
  }
  for (const method of NOTIFICATION_LAN_OPS) forward(`notifications.${method}`, 'notification', () => new NotificationService(), method);
  for (const method of PROJECT_LAN_OPS) forward(`projects.${method}`, 'project', () => new ProjectService(), method);
  for (const method of PROJECT_EXECUTION_LAN_OPS) asyncForward(`projectExecution.${method}`, 'project_execution', () => new ProjectExecutionService(), method);
  for (const method of PROJECT_ESTIMATE_LAN_OPS) forward(`projectEstimates.${method}`, 'project_estimate', () => new ApartmentEstimateService(), method);
  for (const method of PROJECT_BOQ_LAN_OPS) forward(`projectBoq.${method}`, 'project_boq', () => new ProjectBoqService(), method);
  for (const method of PROJECT_SITE_LAN_OPS) forward(`projectSite.${method}`, 'project_site', () => new SiteManagementService(), method);
  for (const method of HR_RECORD_LAN_OPS) forward(`hrRecords.${method}`, 'hr_record', () => HrRecordStoreService, method);
  for (const method of HR_ORGANIZATION_LAN_OPS) {
    forward(`hrOrganization.${method}`, 'hr_organization', () => new EmployeeOrganizationService(), method);
  }
  for (const method of HR_DEVICES_LAN_OPS) {
    forward(`hrDevices.${method}`, 'hr_device', () => AttendanceDeviceService, method);
  }
  for (const method of EMPLOYEE_LAN_OPS) {
    forward(`employees.${method}`, 'employee', () => EmployeeService, method);
  }
  for (const method of INSTALLMENT_LAN_OPS) {
    asyncForward(`installments.${method}`, 'installment', () => new InstallmentService(), method);
  }
  for (const method of FINANCE_EXTRAS_LAN_OPS) {
    if ((FINANCE_EXTRAS_ASYNC_OPS as readonly string[]).includes(method)) {
      asyncForward(`financeExtras.${method}`, 'finance_extras', () => new FinanceExtrasService(), method);
    } else {
      forward(`financeExtras.${method}`, 'finance_extras', () => new FinanceExtrasService(), method);
    }
  }
  for (const method of FINANCE_ENTERPRISE_LAN_OPS) {
    if ((FINANCE_ENTERPRISE_ASYNC_OPS as readonly string[]).includes(method)) {
      asyncForward(`financeEnterprise.${method}`, 'cheque', () => new FinanceEnterpriseService(), method);
    } else {
      forward(`financeEnterprise.${method}`, 'cheque', () => new FinanceEnterpriseService(), method);
    }
  }
  for (const method of FORECAST_LAN_OPS) {
    forward(`manufacturingForecast.${method}`, 'manufacturing', () => new DemandForecastService(), method);
  }
  for (const method of WORK_INSTRUCTION_LAN_OPS) {
    forward(`manufacturingInstructions.${method}`, 'manufacturing', () => new WorkInstructionService(), method);
  }

  asyncMutation<{ invoiceId: string; reason: string }, unknown>('sales.voidInvoice', 'sales_invoice', async (a) =>
    sales.voidInvoice(a.invoiceId, a.reason));
}

/**
 * Whole-database snapshot for client replicas. Clients keep a local read copy
 * (fast, synchronous reads for every existing screen) and send all WRITES to
 * the Host; after each change they pull a fresh snapshot.
 */
let snapshotPayloadCache: { seq: number; base64: string; size: number } | null = null;

export function registerSnapshotOperation(): void {
  registerLanOperation('db.snapshot', async () => {
    // Fast path: database unchanged since the last build (statement seq is
    // monotonic and never repeats) — serve the cached encoding without
    // touching any thread's export machinery.
    const seqNow = getHostStatementSeq();
    if (snapshotPayloadCache && snapshotPayloadCache.seq === seqNow) {
      return {
        base64: snapshotPayloadCache.base64,
        size: snapshotPayloadCache.size,
        at: new Date().toISOString(),
        seq: seqNow,
      };
    }
    // Slow path: build the sanitized replica in the database Worker so the
    // Host cashier UI never freezes on a multi-megabyte export; fall back to
    // the main thread if the worker is unavailable or fails.
    let bytes: Uint8Array;
    let seq: number;
    try {
      ({ bytes, seq } = await exportReplicaSnapshotAsync());
    } catch (error) {
      console.warn('[lan-host] Worker replica export failed; falling back to main thread:', error);
      bytes = DatabaseManager.getInstance().exportReplicaSnapshot();
      seq = getHostStatementSeq();
    }
    // `seq` is the replication join point: the client marks every statement
    // up to it as already included in this snapshot.
    if (!snapshotPayloadCache || snapshotPayloadCache.seq !== seq || snapshotPayloadCache.size !== bytes.length) {
      snapshotPayloadCache = { seq, base64: bytesToBase64(bytes), size: bytes.length };
    }
    return {
      base64: snapshotPayloadCache.base64,
      size: bytes.length,
      at: new Date().toISOString(),
      seq,
    };
  });
}

/**
 * Lightweight read operations for live screens (KDS, floor map) on LAN
 * clients. Unlike mutations these never write: no idempotency record, no
 * transaction, no change broadcast — just the few kilobytes the screen needs,
 * executed as the cashier so branch scope and permissions still apply. A
 * client without a Host session cannot use them and falls back to its local
 * replica.
 */
export function registerRestaurantReadOperations(): void {
  const getKdsSnapshot = () => {
    const menuSvc = new RestaurantMenuService();
    const allItems = menuSvc.getMenuItems({ includeHidden: true });
    const prepByMenuItem = Object.fromEntries(
      allItems
        .filter((m) => m.prepMinutes && m.prepMinutes > 0)
        .map((m) => [m.id, m.prepMinutes as number]),
    );
    const allergensByMenuItem = Object.fromEntries(
      allItems
        .filter((m) => (m.allergens?.trim().length ?? 0) > 0)
        .map((m) => [m.id, m.allergens as string]),
    );
    return {
      orders: new RestaurantService().getOpenOrders(),
      stations: menuSvc.getStations().filter((s) => s.isActive),
      prepByMenuItem,
      allergensByMenuItem,
    };
  };
  query('restaurantRead.getOpenOrders', () => new RestaurantService().getOpenOrders());
  query('restaurant.getOpenOrders', () => new RestaurantService().getOpenOrders());
  // One grouped trip for the KDS (orders + active stations + prep times).
  query('restaurantRead.getKitchenState', getKdsSnapshot);
  query('restaurant.getKdsSnapshot', getKdsSnapshot);
  query<{ date?: string }, {
    tables: ReturnType<RestaurantService['getTables']>;
    sections: ReturnType<RestaurantService['getSections']>;
    orders: ReturnType<RestaurantService['getOpenOrders']>;
    reservations: ReturnType<RestaurantService['getReservations']>;
    stats: ReturnType<RestaurantService['getFloorTodayStats']>;
  }>('restaurantRead.getFloorState', (args) => {
    const svc = new RestaurantService();
    const date = typeof args?.date === 'string' && args.date ? args.date : localDateString();
    return {
      tables: svc.getTables().filter((t) => t.isActive),
      sections: svc.getSections().filter((s) => s.isActive),
      orders: svc.getOpenOrders(),
      reservations: svc.getReservations(date).filter((r) => r.tableId && (r.status === 'PENDING' || r.status === 'CONFIRMED')),
      stats: svc.getFloorTodayStats(date),
    };
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}
