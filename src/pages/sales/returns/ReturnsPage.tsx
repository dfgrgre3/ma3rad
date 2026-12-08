import type { ReturnRequestItem } from '../../../types/sales/serviceTypes';
import { routeWrite, isLanClient, routeCall } from '../../../services/domains/lan/LanClientService';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useIdempotencyKey } from '../../../hooks/shared/useIdempotencyKey';
import { useActivityPageCopy, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  RotateCcw, Plus, Search, Calendar, Printer, Loader2, X, AlertTriangle, Eye,
  RefreshCw, FileSpreadsheet, FileDown, ChevronLeft, ChevronRight, Banknote,
  Wallet, TrendingDown, FileText, CheckCircle2, PackageX,
} from 'lucide-react';
import { SalesService, ReturnableItem, ReturnStats } from '../../../services/domains/sales/SalesService';
import { ProductSerialService } from '../../../services/domains/inventory/ProductSerialService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { PrintService } from '../../../services/shared/PrintService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { CashierService } from '../../../services/domains/finance/CashierService';
import { FinanceEnterpriseService } from '../../../services/domains/finance/FinanceEnterpriseService';
import { SalesInvoice, SalesReturn, SalesReturnItem, Product, ProductSerial } from '../../../types';
import type { BankAccount } from '../../../types/finance';
import { exportToExcel, buildExportHtml } from '../../../utils/export/export';
import { DocumentPreviewModal } from '../../../components/documents/DocumentPreviewModal';
import { formatProductQuantity } from '../../../utils/products/productUnits';
import {
  convertQuantity, fromBaseQuantity, getSellableUnits, getUomLabel, isWholeUnit, pricePerUnit, toBaseQuantity,
} from '../../../utils/products/uom';
import { calculateDiscountedReturnAmount, calculateReturnTax, computeReturnImpact, round2 } from '../../../services/domains/finance/financials';
import { RestaurantRecipeService } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { HistoricalReturnReconciliationPanel } from './HistoricalReturnReconciliationPanel';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { OperationalFieldsForm } from '../../../components/products/OperationalFieldsForm';
import { OperationalFieldsSummary } from '../../../components/products/OperationalFieldsSummary';
import { OperationalFieldsRecordEditor } from '../../../components/products/OperationalFieldsRecordEditor';
import { OperationalFieldsFilter, matchesOperationalFieldFilters, type OperationalFieldFilters } from '../../../components/products/OperationalFieldsFilter';

import { useToast } from '../../../components/ui/Toast';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { salesTpl } from '../../../config/salesActivityCopy';
import { DataTable } from '../../../components/ui/DataTable';
import { PageHeader } from '../../../components/ui/PageHeader';
const PAGE_SIZE = 15;

const fmt = (n: number) => new Intl.NumberFormat('ar-EG', { maximumFractionDigits: 2 }).format(Number(n) || 0) + ' ج';

const REFUND_METHODS = [
  { value: 'CASH', label: 'استرداد نقدي من الخزينة' },
  { value: 'CARD', label: 'استرداد على البطاقة' },
  { value: 'BANK_TRANSFER', label: 'تحويل بنكي للعميل' },
  { value: 'BALANCE', label: 'خصم من رصيد العميل (دائن)' },
] as const;

type RefundMethod = typeof REFUND_METHODS[number]['value'];

type ReturnRow = SalesReturn & { customerName: string; invoiceNumber: string };
type ReturnDetail = SalesReturn & { items: SalesReturnItem[]; customerName?: string; invoiceNumber?: string };
type ReturnLine = ReturnableItem & {
  quantityM2: number;
  reason: string;
  entryUnit: string;
  disposition: 'RESTOCK' | 'SPECIAL_STOCK' | 'QUARANTINE' | 'DAMAGED';
  serialNumbers?: string[];
};

