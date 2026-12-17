import type { DatabaseManager } from '../databaseManager';

export const DB_STORAGE_KEY = 'ceramics_erp_sqlite_db';
export const LEGACY_X86_BUILD = typeof __CERAMISYS_LEGACY_BUILD__ !== 'undefined'
  && __CERAMISYS_LEGACY_BUILD__;
export type DatabaseFileApi = NonNullable<NonNullable<Window['ceramisys']>['db']>;
export type IdleCallbackHost = typeof globalThis & {
  requestIdleCallback?: (
    callback: (deadline: { didTimeout: boolean; timeRemaining: () => number }) => void,
    options?: { timeout: number },
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};
export type DatabaseManagerState = {
  instance: DatabaseManager | null;
  numberFormatter: ((prefix: string, seq: number, date: Date) => string) | null;
  /** Short per-device code woven into document numbers (empty on the host). */
  deviceCode: string;
  /** True on LAN client replicas: blocks local writes to authoritative business tables. */
  replicaGuard: boolean;
};
export const DATABASE_MANAGER_STATE_KEY = '__ceramisysDatabaseManagerState__';

export function getDatabaseManagerState(): DatabaseManagerState {
  const runtime = globalThis as typeof globalThis & {
    __ceramisysDatabaseManagerState__?: DatabaseManagerState;
  };
  if (!runtime[DATABASE_MANAGER_STATE_KEY]) {
    runtime[DATABASE_MANAGER_STATE_KEY] = { instance: null, numberFormatter: null, deviceCode: '', replicaGuard: false };
  }
  return runtime[DATABASE_MANAGER_STATE_KEY]!;
}

/**
 * Tables owned by the Host. A client replica must never write them locally:
 * the write would be wiped by the next snapshot and could issue duplicate
 * numbers or sell stock the Host no longer has.
 */
const REPLICA_PROTECTED_TABLES = [
  // Roles & access control (Host-owned; `users` itself is written by login throttling/PINs and stays open)
  'roles', 'role_permissions', 'user_permissions', 'permission_amount_limits', 'permission_conditions',
  'user_warehouse_grants', 'users_departments', 'users_branches',
  'custom_pages', 'customization_overrides',
  // Configuration, approvals, documents, contracts (appConfig.*, modules.*, approvals*/documents*/commercialContracts.* ops).
  'activity_configuration_versions', 'app_config_entries', 'app_config_rules', 'app_config_scope_entries',
  'app_config_scope_versions', 'app_config_versions', 'module_activation_log', 'module_settings',
  'approval_chain_steps', 'approval_chain_templates', 'approval_decisions', 'approval_policies', 'approval_requests',
  'document_comments', 'enterprise_document_events', 'enterprise_document_versions', 'enterprise_contracts',
  'enterprise_documents', 'commercial_contracts',
  // HR (hrLanOps: advances/loans, incentives, clearance, complaints, movements, HSE, reports).
  'hr_advance_installments', 'hr_advances', 'hr_bonuses', 'hr_clearance_checklist_items', 'hr_complaint_responses',
  'hr_complaints_v2', 'hr_employee_clearances', 'hr_exit_interviews', 'hr_incentive_calculations', 'hr_incentive_programs',
  'hr_investigations', 'hr_job_movements', 'hr_medical_fitness', 'hr_overtime_requests', 'hr_ppe_records',
  'hr_report_presets', 'hr_report_schedules', 'hr_staff_loan_installments', 'hr_staff_loans', 'hr_work_incidents',
  // Manufacturing extras (manufacturingLanOps / productionClose.* ; telemetry is Host-ingested only).
  'hse_incidents', 'hse_inspections', 'hse_permits', 'hse_trainings', 'hse_risk_register', 'hse_jsa',
  'hse_ppe_items', 'hse_ppe_issues', 'hse_lockout_tags', 'hse_contractors', 'hse_visitors',
  'hse_emergency_plans', 'hse_fire_system_tests', 'hse_environmental_readings', 'hse_violations',
  'manufacturing_defect_codes',
  'manufacturing_downtime', 'downtime_parts', 'downtime_corrective_actions', 'manufacturing_quality_check_defects', 'material_issue_lots', 'production_operation_labor',
  'production_order_closures', 'production_qc_holds', 'machine_live_states', 'machine_telemetry_events', 'bills_of_materials', 'bom_approvals',
  'manufacturing_routes', 'manufacturing_route_operations', 'manufacturing_bom_routes',
  // Inventory extras (routed domains in routedDomains.ts).
  'intercompany_request_items', 'intercompany_requests', 'inventory_cycle_count_plans', 'warehouse_putaway_rules',
  'label_prints', 'label_templates', 'load_units', 'material_issue_items', 'material_issues',
  'pick_list_lines', 'pick_lists', 'pick_waves', 'product_serials', 'product_expiry_lots',
  'inventory_reconciliation_logs', 'product_warehouse_planning',
  // Sales extras (pricing.*, warranty claims, reconciliation and availability ops); legacy invoice records remain protected.
  'customer_warranty_claim_events', 'customer_warranty_claims', 'warranty_claim_executions', 'electronic_invoices',
  'promotion_branches', 'promotion_customers', 'promotion_usage', 'quotation_service_items', 'sales_availability_checks',
  'sales_financial_reconciliations', 'sales_return_reconciliation_reviews', 'sales_return_reconciliations',
  // Stock-derived allocation tables: only written inside Host-served stock operations.
  'inventory_cost_allocations', 'sales_return_batch_allocations', 'stock_transfer_batch_allocations',
  'stock_transfer_operations', 'stock_transfer_receipts', 'warehouse_location_movements', 'sales_invoice_batch_allocations',
  // Vertical modules + HR/manufacturing extras (routed domains / hrLanOps / manufacturingLanOps).
  'edu_attendance', 'edu_class_schedules', 'edu_classes', 'edu_enrollments', 'edu_fee_installments',
  'hotel_folio_entries', 'hotel_housekeeping_tasks', 'hotel_reservations', 'hotel_room_types', 'hotel_rooms',
  'workshop_customer_approvals', 'workshop_inspection_items', 'workshop_work_order_parts', 'workshop_work_orders',
  'ceramic_area_quotes', 'ceramic_commissions', 'ceramic_service_orders',
  'time_billing_batch_items', 'time_billing_batches', 'time_entries',
  'showroom_display_units', 'showroom_zones',
  // Commercial core: CRM, customer relations, partners, supplier extras (crm.*, customerRelations.*, partners.*, suppliers.* ops).
  'leads', 'crm_activities', 'customer_contacts', 'customer_complaints', 'customer_supply_requests', 'customer_supply_request_items',
  'business_partners', 'partner_account_transactions', 'partner_capital_history', 'partner_ownership_history',
  'partner_ownership_policies', 'partner_profit_share_history', 'supplier_documents', 'supplier_items',
  'sales_invoices', 'sales_invoice_items', 'sales_invoice_payments', 'sales_returns', 'sales_return_items',
  'warehouse_stock', 'inventory_movements', 'inventory_cost_layers', 'journal_entries', 'journal_entry_lines',
  'cash_transactions', 'cash_shifts', 'sequence_counters', 'customers', 'products',
  // Restaurant order cycle: orders live on the Host; a local write would be wiped
  // by the next snapshot and billing would then target an order the Host never saw.
  'restaurant_orders', 'restaurant_order_items', 'restaurant_order_item_modifiers',
  'restaurant_order_item_components', 'restaurant_kitchen_events', 'restaurant_tables',
  // Tips are written while billing (Host) and distributed into HR commissions.
  'restaurant_order_tips',
  // Gift cards: issued/redeemed on the Host together with their ledger postings.
  'restaurant_gift_cards', 'restaurant_gift_card_txns',
  // Floor sections, reservations and waitlist (routed via RESTAURANT_LAN_OPS).
  'restaurant_sections', 'restaurant_reservations', 'restaurant_waitlist',
  // Manufacturing: every writer is routed to the Host (see manufacturingLanOps.ts).
  'production_orders', 'production_order_materials', 'production_order_operations', 'bom_items', 'bom_operations',
  'work_centers', 'production_lines', 'work_center_resources', 'work_center_skills', 'work_center_calendar_exceptions',
  'work_center_capacity_history', 'manufacturing_quality_checks', 'manufacturing_quality_specs',
  'manufacturing_sampling_plans', 'manufacturing_control_plans', 'manufacturing_quality_readings',
  'manufacturing_ncrs', 'manufacturing_capas', 'manufacturing_quality_certificates',
  'manufacturing_scrap_thresholds', 'manufacturing_rework_followups',
  'manufacturing_calibration_records', 'manufacturing_maintenance', 'manufacturing_mps_entries',
  'demand_forecasts', 'demand_forecast_lines', 'work_instructions', 'work_instruction_versions', 'work_instruction_acks',
  'work_instruction_steps', 'work_instruction_media', 'work_instruction_resources', 'work_instruction_parameters',
  'work_instruction_approvals', 'work_instruction_read_requests', 'work_instruction_offline_exports',
  // Persisted APS schedule plans and outsourced (subcontract) work orders.
  'manufacturing_schedule_plans', 'manufacturing_schedule_entries',
  'manufacturing_standard_costs', 'manufacturing_standard_cost_lines',
  'manufacturing_subcontracts', 'manufacturing_subcontract_materials',
  // Engineering change notices and first-article inspections (routed to the Host).
  'manufacturing_engineering_changes', 'manufacturing_ecn_lines',
  'manufacturing_recalls', 'manufacturing_recall_items',
  'manufacturing_first_articles', 'manufacturing_first_article_measurements',
  // CMMS maintenance: every writer is routed to the Host (see cmmsLanOps.ts).
  'cmms_assets', 'machine_components', 'machine_connections', 'machine_sensors', 'machine_sensor_readings',
  'machine_operating_limits', 'machine_energy_logs', 'machine_compliance_records', 'machine_transfer_history',
  'machine_condition_assessments', 'cmms_breakdowns', 'cmms_failure_actions', 'cmms_part_machines', 'cmms_part_movements', 'cmms_pm_plans',
  'cmms_pm_tasks', 'cmms_spare_parts', 'cmms_utility_meters', 'cmms_utility_readings', 'cmms_wo_parts', 'cmms_wo_tasks', 'cmms_work_orders',
  'manufacturing_maintenance_plans', 'manufacturing_maintenance_parts', 'manufacturing_maintenance_technicians', 'manufacturing_maintenance_contracts',
  // Quality (QMS): every writer is routed to the Host (see qmsLanOps.ts).
  'qms_audit_checklist', 'qms_audit_findings', 'qms_audits', 'qms_batch_holds', 'qms_capa_tasks', 'qms_capas',
  'qms_incoming_inspections', 'qms_incoming_items', 'qms_inspection_plans', 'qms_instruments', 'qms_lab_samples',
  'qms_lab_tests', 'qms_nonconformances', 'qms_plan_characteristics', 'qms_readings',
  'quality_capas', 'quality_certificates', 'quality_inspections_hub', 'quality_lab_instruments',
  // Shifts, logistics, deliveries, fleet and legacy maintenance hub: routed to the Host (see operationsLanOps.ts).
  // (branches/sync_branches/users_branches/cash_registers stay unguarded: written by organization/licensing flows.)
  'operation_shifts', 'operation_shift_assignments', 'operation_shift_handovers', 'operation_shift_incidents',
  'operation_shift_production', 'operation_shift_staff', 'operation_shift_swap_requests',
  'logistics_shipments', 'logistics_shipment_deliveries', 'deliveries', 'delivery_items', 'delivery_pod_records',
  'drivers', 'vehicles', 'shipment_qc_checks', 'maintenance_equipment', 'maintenance_orders_hub',
  // Restaurant menu configuration: routed to the Host (see restaurantMenuLanOps.ts).
  'restaurant_menu_categories', 'restaurant_menu_category_branches', 'restaurant_menu_items', 'restaurant_menu_item_branches',
  'restaurant_menu_item_service_modes', 'restaurant_menu_item_sizes', 'restaurant_menu_branch_prices', 'restaurant_kitchen_stations',
  'restaurant_modifier_groups', 'restaurant_modifiers', 'restaurant_modifier_recipe_items', 'restaurant_item_modifier_map',
  'restaurant_price_lists', 'restaurant_price_list_items',
  // Restaurant recipes and waste: routed to the Host (see restaurantRecipeWasteLanOps.ts).
  'restaurant_recipes', 'restaurant_recipe_items', 'restaurant_recipe_size_factors', 'restaurant_recipe_size_items',
  'restaurant_recipe_branch_items', 'restaurant_recipe_consumptions', 'restaurant_recipe_versions',
  'restaurant_haccp_checkpoints', 'restaurant_haccp_logs', 'restaurant_menu_item_nutrition', 'restaurant_profit_leak_case_events', 'restaurant_alert_states', 'restaurant_print_failures', 'restaurant_alert_log', 'restaurant_prep_plans', 'restaurant_report_schedules', 'restaurant_report_runs', 'restaurant_prep_plan_items', 'restaurant_prep_batches', 'restaurant_waste_reasons', 'restaurant_waste_records', 'restaurant_stock_counts', 'restaurant_stock_count_lines', 'restaurant_lot_quarantine',
  // Restaurant customers, loyalty, coupons and feedback: routed to the Host (see restaurantCrmLanOps.ts).
  'restaurant_customer_profiles', 'restaurant_customer_contacts', 'restaurant_loyalty_accounts', 'restaurant_loyalty_rewards', 'restaurant_loyalty_tiers',
  'restaurant_loyalty_transactions', 'restaurant_loyalty_personalized_offers', 'restaurant_coupons',
  'restaurant_coupon_categories', 'restaurant_coupon_items', 'restaurant_coupon_redemptions', 'restaurant_feedback',
  // Restaurant delivery, drivers and external platforms: routed to the Host (see restaurantDeliveryLanOps.ts).
  'restaurant_delivery_orders', 'restaurant_delivery_zones', 'restaurant_drivers', 'restaurant_driver_ledger',
  'restaurant_driver_settlements', 'restaurant_external_delivery_orders',
  // Restaurant supplier contracts, tasks and profit-leak detection: routed to the Host (see restaurantOpsLanOps.ts).
  'restaurant_supplier_contracts', 'restaurant_supplier_contract_prices', 'restaurant_tasks', 'restaurant_task_evidence',
  'restaurant_profit_leak_alerts', 'restaurant_profit_leak_settings', 'restaurant_saved_reports',
  'restaurant_stock_policies', 'restaurant_stock_reserve_levels', 'restaurant_ingredient_substitutes',
  'restaurant_scoped_settings', 'restaurant_settings_audit', 'restaurant_settings_backups', 'restaurant_integrations', 'restaurant_document_templates',
  // Item exclusions and per-invoice tax breakdown are written only inside Host-routed restaurant operations.
  'restaurant_menu_item_exclusions', 'restaurant_order_item_exclusions', 'restaurant_invoice_taxes',
  // Facility management: every writer is routed to the Host (see facilityLanOps.ts).
  'facility_accidents', 'facility_asset_health', 'facility_asset_transfers', 'facility_assets', 'facility_capa',
  'facility_cleaning_checklists', 'facility_cleaning_schedules', 'facility_cleaning_supplies',
  'facility_cleaning_supply_usage', 'facility_cleaning_task_items', 'facility_cleaning_tasks',
  'facility_condition_activations', 'facility_condition_triggers', 'facility_contract_amendments',
  'facility_contract_payments', 'facility_contract_renewals', 'facility_contracts', 'facility_evacuation_drills',
  'facility_failure_predictions', 'facility_fire_equipment', 'facility_inspection_checklist_items',
  'facility_inspection_checklists', 'facility_inspection_record_items', 'facility_inspection_records',
  'facility_locations', 'facility_maintenance_schedules', 'facility_ppe_assignments', 'facility_ppe_inventory',
  'facility_risk_register', 'facility_rul_tracking', 'facility_safety_records', 'facility_safety_training',
  'facility_safety_training_attendees', 'facility_service_vendors', 'facility_utility_bills',
  'facility_utility_contracts', 'facility_utility_meters', 'facility_utility_outages', 'facility_utility_readings',
  'facility_vendor_evaluations', 'facility_work_order_attachments', 'facility_work_order_logs',
  'facility_work_orders',

  // hr: not yet routed to the Host (see docs/lan-write-routing-audit.md) — fail loudly instead of losing the write on sync.
  'attendance', 'attendance_audit_log', 'attendance_breaks', 'attendance_correction_requests',
  'attendance_holidays', 'attendance_shifts', 'bank_accounts', 'commissions',
  'cost_centers', 'department_approval_chain', 'department_manager_history', 'departments',
  'employee_attendance_periods', 'employee_branch_assignments', 'employee_contracts', 'employee_custody_items',
  'employee_document_versions', 'employee_documents', 'employee_final_settlements', 'employee_job_titles',
  'employee_leave_accrual_policies', 'employee_leave_attendance_links', 'employee_leave_balance_transactions', 'employee_leave_request_details',
  'employee_leave_requests', 'employee_leave_type_policies', 'employee_lifecycle_events', 'employee_onboarding_tasks',
  'employee_probation_reviews', 'employee_salary_history', 'employee_shift_assignments', 'employee_skills',
  'employee_status_history', 'employee_transfers', 'employees', 'facility_assets',
  'financial_calendar_events', 'hr_allowances', 'hr_appeals', 'hr_attendance_device_records',
  'hr_attendance_devices', 'hr_attendance_import_logs', 'hr_benefits', 'hr_candidate_interviews',
  'hr_candidate_offers', 'hr_case_attachments', 'hr_complaints', 'hr_hiring_requisitions',
  'hr_job_candidates', 'hr_job_postings', 'hr_leave_settlements', 'hr_loan_installments',
  'hr_loans', 'hr_mobile_attendance_sessions', 'hr_onboarding_records', 'hr_penalties',
  'hr_recruitment_approvals', 'hr_recruitment_requisitions', 'hr_self_service_requests', 'hr_shift_labor_requirements',
  'hr_shift_schedule_entries', 'hr_shift_schedules', 'hr_violations', 'hr_warnings',
  'hr_workforce_plan_jobs', 'hr_workforce_plans', 'job_grades', 'job_skills',
  'notifications', 'payroll_end_of_service_rules', 'payroll_end_of_service_settlements', 'payroll_notification_settings',
  'payroll_run_items', 'payroll_runs', 'payroll_social_insurance_contributions', 'payroll_social_insurance_rules',
  'payroll_tax_brackets', 'payroll_tax_rules', 'payroll_transactions', 'performance_cycles',
  'performance_evaluation_items', 'performance_evaluations', 'performance_goals', 'performance_kpis',
  'performance_pips', 'performance_rewards', 'skills', 'training_courses',
  'training_enrollments', 'training_expenses', 'training_trainers',
  // HR document store (overtime, permissions, missions): written through hrRecords.replaceAll on the Host.
  'hr_record_store',
  // projects: not yet routed to the Host (see docs/lan-write-routing-audit.md) — fail loudly instead of losing the write on sync.
  'project_actual_cost_entries', 'project_apartment_estimate_quotation_links', 'project_apartment_estimate_versions', 'project_apartment_estimates',
  'project_budget_lines', 'project_change_requests', 'project_deliverables', 'project_estimate_contracts',
  'project_estimate_execution_setups', 'project_estimate_line_progress', 'project_payment_certificates', 'project_products',
  'project_risks', 'project_site_daily_reports', 'project_site_report_items', 'project_subcontractors',
  'project_task_dependencies', 'project_tasks', 'project_time_entries', 'project_units',
  'projects', 'subcontractor_certificates',
  // finance: not yet routed to the Host (see docs/lan-write-routing-audit.md) — fail loudly instead of losing the write on sync.
  'bank_accounts', 'bank_reconciliation_lines', 'bank_reconciliations', 'budget_items',
  'budgets', 'cash_movements', 'chart_of_accounts', 'cheque_status_history',
  'cheques', 'company_account_map', 'cost_centers', 'customer_payment_allocations',
  'customer_payments', 'expenses', 'finance_subledger_manual_reconciliations', 'financial_calendar_attachments',
  'financial_calendar_audit', 'financial_calendar_events', 'financial_calendar_payments', 'fiscal_close_approvals',
  'fiscal_close_audit', 'fiscal_period_subledger_snapshots', 'fiscal_periods', 'fiscal_year_openings',
  'fiscal_years', 'fixed_asset_attachments', 'fixed_asset_count_audit', 'fixed_asset_count_campaigns',
  'fixed_asset_count_observations', 'fixed_asset_count_snapshots', 'fixed_asset_depreciation_periods', 'fixed_asset_depreciation_requests',
  'fixed_asset_disposals', 'fixed_asset_maintenance', 'fixed_asset_transfers', 'fixed_assets',
  'installment_plans', 'installments',
  'period_adjustments', 'period_close_reports', 'period_close_runs', 'period_close_tasks',
  'period_reconciliations', 'reconciliation_runs', 'treasury_operations',
  // contracts: not yet routed to the Host (see docs/lan-write-routing-audit.md) — fail loudly instead of losing the write on sync.
  // Purchasing / procurement: writers are routed (purchases.*, purchaseOrders.*, purchaseRequests.*,
  // purchaseReturns.*, suppliers.*, procurement.*). Any other path must fail loudly on a replica.
  'purchase_invoices', 'purchase_invoice_items', 'purchase_orders', 'purchase_order_items',
  'purchase_order_receipts', 'purchase_order_receipt_items', 'purchase_requests', 'purchase_request_items',
  'purchase_returns', 'purchase_return_items', 'supplier_payments', 'suppliers',
  'goods_receipt_notes', 'goods_receipt_note_items', 'supplier_claims', 'supplier_claim_items',
  'supplier_rfqs', 'supplier_rfq_items', 'supplier_quotations', 'supplier_quotation_items',
  // Stock ledger, transfers, adjustments, counts, warehouses (inventory.* ops).
  'inventory_transactions', 'inventory_special_stocks', 'product_batches', 'stock_transfers', 'stock_transfer_items',
  'stock_adjustments', 'stock_adjustment_items', 'stock_counts', 'stock_count_items', 'warehouses',
  'warehouse_locations', 'product_location_stock', 'stock_reservations',
  // Sales orders, quotations, pricing, promotions and loyalty (orders.*, quotations.* ops; invoices already guarded).
  'orders', 'order_items', 'order_deposits', 'order_deposit_refunds', 'order_status_history',
  'quotations', 'quotation_items', 'price_lists', 'price_list_items', 'customer_price_overrides',
  'promotions', 'promotion_targets', 'customer_loyalty', 'loyalty_tiers', 'loyalty_transactions',
  // Product catalogue extras (products.* / productExtras.* ops).
  'brands', 'categories', 'product_variants', 'product_images', 'product_documents', 'product_attribute_values',
  // Operational field values follow their owning record (operationalFields.setRecordValues op).
  'operational_field_values',
  // Attribute / operational-field definitions and option lists (attributes.* / operationalFields.* ops).
  'attributes', 'attribute_options', 'operational_field_definitions', 'operational_field_options',
  'product_grade_options', 'product_tone_options',
  // Reports designer, data import and dynamic data (reportDesigner.* / dataImport.* / dynamicData.* ops).
  'report_designs', 'report_runs', 'analytics_snapshots', 'data_import_batches', 'data_import_batch_records',
  'dynamic_entity_types', 'dynamic_records', 'dynamic_import_batches',
  // Organization structure and SoD rules (sites.* / branches.* / sod.* ops). `branches`/`sync_branches` stay open: sync registration writes them.
  'sites', 'branch_warehouses', 'sod_rules',
];
const REPLICA_WRITE_RE = new RegExp(
  String.raw`^\s*(?:INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["\[]?(${REPLICA_PROTECTED_TABLES.join('|')})["\]]?(?=[\s(]|$)`,
  'i',
);

const SETTINGS_WRITE_RE = /^\s*(INSERT(?:\s+OR\s+\w+)?\s+INTO|REPLACE\s+INTO|UPDATE(?:\s+OR\s+\w+)?|DELETE\s+FROM)\s+["[]?system_settings["\]]?(?=[\s(]|$)/i;

/**
 * `system_settings` keys a client replica may write: device-local keys survive a snapshot import
 * (binaryIO.ts preserves REPLICA_LOCAL_SETTING_PREFIXES) and the first-run/seeder markers are
 * bootstrap bookkeeping. Every other key is Host-owned and would be overwritten on the next sync.
 */
export const REPLICA_LOCAL_SETTING_PREFIXES = ['device.', 'local.'];
const REPLICA_WRITABLE_SETTING_PREFIXES = [...REPLICA_LOCAL_SETTING_PREFIXES, 'rbac.'];
const REPLICA_WRITABLE_SETTING_KEYS = new Set(['setup_completed', 'setup_draft']);

/** Extracts the settings key a write statement targets, or null when it cannot be determined. */
export function extractSettingsWriteKey(sql: string, params: readonly unknown[] = []): string | null {
  const insert = /(?<![\w])VALUES\s*\(\s*(?:'((?:[^']|'')*)'|(\?))/i.exec(sql);
  if (/^\s*(?:INSERT|REPLACE)/i.test(sql)) {
    if (!insert) return null;
    if (insert[1] !== undefined) return insert[1].replace(/''/g, "'");
    const idx = (sql.slice(0, insert.index).match(/\?/g) ?? []).length;
    return typeof params[idx] === 'string' ? (params[idx] as string) : null;
  }
  const where = /(?<![\w.])key\s*=\s*(?:'((?:[^']|'')*)'|(\?))/i.exec(sql);
  if (!where) return null;
  if (where[1] !== undefined) return where[1].replace(/''/g, "'");
  const idx = (sql.slice(0, where.index).match(/\?/g) ?? []).length;
  return typeof params[idx] === 'string' ? (params[idx] as string) : null;
}

