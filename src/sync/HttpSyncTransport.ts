import type {
  SyncEvent,
  SyncPullResult,
  SyncPushResult,
  SyncTransport,
} from '../types/sync/index.ts';

export interface HttpSyncTransportOptions {
  /** Base URL of the central-server (e.g. 'https://api.example.com' or '' for same-origin). */
  baseUrl: string;
  /** Optional async or static provider for the Bearer/device auth token. */
  getAuthToken?: () => string | null | Promise<string | null>;
  /** Optional custom headers (e.g. X-Device-Id, X-Tenant-Id). */
  getHeaders?: () => Record<string, string> | Promise<Record<string, string>>;
  /** Custom fetch implementation (defaults to globalThis.fetch). */
  fetchImpl?: typeof fetch;
  /** Push endpoint path (defaults to '/api/v1/tenant/v1/sync/push'). */
  pushPath?: string;
  /** Pull endpoint path (defaults to '/api/v1/tenant/v1/sync/pull'). */
  pullPath?: string;
}

/**
 * HTTP-based SyncTransport for Web and standalone environments where Electron IPC
 * is not available. Communicates directly with central-server REST endpoints.
 */
export class HttpSyncTransport implements SyncTransport {
  private readonly baseUrl: string;
  private readonly getAuthToken?: HttpSyncTransportOptions['getAuthToken'];
  private readonly getHeaders?: HttpSyncTransportOptions['getHeaders'];
  private readonly fetchImpl: typeof fetch;
  private readonly pushPath: string;
  private readonly pullPath: string;

  constructor(options: HttpSyncTransportOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.getAuthToken = options.getAuthToken;
    this.getHeaders = options.getHeaders;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.pushPath = options.pushPath ?? '/api/v1/tenant/v1/sync/push';
    this.pullPath = options.pullPath ?? '/api/v1/tenant/v1/sync/pull';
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
    const response = await this.fetchImpl(`${this.baseUrl}${this.pushPath}`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ events }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`Sync push failed (${response.status}): ${text || response.statusText}`);
    }

    return (await response.json()) as SyncPushResult;
  }

  async pullEvents(scope: string, cursor: string | null, limit: number): Promise<SyncPullResult> {
    const headers = await this.buildHeaders();
    const params = new URLSearchParams({
      scope,
      limit: String(limit),
    });
    if (cursor !== null && cursor !== '') {
      params.set('cursor', cursor);
    }

    const response = await this.fetchImpl(`${this.baseUrl}${this.pullPath}?${params.toString()}`, {
      method: 'GET',
      headers,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      throw new Error(`Sync pull failed (${response.status}): ${text || response.statusText}`);
    }

    return (await response.json()) as SyncPullResult;
  }
}
