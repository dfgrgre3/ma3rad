import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuditService } from '../security/AuditService';

export type OnboardingStatus = 'IN_PROGRESS' | 'PENDING_REQUIREMENTS' | 'READY_FOR_WORK' | 'READY_WITH_EXCEPTION';

export type OnboardingTaskKey =
  | 'fileReview'
  | 'contractPrep'
  | 'attendanceReg'
  | 'cardIssue'
  | 'uniformDelivery'
  | 'ppeDelivery'
  | 'factoryTraining'
  | 'commencementApproval';

export type OnboardingTaskFlags = Record<OnboardingTaskKey, boolean>;

export interface WarehouseIssueRecord {
  id: string;
  issueNumber: string;
  warehouseName: string;
  itemName: string;
  category: 'زي عمل' | 'خوذة' | 'قفازات' | 'أحذية سلامة' | 'أخرى';
  quantity: number;
  deliveryDate: string;
  employeeAccount: string;
}

export interface ApprovedException {
  active: boolean;
  reason: string;
  approvedBy: string;
  approvedAt: string;
}

export interface OnboardingRecord {
  id: string;
  employeeCode: string;
  employeeName: string;
  startDate: string;
  department: string;
  jobTitle: string;
  supervisor: string;
  trainingPlan: string;
  missingDocuments: string[];
  safetyInstructionsSigned: boolean;
  internalRegulationsSigned: boolean;
  custodyRequired: boolean;
  custodyAcknowledged: boolean;
  tasks: OnboardingTaskFlags;
  warehouseIssues: WarehouseIssueRecord[];
  approvedException: ApprovedException | null;
  status: OnboardingStatus;
}

export interface OnboardingRecordInput {
  employeeCode?: string;
  employeeName: string;
  startDate: string;
  department: string;
  jobTitle?: string;
  supervisor?: string;
  trainingPlan?: string;
  custodyRequired?: boolean;
}

const EMPTY_TASKS: OnboardingTaskFlags = {
  fileReview: false,
  contractPrep: false,
  attendanceReg: false,
  cardIssue: false,
  uniformDelivery: false,
  ppeDelivery: false,
  factoryTraining: false,
  commencementApproval: false,
};

const VALID_STATUSES = new Set<OnboardingStatus>([
  'IN_PROGRESS',
  'PENDING_REQUIREMENTS',
  'READY_FOR_WORK',
  'READY_WITH_EXCEPTION',
]);

function parseJsonArray<T>(raw: unknown, fallback: T[]): T[] {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return Array.isArray(value) ? (value as T[]) : fallback;
  } catch {
    return fallback;
  }
}

function parseJsonObject<T extends object>(raw: unknown, fallback: T): T {
  try {
    const value = typeof raw === 'string' ? JSON.parse(raw) : raw;
    return value && typeof value === 'object' && !Array.isArray(value) ? ({ ...fallback, ...(value as object) } as T) : fallback;
  } catch {
    return fallback;
  }
}

function mapRow(row: any): OnboardingRecord {
  return {
    id: row.id,
    employeeCode: row.employee_code,
    employeeName: row.employee_name,
    startDate: row.start_date,
    department: row.department ?? '',
    jobTitle: row.job_title ?? '',
    supervisor: row.supervisor ?? '',
    trainingPlan: row.training_plan ?? '',
    missingDocuments: parseJsonArray<string>(row.missing_documents, []),
    safetyInstructionsSigned: Number(row.safety_instructions_signed) === 1,
    internalRegulationsSigned: Number(row.internal_regulations_signed) === 1,
    custodyRequired: Number(row.custody_required) === 1,
    custodyAcknowledged: Number(row.custody_acknowledged) === 1,
    tasks: { ...EMPTY_TASKS, ...parseJsonObject<Partial<OnboardingTaskFlags>>(row.tasks, {}) },
    warehouseIssues: parseJsonArray<WarehouseIssueRecord>(row.warehouse_issues, []),
    approvedException: row.approved_exception
      ? parseJsonObject<ApprovedException>(row.approved_exception, {
          active: false,
          reason: '',
          approvedBy: '',
          approvedAt: '',
        })
      : null,
    status: VALID_STATUSES.has(row.status) ? row.status : 'IN_PROGRESS',
  };
}

function toParams(rec: OnboardingRecord): unknown[] {
  return [
    rec.id,
    rec.employeeCode,
    rec.employeeName,
    rec.startDate,
    rec.department,
    rec.jobTitle,
    rec.supervisor,
    rec.trainingPlan,
    JSON.stringify(rec.missingDocuments),
    rec.safetyInstructionsSigned ? 1 : 0,
    rec.internalRegulationsSigned ? 1 : 0,
    rec.custodyRequired ? 1 : 0,
    rec.custodyAcknowledged ? 1 : 0,
    JSON.stringify(rec.tasks),
    JSON.stringify(rec.warehouseIssues),
    rec.approvedException ? JSON.stringify(rec.approvedException) : null,
    rec.status,
  ];
}

