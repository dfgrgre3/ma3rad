import React from 'react';
import { PermissionService } from '../../../../services/domains/auth/PermissionService';
import type { AdminUsersContext } from '../useAdminUsers';
import { PermissionOverrides } from './PermissionOverrides';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersPermissionsModal: React.FC<Props> = ({ ctx }) => {
  const { active, load, modal, roles, setModal } = ctx;
  return (
    <>
      {modal === 'permissions' && active && (
        <PermissionOverrides
          user={active}
          roles={roles}
          onClose={() => setModal(null)}
          onSaved={() => { PermissionService.invalidate(active); load(); }}
        />
      )}
    </>
  );
};
