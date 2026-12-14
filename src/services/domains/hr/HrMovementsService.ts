import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { BusinessRecordSyncService } from '../../../sync/BusinessRecordSyncService';

export type MovementType =
  | 'DEPT_TRANSFER'
  | 'DIV_TRANSFER'
  | 'FACTORY_TRANSFER'
  | 'PROMOTION'
  | 'TITLE_CHANGE'
  | 'TEMP_ASSIGNMENT'
  | 'MANAGER_CHANGE'
  | 'GRADE_CHANGE'
  | 'COST_CENTER_CHANGE'
  | 'SHIFT_CHANGE';

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  DEPT_TRANSFER:      'نقل بين الأقسام',
  DIV_TRANSFER:       'نقل بين الإدارات',
  FACTORY_TRANSFER:   'نقل بين المصانع',
  PROMOTION:          'ترقية',
  TITLE_CHANGE:       'تغيير مسمى وظيفي',
  TEMP_ASSIGNMENT:    'تكليف مؤقت',
  MANAGER_CHANGE:     'تغيير المدير المباشر',
  GRADE_CHANGE:       'تغيير الدرجة الوظيفية',
  COST_CENTER_CHANGE: 'تغيير مركز التكلفة',
  SHIFT_CHANGE:       'تغيير الوردية الدائمة',
};

export type MovementStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXECUTED'
  | 'CANCELLED';

export const MOVEMENT_STATUS_LABELS: Record<MovementStatus, string> = {
  DRAFT:            'مسودة',
  PENDING_APPROVAL: 'بانتظار الاعتماد',
  APPROVED:         'معتمدة',
  REJECTED:         'مرفوضة',
  EXECUTED:         'منفذة',
  CANCELLED:        'ملغاة',
};

export interface JobMovement {
  id: string;
  movementNo: string;
  employeeId: string;
  movementType: MovementType;

  // Current affiliation
  currentDepartment: string;
  currentDivision: string;
  currentFactory: string;
  currentJobTitle: string;
  currentGrade: string;
  currentCostCenter: string;
  currentShift: string;
  currentManager: string;
  currentSalary: number;

  // New affiliation
  newDepartment: string;
  newDivision: string;
  newFactory: string;
  newJobTitle: string;
  newGrade: string;
  newCostCenter: string;
  newShift: string;
  newManager: string;
  newSalary: number;

  reason: string;
  requestDate: string;
  effectiveDate: string;
  requestedBy: string;
  approvedBy: string | null;
  approvedAt: string | null;
  rejectionReason: string | null;
  executedAt: string | null;
  status: MovementStatus;
  createdAt: string;
}

export class HrMovementsService {
  private static db = DatabaseManager.getInstance();
  private static initialized = false;

  private static ensureTables(): void {
    if (this.initialized) return;
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_job_movements (
      id TEXT PRIMARY KEY,
      movement_no TEXT NOT NULL,
      employee_id TEXT NOT NULL,
      movement_type TEXT NOT NULL,
      current_department TEXT,
      current_division TEXT,
      current_factory TEXT,
      current_job_title TEXT,
      current_grade TEXT,
      current_cost_center TEXT,
      current_shift TEXT,
      current_manager TEXT,
      current_salary REAL DEFAULT 0,
      new_department TEXT,
      new_division TEXT,
      new_factory TEXT,
      new_job_title TEXT,
      new_grade TEXT,
      new_cost_center TEXT,
      new_shift TEXT,
      new_manager TEXT,
      new_salary REAL DEFAULT 0,
      reason TEXT,
      request_date TEXT NOT NULL,
      effective_date TEXT NOT NULL,
      requested_by TEXT NOT NULL,
      approved_by TEXT,
      approved_at TEXT,
      rejection_reason TEXT,
      executed_at TEXT,
      status TEXT DEFAULT 'DRAFT',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    this.initialized = true;
  }

  private static requireView() {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['ui.employees.employees.view', 'employees.payroll.view', 'employees.payroll.manage']);
    return actor;
  }

