import type {
  ScrapReworkReport, DailyProductionSnapshot, ProductionReceiptRow, OeeAnalyticsResult,
  ApsCapacityRow, EnergyConsumptionReport,
} from '../../../services/domains/manufacturing/ManufacturingService';
import type { OperationShiftInstance, OperationShiftReportRow } from '../../../services/domains/operations/OperationsShiftService';
import type { ManufacturingService } from '../../../services/domains/manufacturing/ManufacturingService';
import type { ProductService } from '../../../services/domains/products/ProductService';
import type { BranchService } from '../../../services/domains/organization/BranchService';
import type { InventoryService } from '../../../services/domains/inventory/InventoryService';
import type { EmployeeService } from '../../../services/domains/hr/EmployeeService';
import type { SupplierService } from '../../../services/domains/suppliers/SupplierService';

export interface ManufacturingData {
  workCenters: ReturnType<ManufacturingService['getWorkCenters']>;
  boms: ReturnType<ManufacturingService['getBoms']>;
  orders: ReturnType<ManufacturingService['getProductionOrders']>;
  products: ReturnType<ProductService['getAllProducts']>;
  branches: ReturnType<BranchService['getAllBranches']>;
  warehouses: ReturnType<InventoryService['getAllWarehouses']>;
  qualityChecks: ReturnType<ManufacturingService['getQualityChecks']>;
  maintenance: ReturnType<ManufacturingService['getMaintenanceRecords']>;
  wip: ReturnType<ManufacturingService['getWipValuation']>;
  costReport: ReturnType<ManufacturingService['getProductionCostReport']>;
  capacityPlan: ReturnType<ManufacturingService['getCapacityPlan']>;
  salesCandidates: ReturnType<ManufacturingService['getSalesOrderProductionCandidates']>;
  salesProductionOverview: ReturnType<ManufacturingService['getSalesOrderProductionOverview']>;
  analytics: ReturnType<ManufacturingService['getManufacturingAnalytics']>;
  maintenanceAlerts: ReturnType<ManufacturingService['getMaintenanceAlerts']>;
  materialShortages: ReturnType<ManufacturingService['getMaterialShortages']>;
  purchaseSuggestions: ReturnType<ManufacturingService['getPurchaseSuggestions']>;
  productionFloor: ReturnType<ManufacturingService['getProductionFloor']>;
  bomStockAlerts: ReturnType<ManufacturingService['getBomStockAlerts']>;
  productionSchedule: ReturnType<ManufacturingService['getProductionSchedule']>;
  mrp: ReturnType<ManufacturingService['getMrpPlan']>;
  mpsEntries: ReturnType<ManufacturingService['getMpsEntries']>;
  timePhasedMrp: ReturnType<ManufacturingService['getTimePhasedMrp']>;
  downtime: ReturnType<ManufacturingService['getDowntimeRecords']>;
  employees: ReturnType<typeof EmployeeService.getAll>;
  defectCodes: ReturnType<ManufacturingService['getDefectCodes']>;
  oee: OeeAnalyticsResult;
  operatorLabor: ReturnType<ManufacturingService['getOperatorLaborSummary']>;
  operatorLaborDaily: ReturnType<ManufacturingService['getOperatorLaborDaily']>;
  suppliers: ReturnType<SupplierService['getAllSuppliers']>;
  goodsReceipts: Array<{ id: string; receiptNumber?: string | null; grnNumber?: string | null }>;
  purchases: Array<{ id: string; invoiceNumber?: string | null; purchaseOrderNumber?: string | null }>;
  hseIncidents: ReturnType<ManufacturingService['getHseIncidents']>;
  hsePermits: ReturnType<ManufacturingService['getHsePermits']>;
  hseInspections: ReturnType<ManufacturingService['getHseInspections']>;
  hseTrainings: ReturnType<ManufacturingService['getHseTrainings']>;
  hsePermitAlerts: ReturnType<ManufacturingService['getHsePermitAlerts']>;
  productionLines: ReturnType<ManufacturingService['getProductionLines']>;
  scrapRework: ScrapReworkReport;
  dailySnapshot: DailyProductionSnapshot;
  receipts: ProductionReceiptRow[];
  /** تقرير السعة APS مع أعلام الاختناق ونوافذ الصيانة. */
  apsCapacity: ApsCapacityRow[];
  /** استهلاك الطاقة والتكلفة لكل مركز عمل. */
  energy: EnergyConsumptionReport;
  /** تقارير إغلاق الورديات (إنتاج، هالك، توقف، عمالة). */
  shiftReport: OperationShiftReportRow[];
  /** الورديات في الفترة، لحالة التسليم والاستلام. */
  shiftBoard: OperationShiftInstance[];
}

/**
 * حالة كل مصدر تحميل على حدة. لا نعتبر القيم الافتراضية في EMPTY_DATA بيانات
 * صحيحة: الصفحة يجب أن تتحقق من الحالة قبل عرض الأرقام.
 */
export type ManufacturingSourceStatus = 'ok' | 'error' | 'stale';

export interface ManufacturingLoadIssue {
  /** حقل البيانات الذي فشل تحميله. */
  key: keyof ManufacturingData;
  label: string;
  message: string;
  at: string;
}

export interface ManufacturingLoadState {
  /** حالة كل حقل: ok / error / stale (فشل مع وجود نسخة سابقة صالحة). */
  sources: Partial<Record<keyof ManufacturingData, ManufacturingSourceStatus>>;
  issues: ManufacturingLoadIssue[];
  /** توجد بيانات قديمة معروضة من آخر تحميل ناجح. */
  stale: boolean;
  /** عدد المصادر الناجحة والفاشلة في آخر تحميل. */
  okCount: number;
  failedCount: number;
  loadedAt: string | null;
  /** مصدر البيانات الفعلي لهذا الجهاز. */
  sourceLabel: string;
  /** انقطع الاتصال بالجهاز الرئيسي (LAN client). */
  connectionLost: boolean;
}

