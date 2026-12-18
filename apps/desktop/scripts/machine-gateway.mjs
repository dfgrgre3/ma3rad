#!/usr/bin/env node
/**
 * CeramiSys Machine Telemetry Gateway
 * ====================================
 *
 * Zero-dependency Node.js edge gateway for factory LAN. PLC/SCADA/IoT devices
 * (or any HTTP client) push machine events here; the CeramiSys desktop app
 * polls GET /telemetry/pending and ingests them into the live monitor.
 *
 * Security baseline (P0):
 *  - A strong access token is MANDATORY (no default token). Provide it with
 *    MACHINE_GATEWAY_TOKEN, --token, or MACHINE_GATEWAY_TOKEN_FILE. Minimum
 *    16 characters; the legacy default "ceramisys-gateway" is rejected.
 *  - Bearer tokens are compared in constant time (hash + timingSafeEqual).
 *  - TLS is supported via --cert/--key (or MACHINE_GATEWAY_TLS_CERT/KEY);
 *    mutual TLS is enabled when --ca (MACHINE_GATEWAY_TLS_CA) is also given.
 *  - The server binds to 127.0.0.1 by default. Binding any other host
 *    REQUIRES TLS and an explicit --allow source allowlist (the process refuses
 *    to start otherwise).
 *  - Source allowlist: --allow 192.168.1.0/24,192.168.1.20
 *    (or MACHINE_GATEWAY_ALLOW). Requests from other addresses get 403.
 *  - Optional per-device identities: --clients clients.json (or
 *    MACHINE_GATEWAY_CLIENTS_FILE) with [{ id, name, token }]. Each device or
 *    gateway presents its own bearer token; events are attributed to its id and
 *    a single device can be revoked by editing the file.
 *  - Events are appended durably (write + fsync) BEFORE the HTTP 200 ack. A
 *    failed write returns 503 and the device retries; the consumer acks its
 *    cursor via POST /telemetry/ack so the store can compact safely.
 *  - OT connectors run inside the gateway from a local JSON config:
 *    --connector-config ./connectors.json (or MACHINE_GATEWAY_CONNECTORS).
 *    Built-in: modbus-tcp (holding registers). OPC UA / S7 / EtherNet-IP
 *    adapters plug in through --connector-module (see machine-connectors.mjs).
 *
 * Example (LAN, TLS, restricted sources):
 *   MACHINE_GATEWAY_TOKEN=<unique-secret-at-least-16-chars> \
 *     node scripts/machine-gateway.mjs --port 8800 --host 0.0.0.0 \
 *     --cert gw.crt --key gw.key --allow 192.168.1.0/24
 *
 * Endpoints (all except /health require `Authorization: Bearer <token>`):
 *   GET  /health                     → { ok, events, ackCursor, oldestSeq, newestSeq, tls, mtls }
 *   POST /telemetry                  → single event object or { events: [...] }
 *   GET  /telemetry/pending?after=N&limit=M → { events: [...], nextCursor: N, backlog }
 *   POST /telemetry/ack { after: N }  → persist the consumer cursor and compact the store
 *   GET  /metrics                    → counters (accepted, duplicates, persistErrors, …)
 *
 * Event shape (all fields optional except nothing — unknown fields are kept
 * in `payload`):
 *   {
 *     "controllerRef": "PRESS-01",        // matches work_centers.controller_ref
 *     "workCenterId": "wc_...",           // or explicit work center id
 *     "source": "plc-line-a",             // gateway/device label
 *     "externalId": "evt-123",            // optional dedupe id
 *     "eventType": "STATUS",              // STATUS|PRODUCTION|DOWNTIME|HEARTBEAT|ALARM
 *     "status": "RUNNING",                // RUNNING|IDLE|STOPPED|BREAKDOWN|MAINTENANCE|OFFLINE
 *     "orderRef": "MO-000125",            // order number or id
 *     "productId": "...",
 *     "targetQty": 1000, "producedQty": 725, "goodQty": 710, "scrapQty": 15,
 *     "producedDelta": 5, "goodDelta": 5, "scrapDelta": 0,   // OR cumulative counters above
 *     "downtimeMinutes": 22, "downtimeReason": "صيانة دورية",
 *     "occurredAt": "2026-12-02T10:30:00Z",
 *     "payload": { ...anything... }
 *   }
 *
 * The app stores `machine_gateway.url` = https://<this-pc>:8800 (https is
 * required for non-loopback hosts) and the same token, then polls
 * automatically every N seconds (configurable in the UI).
 */

