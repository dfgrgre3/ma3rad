import { DatabaseManager } from '../database/repositories/databaseManager.ts';
import { InboxRepository } from './InboxRepository.ts';
import { OutboxRepository } from './OutboxRepository.ts';
import { CENTRAL_ONLY_HR_ENTITY_TYPES, SyncPolicyService } from './SyncPolicyService.ts';
import { PendingChangeService } from './PendingChangeService.ts';
import type { SyncEvent, SyncOperation } from '../types/sync/index.ts';
import type { EventDispatcher } from './PullChangesService.ts';

export type BusinessRecordType =
  | 'sales_invoice'
  | 'sales_return'
  | 'sales_order'
  | 'sales_quotation'
  | 'held_order'
  | 'purchase_invoice'
  | 'purchase_order'
  | 'purchase_return'
  | 'customer_payment'
  | 'supplier_payment'
  | 'stock_transfer'
  | 'inventory_transaction'
  | 'stock_adjustment'
  | 'expense'
  | 'hr_employee'
  | 'hr_attendance'
  | 'hr_attendance_period'
  | 'hr_payroll_run'
  | 'production_order'
  | 'manufacturing_batch_record'
  | 'manufacturing_quality_check'
  | 'manufacturing_genealogy'
  | 'hse_incident';

type RecordSpec = {
  table: string;
  headerColumns: string[];
  lineTable: string;
  lineForeignKey: string;
  lineColumns: string[];
};

