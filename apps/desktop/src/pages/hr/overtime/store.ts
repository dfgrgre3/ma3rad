import { loadHrRecords, saveHrRecords } from '../hrRecordPersistence';
import type { OvertimeRequestRecord } from './types';

const LEGACY_KEY = 'hr_overtime_requests_v1';

export const loadOvertimeRequests = (): Promise<OvertimeRequestRecord[]> =>
  loadHrRecords<OvertimeRequestRecord>('overtime_requests', LEGACY_KEY);

export const saveOvertimeRequests = (items: OvertimeRequestRecord[]): Promise<void> =>
  saveHrRecords('overtime_requests', items);
