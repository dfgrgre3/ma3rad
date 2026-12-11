import React from 'react';
import { DataTable } from '../../../../components/ui/DataTable';
import { Pencil, KeyRound, Trash2, UserCog, Power, Building2, ShieldAlert, MonitorX, History, Copy } from 'lucide-react';
import type { AdminUsersContext } from '../useAdminUsers';

interface Props {
  ctx: AdminUsersContext;
}

export const UsersTable: React.FC<Props> = ({ ctx }) => {
  const { busy, can, currentUser, currentUserIsAdmin, directoryById, filtered, forcePasswordChange, loginPins, openBranchScope, openCopyPermissions, openDepartmentScope, openEdit, openLoginHistory, openPassword, openWarehouseScope, pinChangeRequests, removeUser, reviewPinRequest, revokeSessions, roles, setActive, setModal, toggleActive, users } = ctx;
  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-line bg-surface ">
        {pinChangeRequests.length > 0 && (
          <section className="border-b border-warning-border bg-warning-soft p-4 dark:border-warning/50 dark:bg-warning/20" aria-labelledby="pin-change-requests-title">
            <h3 id="pin-change-requests-title" className="text-xs font-extrabold text-warning ">
              طلبات تغيير رمز الدخول ({pinChangeRequests.length})
            </h3>
            <div className="mt-2 space-y-2">
              {pinChangeRequests.map((request) => (
                <article key={request.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-surface px-3 py-2 dark:border-warning/50 ">
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-ink ">{request.fullName} · @{request.username}</p>
                    <p className="mt-0.5 text-[10px] text-muted">تاريخ الطلب: {request.requestedAt}</p>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => reviewPinRequest(request.id, true)} disabled={busy} className="rounded-lg bg-success px-3 py-1.5 text-[10px] font-bold text-white disabled:opacity-50">اعتماد</button>
                    <button type="button" onClick={() => reviewPinRequest(request.id, false)} disabled={busy} className="rounded-lg border border-line-strong px-3 py-1.5 text-[10px] font-bold text-ink-secondary disabled:opacity-50 ">رفض</button>
                  </div>
                </article>
              ))}
            </div>
          </section>
        )}
        <div className="overflow-x-auto">
          <DataTable
            ariaLabel="مستخدمو النظام"
            rows={filtered}
            rowKey={(user: any) => String(user.id)}
            dense
            tableClassName="text-xs"
            columns={[
              { key: 'username', header: 'المستخدم', render: (user: any) => <span className="font-mono font-bold text-ink ">{user.username}</span> },
              { key: 'fullname', header: 'الاسم الكامل', render: (user: any) => <span className="font-bold text-ink ">{user.fullName}</span> },
              {
                key: 'role', header: 'الدور',
                render: (user: any) => (
                  <span className="rounded bg-primary/10 px-2 py-0.5 text-[10px] font-black text-primary ">
                    {roles.find((r) => r.code === user.role)?.name || user.role}
                  </span>
                ),
              },
              {
                key: 'scope', header: 'نطاق الفروع',
                render: (user: any) => (
                  <span className="flex flex-col items-start">
                    {user.role === 'ADMIN'
                      ? <span className="text-[10px] font-bold text-muted">وصول مركزي (مدير)</span>
                      : can('branches.manage_users') && can('branches.view')
                      ? <button onClick={() => openBranchScope(user)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent-soft dark:hover:bg-primary">
                          <Building2 className="h-3.5 w-3.5" /> نطاق الفروع
                        </button>
                      : '—'}
                    {user.role !== 'ADMIN' && can('branches.manage_users') && (
                      <button onClick={() => openDepartmentScope(user)} className="rounded-lg px-2 py-1 text-[10px] font-bold text-primary hover:bg-accent-soft dark:hover:bg-primary">
                        نطاق الأقسام
                      </button>
                    )}
                    {user.role !== 'ADMIN' && can('branches.manage_users') && (
                      <button onClick={() => openWarehouseScope(user)} className="rounded-lg px-2 py-1 text-[10px] font-bold text-warning hover:bg-warning-soft dark:hover:bg-primary">
                        نطاق المخازن
                      </button>
                    )}
                  </span>
                ),
              },
              { key: 'phone', header: 'الهاتف', render: (user: any) => <span className="font-mono text-muted ">{user.phone || '-'}</span> },
              {
                key: 'email', header: 'البريد',
                render: (user: any) => <span className="text-muted " dir="ltr">{user.email || directoryById.get(user.id)?.email || '-'}</span>,
              },
              {
                key: 'branch', header: 'الفرع',
                render: (user: any) => {
                  const branchName = directoryById.get(user.id)?.branchName;
                  return <span className="text-[10px] font-bold text-ink-secondary">{branchName || '—'}</span>;
                },
              },
              {
                key: 'assignment', header: 'القسم / المصنع',
                render: (user: any) => {
                  const row = directoryById.get(user.id);
                  if (!row || (!row.departmentName && !row.branchName)) return <span className="text-muted">-</span>;
                  return (
                    <span className="flex flex-col text-[10px]">
                      {row.departmentName && <span className="font-bold text-ink-secondary">{row.departmentName}</span>}
                      {row.branchName && <span className="text-muted">{row.branchName}</span>}
                    </span>
                  );
                },
              },
              {
                key: 'lastlogin', header: 'آخر دخول',
                render: (user: any) => {
                  const at = directoryById.get(user.id)?.lastLoginAt;
                  return <span className="text-[10px] text-muted">{at ? new Date(at).toLocaleString('ar-SA') : 'لم يسجّل بعد'}</span>;
                },
              },
              ...(currentUserIsAdmin ? [{
                key: 'pin', header: 'رمز الدخول',
                render: (user: any) => <span className="font-mono font-bold tracking-widest text-ink ">{loginPins === null ? 'جارٍ التحميل...' : loginPins[user.id] || 'غير متاح'}</span>,
              }] : []),
              {
                key: 'status', header: 'الحالة',
                render: (user: any) => (
                  <span className="flex flex-col items-start gap-0.5">
                    {user.isActive ? (
                      <span className="inline-flex items-center gap-1 font-bold text-success ">
                        <span className="h-1.5 w-1.5 rounded-full bg-success" /> نشط
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-bold text-muted">
                        <span className="h-1.5 w-1.5 rounded-full bg-line-strong" /> معطّل
                      </span>
                    )}
                    {user.mustChangePassword && (
                      <span className="inline-flex items-center gap-1 rounded bg-warning/10 px-1.5 py-0.5 text-[9px] font-bold text-warning">
                        <ShieldAlert className="h-3 w-3" /> تغيير كلمة مرور مطلوب
                      </span>
                    )}
                  </span>
                ),
              },
              {
                key: 'actions', header: 'إجراءات',
                render: (user: any) => (
                  <div className="flex items-center gap-1">
                    {can('users.update') && (
                      <button onClick={() => openEdit(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary dark:hover:bg-primary" title="تعديل">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.permissions') && (
                      <button onClick={() => { setActive(user); setModal('permissions'); }} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary dark:hover:bg-primary" title="صلاحيات مخصصة">
                        <UserCog className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.reset_password') && (
                      <button onClick={() => openPassword(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-warning dark:hover:bg-primary" title="إعادة تعيين كلمة المرور">
                        <KeyRound className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.reset_password') && (
                      <button onClick={() => forcePasswordChange(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-warning dark:hover:bg-primary" title="فرض تغيير كلمة المرور عند الدخول القادم">
                        <ShieldAlert className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.update') && (
                      <button onClick={() => revokeSessions(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-danger dark:hover:bg-primary" title="إنهاء كل الجلسات النشطة">
                        <MonitorX className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.update') && (
                      <button onClick={() => toggleActive(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-success dark:hover:bg-primary" title={user.isActive ? 'تعطيل' : 'تنشيط'}>
                        <Power className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.view') && (
                      <button onClick={() => openLoginHistory(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary dark:hover:bg-primary" title="عرض سجل الدخول">
                        <History className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.permissions') && user.id !== currentUser?.id && (
                      <button onClick={() => openCopyPermissions(user)} className="rounded-lg p-1.5 text-muted hover:bg-surface-sunken hover:text-primary dark:hover:bg-primary" title="نسخ الصلاحيات من مستخدم آخر">
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    )}
                    {can('users.delete') && (
                      <button onClick={() => removeUser(user)} className="rounded-lg p-1.5 text-muted hover:bg-danger-soft hover:text-danger dark:hover:bg-danger/10" title="حذف">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                ),
              },
            ]}
            emptyTitle="لا توجد نتائج مطابقة."
          />
        </div>
      </div>
    </>
  );
};
