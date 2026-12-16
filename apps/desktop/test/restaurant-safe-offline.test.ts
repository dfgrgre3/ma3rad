import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAFE_OFFLINE_OPS, getSafeOfflineQueue, queueSafeOffline } from '../src/services/domains/lan/safeOfflineQueue.ts';
import {
  loadOfflineOrders, loadOfflineBillings, newOfflineOrder, newOfflineBilling,
  OFFLINE_ORDERS_KEY, OFFLINE_BILLINGS_KEY, saveOfflineOrders, saveOfflineBillings,
} from '../src/pages/restaurant/pos/posOfflineQueue.ts';

test('safe offline queue accepts state changes and refuses billing operations', () => {
  const storage = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => void storage.set(k, v),
    removeItem: (k: string) => void storage.delete(k),
  };

  assert.equal(SAFE_OFFLINE_OPS.has('restaurant.updateKitchenStatus'), true);
  assert.equal(SAFE_OFFLINE_OPS.has('restaurantFoodSafety.addSanitationLog'), true);
  assert.equal(SAFE_OFFLINE_OPS.has('restaurantEquipment.addCalibration'), true);
  assert.equal(SAFE_OFFLINE_OPS.has('restaurant.billOrder'), false);
  assert.equal(SAFE_OFFLINE_OPS.has('sales.createInvoice'), false);
  assert.equal(SAFE_OFFLINE_OPS.has('restaurant.processPayment'), false);

  assert.equal(queueSafeOffline('restaurant.billOrder', {}), false);
  assert.equal(queueSafeOffline('restaurant.updateKitchenStatus', ['itm_1', 'SERVED']), true);
  const queued = getSafeOfflineQueue();
  assert.equal(queued.length, 1);
  assert.equal(queued[0].op, 'restaurant.updateKitchenStatus');
  assert.equal(queued[0].status, 'PENDING');
  assert.ok(queued[0].key.startsWith('restaurant.updateKitchenStatus:'));
  assert.ok(queued[0].offlineNumber.startsWith('OFF-'));
});

test('restaurant offline orders persist, validate recovered data, and report storage failures', async (t) => {
  const originalIndexedDb = (globalThis as any).indexedDB;
  (globalThis as any).indexedDB = undefined;
  t.after(() => { (globalThis as any).indexedDB = originalIndexedDb; });
  const storage = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  const order = newOfflineOrder({ serviceMode: 'COUNTER' }, { lines: [] } as any);

  await saveOfflineOrders([order]);
  assert.deepEqual(await loadOfflineOrders(), [order]);

  storage.set(OFFLINE_ORDERS_KEY, '{broken');
  assert.deepEqual(await loadOfflineOrders(), [order]);
  storage.delete(`${OFFLINE_ORDERS_KEY}_backup`);
  await assert.rejects(loadOfflineOrders(), /تعذر استعادة نسخة طابور الطلبات غير المتصلة/);

  (globalThis as any).localStorage.setItem = () => { throw new Error('quota exceeded'); };
  await assert.rejects(saveOfflineOrders([order]), /quota exceeded/);
});

test('restaurant offline billing persists with stable idempotency data', async (t) => {
  const originalIndexedDb = (globalThis as any).indexedDB;
  (globalThis as any).indexedDB = undefined;
  t.after(() => { (globalThis as any).indexedDB = originalIndexedDb; });
  const storage = new Map<string, string>();
  (globalThis as any).localStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => void storage.set(key, value),
    removeItem: (key: string) => void storage.delete(key),
  };
  const billing = newOfflineBilling('ord_1', 'CASH', { payments: [{ method: 'CASH', amount: 25 }], taxPercentage: 15 });

  await saveOfflineBillings([billing]);
  assert.deepEqual(await loadOfflineBillings(), [billing]);
  assert.ok(billing.key.startsWith('restaurant-offline-billing:'));
  assert.ok(billing.localNumber.startsWith('OFF-BILL-'));

  storage.set(OFFLINE_BILLINGS_KEY, '{"broken');
  await assert.rejects(loadOfflineBillings(), /تالف|غير صالحة/);
});
