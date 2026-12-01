const net = require('net');
const http = require('http');
const https = require('https');

/**
 * Live device bridge for attendance terminals.
 *
 * Supported transports (covers the protocols used by ZKTeco, Anviz, Suprema
 * push mode and most LAN fingerprint/face/card terminals):
 *   - 'adms-tcp'  : persistent TCP socket; device pushes ADMS attendance
 *                   records (PIN=..\tState=..\tVerifyMode=..\tInOutMode=..
 *                   \tWorkCode=..\tTimestamp=YYYY-MM-DD HH:MM:SS).
 *   - 'adms-http' : polls an HTTP(S) endpoint that returns the same ADMS
 *                   attendance lines (one per line) — for devices/firmware
 *                   that expose records over HTTP instead of a socket.
 *   - 'raw-tcp'   : persistent TCP socket emitting each non-empty line as a
 *                   raw punch payload (for terminals with simple text output).
 *   - 'serial'    : USB/RS-232 serial port (COMx / /dev/ttyUSBx) — the most
 *                   common wiring for standalone fingerprint terminals.
 *                   ADMS lines are parsed; other lines pass through raw.
 *
 * Punches are forwarded to the renderer as 'devices:punch' events; the HR
 * layer dedupes and resolves employees, so replays are safe.
 */

const DEFAULT_ADMS_PORT = 4370;
const RECONNECT_BASE_MS = 3000;
const RECONNECT_MAX_MS = 60000;
const HTTP_DEFAULT_INTERVAL_MS = 30000;
const MAX_LINE_LENGTH = 4096;

const connections = new Map(); // key -> connection state

function parseAdmsLine(line) {
  const text = String(line || '').trim();
  if (!text || text.startsWith('GET ') || text.startsWith('INFO ') || text.startsWith('OK') || text.startsWith('ERROR')) {
    return null;
  }
  // ADMS attendance record: PIN=.. STATE=.. VERIFYMODE=.. INOUTMODE=.. WORKCODE=.. TIMESTAMP=..
  if (!/PIN=/i.test(text) || !/TIMESTAMP=/i.test(text)) return null;
  const fields = {};
  for (const part of text.split(/\t|\s{2,}/)) {
    const eq = part.indexOf('=');
    if (eq > 0) fields[part.slice(0, eq).trim().toUpperCase()] = part.slice(eq + 1).trim();
  }
  const pin = fields.PIN || fields.ID || fields.USERID || '';
  const timestamp = fields.TIMESTAMP || '';
  if (!pin || !timestamp) return null;
  const inOut = fields.INOUTMODE ?? fields.STATE ?? '';
  const state = String(fields.STATE ?? '');
  // InOutMode: 0=check-in, 1=check-out, 2=break-out, 3=break-in, 4=unknown
  let eventType = 'UNKNOWN';
  if (inOut === '0') eventType = 'CHECK_IN';
  else if (inOut === '1') eventType = 'CHECK_OUT';
  else if (inOut === '2') eventType = 'BREAK_START';
  else if (inOut === '3') eventType = 'BREAK_END';
  else if (state === '1') eventType = 'CHECK_IN';
  else if (state === '0' && !inOut) eventType = 'CHECK_OUT';
  const iso = timestamp.replace(' ', 'T');
  return {
    employeeCode: pin,
    deviceTimestamp: /T\d{2}:\d{2}/.test(iso) ? iso : timestamp,
    deviceEventType: eventType,
    rawData: text.slice(0, MAX_LINE_LENGTH),
  };
}

function parseJsonPunch(item) {
  if (!item || typeof item !== 'object') return null;
  const employeeCode = item.pin ?? item.employeeCode ?? item.user ?? item.cardNo ?? null;
  const deviceTimestamp = item.timestamp ?? item.time ?? item.datetime ?? item.punchTime ?? null;
  if (!deviceTimestamp) return null;
  const rawState = String(item.state ?? item.inout ?? item.event ?? '');
  let eventType = 'UNKNOWN';
  if (['0', 'CHECK_IN', 'IN'].includes(rawState)) eventType = 'CHECK_IN';
  else if (['1', 'CHECK_OUT', 'OUT'].includes(rawState)) eventType = 'CHECK_OUT';
  else if (['2', 'BREAK_START'].includes(rawState)) eventType = 'BREAK_START';
  else if (['3', 'BREAK_END'].includes(rawState)) eventType = 'BREAK_END';
  return {
    employeeCode: employeeCode != null ? String(employeeCode) : null,
    deviceTimestamp: String(deviceTimestamp).replace(' ', 'T'),
    deviceEventType: eventType,
    rawData: JSON.stringify(item).slice(0, MAX_LINE_LENGTH),
  };
}

