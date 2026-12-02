import React from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';

export interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: React.ReactNode;
  confirmLabel?: string;
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

/** Replaces window.confirm with the shared modal shell. */
export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  open, title, message, confirmLabel = 'تأكيد', busy, onConfirm, onClose,
}) => (
  <Modal open={open} onClose={onClose} title={title} size="sm" busy={busy}
    footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button><Button variant="danger" loading={busy} onClick={onConfirm}>{confirmLabel}</Button></>}>
    <p className="text-sm">{message}</p>
  </Modal>
);
