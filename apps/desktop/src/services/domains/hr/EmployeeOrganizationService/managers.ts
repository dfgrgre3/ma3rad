import { v4 as uuidv4 } from 'uuid';
import type { User } from '../../../../types/auth/identity';
import type {
  DepartmentApprovalStep,
  DepartmentManagerHistoryEntry,
  OrgServiceDeps,
} from './types';
import { audit, requireDepartment, requireManage, requireView } from './context';
import { getDepartments } from './departments';

export interface DepartmentEmployeeRow {
  id: string;
  name: string;
  jobTitle: string | null;
  role: string | null;
  managerEmployeeId: string | null;
  managerName: string | null;
  jobGradeId: string | null;
  costCenterId: string | null;
}

export function getDepartmentEmployees(
  deps: OrgServiceDeps,
  actor: User,
  departmentId: string
): DepartmentEmployeeRow[] {
  const { db, branchAccess } = deps;
  requireDepartment(deps, departmentId, actor);
  const branchId = branchAccess.getCurrentBranchId(actor);
  branchAccess.requireBranchAccess(branchId, actor);
  return db.query<any>(
    `SELECT e.id, COALESCE(e.name, e.full_name) AS name,
       e.job_title AS jobTitle, e.role,
       e.manager_employee_id AS managerEmployeeId,
       COALESCE(m.name, m.full_name) AS managerName,
       e.job_grade_id AS jobGradeId, e.cost_center_id AS costCenterId
     FROM employees e
     LEFT JOIN employees m ON m.id = e.manager_employee_id
     WHERE e.department_id = ? AND e.is_active = 1 AND (e.branch_id = ? OR e.branch_id IS NULL)
     ORDER BY e.name`,
    [departmentId, branchId]
  );
}

export function getManagerHistory(
  deps: OrgServiceDeps,
  actor: User,
  departmentId?: string
): DepartmentManagerHistoryEntry[] {
  const { db } = deps;
  requireView();
  const params: unknown[] = [];
  let where = '1 = 1';
  if (departmentId) {
    requireDepartment(deps, departmentId, actor);
    where = 'h.department_id = ?';
    params.push(departmentId);
  }
  return db.query<any>(
    `SELECT h.id, h.department_id AS departmentId, d.name AS departmentName,
       h.manager_employee_id AS managerEmployeeId,
       COALESCE(m.name, m.full_name) AS managerName,
       h.alternate_manager_employee_id AS alternateManagerEmployeeId,
       COALESCE(am.name, am.full_name) AS alternateManagerName,
       h.effective_date AS effectiveDate, h.notes, h.created_at AS createdAt
     FROM department_manager_history h
     LEFT JOIN departments d ON d.id = h.department_id
     LEFT JOIN employees m ON m.id = h.manager_employee_id
     LEFT JOIN employees am ON am.id = h.alternate_manager_employee_id
     WHERE ${where}
     ORDER BY h.effective_date DESC, h.created_at DESC`,
    params as any[]
  );
}

export function getApprovalChain(
  deps: OrgServiceDeps,
  actor: User,
  departmentId: string
): DepartmentApprovalStep[] {
  const { db } = deps;
  requireDepartment(deps, departmentId, actor);
  requireView();
  return db.query<any>(
    `SELECT c.id, c.department_id AS departmentId, c.step_order AS stepOrder,
       c.approver_employee_id AS approverEmployeeId,
       COALESCE(e.name, e.full_name) AS approverName
     FROM department_approval_chain c
     LEFT JOIN employees e ON e.id = c.approver_employee_id
     WHERE c.department_id = ?
     ORDER BY c.step_order`,
    [departmentId]
  );
}

/** Replace the ordered approval chain for a department. */
export function setApprovalChain(
  deps: OrgServiceDeps,
  actor: User,
  departmentId: string,
  approverEmployeeIds: string[]
): DepartmentApprovalStep[] {
  const { db } = deps;
  requireDepartment(deps, departmentId, actor);
  const manager = requireManage();
  const ids = [...new Set(approverEmployeeIds.filter(Boolean))];
  for (const employeeId of ids) {
    const employee = db.query<{ id: string }>(
      'SELECT id FROM employees WHERE id = ? AND is_active = 1', [employeeId]
    )[0];
    if (!employee) throw new Error('أحد المعتمدين المحددين غير موجود.');
  }
  db.executeTransaction((txn) => {
    txn.run('DELETE FROM department_approval_chain WHERE department_id = ?', [departmentId]);
    ids.forEach((employeeId, index) => {
      txn.run(
        `INSERT INTO department_approval_chain (id, department_id, step_order, approver_employee_id, created_by)
         VALUES (?, ?, ?, ?, ?)`,
        [`dac_${uuidv4().replace(/-/g, '').slice(0, 16)}`, departmentId, index + 1, employeeId, manager.id]
      );
    });
  });
  audit(deps, manager, 'تحديد تسلسل موافقات قسم', departmentId, { approverEmployeeIds: ids });
  return getApprovalChain(deps, actor, departmentId);
}

/** Departments + their managers + approval chains for the managers map tab. */
export function getManagerDirectory(
  deps: OrgServiceDeps,
  actor: User
): Array<{
  departmentId: string;
  departmentName: string;
  branchId: string | null;
  managerEmployeeId: string | null;
  managerName: string | null;
  alternateManagerEmployeeId: string | null;
  alternateManagerName: string | null;
  managerEffectiveDate: string | null;
  approvalChain: DepartmentApprovalStep[];
}> {
  const departments = getDepartments(deps, actor);
  return departments.map((dept) => ({
    departmentId: dept.id,
    departmentName: dept.name,
    branchId: dept.branchId,
    managerEmployeeId: dept.managerEmployeeId || null,
    managerName: dept.managerName || null,
    alternateManagerEmployeeId: dept.alternateManagerEmployeeId || null,
    alternateManagerName: dept.alternateManagerName || null,
    managerEffectiveDate: dept.managerEffectiveDate || null,
    approvalChain: getApprovalChain(deps, actor, dept.id),
  }));
}
