import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { QrMenuService, type QrOrderItemInput, type OnlineOrderInput } from './QrMenuService';
import { notifyRestaurantKdsUpdate } from './restaurantEvents';
import { startCloudOrderRelay, type RunningCloudRelay } from './CloudOrderRelayService';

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
let activeQrService: QrMenuService | null = null;
let cloudRelay: RunningCloudRelay | null = null;

/** (Re)starts the outbound cloud-order relay for the configured slug, if any. */
function restartCloudRelay(): void {
  cloudRelay?.stop();
  cloudRelay = null;
  if (activeQrService) cloudRelay = startCloudOrderRelay(activeQrService);
}

/** Alerts staff (desktop notification + in-app event) that an online order is waiting for confirmation. */
function notifyOnlineOrder(ref: string, total: number): void {
  try {
    window.dispatchEvent(new CustomEvent('restaurant:online-order', { detail: { ref, total } }));
  } catch { /* non-browser context */ }
  try {
    if (typeof Notification !== 'undefined') {
      const show = () => new Notification('طلب أونلاين جديد', { body: `${ref} — ${total} بانتظار التأكيد في «التوصيل الخارجي»` });
      if (Notification.permission === 'granted') show();
      else if (Notification.permission !== 'denied') void Notification.requestPermission().then((p) => { if (p === 'granted') show(); });
    }
  } catch { /* notifications unavailable */ }
}

export function initQrMenuBridge(): void {
  if (started || typeof window === 'undefined') return;
  const api = window.ceramisys?.qrMenu;
  if (!api?.onRequest || !api?.respond) return;
  started = true;

  const service = new QrMenuService();
  activeQrService = service;
  restartCloudRelay();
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
            couponCode: payload.couponCode as string | undefined,
            clientRequestId: payload.clientRequestId as string | undefined,
          });
          // A KDS window on this same device must show the QR order now, not
          // on its next polling tick.
          notifyRestaurantKdsUpdate('ORDER_CREATED');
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
        case 'paymentStatus':
          data = service.getPaymentStatus(String(payload.token ?? ''), String(payload.orderNumber ?? ''));
          break;
        case 'requestPayment':
          data = service.requestTablePayment(
            String(payload.token ?? ''),
            String(payload.orderNumber ?? ''),
            String(payload.provider ?? 'CARD')
          );
          break;
        case 'confirmPayment':
          data = await service.confirmTablePayment(
            String(payload.orderNumber ?? ''),
            String(payload.transactionId ?? ''),
            String(payload.gatewayReference ?? '')
          );
          break;
        case 'waiterContext':
          data = service.getWaiterContext();
          break;
        case 'waiterMenu':
          data = service.getStandaloneMenu('WAITER');
          break;
        case 'waiterCreateOrder':
          data = service.createStandaloneOrder({
            mode: 'WAITER',
            tableId: payload.tableId as string | undefined,
            items: payload.items as QrOrderItemInput[] | undefined,
            guestName: payload.guestName as string | undefined,
            guestPhone: payload.guestPhone as string | undefined,
            guestCount: payload.guestCount as number | undefined,
          });
          notifyRestaurantKdsUpdate('ORDER_CREATED');
          break;
        case 'kioskMenu':
          data = service.getStandaloneMenu('KIOSK');
          break;
        case 'kioskCreateOrder':
          data = service.createStandaloneOrder({
            mode: 'KIOSK',
            items: payload.items as QrOrderItemInput[] | undefined,
            guestName: payload.guestName as string | undefined,
          });
          notifyRestaurantKdsUpdate('ORDER_CREATED');
          break;
        case 'onlineMenu':
          data = service.getOnlineMenu();
          break;
        case 'onlineCreateOrder': {
          const created = service.createOnlineOrder(payload as unknown as OnlineOrderInput);
          data = created;
          notifyOnlineOrder(created.ref, created.total);
          notifyRestaurantKdsUpdate('ORDER_CREATED');
          break;
        }
        case 'onlineOrderStatus':
          data = service.getOnlineOrderStatus(String(payload.ref ?? ''));
          break;
        case 'saveAddress':
          data = service.saveCustomerAddress({
            phone: String(payload.phone ?? ''),
            label: payload.label as string | undefined,
            address: String(payload.address ?? ''),
            zone: payload.zone as string | undefined,
          });
          break;
        case 'listAddresses':
          data = service.listCustomerAddresses(String(payload.phone ?? ''));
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
  'restaurant.online_enabled',
  'restaurant.qr_port',
  'restaurant.qr_proxy_secret',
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
      // Starts with the app: on unless explicitly switched off ('0'). One local server hosts
      // both the table QR menus and the online-order page.
      enabled: map.get('restaurant.qr_enabled') !== '0' || map.get('restaurant.online_enabled') !== '0',
      port: Number.isInteger(port) && port > 0 && port <= 65535 ? port : 47823,
      // Trusted-proxy secret (empty = LAN-only). Held by the main process in memory.
      proxySecret: map.get('restaurant.qr_proxy_secret') ?? '',
    });
    // Slug may have just been set/changed: (re)start the outbound cloud relay.
    restartCloudRelay();
  } catch {
    // Database not ready yet — configuration is retried after login/db init.
  }
}

/**
 * Base URL guests use to reach the local server: the configured public URL
 * (reverse proxy / tunnel) when set, otherwise the first LAN address.
 */
export async function getQrBaseUrl(): Promise<{ base: string; running: boolean | null; isPublic: boolean }> {
  const info = await window.ceramisys?.qrMenu?.getInfo?.().catch(() => null);
  let publicUrl = '';
  try {
    publicUrl = DatabaseManager.getInstance().query<{ value: string }>(
      `SELECT value FROM system_settings WHERE key = 'restaurant.qr_public_url'`
    )[0]?.value?.trim() ?? '';
  } catch { /* database not ready */ }
  if (publicUrl) {
    return { base: publicUrl.replace(/\/+$/, ''), running: info ? info.running : null, isPublic: true };
  }
  const port = info?.port ?? 47823;
  const host = info?.addresses?.[0] ?? 'localhost';
  return { base: `http://${host}:${port}`, running: info ? info.running : null, isPublic: false };
}

/** Branches the online page can be pinned to (settings picker). */
export function listBranchesForOnline(): Array<{ id: string; name: string }> {
  try {
    return DatabaseManager.getInstance().query<{ id: string; name: string }>(`SELECT id, name FROM branches ORDER BY name`);
  } catch {
    return [];
  }
}
