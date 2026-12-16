import React, { useEffect, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { FormField } from '../../../components/ui/FormField';
import { RESTAURANT_VOID_REASONS, type RestaurantVoidReasonCode } from '../../../services/domains/restaurant/RestaurantService';
import { extractApprovalId, isApprovalRequiredError } from './approvalError';

export interface VoidItemSubmit {
  reasonCode: RestaurantVoidReasonCode;
  reason: string;
  approvalId?: string;
}

interface VoidItemModalProps {
  open: boolean;
  itemName?: string;
  onClose: () => void;
  /** Must throw on failure. An "approval required" error switches the modal into approval-retry mode. */
  onSubmit: (value: VoidItemSubmit) => Promise<void>;
}

/**
 * إلغاء صنف من طلب: كود سبب إلزامي + ملاحظة، وعند اشتراط السياسة موافقة
 * يعرض معرّف الاعتماد لإعادة المحاولة (بدل PIN غير مُتحقَّق منه).
 */
export const VoidItemModal: React.FC<VoidItemModalProps> = ({ open, itemName, onClose, onSubmit }) => {
  const [code, setCode] = useState<RestaurantVoidReasonCode | ''>('');
  const [note, setNote] = useState('');
  const [approvalId, setApprovalId] = useState('');
  const [approvalMsg, setApprovalMsg] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) { setCode(''); setNote(''); setApprovalId(''); setApprovalMsg(''); setError(''); setBusy(false); }
  }, [open]);

  const needsNote = code === 'OTHER';
  const canSubmit = !!code && (!needsNote || note.trim().length > 0) && !busy;

  const submit = async () => {
    if (!code) return;
    setBusy(true); setError('');
    try {
      await onSubmit({ reasonCode: code, reason: note.trim(), approvalId: approvalId || undefined });
      onClose();
    } catch (e: any) {
      const msg = String(e?.message ?? 'تعذر إلغاء الصنف');
      if (isApprovalRequiredError(msg)) { setApprovalMsg(msg); setApprovalId(extractApprovalId(msg)); }
      else setError(msg);
    } finally { setBusy(false); }
  };

  return (
    <Modal open={open} onClose={onClose} title={`إلغاء الصنف${itemName ? ` — ${itemName}` : ''}`} size="sm"
      footer={<>
        <Button variant="secondary" onClick={onClose}>تراجع</Button>
        <Button variant="danger" loading={busy} disabled={!canSubmit} onClick={submit}>
          {approvalMsg ? 'إعادة المحاولة' : 'تأكيد الإلغاء'}
        </Button>
      </>}>
      <div className="space-y-3 text-sm">
        <FormField label="سبب الإلغاء" required>
          <select className="w-full rounded-lg border px-2 py-1.5" value={code} autoFocus
            onChange={(e) => setCode(e.target.value as RestaurantVoidReasonCode | '')}>
            <option value="">— اختر السبب —</option>
            {(Object.keys(RESTAURANT_VOID_REASONS) as RestaurantVoidReasonCode[]).map((k) => (
              <option key={k} value={k}>{RESTAURANT_VOID_REASONS[k]}</option>
            ))}
          </select>
        </FormField>
        <FormField label={needsNote ? 'ملاحظة (مطلوبة)' : 'ملاحظة (اختيارية)'} required={needsNote}>
          <input className="w-full rounded-lg border px-2 py-1.5" value={note} onChange={(e) => setNote(e.target.value)} />
        </FormField>
        {approvalMsg && (
          <div className="space-y-2 rounded-lg border border-warning/30 bg-warning-soft p-2">
            <p className="text-xs font-bold text-warning">{approvalMsg}</p>
            <FormField label="معرّف الاعتماد">
              <input className="w-full rounded-lg border px-2 py-1.5 font-mono" value={approvalId} placeholder="apr_xxxxxxxx"
                onChange={(e) => setApprovalId(e.target.value.trim())} />
            </FormField>
          </div>
        )}
        {error && <p className="text-xs font-bold text-danger">{error}</p>}
      </div>
    </Modal>
  );
};
