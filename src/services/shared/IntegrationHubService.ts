import { DatabaseManager } from '../../database/repositories/databaseManager';
import { AuthService } from '../domains/auth/AuthService';

export type IntegrationDeviceType =
  | 'BARCODE_SCANNER'
  | 'RECEIPT_PRINTER'
  | 'LABEL_PRINTER'
  | 'SCALE'
  | 'FINGERPRINT_TERMINAL'
  | 'CASH_DRAWER'
  | 'OTHER';

export type IntegrationConnection = 'USB' | 'BLUETOOTH' | 'NETWORK' | 'SERIAL';

export interface IntegrationDevice {
  id: string;
  type: IntegrationDeviceType;
  name: string;
  connection: IntegrationConnection;
  enabled: boolean;
  notes?: string | null;
  createdAt: string;
}

export interface ScannerConfig {
  /** Minimum characters before a keyboard burst counts as a scan. */
  minLength: number;
  /** Max gap (ms) between keystrokes of one scan. */
  maxIntervalMs: number;
}

export interface ScanResolution {
  kind: string;
  code: string;
  label: string;
  to: string;
  detail?: string;
}

const DEVICES_KEY = 'ceramisys.integration.devices';
const SCANNER_KEY = 'ceramisys.integration.scanner';
const DEVICES_SETTING_KEY = 'integration.devices';
const SCANNER_SETTING_KEY = 'integration.scanner';

const DEVICE_TYPES: IntegrationDeviceType[] = [
  'BARCODE_SCANNER', 'RECEIPT_PRINTER', 'LABEL_PRINTER', 'SCALE',
  'FINGERPRINT_TERMINAL', 'CASH_DRAWER', 'OTHER',
];
const CONNECTIONS: IntegrationConnection[] = ['USB', 'BLUETOOTH', 'NETWORK', 'SERIAL'];

export interface ScaleConfig {
  enabled: boolean;
  transport: 'serial' | 'tcp';
  path: string;
  baudRate: number;
  host: string;
  port: number;
  /** Command sent to scales that only answer when polled, e.g. "W\\r\\n". */
  pollCommand: string;
  defaultUnit: 'kg' | 'g' | 'lb';
  requiredRepeats: number;
  /** Treat EAN-13 starting with 2 as price/weight-embedded scale labels (weight only). */
  barcodeEnabled: boolean;
}

export const DEFAULT_SCALE_CONFIG: ScaleConfig = {
  enabled: false, transport: 'serial', path: '', baudRate: 9600, host: '', port: 4001,
  pollCommand: '', defaultUnit: 'kg', requiredRepeats: 3, barcodeEnabled: false,
};
const SCALE_KEY = 'ceramisys.integration.scale';

const DEFAULT_SCANNER: ScannerConfig = { minLength: 4, maxIntervalMs: 150 };

/**
 * Phase-1 device hub: a local registry of peripherals (scanner, printer,
 * scale, fingerprint terminal…) plus keyboard-wedge scan resolution.
 * Device drivers that need an Electron bridge (fingerprint SDK, serial
 * scales) register here as configuration; the transport adapters plug in
 * later without changing call sites.
 */
export class IntegrationHubService {
  private db = DatabaseManager.getInstance();

  // ── Device registry (system_settings — survives reinstall, per-device) ────

  private readSetting(key: string): string | null {
    try {
      return this.db.query<{ value: string }>(
        'SELECT value FROM system_settings WHERE key = ?', [key]
      )[0]?.value ?? null;
    } catch {
      return null;
    }
  }

  private writeSetting(key: string, value: string): void {
    this.db.run('INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)', [key, value]);
  }

  private readJsonSetting<T>(settingKey: string, legacyKey: string): T | null {
    const stored = this.readSetting(settingKey);
    if (stored != null) {
      try { return JSON.parse(stored) as T; } catch { return null; }
    }
    // One-time migration from the legacy localStorage store.
    try {
      const legacy = typeof window !== 'undefined' ? window.localStorage.getItem(legacyKey) : null;
      if (legacy == null) return null;
      const parsed = JSON.parse(legacy) as T;
      this.writeSetting(settingKey, legacy);
      return parsed;
    } catch {
      return null;
    }
  }

  private writeJsonSetting(settingKey: string, legacyKey: string, value: unknown): void {
    const serialized = JSON.stringify(value);
    this.writeSetting(settingKey, serialized);
    try {
      if (typeof window !== 'undefined') window.localStorage.setItem(legacyKey, serialized);
    } catch { /* legacy mirror is best-effort */ }
  }

