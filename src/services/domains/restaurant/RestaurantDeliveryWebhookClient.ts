import { restaurantSettingsService } from './RestaurantSettingsService';
import { RestaurantDeliveryService } from './RestaurantDeliveryService';
import { RestaurantService } from './RestaurantService';
import { routeRestaurant } from './restaurantLanOps';
import type { RestaurantExternalStatus } from './types';
import { createRoutedRestaurantDeliveryService } from './restaurantDeliveryLanOps';

/**
 * Pulls inbound delivery-platform orders (Talabat / Jahez / HungerStation /
 * Mrsool / Careem) from the central server's webhook queue.
 *
 * Flow: the platform POSTs to
 * `POST {central}/api/v1/admin/integrations/restaurant/delivery-webhook/:platform`,
 * central stores the normalized event in `delivery_webhook_events`, and this
 * client polls `GET /api/v1/tenant/v1/delivery-events` with the tenant's `pk_`
 * API key (stored encrypted in the delivery integration config), imports each
 * event through `importExternalOrder` (idempotent on platform+ref) and acks it.
 * When the platform config has `autoAccept`, accepted events are converted to
 * internal restaurant orders automatically.
 */

const VALID_STATUS = new Set<RestaurantExternalStatus>([
  'NEW', 'ACCEPTED', 'REJECTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED',
]);

export interface DeliveryWebhookPullResult {
  platforms: number;
  imported: number;
  autoAccepted: number;
  failed: number;
  errors: string[];
}

interface WebhookEventPayload {
  id?: string;
  platform?: string;
  externalOrderId?: string;
  tenantId?: string | null;
  customerName?: string | null;
  customerPhone?: string | null;
  deliveryAddress?: string | null;
  items?: Array<{ name?: string; quantity?: number; unitPrice?: number; modifiers?: string[]; notes?: string }>;
  total?: number;
  status?: string;
}

export async function pullDeliveryWebhookEvents(): Promise<DeliveryWebhookPullResult> {
  const result: DeliveryWebhookPullResult = { platforms: 0, imported: 0, autoAccepted: 0, failed: 0, errors: [] };
  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];
  const targets = configs.filter(
    (c) => c.category === 'DELIVERY' && c.enabled && c.webhookBaseUrl?.trim() && c.apiKey?.trim()
  );
  if (targets.length === 0) {
    result.errors.push('لا توجد منصة توصيل مفعّلة برابط Central Server ومفتاح API.');
    return result;
  }

  const delivery = createRoutedRestaurantDeliveryService();
  const restaurant = new RestaurantService();

  for (const cfg of targets) {
    const base = cfg.webhookBaseUrl!.trim().replace(/\/+$/, '');
    result.platforms += 1;
    let events: Array<{ id: string; platform: string; externalOrderId: string; payload: WebhookEventPayload | null }> = [];
    try {
      const res = await fetch(`${base}/api/v1/tenant/v1/delivery-events?limit=100`, {
        headers: { Authorization: `Bearer ${cfg.apiKey.trim()}` },
      });
      if (!res.ok) {
        result.errors.push(`${cfg.name}: تعذر سحب الأحداث (HTTP ${res.status})`);
        continue;
      }
      const body = await res.json();
      events = Array.isArray(body?.events) ? body.events : [];
    } catch (e) {
      result.errors.push(`${cfg.name}: ${e instanceof Error ? e.message : 'خطأ في الاتصال'}`);
      continue;
    }

    for (const ev of events) {
      const p = ev.payload ?? {};
      const platform = String(p.platform || ev.platform || cfg.id).toUpperCase();
      const externalRef = String(p.externalOrderId || ev.externalOrderId || '');
      if (!externalRef) { result.failed += 1; continue; }
      try {
        const items = Array.isArray(p.items)
          ? p.items
              .filter((i) => i && (i.name || (i as any).productName))
              .map((i) => ({
                name: String(i.name ?? (i as any).productName ?? ''),
                quantity: Number(i.quantity ?? (i as any).qty ?? 1) || 1,
                unitPrice: i.unitPrice == null ? undefined : Number(i.unitPrice),
                modifiers: Array.isArray(i.modifiers) ? i.modifiers.map(String) : undefined,
                notes: i.notes == null ? undefined : String(i.notes),
              }))
          : undefined;
        const order = await delivery.importExternalOrder({
          platform,
          externalRef,
          customerName: p.customerName ?? undefined,
          phone: p.customerPhone ?? undefined,
          address: p.deliveryAddress ?? undefined,
          items,
          total: Number(p.total ?? 0) || undefined,
          raw: p,
        });
        result.imported += 1;

        const status = String(p.status || 'NEW').toUpperCase() as RestaurantExternalStatus;
        if (VALID_STATUS.has(status) && status !== order.status) {
          await delivery.updateExternalStatus(order.id, status);
        }
        const refreshed = delivery.getExternalOrders().find((o) => o.id === order.id) ?? order;
        if (cfg.autoAccept && refreshed.status === 'NEW') {
          await routeRestaurant(restaurant, 'acceptExternalOrder', refreshed.id);
          result.autoAccepted += 1;
        }

        // Ack only after a successful local import — failures stay queued for retry.
        try {
          await fetch(`${base}/api/v1/tenant/v1/delivery-events/${encodeURIComponent(ev.id)}/ack`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${cfg.apiKey.trim()}` },
          });
        } catch { /* ack failure is harmless — import is idempotent */ }
      } catch (e) {
        result.failed += 1;
        result.errors.push(`${platform}/${externalRef}: ${e instanceof Error ? e.message : 'فشل الاستيراد'}`);
      }
    }
  }
  return result;
}
