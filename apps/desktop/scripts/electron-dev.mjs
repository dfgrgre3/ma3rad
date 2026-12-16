import { spawn } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const APP_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO_ROOT = path.resolve(APP_ROOT, '..', '..');

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const content = fs.readFileSync(filePath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIndex = line.indexOf('=');
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadEnvFile(path.resolve(APP_ROOT, '.env.local'));
loadEnvFile(path.resolve(APP_ROOT, '.env'));
loadEnvFile(path.resolve(REPO_ROOT, '.env.local'));
loadEnvFile(path.resolve(REPO_ROOT, '.env'));

const host = '127.0.0.1';
const port = 5173;
const devUrl = `http://${host}:${port}`;
const viteCli = require.resolve('vite/bin/vite.js');
const electronCli = require.resolve('electron/cli.js');
const integrityScript = fileURLToPath(new URL('./electron-security-integrity.cjs', import.meta.url));
const children = new Set();

const integrityUpdate = spawn(process.execPath, [integrityScript], {
  cwd: APP_ROOT,
  stdio: 'inherit',
  windowsHide: true,
});
const integrityExitCode = await new Promise((resolve, reject) => {
  integrityUpdate.once('error', reject);
  integrityUpdate.once('exit', (code) => resolve(code));
});
if (integrityExitCode !== 0) {
  throw new Error(`Electron security integrity update failed with exit code ${integrityExitCode}.`);
}

function run(command, args, env = process.env) {
  const cleanEnv = { ...env };
  delete cleanEnv.ELECTRON_RUN_AS_NODE;
  const child = spawn(command, args, {
    cwd: APP_ROOT,
    env: cleanEnv,
    stdio: 'inherit',
    windowsHide: true,
    shell: false,
  });
  children.add(child);
  child.once('exit', () => children.delete(child));
  return child;
}

async function waitForVite(timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(devUrl, { redirect: 'manual' });
      if (response.ok) {
        const html = await response.text();
        if (html.includes('/@vite/client') && html.includes('/src/main.tsx')) {
          return;
        }
      }
    } catch {
      // Vite is still starting.
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`Vite did not become ready at ${devUrl}.`);
}

function stopAll() {
  for (const child of children) {
    if (process.platform === 'win32') {
      spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore', windowsHide: true });
    } else {
      child.kill('SIGTERM');
    }
  }
}

process.once('SIGINT', () => { stopAll(); process.exit(130); });
process.once('SIGTERM', () => { stopAll(); process.exit(143); });

if (!fs.existsSync(viteCli) || !fs.existsSync(electronCli)) {
  throw new Error('Local Vite or Electron CLI is missing. Restore project dependencies before starting Electron development.');
}

run(process.execPath, [viteCli, '--host', host, '--port', String(port), '--strictPort'], {
  ...process.env,
  CERAMISYS_BUILD_FLAVOR: 'local',
});
try {
  await waitForVite();
  const electron = run(process.execPath, [electronCli, '.', '--enable-logging'], {
    ...process.env,
    VITE_DEV_SERVER_URL: devUrl,
    ELECTRON_ENABLE_LOGGING: '1',
  });
  const exitCode = await new Promise((resolve) => electron.once('exit', (code, signal) => {
    resolve(typeof code === 'number' ? code : signal ? 1 : 0);
  }));
  stopAll();
  process.exit(exitCode);
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  stopAll();
  process.exit(1);
}
