const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage, session, nativeImage } = require('electron');
const path = require('path');
const os = require('node:os');
const fs = require('fs/promises');
const fsSync = require('fs');
const { randomBytes } = require('node:crypto');
const { createFileLogger, registerProcessErrorHandlers } = require('./diagnostics');

// Show all Chromium/Electron diagnostics in the terminal when running from CLI.
try { app.commandLine.appendSwitch('enable-logging'); } catch { /* app may be unavailable */ }
const safeStorageCompat = require('./safeStorageCompat');
const { registerPrintingHandlers } = require('./printing');
const { registerScaleHandlers } = require('./scaleReader');
const {
  registerDatabaseHandlers,
  decryptDatabaseBytes,
  hasDatabaseMagic,
  readOrCreateDatabaseKey,
  verifySQLiteDatabaseBytes,
} = require('./databaseHandlers');
const { createMainDatabaseEngine, registerMainDatabaseHandlers } = require('./mainDatabase');
const { createAppBackupClient, registerCentralAppBackupHandlers, startPendingRestoreWatcher } = require('./centralAppBackup');
const { registerAppHandlers } = require('./appHandlers');
const { ModuleStore, computeBuildId } = require('./modulePackages');
const { createModuleDelivery, registerModuleHandlers, registerModuleProtocol } = require('./moduleDelivery');
const { registerDocumentHandlers } = require('./documentHandlers');
const { registerDeviceHubHandlers, stopAll: stopAllDeviceLinks } = require('./deviceHub');
const { isAllowedAppUrl, isAllowedIpcSender, openExternalUrl } = require('./security');
const { installGracefulClose } = require('./gracefulShutdown');
const { createHttpSyncClient, createSyncRelay } = require('./syncRelay');
const { resolveCentralRequest, sanitizeCentralHeaders } = require('./centralApi');
const { createConnectivityTraceStore, normalizeTraceId } = require('./connectivityTraces');
const {
  loadSyncClientConfig,
  registerSyncClientConfigHandlers,
} = require('./syncClientConfig');
const tailscaleService = require('./tailscaleService');
const { registerLicenseHandlers } = require('./licenseGuard');
const { registerNotificationHandlers } = require('./notificationHandlers');
const qrMenuServer = require('./qrMenuServer');
const lanHostServer = require('./lanHostServer');
const lanClient = require('./lanClient');
const { configureAutoUpdater, createRollbackBackup } = require('./autoUpdater');
const { registerPlatformCommandHandlers } = require('./platformCommands');
const { startPlatformLiveSocket } = require('./platformLiveSocket');
// electron-updater is lazily loaded in autoUpdater.js to avoid accessing 'app' before ready
const { getMaxDatabaseSize, getMaxV8HeapSize } = require('./databaseMemoryPolicy');
const { configureHwidCache, warmUpHardwareId, getHardwareId } = require('./hardwareId');
const { getEnv } = require('./env');

// ───────────────────────────── Environment ────────────────────────────────────
//   LICENSE_MODE=account|hardwa   (default: hardwa; overridden by the protected saved mode)
//     "account"  -> slots are bound to the licensed account + credential only.
//                  A fresh machine activates with EDAR code + account and runs
//                  on any hardware that has the credential.
//     "hardwa"   -> existing behaviour: license is bound to this machine's
//                  hardware fingerprint (getHardwareId). Use this only when
//                  your license is issued per device.
//                 Override with the process environment (set in the target) and
//                 do not rely on .env for shipped builds: process.env is not
//                 guaranteed to be backed by a file in production.
//   CERAMISYS_USER_DATA_DIR  -> absolute path for the application data folder.
//   CENTRAL_API_URL          -> central platform base URL.
// ─────────────────────────────────────────────────────────────────────────────
let LICENSE_MODE = getEnv().LICENSE_MODE || 'hardwa';
LICENSE_MODE = String(LICENSE_MODE).trim().toLowerCase();
if (LICENSE_MODE !== 'account' && LICENSE_MODE !== 'hardwa') {
  LICENSE_MODE = 'hardwa';
}
console.info(`[init] LICENSE_MODE=${LICENSE_MODE}`);

