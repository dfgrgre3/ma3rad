export {};

export interface CentralAppBackupInfo {
  id: string;
  tenantId?: string | null;
  tenantName?: string | null;
  deviceId?: string | null;
  deviceName?: string | null;
  name?: string | null;
  type?: string;
  status?: string;
  sizeBytes?: number | null;
  checksum?: string | null;
  notes?: string | null;
  restoreStatus?: 'NONE' | 'REQUESTED' | 'IN_PROGRESS' | 'COMPLETED' | 'FAILED';
  restoreRequestedBy?: string | null;
  restoreRequestedAt?: string | null;
  restoreError?: string | null;
  restoreCompletedAt?: string | null;
  createdAt?: string;
  completedAt?: string | null;
}

export interface LanClientConfig {
  role: 'standalone' | 'host' | 'client';
  hostUrl: string;
  deviceId: string;
  deviceCode: string;
  hostName: string;
  hostFingerprint: string;
  paired: boolean;
}

export interface LanHostStatus {
  enabled: boolean;
  running: boolean;
  port: number;
  addresses: string[];
  error: string | null;
  queueLength: number;
  queueStats?: {
    depth: number; maxQueueLength: number; enqueued: number; completed: number;
    rejected: number; peakDepth: number; maxWaitMs: number;
  };
  fingerprint: string;
  devices: Array<{
    id: string; name: string; deviceCode: string;
    createdAt: string; lastSeenAt: string | null; revoked: boolean; online: boolean;
  }>;
}

