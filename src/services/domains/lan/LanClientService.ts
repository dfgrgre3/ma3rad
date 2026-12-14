import bcrypt from 'bcryptjs';
import { setAuditForwarder } from '../security/auditWriter';
import { AuditHostOps } from '../security/AuditHostOps';
import { SodViolationError } from '../security/SodEngine';
import { SOD_ERROR_PREFIX } from './lanErrors';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { STATEMENT_BYTES_MARKER } from './LanHostBridge';
import { authSession } from '../auth/session';
import type { LanClientConfig } from '../../../types/electron';

/**
 * LanClientService — renderer side of a shop Client device.
 *
 * Model: the Client keeps a local READ replica of the Host database so every
 * existing screen keeps its fast synchronous reads. Every WRITE that matters
 * (sales, returns, voids) is sent to the Host, which runs it under a serial
 * queue. Replica freshness is primarily STATEMENT replication: the Host
 * streams the SQL statements it applied (see LanHostBridge) and the client
 * replays them locally, so a change costs kilobytes instead of the whole
 * database file. Whole snapshots remain for joining, gap recovery, and a
 * periodic heal (~10 min) that also picks up statements deliberately never
 * replicated (credentials, binary params). Host-side numbering and stock
 * checks are therefore the single source of truth.
 */

export type LanSyncState = 'idle' | 'syncing' | 'error';

interface Listener { (): void }
interface LanClientSnapshot {
  config: LanClientConfig;
  state: LanSyncState;
  lastSyncAt: string | null;
  lastError: string | null;
  connected: boolean;
}

export interface HostStatementItem { seq: number; kind: 'run' | 'exec'; sql: string; params: unknown[] }
export interface HostStatementBatch { type: 'stmts'; from: number; to: number; items: HostStatementItem[] }

/** Full-snapshot heal interval while statement replication is flowing. */
const SNAPSHOT_HEAL_INTERVAL_MS = 10 * 60 * 1000;

let config: LanClientConfig = { role: 'standalone', hostUrl: '', deviceId: '', deviceCode: '', hostName: '', hostFingerprint: '', paired: false };
let state: LanSyncState = 'idle';
let lastSyncAt: string | null = null;
let lastSyncCompletedAtMs = 0;
let lastFullSyncAtMs = 0;
let lastError: string | null = null;
/** Highest Host statement seq known to be reflected in the local replica (-1 = unknown). */
let appliedStmtSeq = -1;
let maxStmtSeqSeen = -1;
let stmtQueue: HostStatementBatch[] = [];
let connected = false;
let snapshot: LanClientSnapshot = { config, state, lastSyncAt, lastError, connected };
let syncing: Promise<void> | null = null;
let resyncQueued = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
const listeners = new Set<Listener>();

export interface LanChangeEvent {
  type: string;
  entity?: string;
  op?: string;
  seq?: number;
  forceSnapshot?: boolean;
  [key: string]: unknown;
}

const lanChangeListeners = new Set<(event: LanChangeEvent) => void>();

/** Lightweight SSE change events (no replica sync implied) for live screens such as the KDS. */
export function subscribeLanChanged(fn: (event: LanChangeEvent) => void): () => void {
  lanChangeListeners.add(fn);
  return () => { lanChangeListeners.delete(fn); };
}

const api = () => window.ceramisys?.lanClient;

function applyGuard(): void {
  const client = isLanClient();
  DatabaseManager.setReplicaGuard(client);
  // Audit rows written on a replica would be wiped by the next snapshot: ship them to the Host instead.
  setAuditForwarder(client
    ? (entry) => {
      // Best effort and offline-safe (routeWrite queues it); never let auditing break the action.
      try { void routeCall('audit.append', new AuditHostOps(), 'append', [entry]).catch(() => undefined); } catch { /* ignore */ }
      return true;
    }
    : null);
}
function emit(): void {
  snapshot = { config, state, lastSyncAt, lastError, connected };
  applyGuard();
  listeners.forEach((l) => l());
}
export function subscribeLanClient(l: Listener): () => void { listeners.add(l); return () => listeners.delete(l); }

export function getLanClientSnapshot(): LanClientSnapshot { return snapshot; }

export function newOperationKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
}