export function assertReplicaWriteAllowed(sql: string, params: readonly unknown[] = []): void {
  if (!getDatabaseManagerState().replicaGuard) return;
  const match = REPLICA_WRITE_RE.exec(sql);
  if (match) {
    throw new Error(
      `هذه العملية غير متاحة على الجهاز الفرعي (${match[1]}) — نفّذها من الجهاز الرئيسي أو عبر شاشة تدعم الاتصال به.`,
    );
  }
  if (SETTINGS_WRITE_RE.test(sql)) {
    const key = extractSettingsWriteKey(sql, params);
    const allowed = key !== null
      && (REPLICA_WRITABLE_SETTING_KEYS.has(key) || REPLICA_WRITABLE_SETTING_PREFIXES.some((p) => key.startsWith(p)));
    if (!allowed) {
      throw new Error(
        `هذا الإعداد (${key ?? 'غير محدد'}) يُحفظ على الجهاز الرئيسي فقط — عدّله من الجهاز الرئيسي أو عبر شاشة تدعم الاتصال به.`,
      );
    }
  }
}

export const DEVICE_CODE_STORAGE_KEY = 'ceramisys_device_code';

export function normalizeDeviceCode(raw: unknown): string {
  return String(raw ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
}

/** Current device code: in-memory override, else the persisted per-device setting. */
export function getDeviceCode(): string {
  const state = getDatabaseManagerState();
  if (state.deviceCode) return state.deviceCode;
  try {
    return normalizeDeviceCode(globalThis.localStorage?.getItem(DEVICE_CODE_STORAGE_KEY));
  } catch {
    return '';
  }
}