import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { createConnectors } from './machine-connectors.mjs';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

function fail(message) {
  console.error(`[machine-gateway] FATAL: ${message}`);
  process.exit(1);
}

const PORT = Number(argValue('port', process.env.MACHINE_GATEWAY_PORT || 8800));
if (!Number.isInteger(PORT) || PORT < 0 || PORT > 65535) fail('invalid port (expected 0-65535)');

const HOST = argValue('host', process.env.MACHINE_GATEWAY_HOST || '127.0.0.1');
const DATA_FILE = path.resolve(argValue('data', process.env.MACHINE_GATEWAY_DATA || './machine-gateway-events.jsonl'));
const MAX_BODY = 2 * 1024 * 1024;
const MAX_BATCH = 1000;
const MAX_EVENTS_IN_MEMORY = 50000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;

// ── Access token (mandatory, strong) ────────────────────────────────────────

const TOKEN_MIN_LENGTH = 16;
const LEGACY_DEFAULT_TOKEN = 'ceramisys-gateway';

function readSecretFile(file, label) {
  try {
    const value = fs.readFileSync(file, 'utf8').trim();
    if (!value) fail(`${label} file is empty: ${file}`);
    return value;
  } catch (error) {
    if (error && error.code === 'ENOENT') fail(`${label} file not found: ${file}`);
    fail(`cannot read ${label} file: ${error instanceof Error ? error.message : String(error)}`);
  }
}

let TOKEN = argValue('token', '');
if (!TOKEN) {
  const tokenFile = process.env.MACHINE_GATEWAY_TOKEN_FILE;
  if (tokenFile) TOKEN = readSecretFile(tokenFile, 'token');
  else TOKEN = process.env.MACHINE_GATEWAY_TOKEN || '';
}
TOKEN = TOKEN.trim();
if (!TOKEN) {
  fail('MACHINE_GATEWAY_TOKEN is required (use --token, MACHINE_GATEWAY_TOKEN or MACHINE_GATEWAY_TOKEN_FILE). The gateway refuses to start without an access token.');
}
if (TOKEN === LEGACY_DEFAULT_TOKEN) {
  fail('the legacy default token "ceramisys-gateway" is not allowed — generate a unique secret.');
}
if (TOKEN.length < TOKEN_MIN_LENGTH) {
  fail(`MACHINE_GATEWAY_TOKEN must be at least ${TOKEN_MIN_LENGTH} characters long.`);
}
const TOKEN_DIGEST = crypto.createHash('sha256').update(TOKEN, 'utf8').digest();

// ── Per-device / per-gateway identities ─────────────────────────────────────
// Optional clients file: [{ "id": "gw-line-a", "name": "Line A gateway", "token": "..." }]
// Each device presents its own bearer token; events are attributed to its id.
const CLIENTS_FILE = argValue('clients', process.env.MACHINE_GATEWAY_CLIENTS_FILE || '');
let clientIdentities = [];
let clientsMtime = 0;

function loadClients(force = false) {
  if (!CLIENTS_FILE) { clientIdentities = []; return; }
  let stat;
  try { stat = fs.statSync(CLIENTS_FILE); }
  catch (error) { fail(`cannot read clients file ${CLIENTS_FILE}: ${error instanceof Error ? error.message : String(error)}`); }
  if (!force && stat.mtimeMs === clientsMtime) return;
  let list;
  try { list = JSON.parse(fs.readFileSync(CLIENTS_FILE, 'utf8').replace(/^\uFEFF/, '')); }
  catch (error) { fail(`invalid clients file ${CLIENTS_FILE}: ${error instanceof Error ? error.message : String(error)}`); }
  if (!Array.isArray(list) || list.length === 0) fail('clients file must be a non-empty JSON array.');
  const seen = new Set();
  clientIdentities = list.map((entry, index) => {
    const id = String(entry?.id || entry?.deviceId || '').trim();
    const name = String(entry?.name || id).trim();
    const token = String(entry?.token || '').trim();
    if (!id) fail(`clients[${index}].id is required.`);
    if (seen.has(id)) fail(`duplicate client id: ${id}`);
    seen.add(id);
    if (token === LEGACY_DEFAULT_TOKEN) fail(`clients[${index}] uses the legacy default token.`);
    if (token.length < TOKEN_MIN_LENGTH) fail(`clients[${index}].token must be at least ${TOKEN_MIN_LENGTH} characters.`);
    return { id, name, digest: crypto.createHash('sha256').update(token, 'utf8').digest() };
  });
  clientsMtime = stat.mtimeMs;
  console.log(`[machine-gateway] loaded ${clientIdentities.length} device identities from ${CLIENTS_FILE}`);
}
loadClients(true);

