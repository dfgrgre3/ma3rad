import React, { useState, useEffect } from 'react';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';
import { branchAccess } from '../../../services/domains/inventory-count/branchAccess';
import { loadBranchCountSessions, loadCountProducts, loadCountSessionItems, loadCountWarehouses } from '../../../services/domains/inventory-count/countSessionData';
import { approveCountSession, cancelCountSession, rejectCountSession, saveCountDraft, startCountSession, submitCountSession } from '../../../services/domains/inventory-count/countSessionService';
import { countCountedItems, countVarianceItems, filterCountSessions, getVisibleCountItems } from './helpers';
import { InventoryCountHeader } from './InventoryCountHeader';
import { CountSessionsToolbar } from './CountSessionsToolbar';
import { CountSessionsTable } from './CountSessionsTable';
import { StartCountSessionModal } from './StartCountSessionModal';
import { SessionCountModal } from './SessionCountModal';
import type { CountItem, CountProductOption, CountSession, CountType, WarehouseOption } from '../../../types/inventory/countSessions';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';

import { useToast } from '../../../components/ui/Toast';
export { loadBranchCountSessions } from '../../../services/domains/inventory-count/countSessionData';

export const InventoryCountPage: React.FC = () => {
  const pc = useProductsActivityCopy();
  const toast = useToast();
  // قيود أقسام الجرد من المنصة المركزية — جلسات/أصناف/فروقات.
  const pageAccess = usePageAccess('/inventory/counts');
  const canViewSessions = pageAccess.allows('ui.inventory.counts.section.sessions.view');
  const canViewItems = pageAccess.allows('ui.inventory.counts.section.items.view');
  const canViewDifferences = pageAccess.allows('ui.inventory.counts.section.differences.view');
  const [sessions, setSessions] = useState<CountSession[]>([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  // Modals state
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showSessionModal, setShowSessionModal] = useState(false);
  const [activeSession, setActiveSession] = useState<CountSession | null>(null);
  const [sessionItems, setSessionItems] = useState<CountItem[]>([]);

  // Form states
  const [warehouses, setWarehouses] = useState<WarehouseOption[]>([]);
  const [selectedWarehouseId, setSelectedWarehouseId] = useState('');
  const [countType, setCountType] = useState<CountType>('FULL');
  const [isBlindCount, setIsBlindCount] = useState(false);
  const [products, setProducts] = useState<CountProductOption[]>([]);
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductIds, setSelectedProductIds] = useState<string[]>([]);
  const [notes, setNotes] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [itemSearch, setItemSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');

  useEffect(() => {
    loadSessions();
    loadWarehouses();
  }, []);

  const loadSessions = () => {
    setLoading(true);
    try {
      setSessions(loadBranchCountSessions());
    } catch (e) {
      console.error('Error loading sessions:', e);
    } finally {
      setLoading(false);
    }
  };

  const loadWarehouses = () => {
    try {
      const rows = loadCountWarehouses();
      setWarehouses(rows);
      if (rows.length > 0) setSelectedWarehouseId(rows[0].id);
    } catch (e) {
      console.error(e);
    }
  };

  const loadProducts = (warehouseId = selectedWarehouseId) => {
    if (!warehouseId) return;
    try {
      setProducts(loadCountProducts(warehouseId));
    } catch (e) {
      console.error('Error loading products for count:', e);
    }
  };

  const handleStartSession = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    try {
      PermissionService.require(AuthService.requireAuth(), 'ui.inventory.counts.count');
    } catch (error: any) {
      setErrorMsg(error?.message || pc.cntErrNoPerm);
      return;
    }

    if (!selectedWarehouseId) {
      setErrorMsg(pc.cntErrSelectWarehouse);
      return;
    }

    try {
      branchAccess.requireWarehouseAccess(selectedWarehouseId);
    } catch (error: any) {
      setErrorMsg(error?.message || pc.cntErrWarehouseAccess);
      return;
    }

    if (countType !== 'FULL' && selectedProductIds.length === 0) {
      setErrorMsg(pc.cntErrSelectItem);
      return;
    }

    try {
      await startCountSession({
        warehouseId: selectedWarehouseId,
        countType,
        selectedProductIds,
        isBlindCount,
        notes,
      });

      setShowCreateModal(false);
      setNotes('');
      loadSessions();
    } catch (err: any) {
      console.error(err);
      setErrorMsg(prodTpl(pc.cntErrStartTemplate, { error: err.message }));
    }
  };

  const handleOpenSession = (session: CountSession) => {
    if (!canViewItems) {
      toast.warning(pc.cntToastViewDisabled);
      return;
    }
    try {
      const items = loadCountSessionItems(session);
      setActiveSession(session);
      setSessionItems(items);
      setItemSearch('');
      setShowSessionModal(true);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? e.message : pc.cntToastOpenError);
    }
  };

  const handleItemCountChange = (index: number, valStr: string) => {
    const next = [...sessionItems];
    const val = valStr === '' ? null : Number.parseFloat(valStr);
    next[index].countedQuantityM2 = val;

    if (val !== null) {
      const variance = Number((val - next[index].systemQuantityM2).toFixed(3));
      next[index].varianceM2 = variance;
      next[index].varianceValue = Number((variance * next[index].unitCost).toFixed(2));
    } else {
      next[index].varianceM2 = 0;
      next[index].varianceValue = 0;
    }

    setSessionItems(next);
  };

  const handleItemNoteChange = (index: number, value: string) => {
    const next = [...sessionItems];
    next[index] = { ...next[index], notes: value };
    setSessionItems(next);
  };

  const handleItemDiscrepancyReasonChange = (index: number, value: string) => {
    const next = [...sessionItems];
    next[index] = { ...next[index], discrepancyReason: value };
    setSessionItems(next);
  };

  const handleSaveDraft = async () => {
    if (!activeSession) return;
    try {
      await saveCountDraft(activeSession, sessionItems);
      toast.success(pc.cntToastDraftSaved);
    } catch (e) {
      console.error(e);
      toast.error(e instanceof Error ? prodTpl(pc.cntToastDraftFailTemplate, { error: e.message }) : pc.cntToastDraftFailFallback);
    }
  };

  const handlePostSession = async () => {
    if (!activeSession) return;
    try {
      await submitCountSession(activeSession, sessionItems);
      setShowSessionModal(false);
      loadSessions();
    } catch (e: any) {
      console.error(e);
      toast.error(prodTpl(pc.cntToastSubmitFailTemplate, { error: e.message }));
    }
  };

  const handleApproveSession = async () => {
    if (!activeSession) return;
    try {
      await approveCountSession(activeSession);
      setShowSessionModal(false);
      loadSessions();
    } catch (error: any) { toast.error(error?.message || pc.cntToastApproveFail); }
  };

  const handleRejectSession = async () => {
    if (!activeSession) return;
    const reason = prompt(pc.cntRejectPrompt);
    if (!reason) return;
    try {
      await rejectCountSession(activeSession, reason);
      setShowSessionModal(false);
      loadSessions();
    } catch (error: any) { toast.error(error?.message || pc.cntToastRejectFail); }
  };

  const handleCancelSession = async () => {
    if (!activeSession || !confirm(pc.cntCancelConfirm)) return;
    try {
      await cancelCountSession(activeSession);
      setShowSessionModal(false);
      loadSessions();
    } catch (error: any) {
      toast.error(error?.message || pc.cntToastCancelFail);
    }
  };

  const handleWarehouseChange = (warehouseId: string) => {
    setSelectedWarehouseId(warehouseId);
    setSelectedProductIds([]);
    loadProducts(warehouseId);
  };

  const handleToggleProduct = (productId: string) => {
    setSelectedProductIds(current => current.includes(productId)
      ? current.filter(id => id !== productId)
      : [...current, productId]);
  };

  const filtered = filterCountSessions(sessions, statusFilter, search);
  const visibleSessionItems = getVisibleCountItems(sessionItems, itemSearch);
  const countedItems = countCountedItems(sessionItems);
  const varianceItems = countVarianceItems(sessionItems);

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      {/* Header */}
      <InventoryCountHeader
        pc={pc}
        canCreate={canViewSessions}
        onCreateSession={() => { setErrorMsg(''); setSelectedProductIds([]); setProductSearch(''); loadProducts(); setShowCreateModal(true); }}
      />

      {/* Toolbar */}
      {canViewSessions && (
      <CountSessionsToolbar
        pc={pc}
        search={search}
        onSearchChange={setSearch}
        statusFilter={statusFilter}
        onStatusFilterChange={setStatusFilter}
      />
      )}

      {/* Table Content */}
      {canViewSessions && (
      <div className="flex-1 overflow-auto p-6">
        <CountSessionsTable
          pc={pc}
          loading={loading}
          sessions={filtered}
          onOpenSession={handleOpenSession}
        />
      </div>
      )}

      {/* Start Session Modal */}
      {showCreateModal && (
        <StartCountSessionModal
          pc={pc}
          errorMsg={errorMsg}
          warehouses={warehouses}
          selectedWarehouseId={selectedWarehouseId}
          onWarehouseChange={handleWarehouseChange}
          notes={notes}
          onNotesChange={setNotes}
          countType={countType}
          onCountTypeChange={setCountType}
          isBlindCount={isBlindCount}
          onBlindCountChange={setIsBlindCount}
          products={products}
          productSearch={productSearch}
          onProductSearchChange={setProductSearch}
          selectedProductIds={selectedProductIds}
          onToggleProduct={handleToggleProduct}
          onSubmit={handleStartSession}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {/* Session Counting & View Modal */}
      {showSessionModal && activeSession && (
        <SessionCountModal
          pc={pc}
          session={activeSession}
          items={sessionItems}
          visibleItems={visibleSessionItems}
          itemSearch={itemSearch}
          onItemSearchChange={setItemSearch}
          countedItems={countedItems}
          varianceItems={varianceItems}
          onCountChange={handleItemCountChange}
          onDiscrepancyReasonChange={handleItemDiscrepancyReasonChange}
          onNoteChange={handleItemNoteChange}
          onSaveDraft={handleSaveDraft}
          onPost={handlePostSession}
          canApprove={PermissionService.can(AuthService.getCurrentUser(), 'ui.inventory.counts.approve')}
          canViewDifferences={canViewDifferences}
          onApprove={handleApproveSession}
          onReject={handleRejectSession}
          onCancelSession={handleCancelSession}
          onClose={() => setShowSessionModal(false)}
        />
      )}
    </div>
  );
};
