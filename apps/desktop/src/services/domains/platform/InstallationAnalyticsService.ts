import { platformAdminApiClient } from './PlatformAdminApiClient';

export interface InstallationEvent {
  eventType: 'SETUP_STARTED' | 'SETUP_COMPLETED' | 'SETUP_FAILED' | 'LICENSE_ACTIVATED' | 'DEVICE_REGISTERED';
  tenantId?: string;
  deviceId?: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

const INSTALLATION_EVENTS_KEY = 'ceramisys_installation_events_v1';
const INSTALLATION_EVENT_TYPES = new Set([
  'SETUP_STARTED', 'SETUP_COMPLETED', 'SETUP_FAILED', 'LICENSE_ACTIVATED', 'DEVICE_REGISTERED',
]);

function readEvents(): InstallationEvent[] {
  try {
    const raw = localStorage.getItem(INSTALLATION_EVENTS_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeEvents(events: InstallationEvent[]): void {
  try {
    localStorage.setItem(INSTALLATION_EVENTS_KEY, JSON.stringify(events));
  } catch (err) {
    console.error('[InstallationAnalytics] Failed to write events:', err);
  }
}

export const InstallationAnalyticsService = {
  trackEvent(event: Omit<InstallationEvent, 'timestamp'>): void {
    const events = readEvents();
    events.push({
      ...event,
      timestamp: new Date().toISOString(),
    });
    writeEvents(events);

    // Also send to server if possible
    void this.syncToServer(event).catch((err) => {
      console.warn('[InstallationAnalytics] Failed to sync event to server:', err);
    });
  },

  async syncToServer(event: Omit<InstallationEvent, 'timestamp'>): Promise<void> {
    const payload = {
      eventType: event.eventType,
      tenantId: event.tenantId,
      deviceId: event.deviceId,
      metadata: event.metadata,
    };

    // Try to send to platform analytics endpoint
    try {
      await platformAdminApiClient.requestEnvelope({
        path: '/api/v1/telemetry/installation-events',
        method: 'POST',
        body: payload,
      });
    } catch (err) {
      // Silently fail - this is best-effort analytics
      console.debug('[InstallationAnalytics] Server sync failed:', err);
    }
  },

  getEvents(): InstallationEvent[] {
    return readEvents();
  },

  /** Installation events stored server-side (platform_analytics_events). */
  async fetchServerEvents(limit = 500): Promise<InstallationEvent[]> {
    try {
      const res = await platformAdminApiClient.requestEnvelope<unknown>({
        path: `/api/v1/admin/analytics/events?limit=${limit}`,
        method: 'GET',
      });
      const rows = Array.isArray(res.data) ? (res.data as any[]) : [];
      return rows
        .filter((row) => INSTALLATION_EVENT_TYPES.has(String(row?.event_type || '').toUpperCase()))
        .map((row) => {
          let meta: Record<string, unknown> = {};
          try {
            meta = typeof row.metadata === 'string' ? JSON.parse(row.metadata) : (row.metadata || {});
          } catch { meta = {}; }
          return {
            eventType: String(row.event_type).toUpperCase() as InstallationEvent['eventType'],
            tenantId: row.tenant_id ?? undefined,
            deviceId: row.actor_id ?? (meta.deviceId as string | undefined),
            metadata: meta && typeof meta === 'object' ? meta : undefined,
            timestamp: String(row.created_at || new Date().toISOString()),
          };
        });
    } catch {
      return [];
    }
  },

  /** Server events are the source of truth; local events fill unsynced gaps. */
  async getMergedEvents(): Promise<InstallationEvent[]> {
    const [server, local] = await Promise.all([this.fetchServerEvents(), Promise.resolve(this.getEvents())]);
    if (!server.length) return local;
    const seen = new Set(
      server.map((e) => `${e.eventType}|${e.tenantId || ''}|${e.deviceId || ''}|${Math.floor(new Date(e.timestamp).getTime() / 60000)}`)
    );
    const extraLocal = local.filter((e) => {
      const key = `${e.eventType}|${e.tenantId || ''}|${e.deviceId || ''}|${Math.floor(new Date(e.timestamp).getTime() / 60000)}`;
      return !seen.has(key);
    });
    return [...server, ...extraLocal];
  },

  clearEvents(): void {
    localStorage.removeItem(INSTALLATION_EVENTS_KEY);
  },
};
