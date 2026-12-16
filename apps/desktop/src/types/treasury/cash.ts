import type { PaymentType } from '../sales';

export interface CashRegister {
  id: string;
  name: string;
  branchId?: string;
  branchName?: string;
  currentBalance: number;
  isDefault: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CashShift {
  id: string;
  shiftNumber: string;
  branchId?: string;
  registerId: string;
  registerName?: string;
  userId: string;
  userName: string;
  operationShiftId?: string | null;
  openedAt: string;
  closedAt?: string;
  openingBalance: number;
  
  totalSalesCash: number;
  totalSalesCard: number;
  totalSalesTransfer: number;
  totalCustomerPayments: number;
  totalSupplierPayments: number;
  totalExpenses: number;
  totalRefunds: number;
  totalPartnerInflows?: number;
  totalPartnerOutflows?: number;
  cashInTotal?: number;
  cashOutTotal?: number;
  denominationCounts?: string | null;
  
  expectedEndingCash: number;
  actualEndingCash?: number;
  cashDifference?: number; // عجز أو زيادة
  
  status: 'OPEN' | 'CLOSED';
  closingNotes?: string;
  managerName?: string | null;
  autoClosed?: boolean | number;
  differenceReason?: string | null;
  approvalId?: string | null;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  description?: string;
  account_code?: string | null;
  is_restaurant?: number;
  requires_receipt?: number;
}

export interface Expense {
  id: string;
  category: string;
  categoryId?: string;
  amount: number;
  registerId: string;
  branchId?: string;
  shiftId?: string;
  paymentType: PaymentType;
  date: string;
  recipient?: string;
  description: string;
  performedBy: string;
  performedByName?: string;
  createdAt: string;
  expenseNumber?: string | null;
  branchName?: string | null;
  attachment?: string | null;
  attachmentName?: string | null;
  accountCode?: string | null;
  costCenterId?: string | null;
  approvalId?: string | null;
}

export interface CustomerPayment {
  id: string;
  receiptNumber: string;
  customerId: string;
  invoiceId?: string | null;
  branchId?: string;
  customerName?: string;
  amount: number;
  paymentType: PaymentType;
  date: string;
  registerId?: string;
  shiftId?: string;
  notes?: string;
  performedBy: string;
  createdAt: string;
}

export interface SupplierPayment {
  id: string;
  receiptNumber: string;
  supplierId: string;
  branchId?: string;
  supplierName?: string;
  amount: number;
  paymentType: PaymentType;
  date: string;
  registerId?: string;
  notes?: string;
  performedBy: string;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  action: string;
  module: string;
  recordId?: string;
  oldValues?: string;
  newValues?: string;
  ipAddress?: string;
  createdAt: string;
}

export type InvoiceSectionId = 'promotions' | 'delivery' | 'operationalFields' | 'paymentSplits' | 'notes';
export type InvoiceTableColumnId =
  | 'number'
  | 'product'
  | 'unit'
  | 'quantity'
  | 'boxes'
  | 'pieces'
  | 'unitPrice'
  | 'lineDiscount'
  | 'total';

export interface SystemSettings {
  showroomName: string;
  tagline?: string;
  phone: string;
  phone2?: string;
  address: string;
  taxNumber?: string;
  commercialRecord?: string;
  currency: string;
  currencySymbol: string;
  /** لغة الواجهة المفضلة — 'ar' الافتراضية؛ 'en' محفوظة لتهيئة الترجمة المستقبلية. */
  language?: 'ar' | 'en';
  /** منطقة زمنية العرض والتقارير (IANA مثل Africa/Cairo). */
  timezone?: string;
  /** تنسيق التاريخ المعروض: ISO=YYYY-MM-DD، DMY=DD/MM/YYYY، MDY=MM/DD/YYYY. */
  dateFormat?: 'ISO' | 'DMY' | 'MDY';
  defaultTaxPercentage: number;
  isTaxInclusive: boolean;
  enableNegativeStock: boolean;
  costingMethod: 'AVERAGE_COST' | 'FIFO';
  thermalPrinterName?: string;
  /** Printer firmware codepage selected via ESC t n — 54 = Windows-1256 (Arabic) on most ESC/POS devices. */
  thermalCodepage?: number;
  /**
   * How Arabic reaches a thermal printer:
   * - 'printer' (default): raw ESC/POS CP1256 bytes, silent. Correct only when the
   *   printer firmware itself shapes/joins Arabic (most branded devices do).
   * - 'driver': skip raw bytes and print through the Windows driver (HTML). The
   *   browser shapes Arabic and applies BiDi, so this is guaranteed readable on
   *   cheap printers without an Arabic processor — at the cost of the driver path.
   */
  thermalArabicMode?: 'printer' | 'driver';
  /** Receipt paper width — determines the ESC/POS line width (58mm=32 chars, 80mm=48 chars). */
  thermalPaperWidth?: '58' | '80';
  /** How raw bytes reach the printer: OS spooler (winspool/CUPS) or direct TCP 9100. */
  thermalTransport?: 'system' | 'network';
  /** Network printer host (IP) when thermalTransport is 'network'. */
  thermalHost?: string;
  /** Network printer TCP port; ESC/POS default is 9100. */
  thermalPort?: number;
  a4PrinterName?: string;
  a5PrinterName?: string;
  barcodePrinterName?: string;
  defaultInvoiceSize?: 'a4' | 'a5' | 'thermal';
  defaultInvoiceTemplate?: 'table' | 'classic' | 'modern' | 'compact' | 'detailed';
  receiptHeader?: string;
  receiptFooter?: string;
  logoPath?: string;
  autoBackupIntervalHours: number;

