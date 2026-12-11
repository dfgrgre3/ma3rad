import React, { useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { userAdminHostOps } from '../../../services/domains/auth/userAdminHostOps';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { BranchService } from '../../../services/domains/organization/BranchService';
import { EmployeeDepartmentAccessService, type DepartmentScope } from '../../../services/domains/auth/EmployeeDepartmentAccessService';
import { AuthorizationAdminService } from '../../../services/domains/auth/permissions/authorizationAdminService';
import type { PermissionScope } from '../../../services/domains/auth/permissions/userPermissionService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import type { Role, User } from '../../../types';
import { emptyForm, type UserForm, type DirectoryRow } from './adminUsersHelpers';

/** State, data loading and admin actions of the users tab. */
export function useAdminUsers() {
  const auth = useMemo(() => new AuthService(), []);
  const branchService = useMemo(() => new BranchService(), []);
  const toast = useToast();
  const can = usePermission();
  const [users, setUsers] = useState<User[]>([]);
  const [directory, setDirectory] = useState<DirectoryRow[]>([]);
  const [loginPins, setLoginPins] = useState<Record<string, string | null> | null>(null);
  const [pinChangeRequests, setPinChangeRequests] = useState<ReturnType<AuthService['getPendingLoginPinChanges']>>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [search, setSearch] = useState('');
  const [modal, setModal] = useState<'create' | 'edit' | 'password' | 'permissions' | 'branch-scope' | 'department-scope' | 'warehouse-scope' | 'login-history' | 'copy-permissions' | null>(null);
  const [active, setActive] = useState<User | null>(null);
  const [form, setForm] = useState<UserForm>(emptyForm);
  const [newPassword, setNewPassword] = useState('');
  const [branchOptions, setBranchOptions] = useState<ReturnType<BranchService['getAllBranches']>>([]);
  const [branchScope, setBranchScope] = useState<'ASSIGNED' | 'ALL'>('ASSIGNED');
  const [assignedBranchIds, setAssignedBranchIds] = useState<string[]>([]);
  const [departmentScope, setDepartmentScope] = useState<DepartmentScope>('ALL');
  const [departmentOptions, setDepartmentOptions] = useState<Array<{ id: string; name: string; branchId: string | null }>>([]);
  const [assignedDepartmentIds, setAssignedDepartmentIds] = useState<string[]>([]);
  const [warehouseOptions, setWarehouseOptions] = useState<Array<{ id: string; name: string }>>([]);
  const [assignedWarehouseIds, setAssignedWarehouseIds] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [loginHistory, setLoginHistory] = useState<any[] | null>(null);
  const [copySourceId, setCopySourceId] = useState('');
  const currentUser = AuthService.getCurrentUser();
  const currentUserIsAdmin = currentUser?.role === 'ADMIN';

  const load = () => {
    try {
      setUsers(auth.getAllUsers());
      try { setDirectory(auth.getUserDirectory()); } catch { setDirectory([]); }
      setRoles(PermissionService.getRoles().filter((r) => r.code !== 'SUPER_ADMIN'));
      const currentUser = AuthService.getCurrentUser();
      if (currentUser?.role === 'ADMIN') {
        setLoginPins(null);
        void auth.getRecoverableLoginPins()
          .then(setLoginPins)
          .catch((error: unknown) => {
            setLoginPins({});
            toast.error('تعذر تحميل رموز الدخول', error instanceof Error ? error.message : String(error));
          });
      } else {
        setLoginPins(null);
      }
      const canReviewPinChanges = ['ADMIN', 'MANAGER'].includes(currentUser?.role || '')
        && can('users.update');
      setPinChangeRequests(canReviewPinChanges ? auth.getPendingLoginPinChanges() : []);
    } catch (error: any) {
      toast.error('تعذر تحميل المستخدمين', error?.message);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filtered = users.filter((user) => {
    const term = search.trim().toLowerCase();
    if (!term) return true;
    return (
      user.username.toLowerCase().includes(term) ||
      user.fullName.toLowerCase().includes(term) ||
      (user.phone || '').includes(term) ||
      user.role.toLowerCase().includes(term)
    );
  });

  const directoryById = useMemo(() => new Map(directory.map((row) => [row.id, row])), [directory]);

  const openCreate = () => {
    setForm(emptyForm);
    setActive(null);
    setModal('create');
  };

  const openEdit = (user: User) => {
    setActive(user);
    setForm({
      username: user.username,
      password: '',
      fullName: user.fullName,
      role: user.role,
      phone: user.phone || '',
      email: user.email || '',
      pinCode: '',
      pinMode: 'custom',
    });
    setModal('edit');
  };

  const openPassword = (user: User) => {
    setActive(user);
    setNewPassword('');
    setModal('password');
  };

  const openBranchScope = (user: User) => {
    try {
      setActive(user);
      setBranchScope(branchService.getUserBranchScope(user.id));
      setAssignedBranchIds(branchService.getUserAssignedBranchIds(user.id));
      setBranchOptions(branchService.getAllBranches());
      setModal('branch-scope');
    } catch (error: any) {
      toast.error('تعذر تحميل نطاق الفروع', error?.message || String(error));
    }
  };

  const submitBranchScope = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    void run(
      () => {
        return routeCall('users.updateUserBranchAccess', branchService, 'updateUserBranchAccess', [active.id, branchScope, assignedBranchIds]);
      },
      'تم تحديث نطاق الفروع.'
    );
  };

  const openDepartmentScope = (user: User) => {
    try {
      const service = new EmployeeDepartmentAccessService();
      setActive(user);
      setDepartmentScope(service.getScope(user.id));
      setAssignedDepartmentIds(service.getAssignedDepartmentIds(user.id));
      setDepartmentOptions(service.getAvailableDepartments(user.id));
      setModal('department-scope');
    } catch (error: any) {
      toast.error('تعذر تحميل نطاق الأقسام', error?.message || String(error));
    }
  };

  const submitDepartmentScope = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    void run(
      () => routeCall('users.updateDepartmentAccess', new EmployeeDepartmentAccessService(), 'updateAccess', [active.id, departmentScope, assignedDepartmentIds]),
      'تم تحديث نطاق أقسام الموارد البشرية.'
    );
  };

  const openWarehouseScope = (user: User) => {
    try {
      setActive(user);
      setAssignedWarehouseIds(AuthorizationAdminService.listWarehouseGrants(user.id).map((g) => g.warehouseId));
      setWarehouseOptions(AuthorizationAdminService.listWarehouses());
      setModal('warehouse-scope');
    } catch (error: any) {
      toast.error('تعذر تحميل نطاق المخازن', error?.message || String(error));
    }
  };

  const submitWarehouseScope = (event: React.FormEvent) => {
    event.preventDefault();
    if (!active) return;
    void run(
      () => routeCall('authorizationAdmin.setWarehouseGrants', AuthorizationAdminService, 'setWarehouseGrants', [active.id, assignedWarehouseIds]),
      'تم تحديث نطاق المخازن.'
    );
  };

  const run = async (
    fn: () => unknown | Promise<unknown>,
    success: string | ((result: unknown) => string)
  ) => {
    setBusy(true);
    try {
      const result = await fn();
      toast.success(typeof success === 'function' ? success(result) : success);
      load();
      setModal(null);
    } catch (error: any) {
      toast.error('لم يتم تنفيذ العملية', error?.message || String(error));
    } finally {
      setBusy(false);
    }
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
      (result) => `تم إنهاء ${Number(result) || 0} جلسة نشطة للمستخدم.`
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
    active,
    assignedBranchIds,
    assignedDepartmentIds,
    assignedWarehouseIds,
    auth,
    branchOptions,
    branchScope,
    branchService,
    busy,
    can,
    copySourceId,
    currentUser,
    currentUserIsAdmin,
    departmentOptions,
    departmentScope,
    directory,
    directoryById,
    filtered,
    forcePasswordChange,
    form,
    load,
    loginHistory,
    loginPins,
    modal,
    newPassword,
    openBranchScope,
    openCopyPermissions,
    openCreate,
    openDepartmentScope,
    openEdit,
    openLoginHistory,
    openPassword,
    openWarehouseScope,
    pinChangeRequests,
    pinsNeedInitialization,
    regenerateAllPins,
    removeUser,
    reviewPinRequest,
    revokeSessions,
    roles,
    run,
    search,
    setActive,
    setAssignedBranchIds,
    setAssignedDepartmentIds,
    setAssignedWarehouseIds,
    setBranchOptions,
    setBranchScope,
    setBusy,
    setCopySourceId,
    setDepartmentOptions,
    setDepartmentScope,
    setDirectory,
    setForm,
    setLoginHistory,
    setLoginPins,
    setModal,
    setNewPassword,
    setPinChangeRequests,
    setRoles,
    setSearch,
    setUsers,
    setWarehouseOptions,
    submitBranchScope,
    submitCopyPermissions,
    submitCreate,
    submitDepartmentScope,
    submitEdit,
    submitPassword,
    submitWarehouseScope,
    toast,
    toggleActive,
    users,
    warehouseOptions,
  };
}

export type AdminUsersContext = ReturnType<typeof useAdminUsers>;
