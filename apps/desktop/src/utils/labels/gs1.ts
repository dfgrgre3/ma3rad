/** GS1 helpers: mod-10 check digit, GTIN validation and SSCC-18 building. */

/** GS1 mod-10 check digit for a digit string WITHOUT its check digit. */
export function gs1CheckDigit(digits: string): number {
  if (!/^\d+$/.test(digits)) throw new Error('الأرقام فقط مسموحة.');
  let sum = 0;
  // Weights 3,1,3,1... starting from the right-most digit of the payload.
  for (let i = 0; i < digits.length; i += 1) {
    const d = Number(digits[digits.length - 1 - i]);
    sum += d * (i % 2 === 0 ? 3 : 1);
  }
  return (10 - (sum % 10)) % 10;
}

/** True for a valid GTIN-8/12/13/14 (length + check digit). */
export function isValidGtin(code: string | null | undefined): boolean {
  if (!code || !/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false;
  return gs1CheckDigit(code.slice(0, -1)) === Number(code[code.length - 1]);
}

/**
 * SSCC-18 = extension digit (1) + company prefix + serial reference (together 16 digits
 * with the extension) + check digit. `prefix` is the GS1 company prefix (7-10 digits).
 */
export function buildSscc(extension: number, prefix: string, serial: number): string {
  if (!Number.isInteger(extension) || extension < 0 || extension > 9) throw new Error('رقم الامتداد من 0 إلى 9.');
  if (!/^\d{7,10}$/.test(prefix)) throw new Error('بادئة الشركة GS1 يجب أن تكون 7 إلى 10 أرقام.');
  const serialLen = 16 - prefix.length;
  if (!Number.isInteger(serial) || serial < 0 || String(serial).length > serialLen) throw new Error('تجاوز الرقم المتسلسل المتاح للبادئة.');
  const body = `${extension}${prefix}${String(serial).padStart(serialLen, '0')}`;
  return `${body}${gs1CheckDigit(body)}`;
}

export function isValidSscc(code: string | null | undefined): boolean {
  return !!code && /^\d{18}$/.test(code) && gs1CheckDigit(code.slice(0, -1)) === Number(code[17]);
}