// ── TLS / mTLS ──────────────────────────────────────────────────────────────

const TLS_CERT = argValue('cert', process.env.MACHINE_GATEWAY_TLS_CERT || '');
const TLS_KEY = argValue('key', process.env.MACHINE_GATEWAY_TLS_KEY || '');
const TLS_CA = argValue('ca', process.env.MACHINE_GATEWAY_TLS_CA || '');
if ((TLS_CERT && !TLS_KEY) || (!TLS_CERT && TLS_KEY)) {
  fail('both --cert and --key (or MACHINE_GATEWAY_TLS_CERT/KEY) are required to enable TLS.');
}
const TLS_ENABLED = Boolean(TLS_CERT && TLS_KEY);
let TLS_OPTIONS = null;
if (TLS_ENABLED) {
  try {
    TLS_OPTIONS = {
      cert: fs.readFileSync(TLS_CERT),
      key: fs.readFileSync(TLS_KEY),
    };
    if (TLS_CA) {
      TLS_OPTIONS.ca = fs.readFileSync(TLS_CA);
      TLS_OPTIONS.requestCert = true;
      TLS_OPTIONS.rejectUnauthorized = true;
    }
  } catch (error) {
    fail(`cannot load TLS material: ${error instanceof Error ? error.message : String(error)}`);
  }
}

// ── Source allowlist (exact IPv4/IPv6 or IPv4 CIDR) ─────────────────────────

const ALLOW_RULES = (argValue('allow', process.env.MACHINE_GATEWAY_ALLOW || ''))
  .split(',')
  .map((rule) => rule.trim())
  .filter(Boolean);

// Exposing OT telemetry beyond the local machine is only allowed with an
// intentional configuration: TLS (or mTLS) plus an explicit source allowlist.
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
if (!LOOPBACK_HOSTS.has(HOST)) {
  if (!TLS_ENABLED) fail(`refusing to bind ${HOST} without TLS — pass --cert/--key (and --ca for mTLS).`);
  if (!ALLOW_RULES.length) fail(`refusing to bind ${HOST} without a source allowlist — pass --allow <cidr|ip>.`);
}

function normalizeIp(address) {
  let ip = String(address || '').trim();
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  if (ip.toLowerCase().startsWith('::ffff:')) ip = ip.slice(7);
  return ip.toLowerCase();
}

function ipv4ToInt(ip) {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    value = ((value << 8) | octet) >>> 0;
  }
  return value;
}

function ipAllowed(address) {
  if (!ALLOW_RULES.length) return true;
  const ip = normalizeIp(address);
  for (const rawRule of ALLOW_RULES) {
    if (rawRule.toLowerCase().startsWith('::ffff:')) {
      if (rawRule.slice(7) === ip) return true;
    }
    if (rawRule.includes('/')) {
      const [netRaw, bitsRaw] = rawRule.split('/');
      const bits = Number(bitsRaw);
      const net = ipv4ToInt(normalizeIp(netRaw));
      const addr = ipv4ToInt(ip);
      if (net !== null && addr !== null && Number.isInteger(bits) && bits >= 0 && bits <= 32) {
        const mask = bits === 0 ? 0 : (0xffffffff << (32 - bits)) >>> 0;
        if (((net & mask) >>> 0) === ((addr & mask) >>> 0)) return true;
      }
      continue;
    }
    if (rawRule.toLowerCase() === ip) return true;
  }
  return false;
}

// ── Per-source rate limiting (OT boundary) ─────────────────────────────────
// Protects the gateway from floods and bearer-token guessing even when the
// source allowlist is broad. Window and limits are fixed, in-memory, per IP.
const RATE_WINDOW_MS = 60_000;
const REQUESTS_PER_MINUTE = Number(process.env.MACHINE_GATEWAY_RPM || 240);
const AUTH_FAILURES_PER_MINUTE = Number(process.env.MACHINE_GATEWAY_AUTH_FAILURES || 10);
const rateBuckets = new Map();

