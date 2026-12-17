import { v4 as uuidv4 } from 'uuid';
import { ManufacturingContext } from './context';
import { AuthService } from '../../auth/AuthService';

/**
 * MES-12 / MES-12+ — work-instruction master repository.
 *
 * One `WorkInstruction` is the stable repository entry (product, process,
 * machine, BOM/route scope). Its content lives in immutable numbered
 * `InstructionVersion` rows:
 *
 *   DRAFT -> (technical + quality approval) -> PUBLISHED -> SUPERSEDED
 *                                                    \-> WITHDRAWN
 *
 * A published version is never edited. Changes create a new draft, operators
 * acknowledge the exact version they read, and a new revision requests a
 * re-read from everyone who acknowledged the previous one.
 *
 * Each published version snapshots the BOM and routing revision it was
 * approved against. If a newer engineering revision becomes active, the
 * instruction is reported as stale and can no longer be acknowledged, shown
 * to an operator as valid, or exported for offline use.
 */

export type InstructionVersionStatus = 'DRAFT' | 'PUBLISHED' | 'SUPERSEDED' | 'WITHDRAWN';
export type InstructionApprovalStatus = 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';
export type InstructionType = 'PROCESS' | 'ASSEMBLY' | 'INSPECTION' | 'PACKAGING' | 'MAINTENANCE' | 'SAFETY';
export type InstructionOfflinePolicy = 'ALLOWED' | 'TEXT_ONLY' | 'BLOCKED';
export type InstructionStepType = 'WORK' | 'CHECK' | 'WARNING' | 'ABNORMAL';
export type InstructionMediaKind = 'IMAGE' | 'VIDEO' | 'DRAWING' | 'DOCUMENT';
export type InstructionResourceKind = 'TOOL' | 'GAUGE' | 'PPE';
export type InstructionApproverRole = 'TECHNICAL' | 'QUALITY';
export type InstructionApprovalDecision = 'APPROVED' | 'REJECTED';
export type InstructionApprovalRowStatus = 'PENDING' | 'APPROVED' | 'REJECTED';

export interface InstructionVersion {
  id: string;
  instructionId: string;
  version: number;
  content: string;
  contentEn: string | null;
  safetyNotes: string | null;
  safetyNotesEn: string | null;
  changeNote: string | null;
  status: InstructionVersionStatus;
  approvalStatus: InstructionApprovalStatus;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  reviewDueAt: string | null;
  publishedAt: string | null;
  supersededAt: string | null;
  bomId: string | null;
  bomVersion: string | null;
  routeId: string | null;
  routeVersion: string | null;
  technicalApprovedBy: string | null;
  technicalApprovedAt: string | null;
  qualityApprovedBy: string | null;
  qualityApprovedAt: string | null;
  rejectionReason: string | null;
  requireReack: boolean;
  sourceVersionId: string | null;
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
  machineId: string | null;
  machineName: string | null;
  bomId: string | null;
  bomName: string | null;
  routeId: string | null;
  routeName: string | null;
  operationName: string | null;
  operationSequence: number | null;
  instructionType: InstructionType;
  language: string;
  requiresTraining: boolean;
  trainingRef: string | null;
  ownerId: string | null;
  reviewIntervalDays: number | null;
  offlinePolicy: InstructionOfflinePolicy;
  tags: string | null;
  status: 'ACTIVE' | 'WITHDRAWN';
  versions: InstructionVersion[];
  /** Currently PUBLISHED version (if any). */
  current: InstructionVersion | null;
  /** Whether the signed-in user has acknowledged `current`. */
  acknowledgedByMe: boolean;
}

export interface InstructionStep {
  id: string;
  versionId: string;
  sequence: number;
  stepType: InstructionStepType;
  titleAr: string | null;
  titleEn: string | null;
  descriptionAr: string | null;
  descriptionEn: string | null;
  hazardAr: string | null;
  hazardEn: string | null;
  controlAr: string | null;
  controlEn: string | null;
  checkpoint: string | null;
  expectedResult: string | null;
  abnormalActionAr: string | null;
  abnormalActionEn: string | null;
  machineSettings: string | null;
  tools: string | null;
  ppe: string | null;
}

export interface InstructionMedia {
  id: string;
  versionId: string;
  stepSequence: number | null;
  mediaKind: InstructionMediaKind;
  mediaUrl: string;
  captionAr: string | null;
  captionEn: string | null;
  sortOrder: number;
}

export interface InstructionResource {
  id: string;
  versionId: string;
  stepSequence: number | null;
  resourceKind: InstructionResourceKind;
  name: string;
  specification: string | null;
  quantity: number;
  unit: string | null;
  isMandatory: boolean;
  notes: string | null;
}

export interface InstructionParameter {
  id: string;
  versionId: string;
  stepSequence: number | null;
  name: string;
  targetValue: number | null;
  minValue: number | null;
  maxValue: number | null;
  unit: string | null;
  isCritical: boolean;
  notes: string | null;
}

export interface InstructionApproval {
  id: string;
  versionId: string;
  approverRole: InstructionApproverRole;
  status: InstructionApprovalRowStatus;
  approverId: string | null;
  approverName: string | null;
  comment: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface InstructionReadRequest {
  id: string;
  versionId: string;
  userId: string;
  userName: string | null;
  requestedBy: string | null;
  requestedAt: string;
  acknowledgedAt: string | null;
}

export interface InstructionOfflineExport {
  id: string;
  versionId: string;
  userId: string;
  userName: string | null;
  deviceId: string | null;
  exportedAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
}

export interface WorkInstructionDetail extends WorkInstruction {
  steps: InstructionStep[];
  media: InstructionMedia[];
  resources: InstructionResource[];
  parameters: InstructionParameter[];
  approvals: InstructionApproval[];
  readRequests: InstructionReadRequest[];
  offlineExports: InstructionOfflineExport[];
}

export interface InstructionStepInput {
  sequence?: number;
  stepType?: InstructionStepType;
  titleAr?: string;
  titleEn?: string;
  descriptionAr?: string;
  descriptionEn?: string;
  hazardAr?: string;
  hazardEn?: string;
  controlAr?: string;
  controlEn?: string;
  checkpoint?: string;
  expectedResult?: string;
  abnormalActionAr?: string;
  abnormalActionEn?: string;
  machineSettings?: string;
  tools?: string;
  ppe?: string;
}

export interface InstructionMediaInput {
  stepSequence?: number | null;
  mediaKind?: InstructionMediaKind;
  mediaUrl: string;
  captionAr?: string;
  captionEn?: string;
  sortOrder?: number;
}

export interface InstructionResourceInput {
  stepSequence?: number | null;
  resourceKind?: InstructionResourceKind;
  name: string;
  specification?: string;
  quantity?: number;
  unit?: string;
  isMandatory?: boolean;
  notes?: string;
}

export interface InstructionParameterInput {
  stepSequence?: number | null;
  name: string;
  targetValue?: number | null;
  minValue?: number | null;
  maxValue?: number | null;
  unit?: string;
  isCritical?: boolean;
  notes?: string;
}

export interface CreateInstructionInput {
  /** Stable key for a submit attempt: retries return the same instruction instead of duplicating it. */
  idempotencyKey?: string;
  title: string;
  content: string;
  contentEn?: string;
  productId?: string;
  workCenterId?: string;
  machineId?: string;
  bomId?: string;
  routeId?: string;
  operationName?: string;
  operationSequence?: number;
  instructionType?: InstructionType;
  language?: string;
  requiresTraining?: boolean;
  trainingRef?: string;
  safetyNotes?: string;
  safetyNotesEn?: string;
  reviewIntervalDays?: number;
  offlinePolicy?: InstructionOfflinePolicy;
  tags?: string;
  effectiveTo?: string;
}

export interface UpdateInstructionInput {
  title?: string;
  productId?: string | null;
  workCenterId?: string | null;
  machineId?: string | null;
  bomId?: string | null;
  routeId?: string | null;
  operationName?: string | null;
  operationSequence?: number | null;
  instructionType?: InstructionType;
  language?: string;
  requiresTraining?: boolean;
  trainingRef?: string | null;
  ownerId?: string | null;
  reviewIntervalDays?: number | null;
  offlinePolicy?: InstructionOfflinePolicy;
  tags?: string | null;
}

export interface SaveDraftInput {
  content: string;
  contentEn?: string;
  safetyNotes?: string;
  safetyNotesEn?: string;
  changeNote?: string;
  effectiveTo?: string | null;
}

export interface InstructionValidity {
  valid: boolean;
  codes: string[];
  reasons: string[];
}

export interface OperatorInstructionView {
  instruction: WorkInstruction;
  version: InstructionVersion;
  applicable: boolean;
  reasons: string[];
  specificity: number;
}

export interface OfflineInstructionPackage {
  versionId: string;
  instructionCode: string;
  title: string;
  language: string;
  version: number;
  effectiveFrom: string | null;
  effectiveTo: string | null;
  content: string;
  contentEn: string | null;
  safetyNotes: string | null;
  safetyNotesEn: string | null;
  bomId: string | null;
  bomVersion: string | null;
  routeId: string | null;
  routeVersion: string | null;
  exportedAt: string;
  expiresAt: string;
  policy: InstructionOfflinePolicy;
  mediaIncluded: boolean;
  steps: InstructionStep[];
  media: InstructionMedia[];
  resources: InstructionResource[];
  parameters: InstructionParameter[];
}

interface VersionRow {
  id: string;
  instruction_id: string;
  version: number;
  content: string;
  content_en: string | null;
  safety_notes: string | null;
  safety_notes_en: string | null;
  change_note: string | null;
  status: InstructionVersionStatus;
  approval_status: InstructionApprovalStatus;
  effective_from: string | null;
  effective_to: string | null;
  review_due_at: string | null;
  published_at: string | null;
  superseded_at: string | null;
  bom_id: string | null;
  bom_version: string | null;
  route_id: string | null;
  route_version: string | null;
  technical_approved_by: string | null;
  technical_approved_at: string | null;
  quality_approved_by: string | null;
  quality_approved_at: string | null;
  rejection_reason: string | null;
  require_reack: number;
  source_version_id: string | null;
  ackCount?: number;
  [key: string]: unknown;
}

const OFFLINE_VALID_DAYS = 7;
const STEP_TYPES: InstructionStepType[] = ['WORK', 'CHECK', 'WARNING', 'ABNORMAL'];
const MEDIA_KINDS: InstructionMediaKind[] = ['IMAGE', 'VIDEO', 'DRAWING', 'DOCUMENT'];
const RESOURCE_KINDS: InstructionResourceKind[] = ['TOOL', 'GAUGE', 'PPE'];
const APPROVER_ROLES: InstructionApproverRole[] = ['TECHNICAL', 'QUALITY'];
const INSTRUCTION_TYPES: InstructionType[] = ['PROCESS', 'ASSEMBLY', 'INSPECTION', 'PACKAGING', 'MAINTENANCE', 'SAFETY'];
const OFFLINE_POLICIES: InstructionOfflinePolicy[] = ['ALLOWED', 'TEXT_ONLY', 'BLOCKED'];

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;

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