// Load the documented local .env.local and .env files for development launches.
// Explicit process environment values take precedence, followed by .env.local,
// then .env; packaged deployments can set the same variables in the process environment.
for (const envName of ['.env.local', '.env']) {
  try {
    const appEnvFile = path.resolve(__dirname, '..', envName);
    const repoEnvFile = path.resolve(__dirname, '..', '..', '..', envName);
    const envFile = fsSync.readFileSync(fsSync.existsSync(appEnvFile) ? appEnvFile : repoEnvFile, 'utf8');
    for (const line of envFile.split(/\r?\n/)) {
      const match = line.match(/^\s*(CENTRAL_API_URL|CERAMISYS_USER_DATA_DIR|VITE_DEV_SERVER_URL)\s*=\s*(.*?)\s*$/);
      if (!match || process.env[match[1]]) continue;
      const value = match[2].replace(/^(['"])(.*)\1$/, '$2');
      process.env[match[1]] = value;
    }
  } catch { /* env file is optional */ }
}

// Keep application data in the OS-standard roaming profile. This is always
// writable, even when the app itself is installed under Program Files.
// End-to-end tests point CERAMISYS_USER_DATA_DIR at a throwaway folder so a
// test run never touches a real installation's data.
const configuredDataDir = getEnv().CERAMISYS_USER_DATA_DIR;
if (configuredDataDir && !path.isAbsolute(configuredDataDir)) {
  console.warn('CERAMISYS_USER_DATA_DIR must be an absolute path; using the OS application data directory.');
}
const APP_DATA_DIR = configuredDataDir && path.isAbsolute(configuredDataDir)
  ? path.resolve(getEnv().CERAMISYS_USER_DATA_DIR)
  : path.join(app.getPath('appData'), 'CeramiSysERP');
app.setPath('userData', APP_DATA_DIR);
// بدء حساب بصمة العتاد (HWID) في الخلفية بأسرع وقت ممكن لتجنب تجميد
// Main Process لاحقاً عند أول استدعاء متزامن لـ getHardwareId().
configureHwidCache(APP_DATA_DIR);
void warmUpHardwareId();
function isIsolatedE2ERun() {
  if (!getEnv().CERAMISYS_E2E || !configuredDataDir || !path.isAbsolute(configuredDataDir)) {
    return false;
  }
  try {
    if (!fsSync.existsSync(configuredDataDir)) return false;
    const tempRoot = fsSync.realpathSync(os.tmpdir());
    const dataDir = fsSync.realpathSync(configuredDataDir);
    const relative = path.relative(tempRoot, dataDir);
    return relative !== '' && relative !== '..' && !relative.startsWith(`..${path.sep}`)
      && !path.isAbsolute(relative) && path.basename(dataDir).startsWith('ceramisys-e2e-');
  } catch (error) {
    console.warn('Could not verify isolated E2E data directory; enforcing the single-instance lock.', error);
    return false;
  }
}
const isE2EIsolated = isIsolatedE2ERun();
if (getEnv().CERAMISYS_E2E && !isE2EIsolated) {
  console.warn('CERAMISYS_E2E was ignored because CERAMISYS_USER_DATA_DIR is not an isolated temporary directory.');
}
const logger = createFileLogger({
  fs: fsSync,
  path,
  logDirectory: path.join(APP_DATA_DIR, 'logs'),
});
logger.installConsole();
logger.write('info', 'Application diagnostics initialized');
registerProcessErrorHandlers(process, app, logger);
// Outbound request outcomes (central API + branch sync) keyed by trace id.
// Read synchronously by the renderer's alert scan through diagnostics IPC.
const connectivityTraces = createConnectivityTraceStore();
const DATA_DIR = path.join(APP_DATA_DIR, 'data');
const BACKUP_DIR = path.join(APP_DATA_DIR, 'backups');
const DB_FILE = path.join(DATA_DIR, 'ceramisys.sqlite');
const REMEMBERED_CREDENTIALS_FILE = path.join(APP_DATA_DIR, 'remembered-login.enc');

// Security: Anti-debugging & inspection switches
const dangerousSwitches = ['--inspect', '--inspect-brk', '--remote-debugging-port'];
if (app.isPackaged && dangerousSwitches.some(sw => process.argv.some(arg => arg.startsWith(sw)))) {
  app.quit();
}

// Keep Chromium's default GPU selection enabled so rendering is not forced onto
// the CPU; retain the memory cap for low-spec devices.
app.commandLine.appendSwitch('js-flags', `--max-old-space-size=${getMaxV8HeapSize(process.arch)}`);
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion,Translate,InterestFeedContentSuggestions');

// Security: Allowed origins for IPC communication
const ALLOWED_ORIGINS = new Set([
  'http://localhost:5173', // Vite dev server
  'http://127.0.0.1:5173', // Alternative localhost
]);

const APP_HTML_PATH = path.join(__dirname, '../dist/index.html');

// Security: Validate IPC senderFrame
function validateIpcSender(event) {
  if (isAllowedIpcSender(event, {
    isPackaged: app.isPackaged,
    appHtmlPath: APP_HTML_PATH,
    allowedOrigins: ALLOWED_ORIGINS,
  })) {
    return true;
  }

  console.error(`Security: Blocked IPC call from unauthorized senderFrame: ${event?.senderFrame?.url || 'unknown'}`);
  throw new Error('Unauthorized IPC caller');
}

ipcMain.handle('diagnostics:renderer-error', (event, report) => {
  validateIpcSender(event);
  if (!report || typeof report !== 'object') throw new Error('Invalid renderer error report.');
  const kind = typeof report.kind === 'string' ? report.kind.slice(0, 80) : 'renderer-error';
  const message = typeof report.message === 'string' ? report.message.slice(0, 4000) : 'Unknown renderer error';
  const stack = typeof report.stack === 'string' ? report.stack.slice(0, 12000) : '';
  logger.write('error', `[renderer:${kind}] ${message}`, stack);
  return { ok: true };
});

ipcMain.on('diagnostics:connectivity-traces-sync', (event) => {
  try {
    validateIpcSender(event);
    event.returnValue = connectivityTraces.list();
  } catch {
    event.returnValue = [];
  }
});

ipcMain.handle('app:set-branding', (event, payload) => {
  validateIpcSender(event);
  if (!payload || typeof payload !== 'object') return { ok: false };
  const win = BrowserWindow.fromWebContents(event.sender) || BrowserWindow.getAllWindows()[0];
  const title = typeof payload.title === 'string' ? payload.title.trim().slice(0, 120) : '';
  if (title) {
    try { app.setName(title); } catch { /* ignore */ }
    if (win && !win.isDestroyed()) {
      win.setTitle(title);
    }
  }
  const iconDataUrl = typeof payload.iconDataUrl === 'string' ? payload.iconDataUrl.trim() : '';
  if (iconDataUrl.startsWith('data:image/') && win && !win.isDestroyed()) {
    try {
      const img = nativeImage.createFromDataURL(iconDataUrl);
      if (!img.isEmpty()) {
        win.setIcon(img);
      }
    } catch { /* ignore invalid image */ }
  }
  return { ok: true };
});

// Security: Validate data size limits
const MAX_DB_SIZE = getMaxDatabaseSize(os.totalmem(), process.arch);
const MAX_PRINT_DATA = 10 * 1024 * 1024; // 10MB for print data
let syncClient = null;
let activeSyncClientConfig = null;
let syncClientConfigSource = 'none';
let syncRelay = null;
let syncStartupError = null;
let syncInitialization = Promise.resolve();
let restartAfterGracefulClose = false;
let shutdownAfterGracefulClose = false;
let pendingUpdateInstall = false;
let updateController = null;
let platformLiveSocket = null;

// E2E runs use isolated temporary data directories and may launch multiple
// Electron instances sequentially in one worker. Keep the production single-
// instance guarantee, but do not let a stale test process block the next case.
const gotLock = isE2EIsolated ? true : app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const [win] = BrowserWindow.getAllWindows();
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
    }
  });
}

function ensureDirs() {
  fsSync.mkdirSync(DATA_DIR, { recursive: true });
  fsSync.mkdirSync(BACKUP_DIR, { recursive: true });
}

