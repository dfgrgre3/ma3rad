import { test } from 'node:test';
import assert from 'node:assert/strict';
import { SAFE_OFFLINE_OPS, getSafeOfflineQueue, queueSafeOffline } from '../src/services/domains/lan/safeOfflineQueue.ts';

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
