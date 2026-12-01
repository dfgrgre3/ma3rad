import type { UnitType, CeramicGrade } from '../products';
import type { PaymentType, PaymentStatus } from '../sales';

export interface PurchaseInvoice {
  id: string;
  invoiceNumber: string;
  supplierInvoiceNumber?: string;
  date: string;
  supplierId: string;
  supplierName?: string;
  warehouseId: string;
  branchId?: string;
  warehouseName?: string;
  purchaseOrderId?: string | null;
  
  subtotal: number;
  discountAmount: number;
  taxAmount: number;
  shippingCost: number;
  totalAmount: number;
  
  paidAmount: number;
  remainingAmount: number;
  paymentType: PaymentType;
  paymentStatus: PaymentStatus;
  
  notes?: string;
  createdBy: string;
  createdByName?: string;
  createdAt: string;
  items?: PurchaseInvoiceItem[];
}

export interface PurchaseInvoiceItem {
  id: string;
  purchaseId: string;
  productId: string;
  productName: string;
  productType?: 'CERAMIC' | 'GENERAL';
  baseUnit?: UnitType;
  customUnit?: string;
  grade: CeramicGrade;
  
  quantityM2: number;
  quantity?: number;
  uom?: string;
  boxesCount: number;
  unitCost: number;
  totalCost: number;
  
  metersPerBox: number;
  piecesPerBox: number;
}