export function isLanClient(): boolean {
  return config.role === 'client' && config.paired;
}

export async function refreshLanConfig(): Promise<LanClientConfig> {
  const next = await api()?.getConfig?.();
  if (next) config = next;
  emit();
  return config;
}

export async function pairWithHost(hostUrl: string, code: string, name: string): Promise<LanClientConfig> {
  const result = await api()?.pair?.({ hostUrl, code, name });
  if (!result) throw new Error('الاقتران غير متاح في هذا الإصدار.');
  config = result;
  emit();
  startLanClientSync();
  await syncFromHost();
  return config;
}

export async function unpairFromHost(): Promise<void> {
  await endLanSession();
  stopLanClientSync();
  const result = await api()?.unpair?.();
  if (result) config = result;
  emit();
}

/** Replaces the local replica with the Host's current database. */
export function syncFromHost(): Promise<void> {
  if (!isLanClient()) return Promise.resolve();
  if (syncing) { resyncQueued = true; return syncing; }
  state = 'syncing'; emit();
  syncing = (async () => {
    try {
      if (pendingOfflineCount() > 0) await flushOutbox();
      // Importing a snapshot would erase sales that are still only local.
      if (pendingOfflineCount() > 0) throw new Error('توجد فواتير غير متصلة لم تُرسل بعد — لن تُستبدل البيانات المحلية قبل إرسالها.');
      const snapRes = await api()?.snapshot?.() as { bytes?: Uint8Array; seq?: unknown } | Uint8Array | undefined;
      const bytes = (snapRes && !ArrayBuffer.isView(snapRes) ? snapRes.bytes : snapRes) as Uint8Array | undefined;
      const snapSeq = snapRes && !ArrayBuffer.isView(snapRes) && typeof snapRes.seq === 'number' ? snapRes.seq : null;
      if (!bytes?.length) throw new Error('لم يُستلم أي بيانات من الجهاز الرئيسي.');
      DatabaseManager.getInstance().importDatabaseBytes(new Uint8Array(bytes), { preserveLocal: true });
      // The snapshot includes every statement up to snapSeq: replication
      // resumes from there, and queued batches drain against it.
      appliedStmtSeq = snapSeq ?? -1;
      if (snapSeq != null) maxStmtSeqSeen = Math.max(maxStmtSeqSeen, snapSeq);
      lastSyncAt = new Date().toISOString();
      lastSyncCompletedAtMs = Date.now();
      lastFullSyncAtMs = lastSyncCompletedAtMs;
      lastError = null;
      state = 'idle';
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      state = 'error';
    } finally {
      syncing = null;
      emit();
      drainStmtQueue();
      if (resyncQueued) { resyncQueued = false; void syncFromHost(); }
    }
  })();
  return syncing;
}

function isHealDue(): boolean {
  return lastFullSyncAtMs > 0 && Date.now() - lastFullSyncAtMs > SNAPSHOT_HEAL_INTERVAL_MS;
}

/** Schedules a throttled snapshot pull (join/gap/heal path — see syncFromHost). */
function scheduleSnapshotSync(recheckCoverage = false): void {
  if (debounceTimer) clearTimeout(debounceTimer);
  // A snapshot pull moves the WHOLE database over Wi-Fi. During peak hours
  // (QR orders + several cashiers) change events arrive in bursts; pulling
  // on every 400 ms quiet window re-downloads the database many times per
  // minute. Keep at least ~2 s between SSE-triggered pulls and let one
  // trailing pull cover the burst. Writes made from THIS device still sync
  // immediately via routeWrite -> syncFromHost(), bypassing this throttle.
  const sinceSyncMs = Date.now() - lastSyncCompletedAtMs;
  const delayMs = lastSyncCompletedAtMs > 0 && sinceSyncMs < 2000
    ? Math.max(400, 2000 - sinceSyncMs)
    : 400;
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    // A plain 'changed' event can outrun its statement batch (relay flush is
    // batched): if replication caught up during the debounce and no heal is
    // due, pulling now would only re-download data the replica already has.
    // A real gap (applied behind max seen) or a due heal still pulls, so the
    // replica keeps converging on every screen — KDS included.
    if (recheckCoverage && appliedStmtSeq >= maxStmtSeqSeen && !isHealDue()) return;
    void syncFromHost();
  }, delayMs);
}

