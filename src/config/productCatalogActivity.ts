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
  return {
    ...DEFAULT_CONFIG,
    ...(ACTIVITY_CONFIGS[businessType] || ACTIVITY_CONFIGS.custom),
  };
}
