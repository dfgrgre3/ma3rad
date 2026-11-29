import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { ModuleRegistryService } from '../config/ModuleRegistryService';
import { NotificationService } from '../notifications/NotificationService';

export type AdvanceStatus =
  | 'PENDING'
  | 'MANAGER_APPROVED'
  | 'HR_APPROVED'
  | 'FINANCE_APPROVED'
  | 'DISBURSED'
  | 'ACTIVE'
  | 'SETTLED'
  | 'CLOSED'
  | 'REJECTED';

export type InstallmentStatus = 'PENDING' | 'PAID' | 'DEFERRED';

export type LoanStatus = 'PENDING' | 'DISBURSED' | 'ACTIVE' | 'SETTLED' | 'CLOSED';

export interface HrAdvance {
  id: string;
  advanceNumber: string;
  employeeId: string;
  employeeName: string;
  requestDate: string;
  amount: number;
  reason: string;
  installmentsCount: number;
  installmentAmount: number;
  deductionStartDate: string;
  remainingBalance: number;
  status: AdvanceStatus;
  approvedBy: string | null;
  managerApprovedBy: string | null;
  hrApprovedBy: string | null;
  financeApprovedBy: string | null;
  disbursedAt: string | null;
  createdAt: string;
}

export interface HrAdvanceInstallment {
  id: string;
  advanceId: string;
  installmentNumber: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  status: InstallmentStatus;
  paidAt: string | null;
  payrollPeriod: string | null;
  notes: string | null;
}

export interface HrStaffLoan {
  id: string;
  loanNumber: string;
  employeeId: string;
  employeeName: string;
  principal: number;
  disbursementDate: string;
  termMonths: number;
  interestRate: number;
  totalWithInterest: number;
  installmentAmount: number;
  paidAmount: number;
  remainingBalance: number;
  status: LoanStatus;
  notes: string | null;
  createdAt: string;
}

export interface HrStaffLoanInstallment {
  id: string;
  loanId: string;
  installmentNumber: number;
  dueDate: string;
  principalPortion: number;
  interestPortion: number;
  amount: number;
  paidAmount: number;
  status: InstallmentStatus;
  paidAt: string | null;
  payrollPeriod: string | null;
}

export interface EmployeeAdvancesLoansSummary {
  employeeId: string;
  activeAdvancesCount: number;
  advancesRemaining: number;
  activeLoansCount: number;
  loansRemaining: number;
  totalOutstanding: number;
  monthlyInstallmentTotal: number;
}

const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;

