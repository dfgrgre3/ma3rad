'use strict';

/**
 * Platform → desktop instant command handlers.
 *
 * The renderer pulls pending commands together with /api/v1/client/live-controls
 * and applies UI-level commands itself. Main-process handlers here implement
 * actions that need desktop privileges and report the result back to the
 * central server using the device credential (never renderer-supplied secrets).
 */

const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const { resolveCentralRequest, sanitizeCentralHeaders } = require('./centralApi');

let locked = false;

// Remote platform commands may name a file, but main-process file access is
// confined to a dedicated folder so a command cannot read or write arbitrary
// paths on the device.
function platformFileDir() {
  return path.join(app.getPath('documents'), 'CeraMisys', 'Platform');
}

function resolvePlatformFilePath(requested) {
  const name = path.basename(String(requested || '').trim());
  if (!name || name === '.' || name === '..') return null;
  return path.join(platformFileDir(), name);
}

function broadcast(channel, payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send(channel, payload);
  }
}

/**
 * @param {object} [deps]
 * @param {() => Promise<string|null>} [deps.getCredential]
 * @param {() => Promise<string>} [deps.getDeviceId]
 * @param {(event: unknown) => void} [deps.validateIpcSender]
 * @param {string} [deps.origin] Trusted central origin (e.g. https://host).
 * @param {boolean} [deps.allowLocalHttp] Allow http:// loopback origins (dev only).
 */
function registerPlatformCommandHandlers({ getCredential, getDeviceId, validateIpcSender = () => {}, origin, allowLocalHttp = false } = {}) {
  async function reportCommandResult(commandId, ok, error) {
    const credential = await getCredential?.();
    if (!credential || !commandId) return { ok: false, error: 'No device credential or command id' };
    if (!origin) return { ok: false, error: 'Central API is not configured.' };
    const headers = sanitizeCentralHeaders({ 'x-device-id': await getDeviceId?.() });
    headers['X-Device-Credential'] = credential;
    headers['Content-Type'] = 'application/json';
    const path = `/api/v1/client/live-controls/commands/${encodeURIComponent(commandId)}/result`;
    const target = resolveCentralRequest(origin, {
      path,
      method: 'POST',
    }, allowLocalHttp);
    const body = JSON.stringify({ ok: Boolean(ok), error: error ? String(error).slice(0, 500) : undefined });
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(target, {
        method: 'POST',
        headers,
        body,
        signal: controller.signal,
        redirect: 'error',
      });
      const text = await response.text();
      let responseBody = null;
      if (text) {
        try { responseBody = JSON.parse(text); }
        catch { responseBody = null; }
      }
      if (!response.ok) {
        return { ok: false, status: response.status, error: responseBody?.error || `HTTP ${response.status}` };
      }
      return { ok: true, status: response.status, body: responseBody };
    } finally {
      clearTimeout(timeout);
    }
  }

  ipcMain.handle('platform:command-result', async (event, request) => {
    validateIpcSender(event);
    const { commandId, ok, error } = request || {};
    return reportCommandResult(commandId, ok, error);
  });

  ipcMain.handle('platform:lock-state', (event) => {
    validateIpcSender(event);
    return { locked };
  });

  ipcMain.handle('platform:set-lock', (event, next) => {
    validateIpcSender(event);
    locked = Boolean(next);
    broadcast('platform:live-command', { type: 'LOCK_STATE', locked });
    return { locked };
  });

  ipcMain.handle('platform:relaunch', (event) => {
    validateIpcSender(event);
    setImmediate(() => {
      app.relaunch();
      app.exit(0);
    });
    return { ok: true };
  });

  ipcMain.handle('platform:clear-cache', async (event) => {
    validateIpcSender(event);
    try {
      const { session } = require('electron');
      const ses = session.defaultSession;
      await ses.clearCache();
      await ses.clearStorageData();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('platform:restart-sync', async (event) => {
    validateIpcSender(event);
    try {
      // Trigger sync restart by broadcasting an event
      broadcast('platform:restart-sync', {});
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('platform:take-screenshot', async (event, requestedPath) => {
    validateIpcSender(event);
    try {
      const target = resolvePlatformFilePath(requestedPath);
      if (!target) return { ok: false, error: 'Invalid screenshot path' };
      const { desktopCapturer } = require('electron');
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1920, height: 1080 },
      });
      if (sources.length > 0) {
        const image = sources[0].thumbnail;
        const fs = require('fs');
        fs.mkdirSync(platformFileDir(), { recursive: true });
        fs.writeFileSync(target, image.toPNG());
        return { ok: true, path: target };
      }
      return { ok: false, error: 'No screen sources found' };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('platform:export-data', async (event, requestedPath) => {
    validateIpcSender(event);
    try {
      const target = resolvePlatformFilePath(requestedPath);
      if (!target) return { ok: false, error: 'Invalid export path' };
      const fs = require('fs');
      fs.mkdirSync(platformFileDir(), { recursive: true });
      const data = {
        exportedAt: new Date().toISOString(),
        appVersion: app.getVersion(),
        platform: process.platform,
      };
      fs.writeFileSync(target, JSON.stringify(data, null, 2));
      return { ok: true, path: target };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('platform:import-config', async (event, requestedPath) => {
    validateIpcSender(event);
    try {
      const target = resolvePlatformFilePath(requestedPath);
      if (!target) return { ok: false, error: 'Invalid config path' };
      const fs = require('fs');
      if (!fs.existsSync(target)) {
        return { ok: false, error: 'Config file not found' };
      }
      const config = JSON.parse(fs.readFileSync(target, 'utf8'));
      return { ok: true, config };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  return { reportCommandResult };
}

module.exports = {
  registerPlatformCommandHandlers,
  getLocked: () => locked,
};
