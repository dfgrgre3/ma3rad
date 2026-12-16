import React, { useEffect, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';

export interface PromptModalProps {
  open: boolean;
  title: string;
  label: string;
  placeholder?: string;
  required?: boolean;
  /** Mask the input (e.g. manager PIN entry). */
  secret?: boolean;
  confirmLabel?: string;
  danger?: boolean;
  onSubmit: (value: string) => void;
  onClose: () => void;
}

/** Replaces window.prompt (unsupported in Electron) with the shared modal shell. */
export const PromptModal: React.FC<PromptModalProps> = ({
  open, title, label, placeholder, required, secret, confirmLabel = 'تأكيد', danger, onSubmit, onClose,
}) => {
  const [value, setValue] = useState('');
  useEffect(() => { if (open) setValue(''); }, [open]);
  const canSubmit = !required || value.trim().length > 0;
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm"
      footer={<><Button variant="secondary" onClick={onClose}>إلغاء</Button>
        <Button variant={danger ? 'danger' : 'primary'} disabled={!canSubmit} onClick={() => onSubmit(value.trim())}>{confirmLabel}</Button></>}>
      <FormField label={label} required={required}>
        <input autoFocus type={secret ? 'password' : 'text'} className="w-full rounded-lg border px-2 py-1.5" value={value} placeholder={placeholder}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && canSubmit) onSubmit(value.trim()); }} />
      </FormField>
    </Modal>
  );
};
