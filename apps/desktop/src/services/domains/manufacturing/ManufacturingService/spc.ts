/**
 * Statistical process control — pure functions, no I/O.
 * X-bar/R, I-MR control limits, Cp/Cpk/Pp/Ppk and Western Electric rules 1-4.
 */

/** Standard control chart constants indexed by subgroup size n (2..10). */
export const SPC_CONSTANTS: Record<number, { A2: number; D3: number; D4: number; d2: number }> = {
  2: { A2: 1.88, D3: 0, D4: 3.267, d2: 1.128 },
  3: { A2: 1.023, D3: 0, D4: 2.574, d2: 1.693 },
  4: { A2: 0.729, D3: 0, D4: 2.282, d2: 2.059 },
  5: { A2: 0.577, D3: 0, D4: 2.114, d2: 2.326 },
  6: { A2: 0.483, D3: 0, D4: 2.004, d2: 2.534 },
  7: { A2: 0.419, D3: 0.076, D4: 1.924, d2: 2.704 },
  8: { A2: 0.373, D3: 0.136, D4: 1.864, d2: 2.847 },
  9: { A2: 0.337, D3: 0.184, D4: 1.816, d2: 2.97 },
  10: { A2: 0.308, D3: 0.223, D4: 1.777, d2: 3.078 },
};
/** d2 for moving range of 2 (I-MR) and its D4. */
const D2_MR = 1.128;
const D4_MR = 3.267;

export interface ControlLimits { ucl: number; cl: number; lcl: number }

export const mean = (v: number[]): number => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : NaN);

/** Sample standard deviation (n-1). */
export const sampleStdDev = (v: number[]): number => {
  if (v.length < 2) return NaN;
  const m = mean(v);
  return Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / (v.length - 1));
};

export interface XbarRResult {
  subgroupSize: number;
  xbar: number[];
  ranges: number[];
  xbarLimits: ControlLimits;
  rLimits: ControlLimits;
  /** Within-subgroup sigma estimate Rbar/d2. */
  sigmaWithin: number;
}

/** subgroups: array of equal-size arrays (n between 2 and 10). */
export function xbarR(subgroups: number[][]): XbarRResult {
  const groups = subgroups.filter((g) => g.length > 0);
  if (!groups.length) throw new Error('لا توجد مجموعات فرعية.');
  const n = groups[0].length;
  if (!SPC_CONSTANTS[n]) throw new Error('حجم المجموعة الفرعية يجب أن يكون بين 2 و 10.');
  if (groups.some((g) => g.length !== n)) throw new Error('المجموعات الفرعية يجب أن تكون متساوية الحجم.');
  const { A2, D3, D4, d2 } = SPC_CONSTANTS[n];
  const xbar = groups.map(mean);
  const ranges = groups.map((g) => Math.max(...g) - Math.min(...g));
  const grand = mean(xbar);
  const rbar = mean(ranges);
  return {
    subgroupSize: n,
    xbar,
    ranges,
    xbarLimits: { ucl: grand + A2 * rbar, cl: grand, lcl: grand - A2 * rbar },
    rLimits: { ucl: D4 * rbar, cl: rbar, lcl: D3 * rbar },
    sigmaWithin: rbar / d2,
  };
}

export interface ImrResult {
  values: number[];
  movingRanges: number[]; // length = values.length - 1
  iLimits: ControlLimits;
  mrLimits: ControlLimits;
  sigmaWithin: number;
}

export function imr(values: number[]): ImrResult {
  if (values.length < 2) throw new Error('يلزم قياسان على الأقل.');
  const movingRanges = values.slice(1).map((v, i) => Math.abs(v - values[i]));
  const xbar = mean(values);
  const mrbar = mean(movingRanges);
  const sigmaWithin = mrbar / D2_MR;
  return {
    values,
    movingRanges,
    iLimits: { ucl: xbar + 3 * sigmaWithin, cl: xbar, lcl: xbar - 3 * sigmaWithin },
    mrLimits: { ucl: D4_MR * mrbar, cl: mrbar, lcl: 0 },
    sigmaWithin,
  };
}

export interface Capability {
  mean: number;
  sigmaWithin: number;
  sigmaOverall: number;
  cp: number | null;
  cpk: number | null;
  pp: number | null;
  ppk: number | null;
}

const finite = (n: number): number | null => (Number.isFinite(n) ? n : null);

/**
 * Capability against spec limits. Cp/Cpk use sigmaWithin, Pp/Ppk use the overall
 * sample standard deviation. One-sided specs yield only the relevant Cpk/Ppk.
 */
export function capability(values: number[], sigmaWithin: number, lsl: number | null, usl: number | null): Capability {
  const m = mean(values);
  const sigmaOverall = sampleStdDev(values);
  const idx = (sigma: number) => {
    if (!(sigma > 0)) return { full: null as number | null, k: null as number | null };
    const up = usl != null ? (usl - m) / (3 * sigma) : null;
    const lo = lsl != null ? (m - lsl) / (3 * sigma) : null;
    const full = usl != null && lsl != null ? (usl - lsl) / (6 * sigma) : null;
    const ks = [up, lo].filter((x): x is number => x !== null);
    return { full: full === null ? null : finite(full), k: ks.length ? finite(Math.min(...ks)) : null };
  };
  const w = idx(sigmaWithin);
  const o = idx(sigmaOverall);
  return { mean: m, sigmaWithin, sigmaOverall, cp: w.full, cpk: w.k, pp: o.full, ppk: o.k };
}

export type WeRule = 1 | 2 | 3 | 4;
export interface WeViolation { index: number; rule: WeRule }

/**
 * Western Electric rules on a series with center line and sigma (1 sigma = (UCL-CL)/3).
 * 1: point beyond 3 sigma. 2: 2 of 3 consecutive beyond 2 sigma, same side.
 * 3: 4 of 5 consecutive beyond 1 sigma, same side. 4: 8 consecutive on one side of CL.
 * Reports the index of the point completing the pattern; every point of the pattern is flagged
 * for rules 2-4 that lie beyond the threshold (rule 4: all 8).
 */
export function westernElectric(series: number[], cl: number, sigma: number): WeViolation[] {
  const out: WeViolation[] = [];
  if (!(sigma > 0)) return out;
  const z = series.map((v) => (v - cl) / sigma);
  const add = (index: number, rule: WeRule) => {
    if (!out.some((o) => o.index === index && o.rule === rule)) out.push({ index, rule });
  };
  z.forEach((v, i) => { if (Math.abs(v) > 3) add(i, 1); });
  const windowRule = (len: number, need: number, thr: number, rule: WeRule) => {
    for (let end = len - 1; end < z.length; end++) {
      for (const side of [1, -1]) {
        const idxs: number[] = [];
        for (let k = end - len + 1; k <= end; k++) if (side * z[k] > thr) idxs.push(k);
        if (idxs.length >= need) idxs.forEach((k) => add(k, rule));
      }
    }
  };
  windowRule(3, 2, 2, 2);
  windowRule(5, 4, 1, 3);
  for (let end = 7; end < z.length; end++) {
    const w = z.slice(end - 7, end + 1);
    if (w.every((v) => v > 0) || w.every((v) => v < 0)) for (let k = end - 7; k <= end; k++) add(k, 4);
  }
  return out.sort((a, b) => a.index - b.index || a.rule - b.rule);
}
