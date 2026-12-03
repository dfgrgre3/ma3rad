const { randomBytes } = require('node:crypto');
const fsConstants = require('node:fs').constants;

function isUpdatePlatform(platform, appImagePath) {
  return platform === 'win32' || platform === 'darwin' || (platform === 'linux' && Boolean(appImagePath));
}

async function createRollbackBackup({ fs, path, dbFile, backupDir, version }) {
  const stat = await fs.stat(dbFile);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error('The saved database is not available for a pre-update backup.');
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupPath = path.join(
    backupDir,
    `ceramisys_pre-update_${version}_${stamp}_${randomBytes(4).toString('hex')}.sqlite.enc`,
  );
  const temporaryPath = `${backupPath}.${randomBytes(8).toString('hex')}.tmp`;
  try {
    await fs.copyFile(dbFile, temporaryPath, fsConstants.COPYFILE_EXCL);
    const backupStat = await fs.stat(temporaryPath);
    if (backupStat.size !== stat.size) throw new Error('The pre-update database backup is incomplete.');
    await fs.rename(temporaryPath, backupPath);
    return backupPath;
  } catch (error) {
    try { await fs.unlink(temporaryPath); } catch (cleanupError) {
      if (cleanupError.code !== 'ENOENT') {
        throw new Error(`Could not clean up an incomplete pre-update backup: ${cleanupError.message || cleanupError}`);
      }
    }
    throw error;
  }
}

/**
 * electron-updater errors can embed the full HTTP response (headers, cookies)
 * and the feed URL. Never forward that raw text to the renderer: keep only
 * the status/message, and translate the well-known "private repo / no release
 * published yet" 404 into an actionable message.
 */
function toSafeUpdateError(error) {
  const raw = error instanceof Error ? error.message : String(error || 'Unknown update error');
  const firstLine = raw.split('\n')[0].replace(/\s+Headers:.*$/, '').trim();
  if (/404/.test(firstLine) && /releases\.atom/.test(raw)) {
    return 'Update feed not found (HTTP 404). Make sure the GitHub repository is public and a Release containing latest.yml has been published.';
  }
  if (/404/.test(firstLine)) {
    return 'Update feed not found (HTTP 404). The published release may be missing or the repository may be private.';
  }
  if (/401|403/.test(firstLine)) {
    return 'Update check was rejected (HTTP 401/403). The update repository may be private.';
  }
  if (/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|network|internet|offline/i.test(firstLine)) {
    return 'Could not reach the update server (offline). Check the Internet connection and try again.';
  }
  return firstLine.slice(0, 300) || 'Unknown update error';
}

function getReleaseNotes(info) {
  const notes = info?.releaseNotes;
  if (typeof notes === 'string') return notes;
  if (Array.isArray(notes)) {
    return notes
      .map((item) => typeof item?.note === 'string' ? item.note : '')
      .filter(Boolean)
      .join('\n\n');
  }
  return '';
}

function toPublicUpdate(info, currentVersion) {
  const releaseNotes = getReleaseNotes(info).slice(0, 20_000);
  const releaseName = typeof info?.releaseName === 'string' ? info.releaseName : '';
  const mandatory = /^\s*\[mandatory\]/i.test(releaseName)
    || /<!--\s*mandatory\s*-->/i.test(releaseNotes);
  return {
    currentVersion,
    version: typeof info?.version === 'string' ? info.version : '',
    releaseName: releaseName.replace(/^\s*\[mandatory\]\s*/i, ''),
    releaseNotes: releaseNotes.replace(/<!--\s*mandatory\s*-->/gi, '').trim(),
    mandatory,
  };
}

/**
 * Numeric segment comparison for dotted versions (1.10 > 1.9, 1.1.5 > 1.1.4).
 * Returns true only when the candidate release is strictly newer than the installed one.
 */
function isNewerRelease(currentVersion, version) {
  const candidate = String(version || '');
  if (!candidate) return false;
  const currentParts = String(currentVersion || '').split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const candidateParts = candidate.split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0);
  const length = Math.max(currentParts.length, candidateParts.length);
  for (let index = 0; index < length; index += 1) {
    const currentSegment = currentParts[index] || 0;
    const candidateSegment = candidateParts[index] || 0;
    if (currentSegment !== candidateSegment) return candidateSegment > currentSegment;
  }
  return false;
}

