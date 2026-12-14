import './integration.setup.ts';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseManager } from '../src/database/repositories/databaseManager.ts';
import { AuthService } from '../src/services/domains/auth/AuthService.ts';
import { PermissionService } from '../src/services/domains/auth/PermissionService.ts';
import { ProductService } from '../src/services/domains/products/ProductService.ts';
import { ManufacturingService } from '../src/services/domains/manufacturing/ManufacturingService.ts';
import { ModuleRegistryService } from '../src/services/domains/config/ModuleRegistryService.ts';
import type { User } from '../src/types/auth/identity.ts';

/**
 * هندسة التغيير (ECN) والعينة الأولى (FAI):
 *  - دورة ملف التغيير: مسودة ← تقديم ← اعتماد (بمستخدم آخر) ← تنفيذ، مع رفض
 *    الاعتماد الذاتي والانتقالات غير المسموحة، وربط النسخة الناتجة من BOM.
 *  - العينة الأولى: إنشاء من أمر إنتاج، حساب نتيجة كل قياس آليًا مقابل
 *    التفاوت، ورفض اعتماد عينة بها قياس راسب.
 *
 * ملاحظة: جدول التدقيق append-only، لذا لا يُحذف ما تكتبه الخدمات فيه.
 */

const ADMIN: User = {
  id: 'usr_ecnfai_admin', username: 'ecnfai-admin', fullName: 'ECN FAI Admin',
  role: 'ADMIN', isActive: true, createdAt: '', updatedAt: '',
};
const APPROVER: User = {
  id: 'usr_ecnfai_approver', username: 'ecnfai-approver', fullName: 'ECN FAI Approver',
  role: 'PRODUCTION_MANAGER', isActive: true, createdAt: '', updatedAt: '',
};
const MAIN_BRANCH_ID = 'br_main';

function insertUser(db: DatabaseManager, user: User): void {
  db.run(
    `INSERT OR REPLACE INTO users (id, username, password_hash, full_name, role, is_active)
     VALUES (?, ?, 'test', ?, ?, 1)`,
    [user.id, user.username, user.fullName, user.role],
  );
  db.run('INSERT OR IGNORE INTO users_branches (user_id, branch_id) VALUES (?, ?)', [user.id, MAIN_BRANCH_ID]);
}

function asUser(user: User): void {
  AuthService.setCurrentUser(user);
  PermissionService.invalidate(user);
}

async function boot(): Promise<DatabaseManager> {
  const db = DatabaseManager.getInstance();
  await db.initialize();
  PermissionService.seed();
  insertUser(db, ADMIN);
  insertUser(db, APPROVER);
  asUser(ADMIN);
  if (!ModuleRegistryService.isModuleEnabled('manufacturing')) {
    ModuleRegistryService.activate('manufacturing', ADMIN);
    asUser(ADMIN);
  }
  return db;
}

const created = { products: [] as string[], boms: [] as string[], orders: [] as string[] };

function createProduct(suffix: string, name: string): string {
  const db = DatabaseManager.getInstance();
  const categoryId = db.query<{ id: string }>('SELECT id FROM categories LIMIT 1')[0]?.id;
  const brandId = db.query<{ id: string }>('SELECT id FROM brands LIMIT 1')[0]?.id;
  const product = new ProductService().createProduct({
    sku: 'ECNF-' + suffix, barcode: 'ECNF-BC-' + suffix, name, categoryId, brandId,
  } as any);
  created.products.push(product.id);
  return product.id;
}

/** منتج تام + مكوّن + BOM مفعّل. */
async function productWithBom(suffix: string): Promise<{ finished: string; component: string; bomId: string }> {
  const service = new ManufacturingService();
  const finished = createProduct(suffix + '-FIN', 'منتج هندسة ' + suffix);
  const component = createProduct(suffix + '-CMP', 'مكوّن هندسة ' + suffix);
  const bom = await service.createBom({
    productId: finished,
    name: 'BOM هندسة ' + suffix,
    items: [{ componentProductId: component, quantity: 1 }],
  });
  created.boms.push(bom.id);
  service.activateBom(bom.id);
  return { finished, component, bomId: bom.id };
}

