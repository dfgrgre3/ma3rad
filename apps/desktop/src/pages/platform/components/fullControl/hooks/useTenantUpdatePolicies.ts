import { useEffect, useState } from 'react';
import { platformAdminService } from '../../../../../services/domains/platform/PlatformAdminService';
import { centralPlatformClient } from '../../../../../services/domains/platform/CentralPlatformClient';
import { getCentralDataSourceState } from '../../../../../hooks/platform/useCentralDataSource';
import type { PlatformTenant } from '../../../../../services/domains/platform/platformTypes';
import {
  PlatformControlOverridesService,
  type TenantUpdatePolicy,
} from '../../../../../services/domains/platform/PlatformControlOverridesService';

interface ToastApi {
  success: (message: string) => void;
  error: (message: string) => void;
}

/** Tenant list + per-tenant update policies (channel / target version / freeze). */
export function useTenantUpdatePolicies(toast: ToastApi) {
  const [tenants, setTenants] = useState<PlatformTenant[]>([]);
  const [policies, setPolicies] = useState<TenantUpdatePolicy[]>([]);
  // Draft values so typing a target version does not write to the server on
  // every keystroke; it is committed on blur.
  const [versionDrafts, setVersionDrafts] = useState<Record<string, string>>({});

  useEffect(() => {
    const loadTenants = async () => {
      if (getCentralDataSourceState().active) {
        try {
          setTenants(await centralPlatformClient.listTenants());
          return;
        } catch {
          // Fall through to the local cache when the central server is unreachable.
        }
      }
      try {
        setTenants(platformAdminService.listTenants());
      } catch {
        setTenants([]);
      }
    };
    void loadTenants();
    setPolicies(PlatformControlOverridesService.listTenantUpdatePolicies());
    // Pull the authoritative policies from the central server (another admin
    // session may have changed them).
    void PlatformControlOverridesService.fetchTenantUpdatePoliciesFromServer().then((remote) => {
      if (remote?.length) setPolicies(remote);
    });
  }, []);

  const getPolicyForTenant = (tenant: PlatformTenant): TenantUpdatePolicy => {
    return (
      policies.find((p) => p.tenantId === tenant.id) ?? {
        tenantId: tenant.id,
        tenantName: tenant.name,
        channel: 'STABLE',
        targetVersion: 'v2.4.0',
        freezeUpdates: false,
        forceUpdatePending: false,
        lastUpdatedAt: new Date().toISOString(),
      }
    );
  };

  const updateTenantPolicy = async (tenant: PlatformTenant, patch: Partial<TenantUpdatePolicy>) => {
    const current = getPolicyForTenant(tenant);
    const updated: TenantUpdatePolicy = {
      ...current,
      ...patch,
      lastUpdatedAt: new Date().toISOString(),
    };
    setPolicies(PlatformControlOverridesService.saveTenantUpdatePolicy(updated));
    const res = await PlatformControlOverridesService.syncTenantUpdatePolicyToServer(updated);
    if (res.synced) {
      toast.success(`تم حفظ ومزامنة سياسة التحديثات للعميل: ${tenant.name}`);
    } else {
      toast.error(`تم الحفظ محلياً فقط، تعذر المزامنة: ${tenant.name}`);
    }
  };

  return { tenants, versionDrafts, setVersionDrafts, getPolicyForTenant, updateTenantPolicy };
}
