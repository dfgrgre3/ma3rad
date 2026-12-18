// @ceramisys/config — dependency-free env validation.
// Rule: layers (domain/data/presentation) must NEVER read process.env directly.
// Each app's composition root calls one parse*Env() at startup and passes the
// resulting frozen, typed object down. Secrets are server-only: they exist in
// desktopServerEnv/centralApiEnv and must never be added to desktopClientEnv.

const bool01 = (v) => v === '1' || v === 'true';
const TYPES = {
  string: (v) => v,
  bool01: (v) => bool01(v),
  boolNot0: (v) => v !== '0',
  int: (v) => {
    const n = Number.parseInt(v, 10);
    if (!Number.isFinite(n)) throw new Error(`not an integer: "${v}"`);
    return n;
  },
  positiveInt: (v) => {
    const n = Number.parseInt(v, 10);
    if (!Number.isFinite(n) || n <= 0) throw new Error(`not a positive integer: "${v}"`);
    return n;
  },
  url: (v) => { new URL(v); return v; },
  list: (v) => v.split(',').map((s) => s.trim()).filter(Boolean),
};

/**
 * @param {Record<string,{type?:string,required?:boolean,default?:unknown,secret?:boolean,clientSafe?:boolean}>} schema
 * @param {Record<string,string|undefined>} raw typically process.env
 * @param {{client?:boolean}} opts client=true rejects any non clientSafe key present in schema
 */
export function parseEnv(schema, raw = {}, { client = false } = {}) {
  const out = {};
  const missing = [];
  for (const [key, rule] of Object.entries(schema)) {
    if (client && !rule.clientSafe) {
      throw new Error(`@ceramisys/config: "${key}" is not client-safe and must not enter the renderer bundle`);
    }
    const value = raw[key];
    if (value === undefined || value === '') {
      if (rule.required) missing.push(key);
      else if ('default' in rule) out[key] = rule.default;
      continue;
    }
    try {
      out[key] = (TYPES[rule.type ?? 'string'] ?? TYPES.string)(value);
    } catch {
      throw new Error(`@ceramisys/config: invalid value for ${key} (${rule.type ?? 'string'})`);
    }
  }
  if (missing.length) {
    throw new Error(`@ceramisys/config: missing required env: ${missing.join(', ')}`);
  }
  return Object.freeze(out);
}

/** Renderer-safe subset ONLY (VITE_*). Importing this in Electron main is fine; the reverse is not. */
export const desktopClientEnvSchema = Object.freeze({
  VITE_DEV_SERVER_URL: { type: 'url', clientSafe: true },
});

/** Electron main-process env (server-only secrets allowed). */
export const desktopServerEnvSchema = Object.freeze({
  NODE_ENV: { default: 'development' },
  CENTRAL_API_URL: { type: 'url' },
  CERAMISYS_USER_DATA_DIR: {},
  CERAMISYS_LICENSE_PUBLIC_KEY: { secret: true },
  CERAMISYS_LIVE_CHANNEL: { type: 'boolNot0', default: true },
  LICENSE_MODE: {},
  CERAMISYS_SYNC_URL: { type: 'url' },
  CERAMISYS_SYNC_PORT: { type: 'int' },
  CERAMISYS_SYNC_HOST: {},
  CERAMISYS_SYNC_TOKEN: { secret: true },
  CERAMISYS_SYNC_TLS_CERT: {},
  CERAMISYS_SYNC_TLS_KEY: { secret: true },
  VITE_DEV_SERVER_URL: { type: 'url' },
  CERAMISYS_E2E: { type: 'bool01', default: false },
  CERAMISYS_E2E_ACTIVATION_CODE: { secret: true },
  CERAMISYS_MODULE_PUBLIC_KEY: { secret: true },
  CERAMISYS_SYNC_TENANT_ID: {},
  CERAMISYS_SYNC_BRANCH_ID: {},
  CERAMISYS_SYNC_DEVICE_ID: {},
  CERAMISYS_SYNC_CLIENTS: {},
  CERAMISYS_SYNC_POLICY_AUTHORITY: { type: 'bool01', default: false },
  CERAMISYS_SYNC_HR_PUBLISHER: { type: 'bool01', default: false },
  CERAMISYS_SYNC_HR_READER: { type: 'bool01', default: false },
  CERAMISYS_BUILD_FLAVOR: {},
  CERAMISYS_FEATURE_MODULES: { default: 'all' },
  CERAMISYS_MODULE_PACKAGES: { type: 'bool01', default: false },
  CERAMISYS_LEGACY_BUILD: { type: 'bool01', default: false },
});

