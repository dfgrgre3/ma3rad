import React from 'react';
import { Search, UserPlus, RefreshCw } from 'lucide-react';
import { CentralLimitGuard } from '../../../../components/ui/CentralLimitGuard';
import type { AdminUsersContext } from '../useAdminUsers';
import { inputCls } from '../adminUsersHelpers';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersToolbar: React.FC<Props> = ({ ctx }) => {
  const { busy, can, currentUserIsAdmin, load, openCreate, pinsNeedInitialization, regenerateAllPins, search, setSearch, users } = ctx;
  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative max-w-md flex-1">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم أو اسم المستخدم أو الدور..."
            className={`${inputCls} pr-10`}
          />
        </div>
        <div className="flex items-center gap-2">
          {currentUserIsAdmin && pinsNeedInitialization && (
            <button
              onClick={regenerateAllPins}
              disabled={busy}
              className="rounded-xl border border-warning px-3 py-2.5 text-xs font-bold text-warning hover:bg-warning-soft disabled:opacity-50 dark:hover:bg-warning/30"
            >
              إعادة إنشاء رموز الحسابات
            </button>
          )}
          <button onClick={load} className="rounded-xl border border-line p-2.5 text-muted hover:bg-surface-sunken dark:hover:bg-primary" title="تحديث">
            <RefreshCw className="h-4 w-4" />
          </button>
          <CentralLimitGuard metric="maxUsers">
            {can('users.create') && (
              <button onClick={openCreate} className="flex items-center gap-2 rounded-xl bg-primary hover:bg-primary px-4 py-2.5 text-xs font-bold text-white shadow-lg shadow-primary/25">
                <UserPlus className="h-4 w-4" /> مستخدم جديد
              </button>
            )}
          </CentralLimitGuard>
        </div>
      </div>
    </>
  );
};
