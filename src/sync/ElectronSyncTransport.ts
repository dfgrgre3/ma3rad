import type { SyncEvent, SyncPullResult, SyncPushResult, SyncSnapshotResult, SyncTransport } from '../types/sync/index.ts';

export interface SyncIpcBridge {
  pushEvents(events: SyncEvent[]): Promise<SyncPushResult>;
  pullEvents(scope: string, cursor: string | null, limit: number): Promise<SyncPullResult>;
  pullSnapshot?(scope: string, cursor: string | null, pin: string | null, limit: number): Promise<SyncSnapshotResult | null>;
}

export class ElectronSyncTransport implements SyncTransport {
  private readonly bridge: SyncIpcBridge;
  pullSnapshot?: SyncTransport['pullSnapshot'];
  constructor(bridge: SyncIpcBridge) {
    this.bridge = bridge;
    // Only offered when the host bridge supports it; the engine then falls back to the event log.
    if (bridge.pullSnapshot) {
      this.pullSnapshot = (scope, cursor, pin, limit) => bridge.pullSnapshot!(scope, cursor, pin, limit);
    }
  }

  pushEvents(events: SyncEvent[]): Promise<SyncPushResult> {
    return this.bridge.pushEvents(events);
  }

  pullEvents(scope: string, cursor: string | null, limit: number): Promise<SyncPullResult> {
    return this.bridge.pullEvents(scope, cursor, limit);
  }
}
