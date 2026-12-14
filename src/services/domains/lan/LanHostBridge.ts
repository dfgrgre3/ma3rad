/**
 * LanHostBridge — renderer side of the shop Host (electron/lanHostServer.js).
 *
 * The Electron main process authenticates a paired client, serialises its
 * command and forwards it here as `lan-host:request`. We dispatch it to a
 * registered operation that runs the existing domain service against the
 * Host's live database, then reply with `lan-host:response`.
 *
 * Operations are registered by name (see registerLanOperation). Only
 * explicitly registered operations are reachable from the network.
 */

import {
  addMutationStatementListener,
  getHostStatementSeq,
  type HostStatement,
} from '../../../database/repositories/databaseManager/mutationSync';

export interface LanCallContext {
  device: { id: string; name: string; deviceCode: string };
}

export type LanOperation = (payload: unknown, context: LanCallContext) => unknown | Promise<unknown>;

const operations = new Map<string, LanOperation>();
let started = false;

export function registerLanOperation(name: string, handler: LanOperation): void {
  operations.set(name, handler);
}

export function listLanOperations(): string[] {
  return [...operations.keys()].sort();
}

/** Tells every connected client that data changed so they can refresh. The
 *  statement sequence lets clients tell "already applied via replication"
 *  from "must pull a snapshot" (see LanClientService). */
export function notifyLanClients(event: Record<string, unknown>): void {
  window.ceramisys?.lanHost?.broadcast?.({ ...event, seq: getHostStatementSeq() });
}

/* ------------------------- statement replication ------------------------- */

/**
 * Statements that must never leave the Host: credential tables, gateway
 * secrets, and our own idempotency bookkeeping. Skipping one creates a
 * replica gap for that table only, healed by the next full snapshot —
 * leaking a password hash to every paired device would be far worse.
 */
const SENSITIVE_TABLE_RE = /(user_2fa|integration_secrets|platform_api_keys|payment_gateways|lan_idempotency)/i;
const USER_SECRET_COLUMN_RE = /\b(password_hash|pin_code|pin_ciphertext|security_key_hash)\b/i;

export function isSensitiveStatement(sql: string): boolean {
  if (!sql) return false;
  if (SENSITIVE_TABLE_RE.test(sql)) return true;
  // Profile writes to `users` replicate fine; credential columns never do.
  if (USER_SECRET_COLUMN_RE.test(sql) && /\busers\b/i.test(sql)) return true;
  return false;
}

/** Marker key for binary params encoded as base64 for the JSON SSE trip. */
export const STATEMENT_BYTES_MARKER = '__ceramisys_bytes_b64__';

function encodeBytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function encodeStatementValue(value: unknown): { ok: true; value: unknown } | { ok: false } {
  if (value === null || value === undefined) return { ok: true, value: null };
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return { ok: true, value };
  if (value instanceof Uint8Array) return { ok: true, value: { [STATEMENT_BYTES_MARKER]: encodeBytesToBase64(value) } };
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      const encoded = encodeStatementValue(item);
      if (!encoded.ok) return { ok: false };
      out.push(encoded.value);
    }
    return { ok: true, value: out };
  }
  if (typeof value === 'object') {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return { ok: false };
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const encoded = encodeStatementValue(v);
      if (!encoded.ok) return { ok: false };
      out[k] = encoded.value;
    }
    return { ok: true, value: out };
  }
  return { ok: false };
}

/**
 * Encodes statement params for JSON transport (Uint8Array → base64 marker).
 * Returns null when any param cannot survive the trip (class instances,
 * Dates, functions…) — those statements are skipped and healed by snapshot.
 */
export function encodeStatementParams(params: unknown[]): unknown[] | null {
  const out: unknown[] = [];
  for (const param of params ?? []) {
    const encoded = encodeStatementValue(param);
    if (!encoded.ok) return null;
    out.push(encoded.value);
  }
  return out;
}

interface RelayBatch {
  type: 'stmts';
  from: number;
  to: number;
  items: Array<{ seq: number; kind: 'run' | 'exec'; sql: string; params: unknown[] }>;
  [key: string]: unknown;
}

let relayBuffer: HostStatement[] = [];
let relayFrom = 0;
let relayTo = 0;
let relayTxDepth = 0;
let relayTimer: ReturnType<typeof setTimeout> | null = null;
let relayInstalled = false;

