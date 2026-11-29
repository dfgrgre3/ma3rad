import type { DatabaseManager } from '../../../database/repositories/databaseManager';

export interface DepartmentApprovalChainStep {
  stepOrder: number;
  /** Employee approver (department chains). Optional for role-based template steps. */
  approverEmployeeId?: string | null;
  approverName: string | null;
  approverUserId: string | null;
  /** Role approver (chain templates). When set, any user holding this role may take the step. */
  approverRole?: string | null;
  approverKind?: 'ROLE' | 'EMPLOYEE';
  label?: string | null;
}

/** Department of the employee record linked to a user account, if any. */
export function resolveActorDepartmentId(
  db: DatabaseManager,
  userId: string
): string | null {
  return db.query<{ departmentId: string | null }>(
    `SELECT department_id AS departmentId FROM employees
     WHERE user_id = ? AND is_active = 1 AND department_id IS NOT NULL
     ORDER BY created_at LIMIT 1`,
    [userId]
  )[0]?.departmentId ?? null;
}

/** Ordered approval chain configured for a department (empty when none). */
export function loadDepartmentApprovalChain(
  db: DatabaseManager,
  departmentId: string
): DepartmentApprovalChainStep[] {
  return db.query<DepartmentApprovalChainStep>(
    `SELECT c.step_order AS stepOrder,
            c.approver_employee_id AS approverEmployeeId,
            COALESCE(e.name, e.full_name) AS approverName,
            e.user_id AS approverUserId
     FROM department_approval_chain c
     LEFT JOIN employees e ON e.id = c.approver_employee_id
     WHERE c.department_id = ?
     ORDER BY c.step_order`,
    [departmentId]
  );
}

/**
 * Resolves the approval chain that applies to the current actor: the chain of
 * the department the actor's employee record belongs to. Returns an empty
 * array when the actor has no employee record or the department has no chain.
 */
export function resolveActorApprovalChain(
  db: DatabaseManager,
  userId: string
): DepartmentApprovalChainStep[] {
  const departmentId = resolveActorDepartmentId(db, userId);
  return departmentId ? loadDepartmentApprovalChain(db, departmentId) : [];
}

/** Extracts a stored approval chain from an approval_requests payload. */
export function extractApprovalChainFromPayload(
  payload: string | null | undefined
): DepartmentApprovalChainStep[] {
  if (!payload) return [];
  try {
    const parsed = JSON.parse(payload) as {
      approvalChain?: DepartmentApprovalChainStep[];
      details?: { approvalChain?: DepartmentApprovalChainStep[] };
    };
    const chain = parsed.details?.approvalChain ?? parsed.approvalChain;
    return Array.isArray(chain)
      ? chain.filter((step) => step && (typeof step.approverEmployeeId === 'string' || typeof step.approverRole === 'string'))
      : [];
  } catch {
    return [];
  }
}

/**
 * Employee id of the user account, used to match a chain step's approver
 * against the deciding actor.
 */
export function resolveUserEmployeeId(
  db: DatabaseManager,
  userId: string
): string | null {
  return db.query<{ id: string }>(
    'SELECT id FROM employees WHERE user_id = ? AND is_active = 1 LIMIT 1',
    [userId]
  )[0]?.id ?? null;
}
