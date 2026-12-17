import { v4 as uuidv4 } from 'uuid';
import type { ManufacturingContext } from './context';
import { localDateString, nowIso } from '../../../../utils/shared/date';
import { MANUFACTURING_ACTION_PERMISSIONS as MFG_PERM } from './manufacturingPermissions';
import { decryptSecret, encryptSecret, isEncryptedSecret } from '../../security/secretBox';

/**
 * Live machine monitoring (متابعة الماكينات اللحظية).
 *
 * Data sources, in priority order:
 *  1. Telemetry pushed by PLC/SCADA/IoT gateways through the local
 *     machine-gateway script (scripts/machine-gateway.mjs) and pulled by
 *     pollMachineGateway() into machine_telemetry_events + machine_live_states.
 *  2. The shop-floor order state (production_order_operations IN_PROGRESS)
 *     which the snapshot uses as a fallback when a machine has no telemetry.
 *
 * controller_ref on work_centers is the join key between a physical machine
 * tag and the MES work center; it can be set from the factory monitor UI.
 */

export type MachineLiveStatus =
  | 'RUNNING' | 'IDLE' | 'STOPPED' | 'BREAKDOWN' | 'MAINTENANCE' | 'OFFLINE' | 'UNKNOWN';

export type MachineTelemetryEventType = 'STATUS' | 'PRODUCTION' | 'DOWNTIME' | 'HEARTBEAT' | 'ALARM';

export interface MachineTelemetryEventInput {
  workCenterId?: string | null;
  controllerRef?: string | null;
  source?: string | null;
  externalId?: string | null;
  eventType?: MachineTelemetryEventType | string;
  status?: string | null;
  orderRef?: string | null;
  productionOrderId?: string | null;
  productId?: string | null;
  /** Cumulative machine counters (absolute values). */
  targetQty?: number | null;
  producedQty?: number | null;
  goodQty?: number | null;
  scrapQty?: number | null;
  /** Incremental counters — added to the live totals instead of replacing them. */
  producedDelta?: number | null;
  goodDelta?: number | null;
  scrapDelta?: number | null;
  downtimeMinutes?: number | null;
  downtimeReason?: string | null;
  occurredAt?: string | null;
  payload?: unknown;
}

export interface MachineGatewayConfig {
  enabled: boolean;
  url: string;
  hasToken: boolean;
  pollSeconds: number;
  cursor: number;
  lastPollAt: string | null;
  lastPollError: string | null;
}

export interface MachineMonitorOrder {
  orderId: string;
  orderNumber: string;
  productId: string | null;
  productName: string | null;
  quantity: number;
  producedQty: number;
}

export interface MachineOeeToday {
  availabilityPercent: number | null;
  performancePercent: number | null;
  qualityPercent: number | null;
  oeePercent: number | null;
}

export interface MachineMonitorCard {
  workCenterId: string;
  code: string;
  name: string;
  isActive: boolean;
  branchId: string;
  productionLineId: string | null;
  lineCode: string | null;
  lineName: string | null;
  controllerRef: string | null;
  status: MachineLiveStatus;
  reportedStatus: MachineLiveStatus | null;
  source: string | null;
  currentOrder: MachineMonitorOrder | null;
  shiftId: string | null;
  shiftLabel: string | null;
  targetQty: number | null;
  producedQty: number;
  goodQty: number;
  scrapQty: number;
  downtimeMinutes: number;
  downtimeReason: string | null;
  lastEventAt: string | null;
  lastSeenAt: string | null;
  stale: boolean;
  needsAttention: boolean;
  attentionReason: string | null;
  oeeToday: MachineOeeToday | null;
}

export interface FactoryShiftSummary {
  id: string;
  shiftNumber: string | null;
  definitionName: string;
  branchId: string;
  branchName: string | null;
  status: string;
  openedAt: string | null;
  scheduledStart: string;
  scheduledEnd: string;
  supervisorName: string | null;
}

export interface FactoryMonitorSnapshot {
  generatedAt: string;
  today: string;
  shifts: FactoryShiftSummary[];
  lines: Array<{ id: string; code: string; name: string; branchId: string; machines: MachineMonitorCard[] }>;
  unassignedMachines: MachineMonitorCard[];
  totals: {
    machines: number;
    running: number;
    idle: number;
    stopped: number;
    breakdown: number;
    maintenance: number;
    offline: number;
    unknown: number;
    needsAttention: number;
  };
  alerts: Array<{ workCenterId: string; machineName: string; severity: 'INFO' | 'WARNING' | 'CRITICAL'; message: string }>;
}

export interface OeeBreakdownRow {
  key: string;
  label: string;
  code: string | null;
  branchId: string | null;
  plannedMinutes: number;
  runMinutes: number;
  downtimeMinutes: number;
  targetQty: number;
  producedQty: number;
  goodQty: number;
  scrapQty: number;
  idealCycleMinutes: number | null;
  availabilityPercent: number | null;
  performancePercent: number | null;
  qualityPercent: number | null;
  oeePercent: number | null;
  countSource: 'SHIFT_PRODUCTION' | 'NONE';
}

export interface MachineTelemetryEventRow {
  id: string;
  workCenterId: string | null;
  controllerRef: string | null;
  source: string | null;
  eventType: string;
  status: string | null;
  orderRef: string | null;
  producedQty: number | null;
  goodQty: number | null;
  scrapQty: number | null;
  downtimeMinutes: number | null;
  downtimeReason: string | null;
  occurredAt: string | null;
  receivedAt: string;
}

const STATUS_ALIASES: Record<string, MachineLiveStatus> = {
  RUN: 'RUNNING', RUNNING: 'RUNNING', WORKING: 'RUNNING', PRODUCING: 'RUNNING',
  IDLE: 'IDLE', READY: 'IDLE',
  STOP: 'STOPPED', STOPPED: 'STOPPED', DOWN: 'STOPPED', HALT: 'STOPPED',
  FAULT: 'BREAKDOWN', BREAKDOWN: 'BREAKDOWN', ERROR: 'BREAKDOWN', ALARM: 'BREAKDOWN',
  MAINTENANCE: 'MAINTENANCE', PM: 'MAINTENANCE', SERVICE: 'MAINTENANCE',
  OFFLINE: 'OFFLINE', COMM_LOST: 'OFFLINE', DISCONNECTED: 'OFFLINE',
  UNKNOWN: 'UNKNOWN',
};

const OFFLINE_AFTER_MS = 2 * 60 * 1000;
const GATEWAY_URL_KEY = 'machine_gateway.url';
const GATEWAY_TOKEN_KEY = 'machine_gateway.token';
const GATEWAY_ENABLED_KEY = 'machine_gateway.enabled';
const GATEWAY_CURSOR_KEY = 'machine_gateway.cursor';
const GATEWAY_LAST_KEY = 'machine_gateway.last_poll';
const GATEWAY_TOKEN_MIN_LENGTH = 16;
const LEGACY_GATEWAY_TOKEN = 'ceramisys-gateway';
const LOOPBACK_GATEWAY_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);
const EVENT_TYPES = ['STATUS', 'PRODUCTION', 'DOWNTIME', 'HEARTBEAT', 'ALARM'];

function isLoopbackGatewayHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  return LOOPBACK_GATEWAY_HOSTS.has(host) || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(host);
}

/**
 * Normalise and validate the gateway URL. TLS is mandatory for every
 * non-loopback host so the Bearer token never crosses the LAN in clear text.
 */
function validateGatewayUrl(raw: string): string {
  const url = raw.trim().replace(/\/+$/, '');
  if (!url) return '';
  let parsed: URL;
  try { parsed = new URL(url); } catch { throw new Error('رابط البوابة غير صالح.'); }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('رابط البوابة يجب أن يبدأ بـ http:// أو https://');
  }
  if (parsed.username || parsed.password) {
    throw new Error('لا تُضمّن بيانات اعتماد داخل رابط البوابة — استخدم رمز الوصول (Bearer token).');
  }
  if (parsed.protocol === 'http:' && !isLoopbackGatewayHost(parsed.hostname)) {
    throw new Error('رابط البوابة يجب أن يستخدم https:// على الشبكة المحلية (http مسموح فقط على localhost). شغّل البوابة مع --cert/--key.');
  }
  return url;
}

