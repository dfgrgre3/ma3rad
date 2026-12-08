import { restaurantSettingsService } from './RestaurantSettingsService';
import { paymentTransactionService } from './payment/PaymentTransactionService';

/**
 * Pulls inbound payment-gateway callbacks (Paymob / STC Pay) from the
 * central server's webhook queue.
 *
 * Flow: the gateway POSTs its transaction callback to
 * `POST {central}/api/v1/admin/integrations/restaurant/payment-webhook/:gateway`
 * (the callback URL configured in the gateway dashboard should include
 * `?tenant=<tenantId>`), central stores the event in
 * `payment_webhook_events`, and this client polls
 * `GET /api/v1/tenant/v1/payment-events` with the tenant's `pk_` API key
 * (stored in the payment integration config). Each event is correlated to a
 * local `restaurant_payment_transactions` row by gateway reference and then
 * re-verified against the gateway via `verifyTransaction` — the webhook is
 * only a wake-up signal; the gateway API remains the source of truth.
 */

export interface PaymentWebhookPullResult {
  gateways: number;
  matched: number;
  verified: number;
  failed: number;
  errors: string[];
}

interface PaymentWebhookEvent {
  id: string;
  gateway: string;
  transactionRef: string;
  createdAt: string;
  payload: {
    normalized?: {
      refs?: string[];
      orderRef?: string | null;
      success?: unknown;
      amount?: unknown;
    } | null;
  } | null;
}

export async function pullPaymentWebhookEvents(): Promise<PaymentWebhookPullResult> {
  const result: PaymentWebhookPullResult = { gateways: 0, matched: 0, verified: 0, failed: 0, errors: [] };
  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];
  const targets = configs.filter(
    (c) => c.category === 'PAYMENT' && c.enabled && c.webhookBaseUrl?.trim() && c.apiKey?.trim()
  );
  if (targets.length === 0) return result;

  for (const cfg of targets) {
    const base = cfg.webhookBaseUrl!.trim().replace(/\/+$/, '');
    result.gateways += 1;
    let events: PaymentWebhookEvent[] = [];
    try {
      const res = await fetch(`${base}/api/v1/tenant/v1/payment-events?limit=100`, {
        headers: { Authorization: `Bearer ${cfg.apiKey.trim()}` },
      });
      if (!res.ok) {
        result.errors.push(`${cfg.name}: تعذر سحب أحداث الدفع (HTTP ${res.status})`);
        continue;
      }
      const body = await res.json();
      events = Array.isArray(body?.events) ? body.events : [];
    } catch (e) {
      result.errors.push(`${cfg.name}: ${e instanceof Error ? e.message : 'خطأ في الاتصال'}`);
      continue;
    }

    for (const ev of events) {
      const gatewayId = String(ev.gateway || cfg.id).toLowerCase();
      const refs = [
        ev.transactionRef,
        ...(Array.isArray(ev.payload?.normalized?.refs) ? ev.payload.normalized.refs : []),
        ev.payload?.normalized?.orderRef ?? null,
      ].filter((v): v is string => typeof v === 'string' && v.trim().length > 0);

      let tx = null;
      for (const ref of refs) {
        tx = paymentTransactionService.findTransactionByGatewayRef(gatewayId, ref)
          ?? paymentTransactionService.getTransactionByOrderId(ref);
        if (tx) break;
      }

      if (!tx) {
        // Not ours (different device/branch DB, or already cleaned up) — leave
        // the event queued; the owning device will match and ack it.
        result.failed += 1;
        continue;
      }
      result.matched += 1;

      // PAY-04: only ack once the transaction reached a terminal state. A transient
      // verification error leaves the event queued so it is retried on the next pull.
      let settled = false;
      try {
        const verification = await paymentTransactionService.verifyTransaction(tx.id);
        if (verification.success) result.verified += 1;
        else result.failed += 1;
        const after = paymentTransactionService.getTransaction(tx.id);
        settled = !!after && ['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(after.status);
        if (!settled && verification.error) {
          result.errors.push(`${gatewayId}/${tx.orderNumber}: ${verification.error}`);
        }
      } catch (e) {
        result.failed += 1;
        result.errors.push(`${gatewayId}/${tx.orderNumber}: ${e instanceof Error ? e.message : 'فشل التحقق'}`);
      }
      if (!settled) continue;

      try {
        await fetch(`${base}/api/v1/tenant/v1/payment-events/${encodeURIComponent(ev.id)}/ack`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${cfg.apiKey.trim()}` },
        });
      } catch { /* ack failure is harmless — matching is idempotent */ }
    }
  }
  return result;
}
