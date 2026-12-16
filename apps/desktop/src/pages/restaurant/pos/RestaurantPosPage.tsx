import React, { useEffect, useMemo, useState } from 'react';
import { PosWaiterBillPanel } from './components/PosWaiterBillPanel';
import { isLanClient } from '../../../services/domains/lan/LanClientService';
import { useNavigate } from 'react-router-dom';
import { AuthService } from '../../../services/domains/auth/AuthService';
import { PermissionService } from '../../../services/domains/auth/PermissionService';
import { BranchAccessService } from '../../../services/domains/auth/BranchAccessService';
import { PosShiftModal, PosNotificationsModal, PosLockScreen, type PosNotice } from './components/PosHeaderPanels';
import { PinLoginModal } from '../../sales/pos/components/PosModals_part08';
import { LoadingState } from '../../../components/ui/StateViews';
import { useRestaurantPos } from './useRestaurantPos';
import { PosHeaderBar } from './components/PosHeaderBar';
import { hasMandatoryChoices } from './posCatalog';
import { PosMenuPanel } from './components/PosMenuPanel';
import { PosOrderPanel } from './components/PosOrderPanel';
import { RestaurantCheckoutPanel } from './components/RestaurantCheckoutPanel';
import { PosItemModal } from './components/PosItemModal';
import { PosPaymentModal } from './components/PosPaymentModal';
import { PosPendingModal } from './components/PosPendingModal';
import { PosOrderDetailsModal } from './components/PosOrderDetailsModal';
import { PosItemActionModal, type ItemAction } from './components/PosItemActionModal';
import { PosSplitOrderModal } from './components/PosSplitOrderModal';
import { ORDER_TYPE_PROFILES } from '../../../services/domains/restaurant/restaurantConstants';
import { PosDiscountModal } from './components/PosDiscountModal';
import { PosTableManager } from './components/PosTableManager';
import { PosReceiptModal } from './components/PosReceiptModal';
import { ConfirmModal } from '../shared/ConfirmModal';
import { PromptModal } from '../shared/PromptModal';
import { ApprovalRetryModal } from '../shared/ApprovalRetryModal';
import { VoidItemModal } from '../shared/VoidItemModal';
import { SafeOfflinePanel } from './SafeOfflinePanel';

