import type { PaymentType } from '..';

export interface CreateSaleDTO {
  /**
   * LAN offline replay only: the number already printed on the customer's
   * receipt while the Host was unreachable (e.g. INV-D2-2026-000151). The Host
   * keeps it instead of issuing a new one, after validating device ownership.
   */
  offlineNumber?: string;
  customerId: string;
  warehouseId: string;
  shiftId?: string;
  orderId?: string;
  quotationId?: string;
  /** Employee recorded as the sales representative for commissions/reporting. */
  salesRepId?: string;
  projectId?: string;
  items: {
    productId: string;
    orderItemId?: string;
    quotationItemId?: string;
    /** Source special-stock record for approved discounted sale inventory. */
    specialStockId?: string;
    /** Unit the cashier entered the line in; kept for display/reporting. */
    soldBy: string;
    /** Legacy base-unit quantity. Ignored for math when `uom` + `quantity` are given. */
    quantityM2: number;
    /** Explicit selling unit (e.g. BOX or TON). When present, `quantity` is in it. */
    uom?: string;
    /** Quantity expressed in `uom`. When present, `unitPrice` is per `uom`. */
    quantity?: number;
    boxesCount: number;
    piecesCount?: number;
    unitPrice: number;
    /** Indicates the price was selected by the POS pricing resolver. The service still revalidates it. */
    pricingSource?: 'POS' | 'ORDER' | 'QUOTATION';
    unitCost?: number;
    discountAmount?: number;
    /** Serial/IMEI numbers assigned to this line — required when the product tracks serials. */
    serialNumbers?: string[];
    /** Skip catalog price validation — used by trusted internal flows (e.g. restaurant orders
     *  whose price was already agreed when the order was created). */
    skipPriceValidation?: boolean;
  }[];
  discountPercentage?: number;
  discountAmount?: number;
  taxPercentage?: number;
  taxAmount?: number;
  /** Fees (service/delivery/packaging) that also carry the tax rate; added to the taxable base. Restaurant billing only. */
  taxableFees?: number;
  shippingCost?: number;
  extraFees?: number;
  paidAmount: number;
  paymentType: PaymentType;
  /** Optional split-payment breakdown. When provided, sum(amount) should equal paidAmount. */
  payments?: { method: PaymentType; amount: number; reference?: string; bankAccountId?: string }[];
  bankAccountId?: string;
  notes?: string;
  performedBy?: string;
  loyaltyRedemption?: { points: number; discountAmount: number };
  promotionUsage?: { promotionId: string; couponCode?: string; discountAmount: number };
  /** Approved DISCOUNT request id authorising a manual discount above the policy threshold. */
  discountApprovalId?: string;
}

export interface InvoiceFilters {
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  paymentStatus?: 'ALL' | 'PAID' | 'PARTIAL' | 'UNPAID';
  invoiceStatus?: 'ALL' | 'COMPLETED' | 'VOID' | 'HOLD' | 'DRAFT';
  customerId?: string;
  warehouseId?: string;
}

export interface InvoiceStats {
  count: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  returnedAmount: number;
  totalCost: number;
  grossProfit: number;
}
