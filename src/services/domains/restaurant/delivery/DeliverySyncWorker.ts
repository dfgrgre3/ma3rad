import { RestaurantDeliveryService } from '../RestaurantDeliveryService';
import { restaurantSettingsService } from '../RestaurantSettingsService';
import type { DeliveryPlatformAdapter } from './DeliveryPlatformAdapter';
import { BaseDeliveryAdapter } from './DeliveryPlatformAdapter';

/**
 * Background worker that processes pending external status updates and pushes them
 * to delivery platforms. Designed to be called periodically (e.g., every 30-60 seconds)
 * from a timer or on-demand from the UI.
 *
 * Flow:
 * 1. Fetch all pending sync log entries (direction=OUT, status=PENDING)
 * 2. Group by platform
 * 3. For each platform, load its adapter and config
 * 4. Push status updates to the platform API
 * 5. On success: mark sync log as SENT, confirm external sync
 * 6. On failure: increment attempts, mark as FAILED if max attempts exceeded
 * 7. Return summary of processed entries
 */

export interface SyncWorkerResult {
  processed: number;
  succeeded: number;
  failed: number;
  skipped: number;
  errors: Array<{ platform: string; externalRef: string; error: string }>;
}

export interface SyncWorkerOptions {
  /** Maximum number of entries to process in one run */
  maxEntries?: number;
  /** Maximum retry attempts before marking as failed */
  maxAttempts?: number;
  /** Delay between platform API calls (ms) to avoid rate limiting */
  delayBetweenCalls?: number;
}

const DEFAULT_OPTIONS: Required<SyncWorkerOptions> = {
  maxEntries: 50,
  maxAttempts: 3,
  delayBetweenCalls: 1000,
};

/**
 * Registry of platform adapters. Each platform must register its adapter here.
 */
const ADAPTER_REGISTRY = new Map<string, DeliveryPlatformAdapter>();

/**
 * Register a platform adapter.
 */
export function registerDeliveryAdapter(adapter: DeliveryPlatformAdapter): void {
  ADAPTER_REGISTRY.set(adapter.platformId, adapter);
}

/**
 * Get a platform adapter by ID.
 */
export function getDeliveryAdapter(platformId: string): DeliveryPlatformAdapter | undefined {
  return ADAPTER_REGISTRY.get(platformId);
}

/**
 * Process pending sync log entries and push status updates to platforms.
 */
export async function processPendingSyncUpdates(
  options: SyncWorkerOptions = {}
): Promise<SyncWorkerResult> {
  const opts = { ...DEFAULT_OPTIONS, ...options };
  const result: SyncWorkerResult = {
    processed: 0,
    succeeded: 0,
    failed: 0,
    skipped: 0,
    errors: [],
  };

  const delivery = new RestaurantDeliveryService();
  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];

  // Fetch pending sync log entries
  const pendingLog = delivery.getExternalSyncLog(undefined, opts.maxEntries).filter(
    (entry) => entry.direction === 'OUT' && entry.status === 'PENDING'
  );

  if (pendingLog.length === 0) {
    return result;
  }

  // Group by platform to batch API calls
  const byPlatform = new Map<string, typeof pendingLog>();
  for (const entry of pendingLog) {
    const list = byPlatform.get(entry.platform) ?? [];
    list.push(entry);
    byPlatform.set(entry.platform, list);
  }

  // Process each platform
  for (const [platformId, entries] of byPlatform.entries()) {
    const config = configs.find((c) => c.id === platformId || c.category === 'DELIVERY' && c.enabled);
    if (!config) {
      result.skipped += entries.length;
      continue;
    }

    const adapter = getDeliveryAdapter(platformId);
    if (!adapter) {
      // No adapter registered for this platform - skip with error
      for (const entry of entries) {
        result.errors.push({
          platform: platformId,
          externalRef: entry.externalRef || 'unknown',
          error: 'No adapter registered for this platform',
        });
        result.skipped += 1;
      }
      continue;
    }

    if (!adapter.validateConfig(config)) {
      result.skipped += entries.length;
      continue;
    }

    // Process each entry for this platform
    for (const entry of entries) {
      result.processed += 1;

      // Check if max attempts exceeded
      if (entry.attempts >= opts.maxAttempts) {
        try {
          delivery.markExternalSyncFailed(entry.externalRef || '', 'Max retry attempts exceeded');
          result.failed += 1;
        } catch (e) {
          result.errors.push({
            platform: platformId,
            externalRef: entry.externalRef || 'unknown',
            error: e instanceof Error ? e.message : 'Failed to mark sync as failed',
          });
        }
        continue;
      }

      // Extract status from action (format: STATUS_<STATUS_NAME>)
      const statusMatch = entry.action.match(/^STATUS_(.+)$/);
      if (!statusMatch) {
        result.skipped += 1;
        continue;
      }

      const status = statusMatch[1] as any;
      const externalRef = entry.externalRef || '';

      try {
        await adapter.pushStatusUpdate(externalRef, status, config);

        // On success, confirm the sync
        delivery.confirmExternalSync(externalRef);
        result.succeeded += 1;

        // Rate limiting delay
        if (opts.delayBetweenCalls > 0) {
          await new Promise((resolve) => setTimeout(resolve, opts.delayBetweenCalls));
        }
      } catch (e) {
        const errorMsg = e instanceof Error ? e.message : 'Unknown error';
        result.errors.push({
          platform: platformId,
          externalRef,
          error: errorMsg,
        });

        // Increment attempt count
        delivery.markExternalSyncFailed(externalRef, errorMsg);
        result.failed += 1;
      }
    }
  }

  return result;
}

/**
 * Create a placeholder adapter for platforms not yet implemented.
 * This allows the system to queue updates without errors while adapters are being developed.
 */
export class PlaceholderAdapter extends BaseDeliveryAdapter {
  readonly platformId: string;
  readonly platformName: string;

  constructor(platformId: string, platformName: string) {
    super();
    this.platformId = platformId;
    this.platformName = platformName;
  }

  async pushStatusUpdate(
    externalRef: string,
    status: string,
    config: import('../RestaurantSettingsService').RestaurantExternalIntegrationConfig
  ): Promise<void> {
    // Placeholder: log to console but don't actually push
    console.log(`[PlaceholderAdapter] ${this.platformName}: Would push status ${status} for order ${externalRef}`);
    throw new Error(`Platform adapter for ${this.platformName} is not yet implemented. Status updates are queued but not sent.`);
  }

  validateConfig(config: import('../RestaurantSettingsService').RestaurantExternalIntegrationConfig): boolean {
    return super.validateConfig(config);
  }
}

/**
 * Register placeholder adapters for known platforms until real adapters are implemented.
 */
export function registerPlaceholderAdapters(): void {
  const platforms = [
    { id: 'talabat', name: 'طلبات (Talabat)' },
    { id: 'jahez', name: 'جاهز (Jahez)' },
    { id: 'mrsool', name: 'مرسول (Mrsool)' },
    { id: 'careem', name: 'كريم فود (Careem)' },
  ];

  for (const p of platforms) {
    if (!ADAPTER_REGISTRY.has(p.id)) {
      registerDeliveryAdapter(new PlaceholderAdapter(p.id, p.name));
    }
  }
}

/** Platforms whose status push is NOT implemented (placeholder adapter still registered). */
export function getUnsupportedDeliveryPlatforms(): string[] {
  return [...ADAPTER_REGISTRY.values()]
    .filter((a) => a instanceof PlaceholderAdapter)
    .map((a) => a.platformName);
}

// Auto-register placeholders on module load
registerPlaceholderAdapters();
