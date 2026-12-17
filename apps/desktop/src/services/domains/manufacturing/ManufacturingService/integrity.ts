import type { ManufacturingContext } from './context';

/** Minimal database surface needed by the integrity checks (works with sql.js and the worker). */
export interface IntegrityQuery {
  query<T = unknown>(sql: string, params?: unknown[]): T[];
}

export interface ManufacturingIntegrityCheck {
  key: string;
  label: string;
  /** الجدول الذي قد يحتوي صفوفًا يتيمة. */
  table: string;
  /** الجدول/العمود المرجعي المفقود. */
  reference: string;
  missing: number;
  sampleIds: string[];
  ok: boolean;
  /** سبب تعذر الفحص (جدول/عمود غير متاح أو فشل الاستعلام). */
  error?: string;
}

export interface ManufacturingIntegrityReport {
  checkedAt: string;
  healthy: boolean;
  totalMissing: number;
  checks: ManufacturingIntegrityCheck[];
}

interface CheckSpec {
  key: string;
  label: string;
  table: string;
  reference: string;
  childAlias: string;
  childTable: string;
  idColumn: string;
  join: string;
  where: string;
}

/**
 * علاقات يجب أن تظل قائمة بين سجلات التصنيع. أي صف يتيم هنا يعني بيانات
 * مفقودة أو حذفًا غير منسّق (مثل فحص جودة بلا أمر إنتاج).
 */
export const MANUFACTURING_INTEGRITY_CHECKS: readonly CheckSpec[] = [
  {
    key: 'operation_order', label: 'عملية إنتاج بلا أمر إنتاج', table: 'production_order_operations',
    reference: 'production_orders', childAlias: 'op', childTable: 'production_order_operations',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = op.order_id', where: 'p.id IS NULL',
  },
  {
    key: 'operation_work_center', label: 'عملية إنتاج بلا مركز عمل', table: 'production_order_operations',
    reference: 'work_centers', childAlias: 'op', childTable: 'production_order_operations',
    idColumn: 'id', join: 'LEFT JOIN work_centers p ON p.id = op.work_center_id', where: 'p.id IS NULL',
  },
  {
    key: 'material_order', label: 'خامة أمر بلا أمر إنتاج', table: 'production_order_materials',
    reference: 'production_orders', childAlias: 'm', childTable: 'production_order_materials',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = m.order_id', where: 'p.id IS NULL',
  },
  {
    key: 'material_product', label: 'خامة أمر بلا منتج', table: 'production_order_materials',
    reference: 'products', childAlias: 'm', childTable: 'production_order_materials',
    idColumn: 'id', join: 'LEFT JOIN products p ON p.id = m.product_id', where: 'p.id IS NULL',
  },
  {
    key: 'quality_order', label: 'فحص جودة بلا أمر إنتاج', table: 'manufacturing_quality_checks',
    reference: 'production_orders', childAlias: 'q', childTable: 'manufacturing_quality_checks',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = q.production_order_id', where: 'p.id IS NULL',
  },
  {
    key: 'downtime_order', label: 'توقف مرتبط بأمر غير موجود', table: 'manufacturing_downtime',
    reference: 'production_orders', childAlias: 'd', childTable: 'manufacturing_downtime',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = d.production_order_id',
    where: 'd.production_order_id IS NOT NULL AND p.id IS NULL',
  },
  {
    key: 'downtime_work_center', label: 'توقف مرتبط بمركز عمل غير موجود', table: 'manufacturing_downtime',
    reference: 'work_centers', childAlias: 'd', childTable: 'manufacturing_downtime',
    idColumn: 'id', join: 'LEFT JOIN work_centers p ON p.id = d.work_center_id',
    where: 'd.work_center_id IS NOT NULL AND p.id IS NULL',
  },
  {
    key: 'batch_order', label: 'دفعة إنتاج مرتبطة بأمر غير موجود', table: 'product_batches',
    reference: 'production_orders', childAlias: 'b', childTable: 'product_batches',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = b.production_order_id',
    where: 'b.production_order_id IS NOT NULL AND p.id IS NULL',
  },
  {
    key: 'qc_hold_order', label: 'حجز جودة بلا أمر إنتاج', table: 'production_qc_holds',
    reference: 'production_orders', childAlias: 'h', childTable: 'production_qc_holds',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = h.production_order_id', where: 'p.id IS NULL',
  },
  {
    key: 'genealogy_order', label: 'سلالة استلام بلا أمر إنتاج', table: 'production_receipt_genealogy',
    reference: 'production_orders', childAlias: 'g', childTable: 'production_receipt_genealogy',
    idColumn: 'id', join: 'LEFT JOIN production_orders p ON p.id = g.production_order_id', where: 'p.id IS NULL',
  },
];

export function runManufacturingIntegrityChecks(db: IntegrityQuery): ManufacturingIntegrityReport {
  const checks: ManufacturingIntegrityCheck[] = MANUFACTURING_INTEGRITY_CHECKS.map((spec) => {
    try {
      const total = Number(db.query<{ total: number }>(
        `SELECT COUNT(*) AS total FROM ${spec.childTable} ${spec.childAlias} ${spec.join} WHERE ${spec.where}`,
      )[0]?.total ?? 0);
      const sampleIds = total > 0
        ? db.query<{ id: string }>(
          `SELECT ${spec.childAlias}.${spec.idColumn} AS id FROM ${spec.childTable} ${spec.childAlias} ${spec.join}
           WHERE ${spec.where} LIMIT 5`,
        ).map((row) => String(row.id))
        : [];
      return { key: spec.key, label: spec.label, table: spec.table, reference: spec.reference, missing: total, sampleIds, ok: total === 0 };
    } catch (error) {
      return {
        key: spec.key, label: spec.label, table: spec.table, reference: spec.reference,
        missing: 0, sampleIds: [], ok: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });
  const totalMissing = checks.reduce((sum, check) => sum + check.missing, 0);
  return {
    checkedAt: new Date().toISOString(),
    healthy: totalMissing === 0 && checks.every((check) => !check.error),
    totalMissing,
    checks,
  };
}

/** Manufacturing-facing wrapper: read-only, requires manufacturing.manage. */
export class ManufacturingIntegrityModule {
  constructor(private readonly ctx: ManufacturingContext) {}

  public getDataIntegrityReport(): ManufacturingIntegrityReport {
    this.ctx.requireAny(['manufacturing.manage', 'manufacturing.orders.view']);
    return runManufacturingIntegrityChecks(this.ctx.db);
  }
}
