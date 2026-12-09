import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listLanOperations } from '../src/services/domains/lan/LanHostBridge.ts';
import { registerSalesLanOperations } from '../src/services/domains/lan/lanOperations.ts';
import { RESTAURANT_LAN_OPS } from '../src/services/domains/restaurant/restaurantLanOps.ts';
import { EMPLOYEE_LAN_OPS, LEAVE_LAN_OPS, ATTENDANCE_LAN_OPS, ADVANCES_LOANS_LAN_OPS, HR_DISCIPLINE_LAN_OPS, HR_COMPLAINTS_LAN_OPS, HR_INCENTIVES_LAN_OPS, HR_BENEFITS_LAN_OPS, HR_TRAINING_LAN_OPS, HR_PERFORMANCE_LAN_OPS, HR_WORKFORCE_LAN_OPS, RECRUITMENT_LAN_OPS, CONTRACT_LAN_OPS, EMPLOYEE_DOCUMENT_LAN_OPS, HR_CLEARANCE_LAN_OPS, HR_MOVEMENTS_LAN_OPS, HR_HSE_LAN_OPS, HR_SOCIAL_INSURANCE_LAN_OPS, HR_REPORTS_LAN_OPS, SHIFT_LAN_OPS, HR_DEVICES_LAN_OPS, HR_ORGANIZATION_LAN_OPS, HR_RECORD_LAN_OPS } from '../src/services/domains/hr/hrLanOps.ts';
import { CALENDAR_LAN_OPS, INTERCOMPANY_LAN_OPS, FINANCE_ENTERPRISE_LAN_OPS, INSTALLMENT_LAN_OPS, FINANCE_EXTRAS_LAN_OPS, CASHIER_LAN_OPS, CHEQUE_EXTRAS_LAN_OPS, CHEQUE_ENTERPRISE_LAN_OPS } from '../src/services/domains/finance/financeLanOps.ts';
import { MANUFACTURING_LAN_OPS, FORECAST_LAN_OPS, WORK_INSTRUCTION_LAN_OPS } from '../src/services/domains/manufacturing/manufacturingLanOps.ts';
import { PROJECT_LAN_OPS, PROJECT_EXECUTION_LAN_OPS, PROJECT_ESTIMATE_LAN_OPS, PROJECT_BOQ_LAN_OPS, PROJECT_SITE_LAN_OPS } from '../src/services/domains/projects/projectsLanOps.ts';
import { NOTIFICATION_LAN_OPS } from '../src/services/domains/notifications/notificationLanOps.ts';
import { CMMS_LAN_OPS } from '../src/services/domains/operations/cmmsLanOps.ts';
import { QMS_LAN_OPS, QMS_LAB_LAN_OPS, QMS_AUDIT_LAN_OPS, QUALITY_HUB_LAN_OPS } from '../src/services/domains/operations/qmsLanOps.ts';
import * as FAC from '../src/services/domains/operations/facilityLanOps.ts';
import * as OPS from '../src/services/domains/operations/operationsLanOps.ts';
import * as RMENU from '../src/services/domains/restaurant/restaurantMenuLanOps.ts';
import * as RRW from '../src/services/domains/restaurant/restaurantRecipeWasteLanOps.ts';
import * as RCRM from '../src/services/domains/restaurant/restaurantCrmLanOps.ts';
import { RESTAURANT_DELIVERY_LAN_OPS } from '../src/services/domains/restaurant/restaurantDeliveryLanOps.ts';
import * as ROPS from '../src/services/domains/restaurant/restaurantOpsLanOps.ts';
import { extractSettingsWriteKey } from '../src/database/repositories/databaseManager/constants.ts';
import { assertReplicaWriteAllowed, getDatabaseManagerState } from '../src/database/repositories/databaseManager/constants.ts';

