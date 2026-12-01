/**
 * Code 128 encoder (subsets B and C, optional GS1-128 FNC1 lead-in).
 *
 * `PATTERNS[v]` lists bar/space module widths (bar first) of symbol value v.
 * Values 0-105 are the data/start symbols, 106 is the 7-element stop pattern.
 * The result is a plain module array so it renders anywhere (SVG, canvas).
 */

export const PATTERNS: readonly string[] = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', '132212', '221213',
  '221312', '231212', '112232', '122132', '122231', '113222', '123122', '123221', '223211', '221132',
  '221231', '213212', '223112', '312131', '311222', '321122', '321221', '312212', '322112', '322211',
  '212123', '212321', '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313',
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', '313121', '211331',
  '231131', '213113', '213311', '213131', '311123', '311321', '331121', '312113', '312311', '332111',
  '314111', '221411', '431111', '111224', '111422', '121124', '121421', '141122', '141221', '112214',
  '112412', '122114', '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111',
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', '421211', '212141',
  '214121', '412121', '111143', '111341', '131141', '114113', '114311', '411113', '411311', '113141',
  '114131', '311141', '411131', '211412', '211214', '211232', '2331112',
];

const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const FNC1 = 102;
const STOP = 106;

export interface Code128Options {
  /** GS1-128: emit FNC1 right after the start symbol (data should start with the AI digits). */
  gs1?: boolean;
}

/** Symbol values (start .. checksum, without stop) for `text`. */
export function code128Values(text: string, options: Code128Options = {}): number[] {
  if (!text) throw new Error('نص الباركود فارغ.');
  for (const ch of text) {
    const c = ch.charCodeAt(0);
    if (c < 32 || c > 126) throw new Error('الباركود يدعم أحرف ASCII القابلة للطباعة فقط.');
  }
  const out: number[] = [];
  let subset: 'B' | 'C';
  let i = 0;
  const digitRun = (from: number): number => {
    let n = 0;
    while (from + n < text.length && text.charCodeAt(from + n) >= 48 && text.charCodeAt(from + n) <= 57) n += 1;
    return n;
  };
  // Start in C when the data opens with an even run of >= 4 digits (or any 2+ in GS1 mode).
  const lead = digitRun(0);
  if ((options.gs1 && lead >= 2) || lead >= 4) { subset = 'C'; out.push(START_C); } else { subset = 'B'; out.push(START_B); }
  if (options.gs1) out.push(FNC1);
  while (i < text.length) {
    const run = digitRun(i);
    if (subset === 'B' && run >= 4) {
      // Switch to C for an even prefix of the digit run.
      out.push(CODE_C); subset = 'C';
    } else if (subset === 'C' && run < 2) {
      out.push(CODE_B); subset = 'B';
    }
    if (subset === 'C') {
      out.push(Number(text.slice(i, i + 2)));
      i += 2;
    } else {
      out.push(text.charCodeAt(i) - 32);
      i += 1;
    }
  }
  let sum = out[0];
  for (let k = 1; k < out.length; k += 1) sum += out[k] * k;
  out.push(sum % 103);
  return out;
}

/** Module widths (alternating bar/space starting with a bar), including the stop and quiet-zone-free. */
export function code128Modules(text: string, options: Code128Options = {}): number[] {
  const widths: number[] = [];
  for (const v of [...code128Values(text, options), STOP]) {
    for (const ch of PATTERNS[v]) widths.push(Number(ch));
  }
  return widths;
}

/** Self-contained SVG string (10-module quiet zones, no external CSS). */
export function code128Svg(text: string, options: Code128Options & { height?: number; moduleWidth?: number } = {}): string {
  const mw = options.moduleWidth ?? 2;
  const height = options.height ?? 60;
  const quiet = 10 * mw;
  const widths = code128Modules(text, options);
  let x = quiet;
  let bars = '';
  widths.forEach((w, idx) => {
    if (idx % 2 === 0) bars += `<rect x="${x}" y="0" width="${w * mw}" height="${height}" />`;
    x += w * mw;
  });
  const total = x + quiet;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${height}" width="${total}" height="${height}" preserveAspectRatio="none" shape-rendering="crispEdges"><rect width="${total}" height="${height}" fill="#fff"/><g fill="#000">${bars}</g></svg>`;
}

/** Inverse of code128Values for tests: decode symbol values back to text (GS1 returns digits only). */
export function code128Decode(values: number[]): string {
  let subset: 'B' | 'C' = values[0] === START_C ? 'C' : 'B';
  let out = '';
  for (let k = 1; k < values.length - 1; k += 1) {
    const v = values[k];
    if (v === CODE_C) subset = 'C';
    else if (v === CODE_B) subset = 'B';
    else if (v === FNC1) continue;
    else if (subset === 'C') out += String(v).padStart(2, '0');
    else out += String.fromCharCode(v + 32);
  }
  return out;
}
