import { loadHrRecords, saveHrRecords } from '../hrRecordPersistence';
import type { MissionRecord, PermissionRecord } from './types';

export const loadPermissions = (): Promise<PermissionRecord[]> =>
  loadHrRecords<PermissionRecord>('permissions', 'hr_permissions_records_v1');
export const savePermissions = (items: PermissionRecord[]): Promise<void> => saveHrRecords('permissions', items);

export const loadMissions = (): Promise<MissionRecord[]> =>
  loadHrRecords<MissionRecord>('missions', 'hr_missions_records_v1');
export const saveMissions = (items: MissionRecord[]): Promise<void> => saveHrRecords('missions', items);
