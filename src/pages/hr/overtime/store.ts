import type { OvertimeRequestRecord } from './types';

const OVERTIME_KEY = 'hr_overtime_requests_v1';

const defaultOvertimeRequests: OvertimeRequestRecord[] = [
  {
    id: 'OT-3001',
    requestNo: 'OT-2026-001',
    factory: 'مصنع السيراميك الرئيسي',
    department: 'الإنتاج',
    section: 'التشطيب والفرز',
    productionLine: 'خط إنتاج A2',
    date: new Date().toISOString().slice(0, 10),
    baseShift: 'الوردية الصباحية (08:00 - 16:00)',
    requestedHours: 9,
    executedHours: 8,
    reason: 'استكمال أمر إنتاج 5000 وحدة قبل موعد التسليم',
    productionOrderId: 'PO-2026-5000',
    supervisor: 'م. خالد إبراهيم',
    estimatedCost: 1350,
    status: 'APPROVED',
    costChargedToProductionOrder: true,
    createdAt: new Date().toISOString(),
    employees: [
      {
        employeeId: 'EMP-01',
        employeeName: 'أحمد',
        requestedHours: 3,
        actualAttendanceHours: 3,
        authorizedHours: 3,
        approvedForPayrollHours: 3,
        hourlyRate: 150,
        executionStatus: 'APPROVED',
      },
      {
        employeeId: 'EMP-02',
        employeeName: 'محمد',
        requestedHours: 4,
        actualAttendanceHours: 3,
        authorizedHours: 3,
        approvedForPayrollHours: 2,
        hourlyRate: 150,
        executionStatus: 'SETTLED',
      },
      {
        employeeId: 'EMP-03',
        employeeName: 'علي',
        requestedHours: 2,
        actualAttendanceHours: 2,
        authorizedHours: 2,
        approvedForPayrollHours: 0,
        hourlyRate: 150,
        executionStatus: 'REJECTED',
      },
    ],
  },
];

export function loadOvertimeRequests(): OvertimeRequestRecord[] {
  try {
    const raw = localStorage.getItem(OVERTIME_KEY);
    if (!raw) return defaultOvertimeRequests;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : defaultOvertimeRequests;
  } catch {
    return defaultOvertimeRequests;
  }
}

export function saveOvertimeRequests(items: OvertimeRequestRecord[]): void {
  try {
    localStorage.setItem(OVERTIME_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}
