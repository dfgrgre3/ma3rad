import React, { lazy } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Activity, ArrowLeftRight, BarChart3, Barcode, BookmarkPlus, CalendarClock, ClipboardList, Layers,
  Package, PackageSearch, Scale, ShieldAlert, Wrench, FileText,
} from 'lucide-react';
import { useRouteAccess } from '../../../hooks/domains/auth/useRouteAccess';
import { useActivityPageCopy } from '../../../hooks/domains/config/useBusinessTerm';
import { resolveHubTabs } from '../../../config/activityHubTabs';
import { WorkspaceHub } from '../../common/workspace-hub/WorkspaceHub';
import type { WorkspaceHubTab } from '../../common/workspace-hub/WorkspaceHub';

const StockLedgerPage = lazy(() => import('../stock-ledger/StockLedgerPage').then((module) => ({ default: module.StockLedgerPage })));
const InventoryCountPage = lazy(() => import('../inventory-count/InventoryCountPage').then((module) => ({ default: module.InventoryCountPage })));
const InventoryValuationPage = lazy(() => import('../inventory-valuation/InventoryValuationPage').then((module) => ({ default: module.InventoryValuationPage })));
const InventoryAdjustmentsPage = lazy(() => import('../inventory-adjustments/InventoryAdjustmentsPage').then((module) => ({ default: module.InventoryAdjustmentsPage })));
const StockReservationsPage = lazy(() => import('../stock-reservations/StockReservationsPage').then((module) => ({ default: module.StockReservationsPage })));
const ReorderPlanningPage = lazy(() => import('../reorder-planning/ReorderPlanningPage').then((module) => ({ default: module.ReorderPlanningPage })));
const WarehouseLocationsPage = lazy(() => import('../warehouse-locations/WarehouseLocationsPage').then((module) => ({ default: module.WarehouseLocationsPage })));
const DamageQuarantinePage = lazy(() => import('../damage-quarantine/DamageQuarantinePage').then((module) => ({ default: module.DamageQuarantinePage })));
const InventoryReconciliationPage = lazy(() => import('../inventory-reconciliation/InventoryReconciliationPage').then((module) => ({ default: module.InventoryReconciliationPage })));
const IntercompanyPage = lazy(() => import('../intercompany/IntercompanyPage').then((module) => ({ default: module.IntercompanySupplyPanel })));
const MaterialIssuePage = lazy(() => import('../material-issues/MaterialIssuePage').then((module) => ({ default: module.MaterialIssuePage })));
const LotsPage = lazy(() => import('../lots/LotsPage').then((module) => ({ default: module.LotsPage })));
const InventoryDashboardPage = lazy(() => import('../dashboard/InventoryDashboardPage').then((module) => ({ default: module.InventoryDashboardPage })));
const PackagingPage = lazy(() => import('../packaging/PackagingPage').then((module) => ({ default: module.PackagingPage })));
const PickingPage = lazy(() => import('../picking/PickingPage').then((module) => ({ default: module.PickingPage })));
const WarehouseReceivingPage = lazy(() => import('../receiving/WarehouseReceivingPage').then((module) => ({ default: module.WarehouseReceivingPage })));
const StockTransfersPage = lazy(() => import('../stock-transfers/StockTransfersPage').then((module) => ({ default: module.StockTransfersPage })));
const ProductSerialsPage = lazy(() => import('../product-serials/ProductSerialsPage').then((module) => ({ default: module.ProductSerialsPage })));
const InventoryAnalyticsPage = lazy(() => import('../inventory-analytics/InventoryAnalyticsPage').then((module) => ({ default: module.InventoryAnalyticsPage })));
const BinPutawayPage = lazy(() => import('../bin-putaway/BinPutawayPage').then((module) => ({ default: module.BinPutawayPage })));
const CycleCountingPage = lazy(() => import('../cycle-counting/CycleCountingPage').then((module) => ({ default: module.CycleCountingPage })));

