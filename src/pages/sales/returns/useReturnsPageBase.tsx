import React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useIdempotencyKey } from '../../../hooks/shared/useIdempotencyKey';
import { useActivityPageCopy, useBusinessTerm } from '../../../hooks/domains/config/useBusinessTerm';
import { useLocation, useNavigate } from 'react-router-dom';
import { SalesService, ReturnStats } from '../../../services/domains/sales/SalesService';
import { ProductSerialService } from '../../../services/domains/inventory/ProductSerialService';
import { ProductService } from '../../../services/domains/products/ProductService';
import { PrintService } from '../../../services/shared/PrintService';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { CashierService } from '../../../services/domains/finance/CashierService';
import { FinanceEnterpriseService } from '../../../services/domains/finance/FinanceEnterpriseService';
import { SalesInvoice, Product, ProductSerial } from '../../../types';
import type { BankAccount } from '../../../types/finance';
import { RestaurantRecipeService } from '../../../services/domains/restaurant/RestaurantRecipeService';
import { OperationalFieldService, type OperationalFieldDefinition } from '../../../services/domains/products/OperationalFieldService';
import { matchesOperationalFieldFilters, type OperationalFieldFilters } from '../../../components/products/OperationalFieldsFilter';
import { useToast } from '../../../components/ui/Toast';
import { useSalesActivityCopy } from '../../../hooks/pages/sales/useSalesActivityCopy';
import { type RefundMethod, type ReturnRow, type ReturnDetail, type ReturnLine, PAGE_SIZE } from './returnsHelpers';

export function useReturnsPageBase() {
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

  return {
    bankAccounts,
    c,
    canApproveReturn,
    canRefund,
    cashierService,
    copy,
    dateFrom,
    dateTo,
    detail,
    docPreview,
    error,
    exchangeMode,
    fieldFilters,
    fieldService,
    financeService,
    invoiceId,
    invoiceInfo,
    invoices,
    lines,
    load,
    loading,
    location,
    modalOpen,
    navigate,
    newItems,
    newQty,
    newResults,
    newReturnLabel,
    newSearch,
    operationalFieldValues,
    operationalFields,
    page,
    pageCopy,
    pageItems,
    pickInvoice,
    printService,
    productService,
    recipeService,
    refundBankAccountId,
    refundCash,
    refundMethod,
    refundMethodLabel,
    refundMethodLongLabel,
    restoreBanner,
    ret,
    returnIdempotency,
    returns,
    saving,
    search,
    selectedNewProduct,
    serialService,
    service,
    setBankAccounts,
    setDateFrom,
    setDateTo,
    setDetail,
    setDocPreview,
    setError,
    setExchangeMode,
    setFieldFilters,
    setInvoiceId,
    setInvoiceInfo,
    setInvoices,
    setLines,
    setLoading,
    setModalOpen,
    setNewItems,
    setNewQty,
    setNewResults,
    setNewSearch,
    setOperationalFieldValues,
    setOperationalFields,
    setPage,
    setRefundBankAccountId,
    setRefundCash,
    setRefundMethod,
    setRestoreBanner,
    setReturns,
    setSaving,
    setSearch,
    setSelectedNewProduct,
    setShowHistoricalReconciliation,
    setSoldSerials,
    setStats,
    setTopReasons,
    setValuesByReturn,
    showHistoricalReconciliation,
    soldSerials,
    stats,
    toast,
    topReasons,
    totalPages,
    valuesByReturn,
  };
}
