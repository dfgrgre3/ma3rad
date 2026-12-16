import { v4 as uuidv4 } from 'uuid';
import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuditService } from '../security/AuditService';

export type DisplayUnitType = 'STAND' | 'SHELF' | 'WALL' | 'ISLAND' | 'SHOWCASE' | 'OTHER';
export type DisplayUnitStatus = 'ACTIVE' | 'EMPTY' | 'MAINTENANCE' | 'RETIRED';

export const UNIT_TYPE_LABEL: Record<DisplayUnitType, string> = {
  STAND: 'ستاند', SHELF: 'رف', WALL: 'حائط عرض', ISLAND: 'جزيرة', SHOWCASE: 'فاترينة', OTHER: 'أخرى',
};
export const UNIT_STATUS_LABEL: Record<DisplayUnitStatus, string> = {
  ACTIVE: 'قيد العرض', EMPTY: 'فارغة', MAINTENANCE: 'صيانة', RETIRED: 'مُخرجة',
};

export interface ShowroomZone {
  id: string;
  code: string;
  name: string;
  floor: string;
  areaM2: number;
  notes: string;
  isActive: boolean;
  unitCount: number;
}

export interface ShowroomZoneInput {
  name: string;
  code?: string;
  floor?: string;
  areaM2?: number;
  notes?: string;
  isActive?: boolean;
}

export interface DisplayUnit {
  id: string;
  zoneId: string;
  zoneName: string;
  code: string;
  name: string;
  unitType: DisplayUnitType;
  productId: string | null;
  productName: string;
  quantityOnDisplay: number;
  capacity: number;
  status: DisplayUnitStatus;
  notes: string;
}

export interface DisplayUnitInput {
  zoneId: string;
  name: string;
  code?: string;
  unitType?: DisplayUnitType;
  productId?: string | null;
  quantityOnDisplay?: number;
  capacity?: number;
  status?: DisplayUnitStatus;
  notes?: string;
}

export interface ShowroomDisplayStats {
  zones: number;
  totalAreaM2: number;
  units: number;
  occupied: number;
  empty: number;
  maintenance: number;
}

const UNIT_TYPES = new Set<string>(Object.keys(UNIT_TYPE_LABEL));
const UNIT_STATUSES = new Set<string>(Object.keys(UNIT_STATUS_LABEL));

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

/** Showroom hall layout: zones and the display units inside them. */
export class ShowroomDisplayService {
  private db = DatabaseManager.getInstance();
  private audit = new AuditService();

  public listZones(): ShowroomZone[] {
    return this.db.query<any>(
      `SELECT z.id, z.code, z.name, z.floor, z.area_m2, z.notes, z.is_active,
              (SELECT COUNT(*) FROM showroom_display_units u WHERE u.zone_id = z.id AND u.status <> 'RETIRED') AS unit_count
         FROM showroom_zones z ORDER BY z.code`
    ).map((r) => ({
      id: r.id, code: r.code, name: r.name, floor: r.floor ?? '', areaM2: Number(r.area_m2) || 0,
      notes: r.notes ?? '', isActive: Number(r.is_active) === 1, unitCount: Number(r.unit_count) || 0,
    }));
  }

