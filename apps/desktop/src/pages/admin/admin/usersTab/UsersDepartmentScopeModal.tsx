import React from 'react';
import { type DepartmentScope } from '../../../../services/domains/auth/EmployeeDepartmentAccessService';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls } from '../adminUsersHelpers';
import { Modal } from './Modal';
import { Field } from './Field';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersDepartmentScopeModal: React.FC<Props> = ({ ctx }) => {
  const { active, assignedDepartmentIds, busy, departmentOptions, departmentScope, form, modal, setAssignedDepartmentIds, setDepartmentScope, setModal, submitDepartmentScope } = ctx;
  return (
    <>
      {modal === 'department-scope' && active && (
        <Modal title={`نطاق أقسام الموارد البشرية: ${active.fullName}`} onClose={() => setModal(null)}>
          <form onSubmit={submitDepartmentScope} className="space-y-4">
            <Field label="نطاق الأقسام">
              <select value={departmentScope} onChange={(event) => setDepartmentScope(event.target.value as DepartmentScope)} className={inputCls}>
                <option value="ALL">كل الأقسام ضمن نطاق الفروع المسموحة</option>
                <option value="ASSIGNED">الأقسام المسندة فقط</option>
              </select>
            </Field>
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-line p-3">
              <p className="text-xs font-bold text-ink ">الأقسام المسندة</p>
              {departmentOptions.length ? departmentOptions.map((department) => (
                <label key={department.id} className="flex items-center gap-2 text-xs text-ink ">
                  <input
                    type="checkbox"
                    checked={assignedDepartmentIds.includes(department.id)}
                    onChange={(event) => setAssignedDepartmentIds((current) =>
                      event.target.checked
                        ? [...new Set([...current, department.id])]
                        : current.filter((id) => id !== department.id)
                    )}
                  />
                  {department.name}
                </label>
              )) : <p className="text-xs text-muted">لا توجد أقسام نشطة ضمن فروعك.</p>}
            </div>
            <p className="text-[11px] leading-5 text-muted">تظل صلاحية الفرع مطبقة دائمًا. عند اختيار «الأقسام المسندة فقط» لن يرى المستخدم سجلات الموظفين غير المرتبطة بأحد الأقسام المسندة.</p>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="حفظ نطاق الأقسام" />
          </form>
        </Modal>
      )}
    </>
  );
};
