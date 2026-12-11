import React from 'react';
import { Button } from '../../../../components/ui/Button';

interface OperationsNewJobModalProps {
  newJobType: string;
  setNewJobType: (type: string) => void;
  newJobTenantId: string;
  setNewJobTenantId: (id: string) => void;
  newJobPriority: number;
  setNewJobPriority: (p: number) => void;
  tenants: Array<{ id: string; name: string; code: string }>;
  canManageOperations: boolean;
  handleCreateJob: (e: React.FormEvent) => void;
  onClose: () => void;
  inputClass: string;
}

export const OperationsNewJobModal: React.FC<OperationsNewJobModalProps> = ({
  newJobType,
  setNewJobType,
  newJobTenantId,
  setNewJobTenantId,
  newJobPriority,
  setNewJobPriority,
  tenants,
  canManageOperations,
  handleCreateJob,
  onClose,
  inputClass,
}) => {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
      <div className="bg-primary border border-line-strong rounded-xl max-w-lg w-full p-6 space-y-4">
        <h3 className="text-lg font-semibold text-muted">إنشاء مهمة تشغيل جديدة</h3>
        <form onSubmit={handleCreateJob} className="space-y-4">
          <div>
            <label className="block text-xs font-medium text-muted mb-1">نوع العملية</label>
            <select
              value={newJobType}
              onChange={(e) => setNewJobType(e.target.value)}
              className={`w-full ${inputClass}`}
            >
              <option value="SCHEMA_MIGRATE">ترحيل مخطط قاعدة البيانات (SCHEMA_MIGRATE)</option>
              <option value="BACKUP">نسخ احتياطي شامل (BACKUP)</option>
              <option value="RESTORE">استرجاع نسخة احتياطية (RESTORE)</option>
              <option value="DEVICE_SYNC">إعادة مزامنة الأجهزة (DEVICE_SYNC)</option>
              <option value="DATA_EXPORT">تصدير بيانات (DATA_EXPORT)</option>
              <option value="BILLING_CHARGE">دورة فوترة واشتراكات (BILLING_CHARGE)</option>
              <option value="NOTIFICATION_BLAST">إرسال إشعارات جماعية (NOTIFICATION_BLAST)</option>
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">العميل المستهدف (اختياري)</label>
            <select
              value={newJobTenantId}
              onChange={(e) => setNewJobTenantId(e.target.value)}
              className={`w-full ${inputClass}`}
            >
              <option value="">جميع العملاء / مستوى المنصة العام</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.code})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-muted mb-1">الأولوية (1 الأعلى - 10 الأقل)</label>
            <input
              type="number"
              min="1"
              max="10"
              value={newJobPriority}
              onChange={(e) => {
                const n = Number(e.target.value);
                setNewJobPriority(Number.isFinite(n) ? Math.min(10, Math.max(1, n)) : 5);
              }}
              className={`w-full ${inputClass}`}
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-line-strong">
            <Button variant="secondary" type="button" onClick={onClose}>
              إلغاء
            </Button>
            <Button variant="primary" type="submit" disabled={!canManageOperations}>
              إدراج في الطابور
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};