/**
 * Replays one Host statement batch on the local replica. Returns false on a
 * sequence gap or an apply error — the caller must fall back to a snapshot.
 * Batches already covered by a snapshot are skipped. Application goes
 * through the raw database facade (bypassing the replica write guard by
 * design, like a snapshot import) in one synchronous pass, so UI reads
 * never observe a half-applied batch.
 */
function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

/** Reverses the Host relay's param encoding (base64 markers → Uint8Array). */
function reviveStatementParam(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(reviveStatementParam);
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const marker = record[STATEMENT_BYTES_MARKER];
    if (typeof marker === 'string' && Object.keys(record).length === 1) return base64ToBytes(marker);
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(record)) out[k] = reviveStatementParam(v);
    return out;
  }
  return value;
}

export function applyHostStatementBatch(batch: HostStatementBatch): boolean {
  if (!batch || typeof batch.from !== 'number' || typeof batch.to !== 'number' || !Array.isArray(batch.items)) return false;
  maxStmtSeqSeen = Math.max(maxStmtSeqSeen, batch.to);
  if (batch.to <= appliedStmtSeq) return true;
  if (appliedStmtSeq < 0 ? batch.from !== 1 : batch.from > appliedStmtSeq + 1) return false;
  const db = DatabaseManager.getInstance().getDatabase() as unknown as {
    run: (sql: string, params: unknown[]) => void;
    exec: (sql: string, params: unknown[]) => unknown;
  };
  try {
    for (const item of batch.items) {
      if (item.seq <= appliedStmtSeq) continue;
      const params = (item.params ?? []).map(reviveStatementParam);
      if (item.kind === 'exec') db.exec(item.sql, params);
      else db.run(item.sql, params);
    }
  } catch {
    try { db.exec('ROLLBACK', []); } catch { /* no transaction was open */ }
    return false;
  }
  appliedStmtSeq = batch.to;
  lastSyncAt = new Date().toISOString();
  lastSyncCompletedAtMs = Date.now();
  lastError = null;
  if (state !== 'syncing') state = 'idle';
  emit();
  // Host-local writes broadcast only statement batches (no 'changed' event):
  // live screens (KDS) refresh off applied batches too, not just LAN-op changes.
  lanChangeListeners.forEach((fn) => { try { fn({ type: 'stmts' }); } catch { /* ignore listener errors */ } });
  return true;
}

function drainStmtQueue(): void {
  while (stmtQueue.length > 0) {
    const batch = stmtQueue.shift()!;
    if (batch.to <= appliedStmtSeq) continue;
    if (!applyHostStatementBatch(batch)) { scheduleSnapshotSync(); break; }
  }
}

function handleStmtBatch(batch: HostStatementBatch): void {
  if (typeof batch?.to === 'number') maxStmtSeqSeen = Math.max(maxStmtSeqSeen, batch.to);
  if (syncing) { stmtQueue.push(batch); return; }
  if (!applyHostStatementBatch(batch)) scheduleSnapshotSync();
}

export function startLanClientSync(): void {
  if (unsubscribe || !isLanClient()) return;
  unsubscribe = api()?.onEvent?.((event) => {
    if (event.type === 'stmts') {
      handleStmtBatch(event as unknown as HostStatementBatch);
      return;
    }
    if (event.type === 'connected') connected = true;
    if (event.type === 'disconnected') connected = false;
    emit();
    if (event.type === 'connected') {
      // Drain safe restaurant state changes queued while the Host was away.
      void import('./safeOfflineQueue').then((m) => m.flushSafeOfflineQueue()).catch(() => undefined);
    }
    if (event.type === 'changed' || event.type === 'connected') {
      // Lightweight subscribers (KDS) refresh from JSON reads off this event,
      // without waiting for the replica (statement replay or snapshot) to land.
      // Snapshot pulls are never suppressed per-screen: they are skipped only
      // when statement replication already covered the change (rechecked at
      // pull time in scheduleSnapshotSync), and always happen on (re)connect,
      // forced resync, statement gaps and the periodic heal — so the local
      // replica converges exactly as it does on cashier screens.
      lanChangeListeners.forEach((fn) => { try { fn(event as LanChangeEvent); } catch { /* ignore listener errors */ } });
      const seq = typeof event.seq === 'number' ? event.seq : null;
      if (seq != null) maxStmtSeqSeen = Math.max(maxStmtSeqSeen, seq);
      const covered = event.forceSnapshot !== true && seq != null && appliedStmtSeq >= seq;
      if (covered && !isHealDue() && event.type === 'changed') return;
      scheduleSnapshotSync(event.type === 'changed' && seq != null && event.forceSnapshot !== true);
    }
  }) ?? null;
}

