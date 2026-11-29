/**
 * ربط "الوحدات والتحويلات" بباقي المستندات.
 *
 * الهدف: منع اختلاف الوحدات بين أمر الشراء والاستلام والصرف والإنتاج.
 * لا يُنشئ هذا الملف جداول جديدة؛ يقرأ الوحدات المخزّنة في
 * system_settings -> units_master_v1 عبر UnitsService، ثم يتحقق أن وحدة
 * الصنف / وحدة المستند تنتمي إلى نفس "بُعد" الوحدة المسجلة في Master Units.
 *
 * المعاملات الفعلية (مثل الكرتونة = 24 قطعة والطن = 1000 كجم) تُقرأ أيضاً
 * من السجل نفسه عبر `factorToBase`، بحيث أي تعديل من صفحة الوحدات ينعكس
 * على التحقق هنا بدل أن يبقى ادعاءً في وصف الصفحة فقط.
 */

import { DatabaseManager } from '../../../database/repositories/databaseManager';
import { UnitsService, type UnitDimension } from './UnitsService';
import type { UomProduct } from '../../../utils/products/uom_part01';

const SETTINGS_KEY = 'units_master_v1';

/** ربط رموز الوحدات التاريخية المستخدمة في products / المستندات بأبعاد Master Units. */
const LEGACY_CODE_TO_DIMENSION: Record<string, UnitDimension> = {
  KG: 'WEIGHT',
  G: 'WEIGHT',
  GRAM: 'WEIGHT',
  MG: 'WEIGHT',
  TON: 'WEIGHT',
  TONNE: 'WEIGHT',
  M: 'LENGTH',
  METER: 'LENGTH',
  METRE: 'LENGTH',
  LINEAR_METER: 'LENGTH',
  CM: 'LENGTH',
  MM: 'LENGTH',
  KM: 'LENGTH',
  M2: 'AREA',
  SQM: 'AREA',
  CM2: 'AREA',
  L: 'VOLUME',
  LITER: 'VOLUME',
  ML: 'VOLUME',
  M3: 'VOLUME',
  PCS: 'COUNT',
  PIECE: 'COUNT',
  DOZEN: 'COUNT',
  BOX: 'COUNT',
  CARTON: 'COUNT',
  PACK: 'COUNT',
  SET: 'COUNT',
};

export interface UnitComparison {
  productId: string;
  expectedUnit: string;
  actualUnit: string;
  expectedDimension: UnitDimension | null;
  actualDimension: UnitDimension | null;
  allowed: boolean;
}

export class UnitConsistencyService {
  private db = DatabaseManager.getInstance();
  private units = new UnitsService();

  /** هل السجل مفعل؟ غيابه أو تعطيله يعني لا يوجد تحقق صارم (توافق مع البيانات القديمة). */
  public isEnabled(): boolean {
    const row = this.db.query<{ value: string }>(
      `SELECT value FROM system_settings WHERE key = ?`, [SETTINGS_KEY]
    )[0];
    if (!row?.value) return false;
    try {
      const parsed = JSON.parse(row.value);
      return Array.isArray(parsed) && parsed.length > 0;
    } catch {
      return false;
    }
  }

  /**
   * البُعد الذي تنتمي إليه الوحدة: أولاً من Master Units (بالرمز أو بالاسم)،
   * ثم من خريطة الرموز التاريخية. القيم غير المعروفة تُرجع null فلا تمنع العمل.
   */
  public dimensionOf(unit: string | null | undefined, product?: UomProduct | null): UnitDimension | null {
    const raw = (unit || '').trim();
    if (!raw) return null;
    const upper = raw.toUpperCase();
    const byCode = this.units.getUnits().find((u) => u.code.toUpperCase() === upper && u.isActive);
    if (byCode) return byCode.dimension;
    const byName = this.units.getUnits().find(
      (u) => u.isActive && (u.nameAr.trim() === raw || u.nameEn.trim().toUpperCase() === upper)
    );
    if (byName) return byName.dimension;
    if (LEGACY_CODE_TO_DIMENSION[upper]) return LEGACY_CODE_TO_DIMENSION[upper];
    if (product?.customUnit && raw.toLowerCase() === product.customUnit.trim().toLowerCase()) return 'OTHER';
    return null;
  }