function emitPunch(send, key, punch) {
  if (!send || !punch) return;
  try {
    send('devices:punch', { key, punch });
  } catch { /* renderer may be reloading */ }
}

function normalizePunchLine(line, protocol) {
  const text = String(line || '').trim();
  if (!text) return null;
  if (protocol === 'adms-tcp' || protocol === 'adms-http') {
    return parseAdmsLine(text);
  }
  if (protocol === 'json-http') {
    try { return parseJsonPunch(JSON.parse(text)); } catch { return null; }
  }
  if (protocol === 'raw-tcp' || protocol === 'serial') {
    // Try ADMS first (many USB terminals emit ADMS records), then fall back
    // to a raw line so nothing is silently dropped.
    const adms = parseAdmsLine(text);
    if (adms) return adms;
    return {
      employeeCode: /^[\w\-]{1,32}$/.test(text) ? text : null,
      deviceTimestamp: null,
      deviceEventType: 'UNKNOWN',
      rawData: text.slice(0, MAX_LINE_LENGTH),
    };
  }
  // Unknown protocol: forward the raw line so nothing is silently dropped.
  return {
    employeeCode: /^[\w\-]{1,32}$/.test(text) ? text : null,
    deviceTimestamp: null,
    deviceEventType: 'UNKNOWN',
    rawData: text.slice(0, MAX_LINE_LENGTH),
  };
}

function startTcpConnection(key, config, send) {
  const state = connections.get(key);
  if (!state || state.transport !== 'tcp') return;
  let buffer = '';
  let reconnectAttempts = 0;

  const scheduleReconnect = () => {
    if (!connections.has(key)) return;
    reconnectAttempts += 1;
    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts - 1), RECONNECT_MAX_MS);
    state.status = 'RECONNECTING';
    state.lastError = `إعادة المحاولة خلال ${Math.round(delay / 1000)}ث`;
    state.reconnectTimer = setTimeout(() => {
      if (connections.has(key)) open();
    }, delay);
  };

  const open = () => {
    const socket = new net.Socket();
    state.socket = socket;
    socket.setNoDelay(true);
    socket.setEncoding('utf8');

    socket.on('connect', () => {
      reconnectAttempts = 0;
      state.status = 'CONNECTED';
      state.lastError = null;
      state.connectedAt = new Date().toISOString();
      // ADMS devices often wait for a hello; send a benign option query.
      if (config.protocol === 'adms-tcp') {
        try { socket.write('GET OPTION FROM: ALL\n'); } catch { /* ignore */ }
      }
    });

    socket.on('data', (chunk) => {
      buffer += chunk;
      let idx;
      while ((idx = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 1);
        if (line.length > MAX_LINE_LENGTH) continue;
        const punch = normalizePunchLine(line, config.protocol);
        if (punch && punch.deviceTimestamp) emitPunch(send, key, punch);
        else if (punch && config.protocol === 'raw-tcp') emitPunch(send, key, punch);
      }
      if (buffer.length > MAX_LINE_LENGTH * 4) buffer = buffer.slice(-MAX_LINE_LENGTH);
    });

    socket.on('error', (err) => {
      state.status = 'ERROR';
      state.lastError = err?.message || 'خطأ اتصال';
    });

    socket.on('close', () => {
      if (state.socket === socket) state.socket = null;
      if (connections.has(key)) scheduleReconnect();
    });

    socket.connect({ host: config.host, port: config.port || DEFAULT_ADMS_PORT });
  };

  open();
}

let SerialPortClass = null;
let ReadlineParserClass = null;
function loadSerial() {
  if (SerialPortClass) return true;
  try {
    const sp = require('serialport');
    const parser = require('@serialport/parser-readline');
    SerialPortClass = sp.SerialPort;
    ReadlineParserClass = parser.ReadlineParser;
    return !!SerialPortClass && !!ReadlineParserClass;
  } catch {
    return false;
  }
}