async function databaseFileExists() {
  try {
    await fs.stat(DB_FILE);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 768,
    minWidth: 480,
    minHeight: 560,
    show: false,
    title: 'سيراميسيس - نظام إدارة معرض السيراميك ومواد التشطيب',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: true,
      spellcheck: false,
    }
  });

  win.once('ready-to-show', () => {
    if (!win.isDestroyed()) win.show();
  });

  // Security: Block internal navigation away from the application
  win.webContents.on('will-navigate', (event, navigationUrl) => {
    if (!isAllowedAppUrl(navigationUrl, {
      isPackaged: app.isPackaged,
      appHtmlPath: APP_HTML_PATH,
      allowedOrigins: ALLOWED_ORIGINS,
    })) {
      event.preventDefault();
      console.warn(`Security: Prevented navigation to ${navigationUrl}`);
    }
  });

  // Security: Prevent arbitrary new windows, open approved external web links in OS browser
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url === 'about:blank') {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          webPreferences: {
            preload: path.join(__dirname, 'print-preload.js'),
            nodeIntegration: false,
            contextIsolation: true,
            sandbox: true,
            webSecurity: true,
            allowRunningInsecureContent: false,
          },
        },
      };
    }
    openExternalUrl(shell, url);
    return { action: 'deny' };
  });

  installGracefulClose({
    win,
    ipcMain,
    dialog,
    validateIpcSender,
    onApprovedClose: async () => {
      if (pendingUpdateInstall) {
        const backupPath = await createRollbackBackup({
          fs, path, dbFile: DB_FILE, backupDir: BACKUP_DIR, version: app.getVersion(),
        });
        console.info(`[updater] Created encrypted rollback backup: ${backupPath}`);
        if (!updateController?.installNow()) {
          console.error('[updater] Downloaded update was not ready after graceful shutdown.');
          throw new Error('The downloaded update is no longer ready to install.');
        }
        pendingUpdateInstall = false;
        return;
      }
      if (shutdownAfterGracefulClose) {
        shutdownAfterGracefulClose = false;
        app.quit();
        return;
      }
      if (!restartAfterGracefulClose) return;
      restartAfterGracefulClose = false;
      app.relaunch();
    },
    onCancelledClose: () => {
      restartAfterGracefulClose = false;
      shutdownAfterGracefulClose = false;
      pendingUpdateInstall = false;
    },
  });

  const devServerUrl = getEnv().VITE_DEV_SERVER_URL;
  if (!app.isPackaged && devServerUrl) {
    win.loadURL(devServerUrl);
    if (!isE2EIsolated) win.webContents.openDevTools();
  } else {
    win.loadFile(APP_HTML_PATH);
  }

  // Security: DevTools protection in production
  win.webContents.on('devtools-opened', () => {
    if (app.isPackaged) {
      win.webContents.closeDevTools();
    }
  });

  win.webContents.on('before-input-event', (event, input) => {
    if (app.isPackaged) {
      const isDevKey = input.key === 'F12' ||
        (input.control && input.shift && ['I', 'J', 'C', 'i', 'j', 'c'].includes(input.key)) ||
        (input.control && ['u', 'U', 'r', 'R'].includes(input.key)) ||
        input.key === 'F5';
      if (isDevKey) {
        event.preventDefault();
      }
    }
  });

    // Security: Prevent webview attachment
  win.webContents.on('will-attach-webview', (event) => {
    event.preventDefault();
    console.warn('Security: Prevented webview attachment');
  });

  win.maximize();
}

// ─── Database persistence (real file on disk instead of localStorage) ────────
registerDatabaseHandlers({
  ipcMain, validateIpcSender, path, fs, fsSync, safeStorage,
  APP_DATA_DIR, BACKUP_DIR, DB_FILE, REMEMBERED_CREDENTIALS_FILE,
  ensureDirs, databaseFileExists, MAX_DB_SIZE,
});

// ─── Main-process database engine (live SQLite outside the renderer) ─────────
// The renderer no longer holds the authoritative database in its WASM heap:
// electron/mainDatabase.js owns it (node:sqlite, in-memory + serialize()).
// Encrypted snapshot file + journal stay the on-disk format; this handler
// only decrypts DB_FILE for the engine's initial load so plaintext snapshot
// bytes never cross IPC into the renderer.
const mainDatabaseEngine = createMainDatabaseEngine();
registerMainDatabaseHandlers({
  ipcMain,
  validateIpcSender,
  engine: mainDatabaseEngine,
  loadPersistedBytes: async () => {
    ensureDirs();
    if (!(await databaseFileExists())) return null;
    const raw = await fs.readFile(DB_FILE);
    if (raw.length > MAX_DB_SIZE + 64) {
      throw new Error(`حجم قاعدة البيانات يتجاوز الحد المناسب لهذا الجهاز (${Math.floor(MAX_DB_SIZE / (1024 * 1024))} ميجابايت).`);
    }
    const plaintext = hasDatabaseMagic(raw)
      ? decryptDatabaseBytes(raw, await readOrCreateDatabaseKey({
          appDataDir: APP_DATA_DIR, fs, safeStorage, path, createIfMissing: false,
        }))
      : raw;
    if (plaintext.length > MAX_DB_SIZE) {
      throw new Error(`حجم قاعدة البيانات يتجاوز الحد المناسب لهذا الجهاز (${Math.floor(MAX_DB_SIZE / (1024 * 1024))} ميجابايت).`);
    }
    return plaintext;
  },
});

