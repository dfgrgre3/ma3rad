import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';

export type ContractPartyType = 'CUSTOMER' | 'SUPPLIER';
export type ContractStatus = 'DRAFT' | 'ACTIVE' | 'EXPIRED' | 'SUSPENDED';

export interface CommercialContract {
  id: string;
  code: string;
  title: string;
  partyType: ContractPartyType;
  partyName: string;
  value: number;
  startDate: string;
  endDate: string;
  status: ContractStatus;
  billedAmount: number;
  changeOrdersAmount: number;
}

export class CommercialContractService {
  private db = DatabaseManager.getInstance();
  private initialized = false;

  private ensureSchema(): void {
    if (this.initialized) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS commercial_contracts (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        title TEXT NOT NULL,
        party_type TEXT NOT NULL,
        party_name TEXT NOT NULL,
        value REAL NOT NULL DEFAULT 0,
        start_date TEXT NOT NULL,
        end_date TEXT,
        status TEXT NOT NULL DEFAULT 'ACTIVE',
        billed_amount REAL NOT NULL DEFAULT 0,
        change_orders_amount REAL NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.initialized = true;
  }

  public getAll(): CommercialContract[] {
    AuthService.requireAuth();
    this.ensureSchema();
    return this.db.query<CommercialContract>(`
      SELECT id, code, title, party_type AS partyType, party_name AS partyName,
             value, start_date AS startDate, COALESCE(end_date, '') AS endDate,
             status, billed_amount AS billedAmount, change_orders_amount AS changeOrdersAmount
      FROM commercial_contracts
      ORDER BY created_at DESC
    `);
  }

  public create(input: {
    title: string;
    partyType: ContractPartyType;
    partyName: string;
    value: number;
    startDate: string;
    endDate?: string;
  }): CommercialContract {
    AuthService.requireAuth();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM commercial_contracts')[0];
    const code = `CNT-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    this.db.run(
      `INSERT INTO commercial_contracts (id, code, title, party_type, party_name, value, start_date, end_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE')`,
      [id, code, input.title, input.partyType, input.partyName, input.value, input.startDate, input.endDate || '']
    );
    return {
      id,
      code,
      title: input.title,
      partyType: input.partyType,
      partyName: input.partyName,
      value: input.value,
      startDate: input.startDate,
      endDate: input.endDate || '',
      status: 'ACTIVE',
      billedAmount: 0,
      changeOrdersAmount: 0,
    };
  }
}
