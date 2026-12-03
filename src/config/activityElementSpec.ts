import { getEffectiveBusinessType } from '../services/domains/config/BusinessTypeService';
import { getBusinessProfile } from './businessProfiles';
import { isActivityPathHidden } from './activityPageVisibility';

/**
 * Per-page element spec.
 *
 * Page-level hiding lives in `activityPageVisibility.ts` and whole-section
 * copy in `activityPageCopy*`; this registry controls the elements *inside* a
 * visible page: action buttons, tabs, panels and inline controls.
 *
 * Keys of `PAGE_ELEMENT_RULES` are route paths. A rule set applies to its
 * exact path and, when no exact entry exists, to descendant paths (so
 * `/customers/:id` inherits `/customers` element rules).
 *
 * Each element rule supports:
 * - `hiddenFor`: activity ids or family ids for which the element is hidden.
 * - `hiddenPath` / `hiddenPaths`: the element is hidden whenever the
 *   referenced route is hidden for the activity — keeps button visibility
 *   automatically in sync with page visibility (e.g. a "POS checkout"
 *   button disappears exactly when `/pos` is hidden).
 * - `labels`: activity id or family id → label override (activity wins over
 *   family). Used for button/tab wording that differs per sector.
 */

export interface ActivityElementRule {
  hiddenFor?: string[];
  /** Element is hidden unless the activity or its family is listed here. */
  onlyFor?: string[];
  hiddenPath?: string;
  hiddenPaths?: string[];
  labels?: Record<string, string>;
}

export type ActivityPageElementRules = Record<string, ActivityElementRule>;

/** Activity/family groups reused across rules. */
const SERVICE_OFFICES = ['professional_services', 'healthcare', 'education', 'construction'];
const NO_MARKETING = ['professional_services', 'healthcare', 'education'];

/** Compact label map for the five selectable activities: ceramics, showroom, manufacturing, restaurant, custom. */
const d5 = (
  ceramics: string,
  showroom: string,
  manufacturing: string,
  restaurant: string,
  custom: string,
): Record<string, string> => ({ ceramics, showroom, manufacturing, restaurant, custom });

