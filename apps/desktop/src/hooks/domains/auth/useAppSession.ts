import { useEffect } from 'react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { SettingsService } from '../../../services/domains/config/SettingsService';
import { getEffectiveBusinessType } from '../../../services/domains/config/BusinessTypeService';
import { AppConfigService } from '../../../services/domains/config/AppConfigService';
import { NotificationService } from '../../../services/domains/notifications/NotificationService';

import type { User } from '../../../types';

export function useAppSession(
  dbReady: boolean,
  currentUser: User | null,
  onSessionExpired: () => void
) {
  // Keep the configuration engine aware of the signed-in user, branch and device.
  useEffect(() => {
    if (!dbReady) return;
    if (!currentUser) {
      AppConfigService.setActiveContext(null);
      return;
    }
    const settings = SettingsService.getSettings();
    AppConfigService.setActiveContext({
      userId: currentUser.id,
      branchId: settings.defaultBranchId || 'br_main',
      activityId: getEffectiveBusinessType(),
    });
  }, [dbReady, currentUser]);

  // Idle timeout
  useEffect(() => {
    if (!currentUser) return;
    let lastActivity = Date.now();
    const bump = () => { lastActivity = Date.now(); };
    const events: Array<keyof WindowEventMap> = ['mousedown', 'keydown', 'touchstart', 'scroll', 'mousemove'];
    events.forEach((event) => window.addEventListener(event, bump, { passive: true }));

    // Use requestIdleCallback for non-urgent idle checking if available
    const idleCallback = typeof window.requestIdleCallback !== 'undefined'
      ? window.requestIdleCallback
      : null;

    if (idleCallback) {
      const idleTimer = idleCallback(() => {
        let limitMinutes = 480;
        try {
          const configured = SettingsService.getSettings().sessionTimeoutMinutes ?? 480;
          limitMinutes = AppConfigService.getPolicyNumber('security.sessionTimeoutMinutes', configured);
        } catch { /* ignore */ }
        if (!limitMinutes || limitMinutes <= 0) return;
        if (Date.now() - lastActivity >= limitMinutes * 60_000) {
          AuthService.logout();
          onSessionExpired();
        }
      }, { timeout: 30000 });

      return () => {
        events.forEach((event) => window.removeEventListener(event, bump));
        if (idleTimer) window.cancelIdleCallback(idleTimer);
      };
    } else {
      const timer = window.setInterval(() => {
        let limitMinutes = 480;
        try {
          const configured = SettingsService.getSettings().sessionTimeoutMinutes ?? 480;
          limitMinutes = AppConfigService.getPolicyNumber('security.sessionTimeoutMinutes', configured);
        } catch { /* ignore */ }
        if (!limitMinutes || limitMinutes <= 0) return;
        if (Date.now() - lastActivity >= limitMinutes * 60_000) {
          AuthService.logout();
          onSessionExpired();
        }
      }, 30_000);

      return () => {
        events.forEach((event) => window.removeEventListener(event, bump));
        window.clearInterval(timer);
      };
    }
  }, [currentUser, onSessionExpired]);

  // Scheduled shifts
  useEffect(() => {
    if (!dbReady || !currentUser) return;
    let isChecking = false;
    const checkScheduledShiftClosures = () => {
      if (isChecking) return;
      isChecking = true;
      void import('../../../services/domains/finance/CashierService')
        .then(async ({ CashierService }) => {
          const closedShifts = await new CashierService().closeScheduledShifts();
          if (closedShifts.length > 0) {
            window.dispatchEvent(new CustomEvent('cash-shift-auto-closed', { detail: closedShifts }));
          }
        })
        .finally(() => { isChecking = false; });
    };
    checkScheduledShiftClosures();
    const timer = window.setInterval(checkScheduledShiftClosures, 30_000);
    return () => window.clearInterval(timer);
  }, [dbReady, currentUser]);

  // Heartbeat & Alerts
  useEffect(() => {
    if (!currentUser) return;

    // Use requestIdleCallback for non-urgent heartbeat and alerts if available
    const idleCallback = typeof window.requestIdleCallback !== 'undefined'
      ? window.requestIdleCallback
      : null;

    if (idleCallback) {
      const heartbeatTimer = idleCallback(() => AuthService.touchSession(), { timeout: 300000 }); // 5 min
      const alertsTimer = idleCallback(() => {
        try { new NotificationService().runScheduledChecks(); } catch { /* ignore */ }
      }, { timeout: 1800000 }); // 30 min

      return () => {
        window.cancelIdleCallback(heartbeatTimer);
        window.cancelIdleCallback(alertsTimer);
      };
    } else {
      const heartbeat = window.setInterval(() => AuthService.touchSession(), 5 * 60_000);
      const alerts = window.setInterval(() => {
        try { new NotificationService().runScheduledChecks(); } catch { /* ignore */ }
      }, 30 * 60_000);
      return () => {
        window.clearInterval(heartbeat);
        window.clearInterval(alerts);
      };
    }
  }, [currentUser]);
}
