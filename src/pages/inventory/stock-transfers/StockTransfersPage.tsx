import React from 'react';
import { StockTransfersHeader } from './components/StockTransfersHeader';
import { WorkflowTransfersTable } from './components/WorkflowTransfersTable';
import { TransferHistoryTable } from './components/TransferHistoryTable';
import { WarehouseSummaryGrid } from './components/WarehouseSummaryGrid';
import { CreateTransferModal } from './components/CreateTransferModal';
import { ReceiveTransferModal } from './components/ReceiveTransferModal';
import { TransferDetailsModal } from './components/TransferDetailsModal';
import { useStockTransfers } from '../../../hooks/pages/inventory/stock-transfers/useStockTransfers';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { usePageAccess } from '../../../hooks/domains/licensing/usePageAccess';
import { useProductsActivityCopy } from '../../../hooks/pages/products/useProductsActivityCopy';
import { prodTpl } from '../../../config/productsActivityCopy';

export const StockTransfersPage: React.FC = () => {
  const pc = useProductsActivityCopy();
  const tpl = (t: string, vars: Record<string, string | number>) => prodTpl(t, vars);
  const actor = AuthService.getCurrentUser();
  // قيود أقسام التحويلات من المنصة المركزية — طبقة إضافية فوق صلاحيات الدور.
  const pageAccess = usePageAccess('/inventory/transfers');
  const canViewTransferList = pageAccess.allows('ui.inventory.transfers.section.list.view');
  const canManageTransferItems = pageAccess.allows('ui.inventory.transfers.section.items.manage');
  const canViewApprovals = pageAccess.allows('ui.inventory.transfers.section.approvals.view');
  const canCreateTransfer = PermissionService.can(actor, 'inventory.transfer') && canManageTransferItems;
  const canApprove = PermissionService.can(actor, 'inventory.transfer.workflow.approve') && canViewApprovals;
  const canExecute = PermissionService.can(actor, 'inventory.transfer.execute') && canViewApprovals;
  const canReceive = PermissionService.can(actor, 'inventory.transfer.receive') && canManageTransferItems;
  // ملخص أرصدة المخازن صلاحية عرض مخزون — منفصلة عن صلاحيات تنفيذ التحويلات.
  const canViewSummary = PermissionService.can(actor, 'inventory.view') && canViewTransferList;
  const {
    activeTab,
    setActiveTab,
    transfers,
    workflowTransfers,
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
    showCreateModal,
    setShowCreateModal,
    fromWhId,
    setFromWhId,
    toWhId,
    setToWhId,
    requestNotes,
    setRequestNotes,
    transferDate,
    setTransferDate,
    handleSaveDraft,
    handleSubmitDraft,
    requestItems,
    setRequestItems,
    receivingTransfer,
    setReceivingTransfer,
    receivingItems,
    receiptInputs,
    setReceiptInputs,
    detailTransfer,
    setDetailTransfer,
    detailItems,
    detailReceipts,
    detailBatches,
    openCreateModal,
    addRequestRow,
    handleRemoveItemRow,
    handleCreateSubmit,
    handleApprove,
    handlePrepare,
    handleDispatch,
    handleOpenReceive,
    handleReceiveSubmit,
    handleReject,
    handleViewDetails,
  } = useStockTransfers();

  return (
    <div className="h-full flex flex-col bg-surface-muted text-ink overflow-hidden">
      <StockTransfersHeader
        loading={loading}
        canCreateTransfer={canCreateTransfer}
        onCreateTransfer={openCreateModal}
        onRefresh={loadData}
      />

      <div className="flex-1 overflow-auto p-6 space-y-6">
        {canViewSummary && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-ink">{pc.trfSummaryTitle}</h2>
            <WarehouseSummaryGrid warehouseSummary={warehouseSummary} />
          </section>
        )}

        {canViewTransferList && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-sm font-bold text-ink">
                {tpl(pc.trfWorkflowTitleTemplate, { count: workflowTransfers.length })}
              </h2>
              <div className="flex flex-wrap items-center gap-3">
                <select
                  value={selectedWarehouse}
                  onChange={(e) => setSelectedWarehouse(e.target.value)}
                  className="ui-input h-8 text-xs"
                  aria-label={pc.trfFilterWarehouse}
                >
                  <option value="">{pc.trfAllWarehouses}</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>{w.name}</option>
                  ))}
                </select>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="ui-input h-8 text-xs"
                  aria-label={pc.trfFromDate}
                  title={pc.trfFromDate}
                />
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="ui-input h-8 text-xs"
                  aria-label={pc.trfToDate}
                  title={pc.trfToDate}
                />
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="ui-input h-8 text-xs"
                  aria-label={pc.trfStatusFilterAria}
                >
                  <option value="">{pc.trfAllRunning}</option>
                  <option value="DRAFT">{pc.trfStatusDraft}</option>
                  <option value="REQUESTED">{pc.trfStatusRequested}</option>
                  <option value="APPROVED">{pc.trfStatusApproved}</option>
                  <option value="PREPARING">{pc.trfStatusPreparing}</option>
                  <option value="IN_TRANSIT">{pc.trfStatusInTransit}</option>
                  <option value="RECEIVED_PARTIAL">{pc.trfStatusReceivedPartial}</option>
                </select>
                <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-bold text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={interSiteOnly}
                    onChange={(e) => setInterSiteOnly(e.target.checked)}
                    className="h-3.5 w-3.5 accent-primary"
                  />
                  {pc.trfInterSiteOnly}
                </label>
              </div>
            </div>
            <WorkflowTransfersTable
              transfers={workflowTransfers}
              canApprove={canApprove}
              canExecute={canExecute}
              canReceive={canReceive}
              canCreate={canCreateTransfer}
              onSubmitDraft={handleSubmitDraft}
              onViewDetails={handleViewDetails}
              onApprove={handleApprove}
              onReject={handleReject}
              onPrepare={handlePrepare}
              onDispatch={handleDispatch}
              onOpenReceive={handleOpenReceive}
            />
          </section>
        )}

        {canViewTransferList && (
          <section className="space-y-3">
            <h2 className="text-sm font-bold text-ink">
              {tpl(pc.trfHistoryTitleTemplate, { count: transfers.length })}
            </h2>
            <TransferHistoryTable transfers={transfers} />
          </section>
        )}
      </div>

      {showCreateModal && canCreateTransfer && (
        <CreateTransferModal
          warehouses={warehouses}
          allProducts={allProducts}
          fromWhId={fromWhId}
          toWhId={toWhId}
          onFromWhChange={setFromWhId}
          onToWhChange={setToWhId}
          transferDate={transferDate}
          onTransferDateChange={setTransferDate}
          onSaveDraft={handleSaveDraft}
          requestNotes={requestNotes}
          onRequestNotesChange={setRequestNotes}
          requestItems={requestItems}
          onRequestItemsChange={setRequestItems}
          onAddItemRow={addRequestRow}
          onRemoveItemRow={handleRemoveItemRow}
          onSubmit={handleCreateSubmit}
          onClose={() => setShowCreateModal(false)}
        />
      )}

      {receivingTransfer && (
        <ReceiveTransferModal
          transfer={receivingTransfer}
          items={receivingItems}
          receiptInputs={receiptInputs}
          onReceiptInputsChange={setReceiptInputs}
          onSubmit={handleReceiveSubmit}
          onClose={() => setReceivingTransfer(null)}
        />
      )}

      {detailTransfer && (
        <TransferDetailsModal transfer={detailTransfer} items={detailItems} receipts={detailReceipts} batchAllocations={detailBatches} onClose={() => setDetailTransfer(null)} />
      )}
    </div>
  );
};

export default StockTransfersPage;
