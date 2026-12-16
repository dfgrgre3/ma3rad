import React from 'react';
import { localDateString } from '../../../utils/shared/date';
import type { ContractEffectiveStatus, ContractType } from '../../../types/hr/contract';

export const statusLabels: Record<ContractEffectiveStatus, string> = {
  DRAFT: 'مسودة',
  ACTIVE: 'نشط',
  SCHEDULED: 'مجدول',
  EXPIRING: 'قارب الانتهاء',
  EXPIRED: 'منتهي',
  TERMINATED: 'مُنهى',
};

export const statusStyles: Record<ContractEffectiveStatus, string> = {
  DRAFT: 'bg-surface-sunken text-ink-secondary border-line',
  ACTIVE: 'bg-success-soft text-success border-success-border',
  SCHEDULED: 'bg-accent-soft text-primary border-accent-border',
  EXPIRING: 'bg-warning-soft text-warning border-warning-border',
  EXPIRED: 'bg-danger-soft text-danger border-danger-border',
  TERMINATED: 'bg-surface-sunken text-muted border-line',
};

export const typeLabels: Record<ContractType, string> = {
  PERMANENT: 'دائم',
  FIXED_TERM: 'محدد المدة',
  PART_TIME: 'دوام جزئي',
  TEMPORARY: 'مؤقت',
};

export const money = (value: number, currency: string) =>
  `${new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ${currency || 'EGP'}`;

export const today = () => localDateString();

export const addDateDays = (date: string, days: number) => {
  const result = new Date(`${date}T00:00:00Z`);
  result.setUTCDate(result.getUTCDate() + days);
  return result.toISOString().slice(0, 10);
};

export const daysUntil = (date: string | null): number | null => {
  if (!date) return null;
  const diff = new Date(`${date}T00:00:00Z`).getTime() - new Date(`${today()}T00:00:00Z`).getTime();
  return Math.ceil(diff / 86_400_000);
};

export const emptyForm = {
  employeeId: '',
  contractType: 'PERMANENT' as ContractType,
  jobTitle: '',
  workLocation: '',
  workHours: '',
  startDate: today(),
  endDate: '',
  salary: '',
  additionalTerms: '',
  renewalNoticeDays: '30',
  notes: '',
};

export type FormMode = 'create' | 'edit-draft';

export interface AlertItem {
  id: string;
  type: 'danger' | 'warning' | 'info';
  icon: React.ElementType;
  message: string;
  contractNumber: string;
  employeeName: string;
}
