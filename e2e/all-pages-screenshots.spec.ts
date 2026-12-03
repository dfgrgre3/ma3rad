import { test, expect, _electron as electron } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import {
  login,
  seedReturningInstallation,
  startMockLicenseServer,
  tempDataDir,
  waitForLogin,
} from './support/app.fixture';
import { APP_ROUTE_PATHS } from '../src/router/routePaths';

/**
 * Captures a screenshot (viewport + full page) of every application route
 * inside the seeded Electron build, then writes an index.html gallery.
 *
 * Output: site-screenshots/{viewport,full}/<route>.png + index.html + routes.json
 */

const OUT_DIR = path.join(process.cwd(), 'site-screenshots');
const VIEWPORT_DIR = path.join(OUT_DIR, 'viewport');
const FULL_DIR = path.join(OUT_DIR, 'full');

/** Concrete ids available in the seeded e2e database. */
const PARAM_VALUES: Record<string, string> = {
  'sales/invoices/:id': 'e2e_missing',
  'quotations/:id': 'e2e_missing',
  'orders/:id': 'e2e_missing',
  'products/:id': 'e2e_prod_1',
  'customers/:id/imported-products': 'e2e_customer_001',
  'customers/:id': 'e2e_customer_001',
  'suppliers/:id': 'e2e_missing',
  'purchases/requests/:id': 'e2e_missing',
  'purchases/orders/:id': 'e2e_missing',
  'purchases/receipts/:id': 'e2e_missing',
  'purchases/invoices/:id': 'e2e_missing',
  'projects/:id': 'e2e_missing',
  'deliveries/:id': 'e2e_missing',
  'manufacturing/orders/:id': 'e2e_missing',
  'reports/category/:categoryId': 'core',
  'reports/:reportId': 'sales',
};

function resolveRoute(routePath: string): string {
  return routePath.replace(/:([A-Za-z]+)/g, (_m, name: string) => {
    void name;
    return 'e2e_missing';
  });
}

function fileSlug(routePath: string): string {
  return routePath
    .replace(/^\/+|\/+$/g, '')
    .replace(/[^A-Za-z0-9_-]+/g, '__')
    .replace(/^_+|_+$/g, '') || 'root';
}

test('capture screenshots of all application routes', async () => {
  test.setTimeout(3_600_000);
  fs.mkdirSync(VIEWPORT_DIR, { recursive: true });
  fs.mkdirSync(FULL_DIR, { recursive: true });

  const routes = [...APP_ROUTE_PATHS, 'restaurant/kds'];
  const results: Array<Record<string, unknown>> = [];

  // Launch against the Vite dev server (local build flavor) so the central
  // activation gate is bypassed and every page is reachable after login.
  const dataDir = tempDataDir();
  seedReturningInstallation(dataDir);
  const mockServer = await startMockLicenseServer();
  const launchEnv = { ...process.env };
  delete launchEnv.ELECTRON_RUN_AS_NODE;
  const app = await electron.launch({
    args: [process.cwd()],
    cwd: process.cwd(),
    env: {
      ...launchEnv,
      CERAMISYS_E2E: '1',
      CERAMISYS_USER_DATA_DIR: dataDir,
      CENTRAL_API_URL: mockServer.origin,
      VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173',
    },
  });
  const closeMockServer = mockServer.close;
  const page = await app.firstWindow({ timeout: 90_000 });
  await page.waitForLoadState('domcontentloaded');
  try {
    await waitForLogin(page);
    await login(page);
    await page.setViewportSize({ width: 1440, height: 900 });

    for (const routePath of routes) {
      const resolved = PARAM_VALUES[routePath]
        ? routePath.replace(/:([A-Za-z]+)/g, () => PARAM_VALUES[routePath])
        : resolveRoute(routePath);
      const slug = fileSlug(resolved);
      const entry: Record<string, unknown> = { route: routePath, resolved };

      try {
        await page.evaluate((p) => {
          window.location.hash = `#/${p}`;
        }, resolved);

        // Wait for the page shell + meaningful content (lazy chunks included).
        await expect
          .poll(
            async () => {
              const text = await page
                .locator('main.app-main, main, #root')
                .first()
                .innerText()
                .catch(() => '');
              return text.trim().length;
            },
            { timeout: 25_000, intervals: [250, 500, 1000] }
          )
          .toBeGreaterThan(10);
        await page.waitForTimeout(900);

        entry.finalHash = await page.evaluate(() => window.location.hash);

        const viewportFile = path.join(VIEWPORT_DIR, `${slug}.png`);
        await page.screenshot({ path: viewportFile, fullPage: false });
        entry.viewport = `viewport/${slug}.png`;

        try {
          const fullFile = path.join(FULL_DIR, `${slug}.png`);
          await page.screenshot({ path: fullFile, fullPage: true });
          entry.full = `full/${slug}.png`;
        } catch {
          entry.full = null;
        }
      } catch (error) {
        entry.error = error instanceof Error ? error.message : String(error);
        try {
          const fallback = path.join(VIEWPORT_DIR, `${slug}.png`);
          await page.screenshot({ path: fallback, fullPage: false });
          entry.viewport = `viewport/${slug}.png`;
        } catch {
          /* ignore */
        }
      }
      results.push(entry);
      console.log(`[shot] ${resolved}${entry.error ? ` ERROR: ${entry.error}` : ''}`);
    }
  } finally {
    await app.close();
    await closeMockServer();
  }

  fs.writeFileSync(path.join(OUT_DIR, 'routes.json'), JSON.stringify(results, null, 2));

  const cards = results
    .map((r) => {
      const img = (r.viewport as string | undefined) ?? (r.full as string | undefined) ?? '';
      const src = img ? img.replace(/^viewport\//, '').replace(/^full\//, '') : '';
      const folder = (r.viewport as string | undefined) ? 'viewport' : 'full';
      const href = img ? `${folder}/${src}` : '';
      return `<figure>
  <a href="${href}" target="_blank"><img loading="lazy" src="${href}" alt="${r.resolved}"></a>
  <figcaption><code>${r.route}</code>${r.error ? ` <span class="err">ERROR</span>` : ''}${r.finalHash && r.finalHash !== `#/${r.resolved}` ? ` → <code>${r.finalHash}</code>` : ''}</figcaption>
</figure>`;
    })
    .join('\n');

  fs.writeFileSync(
    path.join(OUT_DIR, 'index.html'),
    `<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">
<title>CeramiSys — كل صفحات الموقع</title>
<style>
body{font-family:system-ui;margin:24px;background:#0f172a;color:#e2e8f0}
h1{font-size:20px}code{direction:ltr;unicode-bidi:embed}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:16px}
figure{margin:0;background:#1e293b;border-radius:10px;overflow:hidden;border:1px solid #334155}
img{width:100%;height:180px;object-fit:cover;object-position:top;display:block;background:#fff}
figcaption{padding:8px 10px;font-size:12px;line-height:1.6}
.err{color:#f87171;font-weight:700}
a{text-decoration:none}
</style></head><body>
<h1>CeramiSys ERP — ${results.length} routes</h1>
<div class="grid">${cards}</div>
</body></html>`
  );
});