const addMonths = (dateStr: string, months: number): string => {
  const base = new Date(`${dateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(base.getTime())) return dateStr;
  base.setMonth(base.getMonth() + months);
  return base.toISOString().slice(0, 10);
};

export class AdvancesLoansService {
  private static db = DatabaseManager.getInstance();
  private static schemaReady = false;

  private static ensureSchema(): void {
    if (this.schemaReady) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_advances (
        id TEXT PRIMARY KEY,
        advance_number TEXT NOT NULL UNIQUE,
        employee_id TEXT NOT NULL,
        employee_name TEXT NOT NULL,
        request_date TEXT NOT NULL,
        amount INTEGER NOT NULL,
        reason TEXT NOT NULL,
        installments_count INTEGER NOT NULL DEFAULT 1,
        installment_amount INTEGER NOT NULL,
        deduction_start_date TEXT NOT NULL,
        remaining_balance INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        approved_by TEXT,
        manager_approved_by TEXT,
        hr_approved_by TEXT,
        finance_approved_by TEXT,
        disbursed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_advance_installments (
        id TEXT PRIMARY KEY,
        advance_id TEXT NOT NULL,
        installment_number INTEGER NOT NULL,
        due_date TEXT NOT NULL,
        amount INTEGER NOT NULL,
        paid_amount INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PENDING',
        paid_at TEXT,
        payroll_period TEXT,
        notes TEXT
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_staff_loans (
        id TEXT PRIMARY KEY,
        loan_number TEXT NOT NULL UNIQUE,
        employee_id TEXT NOT NULL,
        employee_name TEXT NOT NULL,
        principal INTEGER NOT NULL,
        disbursement_date TEXT NOT NULL,
        term_months INTEGER NOT NULL,
        interest_rate REAL NOT NULL DEFAULT 0,
        total_with_interest INTEGER NOT NULL,
        installment_amount INTEGER NOT NULL,
        paid_amount INTEGER NOT NULL DEFAULT 0,
        remaining_balance INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        notes TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS hr_staff_loan_installments (
        id TEXT PRIMARY KEY,
        loan_id TEXT NOT NULL,
        installment_number INTEGER NOT NULL,
        due_date TEXT NOT NULL,
        principal_portion INTEGER NOT NULL,
        interest_portion INTEGER NOT NULL DEFAULT 0,
        amount INTEGER NOT NULL,
        paid_amount INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PENDING',
        paid_at TEXT,
        payroll_period TEXT
      )
    `);
    this.schemaReady = true;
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

  private static audit(actor: ReturnType<typeof AuthService.requireAuth>, action: string, recordId: string, values: unknown): void {
    this.db.run(
      `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, ?, 'HR', ?, ?)`,
      [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, action, recordId, JSON.stringify(values)]
    );
  }

  private static notify(title: string, message: string, refType: string, refId: string): void {
    try {
      new NotificationService().createNotification('SYSTEM', title, message, undefined, refType, refId);
    } catch {
      /* ignore notification failures */
    }
  }

  // =========================================================================
  // ADVANCES (السلف)
  // =========================================================================

  static getAdvances(employeeId?: string): HrAdvance[] {
    this.ensureSchema();
    this.requireView();
    const params: unknown[] = [];
    let where = '1 = 1';
    if (employeeId) {
      where = 'employee_id = ?';
      params.push(employeeId);
    }
    return this.db
      .query<any>(`SELECT * FROM hr_advances WHERE ${where} ORDER BY created_at DESC`, params)
      .map((r) => ({
        id: r.id,
        advanceNumber: r.advanceNumber,
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        requestDate: r.requestDate,
        amount: Number(r.amount) / 100 || 0,
        reason: r.reason,
        installmentsCount: Number(r.installmentsCount) || 1,
        installmentAmount: Number(r.installmentAmount) / 100 || 0,
        deductionStartDate: r.deductionStartDate,
        remainingBalance: Number(r.remainingBalance) / 100 || 0,
        status: r.status as AdvanceStatus,
        approvedBy: r.approvedBy || null,
        managerApprovedBy: r.managerApprovedBy || null,
        hrApprovedBy: r.hrApprovedBy || null,
        financeApprovedBy: r.financeApprovedBy || null,
        disbursedAt: r.disbursedAt || null,
        createdAt: r.createdAt,
      }));
  }

  static requestAdvance(input: {
    employeeId: string;
    employeeName: string;
    requestDate: string;
    amount: number;
    reason: string;
    installmentsCount: number;
    deductionStartDate: string;
  }): HrAdvance {
    this.ensureSchema();
    const actor = this.requireManage();
    const amount = Math.max(0, Number(input.amount) || 0);
    const count = Math.max(1, Math.floor(Number(input.installmentsCount) || 1));
    if (amount <= 0) throw new Error('قيمة السلفة يجب أن تكون أكبر من صفر.');
    if (!input.employeeId.trim()) throw new Error('يرجى تحديد الموظف.');

    const id = `adv_${uuidv4().replace(/-/g, '').slice(0, 14)}`;
    const seq = Math.floor(1000 + Math.random() * 9000);
    const advanceNumber = `ADV-${new Date().getFullYear()}-${seq}`;
    const installmentAmount = round2(amount / count);

    this.db.run(
      `INSERT INTO hr_advances (
        id, advance_number, employee_id, employee_name, request_date, amount, reason,
        installments_count, installment_amount, deduction_start_date, remaining_balance, status
      ) VALUES (?, ?, ?, ?, ?, ROUND(?*100), ?, ?, ROUND(?*100), ?, ROUND(?*100), 'PENDING')`,
      [
        id,
        advanceNumber,
        input.employeeId.trim(),
        input.employeeName.trim() || input.employeeId.trim(),
        input.requestDate,
        amount,
        input.reason.trim() || 'سلفة شخصية',
        count,
        installmentAmount,
        input.deductionStartDate,
        amount,
      ]
    );

    this.audit(actor, 'طلب سلفة', id, { advanceNumber, amount, count });
    this.notify('طلب سلفة جديد', `تم تقديم طلب سلفة رقم ${advanceNumber} للموظف ${input.employeeName} بقيمة ${amount}`, 'HR_ADVANCE', id);
    return this.getAdvances(input.employeeId).find((a) => a.id === id)!;
  }

  static approveManager(id: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    this.db.run(
      `UPDATE hr_advances SET status = 'MANAGER_APPROVED', manager_approved_by = ?, approved_by = ? WHERE id = ? AND status = 'PENDING'`,
      [actor.fullName, actor.fullName, id]
    );
    this.audit(actor, 'موافقة المدير على السلفة', id, {});
  }

  static approveHr(id: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    this.db.run(
      `UPDATE hr_advances SET status = 'HR_APPROVED', hr_approved_by = ?, approved_by = ? WHERE id = ? AND status IN ('PENDING', 'MANAGER_APPROVED')`,
      [actor.fullName, actor.fullName, id]
    );
    this.audit(actor, 'موافقة HR على السلفة', id, {});
  }

  static approveFinance(id: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    this.db.run(
      `UPDATE hr_advances SET status = 'FINANCE_APPROVED', finance_approved_by = ?, approved_by = ? WHERE id = ? AND status IN ('PENDING', 'MANAGER_APPROVED', 'HR_APPROVED')`,
      [actor.fullName, actor.fullName, id]
    );
    this.audit(actor, 'موافقة المالية على السلفة', id, {});
  }

  static disburseAdvance(id: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    const adv = this.getAdvances().find((a) => a.id === id);
    if (!adv) throw new Error('السلفة غير موجودة.');
    if (adv.disbursedAt) throw new Error('تم صرف هذه السلفة مسبقاً.');

    const now = new Date().toISOString().slice(0, 10);
    this.db.run(
      `UPDATE hr_advances SET status = 'ACTIVE', disbursed_at = ? WHERE id = ?`,
      [now, id]
    );

    // Generate installments if not yet generated
    const existing = this.getAdvanceInstallments(id);
    if (existing.length === 0) {
      let remaining = adv.amount;
      for (let i = 0; i < adv.installmentsCount; i++) {
        const amt = i === adv.installmentsCount - 1 ? round2(remaining) : Math.min(adv.installmentAmount, round2(remaining));
        remaining = round2(remaining - amt);
        const dueDate = addMonths(adv.deductionStartDate, i);
        this.db.run(
          `INSERT INTO hr_advance_installments (id, advance_id, installment_number, due_date, amount) VALUES (?, ?, ?, ?, ROUND(?*100))`,
          [`advi_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, i + 1, dueDate, amt]
        );
      }
    }

    // Post to Finance / Treasury Ledger
    try {
      postLedgerEntry(this.db as any, {
        date: now,
        createdBy: actor.id,
        description: `صرف سلفة موظف ${adv.advanceNumber} - ${adv.employeeName}`,
        referenceType: 'HR_ADVANCE_DISBURSEMENT',
        referenceId: id,
        lines: [
          { accountCode: '1120', debit: adv.amount, credit: 0 },
          { accountCode: '1110', debit: 0, credit: adv.amount },
        ],
      });
    } catch {
      /* ledger optional in some test setups */
    }

    this.audit(actor, 'صرف سلفة', id, { amount: adv.amount });
    this.notify('صرف سلفة', `تم صرف السلفة ${adv.advanceNumber} بقيمة ${adv.amount} للموظف ${adv.employeeName}`, 'HR_ADVANCE', id);
  }

  static getAdvanceInstallments(advanceId: string): HrAdvanceInstallment[] {
    this.ensureSchema();
    this.requireView();
    return this.db
      .query<any>(`SELECT * FROM hr_advance_installments WHERE advance_id = ? ORDER BY installment_number ASC`, [advanceId])
      .map((r) => ({
        id: r.id,
        advanceId: r.advanceId,
        installmentNumber: Number(r.installmentNumber) || 1,
        dueDate: r.dueDate,
        amount: Number(r.amount) / 100 || 0,
        paidAmount: Number(r.paidAmount) / 100 || 0,
        status: r.status as InstallmentStatus,
        paidAt: r.paidAt || null,
        payrollPeriod: r.payrollPeriod || null,
        notes: r.notes || null,
      }));
  }

  static recordAdvanceInstallment(advanceId: string, installmentId?: string, payrollPeriod?: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    const installments = this.getAdvanceInstallments(advanceId);
    const target = installmentId
      ? installments.find((i) => i.id === installmentId)
      : installments.find((i) => i.status === 'PENDING' || i.status === 'DEFERRED');
    if (!target) throw new Error('لا يوجد قسط مستحق للتسجيل.');
    if (target.status === 'PAID') throw new Error('هذا القسط مسدد بالفعل.');

    const now = new Date().toISOString().slice(0, 10);
    this.db.run(
      `UPDATE hr_advance_installments SET status = 'PAID', paid_amount = amount, paid_at = ?, payroll_period = ? WHERE id = ?`,
      [now, payrollPeriod || null, target.id]
    );

    const adv = this.getAdvances().find((a) => a.id === advanceId);
    if (adv) {
      const newRemaining = Math.max(0, round2(adv.remainingBalance - target.amount));
      const newStatus: AdvanceStatus = newRemaining <= 0 ? 'SETTLED' : 'ACTIVE';
      this.db.run(`UPDATE hr_advances SET remaining_balance = ROUND(?*100), status = ? WHERE id = ?`, [newRemaining, newStatus, advanceId]);
    }
    this.audit(actor, 'تسجيل قسط سلفة', advanceId, { installmentId: target.id, amount: target.amount });
  }

  static deferAdvanceInstallment(advanceId: string, installmentId?: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    const installments = this.getAdvanceInstallments(advanceId);
    const target = installmentId
      ? installments.find((i) => i.id === installmentId)
      : installments.find((i) => i.status === 'PENDING');
    if (!target) throw new Error('لا يوجد قسط متاح للتأجيل.');

    const nextDue = addMonths(target.dueDate, 1);
    this.db.run(
      `UPDATE hr_advance_installments SET status = 'DEFERRED', due_date = ?, notes = 'تم التأجيل شهراً' WHERE id = ?`,
      [nextDue, target.id]
    );
    this.audit(actor, 'تأجيل قسط سلفة', advanceId, { installmentId: target.id, nextDue });
  }

  static earlySettleAdvance(advanceId: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    const now = new Date().toISOString().slice(0, 10);
    this.db.run(
      `UPDATE hr_advance_installments SET status = 'PAID', paid_amount = amount, paid_at = ?, notes = 'تسوية مبكرة' WHERE advance_id = ? AND status != 'PAID'`,
      [now, advanceId]
    );
    this.db.run(`UPDATE hr_advances SET remaining_balance = 0, status = 'SETTLED' WHERE id = ?`, [advanceId]);
    this.audit(actor, 'تسوية مبكرة للسلفة', advanceId, {});
  }

  static closeAdvance(advanceId: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    this.db.run(`UPDATE hr_advances SET status = 'CLOSED' WHERE id = ?`, [advanceId]);
    this.audit(actor, 'إنهاء السلفة', advanceId, {});
  }

  // =========================================================================
  // LOANS (القروض)
  // =========================================================================

  static getLoans(employeeId?: string): HrStaffLoan[] {
    this.ensureSchema();
    this.requireView();
    const params: unknown[] = [];
    let where = '1 = 1';
    if (employeeId) {
      where = 'employee_id = ?';
      params.push(employeeId);
    }
    return this.db
      .query<any>(`SELECT * FROM hr_staff_loans WHERE ${where} ORDER BY created_at DESC`, params)
      .map((r) => ({
        id: r.id,
        loanNumber: r.loanNumber,
        employeeId: r.employeeId,
        employeeName: r.employeeName,
        principal: Number(r.principal) / 100 || 0,
        disbursementDate: r.disbursementDate,
        termMonths: Number(r.termMonths) || 12,
        interestRate: Number(r.interestRate) || 0,
        totalWithInterest: Number(r.totalWithInterest) / 100 || 0,
        installmentAmount: Number(r.installmentAmount) / 100 || 0,
        paidAmount: Number(r.paidAmount) / 100 || 0,
        remainingBalance: Number(r.remainingBalance) / 100 || 0,
        status: r.status as LoanStatus,
        notes: r.notes || null,
        createdAt: r.createdAt,
      }));
  }

  static createLoan(input: {
    employeeId: string;
    employeeName: string;
    principal: number;
    disbursementDate: string;
    termMonths: number;
    interestRate?: number;
    notes?: string;
  }): HrStaffLoan {
    this.ensureSchema();
    const actor = this.requireManage();
    const principal = Math.max(0, Number(input.principal) || 0);
    const termMonths = Math.max(1, Math.floor(Number(input.termMonths) || 1));
    const interestRate = Math.max(0, Number(input.interestRate) || 0);
    if (principal <= 0) throw new Error('قيمة القرض يجب أن تكون أكبر من صفر.');
    if (!input.employeeId.trim()) throw new Error('يرجى تحديد الموظف.');

    const totalInterest = round2(principal * (interestRate / 100));
    const totalWithInterest = round2(principal + totalInterest);
    const installmentAmount = round2(totalWithInterest / termMonths);

    const id = `ln_${uuidv4().replace(/-/g, '').slice(0, 14)}`;
    const seq = Math.floor(1000 + Math.random() * 9000);
    const loanNumber = `LN-${new Date().getFullYear()}-${seq}`;

    this.db.run(
      `INSERT INTO hr_staff_loans (
        id, loan_number, employee_id, employee_name, principal, disbursement_date,
        term_months, interest_rate, total_with_interest, installment_amount,
        paid_amount, remaining_balance, status, notes
      ) VALUES (?, ?, ?, ?, ROUND(?*100), ?, ?, ?, ROUND(?*100), ROUND(?*100), 0, ROUND(?*100), 'ACTIVE', ?)`,
      [
        id,
        loanNumber,
        input.employeeId.trim(),
        input.employeeName.trim() || input.employeeId.trim(),
        principal,
        input.disbursementDate,
        termMonths,
        interestRate,
        totalWithInterest,
        installmentAmount,
        totalWithInterest,
        input.notes || null,
      ]
    );

    // Generate installment schedule
    let remPrincipal = principal;
    let remInterest = totalInterest;
    const basePrincipal = round2(principal / termMonths);
    const baseInterest = round2(totalInterest / termMonths);

    for (let i = 0; i < termMonths; i++) {
      const pPortion = i === termMonths - 1 ? round2(remPrincipal) : Math.min(basePrincipal, round2(remPrincipal));
      const iPortion = i === termMonths - 1 ? round2(remInterest) : Math.min(baseInterest, round2(remInterest));
      remPrincipal = round2(remPrincipal - pPortion);
      remInterest = round2(remInterest - iPortion);
      const amt = round2(pPortion + iPortion);
      const dueDate = addMonths(input.disbursementDate, i + 1);
      this.db.run(
        `INSERT INTO hr_staff_loan_installments (
          id, loan_id, installment_number, due_date, principal_portion, interest_portion, amount
        ) VALUES (?, ?, ?, ?, ROUND(?*100), ROUND(?*100), ROUND(?*100))`,
        [`lni_${uuidv4().replace(/-/g, '').slice(0, 12)}`, id, i + 1, dueDate, pPortion, iPortion, amt]
      );
    }

    try {
      postLedgerEntry(this.db as any, {
        date: input.disbursementDate,
        createdBy: actor.id,
        description: `صرف قرض موظف ${loanNumber} - ${input.employeeName}`,
        referenceType: 'HR_LOAN_DISBURSEMENT',
        referenceId: id,
        lines: [
          { accountCode: '1120', debit: principal, credit: 0 },
          { accountCode: '1110', debit: 0, credit: principal },
        ],
      });
    } catch {
      /* ignore */
    }

    this.audit(actor, 'إنشاء وصرف قرض موظف', id, { loanNumber, principal, termMonths, interestRate });
    this.notify('قرض موظف جديد', `تم إنشاء وصرف قرض رقم ${loanNumber} للموظف ${input.employeeName} بقيمة ${principal}`, 'HR_LOAN', id);
    return this.getLoans(input.employeeId).find((l) => l.id === id)!;
  }

  static getLoanInstallments(loanId: string): HrStaffLoanInstallment[] {
    this.ensureSchema();
    this.requireView();
    return this.db
      .query<any>(`SELECT * FROM hr_staff_loan_installments WHERE loan_id = ? ORDER BY installment_number ASC`, [loanId])
      .map((r) => ({
        id: r.id,
        loanId: r.loanId,
        installmentNumber: Number(r.installmentNumber) || 1,
        dueDate: r.dueDate,
        principalPortion: Number(r.principalPortion) / 100 || 0,
        interestPortion: Number(r.interestPortion) / 100 || 0,
        amount: Number(r.amount) / 100 || 0,
        paidAmount: Number(r.paidAmount) / 100 || 0,
        status: r.status as InstallmentStatus,
        paidAt: r.paidAt || null,
        payrollPeriod: r.payrollPeriod || null,
      }));
  }

  static recordLoanInstallment(loanId: string, installmentId?: string, payrollPeriod?: string): void {
    this.ensureSchema();
    const actor = this.requireManage();
    const installments = this.getLoanInstallments(loanId);
    const target = installmentId
      ? installments.find((i) => i.id === installmentId)
      : installments.find((i) => i.status === 'PENDING' || i.status === 'DEFERRED');
    if (!target) throw new Error('لا يوجد قسط مستحق للتسجيل.');
    if (target.status === 'PAID') throw new Error('هذا القسط مسدد بالفعل.');

    const now = new Date().toISOString().slice(0, 10);
    this.db.run(
      `UPDATE hr_staff_loan_installments SET status = 'PAID', paid_amount = amount, paid_at = ?, payroll_period = ? WHERE id = ?`,
      [now, payrollPeriod || null, target.id]
    );

    const loan = this.getLoans().find((l) => l.id === loanId);
    if (loan) {
      const newPaid = round2(loan.paidAmount + target.amount);
      const newRemaining = Math.max(0, round2(loan.remainingBalance - target.amount));
      const newStatus: LoanStatus = newRemaining <= 0 ? 'SETTLED' : 'ACTIVE';
      this.db.run(
        `UPDATE hr_staff_loans SET paid_amount = ROUND(?*100), remaining_balance = ROUND(?*100), status = ? WHERE id = ?`,
        [newPaid, newRemaining, newStatus, loanId]
      );
    }
    this.audit(actor, 'تسجيل قسط قرض', loanId, { installmentId: target.id, amount: target.amount });
  }

  // =========================================================================
  // INTEGRATION HELPERS (Payroll, Employee Profile, End of Service)
  // =========================================================================

  static getEmployeeOutstandingSummary(employeeId: string): EmployeeAdvancesLoansSummary {
    this.ensureSchema();
    const advances = this.getAdvances(employeeId).filter((a) => !['SETTLED', 'CLOSED', 'REJECTED'].includes(a.status));
    const loans = this.getLoans(employeeId).filter((l) => !['SETTLED', 'CLOSED'].includes(l.status));

    const advancesRemaining = round2(advances.reduce((s, a) => s + a.remainingBalance, 0));
    const loansRemaining = round2(loans.reduce((s, l) => s + l.remainingBalance, 0));
    const monthlyInstallmentTotal = round2(
      advances.reduce((s, a) => s + a.installmentAmount, 0) +
      loans.reduce((s, l) => s + l.installmentAmount, 0)
    );

    return {
      employeeId,
      activeAdvancesCount: advances.length,
      advancesRemaining,
      activeLoansCount: loans.length,
      loansRemaining,
      totalOutstanding: round2(advancesRemaining + loansRemaining),
      monthlyInstallmentTotal,
    };
  }
}