function cleanup(): void {
  const db = DatabaseManager.getInstance();
  const attempt = (sql: string, params: unknown[] = []): void => {
    try { db.run(sql, params); } catch { /* صف محمي أو مرتبط بدفتر ثابت */ }
  };
  for (const orderId of created.orders) {
    attempt("DELETE FROM manufacturing_first_article_measurements WHERE inspection_id IN (SELECT id FROM manufacturing_first_articles WHERE production_order_id = ?)", [orderId]);
    attempt('DELETE FROM manufacturing_first_articles WHERE production_order_id = ?', [orderId]);
    attempt('DELETE FROM production_order_operations WHERE order_id = ?', [orderId]);
    attempt('DELETE FROM production_order_materials WHERE order_id = ?', [orderId]);
    attempt('DELETE FROM production_orders WHERE id = ?', [orderId]);
  }
  for (const bomId of created.boms) {
    attempt('DELETE FROM bom_items WHERE bom_id = ?', [bomId]);
    attempt('DELETE FROM bills_of_materials WHERE id = ?', [bomId]);
  }
  for (const productId of created.products) attempt('DELETE FROM products WHERE id = ?', [productId]);
  attempt('DELETE FROM manufacturing_ecn_lines WHERE ecn_id IN (SELECT id FROM manufacturing_engineering_changes)');
  attempt('DELETE FROM manufacturing_engineering_changes');
  attempt("DELETE FROM users_branches WHERE user_id IN ('usr_ecnfai_approver')");
  attempt("DELETE FROM users WHERE id IN ('usr_ecnfai_approver')");
}

test('ECN: draft → submit → approve (second actor) → implement, with guarded transitions', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  try {
    const { finished, bomId } = await productWithBom('A');

    const ecn = await service.createEcn({
      title: 'تغيير كمية مكوّن',
      reason: 'تحسين المتانة',
      productId: finished,
      bomId,
      lines: [{ changeType: 'UPDATE', componentProductId: finished, quantityBefore: 1, quantityAfter: 1.5 }],
    });
    assert.match(ecn.ecnNumber, /^ECN-\d{4}-\d{4}$/, 'ECN numbers are ECN-YYYY-NNNN');
    assert.equal(ecn.status, 'DRAFT');
    assert.equal(ecn.lines.length, 1, 'change lines are persisted with the file');

    await assert.rejects(
      service.createEcn({ title: '', reason: 'سبب' }),
      /العنوان|عنوان/,
      'a title is required',
    );

    // اعتماد الذات ممنوع.
    const submitted = service.submitEcn(ecn.id);
    assert.equal(submitted.status, 'SUBMITTED');
    assert.throws(() => service.approveEcn(ecn.id), /اعتماد|المستخدم|آخر/, 'self approval is refused');

    // التعديل بعد التقديم ممنوع.
    await assert.rejects(
      service.updateEcn(ecn.id, { title: 'تعديل متأخر' }),
      /مسودة|تقديم/,
      'the file cannot be edited once submitted',
    );

    // محاولة رفض ملف غير مُقدَّم.
    asUser(APPROVER);
    const approved = service.approveEcn(ecn.id);
    assert.equal(approved.status, 'APPROVED');
    assert.equal(approved.approvedBy, APPROVER.id);
    assert.throws(() => service.rejectEcn(ecn.id, 'غير مبرر'), /انتقال|حالة/, 'approved files cannot be rejected');

    // التنفيذ: معرّف BOM غير موجود مرفوض.
    asUser(ADMIN);
    assert.throws(
      () => service.implementEcn(ecn.id, { resultingBomId: 'bom_missing_xyz' }),
      /غير موجود/,
      'implementation validates the resulting BOM',
    );
    const implemented = service.implementEcn(ecn.id, { resultingBomId: bomId, note: 'تم إصدار نسخة جديدة' });
    assert.equal(implemented.status, 'IMPLEMENTED');
    assert.equal(implemented.resultingBomId, bomId);
    assert.throws(() => service.cancelEcn(ecn.id, 'إلغاء'), /منفَّذ/, 'implemented files cannot be cancelled');

    // مسار الرفض.
    const second = await service.createEcn({
      title: 'تغيير مرفوض',
      reason: 'تجربة رفض',
      productId: finished,
      lines: [{ changeType: 'ADD', componentProductId: finished, quantityAfter: 2 }],
    });
    service.submitEcn(second.id);
    asUser(APPROVER);
    assert.throws(() => service.rejectEcn(second.id, '  '), /سبب/, 'rejection reason is mandatory');
    const rejected = service.rejectEcn(second.id, 'غير مبرر فنيًا');
    assert.equal(rejected.status, 'REJECTED');

    // مسار الإلغاء من المسودة.
    asUser(ADMIN);
    const third = await service.createEcn({
      title: 'تغيير ملغى',
      reason: 'تجربة إلغاء',
      lines: [{ changeType: 'REMOVE', componentProductId: finished }],
    });
    const cancelled = service.cancelEcn(third.id, 'توقف الطلب');
    assert.equal(cancelled.status, 'CANCELLED');

    const list = service.getEcns({ limit: 50 });
    assert.ok(list.length >= 3, 'files are listed');
    const implementedOnly = service.getEcns({ status: 'IMPLEMENTED', limit: 50 });
    assert.ok(implementedOnly.every((row) => row.status === 'IMPLEMENTED'));
    assert.ok(implementedOnly.some((row) => row.id === ecn.id));
  } finally {
    cleanup();
  }
});