const RECORD_SPECS: Record<BusinessRecordType, RecordSpec> = {
  sales_invoice: {
    table: 'sales_invoices',
    headerColumns: [
      'id', 'invoice_number', 'date', 'due_date', 'customer_id', 'warehouse_id',
      'branch_id', 'company_id', 'subtotal', 'discount_amount', 'tax_amount',
      'shipping_cost', 'extra_fees', 'total_amount', 'paid_amount', 'remaining_amount',
      'payment_type', 'payment_status', 'invoice_status', 'total_cost',
      'gross_profit', 'returned_amount', 'notes', 'created_at', 'updated_at',
    ],
    lineTable: 'sales_invoice_items',
    lineForeignKey: 'invoice_id',
    lineColumns: [
      'id', 'product_id', 'product_name', 'product_sku', 'product_grade', 'size',
      'sold_by', 'quantity_m2', 'boxes_count', 'pieces_count', 'unit_price',
      'original_unit_price', 'unit_cost', 'discount_amount', 'total_price',
      'total_cost', 'profit',
    ],
  },
  sales_return: {
    table: 'sales_returns',
    headerColumns: [
      'id', 'return_number', 'original_invoice_id', 'original_invoice_number',
      'customer_id', 'warehouse_id', 'date', 'total_amount', 'return_tax_amount', 'refunded_amount',
      'remaining_to_balance', 'reason', 'created_at', 'refund_method',
    ],
    lineTable: 'sales_return_items',
    lineForeignKey: 'return_id',
    lineColumns: [
      'id', 'product_id', 'product_name', 'grade', 'quantity_m2', 'boxes_count',
      'unit_price', 'unit_cost', 'total_refund',
    ],
  },
  purchase_invoice: {
    table: 'purchase_invoices',
    headerColumns: [
      'id', 'invoice_number', 'supplier_invoice_number', 'date', 'due_date', 'supplier_id',
      'warehouse_id', 'subtotal', 'discount_amount', 'tax_amount', 'shipping_cost',
      'total_amount', 'paid_amount', 'remaining_amount', 'payment_type', 'payment_status',
      'grn_id', 'purchase_order_id', 'landed_freight', 'landed_loading', 'landed_customs_taxes',
      'landed_insurance', 'landed_other', 'landed_allocation_method', 'is_no_number_supplier',
      'matching_status', 'price_variance_amount', 'qty_variance_amount', 'notes', 'created_by', 'created_at',
    ],
    lineTable: 'purchase_invoice_items',
    lineForeignKey: 'purchase_id',
    lineColumns: [
      'id', 'product_id', 'product_name', 'grade', 'quantity_m2', 'boxes_count', 'unit_cost',
      'total_cost', 'meters_per_box', 'pieces_per_box', 'landed_cost_share', 'effective_unit_cost',
      'ordered_unit_cost', 'grn_accepted_qty',
    ],
  },
  purchase_return: {
    table: 'purchase_returns',
    headerColumns: [
      'id', 'return_number', 'original_purchase_id', 'original_invoice_number', 'supplier_id',
      'warehouse_id', 'date', 'total_amount', 'refunded_amount', 'remaining_to_balance',
      'reason', 'created_by', 'created_at',
    ],
    lineTable: 'purchase_return_items',
    lineForeignKey: 'return_id',
    lineColumns: [
      'id', 'product_id', 'product_name', 'grade', 'quantity_m2', 'boxes_count', 'unit_cost',
      'total_refund',
    ],
  },
  customer_payment: {
    table: 'customer_payments',
    headerColumns: [
      'id', 'receipt_number', 'customer_id', 'invoice_id', 'amount', 'payment_group_id',
      'payment_type', 'date', 'register_id', 'shift_id', 'branch_id', 'notes', 'performed_by', 'created_at',
    ],
    lineTable: 'customer_payment_allocations',
    lineForeignKey: 'payment_id',
    lineColumns: [
      'id', 'sales_invoice_id', 'amount',
    ],
  },
  supplier_payment: {
    table: 'supplier_payments',
    headerColumns: [
      'id', 'receipt_number', 'supplier_id', 'amount', 'idempotency_key', 'payment_type',
      'date', 'register_id', 'branch_id', 'notes', 'performed_by', 'created_at',
    ],
    lineTable: 'supplier_payment_allocations',
    lineForeignKey: 'payment_id',
    lineColumns: [
      'id', 'purchase_invoice_id', 'amount',
    ],
  },
  stock_transfer: {
    table: 'stock_transfers',
    headerColumns: [
      'id', 'transfer_number', 'date', 'from_warehouse_id', 'to_warehouse_id', 'status',
      'total_quantity_m2', 'total_cost', 'total_shipped_m2', 'total_received_m2',
      'total_lost_m2', 'shipped_at', 'received_at', 'received_by', 'notes',
      'created_by', 'created_at',
    ],
    lineTable: 'stock_transfer_items',
    lineForeignKey: 'transfer_id',
    lineColumns: [
      'id', 'product_id', 'product_name', 'quantity_m2', 'boxes_count', 'received_m2',
      'shipped_m2', 'lost_m2', 'damaged_m2', 'unit_cost', 'total_cost', 'item_notes',
    ],
  },
  sales_order: {
    table: 'orders',
    headerColumns: [
      'id', 'order_number', 'date', 'customer_id', 'warehouse_id', 'branch_id',
      'company_id', 'quotation_id', 'sales_rep_id', 'project_id',
      'expected_delivery_date', 'subtotal', 'discount_amount', 'tax_amount',
      'shipping_cost', 'total_amount', 'paid_amount', 'remaining_amount',
      'status', 'delivery_status', 'delivered_at', 'delivery_notes',
      'invoice_id', 'billing_status', 'financial_status', 'notes',
      'created_by', 'created_at', 'updated_at',
    ],
    lineTable: 'order_items',
    lineForeignKey: 'order_id',
    lineColumns: [
      'id', 'order_id', 'product_id', 'product_name', 'grade', 'quantity_m2',
      'boxes_count', 'delivered_m2', 'invoiced_m2', 'unit_price',
      'discount_amount', 'total_price',
    ],
  },
  sales_quotation: {
    table: 'quotations',
    headerColumns: [
      'id', 'quotation_number', 'date', 'valid_until', 'customer_id',
      'branch_id', 'company_id', 'warehouse_id', 'customer_name', 'customer_phone',
      'subtotal', 'discount_amount', 'tax_amount', 'total_amount', 'status',
      'sales_rep_id', 'project_id', 'converted_order_id', 'converted_invoice_id',
      'follow_up_date', 'follow_up_notes', 'contact_count', 'notes',
      'created_by', 'created_at', 'updated_at',
    ],
    lineTable: 'quotation_items',
    lineForeignKey: 'quotation_id',
    lineColumns: [
      'id', 'quotation_id', 'product_id', 'product_name', 'grade', 'size', 'sku',
      'quantity_m2', 'boxes_count', 'unit_price', 'discount_amount', 'total_price',
    ],
  },
  held_order: {
    table: 'held_orders',
    headerColumns: ['id', 'data', 'created_by', 'created_at', 'updated_at'],
    lineTable: 'held_orders',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  purchase_order: {
    table: 'purchase_orders',
    headerColumns: [
      'id', 'order_number', 'date', 'supplier_id', 'warehouse_id', 'request_id',
      'expected_date', 'subtotal', 'discount_amount', 'tax_amount', 'shipping_cost',
      'total_amount', 'status', 'notes', 'created_by', 'created_at',
    ],
    lineTable: 'purchase_order_items',
    lineForeignKey: 'purchase_order_id',
    lineColumns: [
      'id', 'purchase_order_id', 'product_id', 'product_name', 'quantity_m2',
      'boxes_count', 'received_m2', 'unit_cost', 'total_cost',
    ],
  },
  inventory_transaction: {
    table: 'inventory_transactions',
    headerColumns: [
      'id', 'transaction_number', 'type', 'product_id', 'warehouse_id',
      'quantity_m2', 'boxes_count', 'unit_cost', 'total_cost',
      'reference_type', 'reference_id', 'notes', 'performed_by', 'created_at',
    ],
    lineTable: 'inventory_transactions',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  stock_adjustment: {
    table: 'stock_adjustments',
    headerColumns: [
      'id', 'adjustment_number', 'warehouse_id', 'date', 'adjustment_type',
      'reason', 'status', 'approval_status', 'total_quantity_m2', 'total_value',
      'approved_by', 'approved_at', 'posted_by', 'posted_at', 'notes',
      'created_by', 'created_at',
    ],
    lineTable: 'stock_adjustment_items',
    lineForeignKey: 'adjustment_id',
    lineColumns: [
      'id', 'adjustment_id', 'product_id', 'product_name', 'quantity_m2',
      'boxes_count', 'unit_cost', 'total_value', 'notes',
    ],
  },
  expense: {
    table: 'expenses',
    headerColumns: [
      'id', 'category', 'amount', 'register_id', 'shift_id', 'branch_id',
      'payment_type', 'date', 'recipient', 'description', 'performed_by', 'created_at',
    ],
    lineTable: 'expenses',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  hr_employee: {
    table: 'employees',
    headerColumns: [
      'id', 'code', 'employee_code', 'name', 'full_name', 'phone', 'email', 'job_title', 'role',
      'location', 'branch_id', 'employment_type', 'hired_at', 'joined_date',
      'base_salary', 'basic_salary', 'salary_type', 'status', 'is_active', 'company_id',
      'national_id', 'phone2', 'address', 'birth_date', 'gender',
      'emergency_contact_name', 'emergency_contact_phone', 'department_id',
      'manager_employee_id', 'direct_manager', 'shift_id', 'job_grade_id',
      'probation_start_date', 'probation_end_date',
      'bank_account_number', 'bank_name', 'wallet_provider', 'wallet_number',
      'salary_payment_method', 'social_insurance_number', 'tax_file_number',
      'tax_exempt', 'tax_exemption_amount', 'tax_dependents', 'education',
      'previous_experience', 'termination_reason', 'is_sales_rep',
      'commission_percentage', 'monthly_target', 'terminated_at', 'created_at', 'updated_at',
    ],
    lineTable: 'employees',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  hr_attendance: {
    table: 'attendance',
    headerColumns: [
      'id', 'employee_id', 'date', 'status', 'check_in_at', 'check_out_at',
      'worked_minutes', 'late_minutes', 'early_leave_minutes', 'overtime_minutes',
      'break_minutes', 'overtime_approved', 'overtime_approved_by',
      'overtime_approved_at', 'source', 'notes', 'recorded_by', 'created_at',
      'updated_at',
    ],
    lineTable: 'attendance_breaks',
    lineForeignKey: 'attendance_id',
    lineColumns: ['id', 'attendance_id', 'started_at', 'ended_at', 'created_by', 'created_at'],
  },
  hr_attendance_period: {
    table: 'employee_attendance_periods',
    headerColumns: [
      'id', 'employee_id', 'operation_shift_id', 'attendance_date', 'check_in_at',
      'check_out_at', 'worked_minutes', 'late_minutes', 'overtime_minutes',
      'status', 'source', 'recorded_by', 'created_at', 'updated_at',
    ],
    lineTable: 'employee_attendance_periods',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  hr_payroll_run: {
    table: 'payroll_runs',
    headerColumns: [
      'id', 'period', 'branch_id', 'status', 'source_fingerprint', 'created_by',
      'created_at', 'approved_by', 'approved_at', 'paid_by', 'paid_at',
      'closed_by', 'closed_at',
    ],
    lineTable: 'payroll_run_items',
    lineForeignKey: 'payroll_run_id',
    lineColumns: [
      'id', 'payroll_run_id', 'employee_id', 'branch_id', 'employee_name',
      'salary_type', 'base_salary', 'expected_workdays', 'absent_days',
      'unpaid_leave_days', 'late_minutes', 'overtime_minutes', 'base_amount',
      'overtime_amount', 'bonus_amount', 'commission_amount', 'advance_amount',
      'manual_deduction_amount', 'attendance_deduction_amount', 'tax_amount',
      'gross_amount', 'net_amount', 'payout_transaction_id', 'allowance_amount',
      'loan_deduction_amount', 'social_insurance_base', 'social_insurance_employee_share',
      'social_insurance_employer_share', 'social_insurance_total', 'end_of_service_benefit',
      'payment_method', 'bank_account_id', 'wallet_provider', 'wallet_number',
      'payment_reference', 'paid_amount', 'payout_status',
    ],
  },
  // Manufacturing / factory operational replicas. Column lists are kept to a
  // minimal, stable core: `readSnapshot` filters each list through PRAGMA, so
  // deployments without an optional column simply skip it. This avoids
  // rejecting a legitimate snapshot when a site is on an older schema.
  production_order: {
    table: 'production_orders',
    headerColumns: ['id', 'order_number', 'product_id', 'bom_id', 'status', 'quantity',
      'produced_qty', 'priority', 'start_date', 'due_date', 'branch_id', 'site_id',
      'created_at', 'updated_at'],
    lineTable: 'production_order_operations',
    lineForeignKey: 'order_id',
    lineColumns: ['id', 'order_id', 'work_center_id', 'sequence', 'planned_minutes',
      'actual_minutes', 'status', 'created_at'],
  },
  manufacturing_batch_record: {
    table: 'manufacturing_batch_records',
    headerColumns: ['id', 'batch_number', 'production_order_id', 'product_id', 'recipe_id',
      'status', 'expected_yield', 'actual_yield', 'scrap_qty', 'branch_id', 'site_id',
      'approved_by', 'approved_at', 'created_at', 'updated_at'],
    lineTable: 'manufacturing_batch_records',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  manufacturing_quality_check: {
    table: 'manufacturing_quality_checks',
    headerColumns: ['id', 'production_order_id', 'inspection_type', 'result',
      'quantity_inspected', 'quantity_accepted', 'branch_id', 'site_id', 'created_at'],
    lineTable: 'manufacturing_quality_checks',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  manufacturing_genealogy: {
    table: 'material_issue_lots',
    headerColumns: ['id', 'production_order_id', 'order_material_id', 'inventory_transaction_id',
      'component_product_id', 'component_batch_id', 'quantity', 'created_at'],
    lineTable: 'material_issue_lots',
    lineForeignKey: 'id',
    lineColumns: [],
  },
  hse_incident: {
    table: 'hse_incidents',
    headerColumns: ['id', 'branch_id', 'incident_date', 'incident_type', 'severity',
      'description', 'location', 'work_center_id', 'status', 'created_at'],
    lineTable: 'hse_incidents',
    lineForeignKey: 'id',
    lineColumns: [],
  },
};

export const BUSINESS_RECORD_SYNC_TYPES = Object.keys(RECORD_SPECS) as BusinessRecordType[];

export function getBusinessRecordTable(entityType: BusinessRecordType): string {
  return RECORD_SPECS[entityType].table;
}

export function isBusinessRecordType(value: string): value is BusinessRecordType {
  return Object.prototype.hasOwnProperty.call(RECORD_SPECS, value);
}

const isRecordType = isBusinessRecordType;

function isPrimitive(value: unknown): boolean {
  return value === null || typeof value === 'string' || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value));
}

export class BusinessRecordSyncService {
  private readonly db: DatabaseManager;
  private readonly outbox: OutboxRepository;
  private readonly inbox: InboxRepository;
  private readonly policies: SyncPolicyService;
  private readonly pending: PendingChangeService;

  constructor(db: DatabaseManager = DatabaseManager.getInstance()) {
    this.db = db;
    this.outbox = new OutboxRepository(db);
    this.inbox = new InboxRepository(db);
    this.policies = new SyncPolicyService(db);
    this.pending = new PendingChangeService(db);
  }

  capture(
    transaction: DatabaseManager,
    entityType: BusinessRecordType,
    entityId: string,
    operationType: SyncOperation = 'UPSERT',
    options: { bypassApproval?: boolean; publicationId?: string } = {}
  ): string | null {
    const identity = SyncPolicyService.currentIdentity();
    if (!identity || !this.policies.canSend(entityType)) return null;
    const policy = this.policies.get(entityType);
    if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(entityType) && policy.dataScope !== 'TENANT') {
      throw new Error('HR operational data must use tenant scope and the central-only reader channel.');
    }
    if (operationType !== 'CREATE' && operationType !== 'UPDATE' &&
        operationType !== 'UPSERT' && operationType !== 'DELETE') {
      throw new Error('Business record synchronization operation is invalid');
    }

    let payload: (
      | { deleted: true }
      | { record: Record<string, unknown> }
    ) & { __syncPublicationId?: string };
    if (operationType === 'DELETE') {
      payload = {
        deleted: true,
        ...(options.publicationId ? { __syncPublicationId: options.publicationId } : {}),
      };
    } else {
      const record = this.readSnapshot(transaction, entityType, entityId);
      if (!record) throw new Error(`Cannot synchronize missing ${entityType}: ${entityId}`);
      payload = {
        record,
        ...(options.publicationId ? { __syncPublicationId: options.publicationId } : {}),
      };
    }
    const version = transaction.query<{ entityVersion: number }>(
      `SELECT entity_version AS entityVersion FROM sync_entity_versions
       WHERE tenant_id=? AND entity_type=? AND entity_id=?`,
      [identity.tenantId, entityType, entityId]
    )[0]?.entityVersion ?? 0;
    const entityVersion = version + 1;

    // Sub-branch / linked-account edits wait for the business owner's approval
    // before they reach the outbox and propagate to head office.
    if (!options.bypassApproval && this.pending.isApprovalRequired()) {
      return this.pending.stage({
        transaction,
        entityType,
        entityId,
        operationType,
        entityVersion,
        dataScope: policy.dataScope,
        payload,
      });
    }

    transaction.run(
      `INSERT INTO sync_entity_versions
        (tenant_id, entity_type, entity_id, entity_version, source_branch_id, updated_at)
       VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
       ON CONFLICT(tenant_id, entity_type, entity_id) DO UPDATE SET
         entity_version=excluded.entity_version,
         source_branch_id=excluded.source_branch_id,
         updated_at=CURRENT_TIMESTAMP`,
      [identity.tenantId, entityType, entityId, entityVersion, identity.branchId]
    );
    return this.outbox.enqueue({
      tenantId: identity.tenantId,
      branchId: identity.branchId,
      deviceId: identity.deviceId,
      entityType,
      entityId,
      operationType,
      entityVersion,
      schemaVersion: 1,
      dataScope: policy.dataScope,
      payload,
    });
  }

  /**
   * Re-capture an entity after its pending change was approved, bypassing the
   * approval gate so the approved state is written to the outbox once.
   */
  captureApproved(
    transaction: DatabaseManager,
    entityType: string,
    entityId: string,
    operationType: SyncOperation = 'UPSERT',
    options: { publicationId?: string } = {}
  ): string | null {
    if (!isRecordType(entityType)) return null;
    return this.capture(transaction, entityType, entityId, operationType, {
      bypassApproval: true,
      publicationId: options.publicationId,
    });
  }

  registerHandler(dispatcher: EventDispatcher): void {
    for (const entityType of Object.keys(RECORD_SPECS)) {
      dispatcher.register(entityType, (event) => this.applyIncoming(event));
    }
  }

  listRemoteRecords(limit = 100): Array<{
    tenantId: string;
    sourceBranchId: string;
    entityType: BusinessRecordType;
    entityId: string;
    entityVersion: number;
    payload: string;
    updatedAt: string;
  }> {
    if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
      throw new RangeError('Remote record page size must be an integer between 1 and 500');
    }
    const identity = SyncPolicyService.currentIdentity();
    if (!identity) return [];
    const hrFilter = identity.canReadHrData
      ? ''
      : ` AND entity_type NOT IN ('hr_employee','hr_attendance','hr_attendance_period','hr_payroll_run')`;
    return this.db.query(
      `SELECT tenant_id AS tenantId, source_branch_id AS sourceBranchId,
              entity_type AS entityType, entity_id AS entityId,
              entity_version AS entityVersion, payload, updated_at AS updatedAt
       FROM sync_remote_entities WHERE tenant_id=?${hrFilter}
       ORDER BY updated_at DESC, source_branch_id, entity_type LIMIT ?`,
      [identity.tenantId, limit]
    );
  }

  private applyIncoming(event: SyncEvent): void | 'DEFERRED' {
    const identity = SyncPolicyService.currentIdentity();
    if (!identity || !isRecordType(event.entityType) || event.tenantId !== identity.tenantId) {
      throw new Error('Incoming business document is not authorized by the active sync policy');
    }
    if (!this.policies.canReceive(event.entityType)) return 'DEFERRED';
    if (CENTRAL_ONLY_HR_ENTITY_TYPES.has(event.entityType) && event.dataScope !== 'TENANT') {
      throw new Error('Incoming HR operational data must use tenant scope.');
    }
    if (event.dataScope !== this.policies.get(event.entityType).dataScope) {
      throw new Error('Incoming business document is not authorized by the active sync policy');
    }
    if (event.operationType === 'DELETE') {
      const payload = event.payload;
      const payloadKeys = payload && typeof payload === 'object' && !Array.isArray(payload)
        ? Object.keys(payload)
        : [];
      const dataKeys = payloadKeys.filter((key) => key !== '__syncPublicationId');
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) ||
          dataKeys.length !== 1 || dataKeys[0] !== 'deleted' ||
          (payload as Record<string, unknown>).deleted !== true) {
        throw new Error('Incoming business document deletion marker is invalid');
      }
      this.db.executeTransaction((transaction) => {
        this.policies.recordRemote(transaction, event);
      });
      return;
    }
    if (event.operationType !== 'CREATE' && event.operationType !== 'UPDATE' && event.operationType !== 'UPSERT') {
      throw new Error('Incoming business document operation is invalid');
    }
    const envelope = event.payload as Record<string, unknown> | null;
    const publicationId = envelope?.__syncPublicationId;
    if (!envelope || typeof envelope !== 'object' || !envelope.record ||
        typeof envelope.record !== 'object' || Array.isArray(envelope.record) ||
        Object.keys(envelope).some((key) => key !== 'record' && key !== '__syncPublicationId') ||
        (publicationId !== undefined &&
          (typeof publicationId !== 'string' || publicationId.length > 128))) {
      throw new Error('Incoming business document snapshot is invalid');
    }
    const record = envelope.record as Record<string, unknown>;
    if (record.id !== event.entityId || record.entityType !== event.entityType ||
        !record.header || typeof record.header !== 'object' || Array.isArray(record.header) ||
        (record.header as Record<string, unknown>).id !== event.entityId ||
        !Array.isArray(record.lines) ||
        Object.keys(record).some((key) => !['id', 'entityType', 'header', 'lines'].includes(key)) ||
        record.lines.length > 10000) {
      throw new Error('Incoming business document identity or structure is invalid');
    }
    const spec = RECORD_SPECS[event.entityType];
    this.assertSnapshotFields(record.header as Record<string, unknown>, spec.headerColumns, 'header');
    for (const line of record.lines) {
      if (!line || typeof line !== 'object' || Array.isArray(line)) {
        throw new Error('Incoming business document contains an invalid line');
      }
      this.assertSnapshotFields(line as Record<string, unknown>, spec.lineColumns, 'line');
    }

    this.db.executeTransaction((transaction) => {
      this.policies.recordRemote(transaction, event);
    });
  }

  private readSnapshot(
    transaction: DatabaseManager,
    entityType: BusinessRecordType,
    entityId: string
  ): Record<string, unknown> | null {
    const spec = RECORD_SPECS[entityType];
    const headerColumns = this.availableColumns(transaction, spec.table, spec.headerColumns);
    const header = transaction.query<Record<string, unknown>>(
      `SELECT ${headerColumns.map((column) => `"${column}"`).join(', ')}
       FROM "${spec.table}" WHERE id=?`,
      [entityId]
    )[0];
    if (!header) return null;
    const lineColumns = this.availableColumns(transaction, spec.lineTable, spec.lineColumns);
    const lines = lineColumns.length === 0 ? [] : transaction.query<Record<string, unknown>>(
      `SELECT ${lineColumns.map((column) => `"${column}"`).join(', ')}
       FROM "${spec.lineTable}" WHERE "${spec.lineForeignKey}"=? ORDER BY rowid`,
      [entityId]
    );
    const record = { entityType, id: entityId, header, lines };
    const serialized = JSON.stringify(record);
    if (new TextEncoder().encode(serialized).length > 1024 * 1024) {
      throw new Error(`The ${entityType} snapshot exceeds the synchronization payload limit`);
    }
    return record;
  }

  private availableColumns(transaction: DatabaseManager, table: string, allowlist: string[]): string[] {
    const existing = new Set(
      transaction.query<{ name: string }>(`PRAGMA table_info("${table}")`).map((column) => column.name)
    );
    if (!existing.has('id')) throw new Error(`Synchronized table is unavailable: ${table}`);
    return allowlist.filter((column) => existing.has(column));
  }

  private assertSnapshotFields(
    value: Record<string, unknown>,
    allowedColumns: string[],
    label: string
  ): void {
    const allowed = new Set(allowedColumns.flatMap((column) => [
      column,
      column.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase()),
    ]));
    for (const [key, fieldValue] of Object.entries(value)) {
      if (!allowed.has(key) || !isPrimitive(fieldValue)) {
        throw new Error(`Incoming business document has an invalid ${label} field: ${key}`);
      }
    }
  }
}
