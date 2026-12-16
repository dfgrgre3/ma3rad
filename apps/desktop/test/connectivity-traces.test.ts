import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTraceId, isValidTraceId } from '../src/utils/shared/trace.ts';
import {
  buildConnectivityAlerts,
  readConnectivityTraces,
  type ConnectivityTrace,
} from '../src/services/shared/connectivityTrace.ts';
import { HttpSyncTransport } from '../src/sync/HttpSyncTransport.ts';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import { RestaurantAlertsService } from '../src/services/domains/restaurant/RestaurantAlertsService.ts';

const NOW = Date.parse('2026-01-15T12:00:00.000Z');

function trace(overrides: Partial<ConnectivityTrace> = {}): ConnectivityTrace {
  return {
    traceId: 'trc_aaaaaaaaaaaaaaa1',
    kind: 'CENTRAL',
    method: 'POST',
    target: '/api/v1/telemetry/errors',
    status: 'OK',
    httpStatus: 200,
    durationMs: 120,
    error: null,
    at: new Date(NOW - 60_000).toISOString(),
    ...overrides,
  };
}

test('trace ids match the central X-Request-Id contract and stay unique', () => {
  const first = createTraceId();
  const second = createTraceId();
  assert.equal(isValidTraceId(first), true);
  assert.equal(isValidTraceId(second), true);
  assert.match(first, /^trc_[0-9a-f]{16}$/);
  assert.notEqual(first, second);
  assert.equal(isValidTraceId('bad id with spaces'), false);
  assert.equal(isValidTraceId('short'), false);
});

test('connectivity alerts: clean or stale traces raise nothing', () => {
  assert.deepEqual(buildConnectivityAlerts([], NOW), []);
  assert.deepEqual(buildConnectivityAlerts([trace(), trace({ traceId: 'trc_aaaaaaaaaaaaaaa2' })], NOW), []);
  const stale = trace({ status: 'TIMEOUT', traceId: 'trc_stale_00000001', at: new Date(NOW - 30 * 60_000).toISOString() });
  assert.deepEqual(buildConnectivityAlerts([stale], NOW), []);
});

test('connectivity alerts: a timeout raises HIGH with its trace id, three raise CRITICAL', () => {
  const one = buildConnectivityAlerts([
    trace({ status: 'TIMEOUT', traceId: 'trc_timeout_000001', error: 'timed out' }),
  ], NOW);
  assert.equal(one.length, 1);
  assert.equal(one[0].id, 'connectivity-timeouts');
  assert.equal(one[0].severity, 'HIGH');
  assert.match(one[0].detail, /trc_timeout_000001/);
  assert.match(one[0].detail, /مركزي/);

  const three = buildConnectivityAlerts([
    trace({ status: 'TIMEOUT', traceId: 'trc_timeout_000001' }),
    trace({ status: 'TIMEOUT', traceId: 'trc_timeout_000002', kind: 'SYNC', target: '/sync/pull' }),
    trace({ status: 'TIMEOUT', traceId: 'trc_timeout_000003', kind: 'SYNC', target: '/sync/push' }),
  ], NOW);
  assert.equal(three.length, 1);
  assert.equal(three[0].severity, 'CRITICAL');
  assert.match(three[0].detail, /3 طلب/);
  assert.match(three[0].detail, /2 مزامنة/);
  assert.match(three[0].detail, /trc_timeout_00000[123]/);
});

