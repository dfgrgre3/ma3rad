import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';

export type IncentiveType =
  | 'PRODUCTION'
  | 'QUALITY'
  | 'PRODUCTIVITY'
  | 'ATTENDANCE'
  | 'SHIFT'
  | 'TEAM_TARGET'
  | 'EXCELLENCE_BONUS'
  | 'MONTHLY_BONUS'
  | 'PROJECT_COMPLETION';

export const INCENTIVE_TYPE_LABELS: Record<IncentiveType, string> = {
  PRODUCTION: 'حافز إنتاج',
  QUALITY: 'حافز جودة',
  PRODUCTIVITY: 'حافز إنتاجية',
  ATTENDANCE: 'حافز انتظام',
  SHIFT: 'حافز وردية',
  TEAM_TARGET: 'حافز هدف جماعي',
  EXCELLENCE_BONUS: 'مكافأة تميز',
  MONTHLY_BONUS: 'مكافأة شهرية',
  PROJECT_COMPLETION: 'مكافأة إنجاز مشروع',
};

export type DistributionRule = 'EQUAL' | 'BY_HOURS' | 'BY_ROLE_WEIGHT' | 'BY_INDIVIDUAL_OUTPUT';

export interface IncentiveProgram {
  id: string;
  name: string;
  incentiveType: IncentiveType;
  period: string;
  targetDepartment: string;
  eligibleJobs: string;
  eligibilityConditions: string;
  calculationMethod: string;
  formulaExpression: string;
  maxLimit: number;
  disbursementBarriers: string;
  approvers: string;
  distributionRule: DistributionRule;
  startDate: string;
  endDate: string;
  status: 'DRAFT' | 'ACTIVE' | 'CLOSED';
  createdAt: string;
}

export interface IncentiveCalculation {
  id: string;
  programId: string;
  programName: string;
  shiftName: string;
  productionLine: string;
  targetUnits: number;
  actualUnits: number;
  goodUnits: number;
  rejectedUnits: number;
  qualityRate: number;
  downtimeMinutes: number;
  participantCount: number;
  totalAmount: number;
  perEmployeeAmount: number;
  status: 'CALCULATED' | 'REVIEWED' | 'SUPERVISOR_APPROVED' | 'PRODUCTION_APPROVED' | 'HR_APPROVED' | 'SENT_TO_PAYROLL';
  supervisorApprovedBy?: string | null;
  productionManagerApprovedBy?: string | null;
  hrApprovedBy?: string | null;
  payrollBatchId?: string | null;
  createdAt: string;
}

export interface BonusRecord {
  id: string;
  employeeId: string;
  employeeName: string;
  bonusType: string;
  reason: string;
  amount: number;
  grantingAuthority: string;
  dueDate: string;
  approvals: string;
  disbursementStatus: 'DRAFT' | 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED' | 'SENT_TO_PAYROLL' | 'PAID';
  payrollSentAt?: string | null;
  createdAt: string;
}

export class HrIncentivesService {
  private static db = DatabaseManager.getInstance();
  private static initialized = false;

