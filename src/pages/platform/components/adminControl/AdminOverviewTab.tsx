import React from 'react';
import {
  AlertTriangle,
  Clock,
  Eye,
  KeyRound,
  Layers,
  Lock,
  RefreshCw,
  Search,
  Shield,
  Users,
  XCircle,
} from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { EmptyState } from '../../../../components/ui/StateViews';
import type {
  PlatformStaffRole,
  PlatformUsersOverview,
  PlatformUsersSearchResults,
} from '../../../../services/domains/platform/platformTypes';

interface AdminOverviewTabProps {
  overview: PlatformUsersOverview | null;
  overviewLoading: boolean;
  loadOverview: () => Promise<void>;
  setActiveTab: (tab: 'OVERVIEW' | 'STAFF' | 'TENANTS' | 'ALL_USERS') => void;
  setStaffRoleFilter: (role: string) => void;
  hubSearch: string;
  setHubSearch: (q: string) => void;
  hubSearching: boolean;
  hubResults: PlatformUsersSearchResults | null;
  openUserDetail: (kind: 'staff' | 'tenant', id: string) => Promise<void>;
  roleBadgeStyle: Record<PlatformStaffRole, { bg: string; text: string; label: string }>;
  provisioningStatusMeta: Record<string, { label: string; className: string }>;
  inputClass: string;
  formatDateTime: (iso: string) => string;
}

