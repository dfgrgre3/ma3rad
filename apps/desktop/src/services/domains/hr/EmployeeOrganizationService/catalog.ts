import { v4 as uuidv4 } from 'uuid';
import type { User } from '../../../../types/auth/identity';
import type {
  EmployeeCostCenter,
  EmployeeJobGrade,
  EmployeeJobTitle,
  EmployeeJobTitleRow,
  OrgServiceDeps,
} from './types';
import { audit, requireDepartment } from './context';

const JOB_TITLE_SELECT = `
  SELECT jt.id, jt.department_id AS departmentId, jt.title, jt.is_active AS isActive,
    jt.code, jt.title_en AS titleEn, jt.grade_id AS gradeId, g.name AS gradeName,
    jt.manager_employee_id AS managerEmployeeId,
    COALESCE(m.name, m.full_name) AS managerName,
    jt.description, jt.skills, jt.qualifications, jt.experience_years AS experienceYears,
    jt.min_salary / 100.0 AS minSalary, jt.max_salary / 100.0 AS maxSalary,
    COALESCE(jt.required_headcount, 0) AS requiredHeadcount, jt.permission_level AS permissionLevel,
    (SELECT COUNT(*) FROM employees e WHERE (e.job_title = jt.title OR e.role = jt.title) AND e.is_active = 1) AS employeeCount
  FROM employee_job_titles jt
  LEFT JOIN departments d ON d.id = jt.department_id
  LEFT JOIN job_grades g ON g.id = jt.grade_id
  LEFT JOIN employees m ON m.id = jt.manager_employee_id
`;

export function getJobTitles(
  deps: OrgServiceDeps,
  actor: User,
  departmentId?: string
): EmployeeJobTitle[] {
  const { db, branchAccess, departmentAccess } = deps;
  const branchId = branchAccess.getCurrentBranchId(actor);
  branchAccess.requireBranchAccess(branchId, actor);
  if (departmentId) requireDepartment(deps, departmentId, actor);
  const departmentScope = departmentAccess.sqlScope('d.id', actor);
  return db.query<EmployeeJobTitleRow>(
    `${JOB_TITLE_SELECT}
     WHERE jt.is_active = 1 AND (jt.department_id = ? OR jt.department_id IS NULL)
       AND (d.branch_id = ? OR d.branch_id IS NULL OR jt.department_id IS NULL)
       AND (jt.department_id IS NULL OR ${departmentScope.clause})
     ORDER BY jt.title`,
    [departmentId || '', branchId, ...departmentScope.params]
  ).map((row) => ({ ...row, isActive: Boolean(row.isActive) }));
}

export interface JobTitleInput {
  title: string;
  departmentId?: string | null;
  code?: string | null;
  titleEn?: string | null;
  gradeId?: string | null;
  managerEmployeeId?: string | null;
  description?: string | null;
  skills?: string | null;
  qualifications?: string | null;
  experienceYears?: number | null;
  minSalary?: number | null;
  maxSalary?: number | null;
  requiredHeadcount?: number | null;
  permissionLevel?: string | null;
}

function validateJobTitleInput(deps: OrgServiceDeps, actor: User, input: JobTitleInput, departmentId: string | null): void {
  const title = input.title?.trim();
  if (!title) throw new Error('المسمى الوظيفي مطلوب.');
  if (title.length > 100) throw new Error('المسمى الوظيفي لا يتجاوز 100 حرف.');
  if (departmentId) requireDepartment(deps, departmentId, actor);
  if (input.gradeId) {
    const grade = deps.db.query<{ id: string }>(
      'SELECT id FROM job_grades WHERE id = ? AND is_active = 1', [input.gradeId]
    )[0];
    if (!grade) throw new Error('الدرجة الوظيفية المحددة غير موجودة.');
  }
  if (input.managerEmployeeId) {
    const manager = deps.db.query<{ id: string }>(
      'SELECT id FROM employees WHERE id = ? AND is_active = 1', [input.managerEmployeeId]
    )[0];
    if (!manager) throw new Error('المدير المباشر المحدد غير موجود.');
  }
}

