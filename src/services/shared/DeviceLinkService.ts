import type { DeviceEventType } from '../domains/hr/AttendanceDeviceService';

/**
 * Live transport links between physical attendance terminals (fingerprint,
 * face, card, QR — any device that can push or serve ADMS/text records)
 * and hr_attendance_devices rows.
 *
 * Transport lives in the Electron main process (electron/deviceHub.js);
 * this service only persists per-device link configs and routes punches
 * into AttendanceDeviceService.importDeviceRecords, which dedupes.
 */

export type DeviceLinkProtocol = 'adms-tcp' | 'adms-http' | 'adms-https' | 'raw-tcp' | 'json-http' | 'serial';

export interface DeviceLinkConfig {
  hrDeviceId: string;
  protocol: DeviceLinkProtocol;
  host: string;
  port: number;
  path?: string;
  intervalMs?: number;
  autoStart: boolean;
}

export interface DevicePunchPayload {
  employeeCode: string | null;
  deviceTimestamp: string | null;
  deviceEventType: string;
  rawData: string;
}

export interface DevicePunchEvent {
  hrDeviceId: string;
  linkKey: string;
  punch: DevicePunchPayload;
  imported?: { recordsNew: number; recordsDuplicate: number };
  error?: string;
}

export interface DeviceLinkStatus {
  key: string;
  transport: 'tcp' | 'http' | 'serial';
  status: string;
  lastError: string | null;
  connectedAt: string | null;
  lastPollAt: string | null;
  punchesReceived: number;
}

const STORAGE_KEY = 'device-links:v1';
const listeners = new Set<(event: DevicePunchEvent) => void>();

const PROTOCOL_LABELS: Record<DeviceLinkProtocol, string> = {
  'adms-tcp': 'TCP مباشر — بروتوكول ADMS (ZKTeco/Anviz/معظم الأجهزة)',
  'adms-http': 'HTTP — سحب دوري بصيغة ADMS',
  'adms-https': 'HTTPS — سحب دوري بصيغة ADMS',
  'raw-tcp': 'TCP خام — كل سطر كبصمة',
  'json-http': 'HTTP — JSON [{pin, timestamp, state}]',
  'serial': 'سيريال USB/RS-232 — COM أو tty (بصمة مباشرة)',
};

export const DEVICE_LINK_PROTOCOLS = Object.keys(PROTOCOL_LABELS) as DeviceLinkProtocol[];
export const deviceLinkProtocolLabel = (p: DeviceLinkProtocol) => PROTOCOL_LABELS[p];

export const deviceLinkKey = (hrDeviceId: string) => `hr:${hrDeviceId}`;

export function isDeviceBridgeAvailable(): boolean {
  return typeof window !== 'undefined' && !!window.ceramisys?.devices?.hubStart;
}

function loadAll(): Record<string, DeviceLinkConfig> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

function saveAll(map: Record<string, DeviceLinkConfig>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch { /* storage full — ignore */ }
}

export const DeviceLinkService = {
  getAll(): DeviceLinkConfig[] {
    return Object.values(loadAll());
  },

  get(hrDeviceId: string): DeviceLinkConfig | null {
    return loadAll()[hrDeviceId] || null;
  },

  save(config: DeviceLinkConfig): void {
    const map = loadAll();
    map[config.hrDeviceId] = config;
    saveAll(map);
  },

  remove(hrDeviceId: string): void {
    const map = loadAll();
    delete map[hrDeviceId];
    saveAll(map);
  },

  /** Start the Electron-side transport for a saved link. */
  async start(config: DeviceLinkConfig): Promise<{ ok: boolean; error?: string }> {
    if (!isDeviceBridgeAvailable()) return { ok: false, error: 'جسر الأجهزة غير متاح (يتطلب تطبيق سطح المكتب).' };
    const res = await window.ceramisys!.devices!.hubStart!({
      key: deviceLinkKey(config.hrDeviceId),
      host: config.host,
      port: config.port,
      protocol: config.protocol,
      path: config.path,
      intervalMs: config.intervalMs,
    });
    if (res.ok) this.save({ ...config, autoStart: true });
    return res;
  },

  async stop(hrDeviceId: string): Promise<boolean> {
    if (!isDeviceBridgeAvailable()) return false;
    const res = await window.ceramisys!.devices!.hubStop!({ key: deviceLinkKey(hrDeviceId) });
    return !!res.ok;
  },

  async status(): Promise<DeviceLinkStatus[]> {
    if (!isDeviceBridgeAvailable()) return [];
    const res = await window.ceramisys!.devices!.hubStatus!();
    return res.ok ? (res.connections || []) : [];
  },

  /** Auto-start every link flagged autoStart (called once at app boot). */
  async autoStartAll(): Promise<void> {
    if (!isDeviceBridgeAvailable()) return;
    for (const config of this.getAll()) {
      if (config.autoStart) {
        try { await this.start(config); } catch { /* surface via status */ }
      }
    }
  },

  /** Subscribe to punches routed to HR devices. Returns unsubscribe. */
  onPunch(listener: (event: DevicePunchEvent) => void): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
  },

  emitPunch(linkKey: string, punch: DevicePunchPayload, result?: { imported?: DevicePunchEvent['imported']; error?: string }) {
    const hrDeviceId = linkKey.startsWith('hr:') ? linkKey.slice(3) : linkKey;
    const event: DevicePunchEvent = { hrDeviceId, linkKey, punch, ...result };
    listeners.forEach((l) => { try { l(event); } catch { /* listener error */ } });
  },
};

export function toDeviceEventType(raw: string): DeviceEventType {
  switch (raw) {
    case 'CHECK_IN': case 'IN': case '0': return 'CHECK_IN';
    case 'CHECK_OUT': case 'OUT': case '1': return 'CHECK_OUT';
    case 'BREAK_START': case '2': return 'BREAK_START';
    case 'BREAK_END': case '3': return 'BREAK_END';
    default: return 'UNKNOWN';
  }
}