function assertStrongGatewayToken(token: string): void {
  if (token.length < GATEWAY_TOKEN_MIN_LENGTH) {
    throw new Error(`رمز بوابة الماكينات يجب أن يتكوّن من ${GATEWAY_TOKEN_MIN_LENGTH} حرفاً على الأقل.`);
  }
  if (token === LEGACY_GATEWAY_TOKEN) {
    throw new Error('رمز بوابة الماكينات الافتراضي القديم غير مسموح — اختر رمزاً سرياً فريداً.');
  }
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const num = (value: unknown): number => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const parseMs = (value: string | null | undefined): number | null => {
  if (!value) return null;
  const normalized = value.includes('T') ? value : value.replace(' ', 'T');
  const ms = Date.parse(normalized);
  return Number.isFinite(ms) ? ms : null;
};
const overlapMinutes = (startMs: number | null, endMs: number | null, winStart: number, winEnd: number): number => {
  if (startMs === null || endMs === null) return 0;
  const lo = Math.max(startMs, winStart);
  const hi = Math.min(endMs, winEnd);
  return hi > lo ? (hi - lo) / 60000 : 0;
};

interface LiveStateRow {
  workCenterId: string;
  status: string | null;
  source: string | null;
  currentOrderId: string | null;
  orderRef: string | null;
  productId: string | null;
  targetQty: number | null;
  producedQty: number;
  goodQty: number;
  scrapQty: number;
  downtimeMinutes: number;
  downtimeReason: string | null;
  lastEventAt: string | null;
  lastSeenAt: string | null;
}

interface CenterRow {
  id: string;
  code: string;
  name: string;
  branchId: string;
  isActive: number;
  productionLineId: string | null;
  lineCode: string | null;
  lineName: string | null;
  controllerRef: string | null;
}

export class MachineMonitorModule {
  private readonly ctx: ManufacturingContext;
  constructor(ctx: ManufacturingContext) { this.ctx = ctx; }

  // ── Status helpers ──────────────────────────────────────────────────────

  private normalizeStatus(value: unknown): MachineLiveStatus | null {
    if (value == null) return null;
    const key = String(value).trim().toUpperCase().replace(/[\s-]+/g, '_');
    return STATUS_ALIASES[key] ?? null;
  }

  private resolveWorkCenter(input: MachineTelemetryEventInput): { id: string; branchId: string } | null {
    if (input.workCenterId) {
      const row = this.ctx.db.query<{ id: string; branchId: string }>(
        'SELECT id, branch_id AS branchId FROM work_centers WHERE id = ?',
        [input.workCenterId]
      )[0];
      if (row) return row;
    }
    const ref = input.controllerRef?.trim();
    if (!ref) return null;
    return this.ctx.db.query<{ id: string; branchId: string }>(
      `SELECT id, branch_id AS branchId FROM work_centers
       WHERE controller_ref IS NOT NULL AND TRIM(controller_ref) != ''
         AND UPPER(TRIM(controller_ref)) = UPPER(?) LIMIT 1`,
      [ref]
    )[0] ?? null;
  }

  private resolveOrder(orderRef: string | null | undefined): { id: string; productId: string | null } | null {
    const ref = orderRef?.trim();
    if (!ref) return null;
    return this.ctx.db.query<{ id: string; productId: string | null }>(
      `SELECT id, product_id AS productId FROM production_orders
       WHERE id = ? OR order_number = ? LIMIT 1`,
      [ref, ref]
    )[0] ?? null;
  }

  // ── Telemetry ingest ────────────────────────────────────────────────────

  /**
   * Ingest one or more telemetry events. Events that cannot be resolved to a
   * work center are still logged (work_center_id NULL) so nothing is lost;
   * they can be re-mapped later once controller_ref is configured.
   * Counter semantics: *_qty fields are absolute machine counters; *_delta
   * fields are increments added to the live totals.
   */
  public ingestTelemetry(events: MachineTelemetryEventInput[]): {
    ingested: number;
    duplicates: number;
    unresolved: number;
    errors: string[];
  } {
    this.ctx.guardWrites();
    // Telemetry is machine data, not a user business write — any manufacturing
    // viewer may ingest it (the gateway poll runs under the logged-in user).
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view', 'operations.view']);
    const receivedAt = nowIso();
    let ingested = 0;
    let duplicates = 0;
    let unresolved = 0;
    const errors: string[] = [];

    for (const raw of Array.isArray(events) ? events : []) {
      try {
        const input = raw && typeof raw === 'object' ? raw : {};
        const source = input.source?.trim() || 'manual';
        const externalId = input.externalId?.trim() || null;
        if (externalId) {
          const dup = this.ctx.db.query<{ id: string }>(
            'SELECT id FROM machine_telemetry_events WHERE source = ? AND external_id = ? LIMIT 1',
            [source, externalId]
          )[0];
          if (dup) { duplicates += 1; continue; }
        }

        const center = this.resolveWorkCenter(input);
        const order = this.resolveOrder(input.orderRef) ??
          (input.productionOrderId
            ? this.ctx.db.query<{ id: string; productId: string | null }>(
                'SELECT id, product_id AS productId FROM production_orders WHERE id = ?',
                [input.productionOrderId]
              )[0] ?? null
            : null);
        const status = this.normalizeStatus(input.status);
        const eventType = EVENT_TYPES.includes(String(input.eventType || '').toUpperCase())
          ? String(input.eventType).toUpperCase()
          : 'STATUS';
        const occurredAt = input.occurredAt || receivedAt;
        const downtimeMinutes = num(input.downtimeMinutes) || null;

        const eventId = `mte_${uuidv4().replace(/-/g, '').slice(0, 14)}`;
        this.ctx.db.run(
          `INSERT INTO machine_telemetry_events
             (id, work_center_id, branch_id, controller_ref, source, external_id,
              event_type, status, order_ref, production_order_id, product_id,
              target_qty, produced_qty, good_qty, scrap_qty,
              downtime_minutes, downtime_reason, occurred_at, received_at, raw_payload)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            eventId, center?.id ?? null, center?.branchId ?? null,
            input.controllerRef?.trim() || null, source, externalId,
            eventType, status, input.orderRef?.trim() || null,
            order?.id ?? input.productionOrderId ?? null,
            input.productId ?? order?.productId ?? null,
            input.targetQty ?? null, input.producedQty ?? null,
            input.goodQty ?? null, input.scrapQty ?? null,
            downtimeMinutes, input.downtimeReason?.trim() || null,
            occurredAt, receivedAt,
            input.payload === undefined ? null : JSON.stringify(input.payload).slice(0, 8000),
          ]
        );
        ingested += 1;
        if (!center) { unresolved += 1; continue; }

        this.upsertLiveState(center, {
          status,
          source,
          orderId: order?.id ?? input.productionOrderId ?? null,
          orderRef: input.orderRef?.trim() || null,
          productId: input.productId ?? order?.productId ?? null,
          targetQty: input.targetQty ?? null,
          producedQty: input.producedQty ?? null,
          goodQty: input.goodQty ?? null,
          scrapQty: input.scrapQty ?? null,
          producedDelta: input.producedDelta ?? null,
          goodDelta: input.goodDelta ?? null,
          scrapDelta: input.scrapDelta ?? null,
          downtimeMinutes,
          downtimeReason: input.downtimeReason?.trim() || null,
          occurredAt,
          receivedAt,
          payload: input.payload,
        });
      } catch (error) {
        errors.push(error instanceof Error ? error.message : String(error));
      }
    }
    if (ingested > 0) {
      this.ctx.audit('استيعاب بيانات ماكينات', 'machine_telemetry', { ingested, unresolved }, {
        entityType: 'MACHINE_TELEMETRY',
        source: 'DEVICE',
      });
    }
    return { ingested, duplicates, unresolved, errors };
  }

  private upsertLiveState(
    center: { id: string; branchId: string },
    e: {
      status: MachineLiveStatus | null;
      source: string;
      orderId: string | null;
      orderRef: string | null;
      productId: string | null;
      targetQty: number | null;
      producedQty: number | null;
      goodQty: number | null;
      scrapQty: number | null;
      producedDelta: number | null;
      goodDelta: number | null;
      scrapDelta: number | null;
      downtimeMinutes: number | null;
      downtimeReason: string | null;
      occurredAt: string;
      receivedAt: string;
      payload: unknown;
    }
  ): void {
    const existing = this.ctx.db.query<LiveStateRow>(
      `SELECT work_center_id AS workCenterId, status, source, current_order_id AS currentOrderId,
              order_ref AS orderRef, product_id AS productId, target_qty AS targetQty,
              produced_qty AS producedQty, good_qty AS goodQty, scrap_qty AS scrapQty,
              downtime_minutes AS downtimeMinutes, downtime_reason AS downtimeReason,
              last_event_at AS lastEventAt, last_seen_at AS lastSeenAt
       FROM machine_live_states WHERE work_center_id = ?`,
      [center.id]
    )[0];

    // A new production order resets the session counters.
    const orderChanged = e.orderId != null && existing?.currentOrderId != null && e.orderId !== existing.currentOrderId;
    const baseProduced = orderChanged ? 0 : num(existing?.producedQty);
    const baseGood = orderChanged ? 0 : num(existing?.goodQty);
    const baseScrap = orderChanged ? 0 : num(existing?.scrapQty);
    const baseDowntime = orderChanged ? 0 : num(existing?.downtimeMinutes);

    const produced = e.producedDelta != null ? baseProduced + num(e.producedDelta)
      : e.producedQty != null ? num(e.producedQty) : baseProduced;
    const good = e.goodDelta != null ? baseGood + num(e.goodDelta)
      : e.goodQty != null ? num(e.goodQty) : baseGood;
    const scrap = e.scrapDelta != null ? baseScrap + num(e.scrapDelta)
      : e.scrapQty != null ? num(e.scrapQty) : baseScrap;
    const downtime = baseDowntime + (e.downtimeMinutes ?? 0);

    const status = e.status ?? (existing?.status as MachineLiveStatus | undefined) ?? 'UNKNOWN';
    const orderId = e.orderId ?? existing?.currentOrderId ?? null;
    const orderRef = e.orderRef ?? existing?.orderRef ?? null;
    const productId = e.productId ?? existing?.productId ?? null;
    const targetQty = e.targetQty ?? existing?.targetQty ?? null;
    const downtimeReason = e.downtimeReason ?? existing?.downtimeReason ?? null;
    const lastEventAt = e.occurredAt && (!existing?.lastEventAt || e.occurredAt > existing.lastEventAt)
      ? e.occurredAt : existing?.lastEventAt ?? e.occurredAt;

    if (existing) {
      this.ctx.db.run(
        `UPDATE machine_live_states SET
           branch_id = ?, status = ?, source = ?, current_order_id = ?, order_ref = ?,
           product_id = ?, target_qty = ?, produced_qty = ?, good_qty = ?, scrap_qty = ?,
           downtime_minutes = ?, downtime_reason = ?, last_event_at = ?, last_seen_at = ?,
           payload = ?, updated_at = CURRENT_TIMESTAMP
         WHERE work_center_id = ?`,
        [
          center.branchId, status, e.source, orderId, orderRef, productId, targetQty,
          produced, good, scrap, downtime, downtimeReason, lastEventAt, e.receivedAt,
          e.payload === undefined ? null : JSON.stringify(e.payload).slice(0, 8000),
          center.id,
        ]
      );
    } else {
      this.ctx.db.run(
        `INSERT INTO machine_live_states
           (id, work_center_id, branch_id, status, source, current_order_id, order_ref,
            product_id, target_qty, produced_qty, good_qty, scrap_qty,
            downtime_minutes, downtime_reason, last_event_at, last_seen_at, payload, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, CURRENT_TIMESTAMP)`,
        [
          `mls_${uuidv4().replace(/-/g, '').slice(0, 14)}`, center.id, center.branchId,
          status, e.source, orderId, orderRef, productId, targetQty,
          produced, good, scrap, downtime, downtimeReason, lastEventAt, e.receivedAt,
          e.payload === undefined ? null : JSON.stringify(e.payload).slice(0, 8000),
        ]
      );
    }
  }

  /** Manual status push from the operator screen (same pipeline as gateways). */
  public reportMachineStatus(workCenterId: string, input: {
    status: string;
    orderRef?: string;
    downtimeMinutes?: number;
    downtimeReason?: string;
    notes?: string;
  }): void {
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.execute', 'operations.update']);
    const status = this.normalizeStatus(input.status);
    if (!status) throw new Error('حالة الماكينة غير معروفة.');
    this.ingestTelemetry([{
      workCenterId,
      source: 'operator',
      eventType: status === 'STOPPED' || status === 'BREAKDOWN' ? 'DOWNTIME' : 'STATUS',
      status,
      orderRef: input.orderRef,
      downtimeMinutes: input.downtimeMinutes,
      downtimeReason: input.downtimeReason,
      payload: input.notes ? { notes: input.notes } : undefined,
    }]);
  }

  public setWorkCenterControllerRef(workCenterId: string, controllerRef: string | null): void {
    this.ctx.guardWrites();
    const center = this.ctx.db.query<{ id: string; branchId: string; siteId: string | null }>(
      'SELECT id, branch_id AS branchId, site_id AS siteId FROM work_centers WHERE id = ?', [workCenterId]
    )[0];
    if (!center) throw new Error('مركز العمل غير موجود.');
    const asset = this.ctx.db.query<{ id: string }>(
      'SELECT id FROM cmms_assets WHERE work_center_id = ? ORDER BY code LIMIT 1', [workCenterId]
    )[0];
    const actor = asset
      ? this.ctx.requireAssetAction(MFG_PERM.ot, asset.id, center.siteId, center.branchId)
      : this.ctx.requireAction(MFG_PERM.ot);
    this.ctx.branchAccess.requireBranchAccess(center.branchId, actor);
    const ref = controllerRef?.trim() || null;
    if (ref) {
      const clash = this.ctx.db.query<{ id: string }>(
        `SELECT id FROM work_centers WHERE controller_ref IS NOT NULL
           AND UPPER(TRIM(controller_ref)) = UPPER(?) AND id != ? LIMIT 1`,
        [ref, workCenterId]
      )[0];
      if (clash) throw new Error('مرجع الكنترولر مستخدم لمركز عمل آخر.');
    }
    this.ctx.db.run('UPDATE work_centers SET controller_ref = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?', [ref, workCenterId]);
    this.ctx.audit('تعيين مرجع كنترولر ماكينة', workCenterId, { controllerRef: ref });
  }

  // ── Gateway configuration & polling ─────────────────────────────────────

  private getSetting(key: string): string | null {
    return this.ctx.db.query<{ value: string }>(
      'SELECT value FROM system_settings WHERE key = ?', [key]
    )[0]?.value ?? null;
  }

  private setSetting(key: string, value: string): void {
    // Idempotent upsert: system_settings is keyed by `key` (key, value only),
    // so a repeated save or poll replay never creates a duplicate row.
    this.ctx.db.run(
      'INSERT INTO system_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      [key, value]
    );
  }

  public getGatewayConfig(): MachineGatewayConfig {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view', 'operations.view']);
    const lastRaw = this.getSetting(GATEWAY_LAST_KEY);
    let lastPollAt: string | null = null;
    let lastPollError: string | null = null;
    if (lastRaw) {
      try {
        const parsed = JSON.parse(lastRaw);
        lastPollAt = parsed.at ?? null;
        lastPollError = parsed.error ?? null;
      } catch { /* ignore corrupt setting */ }
    }
    return {
      enabled: this.getSetting(GATEWAY_ENABLED_KEY) === '1',
      url: this.getSetting(GATEWAY_URL_KEY) || '',
      hasToken: Boolean(this.getSetting(GATEWAY_TOKEN_KEY)),
      pollSeconds: Math.max(2, num(this.getSetting('machine_gateway.poll_seconds')) || 5),
      cursor: num(this.getSetting(GATEWAY_CURSOR_KEY)),
      lastPollAt,
      lastPollError,
    };
  }

  public async saveGatewayConfig(input: {
    enabled?: boolean;
    url?: string;
    token?: string;
    pollSeconds?: number;
  }): Promise<MachineGatewayConfig> {
    this.ctx.guardWrites();
    this.ctx.requireAction(MFG_PERM.ot);

    // Validate the complete resulting configuration before writing anything,
    // so a rejected save never leaves a half-applied insecure setting.
    const nextEnabled = input.enabled !== undefined
      ? input.enabled
      : this.getSetting(GATEWAY_ENABLED_KEY) === '1';
    const currentUrl = this.getSetting(GATEWAY_URL_KEY) || '';
    const nextUrl = input.url !== undefined
      ? validateGatewayUrl(input.url)
      : (nextEnabled ? validateGatewayUrl(currentUrl) : currentUrl);
    // The token is kept encrypted at rest; legacy plaintext rows are read and
    // re-sealed on the next save, never written back in clear text.
    const storedToken = this.getSetting(GATEWAY_TOKEN_KEY) || '';
    const currentToken = storedToken ? await decryptSecret(storedToken) : '';
    const nextToken = input.token !== undefined ? input.token.trim() : currentToken;
    if (nextEnabled) {
      if (!nextUrl) throw new Error('أدخل رابط بوابة الماكينات قبل تفعيل السحب التلقائي.');
      if (!nextToken) throw new Error('أدخل رمز وصول بوابة الماكينات قبل التفعيل.');
      assertStrongGatewayToken(nextToken);
    } else if (input.token !== undefined && nextToken) {
      assertStrongGatewayToken(nextToken);
    }

    if (input.enabled !== undefined) this.setSetting(GATEWAY_ENABLED_KEY, input.enabled ? '1' : '0');
    if (input.url !== undefined) this.setSetting(GATEWAY_URL_KEY, nextUrl);
    if (input.token !== undefined) {
      this.setSetting(GATEWAY_TOKEN_KEY, nextToken ? await encryptSecret(nextToken) : '');
    } else if (storedToken && !isEncryptedSecret(storedToken)) {
      this.setSetting(GATEWAY_TOKEN_KEY, await encryptSecret(currentToken));
    }
    if (input.pollSeconds !== undefined) {
      const seconds = Math.min(300, Math.max(2, Math.round(num(input.pollSeconds)) || 5));
      this.setSetting('machine_gateway.poll_seconds', String(seconds));
    }
    this.ctx.audit('تحديث بوابة بيانات الماكينات', GATEWAY_URL_KEY, { enabled: input.enabled, url: input.url }, {
      entityType: 'MACHINE_GATEWAY',
      source: 'USER',
      reason: 'تحديث إعدادات الاتصال الصناعي OT',
    });
    return this.getGatewayConfig();
  }

  /**
   * Pull pending telemetry events from the local machine gateway, ingest them,
   * then advance the stored cursor. Safe to call on an interval.
   */
  public async pollMachineGateway(): Promise<{ polled: boolean; ingested: number; duplicates: number; unresolved: number; error: string | null }> {
    const config = this.getGatewayConfig();
    if (!config.enabled || !config.url) return { polled: false, ingested: 0, duplicates: 0, unresolved: 0, error: null };
    const token = await decryptSecret(this.getSetting(GATEWAY_TOKEN_KEY) || '');
    const at = nowIso();
    try {
      // Re-validate stored settings too: legacy rows may still hold a plain
      // HTTP LAN URL or a weak/default token from before hardening.
      const url = validateGatewayUrl(config.url);
      if (!url) throw new Error('رابط بوابة الماكينات غير مضبوط.');
      assertStrongGatewayToken(token || '');
      const response = await fetch(`${url}/telemetry/pending?after=${config.cursor}&limit=500`, {
        headers: {
          accept: 'application/json',
          authorization: `Bearer ${token}`,
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const body = await response.json();
      const events = Array.isArray(body?.events) ? body.events : [];
      const nextCursor = Number(body?.nextCursor ?? config.cursor);
      const result = events.length
        ? this.ingestTelemetry(events.map((event: any) => ({
            ...event,
            source: event.source || 'gateway',
            // A stable per-gateway identity makes replays idempotent even when
            // the device did not send its own externalId.
            externalId: event.externalId ?? (event.seq != null ? `seq_${event.seq}` : null),
          })))
        : { ingested: 0, duplicates: 0, unresolved: 0, errors: [] as string[] };
      if (result.errors?.length) {
        // Never advance the cursor past events that were not durably stored:
        // the gateway keeps them and the next poll retries (duplicates are
        // deduplicated by externalId).
        throw new Error(`تعذر حفظ ${result.errors.length} حدثًا من البوابة: ${result.errors.slice(0, 2).join(' | ')}`);
      }
      const cursor = Number.isFinite(nextCursor) ? Math.max(Number(config.cursor) || 0, nextCursor) : config.cursor;
      this.setSetting(GATEWAY_CURSOR_KEY, String(cursor));
      this.setSetting(GATEWAY_LAST_KEY, JSON.stringify({ at, error: null }));
      // Store-and-forward cleanup: the gateway may compact acknowledged events.
      try {
        await fetch(`${url}/telemetry/ack`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
          body: JSON.stringify({ after: cursor }),
          signal: AbortSignal.timeout(10000),
        });
      } catch { /* ack is best-effort; the cursor is already persisted locally */ }
      return { polled: true, ingested: result.ingested, duplicates: result.duplicates ?? 0, unresolved: result.unresolved ?? 0, error: null };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.setSetting(GATEWAY_LAST_KEY, JSON.stringify({ at, error: message }));
      return { polled: true, ingested: 0, duplicates: 0, unresolved: 0, error: message };
    }
  }

  // ── Factory snapshot ────────────────────────────────────────────────────

  private loadCenters(branchId?: string): CenterRow[] {
    const actor = this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view', 'operations.view']);
    const scope = this.ctx.branchAccess.sqlScope('wc.branch_id', undefined, actor);
    const conditions = [scope.clause];
    const params: Array<string> = [...scope.params];
    if (branchId) { conditions.push('wc.branch_id = ?'); params.push(branchId); }
    return this.ctx.db.query<CenterRow>(
      `SELECT wc.id, wc.code, wc.name, wc.branch_id AS branchId, wc.is_active AS isActive,
              wc.production_line_id AS productionLineId, wc.controller_ref AS controllerRef,
              pl.code AS lineCode, pl.name AS lineName
       FROM work_centers wc
       LEFT JOIN production_lines pl ON pl.id = wc.production_line_id
       WHERE ${conditions.join(' AND ')}
       ORDER BY pl.code, wc.code`,
      params
    );
  }

  private loadLiveStates(centerIds: string[]): Map<string, LiveStateRow> {
    const map = new Map<string, LiveStateRow>();
    if (!centerIds.length) return map;
    const placeholders = centerIds.map(() => '?').join(',');
    const rows = this.ctx.db.query<LiveStateRow>(
      `SELECT work_center_id AS workCenterId, status, source, current_order_id AS currentOrderId,
              order_ref AS orderRef, product_id AS productId, target_qty AS targetQty,
              produced_qty AS producedQty, good_qty AS goodQty, scrap_qty AS scrapQty,
              downtime_minutes AS downtimeMinutes, downtime_reason AS downtimeReason,
              last_event_at AS lastEventAt, last_seen_at AS lastSeenAt
       FROM machine_live_states WHERE work_center_id IN (${placeholders})`,
      centerIds
    );
    for (const row of rows) map.set(row.workCenterId, row);
    return map;
  }

  private loadRunningOrders(centerIds: string[]): Map<string, {
    orderId: string; orderNumber: string; productId: string | null; productName: string | null;
    quantity: number; producedQty: number;
  }> {
    const map = new Map<string, any>();
    if (!centerIds.length) return map;
    const placeholders = centerIds.map(() => '?').join(',');
    const rows = this.ctx.db.query<any>(
      `SELECT op.work_center_id AS workCenterId, o.id AS orderId, o.order_number AS orderNumber,
              o.product_id AS productId, p.name AS productName,
              o.quantity, COALESCE(o.produced_qty, 0) AS producedQty
       FROM production_order_operations op
       JOIN production_orders o ON o.id = op.order_id
       LEFT JOIN products p ON p.id = o.product_id
       WHERE op.status = 'IN_PROGRESS' AND op.work_center_id IN (${placeholders})`,
      centerIds
    );
    for (const row of rows) {
      if (!map.has(row.workCenterId)) map.set(row.workCenterId, row);
    }
    return map as Map<string, any>;
  }

  private loadOpenShifts(branchIds: string[]): Map<string, FactoryShiftSummary> {
    const map = new Map<string, FactoryShiftSummary>();
    if (!branchIds.length) return map;
    const placeholders = branchIds.map(() => '?').join(',');
    const rows = this.ctx.db.query<any>(
      `SELECT os.id, os.shift_number AS shiftNumber, d.name AS definitionName,
              os.branch_id AS branchId, b.name AS branchName, os.status,
              os.opened_at AS openedAt, os.scheduled_start AS scheduledStart,
              os.scheduled_end AS scheduledEnd, sup.name AS supervisorName
       FROM operation_shifts os
       JOIN attendance_shifts d ON d.id = os.definition_id
       LEFT JOIN branches b ON b.id = os.branch_id
       LEFT JOIN employees sup ON sup.id = os.supervisor_id
       WHERE os.status IN ('OPEN', 'HANDOVER_PENDING') AND os.branch_id IN (${placeholders})
       ORDER BY os.opened_at DESC`,
      branchIds
    );
    for (const row of rows) {
      if (!map.has(row.branchId)) {
        map.set(row.branchId, {
          id: row.id,
          shiftNumber: row.shiftNumber ?? null,
          definitionName: row.definitionName,
          branchId: row.branchId,
          branchName: row.branchName ?? null,
          status: row.status,
          openedAt: row.openedAt ?? null,
          scheduledStart: row.scheduledStart,
          scheduledEnd: row.scheduledEnd,
          supervisorName: row.supervisorName ?? null,
        });
      }
    }
    return map;
  }

  private loadTodayDowntime(centerIds: string[], today: string): Map<string, { minutes: number; reason: string | null; latest: string | null }> {
    const map = new Map<string, { minutes: number; reason: string | null; latest: string | null }>();
    if (!centerIds.length) return map;
    const placeholders = centerIds.map(() => '?').join(',');
    const rows = this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, COALESCE(SUM(minutes), 0) AS minutes,
              COUNT(*) AS events, MAX(COALESCE(started_at, created_at)) AS latest
       FROM manufacturing_downtime
       WHERE work_center_id IN (${placeholders}) AND substr(COALESCE(started_at, created_at), 1, 10) = ?
       GROUP BY work_center_id`,
      [...centerIds, today]
    );
    const reasons = this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, reason
       FROM manufacturing_downtime
       WHERE work_center_id IN (${placeholders}) AND substr(COALESCE(started_at, created_at), 1, 10) = ?
         AND reason IS NOT NULL AND reason != ''
       ORDER BY COALESCE(started_at, created_at) DESC`,
      [...centerIds, today]
    );
    const reasonMap = new Map<string, string>();
    for (const row of reasons) if (!reasonMap.has(row.workCenterId)) reasonMap.set(row.workCenterId, row.reason);
    for (const row of rows) {
      map.set(row.workCenterId, {
        minutes: num(row.minutes),
        reason: reasonMap.get(row.workCenterId) ?? null,
        latest: row.latest ?? null,
      });
    }
    return map;
  }

  private loadOpenMaintenance(centerIds: string[]): Map<string, { workOrders: number; breakdowns: number }> {
    const map = new Map<string, { workOrders: number; breakdowns: number }>();
    if (!centerIds.length) return map;
    const placeholders = centerIds.map(() => '?').join(',');
    const wos = this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, COUNT(*) AS cnt FROM cmms_work_orders
       WHERE work_center_id IN (${placeholders}) AND status IN ('OPEN', 'IN_PROGRESS')
       GROUP BY work_center_id`,
      centerIds
    );
    const bds = this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, COUNT(*) AS cnt FROM cmms_breakdowns
       WHERE work_center_id IN (${placeholders}) AND status IN ('OPEN', 'ASSIGNED', 'IN_PROGRESS')
       GROUP BY work_center_id`,
      centerIds
    );
    for (const row of wos) map.set(row.workCenterId, { workOrders: num(row.cnt), breakdowns: 0 });
    for (const row of bds) {
      const cur = map.get(row.workCenterId) || { workOrders: 0, breakdowns: 0 };
      cur.breakdowns = num(row.cnt);
      map.set(row.workCenterId, cur);
    }
    return map;
  }

  private loadShiftProductionToday(centerIds: string[], today: string): Map<string, {
    produced: number; good: number; scrap: number; target: number; downtime: number;
  }> {
    const map = new Map<string, { produced: number; good: number; scrap: number; target: number; downtime: number }>();
    if (!centerIds.length) return map;
    const placeholders = centerIds.map(() => '?').join(',');
    const rows = this.ctx.db.query<any>(
      `SELECT p.work_center_id AS workCenterId,
              COALESCE(SUM(p.produced_qty), 0) AS produced,
              COALESCE(SUM(p.good_qty), 0) AS good,
              COALESCE(SUM(p.scrap_qty), 0) AS scrap,
              COALESCE(SUM(p.target_qty), 0) AS target,
              COALESCE(SUM(p.downtime_minutes), 0) AS downtime
       FROM operation_shift_production p
       JOIN operation_shifts os ON os.id = p.operation_shift_id
       WHERE p.work_center_id IN (${placeholders}) AND os.business_date = ?
       GROUP BY p.work_center_id`,
      [...centerIds, today]
    );
    for (const row of rows) {
      map.set(row.workCenterId, {
        produced: num(row.produced), good: num(row.good), scrap: num(row.scrap),
        target: num(row.target), downtime: num(row.downtime),
      });
    }
    return map;
  }

  /**
   * Full factory monitor snapshot: every work center (machine) grouped under
   * its production line, enriched with live telemetry state, the running
   * order, the open shift, today's production/downtime and maintenance flags.
   */
  public getFactorySnapshot(branchId?: string): FactoryMonitorSnapshot {
    const centers = this.loadCenters(branchId);
    const centerIds = centers.map((c) => c.id);
    const liveStates = this.loadLiveStates(centerIds);
    const runningOrders = this.loadRunningOrders(centerIds);
    const shiftsByBranch = this.loadOpenShifts([...new Set(centers.map((c) => c.branchId))]);
    const today = localDateString();
    const downtimeToday = this.loadTodayDowntime(centerIds, today);
    const maintenance = this.loadOpenMaintenance(centerIds);
    const shiftProd = this.loadShiftProductionToday(centerIds, today);

    const now = Date.now();
    const cards: MachineMonitorCard[] = centers.map((center) => {
      const live = liveStates.get(center.id);
      const running = runningOrders.get(center.id);
      const shift = shiftsByBranch.get(center.branchId) ?? null;
      const down = downtimeToday.get(center.id);
      const maint = maintenance.get(center.id);
      const prod = shiftProd.get(center.id);

      const reportedStatus = (live?.status as MachineLiveStatus | undefined) ?? null;
      const lastSeenMs = parseMs(live?.lastSeenAt);
      const stale = Boolean(live && (lastSeenMs === null || now - lastSeenMs > OFFLINE_AFTER_MS));
      const hasTelemetry = Boolean(live || center.controllerRef);

      let status: MachineLiveStatus;
      if (stale) {
        status = 'OFFLINE';
      } else if (reportedStatus) {
        status = reportedStatus;
      } else if (running) {
        status = 'RUNNING';
      } else if (maint && (maint.workOrders > 0 || maint.breakdowns > 0)) {
        status = 'MAINTENANCE';
      } else if (down && down.minutes > 0) {
        status = 'STOPPED';
      } else {
        status = 'UNKNOWN';
      }

      const liveOrderId = live?.currentOrderId ?? null;
      const order: MachineMonitorOrder | null = running
        ? {
            orderId: running.orderId,
            orderNumber: running.orderNumber,
            productId: running.productId,
            productName: running.productName,
            quantity: num(running.quantity),
            producedQty: num(running.producedQty),
          }
        : liveOrderId
          ? (() => {
              const row = this.ctx.db.query<any>(
                `SELECT o.id AS orderId, o.order_number AS orderNumber, o.product_id AS productId,
                        p.name AS productName, o.quantity, COALESCE(o.produced_qty, 0) AS producedQty
                 FROM production_orders o LEFT JOIN products p ON p.id = o.product_id WHERE o.id = ?`,
                [liveOrderId]
              )[0];
              return row ? {
                orderId: row.orderId, orderNumber: row.orderNumber, productId: row.productId,
                productName: row.productName, quantity: num(row.quantity), producedQty: num(row.producedQty),
              } : null;
            })()
          : null;

      const producedQty = live && num(live.producedQty) > 0 ? num(live.producedQty)
        : order ? order.producedQty : num(prod?.produced);
      const goodQty = live ? num(live.goodQty) : num(prod?.good);
      const scrapQty = live ? num(live.scrapQty) : num(prod?.scrap);
      const targetQty = live?.targetQty ?? order?.quantity ?? (prod && prod.target > 0 ? prod.target : null);
      const downtimeMinutes = Math.max(num(live?.downtimeMinutes), num(down?.minutes) + num(prod?.downtime));
      const downtimeReason = live?.downtimeReason ?? down?.reason ?? null;

      let needsAttention = false;
      let attentionReason: string | null = null;
      if (status === 'BREAKDOWN') { needsAttention = true; attentionReason = 'عطل يتطلب تدخل'; }
      else if (status === 'OFFLINE' && hasTelemetry) { needsAttention = true; attentionReason = 'انقطع الاتصال بالماكينة'; }
      else if (maint && maint.breakdowns > 0) { needsAttention = true; attentionReason = 'بلاغ أعطال مفتوح'; }
      else if (status === 'STOPPED' && downtimeMinutes > 30) { needsAttention = true; attentionReason = 'توقف مطوّل'; }

      return {
        workCenterId: center.id,
        code: center.code,
        name: center.name,
        isActive: Boolean(center.isActive),
        branchId: center.branchId,
        productionLineId: center.productionLineId,
        lineCode: center.lineCode,
        lineName: center.lineName,
        controllerRef: center.controllerRef,
        status,
        reportedStatus,
        source: live?.source ?? null,
        currentOrder: order,
        shiftId: shift?.id ?? null,
        shiftLabel: shift ? `${shift.definitionName}${shift.shiftNumber ? ` · ${shift.shiftNumber}` : ''}` : null,
        targetQty,
        producedQty,
        goodQty,
        scrapQty,
        downtimeMinutes: round2(downtimeMinutes),
        downtimeReason,
        lastEventAt: live?.lastEventAt ?? null,
        lastSeenAt: live?.lastSeenAt ?? null,
        stale,
        needsAttention,
        attentionReason,
        oeeToday: null,
      };
    });

    // Group under production lines; machines without a line go to unassigned.
    const lineMap = new Map<string, { id: string; code: string; name: string; branchId: string; machines: MachineMonitorCard[] }>();
    const unassigned: MachineMonitorCard[] = [];
    const lineNames = new Map<string, { code: string; name: string; branchId: string }>();
    for (const center of centers) {
      if (center.productionLineId && center.lineName) {
        lineNames.set(center.productionLineId, {
          code: center.lineCode || '', name: center.lineName, branchId: center.branchId,
        });
      }
    }
    for (const card of cards) {
      if (card.productionLineId && lineNames.has(card.productionLineId)) {
        const line = lineMap.get(card.productionLineId) ?? {
          id: card.productionLineId,
          code: lineNames.get(card.productionLineId)!.code,
          name: lineNames.get(card.productionLineId)!.name,
          branchId: card.branchId,
          machines: [],
        };
        line.machines.push(card);
        lineMap.set(card.productionLineId, line);
      } else {
        unassigned.push(card);
      }
    }
    // Lines defined but with no machines yet still appear (empty).
    const allLines = this.ctx.db.query<any>(
      `SELECT id, code, name, branch_id AS branchId FROM production_lines WHERE is_active = 1 ORDER BY code`
    );
    for (const line of allLines) {
      if (!lineMap.has(line.id) && (!branchId || line.branchId === branchId)) {
        lineMap.set(line.id, { id: line.id, code: line.code, name: line.name, branchId: line.branchId, machines: [] });
      }
    }

    const totals = {
      machines: cards.length,
      running: 0, idle: 0, stopped: 0, breakdown: 0, maintenance: 0, offline: 0, unknown: 0,
      needsAttention: 0,
    };
    const alerts: FactoryMonitorSnapshot['alerts'] = [];
    for (const card of cards) {
      if (card.needsAttention) totals.needsAttention += 1;
      switch (card.status) {
        case 'RUNNING': totals.running += 1; break;
        case 'IDLE': totals.idle += 1; break;
        case 'STOPPED': totals.stopped += 1; break;
        case 'BREAKDOWN': totals.breakdown += 1; break;
        case 'MAINTENANCE': totals.maintenance += 1; break;
        case 'OFFLINE': totals.offline += 1; break;
        default: totals.unknown += 1;
      }
      if (card.status === 'BREAKDOWN') {
        alerts.push({ workCenterId: card.workCenterId, machineName: card.name, severity: 'CRITICAL', message: `عطل في ${card.name}${card.downtimeReason ? ` — ${card.downtimeReason}` : ''}` });
      } else if (card.status === 'OFFLINE') {
        alerts.push({ workCenterId: card.workCenterId, machineName: card.name, severity: 'WARNING', message: `انقطع الاتصال بـ ${card.name}` });
      } else if (card.attentionReason) {
        alerts.push({ workCenterId: card.workCenterId, machineName: card.name, severity: 'WARNING', message: `${card.name}: ${card.attentionReason}` });
      }
    }
    alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'CRITICAL' ? -1 : 1));

    return {
      generatedAt: nowIso(),
      today,
      shifts: [...shiftsByBranch.values()],
      lines: [...lineMap.values()].sort((a, b) => a.code.localeCompare(b.code, 'ar')),
      unassignedMachines: unassigned,
      totals,
      alerts,
    };
  }

  /** Single-machine detail card for drill-down views. */
  public getMachineCard(workCenterId: string) {
    const snapshot = this.getFactorySnapshot();
    const all = [
      ...snapshot.lines.flatMap((l) => l.machines),
      ...snapshot.unassignedMachines,
    ];
    const card = all.find((m) => m.workCenterId === workCenterId);
    if (!card) throw new Error('الماكينة غير موجودة.');
    const events = this.getTelemetryEvents({ workCenterId, limit: 50 });
    const downtime = this.ctx.db.query<any>(
      `SELECT id, minutes, reason, downtime_type AS downtimeType, started_at AS startedAt,
              ended_at AS endedAt, created_at AS createdAt
       FROM manufacturing_downtime WHERE work_center_id = ?
       ORDER BY COALESCE(started_at, created_at) DESC LIMIT 50`,
      [workCenterId]
    );
    const maintenanceRows = this.ctx.db.query<any>(
      `SELECT id, wo_number AS woNumber, title, status, priority, scheduled_date AS scheduledDate
       FROM cmms_work_orders WHERE work_center_id = ? AND status NOT IN ('CLOSED','CANCELLED')
       ORDER BY created_at DESC LIMIT 20`,
      [workCenterId]
    );
    return { card, events, downtime, maintenance: maintenanceRows };
  }

  public getTelemetryEvents(filter: {
    workCenterId?: string;
    controllerRef?: string;
    from?: string;
    to?: string;
    limit?: number;
  } = {}): MachineTelemetryEventRow[] {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view', 'operations.view']);
    const conditions: string[] = [];
    const params: Array<string | number> = [];
    if (filter.workCenterId) { conditions.push('work_center_id = ?'); params.push(filter.workCenterId); }
    if (filter.controllerRef) { conditions.push('controller_ref = ?'); params.push(filter.controllerRef); }
    if (filter.from) { conditions.push('received_at >= ?'); params.push(filter.from); }
    if (filter.to) { conditions.push('received_at <= ?'); params.push(`${filter.to}T23:59:59.999Z`); }
    const limit = Math.min(500, Math.max(1, Math.round(num(filter.limit)) || 100));
    return this.ctx.db.query<MachineTelemetryEventRow>(
      `SELECT id, work_center_id AS workCenterId, controller_ref AS controllerRef,
              source, event_type AS eventType, status, order_ref AS orderRef,
              produced_qty AS producedQty, good_qty AS goodQty, scrap_qty AS scrapQty,
              downtime_minutes AS downtimeMinutes, downtime_reason AS downtimeReason,
              occurred_at AS occurredAt, received_at AS receivedAt
       FROM machine_telemetry_events
       ${conditions.length ? `WHERE ${conditions.join(' AND ')}` : ''}
       ORDER BY received_at DESC LIMIT ${limit}`,
      params
    );
  }

  // ── OEE breakdown by shift / line / product ─────────────────────────────

  /**
   * OEE = Availability × Performance × Quality computed per group:
   *  - 'shift': one row per operation shift in the window.
   *  - 'line': one row per production line (member work centers pooled).
   *  - 'product': one row per product recorded in shift production logs.
   * Availability uses scheduled shift minutes minus recorded downtime;
   * performance compares actual output rate against the engineered cycle
   * time (planned minutes ÷ order quantity) or the shift target as fallback;
   * quality is good ÷ total produced.
   */
  public getOeeBreakdown(options: {
    from?: string;
    to?: string;
    groupBy: 'shift' | 'line' | 'product';
    branchId?: string;
  }): { groupBy: string; period: { from: string; to: string }; rows: OeeBreakdownRow[]; note: string } {
    this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.wip.view']);
    const to = options.to || localDateString();
    const fromDate = new Date(`${to}T00:00:00`);
    fromDate.setDate(fromDate.getDate() - 29);
    const from = options.from || localDateString(fromDate);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to) || to < from) {
      throw new Error('فترة التحليل غير صالحة.');
    }
    const winStart = parseMs(`${from}T00:00:00`)!;
    const winEnd = parseMs(`${to}T23:59:59.999`)!;
    const fromTs = `${from}T00:00:00`;
    const toTs = `${to}T23:59:59.999`;

    const rows = options.groupBy === 'shift'
      ? this.breakdownByShift(from, to, winStart, winEnd, options.branchId)
      : options.groupBy === 'line'
        ? this.breakdownByLine(from, to, fromTs, toTs, winStart, winEnd, options.branchId)
        : this.breakdownByProduct(from, to, fromTs, toTs, winStart, winEnd, options.branchId);

    return {
      groupBy: options.groupBy,
      period: { from, to },
      rows,
      note: 'التوافر = وقت التشغيل ÷ الوقت المخطط، الأداء = الإنتاج الفعلي ÷ المستهدف أو المعدل النظري، الجودة = السليم ÷ الإجمالي.',
    };
  }

  private oeeFactors(input: {
    plannedMinutes: number;
    downtimeMinutes: number;
    produced: number;
    good: number;
    scrap: number;
    targetQty: number;
    idealCycleMinutes: number | null;
  }): Pick<OeeBreakdownRow, 'runMinutes' | 'availabilityPercent' | 'performancePercent' | 'qualityPercent' | 'oeePercent'> {
    const planned = Math.max(0, input.plannedMinutes);
    const downtime = planned > 0 ? Math.min(Math.max(0, input.downtimeMinutes), planned) : Math.max(0, input.downtimeMinutes);
    const runMinutes = Math.max(0, planned - downtime);
    const availability = planned > 0 ? round2((runMinutes / planned) * 100) : null;
    const total = input.produced > 0 ? input.produced : input.good + input.scrap;
    const quality = total > 0 ? round2((input.good / total) * 100) : null;
    let performance: number | null = null;
    if (total > 0 && runMinutes > 0 && input.idealCycleMinutes !== null && input.idealCycleMinutes > 0) {
      performance = round2((input.idealCycleMinutes * total / runMinutes) * 100);
    } else if (input.targetQty > 0 && total > 0) {
      performance = round2(Math.min((total / input.targetQty) * 100, 100));
    }
    const oee = availability !== null && performance !== null && quality !== null
      ? round2((availability / 100) * (Math.min(performance, 100) / 100) * (quality / 100) * 100)
      : null;
    return { runMinutes: round2(runMinutes), availabilityPercent: availability, performancePercent: performance, qualityPercent: quality, oeePercent: oee };
  }

  private branchScopeClause(branchId?: string): { clause: string; params: string[] } {
    if (!branchId) return { clause: '1 = 1', params: [] };
    return { clause: 'wc.branch_id = ?', params: [branchId] };
  }

  private scheduledMinutesForShifts(shiftRows: Array<{ s: string | null; e: string | null }>, winStart: number, winEnd: number): number {
    let total = 0;
    for (const row of shiftRows) {
      const start = parseMs(row.s);
      let end = parseMs(row.e);
      if (start === null || end === null) continue;
      if (end <= start) end += 24 * 60 * 60 * 1000;
      total += overlapMinutes(start, end, winStart, winEnd);
    }
    return total;
  }

  private shiftWindowMinutes(os: { status?: string | null; openedAt?: string | null; closedAt?: string | null; s: string | null; e: string | null }): { start: number | null; end: number | null } {
    const start = parseMs(os.openedAt ?? os.s);
    let end = parseMs(os.closedAt ?? os.e);
    if (start !== null && end !== null && end <= start) end += 24 * 60 * 60 * 1000;
    if (end === null && (os.status === 'OPEN' || os.status === 'HANDOVER_PENDING')) end = Date.now();
    return { start, end };
  }

  private breakdownByShift(from: string, to: string, winStart: number, winEnd: number, branchId?: string): OeeBreakdownRow[] {
    const shifts = this.ctx.db.query<any>(
      `SELECT os.id, os.shift_number AS shiftNumber, d.name AS definitionName,
              os.branch_id AS branchId, os.business_date AS businessDate,
              os.scheduled_start AS s, os.scheduled_end AS e,
              os.opened_at AS openedAt, os.closed_at AS closedAt, os.status
       FROM operation_shifts os
       JOIN attendance_shifts d ON d.id = os.definition_id
       WHERE os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'
         ${branchId ? 'AND os.branch_id = ?' : ''}
       ORDER BY os.scheduled_start`,
      branchId ? [from, to, branchId] : [from, to]
    );
    // Branch downtime events (all centers of the branch) reused per shift.
    const downRows = this.ctx.db.query<any>(
      `SELECT md.work_center_id AS workCenterId, md.minutes, md.started_at AS startedAt,
              md.ended_at AS endedAt, md.created_at AS createdAt, wc.branch_id AS branchId
       FROM manufacturing_downtime md JOIN work_centers wc ON wc.id = md.work_center_id
       WHERE ${branchId ? 'wc.branch_id = ?' : '1 = 1'}`,
      branchId ? [branchId] : []
    );

    return shifts.map((os) => {
      const sched = this.scheduledMinutesForShifts([os], winStart, winEnd);
      const win = this.shiftWindowMinutes(os);
      let downtime = 0;
      for (const d of downRows) {
        if (d.branchId !== os.branchId) continue;
        const start = parseMs(d.startedAt) ?? parseMs(d.createdAt);
        let end = parseMs(d.endedAt);
        if (end === null && start !== null) end = start + num(d.minutes) * 60000;
        downtime += overlapMinutes(start, end, win.start ?? winStart, win.end ?? winEnd);
      }
      const prod = this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(produced_qty),0) AS produced, COALESCE(SUM(good_qty),0) AS good,
                COALESCE(SUM(scrap_qty),0) AS scrap, COALESCE(SUM(target_qty),0) AS target,
                COALESCE(SUM(downtime_minutes),0) AS downtime
         FROM operation_shift_production WHERE operation_shift_id = ?`,
        [os.id]
      )[0];
      downtime += num(prod?.downtime);
      const cycle = this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(op.planned_minutes),0) AS plannedMin, COALESCE(SUM(o.quantity),0) AS qty
         FROM production_orders o
         JOIN production_order_operations op ON op.order_id = o.id
         WHERE o.operation_shift_id = ? AND o.status != 'CANCELLED' AND op.planned_minutes > 0`,
        [os.id]
      )[0];
      const qty = num(cycle?.qty);
      const idealCycle = qty > 0 ? num(cycle?.plannedMin) / qty : null;
      const factors = this.oeeFactors({
        plannedMinutes: sched, downtimeMinutes: downtime,
        produced: num(prod?.produced), good: num(prod?.good), scrap: num(prod?.scrap),
        targetQty: num(prod?.target), idealCycleMinutes: idealCycle,
      });
      return {
        key: os.id,
        label: `${os.definitionName}${os.shiftNumber ? ` · ${os.shiftNumber}` : ''} — ${os.businessDate}`,
        code: os.shiftNumber ?? null,
        branchId: os.branchId,
        plannedMinutes: round2(sched),
        downtimeMinutes: round2(Math.min(downtime, sched || downtime)),
        targetQty: round2(num(prod?.target)),
        producedQty: round2(num(prod?.produced)),
        goodQty: round2(num(prod?.good)),
        scrapQty: round2(num(prod?.scrap)),
        idealCycleMinutes: idealCycle === null ? null : round2(idealCycle),
        countSource: num(prod?.produced) > 0 || num(prod?.good) + num(prod?.scrap) > 0 ? 'SHIFT_PRODUCTION' as const : 'NONE' as const,
        ...factors,
      };
    });
  }

  private breakdownByLine(from: string, to: string, fromTs: string, toTs: string, winStart: number, winEnd: number, branchId?: string): OeeBreakdownRow[] {
    const scope = this.branchScopeClause(branchId);
    const lines = this.ctx.db.query<any>(
      `SELECT pl.id, pl.code, pl.name, pl.branch_id AS branchId
       FROM production_lines pl WHERE pl.is_active = 1
         ${branchId ? 'AND pl.branch_id = ?' : ''} ORDER BY pl.code`,
      branchId ? [branchId] : []
    );
    const centers = this.ctx.db.query<any>(
      `SELECT wc.id, wc.production_line_id AS lineId, wc.branch_id AS branchId
       FROM work_centers wc WHERE wc.is_active = 1 AND ${scope.clause}`,
      scope.params
    );
    const centersByLine = new Map<string, string[]>();
    for (const c of centers) {
      if (!c.lineId) continue;
      const list = centersByLine.get(c.lineId) || [];
      list.push(c.id);
      centersByLine.set(c.lineId, list);
    }
    const allCenters = centers.map((c) => c.id);

    // Scheduled minutes per branch (same for every line in that branch).
    const shiftRows = this.ctx.db.query<any>(
      `SELECT os.branch_id AS branchId, os.scheduled_start AS s, os.scheduled_end AS e
       FROM operation_shifts os
       WHERE os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'
         ${branchId ? 'AND os.branch_id = ?' : ''}`,
      branchId ? [from, to, branchId] : [from, to]
    );
    const shiftsByBranch = new Map<string, Array<{ s: string | null; e: string | null }>>();
    for (const row of shiftRows) {
      const list = shiftsByBranch.get(row.branchId) || [];
      list.push(row);
      shiftsByBranch.set(row.branchId, list);
    }

    const downRows = allCenters.length ? this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, minutes, started_at AS startedAt,
              ended_at AS endedAt, created_at AS createdAt
       FROM manufacturing_downtime WHERE work_center_id IN (${allCenters.map(() => '?').join(',')})`,
      allCenters
    ) : [];

    return lines.map((line) => {
      const ids = centersByLine.get(line.id) || [];
      const planned = this.scheduledMinutesForShifts(shiftsByBranch.get(line.branchId) || [], winStart, winEnd);
      let downtime = 0;
      for (const d of downRows) {
        if (!ids.includes(d.workCenterId)) continue;
        const start = parseMs(d.startedAt) ?? parseMs(d.createdAt);
        let end = parseMs(d.endedAt);
        if (end === null && start !== null) end = start + num(d.minutes) * 60000;
        downtime += overlapMinutes(start, end, winStart, winEnd);
      }
      const prod = ids.length ? this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(p.produced_qty),0) AS produced, COALESCE(SUM(p.good_qty),0) AS good,
                COALESCE(SUM(p.scrap_qty),0) AS scrap, COALESCE(SUM(p.target_qty),0) AS target,
                COALESCE(SUM(p.downtime_minutes),0) AS downtime
         FROM operation_shift_production p
         JOIN operation_shifts os ON os.id = p.operation_shift_id
         WHERE p.work_center_id IN (${ids.map(() => '?').join(',')})
           AND os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'`,
        [...ids, from, to]
      )[0] : null;
      downtime += num(prod?.downtime);
      const cycle = ids.length ? this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(op.planned_minutes),0) AS plannedMin, COALESCE(SUM(o.quantity),0) AS qty
         FROM production_order_operations op
         JOIN production_orders o ON o.id = op.order_id
         WHERE op.work_center_id IN (${ids.map(() => '?').join(',')})
           AND o.status != 'CANCELLED' AND op.planned_minutes > 0
           AND COALESCE(op.completed_at, op.started_at, op.created_at, o.created_at) BETWEEN ? AND ?`,
        [...ids, fromTs, toTs]
      )[0] : null;
      const qty = num(cycle?.qty);
      const idealCycle = qty > 0 ? num(cycle?.plannedMin) / qty : null;
      const factors = this.oeeFactors({
        plannedMinutes: planned, downtimeMinutes: downtime,
        produced: num(prod?.produced), good: num(prod?.good), scrap: num(prod?.scrap),
        targetQty: num(prod?.target), idealCycleMinutes: idealCycle,
      });
      return {
        key: line.id,
        label: `${line.name} (${line.code})`,
        code: line.code,
        branchId: line.branchId,
        plannedMinutes: round2(planned),
        downtimeMinutes: round2(Math.min(downtime, planned || downtime)),
        targetQty: round2(num(prod?.target)),
        producedQty: round2(num(prod?.produced)),
        goodQty: round2(num(prod?.good)),
        scrapQty: round2(num(prod?.scrap)),
        idealCycleMinutes: idealCycle === null ? null : round2(idealCycle),
        countSource: ids.length && num(prod?.produced) + num(prod?.good) + num(prod?.scrap) > 0 ? 'SHIFT_PRODUCTION' as const : 'NONE' as const,
        ...factors,
      };
    });
  }

  private breakdownByProduct(from: string, to: string, fromTs: string, toTs: string, winStart: number, winEnd: number, branchId?: string): OeeBreakdownRow[] {
    const scope = this.branchScopeClause(branchId);
    const products = this.ctx.db.query<any>(
      `SELECT p.product_id AS productId, pr.name AS productName, pr.sku AS productSku,
              GROUP_CONCAT(DISTINCT os.branch_id) AS branchIds
       FROM operation_shift_production p
       JOIN operation_shifts os ON os.id = p.operation_shift_id
       LEFT JOIN products pr ON pr.id = p.product_id
       JOIN work_centers wc ON wc.id = p.work_center_id
       WHERE os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'
         AND p.product_id IS NOT NULL AND ${scope.clause}
       GROUP BY p.product_id ORDER BY pr.name`,
      [from, to, ...scope.params]
    );
    const shiftRows = this.ctx.db.query<any>(
      `SELECT os.branch_id AS branchId, os.scheduled_start AS s, os.scheduled_end AS e
       FROM operation_shifts os
       WHERE os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'
         ${branchId ? 'AND os.branch_id = ?' : ''}`,
      branchId ? [from, to, branchId] : [from, to]
    );
    const shiftsByBranch = new Map<string, Array<{ s: string | null; e: string | null }>>();
    for (const row of shiftRows) {
      const list = shiftsByBranch.get(row.branchId) || [];
      list.push(row);
      shiftsByBranch.set(row.branchId, list);
    }
    const centers = this.ctx.db.query<any>(
      `SELECT wc.id, wc.branch_id AS branchId FROM work_centers wc WHERE ${scope.clause}`,
      scope.params
    );
    const centersByBranch = new Map<string, string[]>();
    for (const c of centers) {
      const list = centersByBranch.get(c.branchId) || [];
      list.push(c.id);
      centersByBranch.set(c.branchId, list);
    }
    const downRows = centers.length ? this.ctx.db.query<any>(
      `SELECT work_center_id AS workCenterId, minutes, started_at AS startedAt,
              ended_at AS endedAt, created_at AS createdAt
       FROM manufacturing_downtime WHERE work_center_id IN (${centers.map(() => '?').join(',')})`,
      centers.map((c) => c.id)
    ) : [];

    return products.map((product) => {
      const prod = this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(p.produced_qty),0) AS produced, COALESCE(SUM(p.good_qty),0) AS good,
                COALESCE(SUM(p.scrap_qty),0) AS scrap, COALESCE(SUM(p.target_qty),0) AS target,
                COALESCE(SUM(p.downtime_minutes),0) AS downtime
         FROM operation_shift_production p
         JOIN operation_shifts os ON os.id = p.operation_shift_id
         WHERE p.product_id = ? AND os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'`,
        [product.productId, from, to]
      )[0];
      const produced = num(prod?.produced);
      const branches = String(product.branchIds || '').split(',').filter(Boolean);
      // Planned time = scheduled minutes of the branches that produced this product.
      let planned = 0;
      for (const b of branches) planned += this.scheduledMinutesForShifts(shiftsByBranch.get(b) || [], winStart, winEnd);
      // Downtime attributed proportionally to the product's share of branch output.
      let downtime = num(prod?.downtime);
      for (const b of branches) {
        const branchCenters = centersByBranch.get(b) || [];
        const branchProd = this.ctx.db.query<any>(
          `SELECT COALESCE(SUM(p.produced_qty),0) AS produced
           FROM operation_shift_production p
           JOIN operation_shifts os ON os.id = p.operation_shift_id
           JOIN work_centers wc ON wc.id = p.work_center_id
           WHERE wc.branch_id = ? AND os.business_date BETWEEN ? AND ? AND os.status != 'CANCELLED'`,
          [b, from, to]
        )[0];
        const branchTotal = num(branchProd?.produced);
        const share = branchTotal > 0 ? produced / branchTotal : 0;
        for (const d of downRows) {
          if (!branchCenters.includes(d.workCenterId)) continue;
          const start = parseMs(d.startedAt) ?? parseMs(d.createdAt);
          let end = parseMs(d.endedAt);
          if (end === null && start !== null) end = start + num(d.minutes) * 60000;
          downtime += overlapMinutes(start, end, winStart, winEnd) * share;
        }
      }
      const cycle = this.ctx.db.query<any>(
        `SELECT COALESCE(SUM(op.planned_minutes),0) AS plannedMin, COALESCE(SUM(o.quantity),0) AS qty
         FROM production_orders o
         JOIN production_order_operations op ON op.order_id = o.id
         WHERE o.product_id = ? AND o.status != 'CANCELLED' AND op.planned_minutes > 0
           AND COALESCE(op.completed_at, op.started_at, op.created_at, o.created_at) BETWEEN ? AND ?`,
        [product.productId, fromTs, toTs]
      )[0];
      const qty = num(cycle?.qty);
      const idealCycle = qty > 0 ? num(cycle?.plannedMin) / qty : null;
      const factors = this.oeeFactors({
        plannedMinutes: planned, downtimeMinutes: downtime,
        produced, good: num(prod?.good), scrap: num(prod?.scrap),
        targetQty: num(prod?.target), idealCycleMinutes: idealCycle,
      });
      return {
        key: product.productId,
        label: product.productName || product.productId,
        code: product.productSku ?? null,
        branchId: branches[0] ?? null,
        plannedMinutes: round2(planned),
        downtimeMinutes: round2(Math.min(downtime, planned || downtime)),
        targetQty: round2(num(prod?.target)),
        producedQty: round2(produced),
        goodQty: round2(num(prod?.good)),
        scrapQty: round2(num(prod?.scrap)),
        idealCycleMinutes: idealCycle === null ? null : round2(idealCycle),
        countSource: 'SHIFT_PRODUCTION' as const,
        ...factors,
      };
    });
  }
}
