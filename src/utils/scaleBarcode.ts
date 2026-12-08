/**
 * Price/weight-embedded EAN-13 produced by label scales (prefix 20–29):
 *   2 PPPPP VVVVV C   → PLU (5 digits), value (5 digits), check digit.
 * `valueType` says whether the 5-digit field is the weight (grams) or the price
 * (minor units); it is configured per store, never guessed.
 */
export interface ScaleBarcode {
  plu: string;
  /** kg when valueType = 'weight', currency units when 'price'. */
  value: number;
  valueType: 'weight' | 'price';
}

export function ean13CheckDigit(first12: string): number {
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(first12[i]) * (i % 2 === 0 ? 1 : 3);
  return (10 - (sum % 10)) % 10;
}

export function parseScaleBarcode(code: string, valueType: 'weight' | 'price', prefixes: string[] = ['2']): ScaleBarcode | null {
  const c = String(code).trim();
  if (!/^\d{13}$/.test(c)) return null;
  if (!prefixes.some((p) => c.startsWith(p))) return null;
  if (!/^2\d/.test(c)) return null;
  if (ean13CheckDigit(c.slice(0, 12)) !== Number(c[12])) return null;
  const raw = Number(c.slice(7, 12));
  return { plu: c.slice(1, 7).replace(/^0+(?=\d)/, ''), value: valueType === 'weight' ? raw / 1000 : raw / 100, valueType };
}
