import React from 'react';
import { AuthService } from '../../../../services/domains/auth/AuthService';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls, type UserForm } from '../adminUsersHelpers';
import { Modal } from './Modal';
import { Field } from './Field';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersCreateModal: React.FC<Props> = ({ ctx }) => {
  const { busy, currentUserIsAdmin, form, modal, roles, setForm, setModal, submitCreate } = ctx;
  return (
    <>
      {modal === 'create' && (
        <Modal title="إنشاء حساب مستخدم" onClose={() => setModal(null)}>
          <form onSubmit={submitCreate} className="space-y-3">
            <Field label="الاسم الكامل *">
              <input required value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} className={inputCls} />
            </Field>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="اسم المستخدم *">
                <input required value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} className={`${inputCls} font-mono`} />
              </Field>
              <Field label="كلمة المرور *">
                <input required type="password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputCls} />
              </Field>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="الدور">
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputCls}>
                  {roles.map((role) => <option key={role.id} value={role.code}>{role.name}</option>)}
                </select>
              </Field>
            </div>
            {currentUserIsAdmin ? (
              <>
                <Field label="طريقة إنشاء رمز الدخول">
                  <select value={form.pinMode} onChange={(e) => setForm({ ...form, pinMode: e.target.value as UserForm['pinMode'] })} className={inputCls}>
                    <option value="automatic">إنشاء رمز تلقائيًا</option>
                    <option value="custom">تعيين رمز مخصص</option>
                  </select>
                </Field>
                {form.pinMode === 'custom' && (
                  <Field label={`رمز الدخول (${AuthService.getLoginPinLength()} أرقام)`}>
                    <input
                      required
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={AuthService.getLoginPinLength()}
                      value={form.pinCode}
                      onChange={(e) => setForm({ ...form, pinCode: e.target.value.replace(/\D/g, '') })}
                      className={`${inputCls} font-mono`}
                    />
                  </Field>
                )}
                {form.pinMode === 'automatic' && (
                  <p className="rounded-xl bg-accent-soft p-3 text-[11px] leading-5 text-primary dark:bg-primary/30 ">
                    سيُنشئ البرنامج رمزًا فريدًا من {AuthService.getLoginPinLength()} أرقام، وسيظهر للمدير بعد إنشاء الحساب.
                  </p>
                )}
              </>
            ) : (
              <p className="rounded-xl bg-surface-muted p-3 text-[11px] text-ink-secondary ">
                رمز الدخول يحدده مدير النظام.
              </p>
            )}
            <Field label="الهاتف">
              <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} className={`${inputCls} font-mono`} />
            </Field>
            <Field label="البريد الإلكتروني">
              <input type="email" dir="ltr" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className={inputCls} placeholder="user@company.com" />
            </Field>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="إنشاء المستخدم" />
          </form>
        </Modal>
      )}
    </>
  );
};