export const PAGE_ELEMENT_RULES: Record<string, ActivityPageElementRules> = {
  // ── Daily workspace ────────────────────────────────────────────────
  '/daily/sales': {
    'quick-sale': { hiddenPath: '/pos', labels: { hospitality: 'حجز سريع', education: 'تسجيل قسط', workshop: 'أمر شغل سريع', healthcare: 'موعد كشف', construction: 'مستخلص سريع' } },
    'new-sale': { labels: { hospitality: 'حجز إقامة', education: 'تسجيل قسط', workshop: 'أمر شغل جديد', healthcare: 'موعد كشف', construction: 'مستخلص جديد', restaurant: 'فاتورة مطعم' } },
    'payment': {},
    'void': {},
  },
  '/daily/purchases': {
    'quick-purchase': { labels: { manufacturing: 'فاتورة خامات', construction: 'فاتورة مورد', import_export: 'فاتورة استيراد', logistics: 'فاتورة تشغيل', hospitality: 'توريد مستلزمات', healthcare: 'فاتورة مستلزمات', education: 'فاتورة مشتريات', workshop: 'فاتورة قطع غيار', professional_services: 'فاتورة مكتب' } },
    'payment': {},
    'void': {},
    'print': {},
    'details': {},
  },
  '/daily/expenses': {
    'new-expense': {},
  },
  '/daily/debts': {
    'collect': { labels: { hospitality: 'تحصيل نزيل', healthcare: 'تحصيل مريض', education: 'تحصيل ولي أمر' } },
    'installments': { hiddenPath: '/finance/installments' },
  },

  // ── Sales hub ──────────────────────────────────────────────────────
  '/sales': {
    'pos-checkout': { hiddenPath: '/pos' },
    'new-invoice': { labels: { hospitality: 'فاتورة إقامة', education: 'قسط جديد', workshop: 'فاتورة صيانة', healthcare: 'فاتورة كشف', construction: 'مستخلص جديد', import_export: 'فاتورة تصدير', logistics: 'بوليصة شحن', manufacturing: 'أمر تسليم', restaurant: 'فاتورة مطعم' } },
    'new-order': { hiddenPath: '/orders', labels: { workshop: 'أمر شغل', healthcare: 'موعد كشف', education: 'تسجيل طالب', hospitality: 'حجز غرفة', construction: 'أمر تنفيذ' } },
    'new-quotation': { hiddenPath: '/quotations', labels: { workshop: 'تقدير صيانة', healthcare: 'عرض باقة', education: 'عرض دورة', hospitality: 'عرض إقامة', construction: 'مقايسة' } },
    'new-return': { hiddenPath: '/returns' },
    'after-sales': { hiddenPath: '/sales/after-sales', labels: { workshop: 'ضمانات الصيانة', home_appliances: 'الضمانات', electronics: 'الضمانات', automotive: 'الضمانات' } },
    'promotions': { hiddenPath: '/promotions' },
    'installments': { hiddenPath: '/finance/installments' },
    'statement': { hiddenPath: '/sales/statement', labels: { hospitality: 'كشف حساب النزيل', healthcare: 'كشف حساب المريض', education: 'كشف حساب ولي الأمر', restaurant: 'كشف حساب ضيف' } },
    'electronic-invoicing': { hiddenPath: '/sales/e-invoicing' },
    'export': {},
    'print': {},
    'collect-payment': { labels: { restaurant: 'تحصيل من ضيف' } },
    'sales-return': { hiddenPath: '/returns' },
    'warranty': { hiddenPath: '/sales/after-sales' },
  },
  '/sales/cycle': {},
  '/sales/statement': {
    'print': {},
    'export': {},
    'send': {},
  },
  '/sales/orders-deposits': {
    'new-reservation': { labels: { hospitality: 'حجز غرفة', education: 'حجز مقعد', ceramics: 'حجز مساحة', furniture: 'حجز قطعة' } },
    'new-order': { hiddenPath: '/orders' },
    'deposit': {},
    'print': {},
  },
  '/sales/after-sales': {
    'new-warranty': {},
    'new-claim': { labels: { hospitality: 'بلاغ نزيل' } },
  },
  '/quotations': {
    'new-quotation': { labels: { workshop: 'تقدير صيانة', healthcare: 'عرض باقة', education: 'عرض دورة', hospitality: 'عرض إقامة', construction: 'مقايسة جديدة' } },
    'convert': {},
    'print': {},
    'export': {},
  },
  '/orders': {
    'new-order': { labels: { workshop: 'أمر شغل', healthcare: 'موعد كشف', education: 'تسجيل طالب', hospitality: 'حجز', construction: 'أمر تنفيذ', logistics: 'طلب توصيل', manufacturing: 'أمر إنتاج' } },
    'convert': {},
    'print': {},
    'export': {},
  },
  '/returns': {
    'new-return': {},
    'print': {},
    'export': {},
  },
  '/pos': {
    'hold': {},
    'discount': { hiddenFor: NO_MARKETING },
    'promotions': { hiddenPath: '/promotions', hiddenFor: NO_MARKETING },
    'loyalty': { hiddenFor: NO_MARKETING },
    'customer': {},
    'sales-rep': { labels: { restaurant: 'الويتر / المسؤول' } },
    'split-payment': {},
    'receipt': { labels: { hospitality: 'فاتورة الإقامة' } },
    'receipt-print': {},
    'grade-filter': { hiddenFor: ['restaurant', 'manufacturing', 'custom'] },
    'size-filter': { hiddenFor: ['restaurant', 'manufacturing', 'custom'] },
    'color-filter': { hiddenFor: ['restaurant'] },
    'supplier-filter': { hiddenFor: ['restaurant'] },
    'stock-range-filter': { hiddenFor: ['restaurant'] },
    'catalog-calculator': { hiddenFor: ['restaurant', 'manufacturing', 'custom'] },
    'customer-display': {},
    'touch-mode': {},
    'discounted-stock': { hiddenFor: ['restaurant', 'manufacturing', 'custom'] },
    'delivery-order': {},
  },
  '/ceramics': {
    'calculator': { onlyFor: ['ceramics'] },
    'save-design': {},
  },
  '/retail': {},
  '/construction-estimate': {
    'print': {},
    'export': {},
    'convert-quotation': { hiddenPath: '/quotations' },
  },

  // ── Inventory hub ──────────────────────────────────────────────────
  '/inventory': {
    'new-transfer': { hiddenPath: '/inventory/transfers' },
    'new-count': { hiddenPath: '/inventory/counts' },
    'new-adjustment': { hiddenPath: '/inventory/adjustments' },
    'expiry': { hiddenPath: '/inventory/expiry' },
    'ledger': { hiddenPath: '/inventory/ledger' },
    'export': {},
    'print': {},
  },
  '/inventory/hub': {},
  '/inventory/ledger': {
    'export': {},
    'print': {},
  },
  '/inventory/counts': {
    'new-count': {},
    'approve': {},
    'post': {},
    'print': {},
  },
  '/inventory/valuation': {
    'export': {},
    'print': {},
  },
  '/inventory/adjustments': {
    'new-adjustment': {},
    'approve': {},
    'post': {},
    'print': {},
  },
  '/inventory/stock-reservations': {
    'new-reservation': {},
    'release': {},
  },
  '/inventory/reorder-planning': {
    'create-po': { hiddenPath: '/purchases/orders' },
    'export': {},
  },
  '/inventory/locations': {
    'new-location': {},
  },
  '/inventory/damage-quarantine': {
    'quarantine': {},
    'release': {},
    'write-off': {},
  },
  '/inventory/reconciliation': {
    'run': {},
    'export': {},
    'print': {},
  },
  '/inventory/expiry': {
    'new-batch': {},
    'print-labels': { hiddenFor: SERVICE_OFFICES },
  },

  // ── Products ───────────────────────────────────────────────────────
  '/products': {
    'new-product': { labels: { ceramics: 'بلاطة / تصميم جديد', sanitary: 'أداة صحية جديدة', furniture: 'قطعة أثاث', home_appliances: 'جهاز كهربائي', electronics: 'جهاز / إكسسوار', clothing: 'قطعة ملابس', food: 'صنف غذائي', cosmetics: 'منتج تجميل', automotive: 'قطعة غيار', building_materials: 'مادة بناء', lighting: 'منتج إضاءة', ecommerce: 'منتج متجر', hospitality: 'غرفة / خدمة', healthcare: 'خدمة طبية', education: 'دورة / خدمة', workshop: 'قطعة غيار', manufacturing: 'منتج مصنّع', construction: 'بند تنفيذ', import_export: 'بضاعة', logistics: 'خدمة شحن', professional_services: 'ملف خدمة', services: 'خدمة', restaurant: 'صنف منيو جديد', custom: 'منتج / خدمة' } },
    'import': {},
    'export': {},
    'print-barcodes': { hiddenPath: '/products/barcodes', hiddenFor: ['professional_services', 'healthcare', 'education', 'construction', 'logistics'] },
    'categories': { hiddenPath: '/categories' },
    'brands': { hiddenPath: '/brands' },
    'attributes': { hiddenPath: '/products/attributes' },
    'pricing': { hiddenPath: '/pricing' },
    'promotions': { hiddenPath: '/promotions' },
  },
  '/products/attributes': {
    'new-attribute': {},
  },
  '/products/barcodes': {
    'tab': { hiddenFor: ['professional_services', 'healthcare', 'education', 'logistics'] },
    'print': {},
    'export': {},
  },
  '/categories': {
    'new-category': {},
  },
  '/brands': {
    'new-brand': {},
  },
  '/pricing': {
    'new-price-list': {},
    'tiers': {},
    'export': {},
  },
  '/promotions': {
    'new-promotion': { labels: { hospitality: 'عرض فندقي', ecommerce: 'كوبون متجر', education: 'عرض تسجيل' } },
    'export': {},
  },

  // ── Purchasing hub ────────────────────────────────────────────────
  '/purchases': {
    'new-invoice': { labels: { manufacturing: 'فاتورة خامات', construction: 'فاتورة مورد', import_export: 'فاتورة استيراد', logistics: 'فاتورة تشغيل', hospitality: 'توريد مستلزمات', healthcare: 'فاتورة مستلزمات', education: 'فاتورة مشتريات', workshop: 'فاتورة قطع غيار', professional_services: 'فاتورة مكتب', restaurant: 'فاتورة مشتريات مطعم' } },
    'new-request': { hiddenPath: '/purchases/requests' },
    'new-quotation': { hiddenPath: '/purchases/quotations' },
    'new-order': { hiddenPath: '/purchases/orders' },
    'new-receipt': { hiddenPath: '/purchases/receipts' },
    'new-return': { hiddenPath: '/purchases/returns' },
    'claims': { hiddenPath: '/purchases/claims', labels: { import_export: 'مطالبات جمارك', logistics: 'مطالبات شحن', manufacturing: 'مطالبات جودة' } },
    'statement': { hiddenPath: '/purchases/statement' },
    'export': {},
    'print': {},
    'pay-supplier': {},
  },
  '/purchases/requests': {
    'new-request': {},
    'approve': {},
    'convert': {},
  },
  '/purchases/quotations': {
    'new-quotation': {},
    'compare': {},
    'convert': {},
    'print': {},
  },
  '/purchases/orders': {
    'new-order': {},
    'receive': {},
    'close': {},
    'print': {},
    'export': {},
  },
  '/purchases/receipts': {
    'new-receipt': {},
    'print': {},
    'export': {},
  },
  '/purchases/incoming': {
    'new-receipt': { hiddenPath: '/purchases/receipts' },
    'export': {},
    'print': {},
  },
  '/purchases/returns': {
    'new-return': {},
    'print': {},
    'export': {},
  },
  '/purchases/claims': {
    'new-claim': { labels: { import_export: 'مطالبة جمارك', logistics: 'مطالبة شحن', manufacturing: 'مطالبة جودة' } },
    'resolve': {},
    'print': {},
  },
  '/purchases/statement': {
    'print': {},
    'export': {},
  },
  '/suppliers': {
    'new-supplier': { labels: { construction: 'مقاول مواد', import_export: 'مورد / مصدر', logistics: 'شركة شحن', manufacturing: 'مورد خامات', hospitality: 'مورد مستلزمات', healthcare: 'مورد مستلزمات', education: 'مورد مؤسسة', workshop: 'مورد قطع غيار', professional_services: 'مكتب / شريك', restaurant: 'مورد مواد غذائية' } },
    'statement': { hiddenPath: '/purchases/statement' },
    'import': {},
    'export': {},
    'print': {},
  },

  // ── CRM hub ────────────────────────────────────────────────────────
  '/crm/dashboard': {
    'lead': { hiddenPath: '/crm/leads' },
    'pipeline': { hiddenPath: '/crm/pipeline' },
    'campaign': { hiddenPath: '/crm/campaigns' },
    'qa-negotiation': { hiddenFor: ['restaurant'] },
    'title': { labels: { restaurant: 'لوحة الضيوف والولاء', manufacturing: 'لوحة عملاء المصنع وطلبات التوريد', ceramics: 'لوحة عملاء المعرض والمقاولين', showroom: 'لوحة عملاء المعرض' } },
    'description': { labels: { restaurant: 'متابعة الضيوف المتكررين والحجوزات وبرنامج الولاء', manufacturing: 'متابعة طلبات العملاء وعروض الأسعار وأوامر التوريد', ceramics: 'متابعة المقاولين والمهندسين وعروض أسعار البلاط', showroom: 'متابعة زوار المعرض وعروض الأسعار' } },
    'btn-leads': { labels: { restaurant: 'الضيوف المحتملون', manufacturing: 'العملاء المحتملون (طلبات)', ceramics: 'المقاولون والعملاء المحتملون', showroom: 'زوار المعرض المحتملون' } },
    'btn-pipeline': { labels: { restaurant: 'مسار الحجوزات والفعاليات', manufacturing: 'مسار الطلبيات', ceramics: 'مسار عروض الأسعار', showroom: 'مسار البيع' } },
    'funnel-title': { labels: { restaurant: 'مسار الحجوزات والفعاليات', manufacturing: 'مسار الطلبيات الصناعية', ceramics: 'مسار عروض الأسعار والمقايسات', showroom: 'مسار بيع المعرض' } },
    'lost-label': { labels: { restaurant: 'حجوزات ضائعة', manufacturing: 'طلبيات ضائعة', ceramics: 'عروض ضائعة' } },
    'unit-lead': { labels: { restaurant: 'حجز', manufacturing: 'طلبية', ceramics: 'عرض' } },
    'unit-won': { labels: { restaurant: 'حجز مؤكد', manufacturing: 'طلبية مؤكدة', ceramics: 'عرض مقبول' } },
    'unit-lost': { labels: { restaurant: 'حجز ضائع', manufacturing: 'طلبية ضائعة', ceramics: 'عرض ضائع' } },
    'sources-title': { labels: { restaurant: 'مصادر الضيوف', manufacturing: 'مصادر الطلبات', ceramics: 'مصادر عملاء المعرض' } },
    'performers-title': { labels: { restaurant: 'أفضل مسؤولي الحجز', manufacturing: 'أفضل مندوبي المبيعات الصناعية', ceramics: 'أفضل مندوبي المعرض', showroom: 'أفضل مندوبي المعرض' } },
    'recent-title': { labels: { restaurant: 'أحدث الضيوف المحتملين', manufacturing: 'أحدث الطلبات المحتملة', ceramics: 'أحدث المقاولين والعملاء المحتملين' } },
    'kpi-leads': { labels: { restaurant: 'إجمالي الضيوف المحتملين', manufacturing: 'إجمالي الطلبات المحتملة', ceramics: 'إجمالي العملاء والمقاولين المحتملين' } },
    'kpi-pipeline': { labels: { restaurant: 'قيمة الحجوزات المتوقعة', manufacturing: 'قيمة الطلبيات المتوقعة', ceramics: 'قيمة عروض الأسعار المفتوحة' } },
    'kpi-avg-deal': { labels: { restaurant: 'متوسط قيمة الحجز', manufacturing: 'متوسط قيمة الطلبية', ceramics: 'متوسط قيمة المقايسة' } },
    'qa-overdue': { labels: { restaurant: 'متابعات ضيوف متأخرة' } },
    'qa-quotation': { hiddenFor: ['restaurant'], labels: { manufacturing: 'عروض أسعار إنتاج مرسلة', ceramics: 'عروض أسعار بلاط مرسلة' } },
    'nav-leads': { labels: { restaurant: 'إدارة الضيوف المحتملين', manufacturing: 'إدارة الطلبات المحتملة', ceramics: 'إدارة المقاولين والعملاء' } },
    'nav-pipeline': { labels: { restaurant: 'مسار الحجوزات', manufacturing: 'مسار الطلبيات', ceramics: 'مسار عروض الأسعار' } },
    'nav-activities': { labels: { restaurant: 'المتابعة والتواصل مع الضيوف', manufacturing: 'المتابعة والزيارات الصناعية', ceramics: 'زيارات الموقع والمتابعة' } },
    'nav-activities-desc': { labels: { restaurant: 'مكالمات وتأكيد الحجوزات', ceramics: 'مكالمات وزيارات مواقع ومواعيد' } },
    'nav-campaigns': { labels: { restaurant: 'عروض وحملات الولاء', ceramics: 'حملات المعرض والعروض' } },
    'stage-QUOTATION': { labels: { restaurant: 'عرض باقة', manufacturing: 'عرض سعر إنتاج', ceramics: 'عرض سعر بلاط' } },
    'stage-NEGOTIATION': { labels: { restaurant: 'تأكيد التفاصيل', manufacturing: 'تفاوض على الكميات' } },
    'stage-WON': { labels: { restaurant: 'حجز مؤكد', manufacturing: 'طلبية مؤكدة', ceramics: 'عرض مقبول' } },
    'stage-LOST': { labels: { restaurant: 'حجز ملغي', manufacturing: 'طلبية ملغاة', ceramics: 'عرض مرفوض' } },
    'source-WALK_IN': { labels: { restaurant: 'زيارة المطعم', manufacturing: 'زيارة المصنع' } },
    'source-ENGINEER': { labels: { restaurant: 'منظم فعاليات', manufacturing: 'مهندس مشتريات' } },
    'source-CONTRACTOR': { labels: { restaurant: 'شركة / جهة', manufacturing: 'مقاول توريد' } },
  },
  '/crm/leads': {
    'new-lead': { labels: { hospitality: 'نزيل محتمل', healthcare: 'مريض جديد', education: 'طالب محتمل', workshop: 'سيارة جديدة', construction: 'مشروع محتمل', ecommerce: 'عميل متجر' } },
    'convert': {},
  },
  '/crm/pipeline': {
    'new-lead': { hiddenPath: '/crm/leads' },
    'lead': { hiddenPath: '/crm/leads' },
    'move-stage': {},
  },
  '/crm/activities': {
    'new-activity': {},
    'complete': {},
  },
  '/crm/campaigns': {
    'new-campaign': { labels: { hospitality: 'عرض فندقي', education: 'حملة تسجيل', healthcare: 'حملة فحوصات', ecommerce: 'حملة متجر' } },
    'send': {},
  },
  '/customers': {
    'new-customer': { labels: { hospitality: 'نزيل', healthcare: 'مريض', education: 'طالب / ولي أمر', workshop: 'عميل / سيارة', construction: 'صاحب مشروع', import_export: 'عميل / موزع', logistics: 'عميل شحن', restaurant: 'ضيف جديد' } },
    'imported-products': { hiddenPath: '/customers/imported-products' },
    'ready-deliveries': { hiddenPath: '/customers/ready-deliveries' },
    'statement': { hiddenPath: '/sales/statement' },
    'projects': { hiddenPath: '/projects' },
    'contracts': { hiddenPath: '/contracts' },
    'documents': { hiddenPath: '/documents' },
    'import': {},
    'export': {},
    'print': {},
    'collect-payment': { labels: { hospitality: 'تحصيل نزيل', healthcare: 'تحصيل مريض', education: 'تحصيل ولي أمر', restaurant: 'تحصيل من ضيف' } },
  },
  '/customers/imported-products': {
    'new-imported-product': {},
    'link-order': { hiddenPath: '/orders' },
    'export': {},
  },
  '/customers/ready-deliveries': {
    'deliver': { hiddenPath: '/deliveries' },
    'print': {},
  },
  '/partners': {
    'new-partner': {},
    'statement': {},
    'import': {},
    'export': {},
  },

  // ── Projects / operations ──────────────────────────────────────────
  '/projects': {
    'new-project': { labels: { construction: 'مشروع جديد', hospitality: 'فعالية', education: 'دفعة / عام دراسي', manufacturing: 'أمر إنتاج', logistics: 'عقد نقل', import_export: 'صفقة استيراد', healthcare: 'حملة طبية', workshop: 'مشروع صيانة' } },
    'execution': { hiddenPath: '/projects/execution' },
    'sites': { hiddenPath: '/projects/sites' },
    'boq': { hiddenPath: '/projects/boq' },
    'export': {},
  },
  '/projects/execution': {
    'new-milestone': {},
    'certificate': {},
    'print': {},
  },
  '/projects/sites': {
    'new-site': {},
    'daily-report': {},
  },
  '/projects/boq': {
    'new-item': {},
    'export': {},
    'print': {},
  },
  '/education': {
    'new-course': {},
    'new-student': { hiddenPath: '/customers' },
    'installments': { hiddenPath: '/finance/installments' },
    'attendance': {},
    'tab-fees': { hiddenPath: '/finance/installments' },
  },
  '/time-billing': {
    'new-matter': {},
    'new-time-entry': {},
    'invoice': { hiddenPath: '/sales' },
    'print': {},
  },

  // ── Fleet / operations ─────────────────────────────────────────────
  '/fleet/dashboard': {
    'delivery': { hiddenPath: '/deliveries' },
    'driver': { hiddenPath: '/drivers' },
    'vehicle': { hiddenPath: '/vehicles' },
    'title': { labels: { restaurant: 'لوحة توصيل الطلبات والسائقين', manufacturing: 'لوحة الشحن والنقل الصناعي', ceramics: 'لوحة توصيل البلاط والمركبات', showroom: 'لوحة توصيل طلبات المعرض' } },
    'description': { labels: { restaurant: 'متابعة طلبات الدليفري والسائقين وتسوية التحصيل', manufacturing: 'متابعة شحنات المنتجات والخامات والمركبات', ceramics: 'متابعة توصيل البلاط للمواقع وحمولات المركبات', showroom: 'متابعة توصيل مشتريات المعرض' } },
    'btn-deliveries': { labels: { restaurant: 'طلبات الدليفري', manufacturing: 'الشحنات', ceramics: 'توصيلات المواقع' } },
    'btn-drivers': { labels: { restaurant: 'مندوبو الدليفري', manufacturing: 'سائقو الشحن', ceramics: 'سائقو التوصيل' } },
    'kpi-total': { labels: { restaurant: 'إجمالي طلبات الدليفري', manufacturing: 'إجمالي الشحنات', ceramics: 'إجمالي توصيلات المواقع' } },
    'delivered-today': { labels: { restaurant: 'وصلت اليوم', manufacturing: 'شُحنت اليوم', ceramics: 'سُلّمت للموقع اليوم' } },
    'kpi-fees': { labels: { restaurant: 'رسوم التوصيل المحصلة', manufacturing: 'إيراد الشحن', ceramics: 'رسوم التوصيل للمواقع' } },
    'kpi-fees-sub': { labels: { restaurant: 'من طلبات الدليفري المكتملة', manufacturing: 'من الشحنات المكتملة' } },
    'kpi-drivers': { labels: { restaurant: 'مندوبو دليفري نشطون', manufacturing: 'سائقو شحن نشطون' } },
    'vehicles-available': { labels: { restaurant: 'دراجات/مركبات متاحة', manufacturing: 'شاحنات متاحة', ceramics: 'سيارات نقل متاحة' } },
    'kpi-failed': { labels: { restaurant: 'طلبات لم تصل', manufacturing: 'شحنات فاشلة', ceramics: 'توصيلات مواقع فاشلة' } },
    'st-pending': { labels: { restaurant: 'طلبات بانتظار مندوب', manufacturing: 'شحنات بانتظار التحميل', ceramics: 'توصيلات بانتظار الجدولة' } },
    'st-transit': { labels: { restaurant: 'في الطريق للضيف', manufacturing: 'في الطريق للعميل', ceramics: 'في الطريق للموقع' } },
    'st-maintenance': { hiddenPath: '/vehicles', labels: { manufacturing: 'شاحنات في الصيانة', ceramics: 'سيارات نقل في الصيانة', restaurant: 'دراجات في الصيانة' } },
    'status-DELIVERED': { labels: { restaurant: 'وصل للضيف', manufacturing: 'تم الشحن', ceramics: 'سُلّمت للموقع' } },
    'status-FAILED': { labels: { restaurant: 'لم يصل الطلب', manufacturing: 'فشل الشحن' } },
    'status-IN_TRANSIT': { labels: { restaurant: 'في الطريق للضيف', ceramics: 'في الطريق للموقع' } },
    'recent-title': { labels: { restaurant: 'أحدث طلبات الدليفري', manufacturing: 'أحدث الشحنات', ceramics: 'أحدث توصيلات المواقع' } },
    'recent-empty': { labels: { restaurant: 'لا توجد طلبات دليفري بعد', manufacturing: 'لا توجد شحنات بعد' } },
    'customer-fallback': { labels: { restaurant: 'ضيف', manufacturing: 'عميل مصنع', ceramics: 'عميل/مقاول' } },
    'drivers-title': { labels: { restaurant: 'أداء مندوبي الدليفري', manufacturing: 'أداء سائقي الشحن' } },
    'unit-trip': { labels: { restaurant: 'طلب', manufacturing: 'شحنة', ceramics: 'حمولة' } },
    'nav-deliveries': { labels: { restaurant: 'إدارة طلبات الدليفري', manufacturing: 'إدارة الشحنات', ceramics: 'أوامر توصيل المواقع' } },
    'nav-deliveries-desc': { labels: { restaurant: 'متابعة الطلبات من المطبخ حتى باب الضيف', manufacturing: 'جدولة ومتابعة شحنات المنتجات', ceramics: 'جدولة حمولات البلاط وتأكيد التسليم' } },
    'nav-drivers-desc': { labels: { restaurant: 'المناديب والورديات وتسوية العهدة', manufacturing: 'سائقو الشحن وتراخيصهم' } },
    'nav-vehicles': { labels: { restaurant: 'الدراجات والمركبات', manufacturing: 'الشاحنات والمركبات', ceramics: 'سيارات النقل' } },
    'nav-vehicles-desc': { labels: { manufacturing: 'حمولة الشاحنات وحالتها', ceramics: 'سعة الحمولة وحالة سيارات النقل' } },
  },
  '/vehicles': {
    'new-vehicle': {},
    'assign-driver': {},
    'maintenance': {},
    'export': {},
  },
  '/drivers': {
    'new-driver': {},
    'assign-vehicle': {},
    'trips': {},
  },
  '/deliveries': {
    'new-delivery': { labels: { logistics: 'شحنة جديدة', ecommerce: 'طلب متجر', import_export: 'شحنة تصدير' } },
    'assign': {},
    'track': {},
    'print': {},
  },
  '/workshop': {
    'new-work-order': { labels: { workshop: 'أمر شغل', automotive: 'أمر صيانة' } },
    'assign-technician': {},
    'parts': { hiddenPath: '/products' },
    'print': {},
  },
  '/manufacturing': {
    // Core production actions
    'new-production-order': {},
    'bom': {},
    'wip': {},
    'quality': {},
    'print': {},
    // Tab visibility — only the manufacturing activity sees all tabs
    'tab-overview': { onlyFor: ['manufacturing'] },
    'tab-orders': { onlyFor: ['manufacturing'] },
    'tab-floor': { onlyFor: ['manufacturing'] },
    'tab-shopFloor': { onlyFor: ['manufacturing'] },
    'tab-lines': { onlyFor: ['manufacturing'] },
    'tab-sales': { onlyFor: ['manufacturing'] },
    'tab-mrp': { onlyFor: ['manufacturing'] },
    'tab-forecast': { onlyFor: ['manufacturing'] },
    'tab-schedule': { onlyFor: ['manufacturing'] },
    'tab-consumption': { onlyFor: ['manufacturing'] },
    'tab-receipts': { onlyFor: ['manufacturing'] },
    'tab-closeReview': { onlyFor: ['manufacturing'] },
    'tab-instructions': { onlyFor: ['manufacturing'] },
    'tab-downtime': { onlyFor: ['manufacturing'] },
    'tab-workCenters': { onlyFor: ['manufacturing'] },
    'tab-boms': { onlyFor: ['manufacturing'] },
    'tab-traceability': { onlyFor: ['manufacturing'] },
    'tab-quality': { onlyFor: ['manufacturing'] },
    'tab-scrap': { onlyFor: ['manufacturing'] },
    'tab-maintenance': { onlyFor: ['manufacturing'] },
    'tab-hse': { onlyFor: ['manufacturing'] },
    'tab-costing': { onlyFor: ['manufacturing'] },
    // Extra actions hidden for non-manufacturing
    'new-work-center': { onlyFor: ['manufacturing'] },
    'schedule': { onlyFor: ['manufacturing'] },
    'cost-analysis': { onlyFor: ['manufacturing'] },
    'hse-incident': { onlyFor: ['manufacturing'] },
  },
  '/operations/shifts': {
    'new-shift': {},
    'open': {},
    'close': {},
    'count-cash': {},
  },
  '/facility-management': {
    'new-site': {},
    'maintenance': {},
    'contract': {},
    'safety': {},
  },
  '/warehouses': {
    'new-warehouse': {},
  },
  '/branches': {
    'new-branch': {},
  },

  // ── Hospitality ────────────────────────────────────────────────
  '/hospitality': {
    'rooms': {},
    'new-room': {},
    'guests': {},
    'reservations': { hiddenPath: '/sales/orders-deposits' },
    'housekeeping': {},
    'folio': {},
  },

  // ── Finance hub ────────────────────────────────────────────────────
  '/finance': {},
  '/finance/calendar': {
    'new-event': {},
  },
  '/finance/fiscal-closing': {
    'run': {},
    'audit': {},
    'reopen': {},
  },
  '/cashboxes': {
    'new-cashbox': {},
    'open': {},
    'close': {},
    'transfer': {},
    'count': {},
  },
  '/finance/expenses': {
    'new-expense': { labels: { construction: 'مصروف موقع', hospitality: 'مصروف فندقي', healthcare: 'مصروف عيادة', education: 'مصروف مؤسسة', workshop: 'مصروف ورشة', manufacturing: 'مصروف إنتاج', restaurant: 'مصروف مطعم' } },
    'approve': {},
    'print': {},
    'export': {},
  },
  '/finance/accounts': {
    'new-account': {},
    'tree': {},
  },
  '/finance/journal': {
    'new-entry': { labels: { construction: 'قيد مشروع', hospitality: 'قيد فندقي', healthcare: 'قيد عيادة', education: 'قيد مؤسسي', workshop: 'قيد ورشة', manufacturing: 'قيد إنتاج', restaurant: 'قيد مطعم' } },
    'post': {},
    'reverse': {},
    'print': {},
    'export': {},
  },
  '/finance/cheques': {
    'new-cheque': {},
    'deposit': {},
    'collect': {},
    'return': {},
    'print': {},
  },
  '/finance/bank-reconciliation': {
    'new-bank-account': {},
    'import-statement': {},
    'match': {},
    'post': {},
  },
  '/finance/consistency-audit': {
    'run': {},
    'export': {},
  },
  '/finance/budgets-cost-centers': {
    'new-budget': {},
    'new-cost-center': { labels: { construction: 'مركز تكلفة موقع', hospitality: 'مركز تكلفة فندقي', education: 'مركز تكلفة أكاديمي' } },
    'variance': {},
  },
  '/finance/epayment-settlements': {
    'new-gateway': {},
    'settle': {},
    'export': {},
  },
  '/finance/assets': {
    'new-asset': { labels: { construction: 'أصل موقع', hospitality: 'أصل فندقي', healthcare: 'جهاز عيادة', education: 'أصل مؤسسة', workshop: 'معدات ورشة', manufacturing: 'آلة إنتاج' } },
    'depreciate': {},
    'dispose': {},
    'print': {},
  },
  '/finance/receivables': {},
  '/finance/other-receivables': {
    'new-receivable': { labels: { import_export: 'مطالبة عميل', logistics: 'مطالبة شحن', construction: 'مطالبة مشروع', hospitality: 'مطالبة نزيل', healthcare: 'مطالبة تأمين' } },
    'collect': {},
    'print': {},
  },
  '/finance/installments': {
    'new-plan': { labels: { education: 'خطة أقساط طلابية', hospitality: 'تقسيط إقامة', healthcare: 'تقسيط رسوم', ecommerce: 'تقسيط طلب', construction: 'دفعات مشروع', workshop: 'تقسيط صيانة' } },
    'collect': {},
    'remind': {},
    'print': {},
    'export': {},
  },

  // ── HR ─────────────────────────────────────────────────────────────
  '/hr/dashboard': {},
  '/employees': {
    'new-employee': { labels: { construction: 'عامل / مهندس موقع', hospitality: 'موظف فندقي', healthcare: 'موظف عيادة', education: 'موظف مدرسة', workshop: 'فني / موظف', manufacturing: 'عامل إنتاج', logistics: 'موظف تشغيل', import_export: 'موظف', professional_services: 'محاسب / مستشار', restaurant: 'موظف مطعم' } },
    'contracts': { hiddenPath: '/employees/contracts' },
    'documents': { hiddenPath: '/employees/documents' },
    'attendance': { hiddenPath: '/employees/attendance' },
    'payroll': { hiddenPath: '/employees/payroll' },
    'leave': { hiddenPath: '/employees/leave' },
    'recruitment': { hiddenPath: '/employees/recruitment' },
    'import': {},
    'export': {},
  },
  '/employees/attendance': {
    'check-in': {},
    'check-out': {},
    'adjust': {},
    'overtime': {},
    'export': {},
    'print': {},
  },
  '/employees/payroll': {
    'new-run': {},
    'calculate': {},
    'approve': {},
    'pay': {},
    'payslip': {},
    'export': {},
    'print': {},
  },
  '/employees/payroll/payslips': {
    'print': {},
    'email': {},
    'export': {},
  },
  '/employees/payroll/calendar': {},
  '/employees/commissions': {
    'new-rule': {},
    'calculate': {},
    'pay': {},
    'export': {},
  },
  '/employees/leave': {
    'new-request': {},
    'approve': {},
    'balance': {},
  },
  '/hr/organization': {
    'new-department': {},
    'new-position': {},
    // Asset-custody tracking only matters for businesses holding physical
    // stock/equipment — offices, clinics and schools don't need it.
    'tab-custody': { onlyFor: ['retail', 'distribution', 'manufacturing', 'construction', 'transport', 'hospitality', 'food_service'] },
  },
  '/hr/performance': {
    'new-review': {},
    'kpi': {},
  },
  '/hr/training': {
    'new-course': {},
    'enroll': {},
    'certificate': {},
  },
  '/hr/discipline': {
    'new-incident': {},
    'warn': {},
    'terminate': {},
  },
  '/hr/benefits': {
    'new-benefit': {},
    'enroll': {},
  },
  '/hr/workforce-planning': {
    'plan': {},
    'forecast': {},
  },
  '/hr/clearance': {
    'start': {},
    'complete': {},
    'print': {},
  },
  '/hr/social-insurance': {
    'new-file': {},
    'submit': {},
    'export': {},
  },
  '/hr/attendance-devices': {
    'sync': {},
    'logs': {},
  },
  '/employees/contracts': {
    'new-contract': { labels: { construction: 'عقد مقاولة', hospitality: 'عقد توريد', healthcare: 'عقد خدمة طبية', education: 'عقد ولي أمر', workshop: 'عقد صيانة', logistics: 'عقد نقل', import_export: 'عقد توريد' } },
    'renew': {},
    'terminate': {},
    'print': {},
  },
  '/employees/documents': {
    'upload': {},
    'expire': {},
    'print': {},
  },
  '/employees/recruitment': {
    'new-vacancy': {},
    'new-candidate': {},
    'interview': {},
    'hire': {},
  },
  '/hr/self-service': {},

  // ── Reports ────────────────────────────────────────────────────────
  '/reports': {},
  '/reports/category/core': {},
  '/reports/category/operations': {},
  '/reports/category/sales': {},
  '/reports/category/credit': {},
  '/reports/category/inventory': {},
  '/reports/category/finance': {},
  '/reports/category/forecast': {},

  // ── Documents / approvals ──────────────────────────────────────────
  '/documents': {
    'upload': {},
    'new-folder': {},
    'share': {},
    'print': {},
    'export': {},
  },
  '/contracts': {
    'new-contract': {},
    'sign': {},
    'renew': {},
    'print': {},
    'export': {},
  },
  '/approvals': {
    'approve': {},
    'reject': {},
    'delegate': {},
  },

  // Executive command center embedded in the dashboard (exact path wins over '/dashboard').
  '/dashboard/executive': {
    'loading': { labels: d5('جارٍ تجميع مؤشرات قيادة المعرض…', 'جارٍ تجميع مؤشرات قيادة المعرض…', 'جارٍ تجميع مؤشرات قيادة المصنع…', 'جارٍ تجميع مؤشرات قيادة المطعم…', 'جارٍ تجميع مؤشرات القيادة التنفيذية…') },
    'title': { labels: d5('مركز قيادة المعرض', 'مركز قيادة المعرض', 'مركز قيادة المصنع', 'مركز قيادة المطعم', 'مركز القيادة التنفيذي') },
    'exec-error': { labels: d5('تعذر تحميل لوحة قيادة المعرض.', 'تعذر تحميل لوحة قيادة المعرض.', 'تعذر تحميل لوحة قيادة المصنع.', 'تعذر تحميل لوحة قيادة المطعم.', 'تعذر تحميل لوحة القيادة.') },
    'exec-retry': { labels: d5('إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة') },
    'exec-refresh': { labels: d5('تحديث', 'تحديث', 'تحديث', 'تحديث', 'تحديث') },
    'financial-heading': { labels: d5('المؤشرات المالية', 'المؤشرات المالية', 'مؤشرات المصنع المالية', 'مؤشرات المطعم المالية', 'المؤشرات المالية') },
    'exec-financial-subtitle': { labels: d5('كل رقم قابل للضغط لعرض سجلات المعرض المكوّنة له', 'كل رقم قابل للضغط لعرض سجلات المعرض المكوّنة له', 'كل رقم قابل للضغط لعرض سجلات الإنتاج والمبيعات المكوّنة له', 'كل رقم قابل للضغط لعرض سجلات الطلبات والمبيعات المكوّنة له', 'كل رقم قابل للضغط لعرض السجلات المكوّنة له') },
    'kpi-sales-today': { labels: d5('مبيعات اليوم', 'مبيعات اليوم', 'تسليمات اليوم', 'إيراد اليوم', 'مبيعات اليوم') },
    'kpi-sales-period': { labels: d5('مبيعات الفترة', 'مبيعات الفترة', 'تسليمات الفترة', 'إيراد الفترة', 'مبيعات الفترة') },
    'kpi-profit': { labels: d5('صافي ربح المعرض', 'صافي ربح المعرض', 'صافي ربح التصنيع', 'صافي ربح المطعم', 'صافي الربح الفعلي') },
    'kpi-expenses': { labels: d5('إجمالي المصروفات', 'إجمالي المصروفات', 'مصروفات المصنع', 'مصروفات التشغيل', 'إجمالي المصروفات') },
    'kpi-collections': { labels: d5('إجمالي التحصيلات', 'إجمالي التحصيلات', 'تحصيلات العملاء', 'تحصيلات الضيوف', 'إجمالي التحصيلات') },
    'kpi-receivables': { labels: d5('مديونيات العملاء المستحقة', 'مديونيات العملاء المستحقة', 'ذمم العملاء المستحقة', 'مستحقات الضيوف', 'المديونيات المستحقة') },
    'ops-heading': { labels: d5('السيولة والمخزون والتشغيل', 'السيولة والمخزون والتشغيل', 'الخامات والسيولة والتشغيل', 'مخزن المطبخ والسيولة', 'السيولة والمخزون والتشغيل') },
    'exec-ops-subtitle': { labels: d5('أرصدة لحظية وقيم مخزون المعرض الحالية', 'أرصدة لحظية وقيم مخزون المعرض الحالية', 'أرصدة الخامات وأوامر الإنتاج الحالية', 'أرصدة المطبخ ومكونات الوجبات', 'أرصدة لحظية وقيم مخزون حالية') },
    'kpi-inventory': { labels: d5('قيمة مخزون المعرض الحالية', 'قيمة مخزون المعرض الحالية', 'قيمة الخامات والمنتجات', 'قيمة مخزن المطبخ', 'قيمة المخزون الحالية') },
    'kpi-purchases': { labels: d5('مشتريات المعرض', 'مشتريات المعرض', 'توريدات الخامات', 'مشتريات المطبخ', 'المشتريات') },
    'kpi-low-stock': { labels: d5('نواقص مخزون المعرض', 'نواقص مخزون المعرض', 'نواقص الخامات', 'مكونات تحت حد الطلب', 'نواقص المخزون') },
    'kpi-slow': { labels: d5('أصناف المعرض الراكدة', 'أصناف المعرض الراكدة', 'خامات بلا حركة', 'أصناف المنيو الراكدة', 'الأصناف الراكدة') },
    'mfg-heading': { labels: d5('التصنيع', 'التصنيع', 'إنتاج المصنع', 'المطبخ والتجهيز', 'التصنيع') },
    'exec-mfg-subtitle': { labels: d5('أوامر الإنتاج والنواقص', 'أوامر الإنتاج والنواقص', 'أوامر الإنتاج والخامات والنواقص', 'طلبات التحضير والمكونات', 'أوامر الإنتاج والنواقص') },
    'manufacturing-section': {},
    'exec-mfg-active': { labels: d5('أوامر إنتاج نشطة', 'أوامر إنتاج نشطة', 'أوامر إنتاج نشطة', 'طلبات تحضير نشطة', 'أوامر إنتاج نشطة') },
    'exec-mfg-done': { labels: d5('أُنجزت في الفترة', 'أُنجزت في الفترة', 'أُنجزت في الفترة', 'أُنجزت في الفترة', 'أُنجزت في الفترة') },
    'exec-mfg-wip': { labels: d5('قيمة WIP (مواد)', 'قيمة WIP (مواد)', 'قيمة WIP (مواد)', 'قيمة التحضير الجاري', 'قيمة WIP (مواد)') },
    'exec-mfg-shortages': { labels: d5('نواقص مواد الإنتاج', 'نواقص مواد الإنتاج', 'نواقص الخامات', 'نواقص مكونات المطبخ', 'نواقص مواد الإنتاج') },
    'exec-mfg-bom': { labels: d5('مكوّنات BOM حرجة', 'مكوّنات BOM حرجة', 'مكوّنات الوصفات حرجة', 'مكونات المنيو حرجة', 'مكوّنات BOM حرجة') },
    'exec-mfg-target': { labels: d5('الإنتاج: مستهدف / فعلي', 'الإنتاج: مستهدف / فعلي', 'الإنتاج: مستهدف / فعلي', 'الإنتاج: مستهدف / فعلي', 'الإنتاج: مستهدف / فعلي') },
    'exec-mfg-scrap': { labels: d5('نسبة الهالك', 'نسبة الهالك', 'نسبة الهالك', 'نسبة الفاقد', 'نسبة الهالك') },
    'exec-mfg-downtime': { labels: d5('توقف الماكينات', 'توقف الماكينات', 'توقف خطوط الإنتاج', 'توقف التجهيز', 'توقف الماكينات') },
    'exec-mfg-ontime': { labels: d5('الالتزام بالمواعيد', 'الالتزام بالمواعيد', 'الالتزام بمواعيد التسليم', 'سرعة التحضير', 'الالتزام بالمواعيد') },
    'trend-title': { labels: d5('اتجاه مبيعات وربح المعرض', 'اتجاه مبيعات وربح المعرض', 'اتجاه التسليمات وربح المصنع', 'اتجاه الطلبات وربح المطعم', 'اتجاه المبيعات والأرباح') },
    'exec-trend-subtitle': { labels: d5('مبيعات المعرض الحالية مقابل الفترة السابقة، مع الربح اليومي من القيود المرحلة', 'مبيعات المعرض الحالية مقابل الفترة السابقة، مع الربح اليومي من القيود المرحلة', 'تسليمات المصنع الحالية مقابل الفترة السابقة، مع الربح اليومي', 'طلبات المطعم الحالية مقابل الفترة السابقة، مع الربح اليومي', 'المبيعات الحالية مقابل الفترة السابقة، مع الربح اليومي من القيود المرحلة') },
    'trend-action': { labels: d5('فواتير المعرض', 'فواتير المعرض', 'فواتير التسليم', 'طلبات الفترة', 'فواتير الفترة') },
    'exec-trend-empty': { labels: d5('لا توجد حركة مبيعات للمعرض في هذه الفترة', 'لا توجد حركة مبيعات للمعرض في هذه الفترة', 'لا توجد تسليمات في هذه الفترة', 'لا توجد طلبات في هذه الفترة', 'لا توجد حركة مبيعات في هذه الفترة') },
    'exec-chart-sales': { labels: d5('مبيعات المعرض', 'مبيعات المعرض', 'التسليمات', 'الطلبات', 'المبيعات') },
    'exec-chart-prev': { labels: d5('الفترة السابقة', 'الفترة السابقة', 'الفترة السابقة', 'الفترة السابقة', 'الفترة السابقة') },
    'exec-chart-profit': { labels: d5('صافي الربح', 'صافي الربح', 'صافي الربح', 'صافي الربح', 'صافي الربح') },
    'exec-liquidity-title': { labels: d5('السيولة الحالية', 'السيولة الحالية', 'سيولة المصنع', 'سيولة المطبخ', 'السيولة الحالية') },
    'exec-liquidity-subtitle': { labels: d5('أرصدة خزائن وحسابات المعرض البنكية', 'أرصدة خزائن وحسابات المعرض البنكية', 'أرصدة الخزائن وحسابات المصنع', 'أرصدة خزائن وحسابات المطعم', 'أرصدة الخزائن والحسابات البنكية') },
    'exec-liquidity-action': { labels: d5('كل الأرصدة', 'كل الأرصدة', 'كل الأرصدة', 'كل الأرصدة', 'كل الأرصدة') },
    'exec-liquidity-total': { labels: d5('إجمالي سيولة المعرض', 'إجمالي سيولة المعرض', 'إجمالي سيولة المصنع', 'إجمالي سيولة المطعم', 'إجمالي السيولة') },
    'exec-liquidity-accounts': { labels: d5('{count} حساب', '{count} حساب', '{count} حساب', '{count} حساب', '{count} حساب') },
    'exec-liquidity-empty': { labels: d5('لا توجد خزائن أو حسابات بنكية للمعرض', 'لا توجد خزائن أو حسابات بنكية للمعرض', 'لا توجد خزائن أو حسابات بنكية للمصنع', 'لا توجد خزائن أو حسابات بنكية للمطعم', 'لا توجد خزائن أو حسابات بنكية متاحة') },
    'exec-type-cash': { labels: d5('خزينة', 'خزينة', 'خزينة', 'خزينة', 'خزينة') },
    'exec-type-bank': { labels: d5('بنك', 'بنك', 'بنك', 'بنك', 'بنك') },
    'exec-compare-title': { labels: d5('مقارنة معرضك بالفترة السابقة', 'مقارنة معرضك بالفترة السابقة', 'مقارنة المصنع بالفترة السابقة', 'مقارنة المطعم بالفترة السابقة', 'مقارنة بالفترة السابقة') },
    'exec-compare-action': { labels: d5('تفاصيل مقارنة المعرض', 'تفاصيل مقارنة المعرض', 'تفاصيل مقارنة المصنع', 'تفاصيل مقارنة المطعم', 'تفاصيل المقارنة') },
    'exec-previous': { labels: d5('السابق:', 'السابق:', 'السابق:', 'السابق:', 'السابق:') },
    'exec-cmp-sales': { labels: d5('مبيعات المعرض', 'مبيعات المعرض', 'التسليمات', 'إيراد الطلبات', 'المبيعات') },
    'exec-cmp-profit': { labels: d5('صافي ربح المعرض', 'صافي ربح المعرض', 'صافي الربح', 'صافي الربح', 'صافي الربح') },
    'exec-cmp-expenses': { labels: d5('مصروفات المعرض', 'مصروفات المعرض', 'مصروفات المصنع', 'مصروفات التشغيل', 'المصروفات') },
    'exec-cmp-collections': { labels: d5('تحصيلات المعرض', 'تحصيلات المعرض', 'تحصيلات المصنع', 'تحصيلات الضيوف', 'التحصيلات') },
    'branches-title': { labels: d5('أفضل فروع المعرض أداءً', 'أفضل فروع المعرض أداءً', 'أفضل فروع المصنع أداءً', 'أفضل فروع المطعم أداءً', 'أفضل الفروع أداءً') },
    'exec-branches-subtitle': { labels: d5('مبيعات المعرض والربح لكل فرع', 'مبيعات المعرض والربح لكل فرع', 'تسليمات المصنع والربح لكل فرع', 'مبيعات المطعم والربح لكل فرع', 'المبيعات والربح الإجمالي لكل فرع') },
    'exec-branches-action': { labels: d5('كل فروع المعرض', 'كل فروع المعرض', 'كل فروع المصنع', 'كل فروع المطعم', 'كل الفروع') },
    'exec-branches-empty': { labels: d5('لا توجد فروع متاحة للمعرض', 'لا توجد فروع متاحة للمعرض', 'لا توجد فروع متاحة للمصنع', 'لا توجد فروع متاحة للمطعم', 'لا توجد فروع متاحة') },
    'employees-title': { labels: d5('مبيعات المعرض حسب الموظف', 'مبيعات المعرض حسب الموظف', 'تسليمات المصنع حسب الموظف', 'مبيعات المطعم حسب الموظف', 'المبيعات حسب الموظف') },
    'employees-panel': {},
    'employees-subtitle': { labels: d5('أداء مندوبي ومبيعاتي المعرض', 'أداء مندوبي المعرض', 'أداء مندوبي وتسليمات المصنع', 'أداء مندوبي ومبيعاتي المطعم', 'أداء مندوبي وموظفي البيع') },
    'exec-employees-action': { labels: d5('كل موظفي المعرض', 'كل موظفي المعرض', 'كل موظفي المصنع', 'كل موظفي المطعم', 'كل الموظفين') },
    'empty-employees': { labels: d5('لا توجد مبيعات مسجلة على موظفي المعرض', 'لا توجد مبيعات مسجلة على موظفي المعرض', 'لا توجد تسليمات مسجلة على موظفي المصنع', 'لا توجد مبيعات مسجلة على موظفي المطعم', 'لا توجد مبيعات مسجلة على موظفين') },
    'top-products-title': { labels: d5('أصناف المعرض الأكثر مبيعًا', 'أصناف المعرض الأكثر مبيعًا', 'منتجات المصنع الأكثر تسليمًا', 'أصناف المنيو الأكثر طلبًا', 'الأصناف الأكثر مبيعًا') },
    'exec-top-products-subtitle': { labels: d5('أعلى أصناف المعرض إيرادًا خلال الفترة', 'أعلى أصناف المعرض إيرادًا خلال الفترة', 'أعلى منتجات المصنع إيرادًا خلال الفترة', 'أعلى أصناف المنيو إيرادًا خلال الفترة', 'أعلى الأصناف إيرادًا خلال الفترة') },
    'top-products-action': { labels: d5('كل أصناف المعرض', 'كل أصناف المعرض', 'كل منتجات المصنع', 'كل أصناف المنيو', 'كل الأصناف') },
    'empty-top-products': { labels: d5('لا توجد مبيعات أصناف للمعرض في الفترة', 'لا توجد مبيعات أصناف للمعرض في الفترة', 'لا توجد تسليمات منتجات في الفترة', 'لا توجد طلبات أصناف في الفترة', 'لا توجد مبيعات أصناف في الفترة') },
    'slow-panel': {},
    'exec-slow-title': { labels: d5('أصناف المعرض الراكدة', 'أصناف المعرض الراكدة', 'خامات المصنع الراكدة', 'أصناف المنيو الراكدة', 'الأصناف الراكدة') },
    'exec-slow-subtitle': { labels: d5('أصناف المعرض برصيد ولم تُبع خلال ٦٠ يومًا', 'أصناف المعرض برصيد ولم تُبع خلال ٦٠ يومًا', 'خامات برصيد ولم تُستهلك خلال ٦٠ يومًا', 'أصناف برصيد ولم تُطلب خلال ٦٠ يومًا', 'أصناف لديها رصيد ولم تُبع خلال ٦٠ يومًا') },
    'exec-slow-action': { labels: d5('كل الأصناف الراكدة', 'كل الأصناف الراكدة', 'كل الخامات الراكدة', 'كل الأصناف الراكدة', 'كل الأصناف الراكدة') },
    'exec-slow-empty': { labels: d5('لا توجد أصناف راكدة في المعرض', 'لا توجد أصناف راكدة في المعرض', 'لا توجد خامات راكدة', 'لا توجد أصناف راكدة', 'لا توجد أصناف راكدة') },
    'exec-slow-stock': { labels: d5('رصيد {qty}', 'رصيد {qty}', 'رصيد {qty}', 'رصيد {qty}', 'رصيد {qty}') },
    'exec-slow-last': { labels: d5('آخر بيع {date}', 'آخر بيع {date}', 'آخر صرف {date}', 'آخر طلب {date}', 'آخر بيع {date}') },
    'exec-slow-never': { labels: d5('لم يُبع مطلقًا', 'لم يُبع مطلقًا', 'لم يُصرف مطلقًا', 'لم يُطلب مطلقًا', 'لم يُبع مطلقًا') },
    'exec-cashflow-title': { labels: d5('مؤشرات التدفق النقدي للمعرض', 'مؤشرات التدفق النقدي للمعرض', 'مؤشرات التدفق النقدي للمصنع', 'مؤشرات التدفق النقدي للمطعم', 'مؤشرات التدفق النقدي') },
    'exec-cashflow-subtitle': { labels: d5('تحصيلات المعرض مقابل مصروفاته ومدفوعاته', 'تحصيلات المعرض مقابل مصروفاته ومدفوعاته', 'تحصيلات المصنع مقابل مصروفاته ومدفوعاته', 'تحصيلات المطعم مقابل مصروفاته ومدفوعاته', 'التحصيلات مقابل المصروفات والمدفوعات') },
    'exec-cashflow-action': { labels: d5('تفاصيل تدفق المعرض', 'تفاصيل تدفق المعرض', 'تفاصيل تدفق المصنع', 'تفاصيل تدفق المطعم', 'تفاصيل التدفق') },
    'exec-inflow': { labels: d5('التدفق الداخل', 'التدفق الداخل', 'التدفق الداخل', 'التدفق الداخل', 'التدفق الداخل') },
    'exec-outflow': { labels: d5('التدفق الخارج', 'التدفق الخارج', 'التدفق الخارج', 'التدفق الخارج', 'التدفق الخارج') },
    'exec-net': { labels: d5('الصافي', 'الصافي', 'الصافي', 'الصافي', 'الصافي') },
    'exec-expenses-label': { labels: d5('مصروفات المعرض', 'مصروفات المعرض', 'مصروفات المصنع', 'مصروفات التشغيل', 'المصروفات') },
    'exec-purchases-paid-label': { labels: d5('مدفوعات التوريد', 'مدفوعات التوريد', 'مدفوعات الخامات', 'مدفوعات المشتريات', 'مدفوعات التوريد') },
    'exec-supplier-payments': { labels: d5('سداد موردين سابق', 'سداد موردين سابق', 'سداد موردي الخامات', 'سداد موردي المطبخ', 'سداد موردين سابق') },
    'alerts-title': { labels: d5('تنبيهات المعرض التي تحتاج متابعة', 'تنبيهات المعرض التي تحتاج متابعة', 'تنبيهات المصنع التي تحتاج متابعة', 'تنبيهات المطعم التي تحتاج متابعة', 'تنبيهات تحتاج متابعة') },
    'exec-alerts-subtitle': { labels: d5('فواتير متأخرة ونواقص مخزون المعرض', 'فواتير متأخرة ونواقص مخزون المعرض', 'ذمم متأخرة ونواقص خامات المصنع', 'مستحقات متأخرة ونواقص مطبخ', 'فواتير متأخرة ونواقص مخزون') },
    'exec-alerts-action': { labels: d5('كل تنبيهات المعرض', 'كل تنبيهات المعرض', 'كل تنبيهات المصنع', 'كل تنبيهات المطعم', 'كل التنبيهات') },
    'exec-overdue-label': { labels: d5('فواتير المعرض المتأخرة', 'فواتير المعرض المتأخرة', 'الفواتير المتأخرة', 'الطلبات المتأخرة', 'فواتير متأخرة') },
    'exec-overdue-empty': { labels: d5('لا توجد فواتير متأخرة للمعرض.', 'لا توجد فواتير متأخرة للمعرض.', 'لا توجد فواتير متأخرة.', 'لا توجد طلبات متأخرة.', 'لا توجد فواتير متأخرة.') },
    'exec-overdue-days': { labels: d5('متأخرة {days} يوم', 'متأخرة {days} يوم', 'متأخرة {days} يوم', 'متأخرة {days} يوم', 'متأخرة {days} يوم') },
    'exec-lowstock-label': { labels: d5('نواقص مخزون المعرض', 'نواقص مخزون المعرض', 'نواقص الخامات', 'نواقص مكونات المطبخ', 'نواقص المخزون') },
    'exec-lowstock-empty': { labels: d5('مخزون المعرض بمستوى آمن.', 'مخزون المعرض بمستوى آمن.', 'الخامات بمستوى آمن.', 'مكونات المطبخ بمستوى آمن.', 'المخزون بمستوى آمن.') },
    'exec-out': { labels: d5('نفد', 'نفد', 'نفد', 'نفد', 'نفد') },
    'exec-alert-overdue-count': { labels: d5('{count} فاتورة متأخرة', '{count} فاتورة متأخرة', '{count} فاتورة متأخرة', '{count} طلب متأخر', '{count} فاتورة متأخرة') },
    'exec-alert-overdue-none': { labels: d5('لا توجد فواتير متأخرة', 'لا توجد فواتير متأخرة', 'لا توجد فواتير متأخرة', 'لا توجد طلبات متأخرة', 'لا توجد فواتير متأخرة') },
    'exec-alert-stock-count': { labels: d5('{count} صنف عند حد الطلب', '{count} صنف عند حد الطلب', '{count} خامة عند حد الطلب', '{count} مكوّن عند حد الطلب', '{count} صنف عند حد الطلب') },
    'exec-alert-stock-safe': { labels: d5('المخزون بمستوى آمن', 'المخزون بمستوى آمن', 'الخامات بمستوى آمن', 'المكونات بمستوى آمن', 'المخزون بمستوى آمن') },
    'exec-alert-slow-count': { labels: d5('{count} صنف راكد', '{count} صنف راكد', '{count} خامة راكدة', '{count} صنف راكد', '{count} صنف راكد') },
    'exec-alert-slow-none': { labels: d5('لا توجد أصناف راكدة', 'لا توجد أصناف راكدة', 'لا توجد خامات راكدة', 'لا توجد أصناف راكدة', 'لا توجد أصناف راكدة') },
    'exec-kpi-cash': { labels: d5('أرصدة خزائن المعرض وبنوكه', 'أرصدة خزائن المعرض وبنوكه', 'أرصدة خزائن المصنع وبنوكه', 'أرصدة خزائن المطعم وبنوكه', 'أرصدة الخزائن والبنوك') },
    'exec-kpi-netcash': { labels: d5('صافي التدفق النقدي للمعرض', 'صافي التدفق النقدي للمعرض', 'صافي التدفق النقدي للمصنع', 'صافي التدفق النقدي للمطعم', 'صافي التدفق النقدي') },
    'exec-invoices-hint': { labels: d5('{count} فاتورة', '{count} فاتورة', '{count} حركة', '{count} طلب', '{count} فاتورة') },
    'exec-profit-word': { labels: d5('ربح', 'ربح', 'ربح', 'ربح', 'ربح') },
    'exec-drill-title': { labels: d5('تفاصيل مؤشر المعرض', 'تفاصيل مؤشر المعرض', 'تفاصيل مؤشر المصنع', 'تفاصيل مؤشر المطعم', 'تفاصيل المؤشر') },
    'exec-drill-records': { labels: d5('{count} سجل', '{count} سجل', '{count} سجل', '{count} سجل', '{count} سجل') },
    'exec-drill-loading-records': { labels: d5('جارٍ تحميل السجلات', 'جارٍ تحميل السجلات', 'جارٍ تحميل السجلات', 'جارٍ تحميل السجلات', 'جارٍ تحميل السجلات') },
    'exec-drill-open': { labels: d5('فتح السجل الكامل', 'فتح السجل الكامل', 'فتح السجل الكامل', 'فتح السجل الكامل', 'فتح السجل الكامل') },
    'exec-drill-close': { labels: d5('إغلاق', 'إغلاق', 'إغلاق', 'إغلاق', 'إغلاق') },
    'exec-drill-gathering': { labels: d5('جارٍ تجميع السجلات التي كوّنت الرقم…', 'جارٍ تجميع السجلات التي كوّنت الرقم…', 'جارٍ تجميع سجلات الإنتاج التي كوّنت الرقم…', 'جارٍ تجميع طلبات الوردية التي كوّنت الرقم…', 'جارٍ تجميع السجلات التي كوّنت الرقم…') },
    'exec-drill-empty': { labels: d5('لا توجد سجلات مطابقة لهذا المؤشر في المعرض للفترة المحددة.', 'لا توجد سجلات مطابقة لهذا المؤشر في المعرض للفترة المحددة.', 'لا توجد سجلات مطابقة لهذا المؤشر في المصنع للفترة المحددة.', 'لا توجد سجلات مطابقة لهذا المؤشر في المطعم للفترة المحددة.', 'لا توجد سجلات مطابقة لهذا المؤشر في الفترة المحددة.') },
    'overdue-alert': {},
    'slow-alert': {},
  },

  // ── Settings / admin ───────────────────────────────────────────────
  '/settings': {},
  // Dashboard section headings, chrome and widgets that differ by activity.
  '/dashboard': {
    // Section titles with enhanced ceramics/showroom specificity
    'pulse-title': { labels: d5('نبض صالة السيراميك اليوم', 'نبض المعرض اليوم', 'نبض المصنع اليوم', 'نبض المطعم اليوم', 'نبض النشاط اليوم') },
    'executive-title': { labels: d5('مركز قيادة معرض السيراميك', 'مركز قيادة المعرض', 'مركز قيادة المصنع', 'مركز قيادة المطعم', 'مركز القيادة التنفيذي') },
    // Header + chrome wording with enhanced ceramics/showroom specificity
    'header-eyebrow': { labels: d5('سيراميسيس / متابعة معرض السيراميك', 'سيراميسيس / متابعة المعرض', 'سيراميسيس / متابعة المصنع', 'سيراميسيس / متابعة المطعم', 'سيراميسيس / متابعة النشاط') },
    'header-title': { labels: d5('لوحة معرض السيراميك', 'لوحة المعرض', 'لوحة المصنع', 'لوحة المطعم', 'لوحة المعلومات') },
    'header-description': { labels: d5('ملخص حركة صالة السيراميك ومبيعات البلاط بالمتر ومخزون الأمتار', 'ملخص حركة المعرض والمبيعات والمخزون', 'ملخص خطوط الإنتاج والخامات والتسليم', 'ملخص الطلبات والمبيعات والمطبخ', 'ملخص حركة النشاط والمؤشرات الرئيسية') },
    'branch-label': { labels: d5('معرض السيراميك / الفرع', 'المعرض / الفرع', 'المصنع / الفرع', 'المطعم / الفرع', 'النشاط / الفرع') },
    'branch-aria': { labels: d5('المعرض النشط للسيراميك', 'الفرع النشط للمعرض', 'الفرع النشط للمصنع', 'الفرع النشط للمطعم', 'الفرع النشط للنشاط') },
    'periods-label': { labels: d5('فترات معرض السيراميك', 'فترات المعرض', 'فترات الإنتاج', 'فترات الورديات', 'فترات النشاط') },
    'periods-value': { labels: d5('اليوم · الأسبوع · الشهر الجاري', 'اليوم · الأسبوع · الشهر الجاري', 'اليوم · الأسبوع · الشهر الجاري', 'اليوم · الوردية · هذا الأسبوع', 'اليوم · الأسبوع · الشهر الجاري') },
    'sync-label': { labels: d5('مزامنة معرض السيراميك: ', 'مزامنة المعرض: ', 'مزامنة المصنع: ', 'مزامنة الطلبات: ', 'مزامنة النشاط: ') },
    'refresh-button': { labels: d5('تحديث معرض السيراميك', 'تحديث المعرض', 'تحديث الإنتاج', 'تحديث الطلبات', 'تحديث البيانات') },
    'refresh-aria': { labels: d5('تحديث بيانات معرض السيراميك', 'تحديث بيانات لوحة المعرض', 'تحديث بيانات لوحة المصنع', 'تحديث بيانات لوحة المطعم', 'تحديث بيانات لوحة المعلومات') },
    'customize-button': { labels: d5('تخصيص لوحة معرض السيراميك', 'تخصيص لوحة المعرض', 'تخصيص لوحة المصنع', 'تخصيص لوحة المطعم', 'تخصيص اللوحة') },
    'customize-title': { labels: d5('تخصيص لوحة معرض السيراميك', 'تخصيص لوحة المعرض', 'تخصيص لوحة المصنع', 'تخصيص لوحة المطعم', 'تخصيص لوحة المعلومات') },
    'customize-description': { labels: d5('رتّب أقسام معرض السيراميك وودجات البلاط ومؤشرات الأمتار وإجراءات البيع — تُحفظ التخصيصات لحسابك فقط.', 'رتّب أقسام المعرض وودجاته ومؤشراته وإجراءاته — تُحفظ التخصيصات لحسابك فقط.', 'رتّب أقسام المصنع وودجاته ومؤشراته وإجراءاته — تُحفظ التخصيصات لحسابك فقط.', 'رتّب أقسام المطعم وودجاته ومؤشراته وإجراءاته — تُحفظ التخصيصات لحسابك فقط.', 'رتّب أقسام لوحة معلوماتك وودجاتها ومؤشراتها وإجراءاتها — تُحفظ التخصيصات لحسابك فقط.') },
    'customize-save': { labels: d5('حفظ تخصيص معرض السيراميك', 'حفظ تخصيص المعرض', 'حفظ تخصيص المصنع', 'حفظ تخصيص المطعم', 'حفظ التخصيص') },
    'customize-reset': { labels: d5('استعادة افتراضي معرض السيراميك', 'استعادة افتراضي المعرض', 'استعادة افتراضي المصنع', 'استعادة افتراضي المطعم', 'استعادة افتراضي النشاط') },
    'customize-cancel': { labels: d5('إلغاء', 'إلغاء', 'إلغاء', 'إلغاء', 'إلغاء') },
    'customize-tab-sections': { labels: d5('أقسام معرض السيراميك', 'أقسام المعرض', 'أقسام المصنع', 'أقسام المطعم', 'الأقسام') },
    'customize-tab-widgets': { labels: d5('ودجات معرض السيراميك', 'ودجات المعرض', 'ودجات المصنع', 'ودجات المطعم', 'ودجات الملخص') },
    'customize-tab-kpis': { labels: d5('مؤشرات معرض السيراميك', 'مؤشرات المعرض', 'مؤشرات المصنع', 'مؤشرات المطعم', 'مؤشرات KPI') },
    'customize-tab-actions': { labels: d5('إجراءات معرض السيراميك', 'إجراءات المعرض', 'إجراءات المصنع', 'إجراءات المطعم', 'الإجراءات السريعة') },
    'customize-hint-sections': { labels: d5('فعّل القسم لعرضه في تبويبات معرض السيراميك ورتّبها بالأسهم. يجب إبقاء قسم واحد على الأقل ظاهرًا.', 'فعّل القسم لعرضه في تبويبات المعرض ورتّبها بالأسهم. يجب إبقاء قسم واحد على الأقل ظاهرًا.', 'فعّل القسم لعرضه في تبويبات المصنع ورتّبها بالأسهم. يجب إبقاء قسم واحد على الأقل ظاهرًا.', 'فعّل القسم لعرضه في تبويبات المطعم ورتّبها بالأسهم. يجب إبقاء قسم واحد على الأقل ظاهرًا.', 'فعّل القسم لعرضه في التبويبات ورتّبها بالأسهم. يجب إبقاء قسم واحد على الأقل ظاهرًا.') },
    'customize-hint-widgets': { labels: d5('اختر الودجات التي تظهر داخل قسم «نبض صالة السيراميك».', 'اختر الودجات التي تظهر داخل قسم «نبض المعرض».', 'اختر الودجات التي تظهر داخل قسم «نبض المصنع».', 'اختر الودجات التي تظهر داخل قسم «نبض الوردية».', 'اختر الودجات التي تظهر داخل قسم «ملخص اليوم».') },
    'customize-hint-kpis': { labels: d5('اختر مؤشرات معرض السيراميك الظاهرة ورتّبها — المتاح حاليًا مؤشرات نشاطك.', 'اختر مؤشرات المعرض الظاهرة ورتّبها — المتاح حاليًا مؤشرات نشاطك.', 'اختر مؤشرات المصنع الظاهرة ورتّبها — المتاح حاليًا مؤشرات نشاطك.', 'اختر مؤشرات المطعم الظاهرة ورتّبها — المتاح حاليًا مؤشرات نشاطك.', 'اختر مؤشرات النشاط الظاهرة ورتّبها — المتاح حاليًا مؤشرات نشاطك.') },
    'customize-hint-actions': { labels: d5('اختر الاختصارات السريعة الظاهرة ورتّبها — الروابط المخفية لنشاطك لا تظهر.', 'اختر الاختصارات السريعة الظاهرة ورتّبها — الروابط المخفية لنشاطك لا تظهر.', 'اختر الاختصارات السريعة الظاهرة ورتّبها — الروابط المخفية لنشاطك لا تظهر.', 'اختر الاختصارات السريعة الظاهرة ورتّبها — الروابط المخفية لنشاطك لا تظهر.', 'اختر الاختصارات السريعة الظاهرة ورتّبها — الروابط المخفية لنشاطك لا تظهر.') },
    'footer-note': { labels: d5('سيراميسيس — إدارة معارض السيراميك', 'سيراميسيس — إدارة المعارض', 'سيراميسيس — إدارة المصانع', 'سيراميسيس — إدارة المطاعم', 'سيراميسيس — إدارة الأنشطة') },
    // Section subtitles with enhanced ceramics/showroom specificity
    'pulse-subtitle': { labels: d5('مبيعات صالة السيراميك بالمتر ومخزون الأمتار والكرتونات والتحصيل النقدي', 'مبيعات المعرض والمخزون والتحصيل', 'أوامر الإنتاج والخامات والتسليم', 'طلبات اليوم والمبيعات والمخزون اليومي', 'ملخص المبيعات والمشتريات والأداء') },
    'executive-subtitle': { labels: d5('أرباح معرض السيراميك والسيولة وحركة البلاط بالمتر المربع — كل رقم قابل للضغط', 'أرباح المعرض والسيولة — كل رقم قابل للضغط', 'كفاءة الإنتاج وتكلفة الوحدة والسيولة — كل رقم قابل للضغط', 'إيراد الوجبات وتكلفة الأصناف والربحية — كل رقم قابل للضغط', 'مؤشرات الأداء والأرباح والسيولة — كل رقم قابل للضغط') },
    'denied-title': { labels: d5('ملخص لوحة معرض السيراميك', 'ملخص لوحة المعرض', 'ملخص لوحة المصنع', 'ملخص لوحة المطعم', 'ملخص لوحة المعلومات') },
    // Tab labels (section nav) with enhanced ceramics/showroom specificity
    'tab-all': { labels: d5('نظرة شاملة على معرض السيراميك', 'نظرة شاملة على المعرض', 'نظرة شاملة على المصنع', 'نظرة شاملة على المطعم', 'نظرة شاملة على النشاط') },
    'tab-pulse': { labels: d5('نبض صالة السيراميك', 'نبض المعرض', 'نبض المصنع', 'نبض الوردية', 'ملخص اليوم') },
    'tab-executive': { labels: d5('قيادة معرض السيراميك', 'قيادة المعرض', 'قيادة المصنع', 'قيادة المطعم', 'القيادة التنفيذية') },
    'tab-sales': { labels: d5('مبيعات البلاط والسيراميك', 'مبيعات المعرض', 'التسليم والمبيعات', 'مبيعات الوجبات', 'المبيعات') },
    'tab-purchases': { labels: d5('مشتريات البلاط ومخزون الأمتار', 'المشتريات والمخزون', 'الخامات والمخزون', 'المشتريات ومخزن المطبخ', 'المشتريات والمخزون') },
    'tab-debts': { labels: d5('أقساط عملاء السيراميك ومديونيات المقاولين', 'أقساط ومديونيات العملاء', 'ذمم العملاء والموردين', 'مستحقات الموردين', 'الديون والذمم') },
    'tab-crm': { labels: d5('عملاء السيراميك والمقاولون والمهندسون', 'عملاء المعرض', 'العملاء والطلبيات', 'الضيوف والولاء', 'العملاء') },
    'tab-fleet': { labels: d5('توصيل طلبات البلاط للمواقع', 'التوصيل', 'الشحن والنقل', 'التوصيل', 'التوصيل والأسطول') },
    'tab-hr': { labels: d5('فريق معرض السيراميك والمندوبون', 'فريق المعرض', 'العمال والورديات', 'الورديات والعاملون', 'فريق العمل') },
    // Getting started + attention + quick actions with enhanced ceramics/showroom specificity
    'getting-started': {},
    'getting-started-title': { labels: d5('خطوات بدء معرض السيراميك', 'خطوات بدء المعرض', 'خطوات بدء المصنع', 'خطوات بدء المطعم', 'خطوات بدء النشاط') },
    'getting-step-products': { labels: d5('أضف أول تصميم سيراميك بالمتر', 'أضف أول صنف للمعرض', 'أضف أول منتج أو خامة', 'أضف أول صنف في المنيو', 'أضف أول منتج أو خدمة') },
    'getting-step-products-detail': { labels: d5('التصاميم والمقاسات بالقطعة والكرتونة والفئة التي ستعرضها في الصالة', 'الأصناف التي ستعرضها وتبيعها', 'المنتجات والخامات التي ستشغّل بها الإنتاج', 'أصناف المنيو والمكونات', 'الأصناف والخدمات التي ستبيعها') },
    'getting-step-customers': { labels: d5('أضف أول عميل أو مقاول أو مهندس', 'أضف أول عميل للمعرض', 'أضف أول عميل أو موزع', 'أضف أول ضيف أو عميل', 'أضف أول عميل') },
    'getting-step-customers-detail': { labels: d5('حتى تتمكن من إصدار فواتير البلاط ومتابعة مشاريع المقاولين', 'حتى تتمكن من إصدار الفواتير وإدارة الذمم', 'حتى تتمكن من إصدار أوامر البيع ومتابعة التحصيل', 'حتى تتمكن من حفظ طلبات الضيوف والولاء', 'حتى تتمكن من إصدار الفواتير وإدارة الذمم') },
    'getting-step-sales': { labels: d5('سجّل أول فاتورة بلاط من نقطة البيع', 'سجّل أول فاتورة بيع', 'سجّل أول أمر تسليم', 'سجّل أول طلب مطعم', 'سجّل أول فاتورة بيع') },
    'getting-step-sales-detail': { labels: d5('من شاشة كاشير المعرض مباشرة وسجّل البيع بالمتر أو الكرتونة', 'من شاشة فواتير المبيعات', 'من أوامر التسليم والمبيعات', 'من كاشير المطعم أو طلب جديد', 'من نقطة البيع مباشرة وبضعة نقرات') },
    'getting-step-pos': { labels: d5('سجّل أول فاتورة بلاط من نقطة البيع', 'سجّل أول فاتورة بيع', 'سجّل أول أمر تسليم', 'سجّل أول طلب مطعم', 'سجّل أول فاتورة بيع') },
    'getting-step-pos-detail': { labels: d5('من شاشة كاشير المعرض مباشرة وسجّل البيع بالمتر أو الكرتونة', 'من شاشة فواتير المبيعات', 'من أوامر التسليم والمبيعات', 'من كاشير المطعم أو طلب جديد', 'من نقطة البيع مباشرة وبضعة نقرات') },
    'attention-title': { labels: d5('يتطلب انتباه معرض السيراميك', 'يتطلب انتباه المعرض', 'يتطلب انتباه المصنع', 'يتطلب انتباه المطبخ', 'يتطلب انتباهك') },
    'attention-low-stock': { labels: d5('تصاميم سيراميك عند حد إعادة الطلب بالمتر', 'أصناف عند حد إعادة الطلب', 'خامات تحت حد الطلب', 'مكونات تحت حد الطلب', 'أصناف تحت حد الطلب') },
    'attention-out-stock': { labels: d5('تصاميم نفدت من صالة العرض', 'أصناف نفد مخزونها', 'خامات نفدت', 'مكونات نفدت', 'أصناف نفدت') },
    'attention-urgent-debts': { labels: d5('أقساط مقاولين متأخرة لأكثر من 30 يوماً', 'ديون متأخرة لأكثر من 30 يوماً', 'ذمم متأخرة لأكثر من 30 يوماً', 'مستحقات متأخرة لأكثر من 30 يوماً', 'ديون متأخرة لأكثر من 30 يوماً') },
    'attention-urgent-debts-item': {},
    'quick-actions-aria': { labels: d5('اختصارات معرض السيراميك', 'اختصارات المعرض', 'اختصارات المصنع', 'اختصارات المطعم', 'اختصارات سريعة') },
    'profile-kpis-title': { labels: d5('مؤشرات معرض السيراميك', 'مؤشرات المعرض', 'مؤشرات المصنع', 'مؤشرات المطعم', 'مؤشرات النشاط') },
    // KPI grid with enhanced ceramics/showroom specificity
    'kpi-financial-title': { labels: d5('المؤشرات المالية لمعرض السيراميك', 'المؤشرات المالية', 'مؤشرات المصنع المالية', 'مؤشرات المطعم المالية', 'المؤشرات المالية') },
    'kpi-financial-subtitle': { labels: d5('اليوم والشهر حتى تاريخه — مبيعات البلاط بالمتر', 'اليوم والشهر حتى تاريخه', 'اليوم والشهر حتى تاريخه', 'اليوم والوردية والشهر', 'اليوم والشهر حتى تاريخه') },
    'kpi-today-sales': { labels: d5('مبيعات البلاط اليوم بالمتر', 'مبيعات اليوم', 'تسليمات اليوم', 'إيراد اليوم', 'مبيعات اليوم') },
    'kpi-month-sales': { labels: d5('مبيعات الشهر بالأمتار', 'مبيعات الشهر', 'مبيعات الإنتاج في الفترة', 'إيراد الفترة', 'مبيعات الشهر') },
    'kpi-net-profit': { labels: d5('صافي ربح معرض السيراميك', 'صافي الربح', 'صافي ربح التصنيع', 'صافي ربح المطعم', 'صافي الربح') },
    'kpi-avg-ticket': { labels: d5('متوسط فاتورة البلاط', 'متوسط الفاتورة', 'متوسط قيمة التسليم', 'متوسط الفاتورة', 'متوسط الفاتورة') },
    'kpi-receivables': { labels: d5('أقساط ومقاولون مستحقون', 'ديون العملاء', 'ذمم العملاء', 'مستحقات الضيوف', 'ديون العملاء') },
    'kpi-month-invoices': { labels: d5('فواتير البلاط بالشهر', 'فواتير الشهر', 'طلبات التسليم', 'طلبات الفترة', 'فواتير الشهر') },
    'kpi-ops-title': { labels: d5('عمليات اليوم المالية للمعرض', 'عمليات اليوم المالية', 'عمليات المصنع اليوم', 'عمليات المطعم اليوم', 'عمليات اليوم المالية') },
    'kpi-ops-subtitle': { labels: d5('مشتريات البلاط ومصروفات المعرض وتحصيلات العملاء وأقساط المقاولين', 'مشتريات ومصروفات وتحصيلات وديون', 'خامات ومصروفات وتحصيلات وذمم', 'مشتريات ومصروفات وتحصيلات وذمم', 'مشتريات ومصروفات وتحصيلات وديون') },
    'kpi-purchases': { labels: d5('مشتريات البلاط اليوم', 'مشتريات اليوم', 'مشتريات الخامات اليوم', 'مشتريات المطبخ اليوم', 'مشتريات اليوم') },
    'kpi-expenses': { labels: d5('إجمالي مصروفات المعرض اليوم', 'إجمالي المصروفات اليوم', 'مصروفات المصنع اليوم', 'مصروفات التشغيل اليوم', 'إجمالي المصروفات اليوم') },
    'kpi-collections': { labels: d5('تحصيلات العملاء والمقاولين اليوم', 'إجمالي التحصيلات اليوم', 'تحصيلات العملاء اليوم', 'تحصيلات الضيوف اليوم', 'إجمالي التحصيلات اليوم') },
    'kpi-net-cash': { labels: d5('صافي حركة المعرض النقدية', 'صافي الحركة النقدية', 'صافي حركة المصنع', 'صافي حركة المطعم', 'صافي الحركة النقدية') },
    'kpi-new-debt': { labels: d5('أقساط مقاولين جديدة اليوم', 'إجمالي الديون الجديدة', 'ذمم جديدة اليوم', 'مستحقات جديدة اليوم', 'إجمالي الديون الجديدة') },
    'kpi-due-installments': { labels: d5('أقساط قادمة الاستحقاق', 'الأقساط المستحقة', 'دفعات الخامات المستحقة', 'فواتير التوريد المستحقة', 'الأقساط المستحقة') },
    'kpi-supplier-outstanding': { labels: d5('مستحق لموردي البلاط', 'المستحق للموردين', 'المستحق لموردي الخامات', 'المستحق لموردي المطبخ', 'المستحق للموردين') },
    'kpi-operations-count': { labels: d5('عدد عمليات المعرض اليوم', 'عدد العمليات اليوم', 'عمليات المصنع اليوم', 'طلبات ومبيعات اليوم', 'عدد العمليات اليوم') },
    'kpi-inventory-title': { labels: d5('مخزون البلاط والتشغيل', 'المخزون والتشغيل', 'الخامات والمخزون', 'مخزن المطبخ', 'المخزون والتشغيل') },
    'kpi-inventory-subtitle': { labels: d5('مخزون البلاط بالأمتار والكرتونات', 'المخزون الحالي', 'خامات ومنتجات', 'مكونات وأصناف', 'المخزون الحالي') },
    'kpi-inventory-value': { labels: d5('قيمة مخزون البلاط بالأمتار', 'قيمة المخزون بالتكلفة', 'قيمة الخامات والمنتجات', 'قيمة مخزن المطبخ', 'قيمة المخزون بالتكلفة') },
    'kpi-low-stock': { labels: d5('نواقص تصاميم البلاط', 'نواقص المخزون', 'نواقص الخامات', 'مكونات تحت حد الطلب', 'نواقص المخزون') },
    // Today purchases panel with enhanced ceramics/showroom specificity
    'purchases-title': { labels: d5('مشتريات وتوريدات بلاط اليوم', 'مشتريات وتوريدات اليوم', 'توريدات الخامات اليوم', 'مشتريات المطبخ اليوم', 'مشتريات وتوريدات اليوم') },
    'purchases-loading': { labels: d5('جارٍ تحميل مشتريات البلاط اليوم', 'جارٍ تحميل مشتريات اليوم', 'جارٍ تحميل توريدات الخامات', 'جارٍ تحميل مشتريات المطبخ', 'جارٍ تحميل المشتريات') },
    'purchases-error': { labels: d5('تعذر تحميل مشتريات البلاط اليوم', 'تعذر تحميل مشتريات اليوم', 'تعذر تحميل توريدات الخامات', 'تعذر تحميل مشتريات المطبخ', 'تعذر تحميل المشتريات') },
    'purchases-empty-title': { labels: d5('مشتريات البلاط اليوم', 'مشتريات اليوم', 'توريدات الخامات', 'مشتريات المطبخ', 'المشتريات') },
    'purchases-empty-desc': { labels: d5('لا توجد فواتير توريد بلاط وسيراميك مسجلة اليوم', 'لا توجد فواتير توريد مسجلة اليوم', 'لا توجد خامات واردة اليوم', 'لا توجد مشتريات مطبخ مسجلة اليوم', 'لا توجد فواتير توريد مسجلة اليوم') },
    'purchases-open': { labels: d5('فتح مشتريات البلاط', 'فتح المشتريات', 'فتح التوريدات', 'فتح مشتريات المطبخ', 'فتح المشتريات') },
    'purchases-hourly': { labels: d5('نبض مشتريات البلاط بالساعة', 'نبض المشتريات بالساعة', 'نبض توريدات الخامات', 'نبض مشتريات المطبخ', 'نبض المشتريات بالساعة') },
    'purchases-payment': { labels: d5('طرق سداد مشتريات البلاط', 'طرق سداد المشتريات', 'طرق سداد التوريدات', 'طرق سداد مشتريات المطبخ', 'طرق سداد المشتريات') },
    'purchases-suppliers': { labels: d5('أبرز موردي البلاط والسيراميك اليوم', 'أبرز الموردين اليوم', 'أبرز موردي الخامات', 'أبرز موردي المطبخ', 'أبرز الموردين اليوم') },
    'purchases-items': { labels: d5('أكثر تصاميم البلاط توريدًا', 'أكثر الأصناف توريدًا', 'أكثر الخامات ورودًا', 'أكثر مكونات المطبخ توريدًا', 'أكثر الأصناف توريدًا') },
    'purchases-subtitle': { labels: d5('حركة توريد البلاط والسيراميك بالأمتار، السداد المالي، وموردي البلاط', 'حركة التوريد الفعلي، السداد المالي، والموردين', 'حركة الخامات الواردة، السداد المالي، والموردين', 'حركة مشتريات المطبخ، السداد المالي، والموردين', 'حركة التوريد الفعلي، السداد المالي، والموردين') },
    'purchases-total': { labels: d5('إجمالي توريد البلاط بالأمتار', 'إجمالي التوريد', 'إجمالي الخامات الواردة', 'إجمالي مشتريات المطبخ', 'إجمالي التوريد') },
    'purchases-remaining': { labels: d5('المتبقي لموردي البلاط', 'المتبقي للموردين', 'المتبقي لموردي الخامات', 'المتبقي لموردي المطبخ', 'المتبقي للموردين') },
    'purchases-paid': { labels: d5('المسدد لموردي البلاط اليوم', 'المسدد اليوم', 'المسدد للخامات', 'المسدد لمشتريات المطبخ', 'المسدد اليوم') },
    'purchases-view': { labels: d5('عرض فواتير توريد البلاط', 'عرض الفواتير', 'عرض حركات التوريد', 'عرض فواتير المشتريات', 'عرض الفواتير') },
    'purchases-refreshing': { labels: d5('جارٍ تحديث مشتريات البلاط...', 'جارٍ التحديث...', 'جارٍ تحديث التوريدات...', 'جارٍ تحديث المشتريات...', 'جارٍ التحديث...') },
    'purchases-summary': { labels: d5('{count} فاتورة بلاط • {suppliers} مورد سيراميك', '{count} فاتورة • {suppliers} مورد', '{count} حركة توريد • {suppliers} مورد', '{count} فاتورة • {suppliers} مورد', '{count} فاتورة • {suppliers} مورد') },
    'purchases-invoices-hint': { labels: d5('{count} فاتورة توريد بلاط', '{count} فاتورة توريد', '{count} حركة خامات', '{count} فاتورة مطبخ', '{count} فاتورة توريد') },
    'purchases-vouchers-hint': { labels: d5('{count} سند صرف لموردي البلاط', '{count} سند صرف', '{count} سند صرف', '{count} سند صرف', '{count} سند صرف') },
    'purchases-suppliers-hint': { labels: d5('{count} مورد سيراميك مسجل', '{count} مورد مسجل', '{count} مورد خامات', '{count} مورد مطبخ', '{count} مورد مسجل') },
    'purchases-items-received': { labels: d5('التصاميم المستلمة بالمتر', 'الأصناف المستلمة', 'الخامات المستلمة', 'مكونات المطبخ المستلمة', 'الأصناف المستلمة') },
    'purchases-lines-hint': { labels: d5('{count} سطر بلاط', '{count} سطر', '{count} بند خامات', '{count} بند', '{count} سطر') },
    'purchases-payment-empty': { labels: d5('لا توجد مدفوعات لموردي البلاط', 'لا توجد مدفوعات مسجلة', 'لا توجد مدفوعات توريدات', 'لا توجد مدفوعات مشتريات', 'لا توجد مدفوعات مسجلة') },
    'purchases-peak': { labels: d5('ذروة توريد البلاط:', 'الذروة:', 'ذروة التوريدات:', 'ذروة المشتريات:', 'الذروة:') },
    'purchases-suppliers-empty': { labels: d5('لا توجد بيانات موردي البلاط والسيراميك', 'لا توجد بيانات موردين', 'لا توجد بيانات موردي الخامات', 'لا توجد بيانات موردي المطبخ', 'لا توجد بيانات موردين') },
    'purchases-items-empty': { labels: d5('لا توجد تصاميم بلاط واردة', 'لا توجد أصناف واردة', 'لا توجد خامات واردة', 'لا توجد مكونات مطبخ واردة', 'لا توجد أصناف واردة') },
    'payment-unit': { labels: d5('المبلغ بالأمتار', 'المبلغ', 'المبلغ', 'المبلغ', 'المبلغ') },
    'top-products-limit': { labels: d5('أعلى 5 تصاميم', 'أعلى 5', 'أعلى 5', 'أعلى 5', 'أعلى 5') },
    // Overview cards with enhanced ceramics/showroom specificity
    'sales-trend-title': { labels: d5('حركة مبيعات البلاط بالمتر خلال آخر 7 أيام', 'حركة مبيعات المعرض خلال آخر 7 أيام', 'حركة التسليمات خلال آخر 7 أيام', 'حركة الطلبات خلال آخر 7 أيام', 'حركة المبيعات خلال آخر 7 أيام') },
    'sales-trend-subtitle': { labels: d5('الإيراد اليومي من فواتير بيع البلاط والسيراميك بالمتر', 'الإيراد اليومي من فواتير المعرض', 'الإيراد اليومي من أوامر التسليم', 'الإيراد اليومي من طلبات المطعم', 'الإيراد اليومي بناءً على الفواتير المعتمدة') },
    'sales-trend-action': { labels: d5('سجلات مبيعات البلاط', 'سجلات مبيعات المعرض', 'سجلات التسليم', 'سجلات الطلبات', 'سجلات المبيعات') },
    'sales-trend-empty': { labels: d5('لا توجد حركة مبيعات بلاط خلال هذه الفترة', 'لا توجد حركة مبيعات للمعرض', 'لا توجد تسليمات خلال هذه الفترة', 'لا توجد طلبات خلال هذه الفترة', 'لا توجد حركة مبيعات خلال هذه الفترة') },
    'sales-trend-unit': { labels: d5('مبيعات البلاط بالمتر', 'مبيعات المعرض', 'التسليمات', 'الطلبات', 'المبيعات') },
    'top-products-title': { labels: d5('أكثر تصاميم البلاط طلباً', 'أكثر أصناف المعرض طلباً', 'أكثر المنتجات تسليمًا', 'أكثر أصناف المنيو طلبًا', 'أكثر الأصناف طلباً') },
    'top-products-subtitle': { labels: d5('حسب الكمية المباعة بالأمتار في صالة السيراميك — كل الفترات', 'حسب الكمية المباعة في المعرض — كل الفترات', 'حسب الكمية المسلمة — كل الفترات', 'حسب الكمية المباعة من المنيو — كل الفترات', 'حسب إجمالي الكمية بوحدة كل صنف — كل الفترات') },
    'top-products-empty': { labels: d5('لا توجد مبيعات بلاط مسجلة حتى الآن', 'لا توجد مبيعات مسجلة للمعرض', 'لا توجد تسليمات مسجلة', 'لا توجد طلبات مسجلة', 'لا توجد مبيعات مسجلة حتى الآن') },
    'category-title': { labels: d5('توزيع مبيعات البلاط حسب الفئة', 'توزيع مبيعات المعرض حسب الفئة', 'توزيع المبيعات حسب الفئة', 'توزيع الطلبات حسب فئة المنيو', 'توزيع المبيعات حسب الفئة') },
    'category-subtitle': { labels: d5('الحصة النسبية لكل فئة في صالة السيراميك — كل الفترات', 'الحصة النسبية لكل فئة في المعرض — كل الفترات', 'الحصة النسبية لكل فئة — كل الفترات', 'الحصة النسبية لكل فئة منيو — كل الفترات', 'الحصة النسبية لكل فئة — كل الفترات') },
    'category-empty': { labels: d5('لا توجد مبيعات بلاط مسجلة بعد', 'لا توجد مبيعات مسجلة للمعرض', 'لا توجد مبيعات مسجلة بعد', 'لا توجد طلبات مسجلة بعد', 'لا توجد مبيعات مسجلة بعد') },
    'category-unit': { labels: d5('مبيعات البلاط', 'مبيعات المعرض', 'المبيعات', 'الطلبات', 'المبيعات') },
    'payment-title': { labels: d5('طرق دفع عملاء البلاط', 'طرق الدفع', 'طرق الدفع', 'طرق دفع الضيوف', 'طرق الدفع') },
    'payment-subtitle': { labels: d5('توزيع مبيعات البلاط حسب وسيلة الدفع — آخر 30 يوماً', 'توزيع مبيعات المعرض حسب وسيلة الدفع — آخر 30 يوماً', 'توزيع الإيرادات حسب وسيلة الدفع — آخر 30 يوماً', 'توزيع طلبات المطعم حسب وسيلة الدفع — آخر 30 يوماً', 'توزيع الإيرادات حسب وسيلة الدفع — آخر 30 يوماً') },
    'payment-empty': { labels: d5('لا توجد مبيعات بلاط خلال آخر 30 يوماً', 'لا توجد مبيعات للمعرض خلال آخر 30 يوماً', 'لا توجد مبيعات خلال آخر 30 يوماً', 'لا توجد طلبات خلال آخر 30 يوماً', 'لا توجد مبيعات خلال آخر 30 يوماً') },
    'customers-title': { labels: d5('أفضل العملاء والمقاولين', 'أفضل عملاء المعرض', 'أفضل العملاء', 'أكثر الضيوف طلبًا', 'أفضل العملاء') },
    'customers-subtitle': { labels: d5('حسب إجمالي مشتريات البلاط بالأمتار — كل الفترات', 'حسب إجمالي مشتريات المعرض — كل الفترات', 'حسب إجمالي المشتريات — كل الفترات', 'حسب إجمالي إنفاق الضيوف — كل الفترات', 'حسب إجمالي المشتريات التراكمية — كل الفترات') },
    'customers-empty': { labels: d5('لا توجد بيانات عملاء ومقاولين بعد', 'لا توجد بيانات عملاء للمعرض', 'لا توجد بيانات عملاء بعد', 'لا توجد بيانات ضيوف بعد', 'لا توجد بيانات عملاء بعد') },
    'customers-count': { labels: d5('فاتورة بلاط', 'فاتورة', 'فاتورة', 'زيارة', 'فاتورة') },
    'recent-title': { labels: d5('الأنشطة الأخيرة بمعرض السيراميك', 'الأنشطة الأخيرة بالمعرض', 'الأنشطة الأخيرة بالمصنع', 'آخر حركات المطعم', 'الأنشطة الأخيرة بالنظام') },
    'recent-subtitle': { labels: d5('آخر عمليات بيع البلاط المعتمدة', 'آخر عمليات المعرض المعتمدة', 'آخر عمليات المصنع المعتمدة', 'آخر طلبات وعمليات المطعم', 'آخر العمليات المعتمدة') },
    'recent-empty': { labels: d5('لا توجد عمليات بلاط مسجلة حديثاً', 'لا توجد عمليات معرض مسجلة', 'لا توجد عمليات مصنع مسجلة', 'لا توجد حركات مطعم حديثة', 'لا توجد عمليات مسجلة حديثاً') },
    // Activity dashboard panel with enhanced ceramics/showroom specificity
    'activity-loading': { labels: d5('جاري تحميل مؤشرات معرض السيراميك', 'جاري تحميل مؤشرات المعرض', 'جاري تحميل مؤشرات المصنع', 'جاري تحميل مؤشرات المطعم', 'جاري تحميل مؤشرات النشاط') },
    'activity-retry': { labels: d5('إعادة تحميل مؤشرات البلاط', 'إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة') },
    'activity-error': { labels: d5('تعذر تحميل مؤشرات معرض السيراميك', 'تعذر تحميل مؤشرات النشاط', 'تعذر تحميل مؤشرات المصنع', 'تعذر تحميل مؤشرات المطعم', 'تعذر تحميل مؤشرات النشاط') },
    'activity-warnings-prefix': { labels: d5('تعذر تحميل بعض مؤشرات البلاط', 'تعذر تحميل بعض المؤشرات', 'تعذر تحميل بعض مؤشرات المصنع', 'تعذر تحميل بعض مؤشرات المطعم', 'تعذر تحميل بعض المؤشرات') },
    'activity-hourly-title': { labels: d5('مبيعات البلاط بالساعة (اليوم)', 'مبيعات المعرض بالساعة (اليوم)', 'التسليمات بالساعة (اليوم)', 'الطلبات بالساعة (اليوم)', 'المبيعات بالساعة (اليوم)') },
    'activity-hourly-unit': { labels: d5('مبيعات البلاط', 'مبيعات المعرض', 'التسليمات', 'الطلبات', 'المبيعات') },
    'activity-kpi-board-title': { labels: d5('بطاقات مؤشرات أداء معرض السيراميك', 'بطاقات مؤشرات المعرض', 'بطاقات مؤشرات المصنع', 'بطاقات مؤشرات المطعم', 'بطاقات مؤشرات الأداء') },
    'activity-kpi-customize': { labels: d5('تخصيص بطاقات البلاط', 'تخصيص بطاقات المعرض', 'تخصيص بطاقات المصنع', 'تخصيص بطاقات المطعم', 'تخصيص البطاقات') },
    'activity-kpi-empty': { labels: d5('كل بطاقات مؤشرات البلاط مخفية — أعد إظهارها من زر «تخصيص البطاقات».', 'كل بطاقات مؤشرات المعرض مخفية — أعد إظهارها من زر «تخصيص البطاقات».', 'كل بطاقات مؤشرات المصنع مخفية — أعد إظهارها من زر «تخصيص البطاقات».', 'كل بطاقات مؤشرات المطعم مخفية — أعد إظهارها من زر «تخصيص البطاقات».', 'كل بطاقات المؤشرات مخفية — أعد إظهارها من زر «تخصيص البطاقات».') },
    'activity-empty': { labels: d5('لا توجد مؤشرات مخصصة لمعرض السيراميك بعد — راجع قسم «نبض صالة السيراميك» للبيانات العامة.', 'لا توجد مؤشرات مخصصة للمعرض بعد — راجع قسم «نبض المعرض» للبيانات العامة.', 'لا توجد مؤشرات مخصصة للمصنع بعد — راجع قسم «نبض المصنع» للبيانات العامة.', 'لا توجد مؤشرات مخصصة للمطعم بعد — راجع قسم «نبض الوردية» للبيانات العامة.', 'لا توجد مؤشرات مخصصة للنشاط بعد — راجع قسم «ملخص اليوم» للبيانات العامة.') },
    'activity-no-data': { labels: d5('لا توجد بيانات تشغيلية للبلاط', 'لا توجد بيانات تشغيلية', 'لا توجد بيانات تشغيلية', 'لا توجد بيانات تشغيلية', 'لا توجد بيانات') },
    'activity-branch': { labels: d5('فرع معرض السيراميك', 'فرع المعرض', 'فرع المصنع', 'فرع المطعم', 'الفرع') },
    'activity-branch-default': { labels: d5('فرع معرض السيراميك الافتراضي', 'فرع المعرض الافتراضي', 'فرع المصنع الافتراضي', 'فرع المطعم الافتراضي', 'الفرع الافتراضي') },
    'activity-kpi-customize-title': { labels: d5('تخصيص بطاقات مؤشرات معرض السيراميك', 'تخصيص بطاقات مؤشرات المعرض', 'تخصيص بطاقات مؤشرات المصنع', 'تخصيص بطاقات مؤشرات المطعم', 'تخصيص بطاقات المؤشرات') },
    'activity-kpi-customize-desc': { labels: d5('اختر البطاقات الظاهرة في كل مجموعة لمؤشرات البلاط والأمتار. تُحفظ التفضيلات لحسابك فقط.', 'اختر البطاقات الظاهرة في كل مجموعة لمؤشرات المعرض. تُحفظ التفضيلات لحسابك فقط.', 'اختر البطاقات الظاهرة في كل مجموعة لمؤشرات المصنع. تُحفظ التفضيلات لحسابك فقط.', 'اختر البطاقات الظاهرة في كل مجموعة لمؤشرات المطعم. تُحفظ التفضيلات لحسابك فقط.', 'اختر البطاقات الظاهرة في كل مجموعة. تُحفظ التفضيلات لحسابك فقط.') },
    'activity-kpi-show-all': { labels: d5('إظهار كل بطاقات البلاط', 'إظهار كل البطاقات', 'إظهار كل البطاقات', 'إظهار كل البطاقات', 'إظهار الكل') },
    'activity-kpi-done': { labels: d5('تم', 'تم', 'تم', 'تم', 'تم') },
    'getting-started-aria': { labels: d5('خطوات بدء معرض السيراميك', 'خطوات بدء المعرض', 'خطوات بدء المصنع', 'خطوات بدء المطعم', 'خطوات البدء السريع') },
    'getting-started-progress': { labels: d5('أنجزت {done} من {total}', 'أنجزت {done} من {total}', 'أنجزت {done} من {total}', 'أنجزت {done} من {total}', 'أنجزت {done} من {total}') },
    'getting-started-dismiss': { labels: d5('إخفاء خطوات بدء معرض السيراميك', 'إخفاء خطوات بدء المعرض', 'إخفاء خطوات بدء المصنع', 'إخفاء خطوات بدء المطعم', 'إخفاء خطوات البدء') },
    // Overview chrome with enhanced ceramics/showroom specificity
    'controls-aria': { labels: d5('عناصر التحكم في لوحة معرض السيراميك', 'عناصر التحكم في لوحة المعرض', 'عناصر التحكم في لوحة المصنع', 'عناصر التحكم في لوحة المطعم', 'عناصر التحكم في لوحة المعلومات') },
    'branch-error': { labels: d5('تعذر تحديث فرع السيراميك', 'تعذر تحديث الفرع', 'تعذر تحديث الفرع', 'تعذر تحديث الفرع', 'تعذر تحديث الفرع') },
    'overview-loading': { labels: d5('جاري استرجاع بيانات لوحة معرض السيراميك', 'جاري استرجاع بيانات لوحة المعرض', 'جاري استرجاع بيانات لوحة المصنع', 'جاري استرجاع بيانات لوحة المطعم', 'جاري استرجاع بيانات لوحة المعلومات') },
    'overview-loading-text': { labels: d5('جاري استرجاع بيانات لوحة معرض السيراميك...', 'جاري استرجاع بيانات لوحة المعرض...', 'جاري استرجاع بيانات لوحة المصنع...', 'جاري استرجاع بيانات لوحة المطعم...', 'جاري استرجاع بيانات لوحة المعلومات...') },
    'overview-error': { labels: d5('تعذر تحميل مؤشرات معرض السيراميك', 'تعذر تحميل مؤشرات النظام', 'تعذر تحميل مؤشرات المصنع', 'تعذر تحميل مؤشرات المطعم', 'تعذر تحميل مؤشرات النظام') },
    'overview-retry': { labels: d5('إعادة تحميل مؤشرات البلاط', 'إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة', 'إعادة المحاولة') },
    'overview-refresh': { labels: d5('تحديث بيانات معرض السيراميك', 'تحديث بيانات المعرض', 'تحديث بيانات المصنع', 'تحديث بيانات المطعم', 'تحديث البيانات') },
    'overview-refreshing': { labels: d5('جارٍ تحديث مبيعات البلاط...', 'جارٍ التحديث...', 'جارٍ تحديث الإنتاج...', 'جارٍ تحديث الطلبات...', 'جارٍ التحديث...') },
    'branch-loading': { labels: d5('جارٍ تحديد فرع السيراميك...', 'جارٍ تحديد الفرع...', 'جارٍ تحديد خط الإنتاج...', 'جارٍ تحديد الوردية...', 'جارٍ تحديد الفرع...') },
    'branch-scope': { labels: d5('وفق نطاق صلاحيات حسابك', 'وفق نطاق صلاحيات حسابك', 'وفق نطاق صلاحيات حسابك', 'وفق نطاق صلاحيات حسابك', 'وفق نطاق صلاحيات حسابك') },
    'sync-never': { labels: d5('لم تتم مزامنة معرض السيراميك بعد', 'لم تتم المزامنة بعد', 'لم تتم المزامنة بعد', 'لم تتم المزامنة بعد', 'لم تتم المزامنة بعد') },
    'sync-updating': { labels: d5('جارٍ تحديث بيانات البلاط...', 'جارٍ التحديث...', 'جارٍ تحديث الإنتاج...', 'جارٍ تحديث الطلبات...', 'جارٍ التحديث...') },
    'periods-title': { labels: d5('تختلف الفترة المعروضة حسب نوع المؤشر؛ لا يوجد نطاق زمني موحد لكل بيانات ملخص البلاط.', 'تختلف الفترة المعروضة حسب نوع المؤشر؛ لا يوجد نطاق زمني موحد لكل بيانات الملخص.', 'تختلف الفترة المعروضة حسب نوع المؤشر؛ لا يوجد نطاق زمني موحد لمؤشرات الإنتاج والمبيعات.', 'تختلف الفترة المعروضة حسب نوع المؤشر؛ لا يوجد نطاق زمني موحد لبيانات الوردية.', 'تختلف الفترة المعروضة حسب نوع المؤشر؛ لا يوجد نطاق زمني موحد لكل بيانات الملخص.') },
    // New ceramics/showroom-specific elements
    'ceramics-specific': { labels: d5('إحصائيات البلاط', 'إحصائيات المعرض', 'إحصائيات المصنع', 'إحصائيات المطعم', 'إحصائيات النشاط') },
    'showroom-specific': { labels: d5('إحصائيات المعرض', 'إحصائيات المعرض', 'إحصائيات المصنع', 'إحصائيات المطعم', 'إحصائيات النشاط') },
    'ceramics-dashboard-title': { labels: d5('لوحة إدارة معرض السيراميك', 'لوحة إدارة المعرض', 'لوحة إدارة المصنع', 'لوحة إدارة المطعم', 'لوحة إدارة النشاط') },
    'ceramics-dashboard-desc': { labels: d5('إدارة شاملة لمعرض السيراميك والبلاط والسيراميك — مبيعات، مخزون، أعمار العملاء', 'إدارة شاملة للمعرض — مبيعات، مخزون، أعمار العملاء', 'إدارة شاملة للمصنع — إنتاج، خامات، تسليم', 'إدارة شاملة للمطعم — طلبات، مبيعات، مخزون', 'إدارة شاملة للنشاط — مبيعات، مخزون، عملاء') },
    'ceramics-kpi-sales': { labels: d5('مبيعات البلاط اليوم', 'مبيعات المعرض اليوم', 'تسليمات المصنع اليوم', 'إيراد المطعم اليوم', 'مبيعات النشاط اليوم') },
    'ceramics-kpi-inventory': { labels: d5('قيمة مخزون البلاط', 'قيمة مخزون المعرض', 'قيمة مخزون المصنع', 'قيمة مخزن المطبخ', 'قيمة المخزون') },
    'ceramics-kpi-customers': { labels: d5('عملاء ومقاولين السيراميك', 'عملاء المعرض', 'عملاء المصنع', 'ضيوف المطعم', 'عملاء النشاط') },
    'ceramics-kpi-debts': { labels: d5('أقساط مقاولين ومستحقات', 'ديون العملاء', 'ذمم العملاء', 'مستحقات الضيوف', 'الديون') },
    'showroom-kpi-sales': { labels: d5('مبيعات المعرض اليوم', 'مبيعات المعرض اليوم', 'تسليمات المصنع اليوم', 'إيراد المطعم اليوم', 'مبيعات النشاط اليوم') },
    'showroom-kpi-inventory': { labels: d5('قيمة مخزون المعرض', 'قيمة مخزون المعرض', 'قيمة مخزون المصنع', 'قيمة مخزن المطبخ', 'قيمة المخزون') },
    'showroom-kpi-customers': { labels: d5('عملاء المعرض', 'عملاء المعرض', 'عملاء المصنع', 'ضيوف المطعم', 'عملاء النشاط') },
    'showroom-kpi-debts': { labels: d5('ديون عملاء المعرض', 'ديون العملاء', 'ذمم العملاء', 'مستحقات الضيوف', 'الديون') },
    'ceramics-notification': { labels: d5('تنبيهات معرض السيراميك', 'تنبيهات المعرض', 'تنبيهات المصنع', 'تنبيهات المطعم', 'تنبيهات النشاط') },
    'showroom-notification': { labels: d5('تنبيهات المعرض', 'تنبيهات المعرض', 'تنبيهات المصنع', 'تنبيهات المطعم', 'تنبيهات النشاط') },
    'ceramics-action-new-sale': { labels: d5('فاتورة بلاط جديدة', 'فاتورة بيع جديدة', 'أمر تسليم جديد', 'طلب مطعم جديد', 'فاتورة جديدة') },
    'showroom-action-new-sale': { labels: d5('فاتورة بيع جديدة', 'فاتورة بيع جديدة', 'أمر تسليم جديد', 'طلب مطعم جديد', 'فاتورة جديدة') },
    'ceramics-action-new-invoice': { labels: d5('فاتورة بلاط', 'فاتورة مبيعات', 'أمر تسليم', 'طلب مطعم', 'فاتورة') },
    'showroom-action-new-invoice': { labels: d5('فاتورة مبيعات', 'فاتورة مبيعات', 'أمر تسليم', 'طلب مطعم', 'فاتورة') },
    'ceramics-action-view-stock': { labels: d5('عرض مخزون البلاط', 'عرض مخزون المعرض', 'عرض مخزون المصنع', 'عرض مخزن المطبخ', 'عرض المخزون') },
    'showroom-action-view-stock': { labels: d5('عرض مخزون المعرض', 'عرض مخزون المعرض', 'عرض مخزون المصنع', 'عرض مخزن المطبخ', 'عرض المخزون') },
    'ceramics-action-view-customers': { labels: d5('عرض عملاء السيراميك', 'عرض عملاء المعرض', 'عرض عملاء المصنع', 'عرض ضيوف المطعم', 'عرض العملاء') },
    'showroom-action-view-customers': { labels: d5('عرض عملاء المعرض', 'عرض عملاء المعرض', 'عرض عملاء المصنع', 'عرض ضيوف المطعم', 'عرض العملاء') },
    'ceramics-action-view-debts': { labels: d5('عرض أقساط مقاولين', 'عرض ديون العملاء', 'عرض ذمم العملاء', 'عرض مستحقات الضيوف', 'عرض الديون') },
    'showroom-action-view-debts': { labels: d5('عرض ديون العملاء', 'عرض ديون العملاء', 'عرض ذمم العملاء', 'عرض مستحقات الضيوف', 'عرض الديون') },
    'ceramics-recent-title': { labels: d5('عمليات بلاط حديثة', 'عمليات المعرض الحديثة', 'عمليات المصنع الحديثة', 'عمليات المطعم الحديثة', 'العمليات الحديثة') },
    'showroom-recent-title': { labels: d5('عمليات المعرض الحديثة', 'عمليات المعرض الحديثة', 'عمليات المصنع الحديثة', 'عمليات المطعم الحديثة', 'العمليات الحديثة') },
    'ceramics-recent-empty': { labels: d5('لا توجد عمليات بلاط حديثة', 'لا توجد عمليات معرض حديثة', 'لا توجد عمليات مصنع حديثة', 'لا توجد عمليات مطعم حديثة', 'لا توجد عمليات حديثة') },
    'showroom-recent-empty': { labels: d5('لا توجد عمليات معرض حديثة', 'لا توجد عمليات معرض حديثة', 'لا توجد عمليات مصنع حديثة', 'لا توجد عمليات مطعم حديثة', 'لا توجد عمليات حديثة') },
    'ceramics-stock-title': { labels: d5('مخزون البلاط والسيراميك', 'مخزون المعرض', 'مخزون المصنع', 'مخزن المطبخ', 'المخزون') },
    'showroom-stock-title': { labels: d5('مخزون المعرض', 'مخزون المعرض', 'مخزون المصنع', 'مخزن المطبخ', 'المخزون') },
    'ceramics-stock-desc': { labels: d5('أرصدة البلاط بالأمتار والكرتونات والمقاسات', 'أرصدة المعرض والمخزون', 'أرصدة المصنع والمخزون', 'أرصدة المطبخ والمخزون', 'أرصدة المخزون') },
    'showroom-stock-desc': { labels: d5('أرصدة المعرض والمخزون', 'أرصدة المعرض والمخزون', 'أرصدة المصنع والمخزون', 'أرصدة المطبخ والمخزون', 'أرصدة المخزون') },
    'ceramics-customer-title': { labels: d5('عملاء ومقاولون السيراميك', 'عملاء المعرض', 'عملاء المصنع', 'ضيوف المطعم', 'عملاء النشاط') },
    'showroom-customer-title': { labels: d5('عملاء المعرض', 'عملاء المعرض', 'عملاء المصنع', 'ضيوف المطعم', 'عملاء النشاط') },
    'ceramics-customer-desc': { labels: d5('ملفات العملاء والمهندسين والمقاولين ومشاريعهم', 'ملفات عملاء المعرض ومشترياتهم', 'ملفات عملاء المصنع وطلبياتهم', 'ملفات ضيوف المطعم وطلباتهم', 'ملفات عملاء النشاط ومشترياتهم') },
    'showroom-customer-desc': { labels: d5('ملفات عملاء المعرض ومشترياتهم', 'ملفات عملاء المعرض ومشترياتهم', 'ملفات عملاء المصنع وطلبياتهم', 'ملفات ضيوف المطعم وطلباتهم', 'ملفات عملاء النشاط ومشترياتهم') },
    'ceramics-debt-title': { labels: d5('أقساط مقاولين ومستحقات', 'ديون عملاء المعرض', 'ذمم عملاء المصنع', 'مستحقات ضيوف المطعم', 'ديون النشاط') },
    'showroom-debt-title': { labels: d5('ديون عملاء المعرض', 'ديون عملاء المعرض', 'ذمم عملاء المصنع', 'مستحقات ضيوف المطعم', 'ديون النشاط') },
    'ceramics-debt-desc': { labels: d5('أقساط مقاولين متأخرة ومبالغ مستحقة على العملاء', 'ديون عملاء المعرض المتأخرة والمبالغ المستحقة', 'ذمم عملاء المصنع المتأخرة والمبالغ المستحقة', 'مستحقات ضيوف المطعم المتأخرة والمبالغ المستحقة', 'ديون النشاط المتأخرة والمبالغ المستحقة') },
    'showroom-debt-desc': { labels: d5('ديون عملاء المعرض المتأخرة والمبالغ المستحقة', 'ديون عملاء المعرض المتأخرة والمبالغ المستحقة', 'ذمم عملاء المصنع المتأخرة والمبالغ المستحقة', 'مستحقات ضيوف المطعم المتأخرة والمبالغ المستحقة', 'ديون النشاط المتأخرة والمبالغ المستحقة') },
    'ceramics-sales-title': { labels: d5('مبيعات البلاط والسيراميك', 'مبيعات المعرض', 'مبيعات المصنع', 'مبيعات المطعم', 'مبيعات النشاط') },
    'showroom-sales-title': { labels: d5('مبيعات المعرض', 'مبيعات المعرض', 'مبيعات المصنع', 'مبيعات المطعم', 'مبيعات النشاط') },
    'ceramics-sales-desc': { labels: d5('فواتير بيع البلاط بالأمتار والكرتونات والمشاريع', 'فواتير بيع المعرض والمبيعات', 'فواتير بيع المصنع والمبيعات', 'فواتير بيع المطعم والمبيعات', 'فواتير بيع النشاط والمبيعات') },
    'showroom-sales-desc': { labels: d5('فواتير بيع المعرض والمبيعات', 'فواتير بيع المعرض والمبيعات', 'فواتير بيع المصنع والمبيعات', 'فواتير بيع المطعم والمبيعات', 'فواتير بيع النشاط والمبيعات') },
    'ceramics-purchase-title': { labels: d5('مشتريات البلاط والسيراميك', 'مشتريات المعرض', 'مشتريات المصنع', 'مشتريات المطعم', 'مشتريات النشاط') },
    'showroom-purchase-title': { labels: d5('مشتريات المعرض', 'مشتريات المعرض', 'مشتريات المصنع', 'مشتريات المطعم', 'مشتريات النشاط') },
    'ceramics-purchase-desc': { labels: d5('توريد البلاط والسيراميك من الموردين والمصانع', 'توريد بضاعة المعرض من الموردين', 'توريد خامات المصنع من الموردين', 'توريد مكونات المطعم من الموردين', 'توريد بضاعة النشاط من الموردين') },
    'showroom-purchase-desc': { labels: d5('توريد بضاعة المعرض من الموردين', 'توريد بضاعة المعرض من الموردين', 'توريد خامات المصنع من الموردين', 'توريد مكونات المطعم من الموردين', 'توريد بضاعة النشاط من الموردين') },
  },
  // Purchases & inventory report: sourcing wording follows what the activity buys and stocks.
  '/reports/purchase-inventory': {
    'title': { labels: { restaurant: 'تقارير مشتريات المطبخ والمخزن', manufacturing: 'تقارير الخامات والمخزون', ceramics: 'تقارير توريد البلاط والمخزون', showroom: 'تقارير توريد المعرض والمخزون' } },
    'description': { labels: { restaurant: 'تحليل مشتريات الخامات الغذائية والموردين وقيمة مخزن المطبخ', manufacturing: 'تحليل توريد الخامات والموردين وقيمة مخزون الإنتاج', ceramics: 'تحليل توريد السيراميك بالمتر والموردين وقيمة مخزون الصالة' } },
    'open-purchases': { labels: { restaurant: 'مشتريات المطبخ', manufacturing: 'توريد الخامات', ceramics: 'توريد البلاط' } },
    'tab-purchases': { labels: { restaurant: 'مشتريات الخامات', manufacturing: 'توريد الخامات', ceramics: 'توريد البلاط' } },
    'tab-suppliers': { labels: { restaurant: 'موردو الخامات', manufacturing: 'موردو الخامات', ceramics: 'موردو البلاط' } },
    'tab-inventory': { labels: { restaurant: 'قيمة مخزن المطبخ', manufacturing: 'قيمة الخامات والمنتجات', ceramics: 'قيمة مخزون الأمتار' } },
    'tab-returns': { labels: { restaurant: 'مرتجعات التوريد', manufacturing: 'مرتجعات الخامات', ceramics: 'مرتجعات البلاط' } },
    'inv-total': { labels: { restaurant: 'قيمة مخزن المطبخ', manufacturing: 'قيمة الخامات والمنتجات التامة', ceramics: 'قيمة مخزون السيراميك' } },
    'inv-skus': { labels: { restaurant: 'إجمالي المكونات', manufacturing: 'إجمالي الخامات والمنتجات', ceramics: 'إجمالي التصاميم' } },
    'inv-skus-sub': { labels: { restaurant: 'مكون في المخزن', manufacturing: 'صنف خامة/منتج', ceramics: 'تصميم بالمخزون' } },
    'inv-low': { labels: { restaurant: 'مكونات منخفضة', manufacturing: 'خامات منخفضة', ceramics: 'تصاميم منخفضة' } },
    'inv-zero': { labels: { restaurant: 'مكونات نفدت', manufacturing: 'خامات نفدت', ceramics: 'تصاميم نفدت' } },
    'inv-top': { labels: { restaurant: 'أعلى المكونات بالقيمة', manufacturing: 'أعلى الخامات بالقيمة', ceramics: 'أعلى التصاميم بالقيمة' } },
    'inv-by-category': { labels: { restaurant: 'قيمة المخزن حسب نوع المكون', manufacturing: 'قيمة المخزون حسب نوع الخامة', ceramics: 'قيمة المخزون حسب نوع البلاط' } },
    'unit-item': { labels: { restaurant: 'مكون', manufacturing: 'خامة', ceramics: 'تصميم' } },
    'pur-net': { labels: { restaurant: 'صافي مشتريات المطبخ بعد المرتجعات', manufacturing: 'صافي توريد الخامات بعد المرتجعات' } },
    'pur-due': { labels: { restaurant: 'المستحق لموردي الخامات', manufacturing: 'المستحق لموردي الخامات', ceramics: 'المستحق لموردي البلاط' } },
    'unit-invoice': { labels: { restaurant: 'فاتورة توريد', manufacturing: 'إذن توريد' } },
    'top-suppliers': { labels: { restaurant: 'أكبر موردي الخامات', manufacturing: 'أكبر موردي الخامات', ceramics: 'أكبر موردي البلاط' } },
    'pur-by-category': { labels: { restaurant: 'المشتريات حسب نوع المكون', manufacturing: 'التوريد حسب نوع الخامة' } },
    'suppliers-rank': { labels: { restaurant: 'تصنيف موردي الخامات حسب حجم التعامل', manufacturing: 'تصنيف موردي الخامات حسب حجم التعامل' } },
    'col-supplier': { labels: { restaurant: 'مورد الخامات', manufacturing: 'مورد الخامات' } },
    'empty': { labels: { restaurant: 'لا توجد مشتريات في هذه الفترة', manufacturing: 'لا توجد توريدات في هذه الفترة' } },
  },
  // Sales analytics: wording, quick actions and panels follow how the activity sells.
  '/sales/analytics': {
    'pos-checkout': { hiddenPath: '/pos' },
    'export': {},
    'print': {},
    'act-quotation': { hiddenPath: '/quotations', labels: { workshop: 'تقدير صيانة', manufacturing: 'عرض سعر إنتاج', ceramics: 'عرض سعر مقايسة' } },
    'act-order': { hiddenPath: '/orders', labels: { manufacturing: 'أمر تسليم', ceramics: 'طلب توريد بلاط' } },
    'act-invoices': { labels: { restaurant: 'فواتير المطعم', manufacturing: 'فواتير التسليم', ceramics: 'فواتير المعرض' } },
    'act-reports': { labels: { restaurant: 'تقارير المطعم', manufacturing: 'تقارير المبيعات والإنتاج' } },
    'eyebrow': { labels: { restaurant: 'مركز أداء المطعم', manufacturing: 'مركز أداء التسليم والمبيعات', ceramics: 'مركز أداء المعرض', showroom: 'مركز أداء المعرض' } },
    'title': { labels: { restaurant: 'كل حركة الطلبات والإيراد في مكان واحد', manufacturing: 'كل حركة التسليم والمبيعات في مكان واحد', ceramics: 'كل حركة معرض السيراميك في مكان واحد' } },
    'description': { labels: { restaurant: 'تابع إيراد الوجبات ومتوسط الفاتورة وأكثر الأطباق طلبًا.', manufacturing: 'تابع التسليمات والتحصيل وربحية المنتجات وأفضل العملاء.', ceramics: 'تابع مبيعات التصاميم بالمتر والتحصيل وأداء مندوبي المعرض.' } },
    'period-label': { labels: { restaurant: 'فترة التقرير', manufacturing: 'فترة التسليم' } },
    'card-sales': { labels: { restaurant: 'إجمالي الإيراد', manufacturing: 'إجمالي التسليمات', ceramics: 'مبيعات المعرض' } },
    'unit-invoice': { labels: { restaurant: 'طلب', manufacturing: 'أمر تسليم' } },
    'card-collected': { labels: { restaurant: 'المقبوض', manufacturing: 'تحصيلات العملاء' } },
    'card-outstanding': { hiddenFor: ['restaurant'], labels: { ceramics: 'أقساط ومديونيات العملاء', manufacturing: 'ذمم العملاء' } },
    'card-profit': { labels: { restaurant: 'مجمل ربح الوجبات', manufacturing: 'مجمل ربح الإنتاج' } },
    'avg-ticket': { labels: { restaurant: 'متوسط فاتورة الطاولة', manufacturing: 'متوسط أمر التسليم' } },
    'daily-title': { labels: { restaurant: 'حركة الإيراد اليومية', manufacturing: 'حركة التسليم اليومية' } },
    'daily-empty': { labels: { restaurant: 'لا توجد طلبات في الفترة المحددة', manufacturing: 'لا توجد تسليمات في الفترة المحددة' } },
    'products-title': { labels: { restaurant: 'الوجبات الأعلى طلبًا', manufacturing: 'المنتجات الأعلى تسليمًا', ceramics: 'التصاميم الأعلى مبيعًا' } },
    'products-empty': { labels: { restaurant: 'لا توجد بيانات وجبات', ceramics: 'لا توجد بيانات تصاميم' } },
    'reps-panel': { hiddenFor: ['manufacturing'] },
    'reps-title': { labels: { restaurant: 'أداء الكاشير والويترز', ceramics: 'أداء مندوبي المعرض', showroom: 'أداء مندوبي المعرض' } },
    'reps-empty': { labels: { restaurant: 'لا يوجد كاشير مسجلون', ceramics: 'لا يوجد مندوبو معرض مسجلون' } },
    'overdue-panel': { hiddenFor: ['restaurant'] },
    'overdue-title': { labels: { manufacturing: 'أوامر تسليم متأخرة عن الموعد', ceramics: 'طلبات توريد متأخرة عن الموعد' } },
    'overdue-date': { labels: { manufacturing: 'موعد الشحن' } },
    'customers-title': { labels: { restaurant: 'أفضل الضيوف', manufacturing: 'أفضل عملاء المصنع', ceramics: 'أفضل العملاء والمقاولين' } },
    'customers-empty': { labels: { restaurant: 'لا يوجد ضيوف في الفترة المحددة' } },
    'collect-title': { labels: { restaurant: 'مؤشرات القبض', manufacturing: 'مؤشرات تحصيل العملاء' } },
    'refresh': { labels: { restaurant: 'تحديث الإيراد', manufacturing: 'تحديث التسليمات' } },
  },
  // Pulse ("ملخص اليوم") overview: cards, KPI tiles and alerts follow the activity.
  '/dashboard/overview': {
    'loading': { labels: { restaurant: 'جاري تحميل نبض المطعم', manufacturing: 'جاري تحميل نبض المصنع', ceramics: 'جاري تحميل نبض المعرض', showroom: 'جاري تحميل نبض المعرض' } },
    'refresh': { labels: { restaurant: 'تحديث الطلبات', manufacturing: 'تحديث الإنتاج', ceramics: 'تحديث المعرض', showroom: 'تحديث المعرض' } },
    // Attention strip
    'attention-title': { labels: { restaurant: 'يحتاج متابعة في المطبخ والمخزن', manufacturing: 'يحتاج متابعة في المصنع', ceramics: 'يحتاج متابعة في المعرض' } },
    'attention-low': { labels: { restaurant: 'مكونات عند حد إعادة الطلب', manufacturing: 'خامات عند حد إعادة الطلب', ceramics: 'أصناف سيراميك عند حد الطلب' } },
    'attention-out': { labels: { restaurant: 'مكونات نفدت من المخزن', manufacturing: 'خامات نفدت', ceramics: 'أصناف نفدت من المعرض' } },
    'attention-debts': { labels: { ceramics: 'أقساط متأخرة لأكثر من 30 يوماً', manufacturing: 'ذمم عملاء متأخرة أكثر من 30 يوماً' } },
    'attention-debts-item': { hiddenFor: ['restaurant'] },
    // Financial KPI grid
    'fin-heading': { labels: { restaurant: 'مؤشرات الإيراد', manufacturing: 'المؤشرات المالية للمصنع', ceramics: 'مؤشرات المعرض المالية', showroom: 'مؤشرات المعرض المالية' } },
    'fin-subtitle': { labels: { restaurant: 'اليوم والشهر حتى تاريخه — طلبات وفواتير الوجبات' } },
    'kpi-sales-today': { labels: { restaurant: 'إيراد اليوم', manufacturing: 'تسليمات اليوم', ceramics: 'مبيعات الصالة اليوم', showroom: 'مبيعات المعرض اليوم' } },
    'kpi-sales-month': { labels: { restaurant: 'إيراد الشهر', manufacturing: 'مبيعات الشهر من الإنتاج', ceramics: 'مبيعات المعرض بالشهر' } },
    'kpi-profit': { labels: { restaurant: 'صافي ربح المطعم', manufacturing: 'صافي ربح التصنيع' } },
    'kpi-avg': { labels: { restaurant: 'متوسط الفاتورة للطاولة', manufacturing: 'متوسط قيمة أمر التسليم', ceramics: 'متوسط فاتورة العميل' } },
    'kpi-receivables': { hiddenFor: ['restaurant'], labels: { ceramics: 'أقساط ومديونيات العملاء', manufacturing: 'ذمم العملاء' } },
    'kpi-invoices': { labels: { restaurant: 'عدد الطلبات بالشهر', manufacturing: 'أوامر التسليم بالشهر' } },
    'ops-heading': { labels: { restaurant: 'عمليات اليوم في المطعم', manufacturing: 'عمليات اليوم في المصنع' } },
    'ops-subtitle': { labels: { restaurant: 'مشتريات خامات ومصروفات وإيرادات نقدية', manufacturing: 'خامات ومصروفات وتحصيلات وتسليم' } },
    'kpi-purchases': { labels: { restaurant: 'مشتريات الخامات اليوم', manufacturing: 'توريد الخامات اليوم' } },
    'kpi-collections': { labels: { restaurant: 'المقبوض اليوم', manufacturing: 'تحصيلات العملاء اليوم' } },
    'kpi-new-debts': { hiddenFor: ['restaurant'] },
    'kpi-installments': { hiddenFor: ['restaurant', 'manufacturing'] },
    'kpi-supplier-due': { labels: { restaurant: 'المستحق لموردي الخامات' } },
    'inv-heading': { labels: { restaurant: 'مخزن المطبخ', manufacturing: 'الخامات والإنتاج', ceramics: 'مخزون السيراميك' } },
    'kpi-inventory': { labels: { restaurant: 'قيمة مخزن المطبخ', manufacturing: 'قيمة الخامات والمنتجات', ceramics: 'قيمة مخزون الأمتار' } },
    'kpi-low-stock': { labels: { restaurant: 'مكونات تحت حد الطلب', manufacturing: 'خامات تحت حد الطلب', ceramics: 'أصناف تحت حد الطلب' } },
    // Purchases panel
    'pur-loading': { labels: { restaurant: 'جارٍ تحميل مشتريات المطبخ...', manufacturing: 'جارٍ تحميل توريد الخامات...' } },
    'pur-title': { labels: { restaurant: 'مشتريات المطبخ اليوم', manufacturing: 'توريد الخامات اليوم', ceramics: 'توريدات المعرض اليوم' } },
    'pur-title-short': { labels: { restaurant: 'مشتريات المطبخ اليوم', manufacturing: 'توريد الخامات اليوم' } },
    'pur-subtitle': { labels: { restaurant: 'توريد الخامات الغذائية والسداد والموردين', manufacturing: 'توريد الخامات والسداد والموردين' } },
    'pur-total': { labels: { restaurant: 'إجمالي مشتريات المطبخ', manufacturing: 'إجمالي توريد الخامات' } },
    'pur-suppliers': { labels: { restaurant: 'أبرز موردي الخامات', manufacturing: 'أبرز موردي الخامات' } },
    'pur-items': { labels: { restaurant: 'أكثر المكونات توريدًا', manufacturing: 'أكثر الخامات توريدًا' } },
    // Sales trend
    'trend-title': { labels: { restaurant: 'حركة الإيراد خلال آخر 7 أيام', manufacturing: 'حركة التسليم خلال آخر 7 أيام' } },
    'trend-subtitle': { labels: { restaurant: 'الإيراد اليومي من فواتير الطلبات', manufacturing: 'قيمة التسليم اليومي من الفواتير' } },
    'trend-link': { labels: { restaurant: 'فواتير المطعم', manufacturing: 'فواتير التسليم' } },
    'trend-empty': { labels: { restaurant: 'لا توجد طلبات خلال هذه الفترة', manufacturing: 'لا توجد تسليمات خلال هذه الفترة' } },
    // Top products / customers / categories / payments
    'prod-title': { labels: { restaurant: 'الوجبات الأكثر طلباً', manufacturing: 'المنتجات الأكثر تسليماً', ceramics: 'التصاميم الأكثر مبيعاً' } },
    'prod-subtitle': { labels: { restaurant: 'حسب عدد الأطباق المباعة — كل الفترات', ceramics: 'حسب إجمالي الأمتار المباعة — كل الفترات' } },
    'prod-empty': { labels: { restaurant: 'لا توجد وجبات مباعة حتى الآن', ceramics: 'لا توجد مبيعات تصاميم حتى الآن' } },
    'cust-title': { labels: { restaurant: 'الضيوف الأكثر زيارة', manufacturing: 'أفضل عملاء المصنع', ceramics: 'أفضل العملاء والمقاولين' } },
    'cust-subtitle': { labels: { restaurant: 'حسب عدد الزيارات والإنفاق — كل الفترات' } },
    'cust-empty': { labels: { restaurant: 'لا توجد بيانات ضيوف بعد' } },
    'cust-unit': { labels: { restaurant: 'زيارة', manufacturing: 'أمر' } },
    'cat-title': { labels: { restaurant: 'توزيع الإيراد حسب قسم المنيو', manufacturing: 'توزيع المبيعات حسب خط الإنتاج', ceramics: 'توزيع المبيعات حسب نوع البلاط' } },
    'cat-subtitle': { labels: { restaurant: 'حصة كل قسم من قائمة الطعام — كل الفترات' } },
    'pay-title': { labels: { restaurant: 'طرق دفع الضيوف', manufacturing: 'طرق تحصيل العملاء' } },
    'feed-title': { labels: { restaurant: 'آخر حركات المطعم', manufacturing: 'آخر حركات المصنع', ceramics: 'آخر حركات المعرض' } },
  },
  // Product costing: factories cost production orders; everyone else sees realised margin.
  '/finance/product-costing': {
    'production-costing': { hiddenPath: '/manufacturing' },
    'trade-title': { labels: { ceramics: 'ربحية أصناف المعرض والتصاميم', showroom: 'ربحية أصناف المعرض', custom: 'ربحية الأصناف والخدمات' } },
    'trade-description': { labels: { ceramics: 'ربح كل صنف سيراميك من المبيعات المرحّلة: الإيراد مقابل تكلفة البضاعة المباعة بالمتر المربع، مع تنبيه الأصناف المباعة بخسارة.', showroom: 'ربح كل صنف في المعرض من المبيعات المرحّلة: الإيراد مقابل تكلفة البضاعة المباعة، مع تنبيه الأصناف المباعة بخسارة.' } },
    'item-label': { labels: { ceramics: 'الصنف / التصميم', showroom: 'الصنف', custom: 'الصنف / الخدمة' } },
    'unit-label': { labels: { ceramics: 'م²', showroom: 'وحدة', custom: 'وحدة' } },
  },
  // Supplier payables: wording and payment-planning follow what the activity buys.
  '/finance/payables': {
    'title': { labels: { manufacturing: 'حسابات موردي الخامات', ceramics: 'حسابات موردي البضاعة والمصانع', showroom: 'حسابات موردي البضاعة', custom: 'حسابات الموردين والجهات' } },
    'tab-invoices': { labels: { manufacturing: 'فواتير الخامات والتوريد', ceramics: 'فواتير موردي البضاعة', showroom: 'فواتير موردي البضاعة' } },
    'tab-suppliers': { labels: { manufacturing: 'أرصدة موردي الخامات', ceramics: 'أرصدة الموردين والمصانع', showroom: 'أرصدة الموردين' } },
    'commitments': { labels: { manufacturing: 'أوامر توريد خامات قيد التنفيذ', ceramics: 'أوامر شراء بضاعة لم تُستلم', showroom: 'أوامر شراء بضاعة لم تُستلم', custom: 'أوامر شراء قيد التنفيذ' } },
    'concentration': { labels: { manufacturing: 'اعتماد المصنع على أكبر 3 موردين', ceramics: 'اعتماد المعرض على أكبر 3 موردين', showroom: 'اعتماد المعرض على أكبر 3 موردين', custom: 'تركّز المستحقات في أكبر 3 موردين' } },
  },
  // Intercompany ledger: transaction types and wording follow the group's activity.
  '/finance/intercompany': {
    'type-SUPPLY_ORDER': { hiddenPath: '/inventory/intercompany', labels: { manufacturing: 'توريد منتجات / خامات بين المصانع', ceramics: 'توريد بضاعة بين المعارض', showroom: 'توريد بضاعة بين المعارض' } },
    'type-STOCK_TRANSFER': { hiddenPath: '/inventory', labels: { manufacturing: 'تحويل خامات بين المصانع', ceramics: 'تحويل بضاعة بين المعارض', showroom: 'تحويل بضاعة بين المعارض' } },
    'type-SERVICE_CHARGE': { labels: { manufacturing: 'تحميل خدمات إنتاج / صيانة', ceramics: 'تحميل مصروفات المعارض المشتركة', showroom: 'تحميل مصروفات المعارض المشتركة', custom: 'تحميل خدمات مشتركة' } },
    'title': { labels: { manufacturing: 'التعاملات بين مصانع المجموعة (Intercompany)', ceramics: 'التعاملات بين معارض المجموعة (Intercompany)', showroom: 'التعاملات بين معارض المجموعة (Intercompany)' } },
    'company-label': { labels: { manufacturing: 'المصنع / الشركة', ceramics: 'المعرض / الشركة', showroom: 'المعرض / الشركة' } },
  },
  // Debts & receivables dashboard: collection tools follow the activity's credit model.
  '/finance/debts': {
    'installments-insight': { hiddenPath: '/finance/installments' },
    'goods-metrics': { hiddenPath: '/purchases/incoming' },
    'other-receivables': { hiddenPath: '/finance/other-receivables' },
    'promises-insight': { hiddenPath: '/customers' },
    'title': { labels: { ceramics: 'ديون عملاء المعرض ومستحقات الموردين', showroom: 'ديون عملاء المعرض ومستحقات الموردين', custom: 'ديون العملاء ومستحقات الجهات', restaurant: 'مستحقات موردي المطعم وحسابات الضيوف', manufacturing: 'ذمم العملاء ومستحقات موردي الخامات' } },
    'description': { labels: { restaurant: 'متابعة مستحقات موردي الخامات وحسابات الضيوف الآجلة', manufacturing: 'متابعة ذمم عملاء المصنع ومستحقات موردي الخامات', ceramics: 'متابعة أقساط عملاء المعرض ومستحقات موردي البلاط', showroom: 'متابعة مديونيات عملاء المعرض ومستحقات الموردين' } },
    'empty': { labels: { restaurant: 'لا توجد مستحقات مفتوحة', manufacturing: 'لا توجد ذمم مستحقة', ceramics: 'لا توجد أقساط أو مديونيات مستحقة' } },
    'receivable-label': { labels: { restaurant: 'حسابات الضيوف الآجلة (لنا)', manufacturing: 'ذمم العملاء (لنا)', ceramics: 'أقساط ومديونيات العملاء (لنا)', showroom: 'مديونيات العملاء (لنا)' } },
    'payable-label': { labels: { restaurant: 'مستحقات موردي الخامات', manufacturing: 'مستحقات موردي الخامات', ceramics: 'مستحقات موردي البلاط' } },
    'net-label': { labels: { restaurant: 'صافي مركز المطعم', manufacturing: 'صافي مركز المصنع', ceramics: 'صافي مركز المعرض', showroom: 'صافي مركز المعرض' } },
    'unpaid-label': { labels: { restaurant: 'فواتير آجلة غير مسددة', manufacturing: 'فواتير تسليم غير مسددة', ceramics: 'فواتير وأقساط غير مسددة' } },
    'overdue-label': { labels: { manufacturing: 'مبالغ التسليمات المتأخرة', ceramics: 'مبالغ الفواتير والأقساط المتأخرة' } },
    'unit-invoice': { labels: { restaurant: 'فاتورة آجلة', manufacturing: 'أمر تسليم' } },
    'late-supply': { labels: { restaurant: 'توريدات خامات متأخرة', manufacturing: 'توريدات خامات متأخرة', ceramics: 'شحنات بلاط متأخرة' } },
    'other-open': { labels: { restaurant: 'مستحقات تشغيل أخرى', manufacturing: 'مستحقات أخرى للمصنع' } },
    'search-placeholder': { labels: { restaurant: 'بحث باسم الضيف أو المورد ثم اضغط إدخال...', manufacturing: 'بحث باسم العميل أو مورد الخامات ثم اضغط إدخال...', ceramics: 'بحث باسم العميل أو المورد ثم اضغط إدخال...' } },
    'export-overdue': { labels: { restaurant: 'تقرير مستحقات المطعم المتأخرة (جدول بيانات)', manufacturing: 'تقرير ذمم المصنع المتأخرة (جدول بيانات)' } },
    'print-report': { labels: { restaurant: 'طباعة تقرير المستحقات', manufacturing: 'طباعة تقرير الذمم' } },
    'aging-title': { labels: { restaurant: 'أعمار حسابات الضيوف الآجلة', manufacturing: 'أعمار ذمم العملاء (حسب الاستحقاق)', ceramics: 'أعمار أقساط ومديونيات العملاء' } },
    'installments-late': { labels: { ceramics: 'أقساط عملاء متأخرة', showroom: 'أقساط عملاء متأخرة' } },
    'collect-button': { labels: { restaurant: 'تحصيل من الضيف', manufacturing: 'تحصيل من العميل', ceramics: 'تحصيل قسط/دفعة' } },
    'pay-button': { labels: { restaurant: 'سداد للمورد', manufacturing: 'سداد لمورد الخامات', ceramics: 'سداد للمورد' } },
    'details-label': { labels: { restaurant: 'تفاصيل الفواتير والوجبات', manufacturing: 'تفاصيل أوامر التسليم والمنتجات', ceramics: 'تفاصيل الفواتير والتصاميم' } },
    'amount-due': { labels: { ceramics: 'المتبقي على العميل' } },
    'customers-label': { labels: { ceramics: 'عملاء المعرض بأرصدة مدينة', showroom: 'عملاء المعرض بأرصدة مدينة', custom: 'عملاء بأرصدة مدينة' } },
    'goods-label': { labels: { ceramics: 'قيمة بضاعة الموردين المنتظرة', showroom: 'قيمة بضاعة الموردين المنتظرة' } },
  },
  // Financial consolidation: columns/panels follow what the activity runs.
  '/finance/consolidation': {
    'export': {},
    'print': {},
    'intercompany-balances': { hiddenPath: '/inventory/intercompany' },
    'factory-columns': { hiddenPath: '/manufacturing' },
    'project-column': { hiddenPath: '/projects' },
    'title': { labels: { ceramics: 'التقارير الموحدة لمعارض المجموعة', showroom: 'التقارير الموحدة لمعارض المجموعة', manufacturing: 'التقارير الموحدة لمصانع المجموعة', custom: 'التقارير الموحدة للمجموعة' } },
    'revenue-label': { labels: { manufacturing: 'إيراد المبيعات الصناعية الموحد', ceramics: 'مبيعات المعارض الموحدة', showroom: 'مبيعات المعارض الموحدة' } },
    'expense-label': { labels: { manufacturing: 'تكلفة التصنيع والتشغيل الموحدة', ceramics: 'تكلفة المبيعات والتشغيل الموحدة', showroom: 'تكلفة المبيعات والتشغيل الموحدة' } },
    'expense-structure-title': { labels: { manufacturing: 'هيكل تكلفة التصنيع والتشغيل (% من الإيراد)', ceramics: 'هيكل تكلفة المعارض (% من الإيراد)', showroom: 'هيكل تكلفة المعارض (% من الإيراد)' } },
    'company-label': { labels: { manufacturing: 'الشركة / المصنع', ceramics: 'الشركة / المعرض', showroom: 'الشركة / المعرض' } },
  },
  // Cash-flow forecast: which cash sources exist depends on the activity.
  '/finance/cash-forecast': {
    'export': {},
    'print': {},
    'installments-source': { hiddenPath: '/finance/installments' },
    'quotation-pipeline': { hiddenPath: '/quotations' },
    'title': { labels: { ceramics: 'توقع سيولة المعرض (أقساط وتحصيلات وعروض أسعار)', showroom: 'توقع سيولة المعرض (أقساط وتحصيلات وعروض أسعار)', manufacturing: 'توقع سيولة المصنع (توريد الخامات والتحصيلات)', custom: 'توقع السيولة والالتزامات' } },
    'inflow-note': { labels: { ceramics: 'تحصيل عملاء + أقساط + شيكات واردة', showroom: 'تحصيل عملاء + أقساط + شيكات واردة', manufacturing: 'تحصيل عملاء + شيكات واردة' } },
    'outflow-note': { labels: { manufacturing: 'سداد موردي الخامات + شيكات صادرة', ceramics: 'سداد الموردين والمصانع + شيكات صادرة', showroom: 'سداد الموردين + شيكات صادرة' } },
  },
  // My tasks: project-task chip/query only where projects exist; approval-type
  // wording follows the sector.
  '/dashboard/my-tasks': {
    'project-tasks': { hiddenPath: '/projects' },
    'description': { labels: { restaurant: 'كل ما ينتظر إجراءك: اعتمادات الطلبات والمشتريات، وتنبيهات غير مقروءة تتطلب متابعة.', manufacturing: 'كل ما ينتظر إجراءك: اعتمادات الإنتاج والتوريد والمخزون، وتنبيهات التشغيل غير المقروءة.' } },
    'approval-DISCOUNT': { labels: { restaurant: 'خصم على الطلب' } },
    'approval-INVOICE_VOID': { labels: { restaurant: 'إلغاء طلب / فاتورة' } },
    'approval-SALES_RETURN': { labels: { restaurant: 'مرتجع طلب' } },
    'approval-PURCHASE_ORDER': { labels: { manufacturing: 'أمر توريد خامات', restaurant: 'أمر توريد مواد' } },
    'approval-STOCK_ADJUSTMENT': { labels: { manufacturing: 'تسوية مخزون الخامات', restaurant: 'تسوية مخزن المطعم' } },
    'approval-PURCHASE_RETURN': { labels: { manufacturing: 'مرتجع خامات' } },
  },
  // Group holding dashboard: factory / production / project widgets only for
  // activities that actually run them.
  '/dashboard/group-holding': {
    'factories': { hiddenFor: ['retail'], hiddenPath: '/factories' },
    'projects': { hiddenPath: '/projects' },
    'production': { hiddenPath: '/manufacturing' },
    'intercompany': { hiddenPath: '/inventory/intercompany' },
    'consolidation': { hiddenPath: '/finance/consolidation' },
    'company-label': { labels: { restaurant: 'المطعم / الفرع', manufacturing: 'الشركة / المصنع' } },
    'inventory-label': { labels: { manufacturing: 'قيمة المخزون والخامات', restaurant: 'قيمة مخزون المطعم' } },
  },
  '/admin': {
    // Overview KPI cards: hidden/renamed to match the activity's vocabulary.
    'count-products': { labels: { restaurant: 'أصناف المنيو', manufacturing: 'المنتجات والخامات', custom: 'الأصناف والخدمات', ceramics: 'أصناف السيراميك', showroom: 'أصناف المعرض' } },
    'count-customers': { hiddenPath: '/customers', labels: { restaurant: 'الضيوف', custom: 'العملاء والجهات' } },
    'count-invoices': { hiddenPath: '/sales', labels: { restaurant: 'فواتير المطعم', ceramics: 'فواتير المعرض', showroom: 'فواتير المبيعات' } },
    'count-purchases': { labels: { restaurant: 'فواتير التوريد', manufacturing: 'فواتير الخامات' } },
    'shortcut-add-user': { labels: { restaurant: 'إضافة موظف / كاشير', manufacturing: 'إضافة مشغّل / مشرف' } },
  },
  '/notifications': {},
};

