// Unified minor-unit (piastre) money arithmetic — pure domain rules.
// Storage convention: financial columns are INTEGER piastres (1 EGP = 100
// piastres); app code works in major units at the SQL boundary. JS-side
// arithmetic uses these helpers so rounding is consistent (half away from
// zero via Math.round, matching SQLite ROUND).

export const MAJOR_UNITS_PER_MINOR = 100;

/** Major units (e.g. 12.34 EGP) -> piastre integer (1234). */
export function toPiastres(major) {
  const value = Number(major);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * MAJOR_UNITS_PER_MINOR);
}

/** Piastre integer -> major units. */
export function fromPiastres(piastres) {
  const value = Number(piastres);
  if (!Number.isFinite(value)) return 0;
  return value / MAJOR_UNITS_PER_MINOR;
}

/** Round a major-unit amount to piastre precision (half away from zero). */
export function roundMoney(major) {
  return fromPiastres(toPiastres(major));
}

/** Add major-unit amounts with piastre-exact accumulation. */
export function addMoney(...amounts) {
  return amounts.reduce((sum, amount) => sum + toPiastres(amount), 0) / MAJOR_UNITS_PER_MINOR;
}

/** Subtract major-unit amounts with piastre-exact accumulation. */
export function subMoney(minuend, ...subtrahends) {
  return (toPiastres(minuend) - subtrahends.reduce((s, a) => s + toPiastres(a), 0)) / MAJOR_UNITS_PER_MINOR;
}

/** Multiply a major-unit unit price by a quantity, rounding the line total to piastres. */
export function mulMoney(unitMajor, quantity) {
  return fromPiastres(Math.round(toPiastres(unitMajor) * Number(quantity)));
}

/** Percentage of a major-unit amount (e.g. tax/discount), rounded to piastres. */
export function pctOf(amountMajor, percent) {
  return fromPiastres(Math.round((toPiastres(amountMajor) * Number(percent)) / 100));
}

/** Allocate `totalMajor` across `weights` proportionally; the last share absorbs
 *  the rounding remainder so shares always sum back to the total exactly. */
export function allocateMoney(totalMajor, weights) {
  const total = toPiastres(totalMajor);
  const weightSum = weights.reduce((s, w) => s + Number(w), 0);
  if (weightSum === 0 || weights.length === 0) return weights.map(() => 0);
  const shares = weights.map((w) => Math.floor((total * Number(w)) / weightSum));
  let remainder = total - shares.reduce((s, v) => s + v, 0);
  const order = weights.map((w, i) => i).sort((a, b) => weights[b] - weights[a]);
  for (const i of order) {
    if (remainder <= 0) break;
    shares[i] += 1;
    remainder -= 1;
  }
  return shares.map(fromPiastres);
}

/** Format a major-unit amount for display (2 decimals, thousands separators). */
export function formatMoney(amount, locale = 'ar-EG') {
  return new Intl.NumberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number(amount) || 0);
}

const snakeToCamelKey = (s) => s.replace(/_([a-z])/g, (_m, c) => c.toUpperCase());

/** Divide stored piastre integers back to major units for the given fields. */
export function unscaleMoneyRow(row, fields) {
  if (!row) return row;
  const out = { ...row };
  const keys = new Set();
  for (const f of fields) {
    keys.add(f);
    keys.add(snakeToCamelKey(f));
  }
  for (const key of keys) {
    if (out[key] !== null && out[key] !== undefined) out[key] = Number(out[key]) / MAJOR_UNITS_PER_MINOR;
  }
  return out;
}