function configureAutoUpdater({
  app,
  updater = null,
  ipcMain,
  validateIpcSender = /** @type {(event: unknown) => void} */ (() => {}),
  getWindow = () => null,
  onInstallRequested = () => {},
  platform = process.platform,
  appImagePath = process.env.APPIMAGE,
  checkIntervalMs = 6 * 60 * 60 * 1000,
}) {
  const currentVersion = app.getVersion();
  const updatesSupported = app.isPackaged && isUpdatePlatform(platform, appImagePath);
  let state = { status: updatesSupported ? 'idle' : 'unsupported', currentVersion };
  let client = updater;
  let checkTimer;
  // Per-tenant update policy pushed by the renderer (platform full-control).
  // It is applied to the real updater: channel selection, freeze, pinned
  // target version and forced updates.
  let policy = null;
  // Assigned once the updater client is ready; declared early so applyPolicy()
  // can trigger an immediate check after a freeze is lifted.
  let checkForUpdates = () => {};

  const publish = (nextState) => {
    state = { ...state, ...nextState, currentVersion, policy };
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.webContents.send('app:update-status', state);
    }
    return state;
  };

  const normalizePolicy = (next) => {
    if (!next || typeof next !== 'object') return null;
    const channel = ['STABLE', 'BETA', 'ALPHA', 'PINNED'].includes(String(next.channel))
      ? String(next.channel)
      : 'STABLE';
    return {
      channel,
      targetVersion: typeof next.targetVersion === 'string'
        ? next.targetVersion.trim().replace(/^v/i, '')
        : '',
      freezeUpdates: Boolean(next.freezeUpdates),
      forceUpdatePending: Boolean(next.forceUpdatePending),
      allowDowngrade: Boolean(next.allowDowngrade),
      requireApproval: Boolean(next.requireApproval),
      maxDevicesOffline: next.maxDevicesOffline || 0,
      offlineGracePeriod: next.offlineGracePeriod || 24,
      maintenanceMode: Boolean(next.maintenanceMode),
      maintenanceReason: next.maintenanceReason || '',
      healthCheckRequired: Boolean(next.healthCheckRequired),
      compatibilityCheckRequired: Boolean(next.compatibilityCheckRequired),
      schedule: next.schedule || null,
    };
  };

  const isFrozen = () => Boolean(policy && policy.freezeUpdates);
  const isMaintenanceMode = () => Boolean(policy && policy.maintenanceMode);
  const requiresApproval = () => Boolean(policy && policy.requireApproval);
  // A pinned target version is a ceiling: releases newer than it are ignored.
  const exceedsPinnedTarget = (version) => Boolean(
    policy && policy.targetVersion && version && isNewerRelease(policy.targetVersion, version),
  );
  const forcedMandatory = (mandatory) => Boolean(mandatory || (policy && policy.forceUpdatePending));
  const isDowngradeAllowed = () => Boolean(policy && policy.allowDowngrade);

  const applyPolicy = (next) => {
    policy = normalizePolicy(next);
    if (client) {
      const channel = policy?.channel === 'BETA'
        ? 'beta'
        : policy?.channel === 'ALPHA'
          ? 'alpha'
          : 'latest';
      try { client.channel = channel; } catch { /* not all updaters expose channel */ }
      try { client.allowDowngrade = isDowngradeAllowed(); } catch { /* not all updaters expose allowDowngrade */ }
    }
    if (state.version && exceedsPinnedTarget(state.version)) {
      // A previously downloaded release is no longer allowed for this tenant.
      publish({
        status: 'not-available',
        version: undefined,
        releaseName: undefined,
        releaseNotes: undefined,
        mandatory: false,
        progress: undefined,
        error: undefined,
        frozen: isFrozen(),
      });
    } else {
      // Reflect a newly forced update even when the release was downloaded
      // before the platform policy reached this device.
      publish({
        frozen: isFrozen(),
        mandatory: state.version ? forcedMandatory(state.mandatory) : state.mandatory,
      });
    }
    // A newly unfrozen tenant should immediately see available updates.
    if (!isFrozen() && ['idle', 'not-available', 'error'].includes(state.status) && client) {
      void Promise.resolve().then(() => checkForUpdates());
    }
    return state;
  };

  const registerHandlers = () => {
    if (!ipcMain) return;
    ipcMain.handle('app:update-status', (event) => {
      validateIpcSender(event);
      return state;
    });
    ipcMain.handle('app:update-check', async (event) => {
      validateIpcSender(event);
      if (!client || isFrozen() || isMaintenanceMode() || ['unsupported', 'checking', 'downloading', 'downloaded'].includes(state.status)) return state;
      publish({ status: 'checking', error: undefined });
      try {
        await client.checkForUpdates();
        return state;
      } catch (error) {
        publish({
          status: 'error',
          error: toSafeUpdateError(error),
        });
        return state;
      }
    });
    ipcMain.handle('app:update-install', (event) => {
      validateIpcSender(event);
      if (isFrozen()) {
        throw new Error('Updates are frozen by the platform administrator for this tenant.');
      }
      if (isMaintenanceMode()) {
        throw new Error(`Updates are disabled: ${policy?.maintenanceReason || 'maintenance mode is active'}`);
      }
      if (requiresApproval()) {
        throw new Error('This update requires platform administrator approval before installation.');
      }
      if (state.status !== 'downloaded') {
        throw new Error('The update is not ready to install.');
      }
      if (exceedsPinnedTarget(state.version)) {
        throw new Error('This update is newer than the version pinned by the platform administrator.');
      }
      onInstallRequested();
      return { ok: true };
    });
    ipcMain.handle('app:update-policy-set', (event, next) => {
      validateIpcSender(event);
      return applyPolicy(next);
    });
  };

  registerHandlers();
  if (!updatesSupported) {
    return {
      getStatus: () => state,
      installNow: () => false,
      dispose: () => clearInterval(checkTimer),
    };
  }

  client = client || require('electron-updater').autoUpdater;
  client.autoDownload = true;
  client.autoInstallOnAppQuit = false;
  client.allowDowngrade = false;
  client.fullChangelog = true;
  client.on('checking-for-update', () => publish({ status: 'checking', error: undefined }));
  client.on('update-available', (info) => {
    const release = toPublicUpdate(info, currentVersion);
    // Stay on the pinned version: ignore release feeds newer than the target.
    if (exceedsPinnedTarget(release.version)) {
      publish({
        status: 'not-available',
        version: undefined,
        releaseName: undefined,
        releaseNotes: undefined,
        mandatory: false,
        progress: undefined,
        error: undefined,
      });
      return;
    }
    publish({
      ...release,
      mandatory: forcedMandatory(release.mandatory),
      status: 'downloading',
      progress: 0,
      error: undefined,
    });
  });
  client.on('update-not-available', () => publish({
    status: 'not-available',
    version: undefined,
    releaseName: undefined,
    releaseNotes: undefined,
    mandatory: false,
    progress: undefined,
    error: undefined,
  }));
  client.on('download-progress', (progress) => publish({
    status: 'downloading',
    progress: Number.isFinite(progress?.percent)
      ? Math.max(0, Math.min(100, progress.percent))
      : 0,
  }));
  client.on('update-downloaded', (info) => {
    const release = toPublicUpdate(info, currentVersion);
    publish({
      ...release,
      mandatory: forcedMandatory(release.mandatory),
      status: 'downloaded',
      progress: 100,
      error: undefined,
    });
  });
  client.on('error', (error) => {
    console.error('[updater] Update check or download failed:', error);
    publish({
      status: 'error',
      error: toSafeUpdateError(error),
    });
  });

  const isWithinMaintenanceWindow = () => {
    const sched = policy?.schedule;
    if (!sched || !sched.maintenanceWindowStart || !sched.maintenanceWindowEnd) return true;
    try {
      const now = new Date();
      const [sh, sm] = String(sched.maintenanceWindowStart).split(':').map(Number);
      const [eh, em] = String(sched.maintenanceWindowEnd).split(':').map(Number);
      const start = new Date(now); start.setHours(sh || 0, sm || 0, 0, 0);
      const end = new Date(now); end.setHours(eh || 23, em || 59, 59, 999);
      if (end < start) end.setDate(end.getDate() + 1); // overnight window
      return now >= start && now <= end;
    } catch {
      return true;
    }
  };

  const isScheduledForNow = () => {
    const sched = policy?.schedule;
    if (!sched || sched.type !== 'SCHEDULED' || !sched.scheduledAt) return true;
    try {
      return Date.now() >= new Date(sched.scheduledAt).getTime();
    } catch {
      return true;
    }
  };

  checkForUpdates = () => {
    if (isFrozen() || isMaintenanceMode()) return;
    if (!isScheduledForNow() || !isWithinMaintenanceWindow()) return;
    if (['checking', 'downloading', 'downloaded'].includes(state.status)) return;
    publish({ status: 'checking', error: undefined, frozen: isFrozen(), maintenance: isMaintenanceMode() });
    void client.checkForUpdates().catch((error) => {
      console.error('[updater] Could not check for updates:', error);
      publish({
        status: 'error',
        error: toSafeUpdateError(error),
      });
    });
  };
  checkForUpdates();
  checkTimer = setInterval(checkForUpdates, checkIntervalMs);
  checkTimer.unref?.();

  return {
    getStatus: () => state,
    installNow: () => {
      if (state.status !== 'downloaded') return false;
      client.quitAndInstall(false, true);
      return true;
    },
    dispose: () => clearInterval(checkTimer),
  };
}

module.exports = {
  configureAutoUpdater,
  createRollbackBackup,
  getReleaseNotes,
  toSafeUpdateError,
  isNewerRelease,
  isUpdatePlatform,
  toPublicUpdate,
};
