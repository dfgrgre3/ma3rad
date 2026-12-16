import { isValidTraceId } from '../../utils/shared/trace';

/**
 * Outbound connectivity traces recorded by the Electron main process for
 * central-API and branch-sync requests (electron/connectivityTraces.js).
 * The renderer reads them synchronously and turns timeouts / error bursts
 * into dashboard + alerts-center entries, each carrying the trace ids that
 * can be searched in the central server logs (X-Request-Id).
 */
export type ConnectivityKind = 'CENTRAL' | 'SYNC';
export type ConnectivityStatus = 'OK' | 'TIMEOUT' | 'ERROR';

export interface ConnectivityTrace {
  traceId: string;
  kind: ConnectivityKind;
  method: string;
  target: string;
  status: ConnectivityStatus;
  httpStatus: number | null;
  durationMs: number;
  error: string | null;
  at: string;
}

export interface ConnectivityAlert {
  id: string;
  severity: 'CRITICAL' | 'HIGH' | 'WARNING';
  category: string;
  title: string;
  detail: string;
  owner: string;
  actionLabel: string;
  actionPath: string;
}

export const CONNECTIVITY_WINDOW_MS = 15 * 60 * 1000;
export const CONNECTIVITY_MIN_SAMPLES = 5;
export const CONNECTIVITY_ERROR_RATIO = 0.5;

const KIND_LABEL: Record<ConnectivityKind, string> = { CENTRAL: 'مركزي', SYNC: 'مزامنة' };
const STATUSES: ConnectivityStatus[] = ['OK', 'TIMEOUT', 'ERROR'];

function normalizeTrace(entry: unknown): ConnectivityTrace | null {
  if (!entry || typeof entry !== 'object') return null;
  const raw = entry as Record<string, unknown>;
  if (!isValidTraceId(raw.traceId)) return null;
  const status = STATUSES.includes(raw.status as ConnectivityStatus) ? raw.status as ConnectivityStatus : 'ERROR';
  const kind: ConnectivityKind = raw.kind === 'SYNC' ? 'SYNC' : 'CENTRAL';
  const at = typeof raw.at === 'string' ? raw.at : '';
  if (!at || !Number.isFinite(Date.parse(at))) return null;
  const duration = Number(raw.durationMs);
  const httpStatus = raw.httpStatus == null ? null : Number(raw.httpStatus);
  return {
    traceId: raw.traceId,
    kind,
    method: String(raw.method ?? 'GET').toUpperCase().slice(0, 10),
    target: String(raw.target ?? '').slice(0, 200),
    status,
    httpStatus: httpStatus != null && Number.isFinite(httpStatus) ? httpStatus : null,
    durationMs: Number.isFinite(duration) && duration >= 0 ? Math.round(duration) : 0,
    error: raw.error ? String(raw.error).slice(0, 300) : null,
    at,
  };
}

/** Read the main-process trace ring through the preload bridge; never throws. */
export function readConnectivityTraces(): ConnectivityTrace[] {
  try {
    const getter = typeof window !== 'undefined'
      ? (window as unknown as { ceramisys?: { diagnostics?: { connectivityTracesSync?: () => unknown } } })
        .ceramisys?.diagnostics?.connectivityTracesSync
      : undefined;
    if (typeof getter !== 'function') return [];
    const list = getter();
    if (!Array.isArray(list)) return [];
    return list.map(normalizeTrace).filter((trace): trace is ConnectivityTrace => trace !== null);
  } catch {
    return [];
  }
}

function latestTraceIds(items: ConnectivityTrace[], limit = 3): string {
  return items
    .slice()
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, limit)
    .map((item) => item.traceId)
    .join('، ');
}

/**
 * Pure alert builder: timeouts in the recent window raise a HIGH/CRITICAL
 * alert, otherwise a sustained error ratio raises a WARNING. Trace ids are
 * embedded in the detail so support can grep server logs for X-Request-Id.
 */
export function buildConnectivityAlerts(
  traces: ConnectivityTrace[] | null | undefined,
  now: number = Date.now(),
): ConnectivityAlert[] {
  const normalized = (Array.isArray(traces) ? traces : [])
    .map(normalizeTrace)
    .filter((trace): trace is ConnectivityTrace => trace !== null)
    .filter((trace) => {
      const at = Date.parse(trace.at);
      return at <= now + 60_000 && now - at <= CONNECTIVITY_WINDOW_MS;
    });
  if (!normalized.length) return [];

  const alerts: ConnectivityAlert[] = [];
  const timeouts = normalized.filter((trace) => trace.status === 'TIMEOUT');
  if (timeouts.length > 0) {
    const central = timeouts.filter((trace) => trace.kind === 'CENTRAL').length;
    const sync = timeouts.length - central;
    alerts.push({
      id: 'connectivity-timeouts',
      severity: timeouts.length >= 3 ? 'CRITICAL' : 'HIGH',
      category: 'الاتصال والمزامنة',
      title: 'طلبات تجاوزت مهلة الاتصال بالخدمات المركزية',
      detail: `${timeouts.length} طلب تجاوز المهلة خلال 15 دقيقة (${central} مركزي، ${sync} مزامنة) — آخر تتبعات: ${latestTraceIds(timeouts)}`,
      owner: 'مسؤول النظام',
      actionLabel: 'فتح إعدادات المزامنة',
      actionPath: '/settings/multi-device',
    });
    return alerts;
  }

  const failed = normalized.filter((trace) => trace.status === 'ERROR' || (trace.httpStatus != null && trace.httpStatus >= 500));
  if (normalized.length >= CONNECTIVITY_MIN_SAMPLES && failed.length / normalized.length >= CONNECTIVITY_ERROR_RATIO) {
    const ratio = Math.round((failed.length / normalized.length) * 100);
    alerts.push({
      id: 'connectivity-errors',
      severity: 'WARNING',
      category: 'الاتصال والمزامنة',
      title: 'ارتفاع أخطاء الاتصال بالخدمات المركزية',
      detail: `${failed.length} من ${normalized.length} طلب (${ratio}%) فشل خلال 15 دقيقة — آخر تتبعات: ${latestTraceIds(failed)}`,
      owner: 'مسؤول النظام',
      actionLabel: 'فتح إعدادات المزامنة',
      actionPath: '/settings/multi-device',
    });
  }
  return alerts;
}

export { KIND_LABEL };
