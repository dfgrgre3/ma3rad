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

const BUILT_IN = new Map([
  ['modbus-tcp', createModbusTcpConnector],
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