export function stopLanClientSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  if (debounceTimer) clearTimeout(debounceTimer);
  connected = false;
  appliedStmtSeq = -1;
  maxStmtSeqSeen = -1;
  stmtQueue = [];
}

let sessionToken: string | null = null;
let sessionUserId: string | null = null;

/** Cashier login verified by the HOST (not by the local replica). */
export async function establishLanSession(username: string, password: string, twoFactorCode?: string): Promise<void> {
  try {
    const result = await api()?.call?.('lan.login', { username, password, twoFactorCode }) as { token: string; user: { id: string } } | undefined;
    if (!result?.token) throw new Error('رفض الجهاز الرئيسي تسجيل الدخول.');
    sessionToken = result.token;
    sessionUserId = result.user?.id ?? null;
    // The replica carries no credentials. Pull fresh data, then derive a local
    // hash from the password the Host just verified so the existing local
    // login can open the session (a snapshot refresh wipes it again).
    await syncFromHost();
    DatabaseManager.getInstance().run('UPDATE users SET password_hash = ? WHERE username = ?', [bcrypt.hashSync(password, 4), username]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message.includes('TWO_FACTOR_REQUIRED')) {
      throw Object.assign(new Error('أدخل رمز التحقق الثنائي.'), { code: 'TWO_FACTOR_REQUIRED' });
    }
    // Electron prefixes IPC errors; keep only the human message.
    throw new Error(message.replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
  }
}

export async function endLanSession(): Promise<void> {
  const token = sessionToken;
  sessionToken = null;
  sessionUserId = null;
  if (token && isLanClient()) {
    try { await api()?.call?.('lan.logout', { sessionToken: token }); } catch { /* host unreachable: session just expires */ }
  }
}

/** Round-trip check against the Host (TLS pin + signature + renderer). */
export async function testHostConnection(): Promise<{ ok: boolean; ms: number; message: string }> {
  const started = Date.now();
  try {
    await api()?.call?.('ping', {});
    const ms = Date.now() - started;
    return { ok: true, ms, message: `الاتصال سليم (${ms} مللي ثانية).` };
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    const message = raw.replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    let hint = '';
    if (/ECONNREFUSED|ETIMEDOUT|EHOSTUNREACH|مهلة/.test(message)) {
      hint = ' — تأكد أن الجهاز الرئيسي يعمل، وأن العنوان صحيح، وأن المنفذ 47900 مفتوح في جدار الحماية.';
    } else if (/certificate|self.signed|CERT_|بأمان/.test(message)) {
      hint = ' — شهادة الجهاز الرئيسي تغيّرت أو الجهاز ليس هو الأصلي؛ فك الاقتران وأعده إن كنت تثق بالجهاز.';
    } else if (/غير مسجّل|توقيع|وقت الجهاز/.test(message)) {
      hint = ' — تحقق من أن ساعة الجهازين مضبوطة (الفارق المسموح دقيقة واحدة) وأن الجهاز لم يُوقَف من الرئيسي.';
    }
    return { ok: false, ms: Date.now() - started, message: message + hint };
  }
}

export function hasLanSession(): boolean { return sessionToken !== null; }

/** Runs a command on the Host as the logged-in cashier; idempotent per key. */
export async function remoteCall<T>(op: string, args: unknown, idempotencyKey?: string): Promise<T> {
  const current = authSession.requireAuth();
  if (sessionToken && sessionUserId && current.id !== sessionUserId) {
    throw new Error('جلسة الجهاز الرئيسي لا تطابق المستخدم الحالي — سجّل الدخول مجدداً.');
  }
  if (!sessionToken) throw new Error('انتهت الجلسة على الجهاز الرئيسي — سجّل الدخول مجدداً.');
  const key = idempotencyKey || (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
  try {
    return await api()?.call?.(op, { sessionToken, idempotencyKey: key, args }) as T;
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error))
      .replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    if (message.includes('انتهت الجلسة')) { sessionToken = null; sessionUserId = null; }
    const sodAt = message.indexOf(SOD_ERROR_PREFIX);
    if (sodAt >= 0) {
      try {
        const info = JSON.parse(message.slice(sodAt + SOD_ERROR_PREFIX.length));
        throw new SodViolationError(info.message, info.ruleCode, info.ruleName, !!info.overridable);
      } catch (parseError) {
        if (parseError instanceof SodViolationError) throw parseError;
      }
    }
    throw new Error(message);
  }
}

