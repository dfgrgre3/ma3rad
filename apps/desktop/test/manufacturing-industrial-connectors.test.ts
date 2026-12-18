import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
// @ts-expect-error JavaScript connector module does not ship a declaration file
import { createConnectors, createMqttConnector, createS7Connector, createOpcUaBridgeConnector } from '../scripts/machine-connectors.mjs';

function listen(server: net.Server): Promise<number> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve((server.address() as net.AddressInfo).port)));
}
function close(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

test('MQTT connector subscribes to topics and maps published JSON payloads', async () => {
  let sawConnect = false;
  let sawSubscribe = false;
  const server = net.createServer((socket) => {
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      const bytes = buffer;
      if (bytes.length < 2) return;
      let length = 0; let multiplier = 1; let index = 1; let digit;
      do { digit = bytes[index++]; length += (digit & 0x7f) * multiplier; multiplier *= 128; } while (digit & 0x80);
      if (bytes.length < index + length) return;
      const type = bytes[0] >> 4;
      buffer = Buffer.alloc(0);
      if (type === 1) {
        sawConnect = true;
        socket.write(Buffer.from([0x20, 0x02, 0x00, 0x00])); // CONNACK
      } else if (type === 8) {
        sawSubscribe = true;
        socket.write(Buffer.from([0x90, 0x03, 0x00, 0x01, 0x00])); // SUBACK
        const topic = Buffer.from('factory/line1/qty', 'utf8');
        const payload = Buffer.from(JSON.stringify({ producedQty: 725, status: 'RUNNING' }), 'utf8');
        const variable = Buffer.concat([
          Buffer.from([topic.length >>> 8, topic.length & 0xff]), topic, payload,
        ]);
        socket.write(Buffer.concat([Buffer.from([0x30]), Buffer.from([variable.length]), variable]));
      }
    });
    socket.on('error', () => undefined);
  });
  const port = await listen(server);
  try {
    const connector = createMqttConnector({
      host: '127.0.0.1', port, intervalMs: 5000, timeoutMs: 2000,
      machines: [{ controllerRef: 'MQTT-01', topics: { producedQty: 'factory/line1/qty', status: 'factory/line1/qty' } }],
    });
    const events = await connector.poll();
    assert.equal(events.length, 1);
    assert.equal(events[0].controllerRef, 'MQTT-01');
    assert.equal(events[0].eventType, 'PRODUCTION');
    assert.equal(events[0].producedQty, 725);
    assert.equal(events[0].status, 'RUNNING');
    assert.ok(sawConnect && sawSubscribe);
    // Change detection: identical payload yields no duplicate event.
    assert.deepEqual(await connector.poll(), []);
  } finally {
    await close(server);
  }
});

test('S7 connector performs ISO-on-TCP handshake and decodes DB values', async () => {
  let sawHandshake = false;
  const server = net.createServer((socket) => {
    let stage = 0;
    socket.on('data', (data) => {
      if (stage === 0) {
        sawHandshake = data.length > 7 && data[4] === 0x16;
        const cc = Buffer.from([0xd0, 0x00, 0, 0, 0, 0, 0, 0]);
        const tpkt = Buffer.alloc(4); tpkt[0] = 3; tpkt.writeUInt16BE(cc.length + 4, 2);
        socket.write(Buffer.concat([tpkt, cc]));
        stage = 1;
        return;
      }
      // Read response: header + 4-byte data for one int32 item.
      const payload = Buffer.alloc(20);
      payload[0] = 0x32; payload[1] = 0x03;
      payload.writeInt32BE(990, 16);
      const tpkt = Buffer.alloc(4); tpkt[0] = 3; tpkt.writeUInt16BE(payload.length + 4, 2);
      socket.write(Buffer.concat([tpkt, payload]));
    });
    socket.on('error', () => undefined);
  });
  const port = await listen(server);
  try {
    const connector = createS7Connector({
      host: '127.0.0.1', port, timeoutMs: 2000, rack: 0, slot: 0,
      machines: [{ controllerRef: 'S7-01', reads: { producedQty: { db: 1, offset: 0, type: 'int32be' } } }],
    });
    const events = await connector.poll();
    assert.equal(events.length, 1);
    assert.equal(events[0].producedQty, 990);
    assert.ok(sawHandshake, 'COTP connect request must be sent');
  } finally {
    await close(server);
  }
});

test('OPC UA bridge connector reads JSON line values', async () => {
  const server = net.createServer((socket) => {
    socket.setEncoding('utf8');
    socket.on('data', (chunk) => {
      const request = JSON.parse(String(chunk).trim());
      assert.deepEqual(request.nodeIds, ['ns=3;s=Line1/Qty']);
      socket.write(`${JSON.stringify({ 'ns=3;s=Line1/Qty': 42 })}\n`);
    });
    socket.on('error', () => undefined);
  });
  const port = await listen(server);
  try {
    const connector = createOpcUaBridgeConnector({
      host: '127.0.0.1', port, timeoutMs: 2000,
      machines: [{ controllerRef: 'OPC-01', nodeIds: { producedQty: 'ns=3;s=Line1/Qty' } }],
    });
    const events = await connector.poll();
    assert.equal(events.length, 1);
    assert.equal(events[0].producedQty, 42);
  } finally {
    await close(server);
  }
});

test('new protocols are recognized by createConnectors and unknown types still fail', async () => {
  const config = { connectors: [
    { type: 'mqtt', host: '127.0.0.1', machines: [{ controllerRef: 'a', topics: { qty: 't' } }] },
    { type: 's7', host: '127.0.0.1', machines: [{ controllerRef: 'b', reads: { qty: { db: 1, offset: 0 } } }] },
    { type: 'opc-ua-bridge', host: '127.0.0.1', machines: [{ controllerRef: 'c', nodeIds: { qty: 'n' } }] },
  ] };
  const connectors = await createConnectors(config);
  assert.deepEqual(connectors.map((c: any) => c.name).sort(), [
    'mqtt:127.0.0.1:1883', 'opc-ua-bridge:127.0.0.1:4840', 's7:127.0.0.1:102',
  ]);
  await assert.rejects(createConnectors({ connectors: [{ type: 'unknown-protocol' }] }), /نوع الموصل/);
});
