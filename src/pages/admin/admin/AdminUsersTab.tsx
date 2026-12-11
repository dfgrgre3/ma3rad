import React from 'react';
import { useAdminUsers } from './useAdminUsers';
import { UsersToolbar } from './usersTab/UsersToolbar';
import { UsersTable } from './usersTab/UsersTable';
import { UsersCreateModal } from './usersTab/UsersCreateModal';
import { UsersEditModal } from './usersTab/UsersEditModal';
import { UsersPasswordModal } from './usersTab/UsersPasswordModal';
import { UsersBranchScopeModal } from './usersTab/UsersBranchScopeModal';
import { UsersDepartmentScopeModal } from './usersTab/UsersDepartmentScopeModal';
import { UsersWarehouseScopeModal } from './usersTab/UsersWarehouseScopeModal';
import { UsersLoginHistoryModal } from './usersTab/UsersLoginHistoryModal';
import { UsersCopyPermissionsModal } from './usersTab/UsersCopyPermissionsModal';
import { UsersPermissionsModal } from './usersTab/UsersPermissionsModal';

export const AdminUsersTab: React.FC = () => {
  const ctx = useAdminUsers();

  return (
    <div className="space-y-4">
      <UsersToolbar ctx={ctx} />
      <UsersTable ctx={ctx} />
      <UsersCreateModal ctx={ctx} />
      <UsersEditModal ctx={ctx} />
      <UsersPasswordModal ctx={ctx} />
      <UsersBranchScopeModal ctx={ctx} />
      <UsersDepartmentScopeModal ctx={ctx} />
      <UsersWarehouseScopeModal ctx={ctx} />
      <UsersLoginHistoryModal ctx={ctx} />
      <UsersCopyPermissionsModal ctx={ctx} />
      <UsersPermissionsModal ctx={ctx} />
    </div>
  );
};
