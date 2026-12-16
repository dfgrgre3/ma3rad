export interface ProductNumbersInput {
  costPrice?: unknown;
  sellingPriceM2?: unknown;
  sellingPriceBox?: unknown;
  wholesalePriceM2?: unknown;
  minSellingPriceM2?: unknown;
  minStockLevel?: unknown;
  maxStockLevel?: unknown;
  reorderPoint?: unknown;
  piecesPerBox?: unknown;
  metersPerBox?: unknown;
  /** false when the user may not see/edit prices — price rules are then skipped. */
  checkPrices?: boolean;
}

const num = (v: unknown): number => {
  if (v === '' || v === null || v === undefined) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
};

/** Returns the first Arabic validation error, or null when the numbers are coherent. */
export function validateProductNumbers(i: ProductNumbersInput): string | null {
  const fields: Array<[string, unknown]> = [
    ['سعر التكلفة', i.costPrice], ['سعر البيع', i.sellingPriceM2], ['سعر بيع الكرتونة', i.sellingPriceBox],
    ['سعر الجملة', i.wholesalePriceM2], ['أقل سعر بيع', i.minSellingPriceM2],
    ['حد الطلب الأدنى', i.minStockLevel], ['أقصى مخزون', i.maxStockLevel], ['نقطة إعادة الطلب', i.reorderPoint],
    ['عدد القطع / كرتونة', i.piecesPerBox], ['م² / كرتونة', i.metersPerBox],
  ];
  for (const [label, v] of fields) {
    const n = num(v);
    if (Number.isNaN(n)) return `قيمة "${label}" غير صالحة.`;
    if (n < 0) return `"${label}" لا يمكن أن تكون سالبة.`;
  }
  const min = num(i.minStockLevel);
  const max = num(i.maxStockLevel);
  if (max > 0 && min > max) return 'حد الطلب الأدنى يجب ألا يتجاوز أقصى مخزون.';
  if (i.checkPrices !== false) {
    const sell = num(i.sellingPriceM2);
    const minSell = num(i.minSellingPriceM2);
    const wholesale = num(i.wholesalePriceM2);
    if (minSell > 0 && sell > 0 && minSell > sell) return 'أقل سعر بيع يجب ألا يتجاوز سعر البيع.';
    if (wholesale > 0 && sell > 0 && wholesale > sell) return 'سعر الجملة يجب ألا يتجاوز سعر البيع.';
  }
  return null;
}