  private today(): string {
    return new Date().toISOString().slice(0, 10);
  }

  private addDays(date: string, days: number): string {
    const d = new Date(`${date}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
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

  // ── Loading ────────────────────────────────────────────────────────────────

  private toVersion(v: VersionRow): InstructionVersion {
    return {
      id: v.id,
      instructionId: v.instruction_id,
      version: Number(v.version),
      content: v.content,
      contentEn: v.content_en ?? null,
      safetyNotes: v.safety_notes ?? null,
      safetyNotesEn: v.safety_notes_en ?? null,
      changeNote: v.change_note ?? null,
      status: v.status,
      approvalStatus: (v.approval_status ?? 'DRAFT') as InstructionApprovalStatus,
      effectiveFrom: v.effective_from ?? null,
      effectiveTo: v.effective_to ?? null,
      reviewDueAt: v.review_due_at ?? null,
      publishedAt: v.published_at ?? null,
      supersededAt: v.superseded_at ?? null,
      bomId: v.bom_id ?? null,
      bomVersion: v.bom_version ?? null,
      routeId: v.route_id ?? null,
      routeVersion: v.route_version ?? null,
      technicalApprovedBy: v.technical_approved_by ?? null,
      technicalApprovedAt: v.technical_approved_at ?? null,
      qualityApprovedBy: v.quality_approved_by ?? null,
      qualityApprovedAt: v.quality_approved_at ?? null,
      rejectionReason: v.rejection_reason ?? null,
      requireReack: Number(v.require_reack ?? 1) === 1,
      sourceVersionId: v.source_version_id ?? null,
      ackCount: Number(v.ackCount) || 0,
    };
  }

  private loadVersions(instructionIds: string[]): VersionRow[] {
    if (instructionIds.length === 0) return [];
    const ph = instructionIds.map(() => '?').join(',');
    return this.ctx.db.query<VersionRow>(
      `SELECT v.*, (SELECT COUNT(*) FROM work_instruction_acks a WHERE a.version_id = v.id) AS ackCount
       FROM work_instruction_versions v WHERE v.instruction_id IN (${ph}) ORDER BY v.version DESC`,
      instructionIds,
    );
  }

  private load(rows: any[], userId: string): WorkInstruction[] {
    if (rows.length === 0) return [];
    const versions = this.loadVersions(rows.map((r) => r.id));
    const mine = new Set(this.ctx.db.query<any>(
      'SELECT version_id FROM work_instruction_acks WHERE user_id = ?', [userId]).map((r) => r.version_id));
    return rows.map((r) => {
      const vs = versions.filter((v) => v.instruction_id === r.id).map((v) => this.toVersion(v));
      const current = vs.find((v) => v.status === 'PUBLISHED') || null;
      return {
        id: r.id, code: r.code, title: r.title, productId: r.product_id ?? null,
        productName: r.productName ?? null, workCenterId: r.work_center_id ?? null,
        workCenterName: r.workCenterName ?? null, machineId: r.machine_id ?? null,
        machineName: r.machineName ?? null, bomId: r.bom_id ?? null, bomName: r.bomName ?? null,
        routeId: r.route_id ?? null, routeName: r.routeName ?? null,
        operationName: r.operation_name ?? null,
        operationSequence: r.operation_sequence == null ? null : Number(r.operation_sequence),
        instructionType: (r.instruction_type ?? 'PROCESS') as InstructionType,
        language: r.language, requiresTraining: Number(r.requires_training) === 1,
        trainingRef: r.training_ref ?? null, ownerId: r.owner_id ?? null,
        reviewIntervalDays: r.review_interval_days == null ? null : Number(r.review_interval_days),
        offlinePolicy: (r.offline_policy ?? 'ALLOWED') as InstructionOfflinePolicy,
        tags: r.tags ?? null, status: r.status, versions: vs, current,
        acknowledgedByMe: !!current && mine.has(current.id),
      };
    });
  }

  private baseSelect(): string {
    return `SELECT i.*, p.name AS productName, w.name AS workCenterName, m.name AS machineName,
                   b.name AS bomName, r.name AS routeName
            FROM work_instructions i
            LEFT JOIN products p ON p.id = i.product_id
            LEFT JOIN work_centers w ON w.id = i.work_center_id
            LEFT JOIN work_centers m ON m.id = i.machine_id
            LEFT JOIN bills_of_materials b ON b.id = i.bom_id
            LEFT JOIN manufacturing_routes r ON r.id = i.route_id`;
  }

  // ── Repository reads ───────────────────────────────────────────────────────

  public getInstructions(filter: {
    productId?: string;
    workCenterId?: string;
    machineId?: string;
    bomId?: string;
    routeId?: string;
    language?: string;
    instructionType?: InstructionType;
    status?: 'ACTIVE' | 'WITHDRAWN';
    search?: string;
  } = {}): WorkInstruction[] {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const where: string[] = [scope.clause];
    const params: any[] = [...scope.params];
    if (filter.status) { where.push('i.status = ?'); params.push(filter.status); }
    if (filter.productId) { where.push('i.product_id = ?'); params.push(filter.productId); }
    if (filter.workCenterId) { where.push('i.work_center_id = ?'); params.push(filter.workCenterId); }
    if (filter.machineId) { where.push('i.machine_id = ?'); params.push(filter.machineId); }
    if (filter.bomId) { where.push('i.bom_id = ?'); params.push(filter.bomId); }
    if (filter.routeId) { where.push('i.route_id = ?'); params.push(filter.routeId); }
    if (filter.language) { where.push('i.language = ?'); params.push(filter.language); }
    if (filter.instructionType) { where.push('i.instruction_type = ?'); params.push(filter.instructionType); }
    if (filter.search?.trim()) {
      const q = `%${filter.search.trim()}%`;
      where.push('(i.code LIKE ? OR i.title LIKE ? OR i.operation_name LIKE ?)');
      params.push(q, q, q);
    }
    const rows = this.ctx.db.query<any>(
      `${this.baseSelect()} WHERE ${where.join(' AND ')} ORDER BY i.created_at DESC`, params);
    return this.load(rows, actor.id);
  }

  public getInstruction(id: string): WorkInstructionDetail | null {
    const actor = this.viewActor();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const row = this.ctx.db.query<any>(
      `${this.baseSelect()} WHERE i.id = ? AND ${scope.clause}`, [id, ...scope.params])[0];
    if (!row) return null;
    return this.loadDetail([row], actor.id)[0];
  }

  private loadDetail(rows: any[], userId: string): WorkInstructionDetail[] {
    const base = this.load(rows, userId);
    if (base.length === 0) return [];
    const versionIds = base.flatMap((b) => b.versions.map((v) => v.id));
    if (versionIds.length === 0) {
      return base.map((b) => ({ ...b, steps: [], media: [], resources: [], parameters: [], approvals: [], readRequests: [], offlineExports: [] }));
    }
    const ph = versionIds.map(() => '?').join(',');
    const steps = this.ctx.db.query<any>(`SELECT * FROM work_instruction_steps WHERE version_id IN (${ph}) ORDER BY sequence`, versionIds).map((r) => this.toStep(r));
    const media = this.ctx.db.query<any>(`SELECT * FROM work_instruction_media WHERE version_id IN (${ph}) ORDER BY sort_order, created_at`, versionIds).map((r) => this.toMedia(r));
    const resources = this.ctx.db.query<any>(`SELECT * FROM work_instruction_resources WHERE version_id IN (${ph}) ORDER BY resource_kind, name`, versionIds).map((r) => this.toResource(r));
    const parameters = this.ctx.db.query<any>(`SELECT * FROM work_instruction_parameters WHERE version_id IN (${ph}) ORDER BY name`, versionIds).map((r) => this.toParameter(r));
    const approvals = this.ctx.db.query<any>(`SELECT * FROM work_instruction_approvals WHERE version_id IN (${ph}) ORDER BY approver_role`, versionIds).map((r) => this.toApproval(r));
    const readRequests = this.ctx.db.query<any>(`SELECT * FROM work_instruction_read_requests WHERE version_id IN (${ph}) ORDER BY requested_at DESC`, versionIds).map((r) => this.toReadRequest(r));
    const offlineExports = this.ctx.db.query<any>(`SELECT * FROM work_instruction_offline_exports WHERE version_id IN (${ph}) ORDER BY exported_at DESC`, versionIds).map((r) => this.toOfflineExport(r));
    return base.map((b) => {
      const ids = new Set(b.versions.map((v) => v.id));
      return {
        ...b,
        steps: steps.filter((s) => ids.has(s.versionId)),
        media: media.filter((s) => ids.has(s.versionId)),
        resources: resources.filter((s) => ids.has(s.versionId)),
        parameters: parameters.filter((s) => ids.has(s.versionId)),
        approvals: approvals.filter((s) => ids.has(s.versionId)),
        readRequests: readRequests.filter((s) => ids.has(s.versionId)),
        offlineExports: offlineExports.filter((s) => ids.has(s.versionId)),
      };
    });
  }

  private toStep(r: any): InstructionStep {
    return {
      id: r.id, versionId: r.version_id, sequence: Number(r.sequence), stepType: r.step_type,
      titleAr: r.title_ar ?? null, titleEn: r.title_en ?? null,
      descriptionAr: r.description_ar ?? null, descriptionEn: r.description_en ?? null,
      hazardAr: r.hazard_ar ?? null, hazardEn: r.hazard_en ?? null,
      controlAr: r.control_ar ?? null, controlEn: r.control_en ?? null,
      checkpoint: r.checkpoint ?? null, expectedResult: r.expected_result ?? null,
      abnormalActionAr: r.abnormal_action_ar ?? null, abnormalActionEn: r.abnormal_action_en ?? null,
      machineSettings: r.machine_settings ?? null, tools: r.tools ?? null, ppe: r.ppe ?? null,
    };
  }

  private toMedia(r: any): InstructionMedia {
    return {
      id: r.id, versionId: r.version_id,
      stepSequence: r.step_sequence == null ? null : Number(r.step_sequence),
      mediaKind: r.media_kind, mediaUrl: r.media_url,
      captionAr: r.caption_ar ?? null, captionEn: r.caption_en ?? null,
      sortOrder: Number(r.sort_order) || 0,
    };
  }

  private toResource(r: any): InstructionResource {
    return {
      id: r.id, versionId: r.version_id,
      stepSequence: r.step_sequence == null ? null : Number(r.step_sequence),
      resourceKind: r.resource_kind, name: r.name, specification: r.specification ?? null,
      quantity: Number(r.quantity) || 1, unit: r.unit ?? null,
      isMandatory: Number(r.is_mandatory) === 1, notes: r.notes ?? null,
    };
  }

  private toParameter(r: any): InstructionParameter {
    return {
      id: r.id, versionId: r.version_id,
      stepSequence: r.step_sequence == null ? null : Number(r.step_sequence),
      name: r.name, targetValue: r.target_value == null ? null : Number(r.target_value),
      minValue: r.min_value == null ? null : Number(r.min_value),
      maxValue: r.max_value == null ? null : Number(r.max_value),
      unit: r.unit ?? null, isCritical: Number(r.is_critical) === 1, notes: r.notes ?? null,
    };
  }

  private toApproval(r: any): InstructionApproval {
    return {
      id: r.id, versionId: r.version_id, approverRole: r.approver_role, status: r.status,
      approverId: r.approver_id ?? null, approverName: r.approver_name ?? null,
      comment: r.comment ?? null, decidedAt: r.decided_at ?? null, createdAt: r.created_at,
    };
  }

  private toReadRequest(r: any): InstructionReadRequest {
    return {
      id: r.id, versionId: r.version_id, userId: r.user_id, userName: r.user_name ?? null,
      requestedBy: r.requested_by ?? null, requestedAt: r.requested_at,
      acknowledgedAt: r.acknowledged_at ?? null,
    };
  }

  private toOfflineExport(r: any): InstructionOfflineExport {
    return {
      id: r.id, versionId: r.version_id, userId: r.user_id, userName: r.user_name ?? null,
      deviceId: r.device_id ?? null, exportedAt: r.exported_at,
      expiresAt: r.expires_at ?? null, revokedAt: r.revoked_at ?? null,
    };
  }

  // ── Engineering binding & validity ────────────────────────────────────────

  private resolveBinding(input: { productId?: string | null; bomId?: string | null; routeId?: string | null }) {
    let bom: any = null;
    let route: any = null;
    if (input.bomId) {
      bom = this.ctx.db.query<any>(
        'SELECT id, product_id AS productId, name, version, status FROM bills_of_materials WHERE id = ?', [input.bomId])[0];
      if (!bom) throw new Error('قائمة المواد (BOM) المحددة غير موجودة.');
      if (input.productId && bom.productId !== input.productId) {
        throw new Error('قائمة المواد لا تخص المنتج المحدد في التعليمة.');
      }
    }
    if (input.routeId) {
      route = this.ctx.db.query<any>(
        'SELECT id, family_id AS familyId, code, name, version, status FROM manufacturing_routes WHERE id = ?', [input.routeId])[0];
      if (!route) throw new Error('مسار التصنيع (Routing) المحدد غير موجود.');
      if (route.status === 'ARCHIVED') throw new Error('مسار التصنيع المؤرشف لا يمكن ربطه بتعليمة تشغيل.');
    }
    if (bom && route) {
      const assigned = this.ctx.db.query<any>(
        'SELECT route_id AS routeId FROM manufacturing_bom_routes WHERE bom_id = ?', [bom.id])[0];
      if (assigned?.routeId && assigned.routeId !== route.id) {
        throw new Error('المسار المحدد لا يطابق المسار المرتبط بقائمة المواد.');
      }
    }
    return { bom, route };
  }

  private evaluateVersion(inst: any, version: InstructionVersion): InstructionValidity {
    const codes: string[] = [];
    const reasons: string[] = [];
    const add = (code: string, reason: string) => { codes.push(code); reasons.push(reason); };
    if (inst.status === 'WITHDRAWN') add('WITHDRAWN', 'التعليمات مسحوبة.');
    if (version.status !== 'PUBLISHED') add('NOT_PUBLISHED', 'الإصدار غير منشور/غير ساري.');
    const today = this.today();
    if (version.effectiveFrom && version.effectiveFrom > today) add('NOT_YET_EFFECTIVE', `الإصدار يسري من ${version.effectiveFrom}.`);
    if (version.effectiveTo && today > version.effectiveTo) add('EXPIRED', `انتهى سريان الإصدار في ${version.effectiveTo}.`);
    if (version.bomId) {
      const bom = this.ctx.db.query<any>(
        'SELECT version, status FROM bills_of_materials WHERE id = ?', [version.bomId])[0];
      if (!bom) add('BOM_MISSING', 'قائمة المواد المرتبطة لم تعد موجودة.');
      else if (bom.status !== 'ACTIVE') add('BOM_NOT_ACTIVE', 'قائمة المواد المرتبطة لم تعد فعّالة.');
      else if (version.bomVersion && String(bom.version) !== String(version.bomVersion)) {
        add('BOM_REVISION', `إصدار BOM تغيّر من ${version.bomVersion} إلى ${bom.version}.`);
      }
    }
    if (version.routeId) {
      const route = this.ctx.db.query<any>(
        'SELECT family_id AS familyId, version, status FROM manufacturing_routes WHERE id = ?', [version.routeId])[0];
      if (!route) add('ROUTE_MISSING', 'مسار التصنيع المرتبط لم يعد موجودًا.');
      else {
        const active = this.ctx.db.query<any>(
          `SELECT version FROM manufacturing_routes WHERE family_id = ? AND status = 'ACTIVE'
           ORDER BY updated_at DESC LIMIT 1`, [route.familyId])[0];
        if (route.status === 'ARCHIVED') add('ROUTE_ARCHIVED', 'مسار التصنيع المرتبط مؤرشف.');
        else if (!active) add('ROUTE_NOT_ACTIVE', 'لا يوجد إصدار فعّال لمسار التصنيع المرتبط.');
        else if (version.routeVersion && String(active.version) !== String(version.routeVersion)) {
          add('ROUTE_REVISION', `إصدار المسار تغيّر من ${version.routeVersion} إلى ${active.version}.`);
        }
      }
    }
    return { valid: codes.length === 0, codes, reasons };
  }

  /** Validity of the current published version of a repository entry. */
  public getValidity(instructionId: string): InstructionValidity {
    const actor = this.viewActor();
    const inst = this.scopedInstruction(instructionId, actor);
    const current = this.ctx.db.query<VersionRow>(
      `SELECT v.* FROM work_instruction_versions v WHERE v.instruction_id = ? AND v.status = 'PUBLISHED'`,
      [instructionId])[0];
    if (!current) return { valid: false, codes: ['NO_PUBLISHED'], reasons: ['لا يوجد إصدار ساري منشور.'] };
    return this.evaluateVersion(inst, this.toVersion(current));
  }

  public getApplicable(productId?: string | null, workCenterId?: string | null, machineId?: string | null): WorkInstruction[] {
    return this.getInstructions({ status: 'ACTIVE' }).filter((i) => {
      if (!i.current) return false;
      if (i.productId && i.productId !== (productId || null)) return false;
      if (i.workCenterId && i.workCenterId !== (workCenterId || null)) return false;
      if (i.machineId && i.machineId !== (machineId || null)) return false;
      return this.evaluateVersion(i, i.current).valid;
    });
  }

  /**
   * Operator screen: every published instruction that could apply to the
   * product/work-center/machine, with a clear reason when it is blocked
   * (expired, stale BOM/route revision...). Applicable ones come first and
   * the most specific scope wins.
   */
  public getOperatorView(context: {
    productId?: string | null; workCenterId?: string | null; machineId?: string | null;
    bomId?: string | null; routeId?: string | null;
  }): OperatorInstructionView[] {
    const views: OperatorInstructionView[] = [];
    for (const instruction of this.getInstructions({ status: 'ACTIVE' })) {
      const version = instruction.current;
      if (!version) continue;
      if (instruction.productId && instruction.productId !== (context.productId || null)) continue;
      if (instruction.workCenterId && instruction.workCenterId !== (context.workCenterId || null)) continue;
      if (instruction.machineId && instruction.machineId !== (context.machineId || null)) continue;
      const validity = this.evaluateVersion(instruction, version);
      const reasons = [...validity.reasons];
      if (context.bomId && version.bomId && version.bomId !== context.bomId) reasons.push('الأمر يستخدم إصدار BOM مختلفًا عن التعليمات.');
      if (context.routeId && version.routeId && version.routeId !== context.routeId) reasons.push('الأمر يستخدم إصدار مسار تصنيع مختلفًا عن التعليمات.');
      let specificity = 0;
      if (instruction.productId) specificity += 2;
      if (instruction.workCenterId) specificity += 2;
      if (instruction.machineId) specificity += 2;
      if (version.bomId) specificity += 1;
      if (version.routeId) specificity += 1;
      views.push({ instruction, version, applicable: reasons.length === 0, reasons, specificity });
    }
    return views.sort((a, b) =>
      Number(b.applicable) - Number(a.applicable) || b.specificity - a.specificity ||
      String(b.version.publishedAt ?? '').localeCompare(String(a.version.publishedAt ?? '')));
  }

  /** The single correct instruction for the operator context, or null. */
  public getCorrectInstruction(context: Parameters<WorkInstructionService['getOperatorView']>[0]): WorkInstruction | null {
    return this.getOperatorView(context).find((v) => v.applicable)?.instruction ?? null;
  }

  public getDueForReview(withinDays = 30): WorkInstruction[] {
    const limit = this.addDays(this.today(), Math.max(0, withinDays));
    return this.getInstructions({ status: 'ACTIVE' }).filter((i) =>
      !!i.current?.reviewDueAt && i.current.reviewDueAt <= limit);
  }

  // ── Create / update header ────────────────────────────────────────────────

  public createInstruction(input: CreateInstructionInput): WorkInstructionDetail {
    const actor = this.manageActor();
    const prior = this.ctx.idempotentPrior('WORK_INSTRUCTION_CREATE', input.idempotencyKey);
    if (prior) return this.getInstruction(prior)!;
    if (!input.title?.trim()) throw new Error('عنوان التعليمات مطلوب.');
    if (!input.content?.trim()) throw new Error('نص التعليمات مطلوب.');
    if (input.instructionType && !INSTRUCTION_TYPES.includes(input.instructionType)) throw new Error('نوع التعليمة غير صالح.');
    if (input.offlinePolicy && !OFFLINE_POLICIES.includes(input.offlinePolicy)) throw new Error('سياسة النسخ دون اتصال غير صالحة.');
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
      if (workCenter.branchId !== branchId) throw new Error('مركز العمل لا يتبع الفرع النشط.');
      siteId = workCenter.siteId ?? siteId;
    }
    this.resolveBinding({ productId: input.productId, bomId: input.bomId, routeId: input.routeId });
    const companyId = this.ctx.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId])[0]?.companyId ?? null;
    const count = Number(this.ctx.db.query<any>(
      'SELECT COUNT(*) AS n FROM work_instructions WHERE branch_id = ?', [branchId])[0]?.n) || 0;
    const id = newId('wi');
    const code = `WI-${String(count + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO work_instructions
          (id, code, title, product_id, work_center_id, machine_id, bom_id, route_id, operation_name,
           operation_sequence, instruction_type, language, requires_training, training_ref, review_interval_days,
           offline_policy, tags, status, branch_id, site_id, company_id, created_by, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?)`,
        [id, code, input.title.trim(), input.productId || null, input.workCenterId || null,
         input.machineId || null, input.bomId || null, input.routeId || null,
         input.operationName?.trim() || null, input.operationSequence ?? null,
         input.instructionType ?? 'PROCESS', input.language?.trim() || 'ar',
         input.requiresTraining ? 1 : 0, input.trainingRef?.trim() || null,
         input.reviewIntervalDays ?? null, input.offlinePolicy ?? 'ALLOWED', input.tags?.trim() || null,
         branchId, siteId, companyId, actor.id, now, now]);
      this.insertVersion(id, 1, {
        content: input.content, contentEn: input.contentEn,
        safetyNotes: input.safetyNotes, safetyNotesEn: input.safetyNotesEn,
        changeNote: 'الإصدار الأول', effectiveTo: input.effectiveTo,
      }, actor.id);
      this.ctx.rememberIdempotent('WORK_INSTRUCTION_CREATE', input.idempotencyKey, id);
    });
    this.ctx.audit('WORK_INSTRUCTION_CREATED', id, { code, bomId: input.bomId ?? null, routeId: input.routeId ?? null });
    return this.getInstruction(id)!;
  }

  public updateInstruction(instructionId: string, input: UpdateInstructionInput): WorkInstructionDetail {
    const actor = this.manageActor();
    const inst = this.scopedInstruction(instructionId, actor);
    if (inst.status === 'WITHDRAWN') throw new Error('التعليمات مسحوبة ولا يمكن تعديلها.');
    if (input.language && !['ar', 'en', 'bilingual'].includes(input.language)) throw new Error('اللغة يجب أن تكون ar أو en أو bilingual.');
    if (input.offlinePolicy && !OFFLINE_POLICIES.includes(input.offlinePolicy)) throw new Error('سياسة النسخ دون اتصال غير صالحة.');
    if (input.instructionType && !INSTRUCTION_TYPES.includes(input.instructionType)) throw new Error('نوع التعليمة غير صالح.');
    const productId = input.productId !== undefined ? input.productId : inst.product_id;
    const bomId = input.bomId !== undefined ? input.bomId : inst.bom_id;
    const routeId = input.routeId !== undefined ? input.routeId : inst.route_id;
    this.resolveBinding({ productId, bomId, routeId });

    const sets: string[] = [];
    const params: any[] = [];
    const push = (column: string, value: unknown) => { sets.push(`${column} = ?`); params.push(value); };
    if (input.title !== undefined) {
      if (!input.title.trim()) throw new Error('عنوان التعليمات مطلوب.');
      push('title', input.title.trim());
    }
    if (input.productId !== undefined) push('product_id', input.productId || null);
    if (input.workCenterId !== undefined) push('work_center_id', input.workCenterId || null);
    if (input.machineId !== undefined) push('machine_id', input.machineId || null);
    if (input.bomId !== undefined) push('bom_id', input.bomId || null);
    if (input.routeId !== undefined) push('route_id', input.routeId || null);
    if (input.operationName !== undefined) push('operation_name', input.operationName?.trim() || null);
    if (input.operationSequence !== undefined) push('operation_sequence', input.operationSequence ?? null);
    if (input.instructionType !== undefined) push('instruction_type', input.instructionType);
    if (input.language !== undefined) push('language', input.language);
    if (input.requiresTraining !== undefined) push('requires_training', input.requiresTraining ? 1 : 0);
    if (input.trainingRef !== undefined) push('training_ref', input.trainingRef?.trim() || null);
    if (input.ownerId !== undefined) push('owner_id', input.ownerId || null);
    if (input.reviewIntervalDays !== undefined) push('review_interval_days', input.reviewIntervalDays ?? null);
    if (input.offlinePolicy !== undefined) push('offline_policy', input.offlinePolicy);
    if (input.tags !== undefined) push('tags', input.tags?.trim() || null);
    if (sets.length) {
      params.push(new Date().toISOString(), instructionId);
      this.ctx.db.run(`UPDATE work_instructions SET ${sets.join(', ')}, updated_at = ? WHERE id = ?`, params);
    }
    this.ctx.audit('WORK_INSTRUCTION_UPDATED', instructionId, { fields: sets.map((s) => s.split(' ')[0]) });
    return this.getInstruction(instructionId)!;
  }

  // ── Versions / drafts ────────────────────────────────────────────────────

  private insertVersion(instructionId: string, version: number, input: {
    content: string; contentEn?: string; safetyNotes?: string; safetyNotesEn?: string;
    changeNote?: string; effectiveTo?: string | null; sourceVersionId?: string | null;
  }, userId: string): string {
    const vid = newId('wiv');
    this.ctx.db.run(
      `INSERT INTO work_instruction_versions
        (id, instruction_id, version, content, content_en, safety_notes, safety_notes_en, change_note,
         effective_to, source_version_id, status, approval_status, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', 'DRAFT', ?)`,
      [vid, instructionId, version, input.content.trim(), input.contentEn?.trim() || null,
       input.safetyNotes?.trim() || null, input.safetyNotesEn?.trim() || null,
       input.changeNote?.trim() || null, input.effectiveTo || null, input.sourceVersionId ?? null, userId]);
    return vid;
  }

  private currentPublishedRow(instructionId: string): VersionRow | undefined {
    return this.ctx.db.query<VersionRow>(
      `SELECT * FROM work_instruction_versions WHERE instruction_id = ? AND status = 'PUBLISHED'`, [instructionId])[0];
  }

  private draftRow(instructionId: string): VersionRow | undefined {
    return this.ctx.db.query<VersionRow>(
      `SELECT * FROM work_instruction_versions WHERE instruction_id = ? AND status = 'DRAFT'
       ORDER BY version DESC LIMIT 1`, [instructionId])[0];
  }

  /** Copy content, steps, media, resources and parameters from a published revision into a new draft. */
  private cloneDetails(sourceVersionId: string, targetVersionId: string): void {
    this.ctx.db.run(
      `UPDATE work_instruction_versions
       SET content_en = (SELECT content_en FROM work_instruction_versions WHERE id = ?),
           safety_notes_en = (SELECT safety_notes_en FROM work_instruction_versions WHERE id = ?)
       WHERE id = ?`, [sourceVersionId, sourceVersionId, targetVersionId]);
    const steps = this.ctx.db.query<any>('SELECT * FROM work_instruction_steps WHERE version_id = ? ORDER BY sequence', [sourceVersionId]);
    for (const s of steps) {
      this.ctx.db.run(
        `INSERT INTO work_instruction_steps
          (id, version_id, sequence, step_type, title_ar, title_en, description_ar, description_en,
           hazard_ar, hazard_en, control_ar, control_en, checkpoint, expected_result,
           abnormal_action_ar, abnormal_action_en, machine_settings, tools, ppe)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId('wis'), targetVersionId, s.sequence, s.step_type, s.title_ar, s.title_en, s.description_ar,
         s.description_en, s.hazard_ar, s.hazard_en, s.control_ar, s.control_en, s.checkpoint,
         s.expected_result, s.abnormal_action_ar, s.abnormal_action_en, s.machine_settings, s.tools, s.ppe]);
    }
    for (const m of this.ctx.db.query<any>('SELECT * FROM work_instruction_media WHERE version_id = ?', [sourceVersionId])) {
      this.ctx.db.run(
        `INSERT INTO work_instruction_media (id, version_id, step_sequence, media_kind, media_url, caption_ar, caption_en, sort_order)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId('wim'), targetVersionId, m.step_sequence, m.media_kind, m.media_url, m.caption_ar, m.caption_en, m.sort_order]);
    }
    for (const r of this.ctx.db.query<any>('SELECT * FROM work_instruction_resources WHERE version_id = ?', [sourceVersionId])) {
      this.ctx.db.run(
        `INSERT INTO work_instruction_resources
          (id, version_id, step_sequence, resource_kind, name, specification, quantity, unit, is_mandatory, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId('wir'), targetVersionId, r.step_sequence, r.resource_kind, r.name, r.specification, r.quantity, r.unit, r.is_mandatory, r.notes]);
    }
    for (const p of this.ctx.db.query<any>('SELECT * FROM work_instruction_parameters WHERE version_id = ?', [sourceVersionId])) {
      this.ctx.db.run(
        `INSERT INTO work_instruction_parameters
          (id, version_id, step_sequence, name, target_value, min_value, max_value, unit, is_critical, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [newId('wip'), targetVersionId, p.step_sequence, p.name, p.target_value, p.min_value, p.max_value, p.unit, p.is_critical, p.notes]);
    }
  }

  /** Create a new DRAFT version, or update the existing draft in place. */
  public saveDraft(instructionId: string, input: SaveDraftInput): WorkInstructionDetail {
    const actor = this.manageActor();
    if (!input.content?.trim()) throw new Error('نص التعليمات مطلوب.');
    const inst = this.scopedInstruction(instructionId, actor);
    if (inst.status === 'WITHDRAWN') throw new Error('التعليمات مسحوبة ولا يمكن تعديلها.');
    const existing = this.draftRow(instructionId);
    this.ctx.db.executeTransaction(() => {
      if (existing) {
        this.ctx.db.run(
          `UPDATE work_instruction_versions
           SET content = ?, content_en = ?, safety_notes = ?, safety_notes_en = ?, change_note = ?, effective_to = ?,
               approval_status = 'DRAFT', rejection_reason = NULL, technical_approved_by = NULL,
               technical_approved_at = NULL, quality_approved_by = NULL, quality_approved_at = NULL
           WHERE id = ?`,
          [input.content.trim(), input.contentEn?.trim() || null, input.safetyNotes?.trim() || null,
           input.safetyNotesEn?.trim() || null, input.changeNote?.trim() || null, input.effectiveTo || null, existing.id]);
        this.ctx.db.run('DELETE FROM work_instruction_approvals WHERE version_id = ?', [existing.id]);
      } else {
        const current = this.currentPublishedRow(instructionId);
        const next = (Number(this.ctx.db.query<any>(
          'SELECT MAX(version) AS v FROM work_instruction_versions WHERE instruction_id = ?', [instructionId])[0]?.v) || 0) + 1;
        const vid = this.insertVersion(instructionId, next, {
          ...input,
          changeNote: input.changeNote || `مراجعة الإصدار ${next}`,
          sourceVersionId: current?.id ?? null,
        }, actor.id);
        if (current) this.cloneDetails(current.id, vid);
      }
    });
    this.ctx.audit('WORK_INSTRUCTION_DRAFT_SAVED', instructionId, { changeNote: input.changeNote ?? null });
    return this.getInstruction(instructionId)!;
  }

  private requireDraftVersion(versionId: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const v = this.ctx.db.query<any>(
      `SELECT v.*, i.status AS instructionStatus, i.id AS instId,
              i.product_id AS productId, i.bom_id AS instBomId, i.route_id AS instRouteId
       FROM work_instruction_versions v JOIN work_instructions i ON i.id = v.instruction_id
       WHERE v.id = ? AND ${scope.clause}`, [versionId, ...scope.params])[0];
    if (!v) throw new Error('الإصدار غير موجود أو خارج نطاق الفرع.');
    if (v.instructionStatus === 'WITHDRAWN') throw new Error('التعليمات مسحوبة.');
    if (v.status !== 'DRAFT') throw new Error('يمكن تعديل المسودة فقط.');
    return v;
  }

  public replaceSteps(versionId: string, steps: InstructionStepInput[]): InstructionStep[] {
    const actor = this.manageActor();
    const v = this.requireDraftVersion(versionId, actor);
    steps.forEach((s, i) => {
      if (s.stepType && !STEP_TYPES.includes(s.stepType)) throw new Error(`نوع الخطوة ${i + 1} غير صالح.`);
      if (!s.titleAr?.trim() && !s.titleEn?.trim() && !s.descriptionAr?.trim() && !s.descriptionEn?.trim()) {
        throw new Error(`الخطوة ${i + 1} تحتاج عنوانًا أو وصفًا.`);
      }
    });
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_instruction_steps WHERE version_id = ?', [versionId]);
      steps.forEach((s, index) => {
        this.ctx.db.run(
          `INSERT INTO work_instruction_steps
            (id, version_id, sequence, step_type, title_ar, title_en, description_ar, description_en,
             hazard_ar, hazard_en, control_ar, control_en, checkpoint, expected_result,
             abnormal_action_ar, abnormal_action_en, machine_settings, tools, ppe)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('wis'), versionId, s.sequence ?? index + 1, s.stepType ?? 'WORK',
           s.titleAr?.trim() || null, s.titleEn?.trim() || null, s.descriptionAr?.trim() || null,
           s.descriptionEn?.trim() || null, s.hazardAr?.trim() || null, s.hazardEn?.trim() || null,
           s.controlAr?.trim() || null, s.controlEn?.trim() || null, s.checkpoint?.trim() || null,
           s.expectedResult?.trim() || null, s.abnormalActionAr?.trim() || null,
           s.abnormalActionEn?.trim() || null, s.machineSettings?.trim() || null,
           s.tools?.trim() || null, s.ppe?.trim() || null]);
      });
    });
    this.ctx.audit('WORK_INSTRUCTION_STEPS_SAVED', v.instId, { versionId, steps: steps.length });
    return this.ctx.db.query<any>('SELECT * FROM work_instruction_steps WHERE version_id = ? ORDER BY sequence', [versionId]).map((r) => this.toStep(r));
  }

  public replaceMedia(versionId: string, media: InstructionMediaInput[]): InstructionMedia[] {
    const actor = this.manageActor();
    const v = this.requireDraftVersion(versionId, actor);
    media.forEach((m) => {
      if (!m.mediaUrl?.trim()) throw new Error('رابط الوسائط مطلوب (صورة/فيديو/رسم).');
      if (m.mediaKind && !MEDIA_KINDS.includes(m.mediaKind)) throw new Error('نوع الوسائط غير صالح.');
    });
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_instruction_media WHERE version_id = ?', [versionId]);
      media.forEach((m, index) => {
        this.ctx.db.run(
          `INSERT INTO work_instruction_media (id, version_id, step_sequence, media_kind, media_url, caption_ar, caption_en, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('wim'), versionId, m.stepSequence ?? null, m.mediaKind ?? 'IMAGE', m.mediaUrl.trim(),
           m.captionAr?.trim() || null, m.captionEn?.trim() || null, m.sortOrder ?? index]);
      });
    });
    this.ctx.audit('WORK_INSTRUCTION_MEDIA_SAVED', v.instId, { versionId, media: media.length });
    return this.ctx.db.query<any>('SELECT * FROM work_instruction_media WHERE version_id = ? ORDER BY sort_order', [versionId]).map((r) => this.toMedia(r));
  }

  public replaceResources(versionId: string, resources: InstructionResourceInput[]): InstructionResource[] {
    const actor = this.manageActor();
    const v = this.requireDraftVersion(versionId, actor);
    resources.forEach((r) => {
      if (!r.name?.trim()) throw new Error('اسم المورد/الأداة مطلوب.');
      if (r.resourceKind && !RESOURCE_KINDS.includes(r.resourceKind)) throw new Error('نوع المورد غير صالح.');
      const qty = Number(r.quantity ?? 1);
      if (!Number.isFinite(qty) || qty <= 0) throw new Error(`كمية «${r.name}» يجب أن تكون أكبر من صفر.`);
    });
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_instruction_resources WHERE version_id = ?', [versionId]);
      resources.forEach((r) => {
        this.ctx.db.run(
          `INSERT INTO work_instruction_resources
            (id, version_id, step_sequence, resource_kind, name, specification, quantity, unit, is_mandatory, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('wir'), versionId, r.stepSequence ?? null, r.resourceKind ?? 'TOOL', r.name.trim(),
           r.specification?.trim() || null, Number(r.quantity ?? 1), r.unit?.trim() || null,
           r.isMandatory === false ? 0 : 1, r.notes?.trim() || null]);
      });
    });
    this.ctx.audit('WORK_INSTRUCTION_RESOURCES_SAVED', v.instId, { versionId, resources: resources.length });
    return this.ctx.db.query<any>('SELECT * FROM work_instruction_resources WHERE version_id = ? ORDER BY resource_kind, name', [versionId]).map((r) => this.toResource(r));
  }

  public replaceParameters(versionId: string, parameters: InstructionParameterInput[]): InstructionParameter[] {
    const actor = this.manageActor();
    const v = this.requireDraftVersion(versionId, actor);
    parameters.forEach((p) => {
      if (!p.name?.trim()) throw new Error('اسم معيار التشغيل مطلوب.');
      const min = p.minValue ?? null;
      const max = p.maxValue ?? null;
      const target = p.targetValue ?? null;
      if (min != null && max != null && min > max) throw new Error(`نطاق «${p.name}» غير صالح: الحد الأدنى أكبر من الأعلى.`);
      if (target != null && min != null && target < min) throw new Error(`القيمة المستهدفة لـ«${p.name}» أقل من الحد الأدنى.`);
      if (target != null && max != null && target > max) throw new Error(`القيمة المستهدفة لـ«${p.name}» أعلى من الحد الأقصى.`);
    });
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_instruction_parameters WHERE version_id = ?', [versionId]);
      parameters.forEach((p) => {
        this.ctx.db.run(
          `INSERT INTO work_instruction_parameters
            (id, version_id, step_sequence, name, target_value, min_value, max_value, unit, is_critical, notes)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [newId('wip'), versionId, p.stepSequence ?? null, p.name.trim(),
           p.targetValue ?? null, p.minValue ?? null, p.maxValue ?? null, p.unit?.trim() || null,
           p.isCritical ? 1 : 0, p.notes?.trim() || null]);
      });
    });
    this.ctx.audit('WORK_INSTRUCTION_PARAMETERS_SAVED', v.instId, { versionId, parameters: parameters.length });
    return this.ctx.db.query<any>('SELECT * FROM work_instruction_parameters WHERE version_id = ? ORDER BY name', [versionId]).map((r) => this.toParameter(r));
  }

  // ── Approval workflow ────────────────────────────────────────────────────

  public submitForApproval(versionId: string): WorkInstructionDetail {
    const actor = this.manageActor();
    const v = this.requireDraftVersion(versionId, actor);
    if (!v.content?.trim()) throw new Error('لا يمكن إرسال إصدار بلا نص للتعليمات.');
    this.resolveBinding({ productId: v.productId, bomId: v.instBomId, routeId: v.instRouteId });
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run('DELETE FROM work_instruction_approvals WHERE version_id = ?', [versionId]);
      for (const role of APPROVER_ROLES) {
        this.ctx.db.run(
          `INSERT INTO work_instruction_approvals (id, version_id, approver_role, status, created_at)
           VALUES (?, ?, ?, 'PENDING', ?)`,
          [newId('wiapp'), versionId, role, new Date().toISOString()]);
      }
      this.ctx.db.run(
        `UPDATE work_instruction_versions SET approval_status = 'PENDING_APPROVAL', rejection_reason = NULL WHERE id = ?`,
        [versionId]);
    });
    this.ctx.audit('WORK_INSTRUCTION_SUBMITTED', v.instId, { versionId, version: v.version });
    return this.getInstruction(v.instId)!;
  }

  public decideApproval(
    versionId: string, role: InstructionApproverRole, decision: InstructionApprovalDecision, comment?: string,
  ): WorkInstructionDetail {
    const actor = this.manageActor();
    if (!APPROVER_ROLES.includes(role)) throw new Error('دور المعتمد غير صالح.');
    const v = this.requireDraftVersion(versionId, actor);
    if (v.approval_status !== 'PENDING_APPROVAL') throw new Error('الإصدار ليس بانتظار الاعتماد.');
    const row = this.ctx.db.query<any>(
      'SELECT * FROM work_instruction_approvals WHERE version_id = ? AND approver_role = ?', [versionId, role])[0];
    if (!row) throw new Error('طلب الاعتماد لهذا الدور غير موجود.');
    if (row.status !== 'PENDING') throw new Error('تم البت في هذا الاعتماد مسبقًا.');
    if (!['APPROVED', 'REJECTED'].includes(decision)) throw new Error('قرار الاعتماد غير صالح.');
    if (decision === 'REJECTED' && !comment?.trim()) throw new Error('سبب الرفض مطلوب.');
    const other = this.ctx.db.query<any>(
      `SELECT approver_id AS approverId FROM work_instruction_approvals
       WHERE version_id = ? AND approver_role != ? AND status = 'APPROVED'`, [versionId, role])[0];
    if (other?.approverId && other.approverId === actor.id) {
      throw new Error('لا يمكن أن يعتمد نفس المستخدم الاعتماد الفني واعتماد الجودة.');
    }
    const now = new Date().toISOString();
    this.ctx.db.run(
      `UPDATE work_instruction_approvals SET status = ?, approver_id = ?, approver_name = ?, comment = ?, decided_at = ?
       WHERE id = ?`,
      [decision, actor.id, actor.fullName || actor.username, comment?.trim() || null, now, row.id]);

    if (decision === 'REJECTED') {
      this.ctx.db.run(
        `UPDATE work_instruction_versions SET approval_status = 'REJECTED', rejection_reason = ? WHERE id = ?`,
        [comment?.trim() || null, versionId]);
    } else {
      const column = role === 'TECHNICAL' ? 'technical' : 'quality';
      this.ctx.db.run(
        `UPDATE work_instruction_versions SET ${column}_approved_by = ?, ${column}_approved_at = ? WHERE id = ?`,
        [actor.id, now, versionId]);
      const pending = Number(this.ctx.db.query<any>(
        `SELECT COUNT(*) AS n FROM work_instruction_approvals WHERE version_id = ? AND status != 'APPROVED'`,
        [versionId])[0]?.n) || 0;
      if (pending === 0) {
        this.ctx.db.run(`UPDATE work_instruction_versions SET approval_status = 'APPROVED' WHERE id = ?`, [versionId]);
      }
    }
    this.ctx.audit('WORK_INSTRUCTION_APPROVAL_DECIDED', v.instId, { versionId, role, decision });
    return this.getInstruction(v.instId)!;
  }

  // ── Publish / withdraw ───────────────────────────────────────────────────

  public publishVersion(versionId: string, effectiveFrom?: string, effectiveTo?: string): WorkInstructionDetail {
    const actor = this.manageActor();
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const v = this.ctx.db.query<any>(
      `SELECT v.*, i.id AS instId, i.status AS instructionStatus, i.product_id AS productId,
              i.bom_id AS instBomId, i.route_id AS instRouteId, i.review_interval_days AS reviewIntervalDays,
              i.requires_training AS requiresTraining
       FROM work_instruction_versions v JOIN work_instructions i ON i.id = v.instruction_id
       WHERE v.id = ? AND ${scope.clause}`, [versionId, ...scope.params])[0];
    if (!v) throw new Error('الإصدار غير موجود أو خارج نطاق الفرع.');
    if (v.instructionStatus === 'WITHDRAWN') throw new Error('التعليمات مسحوبة.');
    if (v.status !== 'DRAFT') throw new Error('يمكن نشر المسودات فقط.');
    if (v.approval_status !== 'APPROVED') throw new Error('يجب اعتماد الإصدار من المسؤول الفني والجودة قبل النشر.');
    const approvals = this.ctx.db.query<any>(
      `SELECT approver_role AS role, status FROM work_instruction_approvals WHERE version_id = ?`, [versionId]);
    for (const role of APPROVER_ROLES) {
      if (!approvals.some((a) => a.role === role && a.status === 'APPROVED')) {
        throw new Error(`اعتماد ${role === 'TECHNICAL' ? 'المسؤول الفني' : 'الجودة'} مطلوب قبل النشر.`);
      }
    }
    if (!v.content?.trim()) throw new Error('نص التعليمات مطلوب.');
    const effFrom = effectiveFrom || this.today();
    const effTo = effectiveTo ?? v.effective_to ?? null;
    if (effTo && effTo < effFrom) throw new Error('تاريخ انتهاء السريان يجب أن يكون بعد تاريخ السريان.');

    // Snapshot the engineering revisions this instruction was approved against.
    const binding = this.resolveBinding({ productId: v.productId, bomId: v.instBomId, routeId: v.instRouteId });
    if (binding.bom && binding.bom.status !== 'ACTIVE') throw new Error('يجب أن تكون قائمة المواد فعّالة (ACTIVE) عند نشر التعليمات.');
    let routeVersion: string | null = null;
    if (binding.route) {
      const active = this.ctx.db.query<any>(
        `SELECT version FROM manufacturing_routes WHERE family_id = ? AND status = 'ACTIVE'
         ORDER BY updated_at DESC LIMIT 1`, [binding.route.familyId])[0];
      if (!active) throw new Error('لا يوجد إصدار فعّال لمسار التصنيع عند النشر.');
      if (binding.route.status !== 'ACTIVE' && String(binding.route.version) !== String(active.version)) {
        throw new Error('المسار المحدد ليس الإصدار الفعّال لمسار التصنيع.');
      }
      routeVersion = String(active.version);
    }

    const previous = this.currentPublishedRow(v.instruction_id);
    const reviewDue = v.reviewIntervalDays
      ? this.addDays(effFrom, Number(v.reviewIntervalDays)) : null;
    this.ctx.db.executeTransaction(() => {
      if (previous) {
        this.ctx.db.run(
          `UPDATE work_instruction_versions SET status = 'SUPERSEDED', superseded_at = ? WHERE id = ?`,
          [new Date().toISOString(), previous.id]);
        this.ctx.db.run(
          `UPDATE work_instruction_offline_exports SET revoked_at = ?
           WHERE version_id = ? AND revoked_at IS NULL`, [new Date().toISOString(), previous.id]);
      }
      this.ctx.db.run(
        `UPDATE work_instruction_versions
         SET status = 'PUBLISHED', effective_from = ?, effective_to = ?, review_due_at = ?,
             bom_id = ?, bom_version = ?, route_id = ?, route_version = ?,
             published_by = ?, published_at = ?
         WHERE id = ?`,
        [effFrom, effTo, reviewDue, binding.bom?.id ?? null, binding.bom ? String(binding.bom.version) : null,
         binding.route?.id ?? null, routeVersion, actor.id, new Date().toISOString(), versionId]);

      // Everyone who read the previous revision must re-read the new one.
      if (previous && Number(v.require_reack ?? 1) === 1) {
        const readers = this.ctx.db.query<any>(
          'SELECT user_id, user_name FROM work_instruction_acks WHERE version_id = ?', [previous.id]);
        for (const reader of readers) {
          this.ctx.db.run(
            `INSERT INTO work_instruction_read_requests
              (id, version_id, user_id, user_name, requested_by, requested_at)
             VALUES (?, ?, ?, ?, ?, ?)
             ON CONFLICT(version_id, user_id) DO UPDATE SET requested_at = excluded.requested_at, acknowledged_at = NULL`,
            [newId('wirr'), versionId, reader.user_id, reader.user_name, actor.id, new Date().toISOString()]);
        }
      }
    });
    this.ctx.audit('WORK_INSTRUCTION_PUBLISHED', v.instruction_id, {
      version: v.version, effectiveFrom: effFrom, effectiveTo: effTo,
      bomVersion: binding.bom?.version ?? null, routeVersion,
    });
    return this.getInstruction(v.instruction_id)!;
  }

  public withdraw(instructionId: string, reason: string): WorkInstructionDetail {
    const actor = this.manageActor();
    if (!reason?.trim()) throw new Error('سبب السحب مطلوب.');
    this.scopedInstruction(instructionId, actor);
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(`UPDATE work_instructions SET status = 'WITHDRAWN', updated_at = ? WHERE id = ?`, [now, instructionId]);
      this.ctx.db.run(
        `UPDATE work_instruction_versions SET status = 'WITHDRAWN', change_note = COALESCE(change_note, '') || ?
         WHERE instruction_id = ? AND status IN ('PUBLISHED','DRAFT')`,
        [` | سحب: ${reason.trim()}`, instructionId]);
      this.ctx.db.run(
        `UPDATE work_instruction_offline_exports SET revoked_at = ?
         WHERE revoked_at IS NULL AND version_id IN (SELECT id FROM work_instruction_versions WHERE instruction_id = ?)`,
        [now, instructionId]);
    });
    this.ctx.audit('WORK_INSTRUCTION_WITHDRAWN', instructionId, { reason: reason.trim() });
    return this.getInstruction(instructionId)!;
  }

  // ── Acknowledgement / re-read ───────────────────────────────────────────

  private acknowledgeContext(versionId: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    return this.ctx.db.query<any>(
      `SELECT v.*, i.id AS instId, i.status AS instructionStatus, i.requires_training AS requiresTraining,
              i.product_id AS productId, i.bom_id AS instBomId, i.route_id AS instRouteId
       FROM work_instruction_versions v JOIN work_instructions i ON i.id = v.instruction_id
       WHERE v.id = ? AND ${scope.clause}`, [versionId, ...scope.params])[0];
  }

  /** Operator read-acknowledgement (and training confirmation when required). */
  public acknowledge(versionId: string, input: { trainingConfirmed?: boolean } = {}): WorkInstructionDetail {
    const actor = this.viewActor();
    const v = this.acknowledgeContext(versionId, actor);
    if (!v) throw new Error('الإصدار غير موجود.');
    if (v.instructionStatus === 'WITHDRAWN') throw new Error('التعليمات مسحوبة.');
    if (v.status !== 'PUBLISHED') throw new Error('لا يمكن الإقرار إلا بإصدار منشور ساري.');
    const validity = this.evaluateVersion({ status: v.instructionStatus }, this.toVersion(v as VersionRow));
    if (!validity.valid) throw new Error(`لا يمكن استخدام هذا الإصدار: ${validity.reasons.join(' ')}`);
    if (Number(v.requiresTraining) === 1 && !input.trainingConfirmed) {
      throw new Error('هذه التعليمات تتطلب تأكيد إتمام التدريب قبل الإقرار.');
    }
    const user = AuthService.requireAuth();
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      this.ctx.db.run(
        `INSERT INTO work_instruction_acks (id, version_id, user_id, user_name, training_confirmed, acknowledged_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(version_id, user_id) DO UPDATE SET
           training_confirmed = excluded.training_confirmed, acknowledged_at = excluded.acknowledged_at`,
        [newId('wia'), versionId, actor.id, user.fullName || user.username,
         input.trainingConfirmed ? 1 : 0, now]);
      this.ctx.db.run(
        `UPDATE work_instruction_read_requests SET acknowledged_at = ? WHERE version_id = ? AND user_id = ?`,
        [now, versionId, actor.id]);
    });
    this.ctx.audit('WORK_INSTRUCTION_ACKNOWLEDGED', v.instId, { versionId, trainingConfirmed: !!input.trainingConfirmed });
    return this.getInstruction(v.instId)!;
  }

  public getAcknowledgements(versionId: string): Array<{ userId: string; userName: string | null; trainingConfirmed: boolean; acknowledgedAt: string }> {
    const actor = this.viewActor();
    const instruction = this.ctx.db.query<{ instructionId: string }>(
      'SELECT instruction_id AS instructionId FROM work_instruction_versions WHERE id = ?', [versionId])[0];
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

  /** Users who still owe a read of this version (requested re-read not done yet). */
  public getPendingReaders(versionId: string): InstructionReadRequest[] {
    const actor = this.viewActor();
    const instruction = this.ctx.db.query<{ instructionId: string }>(
      'SELECT instruction_id AS instructionId FROM work_instruction_versions WHERE id = ?', [versionId])[0];
    if (!instruction) throw new Error('الإصدار غير موجود.');
    this.scopedInstruction(instruction.instructionId, actor);
    return this.ctx.db.query<any>(
      'SELECT * FROM work_instruction_read_requests WHERE version_id = ? AND acknowledged_at IS NULL ORDER BY requested_at',
      [versionId]).map((r) => this.toReadRequest(r));
  }

  public getReadRequests(versionId: string): InstructionReadRequest[] {
    const actor = this.viewActor();
    const instruction = this.ctx.db.query<{ instructionId: string }>(
      'SELECT instruction_id AS instructionId FROM work_instruction_versions WHERE id = ?', [versionId])[0];
    if (!instruction) throw new Error('الإصدار غير موجود.');
    this.scopedInstruction(instruction.instructionId, actor);
    return this.ctx.db.query<any>(
      'SELECT * FROM work_instruction_read_requests WHERE version_id = ? ORDER BY requested_at DESC',
      [versionId]).map((r) => this.toReadRequest(r));
  }

  /** Manually request a re-read (e.g. after a hot fix note) from selected users or every reader. */
  public requestReacknowledgement(versionId: string, userIds?: string[]): InstructionReadRequest[] {
    const actor = this.manageActor();
    const v = this.acknowledgeContext(versionId, actor);
    if (!v) throw new Error('الإصدار غير موجود.');
    if (v.status !== 'PUBLISHED') throw new Error('طلب إعادة الاطلاع يكون على إصدار ساري.');
    const readers = userIds?.length
      ? this.ctx.db.query<any>(
        `SELECT id AS user_id, full_name AS user_name FROM users WHERE id IN (${userIds.map(() => '?').join(',')})`, userIds)
      : this.ctx.db.query<any>('SELECT user_id, user_name FROM work_instruction_acks WHERE version_id = ?', [versionId]);
    const now = new Date().toISOString();
    this.ctx.db.executeTransaction(() => {
      for (const reader of readers) {
        this.ctx.db.run(
          `INSERT INTO work_instruction_read_requests (id, version_id, user_id, user_name, requested_by, requested_at)
           VALUES (?, ?, ?, ?, ?, ?)
           ON CONFLICT(version_id, user_id) DO UPDATE SET requested_at = excluded.requested_at, acknowledged_at = NULL`,
          [newId('wirr'), versionId, reader.user_id, reader.user_name, actor.id, now]);
      }
    });
    this.ctx.audit('WORK_INSTRUCTION_REACK_REQUESTED', v.instId, { versionId, users: readers.length });
    return this.getReadRequests(versionId);
  }

  // ── Offline copies ──────────────────────────────────────────────────────

  /**
   * Builds the offline operator package for the current published version and
   * records the copy. `BLOCKED` refuses, `TEXT_ONLY` omits media, `ALLOWED`
   * keeps media links. Expired/stale versions are refused.
   */
  public getOfflinePackage(versionId: string, deviceId?: string): OfflineInstructionPackage {
    const actor = this.viewActor();
    const v = this.acknowledgeContext(versionId, actor);
    if (!v) throw new Error('الإصدار غير موجود.');
    if (v.instructionStatus === 'WITHDRAWN') throw new Error('التعليمات مسحوبة.');
    if (v.status !== 'PUBLISHED') throw new Error('لا يمكن نسخ إصدار غير ساري.');
    const inst = this.scopedInstruction(v.instId, actor);
    const policy = (inst.offline_policy ?? 'ALLOWED') as InstructionOfflinePolicy;
    if (policy === 'BLOCKED') throw new Error('سياسة التعليمات تمنع النسخ للاستخدام دون اتصال.');
    const validity = this.evaluateVersion({ status: v.instructionStatus }, this.toVersion(v as VersionRow));
    if (!validity.valid) throw new Error(`لا يمكن نسخ هذا الإصدار: ${validity.reasons.join(' ')}`);
    const current = this.ctx.db.query<any>(
      'SELECT id FROM work_instruction_versions WHERE instruction_id = ? AND status = ?', [v.instId, 'PUBLISHED'])[0];
    if (current?.id !== versionId) throw new Error('يمكن نسخ الإصدار الساري الحالي فقط.');
    const details = this.getInstruction(v.instId);
    if (!details) throw new Error('الإصدار غير موجود.');
    const versionIds = new Set([versionId]);
    const steps = details.steps.filter((s) => versionIds.has(s.versionId));
    const media = policy === 'TEXT_ONLY' ? [] : details.media.filter((m) => versionIds.has(m.versionId));
    const resources = details.resources.filter((r) => versionIds.has(r.versionId));
    const parameters = details.parameters.filter((p) => versionIds.has(p.versionId));
    const user = AuthService.requireAuth();
    const exportedAt = new Date().toISOString();
    const expiresAt = this.addDays(this.today(), OFFLINE_VALID_DAYS);
    this.ctx.db.run(
      `INSERT INTO work_instruction_offline_exports
        (id, version_id, user_id, user_name, device_id, exported_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [newId('wiox'), versionId, actor.id, user.fullName || user.username, deviceId?.trim() || null, exportedAt, expiresAt]);
    this.ctx.audit('WORK_INSTRUCTION_OFFLINE_EXPORTED', v.instId, { versionId, deviceId: deviceId ?? null, policy });
    return {
      versionId, instructionCode: details.code, title: details.title, language: details.language,
      version: details.current?.version ?? Number(v.version), effectiveFrom: v.effective_from ?? null,
      effectiveTo: v.effective_to ?? null, content: v.content, contentEn: v.content_en ?? null,
      safetyNotes: v.safety_notes ?? null, safetyNotesEn: v.safety_notes_en ?? null,
      bomId: v.bom_id ?? null, bomVersion: v.bom_version ?? null,
      routeId: v.route_id ?? null, routeVersion: v.route_version ?? null,
      exportedAt, expiresAt, policy, mediaIncluded: policy === 'ALLOWED',
      steps, media, resources, parameters,
    };
  }

  public getOfflineExports(instructionId: string): InstructionOfflineExport[] {
    const actor = this.viewActor();
    this.scopedInstruction(instructionId, actor);
    return this.ctx.db.query<any>(
      `SELECT e.* FROM work_instruction_offline_exports e
       JOIN work_instruction_versions v ON v.id = e.version_id
       WHERE v.instruction_id = ? ORDER BY e.exported_at DESC`, [instructionId]).map((r) => this.toOfflineExport(r));
  }

  public revokeOfflineExports(versionId: string): number {
    const actor = this.manageActor();
    const v = this.requireDraftVersionOrPublished(versionId, actor);
    const now = new Date().toISOString();
    const active = Number(this.ctx.db.query<any>(
      'SELECT COUNT(*) AS n FROM work_instruction_offline_exports WHERE version_id = ? AND revoked_at IS NULL',
      [versionId])[0]?.n) || 0;
    this.ctx.db.run(
      'UPDATE work_instruction_offline_exports SET revoked_at = ? WHERE version_id = ? AND revoked_at IS NULL',
      [now, versionId]);
    this.ctx.audit('WORK_INSTRUCTION_OFFLINE_REVOKED', v.instId, { versionId, revoked: active });
    return active;
  }

  private requireDraftVersionOrPublished(versionId: string, actor: ReturnType<ManufacturingContext['requireAny']>) {
    const scope = this.ctx.branchAccess.sqlScope('i.branch_id', undefined, actor);
    const v = this.ctx.db.query<any>(
      `SELECT v.*, i.id AS instId FROM work_instruction_versions v JOIN work_instructions i ON i.id = v.instruction_id
       WHERE v.id = ? AND ${scope.clause}`, [versionId, ...scope.params])[0];
    if (!v) throw new Error('الإصدار غير موجود أو خارج نطاق الفرع.');
    return v;
  }
}
