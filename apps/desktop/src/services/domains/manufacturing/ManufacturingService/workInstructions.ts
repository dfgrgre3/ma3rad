import { v4 as uuidv4 } from 'uuid';
import { ManufacturingContext } from './context';
import { AuthService } from '../../auth/AuthService';

/**
 * MES-12 — versioned work instructions with effective dates, read
 * acknowledgement and an optional training-confirmation requirement.
 *
 * Lifecycle of a version: DRAFT -> PUBLISHED -> SUPERSEDED (when a newer one
 * is published) or WITHDRAWN. Only one version per instruction is PUBLISHED.
 * Published content is immutable: changes go through a new version.
 */

export type InstructionVersionStatus = 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED' | 'WITHDRAWN';

export interface InstructionVersion {
  id: string;
  instructionId: string;
  version: number;
  content: string;
  safetyNotes: string | null;
  changeNote: string | null;
  status: InstructionVersionStatus;
  effectiveFrom: string | null;
  publishedAt: string | null;
  ackCount: number;
}

export interface WorkInstruction {
  id: string;
  code: string;
  title: string;
  productId: string | null;
  productName: string | null;
  workCenterId: string | null;
  workCenterName: string | null;
  operationName: string | null;
  language: string;
  requiresTraining: boolean;
  trainingRef: string | null;
  status: 'ACTIVE' | 'WITHDRAWN';
  versions: InstructionVersion[];
  /** Currently PUBLISHED version (if any). */
  current: InstructionVersion | null;
  /** Whether the signed-in user has acknowledged `current`. */
  acknowledgedByMe: boolean;
}

export interface CreateInstructionInput {
  title: string;
  content: string;
  productId?: string;
  workCenterId?: string;
  operationName?: string;
  language?: string;
  requiresTraining?: boolean;
  trainingRef?: string;
  safetyNotes?: string;
}

export class WorkInstructionService {
  private ctx: ManufacturingContext;

  constructor(ctx: ManufacturingContext = new ManufacturingContext()) {
    this.ctx = ctx;
  }

  private viewActor() {
    return this.ctx.requireAny(['manufacturing.view', 'manufacturing.orders.view', 'manufacturing.orders.execute', 'manufacturing.manage']);
  }

  private manageActor() {
    const actor = this.ctx.requireAny(['manufacturing.manage']);
    this.ctx.guardWrites();
    return actor;
  }