test('FAI: measurements are evaluated against tolerance and a failing sample cannot pass', async () => {
  const db = await boot();
  const service = new ManufacturingService();
  try {
    const { finished, bomId } = await productWithBom('F');
    const order = await service.createProductionOrder({ productId: finished, bomId, quantity: 3 });
    created.orders.push(order.id);

    assert.throws(
      () => service.createFirstArticle({ productionOrderId: 'po_missing', sampleSize: 1 }),
      /أمر الإنتاج|موجود/,
      'the production order must exist',
    );

    const fai = service.createFirstArticle({
      productionOrderId: order.id,
      sampleSize: 2,
      requestNote: 'عينة أولى للاعتماد',
      measurements: [
        { characteristic: 'الطول', specification: '100 ± 0.5', nominal: 100, tolerancePlus: 0.5, toleranceMinus: 0.5, measured: 100.2 },
        { characteristic: 'العرض', specification: '50 ± 0.5', nominal: 50, tolerancePlus: 0.5, toleranceMinus: 0.5, measured: 52 },
      ],
    });
    assert.match(fai.inspectionNumber, /^FAI-\d{4}-\d{4}$/, 'FAI numbers are FAI-YYYY-NNNN');
    assert.equal(fai.status, 'PENDING');
    assert.equal(fai.measurements.length, 2);
    const length = fai.measurements.find((row) => row.characteristic === 'الطول')!;
    const width = fai.measurements.find((row) => row.characteristic === 'العرض')!;
    assert.equal(length.result, 'PASS', 'in-tolerance measurement passes automatically');
    assert.equal(width.result, 'FAIL', 'out-of-tolerance measurement fails automatically');

    assert.throws(
      () => service.decideFirstArticle(fai.id, { decision: 'PASSED' }),
      /راسب/,
      'a sample with failing measurements cannot be approved',
    );

    const decided = service.decideFirstArticle(fai.id, { decision: 'FAILED', note: 'العرض خارج التفاوت' });
    assert.equal(decided.status, 'FAILED');
    assert.equal(decided.inspectedBy, ADMIN.id);
    assert.ok(decided.inspectedAt, 'the inspection date is stamped');

    // عينة سليمة تُعتمد.
    const good = service.createFirstArticle({
      productionOrderId: order.id,
      sampleSize: 1,
      measurements: [
        { characteristic: 'السماكة', nominal: 5, tolerancePlus: 0.1, toleranceMinus: 0.1, measured: 5.05 },
      ],
    });
    const passed = service.decideFirstArticle(good.id, { decision: 'PASSED', note: 'في التفاوت' });
    assert.equal(passed.status, 'PASSED');

    assert.throws(() => service.cancelFirstArticle(good.id, 'إلغاء'), /إلغاء عينة|اعتمادها أو رفضها/, 'decided samples cannot be cancelled');

    const status = service.getOrderFirstArticleStatus(order.id);
    assert.equal(typeof status.required, 'boolean');
    assert.ok(status.status === 'PASSED' || status.status === 'FAILED');
    assert.ok(status.inspectionNumber);

    const list = service.getFirstArticles({ productionOrderId: order.id, limit: 20 });
    assert.equal(list.length, 2, 'both inspections are listed for the order');
  } finally {
    cleanup();
  }
});
