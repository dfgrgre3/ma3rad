import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';

export type IntercompanyTxType = 'SUPPLY_ORDER' | 'STOCK_TRANSFER' | 'SERVICE_CHARGE';
export type IntercompanyTxStatus = 'PENDING' | 'APPROVED' | 'SETTLED';

export interface IntercompanyTx {
  id: string;
  code: string;
  fromCompanyId: string;
  fromCompanyName: string;
  toCompanyId: string;
  toCompanyName: string;
  type: IntercompanyTxType;
  amount: number;
  date: string;
  status: IntercompanyTxStatus;
}

export class IntercompanyService {
  private db = DatabaseManager.getInstance();
  private initialized = false;

  private ensureSchema(): void {
    if (this.initialized) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS intercompany_transactions (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        from_company_id TEXT NOT NULL,
        from_company_name TEXT NOT NULL,
        to_company_id TEXT NOT NULL,
        to_company_name TEXT NOT NULL,
        type TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        tx_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.initialized = true;
  }

  public getAll(): IntercompanyTx[] {
    AuthService.requireAuth();
    this.ensureSchema();
    return this.db.query<IntercompanyTx>(`
      SELECT id, code, from_company_id AS fromCompanyId, from_company_name AS fromCompanyName,
             to_company_id AS toCompanyId, to_company_name AS toCompanyName,
             type, amount, tx_date AS date, status
      FROM intercompany_transactions
      ORDER BY created_at DESC
    `);
  }

  public create(input: {
    fromCompanyId: string;
    fromCompanyName: string;
    toCompanyId: string;
    toCompanyName: string;
    type: IntercompanyTxType;
    amount: number;
  }): IntercompanyTx {
    AuthService.requireAuth();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM intercompany_transactions')[0];
    const code = `IC-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    const date = new Date().toISOString().slice(0, 10);
    this.db.run(
      `INSERT INTO intercompany_transactions (id, code, from_company_id, from_company_name, to_company_id, to_company_name, type, amount, tx_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING')`,
      [id, code, input.fromCompanyId, input.fromCompanyName, input.toCompanyId, input.toCompanyName, input.type, input.amount, date]
    );
    return { id, code, ...input, date, status: 'PENDING' };
  }

  public settle(id: string): void {
    AuthService.requireAuth();
    this.ensureSchema();
    this.db.run(`UPDATE intercompany_transactions SET status = 'SETTLED' WHERE id = ?`, [id]);
  }
}
