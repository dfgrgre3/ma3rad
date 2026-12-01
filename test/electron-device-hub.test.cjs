const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const {
  parseAdmsLine,
  registerDeviceHubHandlers,
} = require('../electron/deviceHub');

test('parseAdmsLine parses ZKTeco/Anviz attendance records', () => {
  const punch = parseAdmsLine('PIN=10001\tState=0\tVerifyMode=1\tInOutMode=0\tWorkCode=0\tTimestamp=2026-01-15 08:30:00');
  assert.equal(punch.employeeCode, '10001');
  assert.equal(punch.deviceTimestamp, '2026-01-15T08:30:00');
  assert.equal(punch.deviceEventType, 'CHECK_IN');
  assert.ok(punch.rawData.includes('PIN=10001'));
});

test('parseAdmsLine maps InOutMode 1 to CHECK_OUT', () => {
  const punch = parseAdmsLine('PIN=42\tState=0\tVerifyMode=15\tInOutMode=1\tWorkCode=0\tTimestamp=2026-01-15 17:05:00');
  assert.equal(punch.deviceEventType, 'CHECK_OUT');
  assert.equal(punch.employeeCode, '42');
});

test('parseAdmsLine ignores handshake and non-attendance lines', () => {
  assert.equal(parseAdmsLine('GET OPTION FROM: ALL'), null);
  assert.equal(parseAdmsLine('INFO'), null);
  assert.equal(parseAdmsLine('ERROR: unsupported command'), null);
  assert.equal(parseAdmsLine('PIN=1'), null);
  assert.equal(parseAdmsLine(''), null);
});

test('device hub start/stop/status handlers over a real TCP socket', async (t) => {
  // Fake ADMS device: accept connection, send one attendance line.
  const received = [];
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    socket.on('data', () => {
      socket.write('PIN=EMP007\tState=0\tVerifyMode=1\tInOutMode=0\tWorkCode=0\tTimestamp=2026-01-15 09:00:00\n');
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;

  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn) };
  const validateIpcSender = () => true;
  const sendToAll = (channel, payload) => received.push({ channel, payload });
  registerDeviceHubHandlers({ ipcMain, validateIpcSender, sendToAll });

  const event = { senderFrame: { url: 'app://index.html' } };
  const start = await handlers.get('devices:hub-start')(event, {
    key: 'hr:test-device', host: '127.0.0.1', port, protocol: 'adms-tcp',
  });
  assert.equal(start.ok, true);

  // Wait for punch delivery.
  await new Promise((resolve) => {
    const check = () => (received.length ? resolve() : setTimeout(check, 25));
    check();
  });
  assert.equal(received[0].channel, 'devices:punch');
  assert.equal(received[0].payload.key, 'hr:test-device');
  assert.equal(received[0].payload.punch.employeeCode, 'EMP007');
  assert.equal(received[0].payload.punch.deviceEventType, 'CHECK_IN');

  const status = await handlers.get('devices:hub-status')(event);
  assert.equal(status.ok, true);
  const conn = status.connections.find((c) => c.key === 'hr:test-device');
  assert.equal(conn.status, 'CONNECTED');
  assert.ok(conn.punchesReceived >= 1);

  const stop = await handlers.get('devices:hub-stop')(event, { key: 'hr:test-device' });
  assert.equal(stop.ok, true);
  server.close();
});

test('device hub rejects invalid protocol and missing host', async () => {
  const handlers = new Map();
  const ipcMain = { handle: (name, fn) => handlers.set(name, fn) };
  registerDeviceHubHandlers({ ipcMain, validateIpcSender: () => true, sendToAll: () => {} });
  const event = {};
  const badProtocol = await handlers.get('devices:hub-start')(event, { key: 'k', host: '1.2.3.4', protocol: 'telnet' });
  assert.equal(badProtocol.ok, false);
  const noHost = await handlers.get('devices:hub-start')(event, { key: 'k', host: '', protocol: 'adms-tcp' });
  assert.equal(noHost.ok, false);
});
