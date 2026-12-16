/**
 * Device-local settings live in `system_settings` under a `device.` prefix.
 *
 * A LAN client replica is overwritten by the Host's snapshot on every sync, but rows
 * whose key starts with `device.` are preserved (see REPLICA_LOCAL_SETTING_PREFIXES in
 * binaryIO.ts). Printer, hardware and per-device backup settings therefore belong here.
 *
 * Reads fall back to the legacy un-prefixed key so existing installs keep their values
 * (and a fresh client inherits the Host's value as its default until it sets its own).
 */
export const DEVICE_SETTING_PREFIX = 'device.';

/** Settings keys (as used by SettingsService callers) that are stored device-locally. */
export const DEVICE_LOCAL_SETTING_KEYS: ReadonlySet<string> = new Set([
  'thermalPrinterName', 'thermalCodepage', 'thermalArabicMode', 'thermalPaperWidth', 'thermalTransport', 'thermalHost', 'thermalPort',
  'barcodePrinterName', 'themeMode',
]);

export function deviceSettingKey(key: string): string {
  return key.startsWith(DEVICE_SETTING_PREFIX) ? key : `${DEVICE_SETTING_PREFIX}${key}`;
}

interface SettingsDb {
  query<T = unknown>(sql: string, params?: unknown[]): T[];
  run(sql: string, params?: unknown[]): unknown;
}

/** Device value if set, otherwise the legacy global value, otherwise null. */
export function readDeviceSetting(db: SettingsDb, key: string): string | null {
  const rows = db.query<{ key: string; value: string }>(
    'SELECT key, value FROM system_settings WHERE key IN (?, ?)',
    [deviceSettingKey(key), key],
  );
  const device = rows.find((r) => r.key === deviceSettingKey(key));
  if (device) return device.value;
  return rows.find((r) => r.key === key)?.value ?? null;
}

export function writeDeviceSetting(db: SettingsDb, key: string, value: string): void {
  db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [deviceSettingKey(key), value]);
}
