import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { QrMenuService, type QrOrderItemInput } from './QrMenuService';

/**
 * QrMenuBridge — connects the local HTTP server (Electron main process) to
 * the renderer-side QrMenuService. The main process forwards each incoming
 * phone request as `qr-menu:request`; this module dispatches it and replies
 * with `qr-menu:response`.
 */

interface QrMenuRequest {
  id: number;
  op: 'menu' | 'createOrder' | 'orderStatus' | 'feedback' | string;
  payload?: Record<string, unknown>;
}

let started = false;

export function initQrMenuBridge(): void {
  if (started || typeof window === 'undefined') return;
  const api = window.ceramisys?.qrMenu;
  if (!api?.onRequest || !api?.respond) return;
  started = true;

  const service = new QrMenuService();
  const respond = api.respond;
  api.onRequest(async (req: QrMenuRequest) => {
    try {
      const payload = (req?.payload ?? {}) as Record<string, unknown>;
      let data: unknown;
      switch (req?.op) {
        case 'menu':
          data = service.getPublicMenu(String(payload.token ?? ''));
          break;
        case 'createOrder':
          data = service.createQrOrder(String(payload.token ?? ''), {
            items: payload.items as QrOrderItemInput[] | undefined,
            guestName: payload.guestName as string | undefined,
            guestPhone: payload.guestPhone as string | undefined,
            guestCount: payload.guestCount as number | undefined,
          });
          break;
        case 'orderStatus':
          data = service.getOrderStatus(String(payload.token ?? ''), String(payload.orderNumber ?? ''));
          break;
        case 'feedback':
          data = service.submitFeedback(String(payload.token ?? ''), {
            orderNumber: payload.orderNumber as string | undefined,
            rating: payload.rating as number | undefined,
            comment: payload.comment as string | undefined,
            guestName: payload.guestName as string | undefined,
          });
          break;
        case 'requestPayment':
          data = await service.requestOnlinePayment(
            String(payload.token ?? ''),
            String(payload.orderNumber ?? ''),
            (payload.provider as 'PAYMOB' | 'STC_PAY' | 'CARD') || 'CARD',
          );
          break;
        case 'paymentStatus':
          data = await service.checkOnlinePayment(
            String(payload.token ?? ''),
            String(payload.orderNumber ?? ''),
          );
          break;
        default:
          throw new Error('عملية غير معروفة.');
      }
      respond({ id: req.id, ok: true, data });
    } catch (error) {
      respond({
        id: req?.id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });
}

const QR_SETTINGS_KEYS = [
  'restaurant.qr_enabled',
  'restaurant.qr_port',
] as const;

/** Pushes the persisted QR settings to the main-process HTTP server. */
export async function pushQrMenuConfig(): Promise<void> {
  const api = window.ceramisys?.qrMenu;
  if (!api?.configure || typeof window === 'undefined') return;
  try {
    const db = DatabaseManager.getInstance();
    const rows = db.query<{ key: string; value: string }>(
      `SELECT key, value FROM system_settings WHERE key IN (${QR_SETTINGS_KEYS.map(() => '?').join(',')})`,
      [...QR_SETTINGS_KEYS]
    );
    const map = new Map(rows.map((r) => [r.key, r.value]));
    const port = Number(map.get('restaurant.qr_port'));
    await api.configure({
      enabled: map.get('restaurant.qr_enabled') === '1',
      port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 47823,
    });
  } catch {
    // Database not ready yet — configuration is retried after login/db init.
  }
}
