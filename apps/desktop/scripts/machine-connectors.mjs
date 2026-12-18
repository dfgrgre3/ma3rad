/**
 * CeramiSys machine connector drivers (zero-dependency).
 * ======================================================
 *
 * A connector is an object:
 *   {
 *     name: string,
 *     poll(): Promise<Array<Record<string, unknown>>>,  // telemetry event inputs
 *     stop(): void | Promise<void>,
 *   }
 *
 * Built-in: Modbus TCP (read holding registers, function 3).
 *
 * Other industrial protocols (OPC UA, Siemens S7, EtherNet/IP, MQTT...) can be
 * plugged in without touching the gateway: point --connector-module at a local
 * .mjs file that exports
 *   export function createConnector(config) { ... return { name, poll, stop }; }
 * and describe it in the connector config JSON (see docs/factories-system.md).
 * Keeping them out of the core keeps the gateway dependency-free on the OT edge.
 */

import net from 'node:net';

const MODBUS_FC_READ_HOLDING = 3;
const MODBUS_MAX_REGISTERS = 125;

/** Validates a host and returns it untouched (net.connect rejects junk itself). */
export function validateHost(host) {
  const value = String(host ?? '').trim();
  if (!value || /[\s/\\;]/.test(value)) throw new Error(`عنوان المضيف غير صالح: ${host}`);
  return value;
}

export function validatePort(port, fallback = 502) {
  const value = port == null || port === '' ? fallback : Number(port);
  if (!Number.isInteger(value) || value < 1 || value > 65535) throw new Error(`منفذ غير صالح: ${port}`);
  return value;
}

function toRegister(value, label) {
  const register = Number(value);
  if (!Number.isInteger(register) || register < 0 || register > 65535) {
    throw new Error(`${label}: رقم السجل غير صالح (${value})`);
  }
  return register;
}

/**
 * One Modbus TCP read of `count` holding registers starting at `start`.
 * Opens a short-lived socket per request: PLCs drop idle connections and a
 * failed poll must not poison the next one.
 */
export function readModbusHoldingRegisters(options) {
  const host = validateHost(options.host);
  const port = validatePort(options.port, 502);
  const unitId = Number(options.unitId ?? 1);
  const start = toRegister(options.start, 'start');
  const count = Number(options.count);
  const timeoutMs = Math.max(100, Number(options.timeoutMs) || 2000);
  if (!Number.isInteger(count) || count < 1 || count > MODBUS_MAX_REGISTERS) {
    throw new Error(`عدد السجلات المطلوب غير صالح (${options.count})`);
  }
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    const socket = net.createConnection({ host, port });
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(value);
    };
    const timer = setTimeout(() => settle(reject, new Error(`انتهت مهلة قراءة Modbus من ${host}:${port}`)), timeoutMs);
    socket.on('connect', () => {
      const transactionId = Math.floor(Math.random() * 0xffff);
      const pdu = Buffer.alloc(5);
      pdu.writeUInt8(MODBUS_FC_READ_HOLDING, 0);
      pdu.writeUInt16BE(start, 1);
      pdu.writeUInt16BE(count, 3);
      const mbap = Buffer.alloc(7);
      mbap.writeUInt16BE(transactionId, 0);
      mbap.writeUInt16BE(0, 2);
      mbap.writeUInt16BE(pdu.length + 1, 4);
      mbap.writeUInt8(unitId & 0xff, 6);
      socket.write(Buffer.concat([mbap, pdu]));
    });
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      // MBAP (7) + function (1) + byte count (1) + data
      if (buffer.length < 9) return;
      const protocol = buffer.readUInt16BE(2);
      const length = buffer.readUInt16BE(4);
      if (protocol !== 0) { settle(reject, new Error('استجابة Modbus غير صالحة (protocol id).')); return; }
      if (buffer.length < 6 + length) return;
      const fn = buffer.readUInt8(7);
      if (fn === (MODBUS_FC_READ_HOLDING | 0x80)) {
        const code = buffer.readUInt8(8);
        settle(reject, new Error(`Modbus exception code ${code}`));
        return;
      }
      if (fn !== MODBUS_FC_READ_HOLDING) { settle(reject, new Error(`وظيفة Modbus غير متوقعة (${fn}).`)); return; }
      const byteCount = buffer.readUInt8(8);
      if (buffer.length < 9 + byteCount) return;
      const registers = [];
      for (let i = 0; i < byteCount; i += 2) registers.push(buffer.readUInt16BE(9 + i));
      settle(resolve, registers);
    });
    socket.on('error', (error) => settle(reject, error));
    socket.on('close', () => { if (!settled) settle(reject, new Error('أُغلق اتصال Modbus قبل استلام الاستجابة.')); });
  });
}

