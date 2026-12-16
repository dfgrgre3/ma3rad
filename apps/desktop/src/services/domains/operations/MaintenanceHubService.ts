import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';

export type EquipmentCategory = 'FACTORY_MACHINE' | 'FLEET_VEHICLE' | 'PROJECT_EQUIPMENT';
export type MaintenanceType = 'PREVENTIVE' | 'CORRECTIVE';

export interface EquipmentItem {
  id: string;
  code: string;
  name: string;
  category: EquipmentCategory;
  location: string;
  manufacturer: string;
  model: string;
  warrantyUntil: string;
  status: 'OPERATIONAL' | 'MAINTENANCE' | 'DOWN';
}

export interface MaintenanceOrder {
  id: string;
  orderNumber: string;
  equipmentName: string;
  type: MaintenanceType;
  description: string;
  cost: number;
  date: string;
  status: 'OPEN' | 'IN_PROGRESS' | 'COMPLETED';
}

export class MaintenanceHubService {
  private db = DatabaseManager.getInstance();
  private initialized = false;

  private ensureSchema(): void {
    if (this.initialized) return;
    this.db.run(`
      CREATE TABLE IF NOT EXISTS maintenance_equipment (
        id TEXT PRIMARY KEY,
        code TEXT NOT NULL,
        name TEXT NOT NULL,
        category TEXT NOT NULL,
        location TEXT NOT NULL,
        manufacturer TEXT NOT NULL,
        model TEXT NOT NULL,
        warranty_until TEXT,
        status TEXT NOT NULL DEFAULT 'OPERATIONAL',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.db.run(`
      CREATE TABLE IF NOT EXISTS maintenance_orders_hub (
        id TEXT PRIMARY KEY,
        order_number TEXT NOT NULL,
        equipment_name TEXT NOT NULL,
        type TEXT NOT NULL,
        description TEXT NOT NULL,
        cost REAL NOT NULL DEFAULT 0,
        order_date TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'OPEN',
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `);
    this.initialized = true;
  }

  public getEquipment(): EquipmentItem[] {
    AuthService.requireAuth();
    this.ensureSchema();
    return this.db.query<EquipmentItem>(`
      SELECT id, code, name, category, location, manufacturer, model,
             COALESCE(warranty_until, '—') AS warrantyUntil, status
      FROM maintenance_equipment
      ORDER BY created_at DESC
    `);
  }

  public addEquipment(input: Omit<EquipmentItem, 'id' | 'code' | 'status'>): EquipmentItem {
    AuthService.requireAuth();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM maintenance_equipment')[0];
    const code = `EQ-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    this.db.run(
      `INSERT INTO maintenance_equipment (id, code, name, category, location, manufacturer, model, warranty_until, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'OPERATIONAL')`,
      [id, code, input.name, input.category, input.location, input.manufacturer, input.model, input.warrantyUntil]
    );
    return { id, code, ...input, status: 'OPERATIONAL' };
  }

  public getOrders(): MaintenanceOrder[] {
    AuthService.requireAuth();
    this.ensureSchema();
    return this.db.query<MaintenanceOrder>(`
      SELECT id, order_number AS orderNumber, equipment_name AS equipmentName,
             type, description, cost, order_date AS date, status
      FROM maintenance_orders_hub
      ORDER BY created_at DESC
    `);
  }

  public addOrder(input: Omit<MaintenanceOrder, 'id' | 'orderNumber' | 'date' | 'status'>): MaintenanceOrder {
    AuthService.requireAuth();
    this.ensureSchema();
    const countRow = this.db.query<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM maintenance_orders_hub')[0];
    const orderNumber = `MNT-${String((countRow?.cnt ?? 0) + 1).padStart(4, '0')}`;
    const id = uuidv4();
    const date = new Date().toISOString().slice(0, 10);
    this.db.run(
      `INSERT INTO maintenance_orders_hub (id, order_number, equipment_name, type, description, cost, order_date, status)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN')`,
      [id, orderNumber, input.equipmentName, input.type, input.description, input.cost, date]
    );
    return { id, orderNumber, ...input, date, status: 'OPEN' };
  }
}