  private static requireManage() {
    const actor = AuthService.requireAuth();
    ModuleRegistryService.assertModuleEnabled('hr');
    PermissionService.require(actor, 'employees.payroll.manage');
    return actor;
  }

  private static mapRow(r: any): JobMovement {
    return {
      id: r.id,
      movementNo: r.movementNo,
      employeeId: r.employeeId,
      movementType: r.movementType as MovementType,
      currentDepartment: r.currentDepartment || '',
      currentDivision: r.currentDivision || '',
      currentFactory: r.currentFactory || '',
      currentJobTitle: r.currentJobTitle || '',
      currentGrade: r.currentGrade || '',
      currentCostCenter: r.currentCostCenter || '',
      currentShift: r.currentShift || '',
      currentManager: r.currentManager || '',
      currentSalary: Number(r.currentSalary) || 0,
      newDepartment: r.newDepartment || '',
      newDivision: r.newDivision || '',
      newFactory: r.newFactory || '',
      newJobTitle: r.newJobTitle || '',
      newGrade: r.newGrade || '',
      newCostCenter: r.newCostCenter || '',
      newShift: r.newShift || '',
      newManager: r.newManager || '',
      newSalary: Number(r.newSalary) || 0,
      reason: r.reason || '',
      requestDate: r.requestDate,
      effectiveDate: r.effectiveDate,
      requestedBy: r.requestedBy,
      approvedBy: r.approvedBy || null,
      approvedAt: r.approvedAt || null,
      rejectionReason: r.rejectionReason || null,
      executedAt: r.executedAt || null,
      status: r.status as MovementStatus,
      createdAt: r.createdAt,
    };
  }

  static getMovements(employeeId?: string): JobMovement[] {
    this.requireView();
    this.ensureTables();
    const params: any[] = [];
    const where = employeeId ? 'WHERE employee_id = ?' : '';
    if (employeeId) params.push(employeeId);
    return this.db.query<any>(`SELECT * FROM hr_job_movements ${where} ORDER BY request_date DESC`, params).map(this.mapRow);
  }

