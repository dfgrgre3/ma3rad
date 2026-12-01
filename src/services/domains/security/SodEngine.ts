import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import type { User } from '../../../types/auth/identity';

/**
 * Segregation-of-duties engine core (spec 5.2 / BR-024).
 *
 * LEAF MODULE: it deliberately imports neither AuthService nor
 * PermissionService. Business services (including the auth/permission layer
 * itself) call it with an explicit actor, so using it can never create an
 * import cycle. The administrative API (rules, events, scanner) lives in
 * SegregationOfDutiesService, which adds authentication on top.
 *
 * Flows call `evaluate()` right before a sensitive step. The engine compares
 * the acting user with who already performed a conflicting duty on the same
 * record (its duty log plus the `priors` the caller reads from the document,
 * e.g. created_by) and applies the configured rule:
 *   BLOCK    -> refuse and log a BLOCKED event
 *   OVERRIDE -> allow only with a written reason; log an OVERRIDDEN event
 *   OFF      -> ignored
 */

export type SodMode = 'OFF' | 'BLOCK' | 'OVERRIDE';
export type SodKind = 'DUTY_PAIR' | 'PERMISSION_OWN' | 'SELF_ACTION';

export interface SodRule {
  code: string;
  name: string;
  description: string | null;
  recordType: string;
  kind: SodKind;
  dutyA: string;
  dutyB: string | null;
  permission: string | null;
  minAmount: number | null;
  mode: SodMode;
  updatedAt: string | null;
}

export interface SodCheckInput {
  recordType: string;
  recordId: string;
  duty: string;
  /** The user performing the step. Required: the engine never reads the session. */
  actor: Pick<User, 'id' | 'fullName' | 'username'>;
  /** Money amount (or severity rank) of the record, compared with the rule's minimum. */
  magnitude?: number | null;
  /** Duties already performed on the record that the caller can read from the document itself. */
  priors?: Array<{ duty: string; userId: string | null | undefined }>;
  /** Written justification; only honored by OVERRIDE rules. */
  overrideReason?: string;
  /** Needed only by PERMISSION_OWN rules: does `actor` hold `code`? */
  hasPermission?: (code: string) => boolean;
}

export class SodViolationError extends Error {
  readonly code = 'SOD_VIOLATION';
  readonly ruleCode: string;
  readonly ruleName: string;
  /** True when the user may retry with a written justification. */
  readonly overridable: boolean;

  constructor(message: string, ruleCode: string, ruleName: string, overridable: boolean) {
    super(message);
    this.name = 'SodViolationError';
    this.ruleCode = ruleCode;
    this.ruleName = ruleName;
    this.overridable = overridable;
  }
}

export function isSodViolation(error: unknown): error is SodViolationError {
  return !!error && typeof error === 'object' && (error as { code?: unknown }).code === 'SOD_VIOLATION';
}

/** Approval request types that move money (used by the security-admin rule). */
export const FINANCIAL_APPROVAL_TYPES = ['SUPPLIER_PAYMENT', 'EXPENSE', 'ADVANCE_REQUEST', 'SALES_RETURN', 'INVOICE_VOID'];

/** Severity rank used as the magnitude of quality holds. */
export const SEVERITY_RANK: Record<string, number> = { LOW: 1, MEDIUM: 2, HIGH: 3, CRITICAL: 4 };

export const SOD_MIN_REASON = 5;

export function mapSodRule(r: any): SodRule {
  return {
    code: r.code, name: r.name, description: r.description ?? null, recordType: r.record_type, kind: r.kind,
    dutyA: r.duty_a, dutyB: r.duty_b ?? null, permission: r.permission ?? null,
    minAmount: r.min_amount === null || r.min_amount === undefined ? null : Number(r.min_amount),
    mode: r.mode, updatedAt: r.updated_at ?? null,
  };
}

export class SodEngine {
  private db = DatabaseManager.getInstance();