test('replica guard blocks local writes to Host-owned tables only when enabled', () => {
  const state = getDatabaseManagerState();
  const writes = [
    'INSERT INTO sales_invoices (id) VALUES (1)',
    'insert or ignore into sequence_counters (name, value) values (?, 0)',
    '  UPDATE warehouse_stock SET quantity_m2 = 1',
    'DELETE FROM journal_entries WHERE id = 1',
    'UPDATE "customers" SET name = ?',
    'REPLACE INTO products (id) VALUES (1)',
    'INSERT INTO restaurant_orders (id) VALUES (1)',
    'UPDATE restaurant_order_items SET quantity = 2',
    'DELETE FROM restaurant_order_items WHERE id = 1',
    'INSERT INTO restaurant_order_item_modifiers (id) VALUES (1)',
    'UPDATE restaurant_tables SET waiter_name = ?',
    'INSERT INTO restaurant_reservations (id) VALUES (1)',
    'UPDATE restaurant_waitlist SET status = 1',
    'DELETE FROM restaurant_sections WHERE id = 1',
  ];
  state.replicaGuard = false;
  for (const sql of writes) assert.doesNotThrow(() => assertReplicaWriteAllowed(sql));

  state.replicaGuard = true;
  try {
    for (const sql of writes) assert.throws(() => assertReplicaWriteAllowed(sql), /الجهاز الفرعي/, sql);
    const allowed = [
      'SELECT * FROM sales_invoices',
      'INSERT INTO login_history (id) VALUES (1)',
      'INSERT INTO customers_extra_notes (id) VALUES (1)', // prefix of a protected name, different table
      'UPDATE user_preferences SET v = 1',
    ];
    for (const sql of allowed) assert.doesNotThrow(() => assertReplicaWriteAllowed(sql), sql);
  } finally {
    state.replicaGuard = false;
  }
});

test('every restaurant order-cycle write the POS routes is served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const method of RESTAURANT_LAN_OPS) assert.ok(ops.has(`restaurant.${method}`), `restaurant.${method} not registered on the Host`);
  assert.ok(ops.has('restaurant.billOrder'));
  assert.ok(ops.has('restaurant.ensureDeliveryOrder'));
  for (const m of ['saveSection', 'saveTable', 'saveReservation', 'addToWaitlist', 'updateWaitlistStatus']) assert.ok(ops.has(`restaurant.${m}`), m);
});

test('every manufacturing, forecast and work-instruction write is served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of MANUFACTURING_LAN_OPS) assert.ok(ops.has(`manufacturing.${m}`), `manufacturing.${m}`);
  for (const m of FORECAST_LAN_OPS) assert.ok(ops.has(`manufacturingForecast.${m}`), `manufacturingForecast.${m}`);
  for (const m of WORK_INSTRUCTION_LAN_OPS) assert.ok(ops.has(`manufacturingInstructions.${m}`), `manufacturingInstructions.${m}`);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO production_orders (id) VALUES (1)', 'UPDATE demand_forecasts SET status = 1', 'DELETE FROM work_instructions']) {
      assert.throws(() => assertReplicaWriteAllowed(sql));
    }
  } finally { state.replicaGuard = previous; }
});

test('unrouted HR, finance and project tables fail loudly on a replica but audit logs stay writable', () => {
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['UPDATE employees SET name = ?', 'INSERT INTO payroll_runs (id) VALUES (1)', 'INSERT INTO cheques (id) VALUES (1)', 'UPDATE projects SET name = ?']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
    assert.doesNotThrow(() => assertReplicaWriteAllowed('INSERT INTO audit_logs (id) VALUES (1)'));
  } finally { state.replicaGuard = previous; }
});

test('every cheque write the Cheques page routes is served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of CHEQUE_EXTRAS_LAN_OPS) assert.ok(ops.has(`financeExtras.${m}`), m);
  for (const m of CHEQUE_ENTERPRISE_LAN_OPS) assert.ok(ops.has(`financeEnterprise.${m}`), m);
});

test('every cashier shift/expense write the screens route is served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of CASHIER_LAN_OPS) assert.ok(ops.has(`cashier.${m}`), m);
});

test('installment and fixed-asset writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of INSTALLMENT_LAN_OPS) assert.ok(ops.has(`installments.${m}`), m);
  for (const m of FINANCE_EXTRAS_LAN_OPS) assert.ok(ops.has(`financeExtras.${m}`), m);
});

test('ledger, banking and fiscal-close writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of FINANCE_ENTERPRISE_LAN_OPS) assert.ok(ops.has(`financeEnterprise.${m}`), m);
  for (const m of ['createAccount', 'createJournalEntry', 'reverseJournalEntry']) assert.ok(ops.has(`financeExtras.${m}`), m);
});

test('calendar and intercompany writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of CALENDAR_LAN_OPS) assert.ok(ops.has(`financialCalendar.${m}`), m);
  for (const m of INTERCOMPANY_LAN_OPS) assert.ok(ops.has(`intercompany.${m}`), m);
});

