import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';

// ─────────────────────────────────────────────────────────────
// 18.1  Medical Fitness
// ─────────────────────────────────────────────────────────────
export interface MedicalFitnessRecord {
  id: string;
  employeeId: string;
  examType: string;         // دوري، تعييني، عند الحادث، تخصصي
  examDate: string;
  examCenter: string;
  fitnessStatus: 'FIT' | 'FIT_WITH_RESTRICTIONS' | 'TEMPORARILY_UNFIT' | 'UNFIT';
  operationalRestrictions: string; // ما يراه المشرف فقط
  nextExamDate: string | null;
  reportStatus: 'PENDING' | 'UPLOADED' | 'APPROVED';
  approvedBy: string | null;
  createdAt: string;
}

// 18.2  Work Incidents
export interface WorkIncident {
  id: string;
  incidentNo: string;
  injuredEmployeeId: string;
  factory: string;
  location: string;
  department: string;
  machineOrEquipment: string | null;
  incidentDatetime: string;
  description: string;
  witnesses: string;
  injurySeverity: 'MINOR' | 'MODERATE' | 'SERIOUS' | 'CRITICAL' | 'FATAL';
  firstAidActions: string;
  investigationResult: string | null;
  correctiveActions: string | null;
  employeeFollowUpStatus: string;
  status: 'OPEN' | 'INVESTIGATING' | 'CLOSED';
  responsibleFollowUpId: string | null;
  createdAt: string;
}

// 18.3  PPE
export interface PpeRecord {
  id: string;
  employeeId: string;
  ppeType: string;
  quantity: number;
  deliveryDate: string;
  replacementDate: string | null;
  expiryDate: string | null;
  status: 'ISSUED' | 'RETURNED' | 'REPLACEMENT_REQUESTED' | 'EXPIRED';
  receiptSignature: string | null;
  inventoryItemId: string | null; // ربط بالمخزن
  createdAt: string;
}

export class HrHseService {
  private static db = DatabaseManager.getInstance();
  private static initialized = false;

  private static ensureTables(): void {
    if (this.initialized) return;
    // Medical Fitness
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_medical_fitness (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL,
      exam_type TEXT NOT NULL,
      exam_date TEXT NOT NULL,
      exam_center TEXT,
      fitness_status TEXT DEFAULT 'FIT',
      operational_restrictions TEXT,
      next_exam_date TEXT,
      report_status TEXT DEFAULT 'PENDING',
      approved_by TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    // Incidents
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_work_incidents (
      id TEXT PRIMARY KEY,
      incident_no TEXT NOT NULL,
      injured_employee_id TEXT NOT NULL,
      factory TEXT,
      location TEXT,
      department TEXT,
      machine_or_equipment TEXT,
      incident_datetime TEXT NOT NULL,
      description TEXT,
      witnesses TEXT,
      injury_severity TEXT DEFAULT 'MINOR',
      first_aid_actions TEXT,
      investigation_result TEXT,
      corrective_actions TEXT,
      employee_follow_up_status TEXT DEFAULT 'متابعة جارية',
      status TEXT DEFAULT 'OPEN',
      responsible_follow_up_id TEXT,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP
    )`);
    // PPE
    this.db.run(`CREATE TABLE IF NOT EXISTS hr_ppe_records (
      id TEXT PRIMARY KEY,
      employee_id TEXT NOT NULL,
      ppe_type TEXT NOT NULL,
      quantity INTEGER DEFAULT 1,
      delivery_date TEXT NOT NULL,
      replacement_date TEXT,
      expiry_date TEXT,
      status TEXT DEFAULT 'ISSUED',
      receipt_signature TEXT,
      inventory_item_id TEXT,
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

  // ── 18.1 Medical Fitness ──────────────────────────────────
  static getMedicalFitness(employeeId?: string): MedicalFitnessRecord[] {
    this.requireView();
    this.ensureTables();
    const params: any[] = [];
    const where = employeeId ? 'WHERE employee_id = ?' : '';
    if (employeeId) params.push(employeeId);
    return this.db.query<any>(`SELECT * FROM hr_medical_fitness ${where} ORDER BY exam_date DESC`, params).map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      examType: r.examType,
      examDate: r.examDate,
      examCenter: r.examCenter || '',
      fitnessStatus: r.fitnessStatus,
      operationalRestrictions: r.operationalRestrictions || '',
      nextExamDate: r.nextExamDate || null,
      reportStatus: r.reportStatus,
      approvedBy: r.approvedBy || null,
      createdAt: r.createdAt,
    }));
  }

