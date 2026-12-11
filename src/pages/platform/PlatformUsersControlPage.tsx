import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Users,
  Search,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserX,
  LogOut,
  KeyRound,
  Trash2,
  Mail,
  Edit3,
  Activity,
  CheckCircle2,
  XCircle,
  UserPlus,
  Globe2,
  Database,
  ServerOff,
  Smartphone,
  Info,
  Crown,
} from 'lucide-react';
import { PlatformTenantService } from '../../services/domains/platform/PlatformTenantService';
import { PlatformStaffService } from '../../services/domains/platform/PlatformStaffService';
import { centralPlatformClient } from '../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState, type CentralDataSourceState } from '../../hooks/platform/useCentralDataSource';
import type {
  PlatformStaff,
  PlatformStaffLogin,
  PlatformStaffRole,
  PlatformStaffSession,
  PlatformTenantUserDirectoryEntry,
} from '../../services/domains/platform/platformTypes';
import { DataTable } from '../../components/ui/DataTable';
import {
  EmptyState,
  StatusBadge,
  formatDateTime,
} from './components/PlatformUI';
import { UserHubPermissionsPanel } from './components/UserHubPermissionsPanel';

type UserKind = 'ALL' | 'TENANT' | 'STAFF';
type StatusFilter = 'ALL' | 'ACTIVE' | 'SUSPENDED' | 'LOGGED_IN';

interface UnifiedPlatformUser {
  id: string;
  kind: 'TENANT' | 'STAFF';
  fullName: string;
  username: string;
  email: string;
  phone?: string | null;
  role: string;
  status: string;
  isActive: boolean;
  tenantId?: string;
  tenantName?: string | null;
  tenantCode?: string | null;
  lastLoginAt?: string | null;
  activeSessionsCount: number;
  provisioningStatus?: string | null;
  rawTenantUser?: PlatformTenantUserDirectoryEntry;
  rawStaff?: PlatformStaff;
}

interface CentralStaffRaw {
  id: string;
  username?: string | null;
  full_name?: string | null;
  fullName?: string | null;
  email?: string | null;
  phone?: string | null;
  role?: string | null;
  permissions?: any;
  is_active?: number | boolean | null;
  isActive?: number | boolean | null;
  last_login_at?: string | null;
  lastLoginAt?: string | null;
  created_at?: string | null;
}

interface CentralSessionRaw {
  id: string;
  staff_id?: string | null;
  staffId?: string | null;
  staff_name?: string | null;
  staff_email?: string | null;
  is_active?: number | boolean | null;
  created_at?: string | null;
}

const STAFF_ROLES: PlatformStaffRole[] = [
  'SUPER_ADMIN',
  'PLATFORM_ADMIN',
  'SUPPORT_AGENT',
  'OPERATIONS_ENGINEER',
  'BILLING_SPECIALIST',
  'LICENSE_MANAGER',
];

const STAFF_ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'مالك المنصة',
  PLATFORM_ADMIN: 'مدير منصة',
  SUPPORT_AGENT: 'دعم فني',
  OPERATIONS_ENGINEER: 'هندسة وعمليات',
  BILLING_SPECIALIST: 'فواتير واشتراكات',
  LICENSE_MANAGER: 'إدارة التراخيص',
};