export function createJobTitle(
  deps: OrgServiceDeps,
  actor: User,
  input: JobTitleInput
): EmployeeJobTitle {
  const { db } = deps;
  const departmentId = input.departmentId || null;
  validateJobTitleInput(deps, actor, input, departmentId);
  const title = input.title.trim();
  const existing = db.query<{ id: string }>(
    `SELECT id FROM employee_job_titles
     WHERE COALESCE(department_id, '') = COALESCE(?, '') AND lower(title) = lower(?)`,
    [departmentId, title]
  )[0];
  if (existing) throw new Error('هذا المسمى الوظيفي مسجل بالفعل.');
  const id = `job_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  db.run(
    `INSERT INTO employee_job_titles
       (id, department_id, title, code, title_en, grade_id, manager_employee_id,
        description, skills, qualifications, experience_years, min_salary, max_salary,
        required_headcount, permission_level, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ?, ?, ?)`,
    [id, departmentId, title,
     input.code?.trim() || null, input.titleEn?.trim() || null, input.gradeId || null,
     input.managerEmployeeId || null, input.description?.trim() || null,
     input.skills?.trim() || null, input.qualifications?.trim() || null,
     input.experienceYears ?? null,
     Math.max(0, Number(input.minSalary) || 0), Math.max(0, Number(input.maxSalary) || 0),
     Math.max(0, Number(input.requiredHeadcount) || 0),
     input.permissionLevel?.trim() || null, actor.id]
  );
  audit(deps, actor, 'إضافة مسمى وظيفي', id, { title, departmentId });
  return getJobTitles(deps, actor).find((row) => row.id === id)
    ?? { id, title, departmentId, isActive: true };
}

export function updateJobTitle(
  deps: OrgServiceDeps,
  actor: User,
  id: string,
  titleValue: string
): EmployeeJobTitle {
  const { db } = deps;
  const existing = db.query<EmployeeJobTitleRow>(
    `SELECT id, department_id AS departmentId, title, is_active AS isActive
     FROM employee_job_titles WHERE id = ? AND is_active = 1`,
    [id]
  )[0];
  if (!existing) throw new Error('المسمى الوظيفي غير موجود أو غير نشط.');
  if (existing.departmentId) requireDepartment(deps, existing.departmentId, actor);
  const title = titleValue?.trim();
  if (!title) throw new Error('المسمى الوظيفي مطلوب.');
  if (title.length > 100) throw new Error('المسمى الوظيفي لا يتجاوز 100 حرف.');
  if (db.query(
    `SELECT id FROM employee_job_titles
     WHERE id != ? AND COALESCE(department_id, '') = COALESCE(?, '')
       AND lower(title) = lower(?)`,
    [id, existing.departmentId, title]
  ).length) throw new Error('هذا المسمى الوظيفي مسجل بالفعل.');
  db.run(
    'UPDATE employee_job_titles SET title = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?',
    [title, id]
  );
  audit(deps, actor, 'تعديل مسمى وظيفي', id, { title });
  return { ...existing, title, isActive: Boolean(existing.isActive) };
}

/** Update any subset of the extended job-title profile fields. */
export function updateJobTitleDetails(
  deps: OrgServiceDeps,
  actor: User,
  id: string,
  patch: Partial<JobTitleInput>
): EmployeeJobTitle {
  const { db } = deps;
  const existing = db.query<EmployeeJobTitleRow>(
    `SELECT id, department_id AS departmentId, title, is_active AS isActive
     FROM employee_job_titles WHERE id = ? AND is_active = 1`,
    [id]
  )[0];
  if (!existing) throw new Error('المسمى الوظيفي غير موجود أو غير نشط.');
  const departmentId = patch.departmentId === undefined ? existing.departmentId : (patch.departmentId || null);
  validateJobTitleInput(deps, actor, {
    title: patch.title ?? existing.title,
    departmentId,
    gradeId: patch.gradeId === undefined ? undefined : patch.gradeId,
    managerEmployeeId: patch.managerEmployeeId === undefined ? undefined : patch.managerEmployeeId,
  } as JobTitleInput, departmentId);
  if (patch.title !== undefined) {
    const title = patch.title.trim();
    if (db.query(
      `SELECT id FROM employee_job_titles
       WHERE id != ? AND COALESCE(department_id, '') = COALESCE(?, '')
         AND lower(title) = lower(?)`,
      [id, departmentId, title]
    ).length) throw new Error('هذا المسمى الوظيفي مسجل بالفعل.');
  }
  const fields: string[] = [];
  const params: unknown[] = [];
  const push = (column: string, value: unknown) => { fields.push(`${column} = ?`); params.push(value); };
  if (patch.title !== undefined) push('title', patch.title.trim());
  if (patch.departmentId !== undefined) push('department_id', patch.departmentId || null);
  if (patch.code !== undefined) push('code', patch.code?.trim() || null);
  if (patch.titleEn !== undefined) push('title_en', patch.titleEn?.trim() || null);
  if (patch.gradeId !== undefined) push('grade_id', patch.gradeId || null);
  if (patch.managerEmployeeId !== undefined) push('manager_employee_id', patch.managerEmployeeId || null);
  if (patch.description !== undefined) push('description', patch.description?.trim() || null);
  if (patch.skills !== undefined) push('skills', patch.skills?.trim() || null);
  if (patch.qualifications !== undefined) push('qualifications', patch.qualifications?.trim() || null);
  if (patch.experienceYears !== undefined) push('experience_years', patch.experienceYears ?? null);
  if (patch.minSalary !== undefined) push('min_salary', Math.round((Number(patch.minSalary) || 0) * 100));
  if (patch.maxSalary !== undefined) push('max_salary', Math.round((Number(patch.maxSalary) || 0) * 100));
  if (patch.requiredHeadcount !== undefined) push('required_headcount', Math.max(0, Number(patch.requiredHeadcount) || 0));
  if (patch.permissionLevel !== undefined) push('permission_level', patch.permissionLevel?.trim() || null);
  if (!fields.length) return getJobTitles(deps, actor).find((row) => row.id === id)!;
  fields.push('updated_at = CURRENT_TIMESTAMP');
  params.push(id);
  db.run(`UPDATE employee_job_titles SET ${fields.join(', ')} WHERE id = ?`, params as any[]);
  audit(deps, actor, 'تعديل ملف وظيفة', id, patch);
  return getJobTitles(deps, actor).find((row) => row.id === id)!;
}

export function deactivateJobTitle(deps: OrgServiceDeps, actor: User, id: string): void {
  const { db } = deps;
  const title = db.query<{ departmentId: string | null }>(
    'SELECT department_id AS departmentId FROM employee_job_titles WHERE id = ? AND is_active = 1',
    [id]
  )[0];
  if (!title) throw new Error('المسمى الوظيفي غير موجود أو غير نشط.');
  if (title.departmentId) requireDepartment(deps, title.departmentId, actor);
  db.run('UPDATE employee_job_titles SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
  audit(deps, actor, 'تعطيل مسمى وظيفي', id, {});
}

export function getJobGrades(
  deps: OrgServiceDeps,
  actor: User,
  branchId = deps.branchAccess.getCurrentBranchId()
): EmployeeJobGrade[] {
  const { db, branchAccess } = deps;
  branchAccess.requireBranchAccess(branchId, actor);
  return db.query<any>(`
    SELECT id, branch_id AS branchId, name, level, min_salary / 100.0 AS minSalary, max_salary / 100.0 AS maxSalary,
      description, is_active AS isActive
    FROM job_grades
    WHERE is_active = 1 AND (branch_id = ? OR branch_id IS NULL)
    ORDER BY level, name
  `, [branchId]).map((row) => ({
    id: row.id,
    branchId: row.branchId || null,
    name: row.name,
    level: Number(row.level) || 1,
    minSalary: Number(row.minSalary) || 0,
    maxSalary: Number(row.maxSalary) || 0,
    description: row.description || null,
    isActive: Boolean(row.isActive),
  }));
}

export function createJobGrade(
  deps: OrgServiceDeps,
  actor: User,
  input: {
    name: string; branchId?: string; level?: number; minSalary?: number; maxSalary?: number; description?: string;
  }
): EmployeeJobGrade {
  const { db, branchAccess } = deps;
  const name = input.name?.trim();
  if (!name) throw new Error('اسم الدرجة الوظيفية مطلوب.');
  const branchId = input.branchId || branchAccess.getCurrentBranchId(actor);
  branchAccess.requireBranchAccess(branchId, actor);
  const id = `grade_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  db.run(
    `INSERT INTO job_grades (id, branch_id, company_id, name, level, min_salary, max_salary, description)
     VALUES (?, ?, (SELECT company_id FROM branches WHERE id = ?), ?, ?, ROUND(?*100), ROUND(?*100), ?)`,
    [id, branchId, branchId, name, Math.max(1, Number(input.level) || 1),
     Math.max(0, Number(input.minSalary) || 0), Math.max(0, Number(input.maxSalary) || 0),
     input.description?.trim() || null]
  );
  audit(deps, actor, 'إضافة درجة وظيفية', id, { name, branchId });
  return getJobGrades(deps, actor, branchId).find((row) => row.id === id)!;
}