declare global {
  type AppUpdatePolicy = {
    channel?: 'STABLE' | 'BETA' | 'ALPHA' | 'PINNED' | null;
    targetVersion?: string | null;
    freezeUpdates?: boolean;
    forceUpdatePending?: boolean;
  };

  type AppUpdateStatus = {
    status: 'idle' | 'unsupported' | 'checking' | 'not-available' | 'downloading' | 'downloaded' | 'error';
    currentVersion: string;
    version?: string;
    releaseName?: string;
    releaseNotes?: string;
    mandatory?: boolean;
    progress?: number;
    error?: string;
    policy?: AppUpdatePolicy | null;
    frozen?: boolean;
  };

  interface Window {
    ceramisys?: {
      savePdf?: (html: string, fileName: string, landscape?: boolean) => Promise<string | null>;
      db?: {
        load?: () => Promise<Uint8Array | null>;
        save?: (bytes: Uint8Array) => Promise<{ ok: boolean; code?: string; retryable?: boolean; path?: string; bytes?: number; error?: string }>;
        // Synchronous durable save used by financial transactions: blocks the
        // renderer until the encrypted file write completes in the main
        // process. Returns DATABASE_SYNC_UNAVAILABLE when the OS secure
        // storage only exposes async APIs on this platform.
        saveSync?: (bytes: Uint8Array) => { ok: boolean; code?: string; retryable?: boolean; path?: string; bytes?: number; error?: string };
        // Incremental durability journal: synchronous append of one committed
        // transaction's statements (fsynced in main), plus load/truncate/clear.
        journalAppendSync?: (recordJson: string) => { ok: boolean; code?: string; retryable?: boolean; bytes?: number; error?: string };
        journalLoad?: () => Promise<{ ok: boolean; records: string[]; code?: string; error?: string }>;
        journalTruncate?: (watermarkSeq: number) => Promise<{ ok: boolean; remainingBytes?: number; error?: string }>;
        journalClear?: () => Promise<{ ok: boolean }>;
        // Encrypted retention archive (e.g. audit logs moved out of the live
        // database): stored under the backups/archives directory.
        saveArchive?: (bytes: Uint8Array, kind: string) => Promise<{ ok: boolean; code?: string; retryable?: boolean; path?: string; fileName?: string; bytes?: number; checksumSha256?: string; error?: string }>;
        decryptLocalBackup?: (bytes: Uint8Array) => Promise<Uint8Array>;
        exportRecoveryKey?: (password: string) => Promise<Uint8Array>;
        decryptBackupWithRecoveryKey?: (
          backupBytes: Uint8Array,
          recoveryFileBytes: Uint8Array,
          password: string
        ) => Promise<Uint8Array>;
        encryptXlsxBackup?: (bytes: Uint8Array, password: string) => Promise<Uint8Array>;
        decryptXlsxBackup?: (bytes: Uint8Array, password: string) => Promise<Uint8Array>;
        backup?: (label?: string) => Promise<{
          ok: boolean;
          path?: string;
          bytes?: number;
          error?: string;
          strategy?: {
            actions: Array<{ type: string; target: string | null; status: string; description: string }>;
            recommendations: Array<{ type: string; action: string }>;
          };
        }>;
        getOffsiteBackupDir?: () => Promise<{ ok: boolean; path: string | null }>;
        setOffsiteBackupDir?: (directory: string) => Promise<{ ok: boolean; path: string | null }>;
        removeBackup?: (fileName: string) => Promise<{ ok: boolean; deleted: boolean; error?: string }>;
        preserveCorrupt?: () => Promise<{ path: string; bytes: number }>;
        createFreshAfterRecovery?: () => Promise<{ ok: boolean; path?: string }>;
        info?: () => Promise<{
          path: string;
          exists: boolean;
          bytes: number;
          backupDir: string;
          error?: string;
          backups?: {
            count: number;
            bytes: number;
            latestAt: string | null;
            latestName: string | null;
            error: string | null;
          };
        }>;
      };
      // Main-process SQLite engine (electron/mainDatabase.js): the live
      // database executes in the Electron main process, not the renderer.
      // Requests are { op, sql?, params?, bytes?, id? }; responses are
      // { ok, data?, error?, code? }.
      dbMain?: {
        call?: (request: Record<string, unknown>) => Promise<{ ok: boolean; data?: any; error?: string; code?: string }>;
        sendSync?: (request: Record<string, unknown>) => { ok: boolean; data?: any; error?: string; code?: string };
      };
      credentials?: {
        get?: () => Promise<{ username: string; password: string; consented: true } | null>;
        set?: (username: string, password: string) => Promise<{ ok: boolean }>;
        clear?: () => Promise<{ ok: boolean }>;
      };
      central?: {
        getServerUrl?: () => Promise<string>;
        getStatus?: () => Promise<{ configured: boolean; activated: boolean }>;
        migrateCredential?: (credential: string) => Promise<{ ok: boolean; alreadyStored: boolean }>;
        clearCredential?: () => Promise<{ ok: boolean }>;
        request?: (request: {
          path: string;
          method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
          headers?: Record<string, string>;
          body?: string;
          traceId?: string;
        }) => Promise<{ ok: boolean; status: number; body: unknown; traceId?: string; durationMs?: number }>;
      };
      /** API key collected by the NSIS installer's custom page (first-run activation prefill). */
      activation?: {
        pending?: () => Promise<{ apiKey: string } | null>;
        clear?: () => Promise<{ ok: boolean }>;
      };
      /** Downloadable feature modules (desktop builds made with CERAMISYS_MODULE_PACKAGES=1). */
      modules?: {
        status: () => Promise<{ configured: boolean; trustConfigured: boolean; buildId: string; installed: Array<{ moduleId: string; version: string }> }>;
        available: () => Promise<Array<{ moduleId: string; version: string; sizeBytes: number; installed: boolean }>>;
        install: (moduleId: string) => Promise<{ moduleId: string; version?: string }>;
        remove: (moduleId: string) => Promise<{ ok: boolean }>;
      };
      centralAppBackup?: {
        status?: () => Promise<{ configured: boolean; activated: boolean }>;
        list?: () => Promise<CentralAppBackupInfo[] | null>;
        pending?: () => Promise<CentralAppBackupInfo | null>;
        upload?: (payload: { fileName: string; name?: string; type?: string }) => Promise<CentralAppBackupInfo>;
        fetchRestore?: (payload: { id: string }) => Promise<{ ok: boolean; bytes: Uint8Array; checksum: string | null }>;
        reportResult?: (payload: { id: string; status: 'IN_PROGRESS' | 'COMPLETED' | 'FAILED'; error?: string }) => Promise<CentralAppBackupInfo>;
        onPendingRestore?: (callback: (pending: CentralAppBackupInfo | null) => void) => () => void;
      };
      sync?: {
        status?: () => Promise<{
          clientConfigured: boolean;
          clientIdentity: {
            tenantId: string; branchId: string; deviceId: string; canManagePolicies?: boolean;
            canPublishHrData?: boolean; canReadHrData?: boolean;
          } | null;
          server: {
            serverEnabled: boolean;
            serverListening: boolean;
            host?: string | null;
            port?: number | null;
            journalEvents?: number;
          };
          clientConfig: {
            url: string;
            tenantId: string;
            branchId: string;
            deviceId: string;
            canManagePolicies: boolean;
            canPublishHrData: boolean;
            canReadHrData: boolean;
            tokenConfigured: boolean;
          } | null;
          clientConfigSource: 'secure-storage' | 'environment' | 'none';
          error: string | null;
        }>;
        getClientConfig?: () => Promise<{
          url: string;
          tenantId: string;
          branchId: string;
          deviceId: string;
          canManagePolicies: boolean;
          canPublishHrData: boolean;
          canReadHrData: boolean;
          tokenConfigured: boolean;
        } | null>;
        saveClientConfig?: (config: {
          url: string;
          token: string;
          tenantId: string;
          branchId: string;
          deviceId: string;
          canManagePolicies: boolean;
          canPublishHrData: boolean;
          canReadHrData: boolean;
        }) => Promise<{
          url: string;
          tenantId: string;
          branchId: string;
          deviceId: string;
          canManagePolicies: boolean;
          canPublishHrData: boolean;
          canReadHrData: boolean;
          tokenConfigured: boolean;
        }>;
        clearClientConfig?: () => Promise<{ ok: boolean }>;
        runSyncNow?: () => Promise<void>;
        pushEvents?: (events: import('./sync').SyncEvent[]) => Promise<import('./sync').SyncPushResult>;
        pullEvents?: (
          scope: string,
          cursor: string | null,
          limit: number
        ) => Promise<import('./sync').SyncPullResult>;
        pullSnapshot?: (
          scope: string,
          cursor: string | null,
          pin: string | null,
          limit: number
        ) => Promise<import('./sync').SyncSnapshotResult | null>;
      };
      tailscale?: {
        status?: () => Promise<{
          installed: boolean;
          running: boolean;
          ip: string | null;
          nodeName?: string;
          dnsName?: string | null;
          error?: string;
          peers?: Array<{ name: string; ip: string | null; dnsName?: string | null; online: boolean; os?: string }>;
        }>;
        connect?: (authKey?: string) => Promise<{ ok: boolean; stdout?: string; error?: string }>;
        disconnect?: () => Promise<{ ok: boolean; stdout?: string; error?: string }>;
      };
      tailscale?: {
        status?: () => Promise<{
          installed: boolean;
          running: boolean;
          ip: string | null;
          nodeName?: string;
          dnsName?: string | null;
          error?: string;
          peers?: Array<{ name: string; ip: string | null; dnsName?: string | null; online: boolean; os?: string }>;
        }>;
        connect?: (authKey?: string) => Promise<{ ok: boolean; stdout?: string; error?: string }>;
        disconnect?: () => Promise<{ ok: boolean; stdout?: string; error?: string }>;
      };
      app?: {
        setBranding?: (payload: { title?: string; iconDataUrl?: string }) => Promise<{ ok: boolean }>;
        info?: () => Promise<{
          version: string;
          packaged: boolean;
          dataDir: string;
          backupDir: string;
          system?: {
            platform: string;
            arch: string;
            osRelease: string;
            cpuCount: number;
            totalMemoryBytes: number;
            freeMemoryBytes: number;
            processUptimeSeconds: number;
            processMemoryBytes: number;
            processHeapUsedBytes: number;
            electronProcessMemoryBytes?: number;
            electronProcessCpuPercent?: number | null;
            disk: { available: true; freeBytes: number; totalBytes: number } | { available: false; error: string };
          };
        }>;
        openFolder?: (target?: 'data' | 'backups') => Promise<{ ok: boolean; path?: string; error?: string }>;
        relaunch?: () => Promise<{ ok: boolean }>;
        onBeforeClose?: (callback: (requestId: number) => void | Promise<void>) => () => void;
        notifyCloseReady?: (requestId: number, result: { ok: boolean; error?: string }) => void;
      };
      diagnostics?: {
        reportError?: (report: { kind: string; message: string; stack?: string }) => Promise<{ ok: boolean }>;
        /** Outbound central/sync request outcomes recorded by the main process (sync read). */
        connectivityTracesSync?: () => Array<{
          traceId: string;
          kind: 'CENTRAL' | 'SYNC';
          method: string;
          target: string;
          status: 'OK' | 'TIMEOUT' | 'ERROR';
          httpStatus: number | null;
          durationMs: number;
          error: string | null;
          at: string;
        }>;
      };
      platform?: {
        commandResult?: (commandId: string, ok: boolean, error?: string) => Promise<unknown>;
        getLockState?: () => Promise<{ locked: boolean }>;
        setLock?: (locked: boolean) => Promise<{ locked: boolean }>;
        relaunch?: () => Promise<unknown>;
        onLiveCommand?: (callback: (command: {
          id: string;
          tenantId: string;
          command: string;
          payload: Record<string, unknown>;
          status: string;
          createdAt: string;
        }) => void) => (() => void) | void;
        clearCache?: () => Promise<unknown>;
        restartSync?: () => Promise<unknown>;
        exportData?: (path: string) => Promise<unknown>;
        importConfig?: (path: string) => Promise<unknown>;
        takeScreenshot?: (path: string) => Promise<unknown>;
      };
      security?: {
        encryptDatabaseSecret?: (secret: string) => Promise<string>;
        decryptDatabaseSecret?: (payload: string) => Promise<string>;
      };
      notifications?: {
        show?: (payload: { title: string; body?: string }) => Promise<{ ok: boolean; supported?: boolean }>;
      };
      updater?: {
        getStatus?: () => Promise<AppUpdateStatus>;
        check?: () => Promise<AppUpdateStatus>;
        install?: () => Promise<{ ok: boolean }>;
        setPolicy?: (policy: AppUpdatePolicy | null) => Promise<AppUpdateStatus>;
        onStatus?: (callback: (status: AppUpdateStatus) => void) => () => void;
      };
      printing?: {
        listPrinters?: () => Promise<{ ok: boolean; printers: string[]; error?: string }>;
        raw?: (
          bytes: Uint8Array,
          printerName: string,
          options?: { transport?: 'system' | 'network'; host?: string; port?: number }
        ) => Promise<{ ok: boolean; error?: string }>;
        rawCups?: (bytes: Uint8Array, printerName: string) => Promise<{ ok: boolean; error?: string }>;
      };
      license?: {
        getHwid?: () => Promise<string>;
        getMode?: () => Promise<'account' | 'hardwa'>;
        setMode?: (request: {
          mode: 'account' | 'hardwa';
          username: string;
          password: string;
        }) => Promise<{ ok: boolean; mode: 'account' | 'hardwa' }>;
        load?: () => Promise<{ active: boolean; reason?: string; license?: any; hwid: string; currentHwid?: string; boundHwid?: string }>;
        save?: (payload: any) => Promise<{ ok: boolean; hwid?: string; error?: string; message?: string }>;
        clear?: () => Promise<{ ok: boolean }>;
      };
      documents?: {
        importFile?: (options?: { purpose?: 'employee' }) => Promise<{
          ok: boolean;
          canceled?: boolean;
          storageName?: string;
          fileName?: string;
          mimeType?: string;
          fileSize?: number;
          checksum?: string;
          error?: string;
        }>;
        openFile?: (storageName: string) => Promise<{ ok: boolean; error?: string }>;
        readFile?: (storageName: string) => Promise<{ ok: boolean; bytes?: Uint8Array; error?: string }>;
        downloadFile?: (storageName: string, fileName: string) => Promise<{ ok: boolean; canceled?: boolean; error?: string }>;
        commitEmployeeImport?: (storageName: string) => Promise<{ ok: boolean; error?: string }>;
        discardEmployeeImport?: (storageName: string) => Promise<{ ok: boolean; error?: string }>;
        recognizePage?: (imageData: Uint8Array) => Promise<{ ok: boolean; text?: string; error?: string }>;
        finishOcr?: () => Promise<{ ok: boolean; error?: string }>;
        info?: () => Promise<{ ok: boolean; directory?: string; maxBytes?: number }>;
      };
      qrMenu?: {
        configure?: (config: { enabled: boolean; port?: number; proxySecret?: string }) => Promise<{
          enabled: boolean; running: boolean; port: number; addresses: string[]; error: string | null;
        }>;
        getInfo?: () => Promise<{
          enabled: boolean; running: boolean; port: number; addresses: string[]; error: string | null;
        }>;
        onRequest?: (callback: (request: { id: number; op: string; payload?: Record<string, unknown> }) => void) => () => void;
        respond?: (payload: { id: number; ok: boolean; data?: unknown; error?: string }) => void;
      };
      lanClient?: {
        getConfig?: () => Promise<LanClientConfig>;
        setRole?: (role: 'standalone' | 'host' | 'client') => Promise<LanClientConfig>;
        pair?: (payload: { hostUrl: string; code: string; name?: string }) => Promise<LanClientConfig>;
        unpair?: () => Promise<LanClientConfig>;
        call?: (op: string, payload?: unknown) => Promise<unknown>;
        snapshot?: () => Promise<Uint8Array>;
        onEvent?: (callback: (event: { type: string; [key: string]: unknown }) => void) => () => void;
      };
      lanHost?: {
        configure?: (config: { enabled: boolean; port?: number }) => Promise<LanHostStatus>;
        getInfo?: () => Promise<LanHostStatus>;
        createPairingCode?: () => Promise<{ code: string; expiresInMs: number }>;
        revokeDevice?: (deviceId: string) => Promise<{ ok: boolean }>;
        onRequest?: (callback: (request: {
          id: number; op: string; payload?: unknown;
          device: { id: string; name: string; deviceCode: string };
        }) => void) => () => void;
        respond?: (payload: { id: number; ok: boolean; data?: unknown; error?: string }) => void;
        broadcast?: (payload: Record<string, unknown>) => void;
      };
      devices?: {
        hubStart?: (payload: {
          key: string;
          host: string;
          port?: number;
          protocol?: 'adms-tcp' | 'adms-http' | 'adms-https' | 'raw-tcp' | 'json-http' | 'serial';
          path?: string;
          intervalMs?: number;
        }) => Promise<{ ok: boolean; error?: string }>;
        hubStop?: (payload: { key: string }) => Promise<{ ok: boolean; error?: string }>;
        hubStatus?: () => Promise<{
          ok: boolean;
          connections?: Array<{
            key: string;
            transport: 'tcp' | 'http' | 'serial';
            status: string;
            lastError: string | null;
            connectedAt: string | null;
            lastPollAt: string | null;
            startedAt: string;
            punchesReceived: number;
          }>;
          error?: string;
        }>;
        listSerialPorts?: () => Promise<{
          ok: boolean;
          ports?: Array<{ path: string; manufacturer: string | null; serialNumber: string | null; vendorId: string | null; productId: string | null }>;
          error?: string;
        }>;
        onPunch?: (callback: (payload: {
          key: string;
          punch: {
            employeeCode: string | null;
            deviceTimestamp: string | null;
            deviceEventType: string;
            rawData: string;
          };
        }) => void) => () => void;
      };
    };
  }
}
