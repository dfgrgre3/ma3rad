import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { v4 as uuidv4 } from 'uuid';
import { postLedgerEntry } from '../../../database/repositories/ledger';
import { localDateString } from '../../../utils/shared/date';
import { AuthService } from '../auth/AuthService';
import { BranchAccessService } from '../auth/BranchAccessService';
import { PermissionService } from '../auth/PermissionService';

// ── Treasury & Banks (page 60) ───────────────────────────────────────────────
// Read-side aggregation: bank accounts with live GL balances, unified money
// movements (receipts/payments), pending cheques, and bank-to-bank transfers
// detected from posted journal lines hitting two bank GL accounts.

export interface TreasuryAccount {
  id: string;
  accountName: string;
  bankName: string;
  accountNumber: string;
  iban: string | null;
  currency: string;
  glAccountId: string;
  glAccountCode: string | null;
  glAccountName: string | null;
  bookBalance: number;
  isActive: boolean;
}

export interface MoneyMovement {
  id: string;
  date: string;
  type: 'RECEIPT' | 'PAYMENT';
  source: 'CUSTOMER' | 'SUPPLIER' | 'EXPENSE' | 'OTHER';
  partyName: string;
  reference: string;
  description: string;
  amount: number;
  paymentType: string;
  accountId: string | null;
}

export interface PendingCheque {
  id: string;
  chequeNumber: string;
  type: 'RECEIVED' | 'ISSUED';
  partyName: string;
  bankName: string | null;
  amount: number;
  dueDate: string;
  status: string;
  daysToDue: number;
}

export interface BankTransfer {
  id: string;
  date: string;
  fromAccount: string;
  toAccount: string;
  amount: number;
  description: string;
}

export interface TreasurySummary {
  totalBankBalance: number;
  cashRegistersBalance: number;
  receipts30d: number;
  payments30d: number;
  pendingChequesCount: number;
  pendingChequesAmount: number;
  overdueChequesCount: number;
}

export type TreasuryKind = 'REGISTER' | 'BANK';
export type TreasuryOperationType = 'DEPOSIT' | 'WITHDRAW' | 'TRANSFER' | 'ADJUSTMENT';

export interface TreasuryOperationInput {
  type: TreasuryOperationType;
  date?: string;
  fromKind?: TreasuryKind;
  fromId?: string;
  toKind?: TreasuryKind;
  toId?: string;
  /** DEPOSIT / WITHDRAW / TRANSFER amount. */
  amount?: number;
  /** ADJUSTMENT: the counted/actual balance of the account (from*). */
  actualBalance?: number;
  /** ADJUSTMENT: offset account code (e.g. an expense for a shortage). */
  counterAccountCode?: string;
  notes?: string;
}

export interface TreasuryStatementRow {
  id: string;
  date: string;
  kind: string;
  description: string;
  reference: string;
  incoming: number;
  outgoing: number;
}

export interface TreasuryStatement {
  rows: TreasuryStatementRow[];
  totalIn: number;
  totalOut: number;
}

const CASH_GL_CODE = '1101';
const r2 = (n: number) => Math.round(n * 100) / 100;

export class TreasuryService {
  private db = DatabaseManager.getInstance();
  private branchAccess = new BranchAccessService();

