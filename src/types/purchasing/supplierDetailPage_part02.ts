import { PaymentType } from '..';

export interface PurchasePriceHistoryRow {
  date: string;
  invoiceNumber: string;
  productId: string | number;
  productName: string;
  quantityM2: number;
  unitCost: number;
  effectiveUnitCost: number;
  matchingStatus: string;
}

export interface SupplierStatementTransaction {
  id: string | number;
  date: string;
  type: string;
  docNumber: string;
  description: string;
  debit: number;
  credit: number;
  balanceAfter: number;
}

export interface SupplierStatement {
  openingBalance: number;
  closingBalance: number;
  transactions: SupplierStatementTransaction[];
}

export interface EditSupplierFormData {
  name: string;
  companyName: string;
  phone: string;
  email: string;
  taxNumber: string;
  commercialRecord: string;
  address: string;
  contactPerson: string;
  website: string;
  bankName: string;
  bankAccount: string;
  iban: string;
  leadTimeDays: number;
  ratingQuality: number;
  ratingDelivery: number;
  evaluationNotes: string;
  paymentTermsDays: number;
  notes: string;
}

export interface RecordPaymentFormData {
  amount: number;
  paymentType: PaymentType;
  notes: string;
}

export type SupplierDocumentType =
  | 'COMMERCIAL_REGISTER'
  | 'TAX_CARD'
  | 'QUALITY_CERTIFICATE'
  | 'ISO'
  | 'CONTRACT'
  | 'OTHER';

export interface SupplierDocumentRow {
  id: string;
  supplier_id: string;
  file_path: string;
  file_name: string;
  document_type: SupplierDocumentType;
  notes?: string | null;
  uploaded_by?: string | null;
  created_at?: string;
}

export interface SupplierItemRow {
  id: string;
  supplier_id: string;
  product_id: string | null;
  item_name: string;
  unit?: string | null;
  supply_price: number;
  lead_time_days?: number | null;
  notes?: string | null;
  is_active?: number;
  created_at?: string;
  updated_at?: string;
}

export interface SupplierRatingEntry {
  id: string;
  date: string;
  qualityRating: number;
  deliveryRating: number;
  notes: string;
  recordedBy?: string;
}
