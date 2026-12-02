import type { CeramicGrade, InventoryValuationMethod, ItemClass, ProductAltUnit, UnitType } from '../../types';

export interface FormState {
  productType: 'CERAMIC' | 'GENERAL';
  name: string;
  sku: string;
  barcode: string;
  categoryId: string;
  brandId: string;
  grade: CeramicGrade;
  size: string;
  thickness: number;
  color: string;
  tone: string;
  finish: string;
  surfaceLocation: 'FLOOR' | 'WALL' | 'OUTDOOR' | 'GENERAL';
  baseUnit: UnitType;
  sellUnit: UnitType;
  customUnit: string;
  piecesPerBox: number;
  metersPerBox: number;
  weightPerBox: number;
  costPrice: number;
  sellingPriceM2: number;
  sellingPriceBox: number;
  wholesalePriceM2: number;
  minSellingPriceM2: number;
  minStockLevel: number;
  maxStockLevel: number;
  notes: string;

  // ── Items Master (الصفحة 2) ──────────────────────────────────────────────
  nameEn: string;
  itemClass: ItemClass | '';
  qrCode: string;
  reorderPoint: number;
  leadTimeDays: number;
  valuationMethod: InventoryValuationMethod;
  trackLot: boolean;
  /** Requires serial/IMEI number per unit (already persisted on products). */
  trackSerials: boolean;
  expiryDate: string;
  storageDurationDays: number;
  /** Item has a shelf life (expiry lots tracked). */
  trackExpiry: boolean;
  /** Default warehouse id, "" when none. */
  defaultWarehouseId: string;
  /** ids as strings; converted to arrays when building the service payload. */
  approvedSupplierIds: string[];
  storageLocationIds: string[];
  altUnits: ProductAltUnit[];
}

export interface ProductEntryFormState extends Omit<FormState, 'productType' | 'grade' | 'surfaceLocation' | 'baseUnit' | 'sellUnit'> {
  productType: FormState['productType'] | '';
  grade: CeramicGrade | '';
  surfaceLocation: FormState['surfaceLocation'] | '';
  baseUnit: UnitType | '';
  sellUnit: UnitType | '';
}

export interface OpeningStockRow {
  warehouseId: string;
  boxes: number;
  pieces: number;
  meters: number;
}

export interface VariantDraft {
  id?: string;
  variantName: string;
  sku: string;
  barcode: string;
  color: string;
  size: string;
  grade: string;
  costPrice: number;
  sellingPriceM2: number;
}

export type TabId = 'basic' | 'units' | 'pricing' | 'stock' | 'itemsMaster' | 'extras';

export interface FormDefaults {
  /** Default stocking/selling unit, usually the first unit of the business profile. */
  baseUnit?: UnitType;
}
