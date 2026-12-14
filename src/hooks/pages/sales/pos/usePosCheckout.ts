import { routeWrite } from '../../../../services/domains/lan/LanClientService';
import { approvalsDomain } from '../../../../services/domains/lan/routedDomains';
import type { CreateSaleDTO } from '../../../../types/sales/serviceTypes';
import { useCallback, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { BatchService } from '../../../../services/domains/inventory/BatchService';
import { ExpiryService } from '../../../../services/domains/inventory/ExpiryService';
import { AppConfigService } from '../../../../services/domains/config/AppConfigService';
import { ApprovalService } from '../../../../services/domains/approvals/ApprovalService';
import type { RoutedCashierService } from '../../../../services/domains/finance/financeLanOps';
import type { LoyaltyService } from '../../../../services/domains/sales/LoyaltyService';
import type { RoutedOperationsService } from '../../../../services/domains/operations/operationsLanOps';
import type { AppliedPromotion } from '../../../../services/domains/sales/PricingService';
import { evaluateManualDiscountPolicy } from '../../../../services/domains/sales/discountPolicy';
import type { SalesService } from '../../../../services/domains/sales/SalesService';
import type { CashShift, Customer, PaymentType, SystemSettings, ToneMixingConflict } from '../../../../types';
import { formatProductQuantity, isServiceProduct } from '../../../../utils/products/productUnits';
import { CeramicMath } from '../../../../utils/products/ceramicMath';
import { pricePerUnit } from '../../../../utils/products/uom';
import { round2, type CartItem, type Toast } from '../../../../types/pos';

interface UsePosCheckoutOptions {
  can: (permission: string) => boolean;
  notify: (message: string, type?: Toast['type']) => void;
  cart: CartItem[];
  setCart: Dispatch<SetStateAction<CartItem[]>>;
  selectedCustomer: Customer | null;
  selectedWarehouseId: string;
  activeShift: CashShift | null;
  settings: SystemSettings | null;
  stockOf: (productId: string) => number;
  discountAmount: number;
  setDiscountAmount: Dispatch<SetStateAction<number>>;
  promotionDiscount: number;
  setPromotionDiscount: Dispatch<SetStateAction<number>>;
  loyaltyDiscount: number;
  setLoyaltyDiscount: Dispatch<SetStateAction<number>>;
  appliedPromotion: AppliedPromotion | null;
  setAppliedPromotion: Dispatch<SetStateAction<AppliedPromotion | null>>;
  couponCode: string;
  setCouponCode: Dispatch<SetStateAction<string>>;
  redeemPoints: number;
  setRedeemPoints: Dispatch<SetStateAction<number>>;
  taxPercentage: number;
  taxAmount: number;
  shippingCost: number;
  /** Additional invoice fees, stored separately from shipping. */
  extraFees?: number;
  setExtraFees?: Dispatch<SetStateAction<number>>;
  /** Invoice-discount percentage (for display/storage on the sale record). */
  discountPercentage?: number;
  setShippingCost: Dispatch<SetStateAction<number>>;
  paidAmount: number;
  setPaidAmount: Dispatch<SetStateAction<number>>;
  paymentType: PaymentType;
  bankAccountId?: string;
  splitCash: number;
  setSplitCash: Dispatch<SetStateAction<number>>;
  splitCard: number;
  setSplitCard: Dispatch<SetStateAction<number>>;
  splitBank: number;
  setSplitBank: Dispatch<SetStateAction<number>>;
  splitCheque: number;
  setSplitCheque: Dispatch<SetStateAction<number>>;
  /** الجزء الآجل من الدفع المختلط — يُسجَّل كرصيد على العميل وليس كدفعة */
  splitCredit: number;
  setSplitCredit: Dispatch<SetStateAction<number>>;
  notes: string;
  setNotes: Dispatch<SetStateAction<string>>;
  /** Employee recorded as the invoice's sales representative (optional). */
  salesRepId?: string;
  remainingAmount: number;
  lineSubtotal: number;
  lineDiscountTotal: number;
  setSuccessInvoice: Dispatch<SetStateAction<any>>;
  setActiveShift: Dispatch<SetStateAction<CashShift | null>>;
  setToneConflicts: Dispatch<SetStateAction<ToneMixingConflict[]>>;
  setIsToneWarningOpen: Dispatch<SetStateAction<boolean>>;
  salesService: SalesService;
  cashierService: RoutedCashierService;
  batchService: BatchService;
  loyaltyService: LoyaltyService;
  operationsService?: RoutedOperationsService | null;
  /** Optional delivery request captured at checkout; creates a deliveries record linked to the invoice. */
  delivery?: { enabled: boolean; address: string; city: string; scheduledAt: string };
  resetDelivery?: () => void;
  performedBy: string;
  loadStock: (warehouseId: string) => void;
}

export const usePosCheckout = ({
  can,
  notify,
  cart,
  setCart,
  selectedCustomer,
  selectedWarehouseId,
  activeShift,
  settings,
  stockOf,
  discountAmount,
  setDiscountAmount,
  promotionDiscount,
  setPromotionDiscount,
  loyaltyDiscount,
  setLoyaltyDiscount,
  appliedPromotion,
  setAppliedPromotion,
  couponCode,
  setCouponCode,
  redeemPoints,
  setRedeemPoints,
  taxPercentage,
  taxAmount,
  shippingCost,
  extraFees = 0,
  setExtraFees,
  discountPercentage = 0,
  setShippingCost,
  paidAmount,
  setPaidAmount,
  paymentType,
  bankAccountId,
  splitCash,
  setSplitCash,
  splitCard,
  setSplitCard,
  splitBank,
  setSplitBank,
  splitCheque,
  setSplitCheque,
  splitCredit,
  setSplitCredit,
  notes,
  setNotes,
  salesRepId,
  remainingAmount,
  lineSubtotal,
  lineDiscountTotal,
  setSuccessInvoice,
  setActiveShift,
  setToneConflicts,
  setIsToneWarningOpen,
  salesService,
  cashierService,
  batchService,
  loyaltyService,
  operationsService,
  delivery,
  resetDelivery,
  performedBy,
  loadStock,
}: UsePosCheckoutOptions) => {
  const [isProcessing, setIsProcessing] = useState(false);
  // قفل متزامن داخل الذاكرة: يمنع فاتورة مكررة عند الضغط المزدوج أو F9 في اللحظة نفسها
  // (isProcessing وحده لا يكفي لأن تحديث الحالة لا يتم فورياً).
  const inFlightRef = useRef(false);
  // اعتماد خصم معتمد مسبقاً يُمرَّر للخدمة لتستهلكه مع الفاتورة نفسها.
  const discountApprovalRef = useRef<{ id: string; amount: number } | null>(null);

  const validateCartAndPermissions = useCallback(() => {
    if (!Number.isFinite(discountAmount) || discountAmount < 0
      || !Number.isFinite(shippingCost) || shippingCost < 0
      || !Number.isFinite(extraFees) || extraFees < 0
      || !Number.isFinite(taxPercentage) || taxPercentage < 0
      || !Number.isFinite(paidAmount) || paidAmount < 0) {
      notify('تحقق من أن الخصم والضريبة والشحن والمصاريف الإضافية والمدفوع أرقام صحيحة غير سالبة', 'error');
      return false;
    }
    const invalidItem = cart.find((item) => !Number.isFinite(item.quantityM2) || item.quantityM2 <= 0
      || !Number.isFinite(item.unitPrice) || item.unitPrice < 0
      || !Number.isFinite(item.discountAmount) || item.discountAmount < 0
      || item.discountAmount > item.quantityM2 * item.unitPrice);
    if (invalidItem) {
      notify(`تحقق من الكمية والسعر والخصم للصنف «${invalidItem.product.name}»`, 'error');
      return false;
    }
    if (cart.length === 0) {
      notify('السلة فارغة، أضف أصنافاً أولاً', 'error');
      return false;
    }
    if (!selectedCustomer) {
      notify('يرجى اختيار العميل', 'error');
      return false;
    }
    if (!selectedWarehouseId) {
      notify('يرجى اختيار المخزن', 'error');
      return false;
    }
    if (!can('sales.create')) {
      notify('لا تملك صلاحية إنشاء فاتورة بيع', 'error');
      return false;
    }
    if (remainingAmount > 0 && !can('sales.credit')) {
      notify('لا تملك صلاحية البيع الآجل أو ترك مبلغ متبقٍ', 'error');
      return false;
    }
    if (paymentType === 'MIXED') {
      const paidPart = round2(splitCash + splitCard + splitBank + splitCheque);
      const splitSum = round2(paidPart + splitCredit);
      const expectedTotal = round2(paidAmount + remainingAmount);
      if (splitSum <= 0) {
        notify('أدخل مبالغ الدفع المختلط أولاً', 'error');
        return false;
      }
      if (Math.abs(splitSum - expectedTotal) > 0.01) {
        notify(`مجموع طرق الدفع المختلط (${splitSum.toFixed(2)}) يجب أن يساوي إجمالي الفاتورة (${expectedTotal.toFixed(2)}) — الفرق ${round2(Math.abs(splitSum - expectedTotal)).toFixed(2)}`, 'error');
        return false;
      }
      if (splitCredit > 0 && !can('sales.credit')) {
        notify('لا تملك صلاحية البيع الآجل (الجزء الآجل من الدفع المختلط)', 'error');
        return false;
      }
    }
    return true;
  }, [cart, discountAmount, shippingCost, extraFees, taxPercentage, paidAmount, paymentType, splitCash, splitCard, splitBank, splitCheque, splitCredit, selectedCustomer, selectedWarehouseId, can, remainingAmount, notify]);

  const validateStockAvailability = useCallback(() => {
    const plannedByProduct = new Map<string, number>();
    const plannedBySpecialStock = new Map<string, number>();
    for (const item of cart) {
      // Serial/IMEI lines must carry exactly one serial per sold unit — the
      // invoice service enforces the same rule server-side.
      if (item.product.trackSerials) {
        const serials = item.serials || [];
        const uniqueIds = new Set(serials.map((s) => s.id));
        if (!serials.length || uniqueIds.size !== serials.length
          || serials.length !== Math.round(item.soldQuantity)) {
          notify(`الصنف «${item.product.name}» يتتبع الأرقام التسلسلية — عدّل الأرقام من زر السيريال ليطابق العدد ${Math.round(item.soldQuantity)}`, 'error');
          return false;
        }
      }
      // Service lines never move stock — the invoice service skips them too.
      if (isServiceProduct({ productType: item.product.productType, baseUnit: item.product.baseUnit })) continue;
      if (item.specialStockId) {
        const planned = round2((plannedBySpecialStock.get(item.specialStockId) || 0) + item.quantityM2);
        plannedBySpecialStock.set(item.specialStockId, planned);
        if (planned > item.availableStockM2) {
          notify(
            `الكمية تتجاوز المتبقي في سجل البيع المخفض ${item.specialNumber}: المتاح ${formatProductQuantity(item.availableStockM2, item.product)}`,
            'error'
          );
          return false;
        }
        continue;
      }
      if (settings?.enableNegativeStock ?? false) continue;
      const available = stockOf(item.product.id);
      const planned = round2((plannedByProduct.get(item.product.id) || 0) + item.quantityM2);
      plannedByProduct.set(item.product.id, planned);
      if (planned > available) {
        notify(
          `الرصيد المتاح من «${item.product.name}» ${formatProductQuantity(available, item.product)} فقط، وإجمالي المطلوب ${formatProductQuantity(planned, item.product)}`,
          'error'
        );
        return false;
      }
    }
    return true;
  }, [cart, settings, stockOf, notify]);

  const validateMinimumPrices = useCallback(() => {
    for (const item of cart) {
      if (item.specialStockId) continue;
      const min = item.product.minSellingPriceM2 || 0;
      if (min > 0 && item.unitPrice < min && !can('sales.approve')) {
        notify(`سعر «${item.product.name}» أقل من الحد الأدنى المسموح (${min}). يلزم اعتماد المسؤول`, 'error');
        return false;
      }
    }
    return true;
  }, [cart, can, notify]);

  const validateDiscount = useCallback(() => {
    const totalDiscount = round2(discountAmount + promotionDiscount + loyaltyDiscount + lineDiscountTotal);
    const approvalDiscount = round2(discountAmount + lineDiscountTotal);
    if (totalDiscount > lineSubtotal) {
      notify('إجمالي الخصومات لا يمكن أن يتجاوز قيمة الأصناف', 'error');
      return false;
    }
    if (totalDiscount > 0 && !(can('sales.discount') || can('sales.pos.discount'))) {
      notify('غير مصرح لك بمنح خصم على الفاتورة', 'error');
      return false;
    }
    if (approvalDiscount > 0) {
      const configuredThreshold = settings?.discountApprovalThresholdPercent ?? 10;
      const threshold = AppConfigService.getPolicyNumber('sales.discountApprovalThreshold', configuredThreshold);
      const policy = evaluateManualDiscountPolicy({
        grossSubtotal: lineSubtotal,
        totalDiscount: approvalDiscount,
        thresholdPercent: threshold,
      });
      const discountPercent = policy.percent;
      if (policy.requiresApproval && !can('sales.approve')) {
        try {
          const approvalService = approvalsDomain.create();
          const cached = discountApprovalRef.current;
          if (cached && Math.abs(cached.amount - approvalDiscount) > 0.01) {
            discountApprovalRef.current = null;
          } else if (cached) {
            return true;
          }
          const existing = approvalService.findApprovedDiscountRequest(selectedCustomer?.id, approvalDiscount);
          if (existing) {
            discountApprovalRef.current = { id: existing.id, amount: approvalDiscount };
            return true;
          }
          discountApprovalRef.current = null;
          // Routed to the Host on a LAN client: report the outcome when it arrives, block the sale now.
          void approvalService.createRequest({
            requestType: 'DISCOUNT',
            title: `اعتماد خصم ${discountPercent.toFixed(1)}% على فاتورة بيع`,
            description: `العميل: ${selectedCustomer?.name ?? ''} — قيمة الخصم ${approvalDiscount} ${CeramicMath.getCurrencySymbol()} من إجمالي ${lineSubtotal} ${CeramicMath.getCurrencySymbol()} (الحد المسموح ${threshold}%).`,
            requestedValue: approvalDiscount,
            currentValue: lineSubtotal,
            priority: 'HIGH',
            referenceType: 'POS',
            referenceId: selectedCustomer?.id,
          }).then((request) => {
            notify(`الخصم يتجاوز الحد المسموح (${threshold}%). تم إرسال طلب اعتماد رقم ${request.requestNumber}`, 'warning');
          }).catch((error: any) => {
            notify(error?.message || 'الخصم يتجاوز الحد المسموح ويلزم اعتماد المسؤول', 'error');
          });
        } catch (error: any) {
          notify(error?.message || 'الخصم يتجاوز الحد المسموح ويلزم اعتماد المسؤول', 'error');
        }
        return false;
      }
    }
    return true;
  }, [discountAmount, promotionDiscount, loyaltyDiscount, lineDiscountTotal, can, lineSubtotal, settings, selectedCustomer, notify]);

  const validateCreditLimit = useCallback(() => {
    if (selectedCustomer && remainingAmount > 0 && selectedCustomer.creditLimit > 0) {
      const projected = round2((selectedCustomer.currentBalance || 0) + remainingAmount);
      if (projected > selectedCustomer.creditLimit) {
        notify(
          `تجاوز حد الائتمان للعميل. الرصيد الحالي ${selectedCustomer.currentBalance} + الآجل ${remainingAmount} > الحد ${selectedCustomer.creditLimit}`,
          'error'
        );
        return false;
      }
    }
    return true;
  }, [remainingAmount, selectedCustomer, notify]);

  const validateLoyaltyRedemption = useCallback(() => {
    if (redeemPoints === 0 && loyaltyDiscount === 0) return true;
    if (!selectedCustomer || !Number.isInteger(redeemPoints) || redeemPoints <= 0
      || round2(loyaltyDiscount) !== round2(redeemPoints)) {
      notify('تحقق من تطبيق عدد صحيح من نقاط الولاء على العميل المحدد', 'error');
      return false;
    }
    try {
      const availablePoints = loyaltyService.getRedeemablePointBalance(selectedCustomer.id);
      if (availablePoints < redeemPoints) {
        notify(`رصيد الولاء غير كافٍ: المتاح ${availablePoints} نقطة`, 'error');
        return false;
      }
      return true;
    } catch (error: any) {
      notify(error?.message || 'تعذر التحقق من رصيد نقاط الولاء', 'error');
      return false;
    }
  }, [redeemPoints, loyaltyDiscount, selectedCustomer, loyaltyService, notify]);

  const validateCheckoutDetails = useCallback(() => (
    validateCartAndPermissions()
      && validateStockAvailability()
      && validateMinimumPrices()
      && validateDiscount()
      && validateCreditLimit()
      && validateLoyaltyRedemption()
  ), [
    validateCartAndPermissions, validateStockAvailability, validateMinimumPrices,
    validateDiscount, validateCreditLimit, validateLoyaltyRedemption,
  ]);

  const showToneMixingWarning = useCallback(() => {
    const checkItems = cart
      .filter((item) => item.product.productType !== 'GENERAL')
      .map((item) => ({
        productId: item.product.id,
        specialStockId: item.specialStockId,
        productName: item.product.name,
        warehouseId: selectedWarehouseId,
        quantityM2: item.quantityM2,
      }));
    if (checkItems.length === 0) return false;
    const conflicts = batchService.checkToneMixing(checkItems);
    if (conflicts.length === 0) return false;
    setToneConflicts(conflicts);
    setIsToneWarningOpen(true);
    return true;
  }, [cart, selectedWarehouseId, batchService, setToneConflicts, setIsToneWarningOpen]);

  const checkoutKeyRef = useRef<string | null>(null);
  const handleCheckout = useCallback(async (skipToneCheck = false) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    if (isProcessing || !validateCheckoutDetails() || !selectedCustomer) {
      inFlightRef.current = false;
      return;
    }
    try {
      setIsProcessing(true);
      if (!skipToneCheck && showToneMixingWarning()) {
        setIsProcessing(false);
        return;
      }
      try {
        const expiryService = new ExpiryService();
        for (const item of cart) {
          expiryService.assertNotExpired(item.product.id, item.quantityM2, selectedWarehouseId || undefined);
        }
      } catch (expiryError: any) {
        notify(expiryError?.message || 'لا يمكن إتمام البيع — يوجد صنف منتهي الصلاحية.', 'error');
        setIsProcessing(false);
        inFlightRef.current = false;
        return;
      }
      const saleDto: CreateSaleDTO = {
        customerId: selectedCustomer.id,
        warehouseId: selectedWarehouseId,
        shiftId: activeShift?.id,
        salesRepId: salesRepId || undefined,
        items: cart.map((item) => ({
          productId: item.product.id,
          soldBy: item.soldBy,
          uom: item.soldBy,
          quantity: item.soldQuantity,
          quantityM2: item.quantityM2,
          boxesCount: item.boxesCount,
          piecesCount: item.piecesCount,
          unitPrice: round2(pricePerUnit(item.unitPrice, item.soldBy, item.product)),
          pricingSource: 'POS',
          discountAmount: item.discountAmount,
          serialNumbers: item.serials?.map((s) => s.serialNumber),
        })),
        discountAmount: round2(discountAmount + promotionDiscount + loyaltyDiscount),
        discountPercentage: round2(discountPercentage),
        taxPercentage,
        taxAmount,
        shippingCost: round2(shippingCost),
        extraFees: round2(extraFees || 0),
        paidAmount,
        paymentType,
        bankAccountId,
        payments: paymentType === 'MIXED' ? ([
          { method: 'CASH', amount: splitCash },
          { method: 'CARD', amount: splitCard },
          { method: 'BANK_TRANSFER', amount: splitBank, bankAccountId },
          { method: 'CHEQUE', amount: splitCheque },
        ].filter((payment) => payment.amount > 0) as { method: PaymentType; amount: number }[]) : undefined,
        notes,
        performedBy,
        loyaltyRedemption: redeemPoints > 0 ? { points: redeemPoints, discountAmount: loyaltyDiscount } : undefined,
        promotionUsage: appliedPromotion ? { promotionId: appliedPromotion.promotionId, couponCode: couponCode || undefined, discountAmount: appliedPromotion.discountAmount } : undefined,
        discountApprovalId: discountApprovalRef.current
          && Math.abs(discountApprovalRef.current.amount - round2(discountAmount + lineDiscountTotal)) <= 0.01
          ? discountApprovalRef.current.id
          : undefined,
      };
      // One key per checkout attempt: a retry after a lost reply must not
      // create a second invoice on the Host.
      const checkoutKey = (checkoutKeyRef.current ??= (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`));
      const invoice: any = await routeWrite('sales.createInvoice', saleDto, () => salesService.createSale(saleDto), checkoutKey);
      checkoutKeyRef.current = null;

      discountApprovalRef.current = null;

      // Register a delivery order for the invoice when requested at checkout.
      // Best-effort: the sale is already committed, so a permission/module
      // failure surfaces as a warning instead of blocking the invoice.
      if (delivery?.enabled && delivery.address.trim() && operationsService) {
        try {
          const deliveryRecord = await operationsService.createDelivery({
            customerId: selectedCustomer.id,
            address: delivery.address.trim(),
            city: delivery.city.trim() || undefined,
            scheduledAt: delivery.scheduledAt ? new Date(delivery.scheduledAt).toISOString() : undefined,
            deliveryFee: round2(shippingCost),
            invoiceId: invoice.id,
            notes: notes.trim() || undefined,
          });
          notify(`تم إنشاء أمر التوصيل ${deliveryRecord.deliveryNumber} للفاتورة ${invoice.invoiceNumber}`, 'success');
        } catch (deliveryError: any) {
          notify(`تم إصدار الفاتورة لكن تعذر إنشاء أمر التوصيل: ${deliveryError?.message || 'خطأ غير معروف'}`, 'warning');
        }
      }
      // Deplete expiry lots FEFO for tracked products. Best-effort: the sale
      // is already committed, so a bookkeeping failure only warns.
      try {
        const fefoService = new ExpiryService();
        for (const item of cart) {
          fefoService.consumeFefo(item.product.id, item.quantityM2, selectedWarehouseId || undefined);
        }
      } catch (fefoError: any) {
        console.warn('FEFO lot consumption failed:', fefoError);
      }
      resetDelivery?.();

      setSuccessInvoice(invoice);
      setCart([]);
      setDiscountAmount(0);
      setPromotionDiscount(0);
      setLoyaltyDiscount(0);
      setAppliedPromotion(null);
      setCouponCode('');
      setRedeemPoints(0);
      setShippingCost(0);
      setExtraFees?.(0);
      setNotes('');
      setPaidAmount(0);
      setSplitCash(0);
      setSplitCard(0);
      setSplitBank(0);
      setSplitCheque(0);
      setSplitCredit(0);
      // جدول المنتجات لم يتغير — نُعيد تحميل الأرصدة من المخزن فقط (تحديث البيانات المتأثرة فقط)
      if (selectedWarehouseId) {
        loadStock(selectedWarehouseId);
      }
      let shiftRefreshFailed = false;
      try {
        setActiveShift(await cashierService.getActiveShiftAsync());
      } catch (error) {
        shiftRefreshFailed = true;
        console.error('Unable to refresh cashier shift after checkout:', error);
      }
      notify(
        shiftRefreshFailed
          ? `تم إصدار الفاتورة ${invoice.invoiceNumber}، لكن تعذر تحديث بيانات الوردية.`
          : `تم إصدار الفاتورة ${invoice.invoiceNumber} بنجاح`,
        shiftRefreshFailed ? 'warning' : 'success'
      );
    } catch (error: any) {
      if (error?.kind === 'INSUFFICIENT_STOCK' || error?.kind === 'REJECTED') checkoutKeyRef.current = null;
      const retryHint = error?.retryable ? ' (اضغط إتمام البيع مرة أخرى — لن تتكرر الفاتورة)' : '';
      notify((error.message || 'خطأ أثناء حفظ الفاتورة') + retryHint, 'error');
    } finally {
      inFlightRef.current = false;
      setIsProcessing(false);
    }
  }, [
    isProcessing, validateCheckoutDetails, selectedCustomer, showToneMixingWarning,
    salesService, selectedWarehouseId, activeShift, cart, discountAmount,
    promotionDiscount, loyaltyDiscount, lineDiscountTotal, taxPercentage, taxAmount, shippingCost, extraFees, discountPercentage,
    operationsService, delivery, resetDelivery,
    paidAmount, paymentType, bankAccountId, splitCash, splitCard, splitBank, splitCheque, notes,
    setSplitCash, setSplitCard, setSplitBank, setSplitCheque, setSplitCredit,
    redeemPoints,
    performedBy, appliedPromotion, couponCode,
    setCart, setDiscountAmount, setPromotionDiscount, setLoyaltyDiscount,
    setAppliedPromotion, setCouponCode, setRedeemPoints, setShippingCost,
    setExtraFees,
    setNotes, setPaidAmount, setSuccessInvoice,
    loadStock, setActiveShift, cashierService, notify, salesRepId,
  ]);

  return { isProcessing, setIsProcessing, handleCheckout };
};