/** Lightweight read from the Host (no idempotency key): a few KB of JSON for live screens (KDS, floor). */
export async function remoteQuery<T>(op: string, args: unknown = {}): Promise<T> {
  const current = authSession.requireAuth();
  if (sessionToken && sessionUserId && current.id !== sessionUserId) {
    throw new Error('جلسة الجهاز الرئيسي لا تطابق المستخدم الحالي — سجّل الدخول مجدداً.');
  }
  if (!sessionToken) throw new Error('انتهت الجلسة على الجهاز الرئيسي — سجّل الدخول مجدداً.');
  try {
    return (await api()?.call?.(op, { sessionToken, args })) as T;
  } catch (error) {
    const message = (error instanceof Error ? error.message : String(error))
      .replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    if (message.includes('انتهت الجلسة')) { sessionToken = null; sessionUserId = null; }
    throw new Error(message);
  }
}

/* ------------------------------ offline mode ------------------------------ */

/**
 * Offline invoicing is DISABLED. When the Host is unreachable, every write —
 * including sales — is refused in routeWrite (the execution layer), so nothing
 * is ever recorded on a Client without the Host's authoritative stock check.
 *
 * The outbox below exists only to drain invoices queued by older versions:
 * flushOutbox() replays them (keeping their numbers) once the Host is back, and
 * conflicts stay for manager review. Nothing enqueues new items.
 */
const OUTBOX_KEY = 'ceramisys_lan_outbox';

export interface OutboxItem {
  key: string;
  op: string;
  dto: Record<string, unknown>;
  offlineNumber: string;
  localInvoiceId: string;
  createdAt: string;
  status: 'PENDING' | 'CONFLICT';
  message?: string;
}

/**
 * Fail closed: an unreadable or corrupt queue must NEVER look like an empty one,
 * because an "empty" queue lets syncFromHost() replace the local database and
 * silently destroy unsent invoices. A missing key is the only genuine "empty".
 */
