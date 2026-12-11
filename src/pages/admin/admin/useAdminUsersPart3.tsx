import React from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import type { User } from '../../../types';
import type { useAdminUsersBase } from './useAdminUsersBase';
import type { useAdminUsersPart2 } from './useAdminUsersPart2';

export function useAdminUsersPart3(s: ReturnType<typeof useAdminUsersBase> & ReturnType<typeof useAdminUsersPart2>) {
  const { auth, currentUserIsAdmin, loginPins, users, run } = s;
  const removeUser = (user: User) => {
    if (!window.confirm(`حذف المستخدم "${user.fullName}" نهائياً؟`)) return;
    void run(() => routeCall('users.deleteUser', auth, 'deleteUser', [user.id, AuthService.getCurrentUser()]), 'تم حذف المستخدم.');
  };

  const regenerateAllPins = () => {
    if (!window.confirm('سيتم استبدال رموز الدخول لجميع الحسابات، بما فيها الحسابات غير النشطة. أخبر المستخدمين برموزهم الجديدة بعد العملية. هل تريد المتابعة؟')) return;
    void run(
      () => routeCall('users.regenerateAllLoginPinsForAdmin', auth, 'regenerateAllLoginPinsForAdmin', []),
      'تم إنشاء رموز جديدة لجميع الحسابات. تظهر الرموز في الجدول للمدير فقط.'
    );
  };

  const pinsNeedInitialization = currentUserIsAdmin
    && loginPins !== null
    && users.some((user) => !loginPins[user.id]);

  return {
    pinsNeedInitialization,
    regenerateAllPins,
    removeUser,
  };
}