  private requireManage() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'cashier.manage');
    return actor;
  }

  public addCashRegister(input: { name: string; branchId?: string | null }): string {
    const actor = this.requireManage();
    const name = input.name.trim();
    if (!name) throw new Error('اسم الخزينة مطلوب.');
    if (this.db.query('SELECT id FROM cash_registers WHERE name = ?', [name]).length) throw new Error('اسم الخزينة مستخدم بالفعل.');
    const branchId = input.branchId || this.branchAccess.getDefaultAccessibleBranchId(actor);
    const id = `cr_${uuidv4().substring(0, 8)}`;
    this.db.run(
      `INSERT INTO cash_registers (id, name, current_balance, is_default, is_active, branch_id) VALUES (?, ?, 0, 0, 1, ?)`,
      [id, name, branchId]
    );
    return id;
  }

  private accountInfo(kind: TreasuryKind, id: string, actor: ReturnType<typeof AuthService.requireAuth>) {
    if (kind === 'REGISTER') {
      const row = this.db.query<any>(`SELECT id, name, current_balance / 100.0 AS balance FROM cash_registers WHERE id = ? AND is_active = 1`, [id])[0];
      if (!row) throw new Error('الخزينة غير موجودة أو موقوفة.');
      this.branchAccess.requireRegisterAccess(id, actor);
      return { kind, id, name: String(row.name), balance: Number(row.balance), glCode: CASH_GL_CODE };
    }
    const row = this.db.query<any>(
      `SELECT ba.id, ba.account_name AS name, ba.current_balance / 100.0 AS balance, gl.code AS glCode
       FROM bank_accounts ba LEFT JOIN chart_of_accounts gl ON gl.id = ba.gl_account_id WHERE ba.id = ? AND ba.is_active = 1`, [id]
    )[0];
    if (!row?.glCode) throw new Error('الحساب البنكي غير موجود أو غير مرتبط بحساب محاسبي.');
    return { kind, id, name: String(row.name), balance: Number(row.balance), glCode: String(row.glCode) };
  }

  /** Deposit (register → bank), withdrawal (bank → register), transfer (same kind) or balance adjustment. */
  public recordOperation(input: TreasuryOperationInput): { id: string; operationNumber: string } {
    const actor = this.requireManage();
    const date = input.date || localDateString();
    const notes = input.notes?.trim() || '';
    const balanceSql = (kind: TreasuryKind) => (kind === 'REGISTER'
      ? 'UPDATE cash_registers SET current_balance = current_balance + ROUND(? * 100) WHERE id = ?'
      : 'UPDATE bank_accounts SET current_balance = current_balance + ROUND(? * 100), updated_at = CURRENT_TIMESTAMP WHERE id = ?');

    let from: ReturnType<TreasuryService['accountInfo']> | null = null;
    let to: ReturnType<TreasuryService['accountInfo']> | null = null;
    let amount = r2(Number(input.amount ?? 0));
    let adjustDelta = 0;
    let lines: Array<{ accountCode: string; debit: number; credit: number }> = [];

    if (input.type === 'ADJUSTMENT') {
      if (!input.fromKind || !input.fromId) throw new Error('اختر الحساب المراد تسويته.');
      if (!notes) throw new Error('اكتب سبب التسوية.');
      if (!input.counterAccountCode) throw new Error('اختر الحساب المقابل للتسوية.');
      const counter = this.db.query<any>(`SELECT code FROM chart_of_accounts WHERE code = ? AND is_active = 1`, [input.counterAccountCode])[0];
      if (!counter) throw new Error('الحساب المقابل غير موجود أو موقوف.');
      from = this.accountInfo(input.fromKind, input.fromId, actor);
      adjustDelta = r2(Number(input.actualBalance) - from.balance);
      if (!Number.isFinite(adjustDelta) || adjustDelta === 0) throw new Error('لا يوجد فرق بين الرصيد الدفتري والفعلي.');
      amount = Math.abs(adjustDelta);
      lines = adjustDelta > 0
        ? [{ accountCode: from.glCode, debit: amount, credit: 0 }, { accountCode: input.counterAccountCode, debit: 0, credit: amount }]
        : [{ accountCode: input.counterAccountCode, debit: amount, credit: 0 }, { accountCode: from.glCode, debit: 0, credit: amount }];
    } else {
      if (!(amount > 0)) throw new Error('المبلغ يجب أن يكون أكبر من الصفر.');
      if (!input.fromKind || !input.fromId || !input.toKind || !input.toId) throw new Error('حدد الحساب المحوَّل منه وإليه.');
      if (input.fromKind === input.toKind && input.fromId === input.toId) throw new Error('لا يمكن التحويل لنفس الحساب.');
      if (input.type === 'DEPOSIT' && !(input.fromKind === 'REGISTER' && input.toKind === 'BANK')) throw new Error('الإيداع من خزينة إلى حساب بنكي.');
      if (input.type === 'WITHDRAW' && !(input.fromKind === 'BANK' && input.toKind === 'REGISTER')) throw new Error('السحب من حساب بنكي إلى خزينة.');
      if (input.type === 'TRANSFER' && input.fromKind !== input.toKind) throw new Error('التحويل بين حسابين من نفس النوع؛ استخدم الإيداع أو السحب بين الخزينة والبنك.');
      from = this.accountInfo(input.fromKind, input.fromId, actor);
      to = this.accountInfo(input.toKind, input.toId, actor);
      if (from.balance < amount) throw new Error(`رصيد «${from.name}» (${from.balance}) لا يكفي لهذه العملية.`);
      if (from.glCode !== to.glCode) {
        lines = [{ accountCode: to.glCode, debit: amount, credit: 0 }, { accountCode: from.glCode, debit: 0, credit: amount }];
      }
    }

    const id = `top_${uuidv4().substring(0, 8)}`;
    let operationNumber = '';
    this.db.executeTransaction((tx) => {
      operationNumber = tx.nextNumber('TRS');
      let journalId: string | null = null;
      if (lines.length > 0) {
        journalId = postLedgerEntry(tx.getDatabase(), {
          date, description: notes || `${input.type} ${operationNumber}`, referenceType: 'TREASURY_OPERATION', referenceId: id,
          createdBy: actor.id, lines,
        });
      }
      if (input.type === 'ADJUSTMENT' && from) {
        tx.run(balanceSql(from.kind), [adjustDelta, from.id]);
      } else if (from && to) {
        tx.run(balanceSql(from.kind), [-amount, from.id]);
        tx.run(balanceSql(to.kind), [amount, to.id]);
      }
      tx.run(
        `INSERT INTO treasury_operations (id, operation_number, type, date, from_kind, from_id, to_kind, to_id, amount,
           counter_account_code, notes, journal_entry_id, created_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ROUND(? * 100), ?, ?, ?, ?)`,
        [id, operationNumber, input.type, date, from?.kind ?? null, from?.id ?? null, to?.kind ?? null, to?.id ?? null,
          input.type === 'ADJUSTMENT' ? adjustDelta : amount, input.counterAccountCode ?? null, notes || null, journalId, actor.id]
      );
      tx.run(
        `INSERT INTO audit_logs (id, user_id, user_name, action, module, record_id, new_values) VALUES (?, ?, ?, ?, 'TREASURY', ?, ?)`,
        [`aud_${uuidv4().substring(0, 8)}`, actor.id, actor.fullName, `عملية خزينة ${input.type}`, id, JSON.stringify({ operationNumber, amount, adjustDelta })]
      );
    }, { immediatePersist: true, durableSync: true });
    return { id, operationNumber };
  }

  /**
   * Recorded movements of one cash register or bank account: treasury operations
   * (deposit / withdrawal / transfer / adjustment) plus, for registers, shift cash in/out and cash expenses.
   */
  public getAccountStatement(kind: TreasuryKind, accountId: string, from: string, to: string): TreasuryStatement {
    const actor = this.actor();
    if (kind === 'REGISTER') this.branchAccess.requireRegisterAccess(accountId, actor);
    const rows: TreasuryStatementRow[] = [];
    const typeLabel: Record<string, string> = { DEPOSIT: 'إيداع', WITHDRAW: 'سحب', TRANSFER: 'تحويل', ADJUSTMENT: 'تسوية' };
    const ops = this.db.query<any>(
      `SELECT id, operation_number AS number, type, date, from_kind AS fromKind, from_id AS fromId, to_id AS toId, amount / 100.0 AS amount, notes
       FROM treasury_operations WHERE date BETWEEN ? AND ? AND ((from_kind = ? AND from_id = ?) OR (to_kind = ? AND to_id = ?)) ORDER BY date, created_at`,
      [from, to, kind, accountId, kind, accountId]
    );
    for (const o of ops) {
      const outgoingSide = o.fromKind === kind && o.fromId === accountId;
      const signed = o.type === 'ADJUSTMENT' ? Number(o.amount) : (outgoingSide ? -Number(o.amount) : Number(o.amount));
      rows.push({ id: o.id, date: o.date, kind: typeLabel[o.type] ?? o.type, description: o.notes || '', reference: o.number,
        incoming: signed > 0 ? signed : 0, outgoing: signed < 0 ? -signed : 0 });
    }
    if (kind === 'REGISTER') {
      const moves = this.db.query<any>(
        `SELECT id, direction, amount / 100.0 AS amount, notes, substr(created_at, 1, 10) AS date, counter_kind AS counterKind FROM cash_movements
         WHERE register_id = ? AND substr(created_at, 1, 10) BETWEEN ? AND ?`, [accountId, from, to]);
      for (const m of moves) rows.push({ id: m.id, date: m.date, kind: m.counterKind === 'DEPOSIT' ? (m.direction === 'IN' ? 'عربون حجز (استلام)' : 'عربون حجز (استرداد)') : m.direction === 'IN' ? 'عهدة/إيداع بالوردية' : 'سحب بالوردية', description: m.notes || '', reference: '',
        incoming: m.direction === 'IN' ? Number(m.amount) : 0, outgoing: m.direction === 'OUT' ? Number(m.amount) : 0 });
      const exps = this.db.query<any>(
        `SELECT id, date, description, expense_number AS number, amount / 100.0 AS amount FROM expenses
         WHERE register_id = ? AND payment_type = 'CASH' AND date BETWEEN ? AND ?`, [accountId, from, to]);
      for (const e of exps) rows.push({ id: e.id, date: e.date, kind: 'مصروف نقدي', description: e.description || '', reference: e.number || '', incoming: 0, outgoing: Number(e.amount) });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date));
    return { rows, totalIn: r2(rows.reduce((s, r) => s + r.incoming, 0)), totalOut: r2(rows.reduce((s, r) => s + r.outgoing, 0)) };
  }

  private actor() {
    return AuthService.requireAuth();
  }

  private num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }

  public getBankAccounts(): TreasuryAccount[] {
    this.actor();
    return this.db.query<any>(`
      SELECT ba.*, gl.code AS gl_code, gl.name AS gl_name
      FROM bank_accounts ba
      LEFT JOIN chart_of_accounts gl ON gl.id = ba.gl_account_id
      WHERE ba.is_active = 1
      ORDER BY ba.account_name`).map((r) => ({
        id: String(r.id), accountName: String(r.account_name ?? ''),
        bankName: String(r.bank_name ?? ''), accountNumber: String(r.account_number ?? ''),
        iban: r.iban ?? null, currency: String(r.currency ?? 'EGP'),
        glAccountId: String(r.gl_account_id ?? ''),
        glAccountCode: r.gl_code ?? null, glAccountName: r.gl_name ?? null,
        bookBalance: this.num(r.current_balance) / 100,
        isActive: !!r.is_active,
      }));
  }

  public getMoneyMovements(from: string, to: string): MoneyMovement[] {
    this.actor();
    const movements: MoneyMovement[] = [];

    const receipts = this.db.query<any>(`
      SELECT cp.id, cp.receipt_number, cp.date, cp.amount / 100.0 AS amount, cp.payment_type,
        cp.notes, c.name AS party_name, cr.name AS account_name
      FROM customer_payments cp
      JOIN customers c ON c.id = cp.customer_id
      LEFT JOIN cash_registers cr ON cr.id = cp.register_id
      WHERE cp.date BETWEEN ? AND ?
      ORDER BY cp.date DESC LIMIT 400`, [from, to]);
    for (const r of receipts) {
      movements.push({
        id: `cp-${r.id}`, date: String(r.date ?? ''), type: 'RECEIPT', source: 'CUSTOMER',
        partyName: String(r.party_name ?? ''), reference: String(r.receipt_number ?? ''),
        description: r.notes ?? 'تحصيل من عميل', amount: this.num(r.amount),
        paymentType: String(r.payment_type ?? ''), accountId: null,
      });
    }

    const payments = this.db.query<any>(`
      SELECT sp.id, sp.receipt_number, sp.date, sp.amount / 100.0 AS amount, sp.payment_type,
        sp.notes, s.name AS party_name
      FROM supplier_payments sp JOIN suppliers s ON s.id = sp.supplier_id
      WHERE sp.date BETWEEN ? AND ?
      ORDER BY sp.date DESC LIMIT 400`, [from, to]);
    for (const r of payments) {
      movements.push({
        id: `sp-${r.id}`, date: String(r.date ?? ''), type: 'PAYMENT', source: 'SUPPLIER',
        partyName: String(r.party_name ?? ''), reference: String(r.receipt_number ?? ''),
        description: r.notes ?? 'دفعة لمورد', amount: this.num(r.amount),
        paymentType: String(r.payment_type ?? ''), accountId: null,
      });
    }

    const expenses = this.db.query<any>(`
      SELECT e.id, e.date, e.amount / 100.0 AS amount, e.description, e.category, e.recipient,
        e.payment_type, cr.name AS account_name
      FROM expenses e
      LEFT JOIN cash_registers cr ON cr.id = e.register_id
      WHERE e.date BETWEEN ? AND ?
      ORDER BY e.date DESC LIMIT 400`, [from, to]);
    for (const r of expenses) {
      movements.push({
        id: `ex-${r.id}`, date: String(r.date ?? ''), type: 'PAYMENT', source: 'EXPENSE',
        partyName: String(r.recipient ?? r.category ?? 'مصروف'), reference: `EXP-${String(r.id).slice(0, 8)}`,
        description: String(r.description ?? ''), amount: this.num(r.amount),
        paymentType: String(r.payment_type ?? ''), accountId: null,
      });
    }

    return movements.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 500);
  }

  public getPendingCheques(): PendingCheque[] {
    this.actor();
    const today = new Date().toISOString().slice(0, 10);
    return this.db.query<any>(`
      SELECT id, cheque_number, type, party_name, bank_name, amount, due_date, status
      FROM cheques WHERE status IN ('PENDING','DEPOSITED','RE_PRESENTED')
      ORDER BY due_date`).map((r) => {
        const due = String(r.due_date ?? '').slice(0, 10);
        const days = Math.floor((new Date(due).getTime() - new Date(today).getTime()) / 86400000);
        return {
          id: String(r.id), chequeNumber: String(r.cheque_number ?? ''),
          type: r.type as 'RECEIVED' | 'ISSUED', partyName: String(r.party_name ?? ''),
          bankName: r.bank_name ?? null, amount: this.num(r.amount), dueDate: due,
          status: String(r.status ?? ''), daysToDue: days,
        };
      });
  }

  /** Bank-to-bank transfers: posted journal entries touching ≥2 bank GL accounts. */
  public getBankTransfers(from: string, to: string): BankTransfer[] {
    this.actor();
    const rows = this.db.query<any>(`
      SELECT je.id, je.date, je.description,
        GROUP_CONCAT(DISTINCT ba.account_name) AS accounts
      FROM journal_entries je
      JOIN journal_entry_lines jel ON jel.entry_id = je.id
      JOIN bank_accounts ba ON ba.gl_account_id = jel.account_id
      WHERE je.is_posted = 1 AND je.date BETWEEN ? AND ?
      GROUP BY je.id
      HAVING COUNT(DISTINCT ba.id) >= 2
      ORDER BY je.date DESC LIMIT 200`, [from, to]);
    return rows.map((r) => {
      const names = String(r.accounts ?? '').split(',');
      const debitSide = this.db.query<any>(`
        SELECT COALESCE(SUM(jel.debit),0) / 100.0 AS amt
        FROM journal_entry_lines jel
        JOIN bank_accounts ba ON ba.gl_account_id = jel.account_id
        WHERE jel.entry_id = ? AND jel.debit > 0`, [r.id])[0];
      return {
        id: String(r.id), date: String(r.date ?? ''),
        fromAccount: names[0] ?? '—', toAccount: names[1] ?? '—',
        amount: this.num(debitSide?.amt), description: String(r.description ?? ''),
      };
    });
  }

  public getTreasurySummary(): TreasurySummary {
    this.actor();
    const banks = this.getBankAccounts();
    const since30 = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);
    const movements = this.getMoneyMovements(since30, new Date().toISOString().slice(0, 10));
    const receipts30d = movements.filter((m) => m.type === 'RECEIPT').reduce((s, m) => s + m.amount, 0);
    const payments30d = movements.filter((m) => m.type === 'PAYMENT').reduce((s, m) => s + m.amount, 0);
    const cheques = this.getPendingCheques();
    const today = new Date().toISOString().slice(0, 10);
    const cashBal = this.db.query<any>(`
      SELECT COALESCE(SUM(current_balance),0) / 100.0 AS b FROM cash_registers WHERE is_active = 1`)[0];
    return {
      totalBankBalance: banks.reduce((s, b) => s + b.bookBalance, 0),
      cashRegistersBalance: this.num(cashBal?.b),
      receipts30d, payments30d,
      pendingChequesCount: cheques.length,
      pendingChequesAmount: cheques.reduce((s, c) => s + c.amount, 0),
      overdueChequesCount: cheques.filter((c) => c.dueDate < today).length,
    };
  }

  public listCashRegisters(): { id: string; name: string; balance: number; isActive: boolean }[] {
    this.actor();
    return this.db.query<any>(`
      SELECT id, name, is_active, COALESCE(current_balance,0) / 100.0 AS balance
      FROM cash_registers ORDER BY name`).map((r) => ({
        id: String(r.id), name: String(r.name ?? ''),
        balance: this.num(r.balance), isActive: !!r.is_active,
      }));
  }
}
