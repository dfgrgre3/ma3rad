import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { AuthService } from '../auth/AuthService';
import { PermissionService } from '../auth/PermissionService';
import { AuditService } from '../security/AuditService';
import { v4 as uuidv4 } from 'uuid';

/**
 * إدارة الوحدات والتحويلات (Units Master).
 *
 * التخزين في system_settings تحت مفتاح SETTINGS_KEY كـ JSON — بدون جداول
 * جديدة. كل وحدة تنتمي إلى "بُعد" (وزن/طول/مساحة/حجم/عدد/تغليف) ولها
 * معامل تحويل إلى الوحدة الأساسية لنفس البُعد. التحويل بين أي وحدتين في نفس
 * البُعد يتم عبر الوحدة الأساسية: qty × factor(from) ÷ factor(to).
 * مثال: الكرتونة = 24 قطعة (نفس بُعد العدد)، والطن = 1000 كجم (بُعد الوزن).
 */

export type UnitDimension = 'WEIGHT' | 'LENGTH' | 'AREA' | 'VOLUME' | 'COUNT' | 'OTHER';

export interface UnitOfMeasure {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  dimension: UnitDimension;
  /** الوحدة الأساسية لهذا البُعد (واحدة فقط isBase=true لكل بُعد). */
  isBase: boolean;
  /** كم تساوي هذه الوحدة من الوحدة الأساسية (1 للوحدة الأساسية نفسها). */
  factorToBase: number;
  isActive: boolean;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UnitInput {
  code: string;
  nameAr: string;
  nameEn?: string;
  dimension: UnitDimension;
  isBase?: boolean;
  factorToBase?: number;
  isActive?: boolean;
  notes?: string;
}

export interface UnitConversionResult {
  quantity: number;
  fromUnit: string;
  toUnit: string;
  result: number;
}

const SETTINGS_KEY = 'units_master_v1';

const DIMENSION_LABELS: Record<UnitDimension, string> = {
  WEIGHT: 'الوزن',
  LENGTH: 'الطول',
  AREA: 'المساحة',
  VOLUME: 'الحجم/السعة',
  COUNT: 'العدد/القطع',
  OTHER: 'أخرى',
};

export const UNIT_DIMENSIONS = Object.keys(DIMENSION_LABELS) as UnitDimension[];

const DEFAULT_UNITS: Array<Omit<UnitOfMeasure, 'id' | 'createdAt' | 'updatedAt'>> = [
  { code: 'KG', nameAr: 'كيلوجرام', nameEn: 'Kilogram', dimension: 'WEIGHT', isBase: true, factorToBase: 1, isActive: true, notes: null },
  { code: 'G', nameAr: 'جرام', nameEn: 'Gram', dimension: 'WEIGHT', isBase: false, factorToBase: 0.001, isActive: true, notes: null },
  { code: 'TON', nameAr: 'طن', nameEn: 'Ton', dimension: 'WEIGHT', isBase: false, factorToBase: 1000, isActive: true, notes: null },
  { code: 'MG', nameAr: 'مليجرام', nameEn: 'Milligram', dimension: 'WEIGHT', isBase: false, factorToBase: 0.000001, isActive: true, notes: null },
  { code: 'M', nameAr: 'متر', nameEn: 'Meter', dimension: 'LENGTH', isBase: true, factorToBase: 1, isActive: true, notes: null },
  { code: 'CM', nameAr: 'سنتيمتر', nameEn: 'Centimeter', dimension: 'LENGTH', isBase: false, factorToBase: 0.01, isActive: true, notes: null },
  { code: 'MM', nameAr: 'مليمتر', nameEn: 'Millimeter', dimension: 'LENGTH', isBase: false, factorToBase: 0.001, isActive: true, notes: null },
  { code: 'KM', nameAr: 'كيلومتر', nameEn: 'Kilometer', dimension: 'LENGTH', isBase: false, factorToBase: 1000, isActive: true, notes: null },
  { code: 'M2', nameAr: 'متر مربع', nameEn: 'Square Meter', dimension: 'AREA', isBase: true, factorToBase: 1, isActive: true, notes: null },
  { code: 'CM2', nameAr: 'سنتيمتر مربع', nameEn: 'Square Centimeter', dimension: 'AREA', isBase: false, factorToBase: 0.0001, isActive: true, notes: null },
  { code: 'L', nameAr: 'لتر', nameEn: 'Liter', dimension: 'VOLUME', isBase: true, factorToBase: 1, isActive: true, notes: null },
  { code: 'ML', nameAr: 'مليلتر', nameEn: 'Milliliter', dimension: 'VOLUME', isBase: false, factorToBase: 0.001, isActive: true, notes: null },
  { code: 'M3', nameAr: 'متر مكعب', nameEn: 'Cubic Meter', dimension: 'VOLUME', isBase: false, factorToBase: 1000, isActive: true, notes: null },
  { code: 'PCS', nameAr: 'قطعة', nameEn: 'Piece', dimension: 'COUNT', isBase: true, factorToBase: 1, isActive: true, notes: null },
  { code: 'DOZEN', nameAr: 'دستة', nameEn: 'Dozen', dimension: 'COUNT', isBase: false, factorToBase: 12, isActive: true, notes: null },
  { code: 'CARTON', nameAr: 'كرتونة', nameEn: 'Carton', dimension: 'COUNT', isBase: false, factorToBase: 24, isActive: true, notes: 'الكرتونة = 24 قطعة' },
  { code: 'PACK', nameAr: 'عبوة', nameEn: 'Pack', dimension: 'COUNT', isBase: false, factorToBase: 10, isActive: true, notes: null },
];

export class UnitsService {
  private db = DatabaseManager.getInstance();

