import type { MissionRecord, PermissionRecord } from './types';

const PERMISSIONS_KEY = 'hr_permissions_records_v1';
const MISSIONS_KEY = 'hr_missions_records_v1';

const defaultPermissions: PermissionRecord[] = [
  {
    id: 'PERM-1001',
    employeeId: 'EMP-01',
    employeeName: 'أحمد محمود',
    department: 'الإنتاج',
    movementType: 'TEMPORARY_EXIT',
    date: new Date().toISOString().slice(0, 10),
    exitTime: '10:30',
    expectedReturnTime: '12:00',
    actualReturnTime: '11:50',
    reason: 'مراجعة جهة حكومية',
    destination: 'السجل التجاري',
    approvalStatus: 'APPROVED',
    approvedBy: 'مدير الموارد البشرية',
    attachmentName: 'خطاب_مراجعة.pdf',
    gateSynced: true,
    createdAt: new Date().toISOString(),
  },
  {
    id: 'PERM-1002',
    employeeId: 'EMP-02',
    employeeName: 'سارة علي',
    department: 'المبيعات',
    movementType: 'MEDICAL',
    date: new Date().toISOString().slice(0, 10),
    exitTime: '13:00',
    expectedReturnTime: '15:00',
    reason: 'كشف طبي طارئ',
    destination: 'مستشفى السلام',
    approvalStatus: 'PENDING',
    gateSynced: false,
    createdAt: new Date().toISOString(),
  },
];

const defaultMissions: MissionRecord[] = [
  {
    id: 'MISS-2001',
    employeeId: 'EMP-03',
    employeeName: 'محمد حسن',
    entity: 'شركة النور للتوريدات',
    location: 'العاشر من رمضان',
    departureDate: new Date().toISOString().slice(0, 10),
    returnDate: new Date().toISOString().slice(0, 10),
    transportMethod: 'سيارة الشركة',
    transportCost: 450,
    missionAllowance: 300,
    assignmentOrderNo: 'ORD-2026-041',
    completionReport: 'تم استلام العينات ومطابقة المواصفات الفنية.',
    advanceAmount: 500,
    settledAmount: 750,
    financialStatus: 'POSTED_TO_FINANCE',
    financialTarget: 'COMPANY_EXPENSE',
    attachments: ['أمر_تكليف_041.pdf', 'إيصال_انتقال.jpg'],
    status: 'SETTLED',
    createdAt: new Date().toISOString(),
  },
];

export function loadPermissions(): PermissionRecord[] {
  try {
    const raw = localStorage.getItem(PERMISSIONS_KEY);
    if (!raw) return defaultPermissions;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : defaultPermissions;
  } catch {
    return defaultPermissions;
  }
}

export function savePermissions(items: PermissionRecord[]): void {
  try {
    localStorage.setItem(PERMISSIONS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMissions(): MissionRecord[] {
  try {
    const raw = localStorage.getItem(MISSIONS_KEY);
    if (!raw) return defaultMissions;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : defaultMissions;
  } catch {
    return defaultMissions;
  }
}

export function saveMissions(items: MissionRecord[]): void {
  try {
    localStorage.setItem(MISSIONS_KEY, JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}