function readOutbox(): OutboxItem[] {
  let raw: string | null;
  try {
    raw = globalThis.localStorage?.getItem(OUTBOX_KEY) ?? null;
  } catch (error) {
    throw new Error(`تعذر قراءة قائمة الفواتير غير المرسلة (${error instanceof Error ? error.message : String(error)}) — لن تُستبدل البيانات المحلية.`);
  }
  if (raw === null || raw === '') return [];
  let parsed: unknown;
  try { parsed = JSON.parse(raw); } catch {
    throw new Error('قائمة الفواتير غير المرسلة تالفة — لن تُستبدل البيانات المحلية؛ راجع الدعم الفني.');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('قائمة الفواتير غير المرسلة بصيغة غير صالحة — لن تُستبدل البيانات المحلية.');
  }
  return parsed as OutboxItem[];
}
/** Throws when the queue cannot be persisted, so callers never assume it was saved. */
function writeOutbox(items: OutboxItem[]): void {
  try {
    const storage = globalThis.localStorage;
    if (!storage) throw new Error('التخزين المحلي غير متاح');
    storage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch (error) {
    throw new Error(`تعذر حفظ قائمة الفواتير غير المرسلة: ${error instanceof Error ? error.message : String(error)}`);
  }
  emit();
}

/** For the UI only: an unreadable queue shows as empty here but still blocks sync (see readOutbox). */
export function getOutbox(): OutboxItem[] { try { return readOutbox(); } catch { return []; } }
export function pendingOfflineCount(): number { return readOutbox().filter((i) => i.status === 'PENDING').length; }

/** True only for failures that prove the request never reached the Host. */
export function isHostUnreachable(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /ECONNREFUSED|ECONNRESET|ETIMEDOUT|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN|failed to fetch|networkerror|network error|socket hang up|timeout|الجهاز الرئيسي غير متصل/i.test(message);
}

let flushing: Promise<void> | null = null;

/** Replays queued offline sales to the Host, oldest first. */
export function flushOutbox(): Promise<void> {
  if (flushing) return flushing;
  flushing = (async () => {
    const queue = readOutbox();
    for (const item of queue) {
      if (item.status !== 'PENDING') continue;
      try {
        await remoteCall(item.op, { ...item.dto, offlineNumber: item.offlineNumber }, item.key);
        writeOutbox(readOutbox().filter((i) => i.key !== item.key));
      } catch (error) {
        if (isHostUnreachable(error)) break; // still offline: keep everything, retry later
        const message = (error instanceof Error ? error.message : String(error));
        if (/انتهت الجلسة|لا تطابق المستخدم/.test(message)) break; // needs login, keep pending
        // Business rejection (e.g. stock no longer available): keep for manager review.
        writeOutbox(readOutbox().map((i) => (i.key === item.key ? { ...i, status: 'CONFLICT' as const, message } : i)));
      }
    }
  })().finally(() => { flushing = null; });
  return flushing;
}

export function dismissOutboxConflict(key: string): void {
  writeOutbox(readOutbox().filter((i) => i.key !== key));
}

/**
 * Routes a write: standalone/host devices run `local` directly; a Client sends
 * it to the Host and then waits for the replica to catch up so follow-up reads
 * (printing, receipts) can see the new document.
 */
export async function routeWrite<T>(
  op: string, args: unknown, local: () => T, idempotencyKey?: string,
): Promise<T> {
  if (!isLanClient()) return local();
  const key = idempotencyKey || newOperationKey();
  try {
    // Never jump the queue: unsent offline sales must reach the Host first so
    // their numbers and stock effects are applied in order.
    if (pendingOfflineCount() > 0) await flushOutbox();
    const result = await remoteCall<T>(op, args, key);
    await syncFromHost();
    return result;
  } catch (error) {
    if (!isHostUnreachable(error)) throw error;
    connected = false;
    throw new Error('الجهاز الرئيسي غير متصل — إصدار الفواتير وكل العمليات متوقفة مؤقتاً حتى يعود الاتصال.');
  }
}

/**
 * Typed shortcut for "call this service method on the Host when I am a Client".
 * The idempotency key defaults to op + exact arguments, so a retry of the same
 * request replays the Host's first result instead of repeating the write.
 */
export function routeCall<S extends object, M extends keyof S & string>(
  op: string,
  service: S,
  method: M,
  args: S[M] extends (...a: any[]) => any ? Parameters<S[M]> : never,
  idempotencyKey?: string,
): Promise<S[M] extends (...a: any[]) => infer R ? R : never> {
  // Identical arguments keep ONE key until the call succeeds: a retry after a
  // lost reply replays the Host's first result, while a genuine second identical
  // action (e.g. two equal payments in a row) gets a fresh key afterwards.
  const signature = `${op}:${JSON.stringify(args)}`;
  const key = idempotencyKey ?? (attemptKeys.get(signature) ?? newOperationKey());
  if (!idempotencyKey) attemptKeys.set(signature, key);
  const result = routeWrite(
    op,
    { args },
    () => (service[method] as unknown as (...a: unknown[]) => never)(...(args as unknown[])),
    key,
  ) as Promise<S[M] extends (...a: any[]) => infer R ? R : never>;
  return result.then((value) => { attemptKeys.delete(signature); return value; });
}

const attemptKeys = new Map<string, string>();

export async function initLanClient(): Promise<void> {
  await refreshLanConfig();
  if (config.role === 'host') {
    await window.ceramisys?.lanHost?.configure?.({ enabled: true });
    DatabaseManager.setDeviceCode('');
  } else if (isLanClient()) {
    DatabaseManager.setDeviceCode(config.deviceCode);
    startLanClientSync();
    void syncFromHost();
  }
}
