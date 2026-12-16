import type { SyncTransport } from '../types/sync/index.ts';
import { ElectronSyncTransport, type SyncIpcBridge } from './ElectronSyncTransport.ts';
import { HttpSyncTransport, type HttpSyncTransportOptions } from './HttpSyncTransport.ts';

export interface CreateSyncTransportOptions {
  /** Electron IPC bridge when running inside Electron Desktop. */
  ipcBridge?: SyncIpcBridge | null;
  /** HTTP options when running on Web or without IPC bridge. */
  http: HttpSyncTransportOptions;
}

/**
 * Selects ElectronSyncTransport when an Electron IPC bridge is available,
 * and falls back to HttpSyncTransport for Web / standalone environments.
 */
export function createSyncTransport(options: CreateSyncTransportOptions): SyncTransport {
  if (options.ipcBridge) {
    return new ElectronSyncTransport(options.ipcBridge);
  }
  return new HttpSyncTransport(options.http);
}