  /** Remember that a user performed `duty` on a record (for later conflict checks). */
  public recordDuty(recordType: string, recordId: string, duty: string, user: { id: string; fullName?: string; username?: string }, magnitude?: number | null): void {
    this.db.run(
      `INSERT INTO sod_duty_log (id, record_type, record_id, duty, user_id, user_name, magnitude) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [`sdl_${uuidv4().replace(/-/g, '').slice(0, 12)}`, recordType, recordId, duty, user.id, user.fullName || user.username || null, magnitude ?? null]);
  }

  private performers(input: SodCheckInput, duty: string): Set<string> {
    const out = new Set<string>();
    for (const r of this.db.query<any>(
      `SELECT DISTINCT user_id FROM sod_duty_log WHERE record_type = ? AND record_id = ? AND duty = ?`, [input.recordType, input.recordId, duty])) {
      out.add(String(r.user_id));
    }
    for (const p of input.priors || []) if (p.duty === duty && p.userId) out.add(String(p.userId));
    return out;
  }

  private conflicts(rule: SodRule, input: SodCheckInput): boolean {
    if (rule.kind === 'SELF_ACTION') {
      return input.duty === rule.dutyA && input.recordId === input.actor.id;
    }
    if (rule.kind === 'PERMISSION_OWN') {
      if (input.duty !== rule.dutyB || !rule.permission) return false;
      if (!input.hasPermission) throw new Error('قاعدة فصل مهام تتطلب فحص الصلاحية ولم يُمرَّر مُحلّلها.');
      return input.hasPermission(rule.permission) && this.performers(input, rule.dutyA).has(input.actor.id);
    }
    const other = input.duty === rule.dutyB ? rule.dutyA : input.duty === rule.dutyA ? rule.dutyB : null;
    if (!other) return false;
    return this.performers(input, other).has(input.actor.id);
  }

  private logEvent(rule: SodRule, input: SodCheckInput, outcome: 'BLOCKED' | 'OVERRIDDEN', reason: string | null): void {
    this.db.run(
      `INSERT INTO sod_events (id, rule_code, record_type, record_id, duty, actor_id, actor_name, magnitude, outcome, reason)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [`sev_${uuidv4().replace(/-/g, '').slice(0, 12)}`, rule.code, input.recordType, input.recordId, input.duty, input.actor.id,
       input.actor.fullName || input.actor.username || null, input.magnitude ?? null, outcome, reason]);
  }

  /** Throws SodViolationError when an active rule forbids the actor from performing `duty` on this record. */
  public evaluate(input: SodCheckInput): void {
    const rules = this.db.query<any>(`SELECT * FROM sod_rules WHERE record_type = ? AND mode != 'OFF'`, [input.recordType]).map(mapSodRule);
    for (const rule of rules) {
      if (!this.conflicts(rule, input)) continue;
      if (rule.minAmount !== null && !(input.magnitude !== null && input.magnitude !== undefined && input.magnitude >= rule.minAmount)) continue;
      if (rule.mode === 'OVERRIDE') {
        const reason = input.overrideReason?.trim() || '';
        if (reason.length >= SOD_MIN_REASON) {
          this.logEvent(rule, input, 'OVERRIDDEN', reason);
          continue;
        }
        throw new SodViolationError(
          `فصل المهام — ${rule.name}: لا يمكنك تنفيذ هذه الخطوة لأنك شاركت في خطوة متعارضة على نفس السجل. يمكن المتابعة بسبب مكتوب (${SOD_MIN_REASON} أحرف على الأقل) يُسجَّل للمراجعة.`,
          rule.code, rule.name, true);
      }
      this.logEvent(rule, input, 'BLOCKED', null);
      throw new SodViolationError(
        `فصل المهام — ${rule.name}: لا يمكنك تنفيذ هذه الخطوة لأنك شاركت في خطوة متعارضة على نفس السجل؛ يجب أن ينفذها مستخدم آخر.`,
        rule.code, rule.name, false);
    }
  }
}
