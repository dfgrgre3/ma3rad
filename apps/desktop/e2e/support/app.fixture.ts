import { expect, _electron as electron, type ElectronApplication, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createServer, type Server } from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { BYPASS_FIRST_RUN_ACTIVATION } from '../../src/config/setupLifecycle';

/**
 * Shared fixture for Electron end-to-end tests.
 *
 * Each test launches the built bundle (dist/index.html) inside Electron with a
 * throwaway CERAMISYS_USER_DATA_DIR so a run never reads or writes a real
 * installation's database.
 */

export const ROOT = process.cwd();
export const APP_HTML = pathToFileURL(path.join(ROOT, 'dist', 'index.html')).href;
const E2E_ACTIVATION_CODE = 'VALID-CODE';

export function tempDataDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ceramisys-e2e-'));
}

/** A request observed by the mock central server (for trace/auth assertions). */
export interface MockCentralRequest {
  method: string;
  path: string;
  url: string;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/**
 * Test-controlled central server behaviour:
 * - `requests` records everything received (including X-Request-Id headers).
 * - adding a path to `hangPaths` makes the server accept the request and never
 *   reply, so the desktop's real request timeout fires.
 */
export interface MockCentralControl {
  requests: MockCentralRequest[];
  hangPaths: Set<string>;
}

export interface SeedOptions {
  /** Seed the database with a specific business profile (default: ceramics). */
  profile?: 'restaurant';
}

export function seedReturningInstallation(dataDir: string, options: SeedOptions = {}): void {
  execFileSync(
    process.execPath,
    ['--import', './test/register-hook.mjs', 'scripts/e2e/seed-db.ts', dataDir],
    {
      cwd: ROOT,
      stdio: 'pipe',
      env: {
        ...process.env,
        ...(options.profile ? { CERAMISYS_E2E_SEED_PROFILE: options.profile } : {}),
      },
    }
  );
}

export async function startMockLicenseServer(control?: MockCentralControl): Promise<{ origin: string; close: () => Promise<void> }> {
  const server: Server = createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on('data', (chunk: Buffer) => chunks.push(chunk));
    request.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      const url = request.url ?? '/';
      let pathname = url;
      try { pathname = new URL(url, 'http://localhost').pathname; } catch { /* keep raw */ }
      if (control) {
        control.requests.push({
          method: request.method ?? 'GET',
          path: pathname,
          url,
          headers: { ...request.headers },
          body,
        });
        if (control.hangPaths.has(pathname)) return; // intentionally never reply
      }
      const send = (status: number, value: unknown) => {
        response.writeHead(status, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify(value));
      };

      if (request.url === '/api/v1/licensing/activate' && request.method === 'POST') {
        let payload: { activationCode?: string };
        try {
          payload = JSON.parse(body) as { activationCode?: string };
        } catch {
          send(400, { message: 'Invalid request.' });
          return;
        }
        if (payload.activationCode !== E2E_ACTIVATION_CODE) {
          send(401, { message: 'رمز التفعيل غير صحيح.' });
          return;
        }
        send(200, {
          deviceCredential: 'test-device-credential',
          localAccount: {
            username: 'admin',
            fullName: 'Administrator',
            role: 'admin',
            phone: '01000000000',
          },
        });
        return;
      }

      if (request.url === '/api/v1/licensing/validate' && request.method === 'POST') {
        send(200, { valid: true });
        return;
      }
      if (request.method === 'GET') {
        send(200, request.url === '/api/v1/releases' ? [] : {});
        return;
      }
      if (request.method === 'POST') {
        send(200, {});
        return;
      }
      send(404, { message: 'Not found.' });
    });
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  if (!address || typeof address === 'string') {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
    throw new Error('Mock licensing server did not bind to a TCP port.');
  }
  return {
    origin: `http://127.0.0.1:${address.port}`,
    close: () => new Promise<void>((resolve, reject) => {
      if (typeof (server as Server & { closeAllConnections?: () => void }).closeAllConnections === 'function') {
        (server as Server & { closeAllConnections: () => void }).closeAllConnections();
      }
      server.close((error) => error ? reject(error) : resolve());
    }),
  };
}

async function setLicenseServer(page: Page, origin: string): Promise<void> {
  await page.evaluate((serverOrigin) => {
    localStorage.setItem('central_server_url', serverOrigin);
  }, origin);
}

async function completeActivationIfRequired(page: Page): Promise<void> {
  const activationHeading = page.getByRole('heading', { name: 'تفعيل النظام' });
  const loginInput = page.locator('#username');
  await expect(activationHeading.or(loginInput)).toBeVisible({ timeout: 90_000 });
  if (!(await activationHeading.isVisible().catch(() => false))) return;

  await expect(page.getByText(E2E_ACTIVATION_CODE, { exact: true })).toBeVisible({ timeout: 30_000 });
  await page.locator('#gate-account').fill('admin');
  await page.locator('#gate-password').fill(DEFAULT_E2E_ADMIN_PASSWORD);
  await page.locator('#gate-phone').fill('01000000000');
  await page.getByRole('button', { name: 'تفعيل الجهاز ومتابعة الإعداد' }).click();
  await expect(activationHeading).toHaveCount(0, { timeout: 90_000 });
  await expect(loginInput).toBeVisible({ timeout: 90_000 });
}

export interface LaunchAppOptions {
  /** Control/inspect the mock central server (hangPaths, recorded requests). */
  mockCentral?: MockCentralControl;
  /** Options passed to the database seed step (seeded launches only). */
  seed?: SeedOptions;
}