  static createMovement(input: Omit<JobMovement, 'id' | 'movementNo' | 'approvedBy' | 'approvedAt' | 'rejectionReason' | 'executedAt' | 'status' | 'createdAt'>): JobMovement {
    const actor = this.requireManage();
    this.ensureTables();
    const count = (this.db.query<any>(`SELECT COUNT(*) as c FROM hr_job_movements`)[0]?.c || 0) + 1;
    const movementNo = `MOV-${new Date().getFullYear()}-${String(count).padStart(4, '0')}`;
    const id = `mov_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_job_movements (
        id, movement_no, employee_id, movement_type,
        current_department, current_division, current_factory, current_job_title, current_grade, current_cost_center, current_shift, current_manager, current_salary,
        new_department, new_division, new_factory, new_job_title, new_grade, new_cost_center, new_shift, new_manager, new_salary,
        reason, request_date, effective_date, requested_by, status
      ) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [
        id, movementNo, input.employeeId, input.movementType,
        input.currentDepartment, input.currentDivision, input.currentFactory, input.currentJobTitle, input.currentGrade, input.currentCostCenter, input.currentShift, input.currentManager, input.currentSalary,
        input.newDepartment, input.newDivision, input.newFactory, input.newJobTitle, input.newGrade, input.newCostCenter, input.newShift, input.newManager, input.newSalary,
        input.reason, input.requestDate, input.effectiveDate, actor.fullName, 'DRAFT',
      ]
    );
    return this.getMovements(input.employeeId).find((m) => m.id === id)!;
  }

  static submitForApproval(id: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_job_movements SET status = 'PENDING_APPROVAL' WHERE id = ? AND status = 'DRAFT'`, [id]);
  }

  static approve(id: string): void {
    const actor = this.requireManage();
    this.ensureTables();
    this.db.run(
      `UPDATE hr_job_movements SET status = 'APPROVED', approved_by = ?, approved_at = ? WHERE id = ? AND status = 'PENDING_APPROVAL'`,
      [actor.fullName, new Date().toISOString().slice(0, 10), id]
    );
  }

  static reject(id: string, reason: string): void {
    const actor = this.requireManage();
    this.ensureTables();
    this.db.run(
      `UPDATE hr_job_movements SET status = 'REJECTED', approved_by = ?, rejection_reason = ? WHERE id = ?`,
      [actor.fullName, reason, id]
    );
  }

  static setEffectiveDate(id: string, effectiveDate: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_job_movements SET effective_date = ? WHERE id = ?`, [effectiveDate, id]);
  }

  /**
   * Apply schema-backed employee fields and mark the movement as executed.
   */
  static execute(id: string): JobMovement {
    const actor = this.requireManage();
    this.ensureTables();
    const mov = this.getMovements().find((m) => m.id === id);
    if (!mov) throw new Error('الحركة الوظيفية غير موجودة');
    if (mov.status !== 'APPROVED') throw new Error('يجب اعتماد الحركة قبل تنفيذها');

    const unsupportedFields = [
      mov.newDivision && 'الإدارة',
      mov.newFactory && 'المصنع',
      mov.newShift && 'الوردية',
    ].filter((field): field is string => Boolean(field));
    if (unsupportedFields.length) {
      throw new Error(`تعذر تنفيذ الحركة؛ الحقول التالية غير مدعومة بعد: ${unsupportedFields.join('، ')}.`);
    }

    const updates: Array<{ assignment: string; value: string | number }> = [];
    if (mov.newJobTitle) {
      updates.push({ assignment: 'job_title = ?', value: mov.newJobTitle });
      updates.push({ assignment: 'role = ?', value: mov.newJobTitle });
    }
    if (mov.newDepartment) updates.push({ assignment: 'department_id = ?', value: mov.newDepartment });
    if (mov.newManager) updates.push({ assignment: 'manager_employee_id = ?', value: mov.newManager });
    if (mov.newGrade) updates.push({ assignment: 'job_grade_id = ?', value: mov.newGrade });
    if (mov.newCostCenter) updates.push({ assignment: 'cost_center_id = ?', value: mov.newCostCenter });
    if (mov.newSalary > 0) updates.push({ assignment: 'base_salary = ROUND(?*100)', value: mov.newSalary });
    if (!updates.length) throw new Error('لا تحتوي الحركة على حقول يمكن تطبيقها.');
    if (!this.db.query<{ id: string }>('SELECT id FROM employees WHERE id = ?', [mov.employeeId]).length) {
      throw new Error('الموظف المرتبط بالحركة غير موجود.');
    }

    this.db.executeTransaction((txnDb) => {
      txnDb.run(
        `UPDATE employees SET ${updates.map(({ assignment }) => assignment).join(', ')},
           updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
        [...updates.map(({ value }) => value), mov.employeeId]
      );
      new BusinessRecordSyncService(txnDb).capture(txnDb, 'hr_employee', mov.employeeId, 'UPDATE');
      txnDb.run(
        `UPDATE hr_job_movements
         SET status = 'EXECUTED', executed_at = ?, approved_by = COALESCE(approved_by, ?)
         WHERE id = ? AND status = 'APPROVED'`,
        [new Date().toISOString().slice(0, 10), actor.fullName, id]
      );
      if (txnDb.query<{ changes: number }>('SELECT changes() AS changes')[0]?.changes !== 1) {
        throw new Error('تغيرت حالة الحركة قبل إتمام التنفيذ؛ أعد المحاولة.');
      }
    });
    return this.getMovements(mov.employeeId).find((m) => m.id === id)!;
  }

  static cancel(id: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_job_movements SET status = 'CANCELLED' WHERE id = ? AND status NOT IN ('EXECUTED')`, [id]);
  }
}