export const PlatformUsersControlPage: React.FC = () => {
  const [tenantUsers, setTenantUsers] = useState<PlatformTenantUserDirectoryEntry[]>([]);
  const [staffList, setStaffList] = useState<PlatformStaff[]>([]);
  const [staffSessions, setStaffSessions] = useState<PlatformStaffSession[]>([]);
  const [centralSessions, setCentralSessions] = useState<CentralSessionRaw[]>([]);
  const [staffLogins, setStaffLogins] = useState<PlatformStaffLogin[]>([]);

  const [ds, setDs] = useState<CentralDataSourceState>(() => getCentralDataSourceState());
  const [activeTab, setActiveTab] = useState<'USERS' | 'PERMISSIONS'>('USERS');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [kindFilter, setKindFilter] = useState<UserKind>('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');

  const [selectedUser, setSelectedUser] = useState<UnifiedPlatformUser | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Create-user modal state
  const [showCreate, setShowCreate] = useState(false);
  const [createKind, setCreateKind] = useState<'STAFF' | 'TENANT'>('STAFF');
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createUsername, setCreateUsername] = useState('');
  const [createPassword, setCreatePassword] = useState('');
  const [createRole, setCreateRole] = useState<string>('SUPPORT_AGENT');
  const [createTenantId, setCreateTenantId] = useState('');

  const notify = useCallback((msg: string) => {
    setActionMsg(msg);
    window.setTimeout(() => setActionMsg(null), 4000);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    const source = getCentralDataSourceState();
    setDs(source);
    try {
      if (source.active) {
        const [cTenantUsers, cStaff, cSessions] = await Promise.all([
          centralPlatformClient.listAllTenantUsers(),
          centralPlatformClient.listAdminControlStaff().catch(() => [] as CentralStaffRaw[]),
          centralPlatformClient.listStaffSessions().catch(() => [] as CentralSessionRaw[]),
        ]);

        setTenantUsers((cTenantUsers || []) as unknown as PlatformTenantUserDirectoryEntry[]);
        setCentralSessions(Array.isArray(cSessions) ? cSessions : []);

        // listAdminControlStaff returns camelCase rows via mapPlatformUserRow()
        // on the central server, matching the create/update/delete endpoints.
        const mappedStaff: PlatformStaff[] = (Array.isArray(cStaff) ? cStaff : []).map((s: CentralStaffRaw) => {
          let permissionsOverride: string[] | undefined;
          const rawPerms = (s as any).permissionsOverride ?? s.permissions;
          if (Array.isArray(rawPerms)) permissionsOverride = rawPerms.map(String);
          else if (typeof rawPerms === 'string') {
            try {
              const parsed = JSON.parse(rawPerms);
              if (Array.isArray(parsed)) permissionsOverride = parsed.map(String);
            } catch { /* ignore */ }
          }
          return {
            id: String(s.id),
            username: String(s.username ?? s.email ?? ''),
            fullName: String((s as any).fullName ?? (s as any).full_name ?? s.email ?? ''),
            email: String(s.email ?? ''),
            phone: s.phone ?? null,
            role: String(s.role ?? 'SUPPORT_AGENT') as PlatformStaffRole,
            isActive: Boolean((s as any).isActive ?? s.is_active ?? true),
            mustChangePassword: Boolean((s as any).mustChangePassword),
            permissionsOverride,
            lastLoginAt: (s as any).lastLoginAt ?? s.last_login_at ?? null,
            createdAt: String((s as any).createdAt ?? s.created_at ?? ''),
            updatedAt: String((s as any).updatedAt ?? (s as any).createdAt ?? ''),
          } as PlatformStaff;
        });
        setStaffList(mappedStaff);
        setStaffSessions([]);
      } else {
        const tenantSvc = new PlatformTenantService();
        const staffSvc = new PlatformStaffService();
        setTenantUsers(tenantSvc.listAllTenantUsers());
        setStaffList(staffSvc.listPlatformStaff());
        setStaffSessions(staffSvc.listStaffSessions());
        setStaffLogins(staffSvc.listStaffLogins(200, false));
        setCentralSessions([]);
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل بيانات المستخدمين');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const unifiedUsers = useMemo<UnifiedPlatformUser[]>(() => {
    const sessionCountByStaff = new Map<string, number>();
    for (const s of staffSessions) {
      sessionCountByStaff.set(s.staffId, (sessionCountByStaff.get(s.staffId) || 0) + 1);
    }
    for (const s of centralSessions) {
      const sid = s.staff_id || s.staffId;
      if (sid) sessionCountByStaff.set(sid, (sessionCountByStaff.get(sid) || 0) + 1);
    }

    const lastLoginByEmail = new Map<string, string>();
    for (const l of staffLogins) {
      if (l.status === 'SUCCESS' && l.email && !lastLoginByEmail.has(l.email.toLowerCase())) {
        lastLoginByEmail.set(l.email.toLowerCase(), l.attemptedAt);
      }
    }

    const mappedTenant: UnifiedPlatformUser[] = tenantUsers.map((u) => ({
      id: String(u.id),
      kind: 'TENANT',
      fullName: u.fullName || u.username || u.email || String(u.id),
      username: u.username || u.email || String(u.id),
      email: u.email || '—',
      phone: u.phone,
      role: u.role || 'USER',
      status: u.status || (u.isActive ? 'ACTIVE' : 'SUSPENDED'),
      isActive: u.isActive,
      tenantId: u.tenantId,
      tenantName: u.tenantName,
      tenantCode: u.tenantCode,
      lastLoginAt: u.provisionedAt || null,
      activeSessionsCount: u.provisionedAt ? 1 : 0,
      provisioningStatus: (u as any).provisioningStatus,
      rawTenantUser: u,
    }));

    const mappedStaff: UnifiedPlatformUser[] = staffList.map((s) => {
      const activeSessions = sessionCountByStaff.get(s.id) || 0;
      const lastLogin =
        s.lastLoginAt ||
        lastLoginByEmail.get((s.email || '').toLowerCase()) ||
        (centralSessions.find((cs) => (cs.staff_id || cs.staffId) === s.id)?.created_at) ||
        null;
      return {
        id: String(s.id),
        kind: 'STAFF',
        fullName: s.fullName || s.email,
        username: s.username || s.email,
        email: s.email,
        phone: s.phone,
        role: s.role,
        status: s.isActive ? 'ACTIVE' : 'SUSPENDED',
        isActive: s.isActive,
        tenantName: 'فريق المنصة',
        lastLoginAt: lastLogin,
        activeSessionsCount: activeSessions,
        rawStaff: s,
      };
    });

    return [...mappedStaff, ...mappedTenant];
  }, [tenantUsers, staffList, staffSessions, staffLogins, centralSessions]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return unifiedUsers.filter((u) => {
      if (kindFilter !== 'ALL' && u.kind !== kindFilter) return false;
      if (statusFilter === 'ACTIVE' && !u.isActive) return false;
      if (statusFilter === 'SUSPENDED' && u.isActive) return false;
      if (statusFilter === 'LOGGED_IN' && !u.lastLoginAt && u.activeSessionsCount === 0) return false;
      if (q) {
        const hay = `${u.fullName} ${u.username} ${u.email} ${u.role} ${u.tenantName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [unifiedUsers, kindFilter, statusFilter, search]);

  const stats = useMemo(() => {
    const total = unifiedUsers.length;
    const active = unifiedUsers.filter((u) => u.isActive).length;
    const loggedIn = unifiedUsers.filter((u) => Boolean(u.lastLoginAt) || u.activeSessionsCount > 0).length;
    const activeSessions = staffSessions.length + centralSessions.length;
    const staffCount = unifiedUsers.filter((u) => u.kind === 'STAFF').length;
    const tenantCount = unifiedUsers.filter((u) => u.kind === 'TENANT').length;
    return { total, active, loggedIn, activeSessions, staffCount, tenantCount };
  }, [unifiedUsers, staffSessions, centralSessions]);

  const handleToggleActive = async (user: UnifiedPlatformUser) => {
    setBusyId(user.id);
    setError(null);
    try {
      if (user.kind === 'TENANT') {
        if (ds.active && user.tenantId) {
          await centralPlatformClient.setTenantUserActive(user.tenantId!, user.id, !user.isActive);
        } else {
          new PlatformTenantService().setTenantUserActive(user.id, !user.isActive);
        }
      } else {
        if (ds.active) {
          await centralPlatformClient.updateAdminControlStaff(user.id, { isActive: !user.isActive });
        } else {
          new PlatformStaffService().setPlatformStaffActive(user.id, !user.isActive);
        }
      }
      notify(user.isActive ? `تم إيقاف حساب ${user.fullName}` : `تم تفعيل حساب ${user.fullName}`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل تغيير حالة المستخدم');
    } finally {
      setBusyId(null);
    }
  };

  const handleRevokeSessions = async (user: UnifiedPlatformUser) => {
    if (user.kind !== 'STAFF') return;
    setBusyId(user.id);
    setError(null);
    try {
      if (ds.active) {
        const sessions = centralSessions.filter(
          (s) => (s.staff_id || s.staffId) === user.id,
        );
        await Promise.all(
          sessions.map((s) => centralPlatformClient.revokeStaffSession(s.id)),
        );
      } else {
        new PlatformStaffService().revokeStaffSessionsForStaff(user.id);
      }
      notify(`تم تسجيل خروج ${user.fullName} من جميع الجلسات النشطة`);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل إنهاء الجلسات');
    } finally {
      setBusyId(null);
    }
  };

  const handleResendInvite = async (user: UnifiedPlatformUser) => {
    if (user.kind !== 'TENANT') return;
    setBusyId(user.id);
    setError(null);
    try {
      if (ds.active && user.tenantId) {
        await centralPlatformClient.resendTenantUserInvite(user.tenantId!, user.id);
        notify(`تم إعادة إرسال دعوة ${user.fullName}`);
      } else {
        const res = new PlatformTenantService().resendTenantUserInvite(user.id);
        notify(`تم تجديد دعوة ${user.fullName} (كود التفعيل: ${res.inviteCode || 'مُحدّث'})`);
      }
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل إعادة إرسال الدعوة');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUser = async (user: UnifiedPlatformUser) => {
    if (!window.confirm(`هل أنت متأكد من حذف المستخدم "${user.fullName}"؟ لا يمكن التراجع.`)) return;
    setBusyId(user.id);
    setError(null);
    try {
      if (user.kind === 'TENANT') {
        if (ds.active && user.tenantId) {
          await centralPlatformClient.deleteTenantUser(user.tenantId!, user.id);
        } else {
          new PlatformTenantService().deleteTenantUser(user.id);
        }
      } else {
        if (ds.active) {
          await centralPlatformClient.deleteAdminControlStaff(user.id);
        } else {
          // Local staff deletion is intentionally guarded — deactivate instead.
          new PlatformStaffService().setPlatformStaffActive(user.id, false);
          notify('تم إيقاف حساب فريق المنصة (الحذف معطل محلياً لأسباب أمنية)');
          setBusyId(null);
          await loadData();
          return;
        }
      }
      notify(`تم حذف المستخدم ${user.fullName}`);
      if (selectedUser?.id === user.id) setSelectedUser(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل حذف المستخدم');
    } finally {
      setBusyId(null);
    }
  };

  const openEditModal = (user: UnifiedPlatformUser) => {
    setSelectedUser(user);
    setEditName(user.fullName);
    setEditRole(user.role);
    setEditEmail(user.email === '—' ? '' : user.email);
    setNewPassword('');
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedUser) return;
    setBusyId(selectedUser.id);
    setError(null);
    try {
      if (selectedUser.kind === 'TENANT') {
        if (ds.active && selectedUser.tenantId) {
          await centralPlatformClient.updateTenantUser(selectedUser.tenantId!, selectedUser.id, {
            fullName: editName.trim(),
            role: editRole.trim(),
            email: editEmail.trim() || undefined,
          } as any);
        } else {
          new PlatformTenantService().updateTenantUser(selectedUser.id, {
            fullName: editName.trim(),
            role: editRole.trim(),
            email: editEmail.trim() || undefined,
          });
        }
      } else {
        if (ds.active) {
          await centralPlatformClient.updateAdminControlStaff(selectedUser.id, {
            fullName: editName.trim(),
            role: editRole.trim(),
            email: editEmail.trim() || undefined,
            ...(newPassword.trim().length >= 8 ? { password: newPassword.trim() } : {}),
          });
        } else {
          const svc = new PlatformStaffService();
          svc.updatePlatformStaff(selectedUser.id, {
            fullName: editName.trim(),
            role: editRole.trim() as PlatformStaffRole,
          });
          if (newPassword.trim().length >= 8) {
            svc.resetPlatformStaffPassword(selectedUser.id, newPassword.trim());
          }
        }
      }
      notify(`تم تحديث بيانات ${editName}`);
      setSelectedUser(null);
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل حفظ التعديلات');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyId('create');
    setError(null);
    try {
      if (createKind === 'STAFF') {
        if (ds.active) {
          await centralPlatformClient.createAdminControlStaff({
            username: createUsername.trim() || createEmail.trim(),
            fullName: createName.trim(),
            email: createEmail.trim(),
            role: createRole,
            password: createPassword.trim(),
          });
        } else {
          new PlatformStaffService().createPlatformStaff({
            username: createUsername.trim() || createEmail.trim(),
            fullName: createName.trim(),
            email: createEmail.trim(),
            role: createRole as PlatformStaffRole,
            password: createPassword.trim(),
          } as any);
        }
      } else {
        if (!createTenantId) throw new Error('يرجى اختيار الشركة أولاً');
        if (ds.active) {
          await centralPlatformClient.createTenantUser(createTenantId, {
            fullName: createName.trim(),
            email: createEmail.trim(),
            username: createUsername.trim() || undefined,
            role: createRole || 'USER',
          } as any);
        } else {
          new PlatformTenantService().createTenantUser(createTenantId, {
            fullName: createName.trim(),
            email: createEmail.trim(),
            username: createUsername.trim() || undefined,
            role: createRole || 'USER',
          } as any);
        }
      }
      notify(`تم إنشاء المستخدم ${createName}`);
      setShowCreate(false);
      setCreateName(''); setCreateEmail(''); setCreateUsername(''); setCreatePassword('');
      await loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل إنشاء المستخدم');
    } finally {
      setBusyId(null);
    }
  };

  const tenants = useMemo(() => {
    const map = new Map<string, string>();
    for (const u of tenantUsers) {
      if (u.tenantId) map.set(u.tenantId, u.tenantName || u.tenantCode || u.tenantId);
    }
    return Array.from(map.entries());
  }, [tenantUsers]);

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-strong bg-primary/70 p-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-lg font-black text-ink">التحكم في المستخدمين المسجلين</h1>
            <span
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                ds.active
                  ? 'bg-success/15 text-success'
                  : ds.misconfigured
                    ? 'bg-danger/15 text-danger'
                    : 'bg-warning/15 text-warning'
              }`}
              title={ds.misconfigured ? 'الوضع المركزي مُفعّل لكن الجسر غير متاح' : undefined}
            >
              {ds.active ? <Globe2 className="h-3 w-3" /> : ds.misconfigured ? <ServerOff className="h-3 w-3" /> : <Database className="h-3 w-3" />}
              {ds.active ? 'متصل بالمنصة المركزية' : ds.misconfigured ? 'المركزي غير متاح' : 'الوضع المحلي'}
            </span>
          </div>
          <p className="mt-0.5 text-xs text-muted">
            عرض موحّد لكل المستخدمين (فريق المنصة ومستخدمو الشركات) مع تحكم كامل في الحسابات والجلسات والصلاحيات
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => { setCreateKind('STAFF'); setShowCreate(true); }}
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-3.5 py-2 text-xs font-bold text-white transition hover:opacity-90"
          >
            <UserPlus className="h-3.5 w-3.5" />
            إضافة مستخدم
          </button>
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="inline-flex items-center gap-2 rounded-xl border border-line-strong bg-primary/80 px-3.5 py-2 text-xs font-bold text-ink transition hover:bg-primary"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            تحديث
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 rounded-xl border border-line-strong bg-primary/50 p-1.5">
        <button
          type="button"
          onClick={() => setActiveTab('USERS')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
            activeTab === 'USERS' ? 'bg-accent text-white' : 'text-muted hover:text-ink'
          }`}
        >
          <Users className="h-3.5 w-3.5" />
          المستخدمون ({stats.total})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('PERMISSIONS')}
          className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-bold transition ${
            activeTab === 'PERMISSIONS' ? 'bg-accent text-white' : 'text-muted hover:text-ink'
          }`}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          صلاحيات فريق المنصة
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-xs font-bold text-danger">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-success/40 bg-success/10 px-4 py-3 text-xs font-bold text-success">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {ds.misconfigured && (
        <div className="flex items-center gap-2 rounded-xl border border-warning/40 bg-warning/10 px-4 py-3 text-xs font-bold text-warning">
          <Info className="h-4 w-4 shrink-0" />
          <span>تم اختيار مصدر البيانات المركزي لكن الجسر غير متاح حالياً. يتم عرض البيانات المحلية.</span>
        </div>
      )}

      {activeTab === 'PERMISSIONS' ? (
        <UserHubPermissionsPanel
          staff={staffList}
          onChanged={() => { void loadData(); }}
          notify={notify}
        />
      ) : (
      <>
      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <KpiCard label="إجمالي المستخدمين" value={stats.total} icon={<Users className="h-4 w-4 text-accent" />} />
        <KpiCard label="فريق المنصة" value={stats.staffCount} icon={<Crown className="h-4 w-4 text-primary" />} />
        <KpiCard label="مستخدمو الشركات" value={stats.tenantCount} icon={<BuildingIcon />} />
        <KpiCard label="سجلوا دخول" value={stats.loggedIn} icon={<Activity className="h-4 w-4 text-success" />} tone="text-success" />
        <KpiCard label="حسابات نشطة" value={stats.active} icon={<UserCheck className="h-4 w-4 text-accent" />} tone="text-accent" />
        <KpiCard label="جلسات نشطة" value={stats.activeSessions} icon={<Smartphone className="h-4 w-4 text-warning" />} tone="text-warning" />
      </div>

      {/* Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-primary/60 p-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="بحث بالاسم، البريد، اسم المستخدم، الشركة، أو الدور..."
            className="w-full rounded-lg border border-line-strong bg-primary/80 py-2 pr-9 pl-3 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={kindFilter}
            onChange={(e) => setKindFilter(e.target.value as UserKind)}
            aria-label="تصفية حسب نوع المستخدم"
            className="rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs font-bold text-ink focus:border-accent focus:outline-none"
          >
            <option value="ALL">الكل (فريق + شركات)</option>
            <option value="STAFF">فريق المنصة فقط</option>
            <option value="TENANT">مستخدمو الشركات فقط</option>
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
            aria-label="تصفية حسب الحالة"
            className="rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs font-bold text-ink focus:border-accent focus:outline-none"
          >
            <option value="ALL">جميع الحالات</option>
            <option value="LOGGED_IN">سجلوا دخول</option>
            <option value="ACTIVE">نشط</option>
            <option value="SUSPENDED">موقوف</option>
          </select>
        </div>
      </div>

      {/* Users Table */}
      <div className="overflow-hidden rounded-xl border border-line-strong bg-primary/70">
        {loading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs font-bold text-muted">
            <RefreshCw className="h-4 w-4 animate-spin" />
            جارٍ تحميل المستخدمين...
          </div>
        ) : filteredUsers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6 text-muted" />}
            title="لا يوجد مستخدمون مطابقون للبحث"
          />
        ) : (
          <DataTable
            ariaLabel="قائمة المستخدمين المسجلين في المنصة"
            rows={filteredUsers}
            rowKey={(u) => `${u.kind}-${u.id}`}
            minWidth={980}
            dense
            columns={[
              {
                key: 'user',
                header: 'المستخدم',
                render: (u) => (
                  <div className="flex flex-col">
                    <span className="font-bold text-ink">{u.fullName}</span>
                    <span className="font-mono text-[10.5px] text-muted" dir="ltr">
                      {u.email !== '—' ? u.email : u.username}
                    </span>
                  </div>
                ),
              },
              {
                key: 'type',
                header: 'النوع / الشركة',
                render: (u) => (
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[11px] font-bold text-ink">
                      {u.kind === 'STAFF' ? (
                        <span className="inline-flex items-center gap-1">
                          <Crown className="h-3 w-3 text-primary" />
                          فريق المنصة
                        </span>
                      ) : u.tenantName || 'شركة'}
                    </span>
                    <span className="text-[10px] text-muted">
                      {u.kind === 'STAFF' ? (STAFF_ROLE_LABELS[u.role] || u.role) : u.role}
                    </span>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'الحالة',
                render: (u) => (
                  <div className="flex flex-col gap-1">
                    <StatusBadge
                      value={u.isActive ? 'ACTIVE' : 'SUSPENDED'}
                      label={u.isActive ? 'نشط' : 'موقوف'}
                    />
                    {u.kind === 'TENANT' && u.provisioningStatus && u.provisioningStatus !== 'PROVISIONED' && (
                      <span className="text-[10px] text-warning">{u.provisioningStatus}</span>
                    )}
                  </div>
                ),
              },
              {
                key: 'lastLogin',
                header: 'آخر تسجيل دخول',
                render: (u) => (
                  <div className="flex flex-col text-[11px] text-muted">
                    <span>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'لم يسجل بعد'}</span>
                    {u.activeSessionsCount > 0 && (
                      <span className="text-[10px] font-bold text-success">
                        {u.activeSessionsCount} جلسة نشطة
                      </span>
                    )}
                  </div>
                ),
              },
              {
                key: 'actions',
                header: 'التحكم',
                render: (u) => (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => handleToggleActive(u)}
                      title={u.isActive ? 'إيقاف الحساب' : 'تفعيل الحساب'}
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition disabled:opacity-50 ${
                        u.isActive
                          ? 'bg-danger/15 text-danger hover:bg-danger/25'
                          : 'bg-success/15 text-success hover:bg-success/25'
                      }`}
                    >
                      {u.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                      {u.isActive ? 'إيقاف' : 'تفعيل'}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => openEditModal(u)}
                      title="تعديل البيانات والصلاحية وكلمة المرور"
                      className="inline-flex items-center gap-1 rounded-lg bg-accent/15 px-2 py-1 text-[11px] font-bold text-accent transition hover:bg-accent/25 disabled:opacity-50"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      تعديل
                    </button>

                    {u.activeSessionsCount > 0 && (
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => handleRevokeSessions(u)}
                        title="إنهاء جميع الجلسات النشطة"
                        className="inline-flex items-center gap-1 rounded-lg bg-warning/15 px-2 py-1 text-[11px] font-bold text-warning transition hover:bg-warning/25 disabled:opacity-50"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        طرد
                      </button>
                    )}

                    {u.kind === 'TENANT' && (
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => handleResendInvite(u)}
                        title="إعادة إرسال دعوة التفعيل"
                        className="inline-flex items-center gap-1 rounded-lg bg-accent/15 px-2 py-1 text-[11px] font-bold text-accent transition hover:bg-accent/25 disabled:opacity-50"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        دعوة
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => handleDeleteUser(u)}
                      title="حذف المستخدم"
                      className="inline-flex items-center gap-1 rounded-lg bg-danger/15 px-2 py-1 text-[11px] font-bold text-danger transition hover:bg-danger/25 disabled:opacity-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

      </>
      )}

      {/* Edit Modal */}
      {selectedUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line-strong bg-primary p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-black text-ink">
                التحكم في المستخدم: {selectedUser.fullName}
              </h3>
              <button
                type="button"
                onClick={() => setSelectedUser(null)}
                className="text-xs font-bold text-muted hover:text-ink"
              >
                إغلاق
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-bold text-muted">الاسم الكامل</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">الدور / الصلاحية</label>
                {selectedUser.kind === 'STAFF' && ds.active ? (
                  <select
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value)}
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    {STAFF_ROLES.map((r) => (
                      <option key={r} value={r}>{STAFF_ROLE_LABELS[r] || r}</option>
                    ))}
                    {!STAFF_ROLES.includes(editRole as PlatformStaffRole) && (
                      <option value={editRole}>{editRole}</option>
                    )}
                  </select>
                ) : (
                  <input
                    type="text"
                    required
                    value={editRole}
                    onChange={(e) => setEditRole(e.target.value)}
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">البريد الإلكتروني</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  dir="ltr"
                />
              </div>

              {selectedUser.kind === 'STAFF' && (
                <div>
                  <label className="mb-1 flex items-center gap-1 text-xs font-bold text-muted">
                    <KeyRound className="h-3.5 w-3.5" />
                    تعيين كلمة مرور جديدة (اختياري)
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="اتركه فارغاً للإبقاء على الحالية (8 أحرف على الأقل)"
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                    dir="ltr"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setSelectedUser(null)}
                  className="rounded-lg border border-line-strong px-4 py-2 text-xs font-bold text-muted hover:text-ink"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busyId === selectedUser.id}
                  className="rounded-lg bg-accent px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                >
                  حفظ التغييرات
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm">
          <div className="w-full max-w-md rounded-2xl border border-line-strong bg-primary p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-sm font-black text-ink">إضافة مستخدم جديد</h3>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="text-xs font-bold text-muted hover:text-ink"
              >
                إغلاق
              </button>
            </div>

            <form onSubmit={handleCreateUser} className="space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setCreateKind('STAFF')}
                  className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                    createKind === 'STAFF' ? 'border-accent bg-accent/15 text-accent' : 'border-line-strong text-muted'
                  }`}
                >
                  فريق المنصة
                </button>
                <button
                  type="button"
                  onClick={() => setCreateKind('TENANT')}
                  className={`rounded-lg border px-3 py-2 text-xs font-bold transition ${
                    createKind === 'TENANT' ? 'border-accent bg-accent/15 text-accent' : 'border-line-strong text-muted'
                  }`}
                >
                  مستخدم شركة
                </button>
              </div>

              {createKind === 'TENANT' && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-muted">الشركة</label>
                  <select
                    required
                    value={createTenantId}
                    onChange={(e) => setCreateTenantId(e.target.value)}
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="">اختر الشركة...</option>
                    {tenants.map(([id, name]) => (
                      <option key={id} value={id}>{name}</option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">الاسم الكامل</label>
                <input
                  type="text"
                  required
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">البريد الإلكتروني</label>
                <input
                  type="email"
                  required
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">اسم المستخدم (اختياري)</label>
                <input
                  type="text"
                  value={createUsername}
                  onChange={(e) => setCreateUsername(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  dir="ltr"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-bold text-muted">الدور</label>
                {createKind === 'STAFF' ? (
                  <select
                    value={createRole}
                    onChange={(e) => setCreateRole(e.target.value)}
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    {STAFF_ROLES.filter((r) => r !== 'SUPER_ADMIN').map((r) => (
                      <option key={r} value={r}>{STAFF_ROLE_LABELS[r] || r}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={createRole}
                    onChange={(e) => setCreateRole(e.target.value)}
                    placeholder="USER"
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                  />
                )}
              </div>

              {createKind === 'STAFF' && (
                <div>
                  <label className="mb-1 block text-xs font-bold text-muted">كلمة المرور (8 أحرف على الأقل)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={createPassword}
                    onChange={(e) => setCreatePassword(e.target.value)}
                    className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                    dir="ltr"
                  />
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg border border-line-strong px-4 py-2 text-xs font-bold text-muted hover:text-ink"
                >
                  إلغاء
                </button>
                <button
                  type="submit"
                  disabled={busyId === 'create'}
                  className="rounded-lg bg-accent px-4 py-2 text-xs font-bold text-white hover:opacity-90 disabled:opacity-50"
                >
                  إنشاء المستخدم
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

const BuildingIcon: React.FC = () => (
  <svg className="h-4 w-4 text-primary" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}>
    <rect x="4" y="3" width="16" height="18" rx="2" />
    <path d="M9 21v-4h6v4M8 7h2M14 7h2M8 11h2M14 11h2" />
  </svg>
);

const KpiCard: React.FC<{ label: string; value: number; icon: React.ReactNode; tone?: string }> = ({
  label, value, icon, tone = 'text-ink',
}) => (
  <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
    <div className="flex items-center justify-between text-xs text-muted">
      <span>{label}</span>
      {icon}
    </div>
    <div className={`mt-2 text-2xl font-black ${tone}`}>{value}</div>
  </div>
);

export default PlatformUsersControlPage;