// ─── Central application (ERP) backup channel ────────────────────────────────
// Binary artifact transfer bypasses the JSON-only central:request bridge. The
// artifact stays encrypted with this device's database key end-to-end; the
// central server only ever sees opaque bytes.
const centralAppBackupClient = createAppBackupClient({
  getOrigin: async () => CENTRAL_API_URL?.origin || null,
  getCredential: () => loadCentralCredential(),
  getDeviceId: async () => getHardwareId(),
});
registerCentralAppBackupHandlers({
  ipcMain,
  validateIpcSender,
  client: centralAppBackupClient,
  getStatus: async () => ({
    configured: Boolean(CENTRAL_API_URL),
    activated: Boolean(await loadCentralCredential()),
  }),
  BACKUP_DIR,
  MAX_DB_SIZE,
  decryptArtifact: async (encrypted) => {
    const data = Buffer.from(encrypted);
    const key = await readOrCreateDatabaseKey({
      appDataDir: APP_DATA_DIR, fs, safeStorage, path, createIfMissing: false,
    });
    const plaintext = decryptDatabaseBytes(data, key);
    if (plaintext.length > MAX_DB_SIZE) {
      throw new Error(`Database size exceeds the device limit (${Math.floor(MAX_DB_SIZE / (1024 * 1024))} MiB).`);
    }
    await verifySQLiteDatabaseBytes(plaintext);
    return plaintext;
  },
});
// ─── Downloadable feature modules ─────────────────────────────────────────────
// Active only for builds made with CERAMISYS_MODULE_PACKAGES=1 (dist/build-info.json).
// Packages are verified against this pinned release-signing public key (Ed25519,
// SPKI DER, base64). It is deliberately separate from the license key. The
// matching private key lives outside the repo (CERAMISYS_MODULE_SIGNING_KEY_FILE)
// and is used only by scripts/package-modules.cjs at release time.
const PINNED_MODULE_PUBLIC_KEY = 'MCowBQYDK2VwAyEAdf6U0Hu7tVFzleLuLi/B6XH+Il4SuPE5Mug/A8+ma24=';
const MODULE_DIST_DIR = path.join(__dirname, "../dist");
function readModuleBuildId() {
  try {
    const info = JSON.parse(fsSync.readFileSync(path.join(MODULE_DIST_DIR, "build-info.json"), "utf8"));
    return info && info.modulePackages === true ? computeBuildId(MODULE_DIST_DIR) : null;
  } catch {
    return null;
  }
}
const MODULE_BUILD_ID = readModuleBuildId();
const moduleStore = new ModuleStore(path.join(APP_DATA_DIR, "modules"), {
  // Only unpackaged development runs may override the pinned key.
  publicKey: (!app.isPackaged && getEnv().CERAMISYS_MODULE_PUBLIC_KEY) || PINNED_MODULE_PUBLIC_KEY,
  buildId: MODULE_BUILD_ID || "",
});
const moduleDelivery = createModuleDelivery({
  store: moduleStore,
  getOrigin: async () => CENTRAL_API_URL?.origin || null,
  getCredential: () => loadCentralCredential(),
  getDeviceId: async () => getHardwareId(),
  buildId: MODULE_BUILD_ID || "",
});
registerModuleHandlers({ ipcMain, validateIpcSender, delivery: moduleDelivery });

registerAppHandlers({
  ipcMain, validateIpcSender, app, fs, shell, dialog, BrowserWindow,
  appDataDir: APP_DATA_DIR, DATA_DIR, BACKUP_DIR, ensureDirs,
  requestGracefulRestart: () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) {
      app.relaunch();
      app.quit();
      return;
    }
    restartAfterGracefulClose = true;
    win.close();
  },
  requestGracefulShutdown: () => {
    const [win] = BrowserWindow.getAllWindows();
    if (!win) {
      app.quit();
      return;
    }
    shutdownAfterGracefulClose = true;
    win.close();
  },
});
registerDocumentHandlers({
  ipcMain, validateIpcSender, path, fs, fsSync, shell, dialog, app, safeStorage, appDataDir: APP_DATA_DIR,
});
registerPrintingHandlers({ ipcMain, validateIpcSender, appDataDir: APP_DATA_DIR, MAX_PRINT_DATA });
registerScaleHandlers({ ipcMain, validateIpcSender });
registerNotificationHandlers({ ipcMain, validateIpcSender });
registerDeviceHubHandlers({
  ipcMain,
  validateIpcSender,
  sendToAll: (channel, payload) => {
    for (const win of BrowserWindow.getAllWindows()) {
      if (!win.isDestroyed()) win.webContents.send(channel, payload);
    }
  },
});
async function authorizeLicenseModeChange(username, password) {
  if (typeof username !== 'string' || username.trim().length === 0 || username.length > 128 ||
      typeof password !== 'string' || password.length === 0 || password.length > 1024) {
    return false;
  }
  const encryptedDatabase = await fs.readFile(DB_FILE);
  const key = await readOrCreateDatabaseKey({
    appDataDir: APP_DATA_DIR,
    fs,
    safeStorage,
    path,
    createIfMissing: false,
  });
  const databaseBytes = decryptDatabaseBytes(encryptedDatabase, key);
  const loadedSql = require('sql.js');
  const initializeSql = loadedSql && loadedSql.default ? loadedSql.default : loadedSql;
  const SQL = await initializeSql({
    locateFile: (fileName) => path.join(path.dirname(require.resolve('sql.js')), fileName),
  });
  const database = new SQL.Database(databaseBytes);
  try {
    const userQuery = database.prepare(
      'SELECT id, password_hash, role FROM users WHERE lower(username) = lower(?) AND is_active = 1 LIMIT 1',
    );
    let user;
    try {
      userQuery.bind([username.trim()]);
      if (!userQuery.step()) return false;
      user = userQuery.getAsObject();
    } finally {
      userQuery.free();
    }

    let passwordMatches = false;
    try {
      passwordMatches = require('bcryptjs').compareSync(password, String(user.password_hash ?? ''));
    } catch { /* malformed stored hashes are treated as an authorization failure */ }
    if (!passwordMatches) return false;
    if (user.role === 'ADMIN') return true;

    const roleGrants = new Set();
    const roleQuery = database.prepare('SELECT permission_code FROM role_permissions WHERE role_code = ?');
    try {
      roleQuery.bind([user.role]);
      while (roleQuery.step()) roleGrants.add(String(roleQuery.getAsObject().permission_code));
    } finally {
      roleQuery.free();
    }

    const userGrants = new Set();
    const userDenials = new Set();
    const userPermissionsQuery = database.prepare(
      "SELECT permission_code, COALESCE(effect, 'GRANT') AS effect FROM user_permissions WHERE user_id = ?",
    );
    try {
      userPermissionsQuery.bind([user.id]);
      while (userPermissionsQuery.step()) {
        const row = userPermissionsQuery.getAsObject();
        (String(row.effect).toUpperCase() === 'DENY' ? userDenials : userGrants)
          .add(String(row.permission_code));
      }
    } finally {
      userPermissionsQuery.free();
    }

    const requiredPermissions = ['admin.license.manage', 'settings.license_mode.manage'];
    const matchesGrant = (grants, code) => {
      const [module] = code.split('.');
      return grants.has(code) || grants.has(`${module}.*`) || grants.has('*');
    };
    if (requiredPermissions.some((code) =>
      userDenials.has(code) || userDenials.has(`${code.split('.')[0]}.*`) || userDenials.has('*')
    )) return false;
    return requiredPermissions.some((code) =>
      matchesGrant(roleGrants, code) || matchesGrant(userGrants, code)
    );
  } finally {
    database.close();
  }
}

