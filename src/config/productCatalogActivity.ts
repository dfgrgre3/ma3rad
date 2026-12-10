import type { ItemClass } from '../types';

export type CatalogProductType = 'CERAMIC' | 'GENERAL';

export interface ProductCatalogActivityConfig {
  productTypeOptions: { value: CatalogProductType; label: string }[];
  defaultProductType: CatalogProductType;
  showProductTypeSelector: boolean;
  itemClasses: ItemClass[];
  itemClassLabel: string;
  showItemClassInBasic: boolean;
  showItemClassColumn: boolean;
  showItemClassFilter: boolean;
  requireItemClass: boolean;
  form: ProductFormActivityConfig;
  list: ProductListActivityConfig;
}

/** يحدد شكل صفحة قائمة الأصناف لكل نشاط. */
export interface ProductListActivityConfig {
  defaultViewMode: 'table' | 'cards';
  showBrandFilter: boolean;
  showBrandInRows: boolean;
  /** اللون والتشطيب تحت اسم الصنف. */
  showAppearance: boolean;
  showExpiryColumn: boolean;
  showStockValueStat: boolean;
  showCategoryBrandStat: boolean;
}

/** يحدد شكل نموذج «إضافة صنف جديد» لكل نشاط: الحقول والأقسام والنصوص. */
export interface ProductFormActivityConfig {
  /** تبويبات تُخفى من النموذج لهذا النشاط. */
  hiddenTabs: ('basic' | 'units' | 'pricing' | 'stock' | 'itemsMaster' | 'extras')[];
  subtitle: string;
  categoryLabel: string;
  notesPlaceholder: string;
  showBrand: boolean;
  brandLabel: string;
  /** عند الإخفاء يبقى الباركود يُولَّد تلقائياً ولا يظهر حقله. */
  showBarcode: boolean;
  showWholesalePrice: boolean;
  showMinSellingPrice: boolean;
  showStockLimits: boolean;
  showVariants: boolean;
  showLotTracking: boolean;
  showSerialTracking: boolean;
  showExpiryTracking: boolean;
  showSuppliers: boolean;
  showAltUnits: boolean;
  showValuation: boolean;
  showLeadTime: boolean;
  showQr: boolean;
  defaultTrackLot: boolean;
  defaultTrackExpiry: boolean;
  defaultTrackSerials: boolean;
  /** عنوان قسم التتبع في تبويب بيانات الصنف المتكاملة. */
  trackingTitle: string;
  pricingTitle: string;
  costLabel: string;
  sellingLabel: string;
}

const ALL_ITEM_CLASSES: ItemClass[] = [
  'RAW',
  'PACKAGING',
  'SEMI_FINISHED',
  'FINISHED',
  'SPARE_PARTS',
  'OPERATING_SUPPLIES',
  'SERVICES',
];

const GENERAL_PRODUCT: ProductCatalogActivityConfig['productTypeOptions'][number] = {
  value: 'GENERAL',
  label: 'صنف عام',
};

const CERAMIC_PRODUCT: ProductCatalogActivityConfig['productTypeOptions'][number] = {
  value: 'CERAMIC',
  label: 'سيراميك / بورسلين',
};

const DEFAULT_LIST: ProductListActivityConfig = {
  defaultViewMode: 'table',
  showBrandFilter: true,
  showBrandInRows: true,
  showAppearance: true,
  showExpiryColumn: false,
  showStockValueStat: true,
  showCategoryBrandStat: true,
};

const ACTIVITY_LISTS: Record<string, Partial<ProductListActivityConfig>> = {
  ceramics: {},
  showroom: { showAppearance: false },
  manufacturing: { showBrandFilter: false, showBrandInRows: false, showAppearance: false, showExpiryColumn: true },
  restaurant: {
    defaultViewMode: 'cards', showBrandFilter: false, showBrandInRows: false, showAppearance: false,
    showExpiryColumn: true, showCategoryBrandStat: true,
  },
  custom: { showAppearance: false },
};

const DEFAULT_FORM: ProductFormActivityConfig = {
  hiddenTabs: [],
  subtitle: 'أكمل بيانات الصنف والوحدات والتسعير والمخزون',
  categoryLabel: 'نوع المنتج (التصنيف)',
  notesPlaceholder: 'ملاحظات إضافية عن الصنف',
  showBrand: true,
  brandLabel: 'الماركة / المصنع',
  showBarcode: true,
  showWholesalePrice: true,
  showMinSellingPrice: true,
  showStockLimits: true,
  showVariants: true,
  showLotTracking: true,
  showSerialTracking: true,
  showExpiryTracking: true,
  showSuppliers: true,
  showAltUnits: true,
  showValuation: true,
  showLeadTime: true,
  showQr: true,
  defaultTrackLot: false,
  defaultTrackExpiry: false,
  defaultTrackSerials: false,
  trackingTitle: 'التتبع والصلاحية',
  pricingTitle: 'التسعير',
  costLabel: 'سعر الشراء / التكلفة',
  sellingLabel: 'سعر البيع',
};

