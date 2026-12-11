import type { LeaveStatus, LeaveType } from '../../../types/hr/leave';
import { type LeaveRequestFormState } from './LeaveRequestModal';

export const statusLabels: Record<LeaveStatus, string> = {
  DRAFT: 'مسودة',
  PENDING: 'قيد الانتظار',
  RETURNED_FOR_EDIT: 'معاد للتعديل',
  DOCUMENT_REQUESTED: 'مطلوب مستند',
  APPROVED: 'معتمدة',
  REJECTED: 'مرفوضة',
  CANCELLED: 'ملغاة',
};

export const statusStyles: Record<LeaveStatus, string> = {
  DRAFT: 'bg-surface-sunken text-muted border-line',
  PENDING: 'bg-warning-soft text-warning border-warning-border',
  RETURNED_FOR_EDIT: 'bg-warning-soft text-warning border-warning-border',
  DOCUMENT_REQUESTED: 'bg-danger-soft text-danger border-danger-border',
  APPROVED: 'bg-success-soft text-success border-success-border',
  REJECTED: 'bg-danger-soft text-danger border-danger-border',
  CANCELLED: 'bg-surface-sunken text-muted border-line',
};

export const typeLabels: Record<LeaveType, string> = {
  ANNUAL: 'سنوية',
  SICK: 'مرضية',
  UNPAID: 'بدون أجر',
  OTHER: 'أخرى',
};

export const typeColors: Record<LeaveType, string> = {
  ANNUAL: 'bg-primary/15 text-primary',
  SICK: 'bg-danger/15 text-danger',
  UNPAID: 'bg-muted/15 text-muted',
  OTHER: 'bg-warning/15 text-warning',
};

export const emptyForm: LeaveRequestFormState = {
  employeeId: '',
  leaveTypeCode: 'ANN',
  leaveType: 'ANNUAL',
  startDate: '',
  endDate: '',
  reason: '',
  substituteEmployeeId: '',
  attachmentName: '',
  attachmentMimeType: '',
  attachmentDataUrl: '',
};

export const today = new Date();

export const currentMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

export const currentDate = `${currentMonth}-${String(today.getDate()).padStart(2, '0')}`;

export const nextMonth = new Date(today.getFullYear(), today.getMonth() + 1, 1);

export const nextMonthPeriod = `${nextMonth.getFullYear()}-${String(nextMonth.getMonth() + 1).padStart(2, '0')}`;

export type MainTab = 'requests' | 'calendar' | 'balances' | 'types' | 'policies';

export const MAIN_TABS: Array<{ id: MainTab; label: string }> = [
  { id: 'requests', label: 'طلبات الإجازة' },
  { id: 'calendar', label: 'تقويم الغياب' },
  { id: 'balances', label: 'أرصدة الموظفين' },
  { id: 'types', label: 'أنواع الإجازات' },
  { id: 'policies', label: 'سياسات الاستحقاق' },
];
