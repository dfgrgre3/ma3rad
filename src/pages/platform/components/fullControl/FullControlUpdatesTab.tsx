import React from 'react';
import type { PlatformTenant } from '../../../../services/domains/platform/platformTypes';
import type { TenantUpdatePolicy } from '../../../../services/domains/platform/PlatformControlOverridesService';
import { TenantUpdatePolicyCard } from './TenantUpdatePolicyCard';

interface FullControlUpdatesTabProps {
  tenants: PlatformTenant[];
  getPolicyForTenant: (tenant: PlatformTenant) => TenantUpdatePolicy;
  versionDrafts: Record<string, string>;
  setVersionDrafts: React.Dispatch<React.SetStateAction<Record<string, string>>>;
  updateTenantPolicy: (tenant: PlatformTenant, patch: Partial<TenantUpdatePolicy>) => Promise<void> | void;
}

export const FullControlUpdatesTab: React.FC<FullControlUpdatesTabProps> = ({
  tenants,
  getPolicyForTenant,
  versionDrafts,
  setVersionDrafts,
  updateTenantPolicy,
}) => {
  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-line bg-surface p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-black text-ink">
          إدارة قنوات التحديث والإصدارات لكل عميل ({tenants.length})
        </h3>
        {tenants.length === 0 ? (
          <p className="py-8 text-center text-xs text-muted">لا يوجد عملاء مسجلين حالياً.</p>
        ) : (
          <div className="space-y-2.5">
            {tenants.map((tenant) => (
              <TenantUpdatePolicyCard
                key={tenant.id}
                tenant={tenant}
                policy={getPolicyForTenant(tenant)}
                versionDrafts={versionDrafts}
                setVersionDrafts={setVersionDrafts}
                updateTenantPolicy={updateTenantPolicy}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