const ACTIVITY_FORMS: Record<string, Partial<ProductFormActivityConfig>> = {
  ceramics: {
    subtitle: 'أكمل بيانات البلاط: النوع والمقاس والكرتونة والمترات والتسعير والمخزون',
    categoryLabel: 'نوع البلاط (التصنيف)',
    brandLabel: 'الماركة / المصنع',
    notesPlaceholder: 'ملاحظات عن التشطيب أو التون أو الشحنة',
    showSerialTracking: false,
    showExpiryTracking: false,
    showLeadTime: true,
    trackingTitle: 'التتبع (التشغيلة / التون)',
    defaultTrackLot: true,
    costLabel: 'سعر الشراء / التكلفة',
    sellingLabel: 'سعر البيع للمتر',
  },
  showroom: {
    subtitle: 'أكمل بيانات الصنف المعروض: الاسم والماركة والسعر والمخزون',
    categoryLabel: 'القسم / التصنيف',
    notesPlaceholder: 'وصف مختصر أو ملاحظات للعرض',
    showVariants: true,
    showExpiryTracking: false,
    showLotTracking: false,
    defaultTrackSerials: false,
    trackingTitle: 'التتبع والضمان',
    sellingLabel: 'سعر البيع',
  },
  manufacturing: {
    subtitle: 'أكمل بيانات الخامة أو المنتج: التصنيف والوحدات والتكلفة وحدود المخزون',
    categoryLabel: 'مجموعة الخامة / المنتج',
    showBrand: false,
    showVariants: false,
    showWholesalePrice: false,
    showMinSellingPrice: false,
    showSerialTracking: false,
    notesPlaceholder: 'المواصفات الفنية أو شروط الاستلام',
    trackingTitle: 'التتبع والتشغيلات',
    defaultTrackLot: true,
    pricingTitle: 'التكلفة والتسعير',
    costLabel: 'تكلفة الوحدة',
    sellingLabel: 'سعر البيع (للمنتج التام)',
  },
  restaurant: {
    hiddenTabs: ['extras'],
    subtitle: 'أكمل بيانات المادة أو الصنف: النوع والوحدة والتكلفة والصلاحية',
    categoryLabel: 'القسم (مشروبات / وجبات / خامات)',
    showBrand: false,
    showBarcode: false,
    showVariants: false,
    showWholesalePrice: false,
    showMinSellingPrice: false,
    showSerialTracking: false,
    showQr: false,
    showValuation: false,
    notesPlaceholder: 'مكونات، حساسية، أو طريقة التخزين',
    trackingTitle: 'الصلاحية والتخزين',
    defaultTrackExpiry: true,
    defaultTrackLot: true,
    pricingTitle: 'التكلفة وسعر القائمة',
    costLabel: 'تكلفة الوحدة',
    sellingLabel: 'سعر البيع في القائمة',
  },
  custom: {
    showVariants: false,
  },
};

const DEFAULT_CONFIG: ProductCatalogActivityConfig = {
  productTypeOptions: [GENERAL_PRODUCT],
  defaultProductType: 'GENERAL',
  showProductTypeSelector: false,
  itemClasses: ALL_ITEM_CLASSES,
  itemClassLabel: 'تصنيف المخزون',
  showItemClassInBasic: false,
  showItemClassColumn: false,
  showItemClassFilter: false,
  requireItemClass: false,
  form: DEFAULT_FORM,
  list: DEFAULT_LIST,
};

const ACTIVITY_CONFIGS: Record<string, Partial<ProductCatalogActivityConfig>> = {
  ceramics: {
    productTypeOptions: [CERAMIC_PRODUCT, GENERAL_PRODUCT],
    defaultProductType: 'CERAMIC',
    showProductTypeSelector: true,
    itemClassLabel: 'تصنيف الصنف',
  },
  showroom: {
    itemClassLabel: 'تصنيف الصنف',
  },
  manufacturing: {
    itemClassLabel: 'تصنيف الإنتاج',
    showItemClassInBasic: true,
    showItemClassColumn: true,
    showItemClassFilter: true,
    requireItemClass: true,
  },
  restaurant: {
    itemClasses: ['RAW', 'PACKAGING', 'SEMI_FINISHED', 'FINISHED'],
    itemClassLabel: 'نوع الصنف / المادة',
    showItemClassInBasic: true,
    showItemClassColumn: true,
    showItemClassFilter: true,
    requireItemClass: true,
  },
  custom: {
    productTypeOptions: [GENERAL_PRODUCT, CERAMIC_PRODUCT],
    showProductTypeSelector: true,
    showItemClassInBasic: true,
    showItemClassColumn: true,
    showItemClassFilter: true,
  },
};

export function resolveProductCatalogActivity(businessType: string): ProductCatalogActivityConfig {
  const key = ACTIVITY_CONFIGS[businessType] ? businessType : 'custom';
  return {
    ...DEFAULT_CONFIG,
    ...ACTIVITY_CONFIGS[key],
    form: { ...DEFAULT_FORM, ...(ACTIVITY_FORMS[key] || {}) },
    list: { ...DEFAULT_LIST, ...(ACTIVITY_LISTS[key] || {}) },
  };
}
