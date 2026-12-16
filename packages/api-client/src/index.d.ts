export interface RouteDefinition {
  pattern: string;
  methods: string[];
}
export interface CentralApiClient {
  CENTRAL_ENDPOINTS: Map<string, string>;
  ROUTE_DEFINITIONS: RouteDefinition[];
  normalizeOrigin(value: unknown, allowLocalHttp?: boolean): string | null;
  isAllowedEndpoint(pathname: string, method?: string): boolean;
  resolveCentralRequest(
    configuredUrl: string,
    request: { path?: unknown; method?: string },
    allowLocalHttp?: boolean,
  ): URL;
  sanitizeCentralHeaders(headers?: Record<string, unknown>): Record<string, string>;
}
export declare function createCentralApiClient(routeDefinitions: RouteDefinition[]): CentralApiClient;
export declare function normalizeOrigin(value: unknown, allowLocalHttp?: boolean): string | null;
export declare function sanitizeCentralHeaders(headers?: Record<string, unknown>): Record<string, string>;
export declare const TRACE_ID_PATTERN: RegExp;
