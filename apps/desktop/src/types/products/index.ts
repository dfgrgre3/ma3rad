/** Stable values configured by administrators; existing grade keys remain valid. */
export type CeramicGrade = string;

/** Items-Master classification (independent of the CERAMIC/GENERAL business model). */
export type ItemClass =
  | 'RAW'
  | 'PACKAGING'
  | 'SEMI_FINISHED'
  | 'FINISHED'
  | 'SPARE_PARTS'
  | 'OPERATING_SUPPLIES'
  | 'SERVICES';

/** Per-product inventory valuation method. */
export type InventoryValuationMethod = 'WEIGHTED_AVG' | 'FIFO' | 'LIFO' | 'LAST_COST';

/** An alternative unit of measure and its conversion factor to the base unit. */
export interface ProductAltUnit {
  unit: string;
  factor: number;
}

export type UnitType =
  | 'M2'
  | 'LINEAR_METER'
  | 'METER'
  | 'BOX'
  | 'PIECE'
  | 'PACK'
  | 'KG'
  | 'TON'
  | 'LITER'
  | 'SET'
  | 'SERVICE'
  | 'CUSTOM';

export interface Product {
  productType?: 'CERAMIC' | 'GENERAL';
  customUnit?: string;
  id: string;
  sku: string;
  barcode: string;
  name: string;
  categoryId: string;
  categoryName?: string;
  brandId: string;
  brandName?: string;
  grade: CeramicGrade; // فرز أول، فرز ثاني، فرز ثالث، تجاري
  size: string; // مثال: 60x60, 120x60, 20x120
  thickness?: number; // بالملليمتر
  color?: string;
  tone?: string;
  finish?: string; // لامع، مطفي، باركيه، رخامي
  surfaceLocation?: 'FLOOR' | 'WALL' | 'OUTDOOR' | 'GENERAL'; // أرضيات، حوائط
  
  // قواعد التحويل والوحدات
  baseUnit: UnitType; // M2, PIECE, etc.
  sellUnit: UnitType; // الوحدة الأكثر استخداماً في البيع
  piecesPerBox: number; // عدد القطع في الكرتونة (مثال: 4)
  metersPerBox: number; // مساحة الكرتونة بالمتر المربع (مثال: 1.44)
  weightPerBox?: number; // وزن الكرتونة بالكيلو
  
  // التسعير (مخزن بالسنت أو العملة المباشرة)
  costPrice: number; // تكلفة الشراء للمتر أو للقطعة
  sellingPriceM2: number; // سعر بيع المتر قطاعي
  sellingPriceBox: number; // سعر بيع الكرتونة قطاعي
  wholesalePriceM2: number; // سعر بيع المتر جملة
  minSellingPriceM2: number; // الحد الأدنى المسموح به لسعر المتر
  
  // مستويات المخزون
  minStockLevel: number; // حد الطلب بالمتر
  maxStockLevel?: number;
  
  /** عند التفعيل يجب تسجيل رقم تسلسلي/IMEI لكل وحدة مباعة من هذا المنتج. */
  trackSerials?: boolean;

  // ── Items Master (الصفحة 2) ──────────────────────────────────────────────
  /** English name of the item. */
  nameEn?: string;
  /** Manufacturing/inventory classification. */
  itemClass?: ItemClass;
  /** QR code value (encoded payload, printable). */
  qrCode?: string;
  /** Reorder point — exposed from the existing products.reorder_point column. */
  reorderPoint?: number;
  /** Supplier lead time in days — exposed from products.lead_time_days. */
  leadTimeDays?: number;
  /** Per-product inventory valuation method. */
  valuationMethod?: InventoryValuationMethod;
  /** Whether the item requires a Lot/batch number on receipt/issue. */
  trackLot?: boolean;
  /** Product-level expiry date and storage duration. */
  expiryDate?: string | null;
  storageDurationDays?: number | null;
  /** Whether the item has a shelf life (expiry lots tracked, expired stock blocked at POS). */
  trackExpiry?: boolean;
  /** Warehouse proposed by default on receipts/issues for this item. */
  defaultWarehouseId?: string | null;
  /** JSON-encoded id lists of approved suppliers / suitable storage locations. */
  approvedSupplierIds?: string[];
  storageLocationIds?: string[];
  /** Alternative units with conversion factors to the base unit. */
  altUnits?: ProductAltUnit[];

  imagePath?: string;
  notes?: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;

  // Aggregated stock columns returned by list queries
  totalStockM2?: number;
  totalStockBoxes?: number;
  totalStockPieces?: number;
}

/** رقم تسلسلي / IMEI مسجّل لوحدة منتج واحدة */
export interface ProductSerial {
  id: string;
  productId: string;
  productName?: string;
  serialNumber: string;
  status: 'IN_STOCK' | 'SOLD' | 'DAMAGED' | 'RETURNED';
  warehouseId?: string | null;
  warehouseName?: string | null;
  branchId?: string | null;
  purchaseInvoiceId?: string | null;
  saleInvoiceId?: string | null;
  saleInvoiceNumber?: string | null;
  saleInvoiceItemId?: string | null;
  returnInvoiceId?: string | null;
  receivedAt?: string | null;
  soldAt?: string | null;
  returnedAt?: string | null;
  notes?: string | null;
  createdBy?: string | null;
  createdAt: string;
  updatedAt: string;
}

/** دفعة / تشغيلة سيراميك مع نغمة لون وعيار محددَين */
export interface ProductBatch {
  id: string;
  productId: string;
  warehouseId: string;
  warehouseName?: string;
  batchNumber: string;
  toneShade: string;     // نغمة اللون مثل A12 أو Shade-3
  caliber: string;       // العيار / المعايرة مثل 0 أو 1
  grade: string;         // الفرز / الدرجة مثل GRADE_1 أو GRADE_2
  productionDate?: string;
  receivedDate?: string;
  supplierId?: string;
  supplierName?: string;
  costPrice: number;
  quantityM2: number;          // الكمية المستلمة الأصلية
  quantityRemainingM2: number; // الرصيد المتبقي بعد البيع
  notes?: string;
  createdBy?: string;
  createdAt: string;
}

/** تعارض خلط نغمات في فاتورة بيع واحدة */
export interface ToneMixingConflict {
  productId: string;
  productName: string;
  batches: Array<{
    batchNumber: string;
    toneShade: string;
    caliber: string;
    grade: string;
    requiredM2: number;
  }>;
}
