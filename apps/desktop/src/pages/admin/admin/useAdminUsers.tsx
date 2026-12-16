import { useAdminUsersBase } from './useAdminUsersBase';
import { useAdminUsersPart2 } from './useAdminUsersPart2';
import { useAdminUsersPart3 } from './useAdminUsersPart3';

export function useAdminUsers() {
  const p0 = useAdminUsersBase();
  const p1 = useAdminUsersPart2({ ...p0 });
  const p2 = useAdminUsersPart3({ ...p0, ...p1 });

  return {
    ...p0,
    ...p1,
    ...p2,
  };
}

export type AdminUsersContext = ReturnType<typeof useAdminUsers>;
