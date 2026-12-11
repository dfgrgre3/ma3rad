import React, { useCallback } from 'react';
import { ShoppingCart, X } from 'lucide-react';
import { CeramicMath } from '../../../utils/products/ceramicMath';
import type { Product } from '../../../types';
import { PosToast } from './components/PosModals';
import { usePosView } from '../../../hooks/pages/sales/pos/usePosView';
import { PosToolbar } from './components/PosToolbar';
import { PosCatalogFilters } from './components/PosCatalogFilters';
import { PosProductGrid } from './components/PosProductGrid';
import { PosCartPanel } from './components/PosCartPanel';
import { PosCheckoutPanel } from './components/PosCheckoutPanel';
import { PosPageOverlays } from './components/PosPageOverlays';
import { PosCameraScanner } from './components/PosCameraScanner';
import { PosCustomerProfileDialog } from './components/PosCustomerProfileDialog';
import { PosSerialPickerDialog } from './components/PosSerialPickerDialog';
import { ActivityGate } from '../../../components/ui/ActivityGate';
import { usePosActivityCopy } from '../../../hooks/pages/sales/pos/usePosActivityCopy';
import { posTpl } from '../../../config/posActivityCopy';

export const PosView: React.FC = () => {
  const vm = usePosView();
  const posCopy = usePosActivityCopy();  const {
    navigate, currentUser, actingUser, setActingUser,
    productsTotal, gradeOptions,
    customers, customersTotal, warehouses, registers, activeShift, setActiveShift, settings,
    discountedStocks, setIsDiscountedStocksOpen,
    selectedWarehouseId, setSelectedWarehouseId, selectedCustomer, setSelectedCustomer,
    salesRepId, setSalesRepId, salesReps,
    discountAmount, setDiscountAmount, discountMode, setDiscountMode, discountPercent,
    shippingCost, setShippingCost, extraFees, setExtraFees, taxPercentage, setTaxPercentage,
    paidAmount, setPaidAmount, paymentType, setPaymentType,
    splitCash, setSplitCash, splitCard, setSplitCard, splitBank, setSplitBank,
    paymentBankAccountId, setPaymentBankAccountId, paymentBankAccounts,
    splitCheque, setSplitCheque, splitCredit, setSplitCredit,
    activeCartIndex, setActiveCartIndex, productViewMode, setProductViewMode,
    couponCode, setCouponCode, appliedPromotion, promotionDiscount, redeemPoints, setRedeemPoints,
    loyaltyDiscount, setLoyaltyDiscount, notes, setNotes,
    setIsCalculatorOpen, setIsCustomerModalOpen, setCustomerError,
    setIsHeldModalOpen, setIsShortcutsOpen,
    setIsShiftModalOpen, setIsCloseShiftModalOpen,
    shiftRegisterId, setShiftRegisterId, setOpeningBalance,
    barcodeInputRef, paidInputRef,
    cashierService, customerService, loyaltyService, operationsService, crmService,
    notify, can, stockOf,
    searchQuery, setSearchQuery, selectedCategory, setSelectedCategory,
    selectedBrand, setSelectedBrand, selectedGrade, setSelectedGrade,
    selectedSize, setSelectedSize, selectedColor, setSelectedColor,
    selectedSupplier, setSelectedSupplier,
    minPrice, setMinPrice, maxPrice, setMaxPrice,
    minStock, setMinStock, maxStock, setMaxStock,
    customerSearch, setCustomerSearch, inStockOnly, setInStockOnly,
    sortMode, setSortMode,
    filteredProducts, visibleCategories, visibleBrands, visibleSuppliers, priceBounds, hasCeramicCatalog,
    visibleSizes, visibleColors, filteredCustomers, hasActiveFilters, clearFilters,
    isCameraScannerOpen, setIsCameraScannerOpen, handleScanCode,
    isCustomerProfileOpen, setIsCustomerProfileOpen,
    deliveryEnabled, setDeliveryEnabled, deliveryAddress, setDeliveryAddress,
    deliveryCity, setDeliveryCity, deliveryScheduledAt, setDeliveryScheduledAt,
    cart, applyCustomerPricing, requestAddProduct,
    updateCartQuantity, stepCartQuantity, updateCartUnit, updateCartPrice,
    updateCartLineDiscount, applyLineDiscountToLines, removeCartLines, replaceCartItem,
    openCartSerialEditor, productSerialService, serialPicker, setSerialPicker, confirmSerialPicker,
    removeFromCart, recentlyRemoved, undoRemoveFromCart,
    costInfoByProductId, cartProfitSummary, canApplyDiscount,
    handleSearchSubmit, loadStock, scaleEnabled, readScaleIntoLastLine,
    loadMoreProducts, loadMoreCustomers,
    lineSubtotal, lineDiscountTotal, taxAmount, totalAmount,
    remainingAmount, changeDue, cartQuantitySummary,
    visiblePaymentTypes, handleDiscountPercentChange,
    isProcessing, handleCheckout,
    openCustomerDisplay, clearCart,
    setIsPinLoginOpen, touchMode, setTouchMode,
    isMobileCheckoutOpen, setIsMobileCheckoutOpen,
    mobileCheckoutTriggerRef, mobileCheckoutCloseRef, mobileCheckoutPanelRef,
    gradeLabel,
    heldOrders, holdCurrentOrder,
    toast,
  } = vm;

  // Bulk "add to cart" handler is memoized so React.memo(PosProductGrid)
  // does not re-render the whole catalog on every unrelated state change.
  const handleAddMultipleToCart = useCallback((prods: Product[]) => {
    const serialTracked = prods.filter((p) => p.trackSerials);
    prods.filter((p) => !p.trackSerials).forEach((prod) => requestAddProduct(prod));
    if (serialTracked.length) {
      notify(posTpl(posCopy.serialTrackedNotifyTemplate, { count: serialTracked.length, noun: posCopy.itemNoun }), 'warning');
    }
    if (prods.length - serialTracked.length > 0) {
      notify(posTpl(posCopy.bulkAddedNotifyTemplate, { count: prods.length - serialTracked.length, noun: posCopy.itemsNoun }), 'success');
    }
  }, [requestAddProduct, notify, posCopy]);

  // Cart panel handlers: memoized so React.memo(PosCartPanel) skips re-rendering
  // the whole cart while the user types in the customer search box.
  const handleCustomerSearchChange = useCallback((value: string) => {
    setCustomerSearch(value);
    setSelectedCustomer(null);
    setRedeemPoints(0);
    setLoyaltyDiscount(0);
  }, [setCustomerSearch, setSelectedCustomer, setRedeemPoints, setLoyaltyDiscount]);

  const handleSelectCustomer = useCallback((customer: typeof selectedCustomer) => {
    setSelectedCustomer(customer);
    applyCustomerPricing(customer);
    setCustomerSearch('');
    setRedeemPoints(0);
    setLoyaltyDiscount(0);
  }, [setSelectedCustomer, applyCustomerPricing, setCustomerSearch, setRedeemPoints, setLoyaltyDiscount]);

  const handleCreateNewCustomer = useCallback(() => {
    setCustomerError('');
    setIsCustomerModalOpen(true);
  }, [setCustomerError, setIsCustomerModalOpen]);

  const handleOpenCustomerProfile = useCallback(() => {
    setIsCustomerProfileOpen(true);
  }, [setIsCustomerProfileOpen]);

  // Loyalty redemption: memoized with its changing inputs so the checkout panel
  // does not receive a fresh function on every unrelated render.
  const handleRedeemPoints = useCallback(() => {
    if (!selectedCustomer) {
      notify(posCopy.loyaltySelectCustomerFirst, 'warning');
      return;
    }
    if (!Number.isInteger(redeemPoints) || redeemPoints < 0) {
      notify(posCopy.loyaltyInvalidPoints, 'error');
      return;
    }
    if (!can('loyalty.redeem')) {
      notify(posCopy.loyaltyNoPermission, 'error');
      return;
    }
    try {
      if (redeemPoints === 0) {
        setLoyaltyDiscount(0);
        notify(posCopy.loyaltyCancelled, 'info');
        return;
      }
      const availablePoints = loyaltyService.getRedeemablePointBalance(selectedCustomer.id);
      if (redeemPoints > availablePoints) {
        notify(posTpl(posCopy.loyaltyInsufficientTemplate, { available: availablePoints }), 'error');
        return;
      }
      setLoyaltyDiscount(redeemPoints);
      notify(posTpl(posCopy.loyaltyAppliedTemplate, { amount: redeemPoints, currency: CeramicMath.getCurrencySymbol() }), 'success');
    } catch (e: any) { notify(e?.message || posCopy.loyaltyVerifyError, 'error'); }
  }, [selectedCustomer, redeemPoints, can, loyaltyService, notify, posCopy, setLoyaltyDiscount]);

  return (
    <div className={`relative flex h-full min-h-0 overflow-hidden bg-surface-muted text-ink max-[900px]:flex-col ${touchMode ? 'pos-touch-mode' : ''}`}>
      {/* ═══ Left: Catalog ═══ */}
      <div className="flex-1 flex flex-col min-h-0 overflow-hidden border-l border-line min-w-0">
        <PosToolbar
          activeShift={activeShift}
          actingUserName={actingUser?.fullName}
          canCloseShift={can('cashier.shift.close')}
          canOpenShift={can('cashier.shift.open')}
          touchMode={touchMode}
          heldCount={heldOrders.length}
          onCloseShift={() => setIsCloseShiftModalOpen(true)}
          onSwitchUser={() => setIsPinLoginOpen(true)}
          onResetActingUser={() => { setActingUser(null); notify(posCopy.returnedToOriginalUser, 'info'); }}
          onOpenCustomerDisplay={openCustomerDisplay}
          onToggleTouchMode={() => setTouchMode((v) => !v)}
          onOpenShift={() => {
            setOpeningBalance(cashierService.getSuggestedOpeningBalance(shiftRegisterId));
            setIsShiftModalOpen(true);
          }}
          onOpenCashboxes={() => navigate('/cashboxes')}
          onOpenHeldOrders={() => setIsHeldModalOpen(true)}
          onOpenShortcuts={() => setIsShortcutsOpen(true)}
        />

        <PosCatalogFilters
          barcodeInputRef={barcodeInputRef}
          searchQuery={searchQuery}
          onSearchQueryChange={setSearchQuery}
          onSearchSubmit={handleSearchSubmit}
          onReadScale={scaleEnabled ? () => void readScaleIntoLastLine() : undefined}
          searchSuggestions={filteredProducts}
          onSelectSuggestion={(product) => {
            requestAddProduct(product);
            setSearchQuery('');
            barcodeInputRef.current?.focus();
          }}
          stockOf={stockOf}
          warehouses={warehouses}
          selectedWarehouseId={selectedWarehouseId}
          onWarehouseChange={(warehouseId) => {
            const warehouse = warehouses.find((item) => item.id === warehouseId);
            setSelectedWarehouseId(warehouseId);
            loadStock(warehouseId);
            setActiveShift(cashierService.getActiveShift(currentUser?.id, warehouse?.branchId));
            const branchRegister = registers.find((register) => register.branchId === warehouse?.branchId && register.isDefault)
              || registers.find((register) => register.branchId === warehouse?.branchId);
            if (branchRegister) setShiftRegisterId(branchRegister.id);
          }}
          sortMode={sortMode}
          onSortModeChange={setSortMode}
          inStockOnly={inStockOnly}
          onToggleInStockOnly={() => setInStockOnly((v) => !v)}
          visibleBrands={visibleBrands}
          selectedBrand={selectedBrand}
          onBrandChange={setSelectedBrand}
          hasCeramicCatalog={hasCeramicCatalog}
          selectedGrade={selectedGrade}
          gradeOptions={gradeOptions}
          onGradeChange={setSelectedGrade}
          visibleSizes={visibleSizes}
          selectedSize={selectedSize}
          onSizeChange={setSelectedSize}
          visibleColors={visibleColors}
          selectedColor={selectedColor}
          onColorChange={setSelectedColor}
          onOpenCalculator={() => setIsCalculatorOpen(true)}
          productsCount={productsTotal}
          visibleCategories={visibleCategories}
          selectedCategory={selectedCategory}
          onCategoryChange={setSelectedCategory}
          resultCount={filteredProducts.length}
          hasActiveFilters={hasActiveFilters}
          onClearFilters={clearFilters}
          onOpenCameraScanner={() => setIsCameraScannerOpen(true)}
          suppliers={visibleSuppliers}
          selectedSupplier={selectedSupplier}
          onSupplierChange={setSelectedSupplier}
          minPrice={minPrice}
          maxPrice={maxPrice}
          onMinPriceChange={setMinPrice}
          onMaxPriceChange={setMaxPrice}
          minStock={minStock}
          maxStock={maxStock}
          onMinStockChange={setMinStock}
          onMaxStockChange={setMaxStock}
          priceBounds={priceBounds}
        />

        {(hasCeramicCatalog || discountedStocks.length > 0) && (
        <ActivityGate element="discounted-stock" atPath="/pos">
        <div className="flex items-center justify-between border-b border-line bg-accent-soft/70 px-4 py-2">
          <div className="text-xs font-bold text-primary">{posCopy.discountedStockHint}</div>
          <button
            type="button"
            onClick={() => setIsDiscountedStocksOpen(true)}
            disabled={!selectedWarehouseId || discountedStocks.length === 0}
            className="rounded-lg border border-accent-border bg-surface px-3 py-1.5 text-xs font-black text-primary hover:bg-accent-soft disabled:cursor-not-allowed disabled:opacity-50"
          >
            {posCopy.discountedStockLabel} ({discountedStocks.length})
          </button>
        </div>
        </ActivityGate>
        )}

        <PosProductGrid
          products={filteredProducts}
          productsTotal={productsTotal}
          onLoadMore={loadMoreProducts}
          cart={cart}
          stockOf={stockOf}
          gradeLabel={gradeLabel}
          allowNegativeStock={settings?.enableNegativeStock ?? false}
          onAddToCart={requestAddProduct}
          onAddMultipleToCart={handleAddMultipleToCart}
          multiSelectEnabled={!!settings?.posMultiSelectSearch}
          viewMode={productViewMode}
          onViewModeChange={setProductViewMode}
        />
      </div>

      {/* ═══ Right: Cart & Checkout ═══ */}
      {isMobileCheckoutOpen && (
        <button
          type="button"
          aria-label={posCopy.cartBackdropAria}
          onClick={() => setIsMobileCheckoutOpen(false)}
          className="fixed inset-0 z-30 bg-primary/45 min-[901px]:hidden"
        />
      )}
      <div
        ref={mobileCheckoutPanelRef}
        id="pos-mobile-order-panel"
        role={isMobileCheckoutOpen ? 'dialog' : undefined}
        aria-modal={isMobileCheckoutOpen ? 'true' : undefined}
        aria-label={posCopy.cartPanelAria}
        className={`hidden h-full min-h-0 w-[26rem] max-w-[90vw] shrink-0 flex-col border-r border-line bg-surface shadow-2xl min-[901px]:flex max-[900px]:fixed max-[900px]:inset-x-0 max-[900px]:bottom-0 max-[900px]:z-40 max-[900px]:h-[94dvh] max-[900px]:max-h-[94dvh] max-[900px]:w-full max-[900px]:max-w-none max-[900px]:rounded-t-2xl max-[900px]:border-r-0 max-[900px]:border-t ${isMobileCheckoutOpen ? 'max-[900px]:flex' : ''}`}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-line px-3 py-2 min-[901px]:hidden">
          <div className="min-w-0">
            <p className="text-sm font-black text-ink ">{posCopy.cartTitle} {posCopy.cartCompleteLabel}</p>
            <p className="text-xs text-ink-secondary ">{cart.length} {posCopy.cartItemsCount} · {CeramicMath.formatCurrency(totalAmount)}</p>
          </div>
          <button
            ref={mobileCheckoutCloseRef}
            type="button"
            onClick={() => setIsMobileCheckoutOpen(false)}
            aria-label={posCopy.cartCloseAria}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line text-ink-secondary transition hover:bg-surface-sunken focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:hover:bg-primary"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <PosCartPanel
          selectedCustomer={selectedCustomer}
          hasMoreCustomers={customers.length < customersTotal}
          onLoadMoreCustomers={loadMoreCustomers}
          customerSearch={customerSearch}
          filteredCustomers={filteredCustomers}
          canCreateCustomer={can('customers.create')}
          canSearchTaxNumber={can('customers.update')}
          canViewCustomerFinancials={can('customers.payment')}
          onCustomerSearchChange={handleCustomerSearchChange}
          onSelectCustomer={handleSelectCustomer}
          onCreateNewCustomer={handleCreateNewCustomer}
          cart={cart}
          cartQuantitySummary={cartQuantitySummary}
          enableNegativeStock={settings?.enableNegativeStock ?? false}
          gradeLabel={gradeLabel}
          onRemove={removeFromCart}
          recentlyRemoved={recentlyRemoved}
          onUndoRemove={undoRemoveFromCart}
          onUpdateUnit={updateCartUnit}
          onStepQuantity={stepCartQuantity}
          onUpdateQuantity={updateCartQuantity}
          onUpdatePrice={updateCartPrice}
          onUpdateLineDiscount={updateCartLineDiscount}
          canDiscount={canApplyDiscount}
          onBulkLineDiscount={applyLineDiscountToLines}
          onRemoveCartLines={removeCartLines}
          onReplaceCartItem={replaceCartItem}
          costInfoByProductId={costInfoByProductId}
          cartProfitSummary={cartProfitSummary}
          sellingPriceTiersCount={settings?.sellingPriceTiersCount ?? 1}
          sellingPriceTierNames={settings?.sellingPriceTierNames}
          customerService={customerService}
          activeCartIndex={activeCartIndex}
          onSelectCartLine={setActiveCartIndex}
          onOpenCustomerProfile={selectedCustomer && selectedCustomer.id !== 'cust_cash' ? handleOpenCustomerProfile : undefined}
          onEditSerials={openCartSerialEditor}
        />

        <PosCheckoutPanel
          cartLength={cart.length}
          cartQuantitySummary={cartQuantitySummary}
          lineSubtotal={lineSubtotal}
          lineDiscountTotal={lineDiscountTotal}
          discountAmount={discountAmount}
          setDiscountAmount={setDiscountAmount}
          discountMode={discountMode}
          onDiscountModeChange={setDiscountMode}
          discountPercent={discountPercent}
          onDiscountPercentChange={handleDiscountPercentChange}
          promotionDiscount={promotionDiscount}
          loyaltyDiscount={loyaltyDiscount}
          extraFees={extraFees}
          setExtraFees={setExtraFees}
          taxPercentage={taxPercentage}
          setTaxPercentage={setTaxPercentage}
          taxAmount={taxAmount}
          shippingCost={shippingCost}
          setShippingCost={setShippingCost}
          paymentType={paymentType}
          setPaymentType={setPaymentType}
          bankAccounts={paymentBankAccounts}
          bankAccountId={paymentBankAccountId}
          setBankAccountId={setPaymentBankAccountId}
          visiblePaymentTypes={visiblePaymentTypes}
          showCouponCode={settings?.posShowCouponCode !== false}
          showLoyaltyPoints={settings?.posShowLoyaltyPoints !== false}
          splitCash={splitCash}
          setSplitCash={setSplitCash}
          splitCard={splitCard}
          setSplitCard={setSplitCard}
          splitBank={splitBank}
          setSplitBank={setSplitBank}
          splitCheque={splitCheque}
          setSplitCheque={setSplitCheque}
          splitCredit={splitCredit}
          setSplitCredit={setSplitCredit}
          couponCode={couponCode}
          setCouponCode={setCouponCode}
          appliedPromotion={appliedPromotion}
          selectedCustomer={selectedCustomer}
          canRedeemPoints={can('loyalty.redeem')}
          redeemPoints={redeemPoints}
          setRedeemPoints={setRedeemPoints}
          onRedeemPoints={handleRedeemPoints}
          paidAmount={paidAmount}
          setPaidAmount={setPaidAmount}
          paidInputRef={paidInputRef}
          totalAmount={totalAmount}
          remainingAmount={remainingAmount}
          changeDue={changeDue}
          notes={notes}
          setNotes={setNotes}
          hasCeramicCatalog={hasCeramicCatalog}
          isProcessing={isProcessing}
          onHoldOrder={holdCurrentOrder}
          onClearOrder={clearCart}
          onOpenCalculator={() => setIsCalculatorOpen(true)}
          onCheckout={() => handleCheckout()}
          salesReps={salesReps}
          salesRepId={salesRepId}
          onSalesRepChange={setSalesRepId}
          canDiscount={canApplyDiscount}
          deliveryEnabled={deliveryEnabled}
          onDeliveryEnabledChange={setDeliveryEnabled}
          deliveryAddress={deliveryAddress}
          setDeliveryAddress={setDeliveryAddress}
          deliveryCity={deliveryCity}
          setDeliveryCity={setDeliveryCity}
          deliveryScheduledAt={deliveryScheduledAt}
          setDeliveryScheduledAt={setDeliveryScheduledAt}
        />
      </div>

      <div className="absolute inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 px-3 py-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-8px_18px_rgba(15,23,42,0.10)] backdrop-blur min-[901px]:hidden dark:bg-primary/95">
        <button
          ref={mobileCheckoutTriggerRef}
          type="button"
          aria-controls="pos-mobile-order-panel"
          aria-expanded={isMobileCheckoutOpen}
          onClick={() => setIsMobileCheckoutOpen(true)}
          className="flex min-h-12 w-full items-center justify-between gap-3 rounded-xl bg-primary px-3 py-2 text-white transition hover:bg-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <span className="flex min-w-0 items-center gap-2 text-right">
            <ShoppingCart className="h-5 w-5 shrink-0" />
            <span className="truncate text-sm font-bold">{cart.length === 0 ? posCopy.startSaleLabel : `${posCopy.cartTitle} · ${cart.length} ${posCopy.cartItemsCount}`}</span>
          </span>
          <span className="shrink-0 text-left text-sm font-black tabular-nums">{CeramicMath.formatCurrency(totalAmount)}</span>
        </button>
      </div>

      <PosToast toast={toast} />

      {isCameraScannerOpen && (
        <PosCameraScanner
          onScan={handleScanCode}
          onClose={() => setIsCameraScannerOpen(false)}
        />
      )}

      {isCustomerProfileOpen && selectedCustomer && selectedCustomer.id !== 'cust_cash' && (
        <PosCustomerProfileDialog
          customer={selectedCustomer}
          customerService={customerService}
          loyaltyService={loyaltyService}
          operationsService={operationsService}
          crmService={crmService}
          onClose={() => setIsCustomerProfileOpen(false)}
          notify={notify}
        />
      )}

      {serialPicker && (
        <PosSerialPickerDialog
          product={serialPicker.product}
          warehouseId={selectedWarehouseId}
          serialService={productSerialService}
          preset={serialPicker.preset}
          onConfirm={confirmSerialPicker}
          onClose={() => setSerialPicker(null)}
          notify={notify}
        />
      )}

      <PosPageOverlays vm={vm} />
    </div>
  );
};

export default PosView;