function startSerialConnection(key, config, send) {
  const state = connections.get(key);
  if (!state || state.transport !== 'serial') return;
  if (!loadSerial()) {
    state.status = 'ERROR';
    state.lastError = 'مكتبة serialport غير متوفرة — أعد تثبيت اعتماديات التطبيق.';
    return;
  }
  const devicePath = String(config.host || '').trim();
  const baudRate = Math.min(4000000, Math.max(300, Number(config.port) || 9600));
  const port = new SerialPortClass({ path: devicePath, baudRate, autoOpen: false });
  state.serialPort = port;
  let reconnectAttempts = 0;

  const scheduleReconnect = () => {
    if (!connections.has(key)) return;
    reconnectAttempts += 1;
    const delay = Math.min(RECONNECT_BASE_MS * Math.pow(2, reconnectAttempts - 1), RECONNECT_MAX_MS);
    state.status = 'RECONNECTING';
    state.lastError = `إعادة المحاولة خلال ${Math.round(delay / 1000)}ث`;
    state.reconnectTimer = setTimeout(() => {
      if (connections.has(key)) openPort();
    }, delay);
  };

  const openPort = () => {
    port.open((err) => {
      if (err) {
        state.status = 'ERROR';
        state.lastError = err?.message || 'تعذر فتح المنفذ التسلسلي';
        scheduleReconnect();
        return;
      }
      reconnectAttempts = 0;
      state.status = 'CONNECTED';
      state.lastError = null;
      state.connectedAt = new Date().toISOString();
    });
  };

  port.on('error', (err) => {
    state.status = 'ERROR';
    state.lastError = err?.message || 'خطأ منفذ تسلسلي';
  });

  port.on('close', () => {
    if (state.serialPort === port) state.serialPort = null;
    if (connections.has(key)) scheduleReconnect();
  });

  const lineParser = port.pipe(new ReadlineParserClass({ delimiter: '\n' }));
  lineParser.on('data', (line) => {
    if (String(line).length > MAX_LINE_LENGTH) return;
    const punch = normalizePunchLine(line, 'serial');
    if (punch) emitPunch(send, key, punch);
  });

  openPort();
}

function startHttpPolling(key, config, send) {
  const state = connections.get(key);
  if (!state || state.transport !== 'http') return;
  const interval = Math.max(5000, Number(config.intervalMs) || HTTP_DEFAULT_INTERVAL_MS);
  const path = config.path || '/';
  const useHttps = config.protocol === 'adms-https';

  const tick = () => {
    if (!connections.has(key)) return;
    const url = `${useHttps ? 'https' : 'http'}://${config.host}:${config.port || (useHttps ? 443 : 80)}${path}`;
    const client = useHttps ? https : http;
    const req = client.get(url, { timeout: 10000 }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (c) => { body += c; if (body.length > 1024 * 1024) req.destroy(); });
      res.on('end', () => {
        state.status = res.statusCode >= 200 && res.statusCode < 300 ? 'CONNECTED' : 'ERROR';
        state.lastError = res.statusCode >= 400 ? `HTTP ${res.statusCode}` : null;
        state.lastPollAt = new Date().toISOString();
        const trimmed = body.trim();
        if (!trimmed) return;
        try {
          const parsed = JSON.parse(trimmed);
          const items = Array.isArray(parsed) ? parsed : (parsed.records || parsed.data || parsed.punches || []);
          if (Array.isArray(items)) {
            for (const item of items) {
              const punch = parseJsonPunch(item);
              if (punch) emitPunch(send, key, punch);
            }
            return;
          }
        } catch { /* not JSON — fall through to line parsing */ }
        for (const line of trimmed.split(/\r?\n/)) {
          const punch = normalizePunchLine(line, 'adms-http');
          if (punch && punch.deviceTimestamp) emitPunch(send, key, punch);
        }
      });
    });
    req.on('timeout', () => { req.destroy(); state.status = 'ERROR'; state.lastError = 'مهلة HTTP'; });
    req.on('error', (err) => {
      state.status = 'ERROR';
      state.lastError = err?.message || 'خطأ HTTP';
    });
  };

  tick();
  state.timer = setInterval(tick, interval);
}

