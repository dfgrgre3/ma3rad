import bcrypt from 'bcryptjs';
import { setAuditForwarder } from '../security/auditWriter';
import { AuditHostOps } from '../security/AuditHostOps';
import { SodViolationError } from '../security/SodEngine';
import { SOD_ERROR_PREFIX } from './lanErrors';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { authSession } from '../auth/session';
import type { LanClientConfig } from '../../../types/electron';

/**
 * LanClientService — renderer side of a shop Client device.
 *
 * Model: the Client keeps a local READ replica of the Host database so every
 * existing screen keeps its fast synchronous reads. Every WRITE that matters
 * (sales, returns, voids) is sent to the Host, which runs it under a serial
 * queue; afterwards the Client pulls a fresh snapshot. Host-side numbering and
 * stock checks are therefore the single source of truth.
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

let config: LanClientConfig = { role: 'standalone', hostUrl: '', deviceId: '', deviceCode: '', hostName: '', hostFingerprint: '', paired: false };
let state: LanSyncState = 'idle';
let lastSyncAt: string | null = null;
let lastError: string | null = null;
let connected = false;
let snapshot: LanClientSnapshot = { config, state, lastSyncAt, lastError, connected };
let syncing: Promise<void> | null = null;
let resyncQueued = false;
let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let unsubscribe: (() => void) | null = null;
const listeners = new Set<Listener>();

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
      const bytes = await api()?.snapshot?.();
      if (!bytes?.length) throw new Error('لم يُستلم أي بيانات من الجهاز الرئيسي.');
      DatabaseManager.getInstance().importDatabaseBytes(new Uint8Array(bytes), { preserveLocal: true });
      lastSyncAt = new Date().toISOString();
      lastError = null;
      state = 'idle';
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
      state = 'error';
    } finally {
      syncing = null;
      emit();
      if (resyncQueued) { resyncQueued = false; void syncFromHost(); }
    }
  })();
  return syncing;
}

export function startLanClientSync(): void {
  if (unsubscribe || !isLanClient()) return;
  unsubscribe = api()?.onEvent?.((event) => {
    if (event.type === 'connected') connected = true;
    if (event.type === 'disconnected') connected = false;
    emit();
    if (event.type === 'connected') {
      // Drain safe restaurant state changes queued while the Host was away.
      void import('./safeOfflineQueue').then((m) => m.flushSafeOfflineQueue()).catch(() => undefined);
    }
    if (event.type === 'changed' || event.type === 'connected') {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => { void syncFromHost(); }, 400);
    }
  }) ?? null;
}

export function stopLanClientSync(): void {
  unsubscribe?.();
  unsubscribe = null;
  if (debounceTimer) clearTimeout(debounceTimer);
  connected = false;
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
  return /ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ENOTFOUND|EAI_AGAIN/i.test(message);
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
