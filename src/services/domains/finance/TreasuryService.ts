import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';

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

export class TreasuryService {
  private db = DatabaseManager.getInstance();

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
