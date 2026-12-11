import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { RestaurantExternalIntegrationConfig } from '../src/services/domains/restaurant/RestaurantSettingsService.ts';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { CashierService } from '../src/services/domains/finance/CashierService.ts';
import { restaurantSettingsService } from '../src/services/domains/restaurant/RestaurantSettingsService.ts';
import { RestaurantDeliveryService } from '../src/services/domains/restaurant/RestaurantDeliveryService.ts';
import {
  pullExternalDeliveryEvents,
  pushExternalDeliveryStatuses,
} from '../src/services/domains/restaurant/ExternalDeliverySyncClient.ts';

const CENTRAL = 'https://central.example.test';
const PUSH_URL = 'https://api.talabat.example.test/orders/status';

async function setup() {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'external delivery sync test');
  if (!db.query(`SELECT id FROM cash_shifts WHERE user_id = ? AND status = 'OPEN' LIMIT 1`, [user.id]).length) {
    new CashierService().openShift('cr_main', user.id, 0);
  }
  return db;
}

const config = (overrides: Partial<RestaurantExternalIntegrationConfig> = {}): RestaurantExternalIntegrationConfig => ({
  id: 'int_talabat',
  name: 'Talabat',
  category: 'DELIVERY',
  enabled: true,
  apiKey: 'pk_TalabatLiveKey-2024!',
  merchantId: 'm-1',
  autoAccept: false,
  webhookBaseUrl: CENTRAL,
  statusPushUrl: PUSH_URL,
  ...overrides,
});

const eventPayload = {
  customerName: 'عميل طلبات',
  customerPhone: '01000000111',
  deliveryAddress: 'شارع التوصيل ١٢',
  items: [{ name: 'برجر لحم', quantity: 2, price: 50 }],
  subtotal: 100,
  total: 110,
};

/** Replaces global fetch with a scripted router for the duration of one test. */
function scriptFetch(routes: Array<{ match: (url: string, init: RequestInit) => boolean; respond: () => Response }>) {
  const calls: Array<{ url: string; method: string; body?: string }> = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (input: any, init?: RequestInit) => {
    const url = String(typeof input === 'string' ? input : input?.url ?? '');
    calls.push({ url, method: init?.method ?? 'GET', body: typeof init?.body === 'string' ? init.body : undefined });
    const route = routes.find((r) => r.match(url, init ?? {}));
    if (!route) return new Response('not found', { status: 404 });
    return route.respond();
  }) as typeof globalThis.fetch;
  return {
    calls,
    restore: () => { globalThis.fetch = original; },
    postedTo: (url: string) => calls.filter((c) => c.url === url && c.method === 'POST'),
  };
}

