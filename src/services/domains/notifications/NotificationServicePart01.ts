import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { v4 as uuidv4 } from 'uuid';
import { notificationBus } from './notificationBus';
import type { Notification, NotificationType } from '../../../types/notifications';

export abstract class NotificationServicePart01 {
protected db = DatabaseManager.getInstance();

  private preferencesFor(userId?: string): { lowStockAlerts: boolean; paymentDueAlerts: boolean; systemAlerts: boolean } | null {
    if (!userId) return null;
    const row = this.db.query<any>(
      'SELECT low_stock_alerts, payment_due_alerts, system_alerts FROM notification_preferences WHERE user_id = ?',
      [userId]
    )[0];
    return row ? {
      lowStockAlerts: Boolean(row.lowStockAlerts),
      paymentDueAlerts: Boolean(row.paymentDueAlerts),
      systemAlerts: Boolean(row.systemAlerts),
    } : { lowStockAlerts: true, paymentDueAlerts: true, systemAlerts: true };
  }

  private async preferencesForAsync(userId?: string): Promise<{ lowStockAlerts: boolean; paymentDueAlerts: boolean; systemAlerts: boolean } | null> {
    if (!userId) return null;
    const row = (await this.db.queryAsync<{
      lowStockAlerts: number;
      paymentDueAlerts: number;
      systemAlerts: number;
    }>(
      'SELECT low_stock_alerts, payment_due_alerts, system_alerts FROM notification_preferences WHERE user_id = ?',
      [userId],
    ))[0];
    return row ? {
      lowStockAlerts: Boolean(row.lowStockAlerts),
      paymentDueAlerts: Boolean(row.paymentDueAlerts),
      systemAlerts: Boolean(row.systemAlerts),
    } : { lowStockAlerts: true, paymentDueAlerts: true, systemAlerts: true };
  }

