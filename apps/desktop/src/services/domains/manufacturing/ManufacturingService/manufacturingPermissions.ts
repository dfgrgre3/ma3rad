/**
 * وظائف التصنيع الحساسة وأكواد الصلاحيات الدقيقة المقابلة لها.
 *
 * `manufacturing.manage` يظل صلاحية إدارة عامة (إعدادات/بيانات مرجعية)، لكنه لم
 * يعد كافياً وحده لتنفيذ الوظائف الحساسة: كل وظيفة هنا لها كود مستقل يمكن منحه
 * أو سحبه على حدة، وتُطبَّق عليها قواعد فصل المهام.
 */
export const MANUFACTURING_ACTION_PERMISSIONS = {
  /** مشاهدة بيانات التصنيع. */
  view: 'manufacturing.orders.view',
  /** إنشاء أمر إنتاج. */
  create: 'manufacturing.orders.create',
  /** تعديل أمر إنتاج. */
  update: 'manufacturing.orders.update',
  /** إطلاق/إصدار الأمر للإنتاج. */
  release: 'manufacturing.orders.release',
  /** اعتماد أو رفض الأمر. */
  approve: 'manufacturing.orders.approve',
  /** صرف الخامات لأمر الإنتاج. */
  issueMaterials: 'manufacturing.materials.issue',
  /** استلام الإنتاج التام. */
  receive: 'manufacturing.receipts.receive',
  /** تحرير حجز الجودة (QC Hold). */
  releaseQcHold: 'manufacturing.quality.release',
  /** اعتماد الهالك/إعادة التشغيل. */
  approveScrap: 'manufacturing.scrap.approve',
  /** إغلاق أمر الإنتاج. */
  close: 'manufacturing.orders.close',
  /** إعادة فتح أمر مغلق. */
  reopen: 'manufacturing.orders.reopen',
  /** إدارة الماكينات والأصول الصناعية. */
  assets: 'manufacturing.assets.manage',
  /** إعداد الاتصالات الصناعية OT (البوابات والمراقبون). */
  ot: 'manufacturing.ot.configure',
} as const;

export type ManufacturingActionPermission =
  typeof MANUFACTURING_ACTION_PERMISSIONS[keyof typeof MANUFACTURING_ACTION_PERMISSIONS];

/** أسماء عربية للعرض في شاشة الصلاحيات والتقارير. */
export const MANUFACTURING_ACTION_LABELS: Record<ManufacturingActionPermission, string> = {
  'manufacturing.orders.view': 'مشاهدة بيانات التصنيع',
  'manufacturing.orders.create': 'إنشاء أمر إنتاج',
  'manufacturing.orders.update': 'تعديل أمر إنتاج',
  'manufacturing.orders.release': 'إطلاق أمر إنتاج',
  'manufacturing.orders.approve': 'اعتماد/رفض أمر إنتاج',
  'manufacturing.materials.issue': 'صرف خامات الإنتاج',
  'manufacturing.receipts.receive': 'استلام الإنتاج التام',
  'manufacturing.quality.release': 'تحرير حجز الجودة',
  'manufacturing.scrap.approve': 'اعتماد الهالك وإعادة التشغيل',
  'manufacturing.orders.close': 'إغلاق أمر إنتاج',
  'manufacturing.orders.reopen': 'إعادة فتح أمر إنتاج',
  'manufacturing.assets.manage': 'إدارة الماكينات والأصول',
  'manufacturing.ot.configure': 'إعداد الاتصالات الصناعية OT',
};

/** أنواع السجلات والواجبات المستخدمة في محرك فصل المهام. */
export const MANUFACTURING_SOD = {
  orderCreate: { recordType: 'PRODUCTION_ORDER', duty: 'CREATE' },
  orderApprove: { recordType: 'PRODUCTION_ORDER', duty: 'APPROVE' },
  orderRelease: { recordType: 'PRODUCTION_ORDER', duty: 'RELEASE' },
  orderClose: { recordType: 'PRODUCTION_ORDER', duty: 'CLOSE' },
  orderReopen: { recordType: 'PRODUCTION_ORDER', duty: 'REOPEN' },
  scrapRecord: { recordType: 'SCRAP', duty: 'RECORD' },
  scrapApprove: { recordType: 'SCRAP', duty: 'APPROVE' },
  qcHoldPlace: { recordType: 'QUALITY_HOLD', duty: 'PLACE_HOLD' },
  qcHoldRelease: { recordType: 'QUALITY_HOLD', duty: 'RELEASE_HOLD' },
} as const;
