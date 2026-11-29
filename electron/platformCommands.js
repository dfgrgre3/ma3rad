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
const { resolveCentralRequest, sanitizeCentralHeaders } = require('./centralApi');

let locked = false;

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
 */
function registerPlatformCommandHandlers({ getCredential, getDeviceId, validateIpcSender = () => {} } = {}) {
  async function reportCommandResult(commandId, ok, error) {
    const credential = await getCredential?.();
    if (!credential || !commandId) return { ok: false, error: 'No device credential or command id' };
    const headers = sanitizeCentralHeaders({ 'x-device-id': await getDeviceId?.() });
    headers['X-Device-Credential'] = credential;
    return resolveCentralRequest({
      path: `/api/v1/client/live-controls/commands/${encodeURIComponent(commandId)}/result`,
      method: 'POST',
      headers,
      body: JSON.stringify({ ok: Boolean(ok), error: error ? String(error).slice(0, 500) : undefined }),
    });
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
    broadcast('platform:lock-state', { locked });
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

  ipcMain.handle('platform:take-screenshot', async (event, path) => {
    validateIpcSender(event);
    try {
      const { BrowserWindow, desktopCapturer } = require('electron');
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 1920, height: 1080 },
      });
      if (sources.length > 0) {
        const image = sources[0].thumbnail;
        const fs = require('fs');
        const pathModule = require('path');
        const dir = pathModule.dirname(path);
        if (!fs.existsSync(dir)) {
          fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(path, image.toPNG());
        return { ok: true };
      }
      return { ok: false, error: 'No screen sources found' };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('platform:export-data', async (event, exportPath) => {
    validateIpcSender(event);
    try {
      const fs = require('fs');
      const pathModule = require('path');
      const dir = pathModule.dirname(exportPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const data = {
        exportedAt: new Date().toISOString(),
        appVersion: app.getVersion(),
        platform: process.platform,
      };
      fs.writeFileSync(exportPath, JSON.stringify(data, null, 2));
      return { ok: true };
    } catch (err) {
      return { ok: false, error: String(err) };
    }
  });

  ipcMain.handle('platform:import-config', async (event, configPath) => {
    validateIpcSender(event);
    try {
      const fs = require('fs');
      if (!fs.existsSync(configPath)) {
        return { ok: false, error: 'Config file not found' };
      }
      const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));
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