const TABS: WorkspaceHubTab[] = [
  { id: 'overview', label: 'لوحة المخزون', path: '/inventory', icon: Layers },
  { id: 'receiving', label: 'الاستلام المخزني', path: '/inventory/receiving', icon: Package },
  { id: 'transfers', label: 'التحويلات المخزنية', path: '/inventory/transfers', icon: ArrowLeftRight },
  { id: 'ledger', label: 'سجل الحركة', path: '/inventory/ledger', icon: Activity },
  { id: 'counts', label: 'الجرد', path: '/inventory/counts', icon: ClipboardList },
  { id: 'valuation', label: 'التقييم', path: '/inventory/valuation', icon: Scale },
  { id: 'adjustments', label: 'التسويات', path: '/inventory/adjustments', icon: Wrench },
  { id: 'stock-reservations', label: 'حجوزات المخزون', path: '/inventory/stock-reservations', icon: BookmarkPlus },
  { id: 'reorder-planning', label: 'إعادة الطلب', path: '/inventory/reorder-planning', icon: PackageSearch },
  { id: 'locations', label: 'مواقع الرفوف', path: '/inventory/locations', icon: Barcode },
  { id: 'damage-quarantine', label: 'التالف والحجر', path: '/inventory/damage-quarantine', icon: ShieldAlert },
  { id: 'reconciliation', label: 'المطابقة', path: '/inventory/reconciliation', icon: Scale },
  { id: 'intercompany', label: 'بين الشركات', path: '/inventory/intercompany', icon: ArrowLeftRight },
  { id: 'picking', label: 'الشحن الداخلي والتجهيز', path: '/inventory/picking', icon: Package },
  { id: 'packaging', label: 'التعبئة والملصقات', path: '/inventory/packaging', icon: Package },
  { id: 'material-issues', label: 'أذون الصرف', path: '/inventory/material-issues', icon: FileText },
  { id: 'lots', label: 'التشغيلات والصلاحية', path: '/inventory/lots', icon: CalendarClock },
  { id: 'serials', label: 'الأرقام التسلسلية', path: '/inventory/serials', icon: Barcode },
  { id: 'analytics', label: 'تحليل ABC والراكد', path: '/inventory/analytics', icon: BarChart3 },
  { id: 'bin-putaway', label: 'التحويل الداخلي والتسكين', path: '/inventory/bin-putaway', icon: ArrowLeftRight },
  { id: 'cycle-counting', label: 'الجرد الدوري', path: '/inventory/cycle-counting', icon: CalendarClock },
];

const PAGE_BY_TAB = {
  overview: InventoryDashboardPage,
  receiving: WarehouseReceivingPage,
  transfers: StockTransfersPage,
  ledger: StockLedgerPage,
  counts: InventoryCountPage,
  valuation: InventoryValuationPage,
  adjustments: InventoryAdjustmentsPage,
  'stock-reservations': StockReservationsPage,
  'reorder-planning': ReorderPlanningPage,
  locations: WarehouseLocationsPage,
  'damage-quarantine': DamageQuarantinePage,
  reconciliation: InventoryReconciliationPage,
  intercompany: IntercompanyPage,
  picking: PickingPage,
  packaging: PackagingPage,
  'material-issues': MaterialIssuePage,
  'lots': LotsPage,
  serials: ProductSerialsPage,
  analytics: InventoryAnalyticsPage,
  'bin-putaway': BinPutawayPage,
  'cycle-counting': CycleCountingPage,
} as const;

export const InventoryHubPage: React.FC = () => {
  const { pathname } = useLocation();
  const canAccess = useRouteAccess();
  const pageCopy = useActivityPageCopy('inventory');
  // التبويبات تُرشَّح حسب ظهور المسار في النشاط ثم حسب الصلاحيات.
  const tabs = resolveHubTabs('inventory', TABS).filter((tab) => canAccess(tab.path));
  const matchedTab = TABS.find((tab) => tab.path === pathname);
  const matchedAllowed = matchedTab ? tabs.some((tab) => tab.id === matchedTab.id) : false;
  const activeTab = matchedTab ? (matchedAllowed ? matchedTab.id : null) : tabs[0]?.id ?? null;
  const ActivePage = activeTab ? PAGE_BY_TAB[activeTab as keyof typeof PAGE_BY_TAB] : null;

  if (matchedTab && !matchedAllowed) {
    return <div className="flex h-full items-center justify-center p-6 text-sm font-bold text-muted">لا تملك صلاحية الوصول إلى هذا القسم من مركز المخزون.</div>;
  }

  if (!activeTab || !ActivePage) {
    return <div className="flex h-full items-center justify-center p-6 text-sm font-bold text-muted">لا تملك صلاحية الوصول إلى مركز المخزون.</div>;
  }

  return (
    <WorkspaceHub
      title={pageCopy?.title || 'مركز المخزون'}
      description={pageCopy?.description || 'نظرة موحدة على الأرصدة والتنبيهات، مع بقاء عمليات المخزون المتخصصة مستقلة.'}
      icon={Layers}
      tabs={tabs}
      activeTab={activeTab}
      showHeading={false}
      showTabs={false}
    >
      <ActivePage />
    </WorkspaceHub>
  );
};

export default InventoryHubPage;
