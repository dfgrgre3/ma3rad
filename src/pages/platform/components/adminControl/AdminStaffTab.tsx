import React from 'react';
import {
  BadgeCheck,
  CheckCircle2,
  Lock,
  Pencil,
  RefreshCw,
  Search,
  Shield,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  XCircle,
} from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { DataTable } from '../../../../components/ui/DataTable';
import { EmptyState } from '../../../../components/ui/StateViews';
import type { PlatformStaff, PlatformStaffRole } from '../../../../services/domains/platform/platformTypes';

interface AdminStaffTabProps {
  staffSearch: string;
  setStaffSearch: (s: string) => void;
  staffRoleFilter: string;
  setStaffRoleFilter: (r: string) => void;
  canManageStaff: boolean;
  canDeleteStaff: boolean;
  openStaffModal: (staff?: PlatformStaff) => void;
  staffLoading: boolean;
  staffList: PlatformStaff[];
  staffRoles: Array<{ role: string; title: string; description: string }>;
  roleBadgeStyle: Record<PlatformStaffRole, { bg: string; text: string; label: string }>;
  inputClass: string;
  formatDateTime: (iso: string) => string;
  handleToggleStaffActive: (staff: PlatformStaff) => void;
  handleDeleteStaff: (staff: PlatformStaff) => void;
}

