import React from 'react';
import type { AdminUsersContext } from '../useAdminUsers';
import { Modal } from './Modal';
import { ModalActions } from './ModalActions';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersWarehouseScopeModal: React.FC<Props> = ({ ctx }) => {
  const { active, assignedWarehouseIds, busy, form, modal, setAssignedWarehouseIds, setModal, submitWarehouseScope, warehouseOptions } = ctx;
  return (
    <>
      {modal === 'warehouse-scope' && active && (
        <Modal title={`نطاق المخازن: ${active.fullName}`} onClose={() => setModal(null)}>
          <form onSubmit={submitWarehouseScope} className="space-y-4">
            <div className="max-h-64 space-y-2 overflow-y-auto rounded-xl border border-line p-3">
              <p className="text-xs font-bold text-ink ">المخازن المسموحة</p>
              {warehouseOptions.map((warehouse) => (
                <label key={warehouse.id} className="flex items-center gap-2 text-xs text-ink ">
                  <input
                    type="checkbox"
                    checked={assignedWarehouseIds.includes(warehouse.id)}
                    onChange={(event) => setAssignedWarehouseIds((current) =>
                      event.target.checked
                        ? [...new Set([...current, warehouse.id])]
                        : current.filter((id) => id !== warehouse.id)
                    )}
                  />
                  {warehouse.name}
                </label>
              ))}
              {warehouseOptions.length === 0 && <p className="text-xs text-muted">لا توجد مخازن معرفة.</p>}
            </div>
            <p className="text-[11px] leading-5 text-muted">بدون تحديد أي مخزن يكون المستخدم غير مقيّد (كل المخازن). عند التحديد يرى فقط المخازن المختارة — والمخزن التابع لفرع مسموح يُقبل أيضًا.</p>
            <ModalActions busy={busy} onCancel={() => setModal(null)} submitLabel="حفظ نطاق المخازن" />
          </form>
        </Modal>
      )}
    </>
  );
};
