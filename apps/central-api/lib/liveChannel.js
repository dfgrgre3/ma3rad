'use strict';

/**
 * Central → device live command channel.
 *
 * A device opens a WebSocket at /api/v1/live?deviceId=<id>&credential=<secret>
 * using the same device credential it already uses for every HTTP device
 * channel. The server derives the tenant from the authenticated device — the
 * client cannot choose which tenant's commands it receives.
 *
 * Commands created through /admin/full-control/commands are pushed to every
 * connected device of the target tenant immediately, instead of waiting for
 * the 30-second renderer poll.
 */

const { WebSocketServer, WebSocket } = require('ws');
const { getDb } = require('./db');
const {
  credentialMatches,
  findDevice,
} = require('./deviceAuth');

// deviceId -> Set<WebSocket>
const connections = new Set();

function tenantIdOf(socket) {
  return socket && socket.device ? socket.device.tenant_id : null;
}

/**
 * Authenticate a WebSocket upgrade request. Returns the device row or null.
 * Credentials travel in the query string because the browser/electron
 * WebSocket constructor cannot set arbitrary headers. The secret is never
 * logged and the socket is rejected before upgrade if it is invalid.
 */
async function authenticateUpgrade(url) {
  const deviceId = String(url.searchParams.get('deviceId') || '').trim();
  const credential = String(url.searchParams.get('credential') || '').trim();
  if (!deviceId || !credential) return null;
  const device = await findDevice(deviceId);
  if (!device || device.status !== 'ACTIVE') return null;
  if (!credentialMatches(device, credential)) return null;
  return device;
}

/** Attach the WS server to an existing http.Server instance. */
function attachLiveChannel(server) {
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (req, socket, head) => {
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      socket.destroy();
      return;
    }
    if (url.pathname !== '/api/v1/live' && url.pathname !== '/live') {
      return; // other upgrade handlers may use it
    }

    void authenticateUpgrade(url).then((device) => {
      if (!device) {
        socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(req, socket, head, (ws) => {
        ws.device = device;
        ws.connectedAt = new Date().toISOString();
        ws.isAlive = true;
        connections.add(ws);
        ws.send(JSON.stringify({ type: 'HELLO', tenantId: device.tenant_id, at: new Date().toISOString() }));

        ws.on('pong', () => { ws.isAlive = true; });
        ws.on('close', () => connections.delete(ws));
        ws.on('error', () => connections.delete(ws));
      });
    }).catch(() => {
      socket.write('HTTP/1.1 500 Internal Server Error\r\nConnection: close\r\n\r\n');
      socket.destroy();
    });
  });

  // Ping/pong keeps NAT/proxy sockets alive; dead sockets are pruned.
  const heartbeat = setInterval(() => {
    for (const ws of connections) {
      if (ws.isAlive === false) {
        connections.delete(ws);
        ws.terminate();
        continue;
      }
      ws.isAlive = true;
      try { ws.ping(); } catch { /* socket closing */ }
    }
    // Broadcast connection status to admin for real-time monitoring
    const deviceCount = connections.size;
    if (deviceCount > 0) {
      const statusMessage = JSON.stringify({ type: 'HEARTBEAT', deviceCount, at: new Date().toISOString() });
      for (const ws of connections) {
        if (ws.readyState === WebSocket.OPEN) {
          try { ws.send(statusMessage); } catch { /* socket closing */ }
        }
      }
    }
  }, 30000);
  heartbeat.unref?.();

  wss.on('close', () => clearInterval(heartbeat));

  return wss;
}

function broadcastCommand(command) {
  if (!command || !command.tenantId) return 0;
  const message = JSON.stringify({ type: 'COMMAND', command });
  let delivered = 0;
  for (const ws of connections) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (tenantIdOf(ws) !== command.tenantId) continue;
    try {
      ws.send(message);
      delivered += 1;
    } catch { /* prune on next heartbeat */ }
  }
  return delivered;
}

function broadcastControlUpdate(tenantId, payload) {
  if (!tenantId || !payload) return 0;
  const message = JSON.stringify({ type: 'CONTROL_UPDATE', tenantId, payload });
  let delivered = 0;
  for (const ws of connections) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    if (tenantIdOf(ws) !== tenantId) continue;
    try {
      ws.send(message);
      delivered += 1;
    } catch { /* prune on next heartbeat */ }
  }
  return delivered;
}

function broadcastUpdatePolicy(tenantId, policy) {
  return broadcastControlUpdate(tenantId, { updatePolicy: policy });
}

function broadcastPageControls(tenantId, pageControls) {
  if (tenantId === 'GLOBAL') {
    let delivered = 0;
    const message = JSON.stringify({ type: 'CONTROL_UPDATE', tenantId: 'GLOBAL', payload: { pageControls } });
    for (const ws of connections) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      try {
        ws.send(message);
        delivered += 1;
      } catch { /* prune on next heartbeat */ }
    }
    return delivered;
  }
  if (typeof tenantId === 'string' && tenantId.startsWith('activity:')) {
    const activityId = tenantId.slice('activity:'.length);
    const db = getDb();
    void (async () => {
      for (const ws of connections) {
        if (ws.readyState !== WebSocket.OPEN) continue;
        try {
          const row = await db.get(
            'SELECT activity_id FROM platform_tenant_activity WHERE tenant_id = ? ORDER BY version DESC LIMIT 1',
            [tenantIdOf(ws)]
          );
          if (String(row?.activity_id || '') !== activityId) continue;
          await ws.send(JSON.stringify({
            type: 'CONTROL_UPDATE',
            tenantId: tenantIdOf(ws),
            payload: { pageControls },
          }));
        } catch { /* prune on next heartbeat */ }
      }
    })();
    return connectedDeviceCount();
  }
  return broadcastControlUpdate(tenantId, { pageControls });
}

function connectedDeviceCount(tenantId) {
  if (!tenantId) return connections.size;
  let count = 0;
  for (const ws of connections) if (tenantIdOf(ws) === tenantId) count += 1;
  return count;
}

/** Snapshot of currently live device sockets, for the admin devices console. */
function listConnectedDevices() {
  const list = [];
  for (const ws of connections) {
    if (ws.readyState !== WebSocket.OPEN) continue;
    list.push({
      deviceId: ws.device?.id || null,
      hardwareId: ws.device?.hardware_id || null,
      tenantId: tenantIdOf(ws),
      connectedAt: ws.connectedAt || null,
      status: ws.isAlive === false ? 'STALE' : 'LIVE',
    });
  }
  return list;
}

module.exports = {
  attachLiveChannel,
  broadcastCommand,
  broadcastUpdatePolicy,
  broadcastPageControls,
  connectedDeviceCount,
  listConnectedDevices,
  _connections: connections,
};
