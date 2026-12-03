import { test } from '@playwright/test';
import { launchSeededApp } from './support/app.fixture';

test('probe app state', async () => {
  test.setTimeout(600_000);
  const { app, page, closeMockServer } = await launchSeededApp();
  const log = (m: string) => console.log(`[probe ${new Date().toISOString().slice(11, 19)}] ${m}`);
  try {
    log('launched, waiting for content');
    for (let i = 0; i < 24; i += 1) {
      const state = await page.evaluate(() => ({
        hash: window.location.hash,
        hasUser: !!document.querySelector('#username'),
        hasNav: !!document.querySelector('nav[aria-label="أقسام لوحة المعلومات"]'),
        text: (document.querySelector('main.app-main')?.textContent || document.body.innerText || '').slice(0, 120),
      })).catch((e) => ({ err: String(e) }));
      log(`t=${i * 5}s ${JSON.stringify(state)}`);
      if ((state as { hasNav?: boolean }).hasNav || (state as { hasUser?: boolean }).hasUser) break;
      await page.waitForTimeout(5000);
    }
    log('attempting screenshot');
    await Promise.race([
      page.screenshot({ path: 'site-screenshots/probe.png' }),
      page.waitForTimeout(20000).then(() => { throw new Error('screenshot timeout'); }),
    ]);
    log('screenshot done');
  } finally {
    await app.close().catch(() => {});
    await closeMockServer();
  }
});