export const AdminOverviewTab: React.FC<AdminOverviewTabProps> = ({
  overview,
  overviewLoading,
  loadOverview,
  setActiveTab,
  setStaffRoleFilter,
  hubSearch,
  setHubSearch,
  hubSearching,
  hubResults,
  openUserDetail,
  roleBadgeStyle,
  provisioningStatusMeta,
  inputClass,
  formatDateTime,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-primary/80 p-3.5 shadow-sm">
        <p className="text-[11.5px] font-semibold text-muted">
          نظرة موحدة على كل هويات المستخدمين: موظفو المنصة + مستخدمو العملاء + حالة التوفير والمزامنة.
        </p>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void loadOverview()} leadingIcon={<RefreshCw className="h-4 w-4" />}>
            تحديث
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setActiveTab('STAFF')} leadingIcon={<Shield className="h-4 w-4" />}>
            موظفو المنصة
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setActiveTab('ALL_USERS')} leadingIcon={<Layers className="h-4 w-4" />}>
            دليل كل المستخدمين
          </Button>
        </div>
      </div>

      {overviewLoading && !overview ? (
        <div className="py-16 text-center text-sm font-semibold text-muted">
          <RefreshCw className="inline-block h-5 w-5 animate-spin mb-2" />
          <p>جارٍ تحميل نظرة المستخدمين...</p>
        </div>
      ) : overview ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: 'موظفو المنصة', value: overview.staff.total, sub: `${overview.staff.active} نشط`, icon: <Shield className="h-4 w-4" />, tone: 'text-primary' },
              { label: 'مستخدمو العملاء', value: overview.tenantUsers.total, sub: `${overview.tenantUsers.newLast7Days} جديد آخر 7 أيام`, icon: <Users className="h-4 w-4" />, tone: 'text-success' },
              { label: 'دعوات بانتظار التفعيل', value: overview.tenantUsers.byStatus.INVITED ?? 0, sub: 'INVITED', icon: <Clock className="h-4 w-4" />, tone: 'text-warning' },
              { label: 'حسابات مقفلة / بانتظار تغيير كلمة المرور', value: overview.staff.locked + overview.staff.mustChangePassword, sub: `${overview.staff.locked} مقفل · ${overview.staff.mustChangePassword} كلمة مرور`, icon: <KeyRound className="h-4 w-4" />, tone: 'text-warning' },
              { label: 'قيد التوفير / المزامنة', value: overview.provisioning.pending, sub: 'PENDING + CLAIMED', icon: <RefreshCw className="h-4 w-4" />, tone: 'text-info' },
              { label: 'فشل التوفير', value: overview.provisioning.failed, sub: 'FAILED jobs', icon: <AlertTriangle className="h-4 w-4" />, tone: overview.provisioning.failed > 0 ? 'text-danger' : 'text-muted' },
              { label: 'مستخدمون موقوفون', value: overview.tenantUsers.byStatus.SUSPENDED ?? 0, sub: 'SUSPENDED', icon: <Lock className="h-4 w-4" />, tone: 'text-danger' },
              { label: 'حسابات معطلة (موظفون)', value: overview.staff.inactive, sub: 'inactive staff', icon: <XCircle className="h-4 w-4" />, tone: 'text-muted' },
            ].map((card) => (
              <div key={card.label} className="rounded-xl border border-line-strong bg-primary/70 p-4 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-bold text-muted">{card.label}</span>
                  <span className={card.tone}>{card.icon}</span>
                </div>
                <p className="mt-2 text-2xl font-black text-ink">{card.value}</p>
                <p className="mt-0.5 text-[10.5px] text-muted">{card.sub}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-xl border border-line-strong bg-primary/70 p-4 shadow-sm">
              <h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-muted">
                <Shield className="h-4 w-4 text-success" /> موظفو المنصة حسب الدور
              </h3>
              <div className="flex flex-wrap gap-2">
                {Object.entries(overview.staff.byRole).length === 0 && <span className="text-[11px] text-muted">لا يوجد موظفون.</span>}
                {Object.entries(overview.staff.byRole).map(([role, count]) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => { setStaffRoleFilter(role); setActiveTab('STAFF'); }}
                    className="rounded-lg border border-line-strong bg-primary px-3 py-1.5 text-[11px] font-bold text-muted hover:border-success hover:text-success"
                    title="عرض في تبويب الموظفين"
                  >
                    {roleBadgeStyle[role as PlatformStaffRole]?.label ?? role}: <span className="text-ink">{count}</span>
                  </button>
                ))}
              </div>
            </section>

            <section className="rounded-xl border border-line-strong bg-primary/70 p-4 shadow-sm">
              <h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-muted">
                <Users className="h-4 w-4 text-success" /> مستخدمو العملاء — الحالة والتوفير
              </h3>
              <div className="grid grid-cols-2 gap-2 text-[11px]">
                {(['ACTIVE', 'INVITED', 'SUSPENDED'] as const).map((s) => (
                  <div key={s} className="flex items-center justify-between rounded-lg bg-primary px-3 py-2">
                    <span className="font-semibold text-muted">{s === 'ACTIVE' ? 'نشط' : s === 'INVITED' ? 'مدعو' : 'موقوف'}</span>
                    <span className="font-black text-ink">{overview.tenantUsers.byStatus[s] ?? 0}</span>
                  </div>
                ))}
                {(['PROVISIONED', 'PENDING', 'INVITED', 'FAILED', 'DIRECTORY_ONLY', 'NOT_REQUESTED'] as const).map((p) => (
                  <div key={p} className="flex items-center justify-between rounded-lg bg-primary px-3 py-2">
                    <span className="font-semibold text-muted">{provisioningStatusMeta[p]?.label ?? p}</span>
                    <span className="font-black text-ink">{overview.tenantUsers.byProvisioning[p] ?? 0}</span>
                  </div>
                ))}
              </div>
            </section>
          </div>

          <section className="rounded-xl border border-line-strong bg-primary/70 p-4 shadow-sm">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-muted">
              <Search className="h-4 w-4 text-success" /> بحث موحد عبر موظفي المنصة ومستخدمي العملاء
            </h3>
            <div className="relative max-w-xl">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
              <input
                type="text"
                value={hubSearch}
                onChange={(e) => setHubSearch(e.target.value)}
                placeholder="ابحث بالاسم أو اسم الدخول أو البريد (موظف أو مستخدم عميل)..."
                className={`${inputClass} pr-9 text-xs`}
              />
            </div>

            {hubSearching && <p className="mt-3 text-[11px] font-semibold text-muted">جارٍ البحث...</p>}

            {hubResults && !hubSearching && (
              <div className="mt-3 grid gap-3 lg:grid-cols-2">
                <div>
                  <p className="mb-1.5 text-[11px] font-bold text-muted">موظفو المنصة ({hubResults.staff.length})</p>
                  {hubResults.staff.length === 0 ? (
                    <p className="rounded-lg bg-primary p-3 text-[11px] text-muted">لا نتائج.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {hubResults.staff.map((s) => (
                        <li key={s.id} className="flex items-center justify-between gap-2 rounded-lg border border-line-strong bg-primary px-3 py-2">
                          <span className="min-w-0">
                            <span className="block truncate text-[11.5px] font-bold text-ink">{s.fullName}</span>
                            <span className="block truncate text-[10.5px] text-muted" dir="ltr">{s.email || s.username} · {s.role}</span>
                          </span>
                          <Button variant="secondary" size="sm" onClick={() => void openUserDetail('staff', s.id)} leadingIcon={<Eye className="h-3.5 w-3.5" />}>
                            تفاصيل
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <div>
                  <p className="mb-1.5 text-[11px] font-bold text-muted">مستخدمو العملاء ({hubResults.tenantUsers.length})</p>
                  {hubResults.tenantUsers.length === 0 ? (
                    <p className="rounded-lg bg-primary p-3 text-[11px] text-muted">لا نتائج.</p>
                  ) : (
                    <ul className="space-y-1.5">
                      {hubResults.tenantUsers.map((u) => (
                        <li key={`${u.tenantId}:${u.id}`} className="flex items-center justify-between gap-2 rounded-lg border border-line-strong bg-primary px-3 py-2">
                          <span className="min-w-0">
                            <span className="block truncate text-[11.5px] font-bold text-ink">{u.fullName}</span>
                            <span className="block truncate text-[10.5px] text-muted">{u.tenantName} · {u.username || u.email || '—'}</span>
                          </span>
                          <Button variant="secondary" size="sm" onClick={() => void openUserDetail('tenant', u.id)} leadingIcon={<Eye className="h-3.5 w-3.5" />}>
                            تفاصيل
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
          </section>

          <section className="rounded-xl border border-line-strong bg-primary/70 p-4 shadow-sm">
            <h3 className="mb-3 flex items-center gap-2 text-xs font-bold text-muted">
              <Clock className="h-4 w-4 text-success" /> آخر نشاطات المستخدمين
            </h3>
            {overview.recentEvents.length === 0 ? (
              <EmptyState icon={Clock} title="لا توجد أحداث حديثة" />
            ) : (
              <ul className="divide-y divide-line">
                {overview.recentEvents.map((ev) => (
                  <li key={ev.id} className="flex items-center justify-between gap-3 py-2 text-[11.5px]">
                    <span className="min-w-0">
                      <span className="font-bold text-ink">{ev.action}</span>
                      <span className="mr-2 text-muted">{ev.actorName ? `بواسطة ${ev.actorName}` : ''}</span>
                      {ev.resourceId && <span className="mr-1 font-mono text-[10px] text-muted" dir="ltr">#{String(ev.resourceId).slice(0, 14)}</span>}
                    </span>
                    <span className="shrink-0 text-[10.5px] text-muted">{ev.createdAt ? formatDateTime(ev.createdAt) : '—'}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
};