export const AdminStaffTab: React.FC<AdminStaffTabProps> = ({
  staffSearch,
  setStaffSearch,
  staffRoleFilter,
  setStaffRoleFilter,
  canManageStaff,
  canDeleteStaff,
  openStaffModal,
  staffLoading,
  staffList,
  staffRoles,
  roleBadgeStyle,
  inputClass,
  formatDateTime,
  handleToggleStaffActive,
  handleDeleteStaff,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-primary/80 p-3.5 shadow-sm">
        <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[280px]">
          <div className="relative min-w-[220px]">
            <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={staffSearch}
              onChange={(e) => setStaffSearch(e.target.value)}
              placeholder="ابحث بالاسم أو البريد أو الهاتف..."
              className={`${inputClass} pr-9 text-xs`}
            />
          </div>

          <select
            value={staffRoleFilter}
            onChange={(e) => setStaffRoleFilter(e.target.value)}
            className={`${inputClass} text-xs max-w-[190px]`}
          >
            <option value="">جميع الأدوار الوظيفية</option>
            <option value="SUPER_ADMIN">مالك المنصة (Super Admin)</option>
            <option value="PLATFORM_ADMIN">مدير منصة (Platform Admin)</option>
            <option value="SUPPORT_AGENT">دعم فني (Support Specialist)</option>
            <option value="OPERATIONS_ENGINEER">مهندس عمليات (Operations)</option>
            <option value="BILLING_SPECIALIST">أخصائي فواتير (Billing)</option>
            <option value="LICENSE_MANAGER">إدارة التراخيص (Licensing)</option>
          </select>
        </div>

        {canManageStaff && (
          <Button
            size="sm"
            onClick={() => openStaffModal()}
            leadingIcon={<UserPlus className="h-4 w-4" />}
          >
            إضافة موظف منصة جديد
          </Button>
        )}
      </div>

      <section className="overflow-hidden rounded-xl border border-line-strong bg-primary/70 shadow-sm">
        {staffLoading ? (
          <div className="py-16 text-center text-sm font-semibold text-muted">
            <RefreshCw className="inline-block h-5 w-5 animate-spin mb-2" />
            <p>جارٍ تحميل موظفي المنصة...</p>
          </div>
        ) : staffList.length === 0 ? (
          <EmptyState
            icon={Users}
            title="لا يوجد موظفون مسجلون"
            description="قم بإضافة موظفين للمنصة وتعيين أدوارهم وصلاحياتهم."
          />
        ) : (
          <div className="overflow-x-auto">
            <DataTable
              ariaLabel="موظفو المنصة"
              rows={staffList}
              rowKey={(staff) => staff.id}
              minWidth={850}
              columns={[
                {
                  key: 'staff',
                  header: 'الموظف والبريد الإلكتروني',
                  render: (staff) => {
                    const isOwner = staff.role === 'SUPER_ADMIN';
                    return (
                      <span className="flex items-center gap-2.5">
                        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-primary text-muted font-bold text-xs">
                          {staff.fullName.charAt(0)}
                        </span>
                        <span>
                          <span className="block text-xs font-bold text-muted flex items-center gap-1.5">
                            {staff.fullName}
                            {isOwner && (
                              <span title="مالك المنصة" className="inline-flex items-center">
                                <BadgeCheck className="h-3.5 w-3.5 text-primary" />
                              </span>
                            )}
                          </span>
                          <span className="block text-[11px] text-muted">{staff.email}</span>
                        </span>
                      </span>
                    );
                  },
                },
                {
                  key: 'role',
                  header: 'الدور الوظيفي بالمنصة',
                  render: (staff) => {
                    const badge = roleBadgeStyle[staff.role] || { bg: 'bg-primary', text: 'text-muted', label: staff.role };
                    return (
                      <span className={`inline-flex items-center rounded-md border px-2.5 py-1 text-[11px] font-bold ${badge.bg} ${badge.text}`}>
                        {badge.label}
                      </span>
                    );
                  },
                },
                {
                  key: 'perms',
                  header: 'الصلاحيات المتاحة والمقيدة',
                  render: (staff) => {
                    if (staff.role === 'SUPER_ADMIN') return <span className="text-xs text-muted">وصول كامل لكافة الأنظمة (*)</span>;
                    if (staff.role === 'SUPPORT_AGENT') return <span className="text-xs text-muted">تذاكر الدعم · جلسات Remote · التشخيص (مقيد الفواتير والأسعار)</span>;
                    if (staff.role === 'OPERATIONS_ENGINEER') return <span className="text-xs text-muted">العمليات · النسخ الاحتياطي · المزامنة (مقيد الفواتير والتراخيص)</span>;
                    if (staff.role === 'BILLING_SPECIALIST') return <span className="text-xs text-muted">الفوترة والمدفوعات · الاشتراكات (مقيد البنية والتراخيص)</span>;
                    if (staff.role === 'LICENSE_MANAGER') return <span className="text-xs text-muted">إصدار التراخيص · الأجهزة والربط (مقيد الفواتير والعمليات)</span>;
                    return <span className="text-xs text-muted">إدارة منصة عامة</span>;
                  },
                },
                {
                  key: 'status',
                  header: 'الحالة',
                  render: (staff) => (
                    <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${staff.isActive ? 'text-success' : 'text-danger'}`}>
                      {staff.isActive ? <CheckCircle2 className="h-3.5 w-3.5" /> : <XCircle className="h-3.5 w-3.5" />}
                      {staff.isActive ? 'نشط' : 'معطل'}
                    </span>
                  ),
                },
                {
                  key: 'created',
                  header: 'تاريخ الإضافة',
                  render: (staff) => <span className="text-xs text-muted">{formatDateTime(staff.createdAt)}</span>,
                },
                {
                  key: 'actions',
                  header: 'الإجراءات',
                  align: 'center',
                  render: (staff) => {
                    const isOwner = staff.role === 'SUPER_ADMIN';
                    return (
                      <div className="flex items-center justify-center gap-1.5">
                        {canManageStaff && (
                          <button
                            onClick={() => openStaffModal(staff)}
                            title="تعديل الموظف"
                            className="rounded p-1 text-muted hover:bg-primary hover:text-muted transition-colors"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                        )}
                        {!isOwner && canManageStaff && (
                          <>
                            <button
                              onClick={() => handleToggleStaffActive(staff)}
                              title={staff.isActive ? 'تعطيل الحساب' : 'تنشيط الحساب'}
                              className={`rounded p-1 transition-colors ${
                                staff.isActive
                                  ? 'text-warning hover:bg-warning/40'
                                  : 'text-success hover:bg-success/40'
                              }`}
                            >
                              {staff.isActive ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                            </button>
                            {canDeleteStaff && (
                              <button
                                onClick={() => handleDeleteStaff(staff)}
                                title="حذف الموظف"
                                className="rounded p-1 text-danger hover:bg-danger/40 transition-colors"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    );
                  },
                },
              ]}
            />
          </div>
        )}
      </section>

      <section className="rounded-xl border border-line-strong bg-primary/60 p-4 shadow-sm">
        <h3 className="text-xs font-bold text-muted mb-3 flex items-center gap-2">
          <Shield className="h-4 w-4 text-success" />
          مصفوفة الأدوار الوظيفية وعزل الصلاحيات في المنصة (Platform RBAC Rules)
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {staffRoles.map((roleDef) => (
            <div key={roleDef.role} className="rounded-lg border border-line-strong bg-primary/50 p-3">
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs font-bold text-muted">{roleDef.title}</span>
                <span className="text-[10px] text-muted font-mono">{roleDef.role}</span>
              </div>
              <p className="text-[11px] text-muted leading-relaxed">{roleDef.description}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
};