export async function launchApp(dataDir: string, options: LaunchAppOptions = {}): Promise<{
  app: ElectronApplication;
  page: Page;
  closeMockServer: () => Promise<void>;
}> {
  const mockServer = await startMockLicenseServer(options.mockCentral);
  let app: ElectronApplication;
  const launchEnv = { ...process.env };
  // Some IDE/automation shells set this flag globally. It makes the Electron
  // executable run as plain Node, which breaks Playwright's Electron launcher.
  delete launchEnv.ELECTRON_RUN_AS_NODE;
  try {
    app = await electron.launch({
      args: [ROOT],
      cwd: ROOT,
      env: {
        ...launchEnv,
        CERAMISYS_E2E: '1',
        CERAMISYS_E2E_ACTIVATION_CODE: E2E_ACTIVATION_CODE,
        CERAMISYS_USER_DATA_DIR: dataDir,
        CENTRAL_API_URL: mockServer.origin,
        VITE_DEV_SERVER_URL: APP_HTML,
      },
    });
  } catch (error) {
    await mockServer.close();
    throw error;
  }
  try {
    // Seeded databases may run migrations and create an encrypted backup before
    // the first BrowserWindow is created. Keep the launcher timeout separate
    // from Playwright's default 30-second assertion timeout.
    const page = await app.firstWindow({ timeout: 90_000 });
    await page.waitForLoadState('domcontentloaded');
    if (!BYPASS_FIRST_RUN_ACTIVATION) {
      await setLicenseServer(page, mockServer.origin);
    }
    await completeActivationIfRequired(page);
    return { app, page, closeMockServer: mockServer.close };
  } catch (error) {
    await app.close();
    await mockServer.close();
    throw error;
  }
}

export async function launchSeededApp(options: LaunchAppOptions = {}): Promise<{
  app: ElectronApplication;
  page: Page;
  dataDir: string;
  closeMockServer: () => Promise<void>;
}> {
  const dataDir = tempDataDir();
  seedReturningInstallation(dataDir, options.seed);
  const { app, page, closeMockServer } = await launchApp(dataDir, options);
  return { app, page, dataDir, closeMockServer };
}

export async function waitForLogin(page: Page): Promise<void> {
  await expect(page.locator('#username')).toBeVisible({ timeout: 90_000 });
}

const DEFAULT_E2E_ADMIN_PASSWORD = 'admin123';
const STRONG_E2E_ADMIN_PASSWORD = 'E2eTest2026!';

async function completePasswordChangeIfNeeded(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'تغيير كلمة المرور الافتراضية' });
  let seen = false;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    if (await dialog.isVisible().catch(() => false)) {
      seen = true;
      break;
    }
    await page.waitForTimeout(250);
  }
  if (!seen) {
    await completeSecurityKeySetupIfNeeded(page);
    return;
  }

  // The dialog re-renders while validating, which can detach the inputs
  // mid-fill. Retry the whole sequence until it sticks.
  for (let attempt = 0; attempt < 8; attempt += 1) {
    try {
      await dialog.locator('#current-password').fill(DEFAULT_E2E_ADMIN_PASSWORD, { timeout: 5_000 });
      await dialog.locator('#new-password').fill(STRONG_E2E_ADMIN_PASSWORD, { timeout: 5_000 });
      await dialog.locator('#confirm-password').fill(STRONG_E2E_ADMIN_PASSWORD, { timeout: 5_000 });
      await dialog.getByRole('button', { name: 'حفظ كلمة المرور وتأمين النظام' }).click({ timeout: 5_000 });
      break;
    } catch (error) {
      if (attempt === 7) throw error;
      await page.waitForTimeout(400);
    }
  }
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
  await completeSecurityKeySetupIfNeeded(page);
}

async function completeSecurityKeySetupIfNeeded(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'إنشاء مفتاح الأمان' });
  if (!(await dialog.isVisible().catch(() => false))) return;

  const securityKey = 'E2EKey2026';
  await dialog.locator('#security-key').fill(securityKey);
  await dialog.locator('#confirm-security-key').fill(securityKey);
  await dialog.getByRole('button', { name: 'حفظ مفتاح الأمان ومتابعة العمل' }).click();
  await expect(dialog).toHaveCount(0, { timeout: 30_000 });
}

export async function login(page: Page): Promise<void> {
  await expect(page.locator('#username')).toBeVisible();
  await page.locator('#username').fill('admin');
  await page.locator('#password').fill(DEFAULT_E2E_ADMIN_PASSWORD);
  await page.locator('#password').press('Enter');

  await completePasswordChangeIfNeeded(page);
  await expect(page.locator('#username')).toBeHidden({ timeout: 30_000 });
}

/** Seed and restore a valid local admin session for authenticated UI journeys. */
export async function launchAuthenticatedApp(options: LaunchAppOptions = {}): Promise<{
  app: ElectronApplication;
  page: Page;
  dataDir: string;
  closeMockServer: () => Promise<void>;
}> {
  const seeded = await launchSeededApp(options);
  await expect(seeded.page.locator('#username').or(seeded.page.getByLabel('اسم الحساب')))
    .toBeVisible({ timeout: 90_000 });
  await seeded.page.addInitScript(() => {
    sessionStorage.setItem('ceramisys_runtime_initialized', '1');
    localStorage.setItem('ceramisys_session_user_id', 'usr_admin');
  });
  await seeded.page.reload();
  await expect(seeded.page.locator('nav[aria-label="أقسام النظام"]')).toBeVisible({ timeout: 90_000 });
  await completePasswordChangeIfNeeded(seeded.page);
  return seeded;
}
