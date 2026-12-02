import type { ScrapReworkReport, DailyProductionSnapshot, ProductionReceiptRow, OeeAnalyticsResult } from '../../../services/domains/manufacturing/ManufacturingService';

export interface ManufacturingData {
  workCenters: any[];
  boms: any[];
  orders: any[];
  products: any[];
  branches: any[];
  warehouses: any[];
  qualityChecks: any[];
  maintenance: any[];
  wip: { orders: any[]; totalMaterialCost: number; totalQuantity: number };
  costReport: { orders: any[]; totalMaterialCost: number; totalLaborCost: number; totalCost: number; totalQuantity: number; maintenanceCost?: number; maintenanceByWorkCenter?: any[] };
  capacityPlan: any[];
  salesCandidates: any[];
  analytics: { workCenterEfficiency: any[]; orderVariance: any[]; monthlyOutput: any[] };
  maintenanceAlerts: { overdue: any[]; dueSoon: any[] };
  materialShortages: any[];
  purchaseSuggestions: any[];
  productionFloor: any[];
  bomStockAlerts: any[];
  productionSchedule: any[];
  mrp: { plannedProduction: any[]; materialNeeds: any[] };
  mpsEntries: any[];
  timePhasedMrp: { weeks: number; buckets: any[]; mpsEntries: any[] };
  downtime: any[];
  employees: any[];
  defectCodes: any[];
  oee: OeeAnalyticsResult;
  operatorLabor: any[];
  operatorLaborDaily: any[];
  suppliers: any[];
  goodsReceipts: any[];
  purchases: any[];
  hseIncidents: any[];
  hsePermits: any[];
  hseInspections: any[];
  hseTrainings: any[];
  hsePermitAlerts: { expiring: any[]; expired: any[] };
  productionLines: any[];
  scrapRework: ScrapReworkReport;
  dailySnapshot: DailyProductionSnapshot;
  receipts: ProductionReceiptRow[];
}

export const EMPTY_DATA: ManufacturingData = {
  workCenters: [], boms: [], orders: [], products: [], branches: [], warehouses: [],
  qualityChecks: [], maintenance: [],
  wip: { orders: [], totalMaterialCost: 0, totalQuantity: 0 },
  costReport: { orders: [], totalMaterialCost: 0, totalLaborCost: 0, totalCost: 0, totalQuantity: 0 },
  capacityPlan: [], salesCandidates: [],
  analytics: { workCenterEfficiency: [], orderVariance: [], monthlyOutput: [] },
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
  shopFloor: 'operator-screen',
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
