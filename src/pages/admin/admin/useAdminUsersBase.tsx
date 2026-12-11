import React, { useEffect, useMemo, useState } from 'react';
import { routeCall } from '../../../services/domains/lan/LanClientService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { BranchService } from '../../../services/domains/organization/BranchService';
import { EmployeeDepartmentAccessService, type DepartmentScope } from '../../../services/domains/auth/EmployeeDepartmentAccessService';
import { AuthorizationAdminService } from '../../../services/domains/auth/permissions/authorizationAdminService';
import { usePermission } from '../../../hooks/domains/auth/usePermission';
import { useToast } from '../../../components/ui/Toast';
import type { Role, User } from '../../../types';
import { emptyForm, type UserForm, type DirectoryRow } from './adminUsersHelpers';

export function useAdminUsersBase() {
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

  const run = async (fn: () => Promise<unknown> | unknown, successMessage: string) => {
    setBusy(true);
    try {
      await fn();
      toast.success(successMessage);
      setModal(null);
      load();
    } catch (error: any) {
      toast.error('تعذر تنفيذ العملية', error?.message || String(error));
    } finally {
      setBusy(false);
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

  return {
    run,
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
    form,
    load,
    loginHistory,
    loginPins,
    modal,
    newPassword,
    openBranchScope,
    openCreate,
    openDepartmentScope,
    openEdit,
    openPassword,
    openWarehouseScope,
    pinChangeRequests,
    roles,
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
    submitDepartmentScope,
    toast,
    users,
    warehouseOptions,
  };
}
