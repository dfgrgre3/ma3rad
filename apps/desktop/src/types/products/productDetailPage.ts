import { WarehouseStock, ItemClass, InventoryValuationMethod } from '..';

export interface StockSummary {
  totalM2: number;
  totalBoxes: number;
  totalPieces: number;
  rows: WarehouseStock[];
}

export interface SalesRow {
  date: string;
  customer: string;
  qty: number;
  price: number;
}

export interface PurchaseRow {
  date: string;
  supplier: string;
  qty: number;
  cost: number;
}

export interface ActivityRow {
  id: string;
  action: string;
  user: string;
  at: string;
  oldDetails: string | null;
  details: string;
}

export interface ProductEditForm {
  name: string;
  size: string;
  color: string;
  finish: string;
  thickness: string;
  costPrice: string;
  sellingPriceM2: string;
  sellingPriceBox: string;
  wholesalePriceM2: string;
  minSellingPriceM2: string;
  minStockLevel: string;
  maxStockLevel: string;
  piecesPerBox: string;
  metersPerBox: string;
  isActive: boolean;
  trackSerials: boolean;
  // Items Master
  nameEn: string;
  itemClass: ItemClass | '';
  reorderPoint: string;
  leadTimeDays: string;
  valuationMethod: InventoryValuationMethod;
  trackLot: boolean;
  expiryDate: string;
  storageDurationDays: string;
}