const licenseGuard = registerLicenseHandlers({
  ipcMain,
  validateIpcSender,
  appDataDir: APP_DATA_DIR,
  licenseMode: LICENSE_MODE,
  authorizeLicenseModeChange,
});

const { FileIntegrityChecker } = require('./security/fileIntegrity');
const integrityChecker = new FileIntegrityChecker(path.join(__dirname, '..'));
const PRELOAD_INTEGRITY_SHA256 = '7e04a9291d7d1015c68f6843f057d2470280a44eb5ac815c3b78191515ce27f0';
const ENTRY_SOURCE_INTEGRITY_SHA256 = '687d9e1ef1ebdbce799d1d7ac372bf793d5722f52401f33faa7ab08f63977c8d';
const SECURITY_SOURCE_INTEGRITY_SHA256 = '0010fb4c0e6c72bc45ab67fd8a9e10254720794afcd624643608757bdd795f0b';
const SECURITY_PACKAGED_LOADER_INTEGRITY_SHA256 = 'a9c3529f826ef81f74b6f8638af4ca9595f18d3663c3c03999e68ad13605c463';
const BYTECODE_INTEGRITY = app.isPackaged
  ? JSON.parse(fsSync.readFileSync(path.join(__dirname, 'bytecode-integrity.json'), 'utf8'))
  : {};
const CRITICAL_FILE_INTEGRITY = Object.freeze({
  ...BYTECODE_INTEGRITY,
  ...(!app.isPackaged ? { 'electron/entry.js': ENTRY_SOURCE_INTEGRITY_SHA256 } : {}),
  'electron/preload.js': PRELOAD_INTEGRITY_SHA256,
  'electron/security.js': app.isPackaged
    ? SECURITY_PACKAGED_LOADER_INTEGRITY_SHA256
    : SECURITY_SOURCE_INTEGRITY_SHA256,
});
ipcMain.handle('security:check-integrity', async (event) => {
  validateIpcSender(event);
  return integrityChecker.verifyManifest(CRITICAL_FILE_INTEGRITY);
});
registerSyncClientConfigHandlers({
  ipcMain,
  validateIpcSender,
  appDataDir: APP_DATA_DIR,
  fs,
  path,
  safeStorage,
});

async function loadOrCreateSyncJournalKey() {
  if (!(await safeStorageCompat.isEncryptionAvailable(safeStorage))) {
    throw new Error('OS secure storage is unavailable; the sync journal cannot be opened safely.');
  }
  const keyPath = path.join(APP_DATA_DIR, 'sync-journal-key.enc');
  const readKey = async () => {
    const encrypted = await fs.readFile(keyPath);
    const key = Buffer.from(await safeStorageCompat.decryptString(safeStorage, encrypted), 'base64');
    if (key.length !== 32) throw new Error('The stored sync journal encryption key is invalid.');
    return key;
  };
  try {
    return await readKey();
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error(`Could not read the sync journal key: ${error.message || error}`);
  }

  const key = randomBytes(32);
  const encrypted = await safeStorageCompat.encryptString(safeStorage, key.toString('base64'));
  try {
    await fs.writeFile(keyPath, encrypted, { flag: 'wx', mode: 0o600 });
    return key;
  } catch (error) {
    if (error.code !== 'EEXIST') throw error;
    return readKey();
  }
}

async function initializeSync() {
  const _env = getEnv();
  const environmentConfig = {
    url: _env.CERAMISYS_SYNC_URL,
    token: _env.CERAMISYS_SYNC_TOKEN,
    tenantId: _env.CERAMISYS_SYNC_TENANT_ID,
    branchId: _env.CERAMISYS_SYNC_BRANCH_ID,
    deviceId: _env.CERAMISYS_SYNC_DEVICE_ID,
    canManagePolicies: _env.CERAMISYS_SYNC_POLICY_AUTHORITY,
    canPublishHrData: _env.CERAMISYS_SYNC_HR_PUBLISHER,
    canReadHrData: _env.CERAMISYS_SYNC_HR_READER,
  };
  const requiredClientConfig = [
    environmentConfig.url,
    environmentConfig.token,
    environmentConfig.tenantId,
    environmentConfig.branchId,
    environmentConfig.deviceId,
  ];
  const configuredClientFields = requiredClientConfig.filter(Boolean).length;
  const storedConfig = await loadSyncClientConfig({
    appDataDir: APP_DATA_DIR,
    fs,
    path,
    safeStorage,
  });
  const recordSyncTrace = (entry) => connectivityTraces.record({ ...entry, kind: 'SYNC' });
  if (storedConfig) {
    activeSyncClientConfig = storedConfig;
    syncClientConfigSource = 'secure-storage';
    syncClient = createHttpSyncClient({ ...activeSyncClientConfig, onTrace: recordSyncTrace });
  } else if (configuredClientFields > 0) {
    if (configuredClientFields !== requiredClientConfig.length) {
      throw new Error('All CERAMISYS_SYNC_* client settings must be provided together.');
    }
    activeSyncClientConfig = environmentConfig;
    syncClientConfigSource = 'environment';
    syncClient = createHttpSyncClient({ ...activeSyncClientConfig, onTrace: recordSyncTrace });
  }

  const configuredClients = getEnv().CERAMISYS_SYNC_CLIENTS;
  if (configuredClients) {
    let clients;
    try {
      clients = JSON.parse(configuredClients);
    } catch (error) {
      throw new Error(`CERAMISYS_SYNC_CLIENTS is not valid JSON: ${error.message}`);
    }
    syncRelay = createSyncRelay({
      journalPath: path.join(DATA_DIR, 'sync', 'events.jsonl'),
      encryptionKey: await loadOrCreateSyncJournalKey(),
      host: getEnv().CERAMISYS_SYNC_HOST || '127.0.0.1',
      port: getEnv().CERAMISYS_SYNC_PORT || 47821,
      clients,
      tlsCertPath: getEnv().CERAMISYS_SYNC_TLS_CERT
        ? path.resolve(getEnv().CERAMISYS_SYNC_TLS_CERT)
        : undefined,
      tlsKeyPath: getEnv().CERAMISYS_SYNC_TLS_KEY
        ? path.resolve(getEnv().CERAMISYS_SYNC_TLS_KEY)
        : undefined,
    });
  }
}

