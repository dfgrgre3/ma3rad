import type { AttendanceRecord, Employee, FinancialTransaction } from '../../../types/hr/employeesPage';

export interface EmployeeFinancials {
  base: number;
  advances: number;
  bonuses: number;
  deductions: number;
  payouts: number;
  netDue: number;
}

export const getEmployeeFinancials = (
  employees: Employee[],
  transactions: FinancialTransaction[],
  empId: string,
  period: string
): EmployeeFinancials => {
  const emp = employees.find(e => e.id === empId);
  if (!emp) return { base: 0, advances: 0, bonuses: 0, deductions: 0, payouts: 0, netDue: 0 };

  const empTxs = transactions.filter(t => t.employeeId === empId && t.date.slice(0, 7) === period);
  const advances = empTxs.filter(t => t.type === 'ADVANCE').reduce((sum, t) => sum + t.amount, 0);
  const bonuses = empTxs.filter(t => t.type === 'BONUS').reduce((sum, t) => sum + t.amount, 0);
  const deductions = empTxs.filter(t => t.type === 'DEDUCTION').reduce((sum, t) => sum + t.amount, 0);
  const payouts = empTxs.filter(t => t.type === 'SALARY_PAYOUT').reduce((sum, t) => sum + t.amount, 0);

  // netDue calculation: baseSalary + bonuses - (deductions + advances + payouts)
  const base = emp.salaryType === 'DAILY' ? emp.baseSalary * 26 : emp.baseSalary;
  const netDue = base + bonuses - (deductions + advances + payouts);

  return {
    base,
    advances,
    bonuses,
    deductions,
    payouts,
    netDue
  };
};

export const filterEmployees = (
  employees: Employee[],
  searchQuery: string,
  selectedLocation: string,
  advanced?: {
    department?: string;
    section?: string;
    jobTitle?: string;
    status?: string;
    hireDateFrom?: string;
    hireDateTo?: string;
    contractType?: string;
    shift?: string;
  }
): Employee[] => {
  const q = searchQuery.trim().toLowerCase();
  return employees.filter(emp => {
    const matchesSearch = !q ||
      emp.name.toLowerCase().includes(q) ||
      (emp.nameEn || '').toLowerCase().includes(q) ||
      (emp.code || '').toLowerCase().includes(q) ||
      (emp.nationalId || '').toLowerCase().includes(q) ||
      emp.role.toLowerCase().includes(q) ||
      emp.phone.toLowerCase().includes(q) ||
      (emp.phone2 || '').toLowerCase().includes(q);
    const matchesLocation = selectedLocation === 'ALL' || emp.location === selectedLocation;
    if (!matchesSearch || !matchesLocation) return false;
    if (!advanced) return true;
    if (advanced.department && advanced.department !== 'ALL' && (emp.departmentName || '') !== advanced.department && (emp.departmentId || '') !== advanced.department) return false;
    if (advanced.section && advanced.section !== 'ALL' && (emp.sectionName || '') !== advanced.section) return false;
    if (advanced.jobTitle && advanced.jobTitle !== 'ALL' && emp.role !== advanced.jobTitle) return false;
    if (advanced.status && advanced.status !== 'ALL' && emp.status !== advanced.status) return false;
    if (advanced.contractType && advanced.contractType !== 'ALL' && (emp.contractType || emp.employmentType || '') !== advanced.contractType) return false;
    if (advanced.shift && advanced.shift !== 'ALL' && (emp.shiftName || 'صباحية') !== advanced.shift) return false;
    if (advanced.hireDateFrom && emp.joinedDate < advanced.hireDateFrom) return false;
    if (advanced.hireDateTo && emp.joinedDate > advanced.hireDateTo) return false;
    return true;
  });
};

export const fmtCurrency = (num: number) => {
  return new Intl.NumberFormat('ar-EG').format(num) + ' ج.م';
};

// --- Reports calculations ---
export const calculateTotalWagesBill = (employees: Employee[]) => {
  return employees.reduce((sum, e) => sum + (e.salaryType === 'MONTHLY' ? e.baseSalary : e.baseSalary * 26), 0);
};

export const sumTransactionsByType = (
  transactions: FinancialTransaction[],
  type: FinancialTransaction['type']
) => {
  return transactions.filter(t => t.type === type).reduce((sum, t) => sum + t.amount, 0);
};

export const countAttendanceByStatus = (
  employees: Employee[],
  attendance: AttendanceRecord[],
  attendanceDate: string,
  status: AttendanceRecord['status']
) => {
  return employees.filter(e => attendance.find(a => a.date === attendanceDate && a.employeeId === e.id && a.status === status)).length;
};