const SELECT_COLUMNS = `id, employee_code, employee_name, start_date, department, job_title,
  supervisor, training_plan, missing_documents, safety_instructions_signed,
  internal_regulations_signed, custody_required, custody_acknowledged, tasks,
  warehouse_issues, approved_exception, status`;

/**
 * EmployeeOnboardingBoardService — persistence for the onboarding board page.
 * Each record tracks one onboarding candidate through the mandatory checklist,
 * warehouse issues, signed documents, custody acknowledgement and the final
 * commencement approval.
 */
export class EmployeeOnboardingBoardService {
  private db = DatabaseManager.getInstance();
  private audit = new AuditService();

  public list(): OnboardingRecord[] {
    return this.db
      .query<any>(`SELECT ${SELECT_COLUMNS} FROM hr_onboarding_records ORDER BY created_at DESC, start_date DESC`)
      .map(mapRow);
  }

  /** Sequential warehouse issue number (e.g. ISS-PPE-2026-000007). */
  public nextIssueNumber(): string {
    return this.db.nextNumber('ISS-PPE');
  }

  public get(id: string): OnboardingRecord | null {
    const row = this.db.query<any>(`SELECT ${SELECT_COLUMNS} FROM hr_onboarding_records WHERE id = ?`, [id])[0];
    return row ? mapRow(row) : null;
  }

  public create(input: OnboardingRecordInput): OnboardingRecord {
    const employeeName = String(input.employeeName || '').trim();
    if (!employeeName) throw new Error('اسم الموظف مطلوب.');
    const id = `onb_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
    const record: OnboardingRecord = {
      id,
      employeeCode: String(input.employeeCode || '').trim() || this.db.nextNumber('EMP'),
      employeeName,
      startDate: input.startDate || new Date().toISOString().slice(0, 10),
      department: String(input.department || '').trim(),
      jobTitle: String(input.jobTitle || '').trim() || 'موظف جديد',
      supervisor: String(input.supervisor || '').trim() || 'غير محدد',
      trainingPlan: String(input.trainingPlan || '').trim(),
      missingDocuments: ['صورة البطاقة', 'مسوغات التعيين'],
      safetyInstructionsSigned: false,
      internalRegulationsSigned: false,
      custodyRequired: Boolean(input.custodyRequired),
      custodyAcknowledged: !input.custodyRequired,
      tasks: { ...EMPTY_TASKS },
      warehouseIssues: [],
      approvedException: null,
      status: 'IN_PROGRESS',
    };
    this.db.run(
      `INSERT INTO hr_onboarding_records
        (id, employee_code, employee_name, start_date, department, job_title, supervisor,
         training_plan, missing_documents, safety_instructions_signed, internal_regulations_signed,
         custody_required, custody_acknowledged, tasks, warehouse_issues, approved_exception, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      toParams(record)
    );
    this.audit.log({
      action: 'HR_ONBOARDING_CREATED',
      module: 'HR',
      recordId: id,
      newValues: JSON.stringify({ employeeCode: record.employeeCode, employeeName: record.employeeName }),
    });
    return record;
  }

  /** Persists the full record after a page-level mutation. */
  public save(record: OnboardingRecord): OnboardingRecord {
    const existing = this.get(record.id);
    if (!existing) throw new Error('سجل التهيئة غير موجود.');
    this.db.run(
      `UPDATE hr_onboarding_records SET
        employee_code = ?, employee_name = ?, start_date = ?, department = ?, job_title = ?,
        supervisor = ?, training_plan = ?, missing_documents = ?, safety_instructions_signed = ?,
        internal_regulations_signed = ?, custody_required = ?, custody_acknowledged = ?,
        tasks = ?, warehouse_issues = ?, approved_exception = ?, status = ?,
        updated_at = CURRENT_TIMESTAMP
       WHERE id = ?`,
      [...toParams(record).slice(1), record.id]
    );
    this.audit.log({
      action: 'HR_ONBOARDING_UPDATED',
      module: 'HR',
      recordId: record.id,
      oldValues: JSON.stringify({ status: existing.status }),
      newValues: JSON.stringify({ status: record.status }),
    });
    return this.get(record.id) ?? record;
  }
}

export const employeeOnboardingBoardService = new EmployeeOnboardingBoardService();
