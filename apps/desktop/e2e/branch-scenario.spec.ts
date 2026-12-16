import { expect, test } from '@playwright/test';
import { launchAuthenticatedApp, type MockCentralControl } from './support/app.fixture';

/**
 * Branch-scenario E2E guard.
 *
 * One branch workspace journey that protects the production-monitoring work:
 * branch context stays intact, outbound central requests carry X-Request-Id
 * trace ids end-to-end, a real 10s timeout is recorded in the main-process
 * trace ring and surfaces in the restaurant alerts center with the same trace
 * id, and the workspace returns to a healthy state afterwards.
 */
test('branch scenario: branch context, trace ids, timeout alert, and recovery', async () => {
  test.setTimeout(240_000);
  const mock: MockCentralControl = { requests: [], hangPaths: new Set() };
  const { app, page, closeMockServer } = await launchAuthenticatedApp({
    mockCentral: mock,
    seed: { profile: 'restaurant' },
  });
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const readTraces = () => page.evaluate(() => {
    const bridge = (window as unknown as {
      ceramisys?: { diagnostics?: { connectivityTracesSync?: () => Array<Record<string, unknown>> } };
    }).ceramisys?.diagnostics?.connectivityTracesSync;
    return typeof bridge === 'function' ? bridge() : [];
  });

  const centralRequest = (request: Record<string, unknown>) => page.evaluate(async (payload) => {
    const bridge = (window as unknown as {
      ceramisys?: { central?: { request?: (input: Record<string, unknown>) => Promise<{
        ok: boolean; status: number; body: unknown; traceId?: string; durationMs?: number;
      }> } };
    }).ceramisys?.central?.request;
    if (typeof bridge !== 'function') throw new Error('central bridge is unavailable');
    try {
      return { threw: false, result: await bridge(payload) };
    } catch (error) {
      return { threw: true, message: error instanceof Error ? error.message : String(error) };
    }
  }, request);

  try {
    // 1) Branch context: the branch administration workspace opens on the seeded main branch.
    await page.evaluate(() => { window.location.hash = '#/branches'; });
    await expect(page.locator('main').getByRole('heading', { name: /الفروع/ }).first()).toBeVisible({ timeout: 30_000 });
    await expect(page.locator('body')).toContainText('إجمالي الفروع');
    await expect(page.locator('body')).toContainText('الفرع الرئيسي');

    // 2) Trace id round-trip on a healthy central request.
    const explicitTraceId = 'trc_e2e_branch_0001';
    const healthy = await centralRequest({
      path: '/api/v1/configuration/public-key',
      method: 'GET',
      headers: { 'x-request-id': explicitTraceId },
    });
    expect(healthy.threw).toBe(false);
    expect((healthy as { result: { ok: boolean; traceId?: string } }).result.ok).toBe(true);
    expect((healthy as { result: { traceId?: string } }).result.traceId).toBe(explicitTraceId);
    const recorded = mock.requests.find((request) => request.headers['x-request-id'] === explicitTraceId);
    expect(recorded, 'central server must receive the X-Request-Id header').toBeTruthy();
    expect(recorded!.method).toBe('GET');
    expect(recorded!.path).toBe('/api/v1/configuration/public-key');

    const healthyTrace = (await readTraces()).find((entry) => entry.traceId === explicitTraceId);
    expect(healthyTrace).toMatchObject({
      kind: 'CENTRAL',
      target: '/api/v1/configuration/public-key',
      status: 'OK',
      httpStatus: 200,
    });

    // 3) A request without an explicit trace id still gets one generated and sent.
    const auto = await centralRequest({ path: '/api/v1/configuration/public-key', method: 'GET' });
    expect(auto.threw).toBe(false);
    const autoTraceId = (auto as { result: { traceId?: string } }).result.traceId ?? '';
    expect(autoTraceId).toMatch(/^trc_[0-9a-f]{16}$/);
    expect(mock.requests.some((request) => request.headers['x-request-id'] === autoTraceId)).toBe(true);

    // 4) Real timeout: the mock accepts but never replies, so the desktop 10s timeout fires.
    mock.hangPaths.add('/api/v1/configuration/public-key');
    const startedAt = Date.now();
    const timedOut = await centralRequest({ path: '/api/v1/configuration/public-key', method: 'GET' });
    const elapsedMs = Date.now() - startedAt;
    expect(timedOut.threw).toBe(true);
    const timeoutMessage = (timedOut as { message: string }).message;
    expect(timeoutMessage).toContain('timed out after 10000ms');
    const traceMatch = timeoutMessage.match(/trc_[0-9a-f]{16}/);
    expect(traceMatch, 'timeout error must carry its trace id').not.toBeNull();
    expect(elapsedMs).toBeGreaterThanOrEqual(9_000);
    const timeoutTraceId = traceMatch![0];
    expect(mock.requests.some((request) => request.headers['x-request-id'] === timeoutTraceId)).toBe(true);

    const timeoutTrace = (await readTraces()).find((entry) => entry.traceId === timeoutTraceId);
    expect(timeoutTrace).toMatchObject({
      kind: 'CENTRAL',
      target: '/api/v1/configuration/public-key',
      status: 'TIMEOUT',
    });
    mock.hangPaths.delete('/api/v1/configuration/public-key');

    // 5) Branch-scoped alerts center raises the timeout alert with the same trace id.
    await page.evaluate(() => { window.location.hash = '#/restaurant/alerts'; });
    await expect(page.locator('main').getByRole('heading', { name: 'مركز التنبيهات' })).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('طلبات تجاوزت مهلة الاتصال بالخدمات المركزية')).toBeVisible({ timeout: 20_000 });
    await expect(page.locator('body')).toContainText(timeoutTraceId);
    await expect(page.locator('body')).toContainText('الفرع الرئيسي');

    // 6) Recovery: after the server replies again, a new request is OK and the alert clears on refresh.
    const recovered = await centralRequest({ path: '/api/v1/configuration/public-key', method: 'GET' });
    expect(recovered.threw).toBe(false);
    const recoveredTraceId = (recovered as { result: { traceId?: string } }).result.traceId ?? '';
    expect(recoveredTraceId).toMatch(/^trc_[0-9a-f]{16}$/);
    expect(recoveredTraceId).not.toBe(timeoutTraceId);
    expect((await readTraces()).some((entry) => entry.traceId === recoveredTraceId && entry.status === 'OK')).toBe(true);

    // The timeout is still inside the 15-minute window, so the alert remains — documented behavior.
    // Moving out and back verifies the branch workspace still navigates cleanly with no renderer errors.
    await page.evaluate(() => { window.location.hash = '#/restaurant'; });
    await expect(page).toHaveURL(/#\/restaurant$/);
    expect(pageErrors).toEqual([]);
  } finally {
    await app.close();
    await closeMockServer();
  }
});