  /** وحدة التخزين المعتمدة للصنف = الوحدة الأساسية (أو المخصصة) المسجلة في products. */
  public productUnit(product: UomProduct | null | undefined): string {
    if (!product) return '';
    if (product.baseUnit && product.baseUnit.toUpperCase() !== 'CUSTOM') return product.baseUnit;
    return product.customUnit || product.baseUnit || '';
  }

  /** مقارنة وحدة المستند بوحدة الصنف داخل بُعد واحد. */
  public compare(product: UomProduct | null | undefined, documentUnit: string | null | undefined): UnitComparison {
    const expectedUnit = this.productUnit(product);
    const actualUnit = (documentUnit || '').trim() || expectedUnit;
    const expectedDimension = this.dimensionOf(expectedUnit, product);
    const actualDimension = this.dimensionOf(actualUnit, product);
    // وحدة غير معروفة لا تُعتبر تعارضاً؛ لا نريد تعطيل مستندات قديمة بسبب رمز مخصص.
    const allowed =
      !expectedDimension || !actualDimension || expectedDimension === actualDimension;
    return {
      productId: '',
      expectedUnit,
      actualUnit,
      expectedDimension,
      actualDimension,
      allowed,
    };
  }

  /**
   * تحقق صارم: يرمي خطأً واضحاً عند اختلاف الأبعاد. يُستدعى قبل حفظ
   * أمر الشراء / الاستلام / الصرف / الإنتاج. يمرّ بصمت إن كان السجل غير مفعّل
   * أو كانت إحدى الوحدتين غير معروفة.
   */
  public assertCompatible(
    label: string,
    product: UomProduct | null | undefined,
    documentUnit: string | null | undefined,
    productName = ''
  ): void {
    if (!this.isEnabled()) return;
    const result = this.compare(product, documentUnit);
    if (!result.allowed) {
      const name = productName ? ` للصنف «${productName}»` : '';
      throw new Error(
        `اختلاف الوحدات${name} في ${label}: وحدة الصنف ${result.expectedUnit} (${result.expectedDimension ?? 'غير مصنّفة'}) لا توافق وحدة المستند ${result.actualUnit} (${result.actualDimension ?? 'غير مصنّفة'}). عدّل الوحدة أو اربطها من صفحة «الوحدات والتحويلات».`
      );
    }
  }

  /** تحقق من كل أصناف المستند دفعة واحدة قبل التنفيذ. */
  public assertAll(
    label: string,
    lines: Array<{ product: UomProduct | null | undefined; unit: string | null | undefined; productName?: string }>
  ): void {
    for (const line of lines) this.assertCompatible(label, line.product, line.unit, line.productName);
  }

  /**
   * معامل التحويل الفعلي بين وحدتين منMaster Units (نفس البُعد فقط).
   * يعيد null إن تعذر التحويل — يستخدمه المستهلكون عند الحاجة للتصحيح.
   */
  public factor(from: string, to: string): number | null {
    if (!this.isEnabled()) return null;
    const units = this.units.getUnits();
    const a = units.find((u) => u.code.toUpperCase() === from.trim().toUpperCase() && u.isActive);
    const b = units.find((u) => u.code.toUpperCase() === to.trim().toUpperCase() && u.isActive);
    if (!a || !b || a.dimension !== b.dimension) return null;
    return a.factorToBase / b.factorToBase;
  }

  /** قراءة وحدة صنف من قاعدة البيانات بصيغة UomProduct. */
  public loadProduct(productId: string): UomProduct | null {
    return this.db.query<UomProduct>(
      `SELECT product_type AS productType, base_unit AS baseUnit, custom_unit AS customUnit,
              sell_unit AS sellUnit, meters_per_box AS metersPerBox, pieces_per_box AS piecesPerBox
       FROM products WHERE id = ?`,
      [productId]
    )[0] ?? null;
  }
}
