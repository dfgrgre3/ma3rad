import React from 'react';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls } from '../adminUsersHelpers';
import { Modal } from './Modal';
import { Field } from './Field';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersCopyPermissionsModal: React.FC<Props> = ({ ctx }) => {
  const { active, busy, copySourceId, form, modal, setCopySourceId, setModal, submitCopyPermissions, users } = ctx;
  return (
    <>
      {modal === 'copy-permissions' && active && (
        <Modal title={`نسخ الصلاحيات إلى: ${active.fullName}`} onClose={() => setModal(null)}>
          <form onSubmit={submitCopyPermissions} className="space-y-4">
            <Field label="نسخ الصلاحيات من المستخدم *">
              <select required value={copySourceId} onChange={(e) => setCopySourceId(e.target.value)} className={inputCls}>
                <option value="">— اختر المستخدم المصدر —</option>
                {users.filter((u) => u.id !== active.id).map((u) => (
                  <option key={u.id} value={u.id}>{u.fullName} (@{u.username})</option>
                ))}
              </select>
            </Field>
            <div className="rounded-xl border border-line p-3 text-[11px] leading-5 text-muted">
              سيتم نسخ <b className="text-ink-secondary">الدور</b> و<b className="text-ink-secondary">تجاوزات الصلاحيات</b> و<b className="text-ink-secondary">نطاق البيانات</b> (الفروع والأقسام والمخازن) من المستخدم المصدر، وإنهاء جلسات «{active.fullName}» الحالية لتطبيق التغييرات فورًا.
            </div>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="نسخ الصلاحيات" />
          </form>
        </Modal>
      )}
    </>
  );
};
