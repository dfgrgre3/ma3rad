import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';

export type ComplaintType =
  | 'SALARY'
  | 'ATTENDANCE'
  | 'MANAGEMENT'
  | 'INAPPROPRIATE_TREATMENT'
  | 'SAFETY'
  | 'WORK_DISPUTE'
  | 'DECISION_APPEAL';

export const COMPLAINT_TYPE_LABELS: Record<ComplaintType, string> = {
  SALARY:                 'مشكلة راتب',
  ATTENDANCE:             'مشكلة حضور',
  MANAGEMENT:             'مشكلة إدارية',
  INAPPROPRIATE_TREATMENT:'معاملة غير مناسبة',
  SAFETY:                 'مشكلة سلامة',
  WORK_DISPUTE:           'خلاف وظيفي',
  DECISION_APPEAL:        'تظلم من قرار',
};

export type ConfidentialityLevel = 'PUBLIC' | 'RESTRICTED' | 'HIGHLY_CONFIDENTIAL';

export const CONFIDENTIALITY_LABELS: Record<ConfidentialityLevel, string> = {
  PUBLIC:            'عادي',
  RESTRICTED:        'مقيد',
  HIGHLY_CONFIDENTIAL: 'سري للغاية',
};

export type ComplaintStatus =
  | 'SUBMITTED'
  | 'ASSIGNED'
  | 'INFO_REQUESTED'
  | 'INVESTIGATING'
  | 'REFERRED'
  | 'RESOLVED'
  | 'CLOSED'
  | 'REOPENED';

export const COMPLAINT_STATUS_LABELS: Record<ComplaintStatus, string> = {
  SUBMITTED:       'مقدمة',
  ASSIGNED:        'مُعينة',
  INFO_REQUESTED:  'طلب معلومات إضافية',
  INVESTIGATING:   'قيد التحقيق',
  REFERRED:        'محولة للإدارة المختصة',
  RESOLVED:        'تمت التسوية',
  CLOSED:          'مغلقة',
  REOPENED:        'أُعيد فتحها',
};

export interface ComplaintRecord {
  id: string;
  complaintNo: string;
  complainantId: string;
  complaintType: ComplaintType;
  department: string;
  submittedAt: string;
  subject: string;
  details: string;
  confidentiality: ConfidentialityLevel;
  assignedTo: string | null;
  status: ComplaintStatus;
  referredTo: string | null;
  settlementNotes: string | null;
  closedAt: string | null;
  createdAt: string;
}

export interface ComplaintResponse {
  id: string;
  complaintId: string;
  authorId: string;
  authorName: string;
  responseText: string;
  responseType: 'REPLY' | 'INFO_REQUEST' | 'REFERRAL' | 'INVESTIGATION_NOTE';
  createdAt: string;
}

export type InvestigationStatus =
  | 'OPEN'
  | 'EVIDENCE_COLLECTION'
  | 'STATEMENTS_TAKEN'
  | 'DELIBERATING'
  | 'CONCLUDED'
  | 'APPROVED';

export const INVESTIGATION_STATUS_LABELS: Record<InvestigationStatus, string> = {
  OPEN:               'مفتوح',
  EVIDENCE_COLLECTION:'جمع الأدلة',
  STATEMENTS_TAKEN:   'الإفادات مكتملة',
  DELIBERATING:       'مداولة',
  CONCLUDED:          'صدر القرار',
  APPROVED:           'معتمد',
};

export interface InvestigationRecord {
  id: string;
  investigationNo: string;
  complaintId: string | null;
  parties: string;           // JSON stringified or comma-separated names
  responsibleId: string;
  responsibleName: string;
  minutes: string;           // محاضر الجلسات
  evidence: string;
  employeeStatements: string;
  actions: string;
  result: string | null;
  finalApprovalBy: string | null;
  finalApprovalAt: string | null;
  status: InvestigationStatus;
  isConfidential: boolean;
  createdAt: string;
}

export class HrComplaintsService {
  private static db = DatabaseManager.getInstance();
  private static initialized = false;

