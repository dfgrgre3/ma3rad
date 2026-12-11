import React from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { userAdminHostOps } from '../../../services/domains/auth/userAdminHostOps';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { EmployeeDepartmentAccessService } from '../../../services/domains/auth/EmployeeDepartmentAccessService';
import { AuthorizationAdminService } from '../../../services/domains/auth/permissions/authorizationAdminService';
import type { PermissionScope } from '../../../services/domains/auth/permissions/userPermissionService';
import type { User } from '../../../types';
import type { useAdminUsersBase } from './useAdminUsersBase';

export function useAdminUsersPart2(s: ReturnType<typeof useAdminUsersBase>) {
  const { run, active, assignedWarehouseIds, auth, branchService, copySourceId, currentUserIsAdmin, form, load, newPassword, setActive, setBusy, setCopySourceId, setLoginHistory, setModal, toast, users } = s;
  const submitWarehouseScope = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    void run(
      () => routeCall('authorizationAdmin.setWarehouseGrants', AuthorizationAdminService, 'setWarehouseGrants', [active.id, assignedWarehouseIds]),
      'تم تحديث نطاق المخازن.'
    );
  };

  const submitCreate = (event: React.FormEvent) => {
    event.preventDefault();
    let createdPin = '';
    void run(
      () => {
        AuthService.validatePasswordPolicy(form.password, form.username);
        createdPin = currentUserIsAdmin
          ? form.pinMode === 'automatic' ? auth.generateUniqueLoginPin() : form.pinCode
          : '';
        return routeCall('users.createUser', userAdminHostOps, 'createUser', [{
          username: form.username.trim(),
          password: form.password,
          fullName: form.fullName.trim(),
          role: form.role,
          phone: form.phone,
          email: form.email || undefined,
          pinCode: createdPin || undefined,
        }, AuthService.getCurrentUser()]);
      },
      () => {
        return currentUserIsAdmin
          ? `تم إنشاء المستخدم بنجاح. رمز الدخول: ${createdPin}`
          : 'تم إنشاء المستخدم بنجاح. سيحدد المدير رمز الدخول.';
      }
    );
  };

  const submitEdit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    void run(
      async () => {
        return routeCall('users.updateUser', userAdminHostOps, 'updateUser', [active.id, {
          fullName: form.fullName.trim(),
          role: form.role,
          phone: form.phone,
          email: form.email || null,
          pinCode: form.pinCode || undefined,
          isActive: active.isActive,
        }, AuthService.getCurrentUser()]);
      },
      'تم تحديث بيانات المستخدم.'
    );
  };

  const reviewPinRequest = (requestId: string, approve: boolean) => {
    void run(
      () => approve
        ? routeCall('users.approveLoginPinChange', auth, 'approveLoginPinChange', [requestId])
        : routeCall('users.rejectLoginPinChange', auth, 'rejectLoginPinChange', [requestId]),
      approve ? 'تم اعتماد رمز الدخول الجديد.' : 'تم رفض طلب تغيير رمز الدخول.'
    );
  };

  const submitPassword = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    void run(() => routeCall('users.resetPassword', auth, 'resetPassword', [active.id, newPassword, AuthService.getCurrentUser()]), 'تم تغيير كلمة المرور.');
  };

  const toggleActive = (user: User) => {
    void run(
      () => routeCall('users.updateUser', userAdminHostOps, 'updateUser', [user.id, { isActive: !user.isActive }, AuthService.getCurrentUser()]),
      user.isActive ? 'تم تعطيل الحساب.' : 'تم تنشيط الحساب.'
    );
  };

  const forcePasswordChange = (user: User) => {
    if (!window.confirm(`فرض تغيير كلمة المرور على "${user.fullName}" عند دخوله القادم؟ سيتم إنهاء جلساته الحالية.`)) return;
    void run(() => routeCall('users.forcePasswordChange', auth, 'forcePasswordChange', [user.id, AuthService.getCurrentUser()]), 'تم فرض تغيير كلمة المرور للمستخدم.');
  };

  const revokeSessions = (user: User) => {
    void run(
      () => routeCall('users.revokeUserSessions', auth, 'revokeUserSessions', [user.id, AuthService.getCurrentUser()]),
      (result: unknown) => `تم إنهاء ${Number(result) || 0} جلسة نشطة للمستخدم.`
    );
  };

  const openLoginHistory = (user: User) => {
    setActive(user);
    try {
      setLoginHistory(auth.getLoginHistory(user.id, 100));
    } catch (error: any) {
      toast.error('تعذر تحميل سجل الدخول', error?.message || String(error));
      setLoginHistory([]);
    }
    setModal('login-history');
  };

  const openCopyPermissions = (user: User) => {
    setActive(user);
    setCopySourceId('');
    setModal('copy-permissions');
  };

  const submitCopyPermissions = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    const source = users.find((u) => u.id === copySourceId);
    if (!source) {
      toast.error('اختر المستخدم المصدر أولاً.');
      return;
    }
    if (source.id === active.id) {
      toast.error('لا يمكن نسخ الصلاحيات إلى نفس المستخدم.');
      return;
    }
    const actor = AuthService.getCurrentUser();
    void run(
      async () => {
        // الدور: مصدر الصلاحيات الأساسي.
        if (source.role !== active.role) {
          await routeCall('users.updateUser', userAdminHostOps, 'updateUser', [active.id, { role: source.role }, actor]);
        }
        // تجاوزات الصلاحيات المخصصة: استبدال كامل بما لدى المصدر.
        const grouped = new Map<string, { effect: 'GRANT' | 'DENY'; scope?: PermissionScope }[]>();
        for (const row of PermissionService.getUserOverrides(source.id)) {
          const entries = grouped.get(row.code) ?? [];
          entries.push({
            effect: row.effect === 'DENY' ? 'DENY' : 'GRANT',
            scope: {
              companyId: row.companyId || undefined,
              siteId: row.siteId || undefined,
              projectId: row.projectId || undefined,
            },
          });
          grouped.set(row.code, entries);
        }
        await routeCall('permissions.clearUserOverrides', PermissionService, 'clearUserOverrides', [active.id, actor ?? undefined]);
        for (const [code, entries] of grouped) {
          await routeCall('permissions.replaceUserOverrideScopes', PermissionService, 'replaceUserOverrideScopes', [active.id, code, entries, actor ?? undefined]);
        }
        // نطاقات البيانات: الفروع، الأقسام، المخازن.
        await routeCall('users.updateUserBranchAccess', branchService, 'updateUserBranchAccess', [
          active.id,
          branchService.getUserBranchScope(source.id),
          branchService.getUserAssignedBranchIds(source.id),
        ]);
        const deptService = new EmployeeDepartmentAccessService();
        await routeCall('users.updateDepartmentAccess', deptService, 'updateAccess', [
          active.id,
          deptService.getScope(source.id),
          deptService.getAssignedDepartmentIds(source.id),
        ]);
        await routeCall('authorizationAdmin.setWarehouseGrants', AuthorizationAdminService, 'setWarehouseGrants', [
          active.id,
          AuthorizationAdminService.listWarehouseGrants(source.id).map((g) => g.warehouseId),
        ]);
        // تغيير الصلاحيات يتطلب إنهاء الجلسات القائمة لتطبيقها فورًا.
        await routeCall('users.revokeUserSessions', auth, 'revokeUserSessions', [active.id, actor]);
      },
      `تم نسخ صلاحيات "${source.fullName}" إلى "${active.fullName}".`
    );
  };

  return {
    forcePasswordChange,
    openCopyPermissions,
    openLoginHistory,
    reviewPinRequest,
    revokeSessions,
    submitCopyPermissions,
    submitCreate,
    submitEdit,
    submitPassword,
    submitWarehouseScope,
    toggleActive,
  };
}