test('employee master-data and payroll writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of EMPLOYEE_LAN_OPS) assert.ok(ops.has(`employees.${m}`), m);
});

test('leave and attendance writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of LEAVE_LAN_OPS) assert.ok(ops.has(`leave.${m}`), m);
  for (const m of ATTENDANCE_LAN_OPS) assert.ok(ops.has(`attendance.${m}`), m);
});

test('advance and loan writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of ADVANCES_LOANS_LAN_OPS) assert.ok(ops.has(`advancesLoans.${m}`), m);
});

test('discipline, complaints, incentives and benefits writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const [prefix, list] of [['hrDiscipline', HR_DISCIPLINE_LAN_OPS], ['hrComplaints', HR_COMPLAINTS_LAN_OPS], ['hrIncentives', HR_INCENTIVES_LAN_OPS], ['hrBenefits', HR_BENEFITS_LAN_OPS]] as const) {
    for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  }
});

test('purchase returns, product activation and customer payment deletion are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const name of ['purchaseReturns.createReturn', 'products.setProductActive', 'customers.deletePayment']) {
    assert.ok(ops.has(name), name);
  }
});

test('purchasing, stock-ledger, order and pricing tables fail loudly on a replica', () => {
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of [
      'INSERT INTO purchase_orders (id) VALUES (1)',
      'UPDATE purchase_invoices SET paid_amount = 1',
      'INSERT INTO inventory_transactions (id) VALUES (1)',
      'DELETE FROM stock_transfers WHERE id = 1',
      'INSERT OR REPLACE INTO orders (id) VALUES (1)',
      'UPDATE price_lists SET name = 1',
      'INSERT INTO suppliers (id) VALUES (1)',
      'INSERT INTO operational_field_values (id) VALUES (1)',
    ]) assert.throws(() => assertReplicaWriteAllowed(sql), undefined, sql);
    // Audit logs stay writable; system_settings is key-aware (see its own test below).
    assert.doesNotThrow(() => assertReplicaWriteAllowed("INSERT INTO audit_logs (id) VALUES (1)"));
    assert.throws(() => assertReplicaWriteAllowed("UPDATE system_settings SET value = 1"));
  } finally {
    state.replicaGuard = previous;
  }
});

test('training, performance, workforce and recruitment writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const [prefix, list] of [['hrTraining', HR_TRAINING_LAN_OPS], ['hrPerformance', HR_PERFORMANCE_LAN_OPS], ['hrWorkforce', HR_WORKFORCE_LAN_OPS], ['recruitment', RECRUITMENT_LAN_OPS]] as const) {
    for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  }
});

test('contracts, documents, exit, movements, HSE, insurance and report-schedule writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const [prefix, list] of [['hrContracts', CONTRACT_LAN_OPS], ['hrDocuments', EMPLOYEE_DOCUMENT_LAN_OPS], ['hrClearance', HR_CLEARANCE_LAN_OPS], ['hrMovements', HR_MOVEMENTS_LAN_OPS], ['hrHse', HR_HSE_LAN_OPS], ['hrSocialInsurance', HR_SOCIAL_INSURANCE_LAN_OPS], ['hrReports', HR_REPORTS_LAN_OPS]] as const) {
    for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  }
});

test('every CMMS write is served by the Host and its tables are guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of CMMS_LAN_OPS) assert.ok(ops.has(`cmms.${m}`), m);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO cmms_work_orders (id) VALUES (1)', 'UPDATE cmms_spare_parts SET stock_qty = 1', 'DELETE FROM cmms_wo_tasks']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('every quality (QMS) write is served by the Host and its tables are guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const [prefix, list] of [['qms', QMS_LAN_OPS], ['qmsLab', QMS_LAB_LAN_OPS], ['qmsAudit', QMS_AUDIT_LAN_OPS], ['qualityHub', QUALITY_HUB_LAN_OPS]] as const) {
    for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  }
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO qms_nonconformances (id) VALUES (1)', 'UPDATE qms_lab_samples SET status = 1', 'DELETE FROM quality_capas', 'INSERT INTO qms_batch_holds (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('shift management and attendance-device writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of SHIFT_LAN_OPS) assert.ok(ops.has(`hrShifts.${m}`), m);
  for (const m of HR_DEVICES_LAN_OPS) assert.ok(ops.has(`hrDevices.${m}`), m);
});