  public getDevices(): IntegrationDevice[] {
    AuthService.requireAuth();
    try {
      const list = this.readJsonSetting<IntegrationDevice[]>(DEVICES_SETTING_KEY, DEVICES_KEY);
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  }

  public saveDevice(input: {
    id?: string; type: IntegrationDeviceType; name: string;
    connection: IntegrationConnection; enabled?: boolean; notes?: string;
  }): IntegrationDevice {
    AuthService.requireAuth();
    if (!DEVICE_TYPES.includes(input.type)) throw new Error('نوع الجهاز غير مدعوم.');
    if (!CONNECTIONS.includes(input.connection)) throw new Error('نوع التوصيل غير مدعوم.');
    const name = input.name?.trim();
    if (!name) throw new Error('اسم الجهاز مطلوب.');

    const devices = this.getDevices();
    const device: IntegrationDevice = {
      id: input.id || `dev_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`,
      type: input.type,
      name,
      connection: input.connection,
      enabled: input.enabled ?? true,
      notes: input.notes?.trim() || null,
      createdAt: input.id
        ? devices.find((d) => d.id === input.id)?.createdAt || new Date().toISOString()
        : new Date().toISOString(),
    };
    const idx = devices.findIndex((d) => d.id === device.id);
    if (idx >= 0) devices[idx] = device; else devices.push(device);
    this.writeJsonSetting(DEVICES_SETTING_KEY, DEVICES_KEY, devices);
    return device;
  }

  public deleteDevice(id: string): void {
    AuthService.requireAuth();
    this.writeJsonSetting(DEVICES_SETTING_KEY, DEVICES_KEY, this.getDevices().filter((d) => d.id !== id));
  }

  public getScannerConfig(): ScannerConfig {
    try {
      const parsed = this.readJsonSetting<Partial<ScannerConfig>>(SCANNER_SETTING_KEY, SCANNER_KEY) || {};
      return {
        minLength: Math.max(1, Number(parsed.minLength) || DEFAULT_SCANNER.minLength),
        maxIntervalMs: Math.max(20, Number(parsed.maxIntervalMs) || DEFAULT_SCANNER.maxIntervalMs),
      };
    } catch {
      return { ...DEFAULT_SCANNER };
    }
  }

  public saveScannerConfig(config: Partial<ScannerConfig>): ScannerConfig {
    AuthService.requireAuth();
    const next = { ...this.getScannerConfig(), ...config };
    next.minLength = Math.max(1, Math.min(64, Math.round(next.minLength)));
    next.maxIntervalMs = Math.max(20, Math.min(2000, Math.round(next.maxIntervalMs)));
    this.writeJsonSetting(SCANNER_SETTING_KEY, SCANNER_KEY, next);
    return next;
  }

  /** Scale connection is per workstation (COM port / IP differ per machine) so it is kept in localStorage. */
  public getScaleConfig(): ScaleConfig {
    try {
      const raw = typeof window !== 'undefined' ? window.localStorage.getItem(SCALE_KEY) : null;
      return { ...DEFAULT_SCALE_CONFIG, ...(raw ? JSON.parse(raw) : {}) };
    } catch {
      return { ...DEFAULT_SCALE_CONFIG };
    }
  }

  public saveScaleConfig(config: Partial<ScaleConfig>): ScaleConfig {
    AuthService.requireAuth();
    const next = { ...this.getScaleConfig(), ...config };
    if (next.transport === 'tcp') {
      if (next.host && !/^[A-Za-z0-9.\-]+$/.test(next.host)) throw new Error('عنوان الميزان غير صالح.');
      if (!Number.isInteger(next.port) || next.port < 1 || next.port > 65535) throw new Error('منفذ الميزان غير صالح.');
    }
    next.baudRate = Math.max(1200, Math.min(115200, Math.round(next.baudRate) || 9600));
    next.requiredRepeats = Math.max(2, Math.min(10, Math.round(next.requiredRepeats) || 3));
    if (typeof window !== 'undefined') window.localStorage.setItem(SCALE_KEY, JSON.stringify(next));
    return next;
  }

  /** Reads one stable weight (kg) through the desktop bridge. */
  public async readScaleWeight(config: ScaleConfig = this.getScaleConfig()): Promise<{ ok: true; weightKg: number } | { ok: false; error: string }> {
    const bridge = typeof window !== 'undefined' ? (window as any).ceramisys?.scale : undefined;
    if (!bridge?.read) return { ok: false, error: 'قراءة الميزان متاحة في تطبيق سطح المكتب فقط.' };
    if (config.transport === 'serial' ? !config.path : !config.host) return { ok: false, error: 'لم يُضبط اتصال الميزان في إعدادات الأجهزة.' };
    const res = await bridge.read({
      transport: config.transport, path: config.path, baudRate: config.baudRate, host: config.host, port: config.port,
      pollCommand: config.pollCommand, defaultUnit: config.defaultUnit, requiredRepeats: config.requiredRepeats,
    });
    return res?.ok ? { ok: true, weightKg: Number(res.weightKg) } : { ok: false, error: res?.error || 'تعذرت قراءة الميزان.' };
  }

  /** Whether at least one enabled scanner is registered (informational). */
  public hasEnabledScanner(): boolean {
    return this.getDevices().some((d) => d.type === 'BARCODE_SCANNER' && d.enabled);
  }

  // ── Scan resolution ───────────────────────────────────────────────────────

  private one<T>(sql: string, params: unknown[]): T | null {
    try {
      return this.db.query<T>(sql, params as any[])[0] || null;
    } catch {
      return null;
    }
  }

  /**
   * Resolve a scanned code to an in-app destination. Tries, in order:
   * load units (code / SSCC with and without the GS1 `00` lead-in), product
   * barcode/SKU, then every numbered sales & purchasing document, then
   * production orders and pick lists.
   */
  public resolveScannedCode(rawCode: string): ScanResolution | null {
    AuthService.requireAuth();
    const code = rawCode.trim();
    if (!code) return null;
    const ssccVariant = code.startsWith('00') ? code.slice(2) : `00${code}`;

    // Load unit / carton / pallet label.
    const unit = this.one<{ id: string; code: string; sscc: string; status: string; productName: string | null }>(
      `SELECT u.id, u.code, u.sscc, u.status, p.name AS productName
       FROM load_units u LEFT JOIN products p ON p.id = u.product_id
       WHERE u.code COLLATE NOCASE = ? OR u.sscc = ? OR u.sscc = ?
       LIMIT 1`,
      [code, code, ssccVariant]
    );
    if (unit) {
      return {
        kind: 'LOAD_UNIT', code: unit.code,
        label: `وحدة تحميل ${unit.code}${unit.productName ? ` — ${unit.productName}` : ''}`,
        to: '/inventory/packaging',
        detail: `الحالة: ${unit.status} • SSCC: ${unit.sscc}`,
      };
    }

    // Product barcode or SKU.
    const product = this.one<{ id: string; name: string; sku: string }>(
      `SELECT id, name, sku FROM products
       WHERE barcode COLLATE NOCASE = ? OR sku COLLATE NOCASE = ? OR barcode COLLATE NOCASE = ?
       LIMIT 1`,
      [code, code, ssccVariant]
    );
    if (product) {
      return { kind: 'PRODUCT', code, label: product.name, to: `/products/${product.id}`, detail: `SKU: ${product.sku}` };
    }

    const docs: Array<{ table: string; col: string; kind: string; to: (id: string) => string; labelCol?: string }> = [
      { table: 'sales_invoices', col: 'invoice_number', kind: 'فاتورة مبيعات', to: (id) => `/sales/invoices/${id}` },
      { table: 'orders', col: 'order_number', kind: 'أمر بيع', to: (id) => `/orders/${id}` },
      { table: 'quotations', col: 'quotation_number', kind: 'عرض سعر', to: (id) => `/quotations/${id}` },
      { table: 'deliveries', col: 'delivery_number', kind: 'أمر تسليم', to: (id) => `/deliveries/${id}` },
      { table: 'purchase_orders', col: 'order_number', kind: 'أمر شراء', to: (id) => `/purchases/orders/${id}` },
      { table: 'goods_receipt_notes', col: 'grn_number', kind: 'إذن استلام', to: (id) => `/purchases/receipts/${id}` },
      { table: 'production_orders', col: 'order_number', kind: 'أمر إنتاج', to: (id) => `/manufacturing/orders/${id}` },
    ];
    for (const d of docs) {
      const row = this.one<{ id: string; num: string }>(
        `SELECT id, ${d.col} AS num FROM ${d.table} WHERE ${d.col} COLLATE NOCASE = ? LIMIT 1`,
        [code]
      );
      if (row) {
        return { kind: d.kind, code: row.num, label: `${d.kind} ${row.num}`, to: d.to(row.id) };
      }
    }

    const pick = this.one<{ id: string; code: string }>(
      `SELECT id, code FROM pick_lists WHERE code COLLATE NOCASE = ? LIMIT 1`, [code]);
    if (pick) {
      return { kind: 'قائمة تجميع', code: pick.code, label: `قائمة تجميع ${pick.code}`, to: '/inventory/picking' };
    }

    return null;
  }
}

export const INTEGRATION_DEVICE_TYPES: ReadonlyArray<{ value: IntegrationDeviceType; label: string; hint: string }> = [
  { value: 'BARCODE_SCANNER', label: 'ماسح باركود', hint: 'يعمل كلوحة مفاتيح (Keyboard Wedge) — امسح أي باركود للانتقال لمستنده.' },
  { value: 'RECEIPT_PRINTER', label: 'طابعة إيصالات', hint: 'إيصالات الفواتير والأمر الحراري — الطباعة تعمل عبر ESC/POS.' },
  { value: 'LABEL_PRINTER', label: 'طابعة ملصقات', hint: 'ملصقات وحدات التحميل — الباركود Code128/GS1 مُولَّد محلياً.' },
  { value: 'SCALE', label: 'ميزان', hint: 'قراءة وزن تلقائية تتطلب جسر Electron — سجّل الجهاز الآن وأضف المحوّل لاحقاً.' },
  { value: 'FINGERPRINT_TERMINAL', label: 'جهاز بصمة', hint: 'سحب البصمات والجداول يتطلب جسر Electron (ADMS/SDK) — قيد التطوير.' },
  { value: 'CASH_DRAWER', label: 'درج نقدية', hint: 'يفتح عادة عبر طابعة الإيصالات (ESC/POS pulse).' },
  { value: 'OTHER', label: 'جهاز آخر', hint: 'سجّل أي جهاز طرفي آخر.' },
];