  private static ensureTables(): void {
    if (this.initialized) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_incentive_programs (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        incentive_type TEXT NOT NULL,
        period TEXT NOT NULL,
        target_department TEXT,
        eligible_jobs TEXT,
        eligibility_conditions TEXT,
        calculation_method TEXT,
        formula_expression TEXT,
        max_limit REAL DEFAULT 0,
        disbursement_barriers TEXT,
        approvers TEXT,
        distribution_rule TEXT DEFAULT 'EQUAL',
        start_date TEXT NOT NULL,
        end_date TEXT NOT NULL,
        status TEXT DEFAULT 'ACTIVE',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_incentive_calculations (
        id TEXT PRIMARY KEY,
        program_id TEXT NOT NULL,
        program_name TEXT NOT NULL,
        shift_name TEXT,
        production_line TEXT,
        target_units REAL DEFAULT 0,
        actual_units REAL DEFAULT 0,
        good_units REAL DEFAULT 0,
        rejected_units REAL DEFAULT 0,
        quality_rate REAL DEFAULT 100,
        downtime_minutes REAL DEFAULT 0,
        participant_count INTEGER DEFAULT 1,
        total_amount REAL DEFAULT 0,
        per_employee_amount REAL DEFAULT 0,
        status TEXT DEFAULT 'CALCULATED',
        supervisor_approved_by TEXT,
        production_manager_approved_by TEXT,
        hr_approved_by TEXT,
        payroll_batch_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_bonuses (
        id TEXT PRIMARY KEY,
        employee_id TEXT NOT NULL,
        employee_name TEXT NOT NULL,
        bonus_type TEXT NOT NULL,
        reason TEXT,
        amount REAL DEFAULT 0,
        granting_authority TEXT,
        due_date TEXT NOT NULL,
        approvals TEXT,
        disbursement_status TEXT DEFAULT 'DRAFT',
        payroll_sent_at TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      )
    `);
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

  static evaluateFormula(
    formula: string,
    vars: { target: number; actual: number; good: number; rejected: number; quality: number; downtime: number },
    maxLimit: number
  ): number {
    try {
      const safe = formula
        .replace(/\btarget\b/gi, String(vars.target))
        .replace(/\bactual\b/gi, String(vars.actual))
        .replace(/\bgood\b/gi, String(vars.good))
        .replace(/\brejected\b/gi, String(vars.rejected))
        .replace(/\bquality\b/gi, String(vars.quality))
        .replace(/\bdowntime\b/gi, String(vars.downtime));
      if (!/^[0-9+\-*/().\s]+$/.test(safe)) return 0;
      const raw = Number(Function(`"use strict"; return (${safe});`)());
      if (!Number.isFinite(raw) || raw < 0) return 0;
      return maxLimit > 0 ? Math.min(raw, maxLimit) : Math.round(raw * 100) / 100;
    } catch {
      return 0;
    }
  }

  // Programs
  static getPrograms(): IncentiveProgram[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_incentive_programs ORDER BY created_at DESC`).map((r) => ({
      id: r.id,
      name: r.name,
      incentiveType: r.incentiveType,
      period: r.period,
      targetDepartment: r.targetDepartment || '',
      eligibleJobs: r.eligibleJobs || '',
      eligibilityConditions: r.eligibilityConditions || '',
      calculationMethod: r.calculationMethod || '',
      formulaExpression: r.formulaExpression || '(actual - target) * 2 * (quality / 100) - (downtime * 1.5)',
      maxLimit: Number(r.maxLimit) || 0,
      disbursementBarriers: r.disbursementBarriers || '',
      approvers: r.approvers || '',
      distributionRule: r.distributionRule || 'EQUAL',
      startDate: r.startDate,
      endDate: r.endDate,
      status: r.status || 'ACTIVE',
      createdAt: r.createdAt,
    }));
  }

  static createProgram(input: Omit<IncentiveProgram, 'id' | 'createdAt' | 'status'>): IncentiveProgram {
    this.requireManage();
    this.ensureTables();
    const id = `incp_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_incentive_programs (id, name, incentive_type, period, target_department, eligible_jobs, eligibility_conditions, calculation_method, formula_expression, max_limit, disbursement_barriers, approvers, distribution_rule, start_date, end_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
      [
        id, input.name, input.incentiveType, input.period, input.targetDepartment,
        input.eligibleJobs, input.eligibilityConditions, input.calculationMethod,
        input.formulaExpression, input.maxLimit, input.disbursementBarriers,
        input.approvers, input.distributionRule, input.startDate, input.endDate,
      ]
    );
    return this.getPrograms().find((p) => p.id === id)!;
  }

  static updateFormula(programId: string, formulaExpression: string): void {
    this.requireManage();
    this.ensureTables();
    this.db.run(`UPDATE hr_incentive_programs SET formula_expression = ? WHERE id = ?`, [formulaExpression, programId]);
  }

  // Calculations
  static getCalculations(): IncentiveCalculation[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_incentive_calculations ORDER BY created_at DESC`).map((r) => ({
      id: r.id,
      programId: r.programId,
      programName: r.programName,
      shiftName: r.shiftName || '',
      productionLine: r.productionLine || '',
      targetUnits: Number(r.targetUnits) || 0,
      actualUnits: Number(r.actualUnits) || 0,
      goodUnits: Number(r.goodUnits) || 0,
      rejectedUnits: Number(r.rejectedUnits) || 0,
      qualityRate: Number(r.qualityRate) || 100,
      downtimeMinutes: Number(r.downtimeMinutes) || 0,
      participantCount: Number(r.participantCount) || 1,
      totalAmount: Number(r.totalAmount) || 0,
      perEmployeeAmount: Number(r.perEmployeeAmount) || 0,
      status: r.status,
      supervisorApprovedBy: r.supervisorApprovedBy || null,
      productionManagerApprovedBy: r.productionManagerApprovedBy || null,
      hrApprovedBy: r.hrApprovedBy || null,
      payrollBatchId: r.payrollBatchId || null,
      createdAt: r.createdAt,
    }));
  }

