import { NotificationService } from './NotificationService';
import { createRoutedByOps, type Routed } from '../lan/routedService';

/** User actions on notifications (read, snooze, assign, resolve, delete). Served as `notifications.<method>`. */
export const NOTIFICATION_LAN_OPS = [
  'markAsRead', 'markAllAsRead', 'snoozeNotification', 'assignNotification', 'resolveNotification',
  'deleteNotification', 'deleteAllNotifications',
] as const satisfies readonly (keyof NotificationService)[];

export type RoutedNotificationService = Routed<NotificationService, typeof NOTIFICATION_LAN_OPS[number]>;
export function createRoutedNotificationService(): RoutedNotificationService {
  return createRoutedByOps(new NotificationService(), 'notifications', NOTIFICATION_LAN_OPS) as never;
}