test('inbound events are imported once and acknowledged, and the queued status push reaches the platform', async () => {
  const db = await setup();
  await restaurantSettingsService.saveIntegrations([config()]);
  const delivery = new RestaurantDeliveryService();
  const deliveryUrl = `${CENTRAL}/api/v1/tenant/v1/delivery-events?limit=100`;
  const ackUrl = `${CENTRAL}/api/v1/tenant/v1/delivery-events/evt_1/ack`;

  const http = scriptFetch([
    { match: (url) => url === deliveryUrl, respond: () => new Response(JSON.stringify({ events: [{ id: 'evt_1', platform: 'TALABAT', externalOrderId: 'T-100', payload: eventPayload }] }), { status: 200 }) },
    { match: (url) => url === ackUrl, respond: () => new Response('{"acknowledged":true}', { status: 200 }) },
    { match: (url) => url === PUSH_URL, respond: () => new Response('{}', { status: 200 }) },
  ]);

  try {
    const pulled = await pullExternalDeliveryEvents({ autoAccept: false });
    assert.equal(pulled.imported, 1);
    assert.equal(pulled.failed, 0);
    assert.deepEqual(pulled.errors, []);

    const rows = db.query<{ platform: string; ref: string; status: string }>(
      `SELECT platform, external_ref AS ref, status FROM restaurant_external_delivery_orders WHERE external_ref = 'T-100'`, []
    );
    assert.equal(rows.length, 1, 'the platform order is stored locally');
    assert.equal(rows[0].platform, 'TALABAT');
    assert.equal(rows[0].status, 'NEW');

    // Nothing is acked before the local import succeeds, so a mid-pull crash re-delivers.
    assert.equal(http.postedTo(ackUrl).length, 1, 'the event is acknowledged only after the import');

    // Retrying the pull finds the same event again: the importer is idempotent, so the
    // local row is updated rather than duplicated.
    const again = await pullExternalDeliveryEvents({ autoAccept: false });
    assert.equal(again.imported, 1);
    assert.equal(
      db.query(`SELECT id FROM restaurant_external_delivery_orders WHERE external_ref = 'T-100'`, []).length,
      1,
      'importing the same ref twice does not create a second order'
    );

    // Queuing the acceptance and pushing it to the platform.
    const orderId = db.query<{ id: string }>(
      `SELECT id FROM restaurant_external_delivery_orders WHERE external_ref = 'T-100'`, []
    )[0].id;
    delivery.queueExternalStatusUpdate(orderId, 'ACCEPTED');
    const pending = delivery.getPendingOutboundSync(10);
    assert.equal(pending.length, 1, 'the queued status change waits for the push');
    assert.equal(pending[0].targetStatus, 'ACCEPTED');

    const pushed = await pushExternalDeliveryStatuses(10);
    assert.equal(pushed.sent, 1);
    assert.equal(pushed.failed, 0);
    const pushCalls = http.postedTo(PUSH_URL);
    assert.equal(pushCalls.length, 1);
    assert.deepEqual(JSON.parse(pushCalls[0].body!), { platform: 'TALABAT', externalRef: 'T-100', status: 'ACCEPTED', occurredAt: pushCalls[0] && JSON.parse(pushCalls[0].body!).occurredAt });

    const logRow = db.query<{ status: string; attempts: number }>(
      `SELECT status, attempts FROM restaurant_external_sync_log WHERE direction = 'OUT' AND external_ref = 'T-100'`, []
    )[0];
    assert.equal(logRow.status, 'SENT');
    assert.equal(logRow.attempts, 1);
    assert.equal(delivery.getPendingOutboundSync(10).length, 0, 'a SENT push leaves the queue');
  } finally {
    http.restore();
  }
});

test('a rejected push stays queued with its error so the next round retries it', async () => {
  const db = await setup();
  await restaurantSettingsService.saveIntegrations([config()]);
  const delivery = new RestaurantDeliveryService();
  const deliveryUrl = `${CENTRAL}/api/v1/tenant/v1/delivery-events?limit=100`;

  const http = scriptFetch([
    { match: (url) => url === deliveryUrl, respond: () => new Response(JSON.stringify({ events: [{ id: 'evt_2', platform: 'TALABAT', externalOrderId: 'T-200', payload: eventPayload }] }), { status: 200 }) },
    {
      match: (url) => url === `${CENTRAL}/api/v1/tenant/v1/delivery-events/evt_2/ack`,
      respond: () => new Response('{"acknowledged":true}', { status: 200 }),
    },
    { match: (url) => url === PUSH_URL, respond: () => new Response('gateway timeout', { status: 504 }) },
  ]);

  try {
    const pulled = await pullExternalDeliveryEvents();
    assert.equal(pulled.imported, 1);

    const orderId = db.query<{ id: string }>(
      `SELECT id FROM restaurant_external_delivery_orders WHERE external_ref = 'T-200'`, []
    )[0].id;
    delivery.queueExternalStatusUpdate(orderId, 'PREPARING');

    const failed = await pushExternalDeliveryStatuses(10);
    assert.equal(failed.sent, 0);
    assert.equal(failed.failed, 1);
    assert.ok(failed.errors[0].includes('504'));

    const queued = delivery.getPendingOutboundSync(10);
    assert.equal(queued.length, 1, 'the failed push stays in the retry queue');
    assert.equal(queued[0].status ?? '', '');
    assert.equal(queued[0].attempts, 1);
    assert.ok(queued[0].error?.includes('504'), 'the failure reason is kept for the operator');
  } finally {
    http.restore();
  }
});

test('no configured delivery integration tells the operator to set it up instead of silently doing nothing', async () => {
  await setup();
  // The earlier tests stored a config; an empty list is the same as "nothing configured".
  await restaurantSettingsService.saveIntegrations([]);
  const pulled = await pullExternalDeliveryEvents();
  assert.equal(pulled.imported, 0);
  assert.equal(pulled.platforms, 0);
  assert.match(pulled.errors[0], /تكامل توصيل/i);
  const pushed = await pushExternalDeliveryStatuses();
  assert.equal(pushed.sent, 0);
  assert.match(pushed.errors[0], /تكامل توصيل/i);
});
