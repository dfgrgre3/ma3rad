import type { Server } from 'node:http';
export declare function tempDbPath(name?: string): string;
export declare function removeDbFiles(filename: string): void;
export interface TestServerHandle {
  server: Server;
  base: string;
  close(): Promise<void>;
}
export declare function startTestServer(app: unknown): Promise<TestServerHandle>;
export interface ApiResult {
  status: number;
  body: unknown;
  text: string;
  headers: Headers;
}
export declare function api(
  base: string,
  routePath: string,
  options?: { method?: string; token?: string; body?: unknown; headers?: Record<string, string> },
): Promise<ApiResult>;
export declare const apiRequest: typeof api;
