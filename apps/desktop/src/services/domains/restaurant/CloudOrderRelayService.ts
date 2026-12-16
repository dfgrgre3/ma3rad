import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { CentralLicenseService } from '../licensing/CentralLicenseService';
import type { OnlineOrderInput, OnlineOrderResult, QrMenuService } from './QrMenuService';
import { notifyRestaurantKdsUpdate } from './restaurantEvents';

/**
 * CloudOrderRelayService — outbound relay between this branch and the central
 * cloud-order gateway (apps/central-api/routes/cloudOrders.js).
 *
 * The branch never accepts inbound internet connections for this: it polls
 * central (already authenticated with its device credential) for received
 * guest orders and pushes its menu snapshot the same way. Every order is
 * created through QrMenuService.createOnlineOrder, which recomputes prices
 * and stock from the local database — payloads arriving from the cloud are
 * treated as untrusted intent, never as priced truth.
 */

export interface CloudPendingOrder {
  ref: string;
  payload: OnlineOrderInput;
  claimToken: string;
}

export type CloudOrderStatus =
  | 'RECEIVED'
  | 'SENT_TO_BRANCH'
  | 'AWAITING_ACCEPTANCE'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'PREPARING'
  | 'READY'
  | 'COMPLETED'
  | 'CANCELLED';

export interface CloudOrderStatusUpdate {
  ref: string;
  branchRef: string;
  status: 'AWAITING_ACCEPTANCE' | 'ACCEPTED' | 'REJECTED' | 'PREPARING' | 'READY' | 'COMPLETED' | 'CANCELLED';
  claimToken?: string;
}

export interface CloudRelayTransport {
  pushMenu(menu: unknown): Promise<void>;
  fetchPending(): Promise<CloudPendingOrder[]>;
  reportStatus(
    ref: string,
    status: CloudOrderStatus,
    result?: { branchRef?: string; error?: string },
    claimToken?: string
  ): Promise<void>;
}

export interface CloudOrderRelayDeps {
  transport: CloudRelayTransport;
  getMenu: () => unknown;
  createOrder: (payload: OnlineOrderInput, cloudOrderRef: string, claimToken: string) => OnlineOrderResult;
  getStatusUpdates?: () => CloudOrderStatusUpdate[];
  markStatusSynced?: (update: CloudOrderStatusUpdate) => void;
  onOrderCreated?: (created: OnlineOrderResult) => void;
}

export class CloudOrderRelayService {
  private menuInFlight = false;
  private pollInFlight = false;
  private statusSyncInFlight = false;

  constructor(private readonly deps: CloudOrderRelayDeps) {}

  /** Pushes the current online menu snapshot. Returns false when skipped/failed. */
  async syncMenu(): Promise<boolean> {
    if (this.menuInFlight) return false;
    this.menuInFlight = true;
    try {
      await this.deps.transport.pushMenu(this.deps.getMenu());
      return true;
    } catch (error) {
      console.warn('[cloud-relay] menu push failed:', error instanceof Error ? error.message : error);
      return false;
    } finally {
      this.menuInFlight = false;
    }
  }

  /** Claims received orders and creates each locally. Returns the number created. */
  async pollOrders(): Promise<number> {
    if (this.pollInFlight) return 0;
    this.pollInFlight = true;
    let createdCount = 0;
    try {
      const pending = await this.deps.transport.fetchPending();
      for (const order of pending) {
        try {
          const created = this.deps.createOrder(order.payload, order.ref, order.claimToken);
          createdCount += 1;
          try {
            this.deps.onOrderCreated?.(created);
          } catch (error) {
            console.warn(`[cloud-relay] order ${order.ref} notification failed:`, error instanceof Error ? error.message : error);
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`[cloud-relay] order ${order.ref} rejected locally:`, message);
          try {
            await this.deps.transport.reportStatus(
              order.ref, 'REJECTED', { error: message.slice(0, 500) }, order.claimToken
            );
          } catch (reportError) {
            console.warn(`[cloud-relay] order ${order.ref} rejection report failed:`, reportError instanceof Error ? reportError.message : reportError);
          }
        }
      }
      await this.syncOrderStatuses();
      return createdCount;
    } catch (error) {
      console.warn('[cloud-relay] pending poll failed:', error instanceof Error ? error.message : error);
      return 0;
    } finally {
      this.pollInFlight = false;
    }
  }

