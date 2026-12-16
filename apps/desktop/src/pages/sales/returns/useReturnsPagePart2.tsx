import type { ReturnRequestItem } from '../../../types/sales/serviceTypes';
import { routeWrite, routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useCallback, useEffect, useMemo } from 'react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import { convertQuantity, fromBaseQuantity, getSellableUnits, toBaseQuantity } from '../../../utils/products/uom';
import { calculateDiscountedReturnAmount, calculateReturnTax, computeReturnImpact, round2 } from '../../../services/domains/finance/financials';
import { salesTpl } from '../../../config/salesActivityCopy';
import { type ReturnLine } from './returnsHelpers';
import type { useReturnsPageBase } from './useReturnsPageBase';

export function useReturnsPagePart2(s: ReturnType<typeof useReturnsPageBase>) {
  const { cashierService, exchangeMode, fieldService, invoiceId, invoiceInfo, lines, load, location, newItems, operationalFieldValues, operationalFields, pickInvoice, recipeService, refundBankAccountId, refundCash, refundMethod, ret, returnIdempotency, service, setExchangeMode, setInvoiceId, setInvoiceInfo, setInvoices, setLines, setModalOpen, setNewItems, setOperationalFieldValues, setRefundCash, setRefundMethod, setRestoreBanner, setSaving, toast } = s;
  const openModal = useCallback((presetInvoiceId?: string) => {
    try {
      const list = service.getInvoicesFiltered({}, false);
      setInvoices(list);
      setRefundCash(true);
      setRefundMethod('CASH');
      setInvoiceId('');
      setInvoiceInfo(null);
      setLines([]);
      setOperationalFieldValues({});
      setModalOpen(true);
      if (presetInvoiceId) {
        const exists = list.some((i) => i.id === presetInvoiceId);
        if (exists) pickInvoice(presetInvoiceId);
      }
    } catch (e: any) { toast.warning(e?.message); }
  }, [pickInvoice, service, toast]);

  useEffect(() => {
    if (location.state?.invoiceId) {
      openModal(location.state.invoiceId);
      window.history.replaceState({}, document.title);
    }
  }, [location.state, openModal]);

  const setLine = (idx: number, patch: Partial<ReturnLine>) =>
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));

  /** Quantity shown in the unit the user chose for this line. */
  const entryQuantity = (l: ReturnLine): number => {
    try {
      return round2(fromBaseQuantity(l.quantityM2, l.entryUnit, l));
    } catch {
      return l.quantityM2;
    }
  };

  /** Unit a serial represents for this line — mirrors POS serialSellUnit. */
  const serialUnitFor = (l: ReturnLine): string => {
    const sellable = getSellableUnits(l);
    if (sellable.includes('PIECE')) return 'PIECE';
    if (sellable.includes(l.baseUnit || 'M2')) return l.baseUnit || 'M2';
    return sellable[0] || l.baseUnit || 'M2';
  };

  /** Base-unit quantity represented by `count` serial units on this line. */
  const serialsToBaseQty = (l: ReturnLine, count: number): number => {
    const unit = serialUnitFor(l);
    try {
      return round2(count * (toBaseQuantity(1, unit, l).quantity || 1));
    } catch {
      return round2(count);
    }
  };

  const toggleLineSerial = (idx: number, serialNumber: string) => {
    const line = lines[idx];
    if (!line) return;
    const current = line.serialNumbers || [];
    const next = current.includes(serialNumber)
      ? current.filter((n) => n !== serialNumber)
      : [...current, serialNumber];
    setLine(idx, {
      serialNumbers: next,
      quantityM2: next.length ? serialsToBaseQty(line, next.length) : 0,
    });
  };

  const setEntryQuantity = (idx: number, value: number) => {
    const line = lines[idx];
    if (!line) return;
    const safe = Math.max(0, Number(value) || 0);
    let base: number;
    try {
      base = round2(convertQuantity(safe, line.entryUnit, line.baseUnit || 'M2', line));
    } catch {
      return;
    }
    // Do not clamp silently: an over-quantity must stay visible so submit can
    // explain it, and typing "2" must not jump to "1.66" under the cursor.
    setLine(idx, { quantityM2: base });
  };

  const lineReturnAmounts = lines.map((line) => {
    const soldLines = (invoiceInfo?.items || [])
      .filter((item) => item.id === line.invoiceItemId)
      .map((item) => ({
        quantity: item.quantityM2,
        totalPrice: item.totalPrice,
        unitPrice: item.unitPrice,
        discountAmount: item.discountAmount,
      }));
    return calculateDiscountedReturnAmount(
      line.quantityM2,
      soldLines,
      invoiceInfo?.subtotal || 0,
      invoiceInfo?.discountAmount || 0
    );
  });
  const total = round2(lineReturnAmounts.reduce((sum, amount) => sum + amount, 0));
  const taxableBase = Math.max(0, (invoiceInfo?.subtotal || 0) - (invoiceInfo?.discountAmount || 0));
  const returnTax = calculateReturnTax(total, invoiceInfo?.taxAmount || 0, taxableBase);
  const totalIncludingTax = round2(total + returnTax);
  const lineReturnTotals = lineReturnAmounts.map((amount) => round2(amount + (total > 0 ? returnTax * amount / total : 0)));
  const lastSelectedLine = lineReturnAmounts.reduce((last, amount, index) => amount > 0 ? index : last, -1);
  if (lastSelectedLine >= 0) {
    const displayedTotal = round2(lineReturnTotals.reduce((sum, amount) => sum + amount, 0));
    lineReturnTotals[lastSelectedLine] = round2(lineReturnTotals[lastSelectedLine] + totalIncludingTax - displayedTotal);
  }
  const refundPreview = useMemo(() => {
    if (!invoiceInfo) return { cash: 0, balance: 0 };
    const impact = computeReturnImpact({
      invoiceTotal: Number(invoiceInfo.totalAmount || 0),
      invoicePaid: Number(invoiceInfo.paidAmount || 0),
      returnTotal: totalIncludingTax,
      refundCash: refundCash && refundMethod !== 'BALANCE',
    });
    return { cash: impact.cashRefund, balance: impact.balanceDelta };
  }, [invoiceInfo, totalIncludingTax, refundCash, refundMethod]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const selected = lines.filter((l) => l.quantityM2 > 0);
    if (!invoiceId) return toast.warning(ret.toastSelectInvoice);
    if (selected.length === 0) return toast.warning(ret.toastSelectQty);
    const over = selected.find((l) => l.quantityM2 > l.returnableM2 + 1e-6);
    if (over) return toast.warning(salesTpl(ret.toastOverQtyTemplate, { product: over.productName, available: formatProductQuantity(over.returnableM2, over) }));
    const missingSerials = selected.find((l) => l.trackSerials && !(l.serialNumbers || []).length);
    if (missingSerials) return toast.warning(salesTpl(ret.toastMissingSerialsTemplate, { product: missingSerials.productName }));
    if (exchangeMode && newItems.length === 0) return toast.warning(ret.toastExchangeNeedItems);
    setSaving(true);
    try {
      fieldService.validateRecordValues('sales_returns', operationalFieldValues, 'create');
      if (exchangeMode) {
        const exchanged = await routeCall('sales.exchangeSale', service, 'exchangeSale', [invoiceId, selected.map((l) => ({
            productId: l.productId, invoiceItemId: l.invoiceItemId, quantityM2: l.quantityM2, boxesCount: 0,
            unitPrice: l.unitPrice, unitCost: l.unitCost, reason: l.reason || 'استبدال',
            specialStockId: l.specialStockId ?? null, sourceType: (l.specialStockId ? 'SPECIAL' : 'REGULAR') as 'SPECIAL' | 'REGULAR', disposition: l.disposition,
            serialNumbers: l.serialNumbers?.length ? l.serialNumbers : undefined,
          })), newItems.map((n) => ({
            productId: n.productId, soldBy: 'PIECE', quantityM2: n.quantityM2, boxesCount: n.boxesCount,
            piecesCount: 0, unitPrice: n.unitPrice, unitCost: 0, discountAmount: 0,
          })), AuthService.getCurrentUser()?.id || 'usr_admin', { warehouseId: invoiceInfo?.warehouseId }]);
        await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['sales_returns', exchanged.return.id, operationalFieldValues, 'create']);
      } else {
        const cashRefund = refundCash && refundMethod === 'CASH' && Number(invoiceInfo?.paidAmount || 0) > 0;
        const activeShift = cashRefund
          ? await cashierService.getActiveShiftAsync(AuthService.getCurrentUser()?.id, invoiceInfo?.branchId)
          : null;
        const returnItemsArg: ReturnRequestItem[] = selected.map((l) => ({
            productId: l.productId, invoiceItemId: l.invoiceItemId, quantityM2: l.quantityM2, boxesCount: 0,
            unitPrice: l.unitPrice, unitCost: l.unitCost, reason: l.reason || ret.defaultReturnReason,
            specialStockId: l.specialStockId ?? null, sourceType: l.specialStockId ? 'SPECIAL' : 'REGULAR', disposition: l.disposition,
            serialNumbers: l.serialNumbers?.length ? l.serialNumbers : undefined,
          }));
        const returnRefundFlag = refundCash && refundMethod !== 'BALANCE';
        const returnPerformedBy = AuthService.getCurrentUser()?.id || 'usr_admin';
        const returnOptions = {
            refundMethod,
            idempotencyKey: returnIdempotency.getKey(),
            registerId: activeShift?.registerId,
            shiftId: activeShift?.id,
            bankAccountId: refundBankAccountId || undefined,
          };
        const returned = await routeWrite(
          'sales.createReturn',
          { invoiceId, items: returnItemsArg, refundCash: returnRefundFlag, performedBy: returnPerformedBy, options: returnOptions },
          () => service.returnSale(invoiceId, returnItemsArg, returnRefundFlag, returnPerformedBy, returnOptions),
          returnOptions.idempotencyKey,
        );
        await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['sales_returns', returned.id, operationalFieldValues, 'create']);
        returnIdempotency.resetKey();
      }
      const hint = recipeService.getInvoiceRestoreHint(invoiceId);
      if (hint && hint.restorableLines > 0) {
        setRestoreBanner({ orderId: hint.orderId, orderNumber: hint.orderNumber, restorableLines: hint.restorableLines, invoiceNumber: invoiceInfo?.invoiceNumber ?? '' });
      }
      setModalOpen(false);
      setOperationalFieldValues({});
      setExchangeMode(false);
      setNewItems([]);
      load();
    } catch (err: any) { toast.error(err?.message || ret.toastSaveError); }
    finally { setSaving(false); }
  };

  return {
    entryQuantity,
    lastSelectedLine,
    lineReturnAmounts,
    lineReturnTotals,
    openModal,
    refundPreview,
    returnTax,
    serialUnitFor,
    serialsToBaseQty,
    setEntryQuantity,
    setLine,
    submit,
    taxableBase,
    toggleLineSerial,
    total,
    totalIncludingTax,
  };
}
