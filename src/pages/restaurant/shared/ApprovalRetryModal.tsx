import React from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';

export { extractApprovalId, isApprovalRequiredError } from './approvalError';

interface ApprovalRetryModalProps {
  open: boolean;
  onClose: () => void;
  title?: string;
  message?: string;
  approvalId: string;
  onApprovalIdChange: (value: string) => void;
  onRetry: () => void;
  busy?: boolean;
}

/**
 * Shown when an operation was paused by an approval policy. The operator can
 * paste the approval id they received after the approver accepted the request
 * and retry the exact same operation.
 */
export const ApprovalRetryModal: React.FC<ApprovalRetryModalProps> = ({
  open, onClose, title = 'العملية تتطلب موافقة', message, approvalId, onApprovalIdChange, onRetry, busy,
}) => (
  <Modal
    open={open}
    onClose={onClose}
    title={title}
    footer={(
      <>
        <Button variant="secondary" onClick={onClose}>إلغاء</Button>
        <Button variant="primary" loading={busy} onClick={onRetry}>إعادة المحاولة</Button>
      </>
    )}
  >
    <div className="space-y-3 text-sm">
      <p className="text-[var(--cerami-muted)]">
        {message || 'تم تسجيل طلب موافقة. بعد اعتماده من المسؤول أدخل رقم الاعتماد هنا ثم أعد المحاولة.'}
      </p>
      <FormField label="معرّف الاعتماد">
        <input
          className="w-full rounded-lg border px-2 py-1.5 font-mono"
          value={approvalId}
          onChange={(e) => onApprovalIdChange(e.target.value.trim())}
          placeholder="apr_xxxxxxxx"
          autoFocus
        />
      </FormField>
    </div>
  </Modal>
);