function broadcastRelay(payload: RelayBatch): void {
  try { window.ceramisys?.lanHost?.broadcast?.(payload); } catch { /* host api gone */ }
}

function flushRelayBuffer(): void {
  if (relayTimer) { clearTimeout(relayTimer); relayTimer = null; }
  if (relayTo === 0) return;
  const batch: RelayBatch = {
    type: 'stmts',
    from: relayFrom,
    to: relayTo,
    items: relayBuffer.map((s) => ({ seq: s.seq, kind: s.kind as 'run' | 'exec', sql: s.sql, params: s.params })),
  };
  relayBuffer = [];
  relayFrom = 0;
  relayTo = 0;
  broadcastRelay(batch);
}

function armRelayFlush(): void {
  if (relayTimer) return;
  relayTimer = setTimeout(() => {
    relayTimer = null;
    // Never split a Host transaction across batches when we can avoid it:
    // wait for COMMIT/ROLLBACK, which flushes immediately below.
    if (relayTxDepth > 0 && relayBuffer.length > 0) { armRelayFlush(); return; }
    flushRelayBuffer();
  }, 250);
}

function trackTxDepth(sql: string): void {
  const head = sql.trim().toUpperCase();
  if (head.startsWith('BEGIN') || head.startsWith('SAVEPOINT')) relayTxDepth += 1;
  else if (head.startsWith('COMMIT') || head === 'ROLLBACK' || head.startsWith('ROLLBACK;') || head.startsWith('RELEASE')) {
    relayTxDepth = Math.max(0, relayTxDepth - 1);
  }
}

/**
 * Mirrors every applied statement to connected clients (batched, ~250 ms):
 * replicas replay them locally instead of re-downloading the whole database
 * after every change. Snapshot pulls remain as the resync/heal path.
 */
export function installStatementRelay(): void {
  if (relayInstalled) return;
  relayInstalled = true;
  addMutationStatementListener((stmt) => {
    if (stmt.kind === 'reset') {
      // Whole database replaced (import/restore): statements cannot express
      // this — force clients onto the snapshot path.
      relayTxDepth = 0;
      flushRelayBuffer();
      notifyLanClients({ type: 'changed', forceSnapshot: true });
      return;
    }
    trackTxDepth(stmt.sql);
    if (relayTo === 0) relayFrom = stmt.seq;
    relayTo = stmt.seq;
    const encodedParams = encodeStatementParams(stmt.params);
    const relayable = encodedParams !== null
      && !isSensitiveStatement(stmt.sql)
      && !/^\s*VACUUM\b/i.test(stmt.sql);
    if (relayable) relayBuffer.push({ ...stmt, params: encodedParams });
    if (relayBuffer.length >= 500) {
      flushRelayBuffer();
    } else {
      armRelayFlush();
      if (relayTxDepth === 0 && /^\s*(COMMIT|ROLLBACK)\b/i.test(stmt.sql)) flushRelayBuffer();
    }
  });
}

// Built-in diagnostics operation.
registerLanOperation('ping', (_payload, ctx) => ({
  pong: true,
  deviceCode: ctx.device.deviceCode,
  serverTime: new Date().toISOString(),
}));

export function initLanHostBridge(): void {
  if (started || typeof window === 'undefined') return;
  const api = window.ceramisys?.lanHost;
  if (!api?.onRequest || !api?.respond) return;
  started = true;
  installStatementRelay();
  const respond = api.respond;
  void import('./lanOperations').then((m) => m.registerSalesLanOperations());

  api.onRequest(async (req) => {
    try {
      const handler = operations.get(req.op);
      if (!handler) throw new Error('عملية غير معروفة على الجهاز الرئيسي.');
      const data = await handler(req.payload, { device: req.device });
      respond({ id: req.id, ok: true, data });
    } catch (error) {
      respond({
        id: req?.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

/** Runs a registered operation directly (used by tests and in-process callers). */
export async function invokeLanOperation(name: string, payload: unknown, context: LanCallContext): Promise<unknown> {
  const handler = operations.get(name);
  if (!handler) throw new Error('عملية غير معروفة على الجهاز الرئيسي.');
  return handler(payload, context);
}