function hitRate(key, limit) {
  const now = Date.now();
  const bucket = rateBuckets.get(key);
  if (!bucket || now - bucket.start >= RATE_WINDOW_MS) {
    rateBuckets.set(key, { start: now, count: 1 });
    return 1 <= limit;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

function resetRate(key) {
  rateBuckets.delete(key);
}

function pruneRateBuckets() {
  if (rateBuckets.size < 500) return;
  const now = Date.now();
  for (const [key, bucket] of rateBuckets) {
    if (now - bucket.start >= RATE_WINDOW_MS) rateBuckets.delete(key);
  }
}

// ── Event store (JSONL, seq-ordered) ────────────────────────────────────────

let events = [];
let nextSeq = 1;
let ackCursor = 0;
/** Highest sequence ever issued; persisted with the ack cursor so it never regresses. */
let highWaterSeq = 0;
const ACK_FILE = `${DATA_FILE}.ack`;
const DEDUP_FILE = `${DATA_FILE}.dedup`;
// Dedupe keys outlive the event backlog: once an event is acknowledged and
// compacted, its key moves here so a retry is still rejected as a duplicate.
const DEDUP_TTL_DAYS = Math.max(1, Number(argValue('dedup-ttl-days', process.env.MACHINE_GATEWAY_DEDUP_TTL_DAYS || 30)) || 30);
const DEDUP_TTL_MS = DEDUP_TTL_DAYS * 24 * 60 * 60 * 1000;
const seenExternalIds = new Set();
const dedupSeenAt = new Map();
const metrics = {
  accepted: 0, rejected: 0, duplicates: 0, persistErrors: 0,
  lastPersistErrorAt: null, ackRequests: 0, rateLimited: 0, startedAt: new Date().toISOString(),
};

/** Durable atomic replace: write + fsync the temp file, rename, then fsync the directory. */
function persistAtomic(filePath, content) {
  const tmp = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeSync(fd, content, null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, filePath);
  try {
    const dirFd = fs.openSync(path.dirname(filePath), 'r');
    try { fs.fsyncSync(dirFd); } finally { fs.closeSync(dirFd); }
  } catch { /* directory fsync is not supported on every platform */ }
}

/**
 * Ack state is persisted as { ackCursor, highWaterSeq }. Plain numbers are the
 * legacy format and are still accepted. Keeping the high-water mark next to the
 * cursor means a restart can never reissue a sequence number that was already
 * acknowledged or compacted away.
 */
function readAckState() {
  try {
    if (!fs.existsSync(ACK_FILE)) return { ackCursor: 0, highWaterSeq: 0 };
    const raw = fs.readFileSync(ACK_FILE, 'utf8').trim();
    if (!raw) return { ackCursor: 0, highWaterSeq: 0 };
    if (raw.startsWith('{')) {
      const parsed = JSON.parse(raw);
      return {
        ackCursor: Math.max(0, Math.floor(Number(parsed?.ackCursor) || 0)),
        highWaterSeq: Math.max(0, Math.floor(Number(parsed?.highWaterSeq) || 0)),
      };
    }
    const legacy = Math.max(0, Math.floor(Number(raw) || 0));
    return { ackCursor: legacy, highWaterSeq: legacy };
  } catch { return { ackCursor: 0, highWaterSeq: 0 }; }
}

function persistAckState() {
  persistAtomic(ACK_FILE, JSON.stringify({ ackCursor, highWaterSeq: Math.max(highWaterSeq, ackCursor, nextSeq - 1) }));
}

function dedupeKeyFor(event) {
  return event.externalId ? `${event.source || ''}:${event.externalId}` : null;
}

function rememberDedupeKey(key, at = Date.now()) {
  seenExternalIds.add(key);
  if (!dedupSeenAt.has(key)) dedupSeenAt.set(key, at);
}

/** Append dedupe keys durably: once written they survive ACK compaction and restarts. */
function appendDedupeEntries(entries) {
  if (!entries.length) return;
  const payload = entries.map((entry) => JSON.stringify(entry) + '\n').join('');
  const fd = fs.openSync(DEDUP_FILE, 'a', 0o600);
  try {
    fs.writeSync(fd, payload, null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  for (const entry of entries) rememberDedupeKey(entry.key, entry.at);
}

function loadDedupLedger() {
  if (!fs.existsSync(DEDUP_FILE)) return;
  const now = Date.now();
  let expired = 0;
  try {
    for (const line of fs.readFileSync(DEDUP_FILE, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const entry = JSON.parse(trimmed);
        if (typeof entry?.key !== 'string' || !entry.key) continue;
        const at = Number(entry.at) || 0;
        if (at && now - at > DEDUP_TTL_MS) { expired += 1; continue; }
        rememberDedupeKey(entry.key, at || now);
      } catch { /* skip corrupt ledger line */ }
    }
  } catch (error) {
    console.warn(`[machine-gateway] failed to read dedupe ledger: ${error.message}`);
  }
  if (expired) pruneDedupLedger();
}

/** Rewrite the ledger without expired keys (atomic replace). */
function pruneDedupLedger() {
  const now = Date.now();
  for (const [key, at] of [...dedupSeenAt]) {
    if (at && now - at > DEDUP_TTL_MS) {
      dedupSeenAt.delete(key);
      seenExternalIds.delete(key);
    }
  }
  const content = [...dedupSeenAt].map(([key, at]) => JSON.stringify({ key, at })).join('\n') + (dedupSeenAt.size ? '\n' : '');
  persistAtomic(DEDUP_FILE, content);
}

async function loadStore() {
  const ackState = readAckState();
  ackCursor = ackState.ackCursor;
  highWaterSeq = ackState.highWaterSeq;
  // Sequences never restart from 1: the cursor (and high-water mark) is the
  // floor even when the event file was compacted empty.
  nextSeq = Math.max(1, ackCursor + 1, highWaterSeq + 1);
  loadDedupLedger();
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    let corrupt = 0;
    const recoveredDedupeEntries = [];
    const rl = readline.createInterface({ input: fs.createReadStream(DATA_FILE, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const event = JSON.parse(trimmed);
        if (typeof event.seq === 'number') {
          nextSeq = Math.max(nextSeq, event.seq + 1);
          const key = dedupeKeyFor(event);
          if (key && !seenExternalIds.has(key)) {
            const at = Date.parse(event.receivedAt || '') || Date.now();
            rememberDedupeKey(key, at);
            recoveredDedupeEntries.push({ key, at });
          }
          if (event.seq <= ackCursor) continue;
          events.push(event);
        } else corrupt += 1;
      } catch { corrupt += 1; }
    }
    // Acknowledged-but-not-yet-compacted events still contribute their keys.
    if (recoveredDedupeEntries.length) appendDedupeEntries(recoveredDedupeEntries);
    if (corrupt) console.warn(`[machine-gateway] recovery: skipped ${corrupt} corrupt line(s) in ${DATA_FILE}`);
    if (events.length > MAX_EVENTS_IN_MEMORY) {
      console.warn(`[machine-gateway] ${events.length} events exceed memory cap; keeping the newest ${MAX_EVENTS_IN_MEMORY} in memory (all remain on disk).`);
      events = events.slice(-MAX_EVENTS_IN_MEMORY);
    }
    console.log(`[machine-gateway] loaded ${events.length} events from ${DATA_FILE} (ack cursor ${ackCursor}, next seq ${nextSeq})`);
  } catch (error) {
    console.error(`[machine-gateway] failed to load store: ${error.message}`);
  }
}

/**
 * Append a batch durably (write + fsync) BEFORE acknowledging it. Throws when
 * persistence fails so the HTTP handler can return 5xx instead of a false ack.
 */
function appendEvents(list) {
  if (!list.length) return;
  const payload = list.map((event) => JSON.stringify(event) + '\n').join('');
  const fd = fs.openSync(DATA_FILE, 'a', 0o600);
  try {
    fs.writeSync(fd, payload, null, 'utf8');
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  events.push(...list);
  if (events.length > MAX_EVENTS_IN_MEMORY) events = events.slice(-MAX_EVENTS_IN_MEMORY);
  try {
    if (fs.statSync(DATA_FILE).size > MAX_FILE_BYTES) {
      console.warn('[machine-gateway] store file is large; it is compacted automatically when the consumer acknowledges a cursor.');
    }
  } catch { /* size check is advisory */ }
}

/** Connector path (no HTTP response): log persistence failures loudly. */
function appendEvent(event) {
  try { appendEvents([event]); }
  catch (error) { console.error(`[machine-gateway] failed to persist event: ${error.message}`); }
}

/**
 * Consumer acknowledgement: durably record the dedupe keys of the events being
 * removed, persist the cursor + high-water mark, then compact the store.
 * Every step is crash-safe: a crash after the ledger keeps dedupe intact, and a
 * crash after the cursor is safe because loadStore drops everything at or below
 * the persisted cursor.
 */
function acknowledge(after) {
  const cursor = Math.max(ackCursor, Math.floor(Number(after) || 0));
  let keptLines = [];
  const dedupeEntries = [];
  if (fs.existsSync(DATA_FILE)) {
    for (const line of fs.readFileSync(DATA_FILE, 'utf8').split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let event;
      try { event = JSON.parse(trimmed); } catch { continue; }
      if (typeof event.seq !== 'number') continue;
      if (event.seq <= cursor) {
        const key = dedupeKeyFor(event);
        // Always write keys for removed events, even if this process already
        // holds them in memory: the ledger is what survives the restart.
        if (key) dedupeEntries.push({ key, at: Date.parse(event.receivedAt || '') || Date.now() });
        continue;
      }
      keptLines.push(trimmed);
    }
  }
  appendDedupeEntries(dedupeEntries);
  ackCursor = cursor;
  highWaterSeq = Math.max(highWaterSeq, nextSeq - 1);
  persistAckState();
  persistAtomic(DATA_FILE, keptLines.join('\n') + (keptLines.length ? '\n' : ''));
  events = events.filter((event) => event.seq > ackCursor);
  return { acked: ackCursor, remaining: events.length };
}

// ── HTTP helpers ────────────────────────────────────────────────────────────

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) { reject(new Error('payload too large')); req.destroy(); return; }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function identify(req) {
  const header = req.headers.authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer[ \t]+(.+)$/i.exec(header.trim());
  if (!match) return null;
  const candidate = crypto.createHash('sha256').update(match[1], 'utf8').digest();
  try { loadClients(); } catch { return null; } // fail closed on a broken clients file
  for (const client of clientIdentities) {
    if (crypto.timingSafeEqual(candidate, client.digest)) return client;
  }
  if (crypto.timingSafeEqual(candidate, TOKEN_DIGEST)) return { id: 'gateway', name: 'Gateway' };
  return null;
}

const EVENT_FIELDS = [
  'workCenterId', 'controllerRef', 'source', 'externalId', 'eventType', 'status',
  'orderRef', 'productionOrderId', 'productId',
  'targetQty', 'producedQty', 'goodQty', 'scrapQty',
  'producedDelta', 'goodDelta', 'scrapDelta',
  'downtimeMinutes', 'downtimeReason', 'occurredAt', 'payload',
];

function normalizeEvent(raw, identity = { id: 'gateway', name: 'Gateway' }) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const receivedAt = new Date().toISOString();
  const event = { seq: nextSeq++, receivedAt, clientId: identity.id };
  for (const field of EVENT_FIELDS) {
    if (raw[field] !== undefined) event[field] = raw[field];
  }
  if (!event.source) event.source = identity.id;
  // Everything else unknown is preserved under payload.extras.
  const known = new Set([...EVENT_FIELDS, 'seq', 'receivedAt', 'clientId']);
  const extras = Object.fromEntries(Object.entries(raw).filter(([k]) => !known.has(k)));
  if (Object.keys(extras).length) {
    event.payload = { ...(typeof event.payload === 'object' && event.payload ? event.payload : {}), extras };
  }
  // Event-time validation: reject future skew, keep late events but flag them,
  // and fall back to receipt time when occurredAt is invalid.
  let occurredAt = receivedAt;
  let dataQuality = null;
  if (raw.occurredAt != null && raw.occurredAt !== '') {
    const parsed = new Date(raw.occurredAt);
    if (Number.isNaN(parsed.getTime())) {
      dataQuality = { flag: 'INVALID_OCCURRED_AT', reportedOccurredAt: raw.occurredAt, correctedAt: receivedAt };
    } else {
      const skewMs = parsed.getTime() - Date.parse(receivedAt);
      if (skewMs > 5 * 60 * 1000) {
        dataQuality = { flag: 'FUTURE_SKEW', reportedOccurredAt: raw.occurredAt, correctedAt: receivedAt };
      } else {
        occurredAt = parsed.toISOString();
        if (-skewMs > 24 * 60 * 60 * 1000) dataQuality = { flag: 'LATE', reportedOccurredAt: raw.occurredAt };
      }
    }
  }
  event.occurredAt = occurredAt;
  if (dataQuality) {
    event.payload = { ...(typeof event.payload === 'object' && event.payload ? event.payload : {}), dataQuality };
  }
  return event;
}

// ── Request handler ─────────────────────────────────────────────────────────

async function handleRequest(req, res) {
  try {
    if (!ipAllowed(req.socket.remoteAddress)) {
      sendJson(res, 403, { error: 'source address not allowed' });
      return;
    }
    const sourceIp = normalizeIp(req.socket.remoteAddress || '');
    pruneRateBuckets();
    if (!hitRate(`req:${sourceIp}`, REQUESTS_PER_MINUTE)) {
      metrics.rateLimited += 1;
      sendJson(res, 429, { error: 'too many requests', retry: true });
      return;
    }
    if (TLS_OPTIONS && TLS_OPTIONS.requestCert && !req.socket.authorized) {
      sendJson(res, 403, { error: 'client certificate required' });
      return;
    }

    const url = new URL(req.url, `${TLS_ENABLED ? 'https' : 'http'}://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, {
        ok: true, events: events.length, nextSeq, ackCursor, highWaterSeq,
        oldestSeq: events[0]?.seq ?? null,
        newestSeq: events[events.length - 1]?.seq ?? null,
        tls: TLS_ENABLED, mtls: Boolean(TLS_OPTIONS?.requestCert),
        deviceIdentities: clientIdentities.length,
      });
      return;
    }
    const identity = identify(req);
    if (!identity) {
      if (!hitRate(`auth:${sourceIp}`, AUTH_FAILURES_PER_MINUTE)) {
        metrics.rateLimited += 1;
        sendJson(res, 429, { error: 'too many authentication failures', retry: true });
        return;
      }
      sendJson(res, 401, { error: 'authentication required' });
      return;
    }
    resetRate(`auth:${sourceIp}`);

    if (req.method === 'POST' && url.pathname === '/telemetry') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body); } catch { sendJson(res, 400, { error: 'invalid JSON' }); return; }
      const list = Array.isArray(parsed?.events) ? parsed.events : [parsed];
      if (list.length > MAX_BATCH) { sendJson(res, 400, { error: `batch too large (max ${MAX_BATCH})` }); return; }
      const prepared = [];
      const rejected = [];
      const duplicates = [];
      for (const raw of list) {
        const event = normalizeEvent(raw, identity);
        if (!event) { rejected.push({ error: 'event must be an object' }); continue; }
        const dedupeKey = event.externalId ? `${event.source || ''}:${event.externalId}` : null;
        if (dedupeKey && seenExternalIds.has(dedupeKey)) {
          duplicates.push({ externalId: event.externalId, source: event.source });
          continue;
        }
        prepared.push({ event, dedupeKey });
      }
      // Durable write first; only then acknowledge. A failed write is a 5xx,
      // never a false 200 (the devices will retry).
      try {
        appendEvents(prepared.map((row) => row.event));
      } catch (error) {
        metrics.persistErrors += 1;
        metrics.lastPersistErrorAt = new Date().toISOString();
        sendJson(res, 503, { error: `failed to persist telemetry: ${error instanceof Error ? error.message : String(error)}`, retry: true });
        return;
      }
      for (const row of prepared) if (row.dedupeKey) rememberDedupeKey(row.dedupeKey);
      metrics.accepted += prepared.length;
      metrics.rejected += rejected.length;
      metrics.duplicates += duplicates.length;
      sendJson(res, 200, {
        accepted: prepared.length,
        seqs: prepared.map((row) => row.event.seq),
        duplicates, rejected,
        clientId: identity.id,
      });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/telemetry/pending') {
      const after = Math.max(0, Number(url.searchParams.get('after') || 0) || 0);
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit') || 200) || 200));
      const pending = events.filter((e) => e.seq > after).slice(0, limit);
      sendJson(res, 200, {
        events: pending,
        nextCursor: pending.length ? pending[pending.length - 1].seq : after,
        backlog: events.filter((e) => e.seq > (pending.length ? pending[pending.length - 1].seq : after)).length,
        ackCursor,
      });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/telemetry/ack') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body || '{}'); } catch { sendJson(res, 400, { error: 'invalid JSON' }); return; }
      const after = Math.floor(Number(parsed?.after));
      if (!Number.isFinite(after) || after < 0) { sendJson(res, 400, { error: 'after must be a non-negative sequence number' }); return; }
      const highestIssued = nextSeq - 1;
      if (after > highestIssued) {
        sendJson(res, 400, { error: `after ${after} exceeds the highest issued sequence ${highestIssued}` });
        return;
      }
      try {
        metrics.ackRequests += 1;
        sendJson(res, 200, acknowledge(after));
      } catch (error) {
        sendJson(res, 503, { error: `failed to persist acknowledgement: ${error instanceof Error ? error.message : String(error)}` });
      }
      return;
    }

    if (req.method === 'GET' && url.pathname === '/metrics') {
      sendJson(res, 200, {
        ...metrics,
        events: events.length,
        nextSeq,
        ackCursor,
        highWaterSeq,
        oldestSeq: events[0]?.seq ?? null,
        newestSeq: events[events.length - 1]?.seq ?? null,
        deviceIdentities: clientIdentities.length,
        tls: TLS_ENABLED,
        mtls: Boolean(TLS_OPTIONS?.requestCert),
      });
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (error) {
    try { sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) }); } catch { /* response already destroyed */ }
  }
}

// ── Server ──────────────────────────────────────────────────────────────────

const server = TLS_ENABLED ? https.createServer(TLS_OPTIONS, handleRequest) : http.createServer(handleRequest);
server.on('error', (error) => fail(`server error: ${error.message}`));

// ── OT connectors (Modbus TCP built-in; OPC UA/S7/EtherNet-IP via module) ───

const CONNECTOR_CONFIG_FILE = argValue('connector-config', process.env.MACHINE_GATEWAY_CONNECTORS || '');
const CONNECTOR_MODULE = argValue('connector-module', process.env.MACHINE_GATEWAY_CONNECTOR_MODULE || '');
let connectors = [];

async function startConnectors() {
  if (!CONNECTOR_CONFIG_FILE) return;
  let config;
  try {
    config = JSON.parse(fs.readFileSync(CONNECTOR_CONFIG_FILE, 'utf8'));
  } catch (error) {
    fail(`cannot read connector config ${CONNECTOR_CONFIG_FILE}: ${error instanceof Error ? error.message : String(error)}`);
  }
  try {
    connectors = await createConnectors(config, {
      modulePath: CONNECTOR_MODULE || undefined,
      onEvents: (inputs) => {
        for (const input of inputs) {
          const event = normalizeEvent(input);
          if (event) appendEvent(event);
        }
      },
    });
  } catch (error) {
    fail(`connector setup failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  for (const connector of connectors) {
    connector.start?.();
    console.log(`[machine-gateway] connector started: ${connector.name}`);
  }
}

function shutdownConnectors() {
  for (const connector of connectors) {
    try { connector.stop?.(); } catch { /* ignore */ }
  }
  connectors = [];
}
process.on('SIGINT', () => { shutdownConnectors(); process.exit(0); });
process.on('SIGTERM', () => { shutdownConnectors(); process.exit(0); });

await loadStore();
await startConnectors();
server.listen(PORT, HOST, () => {
  const address = server.address();
  const actualPort = address && typeof address === 'object' ? address.port : PORT;
  const scheme = TLS_ENABLED ? 'https' : 'http';
  console.log(`[machine-gateway] listening on ${scheme}://${HOST}:${actualPort}`);
  console.log(`[machine-gateway] data file: ${DATA_FILE}`);
  console.log(`[machine-gateway] push endpoint: POST /telemetry (Bearer token configured, ${TLS_ENABLED ? (TLS_CA ? 'mTLS' : 'TLS') : 'plain HTTP'})`);
  if (!TLS_ENABLED) {
    console.warn('[machine-gateway] WARNING: TLS is disabled — configure --cert/--key (and optionally --ca for mTLS); the app rejects plain HTTP off-loopback.');
  }
  if (!ALLOW_RULES.length) {
    console.warn('[machine-gateway] WARNING: no --allow source allowlist configured.');
  }
  if (HOST === '0.0.0.0' || HOST === '::') {
    console.warn(`[machine-gateway] exposed on all interfaces (${HOST}); keep TLS and --allow enabled.`);
  }
});
