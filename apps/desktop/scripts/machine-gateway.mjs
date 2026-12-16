#!/usr/bin/env node
/**
 * CeramiSys Machine Telemetry Gateway
 * ====================================
 *
 * Zero-dependency Node.js edge gateway for factory LAN. PLC/SCADA/IoT devices
 * (or any HTTP client) push machine events here; the CeramiSys desktop app
 * polls GET /telemetry/pending and ingests them into the live monitor.
 *
 * Usage:
 *   MACHINE_GATEWAY_TOKEN=secret123 node scripts/machine-gateway.mjs [--port 8800] [--data ./gateway-events.jsonl]
 *
 * Endpoints (all except /health require `Authorization: Bearer <token>`):
 *   GET  /health                     → { ok: true }
 *   POST /telemetry                  → single event object or { events: [...] }
 *   GET  /telemetry/pending?after=N&limit=M → { events: [...], nextCursor: N }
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
 * The app stores `machine_gateway.url` = http://<this-pc>:8800 and the same
 * token, then polls automatically every N seconds (configurable in the UI).
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';

const args = process.argv.slice(2);
const argValue = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

const PORT = Number(argValue('port', process.env.MACHINE_GATEWAY_PORT || 8800));
const HOST = argValue('host', process.env.MACHINE_GATEWAY_HOST || '0.0.0.0');
const DATA_FILE = path.resolve(argValue('data', process.env.MACHINE_GATEWAY_DATA || './machine-gateway-events.jsonl'));
const MAX_BODY = 2 * 1024 * 1024;
const MAX_BATCH = 1000;
const MAX_EVENTS_IN_MEMORY = 50000;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const TOKEN = argValue('token', process.env.MACHINE_GATEWAY_TOKEN || 'ceramisys-gateway');

if (!process.env.MACHINE_GATEWAY_TOKEN) {
  console.warn('[machine-gateway] WARNING: MACHINE_GATEWAY_TOKEN not set — using default token "ceramisys-gateway". Set it for production use.');
}

// ── Event store (JSONL, seq-ordered) ────────────────────────────────────────

let events = [];
let nextSeq = 1;

async function loadStore() {
  try {
    if (!fs.existsSync(DATA_FILE)) return;
    const rl = readline.createInterface({ input: fs.createReadStream(DATA_FILE, 'utf8'), crlfDelay: Infinity });
    for await (const line of rl) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const event = JSON.parse(trimmed);
        if (typeof event.seq === 'number') {
          events.push(event);
          nextSeq = Math.max(nextSeq, event.seq + 1);
        }
      } catch { /* skip corrupt lines */ }
    }
    if (events.length > MAX_EVENTS_IN_MEMORY) events = events.slice(-MAX_EVENTS_IN_MEMORY);
    console.log(`[machine-gateway] loaded ${events.length} events from ${DATA_FILE}`);
  } catch (error) {
    console.error(`[machine-gateway] failed to load store: ${error.message}`);
  }
}

function appendEvent(event) {
  events.push(event);
  if (events.length > MAX_EVENTS_IN_MEMORY) events = events.slice(-MAX_EVENTS_IN_MEMORY);
  try {
    fs.appendFileSync(DATA_FILE, JSON.stringify(event) + '\n');
    const stat = fs.statSync(DATA_FILE);
    if (stat.size > MAX_FILE_BYTES) compactStore();
  } catch (error) {
    console.error(`[machine-gateway] failed to persist event: ${error.message}`);
  }
}

function compactStore() {
  try {
    const keep = events.slice(-10000);
    fs.writeFileSync(DATA_FILE, keep.map((e) => JSON.stringify(e)).join('\n') + '\n');
    events = keep;
    console.log(`[machine-gateway] compacted store to ${keep.length} events`);
  } catch (error) {
    console.error(`[machine-gateway] compaction failed: ${error.message}`);
  }
}

// ── HTTP helpers ────────────────────────────────────────────────────────────

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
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

function authorized(req) {
  const header = req.headers.authorization || '';
  return header === `Bearer ${TOKEN}`;
}

const EVENT_FIELDS = [
  'workCenterId', 'controllerRef', 'source', 'externalId', 'eventType', 'status',
  'orderRef', 'productionOrderId', 'productId',
  'targetQty', 'producedQty', 'goodQty', 'scrapQty',
  'producedDelta', 'goodDelta', 'scrapDelta',
  'downtimeMinutes', 'downtimeReason', 'occurredAt', 'payload',
];

function normalizeEvent(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const event = { seq: nextSeq++, receivedAt: new Date().toISOString() };
  for (const field of EVENT_FIELDS) {
    if (raw[field] !== undefined) event[field] = raw[field];
  }
  // Everything else unknown is preserved under payload.extras.
  const known = new Set([...EVENT_FIELDS, 'seq', 'receivedAt']);
  const extras = Object.fromEntries(Object.entries(raw).filter(([k]) => !known.has(k)));
  if (Object.keys(extras).length) {
    event.payload = { ...(typeof event.payload === 'object' && event.payload ? event.payload : {}), extras };
  }
  return event;
}

// ── Server ──────────────────────────────────────────────────────────────────

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'GET' && url.pathname === '/health') {
      sendJson(res, 200, { ok: true, events: events.length, nextSeq });
      return;
    }
    if (!authorized(req)) {
      sendJson(res, 401, { error: 'authentication required' });
      return;
    }

    if (req.method === 'POST' && url.pathname === '/telemetry') {
      const body = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(body); } catch { sendJson(res, 400, { error: 'invalid JSON' }); return; }
      const list = Array.isArray(parsed?.events) ? parsed.events : [parsed];
      if (list.length > MAX_BATCH) { sendJson(res, 400, { error: `batch too large (max ${MAX_BATCH})` }); return; }
      const accepted = [];
      const rejected = [];
      for (const raw of list) {
        const event = normalizeEvent(raw);
        if (!event) { rejected.push({ error: 'event must be an object' }); continue; }
        appendEvent(event);
        accepted.push(event.seq);
      }
      sendJson(res, 200, { accepted: accepted.length, seqs: accepted, rejected });
      return;
    }

    if (req.method === 'GET' && url.pathname === '/telemetry/pending') {
      const after = Math.max(0, Number(url.searchParams.get('after') || 0) || 0);
      const limit = Math.min(1000, Math.max(1, Number(url.searchParams.get('limit') || 200) || 200));
      const pending = events.filter((e) => e.seq > after).slice(0, limit);
      sendJson(res, 200, {
        events: pending,
        nextCursor: pending.length ? pending[pending.length - 1].seq : after,
      });
      return;
    }

    sendJson(res, 404, { error: 'not found' });
  } catch (error) {
    sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) });
  }
});

await loadStore();
server.listen(PORT, HOST, () => {
  console.log(`[machine-gateway] listening on http://${HOST}:${PORT}`);
  console.log(`[machine-gateway] data file: ${DATA_FILE}`);
  console.log(`[machine-gateway] push endpoint: POST /telemetry (Bearer ${TOKEN === 'ceramisys-gateway' ? 'default-token' : 'configured-token'})`);
});
