import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CloudOrderRelayService, type CloudRelayTransport } from '../src/services/domains/restaurant/CloudOrderRelayService.ts';

function fakeTransport(pending: Array<{ ref: string; payload: any }> = []) {
  const calls = {
    pushedMenus: [] as unknown[],
    reports: [] as Array<{ ref: string; ok: boolean; result?: { branchRef?: string; error?: string } }>,
  };
  const transport: CloudRelayTransport = {
    pushMenu: async (menu) => { calls.pushedMenus.push(menu); },
    fetchPending: async () => pending,
    reportResult: async (ref, ok, result) => { calls.reports.push({ ref, ok, result }); },
  };
  return { calls, transport };
}

test('relay pushes the menu snapshot to the cloud transport', async () => {
  const { calls, transport } = fakeTransport();
  const relay = new CloudOrderRelayService({
    transport,
    getMenu: () => ({ restaurantName: 'اختبار', categories: [] }),
    createOrder: () => { throw new Error('should not be called'); },
  });
  assert.equal(await relay.syncMenu(), true);
  assert.deepEqual(calls.pushedMenus, [{ restaurantName: 'اختبار', categories: [] }]);
});

test('relay creates pending orders locally and reports branch refs; local failures are reported as errors', async () => {
  const { calls, transport } = fakeTransport([
    { ref: 'WEB-AAAA1111', payload: { items: [{ menuItemId: 'm1', quantity: 1 }], mode: 'TAKEAWAY', customerName: 'عميل', phone: '01000000000' } },
    { ref: 'WEB-BBBB2222', payload: { items: [{ menuItemId: 'm2', quantity: 1 }], mode: 'DELIVERY', customerName: 'عميل', phone: '01000000000' } },
  ]);
  const created: string[] = [];
  const relay = new CloudOrderRelayService({
    transport,
    getMenu: () => ({}),
    createOrder: (payload: any) => {
      if (payload.mode === 'DELIVERY') throw new Error('المطعم مغلق الآن');
      created.push(payload.items[0].menuItemId);
      return { ref: 'WEB-LOCAL-9', status: 'PENDING', subtotal: 100, deliveryFee: 0, total: 100, etaMinutes: 20 } as any;
    },
  });
  const delivered = await relay.pollOrders();
  assert.equal(delivered, 1);
  assert.deepEqual(created, ['m1']);
  assert.deepEqual(calls.reports[0], { ref: 'WEB-AAAA1111', ok: true, result: { branchRef: 'WEB-LOCAL-9' } });
  assert.equal(calls.reports[1].ref, 'WEB-BBBB2222');
  assert.equal(calls.reports[1].ok, false);
  assert.match(calls.reports[1].result?.error || '', /مغلق/);
});

test('relay poll is reentrancy-guarded: a concurrent tick does not double-claim', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const transport: CloudRelayTransport = {
    pushMenu: async () => {},
    fetchPending: async () => { await gate; return []; },
    reportResult: async () => {},
  };
  const relay = new CloudOrderRelayService({
    transport,
    getMenu: () => ({}),
    createOrder: () => { throw new Error('unused'); },
  });
  const first = relay.pollOrders();
  assert.equal(await relay.pollOrders(), 0, 'second concurrent poll is skipped');
  release();
  assert.equal(await first, 0);
});

test('relay swallows transport failures instead of throwing into the app loop', async () => {
  const transport: CloudRelayTransport = {
    pushMenu: async () => { throw new Error('central down'); },
    fetchPending: async () => { throw new Error('central down'); },
    reportResult: async () => {},
  };
  const relay = new CloudOrderRelayService({
    transport,
    getMenu: () => { throw new Error('online ordering disabled'); },
    createOrder: () => { throw new Error('unused'); },
  });
  assert.equal(await relay.syncMenu(), false);
  assert.equal(await relay.pollOrders(), 0);
  await relay.tick(); // must not throw
});
