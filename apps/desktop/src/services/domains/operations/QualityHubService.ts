import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';

export type InspectionStage = 'IQC' | 'IN_PROCESS' | 'FINAL' | 'DELIVERY';
export type InspectionResult = 'PASS' | 'FAIL' | 'CONDITIONAL';

export interface QualityInspection {
  id: string;
  code: string;
  stage: InspectionStage;
  itemName: string;
  reference: string;
  result: InspectionResult;
  notes: string;
  date: string;
}

export interface CapaItem {
  id: string;
  code: string;
  issue: string;
  action: string;
  owner: string;
  status: 'OPEN' | 'CLOSED';
}

export interface CertificateParameter {
  name: string;
  method?: string;
  spec?: string;
  result?: string;
  unit?: string;
  passed?: boolean;
}

export interface QualityCertificate {
  id: string;
  certNumber: string;
  productName: string;
  batchRef: string;
  inspectionId: string | null;
  parameters: CertificateParameter[];
  result: InspectionResult;
  issuedDate: string;
  validUntil: string | null;
  notes: string | null;
  createdAt: string;
}

export type CalibrationStatus = 'VALID' | 'DUE_SOON' | 'EXPIRED' | 'NEVER';

export interface LabInstrument {
  id: string;
  code: string;
  name: string;
  category: string;
  location: string | null;
  lastCalibrationDate: string | null;
  nextDueDate: string | null;
  certificateRef: string | null;
  notes: string | null;
  calibrationStatus: CalibrationStatus;
  createdAt: string;
}