  private scopedInstruction(id: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `SELECT i.* FROM work_instructions i WHERE i.id = ? AND ${scope.clause}`,
      [id, ...scope.params],
    )[0];
    if (!row) throw new Error('التعليمات غير موجودة أو خارج نطاق الفرع.');
    return row;
  }

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private load(rows: any[], userId: string): WorkInstruction[] {
    if (rows.length === 0) return [];
    const ids = rows.map((r) => r.id);
    const ph = ids.map(() => '?').join(',');
    const versions = this.ctx.db.query<any>(
      `SELECT v.*, (SELECT COUNT(*) FROM work_instruction_acks a WHERE a.version_id = v.id) AS ackCount
       FROM work_instruction_versions v WHERE v.instruction_id IN (${ph}) ORDER BY v.version DESC`, ids);
    const mine = new Set(this.ctx.db.query<any>(
      `SELECT version_id FROM work_instruction_acks WHERE user_id = ?`, [userId]).map((r) => r.version_id));
    return rows.map((r) => {
      const vs: InstructionVersion[] = versions.filter((v) => v.instruction_id === r.id).map((v) => ({
        id: v.id, instructionId: v.instruction_id, version: v.version, content: v.content,
        safetyNotes: v.safety_notes ?? null, changeNote: v.change_note ?? null, status: v.status,
        effectiveFrom: v.effective_from ?? null, publishedAt: v.published_at ?? null,
        ackCount: Number(v.ackCount) || 0,
      }));
      const current = vs.find((v) => v.status === 'PUBLISHED') || null;
      return {
        id: r.id, code: r.code, title: r.title, productId: r.product_id ?? null,
        productName: r.productName ?? null, workCenterId: r.work_center_id ?? null,
        workCenterName: r.workCenterName ?? null, operationName: r.operation_name ?? null,
        language: r.language, requiresTraining: Number(r.requires_training) === 1,
        trainingRef: r.training_ref ?? null, status: r.status, versions: vs, current,
        acknowledgedByMe: !!current && mine.has(current.id),
      };
    });
  }

  private baseSelect(): string {
    return `SELECT i.*, p.name AS productName, w.name AS workCenterName
            FROM work_instructions i
            LEFT JOIN products p ON p.id = i.product_id
            LEFT JOIN work_centers w ON w.id = i.work_center_id`;
  }

  public getInstructions(filter: { productId?: string; workCenterId?: string; status?: 'ACTIVE' | 'WITHDRAWN' } = {}): WorkInstruction[] {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const where: string[] = [scope.clause];
    const params: any[] = [...scope.params];
    if (filter.status) { where.push('i.status = ?'); params.push(filter.status); }
    if (filter.productId) { where.push('i.product_id = ?'); params.push(filter.productId); }
    if (filter.workCenterId) { where.push('i.work_center_id = ?'); params.push(filter.workCenterId); }
    const rows = this.ctx.db.query<any>(
      `${this.baseSelect()} ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY i.created_at DESC`, params);
    return this.load(rows, actor.id);
  }

  public getInstruction(id: string): WorkInstruction | null {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    return this.load(
      this.ctx.db.query<any>(`${this.baseSelect()} WHERE i.id = ? AND ${scope.clause}`, [id, ...scope.params]),
      actor.id,
    )[0] || null;
  }

  /**
   * Instructions that apply right now to a product / work-center pair: an
   * instruction scoped to a product or work center applies only to it; an
   * unscoped one applies everywhere. Only PUBLISHED versions whose
   * effective date has been reached are returned.
   */
  public getApplicable(productId?: string | null, workCenterId?: string | null): WorkInstruction[] {
    const today = this.today();
    return this.getInstructions({ status: 'ACTIVE' }).filter((i) => {
      if (!i.current) return false;
      if (i.current.effectiveFrom && i.current.effectiveFrom > today) return false;
      if (i.productId && i.productId !== (productId || null)) return false;
      if (i.workCenterId && i.workCenterId !== (workCenterId || null)) return false;
      return true;
    });
  }

  public createInstruction(input: CreateInstructionInput): WorkInstruction {
    const actor = this.manageActor();
    if (!input.title?.trim()) throw new Error('عنوان التعليمات مطلوب.');
    if (!input.content?.trim()) throw new Error('نص التعليمات مطلوب.');
    const branchId = this.ctx.branchAccess.getCurrentBranchId(actor);
    if (!branchId) throw new Error('يجب اختيار فرع نشط قبل إنشاء تعليمات العمل.');
    let siteId = this.ctx.siteIdForBranch(branchId);
    if (input.workCenterId) {
      const workCenter = this.ctx.db.query<{ branchId: string | null; siteId: string | null }>(
        'SELECT branch_id AS branchId, site_id AS siteId FROM work_centers WHERE id = ?', [input.workCenterId],
      )[0];
      if (!workCenter) throw new Error('مركز العمل غير موجود.');
      if (!workCenter.branchId) throw new Error('مركز العمل غير مرتبط بفرع صالح.');
      this.ctx.branchAccess.requireBranchAccess(workCenter.branchId, actor);
      if (workCenter.branchId && workCenter.branchId !== branchId) throw new Error('مركز العمل لا يتبع الفرع النشط.');
      siteId = workCenter.siteId ?? siteId;
    }
    const companyId = this.ctx.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId],
    )[0]?.companyId ?? null;
    const count = Number(this.ctx.db.query<any>(
      `SELECT COUNT(*) AS n FROM work_instructions WHERE branch_id = ?`, [branchId],
    )[0]?.n) || 0;
    const id = `wi_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const code = `WI-${String(count + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    this.ctx.db.run(
      `INSERT INTO work_instructions
        (id, code, title, product_id, work_center_id, operation_name, language, requires_training,
         training_ref, status, branch_id, site_id, company_id, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?)`,
      [id, code, input.title.trim(), input.productId || null, input.workCenterId || null,
       input.operationName?.trim() || null, input.language?.trim() || 'ar',
       input.requiresTraining ? 1 : 0, input.trainingRef?.trim() || null, branchId, siteId, companyId, actor.id, now, now]);
    this.insertVersion(id, 1, input.content, input.safetyNotes, 'الإصدار الأول', actor.id);
    this.ctx.audit('WORK_INSTRUCTION_CREATED', id, { code });
    return this.getInstruction(id)!;
  }

  private insertVersion(instructionId: string, version: number, content: string, safety: string | undefined, note: string | undefined, userId: string): string {
    const vid = `wiv_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.ctx.db.run(
      `INSERT INTO work_instruction_versions
        (id, instruction_id, version, content, safety_notes, change_note, status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 'DRAFT', ?)`,
      [vid, instructionId, version, content.trim(), safety?.trim() || null, note?.trim() || null, userId]);
    return vid;
  }

  /** Create a new DRAFT version, or update the existing draft in place. */
  public saveDraft(instructionId: string, input: { content: string; safetyNotes?: string; changeNote?: string }): WorkInstruction {
    const actor = this.manageActor();
    if (!input.content?.trim()) throw new Error('نص التعليمات مطلوب.');
    const inst = this.scopedInstruction(instructionId, actor);
    if (inst.status === 'WITHDRAWN') throw new Error('التعليمات مسحوبة ولا يمكن تعديلها.');
    const draft = this.ctx.db.query<any>(
      `SELECT id FROM work_instruction_versions WHERE instruction_id = ? AND status = 'DRAFT'`, [instructionId])[0];
    if (draft) {
      this.ctx.db.run(
        `UPDATE work_instruction_versions SET content = ?, safety_notes = ?, change_note = ? WHERE id = ?`,
        [input.content.trim(), input.safetyNotes?.trim() || null, input.changeNote?.trim() || null, draft.id]);
    } else {
      const next = (Number(this.ctx.db.query<any>(
        `SELECT MAX(version) AS v FROM work_instruction_versions WHERE instruction_id = ?`, [instructionId])[0]?.v) || 0) + 1;
      this.insertVersion(instructionId, next, input.content, input.safetyNotes, input.changeNote, actor.id);
    }
    return this.getInstruction(instructionId)!;
  }

  public publishVersion(versionId: string, effectiveFrom?: string): WorkInstruction {
    const actor = this.manageActor();
    const v = this.ctx.db.query<any>(`SELECT * FROM work_instruction_versions WHERE id = ?`, [versionId])[0];
    if (!v) throw new Error('الإصدار غير موجود.');
    this.scopedInstruction(v.instruction_id, actor);
    if (v.status !== 'DRAFT') throw new Error('يمكن نشر المسودات فقط.');
    const inst = this.ctx.db.query<any>(`SELECT status FROM work_instructions WHERE id = ?`, [v.instruction_id])[0];
    if (inst?.status === 'WITHDRAWN') throw new Error('التعليمات مسحوبة.');
    const eff = effectiveFrom || this.today();
    this.ctx.db.run(
      `UPDATE work_instruction_versions SET status = 'SUPERSEDED' WHERE instruction_id = ? AND status = 'PUBLISHED'`,
      [v.instruction_id]);
    this.ctx.db.run(
      `UPDATE work_instruction_versions SET status = 'PUBLISHED', effective_from = ?, published_by = ?, published_at = ? WHERE id = ?`,
      [eff, actor.id, new Date().toISOString(), versionId]);
    this.ctx.audit('WORK_INSTRUCTION_PUBLISHED', v.instruction_id, { version: v.version, effectiveFrom: eff });
    return this.getInstruction(v.instruction_id)!;
  }

  public withdraw(instructionId: string, reason: string): WorkInstruction {
    const actor = this.manageActor();
    if (!reason?.trim()) throw new Error('سبب السحب مطلوب.');
    this.scopedInstruction(instructionId, actor);
    this.ctx.db.run(`UPDATE work_instructions SET status = 'WITHDRAWN', updated_at = datetime('now') WHERE id = ?`, [instructionId]);
    this.ctx.db.run(
      `UPDATE work_instruction_versions SET status = 'WITHDRAWN', change_note = COALESCE(change_note, '') || ?
       WHERE instruction_id = ? AND status IN ('PUBLISHED','DRAFT')`,
      [` | سحب: ${reason.trim()}`, instructionId]);
    this.ctx.audit('WORK_INSTRUCTION_WITHDRAWN', instructionId, { reason: reason.trim() });
    return this.getInstruction(instructionId)!;
  }

  /** Operator read-acknowledgement (and training confirmation when required). */
  public acknowledge(versionId: string, input: { trainingConfirmed?: boolean } = {}): WorkInstruction {
    const actor = this.viewActor();
    const v = this.ctx.db.query<any>(
      `SELECT v.*, i.requires_training FROM work_instruction_versions v
       JOIN work_instructions i ON i.id = v.instruction_id WHERE v.id = ?`, [versionId])[0];
    if (!v) throw new Error('الإصدار غير موجود.');
    this.scopedInstruction(v.instruction_id, actor);
    if (v.status !== 'PUBLISHED') throw new Error('لا يمكن الإقرار إلا بإصدار منشور ساري.');
    if (Number(v.requires_training) === 1 && !input.trainingConfirmed) {
      throw new Error('هذه التعليمات تتطلب تأكيد إتمام التدريب قبل الإقرار.');
    }
    const user = AuthService.requireAuth();
    this.ctx.db.run(
      `INSERT INTO work_instruction_acks (id, version_id, user_id, user_name, training_confirmed, acknowledged_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON CONFLICT(version_id, user_id) DO UPDATE SET
         training_confirmed = excluded.training_confirmed, acknowledged_at = excluded.acknowledged_at`,
      [`wia_${uuidv4().replace(/-/g, '').slice(0, 12)}`, versionId, actor.id, user.fullName || user.username,
       input.trainingConfirmed ? 1 : 0, new Date().toISOString()]);
    return this.getInstruction(v.instruction_id)!;
  }

  public getAcknowledgements(versionId: string): Array<{ userId: string; userName: string | null; trainingConfirmed: boolean; acknowledgedAt: string }> {
    const actor = this.viewActor();
    const instruction = this.ctx.db.query<{ instructionId: string }>(
      `SELECT instruction_id AS instructionId FROM work_instruction_versions WHERE id = ?`, [versionId],
    )[0];
    if (!instruction) throw new Error('الإصدار غير موجود.');
    this.scopedInstruction(instruction.instructionId, actor);
    return this.ctx.db.query<any>(
      `SELECT user_id, user_name, training_confirmed, acknowledged_at FROM work_instruction_acks
       WHERE version_id = ? ORDER BY acknowledged_at DESC`, [versionId])
      .map((r) => ({
        userId: r.user_id, userName: r.user_name ?? null,
        trainingConfirmed: Number(r.training_confirmed) === 1, acknowledgedAt: r.acknowledged_at,
      }));
  }
}
