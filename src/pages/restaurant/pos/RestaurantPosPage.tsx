import React, { useEffect } from 'react';
import { LoadingState } from '../../../components/ui/StateViews';
import { useRestaurantPos } from './useRestaurantPos';
import { PosHeaderBar } from './components/PosHeaderBar';
import { PosMenuPanel } from './components/PosMenuPanel';
import { PosOrderPanel } from './components/PosOrderPanel';
import { RestaurantCheckoutPanel } from './components/RestaurantCheckoutPanel';
import { PosItemModal } from './components/PosItemModal';
import { PosPaymentModal } from './components/PosPaymentModal';
import { PosPendingModal } from './components/PosPendingModal';
import { PosTablePicker } from './components/PosTablePicker';
import { PosReceiptModal } from './components/PosReceiptModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { PromptModal } from '../shared/PromptModal';
import { ApprovalRetryModal } from '../shared/ApprovalRetryModal';

export const RestaurantPosPage: React.FC = () => {
  const vm = useRestaurantPos();

  const {
    actor, branchName, activeShift, online, can,
    order, orderItems, pendingServeCount, draft, patchDraft, behavior, deliveryZones,
    search, setSearch, categoryId, setCategoryId, featuredOnly, setFeaturedOnly,
    availableOnly, setAvailableOnly, visibleItems, menuItems,
    cartSubtotal, activeBillPreview, discountPct, setDiscountPct,
    servicePct, setServicePct, taxPct, setTaxPct, policy, tip, setTip, receiptMeta,
    openOrders, heldOrders, pendingOpen, setPendingOpen,
    itemModal, setItemModal, modalQty, setModalQty, modalNotes, setModalNotes,
    modalSeat, setModalSeat, modalDiscount, setModalDiscount, modalPrice, setModalPrice,
    modalMods, modalGroups, modalPreview, toggleModalMod, openItemModal,
    openOrderItemEdit, openCartLineEdit, confirmItemModal,
    updateCartLine, removeCartLine, clearCart,
    sendPendingToKitchen, holdOrder, resumeHeld, deleteHeld, resumeOpenOrder,
    changeItemQty, setItemQty, removeOrderItemNow, voidOrderItemNow, editSentItemNotes,
    saveOrderNotes, saveOrderDetails, changeMode, assignTable, assignWaiter, waiterOptions, mergeWithTable, cancelOrderNow,
    tablePickerOpen, setTablePickerOpen,
    payOpen, setPayOpen, openPayment, paymentType, setPaymentType, PAYMENT_LABELS,
    cashReceived, setCashReceived, paymentRefs, setPaymentRefs, terminalConfirmed, setTerminalConfirmed, splitAmounts, setSplitAmounts, setSplitBillMode,
    splitBillMode, billItemIds, setBillItemIds, toggleBillItem,
    confirmPayment, processing, discountApprovalId, setDiscountApprovalId, approvalRetry, setApprovalRetry,
    couponCode, couponAppliedAmt, couponBusy, applyCoupon, clearCoupon,
    loyaltyRedeemed, loyaltyBalance,
    receipt, setReceipt, printReceipt, sendElectronicInvoice, voidReceipt, openCashDrawer, closeReceipt,
    newOrder, categories, tables, customers, enabledModes, searchRef,
    confirmDialog, setConfirmDialog, promptDialog, setPromptDialog,
    customerDisplayOpen, toggleCustomerDisplay,
    onlinePaymentTx, verifyOnlinePayment,
  } = vm;

  const setSplitAmount = (method: string, value: number) => {
    setSplitAmounts((prev) => ({ ...prev, [method]: value }));
  };

  // Keyboard shortcuts (POS cashier flow) - ignored while typing in form fields.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const typing = !!target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
      if (typing) return;
      const key = e.key;
      const meta = e.ctrlKey || e.metaKey;
      if (e.key === 'Escape') {
        if (payOpen) setPayOpen(false);
        else if (itemModal) setItemModal(null);
        else if (tablePickerOpen) setTablePickerOpen(false);
        else if (pendingOpen) setPendingOpen(false);
        else if (receipt) closeReceipt();
        return;
      }
      if (meta && !e.shiftKey && !e.altKey) {
        const lower = key.toLowerCase();
        if (lower === 'enter') { e.preventDefault(); openPayment(); return; }
        if (lower === 'n') { e.preventDefault(); newOrder(); return; }
        if (lower === 'h') { e.preventDefault(); holdOrder(); return; }
        if (lower === 'k') { e.preventDefault(); void sendPendingToKitchen(); return; }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [payOpen, itemModal, tablePickerOpen, pendingOpen, receipt, openPayment, newOrder, holdOrder, sendPendingToKitchen, closeReceipt, setItemModal, setPayOpen, setPendingOpen, setTablePickerOpen]);

  // Touchscreen friendly: tap-friendly pointer handling + no tap delay on interactive controls.
  useEffect(() => {
    const root = document.getElementById('restaurant-pos-root');
    if (!root) return;
    root.style.touchAction = 'manipulation';
    return () => { root.style.touchAction = ''; };
  }, []);

  if (vm.loading) return <LoadingState />;

  return (
    <div id="restaurant-pos-root" className="flex h-full min-h-0 flex-col gap-2 p-2" dir="rtl" style={{ touchAction: 'manipulation', WebkitTapHighlightColor: 'transparent' }}>
      {vm.kotFailures.map((f, i) => (
        <div key={`${f.stationId}-${i}`} role="alert" className="flex items-center justify-between gap-2 rounded-lg border border-[var(--cerami-danger)] bg-[var(--cerami-surface)] px-3 py-2 text-sm">
          <span>لم تصل تذكرة المطبخ ({f.stationName}): {f.error}</span>
          <span className="flex gap-2">
            <button type="button" className="rounded-md border px-2 py-1" onClick={() => void vm.retryKotFailure(f)}>إعادة المحاولة</button>
            <button type="button" className="rounded-md border px-2 py-1" onClick={() => vm.dismissKotFailure(f)}>إخفاء</button>
          </span>
        </div>
      ))}
      <PosHeaderBar
        orderNumber={order?.orderNumber ?? null}
        orderStatus={order?.status ?? null}
        cashierName={actor?.fullName ?? ''}
        branchName={branchName}
        shift={activeShift}
        mode={order?.serviceMode ?? draft.mode}
        enabledModes={enabledModes}
        onModeChange={changeMode}
        online={online}
        customers={customers}
        customerId={draft.customerId}
        onCustomerChange={(id) => patchDraft({ customerId: id })}
        heldCount={heldOrders.length}
        openOrdersCount={openOrders.length}
        onNewOrder={newOrder}
        onOpenPending={() => setPendingOpen(true)}
        onOpenDrawer={openCashDrawer}
        customerDisplayOpen={customerDisplayOpen}
        onToggleCustomerDisplay={toggleCustomerDisplay}
      />

      <div className="flex min-h-0 flex-1 gap-2 max-[900px]:flex-col">
        {/* Catalog */}
        <PosMenuPanel
          search={search}
          onSearch={setSearch}
          searchRef={searchRef}
          featuredOnly={featuredOnly}
          onToggleFeatured={() => setFeaturedOnly((v) => !v)}
          availableOnly={availableOnly}
          onToggleAvailable={() => setAvailableOnly((v) => !v)}
          categories={categories}
          categoryId={categoryId}
          onCategory={setCategoryId}
          items={visibleItems}
          totalCount={menuItems.length}
          onOpenItem={openItemModal}
        />

        {/* Order + checkout */}
        <div className="flex w-[380px] shrink-0 flex-col gap-2 max-[900px]:w-full max-[900px]:min-h-[50vh]">
          <PosOrderPanel
            order={order}
            orderItems={orderItems}
            cartLines={draft.lines}
            cartSubtotal={cartSubtotal}
            customers={customers}
            customerId={draft.customerId}
            onCustomerChange={(id) => patchDraft({ customerId: id })}
            mode={order?.serviceMode ?? draft.mode}
            enabledModes={enabledModes}
            onModeChange={changeMode}
            tables={tables}
            tableId={order?.tableId ?? draft.tableId}
            onPickTable={() => setTablePickerOpen(true)}
            showTables={behavior.showTables}
            waiterName={order?.waiterName ?? tables.find((t) => t.id === (order?.tableId ?? draft.tableId))?.waiterName ?? ''}
            waiterOptions={waiterOptions}
            onWaiterChange={assignWaiter}
            guestCount={draft.guestCount}
            onGuestCount={(n) => patchDraft({ guestCount: n })}
            guestName={draft.guestName}
            onGuestName={(v) => patchDraft({ guestName: v })}
            guestPhone={draft.guestPhone}
            onGuestPhone={(v) => patchDraft({ guestPhone: v })}
            orderNotes={draft.orderNotes}
            onOrderNotes={(v) => patchDraft({ orderNotes: v })}
            onSaveNotes={saveOrderNotes}
            deliveryZone={draft.deliveryZone}
            deliveryZones={deliveryZones}
            deliveryLocation={draft.deliveryLocation}
            onDeliveryLocation={(v) => patchDraft({ deliveryLocation: v })}
            onDeliveryZone={(v) => {
              const z = deliveryZones.find((x) => x.name === v);
              patchDraft(z ? { deliveryZone: v, deliveryFee: z.fee } : { deliveryZone: v });
            }}
            deliveryAddress={draft.deliveryAddress}
            onDeliveryAddress={(v) => patchDraft({ deliveryAddress: v })}
            deliveryPhone={draft.deliveryPhone}
            onDeliveryPhone={(v) => patchDraft({ deliveryPhone: v })}
            deliveryFee={draft.deliveryFee}
            onDeliveryFee={(v) => patchDraft({ deliveryFee: v })}
            onSaveDetails={saveOrderDetails}
            onUpdateCartLine={updateCartLine}
            onRemoveCartLine={removeCartLine}
            onEditCartLine={openCartLineEdit}
            onClearCart={clearCart}
            onItemQty={(item, qty) => setItemQty(item, qty)}
            onItemStep={(item, delta) => changeItemQty(item, delta)}
            onEditOrderItem={openOrderItemEdit}
            onEditSentNotes={editSentItemNotes}
            onRemoveOrderItem={removeOrderItemNow}
            onVoidOrderItem={voidOrderItemNow}
            canVoidKitchen={can('restaurant.kitchen.manage')}
            onSendToKitchen={sendPendingToKitchen}
            onHold={holdOrder}
            onCancelOrder={cancelOrderNow}
            canCancelOrder={can('restaurant.orders.cancel')}
            pendingServeCount={pendingServeCount}
            processing={processing}
            onlinePaymentTx={onlinePaymentTx}
            onVerifyOnlinePayment={verifyOnlinePayment}
          />
          <RestaurantCheckoutPanel
            cartSubtotal={cartSubtotal}
            cartCount={draft.lines.length}
            orderCount={orderItems.length}
            preview={activeBillPreview}
            discountPct={discountPct}
            onDiscountPct={setDiscountPct}
            servicePct={servicePct}
            onServicePct={setServicePct}
            taxPct={taxPct}
            onTaxPct={setTaxPct}
            canDiscount={can('sales.discount')}
            pendingServeCount={pendingServeCount}
            onPay={openPayment}
            processing={processing}
          />
        </div>
      </div>

      {/* Modals */}
      <PosItemModal
        open={!!itemModal}
        item={itemModal?.item ?? null}
        groups={modalGroups}
        selectedMods={modalMods}
        onToggleMod={toggleModalMod}
        selectedSizeId={vm.modalSizeId}
        onSize={vm.selectModalSize}
        quantity={modalQty}
        onQuantity={setModalQty}
        seatNo={modalSeat}
        onSeatNo={setModalSeat}
        notes={modalNotes}
        onNotes={setModalNotes}
        discount={modalDiscount}
        onDiscount={setModalDiscount}
        price={modalPrice}
        onPrice={setModalPrice}
        canEditPrice={can('restaurant.orders.update')}
        previewUnitPrice={modalPreview.unitPrice}
        previewTotal={modalPreview.total}
        isEdit={!!(itemModal?.editItem || itemModal?.editCartKey)}
        onClose={() => setItemModal(null)}
        onConfirm={(send) => void confirmItemModal(send)}
        processing={processing}
      />

      <PosPaymentModal
        open={payOpen}
        orderNumber={order?.orderNumber ?? ''}
        orderItems={orderItems}
        preview={activeBillPreview}
        paymentType={paymentType}
        onPaymentType={setPaymentType}
        paymentLabels={PAYMENT_LABELS}
        cashReceived={cashReceived}
        onCashReceived={setCashReceived}
        paymentRefs={paymentRefs}
        onPaymentRef={(m, v) => setPaymentRefs((r) => ({ ...r, [m]: v }))}
        terminalConfirmed={terminalConfirmed}
        onTerminalConfirmed={setTerminalConfirmed}
        splitAmounts={splitAmounts}
        onSplitAmount={setSplitAmount}
        splitBillMode={splitBillMode}
        onToggleSplitBillMode={() => {
          setSplitBillMode((v) => !v);
          if (!splitBillMode) {
            clearCoupon();
            if (order) {
              // default: all served items selected
              setBillItemIds(new Set(orderItems.filter((i) => i.kitchenStatus === 'SERVED').map((i) => i.id)));
            }
          }
        }}
        billItemIds={billItemIds}
        onToggleBillItem={toggleBillItem}
        onSelectBillItems={(ids) => setBillItemIds(new Set(ids))}
        processing={processing}
        tipsEnabled={policy.tipsEnabled}
        tipPresets={policy.tipPresets}
        tip={tip}
        onTip={setTip}
        couponCode={couponCode}
        couponAppliedAmt={couponAppliedAmt}
        couponBusy={couponBusy}
        onApplyCoupon={applyCoupon}
        onClearCoupon={clearCoupon}
        loyaltyRedeemed={loyaltyRedeemed}
        loyaltyBalance={loyaltyBalance}
        onClose={() => setPayOpen(false)}
        onConfirm={() => void confirmPayment()}
      />

      <ApprovalRetryModal
        open={!!approvalRetry}
        onClose={() => setApprovalRetry(null)}
        title="خصم الفاتورة يتطلب موافقة"
        message={approvalRetry?.message}
        approvalId={approvalRetry?.approvalId ?? discountApprovalId}
        onApprovalIdChange={(value) => {
          setDiscountApprovalId(value);
          setApprovalRetry((prev) => prev ? { ...prev, approvalId: value } : prev);
        }}
        onRetry={() => {
          const id = approvalRetry?.approvalId || discountApprovalId;
          setApprovalRetry(null);
          void confirmPayment(id || undefined);
        }}
        busy={processing}
      />

      <PosPendingModal
        open={pendingOpen}
        openOrders={openOrders}
        heldOrders={heldOrders}
        onResumeOrder={resumeOpenOrder}
        onResumeHeld={resumeHeld}
        onDeleteHeld={deleteHeld}
        onClose={() => setPendingOpen(false)}
      />

      <PosTablePicker
        open={tablePickerOpen}
        tables={tables}
        currentTableId={order?.tableId ?? draft.tableId}
        canMerge={Boolean(order)}
        onSelect={assignTable}
        onMerge={mergeWithTable}
        onClose={() => setTablePickerOpen(false)}
      />

      <PosReceiptModal
        invoice={receipt}
        meta={receiptMeta}
        processing={processing}
        onPrint={() => void printReceipt()}
        onSendElectronic={() => void sendElectronicInvoice()}
        onNewOrder={() => { closeReceipt(); }}
        onVoid={() => void voidReceipt('إلغاء فاتورة نقطة بيع')}
        onClose={() => setReceipt(null)}
      />

      <ConfirmModal
        open={!!confirmDialog}
        title={confirmDialog?.title ?? ''}
        message={confirmDialog?.message ?? ''}
        confirmLabel={confirmDialog?.confirmLabel}
        danger={confirmDialog?.danger ?? false}
        onClose={() => setConfirmDialog(null)}
        onConfirm={() => {
          const dialog = confirmDialog;
          setConfirmDialog(null);
          dialog?.onConfirm();
        }}
      />

      <PromptModal
        open={!!promptDialog}
        title={promptDialog?.title ?? ''}
        label={promptDialog?.label ?? ''}
        placeholder={promptDialog?.placeholder}
        required={promptDialog?.required}
        secret={promptDialog?.secret}
        danger={promptDialog?.danger}
        confirmLabel={promptDialog?.confirmLabel}
        onClose={() => setPromptDialog(null)}
        onSubmit={(value) => {
          const dialog = promptDialog;
          setPromptDialog(null);
          dialog?.onSubmit(value);
        }}
      />
    </div>
  );
};
