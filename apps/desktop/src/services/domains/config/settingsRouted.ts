import { isLanClient, routeCall } from '../lan/LanClientService';
import { DEVICE_LOCAL_SETTING_KEYS } from './deviceSettings';
import { SettingsService, type SettingsPatch } from './SettingsService';
import { BusinessProfileService } from './BusinessProfileService';
import { ConfigurationVersionService } from './ConfigurationVersionService';
import type { User } from '../../../types';

/**
 * Global settings writes. On a LAN client the global part of the patch is executed on the Host
 * (`settings.update`, same validation / permission / audit as locally); device-local keys
 * (printer, theme mode …) stay on the device. On Host / standalone it is a plain local update.
 */
export async function updateSettingsRouted(patch: SettingsPatch, actor?: User | null) {
  if (!isLanClient()) return SettingsService.update(patch, actor);
  const local: Record<string, unknown> = {};
  const global: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    (DEVICE_LOCAL_SETTING_KEYS.has(key) ? local : global)[key] = value;
  }
  if (Object.keys(local).length > 0) SettingsService.update(local as SettingsPatch, actor);
  if (Object.keys(global).length > 0) {
    await routeCall('settings.update', SettingsService, 'update', [global as SettingsPatch]);
  }
  return SettingsService.getSettings();
}

/** Steps that follow a business-profile save (attributes, permissions, config version): run on the Host. */
export const businessProfileFollowUp = {
  run(label: string, actor?: User | null): void {
    BusinessProfileService.applyFromSettings();
    BusinessProfileService.applyPermissionsFromSettings();
    ConfigurationVersionService.recordCurrent(label, actor);
  },
};
