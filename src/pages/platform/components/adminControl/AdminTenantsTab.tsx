import React from 'react';
import {
  Building2,
  Lock,
  Pencil,
  RefreshCw,
  Trash2,
  Unlock,
  UserPlus,
  Users,
} from 'lucide-react';
import { Button } from '../../../../components/ui/Button';
import { DataTable } from '../../../../components/ui/DataTable';
import { EmptyState } from '../../../../components/ui/StateViews';
import type { PlatformTenant, PlatformTenantUser } from '../../../../services/domains/platform/platformTypes';

interface AdminTenantsTabProps {
  tenants: PlatformTenant[];
  selectedTenantId: string;
  setSelectedTenantId: (id: string) => void;
  canManageTenantUsers: boolean;
  openTenantUserModal: (user?: PlatformTenantUser) => void;
  tenantUsersLoading: boolean;
  tenantUsers: PlatformTenantUser[];
  inputClass: string;
  provisioningBadge: (status?: string | null) => React.ReactNode;
  handleToggleTenantUserActive: (user: PlatformTenantUser) => void;
  handleDeleteTenantUser: (user: PlatformTenantUser) => void;
}

export const AdminTenantsTab: React.FC<AdminTenantsTabProps> = ({
  tenants,
  selectedTenantId,
  setSelectedTenantId,
  canManageTenantUsers,
  openTenantUserModal,
  tenantUsersLoading,
  tenantUsers,
  inputClass,
  provisioningBadge,
  handleToggleTenantUserActive,
  handleDeleteTenantUser,
}) => {
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-strong bg-primary/80 p-3.5 shadow-sm">
        <div className="flex items-center gap-3 flex-1 min-w-[280px]">
          <Building2 className="h-5 w-5 text-success shrink-0" />
          <div className="flex-1 max-w-md">
            <label className="block text-[11px] font-bold text-muted mb-1">اختر الشركة العميلة:</label>
            <select
              value={selectedTenantId}
              onChange={(e) => setSelectedTenantId(e.target.value)}
              className={`${inputClass} text-xs font-bold`}
            >
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.id}) — {t.status}
                </option>
              ))}
            </select>
          </div>
        </div>

        {canManageTenantUsers && (
          <Button
            size="sm"
            disabled={!selectedTenantId}
            onClick={() => openTenantUserModal()}
            leadingIcon={<UserPlus className="h-4 w-4" />}
          >
            إضافة مستخدم للعميل
          </Button>
        )}
      </div>

      <section className="overflow-hidden rounded-xl border border-line-strong bg-primary/70 shadow-sm">
        <header className="border-b border-line-strong px-4 py-3 bg-primary/40 flex items-center justify-between">
          <div>
            <h3 className="text-xs font-bold text-muted">
              مستخدمو نظام ERP للشركة المحددة ({tenantUsers.length} مستخدمين)
            </h3>
            <p className="text-[10.5px] text-muted">
              إدارة أدوار وحسابات موظفي المتجر أو المصنع التابع للعميل.
            </p>
          </div>
        </header>

        {tenantUsersLoading ? (
          <div className="py-16 text-center text-sm font-semibold text-muted">
            <RefreshCw className="inline-block h-5 w-5 animate-spin mb-2" />
            <p>جارٍ تحميل مستخدمي العميل...</p>
          </div>
        ) : tenantUsers.length === 0 ? (
          <EmptyState
            icon={Users}
            title="لا يوجد مستخدمون مسجلون لهذا العميل"
            description="يمكنك إنشاء مستخدم جديد وتعيين دوره (مدير، محاسب، مبيعات، كاشير، إلخ)."
          />
        ) : (
          <div className="overflow-x-auto">
            <DataTable
              ariaLabel="مستخدمو العميل"
              rows={tenantUsers}
              rowKey={(user) => user.id}
              minWidth={800}
              columns={[
                { key: 'name', header: 'اسم المستخدم', render: (user) => <span className="text-xs font-bold text-muted">{user.fullName}</span> },
                { key: 'login', header: 'اسم الدخول / البريد', render: (user) => <span className="text-xs text-muted">{user.email || user.username || '—'}</span> },
                { key: 'phone', header: 'رقم الهاتف', render: (user) => <span className="text-xs text-muted">{user.phone || '—'}</span> },
                { key: 'role', header: 'الدور في ERP', render: (user) => <span className="inline-flex rounded-md bg-primary border border-line-strong px-2.5 py-0.5 text-xs font-bold text-muted">{user.role}</span> },
                {
                  key: 'prov',
                  header: 'حالة التوفير',
                  render: (user) => (
                    <span title={user.lastError || user.identityUserId || ''}>
                      {provisioningBadge(user.provisioningStatus)}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: 'الحالة',
                  render: (user) => (
                    <span className={`inline-flex items-center gap-1 text-[11px] font-bold ${
                      user.status === 'ACTIVE' ? 'text-success' : user.status === 'INVITED' ? 'text-warning' : 'text-danger'
                    }`}>
                      {user.status === 'ACTIVE' ? 'نشط' : user.status === 'INVITED' ? 'في انتظار التفعيل' : 'معطل'}
                    </span>
                  ),
                },
                {
                  key: 'actions',
                  header: 'الإجراءات',
                  align: 'center',
                  render: (user) => (
                    <div className="flex items-center justify-center gap-1.5">
                      {canManageTenantUsers && (
                        <>
                          <button
                            onClick={() => openTenantUserModal(user)}
                            title="تعديل المستخدم"
                            className="rounded p-1 text-muted hover:bg-primary hover:text-muted"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            onClick={() => handleToggleTenantUserActive(user)}
                            title={user.status === 'ACTIVE' ? 'تعطيل الحساب' : 'تنشيط الحساب'}
                            className={`rounded p-1 ${
                              user.status === 'ACTIVE' ? 'text-warning hover:bg-warning/40' : 'text-success hover:bg-success/40'
                            }`}
                          >
                            {user.status === 'ACTIVE' ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            onClick={() => handleDeleteTenantUser(user)}
                            title="حذف المستخدم"
                            className="rounded p-1 text-danger hover:bg-danger/40"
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
          </div>
        )}
      </section>
    </div>
  );
};
