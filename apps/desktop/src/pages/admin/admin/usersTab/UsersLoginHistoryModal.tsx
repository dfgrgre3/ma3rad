import React from 'react';
import type { AdminUsersContext } from '../useAdminUsers';
import { Modal } from './Modal';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersLoginHistoryModal: React.FC<Props> = ({ ctx }) => {
  const { active, loginHistory, modal, setModal } = ctx;
  return (
    <>
      {modal === 'login-history' && active && (
        <Modal title={`سجل الدخول: ${active.fullName}`} onClose={() => setModal(null)}>
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-line bg-surface-muted text-[10px] font-bold text-muted">
                  <th className="px-3 py-2 text-right">التاريخ والوقت</th>
                  <th className="px-3 py-2 text-right">اسم المستخدم</th>
                  <th className="px-3 py-2 text-right">النتيجة</th>
                  <th className="px-3 py-2 text-right">السبب</th>
                </tr>
              </thead>
              <tbody>
                {(loginHistory ?? []).length === 0 && (
                  <tr><td colSpan={4} className="px-3 py-6 text-center text-muted">لا توجد محاولات دخول مسجلة.</td></tr>
                )}
                {(loginHistory ?? []).map((row: any) => (
                  <tr key={row.id} className="border-b border-line last:border-0">
                    <td className="px-3 py-2 font-mono text-[10px] text-muted">{row.createdAt ? new Date(row.createdAt).toLocaleString('ar-SA') : '—'}</td>
                    <td className="px-3 py-2 font-mono font-bold text-ink " dir="ltr">{row.username || '—'}</td>
                    <td className="px-3 py-2">
                      {row.succeeded
                        ? <span className="font-bold text-success">ناجح</span>
                        : <span className="font-bold text-danger">فاشل</span>}
                    </td>
                    <td className="px-3 py-2 text-[10px] text-muted">{row.failureReason || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-[11px] text-muted">آخر {loginHistory?.length ?? 0} محاولة دخول لهذا الحساب.</p>
        </Modal>
      )}
    </>
  );
};
