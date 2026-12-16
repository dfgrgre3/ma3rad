import React from 'react';
import type { BackupService } from './BackupService';
import { SettingsService } from '../../domains/config/SettingsService';

let lastExternalWarning: string | null = null;

export async function maintainAutomaticBackups(backupService: BackupService, interval: number): Promise<void> {
  try {
    const result = await backupService.runAutoBackupIfDue(interval);
    if (result.error) console.warn('Auto backup failed:', result.error);
    if (result.externalBackupWarning && result.externalBackupWarning !== lastExternalWarning) {
      // Environmental condition (no USB / no network target): report once, not every 15 minutes.
      lastExternalWarning = result.externalBackupWarning;
      console.info('External backup was not completed:', result.externalBackupWarning);
    } else if (!result.externalBackupWarning) {
      lastExternalWarning = null;
    }
    const retention = backupService.getRetentionSettings();
    const cleanup = await backupService.cleanupOldBackups(retention.retentionDays, retention.maxBackups);
    if (cleanup.errors.length > 0) {
      console.warn('Automatic backup retention cleanup failed:', cleanup.errors.join('; '));
    }
  } catch (error) {
    console.warn('Automatic backup maintenance failed:', error);
  }
}

export function runAutomaticBackupCheck(BackupServiceClass: typeof BackupService): void {
  try {
    const interval = SettingsService.getSettings().autoBackupIntervalHours || 24;
    void maintainAutomaticBackups(new BackupServiceClass(), interval);
  } catch (error) {
    console.warn('Auto backup skipped:', error);
  }
}

export function scheduleAutomaticBackupChecks(
  backupTimer: React.MutableRefObject<ReturnType<typeof setInterval> | null>
): void {
  void import('./BackupService').then(({ BackupService: BackupServiceClass }) => {
    if (backupTimer.current) clearInterval(backupTimer.current);
    runAutomaticBackupCheck(BackupServiceClass);
    backupTimer.current = setInterval(() => runAutomaticBackupCheck(BackupServiceClass), 15 * 60 * 1000);
  });
}