function startConnection(key, config, send) {
  stopConnection(key);
  const isHttp = config.protocol === 'adms-http' || config.protocol === 'adms-https' || config.protocol === 'json-http';
  const isSerial = config.protocol === 'serial';
  const state = {
    key,
    transport: isHttp ? 'http' : isSerial ? 'serial' : 'tcp',
    status: 'CONNECTING',
    lastError: null,
    connectedAt: null,
    lastPollAt: null,
    startedAt: new Date().toISOString(),
    punchesReceived: 0,
    timer: null,
    reconnectTimer: null,
    socket: null,
  };
  connections.set(key, state);
  const wrappedSend = (channel, payload) => {
    state.punchesReceived += 1;
    send(channel, payload);
  };
  if (isHttp) startHttpPolling(key, config, wrappedSend);
  else if (isSerial) startSerialConnection(key, config, wrappedSend);
  else startTcpConnection(key, config, wrappedSend);
}

function stopConnection(key) {
  const state = connections.get(key);
  if (!state) return false;
  connections.delete(key);
  if (state.timer) clearInterval(state.timer);
  if (state.reconnectTimer) clearTimeout(state.reconnectTimer);
  if (state.socket) {
    try { state.socket.destroy(); } catch { /* already closed */ }
    state.socket = null;
  }
  if (state.serialPort) {
    try { state.serialPort.close(); } catch { /* already closed */ }
    state.serialPort = null;
  }
  return true;
}

function listConnections() {
  return [...connections.values()].map((s) => ({
    key: s.key,
    transport: s.transport,
    status: s.status,
    lastError: s.lastError,
    connectedAt: s.connectedAt,
    lastPollAt: s.lastPollAt,
    startedAt: s.startedAt,
    punchesReceived: s.punchesReceived,
  }));
}

function stopAll() {
  for (const key of [...connections.keys()]) stopConnection(key);
}

function registerDeviceHubHandlers({ ipcMain, validateIpcSender, sendToAll }) {
  ipcMain.handle('devices:hub-start', (event, payload) => {
    if (!validateIpcSender(event)) return { ok: false, error: 'غير مصرح' };
    const key = String(payload?.key || '').trim();
    const host = String(payload?.host || '').trim();
    const protocol = String(payload?.protocol || 'adms-tcp');
    if (!key || key.length > 128) return { ok: false, error: 'معرّف الجهاز مطلوب' };
    if (!host || host.length > 253) return { ok: false, error: 'عنوان الجهاز مطلوب' };
    if (!['adms-tcp', 'adms-http', 'adms-https', 'raw-tcp', 'json-http', 'serial'].includes(protocol)) {
      return { ok: false, error: 'بروتوكول غير مدعوم' };
    }
    const isSerial = protocol === 'serial';
    const defaultPort = isSerial ? 9600 : protocol.startsWith('adms-http') || protocol === 'json-http' ? 80 : DEFAULT_ADMS_PORT;
    const rawPort = Number(payload?.port);
    const port = isSerial
      ? Math.min(4000000, Math.max(300, rawPort || 9600))
      : Math.min(65535, Math.max(1, rawPort || defaultPort));
    startConnection(key, {
      host, port, protocol,
      path: typeof payload?.path === 'string' ? payload.path.slice(0, 512) : undefined,
      intervalMs: Number(payload?.intervalMs) || undefined,
    }, (channel, data) => {
      try { sendToAll?.(channel, data); } catch { /* window reloading */ }
    });
    return { ok: true };
  });

  ipcMain.handle('devices:hub-stop', (event, payload) => {
    if (!validateIpcSender(event)) return { ok: false, error: 'غير مصرح' };
    return { ok: stopConnection(String(payload?.key || '')) };
  });

  ipcMain.handle('devices:hub-status', (event) => {
    if (!validateIpcSender(event)) return { ok: false, error: 'غير مصرح' };
    return { ok: true, connections: listConnections() };
  });

  ipcMain.handle('devices:list-serial-ports', async (event) => {
    if (!validateIpcSender(event)) return { ok: false, error: 'غير مصرح' };
    if (!loadSerial()) return { ok: false, error: 'مكتبة serialport غير متوفرة.', ports: [] };
    try {
      const ports = await SerialPortClass.list();
      return {
        ok: true,
        ports: ports.map((p) => ({
          path: p.path,
          manufacturer: p.manufacturer || null,
          serialNumber: p.serialNumber || null,
          vendorId: p.vendorId || null,
          productId: p.productId || null,
        })),
      };
    } catch (err) {
      return { ok: false, error: err?.message || 'تعذر سرد المنافذ', ports: [] };
    }
  });
}

module.exports = {
  registerDeviceHubHandlers,
  stopAll,
  parseAdmsLine,
};
