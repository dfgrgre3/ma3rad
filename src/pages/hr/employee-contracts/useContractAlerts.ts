import { useMemo } from 'react';
import { AlertTriangle, Clock, FileSignature, FileText } from 'lucide-react';
import { today, daysUntil, type AlertItem } from './contractHelpers';
import type { EmployeeContract } from '../../../types/hr/contract';

/** Derives the alert list (expiring / unapproved contracts) from the loaded rows. */
export function useContractAlerts(rows: EmployeeContract[]): AlertItem[] {
  return useMemo<AlertItem[]>(() => {
    const list: AlertItem[] = [];
    const todayStr = today();
    rows.forEach((row) => {
      const es = row.effectiveStatus || row.status;
      const days = daysUntil(row.endDate);

      // عقد بدأ ولم يتم اعتماده
      if (row.status === 'DRAFT' && row.startDate <= todayStr && !row.approvedAt) {
        list.push({
          id: `started-not-approved-${row.id}`,
          type: 'danger',
          icon: AlertTriangle,
          message: 'عقد بدأ ولم يتم اعتماده بعد',
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }

      // عقد ينتهي خلال 30 يومًا
      if (days !== null && days >= 0 && days <= 30 && row.status === 'ACTIVE') {
        list.push({
          id: `exp30-${row.id}`,
          type: 'danger',
          icon: Clock,
          message: `ينتهي خلال ${days} يوم`,
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      } else if (days !== null && days > 30 && days <= 90 && row.status === 'ACTIVE') {
        // عقد ينتهي خلال 90 يومًا
        list.push({
          id: `exp90-${row.id}`,
          type: 'warning',
          icon: Clock,
          message: `ينتهي خلال ${days} يوم`,
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }

      // مستند منتهي الصلاحية
      if (es === 'EXPIRED') {
        list.push({
          id: `expired-${row.id}`,
          type: 'danger',
          icon: FileText,
          message: 'عقد منتهي الصلاحية',
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }

      // موظف لم يستكمل توقيع مستنداته
      if (row.status === 'ACTIVE' && !row.signedDate) {
        list.push({
          id: `unsigned-${row.id}`,
          type: 'warning',
          icon: FileSignature,
          message: 'عقد نشط بدون توقيع',
          contractNumber: row.contractNumber,
          employeeName: row.employeeName || '',
        });
      }
    });
    return list;
  }, [rows]);
}
