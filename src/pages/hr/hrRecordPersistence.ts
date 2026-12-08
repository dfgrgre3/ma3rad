import { HrRecordStoreService, type HrRecordKind } from '../../services/domains/hr/HrRecordStoreService';
import { createRoutedHrRecordStore } from '../../services/domains/hr/hrLanOps';

const routed = createRoutedHrRecordStore();

/**
 * Loads the records of `kind` from the database. Records saved by earlier versions
 * in this browser's localStorage are imported once (when the database has none yet)
 * and the legacy key is removed.
 */
export async function loadHrRecords<T extends { id: string }>(kind: HrRecordKind, legacyKey: string): Promise<T[]> {
  const stored = HrRecordStoreService.list<T>(kind);
  if (stored.length > 0) return stored;
  try {
    const raw = localStorage.getItem(legacyKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) { localStorage.removeItem(legacyKey); return []; }
    await routed.replaceAll(kind, parsed as T[]);
    localStorage.removeItem(legacyKey);
    return HrRecordStoreService.list<T>(kind);
  } catch {
    return [];
  }
}

export async function saveHrRecords<T extends { id: string }>(kind: HrRecordKind, items: T[]): Promise<void> {
  await routed.replaceAll(kind, items);
}
