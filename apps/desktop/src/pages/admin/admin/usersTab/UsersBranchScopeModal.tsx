import React from 'react';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls } from '../adminUsersHelpers';
import { Modal } from './Modal';
import { Field } from './Field';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersBranchScopeModal: React.FC<Props> = ({ ctx }) => {
  const { active, assignedBranchIds, branchOptions, branchScope, busy, can, form, modal, setAssignedBranchIds, setBranchScope, setModal, submitBranchScope } = ctx;
  return (
    <>
      {modal === 'branch-scope' && active && (
        <Modal title={`نطاق الفروع: ${active.fullName}`} onClose={() => setModal(null)}>
          <form onSubmit={submitBranchScope} className="space-y-4">
            <Field label="نطاق البيانات">
              <select value={branchScope} onChange={(event) => setBranchScope(event.target.value as 'ASSIGNED' | 'ALL')} className={inputCls}>
                <option value="ASSIGNED">الفروع المسندة فقط</option>
                {can('branches.access_all') && <option value="ALL">وصول مركزي إلى كل الفروع</option>}
              </select>
            </Field>
            <div className="space-y-2 rounded-xl border border-line p-3">
              <p className="text-xs font-bold text-ink ">الفروع المسندة</p>
              {branchOptions.map((branch) => (
                <label key={branch.id} className="flex items-center gap-2 text-xs text-ink ">
                  <input
                    type="checkbox"
                    checked={assignedBranchIds.includes(branch.id)}
                    onChange={(event) => setAssignedBranchIds((current) =>
                      event.target.checked ? [...new Set([...current, branch.id])] : current.filter((id) => id !== branch.id)
                    )}
                  />
                  {branch.name}
                </label>
              ))}
            </div>
            <p className="text-[11px] leading-5 text-muted">النطاق يفرضه النظام داخل الخدمات والاستعلامات. الحساب المركزي يحتاج صلاحية «الوصول المركزي إلى جميع الفروع» بالإضافة إلى تعيين هذا النطاق.</p>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="حفظ نطاق الفروع" />
          </form>
        </Modal>
      )}
    </>
  );
};
