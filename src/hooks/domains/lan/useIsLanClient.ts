import { useSyncExternalStore } from 'react';
import { getLanClientSnapshot, isLanClient, subscribeLanClient } from '../../../services/domains/lan/LanClientService';

/** True while this device is a LAN client replica (its data comes from the Host). Re-renders on pairing changes. */
export function useIsLanClient(): boolean {
  useSyncExternalStore(subscribeLanClient, getLanClientSnapshot, getLanClientSnapshot);
  return isLanClient();
}
