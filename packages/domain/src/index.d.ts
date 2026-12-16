export interface PasswordPolicy {
  minLength: number;
  requireUppercase: boolean;
  requireNumbers: boolean;
  requireSpecialChars: boolean;
}
export declare const DEFAULT_PASSWORD_POLICY: Readonly<PasswordPolicy>;
export declare function isPasswordPolicyValid(candidate: unknown): candidate is PasswordPolicy;
export declare function validatePasswordPolicy(candidate: unknown): PasswordPolicy;
export declare function parsePasswordPolicyFromSecurityConfig(serialized: string): PasswordPolicy;
export declare const MAJOR_UNITS_PER_MINOR: 100;
export declare function toPiastres(major: number): number;
export declare function fromPiastres(piastres: number): number;
export declare function roundMoney(major: number): number;
export declare function addMoney(...amounts: number[]): number;
export declare function subMoney(minuend: number, ...subtrahends: number[]): number;
export declare function mulMoney(unitMajor: number, quantity: number): number;
export declare function pctOf(amountMajor: number, percent: number): number;
export declare function allocateMoney(totalMajor: number, weights: readonly number[]): number[];
export declare function formatMoney(amount: number, locale?: string): string;
export declare function unscaleMoneyRow<T extends Record<string, unknown>>(row: T, fields: readonly string[]): T;
export interface ZatcaTlvInput {
  sellerName: string;
  vatNumber: string;
  timestamp?: Date | string;
  total: number;
  vatAmount: number;
}
export declare function buildZatcaTlv(input: ZatcaTlvInput): string;
