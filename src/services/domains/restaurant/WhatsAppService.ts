import { restaurantSettingsService } from './RestaurantSettingsService';

/**
 * WhatsApp Business Cloud API sender (Meta Graph API).
 *
 * Uses the `whatsapp` entry in the restaurant integrations config:
 *   - `apiKey`      → Meta permanent/temporary access token
 *   - `merchantId`  → WhatsApp phone_number_id
 *
 * Sends free-form text messages — these only deliver inside Meta's 24-hour
 * customer-service window (i.e. after the customer messaged you). For
 * business-initiated notifications an approved message template is required;
 * pass `template` to send one instead.
 */

const GRAPH_BASE = 'https://graph.facebook.com/v21.0';

export interface WhatsAppSendResult {
  ok: boolean;
  error?: string;
}

export interface WhatsAppTemplate {
  name: string;
  language: string;
  components?: Array<Record<string, unknown>>;
}

async function whatsappConfig() {
  const configs = (await restaurantSettingsService.getDecryptedIntegrations()) ?? [];
  return configs.find((c) => c.id === 'whatsapp' && c.enabled && c.apiKey?.trim() && c.merchantId?.trim()) ?? null;
}

export async function isWhatsAppConfigured(): Promise<boolean> {
  return (await whatsappConfig()) !== null;
}

export async function sendWhatsAppText(phone: string, text: string): Promise<WhatsAppSendResult> {
  const cfg = await whatsappConfig();
  if (!cfg) return { ok: false, error: 'تكامل واتساب غير مفعّل أو غير مكتمل الإعداد.' };
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return { ok: false, error: 'رقم الهاتف غير صالح.' };
  try {
    const res = await fetch(`${GRAPH_BASE}/${cfg.merchantId.trim()}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey.trim()}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: digits,
        type: 'text',
        text: { body: text },
      }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: data?.error?.message || `WhatsApp API error ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'فشل إرسال رسالة واتساب' };
  }
}

export async function sendWhatsAppTemplate(
  phone: string,
  template: WhatsAppTemplate,
  bodyParams: string[] = []
): Promise<WhatsAppSendResult> {
  const cfg = await whatsappConfig();
  if (!cfg) return { ok: false, error: 'تكامل واتساب غير مفعّل أو غير مكتمل الإعداد.' };
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 8) return { ok: false, error: 'رقم الهاتف غير صالح.' };
  try {
    const res = await fetch(`${GRAPH_BASE}/${cfg.merchantId.trim()}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey.trim()}`,
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: digits,
        type: 'template',
        template: {
          name: template.name,
          language: { code: template.language || 'ar' },
          ...(bodyParams.length
            ? { components: [{ type: 'body', parameters: bodyParams.map((p) => ({ type: 'text', text: p })) }] }
            : {}),
        },
      }),
    });
    const data: any = await res.json().catch(() => null);
    if (!res.ok) {
      return { ok: false, error: data?.error?.message || `WhatsApp API error ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : 'فشل إرسال قالب واتساب' };
  }
}