ipcMain.handle('sync:status', async (event) => {
  validateIpcSender(event);
  await syncInitialization;
  return {
    clientConfigured: Boolean(syncClient),
    clientIdentity: syncClient ? {
      tenantId: activeSyncClientConfig.tenantId,
      branchId: activeSyncClientConfig.branchId,
      deviceId: activeSyncClientConfig.deviceId,
      canManagePolicies: activeSyncClientConfig.canManagePolicies,
      canPublishHrData: activeSyncClientConfig.canPublishHrData,
      canReadHrData: activeSyncClientConfig.canReadHrData,
    } : null,
    clientConfig: syncClient ? {
      url: activeSyncClientConfig.url,
      tenantId: activeSyncClientConfig.tenantId,
      branchId: activeSyncClientConfig.branchId,
      deviceId: activeSyncClientConfig.deviceId,
      canManagePolicies: activeSyncClientConfig.canManagePolicies,
      canPublishHrData: activeSyncClientConfig.canPublishHrData,
      canReadHrData: activeSyncClientConfig.canReadHrData,
      tokenConfigured: true,
    } : null,
    clientConfigSource: syncClientConfigSource,
    server: syncRelay?.status() ?? { serverEnabled: false, serverListening: false },
    error: syncStartupError,
  };
});

ipcMain.handle('sync:push', async (event, events) => {
  validateIpcSender(event);
  if (!syncClient) throw new Error('Branch synchronization is not configured.');
  if (!Array.isArray(events) || events.length > 250) throw new Error('Invalid sync event batch.');
  return syncClient.pushEvents(events);
});

ipcMain.handle('sync:pull', async (event, scope, cursor, limit) => {
  validateIpcSender(event);
  if (!syncClient) throw new Error('Branch synchronization is not configured.');
  return syncClient.pullEvents(scope, cursor, limit);
});

ipcMain.handle('sync:pull-snapshot', async (event, scope, cursor, pin, limit) => {
  validateIpcSender(event);
  if (!syncClient) throw new Error('Branch synchronization is not configured.');
  if (typeof syncClient.pullSnapshot !== 'function') return null;
  return syncClient.pullSnapshot(scope, cursor, pin, limit);
});

ipcMain.handle('tailscale:status', async (event) => {
  validateIpcSender(event);
  return tailscaleService.getStatus();
});

async function authorizeTailscaleChange(event, message) {
  validateIpcSender(event);
  const owner = BrowserWindow.fromWebContents(event.sender);
  if (!owner || owner.isDestroyed()) throw new Error('The application window is not available.');
  const { response } = await dialog.showMessageBox(owner, {
    type: 'warning',
    title: 'تأكيد تغيير اتصال Tailscale',
    message,
    detail: 'سيتم تشغيل أمر Tailscale بصلاحيات المستخدم الحالي.',
    buttons: ['إلغاء', 'متابعة'],
    defaultId: 0,
    cancelId: 0,
    noLink: true,
  });
  if (response !== 1) throw new Error('Tailscale operation was not authorized.');
}

ipcMain.handle('tailscale:connect', async (event, authKey) => {
  await authorizeTailscaleChange(event, 'هل تسمح بالاتصال بشبكة Tailscale على هذا الجهاز؟');
  return tailscaleService.connect(authKey);
});

ipcMain.handle('tailscale:disconnect', async (event) => {
  await authorizeTailscaleChange(event, 'هل تسمح بفصل هذا الجهاز عن شبكة Tailscale؟');
  return tailscaleService.disconnect();
});

// ─── Offline guard ───────────────────────────────────────────────────────────
// The product is delivered for a single machine with no Internet access. Any
// renderer request that tries to leave the machine is cancelled so a missing
// connection can never stall the UI or leak data. The Vite dev server is the
// only permitted HTTP(S) target, and only while running unpackaged.
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);
// Configure this at build/runtime with CENTRAL_API_URL. The renderer cannot
// expand its own network allowlist by changing localStorage.
const CENTRAL_API_URL = (() => {
  try {
    const url = new URL(getEnv().CENTRAL_API_URL || '');
    const localDevelopmentUrl = !app.isPackaged && url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if ((url.protocol !== 'https:' && !localDevelopmentUrl) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) return null;
    return url;
  } catch { return null; }
})();

const CENTRAL_CREDENTIAL_FILE = path.join(APP_DATA_DIR, 'central-device-credential.enc');