  static createMedicalFitness(input: {
    employeeId: string;
    examType: string;
    examDate: string;
    examCenter: string;
    fitnessStatus: MedicalFitnessRecord['fitnessStatus'];
    operationalRestrictions: string;
    nextExamDate?: string;
  }): MedicalFitnessRecord {
    this.requireManage();
    this.ensureTables();
    const id = `mf_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_medical_fitness (id, employee_id, exam_type, exam_date, exam_center, fitness_status, operational_restrictions, next_exam_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.employeeId, input.examType, input.examDate, input.examCenter,
       input.fitnessStatus, input.operationalRestrictions, input.nextExamDate || null]
    );
    return this.getMedicalFitness(input.employeeId).find((r) => r.id === id)!;
  }

  static approveFitness(id: string): void {
    const actor = this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_medical_fitness SET report_status = 'APPROVED', approved_by = ? WHERE id = ?`, [actor.fullName, id]);
  }

  static uploadFitnessReport(id: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_medical_fitness SET report_status = 'UPLOADED' WHERE id = ?`, [id]);
  }

  // ── 18.2 Work Incidents ───────────────────────────────────
  static getIncidents(): WorkIncident[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_work_incidents ORDER BY incident_datetime DESC`).map((r) => ({
      id: r.id,
      incidentNo: r.incidentNo,
      injuredEmployeeId: r.injuredEmployeeId,
      factory: r.factory || '',
      location: r.location || '',
      department: r.department || '',
      machineOrEquipment: r.machineOrEquipment || null,
      incidentDatetime: r.incidentDatetime,
      description: r.description || '',
      witnesses: r.witnesses || '',
      injurySeverity: r.injurySeverity,
      firstAidActions: r.firstAidActions || '',
      investigationResult: r.investigationResult || null,
      correctiveActions: r.correctiveActions || null,
      employeeFollowUpStatus: r.employeeFollowUpStatus || 'متابعة جارية',
      status: r.status,
      responsibleFollowUpId: r.responsibleFollowUpId || null,
      createdAt: r.createdAt,
    }));
  }

  static createIncident(input: {
    injuredEmployeeId: string;
    factory: string;
    location: string;
    department: string;
    machineOrEquipment?: string;
    incidentDatetime: string;
    description: string;
    witnesses?: string;
    injurySeverity: WorkIncident['injurySeverity'];
    firstAidActions?: string;
  }): WorkIncident {
    this.requireManage();
    this.ensureTables();
    const count = (this.db.query<any>(`SELECT COUNT(*) as c FROM hr_work_incidents`)[0]?.c || 0) + 1;
    const incidentNo = `INC-${new Date().getFullYear()}-${String(count).padStart(4, '0')}`;
    const id = `inc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_work_incidents (id, incident_no, injured_employee_id, factory, location, department, machine_or_equipment, incident_datetime, description, witnesses, injury_severity, first_aid_actions)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, incidentNo, input.injuredEmployeeId, input.factory, input.location, input.department,
       input.machineOrEquipment || null, input.incidentDatetime, input.description,
       input.witnesses || '', input.injurySeverity, input.firstAidActions || '']
    );
    return this.getIncidents().find((i) => i.id === id)!;
  }

  static updateIncidentInvestigation(id: string, investigationResult: string, correctiveActions: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(
      `UPDATE hr_work_incidents SET investigation_result = ?, corrective_actions = ?, status = 'INVESTIGATING' WHERE id = ?`,
      [investigationResult, correctiveActions, id]
    );
  }

  static closeIncident(id: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_work_incidents SET status = 'CLOSED' WHERE id = ?`, [id]);
  }

  // ── 18.3 PPE ─────────────────────────────────────────────
  static getPpe(employeeId?: string): PpeRecord[] {
    this.requireView();
    this.ensureTables();
    const params: any[] = [];
    const where = employeeId ? 'WHERE employee_id = ?' : '';
    if (employeeId) params.push(employeeId);
    return this.db.query<any>(`SELECT * FROM hr_ppe_records ${where} ORDER BY delivery_date DESC`, params).map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      ppeType: r.ppeType,
      quantity: Number(r.quantity) || 1,
      deliveryDate: r.deliveryDate,
      replacementDate: r.replacementDate || null,
      expiryDate: r.expiryDate || null,
      status: r.status,
      receiptSignature: r.receiptSignature || null,
      inventoryItemId: r.inventoryItemId || null,
      createdAt: r.createdAt,
    }));
  }

  static createPpe(input: {
    employeeId: string;
    ppeType: string;
    quantity: number;
    deliveryDate: string;
    replacementDate?: string;
    expiryDate?: string;
    inventoryItemId?: string;
  }): PpeRecord {
    this.requireManage();
    this.ensureTables();
    const id = `ppe_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_ppe_records (id, employee_id, ppe_type, quantity, delivery_date, replacement_date, expiry_date, inventory_item_id, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ISSUED')`,
      [id, input.employeeId, input.ppeType, input.quantity, input.deliveryDate,
       input.replacementDate || null, input.expiryDate || null, input.inventoryItemId || null]
    );
    if (input.inventoryItemId && input.quantity > 0) {
      const stock = this.db.query<{ product_id: string; stock: number }>(
        `SELECT product_id, COALESCE(SUM(quantity_m2), 0) AS stock FROM warehouse_stock WHERE product_id = ? GROUP BY product_id`,
        [input.inventoryItemId]
      )[0];
      if (stock) {
        if (stock.stock < input.quantity) {
          throw new Error(`الرصيد المخزني غير كافٍ لصرف مهمات الوقاية (المتاح: ${stock.stock}، المطلوب: ${input.quantity}).`);
        }
        this.db.run(
          `UPDATE warehouse_stock SET quantity_m2 = quantity_m2 - ? WHERE product_id = ?`,
          [input.quantity, input.inventoryItemId]
        );
      }
    }
    return this.getPpe(input.employeeId).find((p) => p.id === id)!;
  }

  static recordPpeReceipt(id: string, signature: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_ppe_records SET receipt_signature = ? WHERE id = ?`, [signature, id]);
  }

  static requestPpeReplacement(id: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_ppe_records SET status = 'REPLACEMENT_REQUESTED' WHERE id = ?`, [id]);
  }

  static returnPpe(id: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_ppe_records SET status = 'RETURNED' WHERE id = ?`, [id]);
  }
}