/** Element rules applying to a path: exact match, else nearest ancestor. */
function resolveElementRules(
  pathname: string,
  businessType: string,
): { path: string; rules: ActivityPageElementRules } | undefined {
  void businessType;
  if (PAGE_ELEMENT_RULES[pathname]) {
    return { path: pathname, rules: PAGE_ELEMENT_RULES[pathname] };
  }
  const segments = pathname.split('/').filter(Boolean);
  for (let end = segments.length - 1; end > 0; end -= 1) {
    const candidate = `/${segments.slice(0, end).join('/')}`;
    if (PAGE_ELEMENT_RULES[candidate]) {
      return { path: candidate, rules: PAGE_ELEMENT_RULES[candidate] };
    }
  }
  return undefined;
}

function ruleHidesFor(rule: ActivityElementRule, businessType: string): boolean {
  const familyId = getBusinessProfile(businessType)?.familyId;
  const matches = (id: string) => id === businessType || (familyId ? id === familyId : false);
  if (rule.onlyFor?.length) {
    if (!rule.onlyFor.some(matches)) return true;
  }
  if (rule.hiddenFor?.length && rule.hiddenFor.some(matches)) {
    return true;
  }
  if (rule.hiddenPath && isActivityPathHidden(rule.hiddenPath, businessType)) return true;
  if (rule.hiddenPaths?.some((path) => isActivityPathHidden(path, businessType))) return true;
  return false;
}

