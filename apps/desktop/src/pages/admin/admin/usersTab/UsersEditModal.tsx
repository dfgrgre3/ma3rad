import React from 'react';
import { AuthService } from '../../../../services/domains/auth/AuthService';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls } from '../adminUsersHelpers';
import { Modal } from './Modal';
import { Field } from './Field';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersEditModal: React.FC<Props> = ({ ctx }) => {
  const { active, busy, currentUserIsAdmin, form, modal, roles, setForm, setModal, submitEdit } = ctx;
  return (
    <>
      {modal === 'edit' && active && (
        <Modal title={`تعديل: ${active.fullName}`} onClose={() => setModal(null)}>
          <form onSubmit={submitEdit} className="space-y-3">
            <Field label="الاسم الكامل *">
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="الدور">
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls}>
                  {roles.map((role) => <option key={role.id} value={role.code}>{role.name}</option>)}
                </select>
              </Field>
              {currentUserIsAdmin && (
                <Field label={`رمز الدخول (${AuthService.getLoginPinLength()} أرقام)`}>
                  <input inputMode="numeric" autoComplete="off" maxLength={AuthService.getLoginPinLength()} value={form.pinCode} onChange={(e) => setForm({ ...form, pinCode: e.target.value.replace(/\D/g, '') })} className={`${inputCls} font-mono`} placeholder="اتركه فارغاً للإبقاء على الحالي" />
                </Field>
              )}
            </div>
            <Field label="الهاتف">
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="البريد الإلكتروني">
              <input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} placeholder="user@company.com" />
            </Field>
            <div className="rounded-xl border border-line p-3 text-xs text-muted ">
              اسم المستخدم: <span className="font-mono font-bold">{active.username}</span> — لا يمكن تغييره من هنا.
            </div>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="حفظ التعديلات" />
          </form>
        </Modal>
      )}
    </>
  );
};
