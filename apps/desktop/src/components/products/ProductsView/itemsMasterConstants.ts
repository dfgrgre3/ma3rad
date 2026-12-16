import type { InventoryValuationMethod, ItemClass } from '../../../types';

/** Items Master — manufacturing/inventory classification (الصفحة 2). */
export const ITEM_CLASSES: Array<{ value: ItemClass; label: string }> = [
  { value: 'RAW', label: 'خامات' },
  { value: 'PACKAGING', label: 'مواد تعبئة وتغليف' },
  { value: 'SEMI_FINISHED', label: 'منتجات نصف مصنعة' },
  { value: 'FINISHED', label: 'منتجات تامة' },
  { value: 'SPARE_PARTS', label: 'قطع غيار' },
  { value: 'OPERATING_SUPPLIES', label: 'مستلزمات تشغيل' },
  { value: 'SERVICES', label: 'خدمات' },
];

export const ITEM_CLASS_LABELS: Record<ItemClass, string> = ITEM_CLASSES.reduce(
  (acc, entry) => ({ ...acc, [entry.value]: entry.label }),
  {} as Record<ItemClass, string>,
);

/** Per-product inventory valuation methods. */
export const INVENTORY_VALUATION_METHODS: Array<{ value: InventoryValuationMethod; label: string }> = [
  { value: 'WEIGHTED_AVG', label: 'المتوسط المرجّح' },
  { value: 'FIFO', label: 'أولاً يخرج أولاً (FIFO)' },
  { value: 'LIFO', label: 'أخيراً يخرج أولاً (LIFO)' },
  { value: 'LAST_COST', label: 'آخر تكلفة شراء' },
];

export const VALUATION_METHOD_LABELS: Record<InventoryValuationMethod, string> =
  INVENTORY_VALUATION_METHODS.reduce(
    (acc, entry) => ({ ...acc, [entry.value]: entry.label }),
    {} as Record<InventoryValuationMethod, string>,
  );

/** Generate a deterministic QR payload for a product from its identity codes. */
export function buildProductQrCode(sku: string, barcode: string): string {
  const base = `ITEM|SKU:${sku}|BARCODE:${barcode}`;
  // Simple, stable hash so the QR value stays short and deterministic.
  let hash = 0;
  for (let i = 0; i < base.length; i += 1) {
    hash = ((hash << 5) - hash + base.charCodeAt(i)) | 0;
  }
  return `${base}|H:${Math.abs(hash).toString(36)}`;
}