export function deactivateJobGrade(deps: OrgServiceDeps, actor: User, id: string): void {
  const { db } = deps;
  db.run('UPDATE job_grades SET is_active = 0, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [id]);
  audit(deps, actor, 'تعطيل درجة وظيفية', id, {});
}

const COST_CENTER_SELECT = `
  SELECT cc.id, cc.branch_id AS branchId, cc.code, cc.name, cc.is_active AS isActive,
    cc.department_id AS departmentId, d.name AS departmentName,
    cc.manager_id AS managerId, u.full_name AS managerName, cc.description
  FROM cost_centers cc
  LEFT JOIN departments d ON d.id = cc.department_id
  LEFT JOIN users u ON u.id = cc.manager_id
`;

export function getCostCenters(
  deps: OrgServiceDeps,
  actor: User,
  branchId = deps.branchAccess.getCurrentBranchId()
): EmployeeCostCenter[] {
  const { db, branchAccess } = deps;
  branchAccess.requireBranchAccess(branchId, actor);
  return db.query<any>(
    `${COST_CENTER_SELECT}
     WHERE cc.is_active = 1 AND (cc.branch_id = ? OR cc.branch_id IS NULL)
     ORDER BY cc.code, cc.name`,
    [branchId]
  ).map((row) => ({ ...row, isActive: Boolean(row.isActive) }));
}

export interface CostCenterInput {
  code: string;
  name: string;
  branchId?: string;
  siteId?: string;
  departmentId?: string | null;
  managerId?: string | null;
  description?: string | null;
}

export function createCostCenter(
  deps: OrgServiceDeps,
  actor: User,
  input: CostCenterInput
): EmployeeCostCenter {
  const { db, branchAccess } = deps;
  const code = input.code?.trim();
  const name = input.name?.trim();
  if (!code) throw new Error('رمز مركز التكلفة مطلوب.');
  if (!name) throw new Error('اسم مركز التكلفة مطلوب.');
  if (input.departmentId) requireDepartment(deps, input.departmentId, actor);
  const branchId = input.branchId || branchAccess.getCurrentBranchId(actor);
  branchAccess.requireBranchAccess(branchId, actor);
  const id = `cc_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
  db.run(
    `INSERT INTO cost_centers (id, branch_id, code, name, department_id, manager_id, description, site_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, branchId, code, name, input.departmentId || null, input.managerId || null,
     input.description?.trim() || null, input.siteId?.trim() || null]
  );
  audit(deps, actor, 'إضافة مركز تكلفة', id, { code, name, branchId });
  return getCostCenters(deps, actor, branchId).find((row) => row.id === id)!;
}

