import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';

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

export class QualityHubService {
  private db = DatabaseManager.getInstance();
  private initialized = false;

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
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.initialized = true;
  }

  public getInspections(): QualityInspection[] {
    AuthService.requireAuth();
    this.ensureSchema();
    return this.db.query<QualityInspection>(`
      SELECT id, code, stage, item_name AS itemName, reference, result,
             COALESCE(notes, '—') AS notes, insp_date AS date
      FROM quality_inspections_hub
      ORDER BY created_at DESC
    `);
  }

  public addInspection(input: Omit<QualityInspection, 'id' | 'code' | 'date'>): QualityInspection {
    AuthService.requireAuth();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM quality_inspections_hub')[0];
    const code = `QC-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    const date = new Date().toISOString().slice(0, 10);
    this.db.run(
      `INSERT INTO quality_inspections_hub (id, code, stage, item_name, reference, result, notes, insp_date)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, code, input.stage, input.itemName, input.reference, input.result, input.notes, date]
    );
    return { id, code, ...input, date };
  }

  public getCapas(): CapaItem[] {
    AuthService.requireAuth();
    this.ensureSchema();
    return this.db.query<CapaItem>(`
      SELECT id, code, issue, action, owner, status
      FROM quality_capas
      ORDER BY created_at DESC
    `);
  }

  public addCapa(input: Omit<CapaItem, 'id' | 'code' | 'status'>): CapaItem {
    AuthService.requireAuth();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM quality_capas')[0];
    const code = `CAPA-${String((countRow?.cnt ?? 0) + 1).padStart(3, '0')}`;
    const id = uuidv4();
    this.db.run(
      `INSERT INTO quality_capas (id, code, issue, action, owner, status)
       VALUES (?, ?, ?, ?, ?, 'OPEN')`,
      [id, code, input.issue, input.action, input.owner]
    );
    return { id, code, ...input, status: 'OPEN' };
  }

  public closeCapa(id: string): void {
    AuthService.requireAuth();
    this.ensureSchema();
    this.db.run(`UPDATE quality_capas SET status = 'CLOSED' WHERE id = ?`, [id]);
  }
}
