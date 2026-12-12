export type ManufacturingModelId =
  | 'ASSEMBLY'
  | 'PROCESS'
  | 'BATCH'
  | 'MAKE_TO_ORDER'
  | 'MAKE_TO_STOCK'
  | 'ENGINEER_TO_ORDER';

export interface ManufacturingTypeProfile {
  id: ManufacturingModelId;
  name: { ar: string; en: string };
  orderModel: 'DISCRETE' | 'PROCESS' | 'PROJECT';
  units: string[];
  customUnits: string[];
  productAttributes: Array<{
    code: string;
    name: { ar: string; en: string };
    dataType: 'TEXT' | 'NUMBER' | 'BOOLEAN' | 'DATE' | 'SELECT' | 'MULTI_SELECT';
    unit?: string;
    options?: string[];
  }>;
  workflowSteps: Array<{ ar: string; en: string }>;
  kpiIds: string[];
  requiresBatchTraceability: boolean;
  requiresSerialTraceability: boolean;
  requiresRecipe: boolean;
}

export const MANUFACTURING_TYPE_PROFILES: ManufacturingTypeProfile[] = [
  {
    id: 'ASSEMBLY',
    name: { ar: 'التصنيع التجميعي', en: 'Assembly / Discrete Manufacturing' },
    orderModel: 'DISCRETE',
    units: ['PIECE', 'KG', 'SET', 'BOX', 'PACK'],
    customUnits: ['PALLET', 'MODULE'],
    productAttributes: [
      { code: 'SERIAL_NUMBER', name: { ar: 'الرقم التسلسلي', en: 'Serial number' }, dataType: 'TEXT' },
      { code: 'REVISION', name: { ar: 'إصدار التصميم', en: 'Design revision' }, dataType: 'TEXT' },
      { code: 'COMPONENTS', name: { ar: 'المكونات', en: 'Components' }, dataType: 'TEXT' },
    ],
    workflowSteps: [
      { ar: 'طلب تجميع', en: 'Assembly request' },
      { ar: 'صيانة التجهيزات', en: 'Prepare tooling' },
      { ar: 'التجميع', en: 'Assembly' },
      { ar: 'الفحص النهائي', en: 'Final inspection' },
      { ar: 'الإفراج', en: 'Release' },
    ],
    kpiIds: ['planned_output', 'actual_output', 'rework_rate', 'first_pass_yield', 'oee'],
    requiresBatchTraceability: false,
    requiresSerialTraceability: true,
    requiresRecipe: false,
  },
  {
    id: 'PROCESS',
    name: { ar: 'التصنيع المستمر', en: 'Process Manufacturing' },
    orderModel: 'PROCESS',
    units: ['KG', 'TON', 'LITER', 'M3'],
    customUnits: ['BATCH', 'DRUM'],
    productAttributes: [
      { code: 'BATCH_NUMBER', name: { ar: 'رقم الدفعة', en: 'Batch number' }, dataType: 'TEXT' },
      { code: 'GRADE', name: { ar: 'درجة المنتج', en: 'Grade' }, dataType: 'SELECT', options: ['GRADE_1', 'GRADE_2', 'GRADE_3'] },
      { code: 'PRODUCTION_DATE', name: { ar: 'تاريخ الإنتاج', en: 'Production date' }, dataType: 'DATE' },
    ],
    workflowSteps: [
      { ar: 'إجراء Batch', en: 'Batch process' },
      { ar: 'إضافة الخامات', en: 'Add ingredients' },
      { ar: 'المعالجة', en: 'Processing' },
      { ar: 'اختبار الجودة', en: 'Quality test' },
      { ar: 'الإفراج للتخزين', en: 'Release to stock' },
    ],
    kpiIds: ['yield', 'scrap_rate', 'batch_cycle_time', 'energy_per_unit', 'oee'],
    requiresBatchTraceability: true,
    requiresSerialTraceability: false,
    requiresRecipe: true,
  },
  {
    id: 'BATCH',
    name: { ar: 'التصنيع بالدفعات', en: 'Batch Manufacturing' },
    orderModel: 'PROCESS',
    units: ['KG', 'LITER', 'PIECE', 'PACK'],
    customUnits: ['LOT', 'VIAL'],
    productAttributes: [
      { code: 'LOT_NUMBER', name: { ar: 'رقم التشغيلة', en: 'Lot number' }, dataType: 'TEXT' },
      { code: 'EXPIRY_DATE', name: { ar: 'تاريخ الصلاحية', en: 'Expiry date' }, dataType: 'DATE' },
      { code: 'ALLERGENS', name: { ar: 'المواد الحساسة', en: 'Allergens' }, dataType: 'MULTI_SELECT' },
    ],
    workflowSteps: [
      { ar: 'تعريف الدفعة', en: 'Define batch' },
      { ar: 'صرف الخامات', en: 'Issue materials' },
      { ar: 'التصنيع', en: 'Manufacture' },
      { ar: 'الفحص المعملي', en: 'Laboratory test' },
      { ar: 'الإفراج', en: 'Release' },
    ],
    kpiIds: ['batch_yield', 'scrap_rate', 'test_pass_rate', 'cycle_time', 'oee'],
    requiresBatchTraceability: true,
    requiresSerialTraceability: false,
    requiresRecipe: true,
  },
  {
    id: 'MAKE_TO_ORDER',
    name: { ar: 'تصنيع حسب الطلب', en: 'Make to Order' },
    orderModel: 'DISCRETE',
    units: ['PIECE', 'M2', 'LINEAR_METER', 'KG'],
    customUnits: ['ORDER_LOT'],
    productAttributes: [
      { code: 'CUSTOMER_SPEC', name: { ar: 'المواصفة الخاصة', en: 'Customer specification' }, dataType: 'TEXT' },
      { code: 'PROMISE_DATE', name: { ar: 'موعد الالتزام', en: 'Promise date' }, dataType: 'DATE' },
    ],
    workflowSteps: [
      { ar: 'أمر العميل', en: 'Customer order' },
      { ar: 'تأكيد التصميم', en: 'Design confirmation' },
      { ar: 'التخطيط', en: 'Planning' },
      { ar: 'التصنيع', en: 'Manufacturing' },
      { ar: 'الفحص والتسليم', en: 'Inspection and delivery' },
    ],
    kpiIds: ['on_time_delivery', 'order_cycle_time', 'yield', 'cost_variance'],
    requiresBatchTraceability: true,
    requiresSerialTraceability: false,
    requiresRecipe: false,
  },
  {
    id: 'MAKE_TO_STOCK',
    name: { ar: 'تصنيع حسب المخزون', en: 'Make to Stock' },
    orderModel: 'DISCRETE',
    units: ['PIECE', 'KG', 'TON', 'BOX', 'PACK'],
    customUnits: ['PALLET'],
    productAttributes: [
      { code: 'FORECAST_CLASS', name: { ar: 'تصنيف التنبؤ', en: 'Forecast class' }, dataType: 'SELECT', options: ['A', 'B', 'C'] },
      { code: 'MIN_STOCK', name: { ar: 'حد المخزون الأدنى', en: 'Minimum stock' }, dataType: 'NUMBER', unit: 'PIECE' },
    ],
    workflowSteps: [
      { ar: 'خطة الإنتاج', en: 'Production plan' },
      { ar: 'تجهيز المواد', en: 'Prepare materials' },
      { ar: 'التصنيع', en: 'Manufacturing' },
      { ar: 'الفحص', en: 'Inspection' },
      { ar: 'الإدخال للمخزون', en: 'Stock receipt' },
    ],
    kpiIds: ['inventory_coverage', 'planned_output', 'actual_output', 'scrap_rate', 'oee'],
    requiresBatchTraceability: true,
    requiresSerialTraceability: false,
    requiresRecipe: false,
  },
  {
    id: 'ENGINEER_TO_ORDER',
    name: { ar: 'تصنيع مشاريع وهندسة حسب الطلب', en: 'Engineer to Order' },
    orderModel: 'PROJECT',
    units: ['PIECE', 'M2', 'LINEAR_METER', 'KG', 'TON'],
    customUnits: ['PROJECT_LOT'],
    productAttributes: [
      { code: 'PROJECT_ID', name: { ar: 'المشروع', en: 'Project' }, dataType: 'TEXT' },
      { code: 'DRAWING_REVISION', name: { ar: 'إصدار الرسم', en: 'Drawing revision' }, dataType: 'TEXT' },
      { code: 'ENGINEERING_APPROVAL', name: { ar: 'اعتماد الهندسة', en: 'Engineering approval' }, dataType: 'BOOLEAN' },
    ],
    workflowSteps: [
      { ar: 'توثيق المتطلبات', en: 'Capture requirements' },
      { ar: 'التصميم', en: 'Engineering' },
      { ar: 'اعتماد ECN', en: 'Approve ECN' },
      { ar: 'التصنيع', en: 'Manufacturing' },
      { ar: 'FAI والإفراج', en: 'FAI and release' },
    ],
    kpiIds: ['engineering_change_lead_time', 'fai_pass_rate', 'project_cost_variance', 'on_time_delivery'],
    requiresBatchTraceability: true,
    requiresSerialTraceability: true,
    requiresRecipe: false,
  },
];

export function getManufacturingTypeProfile(id: ManufacturingModelId): ManufacturingTypeProfile | null {
  return MANUFACTURING_TYPE_PROFILES.find((profile) => profile.id === id) ?? null;
}
