import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CloudOrderRelayService,
  type CloudPendingOrder,
  type CloudOrderStatusUpdate,
  type CloudRelayTransport,
} from '../src/services/domains/restaurant/CloudOrderRelayService.ts';

function fakeTransport(pending: CloudPendingOrder[] = []) {
  const calls = {
    pushedMenus: [] as unknown[],
    reports: [] as Array<{ ref: string; status: string; result?: { branchRef?: string; error?: string }; claimToken?: string }>,
  };
  const transport: CloudRelayTransport = {
    pushMenu: async (menu) => { calls.pushedMenus.push(menu); },
    fetchPending: async () => pending,
    reportStatus: async (ref, status, result, claimToken) => { calls.reports.push({ ref, status, result, claimToken }); },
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
    { ref: 'WEB-AAAA1111', claimToken: 'claim-a', payload: { items: [{ menuItemId: 'm1', quantity: 1 }], mode: 'TAKEAWAY', customerName: 'عميل', phone: '01000000000' } },
    { ref: 'WEB-BBBB2222', claimToken: 'claim-b', payload: { items: [{ menuItemId: 'm2', quantity: 1 }], mode: 'DELIVERY', customerName: 'عميل', phone: '01000000000' } },
  ]);
  const created: string[] = [];
  const updates: CloudOrderStatusUpdate[] = [];
  const relay = new CloudOrderRelayService({
    transport,
    getMenu: () => ({}),
    getStatusUpdates: () => updates,
    createOrder: (payload, cloudOrderRef, claimToken) => {
      assert.match(cloudOrderRef, /^WEB-[A-Z0-9]{8}$/);
      assert.match(claimToken, /^claim-/);
      if (payload.mode === 'DELIVERY') throw new Error('المطعم مغلق الآن');
      created.push(payload.items?.[0].menuItemId || '');
      updates.push({
        ref: cloudOrderRef,
        branchRef: 'WEB-LOCAL-9',
        status: 'AWAITING_ACCEPTANCE',
        claimToken,
      });
      return { ref: 'WEB-LOCAL-9', status: 'PENDING', subtotal: 100, deliveryFee: 0, total: 100, etaMinutes: 20 } as any;
    },
  });
  const delivered = await relay.pollOrders();
  assert.equal(delivered, 1);
  assert.deepEqual(created, ['m1']);
  assert.deepEqual(calls.reports[0], {
    ref: 'WEB-BBBB2222', status: 'REJECTED', result: { error: 'المطعم مغلق الآن' }, claimToken: 'claim-b',
  });
  assert.deepEqual(calls.reports[1], {
    ref: 'WEB-AAAA1111', status: 'AWAITING_ACCEPTANCE',
    result: { branchRef: 'WEB-LOCAL-9' }, claimToken: 'claim-a',
  });
  assert.equal(calls.reports[0].ref, 'WEB-BBBB2222');
  assert.equal(calls.reports[0].status, 'REJECTED');
  assert.match(calls.reports[0].result?.error || '', /مغلق/);
});

test('relay reports locally changed order statuses and only marks successful reports synced', async () => {
  const { calls, transport } = fakeTransport();
  const updates: CloudOrderStatusUpdate[] = [
    { ref: 'WEB-AAAA1111', branchRef: 'WEB-LOCAL-1', status: 'ACCEPTED', claimToken: 'claim-a' },
    { ref: 'WEB-BBBB2222', branchRef: 'WEB-LOCAL-2', status: 'READY' },
  ];
  const marked: string[] = [];
  const relay = new CloudOrderRelayService({
    transport,
    getMenu: () => ({}),
    createOrder: () => { throw new Error('unused'); },
    getStatusUpdates: () => updates,
    markStatusSynced: (update) => { marked.push(update.status); },
  });
  assert.equal(await relay.syncOrderStatuses(), 2);
  assert.deepEqual(calls.reports.map(({ ref, status }) => ({ ref, status })), [
    { ref: 'WEB-AAAA1111', status: 'ACCEPTED' },
    { ref: 'WEB-BBBB2222', status: 'READY' },
  ]);
  assert.equal(calls.reports[0].claimToken, 'claim-a');
  assert.deepEqual(marked, ['ACCEPTED', 'READY']);
});

test('relay poll is reentrancy-guarded: a concurrent tick does not double-claim', async () => {
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  const transport: CloudRelayTransport = {
    pushMenu: async () => {},
    fetchPending: async () => { await gate; return []; },
    reportStatus: async () => {},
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
    reportStatus: async () => {},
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