async function loadCentralCredential() {
  try {
    if (!(await safeStorageCompat.isEncryptionAvailable(safeStorage))) {
      throw new Error('OS secure storage is unavailable for the central device credential.');
    }
    return (await safeStorageCompat.decryptString(safeStorage, await fs.readFile(CENTRAL_CREDENTIAL_FILE))) || null;
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

async function saveCentralCredential(credential) {
  if (typeof credential !== 'string' || !credential.trim() || credential.length > 4096) {
    throw new Error('Central API returned an invalid device credential.');
  }
  if (!(await safeStorageCompat.isEncryptionAvailable(safeStorage))) {
    throw new Error('OS secure storage is unavailable; the device credential was not saved.');
  }
  await fs.mkdir(APP_DATA_DIR, { recursive: true });
  const temporaryPath = `${CENTRAL_CREDENTIAL_FILE}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    const encrypted = await safeStorageCompat.encryptString(safeStorage, credential);
    await fs.writeFile(temporaryPath, encrypted, { mode: 0o600, flag: 'wx' });
    await fs.rename(temporaryPath, CENTRAL_CREDENTIAL_FILE);
  } catch (error) {
    try { await fs.unlink(temporaryPath); } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        throw new Error(`Could not clean up the temporary central credential: ${cleanupError.message || cleanupError}`);
      }
    }
    throw error;
  }
}

ipcMain.handle('central:get-server-url', (event) => {
  validateIpcSender(event);
  return CENTRAL_API_URL?.origin || '';
});

ipcMain.handle('central:get-status', async (event) => {
  validateIpcSender(event);
  return { configured: Boolean(CENTRAL_API_URL), activated: Boolean(await loadCentralCredential()) };
});

// API key collected by the installer's custom page. The installer writes
// pending-activation.json next to the executable; the renderer reads it once
// to prefill first-run activation and clears it after a successful activate.
const PENDING_ACTIVATION_FILE = path.join(path.dirname(process.execPath), 'pending-activation.json');
const E2E_ACTIVATION_CODE = !app.isPackaged && isE2EIsolated
  ? String(getEnv().CERAMISYS_E2E_ACTIVATION_CODE || '').trim()
  : '';

ipcMain.handle('activation:pending-read', async (event) => {
  validateIpcSender(event);
  if (E2E_ACTIVATION_CODE) return { apiKey: E2E_ACTIVATION_CODE };
  try {
    const parsed = JSON.parse(await fs.readFile(PENDING_ACTIVATION_FILE, 'utf8'));
    const apiKey = typeof parsed?.apiKey === 'string' ? parsed.apiKey.trim() : '';
    return apiKey ? { apiKey } : null;
  } catch {
    return null;
  }
});

ipcMain.handle('activation:pending-clear', async (event) => {
  validateIpcSender(event);
  if (E2E_ACTIVATION_CODE) return { ok: true };
  try {
    await fs.unlink(PENDING_ACTIVATION_FILE);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { ok: true };
});

ipcMain.handle('central:migrate-credential', async (event, credential) => {
  validateIpcSender(event);
  if (await loadCentralCredential()) return { ok: true, alreadyStored: true };
  await saveCentralCredential(credential);
  return { ok: true, alreadyStored: false };
});

ipcMain.handle('central:clear-credential', async (event) => {
  validateIpcSender(event);
  try {
    await fs.unlink(CENTRAL_CREDENTIAL_FILE);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return { ok: true };
});

ipcMain.handle('central:request', async (event, request) => {
  validateIpcSender(event);
  if (!CENTRAL_API_URL) throw new Error('Central API is not configured for this application build.');
  const target = resolveCentralRequest(CENTRAL_API_URL.origin, request, !app.isPackaged);
  const method = String(request.method || 'GET').toUpperCase();
  /** @type {Record<string, string>} */
  const headers = sanitizeCentralHeaders(request.headers);
  const traceId = normalizeTraceId(headers['X-Request-Id'] || request.traceId);
  headers['X-Request-Id'] = traceId;
  if (method === 'GET' && request.body !== undefined) throw new Error('GET requests cannot include a body.');
  if (request.body !== undefined && (typeof request.body !== 'string' || Buffer.byteLength(request.body, 'utf8') > 256 * 1024)) {
    throw new Error('Central API request body is invalid or too large.');
  }
  const targetPathname = target.pathname;
  const requiresCredential = new Set([
    '/api/v1/licensing/validate',
    '/api/v1/licensing/heartbeat',
    '/api/v1/configuration/establishment',
    '/api/v1/configuration/current',
    '/api/v1/telemetry/errors',
    '/api/v1/telemetry/installation-events',
  ]).has(targetPathname);
  const isProvisioningChannel = targetPathname === '/api/v1/device/provisioning/pending'
    || targetPathname.startsWith('/api/v1/device/provisioning/')
    || targetPathname.startsWith('/api/v1/device/tenant-users/')
    || targetPathname === '/api/v1/device/notifications';
  const isLiveControlsChannel = targetPathname === '/api/v1/client/live-controls';
  const usesCredential = requiresCredential || isProvisioningChannel || isLiveControlsChannel
    || targetPathname === '/api/v1/releases';
  const credential = usesCredential ? await loadCentralCredential() : null;
  if (requiresCredential && !credential) throw new Error('This device is not activated with the central platform.');
  let requestBody = request.body;
  if (method === 'POST' && requestBody !== undefined) {
    let parsed;
    try { parsed = JSON.parse(requestBody); }
    catch { throw new Error('Central API request body must be valid JSON.'); }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed) || Object.hasOwn(parsed, 'deviceCredential')) {
      throw new Error('Central API request body contains unsupported credential data.');
    }
    if (credential && ['/api/v1/licensing/validate', '/api/v1/licensing/heartbeat', '/api/v1/telemetry/errors', '/api/v1/telemetry/installation-events'].includes(targetPathname)) {
      parsed.deviceCredential = credential;
      requestBody = JSON.stringify(parsed);
    }
  }
  if (credential && ['/api/v1/configuration/establishment', '/api/v1/configuration/current', '/api/v1/releases'].includes(targetPathname)) {
    headers['X-Device-Credential'] = credential;
  }
  if (credential && (isProvisioningChannel || isLiveControlsChannel)) {
    headers['X-Device-Credential'] = credential;
  }
  const controller = new AbortController();
  const timeoutMs = 10_000;
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  const startedAt = Date.now();
  const targetPath = target.pathname;
  try {
    const response = await fetch(target, {
      method,
      headers,
      ...(requestBody === undefined ? {} : { body: requestBody }),
      signal: controller.signal,
      redirect: 'error',
    });
    const text = await response.text();
    if (Buffer.byteLength(text, 'utf8') > 2 * 1024 * 1024) throw new Error('Central API response is too large.');
    let body = null;
    if (text) {
      try { body = JSON.parse(text); }
      catch { throw new Error('Central API returned a malformed JSON response.'); }
    }
    if (targetPath === '/api/v1/licensing/activate' && response.ok) {
      // The central server wraps /api/v1 payloads in the unified envelope
      // { success, data, ... }; tolerate bare payloads from older deployments.
      const payload = body && typeof body === 'object' && !Array.isArray(body)
        && body.success === true && Object.hasOwn(body, 'data') ? body.data : body;
      if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.deviceCredential !== 'string') {
        throw new Error('Central API activation response did not contain a device credential.');
      }
      await saveCentralCredential(payload.deviceCredential);
      const publicPayload = { ...payload };
      delete publicPayload.deviceCredential;
      body = { ...publicPayload, credentialStored: true };
    }
    const durationMs = Date.now() - startedAt;
    connectivityTraces.record({
      traceId, kind: 'CENTRAL', method, target: targetPath,
      status: response.status >= 500 ? 'ERROR' : 'OK',
      httpStatus: response.status, durationMs,
    });
    return {
      ok: response.ok,
      status: response.status,
      body,
      traceId: response.headers.get('x-request-id') || traceId,
      durationMs,
    };
  } catch (error) {
    const durationMs = Date.now() - startedAt;
    const timedOut = controller.signal.aborted;
    const detail = timedOut
      ? `Central API request timed out after ${timeoutMs}ms`
      : `Central API request failed`;
    const message = `${detail} [trace ${traceId}]${timedOut ? '' : `: ${error instanceof Error ? error.message : String(error)}`}`;
    connectivityTraces.record({
      traceId, kind: 'CENTRAL', method, target: targetPath,
      status: timedOut ? 'TIMEOUT' : 'ERROR', durationMs, error: message,
    });
    console.error(message);
    throw new Error(message);
  } finally {
    clearTimeout(timeout);
  }
});

function installOfflineNetworkGuard(ses) {
  ses.webRequest.onBeforeRequest((details, callback) => {
    try {
      const url = new URL(details.url);
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        const isDevServer = !app.isPackaged && LOOPBACK_HOSTS.has(url.hostname);
        if (!isDevServer) {
          console.warn(`Offline guard: blocked outbound request to ${url.origin}${url.pathname}`);
          callback({ cancel: true });
          return;
        }
      }
    } catch {
      // Unparsable URLs are left to Chromium.
    }
    callback({});
  });
}

app.whenReady().then(async () => {
  // Security: Deny all permission requests (camera, mic, etc.)
  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => callback(false));

  const startupIntegrity = integrityChecker.verifyManifest(CRITICAL_FILE_INTEGRITY);
  if (!startupIntegrity.valid) {
    console.error('Critical Electron file integrity check failed; the application will not start:', startupIntegrity.results);
    app.quit();
    return;
  }

  try {
    await licenseGuard.loadStoredLicenseMode();
  } catch (error) {
    console.error('Could not load the protected license mode; the application will not start:', error);
    app.quit();
    return;
  }

  ensureDirs();
  if (MODULE_BUILD_ID) {
    await moduleStore.load();
    registerModuleProtocol({
      protocol: require("electron").protocol,
      net: require("electron").net,
      store: moduleStore,
      distAssetsDir: path.join(MODULE_DIST_DIR, "assets"),
      fileExists: (target) => fsSync.existsSync(target),
      fileURLToPath: require("node:url").fileURLToPath,
    });
  }
  installOfflineNetworkGuard(session.defaultSession);
  if (CENTRAL_API_URL) {
    console.info(`[central] Configured API origin: ${CENTRAL_API_URL.origin}`);
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5_000);
    void fetch(new URL('/api/v1/configuration/public-key', CENTRAL_API_URL), {
      signal: controller.signal,
      redirect: 'error',
    }).then((response) => {
      console.info(`[central] Startup connectivity: HTTP ${response.status}`);
      return response.body?.cancel();
    }).catch((error) => {
      console.warn('[central] Startup connectivity check failed:', error.message || error);
    }).finally(() => clearTimeout(timeout));
  } else {
    console.warn('[central] CENTRAL_API_URL is unset or invalid; central API requests are disabled.');
  }
  createWindow();
  // QR self-ordering: local HTTP server for customer phones on the same LAN.
  // Disabled until the renderer pushes qrMenu:configure after DB init/login.
  qrMenuServer.register({
    ipcMain,
    validateIpcSender,
    getWebContents: () => {
      const win = BrowserWindow.getAllWindows()[0];
      return win && !win.isDestroyed() ? win.webContents : null;
    },
  });
  // LAN Host: authoritative node for multi-device shops. Disabled until the
  // renderer pushes lanHost:configure (device role = host).
  lanHostServer.register({
    ipcMain,
    validateIpcSender,
    userDataDir: app.getPath('userData'),
    safeStorage,
    // Main-process DB engine enables direct answers for trivial reads
    // (ping) without a renderer round trip; stateful ops stay queued.
    mainDatabaseEngine,
    getWebContents: () => {
      const win = BrowserWindow.getAllWindows()[0];
      return win && !win.isDestroyed() ? win.webContents : null;
    },
  });
  lanClient.register({
    ipcMain,
    validateIpcSender,
    userDataDir: app.getPath('userData'),
    safeStorage,
    getWebContents: () => {
      const win = BrowserWindow.getAllWindows()[0];
      return win && !win.isDestroyed() ? win.webContents : null;
    },
  });
  // Periodically detect platform-requested ERP restores and notify the UI;
  // applying still requires an explicit user action in the backup page.
  startPendingRestoreWatcher({
    client: centralAppBackupClient,
    broadcast: (pending) => {
      for (const win of BrowserWindow.getAllWindows()) {
        if (!win.isDestroyed()) win.webContents.send('central-app-backup:pending', pending);
      }
    },
  });
  const platformCommands = registerPlatformCommandHandlers({
    getCredential: loadCentralCredential,
    getDeviceId: async () => getHardwareId(),
    validateIpcSender,
    origin: CENTRAL_API_URL?.origin,
    allowLocalHttp: !app.isPackaged,
  });
  // Live command channel: push commands from the platform to this desktop
  // instantly. The renderer's HTTP poll remains a fallback for lost sockets.
  if (getEnv().CERAMISYS_LIVE_CHANNEL) {
    try {
      platformLiveSocket = startPlatformLiveSocket({
        origin: CENTRAL_API_URL?.origin,
        getCredential: loadCentralCredential,
        getDeviceId: async () => getHardwareId(),
        reportResult: (commandId, ok, error) => platformCommands.reportCommandResult(commandId, ok, error),
      });
    } catch (error) {
      console.warn('[live-channel] Could not start:', error && error.message ? error.message : error);
    }
  }
  updateController = configureAutoUpdater({
    app,
    ipcMain,
    validateIpcSender,
    getWindow: () => BrowserWindow.getAllWindows()[0] || null,
    onInstallRequested: () => {
      pendingUpdateInstall = true;
      //让 quitAndInstall manages window closing and app restart to avoid freezing.
      // Do not close the window here; electron-updater's quitAndInstall handles it safely.
    },
  });
  syncInitialization = (async () => {
    try {
      await initializeSync();
      if (syncRelay) {
        const address = await syncRelay.start();
        console.info(`Local sync relay listening on ${address.address}:${address.port}`);
      }
    } catch (error) {
      syncStartupError = error instanceof Error ? error.message : String(error);
      console.error('Branch synchronization could not start; the local ERP remains available:', syncStartupError);
    }
  })();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  try { stopAllDeviceLinks(); } catch { /* ignore */ }
  try { platformLiveSocket?.stop(); } catch { /* ignore */ }
  if (syncRelay) {
    void syncRelay.close().catch((error) => {
      console.error('Failed to close the local sync relay cleanly:', error);
    });
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
