import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  BadgeCheck,
  Clock3,
  KeyRound,
  LockKeyhole,
  LogIn,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import type { DashboardUserPlatformSummary } from '../dashboard/usePlatformDashboardData';
import { formatDateTime, formatNumber } from './PlatformUI';

interface PlatformUserPlatformPanelProps {
  summary: DashboardUserPlatformSummary | null;
  isCentral: boolean;
  onReload: () => void;
  loading: boolean;
}

interface ControlShortcut {
  to: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CONTROL_SHORTCUTS: ControlShortcut[] = [
  {
    to: '/platform/users-control',
    label: 'تحكم المستخدمين',
    description: 'تفعيل/إيقاف، كلمات المرور، الجلسات',
    icon: Users,
  },
  {
    to: '/platform/user-platform-permissions',
    label: 'صفحات وصلاحيات المستخدمين',
    description: 'تحديد ما يراه كل مستخدم',
    icon: ShieldCheck,
  },
  {
    to: '/platform/roles',
    label: 'الأدوار والصلاحيات',
    description: 'مصفوفة صلاحيات أدوار المنصة',
    icon: KeyRound,
  },
  {
    to: '/platform/staff',
    label: 'فريق المنصة',
    description: 'حسابات الإدارة والدعوات',
    icon: UserCog,
  },
  {
    to: '/platform/security-center',
    label: 'مركز الأمان',
    description: 'الجلسات والأحداث والدخول',
    icon: LockKeyhole,
  },
];

const KpiTile: React.FC<{
  label: string;
  value: string;
  hint?: string;
  icon: React.ReactNode;
  tone: string;
  to?: string;
}> = ({ label, value, hint, icon, tone, to }) => {
  const body = (
    <div className="flex h-full items-start justify-between gap-2 rounded-xl border border-line bg-surface p-3.5 transition hover:border-line-strong hover:shadow-sm">
      <div className="min-w-0">
        <p className="text-[11px] font-semibold text-muted">{label}</p>
        <p className="mt-1 truncate text-xl font-black leading-tight text-ink">{value}</p>
        {hint && <p className="mt-1 text-[10px] leading-4 text-muted">{hint}</p>}
      </div>
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${tone}`}>{icon}</span>
    </div>
  );
  return to ? <Link to={to} className="block h-full">{body}</Link> : body;
};

/**
 * Live control panel for the end-user (tenant) platform: account counters,
 * provisioning queue state, sessions and the shortcuts that actually change
 * those things. Works against both the central server and the local database.
 */
export const PlatformUserPlatformPanel: React.FC<PlatformUserPlatformPanelProps> = ({
  summary,
  isCentral,
  onReload,
  loading,
}) => {
  return (
    <section className="space-y-3 rounded-xl border border-accent/30 bg-surface p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-accent text-white">
            <UserCheck className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-black text-ink">منصة المستخدمين — تحكم مباشر</h3>
            <p className="text-[10.5px] text-muted">
              حسابات الشركات وفريق المنصة والجلسات، متزامنة مع {isCentral ? 'الخادم المركزي' : 'قاعدة البيانات المحلية'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onReload}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] font-semibold text-ink transition hover:border-success hover:bg-success-soft disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          تحديث
        </button>
      </div>

      {!summary ? (
        <div className="rounded-lg border border-dashed border-line bg-surface-muted px-3 py-4 text-center text-[11.5px] font-semibold text-muted">
          لا تتوفر بيانات المستخدمين في هذه اللحظة — افتح مركز التحكم للمستخدمين لإدارتهم مباشرة.
        </div>
      ) : (
        <>
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            <KpiTile
              label="مستخدمو منصة العملاء"
              value={formatNumber(summary.tenantUsersTotal)}
              hint={`${formatNumber(summary.tenantUsersActive)} نشط · ${formatNumber(summary.tenantUsersInvited)} دعوة · ${formatNumber(summary.tenantUsersSuspended)} موقوف`}
              icon={<Users className="h-4 w-4" />}
              tone="bg-accent-soft text-primary"
              to="/platform/users-control"
            />
            <KpiTile
              label="جديد آخر 7 أيام"
              value={formatNumber(summary.newTenantUsersLast7Days)}
              hint="حسابات مستخدمين أُنشئت مؤخراً عبر المنصة"
              icon={<UserPlus className="h-4 w-4" />}
              tone="bg-success-soft text-success"
              to="/platform/users-control"
            />
            <KpiTile
              label="دعوات وتهيئة معلقة"
              value={formatNumber(summary.provisioningPending)}
              hint={`${formatNumber(summary.provisioningFailed)} عملية تهيئة فاشلة تحتاج إعادة محاولة`}
              icon={<Clock3 className="h-4 w-4" />}
              tone={summary.provisioningFailed > 0 ? 'bg-danger-soft text-danger' : 'bg-warning-soft text-warning'}
              to="/platform/users-control"
            />
            <KpiTile
              label="فريق المنصة"
              value={formatNumber(summary.staffTotal)}
              hint={`${formatNumber(summary.staffActive)} نشط · ${formatNumber(summary.staffLocked)} مقفل · ${formatNumber(summary.staffMustChangePassword)} يلزمه تغيير كلمة المرور`}
              icon={<UserCog className="h-4 w-4" />}
              tone="bg-accent-soft text-primary"
              to="/platform/staff"
            />
            <KpiTile
              label="جلسات نشطة"
              value={formatNumber(summary.activeSessions)}
              hint={`${formatNumber(summary.failedLogins24h)} محاولة دخول فاشلة خلال 24 ساعة`}
              icon={<LogIn className="h-4 w-4" />}
              tone={summary.failedLogins24h > 0 ? 'bg-warning-soft text-warning' : 'bg-success-soft text-success'}
              to="/platform/security-center"
            />
            <KpiTile
              label="مستوى أمان المنصة"
              value={summary.securityScore > 0 ? `${formatNumber(summary.securityScore)}%` : formatNumber(summary.activeApiKeys)}
              hint={summary.securityScore > 0 ? `${formatNumber(summary.activeApiKeys)} مفتاح API نشط` : 'مفاتيح API النشطة'}
              icon={<BadgeCheck className="h-4 w-4" />}
              tone="bg-success-soft text-success"
              to="/platform/security-center"
            />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <div className="rounded-lg border border-line">
              <div className="flex items-center justify-between border-b border-line px-3 py-2">
                <h4 className="text-[12px] font-bold text-ink">آخر أحداث المستخدمين</h4>
                <Link to="/platform/audit" className="inline-flex items-center gap-1 text-[10.5px] font-bold text-success hover:underline">
                  السجل <ArrowLeft className="h-3 w-3" />
                </Link>
              </div>
              {summary.recentEvents.length === 0 ? (
                <p className="px-3 py-4 text-center text-[11px] font-semibold text-muted">لا توجد أحداث مستخدمين مسجلة بعد.</p>
              ) : (
                <ul className="divide-y divide-line-strong">
                  {summary.recentEvents.slice(0, 6).map((event) => (
                    <li key={event.id} className="flex items-center justify-between gap-2 px-3 py-2">
                      <div className="min-w-0">
                        <p className="truncate text-[11.5px] font-bold text-ink">{event.action}</p>
                        <p className="truncate text-[10px] text-muted">
                          {event.actorName || 'النظام'}
                          {event.resourceType ? ` · ${event.resourceType}` : ''}
                        </p>
                      </div>
                      <span className="shrink-0 text-[10px] text-muted">{formatDateTime(event.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="rounded-lg border border-line">
              <div className="border-b border-line px-3 py-2">
                <h4 className="text-[12px] font-bold text-ink">إجراءات تحكم سريعة</h4>
              </div>
              <div className="grid gap-1.5 p-2 sm:grid-cols-2">
                {CONTROL_SHORTCUTS.map((shortcut) => {
                  const Icon = shortcut.icon;
                  return (
                    <Link
                      key={shortcut.to}
                      to={shortcut.to}
                      className="flex items-start gap-2 rounded-lg border border-line px-2.5 py-2 transition hover:border-accent hover:bg-accent-soft/40"
                    >
                      <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                      <span className="min-w-0">
                        <span className="block truncate text-[11.5px] font-bold text-ink">{shortcut.label}</span>
                        <span className="block truncate text-[10px] text-muted">{shortcut.description}</span>
                      </span>
                    </Link>
                  );
                })}
              </div>
            </div>
          </div>
        </>
      )}

      {summary && (summary.provisioningFailed > 0 || summary.staffLocked > 0) && (
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-danger-border bg-danger-soft px-3 py-2 text-[11px] font-semibold text-danger">
          <XCircle className="h-3.5 w-3.5" />
          {summary.provisioningFailed > 0 && <span>{formatNumber(summary.provisioningFailed)} عملية تهيئة فاشلة</span>}
          {summary.staffLocked > 0 && <span>· {formatNumber(summary.staffLocked)} حساب فريق مقفل</span>}
          <Link to="/platform/users-control" className="mr-auto inline-flex items-center gap-1 underline">
            معالجة الآن <ArrowLeft className="h-3 w-3" />
          </Link>
        </div>
      )}
    </section>
  );
};

export default PlatformUserPlatformPanel;