test('HR organization writes are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of HR_ORGANIZATION_LAN_OPS) assert.ok(ops.has(`hrOrganization.${m}`), m);
});

test('every facility-management write is served by the Host and its tables are guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  const groups: Array<[string, readonly string[]]> = [
    ['facility', FAC.FACILITY_MGMT_LAN_OPS], ['facilityCleaning', FAC.FACILITY_CLEANING_LAN_OPS],
    ['facilityPredictive', FAC.FACILITY_PREDICTIVE_LAN_OPS], ['facilitySafety', FAC.FACILITY_SAFETY_LAN_OPS],
    ['facilityUtility', FAC.FACILITY_UTILITY_LAN_OPS], ['facilitySla', FAC.FACILITY_SLA_LAN_OPS],
  ];
  for (const [prefix, list] of groups) for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO facility_work_orders (id) VALUES (1)', 'UPDATE facility_assets SET status = 1', 'DELETE FROM facility_ppe_inventory', 'INSERT INTO facility_utility_bills (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('shift, logistics, delivery/fleet and maintenance-hub writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  const groups: Array<[string, readonly string[]]> = [
    ['operationsShift', OPS.OPERATIONS_SHIFT_LAN_OPS], ['logistics', OPS.LOGISTICS_LAN_OPS],
    ['operationsCore', OPS.OPERATIONS_CORE_LAN_OPS], ['maintenanceHub', OPS.MAINTENANCE_HUB_LAN_OPS],
  ];
  for (const [prefix, list] of groups) for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO operation_shifts (id) VALUES (1)', 'UPDATE deliveries SET status = 1', 'DELETE FROM vehicles', 'INSERT INTO logistics_shipments (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('restaurant menu configuration writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of RMENU.RESTAURANT_MENU_LAN_OPS) assert.ok(ops.has(`restaurantMenu.${m}`), m);
  for (const m of RMENU.RESTAURANT_PRODUCT_BUILDER_LAN_OPS) assert.ok(ops.has(`restaurantProductBuilder.${m}`), m);
  for (const m of RMENU.MENU_ENGINEERING_LAN_OPS) assert.ok(ops.has(`menuEngineering.${m}`), m);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO restaurant_menu_items (id) VALUES (1)', 'UPDATE restaurant_modifiers SET name = 1', 'DELETE FROM restaurant_price_list_items', 'INSERT INTO restaurant_kitchen_stations (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('every project-module write is served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of PROJECT_LAN_OPS) assert.ok(ops.has(`projects.${m}`), m);
  for (const m of PROJECT_EXECUTION_LAN_OPS) assert.ok(ops.has(`projectExecution.${m}`), m);
  for (const m of PROJECT_ESTIMATE_LAN_OPS) assert.ok(ops.has(`projectEstimates.${m}`), m);
  for (const m of PROJECT_BOQ_LAN_OPS) assert.ok(ops.has(`projectBoq.${m}`), m);
  for (const m of PROJECT_SITE_LAN_OPS) assert.ok(ops.has(`projectSite.${m}`), m);
});

test('notification user actions are served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of NOTIFICATION_LAN_OPS) assert.ok(ops.has(`notifications.${m}`), m);
});

test('restaurant recipe and waste writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of RRW.RESTAURANT_RECIPE_LAN_OPS) assert.ok(ops.has(`restaurantRecipes.${m}`), m);
  for (const m of RRW.RESTAURANT_WASTE_LAN_OPS) assert.ok(ops.has(`restaurantWaste.${m}`), m);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO restaurant_recipes (id) VALUES (1)', 'UPDATE restaurant_waste_records SET status = 1', 'DELETE FROM restaurant_recipe_items', 'INSERT INTO restaurant_recipe_consumptions (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('HR document-store writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of HR_RECORD_LAN_OPS) assert.ok(ops.has(`hrRecords.${m}`), m);
  getDatabaseManagerState().replicaGuard = true;
  try {
    assert.throws(() => assertReplicaWriteAllowed("INSERT INTO hr_record_store (kind, id, payload) VALUES (?, ?, ?)"));
  } finally {
    getDatabaseManagerState().replicaGuard = false;
  }
});

test('restaurant customer, loyalty, coupon and feedback writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of RCRM.RESTAURANT_CRM_LAN_OPS) assert.ok(ops.has(`restaurantCrm.${m}`), m);
  for (const m of RCRM.RESTAURANT_ENGAGEMENT_LAN_OPS) assert.ok(ops.has(`restaurantEngagement.${m}`), m);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO restaurant_loyalty_accounts (id) VALUES (1)', 'UPDATE restaurant_coupons SET is_active = 0', 'DELETE FROM restaurant_feedback', 'INSERT INTO restaurant_customer_contacts (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('restaurant delivery, driver and external-platform writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const m of RESTAURANT_DELIVERY_LAN_OPS) assert.ok(ops.has(`restaurantDelivery.${m}`), m);
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO restaurant_delivery_orders (id) VALUES (1)', 'UPDATE restaurant_drivers SET is_active = 0', 'DELETE FROM restaurant_delivery_zones', 'INSERT INTO restaurant_external_sync_log (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('restaurant supplier-contract, task and profit-leak writes are served by the Host and guarded on replicas', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const [prefix, list] of [['restaurantSupplierContract', ROPS.RESTAURANT_SUPPLIER_CONTRACT_LAN_OPS], ['restaurantTask', ROPS.RESTAURANT_TASK_LAN_OPS], ['restaurantProfitLeak', ROPS.RESTAURANT_PROFIT_LEAK_LAN_OPS]] as const) {
    for (const m of list) assert.ok(ops.has(`${prefix}.${m}`), `${prefix}.${m}`);
  }
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const sql of ['INSERT INTO restaurant_supplier_contracts (id) VALUES (1)', 'UPDATE restaurant_tasks SET status = 1', 'DELETE FROM restaurant_profit_leak_alerts', 'INSERT INTO restaurant_task_evidence (id) VALUES (1)']) {
      assert.throws(() => assertReplicaWriteAllowed(sql), sql);
    }
  } finally { state.replicaGuard = previous; }
});

test('system_settings writes on a replica: only device-local keys and bootstrap markers are allowed', () => {
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    const ins = 'INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)';
    for (const key of ['device.thermalPrinterName', 'local.x', 'rbac.seeded.ADMIN', 'setup_completed', 'setup_draft']) {
      assert.doesNotThrow(() => assertReplicaWriteAllowed(ins, [key, 'v']), key);
    }
    for (const key of ['showroomName', 'costingMethod', 'enabledModules', 'restaurant.tax_pct', 'devicex.looks-local']) {
      assert.throws(() => assertReplicaWriteAllowed(ins, [key, 'v']), /الجهاز الرئيسي/, key);
    }
    // Literal keys, UPDATE/DELETE forms, upsert form.
    assert.throws(() => assertReplicaWriteAllowed("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('lastBackupOffsite', ?)", ['x']));
    assert.doesNotThrow(() => assertReplicaWriteAllowed("INSERT OR REPLACE INTO system_settings (key, value) VALUES ('device.lastBackupOffsite', ?)", ['x']));
    assert.throws(() => assertReplicaWriteAllowed("UPDATE system_settings SET value = ? WHERE key='costingMethod'", ['FIFO']));
    assert.throws(() => assertReplicaWriteAllowed('DELETE FROM system_settings WHERE key = ?', ['showroomName']));
    assert.doesNotThrow(() => assertReplicaWriteAllowed('DELETE FROM system_settings WHERE key = ?', ['setup_draft']));
    assert.throws(() => assertReplicaWriteAllowed('INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', ['taxNumber', '1']));
    // Statements whose key cannot be determined fail loudly rather than slipping through.
    assert.throws(() => assertReplicaWriteAllowed('DELETE FROM system_settings'));
    // Reads and an unrelated table with a similar name are untouched.
    assert.doesNotThrow(() => assertReplicaWriteAllowed('SELECT * FROM system_settings WHERE key = ?', ['showroomName']));
    assert.doesNotThrow(() => assertReplicaWriteAllowed('INSERT INTO system_settings_backup (key) VALUES (?)', ['x']));
  } finally { state.replicaGuard = previous; }
  // Guard off (Host / standalone): everything is allowed.
  assert.doesNotThrow(() => assertReplicaWriteAllowed('INSERT INTO system_settings (key, value) VALUES (?, ?)', ['showroomName', 'x']));
  assert.equal(extractSettingsWriteKey("UPDATE system_settings SET value = ?, updated_at = CURRENT_TIMESTAMP WHERE key='costingMethod'", ['FIFO']), 'costingMethod');
  assert.equal(extractSettingsWriteKey('UPDATE system_settings SET value = ? WHERE key = ?', ['v', 'k1']), 'k1');
});
