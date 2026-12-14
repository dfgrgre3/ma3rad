import './integration.setup.ts';
import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  printKitchenTicketsByStation,
  printKitchenModificationTicket,
  resolveKotPrinterOptions,
  isNetworkPrinterTarget,
  usesDriverForTarget,
} from '../src/services/domains/restaurant/kitchenTicketPrinter.ts';

const g = globalThis as any;
const stations = [
  { id: 's1', name: 'مطبخ ساخن', printerTarget: '192.168.1.50', isActive: true },
  { id: 's2', name: 'بار', printerTarget: 'USB-Printer', isActive: true },
];
const input = {
  orderNumber: 'R-1', serviceMode: 'DINE_IN', tableName: '5', stations,
  items: [
    { productName: 'برجر دجاج', quantity: 2, kitchenStationId: 's1', notes: 'بدون بصل' },
    { productName: 'عصير', quantity: 1, kitchenStationId: 's2' },
  ],
};

afterEach(() => { delete g.window; });

test('driver Arabic mode applies to system printers only, never TCP9100 targets', () => {
  assert.equal(isNetworkPrinterTarget('192.168.1.50'), true);
  assert.equal(isNetworkPrinterTarget('tcp://10.0.0.7:9100'), true);
  assert.equal(isNetworkPrinterTarget('USB-Printer'), false);
  assert.equal(usesDriverForTarget('USB-Printer', 'driver'), true, 'spooler printer takes the HTML driver path');
  assert.equal(usesDriverForTarget('192.168.1.50', 'driver'), false, 'network printer has no driver path and stays raw');
  assert.equal(usesDriverForTarget('USB-Printer', 'printer'), false, 'printer mode stays raw everywhere');
});

test('resolveKotPrinterOptions builds the preload options object', () => {
  assert.deepEqual(resolveKotPrinterOptions('192.168.1.50').options, { transport: 'network', host: '192.168.1.50', port: 9100 });
  assert.deepEqual(resolveKotPrinterOptions('tcp://10.0.0.7:9100').options, { transport: 'network', host: '10.0.0.7', port: 9100 });
  assert.deepEqual(resolveKotPrinterOptions('USB-Printer').options, { transport: 'system' });
});

test('network station gets an options object, never a boolean, and Arabic is CP1256', async () => {
  const calls: any[] = [];
  g.window = { ceramisys: { printing: { raw: async (bytes: number[], name: string, opts: any) => { calls.push({ bytes, name, opts }); return { ok: true }; } } } };
  const res = await printKitchenTicketsByStation(input);
  assert.equal(res.printed, 2);
  assert.equal(res.failed.length, 0);
  const net = calls.find((c) => c.name === '192.168.1.50');
  assert.equal(typeof net.opts, 'object');
  assert.equal(net.opts.transport, 'network');
  assert.equal(net.opts.host, '192.168.1.50');
  // ESC @, ESC t n, then no UTF-8 lead bytes (0xD8/0xD9) for Arabic.
  assert.deepEqual(net.bytes.slice(0, 2), [0x1b, 0x40]);
  assert.deepEqual(net.bytes.slice(2, 4), [0x1b, 0x74]);
  assert.ok(!net.bytes.includes(0xd9));
  assert.deepEqual(net.bytes.slice(-3), [0x1d, 0x56, 0x01]);
});

test('{ok:false}, thrown errors and missing results are failures, not printed', async () => {
  const outcomes = [{ ok: false, error: 'offline' }, undefined];
  let i = 0;
  g.window = { ceramisys: { printing: { raw: async () => outcomes[i++] } } };
  const res = await printKitchenTicketsByStation(input);
  assert.equal(res.printed, 0);
  assert.equal(res.failed.length, 2);
  assert.equal(res.failed[0].error, 'offline');

  g.window = { ceramisys: { printing: { raw: async () => { throw new Error('boom'); } } } };
  const thrown = await printKitchenTicketsByStation(input);
  assert.equal(thrown.printed, 0);
  assert.equal(thrown.failed[0].error, 'boom');
});

test('retry re-sends and reports success once the printer recovers', async () => {
  let online = false;
  g.window = { ceramisys: { printing: { raw: async () => (online ? { ok: true } : { ok: false, error: 'down' }) } } };
  const res = await printKitchenTicketsByStation(input);
  assert.equal(res.failed.length, 2);
  assert.equal(await res.failed[0].retry(), false);
  online = true;
  assert.equal(await res.failed[0].retry(), true);
});

test('modification ticket returns 1 only when printer confirms', async () => {
  const mod = { orderNumber: 'R-1', serviceMode: 'DINE_IN', change: 'الكمية: 2 → 3', item: input.items[0], stations };
  g.window = { ceramisys: { printing: { raw: async () => ({ ok: true }) } } };
  assert.equal(await printKitchenModificationTicket(mod), 1);
  // On failure it falls back to the browser window; with none available it returns 0.
  g.window = { open: () => null, ceramisys: { printing: { raw: async () => ({ ok: false, error: 'x' }) } } };
  assert.equal(await printKitchenModificationTicket(mod), 0);
});
