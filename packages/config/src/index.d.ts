export type EnvRule = {
  type?: 'string' | 'bool01' | 'boolNot0' | 'int' | 'positiveInt' | 'url' | 'list';
  required?: boolean;
  default?: unknown;
  secret?: boolean;
  clientSafe?: boolean;
};
export type EnvSchema = Record<string, EnvRule>;
export declare function parseEnv<T extends Record<string, unknown>>(
  schema: EnvSchema,
  raw?: Record<string, string | undefined>,
  opts?: { client?: boolean },
): Readonly<T>;
export declare const desktopClientEnvSchema: EnvSchema;
export declare const desktopServerEnvSchema: EnvSchema;
export declare const centralApiEnvSchema: EnvSchema;
export declare const syncApiEnvSchema: EnvSchema;
export declare function parseDesktopClientEnv(raw?: Record<string, string | undefined>): Readonly<{ VITE_DEV_SERVER_URL?: string }>;
export declare function parseDesktopServerEnv(raw?: Record<string, string | undefined>): Readonly<Record<string, unknown>>;
export declare function parseCentralApiEnv(raw?: Record<string, string | undefined>): Readonly<Record<string, unknown>>;
export declare function parseSyncApiEnv(raw?: Record<string, string | undefined>): Readonly<Record<string, unknown>>;