  /** Reports local restaurant decisions and lifecycle changes back to central. */
  async syncOrderStatuses(): Promise<number> {
    if (this.statusSyncInFlight || !this.deps.getStatusUpdates) return 0;
    this.statusSyncInFlight = true;
    let synced = 0;
    try {
      for (const update of this.deps.getStatusUpdates()) {
        try {
          await this.deps.transport.reportStatus(
            update.ref, update.status, { branchRef: update.branchRef }, update.claimToken
          );
          this.deps.markStatusSynced?.(update);
          synced += 1;
        } catch (error) {
          console.warn(`[cloud-relay] order ${update.ref} status sync failed:`, error instanceof Error ? error.message : error);
        }
      }
      return synced;
    } catch (error) {
      console.warn('[cloud-relay] local order status lookup failed:', error instanceof Error ? error.message : error);
      return 0;
    } finally {
      this.statusSyncInFlight = false;
    }
  }

  async tick(): Promise<void> {
    await this.syncMenu();
    await this.pollOrders();
  }
}

// ─── Central-backed default wiring ──────────────────────────────────────────

interface CentralBridgeLike {
  request: (request: {
    path: string;
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    headers?: Record<string, string>;
    body?: string;
  }) => Promise<{ ok: boolean; status: number; body: unknown }>;
}

function getCentralBridge(): CentralBridgeLike | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as { ceramisys?: { central?: CentralBridgeLike } }).ceramisys?.central;
  return bridge && typeof bridge.request === 'function' ? bridge : null;
}

function unwrapData(body: unknown): any {
  const b = body as any;
  return b && typeof b === 'object' && 'data' in b ? b.data : b;
}

export function createCentralCloudTransport(): CloudRelayTransport {
  async function request<T>(path: string, method: 'GET' | 'POST', payload?: unknown): Promise<T> {
    const bridge = getCentralBridge();
    if (!bridge) throw new Error('Central bridge unavailable (desktop app only)');
    const res = await bridge.request({
      path,
      method,
      headers: { 'X-Device-Id': CentralLicenseService.getDeviceId() },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
    if (!res.ok) {
      const msg = (unwrapData(res.body)?.error ?? (res.body as any)?.error) as string | undefined;
      throw new Error(msg || `Central request failed (${res.status})`);
    }
    return unwrapData(res.body) as T;
  }

  return {
    pushMenu: async (menu) => { await request('/api/v1/device/cloud-orders/menu', 'POST', { menu }); },
    fetchPending: async () => {
      const data = await request<{ orders?: CloudPendingOrder[] }>('/api/v1/device/cloud-orders/pending', 'GET');
      return Array.isArray(data?.orders) ? data.orders : [];
    },
    reportStatus: async (ref, status, result, claimToken) => {
      await request(`/api/v1/device/cloud-orders/${encodeURIComponent(ref)}/result`, 'POST', {
        status,
        branchRef: result?.branchRef,
        error: result?.error,
        claimToken,
      });
    },
  };
}

export interface RunningCloudRelay {
  stop: () => void;
}

/**
 * Starts the relay when a cloud slug is configured
 * (`restaurant.cloud_order_slug`). Called from QrMenuBridge on startup and
 * after settings saves; a previously running relay is stopped first by the
 * caller-managed handle in QrMenuBridge.
 */
export function startCloudOrderRelay(service: QrMenuService): RunningCloudRelay | null {
  let slug = '';
  try {
    slug = DatabaseManager.getInstance().query<{ value: string }>(
      `SELECT value FROM system_settings WHERE key = 'restaurant.cloud_order_slug'`
    )[0]?.value?.trim() ?? '';
  } catch { /* database not ready — caller retries via pushQrMenuConfig */ }
  if (!slug) return null;

  const relay = new CloudOrderRelayService({
    transport: createCentralCloudTransport(),
    getMenu: () => service.getOnlineMenu(),
    createOrder: (payload, cloudOrderRef, claimToken) =>
      service.createCloudOnlineOrder(payload, cloudOrderRef, claimToken),
    getStatusUpdates: () => service.getCloudOrderStatusUpdates(),
    markStatusSynced: (update) => service.markCloudOrderStatusSynced(update),
    onOrderCreated: (created) => {
      notifyRestaurantKdsUpdate('ORDER_CREATED');
      try {
        window.dispatchEvent(new CustomEvent('restaurant:online-order', { detail: { ref: created.ref, total: created.total } }));
      } catch { /* non-browser context */ }
    },
  });

  void relay.tick();
  const menuTimer = setInterval(() => { void relay.syncMenu(); }, 120_000);
  const pollTimer = setInterval(() => { void relay.pollOrders(); }, 15_000);
  const syncStatuses = () => { void relay.syncOrderStatuses(); };
  if (typeof window !== 'undefined') window.addEventListener('restaurant:online-order-status-changed', syncStatuses);
  return {
    stop: () => {
      clearInterval(menuTimer);
      clearInterval(pollTimer);
      if (typeof window !== 'undefined') window.removeEventListener('restaurant:online-order-status-changed', syncStatuses);
    },
  };
}

export function notifyCloudOrderStatusChanged(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('restaurant:online-order-status-changed'));
  }
}
