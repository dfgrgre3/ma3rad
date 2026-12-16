import { localDateString } from '../../../utils/shared/date';
import { BackupServicePart01 } from './BackupServicePart01';
import { readDeviceSetting, writeDeviceSetting } from '../../domains/config/deviceSettings';

export class BackupServicePart02 extends BackupServicePart01 {
  public async cleanupOldBackups(retentionDays = 90, maxCount = 50): Promise<{ deleted: number; errors: string[] }> {
    if (!Number.isInteger(retentionDays) || retentionDays < 1) {
      throw new Error('Backup retention days must be a positive integer.');
    }
    if (!Number.isInteger(maxCount) || maxCount < 1) {
      throw new Error('Maximum backup count must be a positive integer.');
    }
    const api = typeof window !== 'undefined' ? window.ceramisys?.db : undefined;
    if (!api?.info || !api.removeBackup) {
      return { deleted: 0, errors: ['Backup cleanup requires desktop file access'] };
    }

    const dbInfo = await api.info();
    if (!dbInfo.backupDir) {
      return { deleted: 0, errors: ['Backup directory not accessible'] };
    }

    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - retentionDays);
    const cutoffDateStr = localDateString(cutoffDate);
    const backups = await this.db.queryAsync<{
      id: string;
      fileName: string;
      createdAt: string;
    }>(`SELECT id, file_name AS fileName, created_at AS createdAt
       FROM backup_history
       WHERE backup_type = 'AUTO' AND status = 'SUCCESS'
       ORDER BY created_at DESC, id DESC`);

    let deleted = 0;
    const errors: string[] = [];
    for (const [index, backup] of backups.entries()) {
      if (this.shouldRetainBackup(backup.createdAt, index, cutoffDateStr, maxCount)) continue;
      try {
        const result = await api.removeBackup(backup.fileName);
        if (!result.ok) {
          errors.push(`${backup.fileName}: ${result.error || 'File deletion failed'}`);
          continue;
        }
        await this.db.runAsync(
          `DELETE FROM backup_history WHERE id = ? AND backup_type = 'AUTO'`,
          [backup.id]
        );
        deleted++;
      } catch (error) {
        errors.push(`${backup.fileName}: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    return { deleted, errors };
  }

  private shouldRetainBackup(
    createdAt: string,
    index: number,
    cutoffDate: string,
    maxCount: number
  ): boolean {
    return createdAt >= cutoffDate && index < maxCount;
  }

public getRetentionSettings(): { retentionDays: number; maxBackups: number } {
    const retentionDays = Number(
      readDeviceSetting(this.db, 'backupRetentionDays') || '90'
    );
    const maxBackups = Number(
      readDeviceSetting(this.db, 'backupMaxCount') || '50'
    );
    if (!Number.isInteger(retentionDays) || retentionDays < 1 ||
      !Number.isInteger(maxBackups) || maxBackups < 1) {
      throw new Error('Saved backup retention settings are invalid.');
    }
    return { retentionDays, maxBackups };
  }

public setRetentionSettings(retentionDays: number, maxBackups: number): void {
    if (!Number.isInteger(retentionDays) || retentionDays < 1 ||
      !Number.isInteger(maxBackups) || maxBackups < 1) {
      throw new Error('Backup retention settings must be positive integers.');
    }
    writeDeviceSetting(this.db, 'backupRetentionDays', retentionDays.toString());
    writeDeviceSetting(this.db, 'backupMaxCount', maxBackups.toString());
  }
}