  // Branding & appearance (admin control center)
  brandName?: string;
  brandShortName?: string;
  brandLogoDataUrl?: string;
  brandPrimaryColor?: string;
  brandAccentColor?: string;
  uiCanvasColor?: string;
  uiSurfaceColor?: string;
  uiTextColor?: string;
  uiBorderColor?: string;
  uiSuccessColor?: string;
  uiDangerColor?: string;
  uiWarningColor?: string;
  uiButtonStyle?: 'solid' | 'outline' | 'soft';
  uiCornerRadius?: 'compact' | 'standard' | 'rounded';
  uiDensity?: 'comfortable' | 'compact';
  uiFontScale?: 'small' | 'standard' | 'large';
  interfaceDirection?: 'rtl' | 'ltr';
  themeMode?: 'light' | 'dark' | 'system';
  fontFamily?: 'Cairo' | 'Tajawal' | 'system-ui' | 'Arial' | 'Tahoma';
  showBrandText?: boolean;
  sidebarStyle?: 'default' | 'compact' | 'hidden';
  /**
   * Main navigation container on large screens:
   * - `sidebar`: top title bar + vertical side navigation (default)
   * - `header`: horizontal navigation inside the top bar, no side rail
   * Small screens always use the slide-out drawer.
   */
  navigationLayout?: 'sidebar' | 'header';

  // Operational settings surfaced in the admin center
  lowStockAlertThresholdM2?: number;
  discountApprovalThresholdPercent?: number;
  requireApprovalForStockAdjustments?: boolean;
  requireApprovalForPriceChanges?: boolean;
  blindCloseShift?: boolean;
  defaultDeliveryFee?: number;
  installmentGraceDays?: number;
  sessionTimeoutMinutes?: number;
  maxFailedLoginAttempts?: number;
  loginPinLength?: number;
  switchableUserIds?: string[];
  defaultBranchId?: string;

  // POS & Invoicing settings
  sellingPriceTiersCount?: number;
  sellingPriceTierNames?: string[];
  posShowCashButton?: boolean;
  posShowCardButton?: boolean;
  posShowBankTransferButton?: boolean;
  posShowChequeButton?: boolean;
  posShowCreditButton?: boolean;
  posShowMixedPaymentButton?: boolean;
  posShowCouponCode?: boolean;
  posShowLoyaltyPoints?: boolean;
  posAllowDuplicateItems?: boolean;
  posAutoSaveInvoice?: boolean;
  posMultiSelectSearch?: boolean;

  // Invoice Items Table Design
  invoiceTableStyle?: 'bordered' | 'striped' | 'minimal';
  invoiceShowItemCode?: boolean;
  invoiceShowItemSpecs?: boolean;
  invoiceShowBoxesCount?: boolean;
  invoiceShowLineDiscount?: boolean;
  invoiceShowTableSummary?: boolean;
  invoiceTableColumns?: InvoiceTableColumnId[];
  invoiceShowPromotions?: boolean;
  invoiceShowShipping?: boolean;
  invoiceShowPaymentSplits?: boolean;
  invoiceShowNotes?: boolean;
  invoiceShowOperationalFields?: boolean;
  invoiceShowBrandLogo?: boolean;
  invoiceFontFamily?: 'Cairo' | 'Tajawal' | 'Tahoma' | 'Arial';
  invoiceSectionOrder?: InvoiceSectionId[];

  // Operational Policies & Inventory Controls
  allowOverdraftSale?: boolean;
  insufficientStockAsReserved?: boolean;
  lockSaleOnReservedQty?: boolean;
  preventPermitSaleWithoutStock?: boolean;
  preventOverdraftDeliveryPermit?: boolean;
  allowAdminOverdraftSale?: boolean;
  allowPermissionHoldersOverdraftSale?: boolean;
  allowLineItemDiscount?: boolean;
  returnRequiresInvoiceOrCustomer?: boolean;
  newInvoicesUnderDelivery?: boolean;
  vatOnDeliveryFee?: boolean;

  // Cashier Limits & Approvals
  cashierMaxDiscountPercentWithoutApproval?: number;
  requireRemoteManagerApproval?: boolean;
  posItemRemovalReasons?: string[];
}

// ─── HR / Employees ────────────────────────────────────────────────────────────

/** Arabic names for cash_movements.counter_kind. */
export const CASH_COUNTER_KIND_LABEL: Record<string, string> = {
  BANK: 'بنك', SAFE: 'خزنة داخلية', OTHER: 'أخرى', DEPOSIT: 'عربون حجز',
};
