import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROUTED_DOMAINS } from '../src/services/domains/lan/routedDomains.ts';
import { registerSalesLanOperations } from '../src/services/domains/lan/lanOperations.ts';
import { listLanOperations } from '../src/services/domains/lan/LanHostBridge.ts';
import { assertReplicaWriteAllowed, getDatabaseManagerState } from '../src/database/repositories/databaseManager/constants.ts';

/** Tables each routed domain writes; a replica must reject direct writes to them. */
/** Manufacturing tables are served by manufacturingLanOps (checked separately below). */
const CONFIG_TABLES = ['sites', 'branch_warehouses', 'sod_rules', 'report_designs', 'report_runs', 'analytics_snapshots', 'data_import_batches', 'data_import_batch_records', 'dynamic_entity_types', 'dynamic_records', 'dynamic_import_batches', 'attributes', 'attribute_options', 'operational_field_definitions', 'operational_field_options', 'operational_field_values', 'product_grade_options', 'product_tone_options', 'roles', 'role_permissions', 'user_permissions', 'permission_amount_limits', 'permission_conditions', 'user_warehouse_grants', 'users_departments', 'users_branches', 'activity_configuration_versions', 'app_config_entries', 'app_config_rules', 'app_config_scope_entries', 'app_config_scope_versions', 'app_config_versions', 'module_activation_log', 'module_settings'];
const HR_TABLES = ['hr_advance_installments', 'hr_advances', 'hr_bonuses', 'hr_clearance_checklist_items', 'hr_complaint_responses', 'hr_complaints_v2', 'hr_employee_clearances', 'hr_exit_interviews', 'hr_incentive_calculations', 'hr_incentive_programs', 'hr_investigations', 'hr_job_movements', 'hr_medical_fitness', 'hr_overtime_requests', 'hr_ppe_records', 'hr_report_presets', 'hr_report_schedules', 'hr_staff_loan_installments', 'hr_staff_loans', 'hr_work_incidents'];
const MANUFACTURING_TABLES = ['hse_incidents', 'hse_inspections', 'hse_permits', 'hse_trainings', 'manufacturing_defect_codes', 'manufacturing_downtime', 'manufacturing_quality_check_defects', 'material_issue_lots', 'production_operation_labor', 'production_qc_holds', 'machine_live_states', 'machine_telemetry_events', 'bills_of_materials'];
const DOMAIN_TABLES: Record<string, string[]> = {
  crm: ['leads', 'crm_activities'],
  customerRelations: ['customer_contacts', 'customer_complaints'],
  partners: ['business_partners', 'partner_account_transactions', 'partner_capital_history', 'partner_ownership_history', 'partner_ownership_policies', 'partner_profit_share_history'],
  suppliers: ['supplier_documents', 'supplier_items'],
  intercompanySupply: ['intercompany_request_items', 'intercompany_requests'],
  warehouseOps: ['inventory_cycle_count_plans', 'warehouse_putaway_rules'],
  packaging: ['label_prints', 'label_templates', 'load_units'],
  materialIssue: ['material_issue_items', 'material_issues'],
  picking: ['pick_list_lines', 'pick_lists', 'pick_waves'],
  productSerial: ['product_serials'],
  expiry: ['product_expiry_lots'],
  inventoryExtras: ['inventory_reconciliation_logs', 'product_warehouse_planning'],
  pricing: ['promotion_branches', 'promotion_customers', 'promotion_usage', 'quotation_service_items'],
  warrantyClaims: ['customer_warranty_claim_events', 'customer_warranty_claims', 'warranty_claim_executions'],
  electronicInvoices: ['electronic_invoices'],
  returnReconciliation: ['sales_return_reconciliation_reviews', 'sales_return_reconciliations'],
  salesReconciliation: ['sales_financial_reconciliations'],
  availability: ['sales_availability_checks'],
  productionClose: ['production_order_closures'],
  approvals: ['approval_decisions', 'approval_requests'],
  approvalChain: ['approval_chain_steps', 'approval_chain_templates'],
  approvalPolicy: ['approval_policies'],
  documentComments: ['document_comments'],
  documents: ['enterprise_document_events', 'enterprise_document_versions', 'enterprise_contracts', 'enterprise_documents'],
  commercialContracts: ['commercial_contracts'],
  education: ['edu_attendance', 'edu_class_schedules', 'edu_classes', 'edu_enrollments', 'edu_fee_installments'],
  hospitality: ['hotel_folio_entries', 'hotel_housekeeping_tasks', 'hotel_reservations', 'hotel_room_types', 'hotel_rooms'],
  workshop: ['workshop_customer_approvals', 'workshop_inspection_items', 'workshop_work_order_parts', 'workshop_work_orders'],
  ceramics: ['ceramic_area_quotes', 'ceramic_commissions', 'ceramic_service_orders'],
  timeBilling: ['time_billing_batch_items', 'time_billing_batches', 'time_entries'],
  showroomDisplay: ['showroom_display_units', 'showroom_zones'],
};

