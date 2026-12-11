import { restaurantSettingsService, type RestaurantExternalIntegrationConfig } from './RestaurantSettingsService';
import { RestaurantDeliveryService } from './RestaurantDeliveryService';
import { RestaurantService } from './RestaurantService';

/**
 * Closes the external-platform loop that the central server already feeds.
 *
 * Inbound: the platform POSTs the order to
 * `POST {central}/api/v1/admin/integrations/restaurant/delivery-webhook/:platform`
 * (with `?tenant=<tenantId>`), central queues it in `delivery_webhook_events`, and
 * this client pulls `GET /api/v1/tenant/v1/delivery-events` with the tenant `pk_`
 * key of the DELIVERY integration. Each event is imported into
 * `restaurant_external_delivery_orders` (idempotent on platform+ref) and only then
 * acknowledged, so a crash mid-import re-delivers instead of losing the order.
 *
 * Outbound: every status change is queued locally as an `OUT` sync-log row. This
 * client pushes the queue to the endpoint configured per integration
 * (`statusPushUrl`) and only marks a row SENT when the platform answered 2xx —
 * otherwise the row stays queued and is retried.
 *
 * Both directions require the current user (they write audited restaurant rows), so
 * they run from the external-orders inbox page rather than from a background timer.
 */

export interface ExternalDeliveryPullResult {
  platforms: number;
  imported: number;
  accepted: number;
  failed: number;
  errors: string[];
}

export interface ExternalStatusPushResult {
  platforms: number;
  sent: number;
  failed: number;
  errors: string[];
}

interface DeliveryEventDto {
  id: string;
  platform?: string;
  externalOrderId?: string;
  createdAt?: string;
  payload?: Record<string, unknown> | null;
}

const trimBase = (url: string) => url.trim().replace(/\/+$/, '');

function deliveryTargets(configs: RestaurantExternalIntegrationConfig[] | null): RestaurantExternalIntegrationConfig[] {
  return (configs ?? []).filter((c) => c.category === 'DELIVERY' && c.enabled);
}

function pullTargets(configs: RestaurantExternalIntegrationConfig[] | null): RestaurantExternalIntegrationConfig[] {
  return deliveryTargets(configs).filter((c) => Boolean(c.webhookBaseUrl?.trim() && c.apiKey?.trim()));
}

/** Normalizes whatever the platform sent into the item shape the importer accepts. */
function normalizeItems(raw: unknown): Array<{
  name: string; quantity: number; unitPrice?: number; modifiers?: string[]; notes?: string;
}> | undefined {
  if (!Array.isArray(raw)) return undefined;
  const items = raw.flatMap((entry) => {
    const it = (entry ?? {}) as Record<string, unknown>;
    const name = String(it.name ?? it.productName ?? '').trim();
    const quantity = Number(it.quantity ?? it.qty ?? 1);
    if (!name || !Number.isFinite(quantity) || quantity <= 0) return [];
    const price = Number(it.price ?? it.unitPrice);
    const modifierSource = it.modifiers;
    return [{
      name,
      quantity,
      unitPrice: Number.isFinite(price) && price >= 0 ? price : undefined,
      modifiers: Array.isArray(modifierSource) ? modifierSource.map((m) => String(m)) : undefined,
      notes: typeof it.notes === 'string' ? it.notes : undefined,
    }];
  });
  return items.length ? items : undefined;
}

