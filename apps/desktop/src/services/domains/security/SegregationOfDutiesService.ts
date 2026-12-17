import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import type { User } from '../../../types/auth/identity';
import {
  SodEngine, mapSodRule, type SodCheckInput, type SodMode, type SodRule,
} from './SodEngine';

export * from './SodEngine';

/**
 * Administrative API for the SoD engine (rules, exception review, conflict
 * scanner). The runtime checks live in SodEngine, a leaf module without
 * auth imports, so low-level services can call it without import cycles.
 */

export interface SodEvent {
  id: string;
  ruleCode: string;
  ruleName: string | null;
  recordType: string;
  recordId: string;
  duty: string;
  actorId: string;
  actorName: string | null;
  magnitude: number | null;
  outcome: 'BLOCKED' | 'OVERRIDDEN';
  reason: string | null;
  createdAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNote: string | null;
}

/** Permission pairs one person should not hold together (static conflict matrix). */
export const CONFLICTING_PERMISSIONS: Array<{ code: string; name: string; a: string; b: string }> = [
  { code: 'PR', name: 'إنشاء طلب شراء + اعتماده', a: 'ui.purchases.requests.create', b: 'ui.purchases.requests.approve' },
  { code: 'AP', name: 'تسجيل فاتورة مورد + صرف دفعة', a: 'ui.purchases.invoices.create', b: 'ui.suppliers.suppliers.payment' },
  { code: 'COUNT', name: 'تنفيذ الجرد + اعتماد تسويته', a: 'ui.inventory.counts.count', b: 'ui.inventory.counts.approve' },
  { code: 'ADJ', name: 'تسوية المخزون + اعتمادها', a: 'inventory.adjust', b: 'inventory.adjustment.approve' },
  { code: 'SECFIN', name: 'إدارة الصلاحيات + الاعتماد المالي', a: 'users.permissions', b: 'finance.approve' },
  { code: 'MFG_APPROVE_RELEASE', name: 'اعتماد أمر إنتاج + إطلاقه', a: 'manufacturing.orders.approve', b: 'manufacturing.orders.release' },
  { code: 'MFG_SCRAP_APPROVE', name: 'تنفيذ الإنتاج/الهالك + اعتماد الهالك', a: 'manufacturing.orders.execute', b: 'manufacturing.scrap.approve' },
  { code: 'MFG_CLOSE_REOPEN', name: 'إغلاق أمر إنتاج + إعادة فتحه', a: 'manufacturing.orders.close', b: 'manufacturing.orders.reopen' },
];

export interface UserConflictRow {
  userId: string;
  username: string;
  fullName: string | null;
  role: string;
  /** ADMIN/SUPER_ADMIN hold everything by design; shown separately. */
  ownerRole: boolean;
  conflicts: Array<{ code: string; name: string }>;
}

export class SegregationOfDutiesService {
  private db = DatabaseManager.getInstance();

  private can(user: User, code: string): boolean {
    try { return PermissionService.can(user, code); } catch { return false; }
  }