/** apps/central-api env (server-only). */
export const centralApiEnvSchema = Object.freeze({
  NODE_ENV: { default: 'development' },
  HOST: {},
  PORT: { type: 'int', default: 3001 },
  DATABASE_URL: { secret: true },
  CENTRAL_JWT_SECRET: { secret: true },
  PLATFORM_SIGNING_PRIVATE_KEY: { secret: true },
  PLATFORM_SIGNING_KEY_FILE: {},
  PLATFORM_SIGNING_KEY_ID: {},
  INITIAL_ADMIN_PASSWORD: { secret: true },
  CORS_ALLOWED_ORIGINS: { type: 'list', default: [] },
  TRUST_PROXY: { type: 'bool01', default: false },
  TRUSTED_PROXIES: { type: 'list', default: [] },
  // No default: unset (undefined) is distinct from explicit '0' (false) — production fails closed unless REQUIRE_HTTPS=0.
  REQUIRE_HTTPS: { type: 'bool01' },
  API_RATE_LIMIT_MAX: { type: 'int', default: 300 },
  LOGIN_RATE_LIMIT_WINDOW_MINUTES: { type: 'positiveInt', default: 15 },
  LOGIN_RATE_LIMIT_IP_MAX: { type: 'positiveInt', default: 30 },
  LOGIN_RATE_LIMIT_USERNAME_MAX: { type: 'positiveInt', default: 10 },
  MFA_RATE_LIMIT_WINDOW_MINUTES: { type: 'positiveInt', default: 15 },
  MFA_RATE_LIMIT_MAX: { type: 'positiveInt', default: 5 },
  ACTIVATION_RATE_LIMIT_IP_MAX: { type: 'positiveInt', default: 30 },
  ACTIVATION_RATE_LIMIT_USERNAME_MAX: { type: 'positiveInt', default: 10 },
  RESTAURANT_DELIVERY_WEBHOOK_SECRET: { secret: true },
  RESTAURANT_PAYMENT_WEBHOOK_SECRET: { secret: true },
  CENTRAL_DB_PATH: {},
  CENTRAL_BACKUP_DIR: {},
  CENTRAL_APP_BACKUP_DIR: {},
  CENTRAL_APP_BACKUP_RETENTION_DAYS: { type: 'int', default: 90 },
  CENTRAL_SYNC_COMPACT_DAYS: { type: 'int', default: 0 },
  CENTRAL_MODULE_PACKAGES_DIR: {},
  CENTRAL_DISABLE_STARTUP_CHECK: { type: 'bool01', default: false },
  CENTRAL_OPS_WORKER: { type: 'boolNot0', default: true },
  CENTRAL_OPS_WORKER_INTERVAL_MS: { type: 'int', default: 5000 },
  CENTRAL_LIVE_CHANNEL: { type: 'boolNot0', default: true },
  PG_ENABLE_RLS: { type: 'boolNot0', default: true },
});

/** Standalone Sync API (apps/sync-api) on Vercel: Postgres event log + bearer tokens. */
export const syncApiEnvSchema = Object.freeze({
  NODE_ENV: { default: 'production' },
  DATABASE_URL: { required: true, secret: true },
  // "token:tenantId:push,pull;token2:tenantId2:pull" — hashed in memory after parsing.
  SYNC_API_TOKENS: { required: true, secret: true },
  SYNC_MAX_BATCH: { type: 'positiveInt', default: 500 },
  SYNC_MAX_PAYLOAD_BYTES: { type: 'positiveInt', default: 204800 },
  PGSSL: { type: 'bool01', default: false },
});

export const parseDesktopClientEnv = (raw) => parseEnv(desktopClientEnvSchema, raw, { client: true });
export const parseDesktopServerEnv = (raw) => parseEnv(desktopServerEnvSchema, raw);
export const parseCentralApiEnv = (raw) => parseEnv(centralApiEnvSchema, raw);
export const parseSyncApiEnv = (raw) => parseEnv(syncApiEnvSchema, raw);
