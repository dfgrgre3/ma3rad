import { useEffect, useRef } from 'react';
import { AuthService } from '../../services/domains/auth/AuthService';
import { ModuleRegistryService } from '../../services/domains/config/ModuleRegistryService';
import { createRoutedRestaurantScheduledReportService } from '../../services/domains/restaurant/restaurantScheduledReportLanOps';

const INTERVAL_MS = 10 * 60 * 1000;

/** Runs due restaurant report schedules periodically while a permitted user is signed in. Renders nothing. */
export const ScheduledReportsBridge = (): null => {
  const service = useRef(createRoutedRestaurantScheduledReportService()).current;
  useEffect(() => {
    const tick = () => {
      try {
        AuthService.requireAuth();
        if (!ModuleRegistryService.isModuleEnabled('restaurant')) return;
        void Promise.resolve(service.runDue()).catch(() => undefined);
      } catch { /* not signed in / no permission: skip this tick */ }
    };
    const first = setTimeout(tick, 15_000);
    const timer = setInterval(tick, INTERVAL_MS);
    return () => { clearTimeout(first); clearInterval(timer); };
  }, [service]);
  return null;
};
