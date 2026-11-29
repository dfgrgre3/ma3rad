import { platformAdminApiClient } from './PlatformAdminApiClient';

export interface InstallationEvent {
  eventType: 'SETUP_STARTED' | 'SETUP_COMPLETED' | 'SETUP_FAILED' | 'LICENSE_ACTIVATED' | 'DEVICE_REGISTERED';
  tenantId?: string;
  deviceId?: string;
  metadata?: Record<string, unknown>;
  timestamp: string;
}

const INSTALLATION_EVENTS_KEY = 'ceramisys_installation_events_v1';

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
        path: '/api/v1/platform/analytics/installation-events',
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

  clearEvents(): void {
    localStorage.removeItem(INSTALLATION_EVENTS_KEY);
  },
};