  private isNotificationEnabled(type: NotificationType, preferences: { lowStockAlerts: boolean; paymentDueAlerts: boolean; systemAlerts: boolean } | null): boolean {
    if (!preferences) return true;
    if (type === 'LOW_STOCK' || type === 'STOCK_ALERT') return preferences.lowStockAlerts;
    if (type === 'PAYMENT_DUE') return preferences.paymentDueAlerts;
    return preferences.systemAlerts;
  }

public getNotifications(userId?: string, unreadOnly = false): Notification[] {
    let sql = `SELECT * FROM notifications WHERE 1=1
      AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))`;
    const params: any[] = [];

    if (userId) {
      sql += ' AND (user_id = ? OR user_id IS NULL)';
      params.push(userId);
    }
    if (unreadOnly) {
      sql += ' AND is_read = 0';
    }

    sql += ' ORDER BY created_at DESC LIMIT 100';

    const preferences = this.preferencesFor(userId);
    return this.db.query<Notification>(sql, params).map(r => ({
      ...r,
      isRead: Boolean(r.isRead)
    })).filter((notification) => this.isNotificationEnabled(notification.type, preferences));
  }

public async getNotificationsAsync(userId?: string, unreadOnly = false): Promise<Notification[]> {
    let sql = `SELECT * FROM notifications WHERE 1=1
      AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))`;
    const params: unknown[] = [];

    if (userId) {
      sql += ' AND (user_id = ? OR user_id IS NULL)';
      params.push(userId);
    }
    if (unreadOnly) {
      sql += ' AND is_read = 0';
    }

    sql += ' ORDER BY created_at DESC LIMIT 100';

    const preferences = await this.preferencesForAsync(userId);
    return (await this.db.queryAsync<Notification>(sql, params)).map((row) => ({
      ...row,
      isRead: Boolean(row.isRead),
    })).filter((notification) => this.isNotificationEnabled(notification.type, preferences));
  }

public getUnreadCount(userId?: string): number {
    let sql = `SELECT type, COUNT(*) as cnt FROM notifications
      WHERE is_read = 0
        AND (snoozed_until IS NULL OR snoozed_until <= datetime('now'))`;
    const params: any[] = [];

    if (userId) {
      sql += ' AND (user_id = ? OR user_id IS NULL)';
      params.push(userId);
    }

    sql += ' GROUP BY type';
    const preferences = this.preferencesFor(userId);
    const result = this.db.query<any>(sql, params);
    return result.reduce((total, row) => this.isNotificationEnabled(row.type as NotificationType, preferences)
      ? total + Number(row.cnt || 0)
      : total, 0);
  }

public markAsRead(notificationId: string): void {
    this.db.run('UPDATE notifications SET is_read = 1 WHERE id = ?', [notificationId]);
    notificationBus.emitChanged();
  }

public markAllAsRead(userId?: string): void {
    if (userId) {
      this.db.run('UPDATE notifications SET is_read = 1 WHERE (user_id = ? OR user_id IS NULL)', [userId]);
    } else {
      this.db.run('UPDATE notifications SET is_read = 1');
    }
    notificationBus.emitChanged();
  }

public createNotification(
    type: NotificationType,
    title: string,
    message: string,
    userId?: string,
    referenceType?: string,
    referenceId?: string
  ): void {
    const id = `ntf_${uuidv4().substring(0, 8)}`;
    try {
      this.db.run(
        `INSERT INTO notifications (id, user_id, type, title, message, is_read, reference_type, reference_id)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
        [id, userId || null, type, title, message, referenceType || null, referenceId || null]
      );
    } catch (error) {
      // On a LAN client the notifications table is Host-owned: the Host raises the
      // notification itself when the routed operation runs, so a local one is skipped.
      if (error instanceof Error && error.message.includes('(notifications)')) return;
      throw error;
    }
    notificationBus.emitCreated({
      id,
      userId: userId || null,
      type,
      title,
      message,
      referenceType: referenceType || null,
      referenceId: referenceId || null,
    });
  }

public snoozeNotification(id: string, hours = 24): void {
    this.db.run(
      `UPDATE notifications SET snoozed_until = datetime('now', '+' || ? || ' hours') WHERE id = ?`,
      [Math.max(1, Math.min(24 * 30, Math.round(hours))), id]
    );
    notificationBus.emitChanged();
  }

public assignNotification(id: string, assigneeId: string, assigneeName: string): void {
    this.db.run(
      'UPDATE notifications SET assigned_to = ?, assigned_to_name = ? WHERE id = ?',
      [assigneeId, assigneeName, id]
    );
    notificationBus.emitChanged();
  }

public resolveNotification(id: string): void {
    this.db.run(
      `UPDATE notifications SET resolved_at = datetime('now'), is_read = 1 WHERE id = ?`,
      [id]
    );
    notificationBus.emitChanged();
  }

public listAssignableUsers(): { id: string; name: string; role: string }[] {
    return this.db.query<{ id: string; name: string; role: string }>(
      `SELECT id, COALESCE(full_name, username) AS name, role FROM users WHERE is_active = 1 ORDER BY name`
    );
  }

public deleteNotification(id: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.notifications.list.manage');
    this.db.run('DELETE FROM notifications WHERE id = ?', [id]);
    notificationBus.emitChanged();
  }

public deleteAllNotifications(userId?: string): void {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'ui.notifications.list.manage');
    if (userId) {
      this.db.run('DELETE FROM notifications WHERE user_id = ?', [userId]);
    } else {
      this.db.run('DELETE FROM notifications');
    }
    notificationBus.emitChanged();
  }

protected notifyOnce(type: NotificationType, title: string, message: string, referenceType: string, referenceId: string): void {
    const existing = this.db.query<any>(
      `SELECT id FROM notifications WHERE type = ? AND reference_type = ? AND reference_id = ? AND is_read = 0`,
      [type, referenceType, referenceId]
    );
    if (existing.length === 0) this.createNotification(type, title, message, undefined, referenceType, referenceId);
  }

public checkLowStockAlerts(): void {
    const lowStockProducts = this.db.query<any>(`
      SELECT p.id, p.name, ws.quantity_m2, p.min_stock_level, w.name as warehouseName
      FROM warehouse_stock ws
      JOIN products p ON ws.product_id = p.id
      JOIN warehouses w ON ws.warehouse_id = w.id
      WHERE p.is_active = 1 AND ws.quantity_m2 <= p.min_stock_level AND ws.quantity_m2 > 0
    `);

    for (const product of lowStockProducts) {
      const existing = this.db.query<any>(
        `SELECT id FROM notifications 
         WHERE type = 'LOW_STOCK' AND reference_id = ? AND is_read = 0`,
        [product.id]
      );
      if (existing.length === 0) {
        this.createNotification(
          'LOW_STOCK',
          'تنبيه: مخزون منخفض',
          `الصنف "${product.name}" في مخزن "${product.warehouseName}" وصل إلى ${product.quantityM2} م² (الحد الأدنى: ${product.min_stock_level} م²)`,
          undefined,
          'PRODUCT',
          product.id
        );
      }
    }

    const outOfStockProducts = this.db.query<any>(`
      SELECT p.id, p.name, w.name as warehouseName
      FROM warehouse_stock ws
      JOIN products p ON ws.product_id = p.id
      JOIN warehouses w ON ws.warehouse_id = w.id
      WHERE p.is_active = 1 AND ws.quantity_m2 <= 0
    `);

    for (const product of outOfStockProducts) {
      const existing = this.db.query<any>(
        `SELECT id FROM notifications 
         WHERE type = 'STOCK_ALERT' AND reference_id = ? AND is_read = 0`,
        [product.id]
      );
      if (existing.length === 0) {
        this.createNotification(
          'STOCK_ALERT',
          'تنبيه: نفاد المخزون',
          `الصنف "${product.name}" في مخزن "${product.warehouseName}" نفد من المخزون`,
          undefined,
          'PRODUCT',
          product.id
        );
      }
    }
  }
}