/**
 * Modbus TCP connector. Config:
 * {
 *   type: 'modbus-tcp',
 *   host: '192.168.1.60', port: 502, unitId: 1,
 *   intervalMs: 5000, timeoutMs: 2000,
 *   machines: [{
 *     controllerRef: 'PRESS-01',
 *     source: 'plc-line-a',                       // optional label
 *     registers: { producedQty: 100, goodQty: 102, status: 101 }, // metric → holding register
 *     statusMap: { '0': 'STOPPED', '1': 'RUNNING', '2': 'BREAKDOWN' },
 *   }]
 * }
 * Emits one event per machine per poll, only when its values changed.
 */
export function createModbusTcpConnector(config) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 502);
  const unitId = Number(config.unitId ?? 1);
  const intervalMs = Math.min(Math.max(Number(config.intervalMs) || 5000, 200), 600000);
  const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 2000, 100), 30000);
  const source = String(config.source || `modbus:${host}`).slice(0, 80);
  const machines = Array.isArray(config.machines) ? config.machines : [];
  if (!machines.length) throw new Error('موصل Modbus يحتاج ماكينة واحدة على الأقل في machines.');

  const specs = machines.map((machine, index) => {
    const controllerRef = String(machine.controllerRef || '').trim();
    if (!controllerRef) throw new Error(`ماكينة Modbus #${index + 1}: controllerRef مطلوب.`);
    const registers = machine.registers && typeof machine.registers === 'object' ? machine.registers : {};
    const metrics = Object.entries(registers).map(([metric, address]) => [metric, toRegister(address, metric)]);
    if (!metrics.length) throw new Error(`ماكينة ${controllerRef}: لا توجد سجلات معرفة.`);
    const statusMap = machine.statusMap && typeof machine.statusMap === 'object' ? machine.statusMap : null;
    return {
      controllerRef,
      source: String(machine.source || source).slice(0, 80),
      metrics,
      statusMap,
      statusRegister: metrics.find(([metric]) => metric === 'status')?.[1] ?? null,
    };
  });

  const lastSnapshot = new Map();
  let timer = null;
  let polling = false;
  const listeners = { onEvents: config.onEvents };

  async function pollMachine(spec) {
    const addresses = spec.metrics.map(([, address]) => address);
    const start = Math.min(...addresses);
    const end = Math.max(...addresses);
    const registers = await readModbusHoldingRegisters({
      host, port, unitId, start, count: end - start + 1, timeoutMs,
    });
    const values = {};
    for (const [metric, address] of spec.metrics) values[metric] = registers[address - start];
    if (spec.statusMap) {
      const raw = String(values.status);
      if (raw in spec.statusMap) values.status = spec.statusMap[raw];
      else delete values.status;
    }
    const fingerprint = JSON.stringify(values);
    if (lastSnapshot.get(spec.controllerRef) === fingerprint) return null;
    lastSnapshot.set(spec.controllerRef, fingerprint);
    return {
      controllerRef: spec.controllerRef,
      source: spec.source,
      eventType: 'PRODUCTION',
      occurredAt: new Date().toISOString(),
      ...values,
    };
  }

  async function poll() {
    if (polling) return [];
    polling = true;
    const events = [];
    try {
      for (const spec of specs) {
        try {
          const event = await pollMachine(spec);
          if (event) events.push(event);
        } catch (error) {
          console.error(`[modbus] ${spec.controllerRef}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } finally {
      polling = false;
    }
    if (events.length && typeof listeners.onEvents === 'function') listeners.onEvents(events);
    return events;
  }

  return {
    name: `modbus-tcp:${host}:${port}`,
    poll,
    start() {
      void poll();
      timer = setInterval(() => { void poll(); }, intervalMs);
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}

/* ------------------------------------------------------------------------- *
 * Additional built-in industrial connectors.
 *
 * All connectors keep the same dependency-free shape as Modbus: a short-lived
 * TCP socket per request, a reentrancy guard, change detection and the shared
 * event shape below. These are read-only telemetry adapters, not PLC control.
 * ------------------------------------------------------------------------- */

/** Builds the production event emitted by every connector. */
function telemetryEvent(spec, values) {
  return {
    controllerRef: spec.controllerRef,
    source: spec.source,
    eventType: 'PRODUCTION',
    occurredAt: new Date().toISOString(),
    ...values,
  };
}

/** Shared polling driver: start()/poll()/stop() with change detection. */
function createPollingConnector(name, specs, pollSpec, config) {
  const intervalMs = Math.min(Math.max(Number(config.intervalMs) || 5000, 200), 600000);
  const lastSnapshot = new Map();
  let timer = null;
  let polling = false;
  const onEvents = config.onEvents;
  async function poll() {
    if (polling) return [];
    polling = true;
    const events = [];
    try {
      for (const spec of specs) {
        try {
          const values = await pollSpec(spec);
          const fingerprint = JSON.stringify(values);
          if (lastSnapshot.get(spec.controllerRef) === fingerprint) continue;
          lastSnapshot.set(spec.controllerRef, fingerprint);
          events.push(telemetryEvent(spec, values));
        } catch (error) {
          console.error(`[${name}] ${spec.controllerRef}: ${error instanceof Error ? error.message : String(error)}`);
        }
      }
    } finally {
      polling = false;
    }
    if (events.length && typeof onEvents === 'function') onEvents(events);
    return events;
  }
  return {
    name,
    poll,
    start() { void poll(); timer = setInterval(() => { void poll(); }, intervalMs); },
    stop() { if (timer) clearInterval(timer); timer = null; },
  };
}

/** MQTT 3.1.1 variable-byte remaining length encoder/decoder. */
function mqttEncodeLength(length) {
  const bytes = [];
  let value = length;
  do {
    let digit = value % 128;
    value = Math.floor(value / 128);
    if (value > 0) digit |= 0x80;
    bytes.push(digit);
  } while (value > 0);
  return Buffer.from(bytes);
}
function mqttReadLength(buffer, offset) {
  let multiplier = 1;
  let length = 0;
  let index = offset;
  for (;;) {
    if (index >= buffer.length || multiplier > 128 * 128 * 128) throw new Error('طول حزمة MQTT غير صالح.');
    const digit = buffer[index++];
    length += (digit & 0x7f) * multiplier;
    if ((digit & 0x80) === 0) return { length, next: index };
    multiplier *= 128;
  }
}

/**
 * One MQTT publish/subscribe cycle: connect, subscribe, wait for the first
 * matching PUBLISH, acknowledge QoS1, close. A short-lived socket matches the
 * Modbus design and avoids reconnect state on the OT edge.
 */
function mqttReadTopic(config, topics, timeoutMs) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 1883);
  const clientId = String(config.clientId || `ma3rad-${Math.random().toString(36).slice(2, 8)}`).slice(0, 64);
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    const socket = net.createConnection({ host, port });
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(value);
    };
    const timer = setTimeout(() => settle(reject, new Error(`انتهت مهلة MQTT من ${host}:${port}`)), timeoutMs);
    const send = (packet) => socket.write(packet);
    socket.on('connect', () => {
      const payload = Buffer.from(clientId, 'utf8');
      // CONNECT: protocol name "MQTT", level 4, clean session, keepalive 60.
      const variable = Buffer.concat([
        Buffer.from([0x00, 0x04, 'M'.charCodeAt(0), 'Q'.charCodeAt(0), 'T'.charCodeAt(0), 'T'.charCodeAt(0), 0x04, 0x02, 0x00, 0x3c]),
        Buffer.from([payload.length >>> 8, payload.length & 0xff]), payload,
      ]);
      send(Buffer.concat([Buffer.from([0x10]), mqttEncodeLength(variable.length), variable]));
    });
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      for (;;) {
        if (buffer.length < 2) return;
        const fixedHeader = buffer[0];
        const { length, next } = mqttReadLength(buffer, 1);
        if (buffer.length < next + length) return;
        const body = buffer.subarray(next, next + length);
        buffer = buffer.subarray(next + length);
        const packetType = fixedHeader >> 4;
        if (packetType === 2) {
          // CONNACK — subscribe to each configured topic at QoS 0.
          const filters = topics.map((topic) => {
            const t = Buffer.from(topic, 'utf8');
            return Buffer.concat([Buffer.from([t.length >>> 8, t.length & 0xff]), t, Buffer.from([0])]);
          });
          const variable = Buffer.concat([Buffer.from([0x00, 0x01]), ...filters]);
          send(Buffer.concat([Buffer.from([0x82]), mqttEncodeLength(variable.length), variable]));
          continue;
        }
        if (packetType === 3) {
          // PUBLISH — decode topic and JSON payload; ACK QoS1.
          if (body.length < 2) { settle(reject, new Error('حزمة MQTT PUBLISH غير صالحة.')); return; }
          const topicLength = body.readUInt16BE(0);
          const topicStart = 2;
          const topic = body.subarray(topicStart, topicStart + topicLength).toString('utf8');
          const payload = body.subarray(topicStart + topicLength).toString('utf8');
          if ((fixedHeader & 0x06) === 0x02) send(Buffer.from([0x40, 0x02, 0x00, 0x01]));
          let values;
          try { values = JSON.parse(payload); } catch { values = { value: payload }; }
          settle(resolve, { topic, values });
          return;
        }
      }
    });
    socket.on('error', (error) => settle(reject, error));
    socket.on('close', () => { if (!settled) settle(reject, new Error('أُغلق اتصال MQTT قبل استلام بيانات.')); });
  });
}

/**
 * MQTT connector. Config:
 * { type:'mqtt', host, port:1883, clientId, timeoutMs,
 *   machines:[{ controllerRef, source, topics: { producedQty:'factory/line1/qty', ... } }] }
 * Each poll subscribes to the machine's topics and reads one JSON payload,
 * mapping topic -> metric. Payload values may also be nested JSON objects.
 */
export function createMqttConnector(config) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 1883);
  const source = String(config.source || `mqtt:${host}`).slice(0, 80);
  const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 2000, 100), 30000);
  const machines = Array.isArray(config.machines) ? config.machines : [];
  if (!machines.length) throw new Error('موصل MQTT يحتاج ماكينة واحدة على الأقل في machines.');
  const specs = machines.map((machine, index) => {
    const controllerRef = String(machine.controllerRef || '').trim();
    if (!controllerRef) throw new Error(`ماكينة MQTT #${index + 1}: controllerRef مطلوب.`);
    const topics = machine.topics && typeof machine.topics === 'object' ? machine.topics : {};
    const entries = Object.entries(topics).map(([metric, topic]) => [metric, String(topic)]);
    if (!entries.length) throw new Error(`ماكينة ${controllerRef}: لا توجد مواضيع معرفة في topics.`);
    return { controllerRef, source: String(machine.source || source).slice(0, 80), entries };
  });
  async function pollSpec(spec) {
    const topics = spec.entries.map(([, topic]) => topic);
    const { values } = await mqttReadTopic({ host, port, clientId: config.clientId }, topics, timeoutMs);
    const result = {};
    for (const [metric, topic] of spec.entries) {
      if (Object.prototype.hasOwnProperty.call(values, topic)) result[metric] = values[topic];
      else if (Object.prototype.hasOwnProperty.call(values, metric)) result[metric] = values[metric];
    }
    if (!Object.keys(result).length) throw new Error(`لم يُعثر على قيم للمواضيع المطلوبة (${spec.controllerRef}).`);
    return result;
  }
  return createPollingConnector(`mqtt:${host}:${port}`, specs, pollSpec, config);
}

/**
 * Siemens S7 connector over ISO-on-TCP (RFC 1006) + S7comm read job.
 * Zero dependencies: the COTP handshake and a single DB read are built with
 * raw TCP buffers. Supports int32be/uint16be/float32be/float64be values.
 * Config:
 * { type:'s7', host, port:102, rack:0, slot:0, timeoutMs,
 *   machines:[{ controllerRef, source, reads:{ metric:{ db, offset, type } }, statusMap }] }
 */
function s7ReadVariables(config, reads, timeoutMs) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 102);
  const rack = Number(config.rack ?? 0);
  const slot = Number(config.slot ?? 0);
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = Buffer.alloc(0);
    let handshakeDone = false;
    const socket = net.createConnection({ host, port });
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(value);
    };
    const timer = setTimeout(() => settle(reject, new Error(`انتهت مهلة S7 من ${host}:${port}`)), timeoutMs);
    socket.on('connect', () => {
      // TPKT + COTP Connect Request. TSAP = 0x10 (rack) / 0x02 (slot) locally,
      // 0x12 (remote rack/slot placeholder). Most S7 PLCs accept any TSAP.
      const tsapLocal = Buffer.from([0xc1, 0x02, 0x10 + (rack & 0x0f), 0x02 + (slot & 0x0f)]);
      const tsapRemote = Buffer.from([0xc2, 0x02, 0x12, 0x02]);
      const cotp = Buffer.concat([Buffer.from([0x16, 0xe0, 0, 0]), tsapRemote, tsapLocal, Buffer.from([0, 0])]);
      const tpkt = Buffer.alloc(4);
      tpkt[0] = 3; tpkt.writeUInt16BE(cotp.length + 4, 2);
      socket.write(Buffer.concat([tpkt, cotp]));
    });
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      if (!handshakeDone) {
        if (buffer.length < 4 || buffer[0] !== 3) return;
        const len = buffer.readUInt16BE(2);
        if (buffer.length < len) return;
        if (buffer[4] !== 0xd0) { settle(reject, new Error('رفض PLC اتصال ISO-on-TCP.')); return; }
        buffer = buffer.subarray(len);
        handshakeDone = true;
        // S7comm Read job header (job 0x32, function 0x04 read).
        const items = Object.values(reads);
        const params = Buffer.alloc(2 + items.length * 12);
        params[0] = 0x04; params[1] = items.length;
        items.forEach((item, i) => {
          const base = 2 + i * 12;
          params[base] = 0x12; params[base + 1] = 0x0a; params[base + 2] = 0x10;
          params[base + 3] = 0x83; // DB area
          const db = Number(item.db ?? 1);
          params.writeUInt16BE(db, base + 4);
          const offset = Number(item.offset ?? 0);
          params[base + 6] = (offset >> 16) & 0xff;
          params.writeUInt16BE(offset & 0xffff, base + 7);
          const type = String(item.type || 'int32be');
          const width = type === 'uint16be' ? 2 : type === 'float64be' ? 8 : 4;
          params[base + 9] = width; // length in bytes
          params[base + 10] = 0x00; params[base + 11] = 0x00;
        });
        const header = Buffer.from([0x32, 0x01, 0x00, 0x00, 0x00, 0x00, 0x0c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
        const pdu = Buffer.concat([header, params]);
        const s7tpkt = Buffer.alloc(4);
        s7tpkt[0] = 3; s7tpkt.writeUInt16BE(pdu.length + 4, 2);
        socket.write(Buffer.concat([s7tpkt, pdu]));
        return;
      }
      if (buffer.length < 4 || buffer[0] !== 3) return;
      const len = buffer.readUInt16BE(2);
      if (buffer.length < len) return;
      const response = buffer.subarray(4, len);
      if (response[0] !== 0x32 || response[1] !== 0x03) { settle(reject, new Error('استجابة قراءة S7 غير صالحة.')); return; }
      // Data starts after the 12-byte response header + 4-byte item headers.
      const dataStart = 16;
      const keys = Object.keys(reads);
      const values = {};
      let cursor = dataStart;
      keys.forEach((metric) => {
        const type = String(reads[metric].type || 'int32be');
        const width = type === 'uint16be' ? 2 : type === 'float64be' ? 8 : 4;
        if (cursor + width > response.length) return;
        if (type === 'uint16be') values[metric] = response.readUInt16BE(cursor);
        else if (type === 'float32be') values[metric] = response.readFloatBE(cursor);
        else if (type === 'float64be') values[metric] = response.readDoubleBE(cursor);
        else values[metric] = response.readInt32BE(cursor);
        cursor += width;
      });
      settle(resolve, values);
    });
    socket.on('error', (error) => settle(reject, error));
    socket.on('close', () => { if (!settled) settle(reject, new Error('أُغلق اتصال S7 قبل استلام الاستجابة.')); });
  });
}

