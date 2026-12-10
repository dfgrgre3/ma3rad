// Admin endpoints that previously had no UI: emergency incident log, system
// health metrics, analytics summary and the admin-control action log.
import type { PlatformAdminApiCore } from './core';

export interface CentralEmergencyEvent {
  id: string;
  title: string;
  description?: string | null;
  severity: string;
  status: string;
  affected_tenants?: string | null;
  actions_taken?: string | null;
  created_by?: string | null;
  created_at: string;
  resolved_at?: string | null;
}

export interface CentralHealthMetric {
  metric_name: string;
  metric_value: number;
  metric_unit?: string | null;
  status: string;
  details?: string | null;
  recorded_at: string;
}

export interface CentralAnalyticsSummary {
  eventTypes: Array<{ event_type: string; count: number }>;
  tenantActivity: Array<{ tenant_id: string; count: number }>;
  dailyEvents: Array<{ date: string; count: number }>;
}

export interface CentralAdminAction {
  id: string;
  action_type: string;
  target_type?: string | null;
  target_id?: string | null;
  details?: string | null;
  status: string;
  executed_by?: string | null;
  created_at: string;
}

export interface CentralAppConfigRow {
  id: string;
  config_key: string;
  config_value: string;
  description?: string | null;
  is_active: number;
  updated_at: string;
}

export interface CentralActivitySettingRow {
  id: string;
  activity_type: string;
  is_enabled: number;
  settings?: string | null;
  updated_at: string;
}

export interface CentralCustomizationRow {
  id: string;
  tenant_id?: string | null;
  page_key: string;
  element_key: string;
  is_visible: number;
  custom_label?: string | null;
  custom_order?: number | null;
  updated_at: string;
}

export interface CentralIntegrationAdapter {
  type: string;
  labelAr?: string;
  labelEn?: string;
}

export interface CentralRemoteSession {
  id: string;
  ticketId: string;
  technicianName: string;
  startedAt: string;
  expiresAt: string;
}

export interface CentralSupportAccessToken {
  token: string;
  jti: string;
  keyId: string;
  expiresAt: string;
  tenantUserId: string;
}

export interface AdminExtrasApi {
  listActiveRemoteSessions(this: PlatformAdminApiCore, tenantId: string): Promise<CentralRemoteSession[]>;
  issueSupportAccessToken(
    this: PlatformAdminApiCore,
    tenantId: string,
    userId: string,
    input: { remoteSessionId: string; reason: string; durationMinutes?: number },
  ): Promise<CentralSupportAccessToken>;
  listGlobalAppConfig(this: PlatformAdminApiCore): Promise<CentralAppConfigRow[]>;
  saveGlobalAppConfig(
    this: PlatformAdminApiCore,
    input: { configKey: string; configValue: string; description?: string; isActive?: boolean },
  ): Promise<CentralAppConfigRow>;
  listActivitySettings(this: PlatformAdminApiCore): Promise<CentralActivitySettingRow[]>;
  saveActivitySetting(
    this: PlatformAdminApiCore,
    input: { activityType: string; isEnabled: boolean; settings?: Record<string, unknown> },
  ): Promise<CentralActivitySettingRow>;
  listGlobalCustomization(this: PlatformAdminApiCore, filters?: { tenantId?: string; pageKey?: string }): Promise<CentralCustomizationRow[]>;
  saveGlobalCustomization(
    this: PlatformAdminApiCore,
    input: { tenantId?: string | null; pageKey: string; elementKey: string; isVisible: boolean; customLabel?: string; customOrder?: number },
  ): Promise<CentralCustomizationRow>;
  getEffectiveCustomization(this: PlatformAdminApiCore, tenantId?: string): Promise<unknown>;
  listIntegrationAdapters(this: PlatformAdminApiCore): Promise<CentralIntegrationAdapter[]>;
  listEmergencyEvents(this: PlatformAdminApiCore): Promise<CentralEmergencyEvent[]>;
  createEmergencyEvent(
    this: PlatformAdminApiCore,
    input: { title: string; description?: string; severity?: string; affectedTenants?: string[] },
  ): Promise<CentralEmergencyEvent>;
  updateEmergencyEvent(
    this: PlatformAdminApiCore,
    id: string,
    input: { status?: string; actionsTaken?: string },
  ): Promise<CentralEmergencyEvent>;
  getSystemHealthMetrics(this: PlatformAdminApiCore): Promise<CentralHealthMetric[]>;
  getAnalyticsSummary(this: PlatformAdminApiCore): Promise<CentralAnalyticsSummary>;
  listAdminActions(this: PlatformAdminApiCore): Promise<CentralAdminAction[]>;
}

