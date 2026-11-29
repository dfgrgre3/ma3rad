import type {
  LeaveApprovalStep,
  LeaveIntegrationImpact,
  LeaveTypeConfig,
} from '../../../types/hr/leave';

const STORAGE_KEY_TYPES = 'ma3rad_hr_leave_types_v1';
const STORAGE_KEY_META = 'ma3rad_hr_leave_request_meta_v1';

export const DEFAULT_LEAVE_TYPES: LeaveTypeConfig[] = [
  {
    id: 'lt-annual',
    code: 'ANN',
    name: 'إجازة سنوية',
    baseType: 'ANNUAL',
    isPaid: true,
    accrualMethod: 'MONTHLY',
    eligibilityConditions: 'بعد إتمام 6 أشهر من الخدمة',
    maxDaysPerYear: 21,
    requiresDocument: false,
    approverRole: 'مشرف القسم + الموارد البشرية',
    deductsFromAnnual: true,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'ترحيل حتى 10 أيام للعام التالي',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-casual',
    code: 'CAS',
    name: 'إجازة عارضة',
    baseType: 'ANNUAL',
    isPaid: true,
    accrualMethod: 'ANNUAL_LUMP',
    eligibilityConditions: 'بحد أقصى يومان في المرة الواحدة',
    maxDaysPerYear: 6,
    requiresDocument: false,
    approverRole: 'مشرف القسم',
    deductsFromAnnual: true,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'لا تُرحّل للعام التالي',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-sick',
    code: 'SCK',
    name: 'إجازة مرضية',
    baseType: 'SICK',
    isPaid: true,
    accrualMethod: 'ON_DEMAND',
    eligibilityConditions: 'تقرير طبي معتمد لأكثر من يومين',
    maxDaysPerYear: 30,
    requiresDocument: true,
    approverRole: 'الموارد البشرية + الطبيب المعتمد',
    deductsFromAnnual: false,
    payrollImpact: 'PARTIAL_PAY',
    carryoverRules: 'لا تُرحّل',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-unpaid',
    code: 'UNP',
    name: 'إجازة بدون أجر',
    baseType: 'UNPAID',
    isPaid: false,
    accrualMethod: 'NONE',
    eligibilityConditions: 'بعد استنفاد الرصيد السنوي أو بموافقة الإدارة',
    maxDaysPerYear: null,
    requiresDocument: false,
    approverRole: 'مشرف القسم + الموارد البشرية + المدير العام',
    deductsFromAnnual: false,
    payrollImpact: 'UNPAID_DEDUCTION',
    carryoverRules: 'لا ينطبق',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-maternity',
    code: 'MAT',
    name: 'إجازة وضع',
    baseType: 'OTHER',
    isPaid: true,
    accrualMethod: 'ON_DEMAND',
    eligibilityConditions: 'للموظفات حسب الاستحقاق القانوني',
    maxDaysPerYear: 90,
    requiresDocument: true,
    approverRole: 'الموارد البشرية',
    deductsFromAnnual: false,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'لا تُرحّل',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-paternity',
    code: 'PAT',
    name: 'إجازة الأبوة / رعاية الطفل',
    baseType: 'OTHER',
    isPaid: true,
    accrualMethod: 'ON_DEMAND',
    eligibilityConditions: 'حسب الاستحقاق القانوني وشهادة الميلاد',
    maxDaysPerYear: 7,
    requiresDocument: true,
    approverRole: 'مشرف القسم + الموارد البشرية',
    deductsFromAnnual: false,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'لا تُرحّل',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-official',
    code: 'OFF',
    name: 'إجازة رسمية',
    baseType: 'OTHER',
    isPaid: true,
    accrualMethod: 'NONE',
    eligibilityConditions: 'الأعياد والمناسبات الرسمية المعتمدة',
    maxDaysPerYear: null,
    requiresDocument: false,
    approverRole: 'تلقائي حسب التقويم الرسمي',
    deductsFromAnnual: false,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'لا ينطبق',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-special',
    code: 'SPC',
    name: 'إجازة خاصة',
    baseType: 'OTHER',
    isPaid: true,
    accrualMethod: 'ON_DEMAND',
    eligibilityConditions: 'زواج / وفاة / أداء فريضة الحج',
    maxDaysPerYear: 5,
    requiresDocument: true,
    approverRole: 'مشرف القسم + الموارد البشرية',
    deductsFromAnnual: false,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'لا تُرحّل',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-comp',
    code: 'CMP',
    name: 'إجازة تعويضية',
    baseType: 'OTHER',
    isPaid: true,
    accrualMethod: 'ON_DEMAND',
    eligibilityConditions: 'مقابل العمل في أيام العطلات أو ساعات إضافية معتمدة',
    maxDaysPerYear: null,
    requiresDocument: false,
    approverRole: 'مشرف الإنتاج + الموارد البشرية',
    deductsFromAnnual: false,
    payrollImpact: 'COMPENSATORY',
    carryoverRules: 'تُستخدم خلال 90 يومًا',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
  {
    id: 'lt-exceptional',
    code: 'EXC',
    name: 'إجازة استثنائية',
    baseType: 'OTHER',
    isPaid: true,
    accrualMethod: 'ON_DEMAND',
    eligibilityConditions: 'بقرار من الإدارة العليا للحالات الطارئة',
    maxDaysPerYear: null,
    requiresDocument: true,
    approverRole: 'المدير العام + الموارد البشرية',
    deductsFromAnnual: false,
    payrollImpact: 'FULL_PAY',
    carryoverRules: 'لا تُرحّل',
    effectiveFrom: '2026-01-01',
    isActive: true,
  },
];

export function loadLeaveTypes(): LeaveTypeConfig[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TYPES);
    if (!raw) return DEFAULT_LEAVE_TYPES;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : DEFAULT_LEAVE_TYPES;
  } catch {
    return DEFAULT_LEAVE_TYPES;
  }
}

