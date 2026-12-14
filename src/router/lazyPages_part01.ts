import { lazy } from 'react';
import { moduleLazy } from '../modules/moduleLazy';

// Dashboard & Tools
export const DashboardView = lazy(() => import('../components/dashboard/DashboardView').then(m => ({ default: m.DashboardView })));

// Sales & POS
export const PosView = moduleLazy('sales', () => import('../pages/sales/pos/PosPage').then(m => ({ default: m.PosView })));

export const SalesView = moduleLazy('sales', () => import('../components/sales/SalesView').then(m => ({ default: m.SalesView })));

export const SalesAnalyticsPage = moduleLazy('sales', () => import('../pages/sales/sales-analytics/SalesAnalyticsPage').then(m => ({ default: m.SalesAnalyticsPage })));

export const AvailabilityPage = moduleLazy('sales', () => import('../pages/sales/availability/AvailabilityPage').then(m => ({ default: m.AvailabilityPage })));

export const SalesHubPage = moduleLazy('sales', () => import('../pages/sales/sales-hub/SalesHubPage').then(m => ({ default: m.SalesHubPage })));

export const InvoiceCyclePage = moduleLazy('sales', () => import('../pages/sales/invoice-cycle/InvoiceCyclePage').then(m => ({ default: m.InvoiceCyclePage })));

export const CustomerStatementPage = moduleLazy('sales', () => import('../pages/sales/customer-statement/CustomerStatementPage').then(m => ({ default: m.CustomerStatementPage })));

export const SalesOrdersDepositsPage = moduleLazy('sales', () => import('../pages/sales/sales-orders-deposits/SalesOrdersDepositsPage').then(m => ({ default: m.SalesOrdersDepositsPage })));

export const AfterSalesPage = moduleLazy('sales', () => import('../pages/sales/after-sales/AfterSalesPage').then(m => ({ default: m.AfterSalesPage })));

export const QuotationsPage = moduleLazy('sales', () => import('../pages/sales/quotations/QuotationsPage').then(m => ({ default: m.QuotationsPage })));

export const QuotationDetailPage = moduleLazy('sales', () => import('../pages/sales/quotations/QuotationDetailPage').then(m => ({ default: m.QuotationDetailPage })));

export const OrdersPage = moduleLazy('sales', () => import('../pages/sales/orders/OrdersPage').then(m => ({ default: m.OrdersPage })));

export const OrderDetailPage = moduleLazy('sales', () => import('../pages/sales/orders/OrderDetailPage').then(m => ({ default: m.OrderDetailPage })));

export const InvoiceDetailPage = moduleLazy('sales', () => import('../pages/sales/invoices/InvoiceDetailPage').then(m => ({ default: m.InvoiceDetailPage })));

export const ReturnsPage = moduleLazy('sales', () => import('../pages/sales/returns/ReturnsPage').then(m => ({ default: m.ReturnsPage })));

// Daily Operations
export const TodaySalesPage = moduleLazy('sales', () => import('../pages/daily/daily/DailyPage').then(m => ({ default: m.TodaySalesPage })));

export const TodayPurchasesPage = moduleLazy('purchasing', () => import('../pages/daily/daily/DailyPage').then(m => ({ default: m.TodayPurchasesPage })));

export const TodayExpensesPage = moduleLazy('finance', () => import('../pages/finance/expenses/ExpensesPage').then(m => ({ default: m.TodayExpensesPage })));

export const TodayDebtsPage = moduleLazy('finance', () => import('../pages/daily/daily/DailyPage').then(m => ({ default: m.TodayDebtsPage })));

// Products & Pricing
export const ProductsView = moduleLazy('inventory', () => import('../components/products/ProductsView').then(m => ({ default: m.ProductsView })));

export const ProductCatalogHubPage = moduleLazy('inventory', () => import('../pages/products/product-catalog-hub/ProductCatalogHubPage').then(m => ({ default: m.ProductCatalogHubPage })));

export const ProductDetailPage = moduleLazy('inventory', () => import('../pages/products/product-detail/ProductDetailPage').then(m => ({ default: m.ProductDetailPage })));

export const ProductAttributesPage = moduleLazy('inventory', () => import('../pages/products/product-attributes/ProductAttributesPage').then(m => ({ default: m.ProductAttributesPage })));

