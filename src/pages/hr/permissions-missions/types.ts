export type PermissionMovementType =
  | 'TEMPORARY_EXIT'      // خروج مؤقت
  | 'LATE_ENTRY'          // دخول متأخر بإذن
  | 'EARLY_LEAVE'         // مغادرة مبكرة
  | 'PERSONAL'            // إذن شخصي
  | 'MEDICAL'             // إذن طبي
  | 'INTERNAL_TASK'       // مهمة داخلية
  | 'EXTERNAL_FACTORY';   // مهمة خارج المصنع

export type PermissionApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface PermissionRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  department?: string;
  movementType: PermissionMovementType;
  date: string;
  exitTime: string;
  expectedReturnTime: string;
  actualReturnTime?: string;
  reason: string;
  destination: string;
  approvalStatus: PermissionApprovalStatus;
  approvedBy?: string;
  attachmentName?: string;
  gateSynced: boolean; // يتطابق مع سجل بوابة الأمن والحضور
  createdAt: string;
}

export type MissionStatus =
  | 'DRAFT'               // مسودة
  | 'ASSIGNED'            // تكليف معتمد
  | 'ADVANCE_PAID'        // تم صرف السلفة
  | 'EXECUTED'            // تم تأكيد التنفيذ
  | 'SETTLED'             // تمت التسوية المالية
  | 'CLOSED';             // مقفلة

export type FinancialPostingTarget = 'EMPLOYEE_DUES' | 'COMPANY_EXPENSE';

export interface MissionRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  entity: string;             // الجهة
  location: string;           // مكان المهمة
  departureDate: string;      // تاريخ الذهاب
  returnDate: string;         // تاريخ العودة
  transportMethod: string;    // وسيلة الانتقال
  transportCost: number;      // تكاليف الانتقال
  missionAllowance: number;   // بدل المأمورية
  assignmentOrderNo: string;  // أمر التكليف
  completionReport?: string;  // تقرير إنجاز المهمة
  advanceAmount: number;      // السلفة المصروفة
  settledAmount: number;      // التسوية المالية
  financialStatus: 'PENDING' | 'POSTED_TO_FINANCE';
  financialTarget: FinancialPostingTarget; // مستحقات أو مصروفات وفق سياسة الشركة
  attachments: string[];
  status: MissionStatus;
  createdAt: string;
}