async function ackEvent(base: string, apiKey: string, eventId: string): Promise<void> {
  try {
    await fetch(`${base}/api/v1/tenant/v1/delivery-events/${encodeURIComponent(eventId)}/ack`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}` },
    });
  } catch { /* the queue re-delivers; import is idempotent on platform+ref */ }
}

/**
 * Pulls queued inbound delivery-platform events and imports them as external
 * orders. With `autoAccept` (or a target's own `autoAccept`) the imported order is
 * immediately converted into an internal restaurant order.
 */
export async function pullExternalDeliveryEvents(options: { autoAccept?: boolean } = {}): Promise<ExternalDeliveryPullResult> {
  const result: ExternalDeliveryPullResult = { platforms: 0, imported: 0, accepted: 0, failed: 0, errors: [] };
  const configs = await restaurantSettingsService.getDecryptedIntegrations();
  const targets = pullTargets(configs);
  if (targets.length === 0) {
    result.errors.push('لا يوجد تكامل توصيل مفعّل بعنوان مركز ومفتاح API — اضبطه من إعدادات التكاملات أولًا.');
    return result;
  }

  const delivery = new RestaurantDeliveryService();
  const restaurant = new RestaurantService();

  for (const cfg of targets) {
    const base = trimBase(cfg.webhookBaseUrl!);
    const apiKey = cfg.apiKey.trim();
    result.platforms += 1;

    let events: DeliveryEventDto[] = [];
    try {
      const res = await fetch(`${base}/api/v1/tenant/v1/delivery-events?limit=100`, {
        headers: { Authorization: `Bearer ${apiKey}` },
      });
      if (!res.ok) {
        result.errors.push(`${cfg.name}: تعذر سحب أحداث التوصيل (HTTP ${res.status}).`);
        continue;
      }
      const body = await res.json() as { events?: DeliveryEventDto[] };
      events = Array.isArray(body?.events) ? body.events : [];
    } catch (e) {
      result.errors.push(`${cfg.name}: ${e instanceof Error ? e.message : 'خطأ في الاتصال بالمركز.'}`);
      continue;
    }

    for (const event of events) {
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      const externalRef = String(event.externalOrderId ?? payload.externalOrderId ?? '').trim();
      if (!externalRef) {
        result.failed += 1;
        result.errors.push(`${cfg.name}: حدث بلا رقم طلب خارجي — تم تجاهله.`);
        await ackEvent(base, apiKey, event.id);
        continue;
      }

      let importedId: string;
      try {
        const imported = delivery.importExternalOrder({
          platform: String(event.platform ?? cfg.name).trim().toUpperCase(),
          externalRef,
          customerName: typeof payload.customerName === 'string' ? payload.customerName : undefined,
          phone: typeof payload.customerPhone === 'string' ? payload.customerPhone : undefined,
          address: typeof payload.deliveryAddress === 'string' ? payload.deliveryAddress : undefined,
          items: normalizeItems(payload.items),
          subtotal: Number.isFinite(Number(payload.subtotal)) ? Number(payload.subtotal) : undefined,
          total: Number.isFinite(Number(payload.total)) ? Number(payload.total) : undefined,
          raw: payload,
        });
        importedId = imported.id;
        result.imported += 1;
      } catch (e) {
        result.failed += 1;
        result.errors.push(`${cfg.name}/${externalRef}: ${e instanceof Error ? e.message : 'تعذر استيراد الطلب.'}`);
        // Leave the event queued: the failure is usually a branch/ref mismatch the
        // operator can fix, and re-delivery is safe once it is fixed.
        continue;
      }

      await ackEvent(base, apiKey, event.id);

      if (options.autoAccept ?? cfg.autoAccept) {
        try {
          restaurant.acceptExternalOrder(importedId);
          result.accepted += 1;
        } catch (e) {
          result.errors.push(`${cfg.name}/${externalRef}: استُورد ولم يُقبل تلقائيًا — ${e instanceof Error ? e.message : 'سبب غير معروف'}`);
        }
      }
    }
  }
  return result;
}

/** The integration that owns a platform's outbound pushes (explicit name/id match wins). */
function pushTargetFor(
  configs: RestaurantExternalIntegrationConfig[] | null,
  platform: string,
): RestaurantExternalIntegrationConfig | null {
  const normalized = platform.trim().toUpperCase();
  const targets = deliveryTargets(configs).filter((c) => Boolean(c.statusPushUrl?.trim() && c.apiKey?.trim()));
  if (targets.length === 0) return null;
  return targets.find((c) => c.name.trim().toUpperCase() === normalized || c.id === platform)
    ?? (targets.length === 1 ? targets[0] : null);
}

/**
 * Sends the queued outbound status changes to their platforms. Rows are only marked
 * SENT on a 2xx answer; everything else stays queued (with the error and an attempt
 * counter) for the next round.
 */
export async function pushExternalDeliveryStatuses(limit = 50): Promise<ExternalStatusPushResult> {
  const result: ExternalStatusPushResult = { platforms: 0, sent: 0, failed: 0, errors: [] };
  const configs = await restaurantSettingsService.getDecryptedIntegrations();
  if (!deliveryTargets(configs).some((c) => c.statusPushUrl?.trim() && c.apiKey?.trim())) {
    result.errors.push('لا يوجد تكامل توصيل مفعّل بعنوان إرسال حالات — اضبطه من إعدادات التكاملات أولًا.');
    return result;
  }

  const delivery = new RestaurantDeliveryService();
  const pending = delivery.getPendingOutboundSync(limit);
  const seen = new Set<string>();

  for (const entry of pending) {
    const cfg = pushTargetFor(configs, entry.platform);
    if (!cfg) {
      delivery.markSyncEntryFailed(entry.id, `لا يوجد تكامل مفعّل بعنوان إرسال حالات للمنصة «${entry.platform}».`);
      result.failed += 1;
      continue;
    }
    if (!seen.has(cfg.id)) { seen.add(cfg.id); result.platforms += 1; }
    try {
      const res = await fetch(trimBase(cfg.statusPushUrl!), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey.trim()}` },
        body: JSON.stringify({
          platform: entry.platform,
          externalRef: entry.externalRef,
          status: entry.targetStatus ?? entry.action.replace(/^STATUS_/, ''),
          occurredAt: new Date().toISOString(),
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      delivery.markSyncEntrySent(entry.id);
      result.sent += 1;
    } catch (e) {
      const message = e instanceof Error ? e.message : 'تعذر الوصول إلى المنصة.';
      delivery.markSyncEntryFailed(entry.id, message);
      result.failed += 1;
      result.errors.push(`${entry.platform}/${entry.externalRef ?? '—'}: ${message}`);
    }
  }
  return result;
}