export function createS7Connector(config) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 102);
  const source = String(config.source || `s7:${host}`).slice(0, 80);
  const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 2000, 100), 30000);
  const machines = Array.isArray(config.machines) ? config.machines : [];
  if (!machines.length) throw new Error('موصل S7 يحتاج ماكينة واحدة على الأقل في machines.');
  const specs = machines.map((machine, index) => {
    const controllerRef = String(machine.controllerRef || '').trim();
    if (!controllerRef) throw new Error(`ماكينة S7 #${index + 1}: controllerRef مطلوب.`);
    const reads = machine.reads && typeof machine.reads === 'object' ? machine.reads : {};
    if (!Object.keys(reads).length) throw new Error(`ماكينة ${controllerRef}: لا توجد متغيرات معرفة في reads.`);
    return { controllerRef, source: String(machine.source || source).slice(0, 80), reads, statusMap: machine.statusMap ?? null };
  });
  async function pollSpec(spec) {
    const values = await s7ReadVariables({ host, port, rack: config.rack, slot: config.slot }, spec.reads, timeoutMs);
    if (spec.statusMap) {
      const raw = String(values.status);
      if (raw in spec.statusMap) values.status = spec.statusMap[raw];
      else delete values.status;
    }
    return values;
  }
  return createPollingConnector(`s7:${host}:${port}`, specs, pollSpec, config);
}

