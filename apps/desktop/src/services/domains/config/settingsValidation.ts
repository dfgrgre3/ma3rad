import { HEX_COLOR, type SettingsPatch } from './settingsUtils';

function validateStringSetting(key: string, value: string): string {
  switch (key) {
    case 'brandPrimaryColor':
    case 'brandAccentColor':
    case 'uiCanvasColor':
    case 'uiSurfaceColor':
    case 'uiTextColor':
    case 'uiBorderColor':
    case 'uiSuccessColor':
    case 'uiDangerColor':
    case 'uiWarningColor':
      if (!HEX_COLOR.test(value)) throw new Error('يجب إدخال لون بصيغة HEX مثل #34445a.');
      break;
    case 'uiButtonStyle':
      if (!['solid', 'outline', 'soft'].includes(value)) throw new Error('نمط الأزرار غير صالح.');
      break;
    case 'uiCornerRadius':
      if (!['compact', 'standard', 'rounded'].includes(value)) throw new Error('استدارة الزوايا غير صالحة.');
      break;
    case 'uiDensity':
      if (!['comfortable', 'compact'].includes(value)) throw new Error('كثافة الواجهة غير صالحة.');
      break;
    case 'uiFontScale':
      if (!['small', 'standard', 'large'].includes(value)) throw new Error('حجم الخط غير صالح.');
      break;
    case 'interfaceDirection':
      if (!['rtl', 'ltr'].includes(value)) throw new Error('اتجاه الواجهة غير صالح.');
      break;
    case 'fontFamily':
      if (!['Cairo', 'Tajawal', 'system-ui', 'Arial', 'Tahoma'].includes(value)) {
        throw new Error('الخط المحدد غير صالح.');
      }
      break;
    case 'themeMode':
      if (!['light', 'dark', 'system'].includes(value)) throw new Error('وضع العرض غير صالح.');
      break;
    case 'sidebarStyle':
      if (!['default', 'compact', 'hidden'].includes(value)) throw new Error('نمط القائمة غير صالح.');
      break;
    case 'navigationLayout':
      if (!['sidebar', 'header'].includes(value)) throw new Error('تخطيط التنقل غير صالح.');
      break;
    case 'thermalArabicMode':
      if (!['printer', 'driver'].includes(value)) throw new Error('وضع العربية في الطابعة الحرارية غير صالح.');
      break;
    case 'costingMethod':
      if (!['AVERAGE_COST', 'FIFO'].includes(value)) throw new Error('Invalid inventory costing method.');
      break;
    case 'loginPinLength': {
      const length = Number(value);
      if (!Number.isInteger(length) || length < 4 || length > 8) {
        throw new Error('طول رمز الدخول يجب أن يكون من 4 إلى 8 أرقام.');
      }
      break;
    }
    case 'showroomName':
      if (value.length < 2) throw new Error('اسم المعرض مطلوب (حرفان على الأقل).');
      break;
    case 'currencySymbol':
    case 'currency':
      if (!value) throw new Error('العملة ورمزها مطلوبان.');
      break;
    case 'language':
      if (!['ar', 'en'].includes(value)) throw new Error('لغة الواجهة غير صالحة.');
      break;
    case 'dateFormat':
      if (!['ISO', 'DMY', 'MDY'].includes(value)) throw new Error('تنسيق التاريخ غير صالح.');
      break;
    case 'timezone':
      try {
        new Intl.DateTimeFormat('en-US', { timeZone: value });
      } catch {
        throw new Error('المنطقة الزمنية غير صالحة.');
      }
      break;
  }

  return value;
}

function serializeSetting(key: string, raw: string | number | boolean | string[] | null | undefined): string | undefined {
  if (Array.isArray(raw)) return JSON.stringify(raw);
  if (raw === undefined) return undefined;
  if (raw === null) return '';
  if (typeof raw === 'boolean') return raw ? '1' : '0';
  if (typeof raw === 'number') {
    if (!Number.isFinite(raw)) throw new Error(`قيمة غير صالحة للحقل ${key}.`);
    return String(raw);
  }

  return validateStringSetting(key, String(raw).trim());
}

export function validateSettings(patch: SettingsPatch): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [key, raw] of Object.entries(patch)) {
    const value = serializeSetting(key, raw);
    if (value !== undefined) out[key] = value;
  }
  return out;
}
