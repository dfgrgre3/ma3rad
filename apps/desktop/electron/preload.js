const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('ceramisys', {
  savePdf: (html, fileName, landscape) => ipcRenderer.invoke('export:pdf', { html, fileName, landscape }),
  db: {
    load: () => ipcRenderer.invoke('db:load'),
    save: (bytes) => ipcRenderer.invoke('db:save', bytes),
    saveSync: (bytes) => ipcRenderer.sendSync('db:save-sync', bytes),
    journalAppendSync: (recordJson) => ipcRenderer.sendSync('db:journal-append-sync', recordJson),
    journalLoad: () => ipcRenderer.invoke('db:journal-load'),
    journalTruncate: (watermark) => ipcRenderer.invoke('db:journal-truncate', watermark),
    journalClear: () => ipcRenderer.invoke('db:journal-clear'),
    saveArchive: (bytes, kind) => ipcRenderer.invoke('db:save-archive', bytes, kind),
    decryptLocalBackup: (bytes) => ipcRenderer.invoke('db:decrypt-local-backup', bytes),
    exportRecoveryKey: (password) => ipcRenderer.invoke('db:export-recovery-key', password),
    decryptBackupWithRecoveryKey: (backupBytes, recoveryFileBytes, password) =>
      ipcRenderer.invoke('db:decrypt-backup-with-recovery-key', backupBytes, recoveryFileBytes, password),
    encryptXlsxBackup: (bytes, password) => ipcRenderer.invoke('db:encrypt-xlsx-backup', bytes, password),
    decryptXlsxBackup: (bytes, password) => ipcRenderer.invoke('db:decrypt-xlsx-backup', bytes, password),
    backup: (label) => ipcRenderer.invoke('db:backup', label),
    getOffsiteBackupDir: () => ipcRenderer.invoke('db:offsite-backup-dir:get'),
    setOffsiteBackupDir: (directory) => ipcRenderer.invoke('db:offsite-backup-dir:set', directory),
    removeBackup: (fileName) => ipcRenderer.invoke('db:remove-backup', fileName),
    preserveCorrupt: () => ipcRenderer.invoke('db:preserve-corrupt'),
    createFreshAfterRecovery: () => ipcRenderer.invoke('db:create-fresh-after-recovery'),
    info: () => ipcRenderer.invoke('db:info'),
  },
  // Main-process SQLite engine (node:sqlite in electron/mainDatabase.js).
  // `call` is the async channel (open/openFromFile/query/export for the async
  // service); `sendSync` backs the renderer's synchronous sql.js-shaped
  // facade and must never be used for openFromFile (loadPersistedBytes is
  // async file IO in the main process).
  dbMain: {
    call: (request) => ipcRenderer.invoke('dbMain:call', request),
    sendSync: (request) => ipcRenderer.sendSync('dbMain:sync', request),
  },
  credentials: {
    get: () => ipcRenderer.invoke('credentials:get'),
    set: (username, password) => ipcRenderer.invoke('credentials:set', { username, password }),
    clear: () => ipcRenderer.invoke('credentials:clear'),
  },
  central: {
    getServerUrl: () => ipcRenderer.invoke('central:get-server-url'),
    getStatus: () => ipcRenderer.invoke('central:get-status'),
    migrateCredential: (credential) => ipcRenderer.invoke('central:migrate-credential', credential),
    clearCredential: () => ipcRenderer.invoke('central:clear-credential'),
    request: (request) => ipcRenderer.invoke('central:request', request),
  },
  activation: {
    pending: () => ipcRenderer.invoke('activation:pending-read'),
    clear: () => ipcRenderer.invoke('activation:pending-clear'),
  },
  modules: {
    status: () => ipcRenderer.invoke('modules:status'),
    available: () => ipcRenderer.invoke('modules:available'),
    install: (moduleId) => ipcRenderer.invoke('modules:install', moduleId),
    remove: (moduleId) => ipcRenderer.invoke('modules:remove', moduleId),
  },
  centralAppBackup: {
    status: () => ipcRenderer.invoke('central-app-backup:status'),
    list: () => ipcRenderer.invoke('central-app-backup:list'),
    pending: () => ipcRenderer.invoke('central-app-backup:pending'),
    upload: (payload) => ipcRenderer.invoke('central-app-backup:upload', payload),
    fetchRestore: (payload) => ipcRenderer.invoke('central-app-backup:fetch-restore', payload),
    reportResult: (payload) => ipcRenderer.invoke('central-app-backup:report-result', payload),
    onPendingRestore: (callback) => {
      const handler = (_event, pending) => callback(pending);
      ipcRenderer.on('central-app-backup:pending', handler);
      return () => ipcRenderer.removeListener('central-app-backup:pending', handler);
    },
  },
  sync: {
    status: () => ipcRenderer.invoke('sync:status'),
    pushEvents: (events) => ipcRenderer.invoke('sync:push', events),
    pullEvents: (scope, cursor, limit) => ipcRenderer.invoke('sync:pull', scope, cursor, limit),
    pullSnapshot: (scope, cursor, pin, limit) => ipcRenderer.invoke('sync:pull-snapshot', scope, cursor, pin, limit),
    getClientConfig: () => ipcRenderer.invoke('sync:client-config:get'),
    saveClientConfig: (config) => ipcRenderer.invoke('sync:client-config:save', config),
    clearClientConfig: () => ipcRenderer.invoke('sync:client-config:clear'),
  },
  tailscale: {
    status: () => ipcRenderer.invoke('tailscale:status'),
    connect: (authKey) => ipcRenderer.invoke('tailscale:connect', authKey),
    disconnect: () => ipcRenderer.invoke('tailscale:disconnect'),
  },
  app: {
    setBranding: (payload) => ipcRenderer.invoke('app:set-branding', payload),
    info: () => ipcRenderer.invoke('app:info'),
    openFolder: (target) => ipcRenderer.invoke('app:openFolder', target),
    relaunch: () => ipcRenderer.invoke('app:relaunch'),
    requestShutdown: () => ipcRenderer.invoke('app:requestShutdown'),
    onBeforeClose: (callback) => {
      const handler = (_event, request) => callback(request?.requestId);
      ipcRenderer.on('app:before-close', handler);
      return () => ipcRenderer.removeListener('app:before-close', handler);
    },
    notifyCloseReady: (requestId, result) => ipcRenderer.send('app:close-ready', { ...result, requestId }),
  },
  diagnostics: {
    reportError: (report) => ipcRenderer.invoke('diagnostics:renderer-error', report),
    connectivityTracesSync: () => ipcRenderer.sendSync('diagnostics:connectivity-traces-sync'),
  },
  platform: {
    commandResult: (commandId, ok, error) =>
      ipcRenderer.invoke('platform:command-result', { commandId, ok, error }),
    getLockState: () => ipcRenderer.invoke('platform:lock-state'),
    setLock: (locked) => ipcRenderer.invoke('platform:set-lock', locked),
    relaunch: () => ipcRenderer.invoke('platform:relaunch'),
    clearCache: () => ipcRenderer.invoke('platform:clear-cache'),
    restartSync: () => ipcRenderer.invoke('platform:restart-sync'),
    takeScreenshot: (path) => ipcRenderer.invoke('platform:take-screenshot', path),
    exportData: (exportPath) => ipcRenderer.invoke('platform:export-data', exportPath),
    importConfig: (configPath) => ipcRenderer.invoke('platform:import-config', configPath),
    onLiveCommand: (callback) => {
      const handler = (_event, payload) => {
        if (payload?.type === 'LOCK_STATE') {
          window.dispatchEvent(new CustomEvent('platform-lock-changed', { detail: { locked: Boolean(payload.locked) } }));
          return;
        }
        if (payload?.type === 'COMMAND' && payload.command) callback(payload.command);
        if (payload?.type === 'CONTROL_UPDATE' && payload.payload) {
          window.dispatchEvent(new CustomEvent('platform-control-update', { detail: payload }));
        }
        if (payload?.type === 'HEARTBEAT') {
          window.dispatchEvent(new CustomEvent('platform-heartbeat', { detail: payload }));
        }
      };
      ipcRenderer.on('platform:live-command', handler);
      return () => ipcRenderer.removeListener('platform:live-command', handler);
    },
  },
  updater: {
    getStatus: () => ipcRenderer.invoke('app:update-status'),
    check: () => ipcRenderer.invoke('app:update-check'),
    install: () => ipcRenderer.invoke('app:update-install'),
    setPolicy: (policy) => ipcRenderer.invoke('app:update-policy-set', policy),
    onStatus: (callback) => {
      const handler = (_event, status) => callback(status);
      ipcRenderer.on('app:update-status', handler);
      return () => ipcRenderer.removeListener('app:update-status', handler);
    },
  },
  printing: {
    listPrinters: () => ipcRenderer.invoke('print:listPrinters'),
    raw: (bytes, printerName, options) => ipcRenderer.invoke('print:raw', {
      bytes: Array.from(bytes || []),
      printerName,
      transport: options?.transport,
      host: options?.host,
      port: options?.port,
    }),
    rawCups: (bytes, printerName) => ipcRenderer.invoke('print:rawCups', { bytes: Array.from(bytes || []), printerName }),
  },
  scale: {
    /** Resolves { ok, weightKg, stable } or { ok:false, error }. config: { transport:'serial'|'tcp', path|host+port, baudRate, ... } */
    read: (config) => ipcRenderer.invoke('scale:read', config || {}),
  },
  eta: {
    signerStatus: () => ipcRenderer.invoke('eta:signer-status'),
    configureSigner: (options) => ipcRenderer.invoke('eta:signer-configure', { libPath: options?.libPath, slotIndex: options?.slotIndex }),
    setPin: (pin) => ipcRenderer.invoke('eta:signer-set-pin', { pin }),
    /** Resolves to the signed document; rejects with the signer's error message. */
    sign: async (document) => {
      const res = await ipcRenderer.invoke('eta:sign', document);
      if (!res?.ok) throw new Error(res?.error || 'تعذر توقيع المستند.');
      return res.document;
    },
  },
  documents: {
    importFile: (options) => ipcRenderer.invoke('documents:import', options),
    openFile: (storageName) => ipcRenderer.invoke('documents:open', storageName),
    readFile: (storageName) => ipcRenderer.invoke('documents:read', storageName),
    downloadFile: (storageName, fileName) => ipcRenderer.invoke('documents:download', storageName, fileName),
    commitEmployeeImport: (storageName) => ipcRenderer.invoke('documents:employee-import-commit', storageName),
    discardEmployeeImport: (storageName) => ipcRenderer.invoke('documents:employee-import-discard', storageName),
    recognizePage: (imageData) => ipcRenderer.invoke('documents:ocr-page', imageData),
    finishOcr: () => ipcRenderer.invoke('documents:ocr-finish'),
    info: () => ipcRenderer.invoke('documents:info'),
  },
  license: {
    getHwid: () => ipcRenderer.invoke('license:get-hwid'),
    getMode: () => ipcRenderer.invoke('license-mode:get'),
    setMode: (request) => ipcRenderer.invoke('license-mode:set', request),
    load: () => ipcRenderer.invoke('license:load'),
    save: (payload) => ipcRenderer.invoke('license:save', payload),
    applyOfflineLicense: (certificate) => ipcRenderer.invoke('license:apply-offline', certificate),
    exportOfflineRequest: (customerInfo) => ipcRenderer.invoke('license:export-offline-request', customerInfo),
    clear: () => ipcRenderer.invoke('license:clear'),
  },
  security: {
    checkIntegrity: () => ipcRenderer.invoke('security:check-integrity'),
    encryptDatabaseSecret: (secret) => ipcRenderer.invoke('security:encrypt-db-secret', secret),
    decryptDatabaseSecret: (payload) => ipcRenderer.invoke('security:decrypt-db-secret', payload),
  },
  notifications: {
    show: (payload) => ipcRenderer.invoke('notifications:show', payload),
  },
  devices: {
    hubStart: (payload) => ipcRenderer.invoke('devices:hub-start', payload),
    hubStop: (payload) => ipcRenderer.invoke('devices:hub-stop', payload),
    hubStatus: () => ipcRenderer.invoke('devices:hub-status'),
    listSerialPorts: () => ipcRenderer.invoke('devices:list-serial-ports'),
    onPunch: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('devices:punch', handler);
      return () => ipcRenderer.removeListener('devices:punch', handler);
    },
  },
  qrMenu: {
    configure: (config) => ipcRenderer.invoke('qrMenu:configure', config),
    getInfo: () => ipcRenderer.invoke('qrMenu:info'),
    onRequest: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('qr-menu:request', handler);
      return () => ipcRenderer.removeListener('qr-menu:request', handler);
    },
    respond: (payload) => ipcRenderer.send('qr-menu:response', payload),
  },
  lanClient: {
    getConfig: () => ipcRenderer.invoke('lanClient:get-config'),
    setRole: (role) => ipcRenderer.invoke('lanClient:set-role', role),
    pair: (payload) => ipcRenderer.invoke('lanClient:pair', payload),
    unpair: () => ipcRenderer.invoke('lanClient:unpair'),
    call: (op, payload) => ipcRenderer.invoke('lanClient:call', { op, payload }),
    snapshot: () => ipcRenderer.invoke('lanClient:snapshot'),
    onEvent: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('lan-client:event', handler);
      return () => ipcRenderer.removeListener('lan-client:event', handler);
    },
  },
  lanHost: {
    configure: (config) => ipcRenderer.invoke('lanHost:configure', config),
    getInfo: () => ipcRenderer.invoke('lanHost:info'),
    createPairingCode: () => ipcRenderer.invoke('lanHost:create-pairing-code'),
    revokeDevice: (deviceId) => ipcRenderer.invoke('lanHost:revoke-device', deviceId),
    onRequest: (callback) => {
      const handler = (_event, payload) => callback(payload);
      ipcRenderer.on('lan-host:request', handler);
      return () => ipcRenderer.removeListener('lan-host:request', handler);
    },
    respond: (payload) => ipcRenderer.send('lan-host:response', payload),
    broadcast: (payload) => ipcRenderer.send('lan-host:broadcast', payload),
  },
});