  static createCalculation(input: {
    program: IncentiveProgram;
    shiftName: string;
    productionLine: string;
    targetUnits: number;
    actualUnits: number;
    goodUnits: number;
    rejectedUnits: number;
    qualityRate: number;
    downtimeMinutes: number;
    participantCount: number;
  }): IncentiveCalculation {
    this.requireManage();
    this.ensureTables();
    const totalAmount = this.evaluateFormula(
      input.program.formulaExpression,
      {
        target: input.targetUnits,
        actual: input.actualUnits,
        good: input.goodUnits,
        rejected: input.rejectedUnits,
        quality: input.qualityRate,
        downtime: input.downtimeMinutes,
      },
      input.program.maxLimit
    );
    const count = Math.max(1, input.participantCount);
    const perEmployeeAmount = Math.round((totalAmount / count) * 100) / 100;
    const id = `incc_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_incentive_calculations (id, program_id, program_name, shift_name, production_line, target_units, actual_units, good_units, rejected_units, quality_rate, downtime_minutes, participant_count, total_amount, per_employee_amount, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'CALCULATED')`,
      [
        id, input.program.id, input.program.name, input.shiftName, input.productionLine,
        input.targetUnits, input.actualUnits, input.goodUnits, input.rejectedUnits,
        input.qualityRate, input.downtimeMinutes, count, totalAmount, perEmployeeAmount,
      ]
    );
    return this.getCalculations().find((c) => c.id === id)!;
  }

  static advanceCalculationStatus(
    id: string,
    nextStatus: IncentiveCalculation['status']
  ): void {
    const actor = this.requireManage();
    this.ensureTables();
    if (nextStatus === 'SUPERVISOR_APPROVED') {
      this.db.run(`UPDATE hr_incentive_calculations SET status = ?, supervisor_approved_by = ? WHERE id = ?`, [nextStatus, actor.fullName, id]);
    } else if (nextStatus === 'PRODUCTION_APPROVED') {
      this.db.run(`UPDATE hr_incentive_calculations SET status = ?, production_manager_approved_by = ? WHERE id = ?`, [nextStatus, actor.fullName, id]);
    } else if (nextStatus === 'HR_APPROVED') {
      this.db.run(`UPDATE hr_incentive_calculations SET status = ?, hr_approved_by = ? WHERE id = ?`, [nextStatus, actor.fullName, id]);
    } else if (nextStatus === 'SENT_TO_PAYROLL') {
      const batchId = `pay_${uuidv4().slice(0, 8)}`;
      this.db.run(`UPDATE hr_incentive_calculations SET status = ?, payroll_batch_id = ? WHERE id = ?`, [nextStatus, batchId, id]);
    } else {
      this.db.run(`UPDATE hr_incentive_calculations SET status = ? WHERE id = ?`, [nextStatus, id]);
    }
  }

  // Bonuses (15.2)
  static getBonuses(): BonusRecord[] {
    this.requireView();
    this.ensureTables();
    return this.db.query<any>(`SELECT * FROM hr_bonuses ORDER BY created_at DESC`).map((r) => ({
      id: r.id,
      employeeId: r.employeeId,
      employeeName: r.employeeName,
      bonusType: r.bonusType,
      reason: r.reason || '',
      amount: Number(r.amount) || 0,
      grantingAuthority: r.grantingAuthority || '',
      dueDate: r.dueDate,
      approvals: r.approvals || '',
      disbursementStatus: r.disbursementStatus || 'DRAFT',
      payrollSentAt: r.payrollSentAt || null,
      createdAt: r.createdAt,
    }));
  }

  static createBonus(input: {
    employeeId: string;
    employeeName: string;
    bonusType: string;
    reason: string;
    amount: number;
    grantingAuthority: string;
    dueDate: string;
  }): BonusRecord {
    this.requireManage();
    this.ensureTables();
    const id = `bon_${uuidv4().replace(/-/g, '').slice(0, 12)}`;
    this.db.run(
      `INSERT INTO hr_bonuses (id, employee_id, employee_name, bonus_type, reason, amount, granting_authority, due_date, approvals, disbursement_status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'بانتظار الإرسال للموافقة', 'DRAFT')`,
      [id, input.employeeId, input.employeeName, input.bonusType, input.reason, input.amount, input.grantingAuthority, input.dueDate]
    );
    return this.getBonuses().find((b) => b.id === id)!;
  }

  static updateBonusStatus(id: string, status: BonusRecord['disbursementStatus']): void {
    const actor = this.requireManage();
    this.ensureTables();
    if (status === 'SENT_TO_PAYROLL') {
      this.db.run(
        `UPDATE hr_bonuses SET disbursement_status = ?, payroll_sent_at = ?, approvals = ? WHERE id = ?`,
        [status, new Date().toISOString(), `تم الإرسال للرواتب بواسطة ${actor.fullName}`, id]
      );
    } else if (status === 'APPROVED') {
      this.db.run(
        `UPDATE hr_bonuses SET disbursement_status = ?, approvals = ? WHERE id = ?`,
        [status, `معتمد بواسطة ${actor.fullName}`, id]
      );
    } else if (status === 'REJECTED') {
      this.db.run(
        `UPDATE hr_bonuses SET disbursement_status = ?, approvals = ? WHERE id = ?`,
        [status, `مرفوض بواسطة ${actor.fullName}`, id]
      );
    } else {
      this.db.run(`UPDATE hr_bonuses SET disbursement_status = ? WHERE id = ?`, [status, id]);
    }
  }
}
