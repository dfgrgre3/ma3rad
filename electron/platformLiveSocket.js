'use strict';

/**
 * Live platform→desktop command channel (main process).
 *
 * Opens an authenticated WebSocket to the central server using the device
 * credential that is already stored encrypted by the main process. Commands
 * that need desktop privileges (relaunch, lock) are executed here; all other
 * commands are forwarded to the renderer, which owns the UI. Result reporting
 * reuses platformCommands.js so the central audit log stays accurate.
 *
 * The renderer's 30-second HTTP poll is kept as a fallback: if the socket is
 * down or the device was offline when a command was issued, the poll still
 * delivers it. Duplicate execution is prevented by the renderer's
 * handledCommands set.
 */

const { WebSocket } = require('ws');
const { BrowserWindow } = require('electron');

const LIVE_PATH = '/api/v1/live';
const RECONNECT_BASE_MS = 2000;
const RECONNECT_MAX_MS = 30000;

function broadcastToRenderers(payload) {
  for (const win of BrowserWindow.getAllWindows()) {
    if (!win.isDestroyed()) win.webContents.send('platform:live-command', payload);
  }
}

/**
 * @param {object} deps
 * @param {string} deps.origin Trusted central origin (https://host, or
 *        http://localhost in unpackaged development only).
 * @param {() => Promise<string|null>} deps.getCredential
 * @param {() => Promise<string>} deps.getDeviceId
 * @param {(event: unknown) => void} [deps.validateIpcSender]
 * @param {(commandId: string, ok: boolean, error?: string) => Promise<unknown>} deps.reportResult
 */
function startPlatformLiveSocket({ origin, getCredential, getDeviceId, validateIpcSender = () => {}, reportResult }) {
  if (!origin) return { stop() {}, status: () => ({ connected: false, reason: 'not-configured' }) };

  let socket = null;
  let stopped = false;
  let reconnectAttempt = 0;
  let reconnectTimer = null;
  let status = { connected: false, reason: 'starting' };

  let wsUrl;
  try {
    const base = new URL(origin);
    if (!['https:', 'http:'].includes(base.protocol)) throw new Error('unsupported protocol');
    wsUrl = new URL(LIVE_PATH, base);
    wsUrl.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:';
  } catch {
    return { stop() {}, status: () => ({ connected: false, reason: 'invalid-origin' }) };
  }

  function applyCommand(command) {
    if (!command || !command.id) return;
    const name = String(command.command || '').toUpperCase();
    // Desktop-privileged actions run in the main process; the renderer only
    // needs to know the final lock state for its overlay.
    if (name === 'RELAUNCH') {
      setImmediate(() => { require('electron').app.relaunch(); require('electron').app.exit(0); });
    } else if (name === 'LOCK' || name === 'UNLOCK') {
      broadcastToRenderers({ type: 'LOCK_STATE', locked: name === 'LOCK' });
    }
    broadcastToRenderers({ type: 'COMMAND', command });
    void reportResult(command.id, true).catch(() => {});
  }

  function scheduleReconnect() {
    if (stopped || reconnectTimer) return;
    const delay = Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * (2 ** reconnectAttempt));
    reconnectAttempt += 1;
    reconnectTimer = setTimeout(() => { reconnectTimer = null; void connect(); }, delay);
    reconnectTimer.unref?.();
  }

  async function connect() {
    if (stopped) return;
    const credential = await getCredential?.();
    const deviceId = await getDeviceId?.();
    if (!credential || !deviceId) {
      // Device not activated yet — try again shortly without spamming logs.
      status = { connected: false, reason: 'awaiting-activation' };
      scheduleReconnect();
      return;
    }

    const url = new URL(wsUrl.toString());
    url.searchParams.set('deviceId', deviceId);
    url.searchParams.set('credential', credential);
    status = { connected: false, reason: 'connecting' };

    let current;
    try {
      current = new WebSocket(url.toString(), { handshakeTimeout: 10000 });
    } catch {
      scheduleReconnect();
      return;
    }
    socket = current;

    current.on('open', () => {
      reconnectAttempt = 0;
      status = { connected: true, reason: 'connected', deviceId };
    });
    current.on('message', (raw) => {
      let message;
      try { message = JSON.parse(String(raw)); } catch { return; }
      if (message.type === 'COMMAND') applyCommand(message.command);
      else if (message.type === 'CONTROL_UPDATE') {
        broadcastToRenderers({ type: 'CONTROL_UPDATE', tenantId: message.tenantId, payload: message.payload });
      }
      else if (message.type === 'HEARTBEAT') {
        broadcastToRenderers({ type: 'HEARTBEAT', deviceCount: message.deviceCount, at: message.at });
      }
      else if (message.type === 'HELLO') status = { connected: true, reason: 'connected', tenantId: message.tenantId, deviceId };
    });
    current.on('close', () => {
      if (socket === current) socket = null;
      status = { connected: false, reason: 'disconnected' };
      scheduleReconnect();
    });
    current.on('error', () => {
      // 'close' follows and schedules the reconnect.
    });
  }

  void connect();

  return {
    stop() {
      stopped = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      try { socket?.close(); } catch { /* ignore */ }
      socket = null;
      status = { connected: false, reason: 'stopped' };
    },
    status: () => ({ ...status }),
  };
}

module.exports = { startPlatformLiveSocket, LIVE_PATH };