/**
 * OPC UA bridge adapter. A full OPC UA binary stack (secure channel, session,
 * browse/read, certificates) is intentionally not built into the dependency-free
 * edge gateway. This built-in talks to an OT-side OPC UA→JSON bridge over plain
 * TCP: it sends the node ids as a JSON line and reads one JSON line of values.
 * For direct UA binary, use --connector-module with a real client library on the
 * edge machine instead.
 * Config: { type:'opc-ua-bridge', host, port:4840, nodeIds:[...], machines:[...] }
 */
function opcBridgeRead(config, nodeIds, timeoutMs) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 4840);
  return new Promise((resolve, reject) => {
    let settled = false;
    let buffer = '';
    const socket = net.createConnection({ host, port });
    const settle = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      fn(value);
    };
    const timer = setTimeout(() => settle(reject, new Error(`انتهت مهلة جسر OPC UA من ${host}:${port}`)), timeoutMs);
    socket.setEncoding('utf8');
    socket.on('connect', () => socket.write(`${JSON.stringify({ nodeIds })}\n`));
    socket.on('data', (chunk) => {
      buffer += chunk;
      const newline = buffer.indexOf('\n');
      if (newline === -1) return;
      const line = buffer.slice(0, newline).trim();
      if (!line) return;
      let values;
      try { values = JSON.parse(line); } catch { settle(reject, new Error('استجابة جسر OPC UA غير صالحة.')); return; }
      settle(resolve, values);
    });
    socket.on('error', (error) => settle(reject, error));
    socket.on('close', () => { if (!settled) settle(reject, new Error('أُغلق اتصال جسر OPC UA قبل استلام البيانات.')); });
  });
}

