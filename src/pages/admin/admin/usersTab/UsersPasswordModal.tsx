import React from 'react';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls } from '../adminUsersHelpers';
import { Modal } from './Modal';
import { Field } from './Field';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersPasswordModal: React.FC<Props> = ({ ctx }) => {
  const { active, busy, form, modal, newPassword, setModal, setNewPassword, submitPassword } = ctx;
  return (
    <>
      {modal === 'password' && active && (
        <Modal title={`كلمة مرور: ${active.username}`} onClose={() => setModal(null)}>
          <form onSubmit={submitPassword} className="space-y-3">
            <Field label="كلمة المرور الجديدة *">
              <input required type="password" minLength={8} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className={inputCls} />
            </Field>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="تعيين كلمة المرور" />
          </form>
        </Modal>
      )}
    </>
  );
};