function ruleLabelFor(rule: ActivityElementRule, businessType: string): string | undefined {
  if (!rule.labels) return undefined;
  const familyId = getBusinessProfile(businessType)?.familyId;
  return rule.labels[businessType] ?? (familyId ? rule.labels[familyId] : undefined);
}

/** Resolved visibility + label for one element on the given path. */
export interface ActivityElementState {
  visible: boolean;
  label?: string;
}

export function resolveActivityElement(
  pathname: string,
  elementId: string,
  businessType: string = getEffectiveBusinessType(),
): ActivityElementState {
  const resolved = resolveElementRules(pathname, businessType);
  const rule = resolved?.rules[elementId];
  if (!rule) return { visible: true };
  return {
    visible: !ruleHidesFor(rule, businessType),
    label: ruleLabelFor(rule, businessType),
  };
}

/** True when `elementId` is hidden for the activity on `pathname`. */
export function isActivityElementHidden(
  pathname: string,
  elementId: string,
  businessType: string = getEffectiveBusinessType(),
): boolean {
  return !resolveActivityElement(pathname, elementId, businessType).visible;
}

/** Label override for `elementId`, or undefined to keep the default text. */
export function getActivityElementLabel(
  pathname: string,
  elementId: string,
  businessType: string = getEffectiveBusinessType(),
): string | undefined {
  return resolveActivityElement(pathname, elementId, businessType).label;
}