export const BarcodesPrintPage = moduleLazy('inventory', () => import('../pages/products/barcodes-print/BarcodesPrintPage').then(m => ({ default: m.BarcodesPrintPage })));

export const UnitsPage = moduleLazy('inventory', () => import('../pages/products/units/UnitsPage').then(m => ({ default: m.UnitsPage })));

export const CategoriesView = moduleLazy('inventory', () => import('../components/products/CategoriesView').then(m => ({ default: m.CategoriesView })));

export const BrandsView = moduleLazy('inventory', () => import('../components/products/BrandsView').then(m => ({ default: m.BrandsView })));

export const PricingPage = moduleLazy('inventory', () => import('../pages/pricing/pricing/PricingPage').then(m => ({ default: m.PricingPage })));

export const PromotionsPage = moduleLazy('inventory', () => import('../pages/pricing/promotions/PromotionsPage').then(m => ({ default: m.PromotionsPage })));

// Inventory
export const InventoryView = moduleLazy('inventory', () => import('../components/inventory/InventoryView').then(m => ({ default: m.InventoryView })));

export const InventoryHubPage = moduleLazy('inventory', () => import('../pages/inventory/inventory-hub/InventoryHubPage').then(m => ({ default: m.InventoryHubPage })));

export const LocationStockPage = moduleLazy('inventory', () => import('../pages/inventory/location-stock/LocationStockPage').then(m => ({ default: m.LocationStockPage })));

export const StockLedgerPage = moduleLazy('inventory', () => import('../pages/inventory/stock-ledger/StockLedgerPage').then(m => ({ default: m.StockLedgerPage })));

export const StockTransfersView = moduleLazy('inventory', () => import('../pages/inventory/stock-transfers/StockTransfersPage').then(m => ({ default: m.StockTransfersPage })));

export const InventoryIntercompanyPage = moduleLazy('inventory', () => import('../pages/intercompany/IntercompanyPage').then(m => ({ default: m.InventoryIntercompanyPage })));

export const InventoryCountPage = moduleLazy('inventory', () => import('../pages/inventory/inventory-count/InventoryCountPage').then(m => ({ default: m.InventoryCountPage })));

export const MaterialIssuePage = moduleLazy('inventory', () => import('../pages/inventory/material-issues/MaterialIssuePage').then(m => ({ default: m.MaterialIssuePage })));

export const LotsPage = moduleLazy('inventory', () => import('../pages/inventory/lots/LotsPage').then(m => ({ default: m.LotsPage })));

export const PickingPage = moduleLazy('inventory', () => import('../pages/inventory/picking/PickingPage').then(m => ({ default: m.PickingPage })));

export const PackagingPage = moduleLazy('inventory', () => import('../pages/inventory/packaging/PackagingPage').then(m => ({ default: m.PackagingPage })));

export const InventoryDashboardPage = moduleLazy('inventory', () => import('../pages/inventory/dashboard/InventoryDashboardPage').then(m => ({ default: m.InventoryDashboardPage })));

export const WarehouseReceivingPage = moduleLazy('inventory', () => import('../pages/inventory/receiving/WarehouseReceivingPage').then(m => ({ default: m.WarehouseReceivingPage })));

export const InventoryAnalyticsPage = moduleLazy('inventory', () => import('../pages/inventory/inventory-analytics/InventoryAnalyticsPage').then(m => ({ default: m.InventoryAnalyticsPage })));

export const BinPutawayPage = moduleLazy('inventory', () => import('../pages/inventory/bin-putaway/BinPutawayPage').then(m => ({ default: m.BinPutawayPage })));

export const CycleCountingPage = moduleLazy('inventory', () => import('../pages/inventory/cycle-counting/CycleCountingPage').then(m => ({ default: m.CycleCountingPage })));

