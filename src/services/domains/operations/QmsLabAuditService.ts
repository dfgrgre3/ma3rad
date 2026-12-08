import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { QmsService } from './QmsService';

const newId = (prefix: string) => `${prefix}_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
const num = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

// ── QMS-08: Laboratory & tests (LIMS-lite) ───────────────────────────────────

export type LabSampleStatus = 'REGISTERED' | 'IN_TESTING' | 'REVIEWED' | 'RELEASED' | 'REJECTED';
export type LabTestStatus = 'PENDING' | 'DONE' | 'REVIEWED';
export type LabSourceType = 'INCOMING' | 'IN_PROCESS' | 'FINAL' | 'OTHER';

export interface LabTest {
  id: string;
  sampleId: string;
  testName: string;
  method: string | null;
  instrumentId: string | null;
  instrumentName: string | null;
  unit: string | null;
  limitMin: number | null;
  limitMax: number | null;
  resultValue: number | null;
  resultText: string | null;
  passed: boolean | null;
  status: LabTestStatus;
  performedBy: string | null;
  performedAt: string | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface LabSample {
  id: string;
  code: string;
  sampleType: string;
  sourceType: LabSourceType;
  reference: string | null;
  itemName: string;
  collectedAt: string;
  status: LabSampleStatus;
  notes: string | null;
  tests: LabTest[];
  failedTests: number;
}

export interface LabTestInput {
  testName: string;
  method?: string;
  instrumentId?: string;
  unit?: string;
  limitMin?: number | null;
  limitMax?: number | null;
}

export class QmsLabService {
  private db = DatabaseManager.getInstance();

  private actor() {
    return AuthService.requireAuth();
  }

  private mapTest(r: any): LabTest {
    return {
      id: r.id, sampleId: r.sample_id, testName: r.test_name, method: r.method ?? null,
      instrumentId: r.instrument_id ?? null, instrumentName: r.instrumentName ?? null,
      unit: r.unit ?? null, limitMin: num(r.limit_min), limitMax: num(r.limit_max),
      resultValue: num(r.result_value), resultText: r.result_text ?? null,
      passed: r.passed === null || r.passed === undefined ? null : Number(r.passed) === 1,
      status: r.status, performedBy: r.performed_by ?? null, performedAt: r.performed_at ?? null,
      reviewedBy: r.reviewed_by ?? null, reviewedAt: r.reviewed_at ?? null,
    };
  }

  private loadTests(sampleIds: string[]): Map<string, LabTest[]> {
    const out = new Map<string, LabTest[]>();
    if (sampleIds.length === 0) return out;
    const rows = this.db.query<any>(
      `SELECT t.*, i.name AS instrumentName
       FROM qms_lab_tests t LEFT JOIN qms_instruments i ON i.id = t.instrument_id
       WHERE t.sample_id IN (${sampleIds.map(() => '?').join(',')})
       ORDER BY t.created_at, t.rowid`, sampleIds);
    for (const r of rows) {
      const list = out.get(r.sample_id) || [];
      list.push(this.mapTest(r));
      out.set(r.sample_id, list);
    }
    return out;
  }

  private mapSample(r: any, tests: LabTest[]): LabSample {
    return {
      id: r.id, code: r.code, sampleType: r.sample_type, sourceType: r.source_type,
      reference: r.reference ?? null, itemName: r.item_name, collectedAt: r.collected_at,
      status: r.status, notes: r.notes ?? null, tests,
      failedTests: tests.filter((t) => t.passed === false).length,
    };
  }

  public getSamples(status?: LabSampleStatus): LabSample[] {
    this.actor();
    const rows = this.db.query<any>(
      `SELECT * FROM qms_lab_samples ${status ? 'WHERE status = ?' : ''} ORDER BY created_at DESC`,
      status ? [status] : []);
    const tests = this.loadTests(rows.map((r) => r.id));
    return rows.map((r) => this.mapSample(r, tests.get(r.id) || []));
  }

  public getSample(id: string): LabSample | null {
    this.actor();
    const row = this.db.query<any>(`SELECT * FROM qms_lab_samples WHERE id = ?`, [id])[0];
    if (!row) return null;
    return this.mapSample(row, this.loadTests([id]).get(id) || []);
  }

  public registerSample(input: {
    itemName: string; sampleType?: string; sourceType?: LabSourceType; reference?: string;
    productId?: string; notes?: string; tests?: LabTestInput[];
  }): LabSample {
    const actor = this.actor();
    if (!input.itemName?.trim()) throw new Error('اسم العينة / الصنف مطلوب.');
    const id = newId('qls');
    const count = this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM qms_lab_samples`)[0]?.cnt ?? 0;
    const code = `LAB-${String(count + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO qms_lab_samples
        (id, code, sample_type, source_type, reference, product_id, item_name, collected_at,
         collected_by, status, notes, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'REGISTERED', ?, ?, ?, ?)`,
      [id, code, input.sampleType?.trim() || 'MATERIAL', input.sourceType || 'OTHER',
       input.reference?.trim() || null, input.productId || null, input.itemName.trim(), now,
       actor.id, input.notes?.trim() || null, actor.id, now, now]);
    for (const t of input.tests || []) this.addTest(id, t);
    return this.getSample(id)!;
  }

  public addTest(sampleId: string, input: LabTestInput): LabTest {
    this.actor();
    if (!input.testName?.trim()) throw new Error('اسم الاختبار مطلوب.');
    const sample = this.db.query<any>(`SELECT id, status FROM qms_lab_samples WHERE id = ?`, [sampleId])[0];
    if (!sample) throw new Error('العينة غير موجودة.');
    if (sample.status === 'RELEASED' || sample.status === 'REJECTED') {
      throw new Error('لا يمكن إضافة اختبارات لعينة تم البت فيها.');
    }
    const min = num(input.limitMin);
    const max = num(input.limitMax);
    if (min !== null && max !== null && min > max) throw new Error('الحد الأدنى أكبر من الحد الأقصى.');
    if (input.instrumentId) {
      const inst = this.db.query<any>(`SELECT status FROM qms_instruments WHERE id = ?`, [input.instrumentId])[0];
      if (inst && inst.status !== 'ACTIVE') throw new Error('جهاز القياس المختار موقوف أو خارج الخدمة.');
    }
    const id = newId('qlt');
    this.db.run(
      `INSERT INTO qms_lab_tests (id, sample_id, test_name, method, instrument_id, unit, limit_min, limit_max)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, sampleId, input.testName.trim(), input.method?.trim() || null, input.instrumentId || null,
       input.unit?.trim() || null, min, max]);
    if (sample.status === 'REVIEWED') {
      this.db.run(`UPDATE qms_lab_samples SET status = 'IN_TESTING', updated_at = datetime('now') WHERE id = ?`, [sampleId]);
    }
    return this.getSample(sampleId)!.tests.find((t) => t.id === id)!;
  }

  /** Record a result; pass/fail is computed from the configured limits. */
  public recordResult(testId: string, input: { value?: number | null; text?: string }): LabSample {
    const actor = this.actor();
    const t = this.db.query<any>(`SELECT * FROM qms_lab_tests WHERE id = ?`, [testId])[0];
    if (!t) throw new Error('الاختبار غير موجود.');
    if (t.status === 'REVIEWED') throw new Error('تمت مراجعة هذا الاختبار ولا يمكن تعديل نتيجته.');
    const value = num(input.value);
    const hasLimits = t.limit_min !== null || t.limit_max !== null;
    if (hasLimits && value === null) throw new Error('هذا الاختبار له حدود رقمية؛ أدخل قيمة رقمية.');
    if (value === null && !input.text?.trim()) throw new Error('أدخل نتيجة الاختبار.');
    let passed: number;
    if (hasLimits && value !== null) {
      passed = (t.limit_min === null || value >= t.limit_min) && (t.limit_max === null || value <= t.limit_max) ? 1 : 0;
    } else {
      passed = 1;
    }
    this.db.run(
      `UPDATE qms_lab_tests SET result_value = ?, result_text = ?, passed = ?, status = 'DONE',
         performed_by = ?, performed_at = ? WHERE id = ?`,
      [value, input.text?.trim() || null, passed, actor.id, new Date().toISOString(), testId]);
    this.db.run(
      `UPDATE qms_lab_samples SET status = 'IN_TESTING', updated_at = datetime('now')
       WHERE id = ? AND status IN ('REGISTERED','REVIEWED')`, [t.sample_id]);
    return this.getSample(t.sample_id)!;
  }

  /** Independent review: the reviewer must differ from the person who ran the test. */
  public reviewTest(testId: string): LabSample {
    const actor = this.actor();
    const t = this.db.query<any>(`SELECT * FROM qms_lab_tests WHERE id = ?`, [testId])[0];
    if (!t) throw new Error('الاختبار غير موجود.');
    if (t.status !== 'DONE') throw new Error('لا يمكن مراجعة اختبار لم تسجل نتيجته.');
    if (t.performed_by && t.performed_by === actor.id) {
      throw new Error('فصل المهام: لا يمكن لمنفّذ الاختبار مراجعة نتيجته بنفسه.');
    }
    this.db.run(
      `UPDATE qms_lab_tests SET status = 'REVIEWED', reviewed_by = ?, reviewed_at = ? WHERE id = ?`,
      [actor.id, new Date().toISOString(), testId]);
    const left = this.db.query<{ cnt: number }>(
      `SELECT COUNT(*) AS cnt FROM qms_lab_tests WHERE sample_id = ? AND status <> 'REVIEWED'`, [t.sample_id])[0]?.cnt ?? 0;
    if (left === 0) {
      this.db.run(`UPDATE qms_lab_samples SET status = 'REVIEWED', updated_at = datetime('now') WHERE id = ? AND status = 'IN_TESTING'`, [t.sample_id]);
    }
    return this.getSample(t.sample_id)!;
  }

  public decideSample(id: string, decision: 'RELEASED' | 'REJECTED'): LabSample {
    this.actor();
    const sample = this.getSample(id);
    if (!sample) throw new Error('العينة غير موجودة.');
    if (sample.status !== 'REVIEWED') throw new Error('يجب مراجعة كل الاختبارات قبل إصدار القرار.');
    if (sample.tests.length === 0) throw new Error('لا توجد اختبارات على العينة.');
    if (decision === 'RELEASED' && sample.failedTests > 0) {
      throw new Error('لا يمكن إفراج عينة بها اختبار راسب؛ ارفضها أو افتح حالة عدم مطابقة.');
    }
    this.db.run(`UPDATE qms_lab_samples SET status = ?, updated_at = datetime('now') WHERE id = ?`, [decision, id]);
    return this.getSample(id)!;
  }

  /** Open an NC for a rejected / failed sample and link it back via notes. */
  public openNcForSample(id: string) {
    const qms = new QmsService();
    const sample = this.getSample(id);
    if (!sample) throw new Error('العينة غير موجودة.');
    const failed = sample.tests.filter((t) => t.passed === false).map((t) => t.testName).join('، ');
    return qms.openNonconformance({
      itemName: sample.itemName,
      batchRef: sample.reference || undefined,
      detectionPoint: sample.sourceType === 'OTHER' ? 'IN_PROCESS' : sample.sourceType,
      description: `فشل اختبار معملي للعينة ${sample.code}${failed ? ` (${failed})` : ''}`,
      severity: 'MEDIUM',
      sourceType: 'LAB_SAMPLE',
      sourceId: sample.id,
    });
  }
}

// ── QMS-10: Internal audits ──────────────────────────────────────────────────

export type AuditStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CLOSED' | 'CANCELLED';
export type ChecklistResult = 'PENDING' | 'CONFORM' | 'NONCONFORM' | 'OBSERVATION' | 'NA';
export type FindingSeverity = 'OBSERVATION' | 'MINOR' | 'MAJOR';

export interface AuditChecklistItem {
  id: string; question: string; result: ChecklistResult; evidence: string | null;
}
export interface AuditFinding {
  id: string; severity: FindingSeverity; description: string; ncId: string | null;
  ncCode: string | null; capaId: string | null; capaCode: string | null;
  dueDate: string | null; status: 'OPEN' | 'CLOSED';
}
export interface QmsAudit {
  id: string; code: string; title: string; scope: string | null; standard: string | null;
  auditDate: string; leadAuditor: string | null; team: string | null; status: AuditStatus;
  reportSummary: string | null; checklist: AuditChecklistItem[]; findings: AuditFinding[];
}

export class QmsAuditService {
  private db = DatabaseManager.getInstance();

  private actor() {
    return AuthService.requireAuth();
  }

  private load(rows: any[]): QmsAudit[] {
    const ids = rows.map((r) => r.id);
    const ph = ids.map(() => '?').join(',');
    const checklist = ids.length ? this.db.query<any>(
      `SELECT * FROM qms_audit_checklist WHERE audit_id IN (${ph}) ORDER BY sort_order, id`, ids) : [];
    const findings = ids.length ? this.db.query<any>(
      `SELECT f.*, n.code AS ncCode, c.code AS capaCode
       FROM qms_audit_findings f
       LEFT JOIN qms_nonconformances n ON n.id = f.nc_id
       LEFT JOIN qms_capas c ON c.id = f.capa_id
       WHERE f.audit_id IN (${ph}) ORDER BY f.created_at, f.rowid`, ids) : [];
    return rows.map((r) => ({
      id: r.id, code: r.code, title: r.title, scope: r.scope ?? null, standard: r.standard ?? null,
      auditDate: r.audit_date, leadAuditor: r.lead_auditor ?? null, team: r.team ?? null,
      status: r.status, reportSummary: r.report_summary ?? null,
      checklist: checklist.filter((c) => c.audit_id === r.id).map((c) => ({
        id: c.id, question: c.question, result: c.result, evidence: c.evidence ?? null,
      })),
      findings: findings.filter((f) => f.audit_id === r.id).map((f) => ({
        id: f.id, severity: f.severity, description: f.description, ncId: f.nc_id ?? null,
        ncCode: f.ncCode ?? null, capaId: f.capa_id ?? null, capaCode: f.capaCode ?? null,
        dueDate: f.due_date ?? null, status: f.status,
      })),
    }));
  }

  public getAudits(status?: AuditStatus): QmsAudit[] {
    this.actor();
    return this.load(this.db.query<any>(
      `SELECT * FROM qms_audits ${status ? 'WHERE status = ?' : ''} ORDER BY audit_date DESC, created_at DESC`,
      status ? [status] : []));
  }

  public getAudit(id: string): QmsAudit | null {
    this.actor();
    return this.load(this.db.query<any>(`SELECT * FROM qms_audits WHERE id = ?`, [id]))[0] || null;
  }

  public createAudit(input: {
    title: string; auditDate: string; scope?: string; standard?: string;
    leadAuditor?: string; team?: string; questions?: string[];
  }): QmsAudit {
    const actor = this.actor();
    if (!input.title?.trim()) throw new Error('عنوان التدقيق مطلوب.');
    if (!input.auditDate) throw new Error('تاريخ التدقيق مطلوب.');
    const id = newId('qau');
    const count = this.db.query<{ cnt: number }>(`SELECT COUNT(*) AS cnt FROM qms_audits`)[0]?.cnt ?? 0;
    const code = `AUD-${String(count + 1).padStart(4, '0')}`;
    const now = new Date().toISOString();
    this.db.run(
      `INSERT INTO qms_audits (id, code, title, scope, standard, audit_date, lead_auditor, team, status,
         created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'PLANNED', ?, ?, ?)`,
      [id, code, input.title.trim(), input.scope?.trim() || null, input.standard?.trim() || null,
       input.auditDate, input.leadAuditor?.trim() || null, input.team?.trim() || null, actor.id, now, now]);
    (input.questions || []).map((q) => q.trim()).filter(Boolean).forEach((q, i) => {
      this.db.run(
        `INSERT INTO qms_audit_checklist (id, audit_id, question, sort_order) VALUES (?, ?, ?, ?)`,
        [newId('qac'), id, q, i]);
    });
    return this.getAudit(id)!;
  }

  public addChecklistItem(auditId: string, question: string): QmsAudit {
    this.actor();
    if (!question?.trim()) throw new Error('نص السؤال مطلوب.');
    this.assertEditable(auditId);
    const next = this.db.query<{ n: number }>(
      `SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM qms_audit_checklist WHERE audit_id = ?`, [auditId])[0]?.n ?? 0;
    this.db.run(`INSERT INTO qms_audit_checklist (id, audit_id, question, sort_order) VALUES (?, ?, ?, ?)`,
      [newId('qac'), auditId, question.trim(), next]);
    return this.getAudit(auditId)!;
  }

  public setChecklistResult(itemId: string, result: ChecklistResult, evidence?: string): QmsAudit {
    this.actor();
    const item = this.db.query<any>(`SELECT audit_id FROM qms_audit_checklist WHERE id = ?`, [itemId])[0];
    if (!item) throw new Error('بند القائمة غير موجود.');
    this.assertEditable(item.audit_id);
    this.db.run(`UPDATE qms_audit_checklist SET result = ?, evidence = COALESCE(?, evidence) WHERE id = ?`,
      [result, evidence?.trim() || null, itemId]);
    this.db.run(
      `UPDATE qms_audits SET status = 'IN_PROGRESS', updated_at = datetime('now') WHERE id = ? AND status = 'PLANNED'`,
      [item.audit_id]);
    return this.getAudit(item.audit_id)!;
  }

  private assertEditable(auditId: string) {
    const a = this.db.query<any>(`SELECT status FROM qms_audits WHERE id = ?`, [auditId])[0];
    if (!a) throw new Error('التدقيق غير موجود.');
    if (a.status === 'CLOSED' || a.status === 'CANCELLED') throw new Error('التدقيق مغلق ولا يمكن تعديله.');
  }

  public addFinding(auditId: string, input: { severity: FindingSeverity; description: string; dueDate?: string }): QmsAudit {
    this.actor();
    if (!input.description?.trim()) throw new Error('وصف الملاحظة مطلوب.');
    this.assertEditable(auditId);
    this.db.run(
      `INSERT INTO qms_audit_findings (id, audit_id, severity, description, due_date) VALUES (?, ?, ?, ?, ?)`,
      [newId('qaf'), auditId, input.severity, input.description.trim(), input.dueDate || null]);
    return this.getAudit(auditId)!;
  }

  /** Escalate a finding: MINOR/MAJOR open an NC, MAJOR additionally opens a CAPA. */
  public escalateFinding(findingId: string): QmsAudit {
    const qms = new QmsService();
    this.actor();
    const f = this.db.query<any>(
      `SELECT f.*, a.code AS auditCode, a.title AS auditTitle FROM qms_audit_findings f
       JOIN qms_audits a ON a.id = f.audit_id WHERE f.id = ?`, [findingId])[0];
    if (!f) throw new Error('الملاحظة غير موجودة.');
    if (f.severity === 'OBSERVATION') throw new Error('الملاحظات من نوع (ملاحظة) لا تُصعَّد إلى عدم مطابقة.');
    if (f.nc_id) throw new Error('تم تصعيد هذه الملاحظة مسبقًا.');
    const nc = qms.openNonconformance({
      itemName: `تدقيق ${f.auditCode}`,
      detectionPoint: 'IN_PROCESS',
      description: f.description,
      severity: f.severity === 'MAJOR' ? 'HIGH' : 'MEDIUM',
      sourceType: 'AUDIT',
      sourceId: f.audit_id,
    });
    let capaId: string | null = null;
    if (f.severity === 'MAJOR') {
      capaId = qms.createCapa({ ncId: nc.id, problem: f.description, dueDate: f.due_date || undefined }).id;
    }
    this.db.run(`UPDATE qms_audit_findings SET nc_id = ?, capa_id = ? WHERE id = ?`, [nc.id, capaId, findingId]);
    return this.getAudit(f.audit_id)!;
  }

  public closeFinding(findingId: string): QmsAudit {
    this.actor();
    const f = this.db.query<any>(`SELECT audit_id, nc_id, capa_id FROM qms_audit_findings WHERE id = ?`, [findingId])[0];
    if (!f) throw new Error('الملاحظة غير موجودة.');
    if (f.capa_id) {
      const capa = this.db.query<any>(`SELECT status FROM qms_capas WHERE id = ?`, [f.capa_id])[0];
      if (capa && capa.status !== 'CLOSED' && capa.status !== 'CANCELLED') {
        throw new Error('لا يمكن إغلاق الملاحظة قبل إغلاق إجراء CAPA المرتبط بها.');
      }
    }
    this.db.run(`UPDATE qms_audit_findings SET status = 'CLOSED' WHERE id = ?`, [findingId]);
    return this.getAudit(f.audit_id)!;
  }

  public setStatus(auditId: string, status: AuditStatus, reportSummary?: string): QmsAudit {
    this.actor();
    const audit = this.getAudit(auditId);
    if (!audit) throw new Error('التدقيق غير موجود.');
    if (audit.status === 'CLOSED' || audit.status === 'CANCELLED') throw new Error('التدقيق مغلق.');
    if (status === 'COMPLETED' && audit.checklist.some((c) => c.result === 'PENDING')) {
      throw new Error('أكمل كل بنود قائمة التحقق قبل إنهاء التدقيق.');
    }
    if (status === 'CLOSED') {
      if (audit.status !== 'COMPLETED') throw new Error('أنهِ التدقيق أولًا قبل الإغلاق.');
      if (audit.findings.some((f) => f.status === 'OPEN' && f.severity !== 'OBSERVATION')) {
        throw new Error('توجد ملاحظات مفتوحة؛ أغلقها قبل إغلاق التدقيق.');
      }
    }
    this.db.run(
      `UPDATE qms_audits SET status = ?, report_summary = COALESCE(?, report_summary), updated_at = datetime('now') WHERE id = ?`,
      [status, reportSummary?.trim() || null, auditId]);
    return this.getAudit(auditId)!;
  }
}