export const RestaurantPosPage: React.FC = () => {
  const vm = useRestaurantPos();

  const {
    actor, setActor, branchName, activeShift, online, can, printerName, restaurantName, terminalId,
    order, orderItems, pendingServeCount, draft, patchDraft, behavior, deliveryZones,
    search, setSearch, categoryId, setCategoryId, featuredOnly, setFeaturedOnly,
    availableOnly, setAvailableOnly, visibleItems, menuItems,
    cartSubtotal, activeBillPreview, discountPct, setDiscountPct,
    servicePct, setServicePct, taxPct, setTaxPct, policy, tip, setTip, receiptMeta,
    openOrders, heldOrders, pendingOpen, setPendingOpen,
    itemModal, setItemModal, modalQty, setModalQty, modalNotes, setModalNotes,
    modalSeat, setModalSeat, modalDiscount, setModalDiscount, modalPrice, setModalPrice,
    modalMods, modalGroups, modalPreview, toggleModalMod, decrementModalMod, openItemModal,
    openOrderItemEdit, openCartLineEdit, confirmItemModal,
    updateCartLine, removeCartLine, clearCart,
    sendPendingToKitchen, holdOrder, resumeHeld, deleteHeld, resumeOpenOrder,
    changeItemQty, setItemQty, removeOrderItemNow, voidOrderItemNow, voidTarget, setVoidTarget, submitVoidItem, editSentItemNotes,
    saveOrderNotes, saveOrderDetails, changeMode, assignTable, assignWaiter, waiterOptions, transferOrderToBranch, mergeWithTable, cancelOrderNow, splitOpen, setSplitOpen, splitOrderNow,
    tablePickerOpen, setTablePickerOpen,
    payOpen, setPayOpen, openPayment, paymentType, setPaymentType, PAYMENT_LABELS,
    cashReceived, setCashReceived, paymentRefs, setPaymentRefs, terminalConfirmed, setTerminalConfirmed, splitAmounts, setSplitAmounts, setSplitBillMode,
    splitBillMode, billItemIds, setBillItemIds, toggleBillItem,
    confirmPayment, processing, discountApprovalId, setDiscountApprovalId, approvalRetry, setApprovalRetry,
    couponCode, couponAppliedAmt, couponBusy, applyCoupon, clearCoupon,
    giftCard, giftBusy, giftApplied, payPreview, applyGiftCard, clearGiftCard,
    loyaltyRedeemed, loyaltyBalance,
    receipt, setReceipt, printReceipt, voidReceipt, openCashDrawer, closeReceipt,
    newOrder, categories, tables, customers, enabledModes, searchRef,
    confirmDialog, setConfirmDialog, promptDialog, setPromptDialog,
    customerDisplayOpen, toggleCustomerDisplay,
  } = vm;

  const navigate = useNavigate();
  const branchAccess = useMemo(() => new BranchAccessService(), []);
  const [shiftOpen, setShiftOpen] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  const [switchOpen, setSwitchOpen] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  // Screen mode follows permissions: only users who may collect payment get the cashier screen,
  // and they may still switch to the lighter waiter view.
  const canCollect = can('restaurant.invoices.create');
  const [preferWaiter, setPreferWaiter] = useState(() => { try { return localStorage.getItem('restaurant.pos.viewMode') === 'WAITER'; } catch { return false; } });
  const waiterMode = !canCollect || preferWaiter;
  const toggleViewMode = () => setPreferWaiter((v) => {
    const next = !v;
    try { localStorage.setItem('restaurant.pos.viewMode', next ? 'WAITER' : 'CASHIER'); } catch { /* ignore */ }
    return next;
  });
  const [itemAction, setItemAction] = useState<ItemAction>(null);
  const itemImages = useMemo(() => Object.fromEntries(menuItems.filter((m) => m.imagePath).map((m) => [m.id, m.imagePath as string])), [menuItems]);
  const orderPaid = useMemo(() => (order ? vm.getOpenPaid()[order.id] ?? 0 : 0), [order?.id, orderItems]);  // eslint-disable-line react-hooks/exhaustive-deps

  const branches = useMemo(() => {
    try { return branchAccess.getSelectableBranches(actor || undefined).map((b) => ({ id: b.id, name: b.name })); } catch { return []; }
  }, [branchAccess, actor]);
  const currentBranchId = useMemo(() => {
    try { return branchAccess.getCurrentBranchId(actor || undefined); } catch { return ''; }
  }, [branchAccess, actor]);
  const roleName = useMemo(() => {
    if (!actor) return '';
    try { return PermissionService.getRoles().find((r) => r.code === actor.role)?.name || actor.role; } catch { return actor.role; }
  }, [actor]);

  const notices = useMemo<PosNotice[]>(() => {
    const list: PosNotice[] = [];
    if (!online) list.push({ id: 'offline', level: 'danger', text: isLanClient()
      ? 'لا يوجد اتصال بالشبكة — تُحفظ الطلبات والتحصيلات والفوترة مؤقتاً وتُرسل للجهاز الرئيسي عند عودة الاتصال بمفاتيح تمنع التكرار.'
      : 'لا يوجد اتصال بالإنترنت — البيع المحلي يعمل، لكن التكاملات الخارجية والمزامنة السحابية متوقفة.' });
    if (vm.offlineOrders.length > 0) list.push({ id: 'offline-queue', level: 'warning', text: `${vm.offlineOrders.length} طلب محفوظ محلياً بانتظار عودة الاتصال بالجهاز الرئيسي: ${vm.offlineOrders.map((o) => o.localNumber).join('، ')}` });
    if (vm.offlineBillings.length > 0) list.push({ id: 'offline-billing', level: 'danger', text: `${vm.offlineBillings.length} فاتورة/تحصيل محجوز بانتظار الجهاز الرئيسي: ${vm.offlineBillings.map((b) => b.localNumber).join('، ')}` });
    if (!waiterMode && !activeShift) list.push({ id: 'shift', level: 'warning', text: 'لا توجد وردية مفتوحة — لا يمكن استقبال المدفوعات.' });
    if (!waiterMode && !printerName) list.push({ id: 'printer', level: 'warning', text: 'لا توجد طابعة إيصالات مضبوطة.' });
    vm.kotFailures.forEach((f, i) => list.push({ id: `kot-${i}`, level: 'danger', text: `فشلت طباعة تذكرة المطبخ (${f.stationName}): ${f.error}` }));
    const now = Date.now();
    openOrders.forEach((o) => {
      const mins = Math.floor((now - new Date(o.createdAt).getTime()) / 60000);
      if (mins >= 30) list.push({ id: `late-${o.id}`, level: 'warning', text: `طلب ${o.orderNumber} متأخر منذ ${mins} دقيقة.` });
    });
    if (pendingServeCount > 0) list.push({ id: 'serve', level: 'info', text: `${pendingServeCount} صنف لم يُسلَّم بعد.` });
    if (activeShift && now - new Date(activeShift.openedAt).getTime() > 12 * 3600_000) list.push({ id: 'shift-long', level: 'warning', text: 'الوردية مفتوحة منذ أكثر من 12 ساعة — راجع إغلاقها.' });
    return list;
  }, [online, activeShift, printerName, vm.kotFailures, openOrders, pendingServeCount]);

  const changeBranch = (id: string) => {
    if (id === currentBranchId) return;
    if (openOrders.length > 0 || draft.lines.length > 0 || order) {
      vm.toast.error('لا يمكن تغيير الفرع', 'أنهِ أو أرسل الطلبات المفتوحة والسلة الحالية أولاً.');
      return;
    }
    try { branchAccess.setCurrentBranchId(id, actor || undefined); window.location.reload(); }
    catch (e: any) { vm.toast.error('تعذّر تغيير الفرع', e?.message || ''); }
  };

  const verifyPin = async (pin: string): Promise<boolean> => {
    try {
      if (isLanClient()) throw new Error('على الجهاز الفرعي بدّل المستخدم بتسجيل الدخول باسم المستخدم وكلمة المرور.');
      const u = AuthService.loginByPin(pin);
      setActor(u);
      return true;
    } catch (e: any) {
      vm.toast.error(e?.message || 'رمز PIN غير صحيح');
      return false;
    }
  };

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
      <div className="flex items-center gap-2 px-1 text-[11px] font-bold text-muted">
        <span>{waiterMode ? 'شاشة النادل' : 'شاشة الكاشير'}</span>
        {canCollect && (
          <button type="button" onClick={toggleViewMode} className="rounded-md border px-2 py-0.5 hover:bg-surface">
            التبديل إلى {waiterMode ? 'شاشة الكاشير' : 'شاشة النادل'}
          </button>
        )}
      </div>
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
        restaurantName={restaurantName}
        terminalId={terminalId || activeShift?.registerName}
        roleName={roleName}
        printerName={printerName}
        kitchenOk={vm.kotFailures.length === 0}
        noticeCount={notices.length}
        noticeDanger={notices.some((n) => n.level === 'danger')}
        branches={branches}
        branchId={currentBranchId}
        onBranchChange={changeBranch}
        onOpenMenu={() => navigate('/')}
        onOpenShift={() => setShiftOpen(true)}
        onOpenNotices={() => setNoticesOpen(true)}
        onLock={() => setLocked(true)}
        onSwitchUser={() => setSwitchOpen(true)}
      />
      <SafeOfflinePanel />
      <PosShiftModal open={shiftOpen} shift={activeShift} onClose={() => setShiftOpen(false)} />
      <PosNotificationsModal open={noticesOpen} notices={notices} onClose={() => setNoticesOpen(false)} />
      {switchOpen && <PinLoginModal onConfirm={async (pin) => { const ok = await verifyPin(pin); if (ok) setSwitchOpen(false); return ok; }} onClose={() => setSwitchOpen(false)} />}
      {locked && <PosLockScreen userName={actor?.fullName ?? ''} onUnlock={async (pin) => { const ok = await verifyPin(pin); if (ok) setLocked(false); return ok; }} />}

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
          quickView={vm.quickView}
          onQuickView={vm.setQuickView}
          favoriteIds={vm.favorites.itemIds}
          favoriteCombos={vm.favorites.combos}
          offerIds={vm.offerIds}
          bestSellerIds={vm.bestSellerIds}
          stockOutIds={vm.stockOutIds}
          onQuickAdd={vm.quickAddItem}
          onToggleFavorite={vm.toggleFavoriteItem}
          onShowAvailability={vm.showItemAvailability}
          onAddCombo={vm.addFavoriteCombo}
          onRemoveCombo={vm.removeFavoriteCombo}
          needsOptions={(item) => hasMandatoryChoices(item, vm.groups)}
        />

        {/* Order + checkout */}
        <div className="flex w-[380px] shrink-0 flex-col gap-2 max-[900px]:w-full max-[900px]:min-h-[50vh]">
          <PosOrderPanel
            typeDetails={draft.typeDetails}
            onTypeDetails={vm.patchTypeDetails}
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
            onSplit={() => setSplitOpen(true)}
            onTransfer={() => setTablePickerOpen(true)}
            onReprintSlips={vm.reprintTypeSlips}
            onViewDetails={() => setDetailsOpen(true)}
            onSetItemMeta={vm.setItemMeta}
            onSendSingleLine={vm.sendSingleLine}
            onSetItemGroup={vm.setItemGroup}
            onSendGroup={vm.sendGroup}
            onMoveItem={(item) => setItemAction({ kind: 'move', item })}
            onChangePrice={(item) => setItemAction({ kind: 'price', item })}
            onDuplicateOrderItem={vm.duplicateOrderItem}
            onDuplicateCartLine={vm.duplicateCartLine}
            itemImages={itemImages}
            paidAmount={orderPaid}
            onCancelOrder={cancelOrderNow}
            canCancelOrder={can('restaurant.orders.cancel')}
            pendingServeCount={pendingServeCount}
            processing={processing}
          />
          {waiterMode ? (
            <PosWaiterBillPanel
              total={activeBillPreview?.total ?? null}
              orderLabel={order?.orderNumber ?? null}
              billRequested={!!order?.billRequested}
              pendingServeCount={pendingServeCount}
              onRequestBill={vm.requestBillNow}
            />
          ) : (
          <RestaurantCheckoutPanel
            cartSubtotal={cartSubtotal}
            cartCount={draft.lines.length}
            orderCount={orderItems.length}
            preview={activeBillPreview}
            hasDiscount={discountPct > 0 || vm.discountFixed > 0 || vm.couponAppliedAmt > 0}
            onOpenDiscount={() => vm.setDiscountModalOpen(true)}
            onRemoveDiscount={vm.removeDiscount}
            discountLabel={vm.discountReason}
            servicePct={servicePct}
            onServicePct={setServicePct}
            taxPct={taxPct}
            onTaxPct={setTaxPct}
            canDiscount={can('sales.discount')}
            pendingServeCount={pendingServeCount}
            onPay={openPayment}
            processing={processing}
            itemDiscountAmt={orderItems.filter((i) => i.kitchenStatus !== 'VOID').reduce((sum, i) => sum + (i.discountMinor || 0), 0) / 100}
            paidAmt={orderPaid}
            isSplitBill={vm.splitBillMode}
            deliveryFee={order?.deliveryFee ?? 0}
            packagingFee={(order?.typeDetails.packagingFeeMinor ?? 0) / 100}
            canEditDelivery={!!order && order.serviceMode === 'DELIVERY'}
            canEditPackaging={!!order && ORDER_TYPE_PROFILES[order.serviceMode].packaging}
            onSetFees={vm.setOrderFees}
            onRecalc={vm.recalcOrder}
          />
          )}
        </div>
      </div>

      {/* Modals */}
      <PosItemModal
        defaultPrepMinutes={vm.defaultPrepMinutes}
        open={!!itemModal}
        item={itemModal?.item ?? null}
        groups={modalGroups}
        selectedMods={modalMods}
        onToggleMod={toggleModalMod}
        onDecrementMod={decrementModalMod}
        selectedSizeId={vm.modalSizeId}
        onSize={vm.selectModalSize}
        quantity={modalQty}
        onQuantity={setModalQty}
        seatNo={modalSeat}
        onSeatNo={setModalSeat}
        notes={modalNotes}
        onNotes={setModalNotes}
        exclusions={vm.modalExclusions}
        onExclusions={vm.setModalExclusions}
        discount={modalDiscount}
        onDiscount={setModalDiscount}
        price={modalPrice}
        onPrice={setModalPrice}
        canEditPrice={can('restaurant.item.price_change')}
        canDiscount={can('restaurant.discounts.apply')}
        previewUnitPrice={modalPreview.unitPrice}
        previewTotal={modalPreview.total}
        isEdit={!!(itemModal?.editItem || itemModal?.editCartKey)}
        onClose={() => setItemModal(null)}
        onConfirm={(send, keepOpen) => void confirmItemModal(send, keepOpen)}
        selectedTemp={vm.modalTemp}
        onTemp={vm.setModalTemp}
        blockedReason={vm.modifierBlockedReason}
        onReset={vm.resetItemModal}
        onSaveFavorite={vm.saveModalAsFavorite}
        processing={processing}
      />

      <PosPaymentModal
        open={payOpen}
        orderNumber={order?.orderNumber ?? ''}
        orderItems={orderItems}
        preview={payPreview}
        giftCard={giftCard}
        giftBusy={giftBusy}
        giftApplied={giftApplied}
        onApplyGiftCard={applyGiftCard}
        onClearGiftCard={clearGiftCard}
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

      <PosItemActionModal action={itemAction} currentOrderId={order?.id ?? null} openOrders={openOrders} onMove={vm.moveItemToOrder} onPrice={vm.changeItemPriceNow} onClose={() => setItemAction(null)} />
      <PosOrderDetailsModal open={detailsOpen} order={order} paidAmount={orderPaid} getAudit={vm.getOrderAudit} branches={branches} onTransferBranch={(branchId) => void transferOrderToBranch(branchId)} onClose={() => setDetailsOpen(false)} />

      <PosPendingModal
        open={pendingOpen}
        openOrders={openOrders}
        heldOrders={heldOrders}
        onResumeOrder={resumeOpenOrder}
        branches={branches}
        canReopen={can('restaurant.orders.cancel')}
        getOpenPaid={vm.getOpenPaid}
        getCancelledOrders={vm.getCancelledOrders}
        onReopen={vm.reopenOrderNow}
        onResumeHeld={resumeHeld}
        onDeleteHeld={deleteHeld}
        onClose={() => setPendingOpen(false)}
      />

      <PosSplitOrderModal open={splitOpen} order={order} items={orderItems} tables={tables} busy={processing} onConfirm={(sel, t) => void splitOrderNow(sel, t)} onClose={() => setSplitOpen(false)} />
      <PosDiscountModal
        open={vm.discountModalOpen}
        subtotal={vm.fullBillPreview?.subtotal ?? 0}
        initialPct={discountPct}
        initialFixed={vm.discountFixed}
        initialReason={vm.discountReason}
        couponCode={vm.couponCode}
        couponAppliedAmt={vm.couponAppliedAmt}
        couponBusy={vm.couponBusy}
        limitPct={vm.discountLimitPct}
        allowStacking={vm.discountPolicy.allowStacking}
        presets={vm.discountPresets}
        onApplyManual={(d) => { if (vm.applyManualDiscount(d)) vm.setDiscountModalOpen(false); }}
        onApplyCoupon={(code) => { if (!vm.discountPolicy.allowStacking && (discountPct > 0 || vm.discountFixed > 0)) vm.removeDiscount(); vm.applyCoupon(code); vm.setDiscountModalOpen(false); }}
        onRemove={() => { vm.removeDiscount(); vm.setDiscountModalOpen(false); }}
        onClose={() => vm.setDiscountModalOpen(false)}
      />

      <PosTableManager
        open={tablePickerOpen}
        restaurant={vm.restaurant}
        currentTableId={order?.tableId ?? draft.tableId}
        currentOrderId={order?.id ?? null}
        waiterOptions={waiterOptions}
        onSelect={assignTable}
        onMerge={mergeWithTable}
        onResumeOrder={resumeOpenOrder}
        onChanged={vm.refreshFloor}
        onClose={() => setTablePickerOpen(false)}
        onError={(m) => vm.toast.error(m)}
        onSuccess={(m) => vm.toast.success(m)}
      />

      <PosReceiptModal
        invoice={receipt}
        meta={receiptMeta}
        taxLines={vm.receiptTaxLines}
        processing={processing}
        onPrint={() => void printReceipt()}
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

      <VoidItemModal open={!!voidTarget} itemName={voidTarget?.productName} onClose={() => setVoidTarget(null)} onSubmit={submitVoidItem} />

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
