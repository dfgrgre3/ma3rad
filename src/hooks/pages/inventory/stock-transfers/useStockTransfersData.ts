import { useState, useEffect, useCallback } from 'react';
import { InventoryService } from '../../../../services/domains/inventory/InventoryService';
import { ProductService } from '../../../../services/domains/products/ProductService';
import { AuthService } from '../../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../../services/domains/auth/PermissionService';
import { Warehouse } from '../../../../types';
import { useToast } from '../../../../components/ui/Toast';
import { buildTransferSummaryFields, groupSummaryByWarehouse } from '../../../../pages/inventory/stock-transfers/components/helpers';
import type { StockTransferTab } from '../../../../types/inventory/stockTransfers';

const inventoryService = new InventoryService();
const productService = new ProductService();

// حالات نهائية لا تظهر في جدول "قيد التنفيذ" — تُعرض في سجل التحويلات.
const TERMINAL_TRANSFER_STATUSES = new Set(['RECEIVED_FULL', 'COMPLETED', 'REJECTED']);

export function useStockTransfersData() {
  const toast = useToast();
  const [activeTab, setActiveTab] = useState<StockTransferTab>('workflow');
  const [transfers, setTransfers] = useState<any[]>([]);
  const [workflowTransfers, setWorkflowTransfers] = useState<any[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [allProducts, setAllProducts] = useState<any[]>([]);
  const [warehouseSummary, setWarehouseSummary] = useState<any[]>([]);
  const [selectedWarehouse, setSelectedWarehouse] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [interSiteOnly, setInterSiteOnly] = useState(false);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [loading, setLoading] = useState(true);

  const loadData = useCallback(() => {
    setLoading(true);
    try {
      const whs = inventoryService.getAllWarehouses();
      setWarehouses(whs);
      const canCreateTransfer = PermissionService.can(AuthService.getCurrentUser(), 'inventory.transfer');
      setAllProducts(canCreateTransfer ? productService.getAllProducts() : []);

      const wfList = inventoryService.getTransfersWithDetails(
        statusFilter === 'ALL' ? undefined : statusFilter,
        selectedWarehouse || undefined
      );
      const withSite = (t: any) => ({
        ...t,
        isInterSite: !!(t.fromSiteId && t.toSiteId && t.fromSiteId !== t.toSiteId),
      });
      setWorkflowTransfers(
        wfList
          .filter((t) => !TERMINAL_TRANSFER_STATUSES.has(t.status))
          .map((t) => ({ ...withSite(t), ...buildTransferSummaryFields(inventoryService.getTransferItems(t.id)) }))
      );

      setTransfers(
        inventoryService.getTransfersList(dateFrom || undefined, dateTo || undefined, selectedWarehouse || undefined)
          .map(withSite)
      );
      setWarehouseSummary(groupSummaryByWarehouse(inventoryService.getTransferSummaryByWarehouse()));
    } catch (e: any) {
      toast.error(e?.message || 'تعذر تحميل بيانات التحويلات.');
    } finally {
      setLoading(false);
    }
  }, [statusFilter, selectedWarehouse, dateFrom, dateTo, toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const visibleTransfers = interSiteOnly ? transfers.filter((t) => t.isInterSite) : transfers;
  const visibleWorkflow = interSiteOnly ? workflowTransfers.filter((t) => t.isInterSite) : workflowTransfers;

  return {
    activeTab,
    setActiveTab,
    transfers: visibleTransfers,
    workflowTransfers: visibleWorkflow,
    warehouses,
    allProducts,
    warehouseSummary,
    selectedWarehouse,
    setSelectedWarehouse,
    dateFrom,
    setDateFrom,
    dateTo,
    setDateTo,
    statusFilter,
    setStatusFilter,
    interSiteOnly,
    setInterSiteOnly,
    loading,
    loadData,
  };
}
