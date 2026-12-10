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
} from 'lucide-react';
import { PlatformTenantService } from '../../services/domains/platform/PlatformTenantService';
import { PlatformStaffService } from '../../services/domains/platform/PlatformStaffService';
import type {
  PlatformStaff,
  PlatformStaffLogin,
  PlatformStaffSession,
  PlatformTenantUserDirectoryEntry,
} from '../../services/domains/platform/platformTypes';
import { DataTable } from '../../components/ui/DataTable';
import {
  EmptyState,
  StatusBadge,
  formatDateTime,
} from './components/PlatformUI';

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
  rawTenantUser?: PlatformTenantUserDirectoryEntry;
  rawStaff?: PlatformStaff;
}

export const PlatformUsersControlPage: React.FC = () => {
  const [tenantUsers, setTenantUsers] = useState<PlatformTenantUserDirectoryEntry[]>([]);
  const [staffList, setStaffList] = useState<PlatformStaff[]>([]);
  const [staffSessions, setStaffSessions] = useState<PlatformStaffSession[]>([]);
  const [staffLogins, setStaffLogins] = useState<PlatformStaffLogin[]>([]);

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

  const loadData = useCallback(() => {
    setLoading(true);
    setError(null);
    try {
      const tenantSvc = new PlatformTenantService();
      const staffSvc = new PlatformStaffService();

      const tUsers = tenantSvc.listAllTenantUsers();
      const sUsers = staffSvc.listPlatformStaff();
      const sessions = staffSvc.listStaffSessions();
      const logins = staffSvc.listStaffLogins(200, false);

      setTenantUsers(tUsers);
      setStaffList(sUsers);
      setStaffSessions(sessions);
      setStaffLogins(logins);
    } catch (err: any) {
      setError(err?.message || 'تعذر تحميل بيانات المستخدمين');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const unifiedUsers = useMemo<UnifiedPlatformUser[]>(() => {
    const sessionCountByStaff = new Map<string, number>();
    for (const s of staffSessions) {
      sessionCountByStaff.set(s.staffId, (sessionCountByStaff.get(s.staffId) || 0) + 1);
    }

    const lastLoginByEmail = new Map<string, string>();
    for (const l of staffLogins) {
      if (l.status === 'SUCCESS' && l.email && !lastLoginByEmail.has(l.email.toLowerCase())) {
        lastLoginByEmail.set(l.email.toLowerCase(), l.attemptedAt);
      }
    }

    const mappedTenant: UnifiedPlatformUser[] = tenantUsers.map((u) => ({
      id: u.id,
      kind: 'TENANT',
      fullName: u.fullName || u.username || u.email || u.id,
      username: u.username || u.email || u.id,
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
      rawTenantUser: u,
    }));

    const mappedStaff: UnifiedPlatformUser[] = staffList.map((s) => {
      const activeSessions = sessionCountByStaff.get(s.id) || 0;
      const lastLogin = s.lastLoginAt || lastLoginByEmail.get((s.email || '').toLowerCase()) || null;
      return {
        id: s.id,
        kind: 'STAFF',
        fullName: s.fullName || s.email,
        username: s.email,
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
  }, [tenantUsers, staffList, staffSessions, staffLogins]);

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
    const activeSessions = staffSessions.length;
    return { total, active, loggedIn, activeSessions };
  }, [unifiedUsers, staffSessions]);

  const notify = (msg: string) => {
    setActionMsg(msg);
    setTimeout(() => setActionMsg(null), 4000);
  };

  const handleToggleActive = async (user: UnifiedPlatformUser) => {
    setBusyId(user.id);
    setError(null);
    try {
      if (user.kind === 'TENANT') {
        const svc = new PlatformTenantService();
        svc.setTenantUserActive(user.id, !user.isActive);
      } else {
        const svc = new PlatformStaffService();
        svc.setPlatformStaffActive(user.id, !user.isActive);
      }
      notify(user.isActive ? `تم إيقاف حساب ${user.fullName}` : `تم تفعيل حساب ${user.fullName}`);
      loadData();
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
      const svc = new PlatformStaffService();
      svc.revokeStaffSessionsForStaff(user.id);
      notify(`تم تسجيل خروج ${user.fullName} من جميع الجلسات النشطة`);
      loadData();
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
      const svc = new PlatformTenantService();
      const res = svc.resendTenantUserInvite(user.id);
      notify(`تم تجديد دعوة ${user.fullName} (كود التفعيل: ${res.inviteCode || 'مُحدّث'})`);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل إعادة إرسال الدعوة');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteTenantUser = async (user: UnifiedPlatformUser) => {
    if (user.kind !== 'TENANT') return;
    if (!window.confirm(`هل أنت متأكد من حذف المستخدم "${user.fullName}"؟`)) return;
    setBusyId(user.id);
    setError(null);
    try {
      const svc = new PlatformTenantService();
      svc.deleteTenantUser(user.id);
      notify(`تم حذف المستخدم ${user.fullName}`);
      if (selectedUser?.id === user.id) setSelectedUser(null);
      loadData();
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
        const svc = new PlatformTenantService();
        svc.updateTenantUser(selectedUser.id, {
          fullName: editName.trim(),
          role: editRole.trim(),
          email: editEmail.trim() || undefined,
        });
      } else {
        const svc = new PlatformStaffService();
        svc.updatePlatformStaff(selectedUser.id, {
          fullName: editName.trim(),
          role: editRole.trim() as any,
        });
        if (newPassword.trim().length >= 8) {
          svc.resetPlatformStaffPassword(selectedUser.id, newPassword.trim());
        }
      }
      notify(`تم تحديث بيانات ${editName}`);
      setSelectedUser(null);
      loadData();
    } catch (err: any) {
      setError(err?.message || 'فشل حفظ التعديلات');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5" dir="rtl">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line-strong bg-primary/70 p-4">
        <div>
          <h1 className="text-lg font-black text-ink">التحكم في المستخدمين المسجلين</h1>
          <p className="mt-0.5 text-xs text-muted">
            عرض جميع المستخدمين المسجلين في المنصة (فريق المنصة ومستخدمي الشركات) والتحكم الكامل في حساباتهم وجلساتهم
          </p>
        </div>
        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-line-strong bg-primary/80 px-3.5 py-2 text-xs font-bold text-ink hover:bg-primary transition"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-bold text-rose-400">
          <XCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {actionMsg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-bold text-emerald-400">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{actionMsg}</span>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>إجمالي المستخدمين</span>
            <Users className="h-4 w-4 text-accent" />
          </div>
          <div className="mt-2 text-2xl font-black text-ink">{stats.total}</div>
        </div>
        <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>سجلوا دخول للمنصة</span>
            <Activity className="h-4 w-4 text-emerald-400" />
          </div>
          <div className="mt-2 text-2xl font-black text-emerald-400">{stats.loggedIn}</div>
        </div>
        <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>حسابات نشطة</span>
            <UserCheck className="h-4 w-4 text-sky-400" />
          </div>
          <div className="mt-2 text-2xl font-black text-sky-400">{stats.active}</div>
        </div>
        <div className="rounded-xl border border-line-strong bg-primary/70 p-4">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>جلسات فريق المنصة النشطة</span>
            <ShieldCheck className="h-4 w-4 text-amber-400" />
          </div>
          <div className="mt-2 text-2xl font-black text-amber-400">{stats.activeSessions}</div>
        </div>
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
        {filteredUsers.length === 0 ? (
          <EmptyState
            icon={<Users className="h-6 w-6 text-muted" />}
            title="لا يوجد مستخدمون مطابقون للبحث"
          />
        ) : (
          <DataTable
            ariaLabel="قائمة المستخدمين المسجلين في المنصة"
            rows={filteredUsers}
            rowKey={(u) => `${u.kind}-${u.id}`}
            minWidth={920}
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
                      {u.kind === 'STAFF' ? 'فريق المنصة' : u.tenantName || 'شركة'}
                    </span>
                    <span className="text-[10px] text-muted">{u.role}</span>
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'الحالة',
                render: (u) => (
                  <StatusBadge
                    value={u.isActive ? 'ACTIVE' : 'SUSPENDED'}
                    label={u.isActive ? 'نشط' : 'موقوف'}
                  />
                ),
              },
              {
                key: 'lastLogin',
                header: 'آخر تسجيل دخول',
                render: (u) => (
                  <div className="flex flex-col text-[11px] text-muted">
                    <span>{u.lastLoginAt ? formatDateTime(u.lastLoginAt) : 'لم يسجل بعد'}</span>
                    {u.kind === 'STAFF' && u.activeSessionsCount > 0 && (
                      <span className="text-[10px] font-bold text-emerald-400">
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
                      className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-bold transition ${
                        u.isActive
                          ? 'bg-rose-500/15 text-rose-400 hover:bg-rose-500/25'
                          : 'bg-emerald-500/15 text-emerald-400 hover:bg-emerald-500/25'
                      }`}
                    >
                      {u.isActive ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
                      {u.isActive ? 'إيقاف' : 'تفعيل'}
                    </button>

                    <button
                      type="button"
                      disabled={busyId === u.id}
                      onClick={() => openEditModal(u)}
                      title="تعديل البيانات والصلاحية"
                      className="inline-flex items-center gap-1 rounded-lg bg-sky-500/15 px-2 py-1 text-[11px] font-bold text-sky-400 hover:bg-sky-500/25 transition"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      تعديل
                    </button>

                    {u.kind === 'STAFF' && u.activeSessionsCount > 0 && (
                      <button
                        type="button"
                        disabled={busyId === u.id}
                        onClick={() => handleRevokeSessions(u)}
                        title="إنهاء جميع الجلسات النشطة"
                        className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] font-bold text-amber-400 hover:bg-amber-500/25 transition"
                      >
                        <LogOut className="h-3.5 w-3.5" />
                        طرد
                      </button>
                    )}

                    {u.kind === 'TENANT' && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleResendInvite(u)}
                          title="إعادة إرسال دعوة التفعيل"
                          className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2 py-1 text-[11px] font-bold text-indigo-400 hover:bg-indigo-500/25 transition"
                        >
                          <Mail className="h-3.5 w-3.5" />
                          دعوة
                        </button>
                        <button
                          type="button"
                          disabled={busyId === u.id}
                          onClick={() => handleDeleteTenantUser(u)}
                          title="حذف المستخدم"
                          className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] font-bold text-rose-400 hover:bg-rose-500/25 transition"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                ),
              },
            ]}
          />
        )}
      </div>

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
                <input
                  type="text"
                  required
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value)}
                  className="w-full rounded-lg border border-line-strong bg-primary/80 px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none"
                />
              </div>

              {selectedUser.kind === 'TENANT' && (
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
              )}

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
    </div>
  );
};