export const ReturnsPage: React.FC = () => {
  const toast = useToast();
  const copy = useSalesActivityCopy();
  const ret = copy.returns;
  const c = copy.common;
  const refundMethodLabel = (method?: string): string => {
    switch (method) {
      case 'CARD': return ret.refundMethodCard;
      case 'BANK_TRANSFER': return ret.refundMethodBank;
      case 'BALANCE': return ret.refundMethodBalance;
      default: return ret.refundMethodCash;
    }
  };
  const refundMethodLongLabel = (method?: string): string => {
    switch (method) {
      case 'CARD': return ret.refundCardLong;
      case 'BANK_TRANSFER': return ret.refundBankLong;
      case 'BALANCE': return ret.refundBalanceLong;
      default: return ret.refundCashLong;
    }
  };
  const returnIdempotency = useIdempotencyKey();
  const location = useLocation() as { state?: { invoiceId?: string } };
  const service = useMemo(() => new SalesService(), []);
  const cashierService = useMemo(() => new CashierService(), []);
  const financeService = useMemo(() => new FinanceEnterpriseService(), []);
  const productService = useMemo(() => new ProductService(), []);
  const serialService = useMemo(() => new ProductSerialService(), []);
  const printService = useMemo(() => new PrintService(), []);
  const fieldService = useMemo(() => new OperationalFieldService(), []);
  const canRefund = PermissionService.can(AuthService.getCurrentUser(), 'ui.returns.returns.create');
  const canApproveReturn = PermissionService.can(AuthService.getCurrentUser(), 'ui.returns.returns.approve');
  const pageCopy = useActivityPageCopy('returns');
  const newReturnLabel = useBusinessTerm('actions.newReturn');
  const [showHistoricalReconciliation, setShowHistoricalReconciliation] = useState(false);
  const navigate = useNavigate();
  const recipeService = useMemo(() => new RestaurantRecipeService(), []);
  /** Shown after a return is saved: the restaurant invoice has recipe ingredients that can be put back into stock. */
  const [restoreBanner, setRestoreBanner] = useState<{ orderId: string; orderNumber: string | null; restorableLines: number; invoiceNumber: string } | null>(null);

  const [docPreview, setDocPreview] = useState<{
    title: string;
    subtitle?: string;
    fileName: string;
    html: string;
    excel?: () => void;
  } | null>(null);
  const [returns, setReturns] = useState<ReturnRow[]>([]);
  const [stats, setStats] = useState<ReturnStats | null>(null);
  const [invoices, setInvoices] = useState<(SalesInvoice & { customerName?: string })[]>([]);
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [invoiceId, setInvoiceId] = useState('');
  const [invoiceInfo, setInvoiceInfo] = useState<(SalesInvoice & { customerName?: string }) | null>(null);
  const [refundCash, setRefundCash] = useState(true);
  const [refundMethod, setRefundMethod] = useState<RefundMethod>('CASH');
  const [refundBankAccountId, setRefundBankAccountId] = useState('');
  const [bankAccounts, setBankAccounts] = useState<BankAccount[]>([]);
  const [lines, setLines] = useState<ReturnLine[]>([]);
  const [soldSerials, setSoldSerials] = useState<Record<string, ProductSerial[]>>({});
  const [topReasons, setTopReasons] = useState<{ reason: string; count: number; amount: number }[]>([]);

  // Exchange (swap) state
  const [exchangeMode, setExchangeMode] = useState(false);
  const [newItems, setNewItems] = useState<{ productId: string; productName: string; quantityM2: number; unitPrice: number; boxesCount: number }[]>([]);
  const [newSearch, setNewSearch] = useState('');
  const [newResults, setNewResults] = useState<Product[]>([]);
  const [newQty, setNewQty] = useState<number>(1);
  const [selectedNewProduct, setSelectedNewProduct] = useState<Product | null>(null);

  const [detail, setDetail] = useState<ReturnDetail | null>(null);
  const [operationalFields, setOperationalFields] = useState<OperationalFieldDefinition[]>([]);
  const [operationalFieldValues, setOperationalFieldValues] = useState<Record<string, string>>({});
  const [valuesByReturn, setValuesByReturn] = useState<Record<string, Record<string, string>>>({});
  const [fieldFilters, setFieldFilters] = useState<OperationalFieldFilters>({});

  useEffect(() => {
    try {
      const accounts = financeService.getBankAccounts().filter((account) => account.isActive);
      setBankAccounts(accounts);
      setRefundBankAccountId(accounts[0]?.id || '');
    } catch { setBankAccounts([]); }
  }, [financeService]);

  useEffect(() => {
    if (!exchangeMode || !newSearch.trim()) { setNewResults([]); return; }
    const r = productService.getAllProducts(newSearch.trim());
    setNewResults(r.slice(0, 8));
  }, [exchangeMode, newSearch, productService]);

  const load = useCallback(() => {
    setLoading(true);
    (async () => {
      try {
        const [currentReturns, statsResult, reasons] = await Promise.all([
          service.getReturnsAsync(search, dateFrom || undefined, dateTo || undefined),
          service.getReturnsStatsAsync(),
          service.getTopReturnReasonsAsync(4),
        ]);
        setOperationalFields(fieldService.getDefinitions('sales_returns'));
        const fieldValues = fieldService.getRecordValuesForRecords('sales_returns', currentReturns.map((item) => item.id));
        setValuesByReturn(fieldValues);
        setReturns(currentReturns.filter((item) => matchesOperationalFieldFilters(item.id, fieldValues, fieldFilters)));
        setStats(statsResult);
        setTopReasons(reasons);
        setError(null);
      } catch (e: any) {
        setError(e?.message || ret.toastLoadError);
      } finally {
        setLoading(false);
      }
    })();
  }, [dateFrom, dateTo, search, service, fieldService, fieldFilters, ret.toastLoadError]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { setPage(1); }, [search, dateFrom, dateTo]);

  const totalPages = Math.max(1, Math.ceil(returns.length / PAGE_SIZE));
  const pageItems = returns.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const pickInvoice = useCallback((id: string) => {
    setInvoiceId(id);
    if (!id) { setLines([]); setInvoiceInfo(null); setSoldSerials({}); return; }
    const inv = service.getInvoiceById(id);
    setInvoiceInfo(inv);
    if (!inv) { setLines([]); return; }
    const returnable = service.getReturnableItems(id);
    const mapped = returnable.map((r) => ({
      ...r,
      quantityM2: 0,
      reason: '',
      entryUnit: r.baseUnit || 'M2',
      disposition: r.defaultDisposition || 'RESTOCK',
      serialNumbers: [] as string[],
    }));
    setLines(mapped);
    // Serial-tracked lines: preload the sold-but-not-yet-returned serials so the
    // cashier picks exactly which units come back.
    const serialMap: Record<string, ProductSerial[]> = {};
    for (const l of mapped) {
      if (!l.trackSerials) continue;
      try {
        serialMap[l.invoiceItemId] = serialService.getSoldSerialsForInvoiceItem(l.invoiceItemId);
      } catch {
        serialMap[l.invoiceItemId] = [];
      }
    }
    setSoldSerials(serialMap);
  }, [service, serialService]);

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
          ? cashierService.getActiveShift(AuthService.getCurrentUser()?.id, invoiceInfo?.branchId)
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

  const doExport = (_kind: 'excel' | 'pdf') => {
    const options = {
      title: ret.exportTitle,
      subtitle: salesTpl(ret.exportSubtitleTemplate, { count: returns.length, net: fmt(stats?.totalAmount ?? 0), tax: fmt(stats?.taxAmount ?? 0), gross: fmt(stats?.grossAmount ?? 0), unrecorded: stats?.returnsWithoutRecordedTax ?? 0 }),
      columns: [
        { key: 'returnNumber', label: ret.colNumber },
        { key: 'invoiceNumber', label: ret.colInvoice },
        { key: 'customerName', label: ret.colCustomer },
        { key: 'date', label: ret.colDate },
        { key: 'reason', label: ret.colReason },
        { key: 'totalAmount', label: ret.colNet },
        { key: 'returnTaxAmount', label: ret.colTax },
        { key: 'grossAmount', label: ret.colGross },
        { key: 'refundedAmount', label: ret.colRefund },
        { key: 'remainingToBalance', label: ret.balanceLabel },
        { key: 'refundMethod', label: ret.refundMethodLabel },
        ...operationalFields.map((field) => ({ key: field.name, label: field.name })),
      ],
      rows: returns.map((r) => ({
        returnNumber: r.returnNumber, invoiceNumber: r.invoiceNumber || r.originalInvoiceNumber,
        customerName: r.customerName, date: r.date, reason: r.reason,
        totalAmount: r.totalAmount, returnTaxAmount: r.returnTaxAmount ?? null,
        grossAmount: r.returnTaxAmount == null ? null : Number(r.totalAmount) + Number(r.returnTaxAmount),
        refundedAmount: r.refundedAmount, remainingToBalance: r.remainingToBalance,
        refundMethod: refundMethodLabel(r.refundMethod),
        ...(fieldService.getRecordValuesForExport('sales_returns', [r.id])[r.id] || {}),
      })),
      fileName: 'sales-returns',
      permission: 'returns.export',
    };
    setDocPreview({
      title: ret.exportPreviewTitle,
      subtitle: options.subtitle,
      fileName: options.fileName,
      html: buildExportHtml(options),
      excel: () => exportToExcel(options),
    });
  };

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <div className="bg-surface border-b border-line px-6 pt-4">
        <PageHeader
          icon={<RotateCcw className="w-5 h-5" />}
          title={pageCopy?.title || 'مرتجع مبيعات المعرض'}
          description={pageCopy?.description || 'تسجيل المرتجعات، إرجاع البضاعة للمخزن، وتحديث الأثر المالي ورصيد العميل'}
          actions={<>
            <button onClick={() => doExport('excel')} className="flex items-center gap-1.5 px-3 py-2 bg-surface border border-line hover:bg-surface-muted text-ink rounded-xl text-xs font-bold"><FileSpreadsheet className="w-4 h-4 text-success" /> جدول بيانات</button>
            <button onClick={() => doExport('pdf')} className="flex items-center gap-1.5 px-3 py-2 bg-surface border border-line hover:bg-surface-muted text-ink rounded-xl text-xs font-bold"><FileDown className="w-4 h-4 text-danger" /> مستند</button>
            {canRefund && (
              <button onClick={() => openModal()} className="flex items-center gap-2 px-4 py-2 bg-danger hover:bg-danger text-white rounded-xl text-sm font-bold transition"><Plus className="w-4 h-4" /> {newReturnLabel}</button>
            )}
            {canApproveReturn && (
              <button
                onClick={() => setShowHistoricalReconciliation((value) => !value)}
                className="flex items-center gap-2 rounded-xl border border-warning bg-warning-soft px-4 py-2 text-xs font-bold text-warning hover:bg-warning-soft"
              >
                {ret.reconciliationButton}
              </button>
            )}
          </>}
        />
      </div>

      {restoreBanner && (
        <div role="status" className="mx-4 mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-soft p-3 text-xs text-ink">
          <span>
            {(() => {
              const [pre, post] = salesTpl(ret.restoreBannerTemplate, { invoice: '', lines: restoreBanner.restorableLines }).split('');
              return <>{pre}<b>{restoreBanner.invoiceNumber}</b>{post}</>;
            })()}
          </span>
          <span className="flex gap-2">
            <button onClick={() => navigate(`/restaurant/orders?order=${restoreBanner.orderId}`)} className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white">{salesTpl(ret.restoreBannerOpenTemplate, { number: restoreBanner.orderNumber ?? '' })}</button>
            <button onClick={() => setRestoreBanner(null)} className="rounded-lg border border-line bg-surface px-3 py-1.5 font-bold">{ret.restoreIgnoreLabel}</button>
          </span>
        </div>
      )}

      <div className="p-4 bg-surface border-b border-line space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
          <Stat label={ret.statTotal} value={String(stats?.count ?? 0)} icon={RotateCcw} tone="text-ink bg-surface-muted border-line" />
          <Stat label={ret.statNet} value={fmt(stats?.totalAmount ?? 0)} icon={TrendingDown} tone="text-danger bg-danger-soft border-danger-border" />
          <Stat label={ret.statTax} value={fmt(stats?.taxAmount ?? 0)} icon={TrendingDown} tone="text-warning bg-warning-soft border-warning-border" />
          <Stat label={ret.statGross} value={fmt(stats?.grossAmount ?? 0)} icon={TrendingDown} tone="text-danger bg-danger-soft border-danger-border" />
          <Stat label={ret.statCashRefunded} value={fmt(stats?.cashRefunded ?? 0)} icon={Banknote} tone="text-warning bg-warning-soft border-warning-border" />
          <Stat label={ret.statCredited} value={fmt(stats?.creditedToBalance ?? 0)} icon={Wallet} tone="text-primary bg-accent-soft border-accent-border" />
          <Stat label={ret.statToday} value={`${stats?.todayCount ?? 0} • ${fmt(stats?.todayAmount ?? 0)} / ${fmt(stats?.todayTaxAmount ?? 0)} / ${fmt(stats?.todayGrossAmount ?? 0)}`} icon={CheckCircle2} tone="text-success bg-success-soft border-success-border" />
        </div>
        {!!stats?.returnsWithoutRecordedTax && (
          <p className="text-[11px] font-semibold text-warning">
            {salesTpl(ret.taxWarningTemplate, { count: stats.returnsWithoutRecordedTax })}
          </p>
        )}

        {topReasons.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-bold text-muted">{ret.topReasonsLabel}</span>
            {topReasons.map((r) => (
              <span key={r.reason} className="text-[10px] font-bold px-2 py-1 rounded-lg bg-danger-soft border border-danger-border text-danger">
                {r.reason} <span className="text-danger">×{r.count}</span> — {ret.reasonsNetLabel} {fmt(r.amount)}
              </span>
            ))}
          </div>
        )}

        <div className="flex flex-col xl:flex-row gap-2">
          <div className="relative flex-1">
            <Search className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted" />
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={ret.searchPlaceholder} className="w-full pl-4 pr-10 py-2 bg-surface-muted border border-line rounded-xl text-xs font-medium focus:outline-none focus:border-danger" />
          </div>
          <OperationalFieldsFilter fields={operationalFields} values={fieldFilters} onChange={setFieldFilters} />
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1.5 bg-surface-muted border border-line rounded-xl px-2 py-1.5">
              <Calendar className="w-3.5 h-3.5 text-muted" />
              <input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} className="bg-transparent text-[11px] font-bold outline-none" />
              <span className="text-muted">—</span>
              <input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} className="bg-transparent text-[11px] font-bold outline-none" />
            </div>
            <button onClick={load} className="p-2 bg-surface-muted border border-line rounded-xl text-ink-secondary hover:bg-surface-sunken" title={c.refreshTitle}><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {showHistoricalReconciliation && canApproveReturn && <HistoricalReturnReconciliationPanel />}
        {error && <div className="mb-3 px-4 py-2.5 rounded-xl bg-danger-soft border border-danger-border text-danger text-xs font-semibold">{error}</div>}
        {loading ? <div className="py-16 flex justify-center"><Loader2 className="w-7 h-7 animate-spin text-danger" /></div> : (
          <>
            <div className="bg-surface border border-line rounded-2xl overflow-x-auto shadow-sm">
              <DataTable
                            ariaLabel={ret.exportTitle}
                            rows={pageItems}
                            rowKey={(r) => r.id}
                            minWidth={820}
                            columns={[
                              { key: 'num', header: ret.colNumber, render: (r) => <span className="font-mono font-bold text-danger">{r.returnNumber}</span> },
                              { key: 'invoice', header: ret.colInvoice, render: (r) => <span className="font-mono text-ink">{r.invoiceNumber || r.originalInvoiceNumber}</span> },
                              { key: 'customer', header: ret.colCustomer, render: (r) => <span className="font-bold text-ink">{r.customerName}</span> },
                              { key: 'date', header: ret.colDate, render: (r) => <span className="inline-flex items-center gap-1 text-ink-secondary"><Calendar className="w-3 h-3" />{r.date || '—'}</span> },
                              { key: 'reason', header: ret.colReason, render: (r) => <span className="text-muted max-w-[200px] truncate block">{r.reason}</span> },
                              { key: 'net', header: ret.colNet, render: (r) => <span className="font-black text-danger">{fmt(r.totalAmount)}</span> },
                              { key: 'tax', header: ret.colTax, render: (r) => <span className="text-warning">{r.returnTaxAmount == null ? ret.taxUnrecorded : fmt(r.returnTaxAmount)}</span> },
                              { key: 'gross', header: ret.colGross, render: (r) => <span className="font-bold text-danger">{r.returnTaxAmount == null ? ret.grossUnknown : fmt(Number(r.totalAmount) + Number(r.returnTaxAmount))}</span> },
                              {
                                key: 'refund', header: ret.colRefund,
                                render: (r) => (
                                  <div className="text-[10px] text-muted">
                                    <div>{ret.cashLabel}: {fmt(r.refundedAmount)}</div>
                                    <div>{ret.balanceLabel}: {fmt(r.remainingToBalance)}</div>
                                    <div className="text-[9px] font-bold text-primary mt-0.5">{refundMethodLabel(r.refundMethod)}</div>
                                  </div>
                                ),
                              },
                              ...operationalFields.map((field) => ({
                                key: `op-${field.id}`, header: field.name,
                                render: (r: (typeof pageItems)[number]) => {
                                  const raw = valuesByReturn[r.id]?.[field.id] || '';
                                  return <span className="text-ink-secondary">{field.values.find((option) => option.value === raw)?.label || raw || '—'}</span>;
                                },
                              })),
                              {
                                key: 'actions', header: ret.colActions, align: 'end',
                                render: (r) => (
                                  <div className="flex items-center gap-1 justify-end">
                                    <Btn onClick={() => setDetail(service.getReturnById(r.id))} tone="slate"><Eye className="w-3.5 h-3.5" /> {ret.actionDetails}</Btn>
                                    <Btn onClick={() => printService.printSalesReturn(service.getReturnById(r.id))} tone="slate"><Printer className="w-3.5 h-3.5" /></Btn>
                                  </div>
                                ),
                              },
                            ]}
                            emptyTitle={ret.emptyTitle}
                          />

            </div>

            {returns.length > PAGE_SIZE && (
              <div className="flex items-center justify-between mt-4 text-xs text-muted">
                <span>{salesTpl(ret.paginationTemplate, { from: (page - 1) * PAGE_SIZE + 1, to: Math.min(page * PAGE_SIZE, returns.length), total: returns.length })}</span>
                <div className="flex items-center gap-1">
                  <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronRight className="w-4 h-4" /></button>
                  <span className="px-3 font-bold">{page} / {totalPages}</span>
                  <button disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className="p-1.5 rounded-lg border border-line bg-surface disabled:opacity-40"><ChevronLeft className="w-4 h-4" /></button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {modalOpen && (
        <Modal onClose={() => setModalOpen(false)} wide>
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-black text-ink flex items-center gap-2"><RotateCcw className="w-5 h-5 text-danger" /> {newReturnLabel}</h3>
            <button onClick={() => { setModalOpen(false); setExchangeMode(false); setNewItems([]); }} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
          </div>
          <form onSubmit={submit} className="space-y-3 text-xs">
            <div>
              <label className="font-bold text-ink block mb-1">{ret.originalInvoiceLabel}</label>
              <select required value={invoiceId} onChange={(e) => pickInvoice(e.target.value)} className="w-full px-3 py-2 bg-surface-muted rounded-xl border border-line font-bold">
                <option value="">{ret.chooseInvoicePlaceholder}</option>
                {invoices.map((i) => <option key={i.id} value={i.id}>{i.invoiceNumber} — {i.customerName} — {fmt(i.totalAmount)}</option>)}
              </select>
            </div>
            <OperationalFieldsForm fields={operationalFields} values={operationalFieldValues} onChange={setOperationalFieldValues} title={ret.fieldsTitle} />

            {invoiceInfo && (() => {
              const hint = recipeService.getInvoiceRestoreHint(invoiceInfo.id);
              if (!hint) return null;
              return (
                <div className="bg-accent-soft border border-line rounded-xl p-3 text-[11px] text-ink">
                  {salesTpl(ret.restoreHintTemplate, { lines: hint.deductedLines })}
                </div>
              );
            })()}

            {invoiceInfo && lines.length === 0 && (
              <div className="bg-warning-soft border border-warning-border rounded-xl p-3 text-[11px] text-warning flex items-center gap-2"><PackageX className="w-4 h-4" /> {ret.noReturnableWarning}</div>
            )}

            {lines.length > 0 && (
              <div className="border border-line rounded-xl overflow-hidden">
                <DataTable
                                ariaLabel={ret.itemsAria}
                                rows={lines}
                                rowKey={(l) => l.invoiceItemId}
                                dense
                                columns={[
                                  {
                                    key: 'product', header: ret.colProduct,
                                    render: (l) => (
                                      <span className="font-semibold text-ink">
                                        {l.productName}
                                        <div className="text-[9px] text-muted font-normal">{l.size} • {l.grade}</div>
                                        <div className={`text-[9px] font-bold ${l.specialStockId ? 'text-warning' : 'text-primary'}`}>{l.specialStockId ? salesTpl(ret.specialStockTagTemplate, { number: l.specialNumber || l.specialStockId }) : ret.regularStockTag}</div>
                                      </span>
                                    ),
                                  },
                                  { key: 'sold', header: ret.colSold, render: (l) => <span className="font-mono">{formatProductQuantity(l.soldM2, l)}</span> },
                                  { key: 'prev', header: ret.colPrevReturned, render: (l) => <span className="font-mono text-muted">{formatProductQuantity(l.returnedM2, l)}</span> },
                                  { key: 'avail', header: ret.colReturnable, render: (l) => <span className="font-mono font-bold text-success">{formatProductQuantity(l.returnableM2, l)}</span> },
                                  { key: 'price', header: ret.colUnitPrice, render: (l) => <span className="font-mono">{round2(pricePerUnit(l.unitPrice, l.entryUnit, l))} <span className="text-[9px] text-muted">/{getUomLabel(l.entryUnit, l)}</span></span> },
                                  {
                                    key: 'qty', header: ret.colReturnQty,
                                    render: (l, idx) => l.trackSerials ? (
                                      <div className="min-w-[190px]">
                                        {(soldSerials[l.invoiceItemId] || []).length === 0 ? (
                                          <span className="text-[10px] font-bold text-warning">{ret.serialNoneText}</span>
                                        ) : (
                                          <div className="max-h-28 overflow-y-auto rounded-lg border border-line divide-y divide-line">
                                            {(soldSerials[l.invoiceItemId] || []).map((s) => {
                                              const checked = (l.serialNumbers || []).includes(s.serialNumber);
                                              return (
                                                <label key={s.id} className="flex items-center gap-1.5 px-2 py-1 text-[10px] font-mono cursor-pointer hover:bg-surface-muted">
                                                  <input
                                                    type="checkbox"
                                                    checked={checked}
                                                    onChange={() => toggleLineSerial(idx, s.serialNumber)}
                                                    className="accent-danger"
                                                  />
                                                  <span dir="ltr">{s.serialNumber}</span>
                                                </label>
                                              );
                                            })}
                                          </div>
                                        )}
                                        {(l.serialNumbers || []).length > 0 && (
                                          <div className="text-[9px] text-muted mt-1">
                                            = {formatProductQuantity(l.quantityM2, l)} ({(l.serialNumbers || []).length} {ret.serialUnitSuffix})
                                          </div>
                                        )}
                                      </div>
                                    ) : (
                                      <div>
                                        <div className="flex items-center gap-1">
                                          <input
                                            type="number"
                                            min={0}
                                            max={entryQuantity({ ...l, quantityM2: l.returnableM2 })}
                                            step={isWholeUnit(l.entryUnit, l) ? 1 : 0.01}
                                            value={l.quantityM2 > 0 ? entryQuantity(l) : ''}
                                            onChange={(e) => setEntryQuantity(idx, Number.parseFloat(e.target.value))}
                                            className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg font-mono"
                                            aria-label={salesTpl(ret.qtyAriaTemplate, { unit: getUomLabel(l.entryUnit, l) })}
                                          />
                                          {getSellableUnits(l).length > 1 && (
                                            <select
                                              value={l.entryUnit}
                                              onChange={(e) => setLine(idx, { entryUnit: e.target.value })}
                                              className="px-1 py-1 bg-surface border border-line rounded-lg text-[10px] font-bold"
                                              aria-label={salesTpl(ret.unitAriaTemplate, { product: l.productName })}
                                            >
                                              {getSellableUnits(l).map((unit) => (
                                                <option key={unit} value={unit}>{getUomLabel(unit, l)}</option>
                                              ))}
                                            </select>
                                          )}
                                        </div>
                                        {l.entryUnit !== (l.baseUnit || 'M2') && l.quantityM2 > 0 && (
                                          <div className="text-[9px] text-muted mt-1 font-normal">
                                            = {formatProductQuantity(l.quantityM2, l)}
                                          </div>
                                        )}
                                      </div>
                                    ),
                                  },
                                  { key: 'reason', header: ret.colReason, render: (l, idx) => <input list="return-reasons" value={l.reason} onChange={(e) => setLine(idx, { reason: e.target.value })} placeholder={ret.reasonPlaceholder} className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg" /> },
                                  {
                                    key: 'disposition', header: ret.colDisposition,
                                    render: (l, idx) => (
                                      <select value={l.disposition} onChange={(e) => setLine(idx, { disposition: e.target.value as ReturnLine['disposition'] })} className="w-full px-2 py-1 bg-surface-muted border border-line rounded-lg text-[10px] font-bold">
                                        <option value="RESTOCK">{ret.dispRestock}</option>
                                        {l.specialStockId && <option value="SPECIAL_STOCK">{ret.dispSpecial}</option>}
                                        <option value="QUARANTINE">{ret.dispQuarantine}</option>
                                        <option value="DAMAGED">{ret.dispDamaged}</option>
                                      </select>
                                    ),
                                  },
                                  { key: 'total', header: ret.colTotal, render: (l, idx) => <span className="font-bold text-danger">{fmt(lineReturnTotals[idx] || 0)}</span> },
                                ]}
                              />

              </div>
            )}

            <div className="flex items-center gap-2 bg-accent-soft border border-accent-border rounded-xl px-3 py-2">
              <input type="checkbox" id="exchange-mode" checked={exchangeMode} onChange={(e) => { setExchangeMode(e.target.checked); if (!e.target.checked) setNewItems([]); }} />
              <label htmlFor="exchange-mode" className="text-xs font-bold text-primary cursor-pointer">{ret.exchangeLabel}</label>
            </div>

            {exchangeMode && (
              <div className="border border-accent-border rounded-xl p-3 space-y-2 bg-accent-soft/50">
                <div className="flex gap-2">
                  <input value={newSearch} onChange={(e) => setNewSearch(e.target.value)} placeholder={ret.exchangeSearchPlaceholder} className="flex-1 px-3 py-2 bg-surface border border-line rounded-xl text-xs" />
                  <input type="number" min={1} step={1} value={newQty} onChange={(e) => setNewQty(Number.parseFloat(e.target.value) || 1)} className="w-20 px-2 py-2 bg-surface border border-line rounded-xl text-xs" placeholder={ret.exchangeQtyPlaceholder} />
                </div>
                {newResults.length > 0 && (
                  <div className="bg-surface border border-line rounded-xl max-h-40 overflow-y-auto">
                    {newResults.map((p) => (
                      <button key={p.id} type="button" onClick={() => { setSelectedNewProduct(p); setNewSearch(p.name); setNewResults([]); }} className="w-full text-right px-3 py-2 hover:bg-accent-soft text-xs border-b border-line last:border-0">
                        <span className="font-bold">{p.name}</span> <span className="text-muted">— {p.sku} — {fmt(Number(p.sellingPriceM2 || 0))}</span>
                      </button>
                    ))}
                  </div>
                )}
                {selectedNewProduct && (
                  <button type="button" onClick={() => {
                    const qty = newQty > 0 ? newQty : 1;
                    const baseQty = qty; // assuming piece/box? simplify: use as M2 for now
                    setNewItems((prev) => [...prev, { productId: selectedNewProduct.id, productName: selectedNewProduct.name, quantityM2: baseQty, unitPrice: Number(selectedNewProduct.sellingPriceM2 || 0), boxesCount: 0 }]);
                    setSelectedNewProduct(null);
                    setNewSearch('');
                    setNewQty(1);
                  }} className="px-3 py-1.5 bg-primary text-white font-bold rounded-lg text-xs">{ret.exchangeAddLabel}</button>
                )}
                {newItems.length > 0 && (
                  <DataTable
                                    ariaLabel={ret.exchangeTableAria}
                                    rows={newItems.map((n, i) => ({ ...n, _i: i }))}
                                    rowKey={(n) => String(n._i)}
                                    dense
                                    columns={[
                                      { key: 'product', header: ret.exchangeColProduct, render: (n) => <span>{n.productName}</span> },
                                      { key: 'qty', header: ret.exchangeColQty, align: 'center', render: (n) => <span>{n.quantityM2}</span> },
                                      { key: 'price', header: ret.exchangeColPrice, align: 'end', render: (n) => <span className="font-bold">{fmt(n.quantityM2 * n.unitPrice)}</span> },
                                      {
                                        key: 'actions', header: '', align: 'end',
                                        render: (n, i) => <button type="button" onClick={() => setNewItems((prev) => prev.filter((_, j) => j !== i))} className="text-danger hover:text-danger"><X className="w-3 h-3" /></button>,
                                      },
                                    ]}
                                  />

                )}
              </div>
            )}

            {!exchangeMode && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div>
                <label className="font-bold text-ink block mb-1">{ret.refundMethodLabel}</label>
                <select value={refundMethod} onChange={(e) => setRefundMethod(e.target.value as RefundMethod)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl font-bold">
                  {REFUND_METHODS.map((m) => <option key={m.value} value={m.value}>{refundMethodLongLabel(m.value)}</option>)}
                </select>
              </div>
              {refundMethod === 'BANK_TRANSFER' && (
                <div>
                  <label className="font-bold text-ink block mb-1">{ret.bankAccountLabel}</label>
                  <select required value={refundBankAccountId} onChange={(event) => setRefundBankAccountId(event.target.value)} className="w-full px-3 py-2 bg-surface-muted border border-line rounded-xl font-bold">
                    <option value="">{ret.bankAccountPlaceholder}</option>
                    {bankAccounts.map((account) => <option key={account.id} value={account.id}>{account.accountName} — {account.bankName}</option>)}
                  </select>
                  {bankAccounts.length === 0 && <p className="mt-1 text-xs text-danger">{ret.noBankAccounts}</p>}
                </div>
              )}
              <div className="bg-surface-muted border border-line rounded-xl px-3 py-2 text-[10px] text-muted self-end">
                {ret.refundPreviewCash}: <b className="text-warning">{fmt(refundPreview.cash)}</b> • {ret.refundPreviewBalance}: <b className="text-primary">{fmt(refundPreview.balance)}</b>
                <div className="mt-0.5 text-[9px] text-muted">{ret.refundPreviewHint}</div>
              </div>
            </div>
            )}
            <datalist id="return-reasons">
              {ret.returnReasons.map((reason) => <option key={reason} value={reason} />)}
            </datalist>

            <div className="flex items-center justify-between bg-danger-soft border border-danger-border rounded-xl px-4 py-3">
              <span className="text-xs font-bold text-danger flex items-center gap-1"><AlertTriangle className="w-4 h-4" /> {ret.totalBreakdownLabel}</span>
              <span className="text-lg font-black text-danger">{fmt(total)} + {fmt(returnTax)} = {fmt(totalIncludingTax)}</span>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-line">
              <button type="button" onClick={() => { setModalOpen(false); setExchangeMode(false); setNewItems([]); }} className="px-4 py-2 bg-surface-sunken text-ink font-bold rounded-xl">إلغاء</button>
              <button type="submit" disabled={saving} className="px-5 py-2 bg-danger hover:bg-danger text-white font-bold rounded-xl flex items-center gap-2">{saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />} <FileText className="w-3.5 h-3.5" /> {exchangeMode ? ret.submitExchangeLabel : ret.submitReturnLabel}</button>
            </div>
          </form>
        </Modal>
      )}

      {detail && (
        <Modal onClose={() => setDetail(null)} wide>
          <div className="flex items-start justify-between mb-4">
            <div>
              <h3 className="text-base font-black text-ink">{salesTpl(ret.detailTitleTemplate, { number: detail.returnNumber })}</h3>
              <p className="text-[11px] text-muted mt-1">{ret.detailOriginalInvoiceLabel}: {detail.invoiceNumber || detail.originalInvoiceNumber} • {detail.date}</p>
            </div>
            <button onClick={() => setDetail(null)} className="p-1.5 rounded-lg text-muted hover:bg-surface-sunken"><X className="w-4 h-4" /></button>
          </div>
          {(() => {
            const hint = recipeService.getInvoiceRestoreHint(detail.originalInvoiceId);
            if (!hint || hint.restorableLines === 0) return null;
            return (
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning-border bg-warning-soft p-3 text-xs">
                <span>{salesTpl(ret.restoreOpenOrderTemplate, { lines: hint.restorableLines })}</span>
                <button onClick={() => navigate(`/restaurant/orders?order=${hint.orderId}`)} className="rounded-lg bg-primary px-3 py-1.5 font-bold text-white">{salesTpl(ret.restoreBannerOpenTemplate, { number: hint.orderNumber ?? '' })}</button>
              </div>
            );
          })()}
          <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-4 gap-3 mb-4">
            <Info label={ret.detailInfoCustomer} value={detail.customerName || '—'} />
            <Info label={ret.detailInfoNet} value={fmt(detail.totalAmount)} />
            <Info label={ret.detailInfoTax} value={detail.returnTaxAmount == null ? ret.taxUnrecordedLong : fmt(detail.returnTaxAmount)} />
            <Info label={ret.detailInfoGross} value={detail.returnTaxAmount == null ? ret.grossUnknownLong : fmt(Number(detail.totalAmount) + Number(detail.returnTaxAmount))} />
            <Info label={ret.detailInfoCashBalance} value={`${fmt(detail.refundedAmount)} / ${fmt(detail.remainingToBalance)}`} />
            <Info label={ret.detailInfoRefundMethod} value={refundMethodLabel(detail.refundMethod)} />
          </div>
          {detail.reason && <div className="bg-danger-soft border border-danger-border rounded-xl p-3 text-[11px] text-danger mb-4"><b>{ret.detailReasonPrefix}:</b> {detail.reason}</div>}
          <div className="mb-4 space-y-2">
            <OperationalFieldsSummary fields={operationalFields} values={fieldService.getRecordValues('sales_returns', detail.id)} />
            <OperationalFieldsRecordEditor recordLabel={detail.returnNumber} fields={operationalFields} initialValues={fieldService.getRecordValues('sales_returns', detail.id)} canEdit={canRefund} onSave={async (values) => {
              await routeCall('operationalFields.setRecordValues', fieldService, 'setRecordValues', ['sales_returns', detail.id, values, 'update']);
              setValuesByReturn((previous) => ({ ...previous, [detail.id]: values }));
            }} />
          </div>
          <div className="border border-line rounded-xl overflow-x-auto mb-4">
            <DataTable
                          ariaLabel={ret.detailItemsAria}
                          rows={detail.items || []}
                          rowKey={(i) => i.id}
                          minWidth={520}
                          dense
                          columns={[
                            {
                              key: 'product', header: ret.colProduct,
                              render: (i) => (
                                <span className="font-bold text-ink">
                                  {i.productName}
                                  <div className="text-[9px] text-muted font-normal">{i.grade}</div>
                                </span>
                              ),
                            },
                            { key: 'qty', header: ret.colReturnQty, render: (i) => <span className="font-mono">{formatProductQuantity(Number(i.quantityM2), i)}</span> },
                            { key: 'boxes', header: ret.colBoxes, render: (i) => <span className="font-mono">{i.boxesCount}</span> },
                            { key: 'price', header: ret.colUnitPrice, render: (i) => <span className="font-mono">{fmt(i.unitPrice)}</span> },
                            { key: 'total', header: ret.colTotal, render: (i) => <span className="font-bold">{fmt(i.totalRefund)}</span> },
                          ]}
                        />

          </div>
          <div className="flex justify-end pt-3 border-t border-line">
            <button onClick={() => printService.printSalesReturn(detail)} className="px-3 py-2 bg-surface-sunken hover:bg-surface-sunken text-ink rounded-xl text-xs font-bold flex items-center gap-1.5"><Printer className="w-3.5 h-3.5" /> {ret.detailPrintLabel}</button>
          </div>
        </Modal>
      )}

      {docPreview && (
        <DocumentPreviewModal
          title={docPreview.title}
          subtitle={docPreview.subtitle}
          fileName={docPreview.fileName}
          html={docPreview.html}
          onClose={() => setDocPreview(null)}
          onDownloadExcel={docPreview.excel}
        />
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: string; icon: React.ElementType; tone: string }> = ({ label, value, icon: Icon, tone }) => (
  <div className={`rounded-xl border px-3 py-2.5 ${tone}`}>
    <div className="flex items-center justify-between gap-2"><span className="text-[10px] font-bold opacity-80">{label}</span><Icon className="w-4 h-4 opacity-70" /></div>
    <div className="text-sm font-black mt-1 truncate">{value}</div>
  </div>
);

const Btn: React.FC<{ onClick: () => void; tone: 'slate'; children: React.ReactNode }> = ({ onClick, tone, children }) => {
  const styles: Record<string, string> = { slate: 'bg-surface-sunken hover:bg-surface-sunken text-ink border-line' };
  return <button onClick={onClick} className={`px-3 py-1.5 border rounded-xl text-xs font-bold flex items-center gap-1.5 transition ${styles[tone]}`}>{children}</button>;
};

const Modal: React.FC<{ children: React.ReactNode; onClose: () => void; wide?: boolean }> = ({ children, onClose, wide }) => (
  <div className="fixed inset-0 bg-primary/50 backdrop-blur-sm flex items-center justify-center z-50 p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
    <div className={`bg-surface rounded-2xl border border-line shadow-2xl w-full ${wide ? 'max-w-5xl' : 'max-w-lg'} p-6 max-h-[92vh] overflow-y-auto`}>{children}</div>
  </div>
);

const Info: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="bg-surface-muted border border-line rounded-xl p-3">
    <div className="text-[10px] font-bold text-muted">{label}</div>
    <div className="text-xs font-black text-ink mt-0.5">{value}</div>
  </div>
);