/** هل بيانات هذا الحقل موثوقة (نُحمّلت بنجاح في آخر تحميل)؟ */
export const isSourceFresh = (state: ManufacturingLoadState, key: keyof ManufacturingData): boolean =>
  state.sources[key] === 'ok';

export const EMPTY_DATA: ManufacturingData = {
  workCenters: [], boms: [], orders: [], products: [], branches: [], warehouses: [],
  qualityChecks: [], maintenance: [],
  wip: { orders: [], totalMaterialCost: 0, totalQuantity: 0 },
  costReport: {
    orders: [], totalMaterialCost: 0, totalLaborCost: 0, totalCost: 0, totalQuantity: 0,
    maintenanceCost: 0, maintenanceByWorkCenter: [],
  },
  capacityPlan: [], salesCandidates: [], salesProductionOverview: [],
  analytics: {
    workCenterEfficiency: [], orderVariance: [], monthlyOutput: [],
    quality: { inspections: 0, inspectedQty: 0, acceptedQty: 0, rejectedQty: 0, yieldPercent: null },
  },
  maintenanceAlerts: { overdue: [], dueSoon: [] },
  materialShortages: [],
  purchaseSuggestions: [],
  productionFloor: [],
  bomStockAlerts: [],
  productionSchedule: [],
  mrp: { plannedProduction: [], materialNeeds: [] },
  mpsEntries: [],
  timePhasedMrp: { weeks: 8, buckets: [], mpsEntries: [] },
  downtime: [],
  employees: [],
  defectCodes: [],
  oee: { centers: [], period: { from: '', to: '' }, periodNote: '' },
  operatorLabor: [],
  operatorLaborDaily: [],
  suppliers: [],
  goodsReceipts: [],
  purchases: [],
  hseIncidents: [],
  hsePermits: [],
  hseInspections: [],
  hseTrainings: [],
  hsePermitAlerts: { expiring: [], expired: [] },
  productionLines: [],
  scrapRework: { entries: [], pending: [], causeAnalysis: [], totals: { scrapQty: 0, scrapCost: 0, reworkQty: 0, reworkValue: 0, returnQty: 0, pendingQty: 0, pendingChecks: 0 } },
  dailySnapshot: { date: '', targetQty: 0, ordersDueToday: 0, producedQty: 0, ordersRunning: 0, downtimeEvents: 0, downtimeMinutes: 0, scrapQtyToday: 0, progressPercent: null, byProduct: [], byShift: [] },
  receipts: [],
  apsCapacity: [],
  energy: {
    period: { from: '', to: '' },
    workCenters: [],
    unallocated: { meterCount: 0, byType: [], totalConsumption: 0, totalCost: 0 },
    totals: { allocatedCost: 0, unallocatedCost: 0, totalCost: 0 },
  },
  shiftReport: [],
  shiftBoard: [],
};

export const TABS = [
  { key: 'overview', label: 'نظرة عامة' },
  { key: 'orders', label: 'أوامر الإنتاج' },
  { key: 'floor', label: 'أرضية الإنتاج' },
  { key: 'shopFloor', label: 'شاشة المشغل' },
  { key: 'lines', label: 'خطوط الإنتاج' },
  { key: 'sales', label: 'من أوامر البيع' },
  { key: 'forecast', label: 'التنبؤ بالطلب' },
  { key: 'mrp', label: 'تخطيط المواد' },
  { key: 'schedule', label: 'الجدولة' },
  { key: 'consumption', label: 'استهلاك الخامات' },
  { key: 'receipts', label: 'استلام الإنتاج' },
  { key: 'closeReview', label: 'إغلاق ومراجعة الأوامر' },
  { key: 'downtime', label: 'التوقفات' },
  { key: 'workCenters', label: 'مراكز العمل' },
  { key: 'machines', label: 'الماكينات والخطوط' },
  { key: 'boms', label: 'قوائم المواد' },
  { key: 'instructions', label: 'تعليمات التشغيل' },
  { key: 'traceability', label: 'سلسلة التتبع' },
  { key: 'quality', label: 'الجودة' },
  { key: 'scrap', label: 'الهالك وإعادة التشغيل' },
  { key: 'maintenance', label: 'الصيانة' },
  { key: 'hse', label: 'السلامة' },
  { key: 'costing', label: 'التكاليف والسعة' },
] as const;

export type ManufacturingTab = typeof TABS[number]['key'];

/** مسار كل تبويب كصفحة مستقلة: /manufacturing/<slug> (الافتراضي = المفتاح). */
export const TAB_SLUGS: Partial<Record<ManufacturingTab, string>> = {
  shopFloor: 'shop-floor',
  closeReview: 'close-review',
  workCenters: 'work-centers',
};
export const manufacturingTabPath = (key: ManufacturingTab): string =>
  key === 'overview' ? '/manufacturing' : `/manufacturing/${TAB_SLUGS[key] ?? key}`;
export const tabFromSlug = (slug?: string): ManufacturingTab | null => {
  if (!slug) return 'overview';
  const hit = TABS.find((t) => (TAB_SLUGS[t.key] ?? t.key) === slug);
  return hit ? hit.key : null;
};

export const isManufacturingTab = (value: string | null): value is ManufacturingTab =>
  !!value && TABS.some((t) => t.key === value);
