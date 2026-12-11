import React from 'react';
import { tabs, statusLabels } from './facilityHelpers';
import type { useFacilityManagementBase } from './useFacilityManagementBase';
import type { useFacilityManagementPart2 } from './useFacilityManagementPart2';

export function useFacilityManagementPart3(s: ReturnType<typeof useFacilityManagementBase> & ReturnType<typeof useFacilityManagementPart2>) {
  const { activeTab, service, setWoAttachments, setWoHistory } = s;
  const statusBadge = (status: string) => {
    const tone = ['COMPLETED', 'ACTIVE', 'PASS', 'CLOSED'].includes(status) ? 'border-success-border bg-success-soft text-success'
      : ['FAIL', 'OUT_OF_SERVICE', 'EXPIRED', 'CANCELLED'].includes(status) ? 'border-danger-border bg-danger-soft text-danger'
        : ['IN_PROGRESS', 'OBSERVATION', 'MAINTENANCE', 'HIGH', 'URGENT'].includes(status) ? 'border-warning-border bg-warning-soft text-warning'
          : 'border-line bg-surface-sunken text-ink';
    return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-bold ${tone}`}>{statusLabels[status] || status}</span>;
  };

  const loadWoDetail = (id: string) => {
    setWoAttachments(service.getWorkOrderAttachments(id));
    setWoHistory(service.getWorkOrderHistory(id));
  };
  const activeTabInfo = tabs.find((tab) => tab.key === activeTab)!;

  return {
    activeTabInfo,
    loadWoDetail,
    statusBadge,
  };
}
