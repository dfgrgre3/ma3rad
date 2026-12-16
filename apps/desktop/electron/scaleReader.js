'use strict';

/**
 * Electronic scale reader (serial/RS-232/USB-serial or TCP).
 *
 * Parses the common "continuous output" ASCII formats (e.g. "ST,GS,  1.250kg",
 * "US,GS,+0.020 kg", bare "  1.25 kg", frames wrapped in STX/ETX) and returns a
 * STABLE weight in kilograms. Stability = the device's own ST flag, or N identical
 * consecutive readings when the device sends no flag.
 *
 * Verified only against synthetic frames in test/electron-scale-reader.test.cjs;
 * each scale model/firmware must be validated on the real device before being
 * listed as supported.
 */

const net = require('node:net');

const TO_KG = { kg: 1, g: 0.001, lb: 0.45359237, oz: 0.028349523125 };
// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0b-\x1f\x7f]/g;

/** @returns {{ weightKg: number, stable: boolean|null, unit: string } | null} stable=null when the device gives no flag */
function parseScaleLine(raw, defaultUnit = 'kg') {
  const line = String(raw).replace(CONTROL, ' ').trim();
  if (!line) return null;
  const m = /([+-]?\s?\d+(?:[.,]\d+)?)\s*(kg|g|lb|oz)?\b/i.exec(line);
  if (!m) return null;
  const value = Number(m[1].replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(value)) return null;
  const unit = (m[2] || defaultUnit).toLowerCase();
  if (!(unit in TO_KG)) return null;
  const head = line.slice(0, m.index).toUpperCase();
  let stable = null;
  if (/(^|[\s,])ST([\s,]|$)/.test(head)) stable = true;
  else if (/(^|[\s,])(US|\?|M|MOTION)([\s,]|$)/.test(head) || /[?]/.test(line)) stable = false;
  return { weightKg: Math.round(value * TO_KG[unit] * 1e6) / 1e6, stable, unit };
}

/**
 * Consumes a byte stream and resolves with the first stable reading.
 * @param {import('node:stream').Readable|import('node:events').EventEmitter} stream emits 'data'
 */
function collectStableWeight(stream, { timeoutMs = 5000, requiredRepeats = 3, defaultUnit = 'kg', minWeightKg = 0 } = {}) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    let last = null;
    let repeats = 0;
    let lastSeen = null;
    const done = (fn, value) => { clearTimeout(timer); stream.removeListener('data', onData); fn(value); };
    const timer = setTimeout(() => done(reject, new Error(
      lastSeen ? 'الوزن غير مستقر — أعد المحاولة بعد ثبات الحمولة.' : 'لم تصل قراءة من الميزان خلال المهلة.')), timeoutMs);

    const onData = (chunk) => {
      buffer += chunk.toString('latin1');
      // eslint-disable-next-line no-control-regex
      const parts = buffer.split(/[\r\n\x03]+/);
      buffer = parts.pop() ?? '';
      if (buffer.length > 512) buffer = '';
      for (const part of parts) {
        const reading = parseScaleLine(part, defaultUnit);
        if (!reading) continue;
        lastSeen = reading;
        if (reading.weightKg < minWeightKg) { last = null; repeats = 0; continue; }
        if (reading.stable === true) return done(resolve, { ...reading, stable: true });
        if (reading.stable === false) { last = null; repeats = 0; continue; }
        repeats = last === reading.weightKg ? repeats + 1 : 1;
        last = reading.weightKg;
        if (repeats >= requiredRepeats) return done(resolve, { ...reading, stable: true });
      }
    };
    stream.on('data', onData);
    stream.once?.('error', (e) => done(reject, e));
    stream.once?.('close', () => { if (lastSeen === null) done(reject, new Error('انقطع الاتصال بالميزان.')); });
  });
}

function loadSerial() {
  try { return require('serialport').SerialPort; } catch {
    throw new Error('مكتبة serialport غير متوفرة — أعد تثبيت اعتماديات التطبيق.');
  }
}

/**
 * Opens the configured transport, reads one stable weight, always closes.
 * @param {Record<string, any>} [config]
 * @param {{ openStream?: (cfg: Record<string, any>) => Promise<any> }} [deps]
 */
async function readStableWeight(config = {}, { openStream } = {}) {
  const opts = {
    timeoutMs: Math.min(30000, Math.max(500, Number(config.timeoutMs) || 5000)),
    requiredRepeats: Math.min(10, Math.max(2, Number(config.requiredRepeats) || 3)),
    defaultUnit: config.defaultUnit || 'kg',
    minWeightKg: Number(config.minWeightKg) || 0,
  };
  let stream;
  let close = () => {};
  if (openStream) {
    stream = await openStream(config);
    close = () => stream.destroy?.();
  } else if (config.transport === 'tcp') {
    const port = Number(config.port);
    if (!config.host || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('عنوان الميزان أو المنفذ غير صالح.');
    stream = net.connect({ host: String(config.host), port });
    close = () => stream.destroy();
  } else if (config.transport === 'serial') {
    const SerialPort = loadSerial();
    if (!config.path) throw new Error('منفذ الميزان التسلسلي غير محدد.');
    stream = new SerialPort({
      path: String(config.path), baudRate: Number(config.baudRate) || 9600,
      dataBits: /** @type {5 | 6 | 7 | 8} */ (Number(config.dataBits) || 8), parity: config.parity || 'none', stopBits: /** @type {1 | 1.5 | 2} */ (Number(config.stopBits) || 1),
    });
    close = () => { try { if (stream.isOpen) stream.close(); } catch { /* already closed */ } };
  } else {
    throw new Error('نوع اتصال الميزان غير مدعوم (serial أو tcp).');
  }
  try {
    // A scale that only answers a poll command (e.g. "W\r\n") gets it once the port is open.
    if (config.pollCommand && stream.write) {
      const cmd = String(config.pollCommand).replace(/\\r/g, '\r').replace(/\\n/g, '\n');
      setTimeout(() => stream.write(cmd), 50);
    }
    return await collectStableWeight(stream, opts);
  } finally {
    close();
  }
}

function registerScaleHandlers({ ipcMain, validateIpcSender }) {
  ipcMain.handle('scale:read', async (event, config) => {
    validateIpcSender(event);
    try {
      const r = await readStableWeight(config || {});
      return { ok: true, weightKg: r.weightKg, stable: true };
    } catch (error) {
      return { ok: false, error: error?.message || String(error) };
    }
  });
}

module.exports = { parseScaleLine, collectStableWeight, readStableWeight, registerScaleHandlers };