export function createOpcUaBridgeConnector(config) {
  const host = validateHost(config.host);
  const port = validatePort(config.port, 4840);
  const source = String(config.source || `opc-ua-bridge:${host}`).slice(0, 80);
  const timeoutMs = Math.min(Math.max(Number(config.timeoutMs) || 2000, 100), 30000);
  const nodeIds = Array.isArray(config.nodeIds) ? config.nodeIds : [];
  const machines = Array.isArray(config.machines) ? config.machines : [];
  if (!machines.length) throw new Error('موصل OPC UA bridge يحتاج ماكينة واحدة على الأقل في machines.');
  const specs = machines.map((machine, index) => {
    const controllerRef = String(machine.controllerRef || '').trim();
    if (!controllerRef) throw new Error(`ماكينة OPC UA #${index + 1}: controllerRef مطلوب.`);
    const nodes = machine.nodeIds && typeof machine.nodeIds === 'object' ? machine.nodeIds : {};
    if (!Object.keys(nodes).length) throw new Error(`ماكينة ${controllerRef}: لا توجد عقد معرفة في nodeIds.`);
    return { controllerRef, source: String(machine.source || source).slice(0, 80), nodes };
  });
  async function pollSpec(spec) {
    const ids = Object.values(spec.nodes);
    const values = await opcBridgeRead({ host, port }, ids.length ? ids : nodeIds, timeoutMs);
    const result = {};
    for (const [metric, nodeId] of Object.entries(spec.nodes)) {
      if (Object.prototype.hasOwnProperty.call(values, nodeId)) result[metric] = values[nodeId];
      else if (Object.prototype.hasOwnProperty.call(values, metric)) result[metric] = values[metric];
    }
    if (!Object.keys(result).length) throw new Error(`لم يُعثر على قيم لعقد OPC UA (${spec.controllerRef}).`);
    return result;
  }
  return createPollingConnector(`opc-ua-bridge:${host}:${port}`, specs, pollSpec, config);
}