/** All element states declared for `pathname` (empty object when none). */
export function resolveActivityElements(
  pathname: string,
  businessType: string = getEffectiveBusinessType(),
): Record<string, ActivityElementState> {
  const resolved = resolveElementRules(pathname, businessType);
  if (!resolved) return {};
  const out: Record<string, ActivityElementState> = {};
  for (const elementId of Object.keys(resolved.rules)) {
    out[elementId] = resolveActivityElement(pathname, elementId, businessType);
  }
  return out;
}

export interface ActivitySubTabLike {
  id: string;
  label: string;
}

/**
 * Activity-aware filter/labeler for in-page tab strips whose tabs are not
 * routes (e.g. HR section tabs). A tab is hidden when the `tab-<id>` element
 * is hidden on `pathname`; `tab-<id>` `labels` rename the tab.
 */
export function resolveActivitySubTabs<T extends ActivitySubTabLike>(
  tabs: T[],
  pathname: string,
  businessType: string = getEffectiveBusinessType(),
): T[] {
  return tabs
    .filter((tab) => !isActivityElementHidden(pathname, `tab-${tab.id}`, businessType))
    .map((tab) => {
      const label = getActivityElementLabel(pathname, `tab-${tab.id}`, businessType);
      return label ? { ...tab, label } : tab;
    });
}

export interface ActivityTabLike {
  id: string;
  label: string;
  path: string;
}

/**
 * Generic activity-aware tab filter/labeler for any tab strip (hub pages,
 * in-page tabs, workspace sections). A tab is hidden when its destination
 * path is activity-hidden OR when the destination page declares its `tab`
 * element hidden. The `tab` element's `labels` map renames the tab.
 */
export function resolveActivityTabs<T extends ActivityTabLike>(
  tabs: T[],
  businessType: string = getEffectiveBusinessType(),
): T[] {
  return tabs
    .filter((tab) => !isActivityPathHidden(tab.path, businessType))
    .filter((tab) => !isActivityElementHidden(tab.path, 'tab', businessType))
    .map((tab) => {
      const label = getActivityElementLabel(tab.path, 'tab', businessType);
      return label && label !== tab.label ? { ...tab, label } : tab;
    });
}

export default PAGE_ELEMENT_RULES;
