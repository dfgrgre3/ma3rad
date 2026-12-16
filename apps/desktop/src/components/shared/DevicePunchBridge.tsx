import React, { useEffect, useRef } from 'react';
import { createRoutedAttendanceDeviceService } from '../../services/domains/hr/hrLanOps';
import { DeviceLinkService, isDeviceBridgeAvailable, toDeviceEventType } from '../../services/shared/DeviceLinkService';

/**
 * Routes live punches pushed by physical terminals (Electron device hub)
 * into AttendanceDeviceService.importDeviceRecords, which dedupes by
 * device + timestamp + event type and resolves the employee code.
 *
 * Mounted once inside the router; renders nothing.
 */
export const DevicePunchBridge: React.FC = () => {
  const startedRef = useRef(false);
  const devices = useRef(createRoutedAttendanceDeviceService()).current;

  useEffect(() => {
    if (!isDeviceBridgeAvailable()) return;
    const unsubPunch = window.ceramisys!.devices!.onPunch!(async (payload) => {
      const { key, punch } = payload || {};
      if (!key || !punch) return;
      if (!punch.deviceTimestamp) {
        DeviceLinkService.emitPunch(key, punch, { error: 'البصمة بلا تاريخ ووقت — لم تُسجَّل.' });
        return;
      }
      try {
        const result = await devices.importDeviceRecords({
          deviceId: key.startsWith('hr:') ? key.slice(3) : key,
          records: [{
            employeeCode: punch.employeeCode ?? null,
            deviceTimestamp: punch.deviceTimestamp,
            deviceEventType: toDeviceEventType(punch.deviceEventType || 'UNKNOWN'),
            rawData: punch.rawData || null,
          }],
        });
        DeviceLinkService.emitPunch(key, punch, {
          imported: { recordsNew: result.recordsNew, recordsDuplicate: result.recordsDuplicate },
        });
      } catch (err) {
        DeviceLinkService.emitPunch(key, punch, {
          error: err instanceof Error ? err.message : 'فشل استيراد البصمة',
        });
      }
    });
    if (!startedRef.current) {
      startedRef.current = true;
      void DeviceLinkService.autoStartAll();
    }
    return unsubPunch;
  }, [devices]);

  return null;
};
