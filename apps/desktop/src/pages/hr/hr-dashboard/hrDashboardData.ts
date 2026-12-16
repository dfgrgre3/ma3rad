import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { EmployeeDepartmentAccessService } from '../../../services/domains/auth/EmployeeDepartmentAccessService';
import { WorkforcePlanningService } from '../../../services/domains/hr/WorkforcePlanningService';
import { localDateString } from '../../../utils/shared/date';

const db = DatabaseManager.getInstance();
const branchAccess = new BranchAccessService();
const departmentAccess = new EmployeeDepartmentAccessService();

const EMP_NAME = `COALESCE(NULLIF(e.name, ''), e.full_name, e.code)`;

function safe<T>(fn: () => T, fallback: T): T {
  try { return fn(); } catch { return fallback; }
}

function monthStart(month: string): string {
  return `${month}-01`;
}

function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface HrAlertRow {
  id: string;
  kind: string;
  title: string;
  detail: string;
  count: number;
  to: string;
}

export interface HrNamedCount { name: string; count: number }
export interface HrTrendPoint { label: string; present: number; absent: number; rate: number }
export interface HrPairPoint { name: string; planned: number; actual: number }
export interface HrDeptSalary { name: string; gross: number; net: number; employees: number }
export interface HrOvertimeDept { name: string; minutes: number; employees: number }
export interface HrDetailRow { title: string; sub: string }

export interface FactoryHrKpis {
  totalWorkers: number;
  activeWorkers: number;
  todayPresent: number;
  todayAbsent: number;
  todayLate: number;
  onLeave: number;
  overtimeTodayMinutes: number;
  overtimeMonthMinutes: number;
  openVacancies: number;
  totalMonthlySalary: number | null;
  expiringContracts: number;
}

export interface FactoryHrDashboardData {
  today: string;
  periodMonth: string;
  kpis: FactoryHrKpis;
  // KPI detail rows (clickable cards)
  detailEmployees: Record<string, HrDetailRow[]>;
  detailContracts: HrDetailRow[];
  detailJobs: HrDetailRow[];
  // Charts
  byDepartment: HrNamedCount[];
  byJobTitle: HrNamedCount[];
  byFactory: HrNamedCount[];
  byProductionLine: HrNamedCount[];
  monthlyAttendance: HrTrendPoint[];
  turnover: { month: string; hires: number; terms: number; rate: number }[];
  payrollByDepartment: HrDeptSalary[];
  overtimeByDepartment: HrOvertimeDept[];
  headcountComparison: HrPairPoint[];
  // Alerts
  alerts: HrAlertRow[];
}

function employeeScope(alias = 'e') {
  const scope = branchAccess.sqlScope(`${alias}.branch_id`);
  const departmentScope = departmentAccess.sqlScope(`${alias}.department_id`);
  return {
    clause: `${scope.clause} AND ${departmentScope.clause}`,
    params: [...scope.params, ...departmentScope.params],
  };
}