  public saveZone(input: ShowroomZoneInput, id?: string): string {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('اسم المنطقة مطلوب.');
    const code = String(input.code || '').trim();
    const dup = code
      ? this.db.query<any>('SELECT id FROM showroom_zones WHERE code = ? AND id <> ?', [code, id ?? ''])[0]
      : null;
    if (dup) throw new Error('كود المنطقة مستخدم بالفعل.');
    const params = [name, input.floor?.trim() || null, num(input.areaM2), input.notes?.trim() || null, input.isActive === false ? 0 : 1];
    if (id) {
      if (!this.db.query<any>('SELECT id FROM showroom_zones WHERE id = ?', [id])[0]) throw new Error('المنطقة غير موجودة.');
      this.db.run(
        `UPDATE showroom_zones SET name = ?, floor = ?, area_m2 = ?, notes = ?, is_active = ?,
           code = COALESCE(?, code), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [...params, code || null, id]
      );
      this.audit.log({ action: 'SHOWROOM_ZONE_UPDATED', module: 'SALES', recordId: id });
      return id;
    }
    const newId = `szn_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
    this.db.run(
      `INSERT INTO showroom_zones (id, code, name, floor, area_m2, notes, is_active) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [newId, code || this.db.nextNumber('ZONE'), ...params]
    );
    this.audit.log({ action: 'SHOWROOM_ZONE_CREATED', module: 'SALES', recordId: newId });
    return newId;
  }

  public deleteZone(id: string): void {
    const used = this.db.query<any>('SELECT COUNT(*) AS c FROM showroom_display_units WHERE zone_id = ?', [id])[0];
    if (Number(used?.c) > 0) throw new Error('لا يمكن حذف منطقة بها وحدات عرض. انقل الوحدات أو احذفها أولًا.');
    this.db.run('DELETE FROM showroom_zones WHERE id = ?', [id]);
    this.audit.log({ action: 'SHOWROOM_ZONE_DELETED', module: 'SALES', recordId: id });
  }

  public listUnits(zoneId?: string): DisplayUnit[] {
    const rows = this.db.query<any>(
      `SELECT u.*, z.name AS zone_name, p.name AS product_name
         FROM showroom_display_units u
         JOIN showroom_zones z ON z.id = u.zone_id
         LEFT JOIN products p ON p.id = u.product_id
        ${zoneId ? 'WHERE u.zone_id = ?' : ''}
        ORDER BY z.code, u.code`,
      zoneId ? [zoneId] : []
    );
    return rows.map((r) => ({
      id: r.id, zoneId: r.zone_id, zoneName: r.zone_name, code: r.code, name: r.name,
      unitType: UNIT_TYPES.has(r.unit_type) ? r.unit_type : 'OTHER',
      productId: r.product_id ?? null, productName: r.product_name ?? '',
      quantityOnDisplay: Number(r.quantity_on_display) || 0, capacity: Number(r.capacity) || 0,
      status: UNIT_STATUSES.has(r.status) ? r.status : 'ACTIVE', notes: r.notes ?? '',
    }));
  }

  public saveUnit(input: DisplayUnitInput, id?: string): string {
    const name = String(input.name || '').trim();
    if (!name) throw new Error('اسم وحدة العرض مطلوب.');
    if (!this.db.query<any>('SELECT id FROM showroom_zones WHERE id = ?', [input.zoneId])[0]) {
      throw new Error('اختر منطقة صحيحة.');
    }
    const code = String(input.code || '').trim();
    if (code && this.db.query<any>('SELECT id FROM showroom_display_units WHERE code = ? AND id <> ?', [code, id ?? ''])[0]) {
      throw new Error('كود الوحدة مستخدم بالفعل.');
    }
    const unitType = UNIT_TYPES.has(String(input.unitType)) ? input.unitType : 'STAND';
    const productId = input.productId || null;
    const quantity = num(input.quantityOnDisplay);
    const capacity = num(input.capacity);
    if (capacity > 0 && quantity > capacity) throw new Error('الكمية المعروضة تتجاوز سعة الوحدة.');
    let status: DisplayUnitStatus = UNIT_STATUSES.has(String(input.status)) ? (input.status as DisplayUnitStatus) : 'ACTIVE';
    if (status === 'ACTIVE' && !productId) status = 'EMPTY';
    const params = [input.zoneId, name, unitType, productId, quantity, capacity, status, input.notes?.trim() || null];
    if (id) {
      if (!this.db.query<any>('SELECT id FROM showroom_display_units WHERE id = ?', [id])[0]) throw new Error('وحدة العرض غير موجودة.');
      this.db.run(
        `UPDATE showroom_display_units SET zone_id = ?, name = ?, unit_type = ?, product_id = ?,
           quantity_on_display = ?, capacity = ?, status = ?, notes = ?,
           code = COALESCE(?, code), updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
        [...params, code || null, id]
      );
      this.audit.log({ action: 'SHOWROOM_UNIT_UPDATED', module: 'SALES', recordId: id });
      return id;
    }
    const newId = `sdu_${uuidv4().replace(/-/g, '').slice(0, 16)}`;
    this.db.run(
      `INSERT INTO showroom_display_units
         (id, code, zone_id, name, unit_type, product_id, quantity_on_display, capacity, status, notes)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [newId, code || this.db.nextNumber('DSP'), ...params]
    );
    this.audit.log({ action: 'SHOWROOM_UNIT_CREATED', module: 'SALES', recordId: newId });
    return newId;
  }

  public deleteUnit(id: string): void {
    this.db.run('DELETE FROM showroom_display_units WHERE id = ?', [id]);
    this.audit.log({ action: 'SHOWROOM_UNIT_DELETED', module: 'SALES', recordId: id });
  }

  public getStats(): ShowroomDisplayStats {
    const z = this.db.query<any>(
      `SELECT COUNT(*) AS c, COALESCE(SUM(area_m2), 0) AS a FROM showroom_zones WHERE is_active = 1`
    )[0];
    const u = this.db.query<any>(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(CASE WHEN status = 'ACTIVE' THEN 1 ELSE 0 END), 0) AS occupied,
              COALESCE(SUM(CASE WHEN status = 'EMPTY' THEN 1 ELSE 0 END), 0) AS empty_units,
              COALESCE(SUM(CASE WHEN status = 'MAINTENANCE' THEN 1 ELSE 0 END), 0) AS maint
         FROM showroom_display_units WHERE status <> 'RETIRED'`
    )[0];
    return {
      zones: Number(z?.c) || 0, totalAreaM2: Number(z?.a) || 0, units: Number(u?.total) || 0,
      occupied: Number(u?.occupied) || 0, empty: Number(u?.empty_units) || 0, maintenance: Number(u?.maint) || 0,
    };
  }
}