export function saveLeaveTypes(types: LeaveTypeConfig[]): void {
  localStorage.setItem(STORAGE_KEY_TYPES, JSON.stringify(types));
}

export interface RequestExtraMeta {
  leaveTypeCode?: string;
  leaveTypeName?: string;
  substituteEmployeeId?: string | null;
  substituteEmployeeName?: string | null;
  attachmentName?: string | null;
  approvalSteps?: LeaveApprovalStep[];
  integrationImpact?: LeaveIntegrationImpact | null;
}

export function loadAllRequestMeta(): Record<string, RequestExtraMeta> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_META);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveRequestMeta(requestId: string, meta: RequestExtraMeta): void {
  const all = loadAllRequestMeta();
  all[requestId] = { ...(all[requestId] ?? {}), ...meta };
  localStorage.setItem(STORAGE_KEY_META, JSON.stringify(all));
}

export function buildApprovalChain(days: number, typeConfig?: LeaveTypeConfig): LeaveApprovalStep[] {
  const steps: LeaveApprovalStep[] = [
    {
      stepOrder: 1,
      roleName: 'مشرف القسم',
      label: 'مراجعة توافر البديل وسير العمل',
      status: 'PENDING',
    },
    {
      stepOrder: 2,
      roleName: 'الموارد البشرية',
      label: 'مراجعة الرصيد والسياسة والمستندات',
      status: 'PENDING',
    },
  ];
  if (days >= 5 || typeConfig?.baseType === 'UNPAID' || typeConfig?.code === 'EXC') {
    steps.push({
      stepOrder: 3,
      roleName: 'الإدارة العليا',
      label: 'اعتماد الإجازات الطويلة أو الاستثنائية',
      status: 'PENDING',
    });
  }
  return steps;
}

export function buildIntegrationImpact(): LeaveIntegrationImpact {
  return {
    balanceDeducted: true,
    scheduleUpdated: true,
    attendanceMarked: true,
    supervisorNotified: true,
    shiftHeadcountUpdated: true,
    payrollSynced: true,
    syncedAt: new Date().toISOString(),
  };
}
