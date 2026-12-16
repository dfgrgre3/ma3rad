interface ActivityDetailVisibility {
  canViewCosts: boolean;
  canViewPricing: boolean;
}

function redactSensitiveValues(value: unknown, visibility: ActivityDetailVisibility): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => redactSensitiveValues(item, visibility));
  }

  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => {
        const isCostField = /(cost|valuation|stock[_-]?value)/i.test(key);
        if (isCostField && !visibility.canViewCosts) {
          return [key, 'محجوب حسب الصلاحية'];
        }
        if (!isCostField && !visibility.canViewPricing && /(price|wholesale|margin|profit|discount)/i.test(key)) {
          return [key, 'محجوب حسب الصلاحية'];
        }
        return [key, redactSensitiveValues(item, visibility)];
      }),
    );
  }

  return value;
}

export function formatProductActivityDetails(
  raw: string | null | undefined,
  visibility: ActivityDetailVisibility,
): string | null {
  if (!raw?.trim()) return null;

  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null) {
      return visibility.canViewCosts && visibility.canViewPricing ? JSON.stringify(parsed, null, 2) : null;
    }
    return JSON.stringify(redactSensitiveValues(parsed, visibility), null, 2);
  } catch {
    return visibility.canViewCosts && visibility.canViewPricing ? raw : null;
  }
}

export interface ActivityFieldChange {
  field: string;
  before: string;
  after: string;
}

const FIELD_LABELS: Record<string, string> = {
  name: 'الاسم', sku: 'الكود', barcode: 'الباركود', description: 'الوصف',
  category_id: 'الفئة', brand_id: 'العلامة التجارية', unit_id: 'الوحدة',
  cost: 'التكلفة', cost_price: 'سعر التكلفة', price: 'سعر البيع', sale_price: 'سعر البيع',
  wholesale_price: 'سعر الجملة', min_stock: 'الحد الأدنى', max_stock: 'الحد الأقصى',
  reorder_level: 'حد إعادة الطلب', is_active: 'نشط', status: 'الحالة', tax_rate: 'نسبة الضريبة',
};

export function labelActivityField(key: string): string {
  return FIELD_LABELS[key] ?? key;
}

const ACTION_LABELS: Array<[RegExp, string]> = [
  [/create|insert|add/i, 'إضافة'],
  [/update|edit|modify/i, 'تعديل'],
  [/delete|remove|archive|deactivate/i, 'حذف / تعطيل'],
  [/restore/i, 'استعادة'],
  [/import/i, 'استيراد'],
  [/export/i, 'تصدير'],
  [/price/i, 'تغيير سعر'],
  [/stock|inventory|adjust/i, 'حركة مخزون'],
];

export function labelActivityAction(action: string): string {
  return ACTION_LABELS.find(([re]) => re.test(action))?.[1] ?? action;
}

function show(v: unknown): string {
  if (v === undefined || v === null || v === '') return '—';
  return typeof v === 'object' ? JSON.stringify(v) : String(v);
}

/** Field-by-field diff between old/new audit payloads, honoring cost/price redaction. */
export function diffProductActivity(
  oldRaw: string | null | undefined,
  newRaw: string | null | undefined,
  visibility: ActivityDetailVisibility,
): ActivityFieldChange[] {
  const parse = (raw: string | null | undefined): Record<string, unknown> | null => {
    if (!raw?.trim()) return null;
    try {
      const p: unknown = JSON.parse(raw);
      if (p && typeof p === 'object' && !Array.isArray(p)) {
        return redactSensitiveValues(p, visibility) as Record<string, unknown>;
      }
    } catch { /* not JSON */ }
    return null;
  };
  const before = parse(oldRaw);
  const after = parse(newRaw);
  if (!before && !after) return [];
  const keys = Array.from(new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})]));
  return keys
    .filter((k) => JSON.stringify(before?.[k]) !== JSON.stringify(after?.[k]))
    .map((k) => ({ field: labelActivityField(k), before: show(before?.[k]), after: show(after?.[k]) }));
}
