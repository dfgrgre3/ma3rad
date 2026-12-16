export type OvertimeRequestStatus =
  | 'DRAFT'       // مسودة
  | 'PENDING'     // بانتظار الموافقة
  | 'APPROVED'    // معتمد
  | 'REJECTED'    // مرفوض
  | 'CLOSED';     // مغلق

export type OvertimeExecutionStatus =
  | 'PENDING_REVIEW'  // قيد المراجعة
  | 'REVIEWED'        // تمت المراجعة
  | 'APPROVED'        // معتمد للصرف
  | 'REJECTED'        // مرفوض
  | 'SETTLED'         // تمت تسوية الفروق
  | 'SENT_TO_PAYROLL';// مرسل للرواتب

export interface OvertimeEmployeeEntry {
  employeeId: string;
  employeeName: string;
  requestedHours: number;
  actualAttendanceHours: number;
  authorizedHours: number;
  approvedForPayrollHours: number;
  hourlyRate: number;
  executionStatus: OvertimeExecutionStatus;
}

export interface OvertimeRequestRecord {
  id: string;
  requestNo: string;
  factory: string;
  department: string;
  section: string;
  productionLine: string;
  date: string;
  baseShift: string;
  requestedHours: number;
  executedHours: number;
  reason: string;
  productionOrderId: string; // Production Order ID
  supervisor: string;
  estimatedCost: number;
  status: OvertimeRequestStatus;
  employees: OvertimeEmployeeEntry[];
  costChargedToProductionOrder: boolean;
  createdAt: string;
}