const BUILT_IN = new Map([
  ['modbus-tcp', createModbusTcpConnector],
  ['mqtt', createMqttConnector],
  ['s7', createS7Connector],
  ['opc-ua-bridge', createOpcUaBridgeConnector],
]);

/**
 * Builds connectors from the JSON config:
 *   { connectors: [ { type: 'modbus-tcp', ... }, ... ] }
 * `onEvents(events)` receives the event inputs produced by every poll.
 * Unknown types are rejected unless a custom module registered them.
 */
export async function createConnectors(config, options = {}) {
  const list = Array.isArray(config?.connectors) ? config.connectors : [];
  const registry = new Map(BUILT_IN);
  if (options.modulePath) {
    const custom = await import(new URL(`file://${String(options.modulePath).replace(/\\/g, '/')}`).href);
    if (typeof custom.createConnector === 'function') {
      // A custom module serves every type it recognizes through one factory.
      registry.set('custom', (cfg) => custom.createConnector(cfg));
    }
  }
  return list.map((entry, index) => {
    const type = String(entry?.type || '').trim();
    const factory = registry.get(type) ?? (registry.get('custom') && type ? registry.get('custom') : null);
    if (!factory) {
      throw new Error(`نوع الموصل «${type}» غير معروف (#${index + 1}) — الأنواع المدمجة: ${[...BUILT_IN.keys()].join(', ')}، أو استخدم --connector-module.`);
    }
    return factory({ ...entry, onEvents: options.onEvents });
  });
}
