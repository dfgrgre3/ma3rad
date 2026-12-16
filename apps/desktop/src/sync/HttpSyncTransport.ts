import type {
  SyncEvent,
  SyncPullResult,
  SyncSnapshotResult,
  SyncPushResult,
  SyncTransport,
} from '../types/sync/index.ts';
import { createTraceId } from '../utils/shared/trace.ts';

export interface HttpSyncTransportOptions {
  /** Base URL of the central-server (e.g. 'https://api.example.com' or '' for same-origin). */
  baseUrl: string;
  /** Optional async or static provider for the Bearer/device auth token. */
  getAuthToken?: () => string | null | Promise<string | null>;
  /** Optional custom headers (e.g. X-Device-Id, X-Tenant-Id). */
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
  /** This device's id; the server then skips echoing the device's own events back. */
  getDeviceId?: () => string | null | undefined;
  /** Custom fetch implementation (defaults to globalThis.fetch). */
  fetchImpl?: typeof fetch;
  /** Push endpoint path (defaults to '/api/v1/tenant/v1/sync/push'). */
  pushPath?: string;
  /** Pull endpoint path (defaults to '/api/v1/tenant/v1/sync/pull'). */
  pullPath?: string;
  /** Snapshot endpoint path (defaults to '/api/v1/tenant/v1/sync/snapshot'). */
  snapshotPath?: string;
  /** Per-request timeout; aborted requests surface as SYNC_TIMEOUT with a trace id. */
  timeoutMs?: number;
}

/**
 * HTTP-based SyncTransport for Web and standalone environments where Electron IPC
 * is not available. Communicates directly with central-server REST endpoints.
 */
export class HttpSyncTransport implements SyncTransport {
  private readonly baseUrl: string;
  private readonly getAuthToken?: HttpSyncTransportOptions['getAuthToken'];
  private readonly getHeaders?: HttpSyncTransportOptions['getHeaders'];
  private readonly getDeviceId?: HttpSyncTransportOptions['getDeviceId'];
  private readonly fetchImpl: typeof fetch;
  private readonly pushPath: string;
  private readonly pullPath: string;
  private readonly snapshotPath: string;
  private readonly timeoutMs: number;

  constructor(options: HttpSyncTransportOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getAuthToken = options.getAuthToken;
    this.getHeaders = options.getHeaders;
    this.getDeviceId = options.getDeviceId;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.pushPath = options.pushPath ?? '/api/v1/tenant/v1/sync/push';
    this.pullPath = options.pullPath ?? '/api/v1/tenant/v1/sync/pull';
    this.snapshotPath = options.snapshotPath ?? '/api/v1/tenant/v1/sync/snapshot';
    this.timeoutMs = Number.isFinite(options.timeoutMs) && (options.timeoutMs as number) > 0
      ? (options.timeoutMs as number)
      : 15_000;
  }

  /**
   * Single outbound sync request: attaches X-Request-Id and enforces the
   * timeout so a hung network never blocks the sync loop forever.
   */
  private async send(label: string, url: string, init: RequestInit, allowNotFound = false): Promise<Response> {
    const traceId = createTraceId('trc');
    const headers = { ...(init.headers as Record<string, string> | undefined), 'X-Request-Id': traceId };
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        ...init,
        headers,
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
      const message = timedOut
        ? `${label} timed out after ${this.timeoutMs}ms [trace ${traceId}]`
        : `${label} failed [trace ${traceId}]: ${error instanceof Error ? error.message : String(error)}`;
      throw Object.assign(new Error(message), {
        traceId,
        code: timedOut ? 'SYNC_TIMEOUT' : 'SYNC_REQUEST_FAILED',
      });
    }
    if (allowNotFound && response.status === 404) return response;
    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw Object.assign(
        new Error(`${label} failed (${response.status}): ${text || response.statusText} [trace ${traceId}]`),
        { status: response.status, traceId },
      );
    }
    return response;
  }

  private async buildHeaders(): Promise<Record<string, string>> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Accept: 'application/json',
    };
    if (this.getHeaders) {
      Object.assign(headers, await this.getHeaders());
    }
    if (this.getAuthToken) {
      const token = await this.getAuthToken();
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
    }
    return headers;
  }

  async pushEvents(events: SyncEvent[]): Promise<SyncPushResult> {
    if (events.length === 0) {
      return { acknowledged: [], failed: [] };
    }

    const headers = await this.buildHeaders();
    const response = await this.send('Sync push', `${this.baseUrl}${this.pushPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events }),
    });

    return (await response.json()) as SyncPushResult;
  }

  async pullSnapshot(scope: string, cursor: string | null, pin: string | null, limit: number): Promise<SyncSnapshotResult | null> {
    const headers = await this.buildHeaders();
    const params = new URLSearchParams({ scope, limit: String(limit) });
    if (cursor) params.set('cursor', cursor);
    if (pin) params.set('pin', pin);
    const response = await this.send('Sync snapshot', `${this.baseUrl}${this.snapshotPath}?${params.toString()}`, {
      method: 'GET',
      headers,
    }, true);
    if (response.status === 404) return null; // server predates snapshots
    return (await response.json()) as SyncSnapshotResult;
  }

  async pullEvents(scope: string, cursor: string | null, limit: number): Promise<SyncPullResult> {
    const headers = await this.buildHeaders();
    const params = new URLSearchParams({
      scope,
      limit: String(limit),
    });
    const deviceId = this.getDeviceId?.();
    if (deviceId) params.set('excludeDeviceId', deviceId);
    if (cursor !== null && cursor !== '') {
      params.set('cursor', cursor);
    }

    const response = await this.send('Sync pull', `${this.baseUrl}${this.pullPath}?${params.toString()}`, {
      method: 'GET',
      headers,
    });

    return (await response.json()) as SyncPullResult;
  }
}
