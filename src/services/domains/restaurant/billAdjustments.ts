/**
 * Pure bill-adjustment rules shared by the POS preview and RestaurantService.billOrder
 * so the previewed total always equals the invoiced total.
 *
 * Rounding is always UPWARD: the adjustment is booked as an extra fee, which the sales
 * layer requires to be non-negative (a negative adjustment would also change the tax base).
 */

export type BillRoundingMode = 'NONE' | 'HALF' | 'ONE';

export interface BillTip {
  kind: 'PCT' | 'AMOUNT';
  value: number;
}

const round2 = (v: number) => Math.round((Number(v) || 0) * 100) / 100;

export function roundingStep(mode: BillRoundingMode): number {
  return mode === 'HALF' ? 0.5 : mode === 'ONE' ? 1 : 0;
}

/** Amount to add so `amount` reaches the next multiple of the rounding step (0 if already aligned). */
export function roundingAdjustment(amount: number, mode: BillRoundingMode): number {
  const step = roundingStep(mode);
  if (!step) return 0;
  const base = round2(amount);
  const target = Math.ceil(base / step - 1e-9) * step;
  return round2(Math.max(0, target - base));
}

/** Tip in major units. `net` is the items total after discount (before service/tax/delivery). */
export function tipAmount(net: number, tip: BillTip | null | undefined, enabled: boolean): number {
  if (!enabled || !tip) return 0;
  const value = Number(tip.value);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return tip.kind === 'PCT' ? round2(Math.max(0, net) * Math.min(100, value) / 100) : round2(value);
}