export function createAdminExtrasApi(): AdminExtrasApi {
  return {
    async listActiveRemoteSessions(this: PlatformAdminApiCore, tenantId: string) {
      const rows = await this.request<CentralRemoteSession[]>({
        path: `/api/v1/admin/tenants/${encodeURIComponent(tenantId)}/remote-sessions/active`,
        method: 'GET',
      });
      return Array.isArray(rows) ? rows : [];
    },
    async issueSupportAccessToken(this: PlatformAdminApiCore, tenantId: string, userId: string, input) {
      return this.request<CentralSupportAccessToken>({
        path: `/api/v1/admin/tenants/${encodeURIComponent(tenantId)}/users/${encodeURIComponent(userId)}/impersonate`,
        method: 'POST',
        body: input,
      });
    },
    async listGlobalAppConfig(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralAppConfigRow[]>({ path: '/api/v1/admin/app-config', method: 'GET' });
      return env.data ?? [];
    },
    async saveGlobalAppConfig(this: PlatformAdminApiCore, input) {
      const env = await this.requestEnvelope<CentralAppConfigRow>({ path: '/api/v1/admin/app-config', method: 'PUT', body: input });
      return env.data as CentralAppConfigRow;
    },
    async listActivitySettings(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralActivitySettingRow[]>({ path: '/api/v1/admin/activity-settings', method: 'GET' });
      return env.data ?? [];
    },
    async saveActivitySetting(this: PlatformAdminApiCore, input) {
      const env = await this.requestEnvelope<CentralActivitySettingRow>({ path: '/api/v1/admin/activity-settings', method: 'PUT', body: input });
      return env.data as CentralActivitySettingRow;
    },
    async listGlobalCustomization(this: PlatformAdminApiCore, filters = {}) {
      const qs = new URLSearchParams();
      if (filters.tenantId) qs.set('tenantId', filters.tenantId);
      if (filters.pageKey) qs.set('pageKey', filters.pageKey);
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const env = await this.requestEnvelope<CentralCustomizationRow[]>({ path: `/api/v1/admin/customization${suffix}`, method: 'GET' });
      return env.data ?? [];
    },
    async saveGlobalCustomization(this: PlatformAdminApiCore, input) {
      const env = await this.requestEnvelope<CentralCustomizationRow>({ path: '/api/v1/admin/customization', method: 'PUT', body: input });
      return env.data as CentralCustomizationRow;
    },
    async getEffectiveCustomization(this: PlatformAdminApiCore, tenantId?: string) {
      const suffix = tenantId ? `?tenantId=${encodeURIComponent(tenantId)}` : '';
      const env = await this.requestEnvelope<unknown>({ path: `/api/v1/admin/customization/effective${suffix}`, method: 'GET' });
      return env.data ?? null;
    },
    async listIntegrationAdapters(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralIntegrationAdapter[]>({ path: '/api/v1/admin/integrations/adapters', method: 'GET' });
      return env.data ?? [];
    },
    async listEmergencyEvents(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralEmergencyEvent[]>({
        path: '/api/v1/admin/emergency/events',
        method: 'GET',
      });
      return env.data ?? [];
    },
    async createEmergencyEvent(this: PlatformAdminApiCore, input) {
      const env = await this.requestEnvelope<CentralEmergencyEvent>({
        path: '/api/v1/admin/emergency/events',
        method: 'POST',
        body: input,
      });
      return env.data as CentralEmergencyEvent;
    },
    async updateEmergencyEvent(this: PlatformAdminApiCore, id, input) {
      const env = await this.requestEnvelope<CentralEmergencyEvent>({
        path: `/api/v1/admin/emergency/events/${encodeURIComponent(id)}`,
        method: 'PUT',
        body: input,
      });
      return env.data as CentralEmergencyEvent;
    },
    async getSystemHealthMetrics(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralHealthMetric[]>({
        path: '/api/v1/admin/system-health',
        method: 'GET',
      });
      return env.data ?? [];
    },
    async getAnalyticsSummary(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralAnalyticsSummary>({
        path: '/api/v1/admin/analytics/summary',
        method: 'GET',
      });
      return env.data ?? { eventTypes: [], tenantActivity: [], dailyEvents: [] };
    },
    async listAdminActions(this: PlatformAdminApiCore) {
      const env = await this.requestEnvelope<CentralAdminAction[]>({
        path: '/api/v1/admin/admin-control/actions',
        method: 'GET',
      });
      return env.data ?? [];
    },
  };
}