test('connectivity alerts: sustained server/request errors raise WARNING only past the ratio', () => {
  const burst = [
    trace({ traceId: 'trc_burst_00000001', status: 'ERROR', error: 'network down' }),
    trace({ traceId: 'trc_burst_00000002', status: 'ERROR', httpStatus: 503 }),
    trace({ traceId: 'trc_burst_00000003', httpStatus: 500 }),
    trace({ traceId: 'trc_burst_00000004' }),
    trace({ traceId: 'trc_burst_00000005' }),
  ];
  const alerts = buildConnectivityAlerts(burst, NOW);
  assert.equal(alerts.length, 1);
  assert.equal(alerts[0].id, 'connectivity-errors');
  assert.equal(alerts[0].severity, 'WARNING');
  assert.match(alerts[0].detail, /3 من 5/);
  assert.match(alerts[0].detail, /trc_burst_00000001/);

  const sparse = [
    trace({ traceId: 'trc_sparse_0000001', status: 'ERROR' }),
    trace({ traceId: 'trc_sparse_0000002' }),
    trace({ traceId: 'trc_sparse_0000003' }),
    trace({ traceId: 'trc_sparse_0000004' }),
    trace({ traceId: 'trc_sparse_0000005' }),
    trace({ traceId: 'trc_sparse_0000006' }),
  ];
  assert.deepEqual(buildConnectivityAlerts(sparse, NOW), []);
});

test('trace reader tolerates a missing or broken bridge', () => {
  assert.deepEqual(readConnectivityTraces(), []);
  const original = (window as any).ceramisys;
  try {
    (window as any).ceramisys = { ...(original || {}), diagnostics: { connectivityTracesSync: () => { throw new Error('boom'); } } };
    assert.deepEqual(readConnectivityTraces(), []);
    (window as any).ceramisys = {
      ...(original || {}),
      diagnostics: { connectivityTracesSync: () => [trace(), { bad: true }] },
    };
    const traces = readConnectivityTraces();
    assert.equal(traces.length, 1);
    assert.equal(traces[0].traceId, 'trc_aaaaaaaaaaaaaaa1');
  } finally {
    (window as any).ceramisys = original;
  }
});

test('HTTP sync transport sends a trace id and turns a hung request into SYNC_TIMEOUT', async () => {
  let seenTrace: string | null = null;
  const transport = new HttpSyncTransport({
    baseUrl: 'https://sync.example.test',
    fetchImpl: async (_url, init) => {
      seenTrace = (init?.headers as Record<string, string>)?.['X-Request-Id'] ?? null;
      return new Response(JSON.stringify({ events: [], nextCursor: null }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    },
  });
  assert.deepEqual(await transport.pullEvents('scope', null, 10), { events: [], nextCursor: null });
  assert.match(seenTrace ?? '', /^trc_[0-9a-f]{16}$/);

  const hanging = new HttpSyncTransport({
    baseUrl: 'https://sync.example.test',
    timeoutMs: 20,
    fetchImpl: (_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal?.reason ?? new Error('aborted')));
    }),
  });
  await assert.rejects(
    () => hanging.pullEvents('scope', null, 10),
    (error: any) => {
      assert.equal(error.code, 'SYNC_TIMEOUT');
      assert.match(error.message, /Sync pull timed out after 20ms \[trace trc_[0-9a-f]{16}\]/);
      return true;
    },
  );
});

test('alerts scan surfaces connectivity timeouts with their trace ids', async () => {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  await PermissionService.seed();
  const user = AuthService.login('admin', 'admin123');
  user.mustChangePassword = false;
  user.securityKeySetupRequired = false;
  AuthService.setCurrentUser(user);
  ModuleRegistryService.setEnabledModules(['restaurant', 'sales', 'inventory', 'customers'], user, 'connectivity alert test');

  const svc = new RestaurantAlertsService();
  const quiet = svc.scan({ connectivityTraces: [] });
  assert.equal(quiet.alerts.some((alert) => alert.id === 'connectivity-timeouts'), false);

  const noisy = svc.scan({
    connectivityTraces: [trace({
      status: 'TIMEOUT',
      traceId: 'trc_scan_timeout_001',
      at: new Date().toISOString(),
    })],
  });
  const alert = noisy.alerts.find((item) => item.id === 'connectivity-timeouts');
  assert.ok(alert, 'connectivity timeout alert must be raised');
  assert.equal(alert!.severity, 'HIGH');
  assert.match(alert!.detail, /trc_scan_timeout_001/);
  assert.equal(alert!.category, 'الاتصال والمزامنة');
});