  private requireView() {
    return PermissionService.require(AuthService.requireAuth(), 'products.view');
  }

  private requireManage() {
    const actor = AuthService.requireAuth();
    PermissionService.require(actor, 'products.update');
    return actor;
  }

  private readAll(): UnitOfMeasure[] {
    const row = this.db.query<{ value: string }>(
      `SELECT value FROM system_settings WHERE key = ?`, [SETTINGS_KEY]
    )[0];
    if (!row?.value) return [];
    try {
      const parsed = JSON.parse(row.value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  private writeAll(units: UnitOfMeasure[]) {
    this.db.run(
      `INSERT OR REPLACE INTO system_settings (key, value) VALUES (?, ?)`,
      [SETTINGS_KEY, JSON.stringify(units)]
    );
  }

  /** الوحدات مع البذر الافتراضي عند أول استخدام. */
  public getUnits(includeInactive = true): UnitOfMeasure[] {
    this.requireView();
    return this.loadUnits(includeInactive);
  }

  /** @internal Used by domain validation; unlike UI reads, this does not require a user permission. */
  public getUnitsForValidation(): UnitOfMeasure[] {
    return this.loadUnits(true);
  }

  private loadUnits(includeInactive: boolean): UnitOfMeasure[] {
    let units = this.readAll();
    if (units.length === 0) {
      const now = new Date().toISOString();
      units = DEFAULT_UNITS.map((u) => ({
        ...u,
        id: `unit_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
        createdAt: now,
        updatedAt: now,
      }));
      try {
        this.writeAll(units);
      } catch {
        // Client replica: global settings are written on the Host only; the Host snapshot carries the seeded units.
      }
    }
    const list = units.filter((u) => includeInactive || u.isActive);
    return list.sort((a, b) => a.dimension.localeCompare(b.dimension) || a.code.localeCompare(b.code));
  }

  public getUnit(id: string): UnitOfMeasure | null {
    return this.getUnits(true).find((u) => u.id === id) ?? null;
  }

  public getDimensionLabel(dimension: UnitDimension): string {
    return DIMENSION_LABELS[dimension] ?? dimension;
  }

  /** الوحدة الأساسية لبُعد معين. */
  public getBaseUnit(dimension: UnitDimension): UnitOfMeasure | null {
    return this.getUnits().find((u) => u.dimension === dimension && u.isBase && u.isActive) ?? null;
  }

  private validate(input: UnitInput, excludeId?: string): { code: string; factor: number } {
    const code = input.code.trim().toUpperCase();
    if (!code) throw new Error('رمز الوحدة مطلوب.');
    if (!input.nameAr?.trim()) throw new Error('اسم الوحدة بالعربية مطلوب.');
    if (!UNIT_DIMENSIONS.includes(input.dimension)) throw new Error('بُعد الوحدة غير صالح.');
    const factor = Number(input.factorToBase ?? 1);
    if (!Number.isFinite(factor) || factor <= 0) throw new Error('معامل التحويل يجب أن يكون رقمًا موجبًا.');

    const all = this.readAll();
    if (all.some((u) => u.code.toUpperCase() === code && u.id !== excludeId)) {
      throw new Error('رمز الوحدة مستخدم بالفعل.');
    }
    if (input.isBase) {
      const conflict = all.find(
        (u) => u.dimension === input.dimension && u.isBase && u.isActive && u.id !== excludeId
      );
      if (conflict) throw new Error(`يوجد وحدة أساسية لبُعد «${DIMENSION_LABELS[input.dimension]}» (${conflict.code}). عطّلها أولًا أو ألغه من كونها أساسية.`);
    }
    return { code, factor };
  }

  public createUnit(input: UnitInput): UnitOfMeasure {
    const actor = this.requireManage();
    const { code, factor } = this.validate(input);
    const now = new Date().toISOString();
    const unit: UnitOfMeasure = {
      id: `unit_${uuidv4().replace(/-/g, '').slice(0, 12)}`,
      code,
      nameAr: input.nameAr.trim(),
      nameEn: input.nameEn?.trim() || '',
      dimension: input.dimension,
      isBase: input.isBase ? true : false,
      factorToBase: input.isBase ? 1 : factor,
      isActive: input.isActive !== false,
      notes: input.notes?.trim() || null,
      createdAt: now,
      updatedAt: now,
    };
    // ضمان وجود وحدة أساسية واحدة لكل بُعد
    if (unit.isBase) {
      const all = this.readAll().map((u) =>
        u.dimension === unit.dimension && u.isBase && u.isActive
          ? { ...u, isBase: false, updatedAt: now }
          : u
      );
      this.writeAll([...all, unit]);
    } else {
      this.writeAll([...this.readAll(), unit]);
    }
    new AuditService().log({
      action: 'CREATE',
      module: 'PRODUCTS',
      recordId: unit.id,
      newValues: JSON.stringify({ code: unit.code, dimension: unit.dimension }),
      userId: actor.id,
    });
    return unit;
  }

  public updateUnit(id: string, input: Partial<UnitInput>): UnitOfMeasure {
    const actor = this.requireManage();
    const units = this.readAll();
    const index = units.findIndex((u) => u.id === id);
    if (index < 0) throw new Error('الوحدة غير موجودة.');
    const existing = units[index];
    const merged: UnitInput = {
      code: input.code ?? existing.code,
      nameAr: input.nameAr ?? existing.nameAr,
      nameEn: input.nameEn ?? existing.nameEn,
      dimension: input.dimension ?? existing.dimension,
      isBase: input.isBase ?? existing.isBase,
      factorToBase: input.factorToBase ?? existing.factorToBase,
      isActive: input.isActive ?? existing.isActive,
      notes: input.notes ?? existing.notes ?? undefined,
    };
    const { code, factor } = this.validate(merged, id);
    const now = new Date().toISOString();
    const updated: UnitOfMeasure = {
      ...existing,
      code,
      nameAr: merged.nameAr.trim(),
      nameEn: merged.nameEn?.trim() || '',
      dimension: merged.dimension,
      isBase: merged.isBase ? true : false,
      factorToBase: merged.isBase ? 1 : factor,
      isActive: merged.isActive !== false,
      notes: merged.notes?.trim() || null,
      updatedAt: now,
    };
    let next = units.map((u) => (u.id === id ? updated : u));
    if (updated.isBase) {
      next = next.map((u) =>
        u.id !== id && u.dimension === updated.dimension && u.isBase && u.isActive
          ? { ...u, isBase: false, updatedAt: now }
          : u
      );
    }
    // إذا عُطّلت الوحدة الأساسية أو تغيّر بُعدها، تأكد من بقاء بُعد له أساسية
    for (const dim of UNIT_DIMENSIONS) {
      const hasBase = next.some((u) => u.dimension === dim && u.isBase && u.isActive);
      if (!hasBase) {
        const candidate = next.find((u) => u.dimension === dim && u.isActive);
        if (candidate) {
          const idx = next.findIndex((u) => u.id === candidate.id);
          next[idx] = { ...next[idx], isBase: true, factorToBase: 1, updatedAt: now };
        }
      }
    }
    this.writeAll(next);
    new AuditService().log({
      action: 'UPDATE',
      module: 'PRODUCTS',
      recordId: id,
      newValues: JSON.stringify({ code: updated.code }),
      userId: actor.id,
    });
    return updated;
  }

  public setActive(id: string, isActive: boolean): UnitOfMeasure {
    return this.updateUnit(id, { isActive });
  }

  /** حذف وحدة غير مستخدمة كأساسية. */
  public deleteUnit(id: string): void {
    const actor = this.requireManage();
    const units = this.readAll();
    const unit = units.find((u) => u.id === id);
    if (!unit) throw new Error('الوحدة غير موجودة.');
    if (unit.isBase && unit.isActive) throw new Error('لا يمكن حذف الوحدة الأساسية لبُعدها.');
    this.writeAll(units.filter((u) => u.id !== id));
    new AuditService().log({
      action: 'DELETE',
      module: 'PRODUCTS',
      recordId: id,
      oldValues: JSON.stringify({ code: unit.code }),
      userId: actor.id,
    });
  }

  /** تحويل كمية بين وحدتين في نفس البُعد. */
  public convert(quantity: number, fromId: string, toId: string): UnitConversionResult {
    this.requireView();
    const units = this.getUnits();
    const from = units.find((u) => u.id === fromId);
    const to = units.find((u) => u.id === toId);
    if (!from || !to) throw new Error('الوحدة غير موجودة.');
    if (from.dimension !== to.dimension) {
      throw new Error(`لا يمكن التحويل بين «${from.nameAr}» (${DIMENSION_LABELS[from.dimension]}) و«${to.nameAr}» (${DIMENSION_LABELS[to.dimension]}) — أبعاد مختلفة.`);
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty)) throw new Error('الكمية غير صالحة.');
    const result = (qty * from.factorToBase) / to.factorToBase;
    return { quantity: qty, fromUnit: from.code, toUnit: to.code, result };
  }

  /** جدول مراجعة التحويلات: كل وحدة مع معاملها ومعاملها النسبي للأساسية. */
  public getConversionReview(): Array<UnitOfMeasure & { baseUnitCode: string | null; relativeFactor: number }> {
    const units = this.getUnits();
    const baseByDimension = new Map<UnitDimension, UnitOfMeasure>();
    for (const u of units) {
      if (u.isBase && u.isActive && !baseByDimension.has(u.dimension)) baseByDimension.set(u.dimension, u);
    }
    return units.map((u) => {
      const base = baseByDimension.get(u.dimension) ?? null;
      return {
        ...u,
        baseUnitCode: base?.code ?? null,
        relativeFactor: base && u.id !== base.id ? u.factorToBase / base.factorToBase : 1,
      };
    });
  }
}
