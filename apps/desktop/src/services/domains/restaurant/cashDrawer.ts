/** إعدادات الطابعة اللازمة لفتح الدرج (جزء من إعدادات الطباعة الحرارية). */
export interface CashDrawerPrinterSettings {
  thermalPrinterName?: string;
  thermalTransport?: string;
  thermalHost?: string;
}

/** ESC p 0 25 250 — نبضة فتح الدرج على أغلب طابعات ESC/POS (منفذ الدرج الأول). */
export const CASH_DRAWER_KICK_BYTES = [0x1b, 0x70, 0x00, 0x19, 0xfa];

export interface CashDrawerResult { ok: boolean; error?: string }

/** يرسل نبضة فتح الدرج عبر الطابعة الحرارية المضبوطة. لا يرمي أخطاء. */
export async function kickCashDrawer(settings: CashDrawerPrinterSettings): Promise<CashDrawerResult> {
  const raw = typeof window !== 'undefined' ? window.ceramisys?.printing?.raw : undefined;
  if (!settings.thermalPrinterName || !raw) return { ok: false, error: 'لا توجد طابعة إيصالات مضبوطة لفتح الدرج' };
  try {
    const isNetwork = settings.thermalTransport === 'network';
    const res = await raw(new Uint8Array(CASH_DRAWER_KICK_BYTES), settings.thermalPrinterName,
      isNetwork ? { transport: 'network', host: settings.thermalHost, port: 9100 } : undefined);
    return res?.ok ? { ok: true } : { ok: false, error: res?.error || 'لم تؤكد الطابعة فتح الدرج' };
  } catch (e: any) {
    return { ok: false, error: e?.message || 'تعذر الاتصال بالطابعة' };
  }
}