export class QualityHubService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();
  private initialized = false;

  private orgStamp() {
    const actor = AuthService.requireAuth();
    const branchId = this.branchAccess.getCurrentBranchId(actor);
    const branch = this.db.query<{ companyId: string | null }>(
      'SELECT company_id AS companyId FROM branches WHERE id = ?', [branchId],
    )[0];
    const siteId = this.db.query<{ id: string }>(
      `SELECT id FROM sites WHERE branch_id = ?
       ORDER BY CASE site_type WHEN 'BRANCH' THEN 0 WHEN 'PLANT' THEN 1 ELSE 2 END, id LIMIT 1`,
      [branchId],
    )[0]?.id ?? null;
    return { actor, branchId, siteId, companyId: branch?.companyId ?? null };
  }

  private scope(alias: string, actor = AuthService.requireAuth()) {
    return this.branchAccess.sqlScope(`${alias}.branch_id`, undefined, actor);
  }

  private ensureSchema(): void {
    if (this.initialized) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS quality_inspections_hub (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        stage TEXT NOT NULL,
        item_name TEXT NOT NULL,
        reference TEXT NOT NULL,
        result TEXT NOT NULL,
        notes TEXT,
        insp_date TEXT NOT NULL,
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS quality_capas (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        issue TEXT NOT NULL,
        action TEXT NOT NULL,
        owner TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS quality_certificates (
        id TEXT PRIMARY KEY,
        cert_number TEXT NOT NULL UNIQUE,
        product_name TEXT NOT NULL,
        batch_ref TEXT,
        inspection_id TEXT,
        parameters TEXT NOT NULL DEFAULT '[]',
        result TEXT NOT NULL DEFAULT 'PASS',
        issued_date TEXT NOT NULL,
        valid_until TEXT,
        notes TEXT,
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS quality_lab_instruments (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'GENERAL',
        location TEXT,
        last_calibration_date TEXT,
        next_due_date TEXT,
        certificate_ref TEXT,
        notes TEXT,
        branch_id TEXT,
        site_id TEXT,
        company_id TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.initialized = true;
  }

  public getInspections(): QualityInspection[] {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    const scope = this.scope('q', actor);
    return this.db.query<QualityInspection>(`
      SELECT id, code, stage, item_name AS itemName, reference, result,
             COALESCE(notes, '—') AS notes, insp_date AS date
      FROM quality_inspections_hub q
      WHERE ${scope.clause}
      ORDER BY created_at DESC
    `, scope.params);
  }

  public addInspection(input: Omit<QualityInspection, 'id' | 'code' | 'date'>): QualityInspection {
    const { branchId, siteId, companyId } = this.orgStamp();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM quality_inspections_hub WHERE branch_id = ?', [branchId],
    )[0];
    const code = `QC-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    const date = new Date().toISOString().slice(0, 10);
    this.db.run(
      `INSERT INTO quality_inspections_hub
        (id, code, stage, item_name, reference, result, notes, insp_date, branch_id, site_id, company_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, code, input.stage, input.itemName, input.reference, input.result, input.notes, date, branchId, siteId, companyId]
    );
    return { id, code, ...input, date };
  }

  public getCapas(): CapaItem[] {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    const scope = this.scope('q', actor);
    return this.db.query<CapaItem>(`
      SELECT id, code, issue, action, owner, status
      FROM quality_capas q
      WHERE ${scope.clause}
      ORDER BY created_at DESC
    `, scope.params);
  }

  public addCapa(input: Omit<CapaItem, 'id' | 'code' | 'status'>): CapaItem {
    const { branchId, siteId, companyId } = this.orgStamp();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM quality_capas WHERE branch_id = ?', [branchId],
    )[0];
    const code = `CAPA-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
    const id = uuidv4();
    this.db.run(
      `INSERT INTO quality_capas (id, code, issue, action, owner, status, branch_id, site_id, company_id)
       VALUES (?, ?, ?, ?, ?, 'OPEN', ?, ?, ?)`,
      [id, code, input.issue, input.action, input.owner, branchId, siteId, companyId]
    );
    return { id, code, ...input, status: 'OPEN' };
  }

  public closeCapa(id: string): void {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    const scope = this.scope('quality_capas', actor);
    const row = this.db.query<{ id: string }>(
      `SELECT id FROM quality_capas WHERE id = ? AND ${scope.clause}`, [id, ...scope.params],
    )[0];
    if (!row) throw new Error('إجراء الجودة غير موجود أو خارج نطاق الفرع.');
    this.db.run(`UPDATE quality_capas SET status = 'CLOSED' WHERE id = ?`, [id]);
  }

  // ── شهادات التحليل (Certificates of Analysis) ────────────────────────────

  public getCertificates(): QualityCertificate[] {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    const scope = this.scope('q', actor);
    return this.db
      .query<any>(`
        SELECT id, cert_number AS certNumber, product_name AS productName,
               COALESCE(batch_ref, '') AS batchRef, inspection_id AS inspectionId,
               parameters, result, issued_date AS issuedDate, valid_until AS validUntil,
               notes, created_at AS createdAt
        FROM quality_certificates q
        WHERE ${scope.clause}
        ORDER BY created_at DESC
      `, scope.params)
      .map((row) => ({ ...row, parameters: this.parseParameters(row.parameters) }));
  }

  public getCertificate(id: string): QualityCertificate | null {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    const scope = this.scope('q', actor);
    const row = this.db.query<any>(`
      SELECT id, cert_number AS certNumber, product_name AS productName,
             COALESCE(batch_ref, '') AS batchRef, inspection_id AS inspectionId,
             parameters, result, issued_date AS issuedDate, valid_until AS validUntil,
             notes, created_at AS createdAt
      FROM quality_certificates q WHERE id = ? AND ${scope.clause}
    `, [id, ...scope.params])[0];
    return row ? { ...row, parameters: this.parseParameters(row.parameters) } : null;
  }

  public addCertificate(input: {
    productName: string;
    batchRef?: string;
    inspectionId?: string;
    parameters?: CertificateParameter[];
    result?: InspectionResult;
    validUntil?: string;
    notes?: string;
  }): QualityCertificate {
    const { branchId, siteId, companyId } = this.orgStamp();
    this.ensureSchema();
    if (!input.productName?.trim()) throw new Error('اسم المنتج مطلوب.');
    const countRow = this.db.query<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM quality_certificates WHERE branch_id = ?', [branchId],
    )[0];
    const certNumber = `COA-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    const issuedDate = new Date().toISOString().slice(0, 10);
    const parameters = JSON.stringify(input.parameters || []);
    this.db.run(
      `INSERT INTO quality_certificates
        (id, cert_number, product_name, batch_ref, inspection_id, parameters, result, issued_date, valid_until, notes, branch_id, site_id, company_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id, certNumber, input.productName.trim(), input.batchRef?.trim() || null,
        input.inspectionId || null, parameters, input.result || 'PASS',
        issuedDate, input.validUntil || null, input.notes?.trim() || null, branchId, siteId, companyId,
      ]
    );
    return this.getCertificate(id)!;
  }

  private parseParameters(raw: string | null | undefined): CertificateParameter[] {
    try {
      const parsed = JSON.parse(raw || '[]');
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  // ── معايرة أجهزة المختبر ──────────────────────────────────────────────────

  private calibrationStatus(nextDue: string | null): CalibrationStatus {
    if (!nextDue) return 'NEVER';
    const today = new Date().toISOString().slice(0, 10);
    if (nextDue < today) return 'EXPIRED';
    const due = new Date(nextDue).getTime();
    const now = new Date(today).getTime();
    if (due - now <= 30 * 86400000) return 'DUE_SOON';
    return 'VALID';
  }

  private mapInstrument(row: any): LabInstrument {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      category: row.category,
      location: row.location ?? null,
      lastCalibrationDate: row.lastCalibrationDate ?? null,
      nextDueDate: row.nextDueDate ?? null,
      certificateRef: row.certificateRef ?? null,
      notes: row.notes ?? null,
      calibrationStatus: this.calibrationStatus(row.nextDueDate ?? null),
      createdAt: row.createdAt,
    };
  }

  public getLabInstruments(): LabInstrument[] {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    const scope = this.scope('q', actor);
    return this.db.query<any>(`
      SELECT id, code, name, category, location,
             last_calibration_date AS lastCalibrationDate,
             next_due_date AS nextDueDate,
             certificate_ref AS certificateRef,
             notes, created_at AS createdAt
      FROM quality_lab_instruments q
      WHERE ${scope.clause}
      ORDER BY name
    `, scope.params).map((row) => this.mapInstrument(row));
  }

  public addLabInstrument(input: {
    name: string;
    category?: string;
    location?: string;
    notes?: string;
  }): LabInstrument {
    const { branchId, siteId, companyId } = this.orgStamp();
    this.ensureSchema();
    if (!input.name?.trim()) throw new Error('اسم الجهاز مطلوب.');
    const countRow = this.db.query<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM quality_lab_instruments WHERE branch_id = ?', [branchId],
    )[0];
    const code = `LAB-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
    const id = uuidv4();
    this.db.run(
      `INSERT INTO quality_lab_instruments
        (id, code, name, category, location, notes, branch_id, site_id, company_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, code, input.name.trim(), input.category?.trim() || 'GENERAL', input.location?.trim() || null, input.notes?.trim() || null, branchId, siteId, companyId]
    );
    return this.getLabInstrument(id)!;
  }

  public recordCalibration(id: string, input: {
    calibrationDate: string;
    nextDueDate?: string;
    certificateRef?: string;
    notes?: string;
  }): LabInstrument {
    const actor = AuthService.requireAuth();
    this.ensureSchema();
    if (!input.calibrationDate) throw new Error('تاريخ المعايرة مطلوب.');
    const scope = this.scope('quality_lab_instruments', actor);
    const existing = this.db.query<any>(
      `SELECT id FROM quality_lab_instruments WHERE id = ? AND ${scope.clause}`, [id, ...scope.params],
    )[0];
    if (!existing) throw new Error('جهاز المختبر غير موجود.');
    this.db.run(
      `UPDATE quality_lab_instruments
       SET last_calibration_date = ?, next_due_date = ?,
           certificate_ref = COALESCE(?, certificate_ref),
           notes = COALESCE(?, notes)
       WHERE id = ?`,
      [input.calibrationDate, input.nextDueDate || null, input.certificateRef?.trim() || null, input.notes?.trim() || null, id]
    );
    return this.getLabInstrument(id)!;
  }

  private getLabInstrument(id: string): LabInstrument | null {
    const scope = this.scope('quality_lab_instruments');
    const row = this.db.query<any>(`
      SELECT id, code, name, category, location,
             last_calibration_date AS lastCalibrationDate,
             next_due_date AS nextDueDate,
             certificate_ref AS certificateRef,
             notes, created_at AS createdAt
      FROM quality_lab_instruments WHERE id = ? AND ${scope.clause}
    `, [id, ...scope.params])[0];
    return row ? this.mapInstrument(row) : null;
  }
}
