import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { exportSnapshot } from '../../../database/repositories/databaseManager/persistence';

function assertPersisted(db: DatabaseManager): void {
  const status = db.getPersistenceStatus();
  if (status.status !== 'saved' && status.status !== 'unencrypted') {
    throw new Error(status.error || 'Could not confirm persistence of first-run setup.');
  }
}

export async function executeRecoverablePreAuthSetup<T>(
  db: DatabaseManager,
  applySetup: () => T,
): Promise<T> {
  const originalSnapshot = exportSnapshot(db);
  try {
    const result = db.executeTransaction(applySetup, {
      immediatePersist: true,
      durableSync: true,
    });
    await db.flush();
    assertPersisted(db);
    return result;
  } catch (error) {
    try {
      db.importDatabaseBytes(originalSnapshot);
      await db.flush();
      assertPersisted(db);
    } catch (restoreError) {
      const originalMessage = error instanceof Error ? error.message : String(error);
      const restoreMessage = restoreError instanceof Error ? restoreError.message : String(restoreError);
      throw new Error(`${originalMessage}; resumable setup state could not be confirmed: ${restoreMessage}`);
    }
    throw error;
  }
}