export const RestaurantDashboardPage = moduleLazy('restaurant', () => import('../pages/restaurant/dashboard/RestaurantDashboardPage').then(m => ({ default: m.RestaurantDashboardPage })));
export const RestaurantFloorPage = moduleLazy('restaurant', () => import('../pages/restaurant/floor/RestaurantFloorPage').then(m => ({ default: m.RestaurantFloorPage })));
export const RestaurantPosPage = moduleLazy('restaurant', () => import('../pages/restaurant/pos/RestaurantPosPage').then(m => ({ default: m.RestaurantPosPage })));
export const RestaurantOrdersPage = moduleLazy('restaurant', () => import('../pages/restaurant/orders/RestaurantOrdersPage').then(m => ({ default: m.RestaurantOrdersPage })));
export const RestaurantKitchenPage = moduleLazy('restaurant', () => import('../pages/restaurant/kitchen/RestaurantKitchenPage').then(m => ({ default: m.RestaurantKitchenPage })));
export const RestaurantTasksPage = moduleLazy('restaurant', () => import('../pages/restaurant/tasks/RestaurantTasksPage').then(m => ({ default: m.RestaurantTasksPage })));
export const RestaurantTablesPage = moduleLazy('restaurant', () => import('../pages/restaurant/tables/RestaurantTablesPage').then(m => ({ default: m.RestaurantTablesPage })));
export const RestaurantMenuPage = moduleLazy('restaurant', () => import('../pages/restaurant/menu/RestaurantMenuPage').then(m => ({ default: m.RestaurantMenuPage })));
export const RestaurantModifiersPage = moduleLazy('restaurant', () => import('../pages/restaurant/modifiers/RestaurantModifiersPage').then(m => ({ default: m.RestaurantModifiersPage })));
export const RestaurantRecipesPage = moduleLazy('restaurant', () => import('../pages/restaurant/recipes/RestaurantRecipesPage').then(m => ({ default: m.RestaurantRecipesPage })));
export const RestaurantWastePage = moduleLazy('restaurant', () => import('../pages/restaurant/waste/RestaurantWastePage').then(m => ({ default: m.RestaurantWastePage })));
export const RestaurantAuditIntegrityPage = moduleLazy('restaurant', () => import('../pages/restaurant/audit/RestaurantAuditIntegrityPage').then(m => ({ default: m.RestaurantAuditIntegrityPage })));
export const RestaurantProfitLeaksPage = moduleLazy('restaurant', () => import('../pages/restaurant/profit-leaks/RestaurantProfitLeaksPage').then(m => ({ default: m.RestaurantProfitLeaksPage })));
export const RestaurantIntelligencePage = moduleLazy('restaurant', () => import('../pages/restaurant/intelligence/RestaurantIntelligencePage').then(m => ({ default: m.RestaurantIntelligencePage })));
export const RestaurantMaintenancePage = moduleLazy('restaurant', () => import('../pages/restaurant/maintenance/RestaurantMaintenancePage').then(m => ({ default: m.RestaurantMaintenancePage })));
export const RestaurantSupplierContractsPage = moduleLazy('restaurant', () => import('../pages/restaurant/supplier-contracts/RestaurantSupplierContractsPage').then(m => ({ default: m.RestaurantSupplierContractsPage })));
export const RestaurantOrderAnalysisPage = moduleLazy('restaurant', () => import('../pages/restaurant/order-analysis/RestaurantOrderAnalysisPage').then(m => ({ default: m.RestaurantOrderAnalysisPage })));
export const RestaurantAlertsCenterPage = moduleLazy('restaurant', () => import('../pages/restaurant/alerts/RestaurantAlertsCenterPage').then(m => ({ default: m.RestaurantAlertsCenterPage })));
export const RestaurantBranchComparisonPage = moduleLazy('restaurant', () => import('../pages/restaurant/branch-comparison/RestaurantBranchComparisonPage').then(m => ({ default: m.RestaurantBranchComparisonPage })));
export const RestaurantChainHqPage = moduleLazy('restaurant', () => import('../pages/restaurant/chain-hq/RestaurantChainHqPage').then(m => ({ default: m.RestaurantChainHqPage })));
export const RestaurantScheduledReportsPage = moduleLazy('restaurant', () => import('../pages/restaurant/scheduled-reports/RestaurantScheduledReportsPage').then(m => ({ default: m.RestaurantScheduledReportsPage })));
export const RestaurantPrepPlanPage = moduleLazy('restaurant', () => import('../pages/restaurant/prep-plan/RestaurantPrepPlanPage').then(m => ({ default: m.RestaurantPrepPlanPage })));
export const RestaurantNutritionPage = moduleLazy('restaurant', () => import('../pages/restaurant/nutrition/RestaurantNutritionPage').then(m => ({ default: m.RestaurantNutritionPage })));
export const RestaurantPrepBatchesPage = moduleLazy('restaurant', () => import('../pages/restaurant/prep-batches/RestaurantPrepBatchesPage').then(m => ({ default: m.RestaurantPrepBatchesPage })));
export const RestaurantInventoryPage = moduleLazy('restaurant', () => import('../pages/restaurant/inventory/RestaurantInventoryPage').then(m => ({ default: m.RestaurantInventoryPage })));
export const RestaurantStockControlPage = moduleLazy('restaurant', () => import('../pages/restaurant/stock-control/RestaurantStockControlPage').then(m => ({ default: m.RestaurantStockControlPage })));
export const RestaurantPurchasingPage = moduleLazy('restaurant', () => import('../pages/restaurant/purchasing/RestaurantPurchasingPage').then(m => ({ default: m.RestaurantPurchasingPage })));
export const RestaurantHaccpPage = moduleLazy('restaurant', () => import('../pages/restaurant/haccp/RestaurantHaccpPage').then(m => ({ default: m.RestaurantHaccpPage })));
export const RestaurantItem360Page = moduleLazy('restaurant', () => import('../pages/restaurant/item-360/RestaurantItem360Page').then(m => ({ default: m.RestaurantItem360Page })));
export const RestaurantMenuEngineeringPage = moduleLazy('restaurant', () => import('../pages/restaurant/menu-engineering/RestaurantMenuEngineeringPage').then(m => ({ default: m.RestaurantMenuEngineeringPage })));
export const RestaurantShiftsPage = moduleLazy('restaurant', () => import('../pages/restaurant/shifts/RestaurantShiftsPage').then(m => ({ default: m.RestaurantShiftsPage })));
export const RestaurantStaffPage = moduleLazy('restaurant', () => import('../pages/restaurant/staff/RestaurantStaffPage').then(m => ({ default: m.RestaurantStaffPage })));
export const RestaurantReservationsPage = moduleLazy('restaurant_reservations', () => import('../pages/restaurant/reservations/RestaurantReservationsPage').then(m => ({ default: m.RestaurantReservationsPage })));
export const RestaurantDeliveryPage = moduleLazy('restaurant_delivery', () => import('../pages/restaurant/delivery/RestaurantDeliveryPage').then(m => ({ default: m.RestaurantDeliveryPage })));
export const RestaurantDispatchPage = moduleLazy('restaurant_delivery_dispatch', () => import('../pages/restaurant/dispatch/RestaurantDispatchPage').then(m => ({ default: m.RestaurantDispatchPage })));
export const RestaurantOnlineOrdersPage = moduleLazy('restaurant', () => import('../pages/restaurant/online-orders/RestaurantOnlineOrdersPage').then(m => ({ default: m.RestaurantOnlineOrdersPage })));
export const RestaurantIntegrationsPage = moduleLazy('restaurant', () => import('../pages/restaurant/integrations/RestaurantIntegrationsPage').then(m => ({ default: m.RestaurantIntegrationsPage })));
export const RestaurantCustomersPage = moduleLazy('restaurant_crm', () => import('../pages/restaurant/customers/RestaurantCustomersPage').then(m => ({ default: m.RestaurantCustomersPage })));
export const RestaurantLoyaltyPage = moduleLazy('restaurant_loyalty', () => import('../pages/restaurant/loyalty/RestaurantLoyaltyPage').then(m => ({ default: m.RestaurantLoyaltyPage })));
export const RestaurantCouponsPage = moduleLazy('restaurant_coupons', () => import('../pages/restaurant/coupons/RestaurantCouponsPage').then(m => ({ default: m.RestaurantCouponsPage })));
export const RestaurantGiftCardsPage = moduleLazy('restaurant_coupons', () => import('../pages/restaurant/gift-cards/RestaurantGiftCardsPage').then(m => ({ default: m.RestaurantGiftCardsPage })));
export const RestaurantFeedbackPage = moduleLazy('restaurant_feedback', () => import('../pages/restaurant/feedback/RestaurantFeedbackPage').then(m => ({ default: m.RestaurantFeedbackPage })));
export const RestaurantReportsPage = moduleLazy('restaurant', () => import('../pages/restaurant/reports/RestaurantReportsPage').then(m => ({ default: m.RestaurantReportsPage })));
export const RestaurantSettingsPage = moduleLazy('restaurant', () => import('../pages/restaurant/settings/RestaurantSettingsPage').then(m => ({ default: m.RestaurantSettingsPage })));
