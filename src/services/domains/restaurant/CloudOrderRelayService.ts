import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { CentralLicenseService } from '../licensing/CentralLicenseService';
import type { OnlineOrderInput, OnlineOrderResult, QrMenuService } from './QrMenuService';
import { notifyRestaurantKdsUpdate } from './restaurantEvents';

/**
 * CloudOrderRelayService — outbound relay between this branch and the central
 * cloud-order gateway (central-server/routes/cloudOrders.js).
 *
 * The branch never accepts inbound internet connections for this: it polls
 * central (already authenticated with its device credential) for queued
 * guest orders and pushes its menu snapshot the same way. Every order is
 * created through QrMenuService.createOnlineOrder, which recomputes prices
 * and stock from the local database — payloads arriving from the cloud are
 * treated as untrusted intent, never as priced truth.
 */

export interface CloudPendingOrder {
  ref: string;
  payload: OnlineOrderInput;
}

export interface CloudRelayTransport {
  pushMenu(menu: unknown): Promise<void>;
  fetchPending(): Promise<CloudPendingOrder[]>;
  reportResult(ref: string, ok: boolean, result?: { branchRef?: string; error?: string }): Promise<void>;
}

export interface CloudOrderRelayDeps {
  transport: CloudRelayTransport;
  getMenu: () => unknown;
  createOrder: (payload: OnlineOrderInput) => OnlineOrderResult;
  onOrderCreated?: (created: OnlineOrderResult) => void;
}

export class CloudOrderRelayService {
  private menuInFlight = false;
  private pollInFlight = false;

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

  /** Claims queued orders and creates each locally. Returns how many were delivered. */
  async pollOrders(): Promise<number> {
    if (this.pollInFlight) return 0;
    this.pollInFlight = true;
    let delivered = 0;
    try {
      const pending = await this.deps.transport.fetchPending();
      for (const order of pending) {
        try {
          const created = this.deps.createOrder(order.payload);
          this.deps.onOrderCreated?.(created);
          await this.deps.transport.reportResult(order.ref, true, { branchRef: created.ref });
          delivered += 1;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          console.warn(`[cloud-relay] order ${order.ref} rejected locally:`, message);
          try {
            await this.deps.transport.reportResult(order.ref, false, { error: message.slice(0, 500) });
          } catch { /* already reported locally as failed; a lost report is retried next poll only if still claimed */ }
        }
      }
      return delivered;
    } catch (error) {
      console.warn('[cloud-relay] pending poll failed:', error instanceof Error ? error.message : error);
      return 0;
    } finally {
      this.pollInFlight = false;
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
    reportResult: async (ref, ok, result) => {
      await request(`/api/v1/device/cloud-orders/${encodeURIComponent(ref)}/result`, 'POST', {
        ok,
        branchRef: result?.branchRef,
        error: result?.error,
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
    createOrder: (payload) => service.createOnlineOrder(payload),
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
  return {
    stop: () => {
      clearInterval(menuTimer);
      clearInterval(pollTimer);
    },
  };
}