test('every routed-domain method is served by the Host', () => {
  registerSalesLanOperations();
  const ops = new Set(listLanOperations());
  for (const d of ROUTED_DOMAINS) for (const m of d.ops) assert.ok(ops.has(`${d.prefix}.${m}`), `${d.prefix}.${m}`);
});

test('replica rejects direct writes to routed-domain tables', () => {
  const state = getDatabaseManagerState();
  const previous = state.replicaGuard;
  state.replicaGuard = true;
  try {
    for (const tables of [...Object.values(DOMAIN_TABLES), MANUFACTURING_TABLES, HR_TABLES, CONFIG_TABLES]) {
      for (const t of tables) {
        assert.throws(() => assertReplicaWriteAllowed(`INSERT INTO ${t} (id) VALUES (1)`), t);
        assert.throws(() => assertReplicaWriteAllowed(`UPDATE ${t} SET x = 1`), t);
        assert.throws(() => assertReplicaWriteAllowed(`DELETE FROM ${t}`), t);
        assert.doesNotThrow(() => assertReplicaWriteAllowed(`SELECT * FROM ${t}`), t);
      }
    }
  } finally { state.replicaGuard = previous; }
});

test('async routed ops are exactly the network/secret ones', () => {
  const asyncOps = ROUTED_DOMAINS.flatMap((d) => (d.asyncOps ?? []).map((m) => `${d.prefix}.${m}`)).sort();
  assert.deepEqual(asyncOps, ['electronicInvoices.cancelElectronicInvoice', 'electronicInvoices.submitElectronicInvoice', 'electronicInvoices.syncElectronicInvoice']);
});

test('raw data-admin tools are Host-only on a replica', async () => {
  const { DataAdminService, REPLICA_RAW_ADMIN_MESSAGE } = await import('../src/services/domains/admin/DataAdminService.ts');
  const { DatabaseManager } = await import('../src/database/repositories/databaseManager.ts');
  const service = new DataAdminService();
  DatabaseManager.setReplicaGuard(true);
  try {
    assert.throws(() => service.vacuum(), new RegExp(REPLICA_RAW_ADMIN_MESSAGE.slice(0, 20)));
    await assert.rejects(async () => service.importData([]), /الخام/);
    await assert.rejects(async () => service.deleteTableData(['customers'], 'x'), /الخام/);
    await assert.rejects(async () => service.deleteRows('customers', [], 'x'), /الخام/);
  } finally {
    DatabaseManager.setReplicaGuard(false);
  }
});

test('audit entries on a replica are forwarded instead of written locally', async () => {
  const { writeAuditLog, setAuditForwarder } = await import('../src/services/domains/security/auditWriter.ts');
  const { DatabaseManager } = await import('../src/database/repositories/databaseManager.ts');
  const db = DatabaseManager.getInstance();
  await db.initialize();
  const count = () => Number((db.query<{ c: number }>('SELECT COUNT(*) AS c FROM audit_logs')[0] as { c: number }).c);
  const sent: string[] = [];
  const before = count();
  setAuditForwarder((entry) => { sent.push(entry.action); return true; });
  try {
    writeAuditLog({ action: 'FORWARDED_TEST', module: 'TEST' });
    assert.deepEqual(sent, ['FORWARDED_TEST']);
    assert.equal(count(), before);
  } finally {
    setAuditForwarder(null);
  }
  writeAuditLog({ action: 'LOCAL_TEST', module: 'TEST' });
  assert.equal(count(), before + 1);
});

test('audit.append is registered on the Host', () => {
  registerSalesLanOperations();
  assert.ok(listLanOperations().includes('audit.append'));
});