export async function buildFactoryHrDashboardData(canViewFinancials: boolean): Promise<FactoryHrDashboardData> {
  AuthService.requireAuth();
  const today = localDateString();
  const periodMonth = today.slice(0, 7);
  const monthStartDate = monthStart(periodMonth);
  const horizon30 = localDateString(new Date(Date.now() + 30 * 86_400_000));

  const scope = employeeScope('e');
  const scopeParams = scope.params;

  const activeStatuses = `e.status IN ('ACTIVE', 'PROBATION', 'ON_LEAVE', 'SUSPENDED')`;

  // ── Workforce charts ──────────────────────────────────────────────────
  const byDepartment = safe(() => db.query<{ name: string; count: number }>(
    `SELECT COALESCE(d.name, 'بدون قسم') AS name, COUNT(*) AS count
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE ${activeStatuses} AND ${scope.clause}
     GROUP BY d.id ORDER BY count DESC`, scopeParams
  ).map(r => ({ name: r.name, count: Number(r.count) })), []);

  const byJobTitle = safe(() => db.query<{ name: string; count: number }>(
    `SELECT COALESCE(NULLIF(TRIM(e.job_title), ''), 'بدون مسمى') AS name, COUNT(*) AS count
     FROM employees e
     WHERE ${activeStatuses} AND ${scope.clause}
     GROUP BY name ORDER BY count DESC`, scopeParams
  ).map(r => ({ name: r.name, count: Number(r.count) })), []);

  const byFactory = safe(() => db.query<{ name: string; count: number }>(
    `SELECT COALESCE(b.name, 'بدون فرع') AS name, COUNT(e.id) AS count
     FROM branches b
     LEFT JOIN employees e ON e.branch_id = b.id AND ${activeStatuses}
     GROUP BY b.id ORDER BY count DESC`, []
  ).map(r => ({ name: r.name, count: Number(r.count) })), []);

  const productionLines = safe(() => db.query<{ id: string; name: string }>(
    `SELECT id, name FROM production_lines WHERE is_active = 1 ORDER BY name`, []
  ), []);
  const lineWorkers = safe(() => db.query<{ lineId: string; workers: number }>(
    `SELECT wc.production_line_id AS lineId, COUNT(DISTINCT pol.employee_id) AS workers
     FROM production_operation_labor pol
     JOIN production_order_operations poo ON poo.id = pol.operation_id
     JOIN work_centers wc ON wc.id = poo.work_center_id
     WHERE wc.production_line_id IS NOT NULL
       AND pol.work_date BETWEEN ? AND ?
     GROUP BY wc.production_line_id`, [monthStartDate, today]
  ).map(r => ({ lineId: r.lineId, workers: Number(r.workers) })), []);
  const workerByLine = new Map(lineWorkers.map(r => [r.lineId, r.workers]));
  const byProductionLine = productionLines.map(l => ({ name: l.name, count: workerByLine.get(l.id) ?? 0 }));

  // ── Monthly attendance trend (last 6 months) ──────────────────────────
  const months: string[] = [];
  for (let i = 5; i >= 0; i--) months.push(shiftMonth(periodMonth, -i));
  const fromDate = `${months[0]}-01`;
  const monthlyRows = safe(() => db.query<{ month: string; status: string; count: number }>(
    `SELECT substr(a.date, 1, 7) AS month, a.status, COUNT(*) AS count
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.date >= ? AND ${scope.clause}
     GROUP BY month, a.status`, [fromDate, ...scopeParams]
  ), []);
  const monthlyAttendance: HrTrendPoint[] = months.map((month) => {
    const rows = monthlyRows.filter(r => r.month === month);
    const get = (s: string) => rows.filter(r => r.status === s).reduce((t, r) => t + Number(r.count), 0);
    const present = get('PRESENT') + get('LATE');
    const absent = get('ABSENT');
    const tracked = present + absent;
    return {
      label: month.slice(5),
      present,
      absent,
      rate: tracked > 0 ? Math.round((present / tracked) * 100) : 0,
    };
  });

  // ── Turnover (hires vs terms per month, rate vs active headcount) ─────
  const headcountRows = safe(() => db.query<{ joined: string | null; terminated: string | null }>(
    `SELECT joined_date AS joined, terminated_at AS terminated FROM employees e
     WHERE ${scope.clause}`, scopeParams
  ), []);
  const activeNow = safe(() => db.query<{ count: number }>(
    `SELECT COUNT(*) AS count FROM employees e
     WHERE e.status IN ('ACTIVE', 'PROBATION') AND ${scope.clause}`, scopeParams
  )[0]?.count ?? 0, 0);
  const turnover = months.map((month) => {
    const start = `${month}-01`;
    const end = month === periodMonth ? today : `${shiftMonth(month, 1)}-01`;
    const hires = headcountRows.filter(r => r.joined && r.joined >= start && r.joined < end).length;
    const terms = headcountRows.filter(r => r.terminated && r.terminated >= start && r.terminated < end).length;
    const rate = activeNow > 0 ? Math.round(((hires + terms) / activeNow) * 1000) / 10 : 0;
    return { month: month.slice(5), hires, terms, rate };
  });

  // ── Payroll cost by department (latest run period) ────────────────────
  const payrollByDepartment = canViewFinancials
    ? safe(() => {
        const latest = db.query<{ period: string }>(
          `SELECT MAX(period) AS period FROM payroll_runs`, []
        )[0]?.period;
        if (!latest) return [] as HrDeptSalary[];
        const branchScope = branchAccess.sqlScope('i.branch_id');
        return db.query<{ name: string; gross: number; net: number; employees: number }>(
          `SELECT COALESCE(d.name, 'بدون قسم') AS name,
                  SUM(i.gross_amount) / 100.0 AS gross, SUM(i.net_amount) / 100.0 AS net, COUNT(*) AS employees
           FROM payroll_run_items i
           JOIN payroll_runs r ON r.id = i.payroll_run_id
           LEFT JOIN employees e ON e.id = i.employee_id
           LEFT JOIN departments d ON d.id = e.department_id
           WHERE r.period = ? AND ${branchScope.clause}
           GROUP BY d.id ORDER BY gross DESC`, [latest, ...branchScope.params]
        ).map(r => ({ name: r.name, gross: Number(r.gross), net: Number(r.net), employees: Number(r.employees) }));
      }, [] as HrDeptSalary[])
    : [];

  // ── Overtime hours by department (current month) ──────────────────────
  const overtimeByDepartment = safe(() => db.query<{ name: string; minutes: number; employees: number }>(
    `SELECT COALESCE(d.name, 'بدون قسم') AS name,
            SUM(a.overtime_minutes) AS minutes, COUNT(DISTINCT a.employee_id) AS employees
     FROM attendance a
     JOIN employees e ON e.id = a.employee_id
     LEFT JOIN departments d ON d.id = e.department_id
     WHERE substr(a.date, 1, 7) = ? AND a.overtime_minutes > 0 AND ${scope.clause}
     GROUP BY d.id ORDER BY minutes DESC`, [periodMonth, ...scopeParams]
  ).map(r => ({ name: r.name, minutes: Number(r.minutes), employees: Number(r.employees) })), []);

  // ── Required vs actual headcount ──────────────────────────────────────
  const headcountComparison = safe(() => {
    const summary = WorkforcePlanningService.getHeadcountComparison(periodMonth);
    return (summary.comparisons ?? []).map(c => ({
      name: c.departmentName,
      planned: c.plannedHeadcount,
      actual: c.actualHeadcount,
    }));
  }, [] as HrPairPoint[]);

  // ── KPI detail rows ───────────────────────────────────────────────────
  const empRows = safe(() => db.query<{
    id: string; name: string; code: string; status: string; jobTitle: string | null;
    departmentName: string | null; baseSalary: number | null;
  }>(
    `SELECT e.id, ${EMP_NAME} AS name, e.code, e.status, e.job_title AS jobTitle,
            d.name AS departmentName, e.base_salary AS baseSalary
     FROM employees e LEFT JOIN departments d ON d.id = e.department_id
     WHERE ${scope.clause}
     ORDER BY e.name`, scopeParams
  ), []);

  const toRow = (r: typeof empRows[number]): HrDetailRow => ({
    title: r.name,
    sub: [r.code, r.jobTitle, r.departmentName, r.status].filter(Boolean).join(' • '),
  });
  const workforce = empRows.filter(r => !['RESIGNED', 'TERMINATED'].includes(r.status));

  const todayAttendance = safe(() => db.query<{ employeeId: string; status: string; overtime: number }>(
    `SELECT a.employee_id AS employeeId, a.status, COALESCE(a.overtime_minutes, 0) AS overtime
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE a.date = ? AND ${scope.clause}`, [today, ...scopeParams]
  ), []);
  const empById = new Map(empRows.map(r => [r.id, r]));
  const attnRows = (statuses: string[]) => todayAttendance
    .filter(r => statuses.includes(r.status))
    .map(r => empById.get(r.employeeId))
    .filter((r): r is typeof empRows[number] => Boolean(r))
    .map(toRow);
  const overtimeByEmp = new Map(todayAttendance.map(r => [r.employeeId, Number(r.overtime)]));
  const overtimeRows = todayAttendance
    .filter(r => Number(r.overtime) > 0)
    .map(r => empById.get(r.employeeId))
    .filter((r): r is typeof empRows[number] => Boolean(r))
    .map((r) => {
      const row = toRow(r);
      return { ...row, sub: `${overtimeByEmp.get(r.id) ?? 0} دقيقة إضافية • ${row.sub}` };
    });

  const detailEmployees: Record<string, HrDetailRow[]> = {
    total: workforce.map(toRow),
    active: empRows.filter(r => r.status === 'ACTIVE').map(toRow),
    present: attnRows(['PRESENT']),
    absent: attnRows(['ABSENT']),
    late: attnRows(['LATE']),
    onLeave: empRows.filter(r => r.status === 'ON_LEAVE').map(toRow),
    overtime: overtimeRows,
    payroll: canViewFinancials
      ? empRows.filter(r => r.status === 'ACTIVE' && Number(r.baseSalary) > 0)
          .sort((a, b) => Number(b.baseSalary) - Number(a.baseSalary)).map(toRow)
      : [],
  };

  // ── Contracts expiring within 30 days ────────────────────────────────
  const contractScope = branchAccess.sqlScope('c.branch_id');
  const contractDeptScope = departmentAccess.sqlScope('e.department_id');
  const expiringContracts = safe(() => db.query<{
    id: string; name: string; contractNumber: string; endDate: string; jobTitle: string | null;
  }>(
    `SELECT c.id, ${EMP_NAME} AS name, c.contract_number AS contractNumber,
            c.end_date AS endDate, c.job_title AS jobTitle
     FROM employee_contracts c JOIN employees e ON e.id = c.employee_id
     WHERE c.status = 'ACTIVE' AND c.end_date IS NOT NULL AND c.end_date <= ?
       AND ${contractScope.clause} AND ${contractDeptScope.clause}
     ORDER BY c.end_date`, [horizon30, ...contractScope.params, ...contractDeptScope.params]
  ), []);
  const detailContracts: HrDetailRow[] = expiringContracts.map(r => ({
    title: r.name,
    sub: `${r.contractNumber} • ينتهي ${r.endDate}${r.jobTitle ? ` • ${r.jobTitle}` : ''}`,
  }));

  // ── Open job vacancies ────────────────────────────────────────────────
  const jobScope = branchAccess.sqlScope('j.branch_id');
  const openJobs = safe(() => db.query<{ id: string; title: string; department: string; openings: number }>(
    `SELECT j.id, j.title, j.department, j.openings
     FROM hr_job_postings j
     WHERE j.status = 'OPEN' AND ${jobScope.clause}
     ORDER BY j.created_at DESC`, jobScope.params
  ), []);
  const detailJobs: HrDetailRow[] = openJobs.map(r => ({
    title: r.title,
    sub: `${r.department} • ${r.openings} شاغر`,
  }));

  // ── KPI counts ────────────────────────────────────────────────────────
  const countBy = (statuses: string[]) => todayAttendance.filter(r => statuses.includes(r.status)).length;
  const monthOvertime = safe(() => db.query<{ minutes: number }>(
    `SELECT COALESCE(SUM(a.overtime_minutes), 0) AS minutes
     FROM attendance a JOIN employees e ON e.id = a.employee_id
     WHERE substr(a.date, 1, 7) = ? AND ${scope.clause}`, [periodMonth, ...scopeParams]
  )[0]?.minutes ?? 0, 0);
  const kpis: FactoryHrKpis = {
    totalWorkers: workforce.length,
    activeWorkers: empRows.filter(r => r.status === 'ACTIVE').length,
    todayPresent: countBy(['PRESENT']),
    todayAbsent: countBy(['ABSENT']),
    todayLate: countBy(['LATE']),
    onLeave: empRows.filter(r => r.status === 'ON_LEAVE').length,
    overtimeTodayMinutes: todayAttendance.reduce((t, r) => t + Number(r.overtime || 0), 0),
    overtimeMonthMinutes: Number(monthOvertime) || 0,
    openVacancies: openJobs.reduce((t, r) => t + Number(r.openings || 1), 0),
    totalMonthlySalary: canViewFinancials
      ? empRows.filter(r => r.status === 'ACTIVE').reduce((t, r) => t + (Number(r.baseSalary) || 0) / 100, 0)
      : null,
    expiringContracts: expiringContracts.length,
  };

  // ── Alerts ────────────────────────────────────────────────────────────
  const alerts: HrAlertRow[] = [];

  if (expiringContracts.length > 0) {
    alerts.push({
      id: 'contracts', kind: 'contract',
      title: 'عقود تقترب من الانتهاء',
      detail: `${expiringContracts.length} عقد ينتهي خلال 30 يومًا`,
      count: expiringContracts.length, to: '/employees/contracts',
    });
  }

  const missingPunch = safe(() => {
    const rows = db.query<{ name: string; code: string }>(
      `SELECT ${EMP_NAME} AS name, e.code FROM employees e
       WHERE e.status = 'ACTIVE' AND ${scope.clause}
         AND NOT EXISTS (SELECT 1 FROM attendance a WHERE a.employee_id = e.id AND a.date = ?)`,
      [today, ...scopeParams]
    );
    return rows;
  }, []);
  if (missingPunch.length > 0) {
    alerts.push({
      id: 'missing-punch', kind: 'attendance',
      title: 'موظفون لم يسجلوا بصمة اليوم',
      detail: missingPunch.slice(0, 3).map(r => r.name).join('، ') + (missingPunch.length > 3 ? '…' : ''),
      count: missingPunch.length, to: '/employees/attendance',
    });
  }

  const pendingLeave = safe(() => {
    const leaveScope = branchAccess.sqlScope('l.branch_id');
    const leaveDeptScope = departmentAccess.sqlScope('e.department_id');
    return db.query<{ name: string }>(
      `SELECT ${EMP_NAME} AS name
       FROM employee_leave_requests l JOIN employees e ON e.id = l.employee_id
       WHERE l.workflow_status IN ('PENDING', 'RETURNED_FOR_EDIT', 'DOCUMENT_REQUESTED')
         AND ${leaveScope.clause} AND ${leaveDeptScope.clause}`,
      [...leaveScope.params, ...leaveDeptScope.params]
    );
  }, []);
  if (pendingLeave.length > 0) {
    alerts.push({
      id: 'pending-leave', kind: 'leave',
      title: 'طلبات إجازة تنتظر الموافقة',
      detail: `${pendingLeave.length} طلب`,
      count: pendingLeave.length, to: '/employees/leave',
    });
  }

  const understaffedShifts = safe(() => {
    const shiftScope = branchAccess.sqlScope('os.branch_id');
    return db.query<{ name: string; staff: number; min: number }>(
      `SELECT d.name,
              (SELECT COUNT(*) FROM operation_shift_staff st
               WHERE st.operation_shift_id = os.id AND st.status NOT IN ('ABSENT', 'LEAVE')) AS staff,
              d.minimum_staff_count AS min
       FROM operation_shifts os JOIN attendance_shifts d ON d.id = os.definition_id
       WHERE os.business_date = ? AND os.status IN ('PLANNED', 'OPEN', 'HANDOVER_PENDING')
         AND ${shiftScope.clause}
         AND (SELECT COUNT(*) FROM operation_shift_staff st
              WHERE st.operation_shift_id = os.id AND st.status NOT IN ('ABSENT', 'LEAVE')) < d.minimum_staff_count`,
      [today, ...shiftScope.params]
    );
  }, []);
  if (understaffedShifts.length > 0) {
    alerts.push({
      id: 'understaffed-shift', kind: 'shift',
      title: 'ورديات بدون عدد كافٍ من العمال',
      detail: understaffedShifts.map(s => `${s.name} (${s.staff}/${s.min})`).join('، '),
      count: understaffedShifts.length, to: '/operations/shifts',
    });
  }

  const expiredTraining = safe(() => {
    const hseScope = branchAccess.sqlScope('t.branch_id');
    const enrollScope = employeeScope('e');
    const hseRows = db.query<{ name: string; title: string; expiry: string }>(
      `SELECT ${EMP_NAME} AS name, t.training_name AS title, t.expiry_date AS expiry
       FROM hse_trainings t JOIN employees e ON e.id = t.employee_id
       WHERE t.expiry_date IS NOT NULL AND t.expiry_date < ? AND t.status != 'CANCELLED'
         AND ${hseScope.clause}`,
      [today, ...hseScope.params]
    );
    const enrollRows = db.query<{ name: string; title: string; expiry: string }>(
      `SELECT ${EMP_NAME} AS name, c.name AS title, t.certificate_expiry AS expiry
       FROM training_enrollments t
       JOIN employees e ON e.id = t.employee_id
       LEFT JOIN training_courses c ON c.id = t.course_id
       WHERE t.certificate_expiry IS NOT NULL AND t.certificate_expiry < ?
         AND ${enrollScope.clause}`,
      [today, ...enrollScope.params]
    );
    return [...hseRows, ...enrollRows];
  }, []);
  if (expiredTraining.length > 0) {
    alerts.push({
      id: 'expired-training', kind: 'training',
      title: 'شهادات تدريب منتهية الصلاحية',
      detail: expiredTraining.slice(0, 3).map(r => `${r.name}: ${r.title}`).join('، ') + (expiredTraining.length > 3 ? '…' : ''),
      count: expiredTraining.length, to: '/hr/training',
    });
  }

  const onboardingPending = safe(() => {
    const obScope = branchAccess.sqlScope('e.branch_id');
    const obDeptScope = departmentAccess.sqlScope('e.department_id');
    return db.query<{ name: string; task: string }>(
      `SELECT ${EMP_NAME} AS name, t.task_name AS task
       FROM employee_onboarding_tasks t JOIN employees e ON e.id = t.employee_id
       WHERE t.status = 'PENDING' AND ${obScope.clause} AND ${obDeptScope.clause}`,
      [...obScope.params, ...obDeptScope.params]
    );
  }, []);
  if (onboardingPending.length > 0) {
    const employeesWithPending = new Set(onboardingPending.map(r => r.name)).size;
    alerts.push({
      id: 'onboarding', kind: 'hiring',
      title: 'موظفون لم يستكملوا مستندات التعيين',
      detail: `${employeesWithPending} موظف • ${onboardingPending.length} مهمة معلقة`,
      count: employeesWithPending, to: '/employees',
    });
  }

  const payrollDraft = safe(() => db.query<{ period: string }>(
    `SELECT period FROM payroll_runs WHERE status = 'DRAFT' ORDER BY period DESC`, []
  ), []);
  if (payrollDraft.length > 0) {
    alerts.push({
      id: 'payroll-draft', kind: 'payroll',
      title: 'مسيرات رواتب تنتظر المراجعة',
      detail: payrollDraft.map(r => r.period).join('، '),
      count: payrollDraft.length, to: '/employees/payroll',
    });
  }

  const openInjuries = safe(() => {
    const injuryScope = branchAccess.sqlScope('i.branch_id');
    return db.query<{ name: string | null; type: string; date: string }>(
      `SELECT ${EMP_NAME} AS name, i.incident_type AS type, i.incident_date AS date
       FROM hse_incidents i LEFT JOIN employees e ON e.id = i.injured_employee_id
       WHERE i.status IN ('OPEN', 'INVESTIGATING') AND ${injuryScope.clause}
       ORDER BY i.incident_date DESC`, injuryScope.params
    );
  }, []);
  if (openInjuries.length > 0) {
    alerts.push({
      id: 'open-injury', kind: 'hse',
      title: 'إصابات عمل لم يتم إغلاقها',
      detail: openInjuries.slice(0, 3).map(r => `${r.name ?? '—'} (${r.date})`).join('، ') + (openInjuries.length > 3 ? '…' : ''),
      count: openInjuries.length, to: '/manufacturing',
    });
  }

  return {
    today,
    periodMonth,
    kpis,
    detailEmployees,
    detailContracts,
    detailJobs,
    byDepartment,
    byJobTitle,
    byFactory,
    byProductionLine,
    monthlyAttendance,
    turnover,
    payrollByDepartment,
    overtimeByDepartment,
    headcountComparison,
    alerts,
  };
}
