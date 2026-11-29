import { createSyncTransport, type CreateSyncTransportOptions } from './createSyncTransport.ts';
import { SyncWorker, type SyncEngineLike } from './SyncWorker.ts';
import type { SyncTransport } from '../types/sync/index.ts';

export interface AppSyncOptions {
  transport: CreateSyncTransportOptions;
  createEngine: (transport: SyncTransport) => SyncEngineLike;
  intervalMs?: number;
  autoStart?: boolean;
}

/**
 * Bootstraps the background SyncWorker with the appropriate transport
 * (Electron IPC or Web HTTP) and optionally starts it immediately.
 */
export function startAppSync(options: AppSyncOptions): {
  transport: SyncTransport;
  worker: SyncWorker;
} {
  const transport = createSyncTransport(options.transport);
  const engine = options.createEngine(transport);
  const worker = new SyncWorker(engine, options.intervalMs ?? 30_000);
  if (options.autoStart !== false) {
    worker.start();
  }
  return { transport, worker };
}