  private adminActor(): User {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'users.permissions');
    return actor;
  }

  private auditActor(): User {
    const actor = AuthService.requireAuth();
    if (!this.can(actor, 'audit.view') && !this.can(actor, 'users.permissions')) {
      throw new Error('ليس لديك صلاحية عرض أحداث فصل المهام.');
    }
    return actor;
  }

  // ── runtime checks (delegated to the leaf engine) ──────────────────────────

  /** Convenience wrapper that fills the actor from the session. */
  public evaluate(input: Omit<SodCheckInput, 'actor'> & { actor?: User }): void {
    const actor = input.actor ?? AuthService.requireAuth();
    new SodEngine().evaluate({ ...input, actor, hasPermission: (code) => this.can(actor, code) });
  }

  public recordDuty(recordType: string, recordId: string, duty: string, userId?: string, magnitude?: number | null): void {
    const actor = AuthService.requireAuth();
    new SodEngine().recordDuty(recordType, recordId, duty, userId && userId !== actor.id ? { id: userId } : actor, magnitude);
  }

  // ── configuration ──────────────────────────────────────────────────────────

  public getRules(): SodRule[] {
    this.auditActor();
    return this.db.query<any>(`SELECT * FROM sod_rules ORDER BY is_system DESC, code`).map((r) => mapSodRule(r));
  }

  public setRule(code: string, patch: { mode?: SodMode; minAmount?: number | null }): SodRule {
    const actor = this.adminActor();
    const row = this.db.query<any>(`SELECT * FROM sod_rules WHERE code = ?`, [code])[0];
    if (!row) throw new Error('القاعدة غير موجودة.');
    const rule = mapSodRule(row);
    const mode = patch.mode ?? rule.mode;
    if (!['OFF', 'BLOCK', 'OVERRIDE'].includes(mode)) throw new Error('وضع القاعدة غير صالح.');
    if (rule.kind === 'SELF_ACTION' && mode === 'OFF') throw new Error('لا يمكن تعطيل منع المنح الذاتي للصلاحيات.');
    let minAmount = rule.minAmount;
    if (patch.minAmount !== undefined) {
      if (patch.minAmount !== null && (!Number.isFinite(Number(patch.minAmount)) || Number(patch.minAmount) < 0)) throw new Error('الحد الأدنى غير صالح.');
      minAmount = patch.minAmount === null ? null : Number(patch.minAmount);
    }
    this.db.run(
      `UPDATE sod_rules SET mode = ?, min_amount = ?, updated_by = ?, updated_at = datetime('now') WHERE code = ?`,
      [mode, minAmount, actor.id, code]);
    this.db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, old_values, new_values)
       VALUES (?, ?, ?, 'تعديل قاعدة فصل المهام', 'SECURITY', ?, ?, ?)`,
      [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, code,
       JSON.stringify({ mode: rule.mode, minAmount: rule.minAmount }), JSON.stringify({ mode, minAmount })]);
    return mapSodRule(this.db.query<any>(`SELECT * FROM sod_rules WHERE code = ?`, [code])[0]);
  }

  /** Turn every rule that is OFF into BLOCK (keeps configured thresholds). */
  public applyRecommendedPreset(): number {
    this.adminActor();
    let changed = 0;
    for (const r of this.getRules()) {
      if (r.mode === 'OFF') { this.setRule(r.code, { mode: 'BLOCK' }); changed += 1; }
    }
    return changed;
  }

  // ── review & reporting ─────────────────────────────────────────────────────

  public getEvents(filter: { outcome?: 'BLOCKED' | 'OVERRIDDEN'; unreviewedOnly?: boolean; limit?: number } = {}): SodEvent[] {
    this.auditActor();
    const where = ['1 = 1'];
    const params: Array<string | number> = [];
    if (filter.outcome) { where.push('e.outcome = ?'); params.push(filter.outcome); }
    if (filter.unreviewedOnly) where.push('e.reviewed_at IS NULL');
    const limit = Math.min(Math.max(Math.floor(filter.limit ?? 200), 1), 500);
    return this.db.query<any>(
      `SELECT e.*, r.name AS ruleName FROM sod_events e LEFT JOIN sod_rules r ON r.code = e.rule_code
       WHERE ${where.join(' AND ')} ORDER BY e.created_at DESC, e.rowid DESC LIMIT ${limit}`, params)
      .map((e) => ({
        id: e.id, ruleCode: e.rule_code, ruleName: e.ruleName ?? null, recordType: e.record_type, recordId: e.record_id,
        duty: e.duty, actorId: e.actor_id, actorName: e.actor_name ?? null, magnitude: e.magnitude === null ? null : Number(e.magnitude),
        outcome: e.outcome, reason: e.reason ?? null, createdAt: e.created_at, reviewedBy: e.reviewed_by ?? null,
        reviewedAt: e.reviewed_at ?? null, reviewNote: e.review_note ?? null,
      }));
  }

  /** Auditor sign-off on an exception. A user cannot review their own exception (SoD applies to the reviewer too). */
  public reviewEvent(id: string, note: string): SodEvent {
    const actor = this.auditActor();
    if (!note?.trim()) throw new Error('ملاحظة المراجعة مطلوبة.');
    const ev = this.db.query<any>(`SELECT * FROM sod_events WHERE id = ?`, [id])[0];
    if (!ev) throw new Error('الحدث غير موجود.');
    if (ev.reviewed_at) throw new Error('تمت مراجعة هذا الحدث بالفعل.');
    if (ev.actor_id === actor.id) throw new Error('لا يمكنك مراجعة استثناء نفّذته بنفسك.');
    this.db.run(`UPDATE sod_events SET reviewed_by = ?, reviewed_at = ?, review_note = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), note.trim(), id]);
    return this.getEvents({ limit: 500 }).find((e) => e.id === id)!;
  }

  /** Users who currently hold both sides of a conflicting permission pair. */
  public scanUserConflicts(): UserConflictRow[] {
    this.auditActor();
    const users = this.db.query<any>(`SELECT id, username, full_name, role FROM users WHERE is_active = 1 ORDER BY username`);
    const rows: UserConflictRow[] = [];
    for (const u of users) {
      const user = { id: u.id, username: u.username, fullName: u.full_name, role: u.role, isActive: true, createdAt: '', updatedAt: '' } as User;
      PermissionService.invalidate(user);
      const hit = CONFLICTING_PERMISSIONS.filter((c) => this.can(user, c.a) && this.can(user, c.b)).map((c) => ({ code: c.code, name: c.name }));
      if (hit.length) {
        rows.push({
          userId: u.id, username: u.username, fullName: u.full_name ?? null, role: u.role,
          ownerRole: u.role === 'ADMIN' || u.role === 'SUPER_ADMIN', conflicts: hit,
        });
      }
    }
    return rows;
  }
}