  private static ensureTables(): void {
    if (this.initialized) return;
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_complaints_v2 (
      id TEXT PRIMARY KEY,
      complaint_no TEXT NOT NULL,
      complainant_id TEXT NOT NULL,
      complaint_type TEXT NOT NULL,
      department TEXT,
      submitted_at TEXT NOT NULL,
      subject TEXT NOT NULL,
      details TEXT,
      confidentiality TEXT DEFAULT 'RESTRICTED',
      assigned_to TEXT,
      status TEXT DEFAULT 'SUBMITTED',
      referred_to TEXT,
      settlement_notes TEXT,
      closed_at TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_complaint_responses (
      id TEXT PRIMARY KEY,
      complaint_id TEXT NOT NULL,
      author_id TEXT NOT NULL,
      author_name TEXT NOT NULL,
      response_text TEXT NOT NULL,
      response_type TEXT DEFAULT 'REPLY',
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_investigations (
      id TEXT PRIMARY KEY,
      investigation_no TEXT NOT NULL,
      complaint_id TEXT,
      parties TEXT,
      responsible_id TEXT NOT NULL,
      responsible_name TEXT NOT NULL,
      minutes TEXT,
      evidence TEXT,
      employee_statements TEXT,
      actions TEXT,
      result TEXT,
      final_approval_by TEXT,
      final_approval_at TEXT,
      status TEXT DEFAULT 'OPEN',
      is_confidential INTEGER DEFAULT 1,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    this.initialized = true;
  }

  private static requireView() {
    const actor = AuthService.requireAuth();
    PermissionService.requireAny(actor, ['ui.employees.employees.view', 'employees.payroll.view', 'employees.payroll.manage']);
    return actor;
  }

  private static requireManage() {
    const actor = AuthService.requireAuth();
    ModuleRegistryService.assertModuleEnabled('hr');
    PermissionService.require(actor, 'employees.payroll.manage');
    return actor;
  }

  // ── Complaints ────────────────────────────────────────────
  static getComplaints(): ComplaintRecord[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_complaints_v2 ORDER BY submitted_at DESC`).map((r) => ({
      id: r.id,
      complaintNo: r.complaintNo,
      complainantId: r.complainantId,
      complaintType: r.complaintType as ComplaintType,
      department: r.department || '',
      submittedAt: r.submittedAt,
      subject: r.subject,
      details: r.details || '',
      confidentiality: r.confidentiality as ConfidentialityLevel,
      assignedTo: r.assignedTo || null,
      status: r.status as ComplaintStatus,
      referredTo: r.referredTo || null,
      settlementNotes: r.settlementNotes || null,
      closedAt: r.closedAt || null,
      createdAt: r.createdAt,
    }));
  }

  static createComplaint(input: {
    complainantId: string;
    complaintType: ComplaintType;
    department: string;
    subject: string;
    details: string;
    confidentiality: ConfidentialityLevel;
  }): ComplaintRecord {
    this.requireManage();
    this.ensureTables();
    const count = (this.db.query<any>(`SELECT COUNT(*) as c FROM hr_complaints_v2`)[0]?.c || 0) + 1;
    const complaintNo = `CMP-${new Date().getFullYear()}-${String(count).padStart(4, '0')}`;
    const id = `cmp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    const submittedAt = new Date().toISOString().slice(0, 10);
    this.db.run(
      `INSERT INTO hr_complaints_v2 (id, complaint_no, complainant_id, complaint_type, department, submitted_at, subject, details, confidentiality)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, complaintNo, input.complainantId, input.complaintType, input.department,
       submittedAt, input.subject, input.details, input.confidentiality]
    );
    return this.getComplaints().find((c) => c.id === id)!;
  }

  static assignComplaint(id: string, assignedTo: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_complaints_v2 SET assigned_to = ?, status = 'ASSIGNED' WHERE id = ?`, [assignedTo, id]);
  }

  static updateComplaintStatus(id: string, status: ComplaintStatus, extra?: { referredTo?: string; settlementNotes?: string }): void {
    this.requireManage();
    this.ensureTables();
    if (status === 'REFERRED' && extra?.referredTo) {
      this.db.run(`UPDATE hr_complaints_v2 SET status = ?, referred_to = ? WHERE id = ?`, [status, extra.referredTo, id]);
    } else if (status === 'RESOLVED' && extra?.settlementNotes) {
      this.db.run(`UPDATE hr_complaints_v2 SET status = ?, settlement_notes = ? WHERE id = ?`, [status, extra.settlementNotes, id]);
    } else if (status === 'CLOSED') {
      this.db.run(`UPDATE hr_complaints_v2 SET status = ?, closed_at = ? WHERE id = ?`, [status, new Date().toISOString().slice(0, 10), id]);
    } else {
      this.db.run(`UPDATE hr_complaints_v2 SET status = ? WHERE id = ?`, [status, id]);
    }
  }

  static addResponse(input: {
    complaintId: string;
    responseText: string;
    responseType: ComplaintResponse['responseType'];
  }): void {
    const actor = this.requireManage();
    this.ensureTables();
    const id = `cres_${uuidv4().replace(/-/g, '').slice(0, 10)}`;
    this.db.run(
      `INSERT INTO hr_complaint_responses (id, complaint_id, author_id, author_name, response_text, response_type)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, input.complaintId, actor.id, actor.fullName, input.responseText, input.responseType]
    );
  }

  static getResponses(complaintId: string): ComplaintResponse[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_complaint_responses WHERE complaint_id = ? ORDER BY created_at ASC`, [complaintId]).map((r) => ({
      id: r.id,
      complaintId: r.complaintId,
      authorId: r.authorId,
      authorName: r.authorName,
      responseText: r.responseText,
      responseType: r.responseType as ComplaintResponse['responseType'],
      createdAt: r.createdAt,
    }));
  }

  // ── Investigations ─────────────────────────────────────────
  static getInvestigations(): InvestigationRecord[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_investigations ORDER BY created_at DESC`).map((r) => ({
      id: r.id,
      investigationNo: r.investigationNo,
      complaintId: r.complaintId || null,
      parties: r.parties || '',
      responsibleId: r.responsibleId,
      responsibleName: r.responsibleName,
      minutes: r.minutes || '',
      evidence: r.evidence || '',
      employeeStatements: r.employeeStatements || '',
      actions: r.actions || '',
      result: r.result || null,
      finalApprovalBy: r.finalApprovalBy || null,
      finalApprovalAt: r.finalApprovalAt || null,
      status: r.status as InvestigationStatus,
      isConfidential: Boolean(r.isConfidential),
      createdAt: r.createdAt,
    }));
  }

  static createInvestigation(input: {
    complaintId?: string;
    parties: string;
    responsibleName: string;
    isConfidential: boolean;
  }): InvestigationRecord {
    const actor = this.requireManage();
    this.ensureTables();
    const count = (this.db.query<any>(`SELECT COUNT(*) as c FROM hr_investigations`)[0]?.c || 0) + 1;
    const investigationNo = `INV-${new Date().getFullYear()}-${String(count).padStart(4, '0')}`;
    const id = `inv_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_investigations (id, investigation_no, complaint_id, parties, responsible_id, responsible_name, is_confidential)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, investigationNo, input.complaintId || null, input.parties, actor.id,
       input.responsibleName || actor.fullName, input.isConfidential ? 1 : 0]
    );
    return this.getInvestigations().find((i) => i.id === id)!;
  }

  static updateInvestigationDetails(id: string, fields: Partial<Pick<InvestigationRecord, 'minutes' | 'evidence' | 'employeeStatements' | 'actions' | 'result' | 'status'>>): void {
    this.requireManage();
    this.ensureTables();
    const sets: string[] = [];
    const vals: any[] = [];
    if (fields.minutes !== undefined)            { sets.push('minutes = ?');              vals.push(fields.minutes); }
    if (fields.evidence !== undefined)           { sets.push('evidence = ?');             vals.push(fields.evidence); }
    if (fields.employeeStatements !== undefined) { sets.push('employee_statements = ?');  vals.push(fields.employeeStatements); }
    if (fields.actions !== undefined)            { sets.push('actions = ?');              vals.push(fields.actions); }
    if (fields.result !== undefined)             { sets.push('result = ?');               vals.push(fields.result); }
    if (fields.status !== undefined)             { sets.push('status = ?');               vals.push(fields.status); }
    if (sets.length === 0) return;
    vals.push(id);
    this.db.run(`UPDATE hr_investigations SET ${sets.join(', ')} WHERE id = ?`, vals);
  }

  static approveInvestigation(id: string): void {
    const actor = this.requireManage();
    this.ensureTables();
    this.db.run(
      `UPDATE hr_investigations SET status = 'APPROVED', final_approval_by = ?, final_approval_at = ? WHERE id = ?`,
      [actor.fullName, new Date().toISOString().slice(0, 10), id]
    );
  }
}