export function updateCostCenter(
  deps: OrgServiceDeps,
  actor: User,
  id: string,
  patch: Partial<CostCenterInput>
): EmployeeCostCenter {
  const { db } = deps;
  const existing = db.query<{ id: string; branchId: string | null }>(
    'SELECT id, branch_id AS branchId FROM cost_centers WHERE id = ? AND is_active = 1',
    [id]
  )[0];
  if (!existing) throw new Error('مركز التكلفة غير موجود أو غير نشط.');
  if (existing.branchId) deps.branchAccess.requireBranchAccess(existing.branchId, actor);
  if (patch.departmentId) requireDepartment(deps, patch.departmentId, actor);
  const fields: string[] = [];
  const params: unknown[] = [];
  if (patch.code !== undefined) {
    const code = patch.code.trim();
    if (!code) throw new Error('رمز مركز التكلفة مطلوب.');
    fields.push('code = ?'); params.push(code);
  }
  if (patch.name !== undefined) {
    const name = patch.name.trim();
    if (!name) throw new Error('اسم مركز التكلفة مطلوب.');
    fields.push('name = ?'); params.push(name);
  }
  if (patch.departmentId !== undefined) { fields.push('department_id = ?'); params.push(patch.departmentId || null); }
  if (patch.managerId !== undefined) { fields.push('manager_id = ?'); params.push(patch.managerId || null); }
  if (patch.description !== undefined) { fields.push('description = ?'); params.push(patch.description?.trim() || null); }
  if (!fields.length) return getCostCenters(deps, actor).find((row) => row.id === id)!;
  fields.push('updated_at = CURRENT_TIMESTAMP');
  params.push(id);
  db.run(`UPDATE cost_centers SET ${fields.join(', ')} WHERE id = ?`, params as any[]);
  audit(deps, actor, 'تعديل مركز تكلفة', id, patch);
  return getCostCenters(deps, actor).find((row) => row.id === id)!;
}

export function deactivateCostCenter(deps: OrgServiceDeps, actor: User, id: string): void {
  const { db } = deps;
  db.run('UPDATE cost_centers SET is_active = 0 WHERE id = ?', [id]);
  audit(deps, actor, 'تعطيل مركز تكلفة', id, {});
}
